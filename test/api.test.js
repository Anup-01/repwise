import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { grantPlan } from './fakes.js';

let srv, base, db;
before(async () => { db = openDb(':memory:'); srv = http.createServer(createApp(db).handler); await new Promise((r) => srv.listen(0, r)); base = `http://127.0.0.1:${srv.address().port}`; });
after(() => srv.close());

class Client {
  cookie = '';
  async req(method, path, body, headers = {}) {
    const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => ({})) };
  }
}
const day = (n = 0) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const a = new Client(), b = new Client();
const buy = async (c, order, mock = true) => { const o = await c.req('POST', '/api/payments/orders', order); if (o.status !== 200) return o; return c.req('POST', '/api/payments/verify', { orderId: o.body.orderId, method: 'UPI', mock }); };

test('accounts: signup, duplicate, weak password, login, logout', async () => {
  assert.equal((await a.req('GET', '/api/state')).status, 401);
  const r = await a.req('POST', '/api/auth/signup', { name: 'Asha', email: 'Asha@Example.com', password: 'longenough1' });
  assert.equal(r.status, 200); assert.equal(r.body.email, 'asha@example.com'); assert.equal(r.body.plan, 'free'); assert.equal(r.body.goal, 150);
  assert.equal((await b.req('POST', '/api/auth/signup', { name: 'X', email: 'asha@example.com', password: 'longenough1' })).status, 409);
  assert.equal((await b.req('POST', '/api/auth/signup', { name: 'Ben', email: 'ben@example.com', password: 'short' })).status, 400);
  assert.equal((await b.req('POST', '/api/auth/signup', { name: 'Ben', email: 'ben@example.com', password: 'longenough2' })).status, 200);
  await a.req('POST', '/api/auth/logout'); assert.equal((await a.req('GET', '/api/state')).status, 401);
  assert.equal((await a.req('POST', '/api/auth/login', { email: 'asha@example.com', password: 'wrong-password' })).status, 401);
  assert.equal((await a.req('POST', '/api/auth/login', { email: 'asha@example.com', password: 'longenough1' })).status, 200);
});

test('workouts: tracking is for members; add, 24-hour cap per date, date limits, edit, delete, goal', async () => {
  // A free account gets no tracking, only a glimpse; the server refuses every write.
  const free = await a.req('POST', '/api/workouts', { d: day(), t: 'Cardio', m: 60 }); assert.equal(free.status, 403); assert.equal(free.body.code, 'membership_required'); assert.equal(free.body.feature, 'tracking');
  assert.equal((await a.req('PUT', '/api/goal', { goal: 200 })).status, 403);
  assert.equal((await a.req('GET', '/api/state')).body.access.tracking, false);
  const mem = new Client(); await mem.req('POST', '/api/auth/signup', { name: 'Mia', email: 'mia@example.com', password: 'longenough1' }); grantPlan(db, db.prepare('SELECT id FROM users WHERE email=?').get('mia@example.com').id, 'monthly');
  let r = await mem.req('POST', '/api/workouts', { d: day(), t: 'Cardio', m: 60 }); assert.equal(r.body.logs.length, 1);
  r = await mem.req('POST', '/api/workouts', { d: day(), t: 'Yoga', m: 1400 }); assert.equal(r.status, 400); assert.match(r.body.error, /up to 1380 more/);
  assert.equal((await mem.req('POST', '/api/workouts', { d: day(-400), t: 'Yoga', m: 10 })).status, 400);
  assert.equal((await mem.req('POST', '/api/workouts', { d: day(400), t: 'Yoga', m: 10 })).status, 400);
  assert.equal((await mem.req('POST', '/api/workouts', { d: 'nope', t: 'Yoga', m: 10 })).status, 400);
  assert.equal((await mem.req('POST', '/api/workouts', { d: day(), t: '', m: 10 })).status, 400);
  r = await mem.req('POST', '/api/workouts', { d: day(2), t: 'HIIT', m: 30 }); assert.equal(r.status, 200); // planned day is allowed
  const id = r.body.logs[0].id;
  r = await mem.req('PATCH', '/api/workouts/' + id, { d: day(-1), t: 'Strength', m: 45 }); assert.equal(r.body.logs[0].d, day(-1));
  r = await mem.req('PATCH', '/api/workouts/' + id, { d: day(-1), t: 'badminton', m: 45 }); assert.equal(r.body.logs[0].t, 'Badminton'); // any listed or custom activity is allowed
  r = await mem.req('PATCH', '/api/workouts/' + id, { d: day(-1), t: 'Strength', m: 45 }); assert.equal(r.body.logs[0].m, 45);
  assert.equal((await b.req('DELETE', '/api/workouts/' + id)).status, 403);                  // another (free) user cannot delete it
  assert.equal((await mem.req('GET', '/api/state')).body.logs.length, 2);
  r = await mem.req('DELETE', '/api/workouts/day/' + day(-1)); assert.equal(r.body.logs.length, 1);
  assert.equal((await mem.req('PUT', '/api/goal', { goal: 5 })).status, 400);
  assert.equal((await mem.req('PUT', '/api/goal', { goal: 300 })).body.goal, 300);
});

