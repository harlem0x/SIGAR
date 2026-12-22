/* SIGAR – Serviço de E-mail real (Nodemailer + Ethereal + .ics + OTP + Logs) */
const nodemailer = require('nodemailer');
const { loadEnv, isSmtpConfigured } = require('../config/env');
const { generateId } = require('../utils/crypto');

let cachedEthereal = null;

async function getTransporter(cfg, forceEthereal = false) {
  if (!forceEthereal && isSmtpConfigured(cfg)) {
    const port = Number(cfg.SMTP_PORT) || 465;
    const secure = cfg.SMTP_SECURE !== 'false' && port === 465;
    const transporter = nodemailer.createTransport({
      host: cfg.SMTP_HOST,
      port,
      secure,
      auth: {
        user: cfg.SMTP_USER,
        pass: String(cfg.SMTP_PASS || '').replace(/\s+/g, '')
      }
    });
    return {
      mode: 'smtp',
      from: cfg.SMTP_FROM || `SIGAR UNI-CET <${cfg.SMTP_USER}>`,
      transporter
    };
  }

  if (!cachedEthereal) {
    cachedEthereal = await nodemailer.createTestAccount();
  }
  const transporter = nodemailer.createTransport({
    host: cachedEthereal.smtp.host,
    port: cachedEthereal.smtp.port,
    secure: cachedEthereal.smtp.secure,
    auth: {
      user: cachedEthereal.user,
      pass: cachedEthereal.pass
    }
  });
  return {
    mode: 'ethereal',
    from: `SIGAR UNI-CET <${cachedEthereal.user}>`,
    transporter
  };
}

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function fmtDateBR(isoDate) {
  if (!isoDate || !isoDate.includes('-')) return isoDate || '--/--/----';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

function friendlySmtpError(err) {
  const msg = String(err?.message || err || 'Erro desconhecido');
  if (/Invalid login|Username and Password not accepted|535|EAUTH/i.test(msg)) {
    return 'Falha de autenticação SMTP. No Gmail, ative a Verificação em 2 etapas e use uma "Senha de app" de 16 caracteres.';
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT/i.test(msg)) {
    return `Não foi possível conectar ao servidor SMTP (${msg}). Verifique host, porta e internet.`;
  }
  return msg;
}

function buildIcsContent(meeting, type, organizerEmail) {
  const isCancel = type === 'cancelamento';
  const dateStr = meeting.meeting_date || meeting.data || '2026-01-01';
  const timeStr = meeting.meeting_time || meeting.hora || '09:00';
  const dur = Number(meeting.duration_minutes || meeting.duracao) || 60;
  const title = meeting.title || meeting.titulo || 'Reunião SIGAR';
  const desc = meeting.agenda || meeting.descricao || 'Reunião gerenciada pelo SIGAR - UNI-CET';
  const loc = meeting.location_or_link || meeting.local || meeting.modality || meeting.modalidade || 'UNI-CET';

  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const start = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0);
  const end = new Date(start.getTime() + dur * 60000);
  const pad = n => String(n).padStart(2, '0');
  const fmt = dt => `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}T${pad(dt.getHours())}${pad(dt.getMinutes())}00`;
  const esc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SIGAR//UNI-CET//PT',
    'CALSCALE:GREGORIAN',
    `METHOD:${isCancel ? 'CANCEL' : 'REQUEST'}`,
    'BEGIN:VEVENT',
    `UID:${meeting.id || Date.now()}@sigar.unicet`,
    `SEQUENCE:${isCancel ? 2 : (type === 'alteracao' ? 1 : 0)}`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${esc(title)}`,
    `DESCRIPTION:${esc(desc)}`,
    `LOCATION:${esc(loc)}`,
    `STATUS:${isCancel ? 'CANCELLED' : 'CONFIRMED'}`
  ];
  if (organizerEmail) lines.push(`ORGANIZER;CN=SIGAR UNI-CET:mailto:${organizerEmail}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
}

