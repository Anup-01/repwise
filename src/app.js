import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs';
import { aiRoutes } from './ai/routes.js';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cfg } from './config.js';
import { hashPw, checkPw, signToken, readToken, rid, HttpError, bad } from './util.js';
import { createOrder, createSubscription, cancelSubscription, refundPayment, mode as payMode, verifyCheckout, verifySubscriptionCheckout, verifyWebhook } from './payments.js';
import { makeOutbox } from './outbox.js';
import { makeGoogle } from './google.js';
import { makeCoaching, TIMES } from './coaching.js';
import { receiptMail, pastDueMail, cancelledSubMail } from './notify.js';
import { validTz, fmtIn } from './time.js';
import { makeJobs } from './jobs.js';
import { adminRoutes } from './admin.js';
import { chatRoutes } from './chat.js';
import { planRoutes, plansOf } from './plans.js';
import { CATEGORIES } from './categories.js';
import { sendMail } from './mailer.js';
import { eventsRoutes, cleanRegistration } from './events.js';
import { programsRoutes, programPaise, nextMonday } from './programs.js';
import { makeAccess } from './access.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
import { TYPES, cleanType } from './workout-types.js';
const FOCUS = ['Build muscle', 'Lose fat', 'Get stronger', 'Fix my form'];
const METHODS = { upi: 'UPI', card: 'Card', netbanking: 'Net banking', wallet: 'Wallet' };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.ico': 'image/x-icon', '.json': 'application/json' };
const DUMMY = hashPw('not-a-real-password');

// Dates are plain YYYY-MM-DD strings. The server checks them with a one-day margin so users in any time zone can log "today".
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
const shift = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (d) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const inr = (paise) => '\u20b9' + (paise / 100).toLocaleString('en-IN');
const OK_TAGS = new Set(['div', 'h3', 'small', 'p', 'ul', 'li', 'span']);
// The saved weekly plan is HTML produced by the page. Keep only harmless tags and class names before storing it.
const cleanHtml = (h) => String(h).slice(0, 20000).replace(/<!--[\s\S]*?-->/g, '').replace(/<\s*(\/?)\s*([a-zA-Z0-9]+)([^>]*)>/g, (m, sl, tag, rest) => {
  tag = tag.toLowerCase(); if (!OK_TAGS.has(tag)) return '';
  const cls = /class\s*=\s*"([\w\s-]*)"/.exec(rest) || /class\s*=\s*'([\w\s-]*)'/.exec(rest);
  return sl ? `</${tag}>` : `<${tag}${cls ? ` class="${cls[1]}"` : ''}>`;
}).replace(/<(?![a-z/])/gi, '&lt;');

