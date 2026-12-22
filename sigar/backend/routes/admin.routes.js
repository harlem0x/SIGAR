/* SIGAR – Rotas Administrativas (Perfis, Setores/Cargos, Colegiados, Usuários, SMTP, IA e Auditoria) */
const { hashPassword, generateId } = require('../utils/crypto');
const { AppError, sendJson, readJsonBody } = require('../utils/http');
const { requireAuth, requirePermission } = require('../services/authService');
const { logAudit } = require('../services/auditService');
const { loadEnv, saveEnvPatch, isSmtpConfigured } = require('../config/env');
const { getTransporter, friendlySmtpError, sendMeetingEmail } = require('../services/emailService');

function listSectorsWithRoles(db) {
  const sectors = db.prepare('SELECT id, name, description, is_active FROM sectors WHERE is_active = 1 ORDER BY name').all();
  const roles = db.prepare('SELECT id, sector_id, name FROM job_roles WHERE is_active = 1 ORDER BY name').all();
  const counts = db.prepare('SELECT sector_id, job_role_id, COUNT(*) AS cnt FROM users WHERE is_active = 1 GROUP BY sector_id, job_role_id').all();

  return sectors.map(s => ({
    id: s.id,
    name: s.name,
    description: s.description,
    userCount: counts.filter(c => c.sector_id === s.id).reduce((acc, c) => acc + c.cnt, 0),
    roles: roles.filter(r => r.sector_id === s.id).map(r => ({
      id: r.id,
      name: r.name,
      userCount: counts.find(c => c.sector_id === s.id && c.job_role_id === r.id)?.cnt || 0
    }))
  }));
}

function listColegiadosWithMembers(db) {
  const cols = db.prepare('SELECT * FROM colegiados WHERE is_active = 1 ORDER BY name').all();
  const members = db.prepare(`
    SELECT cm.colegiado_id, cm.user_id, cm.member_role, cm.can_view_confidential,
           u.full_name, u.username, u.email, ap.code AS profile_code, ap.name AS profile_name
    FROM colegiado_members cm
    JOIN users u ON u.id = cm.user_id
    JOIN access_profiles ap ON ap.id = u.access_profile_id
    WHERE u.is_active = 1
    ORDER BY u.full_name
  `).all();

  return cols.map(c => ({
    id: c.id,
    code: c.code,
    name: c.name,
    description: c.description,
    defaultConfidentiality: c.default_confidentiality,
    quorumPercent: c.quorum_percent,
    approvalRequired: Boolean(c.approval_required),
    members: members.filter(m => m.colegiado_id === c.id).map(m => ({
      userId: m.user_id,
      username: m.username,
      fullName: m.full_name,
      email: m.email,
      profileCode: m.profile_code,
      profileName: m.profile_name,
      memberRole: m.member_role,
      canViewConfidential: Boolean(m.can_view_confidential)
    }))
  }));
}

