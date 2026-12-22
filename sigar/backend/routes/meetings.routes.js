/* SIGAR – Rotas do MOD-01 (Reuniões, Convocações Automáticas, Retificação RN011, RSVP, Notificações e Painel) */
const { generateId } = require('../utils/crypto');
const { AppError, sendJson, readJsonBody } = require('../utils/http');
const { requireAuth, requirePermission, evaluateMeetingAccess, getVisibleMeetingOrThrow } = require('../services/authService');
const { logAudit } = require('../services/auditService');
const { sendMeetingEmail } = require('../services/emailService');

function buildStartsAtISO(meetingDate, meetingTime) {
  return `${meetingDate}T${meetingTime || '09:00'}:00`;
}

function resolveParticipantUserIds(db, { colegiadoId, targetSectors = [], targetRoles = [], targetUsers = [], creatorId = null }) {
  const picked = new Set();
  if (creatorId) picked.add(creatorId);

  for (const uid of targetUsers) {
    if (uid) picked.add(uid);
  }

  if (targetSectors.length || targetRoles.length) {
    const activeUsers = db.prepare('SELECT id, sector_id, job_role_id FROM users WHERE is_active = 1').all();
    for (const u of activeUsers) {
      if (targetSectors.includes(u.sector_id)) picked.add(u.id);
      if (targetRoles.includes(`${u.sector_id}::${u.job_role_id}`)) picked.add(u.id);
    }
  }

  // Se nenhum alvo específico foi marcado, convoca os membros cadastrados do colegiado
  if (!targetSectors.length && !targetRoles.length && !targetUsers.length && colegiadoId) {
    const colMembers = db.prepare('SELECT user_id FROM colegiado_members WHERE colegiado_id = ?').all(colegiadoId);
    for (const m of colMembers) picked.add(m.user_id);
  }

  return [...picked];
}

