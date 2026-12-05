// Sends one test email through your configured provider. Run:  npm run check:email -- you@example.com
import { cfg } from '../src/config.js';
import { sendMail } from '../src/mailer.js';

const to = process.argv[2];
if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) { console.error('Usage: npm run check:email -- you@example.com'); process.exit(1); }
if (!cfg.mailKey || !cfg.mailFrom) { console.error('No email provider is configured. Set RESEND_API_KEY and MAIL_FROM (the sender domain must be verified in Resend).'); process.exit(1); }
const ok = await sendMail(to, 'Repwise test email', 'If you can read this, transactional email is working.');
console.log(ok ? `OK: the provider accepted the message for ${to}. Check the inbox (and spam).` : 'FAILED: the provider rejected the message. See the error above.'); process.exit(ok ? 0 : 1);