test('plan: saved HTML is sanitised and can be removed', async () => {
  const r = await a.req('PUT', '/api/plan', { html: '<script>alert(1)</script><div class="card day" onclick="x()"><h3>Day 1</h3><img src=x onerror=y></div>', split: 'Push / Pull / Legs', goal: 'Build muscle', days: '3' });
  assert.equal(r.status, 200); assert.ok(!/script|onclick|onerror|<img/i.test(r.body.saved.html)); assert.match(r.body.saved.html, /<div class="card day"><h3>Day 1<\/h3>/);
  assert.equal((await a.req('DELETE', '/api/plan')).body.saved, null);
});

test('exercises: list is public; demos need an account and follow the level of the membership', async () => {
  const pub = await new Client().req('GET', '/api/exercises'); assert.equal(pub.body.exercises.length, 360);
  assert.equal((await new Client().req('GET', '/api/exercises/demos')).status, 401);
  assert.equal((await new Client().req('GET', '/media/demos/push-up.mp4')).status, 401);
  // one video per level, so each account level shows exactly what it may watch
  const pick = (lv) => db.prepare('SELECT name FROM exercises WHERE level=? ORDER BY id LIMIT 1').get(lv).name, N = { Beginner: pick('Beginner'), Intermediate: pick('Intermediate'), Advanced: pick('Advanced') };
  for (const [lv, n] of Object.entries(N)) db.prepare('UPDATE exercises SET youtube_id=? WHERE name=?').run(lv.slice(0, 1).repeat(11), n);
  const keys = async (c) => Object.keys((await c.req('GET', '/api/exercises/demos')).body).filter((k) => Object.values(N).includes(k)).sort();
  assert.deepEqual(await keys(b), [N.Beginner]);                                                   // free account: Beginner only
  const m1 = new Client(), m6 = new Client(), m12 = new Client(); let n = 0;
  for (const [c, plan] of [[m1, 'monthly'], [m6, 'half-yearly'], [m12, 'yearly']]) { const e = `lv${n++}@example.com`; await c.req('POST', '/api/auth/signup', { name: 'Lv', email: e, password: 'longenough1' }); grantPlan(db, db.prepare('SELECT id FROM users WHERE email=?').get(e).id, plan); }
  assert.deepEqual(await keys(m1), [N.Beginner, N.Intermediate].sort());                           // 1 month: up to Intermediate
  assert.deepEqual(await keys(m6), [N.Beginner, N.Intermediate].sort());                           // 6 months: up to Intermediate
  assert.deepEqual(await keys(m12), Object.values(N).sort());                                      // 1 year: every level
  assert.equal((await m12.req('GET', '/api/state')).body.access.videoMax, 'Advanced'); assert.equal((await b.req('GET', '/api/state')).body.access.videoMax, 'Beginner');
  db.prepare('UPDATE exercises SET youtube_id=NULL').run();
});

test('subscriptions: pay, upgrade only, demos unlock, cancel', async () => {
  const o = await a.req('POST', '/api/payments/orders', { kind: 'subscription', plan: 'monthly' }); assert.equal(o.body.amount, 49900); assert.equal(o.body.provider, 'mock');
  assert.equal((await a.req('GET', '/api/state')).body.plan, 'free');                      // nothing is active before payment
  assert.equal((await a.req('POST', '/api/payments/verify', { orderId: o.body.orderId })).status, 400); // unpaid orders cannot be verified
  let r = await a.req('POST', '/api/payments/verify', { orderId: o.body.orderId, method: 'UPI', mock: true });
  assert.equal(r.body.state.plan, 'monthly'); assert.equal(r.body.receipt.amount, '\u20b9499'); assert.ok(r.body.state.renew);
  assert.equal((await a.req('POST', '/api/payments/verify', { orderId: o.body.orderId, mock: true })).status, 200); // repeating is harmless
  assert.equal((await a.req('GET', '/api/exercises/demos')).status, 200);
  assert.equal((await buy(a, { kind: 'subscription', plan: 'monthly' })).status, 400);       // same plan again
  r = await buy(a, { kind: 'subscription', plan: 'yearly' }); assert.equal(r.body.state.plan, 'yearly'); assert.equal(r.body.receipt.amount, '\u20b93,999');
  assert.equal((await buy(a, { kind: 'subscription', plan: 'half-yearly' })).status, 400);   // no downgrades
  assert.equal((await buy(a, { kind: 'subscription', plan: 'gold' })).status, 400);
});

