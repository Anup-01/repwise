// Training programs and paid events: server-side pricing, payment-gated enrolment, duplicates, capacity refunds and the dashboard state.
process.env.TRUST_PROXY = '1';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
const { openDb } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { seedEvents } = await import('../src/events.js');
const { seedPrograms, programPaise, nextMonday } = await import('../src/programs.js');
const { hashPw } = await import('../src/util.js');
const { grantPlan } = await import('./fakes.js');

const db = openDb(':memory:'), app = createApp(db), srv = http.createServer(app.handler);
await new Promise((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${srv.address().port}`; after(() => srv.close());
let n = 200;
class Client { ip = '10.8.0.' + (++n); cookie = '';
  async req(method, p, body) { const r = await fetch(base + p, { method, headers: { 'x-forwarded-for': this.ip, ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { j = { text: t }; } return { status: r.status, body: j }; } }
const mk = (email, name) => db.prepare('INSERT INTO users(email,name,pw_hash) VALUES(?,?,?)').run(email, name, hashPw('password-123'));
mk('a@p.test', 'Asha'); mk('b@p.test', 'Bo'); mk('c@p.test', 'Cy');
const login = async (email) => { const c = new Client(); assert.equal((await c.req('POST', '/api/auth/login', { email, password: 'password-123' })).status, 200); return c; };
const A = await login('a@p.test'), B = await login('b@p.test'), C = await login('c@p.test');
seedEvents(db); seedPrograms(db);
const idOf = (e) => db.prepare('SELECT id FROM users WHERE email=?').get(e).id;
grantPlan(db, idOf('a@p.test'), 'half-yearly'); // Asha is a member. Bo gets a plan later in the file; Cy stays free until the free-account test has run.
const buy = async (c, order) => { const o = await c.req('POST', '/api/payments/orders', order); if (o.status !== 200) return { o }; return { o, v: await c.req('POST', '/api/payments/verify', { orderId: o.body.orderId, mock: true, method: 'UPI' }) }; };

test('programs: seeded, listed with prices and pictures, and the page data is public', async () => {
  assert.equal(db.prepare('SELECT COUNT(*) n FROM programs').get().n, 6); assert.equal(seedPrograms(db), 0);
  const l = await new Client().req('GET', '/api/programs'); assert.equal(l.status, 200); assert.equal(l.body.programs.length, 6);
  for (const p of l.body.programs) { assert.ok(p.title && p.summary && p.image.startsWith('/img/programs/') && p.priceInr > 0 && p.coach && p.coach.name); assert.equal(p.enrolled, false); }
  const d = await new Client().req('GET', '/api/programs/strength-foundations'); assert.equal(d.status, 200); assert.ok(d.body.program.body.length > 50);
  assert.equal((await new Client().req('GET', '/api/programs/nope')).status, 404);
  assert.equal(programPaise(1000, 10), 90000); assert.equal(programPaise(1000, 0), 100000);
  assert.match(nextMonday(new Date('2026-11-25T10:00:00Z')), /^2026-11-30$/);
});
test('programs and events: a free account cannot enrol or buy a ticket, a visitor must log in', async () => {
  for (const order of [{ kind: 'program', slug: 'strength-foundations' }, { kind: 'event', slug: 'plan-builder-masterclass', name: 'Cy Doe', email: 'c@p.test' }, { kind: 'session', coach: 'a', date: '2030-01-01', time: '9:00 AM', focus: 'Build muscle' }]) {
    const r = await C.req('POST', '/api/payments/orders', order); assert.equal(r.status, 403, order.kind); assert.equal(r.body.code, 'membership_required'); assert.equal(r.body.feature, { program: 'programs', event: 'events', session: 'coaching' }[order.kind]);
  }
  assert.equal(db.prepare('SELECT COUNT(*) n FROM payments').get().n, 0, 'nothing was created for a refused order');
  assert.equal((await C.req('GET', '/api/programs/strength-foundations')).status, 200); // the programme pages stay public so people can see what they would get
  grantPlan(db, idOf('c@p.test'), 'monthly');
});
test('programs: paying enrols the member, once, at a price the server decides', async () => {
  assert.equal((await new Client().req('POST', '/api/payments/orders', { kind: 'program', slug: 'strength-foundations' })).status, 401, 'login needed');
  assert.equal((await A.req('POST', '/api/payments/orders', { kind: 'program', slug: 'nope' })).status, 404);
  const o = await A.req('POST', '/api/payments/orders', { kind: 'program', slug: 'strength-foundations', amount: 1 }); assert.equal(o.status, 200); assert.equal(o.body.amount, programPaise(2999, 10), 'the browser cannot set the price (a member gets the plan discount)');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM program_enrollments').get().n, 0, 'not enrolled before payment is verified');
  assert.equal((await A.req('POST', '/api/payments/verify', { orderId: o.body.orderId })).status, 400, 'no proof, no enrolment');
  const v = await A.req('POST', '/api/payments/verify', { orderId: o.body.orderId, mock: true, method: 'UPI' }); assert.equal(v.status, 200);
  assert.equal(v.body.state.myPrograms.length, 1); assert.equal(v.body.state.myPrograms[0].slug, 'strength-foundations'); assert.match(v.body.state.myPrograms[0].startsOn, /^\d{4}-\d\d-\d\d$/);
  assert.equal((await A.req('POST', '/api/payments/verify', { orderId: o.body.orderId, mock: true })).status, 200, 'verify twice is safe');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM program_enrollments').get().n, 1);
  assert.equal((await A.req('POST', '/api/payments/orders', { kind: 'program', slug: 'strength-foundations' })).status, 409, 'cannot buy twice');
  assert.equal((await A.req('GET', '/api/programs')).body.programs.find((p) => p.slug === 'strength-foundations').enrolled, true);
});
test('programs: a Pro member gets the plan discount', async () => {
  const uid = db.prepare("SELECT id FROM users WHERE email='b@p.test'").get().id, plan = db.prepare("SELECT id,coaching_discount_pct d FROM billing_plans WHERE tier='pro' AND coaching_discount_pct>0 LIMIT 1").get();
  db.prepare("INSERT INTO subscriptions(user_id,plan,started_at,expires_at,status,source) VALUES(?,?,?,?,'active','payment')").run(uid, plan.id, new Date().toISOString(), new Date(Date.now() + 30 * 864e5).toISOString());
  const o = await B.req('POST', '/api/payments/orders', { kind: 'program', slug: 'mobility-back-care' }); assert.equal(o.status, 200); assert.equal(o.body.amount, programPaise(1999, plan.d));
  assert.ok(o.body.amount < 199900);
});
test('paid events: free registration is refused, payment registers the member, capacity and duplicates are enforced', async () => {
  const slug = 'plan-builder-masterclass';
  const d = await new Client().req('GET', '/api/events/' + slug); assert.equal(d.body.event.priceInr, 199); assert.match(d.body.event.image, /^\/img\/events\//);
  assert.equal((await C.req('POST', `/api/events/${slug}/register`, { name: 'Cy Doe', email: 'c@p.test' })).status, 400, 'cannot skip payment');
  assert.equal((await new Client().req('POST', '/api/payments/orders', { kind: 'event', slug, name: 'X Y', email: 'x@y.test' })).status, 401);
  assert.equal((await C.req('POST', '/api/payments/orders', { kind: 'event', slug, name: 'C', email: 'bad' })).status, 400);
  assert.equal((await C.req('POST', '/api/payments/orders', { kind: 'event', slug: 'mobility-sunday-reset', name: 'Cy Doe', email: 'c@p.test' })).status, 400, 'free events do not use checkout');
  const r = await buy(C, { kind: 'event', slug, name: 'Cy Doe', email: 'c@p.test', phone: '98765 43210' }); assert.equal(r.o.body.amount, 19900); assert.equal(r.v.status, 200);
  assert.equal(r.v.body.state.myEvents.length, 1); assert.equal(r.v.body.state.myEvents[0].slug, slug);
  assert.equal((await C.req('GET', '/api/events/' + slug)).body.event.registeredByMe, true);
  assert.equal((await C.req('POST', '/api/payments/orders', { kind: 'event', slug, name: 'Cy Doe', email: 'c@p.test' })).status, 409, 'already registered');
  // the last place goes to someone else while a second member is paying: that payment is refunded, not registered
  db.prepare('UPDATE events SET capacity=2 WHERE slug=?').run(slug);
  const o1 = await A.req('POST', '/api/payments/orders', { kind: 'event', slug, name: 'Asha', email: 'a@p.test' }); assert.equal(o1.status, 200);
  const o2 = await B.req('POST', '/api/payments/orders', { kind: 'event', slug, name: 'Bo', email: 'b@p.test' }); assert.equal(o2.status, 200);
  assert.equal((await A.req('POST', '/api/payments/verify', { orderId: o1.body.orderId, mock: true })).status, 200);
  const late = await B.req('POST', '/api/payments/verify', { orderId: o2.body.orderId, mock: true }); assert.equal(late.status, 409); assert.match(late.body.error, /refund/i);
  assert.equal(db.prepare("SELECT status FROM payments WHERE order_id=?").get(o2.body.orderId).status, 'needs_refund');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM event_registrations WHERE event_id=(SELECT id FROM events WHERE slug=?)').get(slug).n, 2);
});
