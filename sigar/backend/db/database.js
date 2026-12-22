/* SIGAR – Conexão SQLite nativa (Node 24 node:sqlite) + inicialização de schema */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { loadEnv } = require('../config/env');

let dbInstance = null;

function initDatabase(customPath = null) {
  if (dbInstance && !customPath) return dbInstance;
  const cfg = loadEnv();
  const dbPath = customPath || cfg.DB_PATH;

  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');

  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schemaSql);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

function getDb() {
  if (!dbInstance) return initDatabase();
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

module.exports = { initDatabase, getDb, closeDb };
