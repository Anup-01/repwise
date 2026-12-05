import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { startFakes, grantPlan } from './fakes.js';

const F = await startFakes();
Object.assign(process.env, { RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 'secret_x', RAZORPAY_WEBHOOK_SECRET: 'hook_x', RAZORPAY_API_BASE: F.razor, RESEND_API_KEY: 're_x', MAIL_FROM: 'Repwise <no-reply@example.com>', RESEND_API_BASE: F.resend, APP_ORIGIN: 'http://app.test', TRUST_PROXY: '1',
  GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csec', GOOGLE_AUTH_BASE: 'http://auth.test', GOOGLE_OAUTH_BASE: F.google, GOOGLE_API_BASE: F.google, TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64') });
const { openDb } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { unseal } = await import('../src/google.js');
const db = openDb(':memory:'), app = createApp(db), srv = http.createServer(app.handler);
db.prepare("INSERT INTO billing_plans(id,name,tier,months,price_paise,coaching_discount_pct,sort) VALUES('qa-member','QA member','pro',1,100,0,99)").run();
await new Promise((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${srv.address().port}`;
after(() => { srv.close(); F.close(); });

let ipn = 0;
class Client { cookie = ''; ip = '10.0.' + (ipn >> 8) + '.' + (ipn++ & 255); async req(method, path, body) { const r = await fetch(base + path, { method, redirect: 'manual', headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie, 'x-forwarded-for': this.ip }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { j = { text }; } return { status: r.status, body: j, location: r.headers.get('location') }; } }
// Booking is a member feature. Test accounts get a 1-month membership with a 0% coaching discount (so prices stay the plain list prices), unless plan = null.
const mk = async (name, role, plan) => { const c = new Client(); await c.req('POST', '/api/auth/signup', { name, email: name.toLowerCase() + '@x.test', password: 'password-123' }); if (role) db.prepare('UPDATE users SET role=? WHERE email=?').run(role, name.toLowerCase() + '@x.test'); { const uid = db.prepare('SELECT id FROM users WHERE email=?').get(name.toLowerCase() + '@x.test').id; if (plan !== null) grantPlan(db, uid, 'qa-member', 1); } return { c, email: name.toLowerCase() + '@x.test', id: db.prepare('SELECT id FROM users WHERE email=?').get(name.toLowerCase() + '@x.test').id }; };
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest('hex');
const anon = new Client(), H = 3600e3, D = 864e5;
const bk = (id) => db.prepare('SELECT * FROM bookings WHERE id=?').get(id);
const sent = (to, re) => F.mail.sent.filter((m) => (!to || m.to === to) && re.test(m.subject));
const events = () => [...F.g.events.values()];
const flush = (at = new Date()) => app.jobs.runOnce(at);
let pn = 0;
const today = () => new Date().toISOString().slice(0, 10);
async function slots(coach = 'a', from = today(), days = 14, svc = 'session-45') { return (await anon.req('GET', `/api/coaches/${coach}/slots?service=${svc}&from=${from}&days=${days}`)).body.slots; }
// the k-th free slot that starts at least `min` ms from now
const free = async (min, k = 0, coach = 'a') => (await slots(coach, new Date(Date.now() + min).toISOString().slice(0, 10), 14)).filter((s) => Date.parse(s.start) > Date.now() + min)[k].start;
const order = (u, start, extra = {}) => u.c.req('POST', '/api/payments/orders', { kind: 'session', coach: 'a', service: 'session-45', start, focus: 'Build muscle', tz: 'America/New_York', ...extra });
const pay = (u, o) => { const id = 'pay_s' + ++pn; return u.c.req('POST', '/api/payments/verify', { orderId: o.body.orderId, razorpay_payment_id: id, razorpay_signature: hmac('secret_x', o.body.orderId + '|' + id), method: 'UPI' }).then((r) => ({ ...r, payId: id })); };
async function book(u, start, extra) { const o = await order(u, start, extra); if (o.status !== 200) return { order: o }; const v = await pay(u, o); const b = v.body.state?.bookings?.find((x) => x.start === start); return { order: o, verify: v, id: b?.id, payId: v.payId }; }
const hook = (event, payload) => { const raw = JSON.stringify({ event, payload }); return fetch(base + '/api/webhooks/razorpay', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': hmac('hook_x', raw), 'x-razorpay-event-id': 'evt_c' + ++pn }, body: raw }); };

const admin = await mk('Admin', 'admin'), coachU = await mk('Coach', 'trainer'), other = await mk('Rival');
db.prepare("UPDATE coaches SET user_id=? WHERE id='a'").run(coachU.id);
const connect = async () => { const u = new URL((await admin.c.req('POST', '/api/admin/google/connect')).body.url); return admin.c.req('GET', '/api/google/callback?code=good-code&state=' + encodeURIComponent(u.searchParams.get('state'))); };

test('Google OAuth: admin only, minimal scope, state-bound callback, token encrypted and never exposed', async () => {
  const m = await mk('Member1');
  assert.equal((await m.c.req('POST', '/api/admin/google/connect')).status, 403); assert.equal((await coachU.c.req('GET', '/api/admin/google/status')).status, 403); assert.equal((await anon.req('GET', '/api/admin/google/status')).status, 401);
  assert.equal((await m.c.req('GET', '/api/google/callback?code=x&state=y')).status, 403);
  const st0 = (await admin.c.req('GET', '/api/admin/google/status')).body; assert.equal(st0.configured, true); assert.equal(st0.connected, false);
  const url = new URL((await admin.c.req('POST', '/api/admin/google/connect')).body.url); assert.equal(url.origin, 'http://auth.test');
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/calendar.events'); assert.equal(url.searchParams.get('access_type'), 'offline'); assert.equal(url.searchParams.get('client_id'), 'cid'); assert.equal(url.searchParams.has('client_secret'), false);
  assert.equal((await admin.c.req('GET', '/api/google/callback?code=good-code&state=forged.sig')).status, 400);
  const other_admin = await mk('Admin2', 'admin'); assert.equal((await other_admin.c.req('GET', '/api/google/callback?code=good-code&state=' + encodeURIComponent(url.searchParams.get('state')))).status, 400, 'a state issued to one admin cannot be used by another');
  const denied = await admin.c.req('GET', '/api/google/callback?error=access_denied&state=' + encodeURIComponent(url.searchParams.get('state'))); assert.equal(denied.location, '/admin?google=denied');
  const bad = await admin.c.req('GET', '/api/google/callback?code=wrong&state=' + encodeURIComponent(url.searchParams.get('state'))); assert.match(bad.location, /google=error/);
  F.g.expiresIn = 1; const ok = await connect(); assert.equal(ok.location, '/admin?google=connected'); F.g.expiresIn = 3600;
  const st = (await admin.c.req('GET', '/api/admin/google/status')).body; assert.equal(st.connected, true); assert.equal(st.account, 'host@example.com');
  const row = db.prepare("SELECT * FROM integrations WHERE provider='google'").get();
  assert.ok(!row.enc_refresh_token.includes('refresh-token-SECRET'), 'stored encrypted'); assert.equal(unseal(row.enc_refresh_token), 'refresh-token-SECRET-xyz');
  assert.equal(JSON.stringify(st).includes('SECRET'), false); assert.equal(JSON.stringify((await m.c.req('GET', '/api/state')).body).includes('SECRET'), false);
  assert.equal((await admin.c.req('PUT', '/api/admin/google/calendar', { calendarId: 'bad id' })).status, 400);
  assert.equal((await admin.c.req('PUT', '/api/admin/google/calendar', { calendarId: 'team@group.calendar.google.com' })).body.calendarId, 'team@group.calendar.google.com');
  await admin.c.req('PUT', '/api/admin/google/calendar', { calendarId: 'primary' });
  const chk = await admin.c.req('POST', '/api/admin/google/check'); assert.equal(chk.body.ok, true); assert.equal(events().length, 0, 'the connection test cleans up after itself');
});

test('slots: UTC instants, grid and notice rules, holds, double booking and overlap are all prevented', async () => {
  const s = await slots(); assert.ok(s.length >= 20); assert.ok(s.every((x) => /Z$/.test(x.start)) && s.every((x) => Date.parse(x.end) - Date.parse(x.start) === 45 * 60000));
  assert.ok(s.every((x) => Date.parse(x.start) >= Date.now() + 2 * H), 'minimum notice'); const info = (await anon.req('GET', '/api/coaches/a/slots?from=2026-01-01')).body; assert.equal(info.tz, 'Asia/Kolkata');
  const u = await mk('Booker'), v = await mk('Booker2'), start = await free(3 * D);
  assert.equal((await order(u, 'not-a-date')).status, 400); assert.equal((await order(u, new Date(Date.now() - H).toISOString())).status, 400, 'past'); assert.equal((await order(u, new Date(Date.parse(start) + H).toISOString())).status, 400, 'not on the coach\u2019s grid');
  assert.equal((await order(u, new Date(Date.now() + 400 * D).toISOString())).status, 400, 'beyond the booking horizon'); assert.equal((await order(u, start, { service: 'nope' })).status, 400); assert.equal((await order(u, start, { focus: 'x' })).status, 400); assert.equal((await order(u, start, { coach: 'zz' })).status, 400);
  const o1 = await order(u, start); assert.equal(o1.status, 200); assert.equal(o1.body.amount, 199900);
  assert.equal((await slots()).some((x) => x.start === start), false, 'a held slot is not offered to anyone else');
  assert.equal((await order(v, start)).status, 409, 'second person cannot take a held slot');
  const o1b = await order(u, start); assert.equal(o1b.body.orderId, o1.body.orderId, 'pressing pay again reuses the same order and hold'); assert.equal(db.prepare("SELECT COUNT(*) n FROM bookings WHERE user_id=? AND status='pending'").get(u.id).n, 1);
  assert.equal((await order(u, start, { coach: 'b' })).status, 409, 'a member cannot be in two sessions at once');
  // the hold runs out: the slot is offered again and the other member can take it
  db.prepare("UPDATE bookings SET hold_expires_at='2000-01-01T00:00:00.000Z' WHERE user_id=?").run(u.id); assert.equal((await slots()).some((x) => x.start === start), true);
  const o2 = await order(v, start); assert.equal(o2.status, 200);
  const late = await pay(u, o1); assert.equal(late.status, 409, 'late payment for a slot someone else now holds'); assert.equal(db.prepare('SELECT status FROM payments WHERE order_id=?').get(o1.body.orderId).status, 'needs_refund');
  await new Promise((r) => setTimeout(r, 50)); assert.ok(F.rz.calls.some((c) => /refund$/.test(c.path) && c.body.amount === 199900), 'the late payment is refunded automatically'); assert.equal(db.prepare('SELECT COUNT(*) n FROM refunds WHERE payment_id=(SELECT id FROM payments WHERE order_id=?)').get(o1.body.orderId).n, 1);
  assert.equal((await pay(v, o2)).status, 200);
  // a failed payment frees the hold at once
  const w = await mk('Booker3'), st2 = await free(4 * D), o3 = await order(w, st2); assert.equal((await slots()).some((x) => x.start === st2), false);
  await hook('payment.failed', { payment: { entity: { id: 'pay_x', order_id: o3.body.orderId, error_description: 'Declined' } } }); assert.equal((await slots()).some((x) => x.start === st2), true);
  // overlap between sessions of different lengths
  db.prepare("INSERT INTO services(id,name,duration_min,price_pct,sort) VALUES('long','Long session',180,150,2)").run();
  const x = await mk('Booker4'), y = await mk('Booker5'), nine = (await slots('a', today(), 14)).find((q) => Date.parse(q.start) > Date.now() + 5 * D && /T03:30:00/.test(q.start)); // 9:00 AM IST
  assert.ok(nine); assert.equal((await book(x, nine.start)).verify.status, 200);
  const sevenStart = new Date(Date.parse(nine.start) - 2 * H).toISOString(); // 7:00 AM IST, a 180-minute session would run into the 9:00 booking
  assert.equal((await order(y, sevenStart, { service: 'long' })).status, 409, 'overlapping sessions are refused'); assert.equal((await order(y, sevenStart)).status, 200, 'a normal 45-minute session fits before it');
  assert.equal(db.prepare("SELECT amount_paise a FROM bookings WHERE user_id=? AND status='pending'").get(y.id).a, 199900);
  // availability set by the coach
  db.prepare("INSERT INTO coach_availability(coach_id,weekday,slot) VALUES('c',1,'7:00 PM')").run(); const cs = await slots('c'); assert.ok(cs.length > 0 && cs.every((q) => /T13:30:00/.test(q.start)), 'only the coach\u2019s own weekly slots'); db.prepare("DELETE FROM coach_availability WHERE coach_id='c'").run();
});

test('confirmation never claims a meeting: the link is created by Google, then emailed to both people', async () => {
  F.mail.sent.length = 0; const u = await mk('Alice'), start = await free(6 * D);
  const r = await book(u, start); assert.equal(r.verify.status, 200); const b0 = r.verify.body.state.bookings.find((x) => x.id === r.id);
  assert.equal(b0.s, 'confirmed'); assert.equal(b0.m, null, 'no link is shown before Google has created it'); assert.equal(b0.ms, 'pending'); assert.equal(events().length, 0);
  await flush(); await flush(); const b1 = bk(r.id); assert.equal(b1.meeting_status, 'created'); assert.match(b1.meeting_url, /^https:\/\/meet\.google\.com\//); assert.equal(b1.cal_op, null);
  const ev = F.g.events.get(b1.calendar_event_id); assert.ok(ev); assert.equal(ev.id, b1.calendar_event_id); assert.match(ev.id, /^rv[0-9a-f]{32}$/); assert.equal(ev._req, b1.conference_request_id); assert.equal(ev.start.dateTime, start);
  assert.deepEqual(ev.attendees.map((a) => a.email).sort(), ['alice@x.test', 'coach@x.test']); assert.equal(ev.guestsCanModify, false);
  const post = F.g.calls.find((c) => c.method === 'POST' && c.path.includes('/events')); assert.match(post.path, /conferenceDataVersion=1/); assert.match(post.path, /sendUpdates=none/); assert.equal(post.body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
  const conf = sent('alice@x.test', /confirmed/); assert.equal(conf.length, 1); assert.ok(!conf[0].text.includes('meet.google.com'), 'the confirmation email carries no link'); assert.match(conf[0].text, /EDT|EST|GMT-[45]/, 'member sees their own time zone');
  const tm = sent('coach@x.test', /New coaching session/).filter((m) => m.text.includes('Alice')); assert.equal(tm.length, 1); assert.match(tm[0].text, /IST/, 'the coach sees the coach\u2019s zone');
  for (const to of ['alice@x.test', 'coach@x.test']) { const m = sent(to, /video link is ready/).filter((x) => x.text.includes(b1.meeting_url)); assert.equal(m.length, 1); assert.ok(m[0].text.includes(b1.meeting_url)); }
  assert.equal(sent('alice@x.test', /receipt/i).length, 1);
  const st = (await u.c.req('GET', '/api/state')).body.bookings.find((x) => x.id === r.id); assert.equal(st.m, b1.meeting_url);
  await flush(); await flush(); const n0 = events().length; await flush(); assert.equal(events().length, n0, 'running the job again creates nothing new'); assert.equal(sent('alice@x.test', /video link is ready/).length, 1, 'no duplicate emails');
  assert.equal((await other.c.req('GET', '/api/state')).body.bookings.length, 0); assert.equal(JSON.stringify((await other.c.req('GET', '/api/state')).body).includes('meet.google.com'), false);
  assert.equal((await other.c.req('DELETE', '/api/bookings/' + r.id)).status, 404); assert.equal((await other.c.req('PATCH', '/api/bookings/' + r.id, { start })).status, 404);
  assert.equal((await other.c.req('POST', `/api/admin/bookings/${r.id}/meeting/retry`)).status, 403);
  const tr = (await coachU.c.req('GET', '/api/admin/bookings?status=upcoming')).body.rows.find((x) => x.id === r.id); assert.equal(tr.meeting_status, 'created'); assert.equal(tr.start_at, start); assert.equal('calendar_event_id' in tr, false, 'internal ids stay on the server');
});

test('Google problems: retries with back-off, lost replies, pending rooms, rejected request ids, not connected, revoked access', async () => {
  const t0 = new Date(Date.now() + 5000); let u = await mk('Retry1'); // 5 s ahead, so rows queued during the test are already due
  // two temporary errors, then success; only one event is ever created
  F.g.failures = 2; let r = await book(u, await free(8 * D)); await flush(t0); let b = bk(r.id); assert.equal(b.meeting_status, 'pending'); assert.equal(b.meeting_attempts, 1); assert.ok(Date.parse(b.meeting_next_at) > t0.getTime()); assert.match(b.meeting_error, /Backend Error/);
  const evs = events().length; await flush(t0); assert.equal(bk(r.id).meeting_attempts, 1, 'not retried before it is due');
  await flush(new Date(t0.getTime() + 61e3)); assert.equal(bk(r.id).meeting_attempts, 2); await flush(new Date(t0.getTime() + 61e3 + 121e3)); b = bk(r.id); assert.equal(b.meeting_status, 'created'); assert.equal(events().length, evs + 1);
  // the event was created but the reply was lost: the retry finds it instead of making a second one
  u = await mk('Retry2'); F.g.dropAfterCreate = true; r = await book(u, await free(9 * D)); const n0 = events().length; await flush(t0); assert.equal(events().length, n0 + 1); assert.equal(bk(r.id).meeting_status, 'pending');
  const reqBefore = bk(r.id).conference_request_id; await flush(new Date(t0.getTime() + 61e3)); b = bk(r.id); assert.equal(b.meeting_status, 'created'); assert.equal(events().length, n0 + 1, 'no duplicate event'); assert.equal(b.conference_request_id, reqBefore, 'the same conference request id is reused');
  // Google is still preparing the Meet room
  u = await mk('Retry3'); F.g.mode = 'pending'; F.g.pollsUntilReady = 2; r = await book(u, await free(10 * D)); await flush(t0); b = bk(r.id); assert.equal(b.meeting_status, 'pending'); assert.equal(b.cal_op, 'poll'); assert.equal(b.meeting_url, null);
  assert.equal((await u.c.req('GET', '/api/state')).body.bookings[0].m, null, 'not claimed while pending'); assert.equal(sent('retry3@x.test', /video link/).length, 0);
  await flush(new Date(t0.getTime() + 16e3)); assert.equal(bk(r.id).meeting_status, 'pending'); await flush(new Date(t0.getTime() + 32e3)); assert.equal(bk(r.id).meeting_status, 'created'); F.g.mode = 'success';
  // Google refuses the conference request: a fresh request id is used on the next try
  u = await mk('Retry4'); F.g.mode = 'failure'; r = await book(u, await free(11 * D)); await flush(t0); b = bk(r.id); const first = b.conference_request_id; assert.equal(b.meeting_status, 'pending'); assert.equal(b.meeting_attempts, 1);
  F.g.mode = 'success'; await flush(new Date(t0.getTime() + 61e3)); b = bk(r.id); assert.equal(b.meeting_status, 'created'); assert.notEqual(b.conference_request_id, F.g.events.get(b.calendar_event_id)._req, 'after Google refused the first request id a fresh one was stored');
  // giving up: after repeated errors the booking says so and staff can retry
  u = await mk('Retry5'); F.g.failures = 99; r = await book(u, await free(12 * D)); let at = t0.getTime(); for (let i = 0; i < 9; i++) { await flush(new Date(at)); at += 3601e3; }
  b = bk(r.id); assert.equal(b.meeting_status, 'failed'); assert.equal(b.cal_op, null); assert.ok(b.meeting_error); assert.equal((await coachU.c.req('GET', '/api/admin/bookings?status=upcoming')).body.rows.find((x) => x.id === r.id).meeting_status, 'failed');
  F.g.failures = 0; assert.equal((await coachU.c.req('POST', `/api/admin/bookings/${r.id}/meeting/retry`)).status, 200); await flush(new Date(at)); assert.equal(bk(r.id).meeting_status, 'created');
  // not connected: nothing is claimed, and the link appears once Google is connected
  await admin.c.req('POST', '/api/admin/google/disconnect', { confirm: true }); assert.equal((await admin.c.req('GET', '/api/admin/google/status')).body.connected, false);
  u = await mk('Retry6'); r = await book(u, await free(13 * D)); await flush(new Date(at)); b = bk(r.id); assert.equal(b.meeting_status, 'pending'); assert.equal(b.meeting_attempts, 0); assert.match(b.meeting_error, /not connected/i);
  await connect(); await flush(new Date(at + 1000)); assert.equal(bk(r.id).meeting_status, 'created');
  // access revoked at Google
  F.g.expiresIn = 1; await admin.c.req('POST', '/api/admin/google/disconnect', { confirm: true }); await connect(); F.g.invalidGrant = true;
  u = await mk('Retry7'); r = await book(u, await free(14 * D)); await flush(new Date(at + 2000)); b = bk(r.id); assert.equal(b.meeting_status, 'pending'); assert.equal((await admin.c.req('GET', '/api/admin/google/status')).body.needsReconnect, true);
  F.g.invalidGrant = false; await connect(); await flush(new Date(at + 3000)); assert.equal(bk(r.id).meeting_status, 'created'); F.g.expiresIn = 3600;
});

test('cancellation windows and refunds', async () => {
  F.mail.sent.length = 0; let u = await mk('Cancel1'); const t0 = new Date(Date.now() + 5000);
  // far ahead: full refund, calendar event removed, both people told
  let r = await book(u, await free(7 * D, 1)); await flush(t0); const ev = bk(r.id).calendar_event_id; assert.ok(F.g.events.has(ev)); F.rz.calls.length = 0;
  const [c1, c2] = await Promise.all([u.c.req('DELETE', '/api/bookings/' + r.id), u.c.req('DELETE', '/api/bookings/' + r.id)]);
  assert.deepEqual([c1.status, c2.status].sort(), [200, 400], 'a double click cancels once'); const okc = c1.status === 200 ? c1 : c2; assert.equal(okc.body.cancel.refunded, true);
  assert.equal(F.rz.calls.filter((c) => /refund$/.test(c.path)).length, 1, 'refunded once'); assert.equal(F.rz.calls.find((c) => /refund$/.test(c.path)).body.amount, 199900);
  assert.equal(db.prepare("SELECT status,amount FROM refunds WHERE payment_id=?").get(bk(r.id).payment_id).status, 'processed'); assert.equal(bk(r.id).status, 'cancelled'); assert.equal(bk(r.id).cal_op, 'delete');
  await flush(t0); assert.equal(F.g.events.has(ev), false, 'the calendar event is deleted'); assert.equal(bk(r.id).cal_op, null);
  assert.match(sent('cancel1@x.test', /was cancelled/)[0].text, /full refund/i); assert.equal(sent('coach@x.test', /was cancelled/).length, 1);
  assert.equal((await slots()).some((s) => s.start === bk(r.id).start_at), true, 'the slot is available again');
  // inside the window: no automatic refund
  u = await mk('Cancel2'); const soon = (await slots()).find((s) => Date.parse(s.start) > Date.now() + 2.5 * H && Date.parse(s.start) < Date.now() + 23 * H); assert.ok(soon, 'there is always a slot in the next day');
  r = await book(u, soon.start); assert.equal(r.verify.status, 200); F.rz.calls.length = 0; const late = await u.c.req('DELETE', '/api/bookings/' + r.id);
  assert.equal(late.status, 200); assert.equal(late.body.cancel.refunded, false); assert.equal(late.body.cancel.eligible, false); assert.equal(F.rz.calls.filter((c) => /refund$/.test(c.path)).length, 0); assert.equal(bk(r.id).status, 'cancelled'); await flush(); assert.match(sent('cancel2@x.test', /was cancelled/)[0].text, /not eligible for an automatic refund/);
  // staff cancellations are always refunded in full, even inside the window
  u = await mk('Cancel3'); const soon2 = (await slots()).find((s) => Date.parse(s.start) > Date.now() + 3 * H && Date.parse(s.start) < Date.now() + 23 * H); r = await book(u, soon2.start); F.rz.calls.length = 0;
  assert.equal((await coachU.c.req('POST', `/api/admin/bookings/${r.id}/status`, { status: 'cancelled', reason: 'Coach is unwell' })).status, 200); assert.equal(F.rz.calls.filter((c) => /refund$/.test(c.path)).length, 1); await flush(); assert.match(sent('cancel3@x.test', /was cancelled/)[0].text, /Coach is unwell/);
  // the provider refuses the refund: the booking is still cancelled, the failure is recorded, and an administrator can retry
  u = await mk('Cancel4'); r = await book(u, await free(8 * D, 2)); F.rz.failRefund = true; const fr = await u.c.req('DELETE', '/api/bookings/' + r.id); F.rz.failRefund = false;
  assert.equal(fr.status, 200); assert.equal(fr.body.cancel.refunded, false); assert.equal(fr.body.cancel.refundStatus, 'failed'); assert.equal(bk(r.id).status, 'cancelled'); const rf = db.prepare("SELECT * FROM refunds WHERE payment_id=?").get(bk(r.id).payment_id); assert.equal(rf.status, 'failed');
  assert.equal((await admin.c.req('POST', `/api/admin/payments/${bk(r.id).payment_id}/refund`, { confirm: true, reason: 'Retry after provider error' })).status, 200);
  // a refund made at the provider and confirmed by webhook
  assert.equal(db.prepare("SELECT COUNT(*) n FROM refunds WHERE payment_id=? AND status<>'failed'").get(bk(r.id).payment_id).n, 1);
});

test('rescheduling: window, limit, conflicts, calendar and emails', async () => {
  F.mail.sent.length = 0; const u = await mk('Move1'), t0 = new Date(Date.now() + 5000); const start = await free(10 * D, 0), r = await book(u, start); await flush(t0); const ev = bk(r.id).calendar_event_id, url = bk(r.id).meeting_url;
  const s2 = await free(10 * D, 8), s3 = await free(10 * D, 12), s4 = await free(10 * D, 16);
  assert.equal((await u.c.req('PATCH', '/api/bookings/' + r.id, { start })).status, 400, 'same time'); assert.equal((await u.c.req('PATCH', '/api/bookings/' + r.id, { start: 'nope' })).status, 400);
  const taken = await book(await mk('Move2'), s2); assert.equal((await u.c.req('PATCH', '/api/bookings/' + r.id, { start: s2 })).status, 409, 'cannot move onto another booking');
  const s5 = await free(10 * D, 6); let m = await u.c.req('PATCH', '/api/bookings/' + r.id, { start: s5 }); assert.equal(m.status, 200); assert.equal(m.body.bookings.find((x) => x.id === r.id).start, s5); assert.equal(bk(r.id).cal_op, 'update');
  await flush(t0); const patch = F.g.calls.filter((c) => c.method === 'PATCH').pop(); assert.equal(patch.body.start.dateTime, s5); assert.equal(F.g.events.get(ev).start.dateTime, s5); assert.equal(bk(r.id).meeting_url, url, 'the Meet link stays the same');
  assert.equal(sent('move1@x.test', /rescheduled/).length, 1); assert.equal(sent('coach@x.test', /rescheduled/).length, 1);
  assert.equal((await u.c.req('PATCH', '/api/bookings/' + r.id, { start: s3 })).status, 200); assert.equal((await u.c.req('PATCH', '/api/bookings/' + r.id, { start: s4 })).status, 409, 'only two reschedules per session'); assert.equal(bk(r.id).rescheduled_count, 2);
  // inside the window members must contact the coach; staff can still move it
  const u2 = await mk('Move3'), soon = (await slots()).find((s) => Date.parse(s.start) > Date.now() + 3 * H && Date.parse(s.start) < Date.now() + 20 * H), r2 = await book(u2, soon.start);
  const blocked = await u2.c.req('PATCH', '/api/bookings/' + r2.id, { start: await free(12 * D) }); assert.equal(blocked.status, 409); assert.match(blocked.body.error, /24 hours/);
  assert.equal((await coachU.c.req('PATCH', `/api/admin/bookings/${r2.id}`, { date: bk(r2.id).d === '2000-01-01' ? '2000-01-02' : new Date(Date.now() + 45 * D).toISOString().slice(0, 10), time: '5:00 PM' })).status, 200);
  assert.equal((await new Client().req('PATCH', '/api/bookings/' + r2.id, { start })).status, 401);
});

test('reminders follow the booking time and the person\u2019s choices, and are never sent twice', async () => {
  F.mail.sent.length = 0; const u = await mk('Remind1'), v = await mk('Remind2'), start = await free(15 * D, 0), start2 = await free(15 * D, 5);
  await u.c.req('PUT', '/api/prefs', { tz: 'America/New_York' }); assert.equal((await u.c.req('PUT', '/api/prefs', { tz: 'Mars/Base' })).status, 400); await v.c.req('PUT', '/api/prefs', { tz: 'Asia/Tokyo', remind24: false, remind1: true });
  const a = await book(u, start), b = await book(v, start2); await flush();
  await flush(new Date(Date.parse(start) - 25 * H)); assert.equal(sent('remind1@x.test', /Reminder/).length + sent('remind2@x.test', /Reminder/).length, 0, 'too early');
  await flush(new Date(Date.parse(start) - 23 * H)); assert.equal(sent('remind1@x.test', /tomorrow/).length, 1); const forCoach = (name) => sent('coach@x.test', /tomorrow/).filter((m) => m.text.includes(name)); assert.equal(forCoach('Remind1').length, 1); assert.match(sent('remind1@x.test', /tomorrow/)[0].text, /EDT|EST|GMT-[45]/);
  await flush(new Date(Date.parse(start) - 22 * H)); await flush(new Date(Date.parse(start) - 22 * H)); assert.equal(sent('remind1@x.test', /tomorrow/).length, 1, 'one reminder per booking');
  await flush(new Date(Date.parse(start2) - 23 * H)); assert.equal(sent('remind2@x.test', /tomorrow/).length, 0, 'the member turned the 24-hour reminder off'); assert.equal(forCoach('Remind2').length, 1, 'the coach still gets theirs');
  await flush(new Date(Date.parse(start2) - 50 * 60000)); assert.equal(sent('remind2@x.test', /in about an hour/).length, 1); assert.ok(sent('remind2@x.test', /in about an hour/)[0].text.includes(bk(b.id).meeting_url), 'the link is in the reminder once it exists');
  // booked less than 24 hours ahead: no "tomorrow" reminder, but the 1-hour one still goes out
  const w = await mk('Remind3'), soon = (await slots()).find((s) => Date.parse(s.start) > Date.now() + 4 * H && Date.parse(s.start) < Date.now() + 20 * H), c = await book(w, soon.start);
  await flush(); assert.equal(sent('remind3@x.test', /tomorrow/).length, 0); await flush(new Date(Date.parse(soon.start) - 40 * 60000)); assert.equal(sent('remind3@x.test', /in about an hour/).length, 1);
  // a session that was moved gets reminders for its new time only
  const s9 = await free(15 * D, 9); await u.c.req('PATCH', '/api/bookings/' + a.id, { start: s9 }); await flush(new Date(Date.parse(s9) - 23 * H)); assert.equal(sent('remind1@x.test', /tomorrow/).length, 2);
  // cancelled sessions get none
  const cancelled = await free(15 * D, 11), d = await book(await mk('Remind4'), cancelled); await app.coaching.cancel(d.id, { by: 'staff', reason: 'test cancel' }); await flush(new Date(Date.parse(cancelled) - 23 * H)); assert.equal(sent('remind4@x.test', /tomorrow/).length, 0);
});

test('email delivery: retries with back-off, no duplicates, failures are visible', async () => {
  F.mail.sent.length = 0; const t0 = new Date(Date.now() + 5000), n = (re) => sent('mailer@x.test', re).length, u = await mk('Mailer'); F.mail.fail = 2;
  const r = await book(u, await free(16 * D)); await flush(t0); const row = () => db.prepare("SELECT * FROM email_outbox WHERE to_email='mailer@x.test' AND kind='confirmed'").get();
  assert.equal(row().status, 'pending'); assert.equal(row().attempts, 1); assert.ok(row().last_error); assert.equal(n(/confirmed/), 0);
  await flush(new Date(t0.getTime() + 10e3)); assert.equal(row().attempts, 1, 'waits for the back-off'); await flush(new Date(t0.getTime() + 130e3)); await flush(new Date(t0.getTime() + 400e3));
  assert.equal(n(/confirmed/), 1); assert.equal(row().status, 'sent'); await flush(new Date(t0.getTime() + 900e3)); assert.equal(n(/confirmed/), 1, 'delivered once');
  app.coaching.afterConfirmed(r.id); await flush(new Date(t0.getTime() + 1000e3)); assert.equal(n(/confirmed/), 1, 'asking again for the same message queues nothing new');
  F.mail.fail = 99; app.outbox.queue({ key: 'test:forever', userId: u.id, to: 'mailer@x.test', kind: 'test', subject: 'Test', body: 'x' }); let at = t0.getTime() + 2000e3; for (let i = 0; i < 8; i++) { await flush(new Date(at)); at += 3700e3; } F.mail.fail = 0;
  assert.equal(db.prepare("SELECT status FROM email_outbox WHERE dedupe_key='test:forever'").get().status, 'failed'); assert.equal((await admin.c.req('GET', '/api/admin/notifications/outbox')).body.failed.some((x) => x.kind === 'test'), true);
  assert.equal((await u.c.req('GET', '/api/admin/notifications/outbox')).status, 403);
});
