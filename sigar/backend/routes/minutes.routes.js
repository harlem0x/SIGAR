/* SIGAR – Rotas do MOD-03 (IA + Revisão/Homologação RN005) e MOD-04 (Assinatura Eletrônica, SHA-256, Bloqueio RN007 e Contestação) */
const {
  verifyPassword, sha256String, generateId, generateOtpCode, generateVerificationCode, canonicalMinutePayload
} = require('../utils/crypto');
const { AppError, checkRateLimit, getClientIp, getUserAgent, sendJson, readJsonBody } = require('../utils/http');
const { requireAuth, evaluateMeetingAccess, getVisibleMeetingOrThrow } = require('../services/authService');
const { logAudit } = require('../services/auditService');
const { buildFormalHeader, executeAiJob } = require('../services/aiService');
const { sendMeetingEmail, sendSecurityCodeEmail } = require('../services/emailService');
const { createNotificationsForUsers } = require('./meetings.routes');
const { loadEnv } = require('../config/env');

function loadFullMinute(db, meeting, access) {
  const minute = db.prepare('SELECT * FROM minutes WHERE meeting_id = ?').get(meeting.id);
  const transcripts = db.prepare('SELECT * FROM transcripts WHERE meeting_id = ? ORDER BY created_at DESC LIMIT 3').all(meeting.id);
  const jobs = db.prepare('SELECT * FROM ai_jobs WHERE meeting_id = ? ORDER BY created_at DESC LIMIT 5').all(meeting.id);

  if (!minute) {
    return { minute: null, transcripts, jobs, access };
  }

  const versions = db.prepare(`
    SELECT mv.*, u.full_name AS author_name
    FROM minute_versions mv
    JOIN users u ON u.id = mv.created_by
    WHERE mv.minute_id = ?
    ORDER BY mv.version_number DESC
  `).all(minute.id);

  const currentVersion = versions.find(v => v.version_number === minute.current_version_num) || versions[0];

  const signatures = currentVersion
    ? db.prepare('SELECT * FROM minute_signatures WHERE minute_version_id = ? ORDER BY signed_at ASC').all(currentVersion.id)
    : [];

  const contestations = db.prepare(`
    SELECT mc.*, u.full_name AS user_name
    FROM minute_contestations mc
    JOIN users u ON u.id = mc.user_id
    WHERE mc.minute_id = ?
    ORDER BY mc.created_at DESC
  `).all(minute.id);

  const requiredSigners = db.prepare(`
    SELECT mp.user_id, u.full_name, u.email, jr.name AS job_role_name
    FROM meeting_participants mp
    JOIN users u ON u.id = mp.user_id
    LEFT JOIN job_roles jr ON jr.id = u.job_role_id
    WHERE mp.meeting_id = ? AND mp.signature_required = 1 AND u.is_active = 1
    ORDER BY u.full_name
  `).all(meeting.id);

  const approver = minute.approved_by
    ? db.prepare('SELECT full_name FROM users WHERE id = ?').get(minute.approved_by)
    : null;

  return {
    minute: {
      id: minute.id,
      meetingId: minute.meeting_id,
      status: minute.status,
      currentVersionNum: minute.current_version_num,
      verificationCode: minute.verification_code,
      finalSha256: minute.final_sha256,
      approvedBy: minute.approved_by,
      approvedByName: approver?.full_name || null,
      approvedAt: minute.approved_at,
      lockedAt: minute.locked_at,
      updatedAt: minute.updated_at,
      currentVersion: currentVersion ? {
        id: currentVersion.id,
        versionNumber: currentVersion.version_number,
        source: currentVersion.source,
        header: (() => { try { return JSON.parse(currentVersion.header_json || '{}'); } catch { return {}; } })(),
        bodyContent: currentVersion.body_content,
        referrals: currentVersion.referrals,
        contentSha256: currentVersion.content_sha256,
        authorName: currentVersion.author_name,
        createdAt: currentVersion.created_at
      } : null,
      versionsCount: versions.length,
      requiredSigners: requiredSigners.map(s => {
        const sig = signatures.find(x => x.user_id === s.user_id && x.is_valid === 1);
        return {
          userId: s.user_id,
          fullName: s.full_name,
          jobRoleName: s.job_role_name || 'Membro',
          signed: Boolean(sig),
          signedAt: sig?.signed_at || null,
          authMethod: sig?.auth_method || null
        };
      }),
      signatures: signatures.map(s => ({
        id: s.id,
        userId: s.user_id,
        signerName: s.signer_name,
        signerRole: s.signer_role,
        authMethod: s.auth_method,
        ipAddress: s.ip_address,
        documentSha256: s.document_sha256,
        isValid: Boolean(s.is_valid),
        signedAt: s.signed_at
      })),
      contestations: contestations.map(c => ({
        id: c.id,
        userName: c.user_name,
        reason: c.reason,
        createdAt: c.created_at
      }))
    },
    transcripts: transcripts.map(t => ({
      id: t.id,
      provider: t.provider,
      rawText: t.raw_text,
      createdAt: t.created_at
    })),
    jobs: jobs.map(j => ({
      id: j.id,
      provider: j.provider,
      status: j.status,
      errorMessage: j.error_message,
      startedAt: j.started_at,
      finishedAt: j.finished_at,
      createdAt: j.created_at
    })),
    access
  };
}

