import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

let srv, base, db;
before(async () => { db = openDb(':memory:'); srv = http.createServer(createApp(db).handler); await new Promise((r) => srv.listen(0, r)); base = `http://127.0.0.1:${srv.address().port}`; });
after(() => srv.close());

class Client {
  cookie = '';
  async req(method, path, body) {
    const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => ({})) };
  }
}
// The development mailer prints the message; capture it to read the reset link.
async function captureMail(fn) {
  const real = console.log, lines = []; console.log = (...a) => lines.push(a.join(' '));
  try { await fn(); await new Promise((r) => setTimeout(r, 30)); } finally { console.log = real; }
  return lines.join('\n');
}
const tokenFrom = (mail) => /#reset=([\w-]+)/.exec(mail)?.[1];

test('password reset: generic answer, one-time token, old password and sessions stop working', async () => {
  const a = new Client(), other = new Client();
  assert.equal((await a.req('POST', '/api/auth/signup', { name: 'Meera', email: 'meera@example.com', password: 'first-password' })).status, 200);
  await other.req('POST', '/api/auth/login', { email: 'meera@example.com', password: 'first-password' });

  const unknown = await captureMail(async () => { const r = await new Client().req('POST', '/api/auth/forgot', { email: 'nobody@example.com' }); assert.equal(r.status, 200); assert.match(r.body.message, /If an account exists/); });
  assert.equal(unknown.includes('[dev mail]'), false, 'no email for unknown address');
  assert.equal((await new Client().req('POST', '/api/auth/forgot', { email: 'not-an-email' })).status, 400);

  let r1; const mail = await captureMail(async () => { r1 = await new Client().req('POST', '/api/auth/forgot', { email: 'Meera@Example.com' }); });
  assert.equal(r1.status, 200); assert.equal(JSON.stringify(r1.body).includes('reset='), false, 'token is never in the API response');
  const token = tokenFrom(mail); assert.ok(token, 'link in email');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM password_resets WHERE token_hash=?').get(token).n, 0, 'raw token is not stored');

  const c = new Client();
  assert.equal((await c.req('POST', '/api/auth/reset', { token: 'x'.repeat(43), password: 'second-password' })).status, 400);
  assert.equal((await c.req('POST', '/api/auth/reset', { token, password: 'short' })).status, 400);
  assert.equal((await c.req('POST', '/api/auth/reset', { token, password: 'second-password' })).status, 200);
  assert.equal((await c.req('POST', '/api/auth/reset', { token, password: 'third-password' })).status, 400, 'token works once');
  assert.equal((await a.req('GET', '/api/state')).status, 401, 'existing sessions are signed out');
  assert.equal((await other.req('GET', '/api/state')).status, 401);
  assert.equal((await c.req('POST', '/api/auth/login', { email: 'meera@example.com', password: 'first-password' })).status, 401);
  assert.equal((await c.req('POST', '/api/auth/login', { email: 'meera@example.com', password: 'second-password' })).status, 200);
  assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action='auth.password_reset'").get());
});

test('password reset: expired token is refused and a new request replaces the old link', async () => {
  const c = new Client(); await c.req('POST', '/api/auth/signup', { name: 'Ravi', email: 'ravi@example.com', password: 'ravi-password' });
  const m1 = await captureMail(() => new Client().req('POST', '/api/auth/forgot', { email: 'ravi@example.com' }));
  const m2 = await captureMail(() => new Client().req('POST', '/api/auth/forgot', { email: 'ravi@example.com' }));
  assert.equal((await c.req('POST', '/api/auth/reset', { token: tokenFrom(m1), password: 'newer-password' })).status, 400, 'older link is replaced');
  db.prepare("UPDATE password_resets SET expires_at='2000-01-01T00:00:00.000Z' WHERE used_at IS NULL").run();
  assert.equal((await c.req('POST', '/api/auth/reset', { token: tokenFrom(m2), password: 'newer-password' })).status, 400, 'expired link');
});

