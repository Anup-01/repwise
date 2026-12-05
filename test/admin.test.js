process.env.TRUST_PROXY = '1'; process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test'; // each test client gets its own "IP" so rate limits do not interfere
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
const { openDb } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { hashPw } = await import('../src/util.js');

const db = openDb(':memory:'), srv = http.createServer(createApp(db).handler);
await new Promise((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${srv.address().port}`;
after(() => srv.close());
let n = 0;
class Client {
  ip = '10.0.0.' + (++n); cookie = '';
  async req(method, p, body, headers = {}) {
    const r = await fetch(base + p, { method, headers: { 'x-forwarded-for': this.ip, ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { j = { text }; } return { status: r.status, body: j };
  }
}
const day = (k = 0) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const wd = (s) => new Date(s + 'T00:00:00Z').getUTCDay();
const mk = (email, name, role = 'member') => Number(db.prepare('INSERT INTO users(email,name,pw_hash,role) VALUES(?,?,?,?)').run(email, name, hashPw('password-123'), role).lastInsertRowid);
const login = async (email) => { const c = new Client(), r = await c.req('POST', '/api/auth/login', { email, password: 'password-123' }); assert.equal(r.status, 200, email); return c; };
const buy = async (c, order) => { const o = await c.req('POST', '/api/payments/orders', order); if (o.status !== 200) return o; return c.req('POST', '/api/payments/verify', { orderId: o.body.orderId, method: 'UPI', mock: true }); };
const hook = async (ev, sig) => { const raw = JSON.stringify(ev), s = sig ?? crypto.createHmac('sha256', 'whsec_test').update(raw).digest('hex'); return (await fetch(base + '/api/webhooks/razorpay', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': s, 'x-forwarded-for': '10.9.9.9' }, body: raw })).status; };
const ok = { confirm: true, reason: 'Testing the admin tools' };

const adminId = mk('admin@x.test', 'Ada Admin', 'admin'), trainerId = mk('trainer@x.test', 'Tara Trainer', 'member'), memberId = mk('member@x.test', 'Mia Member');
const A = await login('admin@x.test'), M = await login('member@x.test'); let T, coach;

test('access control: public signup can never create staff, and every admin route checks the role on the server', async () => {
  const evil = new Client(), r = await evil.req('POST', '/api/auth/signup', { name: 'Eve', email: 'eve@x.test', password: 'longenough1', role: 'admin', status: 'active' });
  assert.equal(r.status, 200); assert.equal(db.prepare("SELECT role FROM users WHERE email='eve@x.test'").get().role, 'member'); db.prepare("UPDATE users SET pw_hash=? WHERE email='eve@x.test'").run(hashPw('password-123'));
  const routes = [['GET', '/me'], ['GET', '/overview'], ['GET', '/users'], ['GET', '/users/1'], ['POST', '/users/1/role'], ['POST', '/users/1/status'], ['GET', '/subscriptions'], ['GET', '/renewals'], ['GET', '/payments'], ['POST', '/payments/1/refund'],
    ['POST', '/subscriptions/1/override'], ['GET', '/trainers'], ['POST', '/trainers'], ['GET', '/bookings'], ['POST', '/bookings'], ['GET', '/exercises'], ['POST', '/exercises'], ['GET', '/articles'], ['POST', '/articles'], ['GET', '/templates'], ['GET', '/plans'], ['GET', '/audit'], ['GET', '/export/members']];
  for (const [m, p] of routes) {
    assert.equal((await new Client().req(m, '/api/admin' + p, m === 'GET' ? undefined : {})).status, 401, 'anonymous ' + p);
    assert.equal((await M.req(m, '/api/admin' + p, m === 'GET' ? undefined : {})).status, 403, 'member ' + p);
  }
  assert.equal((await A.req('GET', '/api/admin/me')).body.role, 'admin');
  assert.equal((await new Client().req('GET', '/admin')).status, 200); // the page shell holds no data; the API above is what is protected
});

test('overview starts empty: nothing is invented, unsupported metrics say so', async () => {
  const o = (await A.req('GET', '/api/admin/overview')).body;
  assert.equal(o.users.total, 4); assert.equal(o.revenue.gross, 0); assert.equal(o.revenue.refunds, 0); assert.equal(o.revenue.net, 0);
  assert.equal(o.subscriptions.active, 0); assert.equal(o.subscriptions.pastDue, 0); assert.equal(o.subscriptions.trialing, null);
  assert.equal(o.membership.churnRate, null); assert.equal(o.trial.available, false); assert.deepEqual(o.workouts, []); assert.equal(o.library.exercises, 360); assert.equal(o.library.demoPlays, 0);
  assert.equal((await A.req('GET', '/api/admin/overview?from=2026-02-01&to=2026-01-01')).status, 400);
});

test('trainers: admin creates a profile and links a login account; sessions of the linked user are refreshed', async () => {
  const bad = await A.req('POST', '/api/admin/trainers', { name: 'T', speciality: 'x', price: 5 }); assert.equal(bad.status, 400);
  const r = await A.req('POST', '/api/admin/trainers', { name: 'Tara Trainer', speciality: 'Strength', price: 2000, tags: ['Strength', 'Form'], bio: 'Coach for 8 years', qualifications: 'Level 3 PT', userId: trainerId });
  assert.equal(r.status, 200); coach = r.body.id; assert.equal(db.prepare('SELECT role FROM users WHERE id=?').get(trainerId).role, 'trainer');
  T = await login('trainer@x.test'); assert.equal((await T.req('GET', '/api/admin/me')).body.coach, coach);
  assert.equal((await T.req('GET', '/api/admin/overview')).status, 403); assert.equal((await T.req('GET', '/api/admin/payments')).status, 403);
  assert.equal((await T.req('PATCH', '/api/admin/trainers/' + coach, { bio: 'Updated bio', price: 1 })).status, 200);
  assert.equal(db.prepare('SELECT price,bio FROM coaches WHERE id=?').get(coach).price, 2000); // trainers cannot change their own price
  assert.ok((await new Client().req('GET', '/api/coaches')).body.some((c) => c.id === coach));
});

test('real metrics: revenue splits gross, refunds and net; coaching and workouts are counted from the database', async () => {
  assert.equal((await buy(M, { kind: 'subscription', plan: 'monthly' })).body.state.plan, 'monthly');
  const s = await buy(M, { kind: 'session', coach, date: day(3), time: '9:00 AM', focus: 'Build muscle' }); assert.equal(s.body.receipt.amount, '\u20b91,800'); // 2000 less the 10% member discount
  await M.req('POST', '/api/workouts', { d: day(), t: 'Cardio', m: 60 }); await M.req('POST', '/api/workouts', { d: day(), t: 'HIIT', m: 30 });
  const o = (await A.req('GET', `/api/admin/overview?from=${day(-5)}&to=${day(10)}`)).body;
  assert.equal(o.revenue.gross, 2299); assert.equal(o.revenue.subscriptions, 499); assert.equal(o.revenue.sessions, 1800); assert.equal(o.revenue.net, 2299);
  assert.equal(o.subscriptions.active, 2); assert.equal(o.coaching.upcoming, 1); assert.equal(o.users.newInRange, 4); assert.equal(o.membership.activeAtEnd, 2); // Mia's paid plan + the trainer's free year
  assert.deepEqual(o.workouts.map((w) => [w.type, w.minutes]), [['Cardio', 60], ['HIIT', 30]]);
  assert.equal(o.revenue.series.gross.reduce((a, b) => a + b, 0), 2299); assert.equal(o.labels.length, o.revenue.series.gross.length);
});

test('members: search, filters, sorting, pagination, detail, and trainers see only their own clients without emails', async () => {
  let r = (await A.req('GET', '/api/admin/users?pageSize=2&page=2')).body; assert.equal(r.total, 4); assert.equal(r.rows.length, 2);
  r = (await A.req('GET', '/api/admin/users?q=mia')).body; assert.equal(r.rows.length, 1); assert.equal(r.rows[0].email, 'member@x.test'); assert.equal(r.rows[0].plan, 'monthly');
  assert.equal((await A.req('GET', '/api/admin/users?plan=monthly&role=member')).body.total, 1); assert.equal((await A.req('GET', '/api/admin/users?plan=nonsense')).status, 400);
  assert.equal((await A.req('GET', '/api/admin/users?sort=name&dir=asc')).body.rows[0].name, 'Ada Admin');
  const d = (await A.req('GET', '/api/admin/users/' + memberId)).body;
  assert.equal(d.history.length, 1); assert.equal(d.history[0].type, 'purchase'); assert.ok(d.payments.some((p) => p.provider_payment_id === null && p.order_id)); assert.equal(d.bookings.length, 1); assert.equal(d.bookings[0].meeting_url, null); assert.equal(d.bookings[0].meeting_status, 'pending'); // no link is claimed until Google (or the trainer) provides one
  const tl = (await T.req('GET', '/api/admin/users')).body; assert.equal(tl.total, 1); assert.equal(tl.rows[0].email, undefined);
  const td = (await T.req('GET', '/api/admin/users/' + memberId)).body; assert.equal(td.payments, undefined); assert.equal(td.history, undefined); assert.equal(td.profile.email, undefined);
  assert.equal((await T.req('GET', '/api/admin/users/' + adminId)).status, 404);
  assert.equal((await A.req('POST', '/api/admin/users/' + memberId + '/trainer', { coachId: coach })).status, 200); assert.equal((await A.req('GET', '/api/admin/users/' + memberId)).body.profile.trainer.id, coach);
});

test('roles and account status: confirmation, audit trail, last-admin and self protection, immediate sign-out', async () => {
  const eve = db.prepare("SELECT id FROM users WHERE email='eve@x.test'").get().id, eveC = await login('eve@x.test');
  assert.equal((await A.req('POST', `/api/admin/users/${eve}/role`, { role: 'trainer' })).status, 400);                  // no confirmation
  assert.equal((await A.req('POST', `/api/admin/users/${adminId}/role`, { role: 'member', ...ok })).status, 400);         // not yourself
  assert.equal((await A.req('POST', `/api/admin/users/${eve}/role`, { role: 'owner', ...ok })).status, 400);
  assert.equal((await A.req('POST', `/api/admin/users/${eve}/role`, { role: 'trainer', ...ok })).status, 200);
  assert.equal((await eveC.req('GET', '/api/state')).status, 401);                                                         // old session revoked
  assert.equal((await A.req('POST', `/api/admin/users/${memberId}/status`, { status: 'suspended', confirm: true, reason: 'x' })).status, 400); // reason too short
  assert.equal((await A.req('POST', `/api/admin/users/${memberId}/status`, { status: 'suspended', ...ok })).status, 200);
  assert.equal((await M.req('GET', '/api/state')).status, 401);
  assert.equal((await new Client().req('POST', '/api/auth/login', { email: 'member@x.test', password: 'password-123' })).status, 403);
  assert.equal((await A.req('POST', `/api/admin/users/${adminId}/status`, { status: 'suspended', ...ok })).status, 400);
  assert.equal((await A.req('POST', `/api/admin/users/${memberId}/status`, { status: 'active', ...ok })).status, 200);
  Object.assign(M, await login('member@x.test'));
  assert.throws(() => db.prepare("UPDATE users SET role='owner' WHERE id=1").run(), /invalid role/);                         // the database itself refuses bad roles
  const acts = db.prepare('SELECT action FROM audit_log').all().map((r) => r.action); for (const a of ['user.role_change', 'user.status_change', 'auth.staff_login', 'admin.denied']) assert.ok(acts.includes(a), a);
});

test('subscriptions: overrides, cancellation, partial and full refunds, and payment status synced only by verified webhooks', async () => {
  const eve = db.prepare("SELECT id FROM users WHERE email='eve@x.test'").get().id, ov = { plan: 'yearly', days: 30 };
  assert.equal((await A.req('POST', `/api/admin/subscriptions/${eve}/override`, ov)).status, 400);
  assert.equal((await A.req('POST', `/api/admin/subscriptions/${eve}/override`, { ...ov, plan: 'gold', ...ok })).status, 400);
  assert.equal((await A.req('POST', `/api/admin/subscriptions/${eve}/override`, { ...ov, ...ok })).status, 200);
  assert.equal((await A.req('GET', '/api/admin/subscriptions?status=active&source=admin')).body.total, 2); // the trainer's free year + Eve's override
  assert.equal((await A.req('POST', `/api/admin/subscriptions/${eve}/cancel`, ok)).status, 200); assert.equal((await A.req('GET', '/api/admin/subscriptions?status=cancelled')).body.total, 1);
  assert.equal((await A.req('POST', `/api/admin/subscriptions/${eve}/cancel`, ok)).status, 400);
  assert.equal((await A.req('GET', '/api/admin/overview')).body.revenue.gross, 2299); // complimentary access is not revenue
  const pid = (await A.req('GET', '/api/admin/payments?status=paid&kind=subscription')).body.rows[0].id;
  assert.equal((await A.req('POST', `/api/admin/payments/${pid}/refund`, { amount: 600, ...ok })).status, 400);
  assert.equal((await A.req('POST', `/api/admin/payments/${pid}/refund`, { amount: 199, ...ok })).status, 200);
  assert.equal((await A.req('POST', `/api/admin/payments/${pid}/refund`, { ...ok, revoke: true })).status, 200);
  assert.equal((await A.req('POST', `/api/admin/payments/${pid}/refund`, ok)).status, 400);
  const o = (await A.req('GET', '/api/admin/overview')).body; assert.equal(o.revenue.refunds, 499); assert.equal(o.revenue.net, 1800); assert.equal(o.revenue.gross, 2299);
  assert.equal((await A.req('GET', '/api/admin/users/' + memberId)).body.subscription.status, 'cancelled');
  // webhooks
  const W = new Client(); mk('w@x.test', 'Wes Webhook'); const wc = await login('w@x.test'); const ord = (await wc.req('POST', '/api/payments/orders', { kind: 'subscription', plan: 'monthly' })).body.orderId;
  assert.equal(await hook({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: ord } } } }, 'bad'), 400);
  assert.equal((await wc.req('GET', '/api/state')).body.plan, 'free');
  assert.equal(await hook({ event: 'payment.failed', payload: { payment: { entity: { id: 'pay_0', order_id: ord, error_description: 'Card declined' } } } }), 200);
  assert.equal((await A.req('GET', '/api/admin/payments?status=failed')).body.rows[0].failure_reason, 'Card declined');
  assert.equal(await hook({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: ord, method: 'upi' } } } }), 200);
  assert.equal((await wc.req('GET', '/api/state')).body.plan, 'monthly'); assert.equal(db.prepare('SELECT provider_payment_id p FROM payments WHERE order_id=?').get(ord).p, 'pay_1');
  await hook({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: ord } } } }); assert.equal(db.prepare("SELECT COUNT(*) n FROM subscription_events WHERE type IN ('purchase','upgrade')").get().n, 2); // repeat deliveries change nothing
  assert.equal(await hook({ event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', amount: 49900 } } } }), 200);
  assert.equal((await A.req('GET', '/api/admin/payments?status=refunded')).body.total >= 2, true); assert.equal((await A.req('GET', '/api/admin/overview')).body.revenue.refunds, 998);
  assert.equal((await A.req('GET', '/api/admin/renewals?days=60')).body.rows.length, 1); // the webhook-paid plan; the refunded and cancelled ones are not listed
});

test('coaching: availability, conflicts, statuses, no-shows, meeting links, rescheduling', async () => {
  const slot = { kind: 'session', coach, focus: 'Fix my form' }, d5 = day(5);
  assert.equal((await T.req('PUT', `/api/admin/trainers/${coach}/availability`, { slots: [{ weekday: wd(d5), slot: '5:00 PM' }, { weekday: wd(d5), slot: '7:00 PM' }] })).status, 200);
  const w = await login('w@x.test'), e = await login('eve@x.test');
  assert.equal((await w.req('POST', '/api/payments/orders', { ...slot, date: day(3), time: '12:00 PM' })).status, 400);         // outside availability
  assert.equal((await w.req('POST', '/api/payments/orders', { ...slot, date: d5, time: '5:00 PM' })).status, 200);
  const b1 = (await buy(w, { ...slot, date: d5, time: '5:00 PM' })).body.state.bookings[0].id;
  assert.equal((await e.req('POST', '/api/payments/orders', { ...slot, date: d5, time: '5:00 PM' })).status, 409);               // same trainer, same time
  const list = (await A.req('GET', `/api/admin/bookings?coach=${coach}&status=upcoming&from=${day()}&to=${day(10)}`)).body; assert.equal(list.total, 2); assert.equal(list.rows[0].meeting_status, 'pending');
  assert.equal((await T.req('GET', `/api/admin/bookings?from=${day()}&to=${day(10)}`)).body.total, 2);
  const id = list.rows.find((r) => r.member === 'Wes Webhook').id, mine = list.rows.find((r) => r.member === 'Mia Member').id;
  assert.equal((await T.req('POST', `/api/admin/bookings/${id}/status`, { status: 'completed' })).status, 400);                  // not yet happened
  assert.equal((await A.req('PATCH', `/api/admin/bookings/${id}`, { meetingUrl: 'http://insecure.example' })).status, 400);
  assert.equal((await A.req('PATCH', `/api/admin/bookings/${id}`, { meetingUrl: 'https://zoom.us/j/123456' })).status, 200);
  assert.equal(db.prepare('SELECT meeting_status s FROM bookings WHERE id=?').get(id).s, 'manual');
  assert.equal((await A.req('PATCH', `/api/admin/bookings/${id}`, { date: d5, time: '5:00 PM' })).status, 400);                   // nothing changed
  assert.equal((await A.req('PATCH', `/api/admin/bookings/${mine}`, { date: d5, time: '5:00 PM' })).status, 409);               // conflicts with the other session
  assert.equal((await A.req('PATCH', `/api/admin/bookings/${mine}`, { date: d5, time: '7:00 PM' })).status, 200);
  assert.equal(db.prepare('SELECT rescheduled_count c FROM bookings WHERE id=?').get(mine).c, 1);
  db.prepare('UPDATE bookings SET d=?,start_at=?,end_at=? WHERE id IN (?,?)').run(day(-2), day(-2) + 'T13:30:00.000Z', day(-2) + 'T14:15:00.000Z', id, mine);                                                   // pretend the sessions have passed
  assert.equal((await T.req('POST', `/api/admin/bookings/${id}/status`, { status: 'completed' })).status, 200);
  assert.equal((await T.req('POST', `/api/admin/bookings/${mine}/status`, { status: 'no_show' })).status, 200);
  assert.equal((await T.req('POST', `/api/admin/bookings/${id}/status`, { status: 'cancelled', reason: 'too late' })).status, 400);
  const o = (await A.req('GET', `/api/admin/overview?from=${day(-5)}&to=${day(10)}`)).body.coaching; assert.equal(o.completed, 1); assert.equal(o.noShow, 1); assert.equal(o.rescheduled, 1);
  const c = await A.req('POST', '/api/admin/bookings', { userId: memberId, coach, date: d5, time: '5:00 PM', focus: 'Get stronger' }); assert.equal(c.status, 200);   // admin-created session
  assert.equal((await A.req('POST', `/api/admin/bookings/${c.body.id}/status`, { status: 'cancelled' })).status, 400);                              // reason needed
  assert.equal((await A.req('POST', `/api/admin/bookings/${c.body.id}/status`, { status: 'cancelled', reason: 'Member asked to cancel' })).status, 200);
  assert.equal((await e.req('POST', '/api/payments/orders', { ...slot, date: d5, time: '5:00 PM' })).status, 200);                  // freed slot can be booked again
  const mm = (await M.req('GET', '/api/state')).body.bookings; assert.equal(mm.length, 1); assert.equal(mm[0].s, 'no_show');
  assert.equal((await w.req('DELETE', '/api/bookings/' + b1)).status, 400);                                            // a completed session cannot be cancelled by the member
  const b3 = (await buy(e, { ...slot, date: d5, time: '5:00 PM' })).body.state.bookings[0].id;
  assert.equal((await e.req('DELETE', '/api/bookings/' + b3)).body.bookings.length, 0); assert.equal(db.prepare('SELECT status,cancel_reason r FROM bookings WHERE id=?').get(b3).r, 'Cancelled by member'); // cancelled, not erased
});

test('content: exercises with YouTube links, articles with publication rules and previews, templates, plan descriptions', async () => {
  const ex = { name: 'Farmer carry', muscle: 'Core', equipment: 'dumbbell', level: 'Beginner', how: 'Hold heavy dumbbells and walk tall for 30 metres.', trains: 'Grip, core', youtube: 'https://youtu.be/dQw4w9WgXcQ' };
  assert.equal((await A.req('POST', '/api/admin/exercises', { ...ex, youtube: 'https://vimeo.com/12345' })).status, 400);
  const id = (await A.req('POST', '/api/admin/exercises', ex)).body.id; assert.equal((await A.req('POST', '/api/admin/exercises', ex)).status, 409);
  assert.equal((await A.req('GET', '/api/admin/exercises?q=farmer')).body.rows[0].youtube, 'https://youtu.be/dQw4w9WgXcQ');
  assert.equal((await A.req('PATCH', '/api/admin/exercises/' + id, { ...ex, trains: 'Grip, core, traps' })).status, 200);
  assert.equal((await new Client().req('GET', '/api/exercises')).body.exercises.length, 361);
  const w = await login('w@x.test'); assert.deepEqual((await w.req('GET', '/api/exercises/demos')).body['Farmer carry'], { yt: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ' });
  const free = await (await login('eve@x.test')).req('GET', '/api/exercises/demos'); assert.equal(free.status, 200); assert.deepEqual(free.body['Farmer carry'], { yt: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ' }); // a free account may watch Beginner demos
  assert.equal((await A.req('DELETE', '/api/admin/exercises/' + id, {})).status, 400); assert.equal((await A.req('DELETE', '/api/admin/exercises/' + id, { confirm: true })).status, 200);
  const body = '## Warm up\n\nStart with **five minutes** of easy movement, then add [a mobility drill](https://example.com/mobility). '.repeat(3);
  const art = { title: 'Warm-ups that work', body, category: 'Training', tags: 'warm-up, mobility', coverImage: 'https://example.com/cover.jpg' };
  assert.equal((await A.req('POST', '/api/admin/articles', { ...art, body: 'short', status: 'published' })).status, 422);
  const draft = await A.req('POST', '/api/admin/articles', { ...art, body: 'short', status: 'draft' }); assert.equal(draft.status, 200); const aid = draft.body.id;
  assert.equal((await new Client().req('GET', '/api/articles')).body.total, 0);                                                   // drafts are private
  assert.equal((await A.req('PATCH', '/api/admin/articles/' + aid, { ...art, status: 'published' })).status, 200);
  assert.equal((await A.req('POST', '/api/admin/articles', { ...art, status: 'draft' })).status, 422);                              // duplicate slug
  const pub = (await A.req('GET', '/api/articles/warm-ups-that-work')).body; assert.equal((await new Client().req('GET', '/api/articles/warm-ups-that-work')).status, 403); assert.match(pub.html, /<strong>five minutes<\/strong>/); assert.equal(pub.author, 'Ada Admin');
  await A.req('POST', '/api/admin/articles', { ...art, title: 'Next month', slug: 'next-month', status: 'published', publishedAt: new Date(Date.now() + 30 * 864e5).toISOString() });
  assert.equal((await new Client().req('GET', '/api/articles')).body.total, 1);                                                   // scheduled articles stay hidden
  const pv = (await A.req('POST', '/api/admin/articles/preview', { title: 'x', body: '<script>alert(1)</script>' })).body; assert.ok(!pv.html.includes('<script>')); assert.ok(pv.problems.length > 0);
  assert.equal((await A.req('POST', '/api/admin/templates', { name: 'Full body A', level: 'Beginner', goal: 'Build muscle', days: [{ name: 'Day 1', exercises: ['Push-up', 'Nonexistent move'] }] })).status, 400);
  assert.equal((await A.req('POST', '/api/admin/templates', { name: 'Full body A', level: 'Beginner', goal: 'Build muscle', days: [{ name: 'Day 1', exercises: ['Push-up', 'Goblet squat'] }] })).status, 200);
  assert.equal((await new Client().req('GET', '/api/templates')).body.rows.length, 1);
  assert.equal((await A.req('PUT', '/api/admin/plans/monthly', { title: 'Premium monthly', description: 'One month of Premium.', features: [] })).status, 400);
  assert.equal((await A.req('PUT', '/api/admin/plans/monthly', { title: 'Premium monthly', description: 'One month of Premium.', features: ['All demos', 'Coaching discount'] })).status, 200);
  assert.deepEqual((await new Client().req('GET', '/api/plans')).body.find((p) => p.id === 'monthly').features, ['All demos', 'Coaching discount']);
});

test('exports and audit log: same filters as the tables, minimal personal data, spreadsheet-safe, fully recorded', async () => {
  mk('inj@x.test', '=HYPERLINK("http://bad.example")'); db.prepare("UPDATE users SET status='suspended' WHERE email='inj@x.test'").run();
  const csv = (await A.req('GET', '/api/admin/export/members')).body.text, head = csv.split('\n')[0];
  assert.equal(head, 'user_id,joined,role,account_status,plan,subscription_status,assigned_trainer,workouts_logged,last_login'); assert.ok(!/@x\.test/.test(csv) && !csv.includes('Mia'));
  const pii = (await A.req('GET', '/api/admin/export/members?pii=1&status=suspended')).body.text; assert.equal(pii.trim().split('\n').length, 2); assert.ok(pii.includes("\"'=HYPERLINK(\"\"http://bad.example\"\")\"") && pii.includes('inj@x.test'));
  assert.equal((await A.req('GET', '/api/admin/users?status=suspended')).body.total, 1);                                         // the table and the export agree
  assert.ok((await A.req('GET', '/api/admin/export/subscriptions?status=active')).body.text.startsWith('user_id,plan,status,source,started,expires'));
  assert.equal((await A.req('GET', `/api/admin/export/coaching?status=completed&from=${day(-5)}&to=${day(10)}`)).body.text.trim().split('\n').length, 2);
  assert.equal((await T.req('GET', '/api/admin/export/members')).status, 403); assert.equal((await A.req('GET', '/api/admin/export/payments')).status, 404);
  const log = (await A.req('GET', '/api/admin/audit?action=export')).body; assert.ok(log.total >= 3); assert.equal(log.rows[0].actor, 'Ada Admin'); assert.ok(log.rows.some((r) => r.details.rows === 1));
  const all = JSON.stringify((await A.req('GET', '/api/admin/audit?pageSize=100')).body); assert.ok(!/password|pw_hash|token/i.test(all));
  assert.equal((await T.req('GET', '/api/admin/audit')).status, 403);
});

test('migration: an existing database upgrades in place and keeps its data; the first admin comes from the script only', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-')), file = path.join(dir, 'old.db'), old = new DatabaseSync(file);
  old.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pw_hash TEXT NOT NULL, goal INTEGER NOT NULL DEFAULT 150, saved_plan TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE coaches(id TEXT PRIMARY KEY, name TEXT NOT NULL, speciality TEXT NOT NULL, price INTEGER NOT NULL, tags TEXT NOT NULL);
CREATE TABLE bookings(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, coach_id TEXT NOT NULL REFERENCES coaches(id), d TEXT NOT NULL, t TEXT NOT NULL, g TEXT NOT NULL, paid TEXT NOT NULL, ref TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(coach_id,d,t));
CREATE TABLE payments(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), order_id TEXT NOT NULL UNIQUE, provider TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL, meta TEXT NOT NULL, ref TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, paid_at TEXT);
CREATE TABLE subscriptions(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, plan TEXT NOT NULL, started_at TEXT NOT NULL, expires_at TEXT NOT NULL, status TEXT NOT NULL, pay TEXT);
INSERT INTO users(id,email,name,pw_hash) VALUES(1,'old@x.test','Olive','h'); INSERT INTO coaches VALUES('a','Coach','x',1000,'[]');
INSERT INTO bookings(user_id,coach_id,d,t,g,paid,ref) VALUES(1,'a','2026-12-01','9:00 AM','Lose fat','\u20b91,000','RW1');
INSERT INTO payments(user_id,order_id,provider,kind,amount,status,meta,ref,paid_at) VALUES(1,'o1','mock','subscription',49900,'paid','{"plan":"monthly"}','RW2','2026-10-01T10:00:00.000Z');`); old.close();
  const up = openDb(file), u = up.prepare('SELECT role,status FROM users WHERE id=1').get();
  assert.deepEqual({ ...u }, { role: 'member', status: 'active' }); assert.equal(up.prepare('SELECT status FROM bookings').get().status, 'confirmed'); assert.equal(up.prepare('SELECT COUNT(*) n FROM subscription_events').get().n, 1);
  assert.deepEqual(up.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((r) => r.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]); up.close(); openDb(file).close(); // running again changes nothing
  execFileSync('node', ['--disable-warning=ExperimentalWarning', 'scripts/create-admin.js', 'boss@x.test', 'Boss'], { env: { ...process.env, DB_PATH: file, ADMIN_PASSWORD: 'a-long-password-1' } });
  const again = openDb(file); assert.equal(again.prepare("SELECT role FROM users WHERE email='boss@x.test'").get().role, 'admin'); assert.equal(again.prepare("SELECT COUNT(*) n FROM audit_log WHERE action='admin.bootstrap'").get().n, 1); again.close();
  assert.throws(() => execFileSync('node', ['--disable-warning=ExperimentalWarning', 'scripts/create-admin.js', 'weak@x.test'], { env: { ...process.env, DB_PATH: file, ADMIN_PASSWORD: 'short' }, stdio: 'pipe' }));
});