test('coaching: server-side price, 10% member discount, slot conflicts, reschedule, cancel', async () => {
  const slot = { kind: 'session', coach: 'a', date: day(3), time: '9:00 AM', focus: 'Build muscle' };
  const o = await a.req('POST', '/api/payments/orders', slot); assert.equal(o.body.amount, 179900);   // 1999 less 10%, a subscriber
  let r = await a.req('POST', '/api/payments/verify', { orderId: o.body.orderId, method: 'Card', mock: true });
  assert.equal(r.body.state.bookings.length, 1); assert.equal(r.body.state.bookings[0].paid, '\u20b91,799');
  const noMember = await b.req('POST', '/api/payments/orders', slot); assert.equal(noMember.status, 403); assert.equal(noMember.body.code, 'membership_required'); // booking is for members
  grantPlan(db, db.prepare('SELECT id FROM users WHERE email=?').get('ben@example.com').id, 'monthly');
  assert.equal((await b.req('POST', '/api/payments/orders', slot)).status, 409);                         // slot already taken
  const o2 = await b.req('POST', '/api/payments/orders', { ...slot, time: '5:00 PM' }); assert.equal(o2.body.amount, 179900); // 1999 less the 10% member discount
  r = await b.req('POST', '/api/payments/verify', { orderId: o2.body.orderId, mock: true }); const bid = r.body.state.bookings[0].id;
  assert.equal((await b.req('PATCH', '/api/bookings/' + bid, { date: day(3), time: '9:00 AM' })).status, 409);
  assert.equal((await b.req('PATCH', '/api/bookings/' + bid, { date: day(4), time: '7:00 PM' })).body.bookings[0].d, day(4));
  assert.equal((await b.req('DELETE', '/api/bookings/' + bid)).body.bookings.length, 0);
  assert.equal((await a.req('POST', '/api/payments/orders', { ...slot, date: day(-5) })).status, 400);  // past dates
  let cx = await a.req('POST', '/api/subscription/cancel'); assert.equal(cx.body.membership.status, 'cancelled'); assert.equal(cx.body.plan, 'yearly'); // cancelling stops renewal; access lasts to the end of the paid period
  assert.equal((await a.req('POST', '/api/subscription/cancel')).status, 400);                         // cannot cancel twice
  assert.equal((await a.req('GET', '/api/exercises/demos')).status, 200);                              // still entitled until the period ends
  db.prepare("UPDATE subscriptions SET expires_at='2020-01-01T00:00:00.000Z'").run();                  // the period ends
  assert.equal((await a.req('GET', '/api/state')).body.plan, 'free'); assert.equal((await a.req('GET', '/api/state')).body.membership.status, 'expired');
  assert.equal((await a.req('GET', '/api/exercises/demos')).status, 200);                              // an expired plan falls back to the free level
  assert.equal((await a.req('GET', '/api/state')).body.access.videoMax, 'Beginner');
});

test('security: cross-site requests, bad signatures, rate limit, public pages', async () => {
  assert.equal((await a.req('PUT', '/api/goal', { goal: 200 }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await new Client().req('POST', '/api/webhooks/razorpay', { event: 'payment.captured' }, { 'x-razorpay-signature': 'x' })).status, 400);
  assert.equal((await new Client().req('POST', '/api/newsletter', { email: 'fan@example.com' })).status, 200);
  assert.equal((await new Client().req('POST', '/api/newsletter', { email: 'bad' })).status, 400);
  assert.equal((await new Client().req('GET', '/healthz')).status, 200);
  assert.equal((await new Client().req('GET', '/../src/config.js')).status, 404);
  const c = new Client(); let last; for (let i = 0; i < 12; i++) last = await c.req('POST', '/api/auth/login', { email: 'x@y.zz', password: 'whatever12' });
  assert.equal(last.status, 429);
});
