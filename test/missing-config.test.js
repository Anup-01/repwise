import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync } from 'node:child_process';

// Production mode with no payment, Google or email credentials: nothing may pretend to work.
Object.assign(process.env, { NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(40), TRUST_PROXY: '1' });
for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'RESEND_API_KEY', 'MAIL_FROM', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'TOKEN_ENCRYPTION_KEY']) delete process.env[k];
const { openDb } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const db = openDb(':memory:'), app = createApp(db), srv = http.createServer(app.handler);
await new Promise((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${srv.address().port}`;
after(() => srv.close());
let ipn = 0;
class Client { cookie = ''; ip = '10.2.0.' + ipn++; async req(method, path, body, headers = {}) { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie, 'x-forwarded-for': this.ip, ...headers }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; return { status: r.status, body: await r.json().catch(() => ({})) }; } }
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

test('payments: nothing is delivered and no mock mode exists in production', async () => {
  const u = new Client(); await u.req('POST', '/api/auth/signup', { name: 'Nora', email: 'nora@x.test', password: 'password-123' });
  let r = await u.req('POST', '/api/payments/orders', { kind: 'subscription', plan: 'monthly' }); assert.equal(r.status, 503); assert.match(r.body.error, /not configured/i);
  const slots = (await u.req('GET', '/api/coaches/a/slots?from=' + day(3))).body.slots; assert.ok(slots.length);
  r = await u.req('POST', '/api/payments/orders', { kind: 'session', coach: 'a', start: slots[0].start, focus: 'Build muscle' }); assert.equal(r.status, 503);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM bookings WHERE status='pending'").get().n, 0, 'no slot is held for a payment that cannot happen');
  assert.equal((await u.req('POST', '/api/payments/verify', { orderId: 'mock_x', mock: true })).status, 404);
  assert.equal((await u.req('GET', '/api/state')).body.plan, 'free');
  assert.equal((await u.req('GET', '/api/policies')).status, 200, 'policies are still shown');
});

test('webhooks cannot be accepted without a configured secret', async () => {
  const raw = JSON.stringify({ event: 'payment.captured', payload: {} });
  for (const sig of ['', 'a'.repeat(64)]) assert.equal((await fetch(base + '/api/webhooks/razorpay', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig }, body: raw })).status, 400);
});

test('Google: not configured is reported clearly; sessions wait for a link instead of inventing one', async () => {
  const a = new Client(); await a.req('POST', '/api/auth/signup', { name: 'Ada', email: 'ada@x.test', password: 'password-123' }); db.prepare("UPDATE users SET role='admin' WHERE email='ada@x.test'").run();
  const st = (await a.req('GET', '/api/admin/google/status')).body; assert.equal(st.configured, false); assert.equal(st.connected, false);
  const c = await a.req('POST', '/api/admin/google/connect'); assert.equal(c.status, 400); assert.match(c.body.error, /GOOGLE_CLIENT_ID/);
  assert.equal((await a.req('POST', '/api/admin/google/check')).status, 400);
  const m = new Client(); await m.req('POST', '/api/auth/signup', { name: 'Mia', email: 'mia@x.test', password: 'password-123' }); const mid = db.prepare("SELECT id FROM users WHERE email='mia@x.test'").get().id;
  const log = []; const real = console.log; console.log = (...x) => log.push(x.join(' '));
  const b = await a.req('POST', '/api/admin/bookings', { userId: mid, coach: 'a', date: day(5), time: '5:00 PM', focus: 'Get stronger' }); assert.equal(b.status, 200);
  await app.jobs.runOnce(new Date(Date.now() + 5000)); console.log = real;
  const row = db.prepare('SELECT * FROM bookings WHERE id=?').get(b.body.id); assert.equal(row.meeting_status, 'pending'); assert.equal(row.meeting_url, null); assert.equal(row.calendar_event_id, null); assert.match(row.meeting_error, /not connected/i);
  const view = (await m.req('GET', '/api/state')).body.bookings[0]; assert.equal(view.m, null); assert.equal(view.ms, 'pending');
  assert.equal(log.some((l) => l.includes('[dev mail]')), false, 'email contents are never printed in production');
  const ob = db.prepare("SELECT status,attempts,last_error FROM email_outbox WHERE to_email='mia@x.test'").get(); assert.equal(ob.status, 'pending'); assert.ok(ob.attempts >= 1); assert.match(ob.last_error, /not accept/i, 'with no email provider the message waits and is retried; it is not reported as sent');
  // the member (or a coach) can still be given a link by hand
  assert.equal((await a.req('PATCH', `/api/admin/bookings/${b.body.id}`, { meetingUrl: 'https://zoom.us/j/123456789' })).status, 200); assert.equal((await m.req('GET', '/api/state')).body.bookings[0].m, 'https://zoom.us/j/123456789');
});

test('startup refuses an unsafe production configuration', () => {
  const run = (env) => spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./src/config.js')"], { env: { PATH: process.env.PATH, NODE_ENV: 'production', ...env }, cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8' });
  assert.match(run({}).stderr, /SESSION_SECRET/);
  assert.match(run({ SESSION_SECRET: 'y'.repeat(40), GOOGLE_CLIENT_ID: 'x' }).stderr, /TOKEN_ENCRYPTION_KEY/);
  assert.equal(run({ SESSION_SECRET: 'y'.repeat(40) }).status, 0);
});
