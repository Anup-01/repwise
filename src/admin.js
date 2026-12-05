// Admin and trainer API. Every route below runs staffGuard() on the server; hiding buttons in the page is never the protection.
//   'admin'  -> administrators only          'staff' -> administrators and trainers (trainers are limited to their own clients and sessions)
import { HttpError, bad, rid } from './util.js';
import { refundPayment } from './payments.js';
import { ytId, renderMd } from './content.js';
import { norm } from './food-import.js';
import { validTz } from './time.js';
import { CATEGORIES, deriveCategories } from './categories.js';
import { mode as payMode } from './payments.js';
import { KINDS as EVENT_KINDS, ACCENTS as EVENT_ACCENTS, slugOf } from './events.js';
import { TIERS, TIER_LABEL, FEATURES, DEFAULTS as ACCESS_DEFAULTS, tierOfMonths } from './access.js';

const ROLES = ['member', 'trainer', 'admin'], ACCOUNT = ['active', 'suspended', 'deactivated'];
const MUSCLES = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core'], EQUIP = ['none', 'band', 'dumbbell', 'barbell'], LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
const GOALS = ['Build muscle', 'Get stronger', 'Lose fat'];
const clean = (s, max) => String(s ?? '').trim().slice(0, max);
const iso = (d, end) => d + (end ? 'T23:59:59.999Z' : 'T00:00:00.000Z');
const slugify = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }; // also blocks spreadsheet formula injection
const toCsv = (cols, rows) => cols.join(',') + '\n' + rows.map((r) => cols.map((k) => cell(r[k])).join(',')).join('\n') + '\n';
const httpsUrl = (u, max = 300) => { try { const x = new URL(u); return x.protocol === 'https:' && String(u).length <= max; } catch { return false; } };

