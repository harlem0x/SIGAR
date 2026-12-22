/* SIGAR – Servidor HTTP Institucional (API REST + SQLite + RBAC/ABAC + Mídias Imutáveis + E-mail + Estáticos) */
const http = require('http');
const fs = require('fs');
const path = require('path');

const { ROOT_DIR, loadEnv, isSmtpConfigured } = require('./backend/config/env');
const { initDatabase } = require('./backend/db/database');
const { runSeed } = require('./backend/db/seed');
const { authenticateRequest } = require('./backend/services/authService');
const { startReminderCron } = require('./backend/services/reminderCron');
const { sendError, sendJson, securityHeaders } = require('./backend/utils/http');

const { handleAuthRoutes } = require('./backend/routes/auth.routes');
const { handleAdminRoutes } = require('./backend/routes/admin.routes');
const { handleMeetingRoutes } = require('./backend/routes/meetings.routes');
const { handleExecutionRoutes } = require('./backend/routes/execution.routes');
const { handleMinuteRoutes } = require('./backend/routes/minutes.routes');
const { handlePublicRoutes } = require('./backend/routes/public.routes');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.ics': 'text/calendar; charset=utf-8'
};

const BLOCKED_STATIC_PREFIXES = ['backend', 'data', 'storage', 'node_modules', 'tests'];

function createAppServer(db) {
  return http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url, 'http://localhost');
      const pathname = decodeURIComponent(urlObj.pathname);

      // CORS restrito apenas à própria origem configurada (ou same-origin)
      const cfg = loadEnv();
      const origin = req.headers.origin;
      if (origin && origin === cfg.APP_ORIGIN) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }

      /* ================= ROTAS DE API ================= */
      if (pathname.startsWith('/api/')) {
        if (pathname === '/api/health' && req.method === 'GET') {
          return sendJson(res, 200, { ok: true, status: 'online', timestamp: new Date().toISOString() });
        }

        const user = authenticateRequest(db, req);
        const ctx = { req, res, pathname, urlObj, db, user };

        if (await handlePublicRoutes(ctx) !== false) return;
        if (await handleAuthRoutes(ctx) !== false) return;
        if (await handleAdminRoutes(ctx) !== false) return;
        if (await handleMeetingRoutes(ctx) !== false) return;
        if (await handleExecutionRoutes(ctx) !== false) return;
        if (await handleMinuteRoutes(ctx) !== false) return;

        return sendJson(res, 404, { ok: false, error: `Endpoint não encontrado: ${req.method} ${pathname}`, code: 'NOT_FOUND' });
      }

      /* ================= ARQUIVOS ESTÁTICOS PROTEGIDOS ================= */
      if (pathname === '/' || pathname === '/index.html') {
        res.writeHead(302, { Location: '/html/index.html' });
        return res.end();
      }
      if (pathname === '/verificar' || pathname === '/verificar/') {
        res.writeHead(302, { Location: '/html/verificar.html' });
        return res.end();
      }

      const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
      const firstSeg = safePath.split(/[/\\]/)[0].toLowerCase();
      const baseName = path.basename(safePath).toLowerCase();

      if (
        !safePath ||
        BLOCKED_STATIC_PREFIXES.includes(firstSeg) ||
        baseName === '.env' ||
        baseName === 'server.js' ||
        baseName === 'package.json' ||
        baseName === 'package-lock.json' ||
        baseName.startsWith('.')
      ) {
        res.writeHead(403, securityHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
        return res.end('Acesso negado.');
      }

      const filePath = path.join(ROOT_DIR, safePath);
      if (!filePath.startsWith(ROOT_DIR)) {
        res.writeHead(403, securityHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
        return res.end('Acesso negado.');
      }

      fs.readFile(filePath, (err, content) => {
        if (err) {
          res.writeHead(404, securityHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }));
          return res.end('Arquivo não encontrado.');
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, securityHeaders({
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream'
        }));
        res.end(content);
      });
    } catch (err) {
      return sendError(res, err);
    }
  });
}

if (require.main === module) {
  const cfg = loadEnv();
  const db = initDatabase();
  const { seededAdminCredentials } = runSeed(db);
  startReminderCron(db);

  const server = createAppServer(db);
  const PORT = Number(cfg.PORT) || 3000;
  const HOST = cfg.HOST || '127.0.0.1';

  server.listen(PORT, HOST, () => {
    const mode = isSmtpConfigured(cfg)
      ? `SMTP REAL (${cfg.SMTP_USER} via ${cfg.SMTP_HOST})`
      : 'MODO TESTE ETHEREAL (configure SMTP no painel de TI)';
    console.log(`\nSIGAR (MVP Fase 1 — Banco Real + API + RBAC) rodando em: http://localhost:${PORT}`);
    console.log(`Portal Público de Validação (RF014): http://localhost:${PORT}/verificar`);
    console.log(`Banco de dados: ${cfg.DB_PATH}`);
    console.log(`Provedor de IA (MOD-03): ${cfg.AI_PROVIDER}`);
    console.log(`Serviço de e-mail: ${mode}`);
    if (seededAdminCredentials) {
      console.log('\n[PRIMEIRA INICIALIZAÇÃO — ADMIN TI CRIADO]');
      console.log(`  Usuário : ${seededAdminCredentials.username}`);
      console.log(`  E-mail  : ${seededAdminCredentials.email}`);
      console.log(`  Senha   : ${seededAdminCredentials.password}`);
      console.log('  Altere esta senha após o primeiro login.\n');
    }
  });
}

module.exports = { createAppServer };
