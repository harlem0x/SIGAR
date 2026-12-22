/* SIGAR – Trilha de auditoria cronológica e imutável (RNF002) */
const { generateId } = require('../utils/crypto');
const { getClientIp, getUserAgent } = require('../utils/http');

function logAudit(db, { actor = null, action, entityType, entityId = '', req = null, metadata = {} }) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO audit_logs (
      id, actor_user_id, actor_username, action, entity_type, entity_id,
      ip_address, user_agent, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    generateId('aud'),
    actor?.id || null,
    actor?.username || 'sistema',
    String(action),
    String(entityType),
    String(entityId || ''),
    req ? getClientIp(req) : '127.0.0.1',
    req ? getUserAgent(req) : '',
    JSON.stringify(metadata || {}),
    now
  );
}

module.exports = { logAudit };
