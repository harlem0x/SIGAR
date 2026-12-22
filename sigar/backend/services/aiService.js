/* SIGAR – Serviço de IA desacoplado (MOD-03: Mock local + Gemini + OpenAI) */
const fs = require('fs');
const path = require('path');
const { loadEnv } = require('../config/env');
const { generateId, sha256String, canonicalMinutePayload } = require('../utils/crypto');
const { logAudit } = require('./auditService');

function buildFormalHeader(meeting, participants) {
  const presentes = participants.filter(p => p.attendance_status === 'PRESENTE').map(p => `${p.full_name} (${p.job_role_name || 'Membro'})`);
  const ausentes = participants.filter(p => p.attendance_status === 'AUSENTE').map(p => p.full_name);
  const justificados = participants.filter(p => p.attendance_status === 'JUSTIFICADO').map(p => p.full_name);

  return {
    instituicao: 'Centro Universitário Tecnológico de Teresina — UNI-CET',
    colegiado: `${meeting.colegiado_name} (${meeting.colegiado_code})`,
    titulo: meeting.title,
    data: meeting.meeting_date,
    horario: meeting.meeting_time,
    modalidade: meeting.modality,
    local: meeting.location_or_link || 'UNI-CET',
    modoSessao: meeting.session_mode,
    quorumAtingido: Boolean(meeting.quorum_met),
    presentes,
    ausentes,
    justificados
  };
}

async function runMockProvider({ meeting, audio, header }) {
  const presentesTxt = header.presentes.length
    ? header.presentes.join(', ')
    : 'lista de frequência pendente de conferência';
  const ausentesTxt = header.ausentes.length ? header.ausentes.join(', ') : 'nenhum';
  const justTxt = header.justificados.length ? header.justificados.join(', ') : 'nenhum';

  const transcript = [
    `[00:00] Abertura da sessão "${meeting.title}" do colegiado ${meeting.colegiado_name}.`,
    `[00:45] Conferência de quórum (${header.presentes.length} presente(s), modo: ${meeting.session_mode}).`,
    `[02:10] Discussão da pauta prevista: ${meeting.agenda}.`,
    `[05:30] Encaminhamentos finais e encerramento dos trabalhos (arquivo de origem: ${audio ? audio.original_name : 'registro manual'}).`
  ].join('\n');

  const bodyContent = [
    `ATA DA REUNIÃO — ${meeting.colegiado_name.toUpperCase()}`,
    '',
    `Aos ${meeting.meeting_date}, às ${meeting.meeting_time}, em formato ${meeting.modality} (${header.local}), reuniu-se o colegiado ${meeting.colegiado_name} (${meeting.colegiado_code}) em sessão de caráter ${meeting.session_mode.toLowerCase()}, sob o título "${meeting.title}".`,
    '',
    `MEMBROS PRESENTES: ${presentesTxt}.`,
    `AUSÊNCIAS JUSTIFICADAS: ${justTxt}.`,
    `AUSÊNCIAS: ${ausentesTxt}.`,
    '',
    `PAUTA E DELIBERAÇÕES (RASCUNHO GERADO POR IA — REQUER REVISÃO HUMANA OBRIGATÓRIA):`,
    `1. Abertura dos trabalhos e verificação de quórum (${header.quorumAtingido ? 'quórum regimental atingido' : 'quórum regimental não atingido'}).`,
    `2. Deliberação sobre a pauta: ${meeting.agenda}.`,
    `3. [Revisar e complementar com as deliberações nominais, votações e observações da sessão a partir da transcrição do áudio].`,
    '',
    'Nada mais havendo a tratar, a sessão foi encerrada e lavrou-se a presente ata que, após revisão e homologação formal, seguirá para assinatura eletrônica dos membros.'
  ].join('\n');

  const referrals = '1. Revisar e validar os encaminhamentos e prazos definidos nesta reunião antes da homologação.';
  return { provider: 'mock', transcript, bodyContent, referrals };
}

