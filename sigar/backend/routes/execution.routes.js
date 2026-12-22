/* SIGAR – Rotas do MOD-02 (Frequência/Quórum, Áudio Bruto Imutável com Range Stream e Galeria RN010) */
const fs = require('fs');
const path = require('path');
const { loadEnv } = require('../config/env');
const { generateId, sha256Buffer } = require('../utils/crypto');
const { AppError, sendJson, readJsonBody, readMultipartBody, detectFileSignature, securityHeaders } = require('../utils/http');
const { getVisibleMeetingOrThrow } = require('../services/authService');
const { logAudit } = require('../services/auditService');

const MAX_AUDIO_BYTES = 200 * 1024 * 1024; // 200 MB
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB (RN010)

const ALLOWED_ATTACHMENT_MIMES = new Set(['image/jpeg', 'image/png', 'application/pdf']);
const ALLOWED_AUDIO_MIMES = new Set(['audio/webm', 'audio/ogg', 'audio/wav', 'audio/mpeg', 'audio/mp4', 'video/webm']);

const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'application/pdf': '.pdf',
  'audio/webm': '.webm',
  'video/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a'
};

function ensureStorageDirs() {
  const cfg = loadEnv();
  const audioDir = path.join(cfg.STORAGE_DIR, 'audios');
  const attDir = path.join(cfg.STORAGE_DIR, 'attachments');
  fs.mkdirSync(audioDir, { recursive: true });
  fs.mkdirSync(attDir, { recursive: true });
  return { audioDir, attDir, storageDir: cfg.STORAGE_DIR };
}

