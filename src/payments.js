import { cfg } from './config.js';
import { hmacHex, safeEq, HttpError, rid } from './util.js';

// Payment provider abstraction. Today there is one real provider (Razorpay, which fits an India-based business that takes UPI, cards and net banking in INR)
// and a development-only mock. Nothing else in the app talks to Razorpay directly, so another provider can be added by implementing this file's exports.
//   mode(): 'razorpay' when keys are set, 'mock' in development without keys, 'none' in production without keys (payments are refused with a 503).
export const mode = () => (cfg.rzp ? 'razorpay' : cfg.prod ? 'none' : 'mock');
const NOT_READY = () => new HttpError(503, 'Payments are not configured yet.');
const basic = () => 'Basic ' + Buffer.from(cfg.rzpId + ':' + cfg.rzpSecret).toString('base64');

async function rz(method, path, body) {
  let r; try { r = await fetch(cfg.rzpApi + path, { method, headers: { 'content-type': 'application/json', authorization: basic() }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) }); }
  catch (e) { console.error('Razorpay request failed:', e.message); throw new HttpError(502, 'The payment provider is unavailable. Please try again.'); }
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}

// One-off payment (session, or a prepaid plan term).
export async function createOrder(amountPaise, receipt) {
  if (mode() === 'none') throw NOT_READY();
  if (mode() === 'mock') return { provider: 'mock', orderId: 'mock_' + receipt };
  const r = await rz('POST', '/v1/orders', { amount: amountPaise, currency: 'INR', receipt });
  if (!r.ok) { console.error('Razorpay order error', r.status, r.j); throw new HttpError(502, 'The payment provider is unavailable. Please try again.'); }
  return { provider: 'razorpay', orderId: r.j.id, keyId: cfg.rzpId };
}
// Recurring plan. The Razorpay plan (price and period) is created once in the dashboard and its id is saved on the Repwise plan.
export async function createSubscription({ providerPlanId, totalCount, notes }) {
  if (mode() !== 'razorpay') throw new HttpError(400, 'Automatic renewal needs Razorpay to be configured.');
  const r = await rz('POST', '/v1/subscriptions', { plan_id: providerPlanId, total_count: totalCount, customer_notify: 1, notes });
  if (!r.ok) { console.error('Razorpay subscription error', r.status, r.j); throw new HttpError(502, 'The payment provider could not start the subscription. Please try again.'); }
  return { provider: 'razorpay', subscriptionId: r.j.id, keyId: cfg.rzpId };
}
// Stops future charges. atCycleEnd keeps access until the period already paid for ends.
export async function cancelSubscription(subscriptionId, atCycleEnd = true) {
  if (mode() !== 'razorpay') throw new HttpError(400, 'Razorpay is not configured.');
  const r = await rz('POST', `/v1/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, { cancel_at_cycle_end: atCycleEnd ? 1 : 0 });
  if (!r.ok && !/already.*cancel/i.test(r.j.error?.description || '')) { console.error('Razorpay cancel error', r.status, r.j); throw new HttpError(502, 'The payment provider could not cancel the subscription. Please try again.'); }
  return { ok: true };
}
// Refund through the provider. Returns the provider's refund id and whether it is already processed.
export async function refundPayment(providerPaymentId, paise, reason) {
  if (mode() === 'none') throw NOT_READY();
  if (mode() === 'mock') return { id: 'mock_rf_' + rid(6), status: 'processed' };
  if (!providerPaymentId) throw new HttpError(400, 'This payment has no provider payment id, so it cannot be refunded here. Refund it in the Razorpay dashboard.');
  const r = await rz('POST', `/v1/payments/${encodeURIComponent(providerPaymentId)}/refund`, { amount: paise, notes: { reason: String(reason).slice(0, 200) } });
  if (!r.ok) throw new HttpError(502, 'The payment provider refused the refund: ' + (r.j.error?.description || r.status));
  return { id: r.j.id, status: r.j.status === 'processed' ? 'processed' : 'pending' };
}
// Checkout signature = HMAC_SHA256(order_id|payment_id, key_secret); for subscriptions it is payment_id|subscription_id.
export const verifyCheckout = (orderId, payId, signature) => cfg.rzp && !!payId && !!signature && safeEq(hmacHex(cfg.rzpSecret, orderId + '|' + payId), signature);
export const verifySubscriptionCheckout = (subId, payId, signature) => cfg.rzp && !!payId && !!signature && safeEq(hmacHex(cfg.rzpSecret, payId + '|' + subId), signature);
// Webhook signature = HMAC_SHA256(raw body, webhook_secret). The raw bytes are checked before anything is parsed.
export const verifyWebhook = (raw, signature) => !!cfg.rzpHook && !!signature && safeEq(hmacHex(cfg.rzpHook, raw), signature);
