process.env.TRUST_PROXY = '1';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
const { openDb } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { hashPw } = await import('../src/util.js');
const db = openDb(':memory:'), srv = http.createServer(createApp(db).handler);
await new Promise((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${srv.address().port}`; after(() => srv.close());
let n = 50;
class Client { ip = '10.9.0.' + (++n); cookie = '';
  async req(method, p, body) { const r = await fetch(base + p, { method, headers: { 'x-forwarded-for': this.ip, ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { j = { text: t }; } return { status: r.status, body: j }; } }
const mk = (e, name, role = 'member') => Number(db.prepare('INSERT INTO users(email,name,pw_hash,role) VALUES(?,?,?,?)').run(e, name, hashPw('password-123'), role).lastInsertRowid);
const login = async (e) => { const c = new Client(); assert.equal((await c.req('POST', '/api/auth/login', { email: e, password: 'password-123' })).status, 200); return c; };
mk('a@t.test', 'Ada', 'admin'); const uid = mk('m@t.test', 'Mia'); const A = await login('a@t.test');
const ok = { confirm: true, reason: 'Testing trainer promotion' };

test('promoting a member to trainer creates a bookable trainer profile and a free year of Pro, and demoting ends that year', async () => {
  const r = await A.req('POST', `/api/admin/users/${uid}/role`, { role: 'trainer', ...ok }); assert.equal(r.status, 200); assert.ok(r.body.trainerId);
  const co = db.prepare('SELECT * FROM coaches WHERE user_id=?').get(uid); assert.equal(co.active, 1); assert.equal(co.name, 'Mia');
  const T = await login('m@t.test'), me = await T.req('GET', '/api/admin/trainers'); assert.equal(me.status, 200); assert.equal(me.body.rows.length, 1); assert.equal(me.body.rows[0].id, co.id);
  assert.equal((await T.req('GET', '/api/admin/programs')).status, 403, 'trainers cannot use admin-only tools');
  const st = (await T.req('GET', '/api/state')).body; assert.equal(st.tier, 'pro'); assert.equal(st.plan, 'yearly'); assert.equal(st.membership.status, 'active'); assert.equal(st.membership.label.length > 0, true);
  const days = (Date.parse(st.membership.endsAt) - Date.now()) / 864e5; assert.ok(days > 364 && days <= 365.01, 'one year: ' + days);
  assert.equal(db.prepare("SELECT source FROM subscriptions WHERE user_id=?").get(uid).source, 'admin'); assert.equal(db.prepare("SELECT COUNT(*) n FROM payments WHERE user_id=?").get(uid).n, 0, 'free: no payment, no revenue');
  assert.equal((await A.req('POST', `/api/admin/users/${uid}/role`, { role: 'member', ...ok })).status, 200); assert.equal(db.prepare('SELECT active FROM coaches WHERE user_id=?').get(uid).active, 0);
  const after = (await login('m@t.test').then((c) => c.req('GET', '/api/state'))).body; assert.equal(after.tier, 'free', 'the trainer perk ends with the role');
  // promoted again: the same profile comes back on and the year is given again
  assert.equal((await A.req('POST', `/api/admin/users/${uid}/role`, { role: 'trainer', ...ok })).status, 200);
  assert.equal(db.prepare('SELECT active FROM coaches WHERE user_id=?').get(uid).active, 1); assert.equal(db.prepare('SELECT COUNT(*) n FROM coaches WHERE user_id=?').get(uid).n, 1);
  assert.equal((await (await login('m@t.test')).req('GET', '/api/state')).body.tier, 'pro');
});
test('exercise videos: YouTube or direct https files only; bulk links update by name', async () => {
  const name = db.prepare('SELECT name FROM exercises LIMIT 1').get().name;
  let r = await A.req('POST', '/api/admin/exercises/video-links', { rows: [{ name, link: 'https://example.com/clip.mp4' }, { name: 'No Such Exercise', link: 'https://youtu.be/dQw4w9WgXcQ' }, { name, link: 'https://evil.example/page' }] });
  assert.equal(r.status, 200); assert.equal(r.body.updated, 1); assert.deepEqual(r.body.notFound, ['No Such Exercise']); assert.deepEqual(r.body.invalid, [name]);
  assert.equal(db.prepare('SELECT video_url FROM exercises WHERE name=?').get(name).video_url, 'https://example.com/clip.mp4');
  r = await A.req('POST', '/api/admin/exercises/video-links', { rows: [{ name: name.toUpperCase(), link: 'https://youtu.be/dQw4w9WgXcQ' }] }); assert.equal(r.body.updated, 1);
  const row = db.prepare('SELECT youtube_id,video_url FROM exercises WHERE name=?').get(name); assert.equal(row.youtube_id, 'dQw4w9WgXcQ'); assert.equal(row.video_url, null);
});
test('admin can manage programs and see foods', async () => {
  const body = { title: 'Test Program', weeks: 4, sessionsPerWeek: 3, priceInr: 999, summary: 'A short summary for the test.', level: 'Beginner', goal: 'Strength', accent: 'teal', active: true };
  const c = await A.req('POST', '/api/admin/programs', body); assert.equal(c.status, 200);
  assert.equal((await A.req('POST', '/api/admin/programs', { ...body, weeks: 99 })).status, 400);
  assert.equal((await A.req('PATCH', `/api/admin/programs/${c.body.id}`, { ...body, priceInr: 1200, active: false })).status, 200);
  assert.equal(db.prepare('SELECT price_inr,active FROM programs WHERE id=?').get(c.body.id).active, 0);
  const l = await A.req('GET', '/api/admin/programs'); assert.ok(l.body.rows.some((p) => p.title === 'Test Program'));
  const f = await A.req('GET', '/api/admin/foods?q=paneer'); assert.equal(f.status, 200); assert.ok(f.body.summary.total > 100);
});
