/* SIGAR – Portal Público de Verificação de Autenticidade (RF014 / RN008 / LGPD RNF003) */
const { sha256String, canonicalMinutePayload } = require('../utils/crypto');
const { AppError, checkRateLimit, getClientIp, sendJson } = require('../utils/http');

async function handlePublicRoutes({ req, res, pathname, db }) {
  const verifyMatch = pathname.match(/^\/api\/public\/verify\/([^/]+)$/);
  if (verifyMatch && req.method === 'GET') {
    checkRateLimit(`verify:${getClientIp(req)}`, 30, 60 * 1000);
    const codeOrHash = decodeURIComponent(verifyMatch[1] || '').trim();
    if (codeOrHash.length < 6) {
      throw new AppError(400, 'Informe um código de verificação ou hash SHA-256 válido.', 'VALIDATION_ERROR');
    }

    const minute = db.prepare(`
      SELECT mn.*, m.title, m.meeting_date, m.meeting_time, m.modality, m.location_or_link,
             m.confidentiality_level, m.colegiado_id,
             c.code AS colegiado_code, c.name AS colegiado_name
      FROM minutes mn
      JOIN meetings m ON m.id = mn.meeting_id
      JOIN colegiados c ON c.id = m.colegiado_id
      WHERE upper(mn.verification_code) = upper(?) OR lower(mn.final_sha256) = lower(?)
    `).get(codeOrHash, codeOrHash);

    if (!minute || !minute.final_sha256) {
      return sendJson(res, 404, {
        ok: false,
        valid: false,
        error: 'Nenhuma ata homologada encontrada para o código ou hash informado.'
      });
    }

    const ver = db.prepare('SELECT * FROM minute_versions WHERE minute_id = ? AND version_number = ?')
      .get(minute.id, minute.current_version_num);
    const attendance = db.prepare(`
      SELECT mp.user_id, mp.attendance_status, u.full_name
      FROM meeting_participants mp JOIN users u ON u.id = mp.user_id
      WHERE mp.meeting_id = ? ORDER BY u.full_name
    `).all(minute.meeting_id);

    const header = (() => { try { return JSON.parse(ver?.header_json || '{}'); } catch { return {}; } })();
    const recomputed = ver ? sha256String(canonicalMinutePayload({
      meeting: {
        id: minute.meeting_id,
        title: minute.title,
        meeting_date: minute.meeting_date,
        meeting_time: minute.meeting_time,
        modality: minute.modality,
        location_or_link: minute.location_or_link
      },
      colegiado: { id: minute.colegiado_id, code: minute.colegiado_code, name: minute.colegiado_name },
      versionNumber: ver.version_number,
      header,
      bodyContent: ver.body_content,
      referrals: ver.referrals,
      attendance
    })) : '';

    const integrityMatch = Boolean(recomputed && recomputed === minute.final_sha256);
    const signatures = ver
      ? db.prepare(`
          SELECT signer_name, signer_role, signed_at
          FROM minute_signatures
          WHERE minute_version_id = ? AND is_valid = 1
          ORDER BY signed_at ASC
        `).all(ver.id)
      : [];

    const approver = minute.approved_by
      ? db.prepare('SELECT full_name FROM users WHERE id = ?').get(minute.approved_by)
      : null;

    // LGPD (RNF003 + RN009): mascara título de reuniões CONFIDENCIAL e nunca expõe e-mail, IP, áudio ou conteúdo restrito
    const isConfidential = minute.confidentiality_level === 'CONFIDENCIAL';
    return sendJson(res, 200, {
      ok: true,
      valid: integrityMatch && (minute.status === 'EM_ASSINATURA' || minute.status === 'ASSINADA_BLOQUEADA'),
      integrityMatch,
      document: {
        verificationCode: minute.verification_code,
        sha256: minute.final_sha256,
        status: minute.status,
        version: minute.current_version_num,
        colegiado: `${minute.colegiado_name} (${minute.colegiado_code})`,
        meetingTitle: isConfidential ? `Sessão Confidencial — ${minute.colegiado_name}` : minute.title,
        meetingDate: minute.meeting_date,
        meetingTime: minute.meeting_time,
        confidentialityLevel: minute.confidentiality_level,
        approvedByName: approver?.full_name || 'Homologador Institucional',
        approvedAt: minute.approved_at,
        lockedAt: minute.locked_at,
        signatures: signatures.map(s => ({
          signerName: s.signer_name,
          signerRole: s.signer_role,
          signedAt: s.signed_at
        }))
      }
    });
  }

  return false;
}

module.exports = { handlePublicRoutes };