function buildMeetingEmailTemplate({ type, meeting, customMessage = '', senderName = 'SIGAR UNI-CET' }) {
  const isCancel = type === 'cancelamento';
  const isReminder = type === 'lembrete' || type === 'lembrete_auto';
  const isUpdate = type === 'alteracao';
  const isAta = type === 'ata_assinatura';

  const badge = isCancel ? 'REUNIÃO CANCELADA'
    : isAta ? 'ATA LIBERADA PARA ASSINATURA'
    : isReminder ? 'LEMBRETE DE REUNIÃO'
    : isUpdate ? 'RETIFICAÇÃO DE REUNIÃO'
    : 'CONVOCAÇÃO OFICIAL DE REUNIÃO';

  const accent = isCancel ? '#b91c1c' : '#0c5c3a';
  const softBg = isCancel ? '#fef2f2' : '#dff5ea';
  const title = meeting.title || meeting.titulo || 'Reunião SIGAR';
  const dateBR = fmtDateBR(meeting.meeting_date || meeting.data);
  const timeStr = meeting.meeting_time || meeting.hora || '--:--';
  const dur = meeting.duration_minutes || meeting.duracao || 60;
  const mod = meeting.modality || meeting.modalidade || 'Presencial';
  const loc = meeting.location_or_link || meeting.local || '';
  const agenda = meeting.agenda || meeting.descricao || '';
  const colegiado = meeting.colegiado_name || meeting.colegiadoName || '';

  const prefix = isCancel ? '[CANCELADA]'
    : isAta ? '[Assinatura de Ata]'
    : isReminder ? '[Lembrete]'
    : isUpdate ? '[Retificação]'
    : '[Convocação]';

  const subject = `${prefix} ${title} — ${dateBR} às ${timeStr}`;
  const textLines = [
    `${badge} - SIGAR (UNI-CET)`,
    colegiado ? `Colegiado: ${colegiado}` : '',
    `Reunião: ${title}`,
    `Data: ${dateBR} às ${timeStr} (${dur} min)`,
    `Formato: ${mod}${loc ? ' • ' + loc : ''}`,
    agenda ? `Pauta: ${agenda}` : '',
    customMessage ? `\nMensagem: ${customMessage}` : '',
    `\nEnviado por: ${senderName}`
  ].filter(Boolean);

  const html = `<!doctype html>
<html lang="pt-BR">
<body style="margin:0;padding:24px;background:#f3f6f4;font-family:Inter,Segoe UI,Arial,sans-serif;color:#12201a">
  <div style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #dfe7e2">
    <div style="background:${accent};color:#ffffff;padding:22px 26px">
      <div style="font-size:12px;font-weight:700;letter-spacing:.08em;opacity:.9">${badge}</div>
      <h1 style="margin:6px 0 0;font-size:21px;line-height:1.25">${escHtml(title)}</h1>
      ${colegiado ? `<div style="margin-top:6px;font-size:13px;opacity:.9">${escHtml(colegiado)}</div>` : ''}
    </div>
    <div style="padding:24px 26px">
      <div style="background:${softBg};border-radius:12px;padding:14px 16px;margin-bottom:18px">
        <p style="margin:0 0 6px;font-size:14px"><strong>Data:</strong> ${escHtml(dateBR)} às ${escHtml(timeStr)} (${escHtml(dur)} min)</p>
        <p style="margin:0;font-size:14px"><strong>Formato:</strong> ${escHtml(mod)}${loc ? ' • ' + escHtml(loc) : ''}</p>
      </div>
      ${agenda ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.5"><strong>Pauta:</strong><br>${escHtml(agenda).replace(/\n/g, '<br>')}</p>` : ''}
      ${customMessage ? `<div style="border-left:4px solid ${accent};padding:10px 14px;background:#f8faf9;border-radius:0 8px 8px 0;margin:14px 0;font-size:14px;line-height:1.5">${escHtml(customMessage).replace(/\n/g, '<br>')}</div>` : ''}
    </div>
    <div style="padding:14px 26px;border-top:1px solid #dfe7e2;font-size:12px;color:#5b6b63;background:#fafcfb">
      Enviado por <strong>${escHtml(senderName)}</strong> • SIGAR – UNI-CET
    </div>
  </div>
</body>
</html>`;

  return { subject, text: textLines.join('\n'), html };
}

function logEmail(db, { meetingId = null, type, recipients, mode, status, messageId = '', previewUrl = '', errorMessage = '', sentBy = null }) {
  if (!db) return;
  db.prepare(`
    INSERT INTO email_logs (
      id, meeting_id, type, recipients_json, mode, status, message_id, preview_url, error_message, sent_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    generateId('eml'),
    meetingId,
    type,
    JSON.stringify(recipients || []),
    mode,
    status,
    messageId || '',
    previewUrl || '',
    errorMessage || '',
    sentBy,
    new Date().toISOString()
  );
}