async function runGeminiProvider({ cfg, meeting, audio, header }) {
  if (!cfg.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY não configurada no .env.');
  }
  const parts = [];
  if (audio) {
    const fullPath = path.join(cfg.STORAGE_DIR, audio.storage_key);
    if (fs.existsSync(fullPath)) {
      const stat = fs.statSync(fullPath);
      if (stat.size <= 18 * 1024 * 1024) {
        const b64 = fs.readFileSync(fullPath).toString('base64');
        parts.push({ inlineData: { mimeType: audio.mime_type, data: b64 } });
      }
    }
  }

  parts.push({
    text: `Você é secretário acadêmico da UNI-CET (SIGAR). Transcreva o áudio (se presente) e gere um rascunho formal de ata seguindo a RN012 em JSON puro com as chaves: "transcript", "bodyContent" e "referrals".
Dados oficiais da reunião:
- Colegiado: ${header.colegiado}
- Título: ${header.titulo}
- Data/Hora: ${header.data} às ${header.horario} (${header.modalidade} - ${header.local})
- Pauta: ${meeting.agenda}
- Presentes: ${header.presentes.join(', ') || 'Não registrados'}
- Ausentes: ${header.ausentes.join(', ') || 'Nenhum'}
- Justificados: ${header.justificados.join(', ') || 'Nenhum'}`
  });

  const model = cfg.GEMINI_MODEL || 'gemini-2.0-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.GEMINI_API_KEY)}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json' }
    })
  });

  if (!resp.ok) {
    const errTxt = await resp.text();
    throw new Error(`Erro na API Gemini (HTTP ${resp.status}): ${errTxt.slice(0, 240)}`);
  }
  const data = await resp.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const parsed = JSON.parse(rawText);
  return {
    provider: 'gemini',
    transcript: String(parsed.transcript || ''),
    bodyContent: String(parsed.bodyContent || ''),
    referrals: String(parsed.referrals || '')
  };
}

