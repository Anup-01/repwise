import { cfg } from './config.js';

// Sends one email through Resend's HTTP API (no dependency). Returns true when handed to the provider.
// With no provider configured: in development the message is printed to the server console so the flow can be tested;
// in production nothing is printed (a reset link in logs would be a leak) and the caller gets false.
export async function sendMail(to, subject, text) {
  if (cfg.mailKey && cfg.mailFrom) {
    try {
      const r = await fetch(cfg.mailApi + '/emails', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.mailKey }, body: JSON.stringify({ from: cfg.mailFrom, to: [to], subject, text }), signal: AbortSignal.timeout(15000) });
      if (!r.ok) console.error('Email provider rejected the message:', r.status);
      return r.ok;
    } catch (e) { console.error('Email send failed:', e.message); return false; }
  }
  if (!cfg.prod) { console.log(`\n[dev mail] To: ${to}\n[dev mail] Subject: ${subject}\n${text}\n`); return true; }
  console.error('No email provider configured (set RESEND_API_KEY and MAIL_FROM); password-reset email was not sent.');
  return false;
}