function getMinuteWithMeeting(db, user, minuteId) {
  requireAuth(user);
  const minute = db.prepare('SELECT * FROM minutes WHERE id = ?').get(minuteId);
  if (!minute) throw new AppError(404, 'Ata não encontrada.', 'NOT_FOUND');
  const { meeting, access } = getVisibleMeetingOrThrow(db, user, minute.meeting_id);
  return { minute, meeting, access };
}

async function handleMinuteRoutes({ req, res, pathname, db, user }) {
  /* ================= ACERVO / LISTAGEM DE ATAS VISÍVEIS (RF009 + RN009) ================= */
  if (pathname === '/api/minutes' && req.method === 'GET') {
    requireAuth(user);
    const rows = db.prepare(`
      SELECT mn.*, m.title, m.meeting_date, m.meeting_time, m.colegiado_id, m.confidentiality_level,
             m.created_by, m.deleted_at, c.code AS colegiado_code, c.name AS colegiado_name, c.quorum_percent
      FROM minutes mn
      JOIN meetings m ON m.id = mn.meeting_id
      JOIN colegiados c ON c.id = m.colegiado_id
      WHERE m.deleted_at IS NULL
      ORDER BY mn.updated_at DESC
    `).all();

    const visible = rows.filter(r => evaluateMeetingAccess(db, user, {
      id: r.meeting_id,
      colegiado_id: r.colegiado_id,
      confidentiality_level: r.confidentiality_level,
      created_by: r.created_by,
      deleted_at: r.deleted_at
    }).canView);

    const items = visible.map(r => {
      const ver = db.prepare(`
        SELECT mv.body_content, mv.referrals, mv.source, mv.created_at, u.full_name AS author_name
        FROM minute_versions mv JOIN users u ON u.id = mv.created_by
        WHERE mv.minute_id = ? AND mv.version_number = ?
      `).get(r.id, r.current_version_num);

      return {
        id: r.id,
        meetingId: r.meeting_id,
        meetingTitle: r.title,
        meetingDate: r.meeting_date,
        meetingTime: r.meeting_time,
        colegiadoCode: r.colegiado_code,
        colegiadoName: r.colegiado_name,
        confidentialityLevel: r.confidentiality_level,
        status: r.status,
        version: r.current_version_num,
        verificationCode: r.verification_code,
        finalSha256: r.final_sha256,
        lockedAt: r.locked_at,
        updatedAt: r.updated_at,
        preview: ver ? ver.body_content.slice(0, 260) : '',
        authorName: ver?.author_name || ''
      };
    });

    return sendJson(res, 200, { ok: true, minutes: items });
  }

  /* ================= DISPARAR PROCESSAMENTO DE IA (MOD-03: RF006 / RF007) ================= */
  const aiProcMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/ai\/process$/);
  if (aiProcMatch && req.method === 'POST') {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, aiProcMatch[1]);
    if (!access.canEditMinute) {
      throw new AppError(403, 'Sem permissão para acionar processamento de IA nesta reunião.', 'FORBIDDEN');
    }
    const existingMin = db.prepare('SELECT status FROM minutes WHERE meeting_id = ?').get(meeting.id);
    if (existingMin && ['HOMOLOGADA', 'EM_ASSINATURA', 'ASSINADA_BLOQUEADA'].includes(existingMin.status)) {
      throw new AppError(423, 'Ata já homologada ou assinada não pode ser regerada pela IA.', 'IMMUTABLE_RECORD');
    }

    const body = await readJsonBody(req);
    const audio = body.audioId
      ? db.prepare('SELECT * FROM meeting_audios WHERE id = ? AND meeting_id = ?').get(body.audioId, meeting.id)
      : db.prepare('SELECT * FROM meeting_audios WHERE meeting_id = ? ORDER BY created_at DESC LIMIT 1').get(meeting.id);

    const cfg = loadEnv();
    const jobId = generateId('aij');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO ai_jobs (id, meeting_id, audio_id, provider, status, requested_by, created_at)
      VALUES (?, ?, ?, ?, 'PENDING', ?, ?)
    `).run(jobId, meeting.id, audio?.id || null, cfg.AI_PROVIDER || 'mock', user.id, now);

    const result = await executeAiJob(db, { jobId, meeting, audio, actor: user, req });
    const full = loadFullMinute(db, meeting, access);
    return sendJson(res, 200, { ok: true, job: result, ...full });
  }

  /* ================= STATUS DE IA ================= */
  const aiStatusMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/ai\/status$/);
  if (aiStatusMatch && req.method === 'GET') {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, aiStatusMatch[1]);
    const full = loadFullMinute(db, meeting, access);
    return sendJson(res, 200, { ok: true, jobs: full.jobs, transcripts: full.transcripts });
  }

  /* ================= CONSULTAR ATA DA REUNIÃO ================= */
  const meetMinMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/minute$/);
  if (meetMinMatch && req.method === 'GET') {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, meetMinMatch[1]);
    const full = loadFullMinute(db, meeting, access);
    return sendJson(res, 200, { ok: true, ...full });
  }

  /* ================= CRIAR / SALVAR REVISÃO HUMANA DA ATA (RF008 / RN005 / RN012) ================= */
  if (meetMinMatch && (req.method === 'POST' || req.method === 'PUT')) {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, meetMinMatch[1]);
    if (!access.canEditMinute) {
      throw new AppError(403, 'Sem permissão para redigir ou revisar a ata desta reunião.', 'FORBIDDEN');
    }

    const body = await readJsonBody(req);
    const bodyContent = String(body.bodyContent || body.conteudo || '').trim();
    const referrals = String(body.referrals || body.encaminhamentos || '').trim();
    if (!bodyContent) throw new AppError(400, 'O texto da ata não pode ficar vazio.', 'VALIDATION_ERROR');

    let minute = db.prepare('SELECT * FROM minutes WHERE meeting_id = ?').get(meeting.id);
    if (minute && ['HOMOLOGADA', 'EM_ASSINATURA', 'ASSINADA_BLOQUEADA'].includes(minute.status)) {
      throw new AppError(423, 'RN007: Ata homologada ou em ciclo de assinatura/bloqueada não pode ser editada.', 'IMMUTABLE_RECORD');
    }

    const participants = db.prepare(`
      SELECT mp.user_id, mp.attendance_status, u.full_name, jr.name AS job_role_name
      FROM meeting_participants mp
      JOIN users u ON u.id = mp.user_id
      LEFT JOIN job_roles jr ON jr.id = u.job_role_id
      WHERE mp.meeting_id = ?
      ORDER BY u.full_name
    `).all(meeting.id);

    const header = buildFormalHeader(meeting, participants);
    const colegiado = { id: meeting.colegiado_id, code: meeting.colegiado_code, name: meeting.colegiado_name };
    const now = new Date().toISOString();

    if (!minute) {
      const minuteId = generateId('min');
      const canonical = canonicalMinutePayload({ meeting, colegiado, versionNumber: 1, header, bodyContent, referrals, attendance: participants });
      db.prepare(`
        INSERT INTO minutes (id, meeting_id, status, current_version_num, created_at, updated_at)
        VALUES (?, ?, 'EM_REVISAO', 1, ?, ?)
      `).run(minuteId, meeting.id, now, now);
      db.prepare(`
        INSERT INTO minute_versions (
          id, minute_id, version_number, source, header_json, body_content, referrals, content_sha256, created_by, created_at
        ) VALUES (?, ?, 1, 'HUMANO', ?, ?, ?, ?, ?, ?)
      `).run(generateId('mv'), minuteId, JSON.stringify(header), bodyContent, referrals, sha256String(canonical), user.id, now);
      minute = { id: minuteId, current_version_num: 1 };
    } else {
      // Se estava em RASCUNHO_IA, cria nova versão HUMANO em EM_REVISAO; se já em EM_REVISAO, atualiza a versão atual
      if (minute.status === 'RASCUNHO_IA') {
        const nextVer = minute.current_version_num + 1;
        const canonical = canonicalMinutePayload({ meeting, colegiado, versionNumber: nextVer, header, bodyContent, referrals, attendance: participants });
        db.prepare("UPDATE minutes SET status = 'EM_REVISAO', current_version_num = ?, updated_at = ? WHERE id = ?")
          .run(nextVer, now, minute.id);
        db.prepare(`
          INSERT INTO minute_versions (
            id, minute_id, version_number, source, header_json, body_content, referrals, content_sha256, created_by, created_at
          ) VALUES (?, ?, ?, 'HUMANO', ?, ?, ?, ?, ?, ?)
        `).run(generateId('mv'), minute.id, nextVer, JSON.stringify(header), bodyContent, referrals, sha256String(canonical), user.id, now);
      } else {
        const canonical = canonicalMinutePayload({
          meeting, colegiado, versionNumber: minute.current_version_num, header, bodyContent, referrals, attendance: participants
        });
        db.prepare(`
          UPDATE minute_versions
          SET header_json = ?, body_content = ?, referrals = ?, content_sha256 = ?
          WHERE minute_id = ? AND version_number = ?
        `).run(JSON.stringify(header), bodyContent, referrals, sha256String(canonical), minute.id, minute.current_version_num);
        db.prepare('UPDATE minutes SET updated_at = ? WHERE id = ?').run(now, minute.id);
      }
    }

    logAudit(db, {
      actor: user,
      action: 'MINUTE_HUMAN_REVISED',
      entityType: 'minute',
      entityId: minute.id,
      req,
      metadata: { meetingId: meeting.id }
    });

    return sendJson(res, 200, { ok: true, ...loadFullMinute(db, meeting, access) });
  }

  /* ================= EDIÇÃO DIRETA POR MINUTE ID (BLOQUEADA PÓS-HOMOLOGAÇÃO/ASSINATURA) ================= */
  const minEditMatch = pathname.match(/^\/api\/minutes\/([^/]+)$/);
  if (minEditMatch && req.method === 'PUT') {
    const { minute, meeting, access } = getMinuteWithMeeting(db, user, minEditMatch[1]);
    if (!access.canEditMinute) throw new AppError(403, 'Sem permissão para editar esta ata.', 'FORBIDDEN');
    if (['HOMOLOGADA', 'EM_ASSINATURA', 'ASSINADA_BLOQUEADA'].includes(minute.status) || minute.locked_at) {
      throw new AppError(423, 'RN007: Ata homologada ou assinada está bloqueada contra edições.', 'IMMUTABLE_RECORD');
    }
    // Delega salvamento reaproveitando lógica
    req.url = `/api/meetings/${meeting.id}/minute`;
    return handleMinuteRoutes({ req, res, pathname: `/api/meetings/${meeting.id}/minute`, db, user });
  }

  /* ================= HOMOLOGAÇÃO HUMANA OBRIGATÓRIA (RF008, RN005, 08-pendencias §2.1) ================= */
  const approveMatch = pathname.match(/^\/api\/minutes\/([^/]+)\/approve$/);
  if (approveMatch && req.method === 'POST') {
    const { minute, meeting, access } = getMinuteWithMeeting(db, user, approveMatch[1]);
    if (!access.canApproveMinute) {
      throw new AppError(403, 'Apenas o homologador do colegiado (Presidente/Pró-Reitor/Reitoria) pode homologar esta ata.', 'FORBIDDEN');
    }
    if (minute.status === 'RASCUNHO_IA') {
      throw new AppError(409, 'RN005: O rascunho gerado por IA precisa passar por revisão humana (salvar revisão) antes da homologação.', 'HUMAN_REVIEW_REQUIRED');
    }
    if (minute.status !== 'EM_REVISAO') {
      throw new AppError(409, `A ata no estado "${minute.status}" não pode ser homologada novamente.`, 'INVALID_STATE');
    }

    const currentVer = db.prepare('SELECT * FROM minute_versions WHERE minute_id = ? AND version_number = ?')
      .get(minute.id, minute.current_version_num);
    if (!currentVer) throw new AppError(500, 'Versão da ata não encontrada.', 'INTERNAL_ERROR');

    const participants = db.prepare(`
      SELECT mp.user_id, mp.attendance_status, u.full_name, u.email
      FROM meeting_participants mp JOIN users u ON u.id = mp.user_id
      WHERE mp.meeting_id = ? ORDER BY u.full_name
    `).all(meeting.id);

    const colegiado = { id: meeting.colegiado_id, code: meeting.colegiado_code, name: meeting.colegiado_name };
    const header = (() => { try { return JSON.parse(currentVer.header_json || '{}'); } catch { return {}; } })();
    const canonical = canonicalMinutePayload({
      meeting, colegiado, versionNumber: currentVer.version_number, header,
      bodyContent: currentVer.body_content, referrals: currentVer.referrals, attendance: participants
    });
    const finalSha256 = sha256String(canonical);
    const verificationCode = minute.verification_code || generateVerificationCode();
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE minutes
      SET status = 'EM_ASSINATURA', verification_code = ?, final_sha256 = ?,
          approved_by = ?, approved_at = ?, updated_at = ?
      WHERE id = ?
    `).run(verificationCode, finalSha256, user.id, now, now, minute.id);

    // Notifica signatários
    const signers = db.prepare(`
      SELECT mp.user_id, u.email
      FROM meeting_participants mp JOIN users u ON u.id = mp.user_id
      WHERE mp.meeting_id = ? AND mp.signature_required = 1 AND u.is_active = 1
    `).all(meeting.id);

    createNotificationsForUsers(db, {
      meetingId: meeting.id,
      userIds: signers.map(s => s.user_id),
      type: 'ata_assinatura',
      title: `Ata liberada para assinatura: ${meeting.title}`,
      message: `A ata foi homologada por ${user.fullName} (SHA-256: ${finalSha256.slice(0, 16)}...). Acesse o SIGAR para assinar eletronicamente.`,
      actor: user
    });

    await sendMeetingEmail(db, {
      type: 'ata_assinatura',
      meeting,
      recipients: signers,
      customMessage: `A ata oficial foi homologada por ${user.fullName} e está disponível para assinatura eletrônica.\nCódigo de verificação: ${verificationCode}`,
      senderName: user.fullName,
      sentBy: user.id
    });

    logAudit(db, {
      actor: user,
      action: 'MINUTE_APPROVED_FOR_SIGNATURE',
      entityType: 'minute',
      entityId: minute.id,
      req,
      metadata: { version: currentVer.version_number, finalSha256, verificationCode }
    });

    return sendJson(res, 200, { ok: true, ...loadFullMinute(db, meeting, access) });
  }

  /* ================= DESAFIO OTP POR E-MAIL PARA ASSINATURA (RF011 / RN006) ================= */
  const chalMatch = pathname.match(/^\/api\/minutes\/([^/]+)\/signatures\/challenge$/);
  if (chalMatch && req.method === 'POST') {
    checkRateLimit(`otp:${user?.id || getClientIp(req)}`, 8, 10 * 60 * 1000);
    const { minute, meeting, access } = getMinuteWithMeeting(db, user, chalMatch[1]);
    if (!access.canSignMinute) throw new AppError(403, 'Você não consta como signatário desta ata.', 'FORBIDDEN');
    if (minute.status !== 'EM_ASSINATURA') throw new AppError(409, 'Esta ata não está aberta para assinaturas.', 'INVALID_STATE');

    const code = generateOtpCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
    db.prepare(`
      INSERT INTO signature_challenges (id, minute_id, user_id, code_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(generateId('otp'), minute.id, user.id, sha256String(code), expiresAt, now.toISOString());

    const mailRes = await sendSecurityCodeEmail(db, {
      to: user.email,
      subject: `[SIGAR UNI-CET] Código de Assinatura Eletrônica — ${meeting.title}`,
      headline: 'Código de Confirmação de Assinatura',
      codeOrLink: code,
      detail: `Use este código de 6 dígitos para assinar eletronicamente a ata da reunião "${meeting.title}" (SHA-256: ${minute.final_sha256.slice(0, 16)}...):`,
      type: 'otp_assinatura',
      meetingId: meeting.id,
      sentBy: user.id
    });

    logAudit(db, { actor: user, action: 'SIGNATURE_OTP_ISSUED', entityType: 'minute', entityId: minute.id, req });
    const payload = {
      ok: true,
      expiresInMinutes: 10,
      emailMode: mailRes.mode || 'unknown',
      previewUrl: mailRes.previewUrl || null
    };
    if (process.env.SIGAR_EXPOSE_TEST_OTP === '1') {
      payload.testOtpCode = code;
    }
    return sendJson(res, 200, payload);
  }

  /* ================= ASSINAR ATA ELETRONICAMENTE (RF011, RF012, RF013, RN006, RN007) ================= */
  const signMatch = pathname.match(/^\/api\/minutes\/([^/]+)\/signatures$/);
  if (signMatch && req.method === 'POST') {
    const { minute, meeting, access } = getMinuteWithMeeting(db, user, signMatch[1]);
    if (!access.canSignMinute) throw new AppError(403, 'Você não consta como signatário obrigatório desta ata.', 'FORBIDDEN');
    if (minute.status !== 'EM_ASSINATURA') {
      throw new AppError(409, 'Esta ata não está disponível para assinatura no momento.', 'INVALID_STATE');
    }

    const body = await readJsonBody(req);
    const method = String(body.method || 'PASSWORD').toUpperCase();
    if (!['PASSWORD', 'EMAIL_OTP'].includes(method)) {
      throw new AppError(400, 'Método de autenticação inválido. Use PASSWORD ou EMAIL_OTP.', 'VALIDATION_ERROR');
    }

    if (method === 'PASSWORD') {
      const pw = String(body.password || '');
      const uRow = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
      if (!verifyPassword(pw, uRow.password_hash)) {
        logAudit(db, { actor: user, action: 'SIGNATURE_AUTH_FAILED', entityType: 'minute', entityId: minute.id, req, metadata: { method } });
        throw new AppError(401, 'Senha incorreta para confirmação de identidade da assinatura.', 'INVALID_PASSWORD');
      }
    } else {
      const otp = String(body.otpCode || '').trim();
      const ch = db.prepare(`
        SELECT id, expires_at, used_at
        FROM signature_challenges
        WHERE minute_id = ? AND user_id = ? AND code_hash = ?
        ORDER BY created_at DESC LIMIT 1
      `).get(minute.id, user.id, sha256String(otp));

      if (!ch || ch.used_at || new Date(ch.expires_at).getTime() <= Date.now()) {
        logAudit(db, { actor: user, action: 'SIGNATURE_AUTH_FAILED', entityType: 'minute', entityId: minute.id, req, metadata: { method } });
        throw new AppError(401, 'Código OTP inválido ou expirado. Solicite um novo código.', 'INVALID_OTP');
      }
      db.prepare('UPDATE signature_challenges SET used_at = ? WHERE id = ?').run(new Date().toISOString(), ch.id);
    }

    const currentVer = db.prepare('SELECT * FROM minute_versions WHERE minute_id = ? AND version_number = ?')
      .get(minute.id, minute.current_version_num);
    const already = db.prepare('SELECT id FROM minute_signatures WHERE minute_version_id = ? AND user_id = ? AND is_valid = 1')
      .get(currentVer.id, user.id);
    if (already) throw new AppError(409, 'Você já assinou esta versão da ata.', 'ALREADY_SIGNED');

    const now = new Date().toISOString();
    const ip = getClientIp(req);
    const ua = getUserAgent(req);
    const sigId = generateId('sig');

    db.prepare(`
      INSERT INTO minute_signatures (
        id, minute_id, minute_version_id, user_id, signer_name, signer_role,
        auth_method, ip_address, user_agent, document_sha256, is_valid, signed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      sigId, minute.id, currentVer.id, user.id, user.fullName,
      `${user.jobRoleName} • ${user.sectorName}`,
      method, ip, ua, minute.final_sha256, now
    );

    logAudit(db, {
      actor: user,
      action: 'MINUTE_SIGNED',
      entityType: 'minute',
      entityId: minute.id,
      req,
      metadata: { signatureId: sigId, method, documentSha256: minute.final_sha256, version: currentVer.version_number }
    });

    // Verifica se todos os signatários obrigatórios já assinaram -> Bloqueio definitivo (RF013 / RN007)
    const reqCount = db.prepare(`
      SELECT COUNT(*) AS cnt FROM meeting_participants mp JOIN users u ON u.id = mp.user_id
      WHERE mp.meeting_id = ? AND mp.signature_required = 1 AND u.is_active = 1
    `).get(meeting.id).cnt;
    const validSigCount = db.prepare(
      'SELECT COUNT(*) AS cnt FROM minute_signatures WHERE minute_version_id = ? AND is_valid = 1'
    ).get(currentVer.id).cnt;

    let lockedNow = false;
    if (reqCount > 0 && validSigCount >= reqCount) {
      db.prepare("UPDATE minutes SET status = 'ASSINADA_BLOQUEADA', locked_at = ?, updated_at = ? WHERE id = ?")
        .run(now, now, minute.id);
      db.prepare("UPDATE meetings SET status = 'REALIZADA', updated_at = ? WHERE id = ? AND status != 'CANCELADA'")
        .run(now, meeting.id);
      lockedNow = true;
      logAudit(db, {
        actor: user,
        action: 'MINUTE_LOCKED_PERMANENTLY',
        entityType: 'minute',
        entityId: minute.id,
        req,
        metadata: { finalSha256: minute.final_sha256, verificationCode: minute.verification_code, totalSignatures: validSigCount }
      });
    }

    return sendJson(res, 200, { ok: true, lockedNow, ...loadFullMinute(db, meeting, access) });
  }

  /* ================= CONTESTAÇÃO DE ATA (08-pendencias §1.3) ================= */
  const contestMatch = pathname.match(/^\/api\/minutes\/([^/]+)\/contest$/);
  if (contestMatch && req.method === 'POST') {
    const { minute, meeting, access } = getMinuteWithMeeting(db, user, contestMatch[1]);
    if (!access.canSignMinute) throw new AppError(403, 'Apenas signatários convocados podem contestar esta ata.', 'FORBIDDEN');
    if (minute.status !== 'EM_ASSINATURA') {
      throw new AppError(409, 'A contestação só é permitida enquanto a ata está em ciclo de assinatura (antes do bloqueio definitivo).', 'INVALID_STATE');
    }

    const body = await readJsonBody(req);
    const reason = String(body.reason || '').trim();
    if (reason.length < 10) {
      throw new AppError(400, 'Descreva o motivo da contestação com pelo menos 10 caracteres.', 'VALIDATION_ERROR');
    }

    const currentVer = db.prepare('SELECT * FROM minute_versions WHERE minute_id = ? AND version_number = ?')
      .get(minute.id, minute.current_version_num);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO minute_contestations (id, minute_id, minute_version_id, user_id, reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(generateId('cnt'), minute.id, currentVer.id, user.id, reason, now);

    // Invalida assinaturas anteriores da versão contestada
    db.prepare('UPDATE minute_signatures SET is_valid = 0, invalidated_reason = ? WHERE minute_version_id = ? AND is_valid = 1')
      .run(`Invalidada por contestação de ${user.fullName}`, currentVer.id);

    // Cria nova versão v+1 e reabre em EM_REVISAO
    const nextVer = minute.current_version_num + 1;
    db.prepare(`
      INSERT INTO minute_versions (
        id, minute_id, version_number, source, header_json, body_content, referrals, content_sha256, created_by, created_at
      ) VALUES (?, ?, ?, 'CONTESTACAO', ?, ?, ?, ?, ?, ?)
    `).run(
      generateId('mv'), minute.id, nextVer, currentVer.header_json,
      currentVer.body_content, currentVer.referrals, currentVer.content_sha256, user.id, now
    );

    db.prepare(`
      UPDATE minutes
      SET status = 'EM_REVISAO', current_version_num = ?, final_sha256 = NULL, approved_by = NULL, approved_at = NULL, updated_at = ?
      WHERE id = ?
    `).run(nextVer, now, minute.id);

    createNotificationsForUsers(db, {
      meetingId: meeting.id,
      userIds: [meeting.created_by],
      type: 'contestacao',
      title: `Ata contestada: ${meeting.title}`,
      message: `${user.fullName} contestou a ata (v${currentVer.version_number}): "${reason}". Nova versão v${nextVer} aberta para revisão.`,
      actor: user
    });

    logAudit(db, {
      actor: user,
      action: 'MINUTE_CONTESTED',
      entityType: 'minute',
      entityId: minute.id,
      req,
      metadata: { contestedVersion: currentVer.version_number, newVersion: nextVer, reason }
    });

    return sendJson(res, 200, { ok: true, ...loadFullMinute(db, meeting, access) });
  }

  return false;
}

module.exports = { handleMinuteRoutes };