export function adminRoutes(E) {
  const { R, q, all, run, db, limit, need, audit, access, optUser, PLANS, plansMap, TIMES, FOCUS, checkSlot, activeSub, isDate, shift, today, fmtDate, inr, coaching, google, jobs, event, cancelSubscription, cfg } = E;
  const knownPlan = (id) => id === 'free' || !!PLANS[id];
  const NOW = () => `'${new Date().toISOString()}'`;
  const planX = () => `CASE WHEN s.status IN ('active','past_due','cancelled') AND s.expires_at>${NOW()} THEN s.plan ELSE 'free' END`;
  const subX = () => `CASE WHEN s.user_id IS NULL THEN 'none' WHEN s.status='cancelled' THEN 'cancelled' WHEN s.expires_at<=${NOW()} THEN 'expired' WHEN s.status='past_due' THEN 'past_due' ELSE 'active' END`;
  const P = (c, k) => clean(c.url.searchParams.get(k), 100);
  const pg = (c, def = 20) => { const page = Math.max(1, parseInt(P(c, 'page')) || 1), size = Math.min(100, Math.max(1, parseInt(P(c, 'pageSize')) || def)); return { page, size, off: (page - 1) * size }; };
  const range = (c, [a, b]) => {
    let from = P(c, 'from'), to = P(c, 'to'); if (!isDate(to)) to = shift(today(), b); if (!isDate(from)) from = shift(to, a - b);
    if (from > to) throw bad('The start date must be on or before the end date.'); if (shift(from, 731) < to) throw bad('Choose a range of two years or less.'); return { from, to };
  };
  const confirmed = (c, reason = true) => { if (c.body.confirm !== true) throw bad('Please confirm this action.'); const r = clean(c.body.reason, 300); if (reason && r.length < 5) throw bad('Give a reason (at least 5 characters). It is saved in the audit log.'); return r; };

  function staffGuard(c, level) {
    limit(c, 'admin', 600);
    const uid = need(c), u = q('SELECT id,name,email,role FROM users WHERE id=?', uid);
    if (u.role === 'member') { audit(c, 'admin.denied', 'route', c.url.pathname); throw new HttpError(403, 'Staff access only.'); }
    if (level === 'admin' && u.role !== 'admin') throw new HttpError(403, 'Administrator access only.');
    if (Date.now() - (c.tok.i || 0) > 12 * 3600e3) throw new HttpError(401, 'Your session is older than 12 hours. Please sign in again to use the admin area.');
    c.me = u; c.coach = u.role === 'trainer' ? (q('SELECT id FROM coaches WHERE user_id=?', uid) || {}).id || null : null;
  }
  const A = (method, p, level, fn) => R(method, '/api/admin' + p, (c) => { staffGuard(c, level); return fn(c); });

  A('GET', '/me', 'staff', (c) => ({ id: c.me.id, name: c.me.name, role: c.me.role, coach: c.coach }));

  // ---------- users
  function usersFilter(c) {
    const w = [], p = [], t = P(c, 'q').replace(/[%_]/g, ''), st = P(c, 'status'), rl = P(c, 'role'), pl = P(c, 'plan'), ss = P(c, 'subStatus');
    if (t) { if (c.me.role === 'admin') { w.push('(u.name LIKE ? OR u.email LIKE ?)'); p.push(`%${t}%`, `%${t}%`); } else { w.push('u.name LIKE ?'); p.push(`%${t}%`); } }
    if (st) { if (!ACCOUNT.includes(st)) throw bad('Unknown account status.'); w.push('u.status=?'); p.push(st); }
    if (rl) { if (!ROLES.includes(rl)) throw bad('Unknown role.'); w.push('u.role=?'); p.push(rl); }
    if (pl) { if (!knownPlan(pl)) throw bad('Unknown plan.'); w.push(`${planX()}=?`); p.push(pl); }
    if (ss) { if (!['none', 'active', 'past_due', 'expired', 'cancelled'].includes(ss)) throw bad('Unknown subscription status.'); w.push(`${subX()}=?`); p.push(ss); }
    if (isDate(P(c, 'from'))) { w.push('u.created_at>=?'); p.push(iso(P(c, 'from'))); } if (isDate(P(c, 'to'))) { w.push('u.created_at<=?'); p.push(iso(P(c, 'to'), 1)); }
    if (c.me.role === 'trainer') { if (!c.coach) w.push('0'); else { w.push('(u.trainer_id=? OR EXISTS(SELECT 1 FROM bookings b WHERE b.user_id=u.id AND b.coach_id=?))'); p.push(c.coach, c.coach); } }
    return { from: 'FROM users u LEFT JOIN subscriptions s ON s.user_id=u.id', where: w.length ? ' WHERE ' + w.join(' AND ') : '', p };
  }
  const USER_SEL = () => `u.id,u.name,u.email,u.role,u.status,u.created_at,u.last_login_at,u.trainer_id,${planX()} plan,${subX()} sub_status,(SELECT COUNT(*) FROM workouts w WHERE w.user_id=u.id) workouts`;
  const SORTS = { joined: 'u.created_at', name: 'u.name', lastLogin: 'u.last_login_at', workouts: 'workouts' };
  A('GET', '/users', 'staff', (c) => {
    const f = usersFilter(c), { page, size, off } = pg(c), sort = SORTS[P(c, 'sort')] || 'u.created_at', dir = P(c, 'dir') === 'asc' ? 'ASC' : 'DESC';
    const total = q(`SELECT COUNT(*) n ${f.from}${f.where}`, ...f.p).n;
    const rows = all(`SELECT ${USER_SEL()} ${f.from}${f.where} ORDER BY ${sort} ${dir},u.id DESC LIMIT ? OFFSET ?`, ...f.p, size, off).map((r) => { r = { ...r, access: r.role !== 'member' ? 'staff' : access.tierOf(r.id) }; if (c.me.role !== 'admin') delete r.email; return r; });
    return { rows, total, page, pageSize: size };
  });
  function memberFor(c, id) { // trainers only ever see their own clients; anyone else looks like "not found"
    const u = q('SELECT * FROM users WHERE id=?', id); if (!u) throw new HttpError(404, 'Member not found.');
    if (c.me.role === 'trainer' && !(c.coach && (u.trainer_id === c.coach || q('SELECT 1 FROM bookings WHERE user_id=? AND coach_id=?', id, c.coach)))) throw new HttpError(404, 'Member not found.');
    return u;
  }
  A('GET', '/users/:id', 'staff', (c) => {
    const id = +c.params.id, u = memberFor(c, id), admin = c.me.role === 'admin', f = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const s = q(`SELECT s.plan,s.source,s.started_at,s.expires_at,${subX()} status FROM subscriptions s WHERE s.user_id=?`, id);
    const out = {
      profile: { id, name: u.name, email: admin ? u.email : undefined, role: u.role, status: u.status, status_reason: admin ? u.status_reason : undefined, created_at: u.created_at, last_login_at: u.last_login_at, goal: u.goal,
        trainer: u.trainer_id ? q('SELECT id,name FROM coaches WHERE id=?', u.trainer_id) || null : null },
      subscription: s ? { ...s } : null,
      access: access.describe(id), // what this account can use right now (the same object the member's pages receive)
      activity: { ...q('SELECT COUNT(*) workouts, COALESCE(SUM(m),0) minutes, MAX(d) last FROM workouts WHERE user_id=?', id), minutes30: q('SELECT COALESCE(SUM(m),0) n FROM workouts WHERE user_id=? AND d>=?', id, f).n, hasPlan: !!u.saved_plan },
      bookings: all("SELECT b.id,b.d,b.t,b.status,b.g,b.rescheduled_count,b.meeting_url,b.meeting_status,co.name coach FROM bookings b JOIN coaches co ON co.id=b.coach_id WHERE b.user_id=? AND (?=1 OR b.coach_id=?) ORDER BY b.d DESC,b.t LIMIT 50", id, admin ? 1 : 0, c.coach),
    };
    if (admin) {
      out.history = all('SELECT e.id,e.type,e.plan,e.at,e.starts_at,e.expires_at,e.amount,e.note,a.name actor FROM subscription_events e LEFT JOIN users a ON a.id=e.actor_id WHERE e.user_id=? ORDER BY e.id DESC LIMIT 50', id);
      out.payments = all("SELECT p.id,p.kind,p.amount,p.status,p.ref,p.provider,p.order_id,p.provider_payment_id,p.paid_at,p.failure_reason,(SELECT COALESCE(SUM(amount),0) FROM refunds r WHERE r.payment_id=p.id AND r.status<>'failed') refunded FROM payments p WHERE p.user_id=? AND p.status<>'created' ORDER BY p.id DESC LIMIT 50", id);
    }
    return out;
  });
  // ---------- trainer accounts: profile + the free year of membership
  const TRAINER_PERK = 'Trainer perk';
  // Gives a new trainer a working trainer profile: reuse the one already linked, the one the admin picked, an unlinked profile with the
  // same name (so earlier clients and sessions carry over), or make a new one. The profile is switched on so clients can book it at once.
  function trainerProfileFor(c, u, pick) {
    let t = q('SELECT id FROM coaches WHERE user_id=?', u.id), how = t ? 'existing' : null;
    if (!t && pick) { t = { id: pick.id }; how = 'picked'; }
    if (!t) { const same = q("SELECT id FROM coaches WHERE user_id IS NULL AND lower(trim(name))=lower(trim(?)) LIMIT 1", u.name); if (same) { t = same; how = 'matched'; } }
    if (t) { run('UPDATE coaches SET user_id=?,active=1 WHERE id=?', u.id, t.id); if (how !== 'existing') audit(c, 'trainer.link', 'trainer', t.id, { user: u.id, how }); return { id: t.id, existing: true }; }
    const tid = 't' + rid(3).toLowerCase();
    run('INSERT INTO coaches(id,name,speciality,price,tags,bio,qualifications,active,user_id) VALUES(?,?,?,?,?,?,?,1,?)', tid, u.name.slice(0, 60), 'Personal training', 999, '[]', '', '', u.id);
    audit(c, 'trainer.create', 'trainer', tid, { name: u.name, auto: true }); return { id: tid, existing: false };
  }
  // Every trainer gets one year of the top membership for free. A longer membership they already have is left alone.
  function grantTrainerYear(c, uid) {
    const plan = Object.values(plansMap()).filter((p) => p.months >= 12).sort((a, b) => (a.tier === 'pro' ? 0 : 1) - (b.tier === 'pro' ? 0 : 1) || a.months - b.months)[0]; if (!plan) return null;
    const now = new Date(), end = new Date(now.getTime() + 365 * 864e5), cur = q('SELECT * FROM subscriptions WHERE user_id=?', uid);
    if (cur && ['active', 'past_due', 'cancelled'].includes(cur.status) && (cur.expires_at > end.toISOString() || (cur.auto_renew && cur.status === 'active'))) return { kept: cur.plan }; // already covered by a paid plan
    run(`INSERT INTO subscriptions(user_id,plan,started_at,expires_at,status,pay,source,auto_renew) VALUES(?,?,?,?,'active',?,'admin',0)
         ON CONFLICT(user_id) DO UPDATE SET plan=excluded.plan,started_at=excluded.started_at,expires_at=excluded.expires_at,status='active',pay=excluded.pay,source='admin',auto_renew=0,cancelled_at=NULL`,
      uid, plan.id, now.toISOString(), end.toISOString(), JSON.stringify({ a: 'Complimentary', m: TRAINER_PERK, d: fmtDate(now), ref: 'TRN' + rid(3) }));
    run("INSERT INTO subscription_events(user_id,type,plan,at,starts_at,expires_at,actor_id,note) VALUES(?,'admin_override',?,?,?,?,?,?)", uid, plan.id, now.toISOString(), now.toISOString(), end.toISOString(), c.me.id, 'Trainer perk: 1 year free');
    audit(c, 'subscription.override', 'user', uid, { plan: plan.id, days: 365, reason: 'Trainer perk: 1 year free' }); return { plan: plan.id, label: plan.label, endsAt: end.toISOString() };
  }
  // When the trainer role is taken away, the free year that came with it ends too. Paid plans and plans an admin gave by hand are not touched.
  function revokeTrainerYear(c, uid) {
    const s = q("SELECT * FROM subscriptions WHERE user_id=? AND source='admin'", uid); let m = null; try { m = s && s.pay ? JSON.parse(s.pay).m : null; } catch { /* not ours */ }
    if (!s || m !== TRAINER_PERK) return; const now = new Date().toISOString();
    run("UPDATE subscriptions SET status='cancelled',cancelled_at=?,expires_at=?,auto_renew=0 WHERE user_id=?", now, now, uid);
    run("INSERT INTO subscription_events(user_id,type,plan,at,actor_id,note) VALUES(?,'admin_cancel',?,?,?,?)", uid, s.plan, now, c.me.id, 'Trainer role removed');
    audit(c, 'subscription.cancel', 'user', uid, { plan: s.plan, reason: 'Trainer role removed' });
  }
  A('POST', '/users/:id/role', 'admin', (c) => {
    const id = +c.params.id, u = q('SELECT * FROM users WHERE id=?', id), role = c.body.role; if (!u) throw new HttpError(404, 'Member not found.');
    if (!ROLES.includes(role)) throw bad('Choose member, trainer or admin.'); if (id === c.me.id) throw bad('You cannot change your own role.'); if (u.role === role) throw bad('They already have that role.');
    const reason = confirmed(c);
    if (u.role === 'admin' && q("SELECT COUNT(*) n FROM users WHERE role='admin' AND status='active'").n <= 1) throw bad('There must always be at least one active administrator.');
    // The admin can pick an existing trainer profile (so clients who already booked it carry over). Check before anything is written.
    const pick = role === 'trainer' && c.body.coachId ? q('SELECT id,user_id FROM coaches WHERE id=?', String(c.body.coachId)) : null;
    if (role === 'trainer' && c.body.coachId && (!pick || (pick.user_id && pick.user_id !== id))) throw bad('Choose a trainer profile that is not linked to another account.');
    run('UPDATE users SET role=?,token_version=token_version+1 WHERE id=?', role, id); audit(c, 'user.role_change', 'user', id, { from: u.role, to: role, reason });
    let profile = null, membership = null;
    if (role === 'trainer') {
      profile = trainerProfileFor(c, u, pick); membership = grantTrainerYear(c, id);
    } else if (u.role === 'trainer') {
      run('UPDATE coaches SET active=0 WHERE user_id=?', id); // a former trainer can no longer be booked
      revokeTrainerYear(c, id);
    }
    return { ok: true, trainerId: profile ? profile.id : null, linkedExisting: !!(profile && profile.existing), membership };
  });
  A('POST', '/users/:id/status', 'admin', (c) => {
    const id = +c.params.id, u = q('SELECT * FROM users WHERE id=?', id), st = c.body.status; if (!u) throw new HttpError(404, 'Member not found.');
    if (!ACCOUNT.includes(st)) throw bad('Choose active, suspended or deactivated.'); if (id === c.me.id) throw bad('You cannot suspend or deactivate your own account.'); if (u.status === st) throw bad('The account already has that status.');
    const reason = confirmed(c);
    if (st !== 'active' && u.role === 'admin' && q("SELECT COUNT(*) n FROM users WHERE role='admin' AND status='active'").n <= 1) throw bad('There must always be at least one active administrator.');
    run('UPDATE users SET status=?,status_reason=?,token_version=token_version+1 WHERE id=?', st, st === 'active' ? null : reason, id); // new token version signs the member out everywhere
    audit(c, 'user.status_change', 'user', id, { from: u.status, to: st, reason }); return { ok: true };
  });
  A('POST', '/users/:id/trainer', 'admin', (c) => {
    const id = +c.params.id, u = q('SELECT * FROM users WHERE id=?', id), cid = c.body.coachId || null; if (!u) throw new HttpError(404, 'Member not found.');
    if (cid && !q('SELECT 1 FROM coaches WHERE id=? AND active=1', cid)) throw bad('Choose an active trainer.');
    run('UPDATE users SET trainer_id=? WHERE id=?', cid, id); audit(c, 'user.trainer_assign', 'user', id, { from: u.trainer_id, to: cid }); return { ok: true };
  });

  // ---------- subscriptions and payments
  function subsFilter(c) {
    const w = [], p = [], st = P(c, 'status'), pl = P(c, 'plan'), src = P(c, 'source');
    if (st) { if (!['active', 'past_due', 'expired', 'cancelled'].includes(st)) throw bad('Unknown subscription status.'); w.push(`${subX()}=?`); p.push(st); }
    if (pl) { if (!PLANS[pl]) throw bad('Unknown plan.'); w.push('s.plan=?'); p.push(pl); } if (src) { w.push('s.source=?'); p.push(src === 'admin' ? 'admin' : 'payment'); }
    if (isDate(P(c, 'from'))) { w.push('s.started_at>=?'); p.push(iso(P(c, 'from'))); } if (isDate(P(c, 'to'))) { w.push('s.started_at<=?'); p.push(iso(P(c, 'to'), 1)); }
    return { from: 'FROM subscriptions s JOIN users u ON u.id=s.user_id', where: w.length ? ' WHERE ' + w.join(' AND ') : '', p };
  }
  const SUB_SEL = () => `s.user_id,u.name,u.email,s.plan,s.source,s.started_at,s.expires_at,${subX()} status,
    (SELECT order_id FROM payments p WHERE p.user_id=s.user_id AND p.kind='subscription' AND p.status='paid' ORDER BY p.id DESC LIMIT 1) order_id,
    (SELECT provider_payment_id FROM payments p WHERE p.user_id=s.user_id AND p.kind='subscription' AND p.status='paid' ORDER BY p.id DESC LIMIT 1) provider_payment_id`;
  A('GET', '/subscriptions', 'admin', (c) => {
    const f = subsFilter(c), { page, size, off } = pg(c);
    return { rows: all(`SELECT ${SUB_SEL()} ${f.from}${f.where} ORDER BY s.expires_at DESC LIMIT ? OFFSET ?`, ...f.p, size, off), total: q(`SELECT COUNT(*) n ${f.from}${f.where}`, ...f.p).n, page, pageSize: size,
      note: 'Plans are prepaid fixed terms, so there is no past-due or trial status. Failed payments are listed under Payments.' };
  });
  A('GET', '/renewals', 'admin', (c) => {
    const d = Math.min(365, Math.max(1, parseInt(P(c, 'days')) || 30)), { page, size, off } = pg(c);
    const w = `WHERE s.status='active' AND s.expires_at>${NOW()} AND s.expires_at<=?`, lim = new Date(Date.now() + d * 864e5).toISOString();
    return { rows: all(`SELECT ${SUB_SEL()} FROM subscriptions s JOIN users u ON u.id=s.user_id ${w} ORDER BY s.expires_at LIMIT ? OFFSET ?`, lim, size, off), total: q(`SELECT COUNT(*) n FROM subscriptions s ${w}`, lim).n, page, pageSize: size, note: 'These plans do not renew automatically. Members buy again when a plan ends.' };
  });
  A('GET', '/payments', 'admin', (c) => {
    const w = [], p = [], st = P(c, 'status'), kind = P(c, 'kind'), { page, size, off } = pg(c), { from, to } = range(c, [-29, 0]);
    w.push('p.created_at BETWEEN ? AND ?'); p.push(iso(from), iso(to, 1));
    if (st === 'refunded') w.push("EXISTS(SELECT 1 FROM refunds r WHERE r.payment_id=p.id AND r.status<>'failed')"); else if (st) { if (!['paid', 'failed', 'created', 'needs_refund'].includes(st)) throw bad('Unknown payment status.'); w.push('p.status=?'); p.push(st); }
    if (kind) { w.push('p.kind=?'); p.push(kind === 'session' ? 'session' : 'subscription'); }
    const from_ = `FROM payments p JOIN users u ON u.id=p.user_id WHERE ${w.join(' AND ')}`;
    return { rows: all(`SELECT p.id,p.user_id,u.name,u.email,p.kind,p.amount,p.status,p.ref,p.provider,p.order_id,p.provider_payment_id,p.created_at,p.paid_at,p.failed_at,p.failure_reason,
      (SELECT COALESCE(SUM(amount),0) FROM refunds r WHERE r.payment_id=p.id AND r.status<>'failed') refunded ${from_} ORDER BY p.id DESC LIMIT ? OFFSET ?`, ...p, size, off), total: q(`SELECT COUNT(*) n ${from_}`, ...p).n, page, pageSize: size };
  });
  A('POST', '/subscriptions/:uid/cancel', 'admin', async (c) => { // staff cancellation ends access straight away and stops any automatic billing
    const uid = +c.params.uid, s = q('SELECT 1 FROM users WHERE id=?', uid) && activeSub(uid); if (!s) throw bad('This member has no active subscription.');
    const reason = confirmed(c), now = new Date().toISOString(); if (s.auto_renew && s.provider_subscription_id) await cancelSubscription(s.provider_subscription_id, false);
    run("UPDATE subscriptions SET status='cancelled',cancelled_at=?,expires_at=?,auto_renew=0 WHERE user_id=?", now, now, uid);
    run("INSERT INTO subscription_events(user_id,type,plan,at,actor_id,note) VALUES(?,'admin_cancel',?,?,?,?)", uid, s.plan, now, c.me.id, reason);
    audit(c, 'subscription.cancel', 'user', uid, { plan: s.plan, reason }); return { ok: true };
  });
  A('POST', '/subscriptions/:uid/override', 'admin', (c) => { // complimentary access; creates no payment and counts as no revenue
    const uid = +c.params.uid, days = Number(c.body.days); if (!q('SELECT 1 FROM users WHERE id=?', uid)) throw new HttpError(404, 'Member not found.');
    if (!PLANS[c.body.plan]) throw bad('Choose a plan.'); if (!Number.isInteger(days) || days < 1 || days > 3650) throw bad('Days must be between 1 and 3650.');
    const reason = confirmed(c), now = new Date(), end = new Date(now.getTime() + days * 864e5), ref = 'ADM' + rid(3);
    run(`INSERT INTO subscriptions(user_id,plan,started_at,expires_at,status,pay,source) VALUES(?,?,?,?,'active',?,'admin')
         ON CONFLICT(user_id) DO UPDATE SET plan=excluded.plan,started_at=excluded.started_at,expires_at=excluded.expires_at,status='active',pay=excluded.pay,source='admin'`,
      uid, c.body.plan, now.toISOString(), end.toISOString(), JSON.stringify({ a: 'Complimentary', m: 'Admin override', d: fmtDate(now), ref }));
    run("INSERT INTO subscription_events(user_id,type,plan,at,starts_at,expires_at,actor_id,note) VALUES(?,'admin_override',?,?,?,?,?,?)", uid, c.body.plan, now.toISOString(), now.toISOString(), end.toISOString(), c.me.id, reason);
    audit(c, 'subscription.override', 'user', uid, { plan: c.body.plan, days, reason }); return { ok: true };
  });
  A('POST', '/payments/:id/refund', 'admin', async (c) => {
    const p = q('SELECT * FROM payments WHERE id=?', +c.params.id); if (!p || p.status !== 'paid') throw bad('Only paid payments can be refunded.');
    const left = p.amount - q("SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE payment_id=? AND status<>'failed'", p.id).s; if (left <= 0) throw bad('This payment is already fully refunded.');
    const paise = c.body.amount == null ? left : Math.round(Number(c.body.amount) * 100); if (!(paise > 0) || paise > left) throw bad(`Enter an amount up to ${inr(left)}.`);
    const reason = confirmed(c), rf = await refundPayment(p.provider_payment_id, paise, reason); // the provider decides; we only record what it confirms
    run('INSERT INTO refunds(payment_id,provider_refund_id,amount,reason,status,actor_id) VALUES(?,?,?,?,?,?)', p.id, rf.id, paise, reason, rf.status, c.me.id);
    if (c.body.revoke === true && paise === left) {
      if (p.kind === 'subscription') { const s = activeSub(p.user_id); if (s) { if (s.auto_renew && s.provider_subscription_id) await cancelSubscription(s.provider_subscription_id, false); run("UPDATE subscriptions SET status='cancelled',cancelled_at=?,expires_at=?,auto_renew=0 WHERE user_id=?", new Date().toISOString(), new Date().toISOString(), p.user_id); run("INSERT INTO subscription_events(user_id,type,plan,at,actor_id,note) VALUES(?,'admin_cancel',?,?,?,'Refunded in full')", p.user_id, s.plan, new Date().toISOString(), c.me.id); } }
      else for (const bk of all("SELECT id FROM bookings WHERE payment_id=? AND status IN ('pending','confirmed')", p.id)) { run("UPDATE bookings SET status='cancelled',cancelled_at=?,cancel_reason='Refunded',cal_op=CASE WHEN calendar_event_id IS NOT NULL THEN 'delete' ELSE NULL END,meeting_next_at=? WHERE id=?", new Date().toISOString(), new Date().toISOString(), bk.id); coaching.mailBooking('cancelled', bk.id, 'cancelled:' + bk.id, { by: 'staff', reason: 'Refunded', refund: left }); }
    }
    audit(c, 'payment.refund', 'payment', p.id, { amount: paise, reason, providerStatus: rf.status, revoked: c.body.revoke === true }); return { ok: true, status: rf.status };
  });

  // ---------- coaching
  const tagsOf = (r) => ({ ...r, tags: JSON.parse(r.tags) });
  A('GET', '/trainers', 'staff', (c) => ({ rows: all('SELECT c.*,u.name account_name,(SELECT COUNT(*) FROM users m WHERE m.trainer_id=c.id) clients,(SELECT COUNT(*) FROM bookings b WHERE b.coach_id=c.id AND b.status IN (\'pending\',\'confirmed\') AND b.d>=?) upcoming FROM coaches c LEFT JOIN users u ON u.id=c.user_id WHERE (?=1 OR c.id=?) ORDER BY c.name', today(), c.me.role === 'admin' ? 1 : 0, c.coach)
    .map((r) => ({ ...tagsOf(r), availability: all('SELECT weekday,slot FROM coach_availability WHERE coach_id=? ORDER BY weekday,slot', r.id) })) }));
  function trainerFields(b, part = false) {
    const o = {}, set = (k, v) => { if (!part || b[k] !== undefined) o[k] = v; };
    const name = clean(b.name, 60), sp = clean(b.speciality, 100), price = Number(b.price), tags = (Array.isArray(b.tags) ? b.tags : String(b.tags || '').split(',')).map((t) => clean(t, 40)).filter(Boolean);
    if (!part || b.name !== undefined) { if (name.length < 2) throw bad('Enter the trainer name.'); set('name', name); }
    if (!part || b.speciality !== undefined) { if (sp.length < 2) throw bad('Enter the specialty.'); set('speciality', sp); }
    if (!part || b.price !== undefined) { if (!Number.isInteger(price) || price < 100 || price > 100000) throw bad('Session price must be a whole number of rupees between 100 and 100,000.'); set('price', price); }
    if (!part || b.tags !== undefined) { if (tags.length > 6) throw bad('Use at most 6 specialty tags.'); set('tags', JSON.stringify(tags)); }
    if (b.tz !== undefined) { if (!validTz(b.tz)) throw bad('Unknown time zone. Use a name such as Asia/Kolkata.'); set('tz', b.tz); } set('bio', clean(b.bio, 600)); set('qualifications', clean(b.qualifications, 400)); if (b.active !== undefined) o.active = b.active ? 1 : 0; return o;
  }
  function linkAccount(c, coachId, userId) {
    if (userId == null || userId === '') { run('UPDATE coaches SET user_id=NULL WHERE id=?', coachId); return; }
    const u = q('SELECT * FROM users WHERE id=?', +userId); if (!u) throw bad('That account does not exist.'); if (u.role === 'admin') throw bad('Administrators cannot be linked as trainers.');
    if (q('SELECT 1 FROM coaches WHERE user_id=? AND id<>?', u.id, coachId)) throw bad('That account is already linked to another trainer.');
    run('UPDATE coaches SET user_id=? WHERE id=?', u.id, coachId);
    if (u.role !== 'trainer') { run("UPDATE users SET role='trainer',token_version=token_version+1 WHERE id=?", u.id); audit(c, 'user.role_change', 'user', u.id, { from: u.role, to: 'trainer', reason: 'Linked to trainer profile ' + coachId }); }
    grantTrainerYear(c, u.id);
  }
  A('POST', '/trainers', 'admin', (c) => {
    const f = trainerFields(c.body), id = 't' + rid(3).toLowerCase(); db.exec('BEGIN');
    try { run('INSERT INTO coaches(id,name,speciality,price,tags,bio,qualifications,active) VALUES(?,?,?,?,?,?,?,?)', id, f.name, f.speciality, f.price, f.tags, f.bio, f.qualifications, f.active ?? 1); if (c.body.userId) linkAccount(c, id, c.body.userId); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    audit(c, 'trainer.create', 'trainer', id, { name: f.name }); return { id };
  });
  A('PATCH', '/trainers/:id', 'staff', (c) => {
    const t = q('SELECT * FROM coaches WHERE id=?', c.params.id); if (!t || (c.me.role === 'trainer' && t.id !== c.coach)) throw new HttpError(404, 'Trainer not found.');
    const body = c.me.role === 'trainer' ? { bio: c.body.bio, qualifications: c.body.qualifications } : c.body, f = trainerFields(body, true); // trainers can only edit their own bio and qualifications
    const keys = Object.keys(f); if (keys.length) run(`UPDATE coaches SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`, ...keys.map((k) => f[k]), t.id);
    if (c.me.role === 'admin' && c.body.userId !== undefined) linkAccount(c, t.id, c.body.userId);
    audit(c, 'trainer.update', 'trainer', t.id, { fields: keys }); return { ok: true };
  });
  A('PUT', '/trainers/:id/availability', 'staff', (c) => {
    const t = q('SELECT * FROM coaches WHERE id=?', c.params.id); if (!t || (c.me.role === 'trainer' && t.id !== c.coach)) throw new HttpError(404, 'Trainer not found.');
    const slots = c.body.slots; if (!Array.isArray(slots) || slots.length > 70) throw bad('Send a list of weekday and time slots.');
    for (const s of slots) if (!Number.isInteger(s.weekday) || s.weekday < 0 || s.weekday > 6 || !TIMES.includes(s.slot)) throw bad('Each slot needs a weekday (0 to 6) and one of the standard times.');
    db.exec('BEGIN'); try { run('DELETE FROM coach_availability WHERE coach_id=?', t.id); for (const s of slots) run('INSERT OR IGNORE INTO coach_availability(coach_id,weekday,slot) VALUES(?,?,?)', t.id, s.weekday, s.slot); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    audit(c, 'trainer.availability', 'trainer', t.id, { slots: slots.length }); return { ok: true };
  });
  function bookingsFilter(c) {
    const w = [], p = [], { from, to } = range(c, [-7, 30]), st = P(c, 'status'), co = P(c, 'coach');
    w.push('b.d BETWEEN ? AND ?'); p.push(from, to);
    if (st) { if (!['pending', 'confirmed', 'completed', 'no_show', 'cancelled', 'upcoming', 'rescheduled'].includes(st)) throw bad('Unknown booking status.'); if (st === 'upcoming') { w.push("b.status IN ('pending','confirmed') AND b.d>=?"); p.push(today()); } else if (st === 'rescheduled') w.push('b.rescheduled_count>0'); else { w.push('b.status=?'); p.push(st); } }
    if (c.me.role === 'trainer') { w.push("b.coach_id=? AND NOT (b.status='pending' AND b.hold_expires_at IS NOT NULL AND b.hold_expires_at<=?)"); p.push(c.coach || '', new Date().toISOString()); } else if (co) { w.push('b.coach_id=?'); p.push(co); }
    return { from: `FROM bookings b JOIN coaches co ON co.id=b.coach_id JOIN users u ON u.id=b.user_id WHERE ${w.join(' AND ')}`, p };
  }
  const BK_SEL = 'b.id,b.d,b.t,b.status,b.g focus,b.paid,b.ref,b.rescheduled_count,b.meeting_url,b.meeting_status,b.meeting_error,b.cal_op,b.cancel_reason,b.coach_id,co.name coach,co.tz coach_tz,b.user_id,u.name member,b.start_at,b.end_at,b.duration_min,b.service_id';
  A('GET', '/bookings', 'staff', (c) => {
    const f = bookingsFilter(c), { page, size, off } = pg(c);
    return { rows: all(`SELECT ${BK_SEL} ${f.from} ORDER BY b.d,b.t LIMIT ? OFFSET ?`, ...f.p, size, off), total: q(`SELECT COUNT(*) n ${f.from}`, ...f.p).n, page, pageSize: size };
  });
  A('POST', '/bookings', 'admin', (c) => { // complimentary session created by staff
    const b = c.body, u = q("SELECT id FROM users WHERE id=? AND status='active'", +b.userId), co = q('SELECT * FROM coaches WHERE id=? AND active=1', String(b.coach));
    if (!u) throw bad('Choose an active member.'); if (!co) throw bad('Choose an active trainer.'); if (!FOCUS.includes(b.focus)) throw bad('Choose a focus.');
    const status = b.status === 'pending' ? 'pending' : 'confirmed', v = coaching.validate({ coach: co, start: coaching.instant(co, b.date, b.time), durationMin: 45, userId: u.id, staff: true }), ref = 'ADM' + rid(3), now = new Date().toISOString();
    const id = Number(run("INSERT INTO bookings(user_id,coach_id,d,t,g,paid,ref,status,start_at,end_at,duration_min,booked_at) VALUES(?,?,?,?,?,'Complimentary (admin)',?,?,?,?,45,?)", u.id, co.id, v.d, v.t, b.focus, ref, status, v.start, v.end, now).lastInsertRowid);
    if (status === 'confirmed') coaching.afterConfirmed(id);
    audit(c, 'booking.create', 'booking', id, { user: u.id, coach: co.id, date: b.date, time: b.time, status }); jobs.kick(); return { id };
  });
  function bookingFor(c) {
    const b = q('SELECT * FROM bookings WHERE id=?', +c.params.id); if (!b || (c.me.role === 'trainer' && b.coach_id !== c.coach)) throw new HttpError(404, 'Session not found.'); return b;
  }
  const NEXT = { pending: ['confirmed', 'cancelled'], confirmed: ['completed', 'no_show', 'cancelled'] };
  A('POST', '/bookings/:id/status', 'staff', async (c) => {
    const b = bookingFor(c), to = c.body.status; if (!(NEXT[b.status] || []).includes(to)) throw bad(`A ${b.status} session cannot be marked ${to}.`);
    if (['completed', 'no_show'].includes(to) && b.d > shift(today(), 1)) throw bad('A session in the future cannot be marked completed or no-show yet.');
    const reason = clean(c.body.reason, 200); if (to === 'cancelled' && reason.length < 3) throw bad('Give a reason for the cancellation.');
    const now = new Date().toISOString();
    if (to === 'cancelled') await coaching.cancel(b.id, { by: 'staff', reason }); // staff cancellations are always refunded in full
    else if (to === 'confirmed') { run("UPDATE bookings SET status='confirmed',booked_at=? WHERE id=?", now, b.id); coaching.afterConfirmed(b.id); }
    else run('UPDATE bookings SET status=?,completed_at=? WHERE id=?', to, now, b.id);
    audit(c, 'booking.' + to, 'booking', b.id, { from: b.status, reason }); jobs.kick(); return { ok: true };
  });
  A('PATCH', '/bookings/:id', 'staff', (c) => {
    const b = bookingFor(c), x = c.body, changed = []; if (!['pending', 'confirmed'].includes(b.status)) throw bad('Only pending or confirmed sessions can be changed.');
    if (x.date !== undefined || x.time !== undefined) { const d = x.date ?? b.d, t = x.time ?? b.t; if (d !== b.d || t !== b.t) { checkSlot(b.coach_id, d, t, b.id); coaching.reschedule(b.id, { date: d, time: t }, { by: 'staff' }); changed.push('time'); } }
    if (x.meetingUrl !== undefined) { if (!httpsUrl(x.meetingUrl)) throw bad('Paste a full https:// meeting link.'); coaching.setManualLink(b.id, x.meetingUrl); changed.push('link'); }
    if (x.regenerateMeeting === true) { coaching.retryMeeting(b.id); changed.push('retry'); }
    if (!changed.length) throw bad('Nothing to change.');
    audit(c, 'booking.update', 'booking', b.id, { date: x.date, time: x.time, meeting: x.meetingUrl ? 'link set' : x.regenerateMeeting ? 'retry requested' : undefined }); jobs.kick(); return { ok: true };
  });
  A('POST', '/bookings/:id/meeting/retry', 'staff', (c) => { const b = bookingFor(c); if (b.status !== 'confirmed') throw bad('Only confirmed sessions have a meeting.'); coaching.retryMeeting(b.id); audit(c, 'booking.meeting_retry', 'booking', b.id); jobs.kick(); return { ok: true }; });

  // ---------- Google Calendar and Meet connection (administrators only)
  A('GET', '/google/status', 'admin', () => ({ ...google.status(), meetingProvider: cfg.meetingProvider, pendingMeetings: q("SELECT COUNT(*) n FROM bookings WHERE status='confirmed' AND meeting_status='pending' AND start_at>?", new Date().toISOString()).n, failedMeetings: q("SELECT COUNT(*) n FROM bookings WHERE status='confirmed' AND meeting_status='failed' AND start_at>?", new Date().toISOString()).n }));
  A('POST', '/google/connect', 'admin', (c) => { audit(c, 'google.connect_start', 'integration', 'google'); return { url: google.authUrl(c.me.id) }; });
  A('POST', '/google/disconnect', 'admin', async (c) => { confirmed(c, false); await google.disconnect(); audit(c, 'google.disconnect', 'integration', 'google'); return { ok: true }; });
  A('PUT', '/google/calendar', 'admin', async (c) => { const id = clean(c.body.calendarId, 200); if (!id || /\s/.test(id)) throw bad('Enter a calendar id, such as primary or name@group.calendar.google.com.'); await google.setCalendar(id); audit(c, 'google.calendar_set', 'integration', 'google', { calendarId: id }); return google.status(); });
  A('POST', '/google/check', 'admin', async (c) => { // creates a throw-away event with a Meet request, reads it back, then deletes it
    if (!google.connected()) throw bad('Google is not connected.'); const { newEventId, newRequestId } = await import('./google.js'), id = newEventId(), start = new Date(Date.now() + 7 * 864e5).toISOString(), end = new Date(Date.now() + 7 * 864e5 + 15 * 60000).toISOString();
    let res = { state: 'pending' }; try { res = await google.ensureMeet({ eventId: id, requestId: newRequestId(), start, end, duration: 15, focus: 'Connection test', ref: 'TEST' }, { member: { name: 'Repwise test', email: null }, coach: { name: 'Repwise', email: null } }); for (let i = 0; i < 5 && res.state === 'pending'; i++) { await new Promise((r) => setTimeout(r, 1500)); res = await google.pollMeet(id); } }
    finally { await google.remove(id).catch(() => {}); } audit(c, 'google.check', 'integration', 'google', { result: res.state }); return { ok: res.state === 'created', state: res.state, meetLinkCreated: res.state === 'created' };
  });

  // ---------- billing plans and coaching services (administrators only)
  const planOut = (r) => ({ id: r.id, name: r.name, tier: r.tier, months: r.months, price: r.price_paise / 100, coachingDiscountPct: r.coaching_discount_pct, providerPlanId: r.provider_plan_id, active: !!r.active, sort: r.sort, autoRenew: !!r.provider_plan_id });
  function planFields(b, part = false) {
    const o = {}, has = (k) => !part || b[k] !== undefined;
    if (has('name')) { const n = clean(b.name, 60); if (n.length < 2) throw bad('Enter a plan name.'); o.name = n; }
    if (has('price')) { const pr = Number(b.price), paise = Math.round(pr * 100); if (!(pr >= 1) || pr > 1000000) throw bad('Enter a price in rupees between 1 and 1,000,000.'); o.price_paise = paise; }
    if (has('coachingDiscountPct')) { const d = Number(b.coachingDiscountPct ?? 10); if (!Number.isInteger(d) || d < 0 || d > 100) throw bad('The coaching discount must be a whole number between 0 and 100.'); o.coaching_discount_pct = d; }
    if (b.providerPlanId !== undefined) { const v = clean(b.providerPlanId, 60); if (v && !/^plan_\w+$/.test(v)) throw bad('A Razorpay plan id looks like plan_ABC123.'); o.provider_plan_id = v || null; }
    if (b.active !== undefined) o.active = b.active ? 1 : 0; if (b.sort !== undefined) o.sort = Math.max(0, Math.min(99, parseInt(b.sort) || 0)); return o;
  }
  A('GET', '/billing-plans', 'admin', () => ({ rows: all('SELECT * FROM billing_plans ORDER BY sort,id').map(planOut), note: 'To offer automatic renewal, create the plan in the Razorpay dashboard with the same price and period, then paste its plan id here.' }));
  A('POST', '/billing-plans', 'admin', (c) => {
    const f = planFields(c.body), tier = c.body.tier, months = Number(c.body.months), id = slugify(clean(c.body.id || f.name, 40));
    if (!['pro', 'coaching'].includes(tier)) throw bad('Choose the Pro or Coaching tier.'); if (![1, 3, 6, 12, 24].includes(months)) throw bad('Choose a billing period of 1, 3, 6, 12 or 24 months.'); if (!id || id === 'free') throw bad('Enter a plan id.');
    if (q('SELECT 1 FROM billing_plans WHERE id=?', id)) throw new HttpError(409, 'A plan with this id already exists.');
    run('INSERT INTO billing_plans(id,name,tier,months,price_paise,coaching_discount_pct,provider_plan_id,active,sort) VALUES(?,?,?,?,?,?,?,?,?)', id, f.name, tier, months, f.price_paise, f.coaching_discount_pct ?? 10, f.provider_plan_id || null, f.active ?? 1, f.sort ?? 50);
    run('INSERT OR IGNORE INTO plan_content(plan_id,title,description,features) VALUES(?,?,?,?)', id, f.name, clean(c.body.description, 300) || f.name, JSON.stringify(Array.isArray(c.body.features) && c.body.features.length ? c.body.features.map((x) => clean(x, 90)).filter(Boolean).slice(0, 8) : ['Everything in Free']));
    audit(c, 'billing_plan.create', 'plan', id, { tier, months, price: c.body.price }); return { id };
  });
  A('PATCH', '/billing-plans/:id', 'admin', (c) => { // prices change for future purchases only; existing members keep what they paid for
    if (!PLANS[c.params.id]) throw new HttpError(404, 'Plan not found.'); const f = planFields(c.body, true), k = Object.keys(f); if (!k.length) throw bad('Nothing to change.');
    run(`UPDATE billing_plans SET ${k.map((x) => x + '=?').join(',')} WHERE id=?`, ...k.map((x) => f[x]), c.params.id); audit(c, 'billing_plan.update', 'plan', c.params.id, f); return { ok: true };
  });
  A('GET', '/services', 'admin', () => ({ rows: all('SELECT * FROM services ORDER BY sort,id') }));
  A('PUT', '/services/:id', 'admin', (c) => {
    const id = slugify(clean(c.params.id, 40)), name = clean(c.body.name, 60), dur = Number(c.body.durationMin), pct = Number(c.body.pricePct ?? 100);
    if (!id || name.length < 2) throw bad('Enter a service name.'); if (![15, 20, 30, 45, 60, 75, 90, 120].includes(dur)) throw bad('Choose a duration of 15, 20, 30, 45, 60, 75, 90 or 120 minutes.'); if (!Number.isInteger(pct) || pct < 1 || pct > 500) throw bad('The price percentage must be a whole number from 1 to 500 (100 = the coach\u2019s standard price).');
    run('INSERT INTO services(id,name,duration_min,price_pct,active,sort) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,duration_min=excluded.duration_min,price_pct=excluded.price_pct,active=excluded.active', id, name, dur, pct, c.body.active === false ? 0 : 1, 10);
    audit(c, 'service.save', 'service', id, { dur, pct }); return { ok: true };
  });

  // ---------- content: exercises
  // One link field for every exercise: a YouTube link (embedded) or a direct https video file. Anything else is refused so the site never embeds an unknown page.
  const parseVideo = (raw) => { const s = String(raw ?? '').trim(); if (!s) return null; const y = ytId(s); if (y) return { y, url: null }; if (/^https:\/\/[^\s<>"']{4,400}\.(mp4|webm|ogv)(\?[^\s<>"']*)?$/i.test(s)) return { y: null, url: s }; return false; };
  function exFields(b, id = 0) {
    const e = { name: clean(b.name, 80), muscle: b.muscle, equipment: b.equipment, level: b.level, how: clean(b.how, 400), trains: clean(b.trains, 120) };
    if (e.name.length < 2) throw bad('Enter the exercise name.'); if (!MUSCLES.includes(e.muscle)) throw bad('Choose a muscle group.'); if (!EQUIP.includes(e.equipment)) throw bad('Choose the equipment.'); if (!LEVELS.includes(e.level)) throw bad('Choose a level.');
    if (e.how.length < 10) throw bad('Describe how to do it (at least 10 characters).'); if (e.trains.length < 2) throw bad('Say what it trains.');
    const v = parseVideo(b.youtube); if (v === false) throw bad('Paste a YouTube link or a direct https link to an .mp4 or .webm video.'); e.y = v ? v.y : null; e.vurl = v ? v.url : null;
    if (b.categories !== undefined) { if (!Array.isArray(b.categories) || b.categories.some((c) => !CATEGORIES.includes(c))) throw bad('Choose categories from the list.'); e.cats = CATEGORIES.filter((c) => b.categories.includes(c)); }
    if (q('SELECT 1 FROM exercises WHERE name=? AND id<>?', e.name, id)) throw new HttpError(409, 'An exercise with this name already exists.'); return e;
  }
  // ---------- events (admin only): create, edit, cancel, see who registered
  function eventFields(b, id) {
    const e = { title: clean(b.title, 100), kind: clean(b.kind, 20), summary: clean(b.summary, 240), body: String(b.body ?? '').replace(/\u0000/g, '').trim().slice(0, 6000), mode: b.mode === 'in_person' ? 'in_person' : 'online',
      location: clean(b.location, 120), host: clean(b.host, 60) || 'Repwise team', accent: EVENT_ACCENTS.includes(b.accent) ? b.accent : 'amber', image: /^(\/[\w\-./]{1,150}|https:\/\/[^\s<>"']{1,300})$/.test(String(b.image || '').trim()) ? String(b.image).trim() : '', status: ['draft', 'published', 'cancelled'].includes(b.status) ? b.status : 'published' };
    if (e.title.length < 3) throw bad('Enter the event title.'); if (!EVENT_KINDS.includes(e.kind)) throw bad('Choose the type of event.'); if (e.summary.length < 10) throw bad('Write a short summary (at least 10 characters).');
    const t = new Date(b.startsAt); if (!b.startsAt || Number.isNaN(t.getTime())) throw bad('Choose the start date and time.'); e.starts_at = t.toISOString();
    e.duration_min = Math.round(Number(b.durationMin)); if (!(e.duration_min >= 5 && e.duration_min <= 1440)) throw bad('Duration must be between 5 and 1440 minutes.');
    e.capacity = Math.round(Number(b.capacity || 0)); if (!(e.capacity >= 0 && e.capacity <= 100000)) throw bad('Capacity must be 0 (no limit) or more.');
    e.price_inr = Math.round(Number(b.priceInr || 0)); if (!(e.price_inr >= 0 && e.price_inr <= 1000000)) throw bad('Enter a valid price.');
    e.slug = slugOf(clean(b.slug, 80) || e.title); if (!e.slug) throw bad('Enter a title that has letters or numbers.');
    if (q('SELECT 1 FROM events WHERE slug=? AND id<>?', e.slug, id || 0)) throw new HttpError(409, 'Another event already uses that address (slug).'); return e;
  }
  A('GET', '/events', 'admin', (c) => {
    const { page, size, off } = pg(c), t = P(c, 'q').replace(/[%_]/g, ''), st = P(c, 'status'), w = [], p = [];
    if (t) { w.push('e.title LIKE ?'); p.push(`%${t}%`); } if (st) { w.push('e.status=?'); p.push(st); } const W = w.length ? ' WHERE ' + w.join(' AND ') : '';
    return { rows: all(`SELECT e.*, (SELECT COUNT(*) FROM event_registrations r WHERE r.event_id=e.id) registered FROM events e${W} ORDER BY e.starts_at DESC LIMIT ? OFFSET ?`, ...p, size, off), total: q(`SELECT COUNT(*) n FROM events e${W}`, ...p).n, page, pageSize: size };
  });
  A('POST', '/events', 'admin', (c) => { const e = eventFields(c.body); const id = Number(run('INSERT INTO events(slug,title,kind,summary,body,starts_at,duration_min,mode,location,host,capacity,price_inr,accent,status,image) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', e.slug, e.title, e.kind, e.summary, e.body, e.starts_at, e.duration_min, e.mode, e.location, e.host, e.capacity, e.price_inr, e.accent, e.status, e.image).lastInsertRowid); audit(c, 'event.create', 'event', id, { title: e.title }); return { id }; });
  A('PATCH', '/events/:id', 'admin', (c) => { const id = +c.params.id; if (!q('SELECT 1 FROM events WHERE id=?', id)) throw new HttpError(404, 'Event not found.'); const e = eventFields(c.body, id);
    run('UPDATE events SET slug=?,title=?,kind=?,summary=?,body=?,starts_at=?,duration_min=?,mode=?,location=?,host=?,capacity=?,price_inr=?,accent=?,status=?,image=? WHERE id=?', e.slug, e.title, e.kind, e.summary, e.body, e.starts_at, e.duration_min, e.mode, e.location, e.host, e.capacity, e.price_inr, e.accent, e.status, e.image, id); audit(c, 'event.update', 'event', id, { title: e.title, status: e.status }); return { ok: true }; });
  A('DELETE', '/events/:id', 'admin', (c) => { const id = +c.params.id, e = q('SELECT title FROM events WHERE id=?', id); if (!e) throw new HttpError(404, 'Event not found.'); confirmed(c, false); run('DELETE FROM events WHERE id=?', id); audit(c, 'event.delete', 'event', id, { title: e.title }); return { ok: true }; });
  A('GET', '/events/:id/registrations', 'admin', (c) => { const id = +c.params.id; if (!q('SELECT 1 FROM events WHERE id=?', id)) throw new HttpError(404, 'Event not found.'); return { rows: all('SELECT id,name,email,phone,note,created_at,user_id FROM event_registrations WHERE event_id=? ORDER BY id', id) }; });

  A('GET', '/exercises', 'admin', (c) => {
    const w = [], p = [], t = P(c, 'q').replace(/[%_]/g, ''), m = P(c, 'muscle'), { page, size, off } = pg(c); if (t) { w.push('name LIKE ?'); p.push(`%${t}%`); } if (m) { w.push('muscle=?'); p.push(m); }
    const W = w.length ? ' WHERE ' + w.join(' AND ') : '';
    return { rows: all(`SELECT id,name,muscle,equipment,level,how,trains,youtube_id,video_url,demo,categories FROM exercises${W} ORDER BY id LIMIT ? OFFSET ?`, ...p, size, off).map((r) => ({ ...r, categories: JSON.parse(r.categories), youtube: r.youtube_id ? 'https://youtu.be/' + r.youtube_id : r.video_url || '' })), total: q(`SELECT COUNT(*) n FROM exercises${W}`, ...p).n, page, pageSize: size };
  });
  A('POST', '/exercises', 'admin', (c) => { const e = exFields(c.body); const id = Number(run('INSERT INTO exercises(name,muscle,equipment,level,how,trains,demo,youtube_id,video_url,updated_at,categories) VALUES(?,?,?,?,?,?,?,?,?,?,?)', e.name, e.muscle, e.equipment, e.level, e.how, e.trains, slugify(e.name) + '.mp4', e.y, e.vurl, new Date().toISOString(), JSON.stringify(e.cats || deriveCategories(e))).lastInsertRowid); audit(c, 'exercise.create', 'exercise', id, { name: e.name }); return { id }; });
  A('PATCH', '/exercises/:id', 'admin', (c) => { const id = +c.params.id; if (!q('SELECT 1 FROM exercises WHERE id=?', id)) throw new HttpError(404, 'Exercise not found.'); const e = exFields(c.body, id); const was = q('SELECT muscle,equipment,level,name,categories FROM exercises WHERE id=?', id), changed = ['muscle', 'equipment', 'level', 'name'].some((k) => was[k] !== e[k]); run('UPDATE exercises SET name=?,muscle=?,equipment=?,level=?,how=?,trains=?,youtube_id=?,video_url=?,updated_at=?,categories=? WHERE id=?', e.name, e.muscle, e.equipment, e.level, e.how, e.trains, e.y, e.vurl, new Date().toISOString(), e.cats ? JSON.stringify(e.cats) : changed ? JSON.stringify(deriveCategories(e)) : was.categories, id); audit(c, 'exercise.update', 'exercise', id, { name: e.name }); return { ok: true }; });
  // Bulk: paste one "Exercise name, link" per line. Names match the library exactly (ignoring case); nothing is changed unless the link is valid.
  A('POST', '/exercises/video-links', 'admin', (c) => {
    const rows = Array.isArray(c.body.rows) ? c.body.rows.slice(0, 1000) : []; if (!rows.length) throw bad('Paste at least one line.');
    const out = { updated: 0, unchanged: 0, notFound: [], invalid: [] }, up = db.prepare('UPDATE exercises SET youtube_id=?,video_url=?,updated_at=? WHERE id=?'), now = new Date().toISOString(); db.exec('BEGIN');
    try { for (const r of rows) { const name = clean(r.name, 80), ex = name && q('SELECT id,youtube_id,video_url FROM exercises WHERE lower(name)=lower(?)', name); if (!ex) { out.notFound.push(name || '(blank)'); continue; }
      const v = parseVideo(r.link); if (!v) { out.invalid.push(name); continue; } if (v.y === ex.youtube_id && v.url === ex.video_url) { out.unchanged++; continue; } up.run(v.y, v.url, now, ex.id); out.updated++; } db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    audit(c, 'exercise.video_links', 'exercise', 'bulk', { updated: out.updated }); return out;
  });
  A('DELETE', '/exercises/:id', 'admin', (c) => { const id = +c.params.id, e = q('SELECT name FROM exercises WHERE id=?', id); if (!e) throw new HttpError(404, 'Exercise not found.'); confirmed(c, false); run('DELETE FROM exercises WHERE id=?', id); audit(c, 'exercise.delete', 'exercise', id, { name: e.name }); return { ok: true }; });

  // ---------- content: training programs and foods
  const PROGRAM_ACCENTS = ['amber', 'violet', 'teal', 'sky', 'rose', 'green'];
  function programFields(b, id = 0) {
    const e = { title: clean(b.title, 100), level: clean(b.level, 30) || 'All levels', goal: clean(b.goal, 40) || 'General fitness', summary: clean(b.summary, 240), body: String(b.body ?? '').replace(/\u0000/g, '').trim().slice(0, 6000),
      accent: PROGRAM_ACCENTS.includes(b.accent) ? b.accent : 'amber', image: /^(\/[\w\-./]{1,150}|https:\/\/[^\s<>"']{1,300})$/.test(String(b.image || '').trim()) ? String(b.image).trim() : '', coach_id: b.coachId ? String(b.coachId) : null, active: b.active === false ? 0 : 1 };
    if (e.title.length < 3) throw bad('Enter the program title.'); if (e.summary.length < 10) throw bad('Write a short summary (at least 10 characters).');
    e.weeks = Math.round(Number(b.weeks)); if (!(e.weeks >= 1 && e.weeks <= 52)) throw bad('Weeks must be between 1 and 52.');
    e.spw = Math.round(Number(b.sessionsPerWeek)); if (!(e.spw >= 1 && e.spw <= 14)) throw bad('Sessions per week must be between 1 and 14.');
    e.price = Math.round(Number(b.priceInr)); if (!(e.price >= 0 && e.price <= 1000000)) throw bad('Enter a valid price.');
    if (e.coach_id && !q('SELECT 1 FROM coaches WHERE id=?', e.coach_id)) throw bad('Choose a trainer from the list.');
    e.slug = slugOf(clean(b.slug, 80) || e.title); if (!e.slug) throw bad('Enter a title that has letters or numbers.');
    if (q('SELECT 1 FROM programs WHERE slug=? AND id<>?', e.slug, id)) throw new HttpError(409, 'Another program already uses that address (slug).'); return e;
  }
  A('GET', '/programs', 'admin', (c) => {
    const { page, size, off } = pg(c), t = P(c, 'q').replace(/[%_]/g, ''), w = [], p = []; if (t) { w.push('p.title LIKE ?'); p.push(`%${t}%`); } const W = w.length ? ' WHERE ' + w.join(' AND ') : '';
    return { rows: all(`SELECT p.*, co.name coach_name, (SELECT COUNT(*) FROM program_enrollments e WHERE e.program_id=p.id AND e.status<>'cancelled') enrolled FROM programs p LEFT JOIN coaches co ON co.id=p.coach_id${W} ORDER BY p.sort,p.id LIMIT ? OFFSET ?`, ...p, size, off), total: q(`SELECT COUNT(*) n FROM programs p${W}`, ...p).n, page, pageSize: size };
  });
  A('POST', '/programs', 'admin', (c) => { const e = programFields(c.body); const id = Number(run('INSERT INTO programs(slug,title,level,goal,weeks,sessions_per_week,price_inr,accent,coach_id,summary,body,image,active,sort) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', e.slug, e.title, e.level, e.goal, e.weeks, e.spw, e.price, e.accent, e.coach_id, e.summary, e.body, e.image, e.active, 100).lastInsertRowid); audit(c, 'program.create', 'program', id, { title: e.title }); return { id }; });
  A('PATCH', '/programs/:id', 'admin', (c) => { const id = +c.params.id; if (!q('SELECT 1 FROM programs WHERE id=?', id)) throw new HttpError(404, 'Program not found.'); const e = programFields(c.body, id);
    run('UPDATE programs SET slug=?,title=?,level=?,goal=?,weeks=?,sessions_per_week=?,price_inr=?,accent=?,coach_id=?,summary=?,body=?,image=?,active=? WHERE id=?', e.slug, e.title, e.level, e.goal, e.weeks, e.spw, e.price, e.accent, e.coach_id, e.summary, e.body, e.image, e.active, id); audit(c, 'program.update', 'program', id, { title: e.title, price: e.price, active: e.active }); return { ok: true }; });
  A('GET', '/programs/:id/enrolments', 'admin', (c) => ({ rows: all("SELECT e.id,e.status,e.starts_on,e.amount_paise,e.created_at,u.name,u.email FROM program_enrollments e JOIN users u ON u.id=e.user_id WHERE e.program_id=? ORDER BY e.id DESC LIMIT 500", +c.params.id) }));
  A('GET', '/foods', 'admin', (c) => {
    const { page, size, off } = pg(c, 25), t = norm(P(c, 'q')), src = P(c, 'verification'), cat = norm(P(c, 'category')), w = ['owner_id IS NULL'], p = [];
    if (cat) { w.push('lower(category) LIKE ?'); p.push(`%${cat.replace(/ and /g, ' & ')}%`); }
    for (const k of t.split(' ').filter(Boolean).slice(0, 5)) { w.push('(name_norm LIKE ? OR aliases LIKE ?)'); p.push(`%${k}%`, `%${k}%`); } if (['verified', 'estimated', 'incomplete'].includes(src)) { w.push('verification=?'); p.push(src); } const W = ' WHERE ' + w.join(' AND ');
    return { rows: all(`SELECT id,name,category,kcal,protein,carbs,fat,verification,source FROM food_items${W} ORDER BY name_norm LIMIT ? OFFSET ?`, ...p, size, off), total: q(`SELECT COUNT(*) n FROM food_items${W}`, ...p).n, page, pageSize: size,
      summary: { total: q('SELECT COUNT(*) n FROM food_items WHERE owner_id IS NULL').n, categories: all('SELECT category, COUNT(*) n FROM food_items WHERE owner_id IS NULL GROUP BY category ORDER BY n DESC'), bySource: all('SELECT COALESCE(NULLIF(source,\'\'),\'unknown\') source, verification, COUNT(*) n FROM food_items WHERE owner_id IS NULL GROUP BY 1,2 ORDER BY n DESC LIMIT 12') } };
  });
  A('DELETE', '/foods/:id', 'admin', (c) => { const id = +c.params.id, f = q('SELECT name FROM food_items WHERE id=? AND owner_id IS NULL', id); if (!f) throw new HttpError(404, 'Food not found.'); confirmed(c, false); run('DELETE FROM food_items WHERE id=?', id); audit(c, 'food.delete', 'food', id, { name: f.name }); return { ok: true }; });

  // ---------- content: articles
  function articleProblems(a, id = 0, publishing = false) {
    const e = []; if (a.title.length < 3) e.push('Title needs at least 3 characters.'); if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.slug) || a.slug.length > 80) e.push('Slug may contain only lowercase letters, numbers and single dashes (80 characters at most).');
    else if (q('SELECT 1 FROM articles WHERE slug=? AND id<>?', a.slug, id)) e.push('Another article already uses this slug.');
    if (a.coverImage && !httpsUrl(a.coverImage, 500)) e.push('Cover image must be a full https:// link.'); if (a.tags.length > 10) e.push('Use at most 10 tags.');
    if (publishing) { if (a.body.length < 200) e.push('Body needs at least 200 characters to publish.'); if (!a.category) e.push('Choose a category.'); if (!a.coverImage) e.push('Add a cover image to publish.'); if (!a.publishedAt || isNaN(Date.parse(a.publishedAt))) e.push('Set a valid publication date.'); }
    return e;
  }
  function artFields(c, b) {
    const title = clean(b.title, 120), a = { title, slug: clean(b.slug, 80) || slugify(title).slice(0, 80), body: String(b.body || '').slice(0, 50000), category: clean(b.category, 40), coverImage: clean(b.coverImage, 500), status: b.status === 'published' ? 'published' : 'draft',
      tags: (Array.isArray(b.tags) ? b.tags : String(b.tags || '').split(',')).map((t) => clean(t, 30)).filter(Boolean), authorId: b.authorId ? +b.authorId : c.me.id };
    a.publishedAt = a.status === 'published' ? (b.publishedAt ? new Date(b.publishedAt).toISOString() : new Date().toISOString()) : (b.publishedAt && !isNaN(Date.parse(b.publishedAt)) ? new Date(b.publishedAt).toISOString() : null);
    if (!q("SELECT 1 FROM users WHERE id=? AND role IN ('admin','trainer')", a.authorId)) throw bad('The author must be a staff member.'); return a;
  }
  A('POST', '/articles/preview', 'admin', (c) => { const a = artFields(c, c.body); return { html: renderMd(a.body), problems: articleProblems(a, +c.body.id || 0, true) }; });
  A('GET', '/articles', 'admin', (c) => {
    const w = [], p = [], t = P(c, 'q').replace(/[%_]/g, ''), st = P(c, 'status'), { page, size, off } = pg(c); if (t) { w.push('a.title LIKE ?'); p.push(`%${t}%`); } if (st === 'draft' || st === 'published') { w.push('a.status=?'); p.push(st); }
    const W = w.length ? ' WHERE ' + w.join(' AND ') : '';
    return { rows: all(`SELECT a.id,a.title,a.slug,a.category,a.status,a.published_at,a.updated_at,u.name author FROM articles a LEFT JOIN users u ON u.id=a.author_id${W} ORDER BY a.updated_at DESC LIMIT ? OFFSET ?`, ...p, size, off), total: q(`SELECT COUNT(*) n FROM articles a${W}`, ...p).n, page, pageSize: size };
  });
  A('GET', '/articles/:id', 'admin', (c) => { const a = q('SELECT * FROM articles WHERE id=?', +c.params.id); if (!a) throw new HttpError(404, 'Article not found.'); return { ...a, tags: JSON.parse(a.tags) }; });
  function saveArticle(c, id) {
    const a = artFields(c, c.body), problems = articleProblems(a, id, a.status === 'published'); if (problems.length) throw new HttpError(422, (a.status === 'published' ? 'Fix these before publishing: ' : 'Fix these first: ') + problems.join(' '));
    const now = new Date().toISOString();
    if (!id) return Number(run('INSERT INTO articles(title,slug,body,category,tags,cover_image,author_id,status,published_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', a.title, a.slug, a.body, a.category, JSON.stringify(a.tags), a.coverImage, a.authorId, a.status, a.publishedAt, now).lastInsertRowid);
    run('UPDATE articles SET title=?,slug=?,body=?,category=?,tags=?,cover_image=?,author_id=?,status=?,published_at=?,updated_at=? WHERE id=?', a.title, a.slug, a.body, a.category, JSON.stringify(a.tags), a.coverImage, a.authorId, a.status, a.publishedAt, now, id); return id;
  }
  A('POST', '/articles', 'admin', (c) => { const id = saveArticle(c, 0); audit(c, 'article.create', 'article', id, { status: c.body.status }); return { id }; });
  A('PATCH', '/articles/:id', 'admin', (c) => { const id = +c.params.id; if (!q('SELECT 1 FROM articles WHERE id=?', id)) throw new HttpError(404, 'Article not found.'); saveArticle(c, id); audit(c, 'article.update', 'article', id, { status: c.body.status }); return { ok: true }; });
  A('DELETE', '/articles/:id', 'admin', (c) => { const id = +c.params.id, a = q('SELECT title FROM articles WHERE id=?', id); if (!a) throw new HttpError(404, 'Article not found.'); confirmed(c, false); run('DELETE FROM articles WHERE id=?', id); audit(c, 'article.delete', 'article', id, { title: a.title }); return { ok: true }; });
  // Public article list: search (?q=), category filter (?category=), paging. `categories` lists every published category with its count.
  R('GET', '/api/articles', (c) => {
    const { page, size, off } = pg(c, 12), n = new Date().toISOString(), t = P(c, 'q').replace(/[%_\\]/g, '').slice(0, 80), cat = P(c, 'category').slice(0, 40);
    const w = ["a.status='published'", 'a.published_at<=?'], p = [n];
    if (t) { w.push("(a.title LIKE ? ESCAPE '\\' OR a.body LIKE ? ESCAPE '\\' OR a.tags LIKE ? ESCAPE '\\')"); p.push(`%${t}%`, `%${t}%`, `%${t}%`); }
    if (cat) { w.push('a.category=?'); p.push(cat); }
    const W = ' WHERE ' + w.join(' AND ');
    return {
      rows: all(`SELECT a.title,a.slug,a.category,a.tags,a.cover_image,a.published_at,u.name author FROM articles a LEFT JOIN users u ON u.id=a.author_id${W} ORDER BY a.published_at DESC LIMIT ? OFFSET ?`, ...p, size, off).map((r) => ({ ...r, tags: JSON.parse(r.tags) })),
      total: q(`SELECT COUNT(*) n FROM articles a${W}`, ...p).n, page, pageSize: size,
      categories: all("SELECT category name,COUNT(*) n FROM articles WHERE status='published' AND published_at<=? AND category<>'' GROUP BY category ORDER BY category", n),
    };
  });
  // Reading an article needs a free account at least. A free account reads 1 article a day, a 1-month member 3, 6-month and 1-year members read without a limit (editable in Admin > Access).
  // When the limit is reached the answer is a 403 that still carries a short teaser, so the page can show what is locked.
  R('GET', '/api/articles/:slug', (c) => {
    const n = new Date().toISOString(), a = q("SELECT a.*,u.name author FROM articles a LEFT JOIN users u ON u.id=a.author_id WHERE a.slug=? AND a.status='published' AND a.published_at<=?", c.params.slug, n); if (!a) throw new HttpError(404, 'Article not found.');
    const teaser = { title: a.title, category: a.category, coverImage: a.cover_image, author: a.author, publishedAt: a.published_at, excerpt: a.body.replace(/[#*_>\[\]()`-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220) };
    const uid = optUser(c); if (!uid) throw new HttpError(403, 'Log in or create a free account to read articles. Free accounts can read 1 article a day.', { code: 'login_required', teaser });
    let reading; try { reading = access.openArticle(uid, a.id); } catch (e) { if (e.extra) e.extra = { ...e.extra, teaser }; throw e; }
    const tags = JSON.parse(a.tags), mine = new Set(tags.map((x) => x.toLowerCase()));
    // Related: same category or shared tags, newest first, at most three.
    const related = all("SELECT title,slug,category,tags,cover_image,published_at FROM articles WHERE status='published' AND published_at<=? AND id<>? ORDER BY published_at DESC LIMIT 60", n, a.id)
      .map((r) => { const rt = JSON.parse(r.tags); return { r, score: (r.category && r.category === a.category ? 2 : 0) + rt.filter((x) => mine.has(x.toLowerCase())).length }; })
      .filter((x) => x.score > 0).sort((x, y) => y.score - x.score).slice(0, 3)
      .map(({ r }) => ({ title: r.title, slug: r.slug, category: r.category, coverImage: r.cover_image, publishedAt: r.published_at }));
    return { title: a.title, slug: a.slug, category: a.category, tags, coverImage: a.cover_image, author: a.author, publishedAt: a.published_at, html: renderMd(a.body), related, reading };
  });

  // ---------- access rules: what free accounts and each membership length can use
  const planOf = (id) => PLANS[id];
  A('GET', '/access', 'admin', () => ({
    rules: access.rules(), defaults: ACCESS_DEFAULTS, tiers: TIERS.map((id) => ({ id, label: TIER_LABEL[id] })), features: Object.entries(FEATURES).map(([id, label]) => ({ id, label })),
    plans: Object.values(plansMap()).map((p) => ({ id: p.id, name: p.label, months: p.months, tier: tierOfMonths(p.months), active: p.active })),
    stats: access.stats(planOf),
  }));
  A('PUT', '/access', 'admin', (c) => {
    const before = access.rules(), after = access.saveRules(c.body, c.me.id); audit(c, 'access.update', 'settings', 'access_rules', { before, after });
    return { ok: true, rules: after };
  });
  A('POST', '/access/reset', 'admin', (c) => { confirmed(c, false); const before = access.rules(); const after = access.saveRules(ACCESS_DEFAULTS, c.me.id); audit(c, 'access.reset', 'settings', 'access_rules', { before }); return { ok: true, rules: after }; });

  // ---------- content: workout templates and plan descriptions
  function tplFields(b) {
    const t = { name: clean(b.name, 80), level: b.level, goal: b.goal, description: clean(b.description, 400), active: b.active === false ? 0 : 1, days: b.days };
    if (t.name.length < 2) throw bad('Enter the template name.'); if (!LEVELS.includes(t.level)) throw bad('Choose a level.'); if (!GOALS.includes(t.goal)) throw bad('Choose a goal.');
    if (!Array.isArray(t.days) || !t.days.length || t.days.length > 7) throw bad('Add between 1 and 7 days.'); const known = new Set(all('SELECT name FROM exercises').map((r) => r.name)), unknown = [];
    t.days = t.days.map((d) => { const ex = (Array.isArray(d.exercises) ? d.exercises : []).map((x) => clean(x, 80)).filter(Boolean); if (!clean(d.name, 60) || !ex.length || ex.length > 12) throw bad('Each day needs a name and 1 to 12 exercises.'); ex.forEach((x) => { if (!known.has(x)) unknown.push(x); }); return { name: clean(d.name, 60), exercises: ex }; });
    if (unknown.length) throw bad('These exercises are not in the library: ' + [...new Set(unknown)].join(', ')); return t;
  }
  A('GET', '/templates', 'admin', () => ({ rows: all('SELECT * FROM workout_templates ORDER BY id DESC').map((r) => ({ ...r, days: JSON.parse(r.days) })) }));
  A('POST', '/templates', 'admin', (c) => { const t = tplFields(c.body), id = Number(run('INSERT INTO workout_templates(name,level,goal,description,days,active) VALUES(?,?,?,?,?,?)', t.name, t.level, t.goal, t.description, JSON.stringify(t.days), t.active).lastInsertRowid); audit(c, 'template.create', 'template', id, { name: t.name }); return { id }; });
  A('PATCH', '/templates/:id', 'admin', (c) => { const id = +c.params.id; if (!q('SELECT 1 FROM workout_templates WHERE id=?', id)) throw new HttpError(404, 'Template not found.'); const t = tplFields(c.body); run('UPDATE workout_templates SET name=?,level=?,goal=?,description=?,days=?,active=?,updated_at=? WHERE id=?', t.name, t.level, t.goal, t.description, JSON.stringify(t.days), t.active, new Date().toISOString(), id); audit(c, 'template.update', 'template', id, { name: t.name }); return { ok: true }; });
  A('DELETE', '/templates/:id', 'admin', (c) => { const id = +c.params.id, t = q('SELECT name FROM workout_templates WHERE id=?', id); if (!t) throw new HttpError(404, 'Template not found.'); confirmed(c, false); run('DELETE FROM workout_templates WHERE id=?', id); audit(c, 'template.delete', 'template', id, { name: t.name }); return { ok: true }; });
  // Template names, goals and session counts are public. The exercises inside each session are for members (Admin > Access).
  R('GET', '/api/templates', (c) => {
    const full = access.allowed(optUser(c), 'templates');
    return { locked: !full, rows: all('SELECT id,name,level,goal,description,days FROM workout_templates WHERE active=1 ORDER BY id DESC').map((r) => { const days = JSON.parse(r.days); return { ...r, exerciseCount: days.reduce((n, d) => n + (d.exercises || []).length, 0), days: full ? days : days.map((d) => ({ name: d.name, sets: d.sets, reps: d.reps, restSeconds: d.restSeconds, exercises: [] })) }; }) };
  });
  const planRows = () => all('SELECT * FROM plan_content ORDER BY rowid').map((r) => ({ id: r.plan_id, title: r.title, description: r.description, features: JSON.parse(r.features), price: PLANS[r.plan_id]?.price ?? 0 }));
  R('GET', '/api/plans', () => planRows().filter((r) => r.id === 'free' || PLANS[r.id]?.active).map((r) => { const p = PLANS[r.id]; return p ? { ...r, tier: p.tier, months: p.months, discount: p.discount, autoRenew: !!p.providerPlanId && payMode() === 'razorpay' } : { ...r, tier: 'free', months: 0, discount: 0, autoRenew: false }; }));
  A('GET', '/plans', 'admin', () => ({ rows: planRows(), note: 'These are the titles and feature lists shown on the pricing page. Prices and billing periods are managed under Billing plans.' }));
  A('PUT', '/plans/:id', 'admin', (c) => {
    if (!knownPlan(c.params.id)) throw new HttpError(404, 'Plan not found.'); const title = clean(c.body.title, 60), description = clean(c.body.description, 300), f = (Array.isArray(c.body.features) ? c.body.features : []).map((x) => clean(x, 90)).filter(Boolean);
    if (title.length < 2) throw bad('Enter a plan title.'); if (!description) throw bad('Enter a description.'); if (!f.length || f.length > 8) throw bad('List between 1 and 8 features.');
    run('UPDATE plan_content SET title=?,description=?,features=? WHERE plan_id=?', title, description, JSON.stringify(f), c.params.id); audit(c, 'plan.content_update', 'plan', c.params.id, {}); return { ok: true };
  });

  // ---------- overview metrics (everything is computed from the database for the chosen dates)
  function intervals() { // paid or complimentary access periods, rebuilt from the subscription history
    const out = [], by = {};
    for (const x of all('SELECT user_id u,type,at,starts_at s,expires_at e FROM subscription_events ORDER BY id')) {
      if (['purchase', 'upgrade', 'renewal', 'admin_override'].includes(x.type)) { for (const o of by[x.u] || []) if (o.s <= x.s && o.e > x.s) o.e = x.s; const iv = { u: x.u, s: x.s, e: x.e }; out.push(iv); (by[x.u] = by[x.u] || []).push(iv); }
      else if (x.type === 'admin_cancel') for (const o of by[x.u] || []) if (o.s <= x.at && o.e > x.at) o.e = x.at; // a member's own cancellation keeps access to the end of the paid period
    }
    return out;
  }
  A('GET', '/overview', 'admin', (c) => {
    const { from, to } = range(c, [-29, 0]), f = iso(from), t = iso(to, 1), n = (Date.parse(to) - Date.parse(from)) / 864e5 + 1, bucket = n <= 31 ? 'day' : n <= 180 ? 'week' : 'month';
    const key = (d) => bucket === 'day' ? d : bucket === 'month' ? d.slice(0, 7) : shift(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
    const keys = []; for (let d = from; d <= to; d = shift(d, 1)) { const k = key(d); if (keys[keys.length - 1] !== k) keys.push(k); }
    const fold = (rows, field) => { const m = Object.fromEntries(keys.map((k) => [k, 0])); for (const r of rows) if (key(r.d) in m) m[key(r.d)] += r[field]; return keys.map((k) => m[k]); };
    const pay = all("SELECT substr(paid_at,1,10) d,kind,SUM(amount) a,COUNT(*) n FROM payments WHERE status='paid' AND paid_at BETWEEN ? AND ? GROUP BY d,kind", f, t);
    const ref = all("SELECT substr(created_at,1,10) d,SUM(amount) a FROM refunds WHERE status='processed' AND created_at BETWEEN ? AND ? GROUP BY d", f, t);
    const gross = fold(pay, 'a').map((x) => x / 100), refunds = fold(ref, 'a').map((x) => x / 100), sum = (a) => a.reduce((s, x) => s + x, 0), byKind = (k) => pay.filter((r) => r.kind === k).reduce((s, r) => s + r.a, 0) / 100;
    const iv = intervals(), act = (at) => new Set(iv.filter((x) => x.s <= at && x.e > at).map((x) => x.u)), a0 = act(f), a1 = act(t), kept = [...a0].filter((u) => a1.has(u)).length;
    const bEnd = (k) => { const e = bucket === 'day' ? k : bucket === 'week' ? shift(k, 6) : new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 0)).toISOString().slice(0, 10); return e > to ? to : e; };
    const ev = all("SELECT substr(at,1,10) d,COUNT(*) n FROM subscription_events WHERE type='purchase' AND at BETWEEN ? AND ? GROUP BY d", f, t), nu = all('SELECT substr(created_at,1,10) d,COUNT(*) n FROM users WHERE created_at BETWEEN ? AND ? GROUP BY d', f, t);
    const bk = Object.fromEntries(all('SELECT status,COUNT(*) n FROM bookings WHERE d BETWEEN ? AND ? GROUP BY status', from, to).map((r) => [r.status, r.n]));
    const nowIso = new Date().toISOString(), cnt = (w) => q(`SELECT COUNT(*) n FROM subscriptions s WHERE ${w}`, nowIso).n;
    return {
      range: { from, to, bucket }, labels: keys,
      users: { total: q('SELECT COUNT(*) n FROM users').n, newInRange: q('SELECT COUNT(*) n FROM users WHERE created_at BETWEEN ? AND ?', f, t).n, byRole: Object.fromEntries(all('SELECT role,COUNT(*) n FROM users GROUP BY role').map((r) => [r.role, r.n])), suspended: q("SELECT COUNT(*) n FROM users WHERE status<>'active'").n },
      subscriptions: { active: cnt("s.status='active' AND s.expires_at>?"), expired: cnt("s.status='active' AND s.expires_at<=?"), cancelled: cnt("s.status='cancelled' AND ?<>''"), pastDue: cnt("s.status='past_due' AND s.expires_at>?"), trialing: null, note: 'Past due and trialing do not apply: plans are prepaid terms without trials.' },
      revenue: { gross: sum(gross), refunds: sum(refunds), net: sum(gross) - sum(refunds), subscriptions: byKind('subscription'), sessions: byKind('session'), pendingRefunds: q("SELECT COALESCE(SUM(amount),0) n FROM refunds WHERE status='pending' AND created_at BETWEEN ? AND ?", f, t).n / 100,
        failedPayments: q("SELECT COUNT(*) n FROM payments WHERE status='failed' AND failed_at BETWEEN ? AND ?", f, t).n, series: { gross, refunds, net: gross.map((g, i) => g - refunds[i]) } },
      coaching: { upcoming: all("SELECT COUNT(*) n FROM bookings WHERE d BETWEEN ? AND ? AND status IN ('pending','confirmed') AND d>=?", from, to, today())[0].n, completed: bk.completed || 0, cancelled: bk.cancelled || 0, noShow: bk.no_show || 0,
        rescheduled: q('SELECT COUNT(*) n FROM bookings WHERE d BETWEEN ? AND ? AND rescheduled_count>0', from, to).n, awaitingUpdate: q("SELECT COUNT(*) n FROM bookings WHERE d BETWEEN ? AND ? AND status='confirmed' AND d<?", from, to, today()).n },
      membership: { activeAtStart: a0.size, activeAtEnd: a1.size, churned: a0.size - kept, churnRate: a0.size ? (a0.size - kept) / a0.size : null, retentionRate: a0.size ? kept / a0.size : null,
        newPaid: sum(fold(ev, 'n')), series: { newPaid: fold(ev, 'n'), newUsers: fold(nu, 'n'), active: keys.map((k) => act(iso(bEnd(k), 1)).size) } },
      trial: { available: false, reason: 'Plans have no trial period, so there is no trial data to measure.' },
      workouts: all('SELECT t type,COUNT(*) sessions,SUM(m) minutes FROM workouts WHERE d BETWEEN ? AND ? GROUP BY t ORDER BY minutes DESC', from, to),
      library: { exercises: q('SELECT COUNT(*) n FROM exercises').n, withYoutube: q('SELECT COUNT(*) n FROM exercises WHERE youtube_id IS NOT NULL').n, demoPlays: q("SELECT COUNT(*) n FROM exercise_events WHERE at BETWEEN ? AND ?", f, t).n,
        top: all("SELECT e.name,COUNT(*) plays FROM exercise_events v JOIN exercises e ON e.id=v.exercise_id WHERE v.at BETWEEN ? AND ? GROUP BY e.id ORDER BY plays DESC LIMIT 8", f, t) },
    };
  });

  // ---------- CSV exports: same filters as the tables, no names or emails unless an administrator asks for them
  const COLS = { members: ['user_id', 'joined', 'role', 'account_status', 'plan', 'subscription_status', 'assigned_trainer', 'workouts_logged', 'last_login'], subscriptions: ['user_id', 'plan', 'status', 'source', 'started', 'expires'], coaching: ['booking_id', 'date', 'time', 'trainer', 'status', 'focus', 'rescheduled_times', 'meeting_status', 'price_paid'] };
  A('GET', '/export/:kind', 'admin', (c) => {
    const kind = c.params.kind, MAX = 50000; let cols, rows;
    if (kind === 'members') {
      const f = usersFilter(c), pii = P(c, 'pii') === '1'; cols = [...COLS.members, ...(pii ? ['name', 'email'] : [])];
      rows = all(`SELECT ${USER_SEL()},(SELECT name FROM coaches WHERE id=u.trainer_id) trainer ${f.from}${f.where} ORDER BY u.id LIMIT ${MAX}`, ...f.p).map((r) => ({ user_id: r.id, joined: r.created_at.slice(0, 10), role: r.role, account_status: r.status, plan: r.plan, subscription_status: r.sub_status, assigned_trainer: r.trainer, workouts_logged: r.workouts, last_login: (r.last_login_at || '').slice(0, 10), name: r.name, email: r.email }));
    } else if (kind === 'subscriptions') {
      const f = subsFilter(c); cols = COLS.subscriptions; rows = all(`SELECT ${SUB_SEL()} ${f.from}${f.where} ORDER BY s.user_id LIMIT ${MAX}`, ...f.p).map((r) => ({ user_id: r.user_id, plan: r.plan, status: r.status, source: r.source === 'admin' ? 'complimentary' : 'paid', started: r.started_at.slice(0, 10), expires: r.expires_at.slice(0, 10) }));
    } else if (kind === 'coaching') {
      const f = bookingsFilter(c); cols = COLS.coaching; rows = all(`SELECT ${BK_SEL} ${f.from} ORDER BY b.d,b.t LIMIT ${MAX}`, ...f.p).map((r) => ({ booking_id: r.id, date: r.d, time: r.t, trainer: r.coach, status: r.status, focus: r.focus, rescheduled_times: r.rescheduled_count, meeting_status: r.meeting_status, price_paid: r.paid }));
    } else throw new HttpError(404, 'Unknown report.');
    audit(c, 'export.' + kind, 'report', kind, { rows: rows.length, filters: Object.fromEntries(c.url.searchParams) });
    return { __raw: { type: 'text/csv; charset=utf-8', name: `repwise-${kind}-${today()}.csv`, body: toCsv(cols, rows) } };
  });

  A('GET', '/audit', 'admin', (c) => {
    const w = [], p = [], { page, size, off } = pg(c, 25), { from, to } = range(c, [-29, 0]), act = P(c, 'action').replace(/[%_]/g, ''), actor = P(c, 'actor'), tt = P(c, 'target');
    w.push('l.at BETWEEN ? AND ?'); p.push(iso(from), iso(to, 1)); if (act) { w.push('l.action LIKE ?'); p.push(act + '%'); } if (actor) { w.push('l.actor_id=?'); p.push(+actor); } if (tt) { w.push('l.target_type=?'); p.push(tt); }
    const F = `FROM audit_log l LEFT JOIN users u ON u.id=l.actor_id WHERE ${w.join(' AND ')}`;
    return { rows: all(`SELECT l.id,l.at,l.actor_id,u.name actor,l.actor_role,l.action,l.target_type,l.target_id,l.details,l.ip ${F} ORDER BY l.id DESC LIMIT ? OFFSET ?`, ...p, size, off).map((r) => ({ ...r, details: JSON.parse(r.details) })), total: q(`SELECT COUNT(*) n ${F}`, ...p).n, page, pageSize: size };
  });
}
