/* SIGAR – Configuração de ambiente (.env) com leitura/gravação segura */
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const ENV_PATH = path.join(ROOT_DIR, '.env');

const DEFAULTS = {
  PORT: '3000',
  HOST: '127.0.0.1',
  APP_ORIGIN: 'http://localhost:3000',
  DB_PATH: path.join(ROOT_DIR, 'data', 'sigar.db'),
  STORAGE_DIR: path.join(ROOT_DIR, 'storage'),
  SESSION_TTL_HOURS: '12',
  AUDIO_RETENTION_DAYS: '1825',
  AI_PROVIDER: 'mock',
  GEMINI_API_KEY: '',
  GEMINI_MODEL: 'gemini-2.0-flash',
  OPENAI_API_KEY: '',
  OPENAI_TRANSCRIBE_MODEL: 'whisper-1',
  OPENAI_CHAT_MODEL: 'gpt-4o-mini',
  SMTP_HOST: 'smtp.gmail.com',
  SMTP_PORT: '465',
  SMTP_SECURE: 'true',
  SMTP_USER: '',
  SMTP_PASS: '',
  SMTP_FROM: '',
  SEED_ADMIN_USER: 'admin',
  SEED_ADMIN_EMAIL: 'admin@unicet.edu.br',
  SEED_ADMIN_PASSWORD: ''
};

function parseEnvFile() {
  const parsed = {};
  if (!fs.existsSync(ENV_PATH)) return parsed;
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
    parsed[key] = val;
  }
  return parsed;
}

function loadEnv() {
  const fromFile = parseEnvFile();
  const cfg = {};
  for (const key of Object.keys(DEFAULTS)) {
    cfg[key] = process.env[key] !== undefined && process.env[key] !== ''
      ? process.env[key]
      : (fromFile[key] !== undefined ? fromFile[key] : DEFAULTS[key]);
  }
  return cfg;
}

function saveEnvPatch(patch) {
  const existing = parseEnvFile();
  const merged = { ...existing };
  for (const [k, v] of Object.entries(patch)) {
    if (k in DEFAULTS) {
      merged[k] = String(v ?? '').replace(/[\r\n]/g, '').trim();
    }
  }
  const lines = ['# Configuração do SIGAR (NÃO envie este arquivo ao Git)'];
  for (const [k, v] of Object.entries(merged)) {
    lines.push(`${k}=${v}`);
  }
  fs.writeFileSync(ENV_PATH, lines.join('\n') + '\n', 'utf8');
  return loadEnv();
}

function isSmtpConfigured(cfg) {
  return Boolean(cfg.SMTP_HOST && cfg.SMTP_USER && cfg.SMTP_PASS);
}

module.exports = {
  ROOT_DIR,
  ENV_PATH,
  loadEnv,
  saveEnvPatch,
  isSmtpConfigured
};
