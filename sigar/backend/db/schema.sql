-- SIGAR — Schema Relacional MVP (Fase 1) — SQLite (portável para PostgreSQL)
-- Cobre MOD-01 a MOD-04, RBAC/ABAC (RF010/RN009), Imutabilidade (RN004/RN007) e Auditoria (RNF002)

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sectors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS job_roles (
  id TEXT PRIMARY KEY,
  sector_id TEXT NOT NULL REFERENCES sectors(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(sector_id, name)
);

CREATE TABLE IF NOT EXISTS access_profiles (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS profile_permissions (
  profile_id TEXT NOT NULL REFERENCES access_profiles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (profile_id, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  sector_id TEXT REFERENCES sectors(id) ON DELETE SET NULL,
  job_role_id TEXT REFERENCES job_roles(id) ON DELETE SET NULL,
  access_profile_id TEXT NOT NULL REFERENCES access_profiles(id),
  is_active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS colegiados (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  default_confidentiality TEXT NOT NULL DEFAULT 'RESTRITA_COLEGIADO'
    CHECK (default_confidentiality IN ('PUBLICA', 'RESTRITA_COLEGIADO', 'CONFIDENCIAL')),
  quorum_percent INTEGER NOT NULL DEFAULT 51 CHECK (quorum_percent BETWEEN 1 AND 100),
  approval_required INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS colegiado_members (
  colegiado_id TEXT NOT NULL REFERENCES colegiados(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'MEMBRO'
    CHECK (member_role IN ('PRESIDENTE', 'HOMOLOGADOR', 'SECRETARIO', 'MEMBRO')),
  can_view_confidential INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (colegiado_id, user_id)
);

CREATE TABLE IF NOT EXISTS meetings (
  id TEXT PRIMARY KEY,
  colegiado_id TEXT NOT NULL REFERENCES colegiados(id),
  title TEXT NOT NULL,
  agenda TEXT NOT NULL DEFAULT '',
  meeting_date TEXT NOT NULL,
  meeting_time TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 60,
  modality TEXT NOT NULL DEFAULT 'Presencial'
    CHECK (modality IN ('Presencial', 'Online', 'Híbrida')),
  location_or_link TEXT NOT NULL DEFAULT '',
  confidentiality_level TEXT NOT NULL DEFAULT 'RESTRITA_COLEGIADO'
    CHECK (confidentiality_level IN ('PUBLICA', 'RESTRITA_COLEGIADO', 'CONFIDENCIAL')),
  status TEXT NOT NULL DEFAULT 'AGENDADA'
    CHECK (status IN ('AGENDADA', 'EM_ANDAMENTO', 'REALIZADA', 'CANCELADA')),
  session_mode TEXT NOT NULL DEFAULT 'DELIBERATIVA'
    CHECK (session_mode IN ('DELIBERATIVA', 'INFORMATIVA', 'SEM_QUORUM')),
  quorum_required INTEGER NOT NULL DEFAULT 1,
  quorum_present INTEGER NOT NULL DEFAULT 0,
  quorum_met INTEGER NOT NULL DEFAULT 0,
  quorum_note TEXT NOT NULL DEFAULT '',
  reminder_lead_minutes INTEGER NOT NULL DEFAULT 30,
  auto_reminder_sent INTEGER NOT NULL DEFAULT 0,
  cancel_reason TEXT NOT NULL DEFAULT '',
  target_sectors_json TEXT NOT NULL DEFAULT '[]',
  target_roles_json TEXT NOT NULL DEFAULT '[]',
  target_users_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS meeting_participants (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_in_meeting TEXT NOT NULL DEFAULT 'PARTICIPANTE'
    CHECK (role_in_meeting IN ('PRESIDENTE', 'SECRETARIO', 'PARTICIPANTE')),
  rsvp_status TEXT NOT NULL DEFAULT 'PENDENTE'
    CHECK (rsvp_status IN ('PENDENTE', 'CONFIRMADO', 'RECUSADO', 'JUSTIFICADO')),
  rsvp_justification TEXT NOT NULL DEFAULT '',
  rsvp_at TEXT,
  attendance_status TEXT NOT NULL DEFAULT 'NAO_REGISTRADO'
    CHECK (attendance_status IN ('NAO_REGISTRADO', 'PRESENTE', 'AUSENTE', 'JUSTIFICADO')),
  attendance_note TEXT NOT NULL DEFAULT '',
  attendance_recorded_at TEXT,
  attendance_recorded_by TEXT REFERENCES users(id),
  signature_required INTEGER NOT NULL DEFAULT 1,
  UNIQUE(meeting_id, user_id)
);

CREATE TABLE IF NOT EXISTS meeting_audios (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id),
  storage_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  sha256_hash TEXT NOT NULL,
  capture_source TEXT NOT NULL DEFAULT 'WEB_RECORDER'
    CHECK (capture_source IN ('WEB_RECORDER', 'MANUAL_UPLOAD')),
  retention_until TEXT NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meeting_attachments (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  storage_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256_hash TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_jobs (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  audio_id TEXT REFERENCES meeting_audios(id),
  provider TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED')),
  error_message TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL REFERENCES users(id),
  started_at TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transcripts (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  audio_id TEXT REFERENCES meeting_audios(id),
  ai_job_id TEXT REFERENCES ai_jobs(id),
  provider TEXT NOT NULL,
  raw_text TEXT NOT NULL,
  segments_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS minutes (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL UNIQUE REFERENCES meetings(id),
  status TEXT NOT NULL DEFAULT 'EM_REVISAO'
    CHECK (status IN ('RASCUNHO_IA', 'EM_REVISAO', 'HOMOLOGADA', 'EM_ASSINATURA', 'ASSINADA_BLOQUEADA')),
  current_version_num INTEGER NOT NULL DEFAULT 1,
  verification_code TEXT UNIQUE,
  final_sha256 TEXT,
  approved_by TEXT REFERENCES users(id),
  approved_at TEXT,
  locked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS minute_versions (
  id TEXT PRIMARY KEY,
  minute_id TEXT NOT NULL REFERENCES minutes(id),
  version_number INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'HUMANO'
    CHECK (source IN ('IA', 'HUMANO', 'CONTESTACAO')),
  header_json TEXT NOT NULL DEFAULT '{}',
  body_content TEXT NOT NULL,
  referrals TEXT NOT NULL DEFAULT '',
  content_sha256 TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE(minute_id, version_number)
);

CREATE TABLE IF NOT EXISTS signature_challenges (
  id TEXT PRIMARY KEY,
  minute_id TEXT NOT NULL REFERENCES minutes(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS minute_signatures (
  id TEXT PRIMARY KEY,
  minute_id TEXT NOT NULL REFERENCES minutes(id),
  minute_version_id TEXT NOT NULL REFERENCES minute_versions(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  signer_name TEXT NOT NULL,
  signer_role TEXT NOT NULL,
  auth_method TEXT NOT NULL CHECK (auth_method IN ('PASSWORD', 'EMAIL_OTP')),
  ip_address TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  document_sha256 TEXT NOT NULL,
  is_valid INTEGER NOT NULL DEFAULT 1,
  invalidated_reason TEXT NOT NULL DEFAULT '',
  signed_at TEXT NOT NULL,
  UNIQUE(minute_version_id, user_id)
);

CREATE TABLE IF NOT EXISTS minute_contestations (
  id TEXT PRIMARY KEY,
  minute_id TEXT NOT NULL REFERENCES minutes(id),
  minute_version_id TEXT NOT NULL REFERENCES minute_versions(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  meeting_id TEXT REFERENCES meetings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  sent_by TEXT REFERENCES users(id),
  sent_by_name TEXT NOT NULL DEFAULT 'SIGAR Automático',
  is_read INTEGER NOT NULL DEFAULT 0,
  read_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_logs (
  id TEXT PRIMARY KEY,
  meeting_id TEXT REFERENCES meetings(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  recipients_json TEXT NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  message_id TEXT NOT NULL DEFAULT '',
  preview_url TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  sent_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id),
  actor_username TEXT NOT NULL DEFAULT 'sistema',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

-- Índices essenciais
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_meetings_colegiado ON meetings(colegiado_id);
CREATE INDEX IF NOT EXISTS idx_meetings_starts ON meetings(starts_at);
CREATE INDEX IF NOT EXISTS idx_mp_user ON meeting_participants(user_id);
CREATE INDEX IF NOT EXISTS idx_audios_meeting ON meeting_audios(meeting_id);
CREATE INDEX IF NOT EXISTS idx_attachments_meeting ON meeting_attachments(meeting_id);
CREATE INDEX IF NOT EXISTS idx_notifs_user ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);

-- ============================================================================
-- TRAVAS DE IMUTABILIDADE NO BANCO DE DADOS (RN004, RN007, RNF001, RNF002)
-- ============================================================================

-- 1. Áudio bruto imutável: vedada qualquer alteração ou exclusão (RN004 / RNF001)
CREATE TRIGGER IF NOT EXISTS trg_audio_immutable_update
BEFORE UPDATE ON meeting_audios
BEGIN
  SELECT RAISE(ABORT, 'RN004: O áudio bruto original é imutável e não pode ser alterado.');
END;

CREATE TRIGGER IF NOT EXISTS trg_audio_immutable_delete
BEFORE DELETE ON meeting_audios
BEGIN
  SELECT RAISE(ABORT, 'RN004: O áudio bruto original é imutável e não pode ser excluído.');
END;

-- 2. Ata bloqueada pós-assinatura: congelamento definitivo (RN007 / RF013)
CREATE TRIGGER IF NOT EXISTS trg_minute_locked_update
BEFORE UPDATE ON minutes
WHEN OLD.status = 'ASSINADA_BLOQUEADA' OR OLD.locked_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'RN007: Ata assinada e bloqueada definitivamente não pode ser modificada.');
END;

CREATE TRIGGER IF NOT EXISTS trg_minute_locked_delete
BEFORE DELETE ON minutes
WHEN OLD.status = 'ASSINADA_BLOQUEADA' OR OLD.locked_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'RN007: Ata assinada e bloqueada definitivamente não pode ser excluída.');
END;

CREATE TRIGGER IF NOT EXISTS trg_minute_version_no_delete
BEFORE DELETE ON minute_versions
BEGIN
  SELECT RAISE(ABORT, 'RN007: Versões históricas de atas não podem ser excluídas.');
END;

CREATE TRIGGER IF NOT EXISTS trg_minute_version_locked_update
BEFORE UPDATE ON minute_versions
WHEN EXISTS (
  SELECT 1 FROM minutes m
  WHERE m.id = OLD.minute_id
    AND (m.status IN ('HOMOLOGADA', 'EM_ASSINATURA', 'ASSINADA_BLOQUEADA') OR m.locked_at IS NOT NULL)
)
BEGIN
  SELECT RAISE(ABORT, 'RN007: Versão de ata homologada ou assinada não pode ser alterada.');
END;

-- 3. Trilha de auditoria append-only (RNF002)
CREATE TRIGGER IF NOT EXISTS trg_audit_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'RNF002: Logs de auditoria são imutáveis.');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'RNF002: Logs de auditoria não podem ser excluídos.');
END;
