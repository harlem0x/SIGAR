/* SIGAR – Autenticação server-side, Sessões HttpOnly e Motor RBAC/ABAC (RF010 / RN009) */
const { sha256String, generateId, generateSessionToken } = require('../utils/crypto');
const { loadEnv } = require('../config/env');
const { AppError, parseCookies, getClientIp, getUserAgent } = require('../utils/http');

const SESSION_COOKIE = 'sigar_sid';

function getUserContext(db, userId) {
  const row = db.prepare(`
    SELECT
      u.id, u.username, u.email, u.full_name, u.phone, u.is_active, u.must_change_password,
      u.sector_id, s.name AS sector_name,
      u.job_role_id, jr.name AS job_role_name,
      u.access_profile_id, ap.code AS profile_code, ap.name AS profile_name,
      u.created_at
    FROM users u
    JOIN access_profiles ap ON ap.id = u.access_profile_id
    LEFT JOIN sectors s ON s.id = u.sector_id
    LEFT JOIN job_roles jr ON jr.id = u.job_role_id
    WHERE u.id = ?
  `).get(userId);

  if (!row || !row.is_active) return null;

  const perms = db.prepare(`
    SELECT p.code
    FROM profile_permissions pp
    JOIN permissions p ON p.id = pp.permission_id
    WHERE pp.profile_id = ?
  `).all(row.access_profile_id).map(r => r.code);

  const colegiados = db.prepare(`
    SELECT cm.colegiado_id, cm.member_role, cm.can_view_confidential, c.code, c.name
    FROM colegiado_members cm
    JOIN colegiados c ON c.id = cm.colegiado_id
    WHERE cm.user_id = ? AND c.is_active = 1
  `).all(row.id);

  return {
    id: row.id,
    username: row.username,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
    sectorId: row.sector_id || '',
    sectorName: row.sector_name || 'Geral',
    jobRoleId: row.job_role_id || '',
    jobRoleName: row.job_role_name || 'Membro',
    profileId: row.access_profile_id,
    profileCode: row.profile_code,
    profileName: row.profile_name,
    mustChangePassword: Boolean(row.must_change_password),
    permissions: perms,
    colegiados: colegiados.map(c => ({
      colegiadoId: c.colegiado_id,
      code: c.code,
      name: c.name,
      memberRole: c.member_role,
      canViewConfidential: Boolean(c.can_view_confidential)
    }))
  };
}

