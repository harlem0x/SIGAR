/* SIGAR – Servidor local (arquivos estáticos + envio real de e-mails com Nodemailer) */
const http = require('http');
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

const ROOT_DIR = __dirname;
const ENV_PATH = path.join(ROOT_DIR, '.env');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.ics': 'text/calendar; charset=utf-8'
};

function loadEnv() {
  const cfg = {
    PORT: process.env.PORT || '3000',
    SMTP_HOST: process.env.SMTP_HOST || 'smtp.gmail.com',
    SMTP_PORT: process.env.SMTP_PORT || '465',
    SMTP_SECURE: process.env.SMTP_SECURE || 'true',
    SMTP_USER: process.env.SMTP_USER || '',
    SMTP_PASS: process.env.SMTP_PASS || '',
    SMTP_FROM: process.env.SMTP_FROM || ''
  };
  if (fs.existsSync(ENV_PATH)) {
    const lines = fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim();
      let val = line.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key in cfg) cfg[key] = val;
    }
  }
  return cfg;
}

function saveEnv(cfg) {
  const safe = v => String(v ?? '').replace(/[\r\n]/g, '').trim();
  const content = [
    '# Configuração SMTP gerada pelo SIGAR (NÃO envie este arquivo ao Git)',
    `PORT=${safe(cfg.PORT || '3000')}`,
    `SMTP_HOST=${safe(cfg.SMTP_HOST || 'smtp.gmail.com')}`,
    `SMTP_PORT=${safe(cfg.SMTP_PORT || '465')}`,
    `SMTP_SECURE=${String(cfg.SMTP_SECURE) === 'false' ? 'false' : 'true'}`,
    `SMTP_USER=${safe(cfg.SMTP_USER)}`,
    `SMTP_PASS=${safe(cfg.SMTP_PASS)}`,
    `SMTP_FROM=${safe(cfg.SMTP_FROM)}`
  ].join('\n') + '\n';
  fs.writeFileSync(ENV_PATH, content, 'utf8');
}

function isSmtpConfigured(cfg) {
  return Boolean(cfg.SMTP_HOST && cfg.SMTP_USER && cfg.SMTP_PASS);
}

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
        pass: cfg.SMTP_PASS.replace(/\s+/g, '')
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

function buildIcsContent(meeting, type, organizerEmail) {
  const isCancel = type === 'cancelamento';
  const [y, m, d] = (meeting.data || '2026-01-01').split('-').map(Number);
  const [hh, mm] = (meeting.hora || '09:00').split(':').map(Number);
  const start = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0);
  const end = new Date(start.getTime() + ((Number(meeting.duracao) || 60) * 60000));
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
    `SUMMARY:${esc(meeting.titulo || 'Reunião SIGAR')}`,
    `DESCRIPTION:${esc(meeting.descricao || 'Reunião gerenciada pelo SIGAR - UNI-CET')}`,
    `LOCATION:${esc(meeting.local || meeting.modalidade || 'UNI-CET')}`,
    `STATUS:${isCancel ? 'CANCELLED' : 'CONFIRMED'}`
  ];
  if (organizerEmail) {
    lines.push(`ORGANIZER;CN=SIGAR UNI-CET:mailto:${organizerEmail}`);
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
}

