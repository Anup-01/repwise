import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { startFakes } from './fakes.js';

const F = await startFakes();
Object.assign(process.env, { RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 'secret_x', RAZORPAY_WEBHOOK_SECRET: 'hook_x', RAZORPAY_API_BASE: F.razor, RESEND_API_KEY: 're_x', MAIL_FROM: 'Repwise <no-reply@example.com>', RESEND_API_BASE: F.resend, APP_ORIGIN: 'http://app.test', TRUST_PROXY: '1' });
const { openDb } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const db = openDb(':memory:'), app = createApp(db), srv = http.createServer(app.handler);
await new Promise((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${srv.address().port}`;
after(() => { srv.close(); F.close(); });

let ipn = 0;
class Client { cookie = ''; ip = '10.1.0.' + (ipn++ & 255); async req(method, path, body, headers = {}) { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie, 'x-forwarded-for': this.ip, ...headers }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { j = { text }; } return { status: r.status, body: j }; } }
const mk = async (name, role) => { const c = new Client(); const r = await c.req('POST', '/api/auth/signup', { name, email: name.toLowerCase() + '@x.test', password: 'password-123' }); if (role) db.prepare('UPDATE users SET role=? WHERE email=?').run(role, name.toLowerCase() + '@x.test'); return { c, id: db.prepare('SELECT id FROM users WHERE email=?').get(name.toLowerCase() + '@x.test').id, state: r.body }; };
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest('hex');
let evn = 0;
const hook = (event, payload, { id = 'evt_' + ++evn, sig } = {}) => { const raw = JSON.stringify({ event, payload }); return fetch(base + '/api/webhooks/razorpay', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig ?? hmac('hook_x', raw), 'x-razorpay-event-id': id }, body: raw }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) })); };
const flush = async (at = new Date()) => { await app.jobs.runOnce(at); };
const mailTo = (to, re) => F.mail.sent.filter((m) => m.to === to && re.test(m.subject));

const admin = await mk('Admin', 'admin');

test('plans are configurable by an administrator; prices apply to new purchases only', async () => {
  const m = await mk('Plano');
  assert.equal((await m.c.req('GET', '/api/admin/billing-plans')).status, 403);
  const list = (await admin.c.req('GET', '/api/admin/billing-plans')).body.rows; assert.deepEqual(list.map((p) => p.id), ['monthly', 'half-yearly', 'yearly']); assert.equal(list[0].tier, 'pro');
  assert.equal((await admin.c.req('POST', '/api/admin/billing-plans', { name: 'Coaching monthly', tier: 'gold', months: 1, price: 2999 })).status, 400);
  assert.equal((await admin.c.req('POST', '/api/admin/billing-plans', { name: 'Coaching monthly', tier: 'coaching', months: 1, price: 0 })).status, 400);
  assert.equal((await admin.c.req('POST', '/api/admin/billing-plans', { name: 'Coaching monthly', tier: 'coaching', months: 1, price: 2999, coachingDiscountPct: 30, providerPlanId: 'bad id' })).status, 400);
  const mk1 = await admin.c.req('POST', '/api/admin/billing-plans', { name: 'Coaching monthly', tier: 'coaching', months: 1, price: 2999, coachingDiscountPct: 30 }); assert.equal(mk1.status, 200); assert.equal(mk1.body.id, 'coaching-monthly');
  assert.equal((await admin.c.req('POST', '/api/admin/billing-plans', { name: 'Coaching monthly', tier: 'coaching', months: 1, price: 2999 })).status, 409);
  assert.equal(((await m.c.req('GET', '/api/plans')).body).some((p) => p.id === 'coaching-monthly'), true);
  const o = await m.c.req('POST', '/api/payments/orders', { kind: 'subscription', plan: 'coaching-monthly' }); assert.equal(o.body.amount, 299900);
  await m.c.req('POST', '/api/payments/verify', { orderId: o.body.orderId, razorpay_payment_id: 'pay_p1', razorpay_signature: hmac('secret_x', o.body.orderId + '|pay_p1'), method: 'UPI' });
  assert.equal((await m.c.req('GET', '/api/state')).body.tier, 'coaching');
  assert.equal((await admin.c.req('PATCH', '/api/admin/billing-plans/coaching-monthly', { price: 3999 })).status, 200);
  assert.equal((await m.c.req('GET', '/api/billing')).body.history[0].amount, 299900, 'what a member already paid never changes');
  const cheaper = await m.c.req('POST', '/api/payments/orders', { kind: 'subscription', plan: 'yearly' }); assert.equal(cheaper.status, 400, 'a Pro plan is not an upgrade from Coaching');
  // the coaching tier discount comes from the plan
  assert.equal(db.prepare("SELECT coaching_discount_pct d FROM billing_plans WHERE id='coaching-monthly'").get().d, 30);
  assert.equal((await admin.c.req('PATCH', '/api/admin/billing-plans/monthly', { active: false })).status, 200);
  assert.equal((await (await mk('Plano2')).c.req('POST', '/api/payments/orders', { kind: 'subscription', plan: 'monthly' })).status, 400, 'a disabled plan cannot be bought');
  await admin.c.req('PATCH', '/api/admin/billing-plans/monthly', { active: true });
});

test('automatic renewal: checkout, verified payment, renewals, failed renewal, recovery, cancellation', async () => {
  assert.equal((await admin.c.req('PATCH', '/api/admin/billing-plans/monthly', { providerPlanId: 'plan_M1' })).status, 200);
  const m = await mk('Auto'); F.rz.calls.length = 0;
  const o = (await m.c.req('POST', '/api/payments/orders', { kind: 'subscription', plan: 'monthly' })).body;
  assert.equal(o.recurring, true); assert.match(o.subscriptionId, /^sub_/); assert.equal(o.keyId, 'rzp_test_x');
  const call = F.rz.calls.find((c) => c.path === '/v1/subscriptions'); assert.equal(call.body.plan_id, 'plan_M1'); assert.equal(call.body.total_count, 120); assert.equal(call.body.notes.plan, 'monthly');
  const sub = o.subscriptionId, pid = 'pay_a1';
  assert.equal((await m.c.req('POST', '/api/payments/verify', { orderId: sub, razorpay_payment_id: pid, razorpay_signature: 'f'.repeat(64) })).status, 400, 'a forged signature is refused');
  assert.equal((await m.c.req('GET', '/api/state')).body.plan, 'free', 'nothing is delivered without a valid proof');
  assert.equal((await m.c.req('GET', '/api/state')).body.membership.status, 'pending');
  assert.equal((await m.c.req('POST', '/api/payments/verify', { orderId: o.orderId, razorpay_payment_id: pid, razorpay_signature: hmac('secret_x', pid + '|' + o.subscriptionId), method: 'UPI' })).status, 200); // for subscriptions Razorpay signs payment_id|subscription_id
  let st = (await m.c.req('GET', '/api/state')).body; assert.equal(st.membership.status, 'active'); assert.equal(st.membership.autoRenew, true);
  const end1 = Math.floor(Date.now() / 1000) + 30 * 86400, S = (end, extra = {}) => ({ subscription: { entity: { id: sub, current_end: end, ...extra } } });
  // the provider's webhook for the first charge only corrects the period end (no second payment is created)
  assert.equal((await hook('subscription.charged', { ...S(end1), payment: { entity: { id: pid, amount: 49900, method: 'upi' } } })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM payments WHERE provider_subscription_id=?").get(sub).n, 1);
  assert.equal(new Date(db.prepare('SELECT expires_at e FROM subscriptions WHERE user_id=?').get(m.id).e).getTime(), end1 * 1000);
  // a renewal
  const end2 = end1 + 30 * 86400, renew = { ...S(end2), payment: { entity: { id: 'pay_a2', amount: 49900, method: 'card' } } };
  assert.equal((await hook('subscription.charged', renew, { id: 'evt_renew_2' })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM payments WHERE provider_subscription_id=? AND status='paid'").get(sub).n, 2);
  assert.equal(new Date(db.prepare('SELECT expires_at e FROM subscriptions WHERE user_id=?').get(m.id).e).getTime(), end2 * 1000);
  assert.equal((await hook('subscription.charged', renew, { id: 'evt_renew_2' })).body.duplicate, true, 'the same event id is acknowledged and ignored');
  assert.equal((await hook('subscription.charged', renew, { id: 'evt_renew_2_again' })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM payments WHERE provider_subscription_id=? AND status='paid'").get(sub).n, 2, 'the same payment under a new event id is not counted twice');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM subscription_events WHERE user_id=? AND type='renewal'").get(m.id).n, 1);
  // renewal failure -> past_due, access continues until the paid period ends
  assert.equal((await hook('subscription.pending', S(end2))).status, 200);
  st = (await m.c.req('GET', '/api/state')).body; assert.equal(st.membership.status, 'past_due'); assert.equal(st.plan, 'monthly');
  assert.equal((await m.c.req('GET', '/api/exercises/demos')).status, 200);
  await flush(); assert.equal(mailTo('auto@x.test', /could not renew/i).length, 1);
  await hook('subscription.pending', S(end2)); await flush(); assert.equal(mailTo('auto@x.test', /could not renew/i).length, 1, 'one notice only');
  assert.equal((await hook('subscription.charged', { ...S(end2 + 30 * 86400), payment: { entity: { id: 'pay_a3', amount: 49900, method: 'upi' } } })).status, 200);
  assert.equal((await m.c.req('GET', '/api/state')).body.membership.status, 'active', 'recovers when the retry succeeds');
  await flush(); assert.ok(mailTo('auto@x.test', /receipt/i).length >= 3, 'a receipt for each payment');
  // cancellation: the provider is told first; if it fails nothing is changed
  F.rz.failCancel = true; assert.equal((await m.c.req('POST', '/api/subscription/cancel')).status, 502); F.rz.failCancel = false;
  assert.equal((await m.c.req('GET', '/api/state')).body.membership.status, 'active', 'we do not claim charges stopped when they did not');
  st = (await m.c.req('POST', '/api/subscription/cancel')).body; assert.equal(st.membership.status, 'cancelled'); assert.equal(st.plan, 'monthly');
  assert.equal(F.rz.calls.filter((c) => /cancel$/.test(c.path)).pop().body.cancel_at_cycle_end, 1, 'cancelled at the end of the period, so the paid time is kept');
  assert.equal((await hook('subscription.cancelled', S(end2))).status, 200); await flush(); assert.equal(mailTo('auto@x.test', /will not renew/i).length, 1);
  assert.equal((await m.c.req('GET', '/api/state')).body.membership.status, 'cancelled');
});

test('webhooks: signature on the raw body, one run per event id, failed events can be retried', async () => {
  const bad = await hook('payment.captured', {}, { sig: 'a'.repeat(64) }); assert.equal(bad.status, 400);
  assert.equal((await fetch(base + '/api/webhooks/razorpay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 400, 'no signature at all');
  const raw = JSON.stringify({ event: 'payment.captured', payload: {} }), tampered = await fetch(base + '/api/webhooks/razorpay', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': hmac('hook_x', raw) }, body: raw.replace('captured', 'failed ') }); assert.equal(tampered.status, 400, 'a changed body no longer matches its signature');
  assert.equal((await hook('something.unknown', {}, { id: 'evt_unknown' })).status, 200);
  assert.equal(db.prepare("SELECT outcome FROM webhook_events WHERE event_id='evt_unknown'").get().outcome, 'done');
  // an event that failed halfway is recorded as an error and runs again when the provider retries it
  db.prepare("UPDATE webhook_events SET outcome='error',error='simulated' WHERE event_id='evt_unknown'").run();
  const again = await hook('something.unknown', {}, { id: 'evt_unknown' }); assert.equal(again.status, 200); assert.equal(again.body.duplicate, undefined);
  assert.equal(db.prepare("SELECT outcome FROM webhook_events WHERE event_id='evt_unknown'").get().outcome, 'done');
});

test('one-off payments: failure, duplicate verification, renewal window, receipts and ownership', async () => {
  const m = await mk('Prepay'), other = await mk('Other');
  const o = (await m.c.req('POST', '/api/payments/orders', { kind: 'subscription', plan: 'half-yearly' })).body; assert.equal(o.recurring, undefined, 'plans without a provider plan id are prepaid terms');
  assert.equal((await hook('payment.failed', { payment: { entity: { id: 'pay_f1', order_id: o.orderId, error_description: 'Card declined' } } })).status, 200);
  let h = (await m.c.req('GET', '/api/billing')).body; assert.equal(h.history[0].status, 'failed'); assert.equal(h.history[0].reason, 'Card declined'); assert.equal(h.membership.status, 'none');
  const o2 = (await m.c.req('POST', '/api/payments/orders', { kind: 'subscription', plan: 'half-yearly' })).body, sig = hmac('secret_x', o2.orderId + '|pay_ok'), v = { orderId: o2.orderId, razorpay_payment_id: 'pay_ok', razorpay_signature: sig, method: 'Card' };
  const [r1, r2] = await Promise.all([m.c.req('POST', '/api/payments/verify', v), m.c.req('POST', '/api/payments/verify', v)]); assert.equal(r1.status, 200); assert.equal(r2.status, 200);
  await hook('payment.captured', { payment: { entity: { id: 'pay_ok', order_id: o2.orderId, method: 'card' } } });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM subscription_events WHERE user_id=? AND type='purchase'").get(m.id).n, 1, 'paying twice delivers once');
  await flush(); assert.equal(mailTo('prepay@x.test', /receipt/i).length, 1);
  assert.equal((await m.c.req('POST', '/api/payments/orders', { kind: 'subscription', plan: 'half-yearly' })).status, 400, 'too early to renew');
  db.prepare('UPDATE subscriptions SET expires_at=? WHERE user_id=?').run(new Date(Date.now() + 3 * 864e5).toISOString(), m.id);
  const before = new Date(db.prepare('SELECT expires_at e FROM subscriptions WHERE user_id=?').get(m.id).e).getTime();
  const o3 = (await m.c.req('POST', '/api/payments/orders', { kind: 'subscription', plan: 'half-yearly' })); assert.equal(o3.status, 200, 'renewal opens in the last days of a prepaid term');
  await m.c.req('POST', '/api/payments/verify', { orderId: o3.body.orderId, razorpay_payment_id: 'pay_r', razorpay_signature: hmac('secret_x', o3.body.orderId + '|pay_r') });
  const after_ = new Date(db.prepare('SELECT expires_at e FROM subscriptions WHERE user_id=?').get(m.id).e).getTime(); assert.ok(after_ > before + 150 * 864e5, 'the new term starts where the old one ends');
  h = (await m.c.req('GET', '/api/billing')).body; const paid = h.history.filter((x) => x.status === 'paid'); assert.equal(paid.length, 2); assert.match(paid[0].receipt, /^\/api\/receipts\/RW/);
  const page = await m.c.req('GET', paid[0].receipt); assert.equal(page.status, 200); assert.match(page.body.text, /Payment receipt/); assert.match(page.body.text, /not a GST tax invoice/);
  assert.equal((await other.c.req('GET', paid[0].receipt)).status, 404, 'receipts belong to their owner');
  assert.equal((await new Client().req('GET', paid[0].receipt)).status, 401);
  assert.equal((await admin.c.req('GET', paid[0].receipt)).status, 200);
  assert.equal(JSON.stringify(h).includes('secret_x'), false);
  // admin cancellation ends access at once and stops billing
  assert.equal((await admin.c.req('POST', `/api/admin/subscriptions/${m.id}/cancel`, { confirm: true, reason: 'Fraud review' })).status, 200);
  assert.equal((await m.c.req('GET', '/api/state')).body.plan, 'free');
});