function createSession(db, userId, req) {
  const cfg = loadEnv();
  const ttlHours = Math.max(1, Number(cfg.SESSION_TTL_HOURS) || 12);
  const rawToken = generateSessionToken();
  const tokenHash = sha256String(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlHours * 3600 * 1000).toISOString();

  db.prepare(`
    INSERT INTO sessions (id, token_hash, user_id, ip_address, user_agent, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    generateId('ses'),
    tokenHash,
    userId,
    getClientIp(req),
    getUserAgent(req),
    expiresAt,
    now.toISOString()
  );

  return { rawToken, expiresAt, maxAgeSeconds: ttlHours * 3600 };
}

function destroySession(db, req) {
  const cookies = parseCookies(req);
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256String(rawToken));
}

function authenticateRequest(db, req) {
  const cookies = parseCookies(req);
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken) return null;

  const ses = db.prepare('SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ?').get(sha256String(rawToken));
  if (!ses) return null;
  if (new Date(ses.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(ses.id);
    return null;
  }

  return getUserContext(db, ses.user_id);
}

function requireAuth(user) {
  if (!user) throw new AppError(401, 'Sessão expirada ou não autenticada. Faça login novamente.', 'UNAUTHENTICATED');
  return user;
}

function hasPermission(user, permCode) {
  return Boolean(user && Array.isArray(user.permissions) && user.permissions.includes(permCode));
}

function requirePermission(user, permCode, customMsg = null) {
  requireAuth(user);
  if (!hasPermission(user, permCode)) {
    throw new AppError(403, customMsg || `Acesso negado: seu perfil (${user.profileName}) não possui permissão para esta ação (${permCode}).`, 'FORBIDDEN');
  }
}

/* Motor ABAC de acesso por reunião, colegiado e sigilo (RN009 + 08-pendencias §2.1 e §2.2) */
function evaluateMeetingAccess(db, user, meeting) {
  if (!user || !meeting || meeting.deleted_at) {
    return {
      canView: false, canEdit: false, canCancel: false, canDelete: false,
      canRecordAttendance: false, canUploadAudio: false, canUploadAttachments: false,
      canDeleteAttachments: false, canEditMinute: false, canApproveMinute: false,
      canSignMinute: false, isParticipant: false, colegiadoRole: null
    };
  }

  const participant = db.prepare(
    'SELECT id, role_in_meeting, signature_required FROM meeting_participants WHERE meeting_id = ? AND user_id = ?'
  ).get(meeting.id, user.id);

  const colMember = user.colegiados.find(c => c.colegiadoId === meeting.colegiado_id) || null;
  const isParticipant = Boolean(participant);
  const isCreator = meeting.created_by === user.id;
  const isReitoria = user.profileCode === 'REITORIA';
  const isTiAdmin = user.profileCode === 'TI_ADMIN';
  const isColMember = Boolean(colMember);
  const colegiadoRole = colMember?.memberRole || null;

  let canView = false;
  if (meeting.confidentiality_level === 'PUBLICA') {
    canView = true;
  } else if (meeting.confidentiality_level === 'RESTRITA_COLEGIADO') {
    canView = isParticipant || isColMember || isCreator || isReitoria || isTiAdmin;
  } else if (meeting.confidentiality_level === 'CONFIDENCIAL') {
    // RN009 + 08-pendencias §2.2: nem TI nem auxiliares externos acessam CONFIDENCIAL sem vínculo expresso
    canView = isParticipant || isCreator || Boolean(colMember && colMember.canViewConfidential);
  }

  const inScopeForWork = isCreator || isParticipant || isColMember || (isReitoria && meeting.confidentiality_level !== 'CONFIDENCIAL');

  const canEdit = canView && hasPermission(user, 'meetings:edit') && (
    isCreator || isColMember || isReitoria || (isTiAdmin && meeting.confidentiality_level !== 'CONFIDENCIAL')
  );

  const canCancel = canView && hasPermission(user, 'meetings:cancel') && (
    isCreator || isColMember || isReitoria || (isTiAdmin && meeting.confidentiality_level !== 'CONFIDENCIAL')
  );

  const canDelete = canView && hasPermission(user, 'meetings:delete') && (
    isCreator || isReitoria || (isTiAdmin && meeting.confidentiality_level !== 'CONFIDENCIAL') ||
    (user.profileCode === 'PRO_REITOR' && isColMember)
  );

  const canRecordAttendance = canView && (
    (hasPermission(user, 'attendance:record') && inScopeForWork) ||
    (participant && (participant.role_in_meeting === 'SECRETARIO' || participant.role_in_meeting === 'PRESIDENTE'))
  );

  const canUploadAudio = canView && (
    (hasPermission(user, 'audio:upload') && inScopeForWork) ||
    (participant && (participant.role_in_meeting === 'SECRETARIO' || participant.role_in_meeting === 'PRESIDENTE'))
  );

  const canUploadAttachments = canView && hasPermission(user, 'attachments:upload') && inScopeForWork;
  const canDeleteAttachments = canView && hasPermission(user, 'attachments:delete') && inScopeForWork;

  const canEditMinute = canView && (
    (hasPermission(user, 'minutes:edit') && inScopeForWork) ||
    (participant && participant.role_in_meeting === 'SECRETARIO')
  );

  // 08-pendencias §2.1: Homologação por colegiado (PRESIDENTE/HOMOLOGADOR) ou Reitoria (ou Pró-Reitor membro do colegiado)
  const canApproveMinute = canView && hasPermission(user, 'minutes:approve') && (
    (isReitoria && canView) ||
    colegiadoRole === 'PRESIDENTE' ||
    colegiadoRole === 'HOMOLOGADOR' ||
    (user.profileCode === 'PRO_REITOR' && isColMember) ||
    (participant && participant.role_in_meeting === 'PRESIDENTE')
  );

  const canSignMinute = canView && hasPermission(user, 'minutes:sign') && Boolean(participant && participant.signature_required);

  return {
    canView,
    canEdit,
    canCancel,
    canDelete,
    canRecordAttendance,
    canUploadAudio,
    canUploadAttachments,
    canDeleteAttachments,
    canEditMinute,
    canApproveMinute,
    canSignMinute,
    isParticipant,
    colegiadoRole
  };
}

function getVisibleMeetingOrThrow(db, user, meetingId) {
  requireAuth(user);
  const meeting = db.prepare(`
    SELECT m.*, c.code AS colegiado_code, c.name AS colegiado_name, c.quorum_percent
    FROM meetings m
    JOIN colegiados c ON c.id = m.colegiado_id
    WHERE m.id = ? AND m.deleted_at IS NULL
  `).get(meetingId);

  if (!meeting) throw new AppError(404, 'Reunião não encontrada.', 'NOT_FOUND');
  const access = evaluateMeetingAccess(db, user, meeting);
  if (!access.canView) {
    throw new AppError(403, 'Acesso negado: esta reunião possui sigilo restrito ao colegiado/participantes autorizados (RN009).', 'FORBIDDEN_CONFIDENTIAL');
  }
  return { meeting, access };
}

module.exports = {
  SESSION_COOKIE,
  getUserContext,
  createSession,
  destroySession,
  authenticateRequest,
  requireAuth,
  hasPermission,
  requirePermission,
  evaluateMeetingAccess,
  getVisibleMeetingOrThrow
};