export function createApp(db, opts = {}) {
  const q = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const routes = [];
  const R = (method, p, fn, o = {}) => routes.push({ method, re: new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, ...o });

  // ---- rate limiting (in memory; use a shared store such as Redis if you run several servers)
  const hits = new Map();
  setInterval(() => { const n = Date.now(); for (const [k, v] of hits) if (v.t < n) hits.delete(k); }, 60000).unref();
  function limit(c, key, max) {
    const k = key + c.ip, n = Date.now(); let h = hits.get(k); if (!h || h.t < n) h = { n: 0, t: n + 60000 };
    h.n++; hits.set(k, h); if (h.n > max) throw new HttpError(429, 'Too many attempts. Please wait a minute and try again.');
  }
  // A session is valid only while the account is active and its token version matches (suspending or changing a role revokes sessions).
  const need = (c) => { const u = c.uid && q('SELECT status,token_version tv FROM users WHERE id=?', c.uid); if (!u || u.status !== 'active' || u.tv !== (c.tok?.v ?? 0)) throw new HttpError(401, 'Please log in.'); return c.uid; };
  const audit = (c, action, type, id, details = {}) => { const a = c.uid ? q('SELECT role FROM users WHERE id=?', c.uid) : null;
    run('INSERT INTO audit_log(actor_id,actor_role,action,target_type,target_id,details,ip) VALUES(?,?,?,?,?,?,?)', c.uid || null, a ? a.role : null, action, type || null, id == null ? null : String(id), JSON.stringify(details), c.ip || null); };
  // A membership gives access while its paid period has not ended, whether it is active, past due (a renewal failed) or cancelled (it will not renew).
  const activeSub = (uid) => q("SELECT * FROM subscriptions WHERE user_id=? AND status IN ('active','past_due','cancelled') AND expires_at>?", uid, new Date().toISOString());
  // Plans live in the billing_plans table (editable by an administrator). PLANS reads them on every access, so a change applies at once.
  const plansMap = () => Object.fromEntries(all('SELECT * FROM billing_plans ORDER BY sort,id').map((r) => [r.id, { id: r.id, label: r.name, tier: r.tier, months: r.months, price: r.price_paise / 100, paise: r.price_paise, discount: r.coaching_discount_pct, providerPlanId: r.provider_plan_id, active: !!r.active, rank: (r.tier === 'coaching' ? 1000 : 0) + r.months }]));
  const PLANS = new Proxy({}, { get: (_, k) => (typeof k === 'string' ? plansMap()[k] : undefined), has: (_, k) => k in plansMap(), ownKeys: () => Object.keys(plansMap()), getOwnPropertyDescriptor: (_, k) => (k in plansMap() ? { enumerable: true, configurable: true, value: plansMap()[k] } : undefined) });
  const discountFor = (uid) => { const sub = uid && activeSub(uid), P = sub && PLANS[sub.plan]; return P ? P.discount : 0; };
  const proDiscount = () => Object.values(plansMap()).filter((p) => p.tier === 'pro' && p.discount).reduce((m, p) => Math.min(m, p.discount), 100) % 100 || 10;
  const outbox = makeOutbox(db), google = makeGoogle(db), coaching = makeCoaching({ db, outbox, google, plans: plansMap, activeSub });
  const jobs = makeJobs({ coaching, outbox });
  // What each kind of account may use (free, 1 month, 6 months, 1 year). See src/access.js; every rule is enforced here on the server.
  const access = makeAccess({ q, all, run, activeSub, plansMap });
  const optUser = (c) => { try { return c.uid ? need(c) : null; } catch { return null; } }; // the signed-in user, or null for visitors and invalid sessions
  const needFor = (feature) => (c) => access.must(need(c), feature);
  const setSession = (c, uid) => c.res.setHeader('Set-Cookie', `rw=${signToken(uid, q('SELECT token_version v FROM users WHERE id=?', uid).v)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${14 * 86400}${cfg.prod ? '; Secure' : ''}`);

  // ---- membership status for display: none, pending (checkout started), active, past_due, cancelled or expired
  function membership(uid) {
    const r = q('SELECT * FROM subscriptions WHERE user_id=?', uid), now = new Date().toISOString(), P = r && PLANS[r.plan];
    if (!r || (r.status !== 'active' && r.status !== 'past_due' && r.status !== 'cancelled')) return { status: q("SELECT 1 FROM payments WHERE user_id=? AND kind='subscription' AND status='created' AND created_at>?", uid, new Date(Date.now() - 864e5).toISOString().replace('T', ' ')) ? 'pending' : 'none' };
    const expired = r.expires_at <= now;
    return { status: expired ? 'expired' : r.status, plan: r.plan, tier: P ? P.tier : 'pro', label: P ? P.label : r.plan, discount: P ? P.discount : 0, autoRenew: !!r.auto_renew && r.status === 'active', startedOn: fmtDate(new Date(r.started_at)), endsOn: fmtDate(new Date(r.expires_at)), endsAt: r.expires_at, startsAt: r.started_at, cancelledOn: r.cancelled_at ? fmtDate(new Date(r.cancelled_at)) : null, pastDueSince: r.past_due_since ? fmtDate(new Date(r.past_due_since)) : null };
  }
  // ---- the user's full state, in the shape the page expects
  function state(uid) {
    const u = q('SELECT * FROM users WHERE id=?', uid), s = activeSub(uid), now = new Date().toISOString();
    return {
      email: u.email, name: u.name, role: u.role, goal: u.goal, plan: s ? s.plan : 'free', tier: s && PLANS[s.plan] ? PLANS[s.plan].tier : 'free', membership: membership(uid),
      renew: s ? fmtDate(new Date(s.expires_at)) : '', start: s ? fmtDate(new Date(s.started_at)) : '', pay: s && s.pay ? JSON.parse(s.pay) : null,
      // Tracking is a member feature. Without it the dashboard only gets a small glimpse: the three latest entries.
      access: access.describe(uid),
      logs: access.allowed(uid, 'tracking') ? all('SELECT id,d,t,m FROM workouts WHERE user_id=? ORDER BY id', uid) : all('SELECT id,d,t,m FROM workouts WHERE user_id=? ORDER BY id DESC LIMIT 3', uid).reverse(),
      logsTotal: q('SELECT COUNT(*) n FROM workouts WHERE user_id=?', uid).n,
      // What this member has signed up for, so the dashboard can show it: upcoming events and training programs.
      myEvents: all("SELECT e.slug,e.title,e.kind,e.starts_at startsAt,e.duration_min durationMin,e.mode,e.location,e.accent,e.image,e.price_inr priceInr FROM event_registrations r JOIN events e ON e.id=r.event_id WHERE r.user_id=? AND e.status='published' AND e.starts_at>=? ORDER BY e.starts_at LIMIT 20", uid, new Date(Date.now() - 36e5).toISOString())
        .map((e) => ({ ...e, image: e.image || `/img/events/${e.kind}.svg` })),
      myPrograms: all("SELECT p.slug,p.title,p.weeks,p.sessions_per_week spw,p.goal,p.level,p.accent,p.image,c.name coach,pe.starts_on startsOn,pe.status,pe.amount_paise paise FROM program_enrollments pe JOIN programs p ON p.id=pe.program_id LEFT JOIN coaches c ON c.id=p.coach_id WHERE pe.user_id=? AND pe.status<>'cancelled' ORDER BY pe.id DESC", uid)
        .map((p) => ({ ...p, image: p.image || `/img/programs/${p.slug}.svg` })),
      saved: u.saved_plan ? JSON.parse(u.saved_plan) : null,
      plans: plansOf(all, uid),
      prefs: { tz: u.tz, remind24: !!u.notify_rem_24h, remind1: !!u.notify_rem_1h },
      // The video link is only ever returned to the member who owns the booking, and only once it really exists.
      bookings: all("SELECT id,coach_id c,d,t,g,paid,ref,meeting_url,meeting_status ms,status s,start_at start,end_at end,duration_min dur,service_id svc,rescheduled_count rc FROM bookings WHERE user_id=? AND status<>'cancelled' AND NOT (status='pending' AND hold_expires_at IS NOT NULL AND hold_expires_at<=?) ORDER BY start_at,id", uid, now)
        .map(({ meeting_url, ...b }) => ({ ...b, m: coaching.linkFor({ meeting_url, meeting_status: b.ms }) })),
    };
  }

  // ---- accounts
  R('POST', '/api/auth/signup', (c) => {
    limit(c, 'auth', 10);
    const name = String(c.body.name || '').trim(), email = String(c.body.email || '').trim().toLowerCase(), pw = String(c.body.password || '');
    if (!name || name.length > 60) throw bad('Enter your name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) throw bad('Enter a valid email address.');
    if (pw.length < 8 || pw.length > 200) throw bad('Password must be at least 8 characters.');
    if (q('SELECT 1 FROM users WHERE email=?', email)) throw new HttpError(409, 'An account with this email already exists. Log in instead.');
    const id = Number(run('INSERT INTO users(email,name,pw_hash) VALUES(?,?,?)', email, name, hashPw(pw)).lastInsertRowid);
    setSession(c, id); return state(id);
  });
  R('POST', '/api/auth/login', (c) => {
    limit(c, 'auth', 10);
    const u = q('SELECT * FROM users WHERE email=?', String(c.body.email || '').trim().toLowerCase());
    const ok = checkPw(String(c.body.password || ''), u ? u.pw_hash : DUMMY);
    if (!u || !ok) throw new HttpError(401, 'Incorrect email or password.');
    if (u.status !== 'active') throw new HttpError(403, 'This account is not active. Please contact support.');
    run('UPDATE users SET last_login_at=? WHERE id=?', new Date().toISOString(), u.id); setSession(c, u.id);
    if (u.role !== 'member') { c.uid = u.id; audit(c, 'auth.staff_login', 'user', u.id); }
    return state(u.id);
  });
  R('POST', '/api/auth/logout', (c) => { c.res.setHeader('Set-Cookie', 'rw=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'); return { ok: true }; });
  R('GET', '/api/state', (c) => state(need(c)));

  // ---- password reset. The emailed link carries a random token; only its SHA-256 hash is stored. The answer never reveals whether an email has an account.
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/, sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
  R('POST', '/api/auth/forgot', (c) => {
    limit(c, 'forgot', 5);
    const email = String(c.body.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) throw bad('Enter a valid email address.');
    const u = q("SELECT id,name FROM users WHERE email=? AND status='active'", email);
    if (u) {
      const token = crypto.randomBytes(32).toString('base64url'), now = new Date();
      run('UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL', now.toISOString(), u.id);
      run('INSERT INTO password_resets(user_id,token_hash,expires_at) VALUES(?,?,?)', u.id, sha(token), new Date(now.getTime() + 3600e3).toISOString());
      const base = cfg.origin || `http://${c.req.headers.host || 'localhost:' + cfg.port}`;
      sendMail(email, 'Reset your Repwise password', `Hi ${u.name},\n\nUse this link within one hour to choose a new password:\n${base.replace(/\/$/, '')}/#reset=${token}\n\nIf you did not ask for this, you can ignore this email. Your password will not change.\n`).catch(() => {}); // not awaited, so response time does not reveal whether the account exists
    }
    return { ok: true, message: 'If an account exists for that email, a reset link is on its way. It works for one hour.' };
  });
  R('POST', '/api/auth/reset', (c) => {
    limit(c, 'reset', 10);
    const token = String(c.body.token || ''), pw = String(c.body.password || '');
    if (pw.length < 8 || pw.length > 200) throw bad('Password must be at least 8 characters.');
    const r = token.length >= 20 && token.length <= 100 ? q('SELECT pr.id,pr.user_id FROM password_resets pr JOIN users u ON u.id=pr.user_id WHERE pr.token_hash=? AND pr.used_at IS NULL AND pr.expires_at>? AND u.status=\'active\'', sha(token), new Date().toISOString()) : null;
    if (!r) throw bad('This reset link is invalid or has expired. Request a new one.');
    const now = new Date().toISOString();
    run('UPDATE users SET pw_hash=?,token_version=token_version+1 WHERE id=?', hashPw(pw), r.user_id); // signs the person out everywhere
    run('UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL', now, r.user_id);
    c.uid = r.user_id; audit(c, 'auth.password_reset', 'user', r.user_id);
    return { ok: true };
  });

  // ---- profile and security settings
  R('PATCH', '/api/profile', (c) => {
    const uid = need(c), u = q('SELECT * FROM users WHERE id=?', uid), name = String(c.body.name ?? u.name).trim(), email = String(c.body.email ?? u.email).trim().toLowerCase();
    if (!name || name.length > 60) throw bad('Enter your name (60 characters at most).');
    if (!EMAIL_RE.test(email) || email.length > 254) throw bad('Enter a valid email address.');
    if (email !== u.email) {
      limit(c, 'pw', 10);
      if (!checkPw(String(c.body.currentPassword || ''), u.pw_hash)) throw new HttpError(403, 'Enter your current password to change your email.');
      if (q('SELECT 1 FROM users WHERE email=? AND id<>?', email, uid)) throw new HttpError(409, 'Another account already uses this email.');
    }
    run('UPDATE users SET name=?,email=? WHERE id=?', name, email, uid); audit(c, 'profile.update', 'user', uid, { emailChanged: email !== u.email });
    return state(uid);
  });
  R('POST', '/api/auth/password', (c) => {
    const uid = need(c); limit(c, 'pw', 10);
    const u = q('SELECT pw_hash FROM users WHERE id=?', uid), next = String(c.body.next || '');
    if (!checkPw(String(c.body.current || ''), u.pw_hash)) throw new HttpError(403, 'Your current password is not correct.');
    if (next.length < 8 || next.length > 200) throw bad('New password must be at least 8 characters.');
    run('UPDATE users SET pw_hash=?,token_version=token_version+1 WHERE id=?', hashPw(next), uid); // other devices are signed out
    setSession(c, uid); audit(c, 'auth.password_change', 'user', uid);
    return { ok: true };
  });

  // ---- workouts: one date holds at most 24 hours; any day from one year back to one year ahead
  function checkWorkout(b, uid, skip = 0) {
    const m = Number(b.m), t = today();
    if (!isDate(b.d)) throw bad('Pick the date of your workout.');
    if (b.d < shift(t, -366)) throw bad('You can log workouts up to one year back.');
    if (b.d > shift(t, 366)) throw bad('You can plan workouts up to one year ahead.');
    if (!Number.isInteger(m) || m < 1) throw bad('Enter the minutes you trained (at least 1).');
    const wt = cleanType(b.t); if (!wt) throw bad('Choose or type a workout type (2 to 30 characters).');
    const used = q('SELECT COALESCE(SUM(m),0) s FROM workouts WHERE user_id=? AND d=? AND id<>?', uid, b.d, skip).s;
    if (used + m > 1440) throw bad(`A day has only 24 hours. You already logged ${used} minutes on that date, so you can add up to ${1440 - used} more.`);
    return { d: b.d, t: wt, m };
  }
  R('POST', '/api/workouts', (c) => { const uid = needFor('tracking')(c), w = checkWorkout(c.body, uid); run('INSERT INTO workouts(user_id,d,t,m) VALUES(?,?,?,?)', uid, w.d, w.t, w.m); return state(uid); });
  R('PATCH', '/api/workouts/:id', (c) => {
    const uid = needFor('tracking')(c), id = +c.params.id; if (!q('SELECT 1 FROM workouts WHERE id=? AND user_id=?', id, uid)) throw new HttpError(404, 'Workout not found.');
    const w = checkWorkout(c.body, uid, id); run('UPDATE workouts SET d=?,t=?,m=? WHERE id=?', w.d, w.t, w.m, id); return state(uid);
  });
  R('DELETE', '/api/workouts/day/:d', (c) => { const uid = needFor('tracking')(c); if (!isDate(c.params.d)) throw bad('Invalid date.'); run('DELETE FROM workouts WHERE user_id=? AND d=?', uid, c.params.d); return state(uid); });
  R('DELETE', '/api/workouts/:id', (c) => { const uid = needFor('tracking')(c); run('DELETE FROM workouts WHERE id=? AND user_id=?', +c.params.id, uid); return state(uid); });

  // ---- goal and saved plan
  R('PUT', '/api/goal', (c) => { const uid = needFor('tracking')(c), g = Number(c.body.goal); if (!Number.isInteger(g) || g < 10 || g > 3000) throw bad('Enter a goal between 10 and 3,000 minutes a week.'); run('UPDATE users SET goal=? WHERE id=?', g, uid); return state(uid); });
  R('PUT', '/api/plan', (c) => {
    const uid = need(c), b = c.body, plan = { html: cleanHtml(b.html || ''), split: String(b.split || '').slice(0, 60), goal: String(b.goal || '').slice(0, 60), days: String(b.days || '').slice(0, 2) };
    if (!plan.html) throw bad('There is no plan to save.'); run('UPDATE users SET saved_plan=? WHERE id=?', JSON.stringify(plan), uid); return state(uid);
  });
  R('DELETE', '/api/plan', (c) => { const uid = need(c); run('UPDATE users SET saved_plan=NULL WHERE id=?', uid); return state(uid); });

  // ---- exercises: the list is public, demo videos only for active subscribers
  R('GET', '/api/exercises', () => ({ categories: CATEGORIES, exercises: all('SELECT name n,muscle m,equipment e,level l,how h,trains t,categories c FROM exercises ORDER BY id').map((x) => ({ ...x, c: JSON.parse(x.c) })) }));
  // Demo videos by level: free accounts watch Beginner demos, 1 and 6 month members up to Intermediate, 1-year members every level (editable in Admin > Access).
  // Only the videos the account may watch are listed; the private files are checked again when they are streamed.
  R('GET', '/api/exercises/demos', (c) => {
    const uid = need(c), rules = access.rules(); const out = {};
    for (const x of all('SELECT name,demo,youtube_id y,video_url vu,level FROM exercises')) {
      if (!access.canWatch(uid, x.level, rules)) continue;
      if (x.y) out[x.name] = { yt: 'https://www.youtube-nocookie.com/embed/' + x.y };
      else if (x.vu) out[x.name] = { url: x.vu };
      else if (existsSync(path.join(cfg.media, 'demos', x.demo))) out[x.name] = '/media/demos/' + x.demo;
    }
    return out;
  });
  R('POST', '/api/exercises/play', (c) => { // counts demo plays so the admin can see which exercises are used
    const uid = need(c); limit(c, 'play', 120); const e = q('SELECT id FROM exercises WHERE name=?', String(c.body.name || ''));
    if (e) run("INSERT INTO exercise_events(exercise_id,user_id,kind) VALUES(?,?,'demo_play')", e.id, uid); return { ok: true };
  });

  // ---- coaching: services, availability in the member's own time zone, cancel and reschedule
  R('GET', '/api/coaches', () => all('SELECT id,name n,speciality s,price p,tags x,tz,bio b,photo FROM coaches WHERE active=1 ORDER BY id').map(({ photo, ...x }) => ({ ...x, x: JSON.parse(x.x), img: /^(\/|https:\/\/)/.test(photo) ? photo : `/img/coaches/${x.id}.svg` })));
  chatRoutes({ R, q, all, run, need, limit });
  planRoutes({ R, q, all, run, need, limit, state, access });
  const tierOf = (uid) => { if (q('SELECT role FROM users WHERE id=?', uid).role !== 'member') return 'pro'; const s = activeSub(uid); return s ? (PLANS[s.plan] ? PLANS[s.plan].tier : 'pro') : 'free'; };
  const ai = aiRoutes({ R, q, all, run, db, need, limit, tierOf, access, audit, state, checkWorkout, provider: opts.aiProvider });
  const policy = () => ({ cancelWindowHours: cfg.cancelWindowH, rescheduleWindowHours: cfg.rescheduleWindowH, maxReschedules: cfg.maxReschedules, holdMinutes: cfg.holdMin, minNoticeHours: cfg.minNoticeH, horizonDays: cfg.horizonDays });
  R('GET', '/api/coaching/config', () => ({ services: coaching.services().map((s) => ({ id: s.id, name: s.name, durationMin: s.duration_min, pricePct: s.price_pct })), policy: policy(), meetings: google.connected() || cfg.meetingProvider === 'jitsi' ? 'automatic' : 'coach', payments: payMode() }));
  R('GET', '/api/policies', () => ({ coaching: policy(), subscription: { renewal: 'Plans bought once are prepaid and do not renew by themselves. Plans with automatic renewal are charged by your bank or UPI app each period until you cancel.', cancellation: 'Cancel any time. You keep access until the end of the period you have paid for and are not charged again. We do not refund the unused part of a period.', refunds: 'Coaching sessions cancelled at least ' + cfg.cancelWindowH + ' hours ahead are refunded in full automatically. For other refund requests, contact support.' } }));
  R('GET', '/api/coaches/:id/slots', (c) => {
    limit(c, 'slots', 120); const from = c.url.searchParams.get('from') || today(); if (!isDate(from)) throw bad('Invalid date.');
    return coaching.slots({ coachId: c.params.id, serviceId: c.url.searchParams.get('service'), from, days: Math.min(14, Math.max(1, +c.url.searchParams.get('days') || 7)) });
  });
  // Used by the older date + time screens and by staff tools. Date and time are in the coach's zone.
  function checkSlot(coachId, date, time, skipId = 0) { const co = q('SELECT * FROM coaches WHERE id=?', coachId); if (!co) throw bad('Unknown coach.'); return coaching.validate({ coach: co, start: coaching.instant(co, date, time), durationMin: 45, skipId, staff: true }); }
  R('PATCH', '/api/bookings/:id', (c) => {
    const uid = need(c), b = q('SELECT * FROM bookings WHERE id=? AND user_id=?', +c.params.id, uid); if (!b) throw new HttpError(404, 'Session not found.'); // someone else's booking looks like "not found"
    coaching.reschedule(b.id, { start: c.body.start, date: c.body.date, time: c.body.time }, { by: 'member' }); audit(c, 'booking.reschedule', 'booking', b.id); jobs.kick(); return state(uid);
  });
  R('DELETE', '/api/bookings/:id', async (c) => {
    const uid = need(c), b = q('SELECT * FROM bookings WHERE id=? AND user_id=?', +c.params.id, uid); if (!b) throw new HttpError(404, 'Session not found.');
    const r = await coaching.cancel(b.id, { by: 'member' }); audit(c, 'booking.cancel', 'booking', b.id, { refunded: r.refunded }); jobs.kick();
    return { ...state(uid), cancel: { refunded: r.refunded, refundStatus: r.refundStatus, eligible: r.eligible } };
  });
  R('PUT', '/api/prefs', (c) => {
    const uid = need(c), b = c.body, tz = b.tz == null || b.tz === '' ? null : String(b.tz); if (tz && !validTz(tz)) throw bad('Unknown time zone.');
    run('UPDATE users SET tz=?,notify_rem_24h=?,notify_rem_1h=? WHERE id=?', tz, b.remind24 === false ? 0 : 1, b.remind1 === false ? 0 : 1, uid); return state(uid);
  });

  // ---- payments. Prices are decided here, never by the browser, and nothing is delivered until the provider's signature has been verified.
  const addMonths = (d, n) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; };
  const event = (uid, type, plan, at, extra = {}) => run('INSERT INTO subscription_events(user_id,type,plan,at,starts_at,expires_at,amount,payment_id,actor_id,note) VALUES(?,?,?,?,?,?,?,?,?,?)', uid, type, plan, at, extra.starts || null, extra.expires || null, extra.amount || null, extra.payment || null, extra.actor || null, extra.note || null);
  function quoteSub(uid, b) {
    const p = PLANS[b.plan]; if (!p || !p.active) throw bad('Unknown plan.');
    const cur = activeSub(uid); let renewal = false;
    if (cur) {
      const have = PLANS[cur.plan], soon = new Date(cur.expires_at).getTime() - Date.now() <= cfg.renewWindowDays * 864e5;
      if (cur.plan === b.plan && soon && !cur.auto_renew) renewal = true; // renewing a prepaid plan close to its end
      else if (have && have.rank >= p.rank) throw bad('You already have this plan or a higher one.');
    }
    const auto = !!p.providerPlanId && payMode() === 'razorpay' && b.renew !== 'prepaid';
    return { amount: p.paise, meta: { plan: b.plan, mode: auto ? 'auto' : 'prepaid', renewal }, desc: p.label, auto, p };
  }
  const totalCount = (months) => (months === 1 ? 120 : months <= 6 ? 20 : 10); // how many billing periods Razorpay may charge before the subscription ends
  const logErr = (what) => (e) => console.error(what, e.message);
  // Marks a payment paid and delivers what was bought. Safe to call twice (checkout and webhook may both arrive).
  function fulfill(pay, method, providerPaymentId = null, opts = {}) {
    if (pay.status === 'paid') return;
    const meta = JSON.parse(pay.meta), now = new Date(), iso = now.toISOString(); let bookingId = null, stopOld = null, desc = '';
    db.exec('BEGIN');
    try {
      if (pay.kind === 'subscription') {
        const p = PLANS[meta.plan], cur = q('SELECT * FROM subscriptions WHERE user_id=?', pay.user_id), had = cur && cur.status !== 'expired' && cur.expires_at > iso && ['active', 'past_due', 'cancelled'].includes(cur.status);
        const renewal = had && cur.plan === meta.plan, from = renewal && new Date(cur.expires_at) > now ? new Date(cur.expires_at) : now;
        const end = opts.periodEnd ? new Date(opts.periodEnd) : addMonths(from, p.months), auto = meta.mode === 'auto' ? 1 : 0;
        if (had && cur.provider_subscription_id && cur.provider_subscription_id !== pay.provider_subscription_id) stopOld = cur.provider_subscription_id;
        run(`INSERT INTO subscriptions(user_id,plan,started_at,expires_at,status,pay,source,provider_subscription_id,auto_renew) VALUES(?,?,?,?,'active',?,'payment',?,?)
             ON CONFLICT(user_id) DO UPDATE SET plan=excluded.plan,started_at=excluded.started_at,expires_at=excluded.expires_at,status='active',pay=excluded.pay,source='payment',provider_subscription_id=excluded.provider_subscription_id,auto_renew=excluded.auto_renew,cancelled_at=NULL,past_due_since=NULL`,
          pay.user_id, meta.plan, renewal ? cur.started_at : iso, end.toISOString(), JSON.stringify({ a: inr(pay.amount), m: method, d: fmtDate(now), ref: pay.ref }), pay.provider_subscription_id || null, auto);
        event(pay.user_id, renewal ? 'renewal' : had ? 'upgrade' : 'purchase', meta.plan, iso, { starts: iso, expires: end.toISOString(), amount: pay.amount, payment: pay.id }); desc = p.label;
      } else if (pay.kind === 'event') {
        const e = q('SELECT * FROM events WHERE id=?', meta.event);
        if (!e || e.status !== 'published') throw new HttpError(409, 'This event is no longer open.');
        const has = q('SELECT id FROM event_registrations WHERE event_id=? AND (email=? OR user_id=?)', e.id, meta.email, pay.user_id);
        if (has) throw new HttpError(409, 'You are already registered for this event.');
        if (e.capacity && q('SELECT COUNT(*) n FROM event_registrations WHERE event_id=?', e.id).n >= e.capacity) throw new HttpError(409, 'Sorry, this event just filled up.');
        run('INSERT INTO event_registrations(event_id,user_id,name,email,phone,note,payment_id) VALUES(?,?,?,?,?,?,?)', e.id, pay.user_id, meta.name, meta.email, meta.phone || '', meta.note || '', pay.id); desc = 'Event: ' + e.title;
      } else if (pay.kind === 'program') {
        const pr = q('SELECT * FROM programs WHERE id=?', meta.program);
        if (!pr) throw new HttpError(409, 'This program is no longer available.');
        if (q("SELECT 1 x FROM program_enrollments WHERE program_id=? AND user_id=? AND status<>'cancelled'", pr.id, pay.user_id)) throw new HttpError(409, 'You are already enrolled in this program.');
        run("INSERT INTO program_enrollments(program_id,user_id,payment_id,starts_on,amount_paise) VALUES(?,?,?,?,?) ON CONFLICT(program_id,user_id) DO UPDATE SET status='active',payment_id=excluded.payment_id,starts_on=excluded.starts_on,amount_paise=excluded.amount_paise,created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')",
          pr.id, pay.user_id, pay.id, nextMonday(now), pay.amount); desc = 'Program: ' + pr.title;
      } else bookingId = coaching.confirmPaid(pay, meta);
      run("UPDATE payments SET status='paid',paid_at=?,method=?,provider_payment_id=COALESCE(?,provider_payment_id) WHERE id=?", iso, method, providerPaymentId, pay.id); db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      if (['session', 'event', 'program'].includes(pay.kind) && (e instanceof HttpError || /UNIQUE/.test(e.message))) { // the slot or place is gone: money was taken, so refund it automatically
        const why = pay.kind === 'session' ? 'Slot no longer available' : pay.kind === 'event' ? 'Event place no longer available' : 'Program enrolment could not be completed';
        run("UPDATE payments SET status='needs_refund',provider_payment_id=COALESCE(?,provider_payment_id) WHERE id=?", providerPaymentId, pay.id);
        refundPayment(providerPaymentId || pay.provider_payment_id, pay.amount, why).then((rf) => run('INSERT INTO refunds(payment_id,provider_refund_id,amount,reason,status) VALUES(?,?,?,?,?)', pay.id, rf.id, pay.amount, why, rf.status)).catch(logErr('Automatic refund failed:'));
        throw new HttpError(409, pay.kind === 'session' ? 'That slot was just taken by someone else. Your payment will be refunded.' : `${e.message} Your payment will be refunded.`);
      }
      throw e;
    }
    const u = q('SELECT id,name,email FROM users WHERE id=?', pay.user_id);
    if (pay.kind === 'session') { coaching.afterConfirmed(bookingId); const bk = q('SELECT d,t FROM bookings WHERE id=?', bookingId); desc = 'Coaching session on ' + bk.d + ' at ' + bk.t; }
    const m = receiptMail(u, pay, desc); outbox.queue({ key: 'receipt:' + pay.id, userId: u.id, to: u.email, kind: 'receipt', subject: m.subject, body: m.body });
    if (stopOld) cancelSubscription(stopOld, false).catch(logErr('Could not stop the replaced subscription:'));
    jobs.kick();
  }
  R('POST', '/api/payments/orders', async (c) => {
    const uid = need(c); limit(c, 'pay', 20); const b = c.body;
    if (payMode() === 'none') throw new HttpError(503, 'Payments are not configured yet.');
    if (b.kind === 'subscription') {
      const qt = quoteSub(uid, b), ref = 'RW' + rid(3);
      if (qt.auto) {
        const sub = await createSubscription({ providerPlanId: qt.p.providerPlanId, totalCount: totalCount(qt.p.months), notes: { user_id: String(uid), plan: b.plan } });
        run('INSERT INTO payments(user_id,order_id,provider,kind,amount,status,meta,ref,provider_subscription_id) VALUES(?,?,?,?,?,?,?,?,?)', uid, sub.subscriptionId, 'razorpay', 'subscription', qt.amount, 'created', JSON.stringify(qt.meta), ref, sub.subscriptionId);
        return { provider: 'razorpay', orderId: sub.subscriptionId, subscriptionId: sub.subscriptionId, keyId: sub.keyId, amount: qt.amount, currency: 'INR', desc: qt.desc, recurring: true };
      }
      const o = await createOrder(qt.amount, 'rw_' + rid(8));
      run('INSERT INTO payments(user_id,order_id,provider,kind,amount,status,meta,ref) VALUES(?,?,?,?,?,?,?,?)', uid, o.orderId, o.provider, 'subscription', qt.amount, 'created', JSON.stringify(qt.meta), ref);
      return { ...o, amount: qt.amount, currency: 'INR', desc: qt.desc };
    }
    if (b.kind === 'session') {
      access.must(uid, 'coaching');
      if (!FOCUS.includes(b.focus)) throw bad('Choose a valid focus.');
      const co = q('SELECT * FROM coaches WHERE id=? AND active=1', String(b.coach)); if (!co) throw bad('Unknown coach.');
      if (b.start !== undefined && (typeof b.start !== 'string' || Number.isNaN(Date.parse(b.start)))) throw bad('Choose a time slot.');
      const start = b.start ? new Date(b.start).toISOString() : coaching.instant(co, b.date, b.time);
      // Pressing "pay" twice (or reopening the payment window) reuses the same hold and the same order instead of creating a second one.
      const again = q("SELECT b.id,b.hold_expires_at,p.order_id,p.provider,p.amount FROM bookings b JOIN payments p ON p.id=b.payment_id WHERE b.user_id=? AND b.coach_id=? AND b.start_at=? AND b.status='pending' AND p.status='created' AND b.hold_expires_at>?", uid, co.id, start, new Date().toISOString());
      if (again) { run('UPDATE bookings SET hold_expires_at=? WHERE id=?', new Date(Date.now() + cfg.holdMin * 60000).toISOString(), again.id); return { provider: again.provider, orderId: again.order_id, keyId: again.provider === 'razorpay' ? cfg.rzpId : undefined, amount: again.amount, currency: 'INR', desc: 'Coaching session with ' + co.name, holdMinutes: cfg.holdMin }; }
      const h = coaching.reserve({ userId: uid, coachId: co.id, serviceId: b.service, start, focus: b.focus, tz: b.tz });
      try {
        const o = await createOrder(h.amount, 'rw_' + rid(8)), ref = 'RW' + rid(3);
        const pid = Number(run('INSERT INTO payments(user_id,order_id,provider,kind,amount,status,meta,ref) VALUES(?,?,?,?,?,?,?,?)', uid, o.orderId, o.provider, 'session', h.amount, 'created', JSON.stringify({ booking: h.id, coach: co.id, d: null, t: null, g: b.focus }), ref).lastInsertRowid);
        run('UPDATE bookings SET payment_id=? WHERE id=?', pid, h.id);
        return { ...o, amount: h.amount, currency: 'INR', desc: 'Coaching session with ' + co.name, holdMinutes: cfg.holdMin };
      } catch (e) { coaching.release(h.id); throw e; } // the slot is released at once if the payment could not be started
    }
    if (b.kind === 'event') {
      access.must(uid, 'events');
      const e = q("SELECT * FROM events WHERE slug=? AND status='published'", String(b.slug || '').slice(0, 80)); if (!e) throw new HttpError(404, 'We could not find that event.');
      if (new Date(e.starts_at).getTime() < Date.now()) throw bad('This event has already taken place.');
      if (!(e.price_inr > 0)) throw bad('This event is free. Use the Register button.');
      const user = q('SELECT id,name,email FROM users WHERE id=?', uid), reg = cleanRegistration(b, user);
      if (q('SELECT 1 x FROM event_registrations WHERE event_id=? AND (email=? OR user_id=?)', e.id, reg.email, uid)) throw new HttpError(409, 'You are already registered for this event.');
      if (e.capacity && q('SELECT COUNT(*) n FROM event_registrations WHERE event_id=?', e.id).n >= e.capacity) throw new HttpError(409, 'Sorry, this event is full.');
      const amount = e.price_inr * 100, o = await createOrder(amount, 'rw_' + rid(8)), ref = 'RW' + rid(3);
      run('INSERT INTO payments(user_id,order_id,provider,kind,amount,status,meta,ref) VALUES(?,?,?,?,?,?,?,?)', uid, o.orderId, o.provider, 'event', amount, 'created', JSON.stringify({ event: e.id, ...reg }), ref);
      return { ...o, amount, currency: 'INR', desc: 'Event: ' + e.title };
    }
    if (b.kind === 'program') {
      access.must(uid, 'programs');
      const pr = q('SELECT * FROM programs WHERE slug=? AND active=1', String(b.slug || '').slice(0, 80)); if (!pr) throw new HttpError(404, 'We could not find that program.');
      if (q("SELECT 1 x FROM program_enrollments WHERE program_id=? AND user_id=? AND status<>'cancelled'", pr.id, uid)) throw new HttpError(409, 'You are already enrolled in this program.');
      const amount = programPaise(pr.price_inr, discountFor(uid)), o = await createOrder(amount, 'rw_' + rid(8)), ref = 'RW' + rid(3);
      run('INSERT INTO payments(user_id,order_id,provider,kind,amount,status,meta,ref) VALUES(?,?,?,?,?,?,?,?)', uid, o.orderId, o.provider, 'program', amount, 'created', JSON.stringify({ program: pr.id }), ref);
      return { ...o, amount, currency: 'INR', desc: 'Program: ' + pr.title };
    }
    throw bad('Unknown payment type.');
  });
  R('POST', '/api/payments/verify', (c) => {
    const uid = need(c), b = c.body, pay = q('SELECT * FROM payments WHERE order_id=? AND user_id=?', String(b.orderId || ''), uid);
    if (!pay) throw new HttpError(404, 'Order not found.');
    const method = Object.values(METHODS).includes(b.method) ? b.method : 'Online';
    if (pay.status !== 'paid') {
      // The browser only passes along the provider's signed proof. The server checks that signature itself; a redirect or a "success" flag alone is never enough.
      const ok = pay.provider === 'razorpay' ? (pay.provider_subscription_id ? verifySubscriptionCheckout(pay.provider_subscription_id, b.razorpay_payment_id, b.razorpay_signature) : verifyCheckout(pay.order_id, b.razorpay_payment_id, b.razorpay_signature)) : (payMode() === 'mock' && b.mock === true);
      if (!ok) throw new HttpError(400, 'We could not verify this payment. If money was taken it will be refunded.');
      fulfill(pay, method, b.razorpay_payment_id || null);
    }
    return { state: state(uid), receipt: { amount: inr(pay.amount), method, ref: pay.ref } };
  });

  // ---- webhooks. The signature is checked on the raw body first; every event id is processed once (a replay is acknowledged and ignored).
  function onWebhook(ev) {
    const P = ev.payload || {}, ent = P.payment?.entity || {}, S = P.subscription?.entity || {}, type = ev.event, iso = new Date().toISOString();
    const oid = ent.order_id || P.order?.entity?.id, pay = oid ? q('SELECT * FROM payments WHERE order_id=?', oid) : null;
    if (['payment.captured', 'order.paid'].includes(type) && pay && pay.status !== 'paid') fulfill(pay, METHODS[ent.method] || 'Online', ent.id || null);
    if (type === 'payment.failed' && pay && pay.status !== 'paid') {
      run("UPDATE payments SET status='failed',failed_at=?,failure_reason=?,provider_payment_id=COALESCE(?,provider_payment_id) WHERE id=?", iso, String(ent.error_description || ent.error_code || 'Payment failed').slice(0, 200), ent.id || null, pay.id);
      if (pay.kind === 'session' && pay.meta) { const m = JSON.parse(pay.meta); if (m.booking) coaching.release(m.booking); } // the held slot goes back on sale
    }
    if (type.startsWith('subscription.') && S.id) {
      const first = q('SELECT * FROM payments WHERE provider_subscription_id=? ORDER BY id LIMIT 1', S.id), row = q('SELECT * FROM subscriptions WHERE provider_subscription_id=?', S.id), end = S.current_end ? new Date(S.current_end * 1000).toISOString() : null;
      if (!first) return; const uid = first.user_id, meta = JSON.parse(first.meta), u = q('SELECT id,name,email FROM users WHERE id=?', uid), label = PLANS[meta.plan]?.label || meta.plan;
      if (type === 'subscription.charged') {
        const seen = ent.id && q('SELECT * FROM payments WHERE provider_payment_id=?', ent.id), method = METHODS[ent.method] || 'Online';
        if (seen && seen.status === 'paid') { if (end && row) run("UPDATE subscriptions SET expires_at=?,status='active',past_due_since=NULL WHERE provider_subscription_id=?", end, S.id); }
        else if (seen) fulfill(seen, method, ent.id, { periodEnd: end });
        else if (first.status === 'created') fulfill(first, method, ent.id || null, { periodEnd: end });
        else { // a later period was charged: this is a renewal
          const pid = Number(run('INSERT INTO payments(user_id,order_id,provider,kind,amount,status,meta,ref,provider_subscription_id) VALUES(?,?,?,?,?,?,?,?,?)', uid, 'renew_' + (ent.id || rid(6)), 'razorpay', 'subscription', ent.amount || first.amount, 'created', JSON.stringify({ ...meta, renewal: true }), 'RW' + rid(3), S.id).lastInsertRowid);
          fulfill(q('SELECT * FROM payments WHERE id=?', pid), method, ent.id || null, { periodEnd: end });
        }
      } else if ((type === 'subscription.pending' || type === 'subscription.halted') && row && row.status === 'active') {
        run("UPDATE subscriptions SET status='past_due',past_due_since=COALESCE(past_due_since,?) WHERE user_id=?", iso, uid); event(uid, 'past_due', row.plan, iso, { note: type });
        const m = pastDueMail(u, label); outbox.queue({ key: `pastdue:${S.id}:${row.expires_at}`, userId: uid, to: u.email, kind: 'past_due', subject: m.subject, body: m.body });
      } else if (type === 'subscription.cancelled' && row && row.status !== 'cancelled') {
        run("UPDATE subscriptions SET status='cancelled',cancelled_at=? WHERE user_id=?", iso, uid); event(uid, 'cancel', row.plan, iso, { note: 'Cancelled at the payment provider' });
      } else if (type === 'subscription.completed' && row) event(uid, 'completed', row.plan, iso, { note: 'All billing periods were charged' });
    }
    if (['refund.processed', 'refund.failed'].includes(type)) {
      const rf = P.refund?.entity || {}, row = q('SELECT * FROM refunds WHERE provider_refund_id=?', rf.id);
      if (row) run('UPDATE refunds SET status=? WHERE id=?', type === 'refund.processed' ? 'processed' : 'failed', row.id);
      else { const p2 = q('SELECT * FROM payments WHERE provider_payment_id=?', rf.payment_id); if (p2 && type === 'refund.processed') run("INSERT OR IGNORE INTO refunds(payment_id,provider_refund_id,amount,reason,status) VALUES(?,?,?,?,'processed')", p2.id, rf.id, rf.amount, 'Refund made in the Razorpay dashboard'); }
    }
  }
  R('POST', '/api/webhooks/razorpay', (c) => {
    if (!verifyWebhook(c.raw, c.req.headers['x-razorpay-signature'])) throw bad('Bad signature.');
    const ev = c.body, id = String(c.req.headers['x-razorpay-event-id'] || 'sha:' + crypto.createHash('sha256').update(c.raw).digest('hex')).slice(0, 120);
    const fresh = Number(run('INSERT OR IGNORE INTO webhook_events(event_id,provider,type,received_at) VALUES(?,?,?,?)', id, 'razorpay', String(ev.event || '?').slice(0, 60), new Date().toISOString()).changes) === 1;
    if (!fresh) { const prev = q('SELECT outcome FROM webhook_events WHERE event_id=?', id); if (prev.outcome !== 'error') return { ok: true, duplicate: true }; run("UPDATE webhook_events SET outcome='received',error=NULL WHERE event_id=?", id); } // a failed event is allowed to run again
    try { onWebhook(ev); run("UPDATE webhook_events SET outcome='done',processed_at=? WHERE event_id=?", new Date().toISOString(), id); }
    catch (e) { run("UPDATE webhook_events SET outcome='error',error=? WHERE event_id=?", String(e.message).slice(0, 200), id); console.error('Webhook processing failed:', e.message); throw new HttpError(500, 'Processing failed. Please retry.'); }
    return { ok: true };
  }, { csrf: false });

  // ---- membership: cancel (stops renewal, keeps access to the end of the paid period), billing history and receipts
  R('POST', '/api/subscription/cancel', async (c) => {
    const uid = need(c), cur = activeSub(uid); if (!cur) throw bad('You have no active membership to cancel.'); if (cur.status === 'cancelled') throw bad('This membership is already cancelled. You keep access until ' + fmtDate(new Date(cur.expires_at)) + '.');
    if (cur.auto_renew && cur.provider_subscription_id) await cancelSubscription(cur.provider_subscription_id, true); // stop the provider first: if that fails we must not say the charges have stopped
    const now = new Date().toISOString(); run("UPDATE subscriptions SET status='cancelled',cancelled_at=?,auto_renew=0 WHERE user_id=?", now, uid); event(uid, 'cancel', cur.plan, now, { actor: uid, note: 'Cancelled by member' });
    const u = q('SELECT id,name,email FROM users WHERE id=?', uid), m = cancelledSubMail(u, PLANS[cur.plan]?.label || cur.plan, fmtDate(new Date(cur.expires_at))); outbox.queue({ key: `subcancel:${uid}:${cur.expires_at}`, userId: uid, to: u.email, kind: 'subscription_cancelled', subject: m.subject, body: m.body }); jobs.kick();
    return state(uid);
  });
  const describe = (p) => { const m = JSON.parse(p.meta || '{}'); if (p.kind === 'subscription') return PLANS[m.plan]?.label || 'Membership'; const bk = m.booking ? q('SELECT b.d,b.t,c.name FROM bookings b JOIN coaches c ON c.id=b.coach_id WHERE b.id=?', m.booking) : null; return bk ? `Coaching session with ${bk.name}, ${bk.d} ${bk.t}` : 'Coaching session'; };
  R('GET', '/api/billing', (c) => {
    const uid = need(c);
    const history = all("SELECT * FROM payments WHERE user_id=? AND (status<>'created' OR created_at>?) ORDER BY id DESC LIMIT 100", uid, new Date(Date.now() - 864e5).toISOString().replace('T', ' ')).map((p) => ({
      ref: p.ref, kind: p.kind, description: describe(p), amount: p.amount, status: p.status === 'created' ? 'pending' : p.status, method: p.method || null, date: p.paid_at || p.failed_at || p.created_at, reason: p.status === 'failed' ? p.failure_reason : null,
      refunded: q("SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE payment_id=? AND status<>'failed'", p.id).s, refundPending: !!q("SELECT 1 FROM refunds WHERE payment_id=? AND status IN ('pending','failed')", p.id), receipt: p.status === 'paid' ? '/api/receipts/' + p.ref : null }));
    return { membership: membership(uid), history, terms: { cancellation: 'Cancel any time. You keep access until the end of the period you have paid for and are not charged again. We do not refund the unused part of a period.', renewal: 'Prepaid plans do not renew by themselves. Plans with automatic renewal are charged each period until you cancel.', sessions: `Coaching sessions cancelled at least ${cfg.cancelWindowH} hours before the start are refunded in full. Later cancellations are not refunded automatically.` } };
  });
  const E = (t) => String(t ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  R('GET', '/api/receipts/:ref', (c) => {
    const uid = need(c), role = q('SELECT role FROM users WHERE id=?', uid).role, p = q("SELECT * FROM payments WHERE ref=? AND status='paid'", c.params.ref);
    if (!p || (p.user_id !== uid && role !== 'admin')) throw new HttpError(404, 'Receipt not found.'); // other people's receipts look like "not found"
    const u = q('SELECT name,email FROM users WHERE id=?', p.user_id), refunded = q("SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE payment_id=? AND status<>'failed'", p.id).s;
    return { __html: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Receipt ${E(p.ref)}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;color:#111}h1{font-size:24px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:20px 0}td{padding:8px 0;border-bottom:1px solid #ddd}td:last-child{text-align:right}.m{color:#555;font-size:14px}button{padding:8px 14px}@media print{button{display:none}}</style>
<h1>${E(cfg.businessName)}</h1><p class="m">Payment receipt${cfg.businessGstin ? ' \u00b7 GSTIN ' + E(cfg.businessGstin) : ''}</p>
<table><tr><td>Receipt number</td><td>${E(p.ref)}</td></tr><tr><td>Date</td><td>${E(fmtDate(new Date(p.paid_at)))}</td></tr><tr><td>Billed to</td><td>${E(u.name)}<br><span class="m">${E(u.email)}</span></td></tr><tr><td>For</td><td>${E(describe(p))}</td></tr><tr><td>Payment method</td><td>${E(p.method || 'Online')}</td></tr>${p.provider_payment_id ? `<tr><td>Payment reference</td><td>${E(p.provider_payment_id)}</td></tr>` : ''}<tr><td><b>Amount paid</b></td><td><b>${E(inr(p.amount))}</b></td></tr>${refunded ? `<tr><td>Refunded</td><td>${E(inr(refunded))}</td></tr>` : ''}</table>
<p class="m">This is a payment receipt. It is not a GST tax invoice.</p><button onclick="print()">Print</button>` };
  });

  // ---- Google OAuth return. Only the signed-in administrator who started the flow can finish it (the signed `state` is bound to them and expires in 10 minutes).
  R('GET', '/api/google/callback', async (c) => {
    const uid = need(c); if (q('SELECT role FROM users WHERE id=?', uid).role !== 'admin') throw new HttpError(403, 'Administrator access only.');
    const st = google.readState(c.url.searchParams.get('state')); if (!st || st.u !== uid) throw bad('This Google sign-in link has expired. Start again from the admin page.');
    if (c.url.searchParams.get('error') || !c.url.searchParams.get('code')) return { __redirect: '/admin?google=denied' };
    try { await google.connect(c.url.searchParams.get('code'), uid); coaching.requeueMeetings(); audit(c, 'google.connected', 'integration', 'google'); jobs.kick(); return { __redirect: '/admin?google=connected' }; }
    catch (e) { return { __redirect: '/admin?google=error&msg=' + encodeURIComponent(String(e.message).slice(0, 150)) }; }
  });

  // ---- notifications
  R('GET', '/api/admin/notifications/outbox', (c) => { const uid = need(c); if (q('SELECT role FROM users WHERE id=?', uid).role !== 'admin') throw new HttpError(403, 'Administrator access only.'); return { counts: all('SELECT status,COUNT(*) n FROM email_outbox GROUP BY status'), failed: all("SELECT id,kind,to_email,attempts,last_error,created_at FROM email_outbox WHERE status='failed' ORDER BY id DESC LIMIT 50") }; });

  R('POST', '/api/newsletter', (c) => {
    limit(c, 'news', 5); const e = String(c.body.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || e.length > 254) throw bad('Enter a valid email address.');
    run('INSERT OR IGNORE INTO newsletter(email) VALUES(?)', e); return { ok: true };
  });

  eventsRoutes({ R, q, all, run, db, limit, access, optUser });
  programsRoutes({ R, q, all, discountFor, proDiscount, optionalUser: optUser });
  adminRoutes({ R, q, all, run, db, limit, need, audit, access, optUser, PLANS, plansMap, TIMES, FOCUS, TYPES, checkSlot, activeSub, state, isDate, shift, today, fmtDate, inr, cfg, coaching, google, jobs, outbox, event, cancelSubscription });

  // ---- plumbing
  const cookie = (req, n) => (req.headers.cookie || '').split(/;\s*/).map((x) => x.split('=')).find((x) => x[0] === n)?.[1];
  const json = (res, status, obj) => { const b = JSON.stringify(obj); res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(b), 'Cache-Control': 'no-store' }); res.end(b); };
  const readBody = (req, max = 200000) => new Promise((ok, no) => {
    const b = []; let n = 0;
    req.on('data', (x) => { n += x.length; if (n > max) { no(new HttpError(413, 'Request too large.')); req.destroy(); } else b.push(x); });
    req.on('end', () => ok(Buffer.concat(b).toString('utf8'))); req.on('error', no);
  });
  function checkOrigin(req) { // blocks other websites from sending requests with the user's cookie
    const o = req.headers.origin; if (!o) return; let h; try { h = new URL(o).host; } catch { throw new HttpError(403, 'Request blocked.'); }
    if (h !== req.headers.host && o !== cfg.origin) throw new HttpError(403, 'Request blocked.');
  }
  function secure(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https:; media-src 'self' https:; connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com https://www.youtube-nocookie.com");
    if (cfg.prod) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  function sendFile(c, f, type) {
    const size = statSync(f).size, rg = /bytes=(\d*)-(\d*)/.exec(c.req.headers.range || ''); let s = 0, e = size - 1;
    if (rg) { if (rg[1]) { s = +rg[1]; if (rg[2]) e = Math.min(+rg[2], size - 1); } else if (rg[2]) s = Math.max(0, size - +rg[2]); }
    if (s > e) { c.res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return c.res.end(); }
    c.res.writeHead(rg ? 206 : 200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': e - s + 1, ...(rg ? { 'Content-Range': `bytes ${s}-${e}/${size}` } : {}) });
    createReadStream(f, { start: s, end: e }).pipe(c.res);
  }
  function media(c) { // private demo videos: logged in and subscribed only
    c.tok = readToken(cookie(c.req, 'rw')); c.uid = c.tok && c.tok.u; const uid = need(c);
    const name = path.basename(decodeURIComponent(c.url.pathname)), f = path.join(cfg.media, 'demos', name);
    if (!/^[\w.-]+\.mp4$/.test(name) || !existsSync(f)) throw new HttpError(404, 'Not found.');
    const ex = q('SELECT level FROM exercises WHERE demo=?', name); // the level of the exercise decides who may watch it
    if (!ex || !access.canWatch(uid, ex.level)) throw new HttpError(403, 'This demo video is not included in your account level.', { code: 'video_locked' });
    c.res.setHeader('Cache-Control', 'private, max-age=3600'); sendFile(c, f, 'video/mp4');
  }
  function serveStatic(c) {
    let p = decodeURIComponent(c.url.pathname); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(PUBLIC, p);
    if (!f.startsWith(PUBLIC + path.sep) || !existsSync(f) || !statSync(f).isFile()) throw new HttpError(404, 'Not found.');
    c.res.setHeader('Cache-Control', 'no-cache'); sendFile(c, f, MIME[path.extname(f)] || 'application/octet-stream');
  }

  async function handler(req, res) {
    const url = new URL(req.url, 'http://localhost'), c = { req, res, url, params: {}, body: {}, raw: '', uid: null };
    c.ip = (cfg.trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '?';
    try {
      secure(res);
      if (url.pathname === '/healthz') return json(res, 200, { ok: true });
      if (url.pathname.startsWith('/api/')) {
        limit(c, 'api', 600);
        let rt, params; for (const r of routes) { const m = r.method === req.method && r.re.exec(url.pathname); if (m) { rt = r; params = { ...m.groups }; break; } }
        if (!rt) throw new HttpError(404, 'Not found.');
        if (req.method !== 'GET') {
          if (rt.csrf !== false) checkOrigin(req);
          c.raw = await readBody(req);
          if (c.raw) { try { c.body = JSON.parse(c.raw); } catch { throw bad('Invalid JSON.'); } if (!c.body || typeof c.body !== 'object') throw bad('Invalid JSON.'); }
        }
        c.params = params; c.tok = readToken(cookie(req, 'rw')); c.uid = c.tok ? c.tok.u : null;
        const out = await rt.fn(c);
        if (out && (out.__stream || out.__handled)) return; // the route took over the response (live chat stream)
        if (out && out.__raw) { res.writeHead(200, { 'Content-Type': out.__raw.type, 'Content-Disposition': `attachment; filename="${out.__raw.name}"`, 'Cache-Control': 'no-store' }); return res.end(out.__raw.body); }
        if (out && out.__html) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(out.__html); }
        if (out && out.__redirect) { res.writeHead(302, { Location: out.__redirect, 'Cache-Control': 'no-store' }); return res.end(); }
        return json(res, 200, out);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
      if (url.pathname.startsWith('/media/')) return media(c);
      if (['/templates', '/coaching', '/pricing', '/dashboard', '/messages', '/plan', '/exercises', '/ai-coach', '/progress/insights', '/nutrition', '/workout-generator', '/events'].includes(url.pathname.replace(/(.)\/$/, '$1')) || /^\/events\/[a-z0-9-]{1,80}\/?$/.test(url.pathname)) c.url = new URL('/index.html', 'http://localhost'); // the same page shell; pages.js shows the right section
      if (url.pathname === '/articles' || url.pathname.startsWith('/articles/')) c.url = new URL('/articles.html', 'http://localhost');
      if (url.pathname === '/admin' || url.pathname === '/admin/') { c.url = new URL('/admin.html', 'http://localhost'); res.setHeader('X-Robots-Tag', 'noindex'); }
      serveStatic(c);
    } catch (e) {
      const known = e instanceof HttpError; if (!known) console.error(e);
      if (res.headersSent) return res.end();
      json(res, known ? e.status : 500, { ...(known && e.extra ? e.extra : {}), error: known ? e.message : 'Something went wrong on our side. Please try again.' });
    }
  }
  return { handler, jobs, coaching, outbox, google, fulfill, plansMap, ai };
}
