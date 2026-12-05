// Events: public list and detail, registration rules (duplicates, capacity, past events), admin control and seed safety.
process.env.TRUST_PROXY = '1';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
const { openDb } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { seedEvents } = await import('../src/events.js');
const { hashPw } = await import('../src/util.js');
const { grantPlan } = await import('./fakes.js');

const db = openDb(':memory:'), srv = http.createServer(createApp(db).handler);
await new Promise((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${srv.address().port}`; after(() => srv.close());
let n = 100;
class Client { ip = '10.9.0.' + (++n); cookie = '';
  async req(method, p, body) { const r = await fetch(base + p, { method, headers: { 'x-forwarded-for': this.ip, ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { j = { text: t }; } return { status: r.status, body: j }; } }
const mk = (email, name, role = 'member') => db.prepare('INSERT INTO users(email,name,pw_hash,role) VALUES(?,?,?,?)').run(email, name, hashPw('password-123'), role);
mk('admin@e.test', 'Ada', 'admin'); mk('mem@e.test', 'Mia'); mk('free@e.test', 'Fay');
grantPlan(db, db.prepare('SELECT id FROM users WHERE email=?').get('mem@e.test').id, 'monthly'); // Mia is a member; Fay stays on the free account
const login = async (email) => { const c = new Client(); assert.equal((await c.req('POST', '/api/auth/login', { email, password: 'password-123' })).status, 200); return c; };
const A = await login('admin@e.test'), M = await login('mem@e.test'), F = await login('free@e.test');

test('events: seeding is safe to repeat and creates real, valid events', () => {
  assert.equal(seedEvents(db), 9); assert.equal(seedEvents(db), 0);
  const rows = db.prepare('SELECT * FROM events').all(); assert.equal(rows.length, 9);
  for (const e of rows) { assert.ok(new Date(e.starts_at) > new Date(), 'starts in the future'); assert.ok(e.title && e.summary && e.body); }
});
test('events: the public list and detail pages work, and the page shell is served', async () => {
  const c = new Client(), l = await c.req('GET', '/api/events'); assert.equal(l.status, 200); assert.equal(l.body.events.length, 9); assert.ok(!('body' in l.body.events[0]));
  const d = await c.req('GET', '/api/events/' + l.body.events[0].slug); assert.equal(d.status, 200); assert.ok(d.body.event.body.length > 20);
  assert.equal((await c.req('GET', '/api/events/not-here')).status, 404);
  assert.equal((await c.req('GET', '/api/events?kind=meetup')).body.events.length, 2);
  for (const p of ['/events', '/events/strength-basics-live-workshop']) { const r = await fetch(base + p); assert.equal(r.status, 200); assert.match(await r.text(), /id="eventsApp"/); }
});
test('events: registering needs a membership (a visitor must log in, a free account must upgrade)', async () => {
  const slug = 'strength-basics-live-workshop', url = `/api/events/${slug}/register`, v = await new Client().req('POST', url, { name: 'Vik', email: 'vik@example.com' });
  assert.equal(v.status, 401); assert.equal(v.body.code, 'login_required');
  const f = await F.req('POST', url, {}); assert.equal(f.status, 403); assert.equal(f.body.code, 'membership_required'); assert.equal(f.body.feature, 'events');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM event_registrations').get().n, 0);
  const cur = (await A.req('GET', '/api/admin/access')).body.rules;
  assert.equal((await A.req('PUT', '/api/admin/access', { ...cur, memberOnly: { ...cur.memberOnly, events: false } })).status, 200); // the admin can open events to everyone
  assert.equal((await F.req('POST', url, {})).status, 200); assert.equal((await F.req('POST', `/api/events/${slug}/cancel`, {})).status, 200);
  assert.equal((await A.req('POST', '/api/admin/access/reset', { confirm: true })).status, 200);                                            // and put the default back
  assert.equal((await F.req('POST', url, {})).status, 403);
});
test('events: registration validates, blocks duplicates and fills capacity once', async () => {
  const c = M, slug = 'strength-basics-live-workshop', url = `/api/events/${slug}/register`;
  assert.equal((await c.req('POST', url, { name: 'A', email: 'bad' })).status, 400);
  const ok = await c.req('POST', url, { name: 'Asha Rao', email: 'Asha@Example.com', phone: '98765 43210' }); assert.equal(ok.status, 200); assert.equal(ok.body.event.registered, 1);
  assert.equal((await c.req('POST', url, { name: 'Asha Rao', email: 'asha@example.com' })).status, 409, 'same email twice');
  db.prepare('UPDATE events SET capacity=2 WHERE slug=?').run(slug);
  assert.equal((await c.req('POST', url, { name: 'Ben', email: 'ben@example.com' })).status, 200);
  const full = await c.req('POST', url, { name: 'Cy', email: 'cy@example.com' }); assert.equal(full.status, 409); assert.match(full.body.error || '', /full/i);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM event_registrations').get().n, 2);
  assert.equal((await c.req('GET', '/api/events/' + slug)).body.event.full, true);
});
test('events: past events cannot be registered for, and members can cancel their own registration', async () => {
  db.prepare("INSERT INTO events(slug,title,kind,summary,starts_at) VALUES('old-one','Old one','workshop','Took place already',?)").run(new Date(Date.now() - 864e5).toISOString());
  assert.equal((await M.req('POST', '/api/events/old-one/register', { name: 'Zed', email: 'zed@example.com' })).status, 400);
  const slug = 'mobility-sunday-reset', r = await M.req('POST', `/api/events/${slug}/register`, { phone: '' }); assert.equal(r.status, 200);
  assert.equal((await M.req('GET', '/api/events/' + slug)).body.event.registeredByMe, true);
  assert.equal((await new Client().req('POST', `/api/events/${slug}/cancel`, {})).status, 401);
  assert.equal((await M.req('POST', `/api/events/${slug}/cancel`, {})).status, 200);
  assert.equal((await M.req('GET', '/api/events/' + slug)).body.event.registeredByMe, false);
});
test('events: only an administrator can manage events and see who registered', async () => {
  for (const [m, p] of [['GET', '/events'], ['POST', '/events'], ['PATCH', '/events/1'], ['DELETE', '/events/1'], ['GET', '/events/1/registrations']]) {
    assert.equal((await new Client().req(m, '/api/admin' + p, m === 'GET' ? undefined : {})).status, 401, 'anonymous ' + p);
    assert.equal((await M.req(m, '/api/admin' + p, m === 'GET' ? undefined : {})).status, 403, 'member ' + p);
  }
  const body = { title: 'Pull-up Clinic', kind: 'workshop', summary: 'Learn your first pull-up.', startsAt: new Date(Date.now() + 5 * 864e5).toISOString(), durationMin: 45, capacity: 10, priceInr: 0, accent: 'sky', status: 'published' };
  assert.equal((await A.req('POST', '/api/admin/events', { ...body, title: 'x' })).status, 400);
  const made = await A.req('POST', '/api/admin/events', body); assert.equal(made.status, 200);
  assert.equal((await A.req('POST', '/api/admin/events', body)).status, 409, 'same address twice');
  assert.equal((await A.req('PATCH', '/api/admin/events/' + made.body.id, { ...body, status: 'cancelled' })).status, 200);
  assert.equal((await M.req('POST', '/api/events/pull-up-clinic/register', { name: 'Q', email: 'q@example.com' })).status, 404, 'cancelled events take no registrations');
  const list = await A.req('GET', '/api/admin/events'); assert.ok(list.body.total >= 7);
  const regs = await A.req('GET', '/api/admin/events/1/registrations'); assert.equal(regs.status, 200); assert.equal(regs.body.rows.length, 2);
});