async function handleExecutionRoutes({ req, res, pathname, db, user }) {
  /* ================= FREQUÊNCIA E QUÓRUM (RF003, RN003, 08-pendencias §1.2) ================= */
  const attMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/attendance$/);
  if (attMatch && req.method === 'PATCH') {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, attMatch[1]);
    if (!access.canRecordAttendance) {
      throw new AppError(403, 'Apenas o Secretário ou Presidente/Responsável pode registrar frequência.', 'FORBIDDEN');
    }

    const body = await readJsonBody(req);
    const records = Array.isArray(body.records) ? body.records : [];
    const now = new Date().toISOString();

    const upd = db.prepare(`
      UPDATE meeting_participants
      SET attendance_status = ?, attendance_note = ?, attendance_recorded_at = ?, attendance_recorded_by = ?
      WHERE meeting_id = ? AND user_id = ?
    `);

    for (const r of records) {
      if (!r?.userId) continue;
      const st = ['PRESENTE', 'AUSENTE', 'JUSTIFICADO', 'NAO_REGISTRADO'].includes(String(r.status || '').toUpperCase())
        ? String(r.status).toUpperCase() : 'NAO_REGISTRADO';
      upd.run(st, String(r.note || '').trim(), now, user.id, meeting.id, r.userId);
    }

    const totals = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN attendance_status = 'PRESENTE' THEN 1 ELSE 0 END) AS present
      FROM meeting_participants WHERE meeting_id = ?
    `).get(meeting.id);

    const total = totals.total || 0;
    const present = totals.present || 0;
    const quorumRequired = Math.max(1, Math.ceil((total * meeting.quorum_percent) / 100));
    const quorumMet = present >= quorumRequired ? 1 : 0;

    let sessionMode = body.sessionMode && ['DELIBERATIVA', 'INFORMATIVA', 'SEM_QUORUM'].includes(body.sessionMode)
      ? body.sessionMode
      : (quorumMet ? 'DELIBERATIVA' : 'SEM_QUORUM');
    if (!quorumMet && sessionMode === 'DELIBERATIVA') {
      sessionMode = 'SEM_QUORUM';
    }
    const quorumNote = String(body.quorumNote ?? meeting.quorum_note ?? '').trim();

    db.prepare(`
      UPDATE meetings
      SET quorum_required = ?, quorum_present = ?, quorum_met = ?, session_mode = ?, quorum_note = ?,
          status = CASE WHEN status = 'AGENDADA' THEN 'EM_ANDAMENTO' ELSE status END,
          updated_at = ?
      WHERE id = ?
    `).run(quorumRequired, present, quorumMet, sessionMode, quorumNote, now, meeting.id);

    logAudit(db, {
      actor: user,
      action: 'ATTENDANCE_RECORDED',
      entityType: 'meeting',
      entityId: meeting.id,
      req,
      metadata: { total, present, quorumRequired, quorumMet: Boolean(quorumMet), sessionMode }
    });

    return sendJson(res, 200, {
      ok: true,
      quorum: {
        total,
        present,
        required: quorumRequired,
        percentRequired: meeting.quorum_percent,
        met: Boolean(quorumMet),
        sessionMode,
        note: quorumNote
      }
    });
  }

  /* ================= UPLOAD / GRAVAÇÃO DE ÁUDIO BRUTO IMUTÁVEL (RF004, RF005, RN004, RNF001) ================= */
  const audioPostMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/audios$/);
  if (audioPostMatch && req.method === 'POST') {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, audioPostMatch[1]);
    if (!access.canUploadAudio) {
      throw new AppError(403, 'Sem permissão para gravar ou enviar áudio desta reunião.', 'FORBIDDEN');
    }
    if (!meeting.quorum_met && meeting.session_mode === 'SEM_QUORUM') {
      throw new AppError(409, 'Quórum insuficiente. Para gravar sem quórum, confirme o modo "Reunião Informativa" no painel de frequência.', 'QUORUM_NOT_MET');
    }

    const { fields, files } = await readMultipartBody(req, MAX_AUDIO_BYTES);
    const audioFile = files[0];
    if (!audioFile || !audioFile.buffer.length) {
      throw new AppError(400, 'Nenhum arquivo de áudio recebido.', 'VALIDATION_ERROR');
    }

    const detectedMime = detectFileSignature(audioFile.buffer);
    const declaredMime = audioFile.mimeType.split(';')[0].trim();
    const finalMime = detectedMime && ALLOWED_AUDIO_MIMES.has(detectedMime)
      ? detectedMime
      : (ALLOWED_AUDIO_MIMES.has(declaredMime) ? declaredMime : null);

    if (!finalMime) {
      throw new AppError(400, 'Formato de áudio inválido. Formatos aceitos: WebM, OGG, WAV, MP3 ou M4A/MP4.', 'INVALID_FILE_TYPE');
    }

    const { audioDir } = ensureStorageDirs();
    const audioId = generateId('audf');
    const ext = EXT_BY_MIME[finalMime] || '.webm';
    const storageKey = `audios/${audioId}${ext}`;
    const fullPath = path.join(audioDir, `${audioId}${ext}`);
    fs.writeFileSync(fullPath, audioFile.buffer);
    try { fs.chmodSync(fullPath, 0o444); } catch {} // somente-leitura no SO (RNF001)

    const hash = sha256Buffer(audioFile.buffer);
    const cfg = loadEnv();
    const retentionDays = Math.max(30, Number(cfg.AUDIO_RETENTION_DAYS) || 1825);
    const now = new Date();
    const retentionUntil = new Date(now.getTime() + retentionDays * 86400 * 1000).toISOString();
    const captureSource = fields.captureSource === 'MANUAL_UPLOAD' ? 'MANUAL_UPLOAD' : 'WEB_RECORDER';
    const durationSeconds = Math.max(0, Number(fields.durationSeconds) || 0);

    db.prepare(`
      INSERT INTO meeting_audios (
        id, meeting_id, storage_key, original_name, mime_type, size_bytes,
        duration_seconds, sha256_hash, capture_source, retention_until, uploaded_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      audioId,
      meeting.id,
      storageKey,
      String(audioFile.filename || `gravacao${ext}`).slice(0, 180),
      finalMime,
      audioFile.buffer.length,
      durationSeconds,
      hash,
      captureSource,
      retentionUntil,
      user.id,
      now.toISOString()
    );

    logAudit(db, {
      actor: user,
      action: 'AUDIO_UPLOADED_IMMUTABLE',
      entityType: 'meeting_audio',
      entityId: audioId,
      req,
      metadata: { meetingId: meeting.id, mimeType: finalMime, sizeBytes: audioFile.buffer.length, sha256Hash: hash, captureSource }
    });

    return sendJson(res, 201, {
      ok: true,
      audio: {
        id: audioId,
        originalName: audioFile.filename,
        mimeType: finalMime,
        sizeBytes: audioFile.buffer.length,
        durationSeconds,
        sha256Hash: hash,
        captureSource,
        retentionUntil,
        createdAt: now.toISOString(),
        streamUrl: `/api/meetings/${meeting.id}/audios/${audioId}/stream`
      }
    });
  }

  /* ================= BLOQUEIO EXPLÍCITO DE ALTERAÇÃO/EXCLUSÃO DE ÁUDIO BRUTO (RN004) ================= */
  const audioSingleMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/audios\/([^/]+)$/);
  if (audioSingleMatch && (req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE')) {
    getVisibleMeetingOrThrow(db, user, audioSingleMatch[1]);
    logAudit(db, { actor: user, action: 'AUDIO_MUTATION_BLOCKED', entityType: 'meeting_audio', entityId: audioSingleMatch[2], req });
    throw new AppError(423, 'RN004 / RNF001: O áudio bruto gravado é imutável e não pode ser alterado nem excluído.', 'IMMUTABLE_RECORD');
  }

  /* ================= STREAMING AUTENTICADO DE ÁUDIO COM RANGE 206 + AUDITORIA (RF016, RNF002) ================= */
  const audioStreamMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/audios\/([^/]+)\/stream$/);
  if (audioStreamMatch && req.method === 'GET') {
    const [, meetingId, audioId] = audioStreamMatch;
    getVisibleMeetingOrThrow(db, user, meetingId);
    const audio = db.prepare('SELECT * FROM meeting_audios WHERE id = ? AND meeting_id = ?').get(audioId, meetingId);
    if (!audio) throw new AppError(404, 'Áudio não encontrado.', 'NOT_FOUND');

    const { storageDir } = ensureStorageDirs();
    const fullPath = path.join(storageDir, audio.storage_key);
    if (!fs.existsSync(fullPath)) throw new AppError(404, 'Arquivo de mídia não localizado no storage.', 'NOT_FOUND');

    const stat = fs.statSync(fullPath);
    const total = stat.size;
    const range = req.headers.range;

    // Registra acesso ao áudio na auditoria (RNF002) apenas na requisição inicial ou sem Range parcial intermediário
    if (!range || range.startsWith('bytes=0-')) {
      logAudit(db, {
        actor: user,
        action: 'AUDIO_ACCESSED',
        entityType: 'meeting_audio',
        entityId: audio.id,
        req,
        metadata: { meetingId }
      });
    }

    if (range) {
      const m = range.match(/bytes=(\d*)-(\d*)/);
      const start = m && m[1] ? parseInt(m[1], 10) : 0;
      const end = m && m[2] ? Math.min(parseInt(m[2], 10), total - 1) : total - 1;
      if (start >= total || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        return res.end();
      }
      res.writeHead(206, securityHeaders({
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': audio.mime_type,
        'Cache-Control': 'private, no-store'
      }));
      fs.createReadStream(fullPath, { start, end }).pipe(res);
      return true;
    }

    res.writeHead(200, securityHeaders({
      'Accept-Ranges': 'bytes',
      'Content-Length': total,
      'Content-Type': audio.mime_type,
      'Cache-Control': 'private, no-store'
    }));
    fs.createReadStream(fullPath).pipe(res);
    return true;
  }

  /* ================= GALERIA DE FOTOS E ANEXOS (RF015, RN010) ================= */
  const attPostMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/attachments$/);
  if (attPostMatch && req.method === 'POST') {
    const { meeting, access } = getVisibleMeetingOrThrow(db, user, attPostMatch[1]);
    if (!access.canUploadAttachments) {
      throw new AppError(403, 'Sem permissão para anexar arquivos nesta reunião.', 'FORBIDDEN');
    }

    const { fields, files } = await readMultipartBody(req, MAX_ATTACHMENT_BYTES);
    const file = files[0];
    if (!file || !file.buffer.length) {
      throw new AppError(400, 'Nenhum arquivo enviado.', 'VALIDATION_ERROR');
    }

    // RN010: Validação rigorosa por magic bytes (impede spoofing de extensão/MIME)
    const detected = detectFileSignature(file.buffer);
    if (!detected || !ALLOWED_ATTACHMENT_MIMES.has(detected)) {
      throw new AppError(400, 'RN010: Formato não permitido. Envie apenas arquivos válidos JPG, PNG ou PDF (até 10 MB).', 'INVALID_FILE_TYPE');
    }

    const { attDir } = ensureStorageDirs();
    const attId = generateId('att');
    const ext = EXT_BY_MIME[detected];
    const storageKey = `attachments/${attId}${ext}`;
    fs.writeFileSync(path.join(attDir, `${attId}${ext}`), file.buffer);

    const hash = sha256Buffer(file.buffer);
    const now = new Date().toISOString();
    const caption = String(fields.caption || '').trim().slice(0, 240);

    db.prepare(`
      INSERT INTO meeting_attachments (
        id, meeting_id, storage_key, original_name, mime_type, size_bytes, sha256_hash, caption, uploaded_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      attId, meeting.id, storageKey, String(file.filename || `anexo${ext}`).slice(0, 180),
      detected, file.buffer.length, hash, caption, user.id, now
    );

    logAudit(db, {
      actor: user,
      action: 'ATTACHMENT_UPLOADED',
      entityType: 'meeting_attachment',
      entityId: attId,
      req,
      metadata: { meetingId: meeting.id, mimeType: detected, sizeBytes: file.buffer.length }
    });

    return sendJson(res, 201, {
      ok: true,
      attachment: {
        id: attId,
        originalName: file.filename,
        mimeType: detected,
        sizeBytes: file.buffer.length,
        sha256Hash: hash,
        caption,
        createdAt: now,
        downloadUrl: `/api/meetings/${meeting.id}/attachments/${attId}`
      }
    });
  }

  const attItemMatch = pathname.match(/^\/api\/meetings\/([^/]+)\/attachments\/([^/]+)$/);
  if (attItemMatch && req.method === 'GET') {
    const [, meetingId, attId] = attItemMatch;
    getVisibleMeetingOrThrow(db, user, meetingId);
    const att = db.prepare('SELECT * FROM meeting_attachments WHERE id = ? AND meeting_id = ?').get(attId, meetingId);
    if (!att) throw new AppError(404, 'Anexo não encontrado.', 'NOT_FOUND');

    const { storageDir } = ensureStorageDirs();
    const fullPath = path.join(storageDir, att.storage_key);
    if (!fs.existsSync(fullPath)) throw new AppError(404, 'Arquivo não encontrado no disco.', 'NOT_FOUND');

    res.writeHead(200, securityHeaders({
      'Content-Type': att.mime_type,
      'Content-Disposition': `inline; filename="${encodeURIComponent(att.original_name)}"`,
      'Cache-Control': 'private, no-store'
    }));
    fs.createReadStream(fullPath).pipe(res);
    return true;
  }

  if (attItemMatch && req.method === 'DELETE') {
    const [, meetingId, attId] = attItemMatch;
    const { access } = getVisibleMeetingOrThrow(db, user, meetingId);
    if (!access.canDeleteAttachments) throw new AppError(403, 'Sem permissão para remover anexos.', 'FORBIDDEN');

    const lockedMin = db.prepare("SELECT id FROM minutes WHERE meeting_id = ? AND status IN ('HOMOLOGADA','EM_ASSINATURA','ASSINADA_BLOQUEADA')").get(meetingId);
    if (lockedMin) {
      throw new AppError(423, 'Não é permitido excluir anexos após a homologação/assinatura da ata.', 'IMMUTABLE_RECORD');
    }

    const att = db.prepare('SELECT * FROM meeting_attachments WHERE id = ? AND meeting_id = ?').get(attId, meetingId);
    if (!att) throw new AppError(404, 'Anexo não encontrado.', 'NOT_FOUND');

    const { storageDir } = ensureStorageDirs();
    const fullPath = path.join(storageDir, att.storage_key);
    db.prepare('DELETE FROM meeting_attachments WHERE id = ?').run(attId);
    try { if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath); } catch {}

    logAudit(db, { actor: user, action: 'ATTACHMENT_DELETED', entityType: 'meeting_attachment', entityId: attId, req, metadata: { meetingId } });
    return sendJson(res, 200, { ok: true });
  }

  return false;
}

module.exports = { handleExecutionRoutes };
