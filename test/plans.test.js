import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { CATEGORIES, deriveCategories } from '../src/categories.js';
import { grantPlan } from './fakes.js';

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
// Building your own plan is for members, so test accounts get a membership of the given kind unless a test asks for a free one (member = null).
const signup = async (n, e, member = 'monthly') => { const c = new Client(); assert.equal((await c.req('POST', '/api/auth/signup', { name: n, email: e, password: 'longenough1' })).status, 200); if (member) grantPlan(db, db.prepare('SELECT id FROM users WHERE email=?').get(e).id, member); return c; };
const names = (n, muscle) => db.prepare('SELECT name FROM exercises WHERE muscle=? LIMIT ?').all(muscle, n).map((r) => r.name);
const plan = (over = {}) => ({ name: 'My push day', kind: 'custom', category: 'Hypertrophy', data: { split: 'Custom', level: 'Beginner', style: 'muscle', equipment: ['none', 'dumbbell'], days: [{ d: 0, name: 'Push', items: names(3, 'Chest').map((n) => ({ n, s: 3, r: '8–12', t: '60–90s' })) }] }, ...over });

test('every exercise has a category and every category is well stocked', async () => {
  const rows = db.prepare('SELECT categories FROM exercises').all().map((r) => JSON.parse(r.categories));
  assert.equal(rows.length, 360); assert.ok(rows.every((c) => c.length >= 1 && c.every((x) => CATEGORIES.includes(x))));
  for (const cat of CATEGORIES) assert.ok(rows.filter((c) => c.includes(cat)).length >= 10, `${cat} has too few exercises`);
  const r = await (await fetch(base + '/api/exercises')).json(); assert.deepEqual(r.categories, CATEGORIES); assert.ok(Array.isArray(r.exercises[0].c));
  assert.ok(deriveCategories({ name: 'Barbell bench press', muscle: 'Chest', equipment: 'barbell', level: 'Intermediate' }).includes('Powerlifting'));
  assert.ok(deriveCategories({ name: 'Push-up', muscle: 'Chest', equipment: 'none', level: 'Beginner' }).includes('Calisthenics'));
});

test('plans: log in required, saved, edited, activated and deleted', async () => {
  assert.equal((await new Client().req('POST', '/api/training-plans', plan())).status, 401);
  const a = await signup('Asha', 'asha@example.com');
  let r = await a.req('POST', '/api/training-plans', plan()); assert.equal(r.status, 200); const first = r.body.id;
  assert.equal(r.body.state.plans.length, 1); assert.equal(r.body.state.plans[0].active, true);           // the first plan becomes active on its own
  r = await a.req('POST', '/api/training-plans', plan({ name: 'Second plan' })); const second = r.body.id; assert.equal(r.body.state.plans.find((p) => p.id === second).active, false);
  r = await a.req('POST', `/api/training-plans/${second}/activate`); assert.equal(r.body.plans.find((p) => p.id === second).active, true); assert.equal(r.body.plans.filter((p) => p.active).length, 1);
  r = await a.req('PUT', `/api/training-plans/${first}`, plan({ name: 'Renamed' })); assert.equal(r.body.plans.find((p) => p.id === first).name, 'Renamed');
  r = await a.req('DELETE', `/api/training-plans/${second}`); assert.equal(r.body.plans.length, 1); assert.equal(r.body.plans[0].active, true);   // deleting the active plan promotes another
});

test('plans: building your own is for members whatever the length; generated plans are open to everyone', async () => {
  const free = await signup('Fay', 'fay@example.com', null);
  const r = await free.req('POST', '/api/training-plans', plan()); assert.equal(r.status, 403); assert.equal(r.body.code, 'membership_required'); assert.equal(r.body.feature, 'customBuild');
  assert.equal((await free.req('GET', '/api/state')).body.access.customBuild, false);
  const g = await free.req('POST', '/api/training-plans', plan({ kind: 'generated', name: 'Generated for Fay' })); assert.equal(g.status, 200);   // the generator stays free
  assert.equal((await free.req('PUT', `/api/training-plans/${g.body.id}`, plan({ kind: 'custom', name: 'Now custom' }))).status, 403);              // and cannot be turned into a custom plan
  for (const [email, kind] of [['m1@example.com', 'monthly'], ['m6@example.com', 'half-yearly'], ['m12@example.com', 'yearly']]) {
    const m = await signup('Mem', email, kind); const ok = await m.req('POST', '/api/training-plans', plan()); assert.equal(ok.status, 200, kind);
    assert.equal((await m.req('GET', '/api/state')).body.access.customBuild, true);
  }
  db.prepare("UPDATE subscriptions SET expires_at='2020-01-01T00:00:00.000Z' WHERE plan='monthly'").run();                                            // an ended membership is a free account again
  const old = await new Client().req('POST', '/api/auth/login', { email: 'm1@example.com', password: 'longenough1' }); assert.equal(old.status, 200);
});

test('plans: bad data is refused', async () => {
  const a = await signup('Ben', 'ben@example.com'), post = (p) => a.req('POST', '/api/training-plans', p);
  assert.match((await post(plan({ name: ' ' }))).body.error, /name/i);
  assert.match((await post(plan({ data: { days: [{ d: 0, name: 'x', items: [{ n: 'Made up lift', s: 3, r: '5' }] }] } }))).body.error, /not in the library/);
  assert.equal((await post(plan({ data: { days: [{ d: 0, items: names(1, 'Back').map((n) => ({ n })) }, { d: 0, items: names(1, 'Back').map((n) => ({ n })) }] } }))).status, 400); // same weekday twice
  assert.equal((await post(plan({ data: { days: [{ d: 9, items: names(1, 'Back').map((n) => ({ n })) }] } }))).status, 400);
  assert.equal((await post(plan({ data: { days: [{ d: 0, items: names(13, 'Back').map((n) => ({ n })) }] } }))).status, 400);              // too many exercises in a day
  assert.equal((await post(plan({ data: { days: [{ d: 0, items: [] }] } }))).status, 400);                                                     // no exercises at all
  assert.equal((await post(plan({ category: 'Nonsense' }))).status, 400);
  const p = await post(plan({ name: '<b>Bold</b> plan' })); assert.ok(!p.body.state.plans[0].name.includes('<'));                              // markup is stripped
});

test('plans: limit of twelve, and nobody can touch another member’s plan', async () => {
  const c = await signup('Cara', 'cara@example.com'), d = await signup('Dev', 'dev@example.com');
  let id; for (let i = 0; i < 12; i++) id = (await c.req('POST', '/api/training-plans', plan({ name: 'Plan ' + i }))).body.id;
  const over = await c.req('POST', '/api/training-plans', plan()); assert.equal(over.status, 400); assert.match(over.body.error, /up to 12/);
  for (const [m, p] of [['PUT', `/api/training-plans/${id}`], ['DELETE', `/api/training-plans/${id}`], ['POST', `/api/training-plans/${id}/activate`]]) assert.equal((await d.req(m, p, plan())).status, 404);
  assert.equal((await d.req('GET', '/api/auth/me')).body.plans?.length ?? 0, 0);
});

test('the plan and exercise pages are served', async () => {
  for (const p of ['/plan', '/exercises']) { const r = await fetch(base + p); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /html/); }
});
