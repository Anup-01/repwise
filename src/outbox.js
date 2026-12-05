import { sendMail } from './mailer.js';

// Every email goes through this outbox. A message is one row with a unique dedupe key, so the same confirmation, reminder or receipt can never be queued twice
// (webhook retries, double clicks and job re-runs are all harmless). Delivery failures are retried with back-off and finally marked failed.
const MAX_ATTEMPTS = 6;
export function makeOutbox(db, send = sendMail) {
  const ins = db.prepare('INSERT OR IGNORE INTO email_outbox(dedupe_key,user_id,to_email,kind,subject,body,next_attempt_at) VALUES(?,?,?,?,?,?,?)');
  function queue({ key, userId = null, to, kind, subject, body }) {
    if (!to) return false;
    return Number(ins.run(key, userId, to, kind, subject, body, new Date().toISOString()).changes) === 1;
  }
  let busy = false;
  async function flush(now = new Date()) {
    if (busy) return 0; busy = true; let sent = 0;
    try {
      const due = db.prepare("SELECT * FROM email_outbox WHERE status='pending' AND (next_attempt_at IS NULL OR next_attempt_at<=?) ORDER BY id LIMIT 60").all(now.toISOString());
      for (const m of due) {
        let ok = false, err = '';
        try { ok = await send(m.to_email, m.subject, m.body); if (!ok) err = 'The email provider did not accept the message.'; } catch (e) { err = e.message; }
        if (ok) { db.prepare("UPDATE email_outbox SET status='sent',sent_at=?,attempts=attempts+1,last_error=NULL WHERE id=?").run(new Date().toISOString(), m.id); sent++; }
        else {
          const n = m.attempts + 1, wait = Math.min(60 * 2 ** n, 3600) * 1000;
          db.prepare('UPDATE email_outbox SET status=?,attempts=?,last_error=?,next_attempt_at=? WHERE id=?').run(n >= MAX_ATTEMPTS ? 'failed' : 'pending', n, err.slice(0, 200), new Date(now.getTime() + wait).toISOString(), m.id);
        }
      }
    } finally { busy = false; }
    return sent;
  }
  return { queue, flush };
}
