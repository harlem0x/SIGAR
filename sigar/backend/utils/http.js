/* SIGAR – Utilitários HTTP, cookies, rate-limit, multipart e validação de magic bytes */

class AppError extends Error {
  constructor(status, message, code = 'ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const rateBuckets = new Map();

function checkRateLimit(key, maxRequests, windowMs) {
  const now = Date.now();
  const bucket = rateBuckets.get(key) || [];
  const valid = bucket.filter(ts => now - ts < windowMs);
  if (valid.length >= maxRequests) {
    rateBuckets.set(key, valid);
    throw new AppError(429, 'Muitas requisições em pouco tempo. Aguarde alguns instantes e tente novamente.', 'RATE_LIMITED');
  }
  valid.push(now);
  rateBuckets.set(key, valid);
}

function resetRateLimits() {
  rateBuckets.clear();
}

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '127.0.0.1';
}

function getUserAgent(req) {
  return String(req.headers['user-agent'] || '').slice(0, 300);
}

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie;
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function buildCookieHeader(name, value, { maxAgeSeconds = null, httpOnly = true, sameSite = 'Lax', secure = false } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/'];
  if (maxAgeSeconds !== null) parts.push(`Max-Age=${maxAgeSeconds}`);
  if (httpOnly) parts.push('HttpOnly');
  if (sameSite) parts.push(`SameSite=${sameSite}`);
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function securityHeaders(extra = {}) {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
    ...extra
  };
}

function sendJson(res, status, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(status, securityHeaders({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  }));
  res.end(payload);
}

function sendError(res, err) {
  if (err instanceof AppError) {
    return sendJson(res, err.status, { ok: false, error: err.message, code: err.code });
  }
  const msg = String(err?.message || 'Erro interno no servidor.');
  if (msg.includes('RN004:') || msg.includes('RN007:') || msg.includes('RNF002:')) {
    return sendJson(res, 423, { ok: false, error: msg, code: 'IMMUTABLE_RECORD' });
  }
  if (msg.includes('UNIQUE constraint failed')) {
    return sendJson(res, 409, { ok: false, error: 'Registro duplicado. Verifique os campos únicos informados.', code: 'DUPLICATE' });
  }
  console.error('[SIGAR API Error]', err);
  return sendJson(res, 500, { ok: false, error: 'Erro interno ao processar requisição.', code: 'INTERNAL_ERROR' });
}

function readBufferBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on('data', chunk => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        reject(new AppError(413, `Arquivo ou payload excede o limite máximo permitido (${Math.round(maxBytes / (1024 * 1024))} MB).`, 'PAYLOAD_TOO_LARGE'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks));
      }
    });
    req.on('error', err => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

async function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  const buf = await readBufferBody(req, maxBytes);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new AppError(400, 'Corpo JSON inválido.', 'INVALID_JSON');
  }
}

/* Parser seguro de multipart/form-data sem dependências externas */
async function readMultipartBody(req, maxBytes) {
  const contentType = String(req.headers['content-type'] || '');
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!match) {
    throw new AppError(400, 'Cabeçalho Content-Type multipart/form-data inválido.', 'INVALID_MULTIPART');
  }
  const boundary = match[1] || match[2];
  const raw = await readBufferBody(req, maxBytes);
  const delim = Buffer.from(`--${boundary}`);
  const fields = {};
  const files = [];

  let pos = raw.indexOf(delim);
  while (pos !== -1) {
    let partStart = pos + delim.length;
    if (raw[partStart] === 45 && raw[partStart + 1] === 45) break; // -- fim
    if (raw[partStart] === 13 && raw[partStart + 1] === 10) partStart += 2;
    else if (raw[partStart] === 10) partStart += 1;

    const nextPos = raw.indexOf(delim, partStart);
    if (nextPos === -1) break;

    let partEnd = nextPos;
    if (raw[partEnd - 2] === 13 && raw[partEnd - 1] === 10) partEnd -= 2;
    else if (raw[partEnd - 1] === 10) partEnd -= 1;

    const partBuf = raw.subarray(partStart, partEnd);
    const headerSep = partBuf.indexOf(Buffer.from('\r\n\r\n'));
    if (headerSep !== -1) {
      const headerStr = partBuf.subarray(0, headerSep).toString('utf8');
      const bodyBuf = partBuf.subarray(headerSep + 4);

      const dispMatch = headerStr.match(/content-disposition:\s*form-data;([^\r\n]+)/i);
      if (dispMatch) {
        const nameMatch = dispMatch[1].match(/name="([^"]+)"/i);
        const fileMatch = dispMatch[1].match(/filename="([^"]*)"/i);
        const mimeMatch = headerStr.match(/content-type:\s*([^\r\n;]+)/i);
        const fieldName = nameMatch ? nameMatch[1] : '';

        if (fileMatch) {
          files.push({
            fieldName,
            filename: fileMatch[1] || 'arquivo',
            mimeType: (mimeMatch ? mimeMatch[1] : 'application/octet-stream').trim().toLowerCase(),
            buffer: Buffer.from(bodyBuf)
          });
        } else if (fieldName) {
          fields[fieldName] = bodyBuf.toString('utf8');
        }
      }
    }
    pos = nextPos;
  }

  return { fields, files };
}

/* Detecção de tipo real via magic bytes (RN010 / RN004) */
function detectFileSignature(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  // PNG
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  // PDF
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return 'application/pdf';
  // WebM / EBML
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'audio/webm';
  // Ogg
  if (buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) return 'audio/ogg';
  // WAV (RIFF....WAVE)
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') return 'audio/wav';
  // MP3 (ID3 ou frame sync)
  if (buf.subarray(0, 3).toString('ascii') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  // MP4 / M4A (....ftyp)
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'audio/mp4';
  return null;
}

module.exports = {
  AppError,
  checkRateLimit,
  resetRateLimits,
  getClientIp,
  getUserAgent,
  parseCookies,
  buildCookieHeader,
  securityHeaders,
  sendJson,
  sendError,
  readBufferBody,
  readJsonBody,
  readMultipartBody,
  detectFileSignature
};