function createNotificationsForUsers(db, { meetingId, userIds, type, title, message, actor }) {
  const now = new Date().toISOString();
  const ins = db.prepare(`
    INSERT INTO notifications (id, meeting_id, user_id, type, title, message, sent_by, sent_by_name, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);
  for (const uid of userIds) {
    ins.run(
      generateId('ntf'),
      meetingId || null,
      uid,
      type,
      title,
      message,
      actor?.id || null,
      actor?.fullName || 'SIGAR Automático',
      now
    );
  }
}

function formatMeetingRow(db, row, user) {
  const access = evaluateMeetingAccess(db, user, row);
  const participants = db.prepare(`
    SELECT mp.*, u.username, u.full_name, u.email, u.phone,
           s.name AS sector_name, jr.name AS job_role_name, ap.code AS profile_code
    FROM meeting_participants mp
    JOIN users u ON u.id = mp.user_id
    LEFT JOIN sectors s ON s.id = u.sector_id
    LEFT JOIN job_roles jr ON jr.id = u.job_role_id
    JOIN access_profiles ap ON ap.id = u.access_profile_id
    WHERE mp.meeting_id = ?
    ORDER BY u.full_name
  `).all(row.id);

  const audioCount = db.prepare('SELECT COUNT(*) AS cnt FROM meeting_audios WHERE meeting_id = ?').get(row.id).cnt;
  const attachmentCount = db.prepare('SELECT COUNT(*) AS cnt FROM meeting_attachments WHERE meeting_id = ?').get(row.id).cnt;
  const minute = db.prepare('SELECT id, status, current_version_num, verification_code, final_sha256, locked_at FROM minutes WHERE meeting_id = ?').get(row.id);
  const creator = db.prepare('SELECT full_name FROM users WHERE id = ?').get(row.created_by);

  return {
    id: row.id,
    colegiadoId: row.colegiado_id,
    colegiadoCode: row.colegiado_code,
    colegiadoName: row.colegiado_name,
    quorumPercent: row.quorum_percent,
    title: row.title,
    agenda: row.agenda,
    meetingDate: row.meeting_date,
    meetingTime: row.meeting_time,
    startsAt: row.starts_at,
    durationMinutes: row.duration_minutes,
    modality: row.modality,
    locationOrLink: row.location_or_link,
    confidentialityLevel: row.confidentiality_level,
    status: row.status,
    sessionMode: row.session_mode,
    quorumRequired: row.quorum_required,
    quorumPresent: row.quorum_present,
    quorumMet: Boolean(row.quorum_met),
    quorumNote: row.quorum_note,
    reminderLeadMinutes: row.reminder_lead_minutes,
    cancelReason: row.cancel_reason,
    targetSectors: (() => { try { return JSON.parse(row.target_sectors_json || '[]'); } catch { return []; } })(),
    targetRoles: (() => { try { return JSON.parse(row.target_roles_json || '[]'); } catch { return []; } })(),
    targetUsers: (() => { try { return JSON.parse(row.target_users_json || '[]'); } catch { return []; } })(),
    createdBy: row.created_by,
    createdByName: creator?.full_name || 'Sistema',
    createdAt: row.created_at,
    audioCount,
    attachmentCount,
    minute: minute ? {
      id: minute.id,
      status: minute.status,
      version: minute.current_version_num,
      verificationCode: minute.verification_code,
      finalSha256: minute.final_sha256,
      lockedAt: minute.locked_at
    } : null,
    access,
    participants: participants.map(p => ({
      id: p.id,
      userId: p.user_id,
      username: p.username,
      fullName: p.full_name,
      email: p.email,
      phone: p.phone,
      sectorName: p.sector_name || 'Geral',
      jobRoleName: p.job_role_name || 'Membro',
      profileCode: p.profile_code,
      roleInMeeting: p.role_in_meeting,
      rsvpStatus: p.rsvp_status,
      rsvpJustification: p.rsvp_justification,
      attendanceStatus: p.attendance_status,
      attendanceNote: p.attendance_note,
      signatureRequired: Boolean(p.signature_required)
    }))
  };
}

async function handleMeetingRoutes({ req, res, pathname, urlObj, db, user }) {
  /* ================= DASHBOARD ================= */
  if (pathname === '/api/dashboard' && req.method === 'GET') {
    requireAuth(user);
    const allMeetings = db.prepare(`
      SELECT m.*, c.code AS colegiado_code, c.name AS colegiado_name, c.quorum_percent
      FROM meetings m
      JOIN colegiados c ON c.id = m.colegiado_id
      WHERE m.deleted_at IS NULL
      ORDER BY m.starts_at ASC
    `).all();

    const visible = allMeetings.filter(m => evaluateMeetingAccess(db, user, m).canView);
    const upcoming = visible.filter(m => m.status === 'AGENDADA' || m.status === 'EM_ANDAMENTO');
    const realized = visible.filter(m => m.status === 'REALIZADA');
    const unreadNotifications = db.prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0').get(user.id).cnt;

    const pendingRsvp = db.prepare(`
      SELECT COUNT(*) AS cnt
      FROM meeting_participants mp
      JOIN meetings m ON m.id = mp.meeting_id
      WHERE mp.user_id = ? AND mp.rsvp_status = 'PENDENTE' AND m.status = 'AGENDADA' AND m.deleted_at IS NULL
    `).get(user.id).cnt;

    const pendingSignatures = db.prepare(`
      SELECT COUNT(*) AS cnt
      FROM minutes mn
      JOIN meetings m ON m.id = mn.meeting_id
      JOIN meeting_participants mp ON mp.meeting_id = m.id AND mp.user_id = ? AND mp.signature_required = 1
      JOIN minute_versions mv ON mv.minute_id = mn.id AND mv.version_number = mn.current_version_num
      LEFT JOIN minute_signatures ms ON ms.minute_version_id = mv.id AND ms.user_id = ? AND ms.is_valid = 1
      WHERE mn.status = 'EM_ASSINATURA' AND ms.id IS NULL AND m.deleted_at IS NULL
    `).get(user.id, user.id).cnt;

    const recentAudit = user.permissions.includes('audit:read')
      ? db.prepare('SELECT id, actor_username, action, entity_type, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 8').all()
      : db.prepare('SELECT id, actor_username, action, entity_type, created_at FROM audit_logs WHERE actor_user_id = ? ORDER BY created_at DESC LIMIT 8').all(user.id);

    return sendJson(res, 200, {
      ok: true,
      stats: {
        totalMeetings: visible.length,
        upcomingMeetings: upcoming.length,
        realizedMeetings: realized.length,
        unreadNotifications,
        pendingRsvp,
        pendingSignatures
      },
      upcoming: upcoming.slice(0, 5).map(m => formatMeetingRow(db, m, user)),
      recentActivities: recentAudit
    });
  }

  /* ================= LISTAR REUNIÕES (COM ABAC RN009) ================= */
  if (pathname === '/api/meetings' && req.method === 'GET') {
    requireAuth(user);
    const statusFilter = urlObj.searchParams.get('status') || '';
    const colFilter = urlObj.searchParams.get('colegiadoId') || '';
    const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();

    const rows = db.prepare(`
      SELECT m.*, c.code AS colegiado_code, c.name AS colegiado_name, c.quorum_percent
      FROM meetings m
      JOIN colegiados c ON c.id = m.colegiado_id
      WHERE m.deleted_at IS NULL
      ORDER BY m.starts_at ASC
    `).all();

    let items = rows
      .filter(m => evaluateMeetingAccess(db, user, m).canView)
      .map(m => formatMeetingRow(db, m, user));

    if (statusFilter && statusFilter !== 'todas') {
      items = items.filter(m => m.status === statusFilter);
    }
    if (colFilter && colFilter !== 'todos') {
      items = items.filter(m => m.colegiadoId === colFilter);
    }
    if (q) {
      items = items.filter(m => {
        const hay = `${m.title} ${m.agenda} ${m.locationOrLink} ${m.colegiadoName} ${m.colegiadoCode} ${m.participants.map(p => p.fullName).join(' ')}`.toLowerCase();
        return hay.includes(q);
      });
    }

    return sendJson(res, 200, { ok: true, meetings: items });
  }

  /* ================= CRIAR REUNIÃO (RF001, RF002, RN001, RN002) ================= */
  if (pathname === '/api/meetings' && req.method === 'POST') {
    requirePermission(user, 'meetings:create');
    const body = await readJsonBody(req);
    const title = String(body.title || body.titulo || '').trim();
    const meetingDate = String(body.meetingDate || body.data || '').trim();
    const meetingTime = String(body.meetingTime || body.hora || '').trim();
    const agenda = String(body.agenda || body.descricao || '').trim();
    const colegiadoId = String(body.colegiadoId || 'col_geral').trim();
    const durationMinutes = Math.min(480, Math.max(15, Number(body.durationMinutes || body.duracao) || 60));
    const modality = ['Presencial', 'Online', 'Híbrida'].includes(body.modality || body.modalidade)
      ? (body.modality || body.modalidade) : 'Presencial';
    const locationOrLink = String(body.locationOrLink || body.local || '').trim();
    const reminderLeadMinutes = Math.max(5, Number(body.reminderLeadMinutes || body.lembreteAntecedencia) || 30);

    // RN001: título/colegiado, data, horário, pauta e responsável obrigatórios
    if (!title || !meetingDate || !meetingTime || !agenda) {
      throw new AppError(400, 'RN001: Título, data, horário e pauta são obrigatórios para agendar uma reunião.', 'VALIDATION_ERROR');
    }

    const col = db.prepare('SELECT * FROM colegiados WHERE id = ? AND is_active = 1').get(colegiadoId);
    if (!col) throw new AppError(400, 'Colegiado inválido.', 'VALIDATION_ERROR');

    const confidentialityLevel = ['PUBLICA', 'RESTRITA_COLEGIADO', 'CONFIDENCIAL'].includes(body.confidentialityLevel)
      ? body.confidentialityLevel : col.default_confidentiality;

    const targetSectors = Array.isArray(body.targetSectors) ? body.targetSectors : [];
    const targetRoles = Array.isArray(body.targetRoles) ? body.targetRoles : [];
    const targetUsers = Array.isArray(body.targetUsers) ? body.targetUsers : [];

    const userIds = resolveParticipantUserIds(db, {
      colegiadoId: col.id,
      targetSectors,
      targetRoles,
      targetUsers,
      creatorId: user.id
    });

    const quorumRequired = Math.max(1, Math.ceil((userIds.length * col.quorum_percent) / 100));
    const now = new Date().toISOString();
    const meetingId = generateId('meet');

    db.prepare(`
      INSERT INTO meetings (
        id, colegiado_id, title, agenda, meeting_date, meeting_time, starts_at,
        duration_minutes, modality, location_or_link, confidentiality_level,
        status, session_mode, quorum_required, quorum_present, quorum_met,
        reminder_lead_minutes, target_sectors_json, target_roles_json, target_users_json,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AGENDADA', 'DELIBERATIVA', ?, 0, 0, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      meetingId, col.id, title, agenda, meetingDate, meetingTime, buildStartsAtISO(meetingDate, meetingTime),
      durationMinutes, modality, locationOrLink, confidentialityLevel,
      quorumRequired, reminderLeadMinutes,
      JSON.stringify(targetSectors), JSON.stringify(targetRoles), JSON.stringify(targetUsers),
      user.id, now, now
    );

    const insPart = db.prepare(`
      INSERT OR IGNORE INTO meeting_participants (
        id, meeting_id, user_id, role_in_meeting, rsvp_status, rsvp_at, attendance_status, signature_required
      ) VALUES (?, ?, ?, ?, ?, ?, 'NAO_REGISTRADO', 1)
    `);
    for (const uid of userIds) {
      const isCreator = uid === user.id;
      const roleInMeeting = isCreator && user.profileCode === 'SECRETARIO' ? 'SECRETARIO' : 'PARTICIPANTE';
      insPart.run(generateId('mp'), meetingId, uid, roleInMeeting, isCreator ? 'CONFIRMADO' : 'PENDENTE', isCreator ? now : null);
    }

    const createdRow = db.prepare(`
      SELECT m.*, c.code AS colegiado_code, c.name AS colegiado_name, c.quorum_percent
      FROM meetings m JOIN colegiados c ON c.id = m.colegiado_id WHERE m.id = ?
    `).get(meetingId);
    const formatted = formatMeetingRow(db, createdRow, user);

    // RN002: Notificação interna + disparo automático de convocações por e-mail
    createNotificationsForUsers(db, {
      meetingId,
      userIds,
      type: 'convocacao',
      title: `Convocação: ${title}`,
      message: `Colegiado: ${col.name}\nData: ${meetingDate} às ${meetingTime} (${modality})\nPauta: ${agenda}`,
      actor: user
    });

    const emailResult = body.skipEmail === true
      ? { ok: true, skipped: true }
      : await sendMeetingEmail(db, {
          type: 'convocacao',
          meeting: createdRow,
          recipients: formatted.participants,
          senderName: `${user.fullName} (${user.sectorName})`,
          sentBy: user.id
        });

    logAudit(db, {
      actor: user,
      action: 'MEETING_CREATED',
      entityType: 'meeting',
      entityId: meetingId,
      req,
      metadata: { title, colegiadoId: col.id, confidentialityLevel, participantCount: userIds.length, emailSent: emailResult.ok }
    });

    return sendJson(res, 201, { ok: true, meeting: formatted, emailResult });
  }

  /* ================= DETALHE DA REUNIÃO ================= */
  const meetingMatch = pathname.match(/^\/api\/meetings\/([^/]+)$/);
  if (meetingMatch && req.method === 'GET') {
    const { meeting } = getVisibleMeetingOrThrow(db, user, meetingMatch[1]);
    const formatted = formatMeetingRow(db, meeting, user);

    const audios = db.prepare(`
      SELECT a.*, u.full_name AS uploader_name
      FROM meeting_audios a JOIN users u ON u.id = a.uploaded_by
      WHERE a.meeting_id = ? ORDER BY a.created_at ASC
    `).all(meeting.id);

    const attachments = db.prepare(`
      SELECT at.*, u.full_name AS uploader_name
      FROM meeting_attachments at JOIN users u ON u.id = at.uploaded_by
      WHERE at.meeting_id = ? ORDER BY at.created_at DESC
    `).all(meeting.id);

    return sendJson(res, 200, {
      ok: true,
      meeting: {
        ...formatted,
        audios: audios.map(a => ({
          id: a.id,
          originalName: a.original_name,
          mimeType: a.mime_type,
          sizeBytes: a.size_bytes,
          durationSeconds: a.duration_seconds,
          sha256Hash: a.sha256_hash,
          captureSource: a.capture_source,
          retentionUntil: a.retention_until,
          uploaderName: a.uploader_name,
          createdAt: a.created_at,
          streamUrl: `/api/meetings/${meeting.id}/audios/${a.id}/stream`
        })),
        attachments: attachments.map(a => ({
          id: a.id,
          originalName: a.original_name,
          mimeType: a.mime_type,
          sizeBytes: a.size_bytes,
          sha256Hash: a.sha256_hash,
          caption: a.caption,
          uploaderName: a.uploader_name,
          createdAt: a.created_at,
          downloadUrl: `/api/meetings/${meeting.id}/attachments/${a.id}`
        }))
      }
    });
  }

  /* ================= ATUALIZAR REUNIÃO (COM RETIFICAÇÃO AUTOMÁTICA RN011) ================= */
  if (meetingMatch && req.method === 'PUT') {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, meetingMatch[1]);
    if (!access.canEdit) throw new AppError(403, 'Você não tem permissão para editar esta reunião.', 'FORBIDDEN');
    if (meeting.status === 'CANCELADA') throw new AppError(400, 'Reuniões canceladas não podem ser editadas.', 'INVALID_STATE');

    const body = await readJsonBody(req);
    const title = String(body.title ?? meeting.title).trim();
    const meetingDate = String(body.meetingDate ?? meeting.meeting_date).trim();
    const meetingTime = String(body.meetingTime ?? meeting.meeting_time).trim();
    const agenda = String(body.agenda ?? meeting.agenda).trim();
    const durationMinutes = Math.min(480, Math.max(15, Number(body.durationMinutes ?? meeting.duration_minutes) || 60));
    const modality = ['Presencial', 'Online', 'Híbrida'].includes(body.modality) ? body.modality : meeting.modality;
    const locationOrLink = String(body.locationOrLink ?? meeting.location_or_link).trim();
    const confidentialityLevel = ['PUBLICA', 'RESTRITA_COLEGIADO', 'CONFIDENCIAL'].includes(body.confidentialityLevel)
      ? body.confidentialityLevel : meeting.confidentiality_level;
    const reminderLeadMinutes = Math.max(5, Number(body.reminderLeadMinutes ?? meeting.reminder_lead_minutes) || 30);

    if (!title || !meetingDate || !meetingTime || !agenda) {
      throw new AppError(400, 'RN001: Título, data, horário e pauta são obrigatórios.', 'VALIDATION_ERROR');
    }

    const scheduleChanged = meetingDate !== meeting.meeting_date || meetingTime !== meeting.meeting_time ||
      locationOrLink !== meeting.location_or_link || agenda !== meeting.agenda;

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE meetings
      SET title = ?, agenda = ?, meeting_date = ?, meeting_time = ?, starts_at = ?,
          duration_minutes = ?, modality = ?, location_or_link = ?, confidentiality_level = ?,
          reminder_lead_minutes = ?, updated_at = ?
      WHERE id = ?
    `).run(
      title, agenda, meetingDate, meetingTime, buildStartsAtISO(meetingDate, meetingTime),
      durationMinutes, modality, locationOrLink, confidentialityLevel, reminderLeadMinutes, now, meeting.id
    );

    if (Array.isArray(body.targetUsers) || Array.isArray(body.targetSectors) || Array.isArray(body.targetRoles)) {
      const targetSectors = Array.isArray(body.targetSectors) ? body.targetSectors : [];
      const targetRoles = Array.isArray(body.targetRoles) ? body.targetRoles : [];
      const targetUsers = Array.isArray(body.targetUsers) ? body.targetUsers : [];
      const userIds = resolveParticipantUserIds(db, {
        colegiadoId: meeting.colegiado_id, targetSectors, targetRoles, targetUsers, creatorId: meeting.created_by
      });
      const insPart = db.prepare(`
        INSERT OR IGNORE INTO meeting_participants (id, meeting_id, user_id, role_in_meeting, rsvp_status, attendance_status, signature_required)
        VALUES (?, ?, ?, 'PARTICIPANTE', 'PENDENTE', 'NAO_REGISTRADO', 1)
      `);
      for (const uid of userIds) insPart.run(generateId('mp'), meeting.id, uid);
      const quorumRequired = Math.max(1, Math.ceil((userIds.length * meeting.quorum_percent) / 100));
      db.prepare('UPDATE meetings SET quorum_required = ?, target_sectors_json = ?, target_roles_json = ?, target_users_json = ? WHERE id = ?')
        .run(quorumRequired, JSON.stringify(targetSectors), JSON.stringify(targetRoles), JSON.stringify(targetUsers), meeting.id);
    }

    const updatedRow = db.prepare(`
      SELECT m.*, c.code AS colegiado_code, c.name AS colegiado_name, c.quorum_percent
      FROM meetings m JOIN colegiados c ON c.id = m.colegiado_id WHERE m.id = ?
    `).get(meeting.id);
    const formatted = formatMeetingRow(db, updatedRow, user);

    let emailResult = null;
    if (scheduleChanged && body.skipEmail !== true) {
      createNotificationsForUsers(db, {
        meetingId: meeting.id,
        userIds: formatted.participants.map(p => p.userId),
        type: 'alteracao',
        title: `Retificação: ${title}`,
        message: `A reunião foi atualizada para ${meetingDate} às ${meetingTime} (${modality}).`,
        actor: user
      });
      emailResult = await sendMeetingEmail(db, {
        type: 'alteracao',
        meeting: updatedRow,
        recipients: formatted.participants,
        customMessage: 'Houve retificação nos dados ou pauta desta reunião.',
        senderName: user.fullName,
        sentBy: user.id
      });
    }

    logAudit(db, { actor: user, action: 'MEETING_UPDATED', entityType: 'meeting', entityId: meeting.id, req, metadata: { scheduleChanged } });
    return sendJson(res, 200, { ok: true, meeting: formatted, emailResult });
  }

  /* ================= SOFT-DELETE DE REUNIÃO (BLOQUEADO SE HOUVER ÁUDIO/ATA) ================= */
  if (meetingMatch && req.method === 'DELETE') {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, meetingMatch[1]);
    if (!access.canDelete) throw new AppError(403, 'Você não tem permissão para excluir esta reunião.', 'FORBIDDEN');

    const audioCnt = db.prepare('SELECT COUNT(*) AS cnt FROM meeting_audios WHERE meeting_id = ?').get(meeting.id).cnt;
    if (audioCnt > 0) {
      throw new AppError(423, 'RN004: Não é permitido excluir reunião que já possui áudio bruto gravado.', 'IMMUTABLE_RECORD');
    }
    const lockedMin = db.prepare("SELECT id FROM minutes WHERE meeting_id = ? AND status IN ('HOMOLOGADA','EM_ASSINATURA','ASSINADA_BLOQUEADA')").get(meeting.id);
    if (lockedMin) {
      throw new AppError(423, 'RN007: Não é permitido excluir reunião com ata homologada ou assinada.', 'IMMUTABLE_RECORD');
    }

    db.prepare('UPDATE meetings SET deleted_at = ?, updated_at = ? WHERE id = ?').run(new Date().toISOString(), new Date().toISOString(), meeting.id);
    logAudit(db, { actor: user, action: 'MEETING_SOFT_DELETED', entityType: 'meeting', entityId: meeting.id, req });
    return sendJson(res, 200, { ok: true });
  }

  /* ================= STATUS DA REUNIÃO ================= */
  const statusMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/status$/);
  if (statusMatch && req.method === 'POST') {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, statusMatch[1]);
    if (!access.canEdit && !access.canRecordAttendance) throw new AppError(403, 'Sem permissão para alterar status da reunião.', 'FORBIDDEN');
    const body = await readJsonBody(req);
    const nextStatus = String(body.status || '').toUpperCase();
    if (!['AGENDADA', 'EM_ANDAMENTO', 'REALIZADA'].includes(nextStatus)) {
      throw new AppError(400, 'Status inválido. Use AGENDADA, EM_ANDAMENTO ou REALIZADA.', 'VALIDATION_ERROR');
    }
    db.prepare('UPDATE meetings SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, new Date().toISOString(), meeting.id);
    logAudit(db, { actor: user, action: 'MEETING_STATUS_CHANGED', entityType: 'meeting', entityId: meeting.id, req, metadata: { from: meeting.status, to: nextStatus } });
    return sendJson(res, 200, { ok: true, status: nextStatus });
  }

  /* ================= CANCELAMENTO COM NOTIFICAÇÃO OBRIGATÓRIA (RN011) ================= */
  const cancelMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/cancel$/);
  if (cancelMatch && req.method === 'POST') {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, cancelMatch[1]);
    if (!access.canCancel) throw new AppError(403, 'Sem permissão para cancelar esta reunião.', 'FORBIDDEN');
    const body = await readJsonBody(req);
    const reason = String(body.reason || '').trim();

    db.prepare("UPDATE meetings SET status = 'CANCELADA', cancel_reason = ?, updated_at = ? WHERE id = ?")
      .run(reason, new Date().toISOString(), meeting.id);

    const updatedRow = db.prepare(`
      SELECT m.*, c.code AS colegiado_code, c.name AS colegiado_name, c.quorum_percent
      FROM meetings m JOIN colegiados c ON c.id = m.colegiado_id WHERE m.id = ?
    `).get(meeting.id);
    const formatted = formatMeetingRow(db, updatedRow, user);

    createNotificationsForUsers(db, {
      meetingId: meeting.id,
      userIds: formatted.participants.map(p => p.userId),
      type: 'cancelamento',
      title: `Cancelada: ${meeting.title}`,
      message: reason || `A reunião "${meeting.title}" foi cancelada.`,
      actor: user
    });

    const emailResult = body.skipEmail === true
      ? { ok: true, skipped: true }
      : await sendMeetingEmail(db, {
          type: 'cancelamento',
          meeting: updatedRow,
          recipients: formatted.participants,
          customMessage: reason,
          senderName: user.fullName,
          sentBy: user.id
        });

    logAudit(db, { actor: user, action: 'MEETING_CANCELLED', entityType: 'meeting', entityId: meeting.id, req, metadata: { reason } });
    return sendJson(res, 200, { ok: true, meeting: formatted, emailResult });
  }

  /* ================= RSVP OPCIONAL (08-pendencias §1.4) ================= */
  const rsvpMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/rsvp$/);
  if (rsvpMatch && req.method === 'PATCH') {
    const { meeting } = getVisibleMeetingOrThrow(db, user, rsvpMatch[1]);
    const body = await readJsonBody(req);
    const rsvpStatus = String(body.status || '').toUpperCase();
    const justification = String(body.justification || '').trim();
    if (!['CONFIRMADO', 'RECUSADO', 'JUSTIFICADO'].includes(rsvpStatus)) {
      throw new AppError(400, 'Status RSVP inválido. Use CONFIRMADO, RECUSADO ou JUSTIFICADO.', 'VALIDATION_ERROR');
    }

    const part = db.prepare('SELECT id FROM meeting_participants WHERE meeting_id = ? AND user_id = ?').get(meeting.id, user.id);
    if (!part) throw new AppError(403, 'Apenas participantes convocados podem responder ao convite.', 'FORBIDDEN');

    db.prepare('UPDATE meeting_participants SET rsvp_status = ?, rsvp_justification = ?, rsvp_at = ? WHERE id = ?')
      .run(rsvpStatus, justification, new Date().toISOString(), part.id);
    logAudit(db, { actor: user, action: 'MEETING_RSVP_UPDATED', entityType: 'meeting', entityId: meeting.id, req, metadata: { rsvpStatus } });
    return sendJson(res, 200, { ok: true, rsvpStatus });
  }

  /* ================= DISPARO MANUAL DE LEMBRETE ================= */
  const remMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/reminders$/);
  if (remMatch && req.method === 'POST') {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, remMatch[1]);
    if (!access.canEdit && !access.canRecordAttendance) {
      throw new AppError(403, 'Sem permissão para disparar lembretes nesta reunião.', 'FORBIDDEN');
    }
    const body = await readJsonBody(req);
    const scope = String(body.scope || 'todos');
    const customMessage = String(body.customMessage || '').trim();
    const formatted = formatMeetingRow(db, meeting, user);

    let targets = formatted.participants;
    if (scope === 'pendentes') targets = targets.filter(p => p.rsvpStatus === 'PENDENTE');
    if (!targets.length) throw new AppError(400, 'Nenhum destinatário correspondente ao filtro selecionado.', 'VALIDATION_ERROR');

    createNotificationsForUsers(db, {
      meetingId: meeting.id,
      userIds: targets.map(t => t.userId),
      type: 'lembrete',
      title: `Lembrete: ${meeting.title}`,
      message: customMessage || `Lembrete da reunião em ${meeting.meeting_date} às ${meeting.meeting_time}.`,
      actor: user
    });

    const emailResult = body.sendEmail === false
      ? { ok: true, skipped: true }
      : await sendMeetingEmail(db, {
          type: 'lembrete',
          meeting,
          recipients: targets,
          customMessage,
          senderName: user.fullName,
          sentBy: user.id
        });

    logAudit(db, { actor: user, action: 'MEETING_REMINDER_SENT', entityType: 'meeting', entityId: meeting.id, req, metadata: { count: targets.length, scope } });
    return sendJson(res, 200, { ok: true, notifiedCount: targets.length, emailResult });
  }

  /* ================= NOTIFICAÇÕES DO USUÁRIO ================= */
  if (pathname === '/api/notifications' && req.method === 'GET') {
    requireAuth(user);
    const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60').all(user.id);
    return sendJson(res, 200, {
      ok: true,
      notifications: rows.map(r => ({
        id: r.id,
        meetingId: r.meeting_id,
        type: r.type,
        title: r.title,
        message: r.message,
        sentByName: r.sent_by_name,
        isRead: Boolean(r.is_read),
        createdAt: r.created_at
      }))
    });
  }

  if (pathname === '/api/notifications/read-all' && req.method === 'POST') {
    requireAuth(user);
    db.prepare('UPDATE notifications SET is_read = 1, read_at = ? WHERE user_id = ? AND is_read = 0')
      .run(new Date().toISOString(), user.id);
    return sendJson(res, 200, { ok: true });
  }

  const readOneMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (readOneMatch && req.method === 'PATCH') {
    requireAuth(user);
    db.prepare('UPDATE notifications SET is_read = 1, read_at = ? WHERE id = ? AND user_id = ?')
      .run(new Date().toISOString(), readOneMatch[1], user.id);
    return sendJson(res, 200, { ok: true });
  }

  return false;
}

module.exports = { handleMeetingRoutes, formatMeetingRow, createNotificationsForUsers };
