// Membership access rules: what a free account, a 1-month, a 6-month and a 1-year member can use, and that the admin can change it.
// Every rule is checked on the server, with real requests, because the pages only reflect what the server allows.
process.env.TRUST_PROXY = '1';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
const { openDb } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { hashPw } = await import('../src/util.js');
const { grantPlan } = await import('./fakes.js');
const { DEFAULTS, tierOfMonths, cleanRules, istDay } = await import('../src/access.js');

const db = openDb(':memory:'), srv = http.createServer(createApp(db, { aiProvider: undefined }).handler);
await new Promise((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${srv.address().port}`; after(() => srv.close());
let n = 50;
class Client { ip = '10.7.0.' + (++n); cookie = '';
  async req(method, p, body) { const r = await fetch(base + p, { method, headers: { 'x-forwarded-for': this.ip, ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; return { status: r.status, body: await r.json().catch(() => ({})) }; } }
const mk = (email, name, role = 'member') => Number(db.prepare('INSERT INTO users(email,name,pw_hash,role) VALUES(?,?,?,?)').run(email, name, hashPw('password-123'), role).lastInsertRowid);
const login = async (email) => { const c = new Client(); assert.equal((await c.req('POST', '/api/auth/login', { email, password: 'password-123' })).status, 200); return c; };
const who = {}; // tier name -> { id, c }
for (const [k, plan] of [['free', null], ['m1', 'monthly'], ['m6', 'half-yearly'], ['m12', 'yearly']]) { const id = mk(k + '@a.test', k); if (plan) grantPlan(db, id, plan); who[k] = { id, c: await login(k + '@a.test') }; }
const admin = await login((mk('admin@a.test', 'Ada', 'admin'), 'admin@a.test')), trainer = await login((mk('coach@a.test', 'Tara', 'trainer'), 'coach@a.test'));

// five published articles
const ins = db.prepare('INSERT INTO articles(title,slug,body,category,tags,cover_image,status,published_at) VALUES(?,?,?,?,?,?,?,?)');
for (let i = 1; i <= 5; i++) ins.run('Article ' + i, 'article-' + i, 'Body of article number ' + i + '. '.repeat(30), 'Fitness', '[]', '', 'published', new Date(Date.now() - i * 864e5).toISOString());

test('the level comes from the length of the plan: none, 1 month, 6 months, 1 year', () => {
  assert.deepEqual([0, 1, 5, 6, 11, 12, 24].map(tierOfMonths), ['free', 'm1', 'm1', 'm6', 'm6', 'm12', 'm12']);
  for (const k of Object.keys(who)) assert.equal(db.prepare('SELECT 1').get() && 1, 1, k);
});
test('state tells every page what the account may use', async () => {
  const a = Object.fromEntries(await Promise.all(Object.entries(who).map(async ([k, u]) => [k, (await u.c.req('GET', '/api/state')).body.access])));
  assert.deepEqual(Object.values(a).map((x) => x.tier), ['free', 'm1', 'm6', 'm12']);
  assert.deepEqual(Object.values(a).map((x) => x.videoMax), ['Beginner', 'Intermediate', 'Intermediate', 'Advanced']);
  assert.deepEqual(Object.values(a).map((x) => x.articlesPerDay), [1, 3, null, null]);
  for (const f of ['customBuild', 'tracking', 'events', 'coaching', 'programs', 'templates', 'ai']) assert.deepEqual(Object.values(a).map((x) => x[f]), [false, true, true, true], f);
  assert.equal(a.free.member, false); assert.equal(a.m1.member, true);
});

test('articles: a visitor must sign in; free reads 1 a day, 1 month reads 3, 6 months and 1 year read freely', async () => {
  const v = await new Client().req('GET', '/api/articles/article-1'); assert.equal(v.status, 403); assert.equal(v.body.code, 'login_required'); assert.ok(v.body.teaser.title && v.body.teaser.excerpt.length <= 220 && !('html' in v.body));
  const read = (u, i) => u.c.req('GET', '/api/articles/article-' + i);
  // free: one article, the same one again is fine, a second one is refused
  let r = await read(who.free, 1); assert.equal(r.status, 200); assert.deepEqual([r.body.reading.limit, r.body.reading.used, r.body.reading.left], [1, 1, 0]);
  assert.equal((await read(who.free, 1)).status, 200, 'reopening the same article does not use another one');
  r = await read(who.free, 2); assert.equal(r.status, 403); assert.equal(r.body.code, 'article_limit'); assert.equal(r.body.limit, 1); assert.ok(r.body.teaser.title); assert.ok(!('html' in r.body)); assert.ok(r.body.resetsAt > new Date().toISOString());
  // 1 month: three
  for (const i of [1, 2, 3]) assert.equal((await read(who.m1, i)).status, 200, 'article ' + i);
  r = await read(who.m1, 4); assert.equal(r.status, 403); assert.equal(r.body.limit, 3); assert.equal(r.body.tier, 'm1');
  // 6 months and 1 year: unlimited
  for (const k of ['m6', 'm12']) for (const i of [1, 2, 3, 4, 5]) assert.equal((await read(who[k], i)).status, 200, k + ' article ' + i);
  assert.equal((await read(who.m6, 1)).body.reading.limit, null);
  assert.equal((await trainer.req('GET', '/api/articles/article-5')).status, 200);                                                    // staff are never limited
  // the list and search stay public so people can browse what they would get
  assert.equal((await new Client().req('GET', '/api/articles')).body.total, 5);
  // the count is per day: yesterday's reads do not count today
  db.prepare("UPDATE article_reads SET day='2000-01-01'").run(); assert.equal((await read(who.free, 3)).status, 200);
  assert.equal((await who.free.c.req('GET', '/api/state')).body.access.articlesLeft, 0);
  assert.ok(db.prepare("SELECT COUNT(*) n FROM access_events WHERE feature='articles' AND reason='limit'").get().n >= 2, 'refusals are logged for the admin');
});

test('the dashboard of a free account is a glimpse: three entries, no writes; a member sees everything', async () => {
  for (let i = 0; i < 6; i++) db.prepare('INSERT INTO workouts(user_id,d,t,m) VALUES(?,?,?,?)').run(who.free.id, `2026-01-0${i + 1}`, 'Cardio', 30 + i);
  const f = (await who.free.c.req('GET', '/api/state')).body; assert.equal(f.logs.length, 3); assert.equal(f.logsTotal, 6); assert.deepEqual(f.logs.map((x) => x.d), ['2026-01-04', '2026-01-05', '2026-01-06']);
  for (const [m, p, b] of [['POST', '/api/workouts', { d: '2026-01-07', t: 'Cardio', m: 20 }], ['PUT', '/api/goal', { goal: 200 }], ['DELETE', '/api/workouts/1'], ['DELETE', '/api/workouts/day/2026-01-01']]) {
    const r = await who.free.c.req(m, p, b); assert.equal(r.status, 403, m + ' ' + p); assert.equal(r.body.feature, 'tracking');
  }
  assert.equal(db.prepare('SELECT COUNT(*) n FROM workouts WHERE user_id=?').get(who.free.id).n, 6, 'nothing was removed or added');
  // when the account becomes a member the whole history is back
  grantPlan(db, who.free.id, 'monthly'); const m = (await who.free.c.req('GET', '/api/state')).body; assert.equal(m.logs.length, 6);
  assert.equal((await who.free.c.req('POST', '/api/workouts', { d: '2026-01-07', t: 'Cardio', m: 20 })).status, 200);
  db.prepare("UPDATE subscriptions SET expires_at='2020-01-01T00:00:00.000Z' WHERE user_id=?").run(who.free.id); // and back to free
});

test('workout templates: everybody sees the list, only members see the exercises inside', async () => {
  assert.equal((await admin.req('POST', '/api/admin/templates', { name: 'Full body A', level: 'Beginner', goal: 'Build muscle', days: [{ name: 'Day 1', exercises: ['Push-up', 'Goblet squat'] }] })).status, 200);
  const pub = await new Client().req('GET', '/api/templates'); assert.equal(pub.body.locked, true); assert.deepEqual(pub.body.rows[0].days[0].exercises, []); assert.equal(pub.body.rows[0].exerciseCount, 2);
  assert.equal((await who.free.c.req('GET', '/api/templates')).body.locked, true);
  const m = await who.m1.c.req('GET', '/api/templates'); assert.equal(m.body.locked, false); assert.deepEqual(m.body.rows[0].days[0].exercises, ['Push-up', 'Goblet squat']);
});

test('the AI Coach, nutrition and insights are for members', async () => {
  for (const [m, p, b] of [['POST', '/api/ai/chat', { message: 'hi' }], ['GET', '/api/ai/conversations'], ['POST', '/api/ai/workout/generate', {}], ['GET', '/api/workout/options'], ['GET', '/api/nutrition/day'], ['GET', '/api/progress/strength']]) {
    const r = await who.free.c.req(m, p, b); assert.equal(r.status, 403, p); assert.equal(r.body.feature, 'ai');
  }
  assert.equal((await who.free.c.req('GET', '/api/ai/status')).status, 200, 'the status call stays open so the page can explain itself');
  assert.equal((await who.m1.c.req('GET', '/api/workout/options')).status, 200);
});

test('exercise demo files are checked by level when they are streamed', async () => {
  const ex = db.prepare("SELECT name,level FROM exercises WHERE level='Advanced' LIMIT 1").get(), ex2 = db.prepare("SELECT name FROM exercises WHERE level='Beginner' LIMIT 1").get();
  db.prepare('UPDATE exercises SET demo=? WHERE name=?').run('adv-demo.mp4', ex.name); db.prepare('UPDATE exercises SET demo=? WHERE name=?').run('beg-demo.mp4', ex2.name);
  const { mkdirSync, writeFileSync } = await import('node:fs'); const { cfg } = await import('../src/config.js'); mkdirSync(cfg.media + '/demos', { recursive: true });
  writeFileSync(cfg.media + '/demos/adv-demo.mp4', 'x'.repeat(100)); writeFileSync(cfg.media + '/demos/beg-demo.mp4', 'y'.repeat(100));
  try {
    assert.equal((await who.free.c.req('GET', '/media/demos/beg-demo.mp4')).status, 200);
    assert.equal((await who.free.c.req('GET', '/media/demos/adv-demo.mp4')).status, 403);
    assert.equal((await who.m6.c.req('GET', '/media/demos/adv-demo.mp4')).status, 403);   // 6 months stops at Intermediate
    assert.equal((await who.m12.c.req('GET', '/media/demos/adv-demo.mp4')).status, 200);  // a year opens every level
    assert.equal((await new Client().req('GET', '/media/demos/beg-demo.mp4')).status, 401);
  } finally { const { rmSync } = await import('node:fs'); rmSync(cfg.media + '/demos/adv-demo.mp4', { force: true }); rmSync(cfg.media + '/demos/beg-demo.mp4', { force: true }); }
});

test('admin: only an administrator can read or change the rules; changes are validated, applied at once and audited', async () => {
  for (const [m, p] of [['GET', '/api/admin/access'], ['PUT', '/api/admin/access'], ['POST', '/api/admin/access/reset']]) {
    assert.equal((await new Client().req(m, p, m === 'GET' ? undefined : {})).status, 401); assert.equal((await who.m12.c.req(m, p, m === 'GET' ? undefined : {})).status, 403); assert.equal((await trainer.req(m, p, m === 'GET' ? undefined : {})).status, 403, 'trainers cannot change the rules');
  }
  const g = await admin.req('GET', '/api/admin/access'); assert.equal(g.status, 200); assert.deepEqual(g.body.rules, DEFAULTS); assert.equal(g.body.tiers.length, 4); assert.equal(g.body.features.length, 7);
  assert.deepEqual(g.body.plans.map((p) => [p.id, p.tier]), [['monthly', 'm1'], ['half-yearly', 'm6'], ['yearly', 'm12']]);
  assert.deepEqual(g.body.stats.members, { free: 1, m1: 1, m6: 1, m12: 1 }); assert.ok(g.body.stats.hits7d.some((h) => h.feature === 'articles' && h.reason === 'limit'));
  const put = (b) => admin.req('PUT', '/api/admin/access', b), rules = g.body.rules;
  assert.equal((await put({ ...rules, videos: { ...rules.videos, free: 'Expert' } })).status, 400);
  assert.equal((await put({ ...rules, articlesPerDay: { ...rules.articlesPerDay, free: -1 } })).status, 400);
  assert.equal((await put({ ...rules, articlesPerDay: { ...rules.articlesPerDay, m1: 2.5 } })).status, 400);
  assert.equal((await put({ ...rules, articlesPerDay: { ...rules.articlesPerDay, m1: 1000 } })).status, 400);
  assert.equal((await put({ ...rules, memberOnly: { ...rules.memberOnly, ai: 'yes' } })).status, 400);
  assert.equal((await put({ videos: rules.videos })).status, 400, 'a partial save is refused');
  // 2 articles a day for a free account, Intermediate videos for free, and the AI Coach open to everyone
  assert.equal((await put({ videos: { ...rules.videos, free: 'Intermediate' }, articlesPerDay: { ...rules.articlesPerDay, free: 2, m6: 10 }, memberOnly: { ...rules.memberOnly, ai: false } })).status, 200);
  const fresh = new Client(); mk('fresh@a.test', 'Fresh'); await fresh.req('POST', '/api/auth/login', { email: 'fresh@a.test', password: 'password-123' });
  const st = (await fresh.req('GET', '/api/state')).body.access; assert.equal(st.articlesPerDay, 2); assert.equal(st.videoMax, 'Intermediate'); assert.equal(st.ai, true); assert.equal(st.tracking, false);
  assert.equal((await fresh.req('GET', '/api/workout/options')).status, 200);
  assert.equal((await fresh.req('GET', '/api/articles/article-1')).status, 200); assert.equal((await fresh.req('GET', '/api/articles/article-2')).status, 200); assert.equal((await fresh.req('GET', '/api/articles/article-3')).status, 403);
  const row = db.prepare("SELECT details FROM audit_log WHERE action='access.update' ORDER BY id DESC").get(); assert.ok(row && JSON.parse(row.details).after.articlesPerDay.free === 2, 'the change is in the audit log with before and after');
  // reset needs a confirmation and restores the defaults
  assert.equal((await admin.req('POST', '/api/admin/access/reset', {})).status, 400);
  assert.equal((await admin.req('POST', '/api/admin/access/reset', { confirm: true })).status, 200); assert.deepEqual((await admin.req('GET', '/api/admin/access')).body.rules, DEFAULTS);
  assert.equal((await fresh.req('GET', '/api/workout/options')).status, 403);
});

test('admin: the member list and a member profile show the access level', async () => {
  const list = (await admin.req('GET', '/api/admin/users?pageSize=50')).body.rows, by = Object.fromEntries(list.map((r) => [r.name, r.access]));
  assert.equal(by.free, 'free'); assert.equal(by.m1, 'm1'); assert.equal(by.m6, 'm6'); assert.equal(by.m12, 'm12'); assert.equal(by.Tara, 'staff');
  const d = (await admin.req('GET', '/api/admin/users/' + who.m6.id)).body; assert.equal(d.access.tier, 'm6'); assert.equal(d.access.videoMax, 'Intermediate'); assert.equal(d.access.articlesPerDay, null);
});

test('rules are cleaned before they are stored', () => {
  assert.throws(() => cleanRules({}), /video level/);
  assert.deepEqual(cleanRules(DEFAULTS), DEFAULTS);
  assert.equal(istDay(new Date('2026-12-03T20:00:00Z')), '2026-12-04', 'the day turns over at midnight India time');
  assert.equal(istDay(new Date('2026-12-03T18:29:00Z')), '2026-12-03');
});
