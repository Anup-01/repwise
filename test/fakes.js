// Local stand-ins for Razorpay, Google (OAuth + Calendar) and the email provider.
// They let the tests exercise Repwise's own logic (signatures, idempotency, retries, convergence). They are NOT the real services:
// passing these tests does not prove that real Razorpay, Google or Resend accounts are configured correctly.
import http from 'node:http';

const serve = (handler) => new Promise((ok) => { const s = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks).toString(); let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { body = Object.fromEntries(new URLSearchParams(raw)); }
  const out = await handler(req, new URL(req.url, 'http://x'), body); res.writeHead(out.status || 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(out.json ?? {}));
}); s.listen(0, '127.0.0.1', () => ok({ server: s, url: 'http://127.0.0.1:' + s.address().port })); });

export async function startFakes() {
  let n = 0;
  // ---- Razorpay
  const rz = { calls: [], failRefund: false, failCancel: false };
  const razor = await serve((req, u, b) => {
    rz.calls.push({ method: req.method, path: u.pathname, body: b });
    if (u.pathname === '/v1/orders') return { json: { id: 'order_' + ++n } };
    if (u.pathname === '/v1/subscriptions') return { json: { id: 'sub_' + ++n, status: 'created' } };
    if (/\/v1\/subscriptions\/.+\/cancel$/.test(u.pathname)) return rz.failCancel ? { status: 500, json: { error: { description: 'boom' } } } : { json: { status: 'cancelled' } };
    if (/\/v1\/payments\/.+\/refund$/.test(u.pathname)) return rz.failRefund ? { status: 400, json: { error: { description: 'Refund not possible' } } } : { json: { id: 'rfnd_' + ++n, status: 'processed' } };
    return { status: 404, json: {} };
  });
  // ---- Resend
  const mail = { sent: [], fail: 0 };
  const resend = await serve((req, u, b) => { if (mail.fail > 0) { mail.fail--; return { status: 500, json: {} }; } mail.sent.push({ to: b.to[0], subject: b.subject, text: b.text }); return { json: { id: 'em_' + ++n } }; });
  // ---- Google
  const g = { events: new Map(), calls: [], mode: 'success', failures: 0, dropAfterCreate: false, invalidGrant: false, refreshToken: 'refresh-token-SECRET-xyz', pollsUntilReady: 0, expiresIn: 3600 };
  const meetFor = (id) => 'https://meet.google.com/' + id.slice(2, 5) + '-' + id.slice(5, 9) + '-' + id.slice(9, 12);
  const google = await serve((req, u, b) => {
    g.calls.push({ method: req.method, path: u.pathname + u.search, body: b, auth: req.headers.authorization });
    if (u.pathname === '/token') {
      if (b.grant_type === 'authorization_code') return b.code === 'good-code' ? { json: { access_token: 'at-1', refresh_token: g.refreshToken, expires_in: g.expiresIn, scope: 'https://www.googleapis.com/auth/calendar.events' } } : { status: 400, json: { error: 'invalid_grant', error_description: 'Bad code' } };
      if (g.invalidGrant) return { status: 400, json: { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' } };
      return b.refresh_token === g.refreshToken ? { json: { access_token: 'at-' + ++n, expires_in: g.expiresIn } } : { status: 400, json: { error: 'invalid_grant' } };
    }
    if (u.pathname === '/revoke') return { json: {} };
    const m = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(u.pathname); if (!m) return { status: 404, json: {} };
    if (!/^Bearer at-/.test(req.headers.authorization || '')) return { status: 401, json: { error: { message: 'Invalid Credentials' } } };
    const id = m[2];
    if (!id && req.method === 'GET') return { json: { summary: 'host@example.com', items: [] } };
    if (g.failures > 0 && req.method !== 'GET') { g.failures--; return { status: 503, json: { error: { message: 'Backend Error', errors: [{ reason: 'backendError' }] } } }; }
    const conf = (e) => { if (g.mode === 'pending' && e._polls < g.pollsUntilReady) return { createRequest: { requestId: e._req, status: { statusCode: 'pending' } } }; if (g.mode === 'failure') return { createRequest: { requestId: e._req, status: { statusCode: 'failure' } } }; return { createRequest: { requestId: e._req, status: { statusCode: 'success' } }, entryPoints: [{ entryPointType: 'video', uri: meetFor(e.id) }] }; };
    const view = (e) => { const { _req, _polls, ...rest } = e; const c = e._req ? conf(e) : undefined; return { ...rest, ...(c ? { conferenceData: c, hangoutLink: c.entryPoints?.[0]?.uri } : {}) }; };
    if (req.method === 'POST') {
      if (g.events.has(b.id)) return { status: 409, json: { error: { message: 'The requested identifier already exists.' } } };
      const e = { ...b, _req: b.conferenceData?.createRequest?.requestId, _polls: 0, status: 'confirmed' }; delete e.conferenceData; g.events.set(b.id, e);
      if (g.dropAfterCreate) { g.dropAfterCreate = false; return { status: 500, json: { error: { message: 'Internal Error' } } }; } // the event was created but the answer was lost
      return { json: view(e) };
    }
    const e = g.events.get(id); if (!e) return { status: 404, json: { error: { message: 'Not Found' } } };
    if (req.method === 'GET') { e._polls++; return { json: view(e) }; }
    if (req.method === 'PATCH') { Object.assign(e, b); if (b.conferenceData) { e._req = b.conferenceData.createRequest.requestId; } return { json: view(e) }; }
    if (req.method === 'DELETE') { g.events.delete(id); return { status: 204, json: {} }; }
    return { status: 405, json: {} };
  });
  const close = () => [razor, resend, google].forEach((s) => s.server.close());
  return { rz, razor: razor.url, mail, resend: resend.url, g, google: google.url, close };
}

// Gives a user a paid membership of the given length directly in the database (the real purchase path is tested in billing.test.js).
// The plan id must exist in billing_plans: 'monthly' (1 month), 'half-yearly' (6 months) or 'yearly' (12 months).
export function grantPlan(db, userId, plan = 'monthly', months = { monthly: 1, 'half-yearly': 6, yearly: 12 }[plan]) {
  const now = new Date(), end = new Date(now); end.setMonth(end.getMonth() + months);
  db.prepare("INSERT INTO subscriptions(user_id,plan,started_at,expires_at,status,source) VALUES(?,?,?,?,'active','admin') ON CONFLICT(user_id) DO UPDATE SET plan=excluded.plan,started_at=excluded.started_at,expires_at=excluded.expires_at,status='active',source='admin'")
    .run(userId, plan, now.toISOString(), end.toISOString());
}
