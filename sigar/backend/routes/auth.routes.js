/* SIGAR – Rotas de Autenticação, Sessão HttpOnly e Recuperação de Senha */
const { hashPassword, verifyPassword, sha256String, generateId, generateSessionToken } = require('../utils/crypto');
const { AppError, checkRateLimit, getClientIp, buildCookieHeader, sendJson, readJsonBody } = require('../utils/http');
const { SESSION_COOKIE, getUserContext, createSession, destroySession, requireAuth } = require('../services/authService');
const { logAudit } = require('../services/auditService');
const { sendSecurityCodeEmail } = require('../services/emailService');
const { loadEnv } = require('../config/env');

async function handleAuthRoutes({ req, res, pathname, db, user }) {
  if (pathname === '/api/auth/login' && req.method === 'POST') {
    checkRateLimit(`login:${getClientIp(req)}`, 20, 60 * 1000);
    const body = await readJsonBody(req);
    const identifier = String(body.identifier || body.user || body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!identifier || !password) {
      throw new AppError(400, 'Informe seu e-mail ou usuário e a senha.', 'VALIDATION_ERROR');
    }

    const row = db.prepare(`
      SELECT id, username, email, password_hash, is_active
      FROM users
      WHERE lower(username) = ? OR lower(email) = ?
    `).get(identifier, identifier);

    if (!row || !row.is_active || !verifyPassword(password, row.password_hash)) {
      logAudit(db, {
        actor: row ? { id: row.id, username: row.username } : null,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        entityId: row?.id || identifier,
        req,
        metadata: { identifier }
      });
      throw new AppError(401, 'E-mail/usuário ou senha incorretos.', 'INVALID_CREDENTIALS');
    }

    const { rawToken, maxAgeSeconds } = createSession(db, row.id, req);
    const ctx = getUserContext(db, row.id);
    logAudit(db, { actor: ctx, action: 'AUTH_LOGIN_SUCCESS', entityType: 'user', entityId: ctx.id, req });

    const isSecure = req.headers['x-forwarded-proto'] === 'https';
    const cookie = buildCookieHeader(SESSION_COOKIE, rawToken, { maxAgeSeconds, secure: isSecure });
    return sendJson(res, 200, { ok: true, user: ctx }, { 'Set-Cookie': cookie });
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    if (user) {
      logAudit(db, { actor: user, action: 'AUTH_LOGOUT', entityType: 'user', entityId: user.id, req });
    }
    destroySession(db, req);
    const cookie = buildCookieHeader(SESSION_COOKIE, '', { maxAgeSeconds: 0 });
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookie });
  }

  if (pathname === '/api/auth/me' && req.method === 'GET') {
    requireAuth(user);
    return sendJson(res, 200, { ok: true, user });
  }

  if (pathname === '/api/auth/change-password' && req.method === 'POST') {
    requireAuth(user);
    const body = await readJsonBody(req);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 8) {
      throw new AppError(400, 'A nova senha deve ter pelo menos 8 caracteres.', 'WEAK_PASSWORD');
    }
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
    if (!verifyPassword(currentPassword, row.password_hash)) {
      throw new AppError(400, 'Senha atual incorreta.', 'INVALID_PASSWORD');
    }
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?')
      .run(hashPassword(newPassword), new Date().toISOString(), user.id);
    logAudit(db, { actor: user, action: 'AUTH_PASSWORD_CHANGED', entityType: 'user', entityId: user.id, req });
    return sendJson(res, 200, { ok: true, message: 'Senha alterada com sucesso.' });
  }

  if (pathname === '/api/auth/forgot-password' && req.method === 'POST') {
    checkRateLimit(`forgot:${getClientIp(req)}`, 6, 15 * 60 * 1000);
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      throw new AppError(400, 'Informe um e-mail válido.', 'VALIDATION_ERROR');
    }

    const row = db.prepare('SELECT id, username, email, full_name FROM users WHERE lower(email) = ? AND is_active = 1').get(email);
    let previewUrl = null;
    if (row) {
      const rawToken = generateSessionToken().slice(0, 12).toUpperCase();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
      db.prepare(`
        INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(generateId('rst'), row.id, sha256String(rawToken), expiresAt, now.toISOString());

      const cfg = loadEnv();
      const mailRes = await sendSecurityCodeEmail(db, {
        to: row.email,
        subject: '[SIGAR UNI-CET] Código de Recuperação de Senha',
        headline: 'Recuperação de Senha — SIGAR',
        codeOrLink: rawToken,
        detail: `Olá ${row.full_name}, use o código abaixo na tela de recuperação (${cfg.APP_ORIGIN}) para definir uma nova senha:`,
        type: 'reset_senha',
        sentBy: row.id
      });
      previewUrl = mailRes.previewUrl || null;
      logAudit(db, { actor: { id: row.id, username: row.username }, action: 'AUTH_RESET_REQUESTED', entityType: 'user', entityId: row.id, req });
    }

    return sendJson(res, 200, {
      ok: true,
      message: 'Se o e-mail estiver cadastrado, um código de recuperação foi enviado.',
      previewUrl
    });
  }

  if (pathname === '/api/auth/reset-password' && req.method === 'POST') {
    checkRateLimit(`reset:${getClientIp(req)}`, 10, 15 * 60 * 1000);
    const body = await readJsonBody(req);
    const token = String(body.token || '').trim().toUpperCase();
    const newPassword = String(body.newPassword || '');
    if (!token || newPassword.length < 8) {
      throw new AppError(400, 'Informe o código recebido e uma nova senha com no mínimo 8 caracteres.', 'VALIDATION_ERROR');
    }

    const rec = db.prepare(`
      SELECT id, user_id, expires_at, used_at
      FROM password_reset_tokens
      WHERE token_hash = ?
    `).get(sha256String(token));

    if (!rec || rec.used_at || new Date(rec.expires_at).getTime() <= Date.now()) {
      throw new AppError(400, 'Código de recuperação inválido ou expirado.', 'INVALID_TOKEN');
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?')
      .run(hashPassword(newPassword), now, rec.user_id);
    db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').run(now, rec.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(rec.user_id);

    logAudit(db, { actor: { id: rec.user_id, username: 'reset' }, action: 'AUTH_PASSWORD_RESET', entityType: 'user', entityId: rec.user_id, req });
    return sendJson(res, 200, { ok: true, message: 'Senha redefinida com sucesso. Faça login com a nova senha.' });
  }

  return false;
}

module.exports = { handleAuthRoutes };