function buildEmailTemplate({ type, meeting, customMessage, senderName }) {
  const isCancel = type === 'cancelamento';
  const isReminder = type === 'lembrete' || type === 'lembrete_auto';
  const isUpdate = type === 'alteracao';

  const badge = isCancel
    ? 'REUNIÃO CANCELADA'
    : isReminder
      ? 'LEMBRETE DE REUNIÃO'
      : isUpdate
        ? 'REUNIÃO ATUALIZADA'
        : 'CONVOCAÇÃO DE REUNIÃO';

  const accent = isCancel ? '#b91c1c' : '#0c5c3a';
  const softBg = isCancel ? '#fef2f2' : '#dff5ea';
  const dateBR = fmtDateBR(meeting.data);
  const subjectPrefix = isCancel
    ? '[CANCELADA]'
    : isReminder
      ? '[Lembrete]'
      : isUpdate
        ? '[Atualização]'
        : '[Convite]';

  const subject = `${subjectPrefix} ${meeting.titulo || 'Reunião SIGAR'} — ${dateBR} às ${meeting.hora || ''}`;

  const textLines = [
    `${badge} - SIGAR (UNI-CET)`,
    '',
    `Reunião: ${meeting.titulo || ''}`,
    `Data: ${dateBR} às ${meeting.hora || ''} (${meeting.duracao || 60} min)`,
    `Formato: ${meeting.modalidade || 'Presencial'}${meeting.local ? ' • ' + meeting.local : ''}`
  ];
  if (meeting.descricao) textLines.push(`Pauta: ${meeting.descricao}`);
  if (customMessage && customMessage.trim()) {
    textLines.push('', `${isCancel ? 'Motivo / Observação' : 'Mensagem'}: ${customMessage.trim()}`);
  }
  textLines.push('', `Enviado por: ${senderName || 'SIGAR UNI-CET'}`);

  const html = `<!doctype html>
<html lang="pt-BR">
<body style="margin:0;padding:24px;background:#f3f6f4;font-family:Inter,Segoe UI,Arial,sans-serif;color:#12201a">
  <div style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #dfe7e2">
    <div style="background:${accent};color:#ffffff;padding:22px 26px">
      <div style="font-size:12px;font-weight:700;letter-spacing:.08em;opacity:.9">${badge}</div>
      <h1 style="margin:6px 0 0;font-size:22px;line-height:1.25">${escHtml(meeting.titulo || 'Reunião SIGAR')}</h1>
    </div>
    <div style="padding:24px 26px">
      <div style="background:${softBg};border-radius:12px;padding:14px 16px;margin-bottom:18px">
        <p style="margin:0 0 6px;font-size:14px"><strong>Data:</strong> ${escHtml(dateBR)} às ${escHtml(meeting.hora || '--:--')} (${escHtml(meeting.duracao || 60)} min)</p>
        <p style="margin:0;font-size:14px"><strong>Formato:</strong> ${escHtml(meeting.modalidade || 'Presencial')}${meeting.local ? ' • ' + escHtml(meeting.local) : ''}</p>
      </div>
      ${meeting.descricao ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.5"><strong>Pauta:</strong><br>${escHtml(meeting.descricao).replace(/\n/g, '<br>')}</p>` : ''}
      ${customMessage && customMessage.trim() ? `<div style="border-left:4px solid ${accent};padding:10px 14px;background:#f8faf9;border-radius:0 8px 8px 0;margin:14px 0;font-size:14px;line-height:1.5"><strong>${isCancel ? 'Motivo do cancelamento:' : 'Mensagem:'}</strong><br>${escHtml(customMessage.trim()).replace(/\n/g, '<br>')}</div>` : ''}
      <p style="margin:18px 0 0;font-size:13px;color:#5b6b63">
        ${isCancel
          ? 'Este evento foi cancelado no SIGAR. O anexo .ics atualiza o cancelamento no seu calendário.'
          : 'O arquivo de calendário (.ics) segue em anexo para você adicionar facilmente à sua agenda.'}
      </p>
    </div>
    <div style="padding:14px 26px;border-top:1px solid #dfe7e2;font-size:12px;color:#5b6b63;background:#fafcfb">
      Enviado por <strong>${escHtml(senderName || 'SIGAR')}</strong> • SIGAR – UNI-CET
    </div>
  </div>
