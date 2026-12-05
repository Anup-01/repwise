import crypto from 'node:crypto';
import { cfg } from './config.js';

export class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } } // extra: optional fields sent with the error, such as { code: 'membership_required' }
export const bad = (m) => new HttpError(400, m);

// Passwords: salted scrypt. Format: s1$salt$hash
export const hashPw = (pw) => { const s = crypto.randomBytes(16); return 's1$' + s.toString('base64url') + '$' + crypto.scryptSync(pw, s, 64).toString('base64url'); };
export const checkPw = (pw, h) => {
  const [, s, k] = h.split('$'); const a = crypto.scryptSync(pw, Buffer.from(s, 'base64url'), 64), b = Buffer.from(k, 'base64url');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Session token: base64url(payload).HMAC. Stored in an HttpOnly cookie.
const sig = (p) => crypto.createHmac('sha256', cfg.secret).update(p).digest('base64url');
export const safeEq = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
export const signToken = (uid, v = 0, days = 14) => { const p = Buffer.from(JSON.stringify({ u: uid, v, i: Date.now(), e: Date.now() + days * 864e5 })).toString('base64url'); return p + '.' + sig(p); };
export const readToken = (t) => {
  if (!t) return null; const [p, s] = t.split('.'); if (!p || !s || !safeEq(s, sig(p))) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url')); return o.e > Date.now() ? { u: o.u, v: o.v || 0, i: o.i || 0 } : null; } catch { return null; }
};
export const hmacHex = (key, data) => crypto.createHmac('sha256', key).update(data).digest('hex');
export const rid = (n = 4) => crypto.randomBytes(n).toString('hex').toUpperCase();