test('profile and password settings', async () => {
  const a = new Client(), b = new Client();
  await a.req('POST', '/api/auth/signup', { name: 'Isha', email: 'isha@example.com', password: 'isha-password' });
  await b.req('POST', '/api/auth/signup', { name: 'Tej', email: 'tej@example.com', password: 'tej-password!' });
  let r = await a.req('PATCH', '/api/profile', { name: '  Isha K  ' }); assert.equal(r.status, 200); assert.equal(r.body.name, 'Isha K'); assert.equal(r.body.role, 'member');
  assert.equal((await a.req('PATCH', '/api/profile', { name: '' })).status, 400);
  assert.equal((await a.req('PATCH', '/api/profile', { email: 'bad' })).status, 400);
  assert.equal((await a.req('PATCH', '/api/profile', { email: 'new@example.com' })).status, 403, 'email change needs the current password');
  assert.equal((await a.req('PATCH', '/api/profile', { email: 'new@example.com', currentPassword: 'wrong-pass' })).status, 403);
  assert.equal((await a.req('PATCH', '/api/profile', { email: 'tej@example.com', currentPassword: 'isha-password' })).status, 409);
  r = await a.req('PATCH', '/api/profile', { email: 'New@Example.com', currentPassword: 'isha-password' }); assert.equal(r.body.email, 'new@example.com');
  assert.equal((await new Client().req('PATCH', '/api/profile', { name: 'x' })).status, 401);

  const a2 = new Client(); await a2.req('POST', '/api/auth/login', { email: 'new@example.com', password: 'isha-password' });
  assert.equal((await a.req('POST', '/api/auth/password', { current: 'nope-nope', next: 'brand-new-pass' })).status, 403);
  assert.equal((await a.req('POST', '/api/auth/password', { current: 'isha-password', next: 'short' })).status, 400);
  assert.equal((await a.req('POST', '/api/auth/password', { current: 'isha-password', next: 'brand-new-pass' })).status, 200);
  assert.equal((await a.req('GET', '/api/state')).status, 200, 'this device stays signed in');
  assert.equal((await a2.req('GET', '/api/state')).status, 401, 'other devices are signed out');
  assert.equal((await new Client().req('POST', '/api/auth/login', { email: 'new@example.com', password: 'brand-new-pass' })).status, 200);
});

test('public articles: search, categories, related, drafts and future posts hidden', async () => {
  const ins = db.prepare('INSERT INTO articles(title,slug,body,category,tags,cover_image,status,published_at) VALUES(?,?,?,?,?,?,?,?)');
  const past = (d) => new Date(Date.now() - d * 864e5).toISOString(), body = 'Body text about training. '.repeat(10);
  ins.run('Progressive overload basics', 'progressive-overload', body + 'overload', 'Training', '["strength","basics"]', 'https://example.com/a.jpg', 'published', past(3));
  ins.run('Squat form checklist', 'squat-form', body, 'Training', '["strength","legs"]', 'https://example.com/b.jpg', 'published', past(2));
  ins.run('Protein myths', 'protein-myths', body, 'Nutrition', '["protein"]', 'https://example.com/c.jpg', 'published', past(1));
  ins.run('Unfinished draft', 'draft-one', body, 'Training', '[]', '', 'draft', null);
  ins.run('Scheduled post', 'later', body, 'Training', '["strength"]', 'https://example.com/d.jpg', 'published', new Date(Date.now() + 5 * 864e5).toISOString());
  const c = new Client();
  let r = await c.req('GET', '/api/articles'); assert.equal(r.status, 200); assert.equal(r.body.total, 3);
  assert.deepEqual(r.body.categories.map((x) => [x.name, x.n]), [['Nutrition', 1], ['Training', 2]]);
  assert.equal(r.body.rows[0].slug, 'protein-myths', 'newest first');
  assert.deepEqual((await c.req('GET', '/api/articles?category=Training')).body.rows.map((x) => x.slug), ['squat-form', 'progressive-overload']);
  assert.deepEqual((await c.req('GET', '/api/articles?q=overload')).body.rows.map((x) => x.slug), ['progressive-overload']);
  assert.equal((await c.req('GET', '/api/articles?q=' + encodeURIComponent("100%_' OR 1=1"))).body.total, 0);
  assert.equal((await c.req('GET', '/api/articles?q=draft')).body.total, 0, 'drafts never appear');
  r = await c.req('GET', '/api/articles/progressive-overload'); assert.equal(r.status, 403); assert.equal(r.body.code, 'login_required'); assert.ok(r.body.teaser.excerpt && !r.body.html, 'a visitor gets a teaser, never the text');
  await c.req('POST', '/api/auth/signup', { name: 'Reader', email: 'reader@example.com', password: 'longenough1' });
  r = await c.req('GET', '/api/articles/progressive-overload'); assert.equal(r.status, 200); assert.equal(r.body.reading.limit, 1); assert.equal(r.body.reading.left, 0);
  assert.deepEqual(r.body.related.map((x) => x.slug), ['squat-form'], 'same category and shared tag; scheduled and draft excluded');
  assert.equal((await c.req('GET', '/api/articles/draft-one')).status, 404);
  assert.equal((await c.req('GET', '/api/articles/later')).status, 404);
});

test('pages: /articles and /articles/:slug serve the articles page', async () => {
  for (const p of ['/articles', '/articles/some-slug']) { const r = await fetch(base + p); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/html/); }
});
