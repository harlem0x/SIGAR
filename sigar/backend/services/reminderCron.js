/* SIGAR – Agendador server-side de lembretes automáticos (substitui setInterval do navegador) */
const { createNotificationsForUsers } = require('../routes/meetings.routes');
const { sendMeetingEmail } = require('./emailService');

let timer = null;

async function runReminderSweep(db) {
  const now = Date.now();
  const rows = db.prepare(`
    SELECT m.*, c.code AS colegiado_code, c.name AS colegiado_name, c.quorum_percent
    FROM meetings m
    JOIN colegiados c ON c.id = m.colegiado_id
    WHERE m.status = 'AGENDADA' AND m.auto_reminder_sent = 0 AND m.deleted_at IS NULL
  `).all();

  for (const m of rows) {
    const startMs = new Date(m.starts_at).getTime();
    if (Number.isNaN(startMs)) continue;
    const diffMin = (startMs - now) / 60000;
    const lead = Number(m.reminder_lead_minutes) || 30;
    if (diffMin >= 0 && diffMin <= lead) {
      const parts = db.prepare(`
        SELECT mp.user_id, u.email
        FROM meeting_participants mp
        JOIN users u ON u.id = mp.user_id
        WHERE mp.meeting_id = ? AND mp.rsvp_status != 'RECUSADO' AND u.is_active = 1
      `).all(m.id);

      db.prepare('UPDATE meetings SET auto_reminder_sent = 1 WHERE id = ?').run(m.id);
      if (parts.length) {
        createNotificationsForUsers(db, {
          meetingId: m.id,
          userIds: parts.map(p => p.user_id),
          type: 'lembrete_auto',
          title: `Começa em breve: ${m.title}`,
          message: `Sua reunião começa em aproximadamente ${Math.max(1, Math.round(diffMin))} minuto(s) (${m.meeting_time}).`,
          actor: null
        });
        sendMeetingEmail(db, {
          type: 'lembrete_auto',
          meeting: m,
          recipients: parts,
          customMessage: `Lembrete automático: sua reunião começa em cerca de ${Math.max(1, Math.round(diffMin))} minuto(s).`,
          senderName: 'SIGAR Automático'
        }).catch(() => {});
      }
    }
  }
}

function startReminderCron(db) {
  if (timer) clearInterval(timer);
  timer = setInterval(() => {
    runReminderSweep(db).catch(err => console.error('[SIGAR Cron]', err.message));
  }, 60 * 1000);
  if (timer.unref) timer.unref();
}

function stopReminderCron() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

module.exports = { startReminderCron, stopReminderCron, runReminderSweep };