</body>
</html>`;

  return { subject, text: textLines.join('\n'), html };
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Requisição muito grande.'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON inválido.'));
      }
    });
    req.on('error', reject);
  });
}

function friendlySmtpError(err) {
  const msg = String(err?.message || err || 'Erro desconhecido');
  if (/Invalid login|Username and Password not accepted|535|EAUTH/i.test(msg)) {
    return 'Falha de autenticação SMTP. No Gmail, ative a Verificação em 2 etapas e use uma "Senha de app" de 16 caracteres (não a senha comum da conta).';
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT/i.test(msg)) {
    return `Não foi possível conectar ao servidor SMTP (${msg}). Verifique host, porta e conexão com a internet.`;
  }
  return msg;
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(urlObj.pathname);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
    });
    return res.end();
  }

  /* ================= API DE E-MAIL ================= */
  if (pathname === '/api/email/status' && req.method === 'GET') {
    const cfg = loadEnv();
    const configured = isSmtpConfigured(cfg);
    return sendJson(res, 200, {
      online: true,
      configured,
      mode: configured ? 'smtp' : 'ethereal',
      host: cfg.SMTP_HOST,
      port: Number(cfg.SMTP_PORT) || 465,
      secure: cfg.SMTP_SECURE !== 'false',
      user: cfg.SMTP_USER,
      from: cfg.SMTP_FROM
    });
  }

  if (pathname === '/api/email/config' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const current = loadEnv();
      const updated = {
        PORT: current.PORT || '3000',
        SMTP_HOST: (body.host || current.SMTP_HOST || 'smtp.gmail.com').trim(),
        SMTP_PORT: String(body.port || current.SMTP_PORT || '465'),
        SMTP_SECURE: body.secure === false ? 'false' : 'true',
        SMTP_USER: (body.user ?? current.SMTP_USER).trim(),
        SMTP_PASS: body.pass ? String(body.pass).trim() : current.SMTP_PASS,
        SMTP_FROM: (body.from ?? current.SMTP_FROM).trim()
      };

      if (body.clear) {
        updated.SMTP_USER = '';
        updated.SMTP_PASS = '';
        updated.SMTP_FROM = '';
      }

      saveEnv(updated);

      if (body.verify && isSmtpConfigured(updated)) {
        const { transporter } = await getTransporter(updated, false);
        await transporter.verify();
      }

      return sendJson(res, 200, {
        ok: true,
        configured: isSmtpConfigured(updated),
        mode: isSmtpConfigured(updated) ? 'smtp' : 'ethereal',
        user: updated.SMTP_USER,
        host: updated.SMTP_HOST
      });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: friendlySmtpError(err) });
    }
  }

  if (pathname === '/api/email/test' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const to = String(body.to || '').trim();
      if (!/^\S+@\S+\.\S+$/.test(to)) {
        return sendJson(res, 400, { ok: false, error: 'Informe um e-mail de destino válido para o teste.' });
      }
      const cfg = loadEnv();
      const forceEthereal = body.mode === 'ethereal';
      const { transporter, from, mode } = await getTransporter(cfg, forceEthereal);
      const testType = body.type === 'cancelamento' ? 'cancelamento' : 'convocacao';
      const today = new Date();
      const pad = n => String(n).padStart(2, '0');
      const sampleMeeting = {
        id: 'teste_' + Date.now(),
        titulo: 'Reunião de Teste do SIGAR',
        data: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`,
        hora: `${pad((today.getHours() + 1) % 24)}:00`,
        duracao: 30,
        modalidade: 'Online',
        local: 'Sala Virtual UNI-CET',
        descricao: 'Este é um e-mail de teste automático enviado pelo servidor local do SIGAR.'
      };
      const tpl = buildEmailTemplate({
        type: testType,
        meeting: sampleMeeting,
        customMessage: testType === 'cancelamento'
          ? 'Teste de aviso de cancelamento de reunião.'
          : 'Se você recebeu este e-mail, o envio automático do SIGAR está funcionando!',
        senderName: body.senderName || 'Teste SIGAR'
      });
      const ics = buildIcsContent(sampleMeeting, testType, cfg.SMTP_USER);
      const info = await transporter.sendMail({
        from,
        to,
        subject: tpl.subject,
        text: tpl.text,
        html: tpl.html,
        attachments: [{
          filename: testType === 'cancelamento' ? 'cancelamento-sigar.ics' : 'convite-sigar.ics',
          content: ics,
          contentType: `text/calendar; charset=utf-8; method=${testType === 'cancelamento' ? 'CANCEL' : 'REQUEST'}`
        }]
      });
      const previewUrl = mode === 'ethereal' ? nodemailer.getTestMessageUrl(info) : null;
      return sendJson(res, 200, {
        ok: true,
        mode,
        sentTo: [to],
        messageId: info.messageId,
        previewUrl
      });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: friendlySmtpError(err) });
    }
  }

  if (pathname === '/api/email/send' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const meeting = body.meeting;
      const type = body.type || 'lembrete';
      const recipients = (Array.isArray(body.recipients) ? body.recipients : [])
        .map(r => (typeof r === 'string' ? r : r?.email))
        .filter(e => e && /^\S+@\S+\.\S+$/.test(e));

      if (!meeting || !recipients.length) {
        return sendJson(res, 400, { ok: false, error: 'Informe a reunião e pelo menos um destinatário com e-mail válido.' });
      }

      const cfg = loadEnv();
      const forceEthereal = body.mode === 'ethereal';
      const { transporter, from, mode } = await getTransporter(cfg, forceEthereal);
      const tpl = buildEmailTemplate({
        type,
        meeting,
        customMessage: body.customMessage || '',
        senderName: body.senderName || 'SIGAR UNI-CET'
      });
      const ics = buildIcsContent(meeting, type, cfg.SMTP_USER);

      const info = await transporter.sendMail({
        from,
        to: recipients.join(', '),
        subject: tpl.subject,
        text: tpl.text,
        html: tpl.html,
        attachments: [{
          filename: type === 'cancelamento' ? 'cancelamento-reuniao.ics' : 'reuniao-sigar.ics',
          content: ics,
          contentType: `text/calendar; charset=utf-8; method=${type === 'cancelamento' ? 'CANCEL' : 'REQUEST'}`
        }]
      });

      const previewUrl = mode === 'ethereal' ? nodemailer.getTestMessageUrl(info) : null;
      return sendJson(res, 200, {
        ok: true,
        mode,
        sentTo: recipients,
        messageId: info.messageId,
        previewUrl
      });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: friendlySmtpError(err) });
    }
  }

  /* ================= ARQUIVOS ESTÁTICOS ================= */
  if (pathname === '/' || pathname === '/index.html') {
    res.writeHead(302, { Location: '/html/index.html' });
    return res.end();
  }

  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(ROOT_DIR, safePath);
  if (!filePath.startsWith(ROOT_DIR) || path.basename(filePath) === '.env' || safePath.includes('node_modules')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Acesso negado.');
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Arquivo não encontrado.');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

const initialCfg = loadEnv();
const PORT = Number(initialCfg.PORT) || 3000;
server.listen(PORT, '127.0.0.1', () => {
  const mode = isSmtpConfigured(initialCfg)
    ? `SMTP REAL (${initialCfg.SMTP_USER} via ${initialCfg.SMTP_HOST})`
    : 'MODO TESTE ETHEREAL (configure Gmail/SMTP na interface ou no arquivo .env)';
  console.log(`\nSIGAR rodando em: http://localhost:${PORT}`);
  console.log(`Serviço de e-mail: ${mode}\n`);
});