async function runOpenAIProvider({ cfg, meeting, audio, header }) {
  if (!cfg.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY não configurada no .env.');
  }
  let transcript = '';
  if (audio) {
    const fullPath = path.join(cfg.STORAGE_DIR, audio.storage_key);
    if (fs.existsSync(fullPath)) {
      const form = new FormData();
      const blob = new Blob([fs.readFileSync(fullPath)], { type: audio.mime_type });
      form.append('file', blob, audio.original_name || 'audio.webm');
      form.append('model', cfg.OPENAI_TRANSCRIBE_MODEL || 'whisper-1');
      form.append('language', 'pt');
      const trResp = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.OPENAI_API_KEY}` },
        body: form
      });
      if (!trResp.ok) {
        const errTxt = await trResp.text();
        throw new Error(`Erro Whisper OpenAI (HTTP ${trResp.status}): ${errTxt.slice(0, 240)}`);
      }
      const trData = await trResp.json();
      transcript = trData.text || '';
    }
  }

  const chatResp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.OPENAI_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: cfg.OPENAI_CHAT_MODEL || 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Você é secretário institucional da UNI-CET. Responda apenas JSON com chaves "bodyContent" e "referrals" no formato formal de ata (RN012).' },
        { role: 'user', content: `Colegiado: ${header.colegiado}\nTítulo: ${header.titulo}\nData: ${header.data} ${header.horario}\nPauta: ${meeting.agenda}\nPresentes: ${header.presentes.join(', ')}\nTranscrição:\n${transcript}` }
      ]
    })
  });
  if (!chatResp.ok) {
    const errTxt = await chatResp.text();
    throw new Error(`Erro Chat OpenAI (HTTP ${chatResp.status}): ${errTxt.slice(0, 240)}`);
  }
  const chatData = await chatResp.json();
  const parsed = JSON.parse(chatData?.choices?.[0]?.message?.content || '{}');
  return {
    provider: 'openai',
    transcript,
    bodyContent: String(parsed.bodyContent || ''),
    referrals: String(parsed.referrals || '')
  };
}

async function executeAiJob(db, { jobId, meeting, audio, actor, req }) {
  const cfg = loadEnv();
  const providerName = (cfg.AI_PROVIDER || 'mock').toLowerCase();
  const startedAt = new Date().toISOString();

  db.prepare("UPDATE ai_jobs SET status = 'RUNNING', started_at = ? WHERE id = ?").run(startedAt, jobId);

  try {
    const participants = db.prepare(`
      SELECT mp.user_id, mp.attendance_status, u.full_name, jr.name AS job_role_name
      FROM meeting_participants mp
      JOIN users u ON u.id = mp.user_id
      LEFT JOIN job_roles jr ON jr.id = u.job_role_id
      WHERE mp.meeting_id = ?
      ORDER BY u.full_name
    `).all(meeting.id);

    const header = buildFormalHeader(meeting, participants);

    let result;
    if (providerName === 'gemini') {
      result = await runGeminiProvider({ cfg, meeting, audio, header });
    } else if (providerName === 'openai') {
      result = await runOpenAIProvider({ cfg, meeting, audio, header });
    } else {
      result = await runMockProvider({ meeting, audio, header });
    }

    const finishedAt = new Date().toISOString();
    const transcriptId = generateId('trn');
    db.prepare(`
      INSERT INTO transcripts (id, meeting_id, audio_id, ai_job_id, provider, raw_text, segments_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, '[]', ?)
    `).run(transcriptId, meeting.id, audio?.id || null, jobId, result.provider, result.transcript, finishedAt);

    // Cria ou atualiza rascunho da ata em status RASCUNHO_IA (RN005: nunca publica/homologa automaticamente)
    let minute = db.prepare('SELECT * FROM minutes WHERE meeting_id = ?').get(meeting.id);
    if (minute && ['HOMOLOGADA', 'EM_ASSINATURA', 'ASSINADA_BLOQUEADA'].includes(minute.status)) {
      throw new Error('Não é possível sobrescrever ata já homologada ou assinada.');
    }

    const colegiado = { id: meeting.colegiado_id, code: meeting.colegiado_code, name: meeting.colegiado_name };
    const nextVersion = minute ? minute.current_version_num + 1 : 1;
    const canonical = canonicalMinutePayload({
      meeting,
      colegiado,
      versionNumber: nextVersion,
      header,
      bodyContent: result.bodyContent,
      referrals: result.referrals,
      attendance: participants
    });
    const contentSha = sha256String(canonical);

    if (!minute) {
      const minuteId = generateId('min');
      db.prepare(`
        INSERT INTO minutes (id, meeting_id, status, current_version_num, created_at, updated_at)
        VALUES (?, ?, 'RASCUNHO_IA', 1, ?, ?)
      `).run(minuteId, meeting.id, finishedAt, finishedAt);
      minute = { id: minuteId, current_version_num: 1 };
    } else {
      db.prepare("UPDATE minutes SET status = 'RASCUNHO_IA', current_version_num = ?, updated_at = ? WHERE id = ?")
        .run(nextVersion, finishedAt, minute.id);
    }

    db.prepare(`
      INSERT INTO minute_versions (
        id, minute_id, version_number, source, header_json, body_content, referrals, content_sha256, created_by, created_at
      ) VALUES (?, ?, ?, 'IA', ?, ?, ?, ?, ?, ?)
    `).run(
      generateId('mv'), minute.id, nextVersion, JSON.stringify(header),
      result.bodyContent, result.referrals, contentSha, actor.id, finishedAt
    );

    db.prepare("UPDATE ai_jobs SET status = 'COMPLETED', finished_at = ? WHERE id = ?").run(finishedAt, jobId);

    logAudit(db, {
      actor,
      action: 'AI_DRAFT_GENERATED',
      entityType: 'minute',
      entityId: minute.id,
      req,
      metadata: { jobId, provider: result.provider, version: nextVersion, audioId: audio?.id || null }
    });

    return { ok: true, jobId, minuteId: minute.id, transcriptId, version: nextVersion, provider: result.provider };
  } catch (err) {
    db.prepare("UPDATE ai_jobs SET status = 'FAILED', error_message = ?, finished_at = ? WHERE id = ?")
      .run(String(err.message || err), new Date().toISOString(), jobId);
    logAudit(db, {
      actor,
      action: 'AI_JOB_FAILED',
      entityType: 'ai_job',
      entityId: jobId,
      req,
      metadata: { error: String(err.message || err) }
    });
    throw err;
  }
}

module.exports = { buildFormalHeader, executeAiJob };
