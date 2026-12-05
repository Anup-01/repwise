// Verifies your Razorpay TEST credentials by creating one small order (no money moves). Run:  npm run check:razorpay
// It refuses live keys unless you pass --live, so a typo cannot create real orders.
import { cfg } from '../src/config.js';
import { createOrder, mode } from '../src/payments.js';
import { rid } from '../src/util.js';

if (mode() !== 'razorpay') { console.error('Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET (test keys start with rzp_test_).'); process.exit(1); }
if (/^rzp_live_/.test(cfg.rzpId) && !process.argv.includes('--live')) { console.error('These are LIVE keys. Use test keys first, or pass --live if you really mean it.'); process.exit(1); }
if (!cfg.rzpHook) console.warn('Warning: RAZORPAY_WEBHOOK_SECRET is not set. Renewals, failed payments and refunds cannot be synchronised without it.');
try { const o = await createOrder(100, 'check_' + rid(6)); console.log(`OK: Razorpay accepted the credentials and created order ${o.orderId} for \u20b91 (unpaid; it expires on its own).`); }
catch (e) { console.error('FAILED:', e.message, '\nCheck the key id and secret in the Razorpay dashboard (Account & Settings > API Keys).'); process.exit(1); }
