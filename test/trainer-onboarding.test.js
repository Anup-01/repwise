process.env.TRUST_PROXY = '1';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
const { openDb } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { hashPw } = await import('../src/util.js');

const db = openDb(':memory:'), srv = http.createServer(createApp(db).handler);
await new Promise((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${srv.address().port}`;
after(() => srv.close());
let n = 100;
class Client { ip = '10.7.0.' + (++n); cookie = '';
  async req(method, p, body) { const r = await fetch(base + p, { method, headers: { 'x-forwarded-for': this.ip, ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { j = { text: t }; } return { status: r.status, body: j }; } }
const mk = (e, name, role = 'member') => Number(db.prepare('INSERT INTO users(email,name,pw_hash,role) VALUES(?,?,?,?)').run(e, name, hashPw('password-123'), role).lastInsertRowid);
const login = async (e) => { const c = new Client(); assert.equal((await c.req('POST', '/api/auth/login', { email: e, password: 'password-123' })).status, 200, e); return c; };
const day = (k = 0) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const buy = async (c, order) => { const o = await c.req('POST', '/api/payments/orders', order); if (o.status !== 200) return o; return c.req('POST', '/api/payments/verify', { orderId: o.body.orderId, method: 'UPI', mock: true }); };
const ok = { confirm: true, reason: 'Testing trainer onboarding' };

mk('admin@o.test', 'Ada Admin', 'admin'); const coachUser = mk('coach@o.test', 'Simran Kaur'), clientId = mk('client@o.test', 'Cleo Client'), otherId = mk('other@o.test', 'Otto Other');
const A = await login('admin@o.test'), CL = await login('client@o.test');

test('a client books an existing coach; when an admin makes someone that trainer, the sessions, meeting link, chat and Pro all show up', async () => {
  assert.equal((await buy(CL, { kind: 'subscription', plan: 'monthly' })).status, 200);
  const b = await buy(CL, { kind: 'session', coach: 'b', date: day(3), time: '9:00 AM', focus: 'Build muscle' }); assert.equal(b.status, 200, JSON.stringify(b.body));
  // before: the coach profile has no login, so nobody can chat as that coach
  assert.equal(db.prepare("SELECT user_id FROM coaches WHERE id='b'").get().user_id, null);

  // admin picks the existing profile while promoting
  const r = await A.req('POST', `/api/admin/users/${coachUser}/role`, { role: 'trainer', coachId: 'b', ...ok }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.trainerId, 'b'); assert.equal(r.body.linkedExisting, true);
  assert.equal(db.prepare("SELECT user_id,active FROM coaches WHERE id='b'").get().user_id, coachUser);
  const T = await login('coach@o.test');

  // the trainer dashboard: the client's session is there, and Pro shows
  const me = (await T.req('GET', '/api/state')).body; assert.equal(me.tier, 'pro'); assert.equal(me.plan, 'yearly');
  const up = (await T.req('GET', `/api/admin/bookings?status=upcoming&from=${day()}&to=${day(60)}&pageSize=100`)).body.rows; assert.equal(up.length, 1); assert.equal(up[0].member, 'Cleo Client'); assert.equal(up[0].coach_id, 'b');
  const clients = (await T.req('GET', '/api/admin/users?pageSize=100')).body.rows; assert.deepEqual(clients.map((c) => c.name), ['Cleo Client']);

  // the trainer pastes a meeting link; the client sees it on their own dashboard
  assert.equal((await T.req('PATCH', `/api/admin/bookings/${up[0].id}`, { meetingUrl: 'http://insecure.example/x' })).status, 400);
  assert.equal((await T.req('PATCH', `/api/admin/bookings/${up[0].id}`, { meetingUrl: 'https://meet.example.com/abc-defg' })).status, 200);
  const cs = (await CL.req('GET', '/api/state')).body.bookings.find((x) => x.id === up[0].id); assert.equal(cs.m, 'https://meet.example.com/abc-defg');
  assert.equal((await T.req('GET', `/api/admin/bookings?status=upcoming&from=${day()}&to=${day(60)}`)).body.rows[0].meeting_url, 'https://meet.example.com/abc-defg');

  // messages work both ways right after the role change
  const list = (await T.req('GET', '/api/chat/conversations')).body.rows; assert.equal(list.length, 1); assert.equal(list[0].as, 'trainer'); assert.equal(list[0].open, true);
  assert.equal((await T.req('POST', `/api/chat/conversations/${list[0].id}/messages`, { body: 'See you on the call!' })).status, 200);
  const cl = (await CL.req('GET', '/api/chat/conversations')).body.rows; assert.equal(cl[0].unread, 1); assert.equal((await CL.req('POST', `/api/chat/conversations/${cl[0].id}/messages`, { body: 'Thanks coach' })).status, 200);
  assert.equal((await T.req('GET', '/api/chat/unread')).body.count, 1);
});

test('chat keeps working for a trainer whose public profile is switched off', async () => {
  db.prepare("UPDATE coaches SET active=0 WHERE id='b'").run();
  const T = await login('coach@o.test'), list = (await T.req('GET', '/api/chat/conversations')).body.rows; assert.equal(list.length, 1);
  assert.equal((await T.req('POST', `/api/chat/conversations/${list[0].id}/messages`, { body: 'Still here' })).status, 200);
  db.prepare("UPDATE coaches SET active=1 WHERE id='b'").run();
});

test('an admin assignment opens a chat even before any session, and unassigning closes it for new messages', async () => {
  const O = await login('other@o.test'); assert.equal((await O.req('GET', '/api/chat/conversations')).body.rows.length, 0);
  assert.equal((await A.req('POST', `/api/admin/users/${otherId}/trainer`, { coachId: 'b' })).status, 200);
  const rows = (await O.req('GET', '/api/chat/conversations')).body.rows; assert.equal(rows.length, 1); assert.equal(rows[0].as, 'member'); assert.equal(rows[0].open, true); assert.equal(rows[0].peer.name, 'Simran Kaur');
  assert.equal((await O.req('POST', `/api/chat/conversations/${rows[0].id}/messages`, { body: 'Hi coach, I was assigned to you' })).status, 200);
  const T = await login('coach@o.test'), tr = (await T.req('GET', '/api/chat/conversations')).body.rows; assert.equal(tr.length, 2); assert.ok(tr.some((r) => r.peer.name === 'Otto Other' && r.unread === 1));
  assert.equal((await A.req('POST', `/api/admin/users/${otherId}/trainer`, { coachId: null })).status, 200);
  assert.equal((await O.req('POST', `/api/chat/conversations/${rows[0].id}/messages`, { body: 'anyone there?' })).status, 403);
});

test('a new trainer with no matching profile gets a fresh one that clients can book at once', async () => {
  const fresh = mk('new@o.test', 'Nina Newcoach'); const r = await A.req('POST', `/api/admin/users/${fresh}/role`, { role: 'trainer', ...ok }); assert.equal(r.status, 200); assert.equal(r.body.linkedExisting, false);
  assert.equal(db.prepare('SELECT active FROM coaches WHERE id=?').get(r.body.trainerId).active, 1);
  assert.ok((await new Client().req('GET', '/api/coaches')).body.some((c) => c.id === r.body.trainerId));
  const b = await buy(CL, { kind: 'session', coach: r.body.trainerId, date: day(4), time: '9:00 AM', focus: 'Build muscle' }); assert.equal(b.status, 200, JSON.stringify(b.body));
  const N = await login('new@o.test'); assert.equal((await N.req('GET', `/api/admin/bookings?status=upcoming&from=${day()}&to=${day(60)}`)).body.rows.length, 1);
  // a profile that belongs to someone else cannot be taken
  const other = mk('x@o.test', 'Xavier X'); assert.equal((await A.req('POST', `/api/admin/users/${other}/role`, { role: 'trainer', coachId: 'b', ...ok })).status, 400);
  assert.equal(db.prepare('SELECT role FROM users WHERE id=?').get(other).role, 'member', 'nothing changed after the refusal');
});

test('a paid plan that already runs longer than a year is kept, not replaced by the free year', async () => {
  const p = mk('paid@o.test', 'Paula Paid'), now = new Date(), end = new Date(now.getTime() + 500 * 864e5);
  db.prepare("INSERT INTO subscriptions(user_id,plan,started_at,expires_at,status,pay,source) VALUES(?,?,?,?,'active','{}','payment')").run(p, 'yearly', now.toISOString(), end.toISOString());
  assert.equal((await A.req('POST', `/api/admin/users/${p}/role`, { role: 'trainer', ...ok })).status, 200);
  const s = db.prepare('SELECT source,expires_at FROM subscriptions WHERE user_id=?').get(p); assert.equal(s.source, 'payment'); assert.equal(s.expires_at, end.toISOString());
});

test('migration 16: trainers that already exist get a working profile and a free year, once', async () => {
  const { migrate } = await import('../src/migrations.js');
  const t = mk('old@o.test', 'Olga Old', 'trainer'); db.prepare("INSERT INTO coaches(id,name,speciality,price,tags,bio,qualifications,active,user_id) VALUES('told','Olga Old','Personal training',999,'[]','','',0,?)").run(t);
  db.prepare('DELETE FROM schema_migrations WHERE version=16').run(); migrate(db);
  assert.equal(db.prepare("SELECT active FROM coaches WHERE id='told'").get().active, 1);
  const s = db.prepare('SELECT plan,source,status FROM subscriptions WHERE user_id=?').get(t); assert.deepEqual({ ...s }, { plan: 'yearly', source: 'admin', status: 'active' });
  const first = db.prepare('SELECT expires_at FROM subscriptions WHERE user_id=?').get(t).expires_at; db.prepare('DELETE FROM schema_migrations WHERE version=16').run(); migrate(db);
  assert.equal(db.prepare('SELECT expires_at FROM subscriptions WHERE user_id=?').get(t).expires_at, first, 'a trainer who already has a plan is not given another');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM subscription_events WHERE user_id=?").get(t).n, 1);
});