async function sendMeetingEmail(db, { type = 'convocacao', meeting, recipients, customMessage = '', senderName = 'SIGAR UNI-CET', sentBy = null, forceEthereal = false }) {
  const emails = (Array.isArray(recipients) ? recipients : [])
    .map(r => (typeof r === 'string' ? r : r?.email))
    .filter(e => e && /^\S+@\S+\.\S+$/.test(e));

  if (!emails.length) return { ok: false, skipped: true, reason: 'Sem destinatários válidos.' };

  const cfg = loadEnv();
  if (process.env.SIGAR_DISABLE_OUTBOUND_EMAIL === '1') {
    logEmail(db, { meetingId: meeting?.id || null, type, recipients: emails, mode: 'simulated', status: 'SENT', messageId: 'sim-' + Date.now(), sentBy });
    return { ok: true, mode: 'simulated', sentTo: emails, messageId: 'sim', previewUrl: null };
  }

  try {
    const { transporter, from, mode } = await getTransporter(cfg, forceEthereal);
    const tpl = buildMeetingEmailTemplate({ type, meeting, customMessage, senderName });
    const attachments = [];
    if (type !== 'ata_assinatura') {
      const ics = buildIcsContent(meeting, type, cfg.SMTP_USER);
      attachments.push({
        filename: type === 'cancelamento' ? 'cancelamento-reuniao.ics' : 'reuniao-sigar.ics',
        content: ics,
        contentType: `text/calendar; charset=utf-8; method=${type === 'cancelamento' ? 'CANCEL' : 'REQUEST'}`
      });
    }

    const info = await transporter.sendMail({
      from,
      to: emails.join(', '),
      subject: tpl.subject,
      text: tpl.text,
      html: tpl.html,
      attachments
    });

    const previewUrl = mode === 'ethereal' ? (nodemailer.getTestMessageUrl(info) || '') : '';
    logEmail(db, {
      meetingId: meeting?.id || null,
      type,
      recipients: emails,
      mode,
      status: 'SENT',
      messageId: info.messageId || '',
      previewUrl,
      sentBy
    });

    return { ok: true, mode, sentTo: emails, messageId: info.messageId, previewUrl: previewUrl || null };
  } catch (err) {
    const errMsg = friendlySmtpError(err);
    logEmail(db, {
      meetingId: meeting?.id || null,
      type,
      recipients: emails,
      mode: isSmtpConfigured(cfg) ? 'smtp' : 'ethereal',
      status: 'FAILED',
      errorMessage: errMsg,
      sentBy
    });
    return { ok: false, error: errMsg };
  }
}

async function sendSecurityCodeEmail(db, { to, subject, headline, codeOrLink, detail, type = 'otp_assinatura', meetingId = null, sentBy = null }) {
  const cfg = loadEnv();
  if (process.env.SIGAR_DISABLE_OUTBOUND_EMAIL === '1') {
    logEmail(db, { meetingId, type, recipients: [to], mode: 'simulated', status: 'SENT', messageId: 'sim-sec-' + Date.now(), sentBy });
    return { ok: true, mode: 'simulated', previewUrl: null };
  }
  try {
    const { transporter, from, mode } = await getTransporter(cfg, false);
    const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:24px;background:#f3f6f4;font-family:Inter,Arial,sans-serif;color:#12201a">
      <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;border:1px solid #dfe7e2;overflow:hidden">
        <div style="background:#0c5c3a;color:#fff;padding:20px 24px"><h2 style="margin:0;font-size:19px">${escHtml(headline)}</h2></div>
        <div style="padding:24px">
          <p style="margin:0 0 14px;font-size:14px">${escHtml(detail)}</p>
          <div style="background:#dff5ea;color:#0c5c3a;font-size:26px;font-weight:800;letter-spacing:.15em;text-align:center;padding:14px;border-radius:12px">${escHtml(codeOrLink)}</div>
          <p style="margin:14px 0 0;font-size:12px;color:#5b6b63">Este código expira em 10 minutos e é de uso único. Não compartilhe.</p>
        </div>
      </div>
    </body></html>`;

    const info = await transporter.sendMail({
      from,
      to,
      subject,
      text: `${headline}\n\n${detail}\n\nCódigo: ${codeOrLink}\nVálido por 10 minutos.`,
      html
    });
    const previewUrl = mode === 'ethereal' ? (nodemailer.getTestMessageUrl(info) || '') : '';
    logEmail(db, { meetingId, type, recipients: [to], mode, status: 'SENT', messageId: info.messageId || '', previewUrl, sentBy });
    return { ok: true, mode, previewUrl: previewUrl || null };
  } catch (err) {
    const errMsg = friendlySmtpError(err);
    logEmail(db, { meetingId, type, recipients: [to], mode: 'error', status: 'FAILED', errorMessage: errMsg, sentBy });
    return { ok: false, error: errMsg };
  }
}

module.exports = {
  getTransporter,
  friendlySmtpError,
  buildIcsContent,
  sendMeetingEmail,
  sendSecurityCodeEmail
};