async function handleAdminRoutes({ req, res, pathname, urlObj, db, user }) {
  /* ================= PERFIS RBAC ================= */
  if (pathname === '/api/profiles' && req.method === 'GET') {
    requireAuth(user);
    const profiles = db.prepare('SELECT id, code, name, description FROM access_profiles ORDER BY id').all();
    const mapRows = db.prepare(`
      SELECT pp.profile_id, p.code
      FROM profile_permissions pp
      JOIN permissions p ON p.id = pp.permission_id
    `).all();
    const data = profiles.map(p => ({
      ...p,
      permissions: mapRows.filter(m => m.profile_id === p.id).map(m => m.code)
    }));
    return sendJson(res, 200, { ok: true, profiles: data });
  }

  /* ================= SETORES E CARGOS ================= */
  if (pathname === '/api/sectors' && req.method === 'GET') {
    requireAuth(user);
    return sendJson(res, 200, { ok: true, sectors: listSectorsWithRoles(db) });
  }

  if (pathname === '/api/sectors' && req.method === 'POST') {
    requirePermission(user, 'sectors:manage');
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const description = String(body.description || '').trim();
    if (!name) throw new AppError(400, 'Informe o nome do setor.', 'VALIDATION_ERROR');

    const now = new Date().toISOString();
    const sectorId = generateId('sec');
    db.prepare('INSERT INTO sectors (id, name, description, is_active, created_at) VALUES (?, ?, ?, 1, ?)')
      .run(sectorId, name, description, now);

    const rawRoles = Array.isArray(body.roles) ? body.roles : String(body.roles || 'Membro').split(',');
    const cleanRoles = [...new Set(rawRoles.map(r => String(r).trim()).filter(Boolean))];
    if (!cleanRoles.length) cleanRoles.push('Membro');
    const insRole = db.prepare('INSERT INTO job_roles (id, sector_id, name, is_active, created_at) VALUES (?, ?, ?, 1, ?)');
    for (const rName of cleanRoles) {
      insRole.run(generateId('car'), sectorId, rName, now);
    }

    logAudit(db, { actor: user, action: 'SECTOR_CREATED', entityType: 'sector', entityId: sectorId, req, metadata: { name, roles: cleanRoles } });
    return sendJson(res, 201, { ok: true, sectorId, sectors: listSectorsWithRoles(db) });
  }

  const sectorMatch = pathname.match(/^\/api\/sectors\/([^/]+)$/);
  if (sectorMatch && req.method === 'PUT') {
    requirePermission(user, 'sectors:manage');
    const sectorId = sectorMatch[1];
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    if (!name) throw new AppError(400, 'Informe o nome do setor.', 'VALIDATION_ERROR');
    const existing = db.prepare('SELECT id FROM sectors WHERE id = ? AND is_active = 1').get(sectorId);
    if (!existing) throw new AppError(404, 'Setor não encontrado.', 'NOT_FOUND');

    db.prepare('UPDATE sectors SET name = ?, description = COALESCE(?, description) WHERE id = ?')
      .run(name, body.description !== undefined ? String(body.description).trim() : null, sectorId);
    logAudit(db, { actor: user, action: 'SECTOR_UPDATED', entityType: 'sector', entityId: sectorId, req, metadata: { name } });
    return sendJson(res, 200, { ok: true, sectors: listSectorsWithRoles(db) });
  }

  if (sectorMatch && req.method === 'DELETE') {
    requirePermission(user, 'sectors:manage');
    const sectorId = sectorMatch[1];
    const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM sectors WHERE is_active = 1').get().cnt;
    if (cnt <= 1) throw new AppError(400, 'O sistema precisa manter pelo menos 1 setor ativo.', 'VALIDATION_ERROR');
    db.prepare('UPDATE sectors SET is_active = 0 WHERE id = ?').run(sectorId);
    logAudit(db, { actor: user, action: 'SECTOR_DEACTIVATED', entityType: 'sector', entityId: sectorId, req });
    return sendJson(res, 200, { ok: true, sectors: listSectorsWithRoles(db) });
  }

  const roleAddMatch = pathname.match(/^\/api\/sectors\/([^/]+)\/roles$/);
  if (roleAddMatch && req.method === 'POST') {
    requirePermission(user, 'sectors:manage');
    const sectorId = roleAddMatch[1];
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    if (!name) throw new AppError(400, 'Informe o nome do cargo.', 'VALIDATION_ERROR');
    const roleId = generateId('car');
    db.prepare('INSERT INTO job_roles (id, sector_id, name, is_active, created_at) VALUES (?, ?, ?, 1, ?)')
      .run(roleId, sectorId, name, new Date().toISOString());
    logAudit(db, { actor: user, action: 'ROLE_CREATED', entityType: 'job_role', entityId: roleId, req, metadata: { sectorId, name } });
    return sendJson(res, 201, { ok: true, roleId, sectors: listSectorsWithRoles(db) });
  }

  const roleItemMatch = pathname.match(/^\/api\/sectors\/([^/]+)\/roles\/([^/]+)$/);
  if (roleItemMatch && req.method === 'PUT') {
    requirePermission(user, 'sectors:manage');
    const [, sectorId, roleId] = roleItemMatch;
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    if (!name) throw new AppError(400, 'Informe o nome do cargo.', 'VALIDATION_ERROR');
    db.prepare('UPDATE job_roles SET name = ? WHERE id = ? AND sector_id = ?').run(name, roleId, sectorId);
    logAudit(db, { actor: user, action: 'ROLE_UPDATED', entityType: 'job_role', entityId: roleId, req, metadata: { sectorId, name } });
    return sendJson(res, 200, { ok: true, sectors: listSectorsWithRoles(db) });
  }

  if (roleItemMatch && req.method === 'DELETE') {
    requirePermission(user, 'sectors:manage');
    const [, sectorId, roleId] = roleItemMatch;
    const activeRoles = db.prepare('SELECT COUNT(*) AS cnt FROM job_roles WHERE sector_id = ? AND is_active = 1').get(sectorId).cnt;
    if (activeRoles <= 1) throw new AppError(400, 'Cada setor precisa manter pelo menos 1 cargo ativo.', 'VALIDATION_ERROR');
    db.prepare('UPDATE job_roles SET is_active = 0 WHERE id = ? AND sector_id = ?').run(roleId, sectorId);
    logAudit(db, { actor: user, action: 'ROLE_DEACTIVATED', entityType: 'job_role', entityId: roleId, req, metadata: { sectorId } });
    return sendJson(res, 200, { ok: true, sectors: listSectorsWithRoles(db) });
  }

  /* ================= COLEGIADOS ================= */
  if (pathname === '/api/colegiados' && req.method === 'GET') {
    requireAuth(user);
    return sendJson(res, 200, { ok: true, colegiados: listColegiadosWithMembers(db) });
  }

  if (pathname === '/api/colegiados' && req.method === 'POST') {
    requirePermission(user, 'colegiados:manage');
    const body = await readJsonBody(req);
    const code = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const name = String(body.name || '').trim();
    const description = String(body.description || '').trim();
    const defaultConfidentiality = ['PUBLICA', 'RESTRITA_COLEGIADO', 'CONFIDENCIAL'].includes(body.defaultConfidentiality)
      ? body.defaultConfidentiality : 'RESTRITA_COLEGIADO';
    const quorumPercent = Math.min(100, Math.max(1, Number(body.quorumPercent) || 51));

    if (!code || !name) throw new AppError(400, 'Informe sigla (código) e nome do colegiado.', 'VALIDATION_ERROR');
    const id = generateId('col');
    db.prepare(`
      INSERT INTO colegiados (id, code, name, description, default_confidentiality, quorum_percent, approval_required, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)
    `).run(id, code, name, description, defaultConfidentiality, quorumPercent, new Date().toISOString());

    logAudit(db, { actor: user, action: 'COLEGIADO_CREATED', entityType: 'colegiado', entityId: id, req, metadata: { code, name, defaultConfidentiality, quorumPercent } });
    return sendJson(res, 201, { ok: true, id, colegiados: listColegiadosWithMembers(db) });
  }

  const colMembersMatch = pathname.match(/^\/api\/colegiados\/([^/]+)\/members$/);
  if (colMembersMatch && req.method === 'PUT') {
    requirePermission(user, 'colegiados:manage');
    const colegiadoId = colMembersMatch[1];
    const col = db.prepare('SELECT id FROM colegiados WHERE id = ? AND is_active = 1').get(colegiadoId);
    if (!col) throw new AppError(404, 'Colegiado não encontrado.', 'NOT_FOUND');

    const body = await readJsonBody(req);
    const members = Array.isArray(body.members) ? body.members : [];
    const now = new Date().toISOString();

    db.prepare('DELETE FROM colegiado_members WHERE colegiado_id = ?').run(colegiadoId);
    const ins = db.prepare(`
      INSERT OR REPLACE INTO colegiado_members (colegiado_id, user_id, member_role, can_view_confidential, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const m of members) {
      if (!m?.userId) continue;
      const role = ['PRESIDENTE', 'HOMOLOGADOR', 'SECRETARIO', 'MEMBRO'].includes(m.memberRole) ? m.memberRole : 'MEMBRO';
      ins.run(colegiadoId, m.userId, role, m.canViewConfidential ? 1 : 0, now);
    }

    logAudit(db, { actor: user, action: 'COLEGIADO_MEMBERS_UPDATED', entityType: 'colegiado', entityId: colegiadoId, req, metadata: { count: members.length } });
    return sendJson(res, 200, { ok: true, colegiados: listColegiadosWithMembers(db) });
  }

  /* ================= USUÁRIOS (GESTÃO EXCLUSIVA TI_ADMIN) ================= */
  if (pathname === '/api/users' && req.method === 'GET') {
    requireAuth(user);
    const includeInactive = urlObj.searchParams.get('includeInactive') === '1' && user.permissions.includes('users:manage');
    const rows = db.prepare(`
      SELECT
        u.id, u.username, u.email, u.full_name, u.phone, u.is_active, u.created_at,
        u.sector_id, s.name AS sector_name,
        u.job_role_id, jr.name AS job_role_name,
        u.access_profile_id, ap.code AS profile_code, ap.name AS profile_name
      FROM users u
      JOIN access_profiles ap ON ap.id = u.access_profile_id
      LEFT JOIN sectors s ON s.id = u.sector_id
      LEFT JOIN job_roles jr ON jr.id = u.job_role_id
      ${includeInactive ? '' : 'WHERE u.is_active = 1'}
      ORDER BY u.full_name
    `).all();

    return sendJson(res, 200, {
      ok: true,
      users: rows.map(r => ({
        id: r.id,
        username: r.username,
        email: r.email,
        fullName: r.full_name,
        phone: r.phone,
        isActive: Boolean(r.is_active),
        sectorId: r.sector_id || '',
        sectorName: r.sector_name || 'Geral',
        jobRoleId: r.job_role_id || '',
        jobRoleName: r.job_role_name || 'Membro',
        profileId: r.access_profile_id,
        profileCode: r.profile_code,
        profileName: r.profile_name,
        createdAt: r.created_at
      }))
    });
  }

  if (pathname === '/api/users' && req.method === 'POST') {
    requirePermission(user, 'users:manage', 'Somente o perfil TI (Administrador) pode cadastrar novos usuários.');
    const body = await readJsonBody(req);
    const fullName = String(body.fullName || body.nome || '').trim();
    const username = String(body.username || body.user || '').trim().toLowerCase();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || body.telefone || '').trim();
    const sectorId = String(body.sectorId || '').trim();
    const jobRoleId = String(body.jobRoleId || '').trim();
    const profileCodeOrId = String(body.profileCode || body.profileId || 'PARTICIPANTE').trim();
    const password = String(body.password || '');

    if (!fullName || !username || !email || !password) {
      throw new AppError(400, 'Preencha nome completo, usuário, e-mail e senha inicial.', 'VALIDATION_ERROR');
    }
    if (!/^[a-z0-9._-]{3,}$/.test(username)) {
      throw new AppError(400, 'Usuário inválido (mín. 3 caracteres: letras, números, ponto, hífen ou sublinhado).', 'VALIDATION_ERROR');
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      throw new AppError(400, 'E-mail inválido.', 'VALIDATION_ERROR');
    }
    if (password.length < 8) {
      throw new AppError(400, 'A senha deve ter no mínimo 8 caracteres.', 'WEAK_PASSWORD');
    }

    const prof = db.prepare('SELECT id, code, name FROM access_profiles WHERE id = ? OR code = ?').get(profileCodeOrId, profileCodeOrId);
    if (!prof) throw new AppError(400, 'Perfil RBAC inválido.', 'VALIDATION_ERROR');

    const now = new Date().toISOString();
    const id = generateId('usr');
    db.prepare(`
      INSERT INTO users (
        id, username, email, full_name, phone, password_hash,
        sector_id, job_role_id, access_profile_id, is_active, must_change_password, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
    `).run(id, username, email, fullName, phone, hashPassword(password), sectorId || null, jobRoleId || null, prof.id, now, now);

    logAudit(db, {
      actor: user,
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: id,
      req,
      metadata: { username, email, profileCode: prof.code, sectorId, jobRoleId }
    });

    return sendJson(res, 201, { ok: true, id });
  }

  const userMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
  if (userMatch && req.method === 'PUT') {
    requirePermission(user, 'users:manage', 'Somente o perfil TI (Administrador) pode editar usuários e perfis.');
    const targetId = userMatch[1];
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
    if (!existing) throw new AppError(404, 'Usuário não encontrado.', 'NOT_FOUND');

    const body = await readJsonBody(req);
    const fullName = String(body.fullName ?? existing.full_name).trim();
    const email = String(body.email ?? existing.email).trim().toLowerCase();
    const phone = String(body.phone ?? existing.phone).trim();
    const sectorId = body.sectorId !== undefined ? (body.sectorId || null) : existing.sector_id;
    const jobRoleId = body.jobRoleId !== undefined ? (body.jobRoleId || null) : existing.job_role_id;
    let profileId = existing.access_profile_id;
    if (body.profileCode || body.profileId) {
      const prof = db.prepare('SELECT id FROM access_profiles WHERE id = ? OR code = ?')
        .get(body.profileCode || body.profileId, body.profileCode || body.profileId);
      if (!prof) throw new AppError(400, 'Perfil RBAC inválido.', 'VALIDATION_ERROR');
      profileId = prof.id;
    }
    const isActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active;
    if (targetId === user.id && !isActive) {
      throw new AppError(400, 'Você não pode desativar a própria conta de administrador.', 'VALIDATION_ERROR');
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE users
      SET full_name = ?, email = ?, phone = ?, sector_id = ?, job_role_id = ?, access_profile_id = ?, is_active = ?, updated_at = ?
      WHERE id = ?
    `).run(fullName, email, phone, sectorId, jobRoleId, profileId, isActive, now, targetId);

    if (body.newPassword) {
      if (String(body.newPassword).length < 8) {
        throw new AppError(400, 'A nova senha deve ter no mínimo 8 caracteres.', 'WEAK_PASSWORD');
      }
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
        .run(hashPassword(body.newPassword), now, targetId);
    }
    if (!isActive) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    }

    logAudit(db, {
      actor: user,
      action: 'USER_UPDATED',
      entityType: 'user',
      entityId: targetId,
      req,
      metadata: { email, profileId, isActive }
    });
    return sendJson(res, 200, { ok: true });
  }

  if (userMatch && req.method === 'DELETE') {
    requirePermission(user, 'users:manage', 'Somente o perfil TI (Administrador) pode desativar usuários.');
    const targetId = userMatch[1];
    if (targetId === user.id) throw new AppError(400, 'Você não pode desativar sua própria conta.', 'VALIDATION_ERROR');
    db.prepare('UPDATE users SET is_active = 0, updated_at = ? WHERE id = ?').run(new Date().toISOString(), targetId);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    logAudit(db, { actor: user, action: 'USER_DEACTIVATED', entityType: 'user', entityId: targetId, req });
    return sendJson(res, 200, { ok: true });
  }

  /* ================= CONFIGURAÇÃO DE E-MAIL E IA (EXCLUSIVO TI_ADMIN) ================= */
  if (pathname === '/api/admin/email/status' && req.method === 'GET') {
    requireAuth(user);
    const cfg = loadEnv();
    const configured = isSmtpConfigured(cfg);
    const isAdmin = user.permissions.includes('smtp:manage');
    return sendJson(res, 200, {
      ok: true,
      online: true,
      configured,
      mode: configured ? 'smtp' : 'ethereal',
      canManage: isAdmin,
      host: isAdmin ? cfg.SMTP_HOST : undefined,
      port: isAdmin ? (Number(cfg.SMTP_PORT) || 465) : undefined,
      secure: isAdmin ? cfg.SMTP_SECURE !== 'false' : undefined,
      user: isAdmin ? cfg.SMTP_USER : undefined,
      from: isAdmin ? cfg.SMTP_FROM : undefined
    });
  }

  if (pathname === '/api/admin/email/config' && req.method === 'POST') {
    requirePermission(user, 'smtp:manage', 'Somente TI (Administrador) pode alterar a configuração SMTP.');
    const body = await readJsonBody(req);
    const current = loadEnv();
    const patch = body.clear
      ? { SMTP_USER: '', SMTP_PASS: '', SMTP_FROM: '' }
      : {
          SMTP_HOST: (body.host || current.SMTP_HOST || 'smtp.gmail.com').trim(),
          SMTP_PORT: String(body.port || current.SMTP_PORT || '465'),
          SMTP_SECURE: body.secure === false ? 'false' : 'true',
          SMTP_USER: (body.user ?? current.SMTP_USER).trim(),
          SMTP_PASS: body.pass ? String(body.pass).trim() : current.SMTP_PASS,
          SMTP_FROM: (body.from ?? current.SMTP_FROM).trim()
        };

    const updated = saveEnvPatch(patch);
    if (body.verify && isSmtpConfigured(updated)) {
      try {
        const { transporter } = await getTransporter(updated, false);
        await transporter.verify();
      } catch (err) {
        throw new AppError(400, friendlySmtpError(err), 'SMTP_VERIFY_FAILED');
      }
    }

    logAudit(db, { actor: user, action: 'SMTP_CONFIG_UPDATED', entityType: 'config', entityId: 'smtp', req, metadata: { host: updated.SMTP_HOST, configured: isSmtpConfigured(updated) } });
    return sendJson(res, 200, {
      ok: true,
      configured: isSmtpConfigured(updated),
      mode: isSmtpConfigured(updated) ? 'smtp' : 'ethereal',
      user: updated.SMTP_USER,
      host: updated.SMTP_HOST
    });
  }

  if (pathname === '/api/admin/email/test' && req.method === 'POST') {
    requirePermission(user, 'smtp:manage', 'Somente TI (Administrador) pode disparar testes SMTP.');
    const body = await readJsonBody(req);
    const to = String(body.to || '').trim();
    if (!/^\S+@\S+\.\S+$/.test(to)) throw new AppError(400, 'Informe um e-mail de destino válido.', 'VALIDATION_ERROR');

    const today = new Date();
    const pad = n => String(n).padStart(2, '0');
    const sampleMeeting = {
      id: 'teste_' + Date.now(),
      title: 'Reunião de Teste do SIGAR',
      meeting_date: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`,
      meeting_time: `${pad((today.getHours() + 1) % 24)}:00`,
      duration_minutes: 30,
      modality: 'Online',
      location_or_link: 'Sala Virtual UNI-CET',
      agenda: 'Teste automatizado do servidor SMTP do SIGAR.'
    };
    const result = await sendMeetingEmail(db, {
      type: body.type === 'cancelamento' ? 'cancelamento' : 'convocacao',
      meeting: sampleMeeting,
      recipients: [to],
      customMessage: 'Se você recebeu este e-mail, o serviço de notificações do SIGAR está ativo.',
      senderName: user.fullName,
      sentBy: user.id,
      forceEthereal: body.mode === 'ethereal'
    });
    if (!result.ok) throw new AppError(500, result.error || 'Falha ao enviar teste.', 'SMTP_ERROR');
    return sendJson(res, 200, result);
  }

  if (pathname === '/api/admin/ai/config' && req.method === 'GET') {
    requirePermission(user, 'smtp:manage');
    const cfg = loadEnv();
    return sendJson(res, 200, {
      ok: true,
      provider: cfg.AI_PROVIDER || 'mock',
      geminiConfigured: Boolean(cfg.GEMINI_API_KEY),
      geminiModel: cfg.GEMINI_MODEL,
      openaiConfigured: Boolean(cfg.OPENAI_API_KEY),
      openaiTranscribeModel: cfg.OPENAI_TRANSCRIBE_MODEL,
      openaiChatModel: cfg.OPENAI_CHAT_MODEL
    });
  }

  if (pathname === '/api/admin/ai/config' && req.method === 'POST') {
    requirePermission(user, 'smtp:manage');
    const body = await readJsonBody(req);
    const provider = ['mock', 'gemini', 'openai'].includes(body.provider) ? body.provider : 'mock';
    const patch = { AI_PROVIDER: provider };
    if (body.geminiApiKey !== undefined && String(body.geminiApiKey).trim()) patch.GEMINI_API_KEY = String(body.geminiApiKey).trim();
    if (body.geminiModel) patch.GEMINI_MODEL = String(body.geminiModel).trim();
    if (body.openaiApiKey !== undefined && String(body.openaiApiKey).trim()) patch.OPENAI_API_KEY = String(body.openaiApiKey).trim();
    if (body.openaiChatModel) patch.OPENAI_CHAT_MODEL = String(body.openaiChatModel).trim();
    const updated = saveEnvPatch(patch);
    logAudit(db, { actor: user, action: 'AI_CONFIG_UPDATED', entityType: 'config', entityId: 'ai', req, metadata: { provider: updated.AI_PROVIDER } });
    return sendJson(res, 200, { ok: true, provider: updated.AI_PROVIDER });
  }

  /* ================= AUDITORIA (RNF002) ================= */
  if (pathname === '/api/admin/audit-logs' && req.method === 'GET') {
    requirePermission(user, 'audit:read');
    const limit = Math.min(200, Math.max(10, Number(urlObj.searchParams.get('limit')) || 80));
    const action = urlObj.searchParams.get('action') || '';
    const rows = action
      ? db.prepare('SELECT * FROM audit_logs WHERE action = ? ORDER BY created_at DESC LIMIT ?').all(action, limit)
      : db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?').all(limit);

    return sendJson(res, 200, {
      ok: true,
      logs: rows.map(r => ({
        id: r.id,
        actorUserId: r.actor_user_id,
        actorUsername: r.actor_username,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        ipAddress: r.ip_address,
        metadata: (() => { try { return JSON.parse(r.metadata_json || '{}'); } catch { return {}; } })(),
        createdAt: r.created_at
      }))
    });
  }

  return false;
}

module.exports = { handleAdminRoutes, listSectorsWithRoles, listColegiadosWithMembers };
