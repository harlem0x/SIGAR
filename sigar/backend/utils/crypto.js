/* SIGAR – Utilitários criptográficos server-side (scrypt, SHA-256, OTP, códigos) */
const crypto = require('crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sha256String(input) {
  return crypto.createHash('sha256').update(String(input), 'utf8').digest('hex');
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function generateId(prefix = '') {
  const uuid = crypto.randomUUID();
  return prefix ? `${prefix}_${uuid}` : uuid;
}

function generateSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function generateOtpCode() {
  return String(crypto.randomInt(100000, 999999));
}

function generateVerificationCode() {
  const raw = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `SIGAR-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function canonicalMinutePayload({ meeting, colegiado, versionNumber, header, bodyContent, referrals, attendance }) {
  return JSON.stringify({
    sistema: 'SIGAR-UNICET',
    reuniaoId: meeting.id,
    colegiado: { id: colegiado.id, code: colegiado.code, name: colegiado.name },
    titulo: meeting.title,
    data: meeting.meeting_date,
    hora: meeting.meeting_time,
    modalidade: meeting.modality,
    local: meeting.location_or_link,
    versao: versionNumber,
    cabecalho: header,
    conteudo: bodyContent,
    encaminhamentos: referrals,
    frequencia: attendance.map(a => ({
      userId: a.user_id,
      nome: a.full_name,
      status: a.attendance_status
    }))
  });
}

module.exports = {
  hashPassword,
  verifyPassword,
  sha256String,
  sha256Buffer,
  generateId,
  generateSessionToken,
  generateOtpCode,
  generateVerificationCode,
  canonicalMinutePayload
};
