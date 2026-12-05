// Phase 2 tests. No paid AI is ever called: the vendor tests use a local fake server and the feature tests use a scripted provider.
// Passing these proves Repwise's own logic (validation, isolation, limits, grounding). It does not prove a real vendor account works.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { cfg } from '../src/config.js';
import { makeProvider, ProviderError } from '../src/ai/provider.js';
import { check, S, ungroundedNumbers, allowedNumbers } from '../src/ai/schema.js';
import { screenInput, clampTargets } from '../src/ai/safety.js';
import { estimateTargets } from '../src/nutrition.js';
import { mockComplete } from '../src/ai/mock.js';
import { grantPlan } from './fakes.js';

const serve = (handler) => new Promise((ok) => { const s = http.createServer(async (req, res) => { const ch = []; for await (const c of req) ch.push(c); await handler(req, Buffer.concat(ch).toString(), res); }); s.listen(0, '127.0.0.1', () => ok({ s, url: 'http://127.0.0.1:' + s.address().port })); });
const saved = { ...cfg.ai };
const setAi = (o) => Object.assign(cfg.ai, o);

// A provider whose answers are written by the test. It records every request so the tests can inspect what would be sent to a vendor.
function fake(handler) {
  const calls = [];
  const run = async (r) => { calls.push(r); const t = await handler(r, calls.length); return { text: typeof t === 'string' ? t : JSON.stringify(t), usage: { in: 12, out: 7 }, model: 'fake-1' }; };
  return { calls, name: () => 'fake', label: () => 'fake', model: () => 'fake-1', configured: () => true, supportsStream: () => true, complete: run,
    stream: async (r, onDelta) => { const o = await run(r); for (const p of o.text.match(/\S+\s*/g) || []) onDelta(p); return o; } };
}

let srv, base, db, ctl, provider, ipn = 1;
const wasTrust = cfg.trustProxy;
class Client {
  cookie = ''; ip = `10.${(ipn >> 16) & 255}.${(ipn >> 8) & 255}.${ipn++ & 255}`; // every test client is a different address, so per-IP limits do not mix them up
  async req(method, path, body) {
    const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie, 'x-forwarded-for': this.ip }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { /* stream or empty */ }
    return { status: r.status, body: j, text, type: r.headers.get('content-type') || '' };
  }
}
// The AI Coach is a member feature, so test accounts get a 1-month plan unless a test asks for a free account (plan = null).
const mk = async (name, role, plan = 'monthly') => { const c = new Client(); const e = name.toLowerCase() + '@x.test'; await c.req('POST', '/api/auth/signup', { name, email: e, password: 'password-123' }); if (role) db.prepare('UPDATE users SET role=? WHERE email=?').run(role, e); const id = db.prepare('SELECT id FROM users WHERE email=?').get(e).id; if (plan) grantPlan(db, id, plan); return { c, id, email: e }; };

before(async () => {
  cfg.trustProxy = true; setAi({ perMinute: 1000, freeDailyLimit: 10, dailyLimit: 30 });
  db = openDb(':memory:');
  provider = fake(async (r) => (r.json ? (await mockComplete(r)).text : 'Here is a general answer about training.'));
  ctl = createApp(db, { aiProvider: provider });
  srv = http.createServer(ctl.handler); await new Promise((r) => srv.listen(0, r)); base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => { srv.close(); setAi(saved); cfg.trustProxy = wasTrust; });

/* ---------------- provider adapters (against a local fake vendor) ---------------- */
test('provider: anthropic and openai adapters send the key server-side, parse answers and map failures', async () => {
  const seen = [];
  const v = await serve((req, body, res) => {
    const b = JSON.parse(body); seen.push({ url: req.url, key: req.headers['x-api-key'] || req.headers.authorization, b });
    if (req.headers['x-api-key'] === 'bad' || req.headers.authorization === 'Bearer bad') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'invalid key bad' } })); }
    if (req.url === '/v1/messages') {
      if (b.stream) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 5 }, model: 'm' } })}\n\n`); for (const t of ['Hel', 'lo']) res.write(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } })}\n\n`); res.write(`data: ${JSON.stringify({ type: 'message_delta', usage: { output_tokens: 2 } })}\n\n`); return res.end(); }
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ content: [{ type: 'text', text: 'hi' }], usage: { input_tokens: 3, output_tokens: 1 }, model: 'claude-x' }));
    }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'yo' } }], usage: { prompt_tokens: 4, completion_tokens: 2 }, model: 'gpt-x' }));
  });
  const mkp = (provider, key) => makeProvider(() => ({ provider, key, model: 'm', baseUrl: v.url, maxOutputTokens: 100, timeoutMs: 5000, retries: 0 }));
  const req = { system: 'sys', messages: [{ role: 'user', content: 'hello' }] };
  const a = await mkp('anthropic', 'sk-good').complete(req); assert.equal(a.text, 'hi'); assert.deepEqual(a.usage, { in: 3, out: 1 });
  assert.equal(seen[0].key, 'sk-good'); assert.equal(seen[0].b.system, 'sys');
  const o = await mkp('openai', 'sk-good').complete(req); assert.equal(o.text, 'yo'); assert.equal(seen[1].key, 'Bearer sk-good'); assert.equal(seen[1].b.messages[0].role, 'system');
  const pieces = []; const st = await mkp('anthropic', 'sk-good').stream(req, (t) => pieces.push(t)); assert.equal(st.text, 'Hello'); assert.deepEqual(pieces, ['Hel', 'lo']);
  await assert.rejects(() => mkp('anthropic', 'bad').complete(req), (e) => e instanceof ProviderError && e.kind === 'auth');
  await assert.rejects(() => makeProvider(() => ({ provider: 'anthropic', key: '', model: 'm' })).complete(req), (e) => e.kind === 'not_configured');
  v.s.close();
});
test('provider: retries a temporary vendor error once, then gives up with a safe error', async () => {
  let n = 0; const v = await serve((req, body, res) => { n++; if (n === 1) { res.writeHead(500, { 'content-type': 'application/json' }); return res.end('{}'); } res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: {} })); });
  const p = makeProvider(() => ({ provider: 'openai', key: 'k', model: 'm', baseUrl: v.url, timeoutMs: 5000, retries: 1, retryDelayMs: 1 }));
  assert.equal((await p.complete({ system: 's', messages: [{ role: 'user', content: 'x' }] })).text, 'ok'); assert.equal(n, 2); v.s.close();
});
test('provider: the mock provider is refused in production', () => {
  const was = cfg.prod; cfg.prod = true; try { assert.equal(makeProvider(() => ({ provider: 'mock' })).configured(), false); } finally { cfg.prod = was; }
});

/* ---------------- validation, safety, grounding ---------------- */
test('validation: answers must match the schema, extra problems are reported', () => {
  const sc = S.obj({ headline: S.str({ max: 20 }), items: S.arr(S.int(1, 5), { max: 2 }) }, ['headline']);
  assert.equal(check(sc, { headline: 'ok', items: [1, 2] }).ok, true);
  assert.equal(check(sc, { headline: 'x'.repeat(50) }).value.headline.length, 20);            // over-long text is cut, not trusted
  assert.equal(check(sc, { items: [1] }).ok, false); assert.equal(check(sc, { headline: 'a', items: [9] }).ok, false); assert.equal(check(sc, { headline: 'a', items: ['x'] }).ok, false); assert.equal(check(sc, 'not an object').ok, false);
  const many = check(sc, { headline: 'a', items: [1, 2, 3] }); assert.ok(!many.ok || many.value.items.length <= 2);
  assert.deepEqual(ungroundedNumbers('You trained 3 times, up 12 percent.', allowedNumbers({ sessions: 3 })), [12]);
});
test('safety: emergencies are redirected, calorie floor and protein ceiling are enforced', () => {
  assert.equal(screenInput('I have chest pain and feel faint').level, 'block'); assert.notEqual(screenInput('how do I do a squat').level, 'block'); assert.equal(screenInput('my knee hurts when I squat').level, 'caution');
  const c = clampTargets({ kcal: 800, protein_g: 400, carbs_g: 100, fat_g: 20 }, { weightKg: 70 }); assert.ok(c.kcal >= 1200 && c.protein_g <= 70 * 3);
  const t = estimateTargets({ age: 30, sex: 'male', height_cm: 175, weight_kg: 72, activity: 'light' }, 'lose'); assert.ok(t.kcal >= 1200);
});

/* ---------------- access control ---------------- */
test('AI endpoints need a login', async () => {
  const c = new Client();
  for (const [m, p] of [['GET', '/api/ai/status'], ['GET', '/api/ai/usage'], ['POST', '/api/ai/chat'], ['GET', '/api/ai/conversations'], ['POST', '/api/ai/workout/generate'], ['POST', '/api/ai/workout/review'], ['POST', '/api/ai/progress/analyze'], ['POST', '/api/ai/nutrition/analyze'], ['GET', '/api/nutrition/day'], ['GET', '/api/progress/overview'], ['GET', '/api/workout/options'], ['GET', '/api/ai/profile']])
    assert.equal((await c.req(m, p, m === 'POST' ? {} : undefined)).status, 401, `${m} ${p}`);
});
test('usage dashboard for administrators is not open to members', async () => {
  const m = await mk('Mia'); assert.equal((await m.c.req('GET', '/api/ai/admin/usage')).status, 403);
  const a = await mk('Adm', 'admin'); const r = await a.c.req('GET', '/api/ai/admin/usage'); assert.equal(r.status, 200); assert.equal(r.body.configured, true);
});

/* ---------------- conversations: persistence, isolation, deletion, context ---------------- */
test('coach: conversations persist, belong to their owner, and can be deleted', async () => {
  const a = await mk('Cora'), b = await mk('Bram');
  provider.calls.length = 0;
  let r = await a.c.req('POST', '/api/ai/chat', { message: 'How often should I train?' }); assert.equal(r.status, 200);
  const id = r.body.conversation.id; assert.match(r.body.message.content, /general answer/);
  r = await a.c.req('POST', '/api/ai/chat', { conversationId: id, message: 'And rest days?' }); assert.equal(r.body.conversation.id, id);
  const second = provider.calls.at(-1); assert.ok(second.messages.some((m) => m.content === 'How often should I train?'), 'earlier turns are sent for context');
  r = await a.c.req('GET', '/api/ai/conversations/' + id); assert.equal(r.body.conversation.messages.length, 4);
  assert.equal((await b.c.req('GET', '/api/ai/conversations/' + id)).status, 404);           // another member cannot read it
  assert.equal((await b.c.req('DELETE', '/api/ai/conversations/' + id)).status, 404);          // or delete it
  assert.equal((await b.c.req('POST', '/api/ai/chat', { conversationId: id, message: 'hi' })).status, 404);
  assert.deepEqual((await b.c.req('GET', '/api/ai/conversations')).body.conversations, []);
  assert.equal((await a.c.req('DELETE', '/api/ai/conversations/' + id)).status, 200); assert.equal((await a.c.req('GET', '/api/ai/conversations/' + id)).status, 404);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ai_messages WHERE conversation_id=?').get(id).n, 0);   // messages go with it
  await a.c.req('POST', '/api/ai/chat', { message: 'one' }); await a.c.req('POST', '/api/ai/chat', { message: 'two' });
  assert.equal((await a.c.req('DELETE', '/api/ai/conversations')).status, 200); assert.equal((await a.c.req('GET', '/api/ai/conversations')).body.conversations.length, 0);
  assert.ok((await b.c.req('POST', '/api/ai/chat', { message: 'bram first' })).status === 200); // Bram's own data was untouched by Cora's clear-all
  assert.equal((await b.c.req('GET', '/api/ai/conversations')).body.conversations.length, 1);
});
test('coach: empty or oversized messages are rejected before the model is called', async () => {
  const a = await mk('Vera'); provider.calls.length = 0;
  assert.equal((await a.c.req('POST', '/api/ai/chat', { message: '   ' })).status, 400); assert.equal((await a.c.req('POST', '/api/ai/chat', { message: 'x'.repeat(5000) })).status, 400); assert.equal(provider.calls.length, 0);
});
test('coach: an emergency message gets a safety reply and never reaches the model', async () => {
  const a = await mk('Emi'); provider.calls.length = 0;
  const r = await a.c.req('POST', '/api/ai/chat', { message: 'I have chest pain and dizziness during squats' }); assert.equal(r.status, 200);
  assert.equal(provider.calls.length, 0); assert.match(r.body.message.content, /emergency|medical help/i);
});
test('coach: the model only receives this member\'s own data, never contact details, and respects the personalise switch', async () => {
  const a = await mk('Dora'), b = await mk('Egon');
  await a.c.req('PUT', '/api/ai/profile', { goal: 'Strength', experience: 'Intermediate', weightKg: 81, restrictions: 'sore left shoulder' });
  await b.c.req('PUT', '/api/ai/profile', { goal: 'Mobility', experience: 'Beginner', weightKg: 55, restrictions: 'asthma' });
  provider.calls.length = 0; await a.c.req('POST', '/api/ai/chat', { message: 'Plan my week' });
  const sys = provider.calls[0].system;
  assert.match(sys, /Strength/); assert.match(sys, /sore left shoulder/); assert.doesNotMatch(sys, /Mobility|asthma|egon|dora@x\.test|x\.test/i);
  await a.c.req('PUT', '/api/ai/profile', { personalize: false }); provider.calls.length = 0; await a.c.req('POST', '/api/ai/chat', { message: 'Plan my week again' });
  assert.doesNotMatch(provider.calls[0].system, /Strength|sore left shoulder|81/);
});
test('coach: tells the model what is recorded and what is missing so it does not invent data', async () => {
  const a = await mk('Finn'); provider.calls.length = 0; const r = await a.c.req('POST', '/api/ai/chat', { message: 'How am I doing?' });
  assert.ok(r.body.message.meta.missing.length > 0); assert.match(provider.calls[0].system, /not_provided|not provided|missing/i);
});
test('profile: values are validated and trimmed', async () => {
  const a = await mk('Gwen');
  for (const bad of [{ age: 5 }, { weightKg: 900 }, { goal: 'Flying' }, { sex: 'x' }, { daysPerWeek: 9 }]) assert.equal((await a.c.req('PUT', '/api/ai/profile', bad)).status, 400, JSON.stringify(bad));
  const r = await a.c.req('PUT', '/api/ai/profile', { goal: 'Hypertrophy', restrictions: '  <b>knee</b>  \n pain ', equipment: ['dumbbell', 'rocket'] });
  assert.doesNotMatch(r.body.profile.restrictions, /[<>\n]/); assert.match(r.body.profile.restrictions, /knee/); assert.deepEqual(r.body.profile.equipment, ['dumbbell']);
});
test('coach: streaming sends deltas then a final result, and saves the answer', async () => {
  const a = await mk('Hugo'); const r = await a.c.req('POST', '/api/ai/chat', { message: 'Stream please', stream: true });
  assert.match(r.type, /text\/event-stream/); assert.match(r.text, /event: delta/); assert.match(r.text, /event: done/);
  assert.equal((await a.c.req('GET', '/api/ai/conversations')).body.conversations[0].messages, 2);
});

/* ---------------- usage limits and entitlements ---------------- */
test('usage: free accounts are locked out, members hit their daily limit, failures are not charged', async () => {
  const f = await mk('Fern', null, null); const fr = await f.c.req('POST', '/api/ai/chat', { message: 'hello' });
  assert.equal(fr.status, 403); assert.equal(fr.body.code, 'membership_required'); assert.equal(fr.body.feature, 'ai');
  const a = await mk('Ivy'); setAi({ dailyLimit: 2 });
  assert.equal((await a.c.req('POST', '/api/ai/chat', { message: 'one' })).status, 200); assert.equal((await a.c.req('POST', '/api/ai/chat', { message: 'two' })).status, 200);
  const r = await a.c.req('POST', '/api/ai/chat', { message: 'three' }); assert.equal(r.status, 429); assert.match(r.body.error, /used all 2/i);
  const u = (await a.c.req('GET', '/api/ai/usage')).body; assert.equal(u.dailyLimit, 2); assert.equal(u.remainingToday, 0);
  setAi({ dailyLimit: 30 });
  const t = await mk('Trent', 'trainer', null); assert.equal((await t.c.req('GET', '/api/ai/usage')).body.dailyLimit, cfg.ai.dailyLimit); // staff use the Pro allowance
  // a vendor failure releases the reserved request
  const bad = createApp(db, { aiProvider: { ...fake(() => ''), complete: async () => { throw new ProviderError('server', 'boom'); }, stream: async () => { throw new ProviderError('server', 'boom'); } } });
  const s2 = http.createServer(bad.handler); await new Promise((ok) => s2.listen(0, ok)); const old = base; base = `http://127.0.0.1:${s2.address().port}`;
  try { const u2 = await mk('Jade'); const before = (await u2.c.req('GET', '/api/ai/usage')).body.remainingToday; const f = await u2.c.req('POST', '/api/ai/chat', { message: 'hi' }); assert.equal(f.status, 502); assert.doesNotMatch(JSON.stringify(f.body), /boom/); assert.equal((await u2.c.req('GET', '/api/ai/usage')).body.remainingToday, before); }
  finally { base = old; s2.close(); }
});
test('usage: parallel requests cannot slip past the daily limit', async () => {
  const a = await mk('Kai'); setAi({ dailyLimit: 3 });
  const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => a.c.req('POST', '/api/ai/chat', { message: 'p' + i })));
  assert.equal(rs.filter((r) => r.status === 200).length, 3); setAi({ dailyLimit: 30 });
});
test('usage: the per-minute rate limit applies', async () => {
  const a = await mk('Lia'); setAi({ perMinute: 2 });
  const rs = []; for (let i = 0; i < 4; i++) rs.push((await a.c.req('POST', '/api/ai/chat', { message: 'r' + i })).status);
  setAi({ perMinute: 1000 }); assert.deepEqual(rs, [200, 200, 429, 429]);
});
test('usage: tokens are logged per request without storing the question text', async () => {
  const a = await mk('Max'); await a.c.req('POST', '/api/ai/chat', { message: 'secret-question-123' });
  const row = db.prepare('SELECT * FROM ai_usage WHERE user_id=? ORDER BY id DESC').get(a.id); assert.ok(row); assert.equal(row.feature, 'coach'); assert.ok(row.tokens_in > 0);
  assert.doesNotMatch(JSON.stringify(row), /secret-question-123/);
});
test('entitlements: the AI Coach and its reports need a membership; staff are never blocked', async () => {
  const f = await mk('Nell', null, null);
  for (const period of ['week', 'month']) { const r = await f.c.req('POST', '/api/ai/progress/analyze', { period }); assert.equal(r.status, 403, period); assert.equal(r.body.code, 'membership_required'); }
  const a = await mk('Nora');
  assert.equal((await a.c.req('POST', '/api/ai/progress/analyze', { period: 'week' })).status, 200); assert.equal((await a.c.req('POST', '/api/ai/progress/analyze', { period: 'month' })).status, 200);
  const t = await mk('Tess', 'trainer', null); assert.equal((await t.c.req('POST', '/api/ai/progress/analyze', { period: 'month' })).status, 200);
});

/* ---------------- progress analyst ---------------- */
test('progress: numbers come from the database and the AI may not add its own', async () => {
  const a = await mk('Opal'), today = new Date().toISOString().slice(0, 10);
  db.prepare('INSERT INTO workouts(user_id,d,t,m) VALUES(?,?,?,?)').run(a.id, today, 'Strength', 40);
  const ov = (await a.c.req('GET', '/api/progress/overview?period=week')).body; assert.equal(ov.current.sessions, 1); assert.equal(ov.current.minutes, 40);
  const bad = createApp(db, { aiProvider: fake(() => ({ headline: 'You trained 11 times and lifted 9999 kg!', improved: [], declined: [], consistent: [], areas_to_improve: [], next_steps: [], caveats: [] })) });
  const s2 = http.createServer(bad.handler); await new Promise((ok) => s2.listen(0, ok)); const old = base; base = `http://127.0.0.1:${s2.address().port}`;
  try { const c = new Client(); await c.req('POST', '/api/auth/login', { email: a.email, password: 'password-123' }); const r = await c.req('POST', '/api/ai/progress/analyze', { period: 'week' }); assert.equal(r.status, 200); assert.equal(r.body.report.source, 'data-only'); assert.doesNotMatch(JSON.stringify(r.body.report.narrative), /9999/); }
  finally { base = old; s2.close(); }
  const good = (await a.c.req('POST', '/api/ai/progress/analyze', { period: 'week' })).body; assert.ok(good.report.id);
  assert.equal((await a.c.req('GET', '/api/progress/reports')).body.reports.length >= 1, true);
  const other = await mk('Pia'); assert.equal((await other.c.req('GET', '/api/progress/reports/' + good.report.id)).status, 404); assert.equal((await other.c.req('DELETE', '/api/progress/reports/' + good.report.id)).status, 404);
});
test('progress: strength logging validates input and estimates 1RM', async () => {
  const a = await mk('Quin'), ex = db.prepare("SELECT name FROM exercises WHERE name LIKE '%bench%' LIMIT 1").get().name;
  const r = await a.c.req('POST', '/api/progress/strength', { exercise: ex, weight_kg: 60, reps: 8, sets: 3 }); assert.equal(r.status, 200); assert.equal(r.body.est1rm, Math.round(60 * (1 + 8 / 30) * 10) / 10);
  for (const bad of [{ exercise: 'Not a real lift', weight_kg: 1, reps: 1 }, { exercise: ex, weight_kg: -5, reps: 5 }, { exercise: ex, weight_kg: 5, reps: 0 }, { exercise: ex, weight_kg: 5, reps: 5, sets: 99 }]) assert.equal((await a.c.req('POST', '/api/progress/strength', bad)).status, 400);
});

/* ---------------- nutrition ---------------- */
test('nutrition: macros are calculated from stored per-100 g values, never from the client', async () => {
  const a = await mk('Rhea'), dal = (await a.c.req('GET', '/api/nutrition/foods?q=dal')).body.foods.find((f) => /toor/i.test(f.name)); assert.ok(dal);
  const r = await a.c.req('POST', '/api/nutrition/log', { meal: 'lunch', items: [{ food_id: dal.id, grams: 200, kcal: 1, protein: 999 }] });
  const it = r.body.meals.lunch.items[0]; assert.equal(it.kcal, Math.round(dal.kcal * 2 * 10) / 10); assert.notEqual(it.protein, 999); assert.equal(it.basis, 'reference');
  assert.equal(r.body.totals.kcal, Math.round(it.kcal));
  const p = await a.c.req('PATCH', '/api/nutrition/items/' + it.id, { grams: 100 }); assert.equal(p.body.meals.lunch.items[0].kcal, dal.kcal);
  assert.equal((await a.c.req('POST', '/api/nutrition/log', { meal: 'brunch', items: [{ food_id: dal.id, grams: 100 }] })).status, 400);
  assert.equal((await a.c.req('POST', '/api/nutrition/log', { meal: 'lunch', items: [{ food_id: dal.id, grams: 0 }] })).status, 400);
  assert.equal((await a.c.req('POST', '/api/nutrition/log', { meal: 'lunch', items: [{ food_id: 99999, grams: 100 }] })).status, 400);
});
test('nutrition: custom items are labelled as estimates and must add up (4/4/9 kcal per gram)', async () => {
  const a = await mk('Sam');
  const ok = await a.c.req('POST', '/api/nutrition/log', { meal: 'snack', items: [{ name: 'Mystery laddoo', grams: 50, estimate: { kcal: 200, protein: 3, carbs: 28, fat: 9 } }] }); assert.equal(ok.status, 200); assert.equal(ok.body.meals.snack.items[0].basis, 'estimate'); assert.equal(ok.body.estimatedItems, 1);
  assert.equal((await a.c.req('POST', '/api/nutrition/log', { meal: 'snack', items: [{ name: 'Nonsense', grams: 50, estimate: { kcal: 9000, protein: 1, carbs: 1, fat: 1 } }] })).status, 400);
});
test('nutrition: targets reject unsafe calories and day logs are private', async () => {
  const a = await mk('Tara'), b = await mk('Ulf');
  assert.equal((await a.c.req('PUT', '/api/nutrition/targets', { kcal: 900, protein_g: 80, carbs_g: 80, fat_g: 30 })).status, 400);
  assert.equal((await a.c.req('PUT', '/api/nutrition/targets', { kcal: 2200, protein_g: 140, carbs_g: 250, fat_g: 70 })).status, 200);
  assert.equal((await a.c.req('PUT', '/api/nutrition/targets', { auto: true })).status, 400);                  // no profile yet, so nothing is invented
  await a.c.req('PUT', '/api/ai/profile', { age: 30, sex: 'female', heightCm: 165, weightKg: 62, activity: 'light' });
  const est = await a.c.req('PUT', '/api/nutrition/targets', { auto: true, goal: 'lose' }); assert.equal(est.status, 200); assert.equal(est.body.targets.method, 'estimated'); assert.ok(est.body.targets.kcal >= 1200);
  const food = (await a.c.req('GET', '/api/nutrition/foods?limit=1')).body.foods[0]; const r = await a.c.req('POST', '/api/nutrition/log', { meal: 'lunch', items: [{ food_id: food.id, grams: 100 }] });
  const id = r.body.meals.lunch.items[0].id;
  assert.equal((await b.c.req('GET', '/api/nutrition/day')).body.totals.kcal, 0); assert.equal((await b.c.req('DELETE', '/api/nutrition/items/' + id)).status, 404); assert.equal((await b.c.req('PATCH', '/api/nutrition/items/' + id, { grams: 5 })).status, 404);
});
test('nutrition AI: the model picks foods by id; the server prices them and drops unknown foods', async () => {
  const a = await mk('Vik'), dalId = db.prepare("SELECT id,kcal FROM food_items WHERE name = 'Toor dal, boiled'").get();
  const good = { suggestions: [{ title: 'Dal bowl', meal: 'lunch', why: 'High protein', items: [{ food_id: dalId.id, grams: 150 }] }], tips: [] };
  const prov = fake((r, n) => (n === 1 ? { suggestions: [{ title: 'Bad', meal: 'lunch', why: 'x', items: [{ food_id: 987654, grams: 100 }] }], tips: [] } : good));   // first answer invents a food, the repair is valid
  const app2 = createApp(db, { aiProvider: prov }); const s2 = http.createServer(app2.handler); await new Promise((ok) => s2.listen(0, ok)); const old = base; base = `http://127.0.0.1:${s2.address().port}`;
  try { const c = new Client(); await c.req('POST', '/api/auth/login', { email: a.email, password: 'password-123' });
    const r = await c.req('POST', '/api/ai/nutrition/analyze', { task: 'suggest', meal: 'lunch' }); assert.equal(r.status, 200); assert.equal(prov.calls.length, 2, 'one repair attempt');
    const items = r.body.suggestions[0].items; assert.ok(items.every((i) => i.food_id !== 987654)); assert.equal(items[0].kcal, Math.round(dalId.kcal * 1.5 * 10) / 10); assert.match(r.body.estimateNote, /approximate/i);
    assert.equal((await c.req('POST', '/api/ai/nutrition/analyze', { task: 'bogus' })).status, 400); assert.equal((await c.req('POST', '/api/ai/nutrition/analyze', { task: 'log_parse', text: '' })).status, 400);
  } finally { base = old; s2.close(); }
  // a model that keeps inventing foods never reaches the member
  const stubborn = fake(() => ({ suggestions: [{ title: 'Bad', meal: 'lunch', why: 'x', items: [{ food_id: 987654, grams: 100 }] }], tips: [] }));
  const app3 = createApp(db, { aiProvider: stubborn }); const s3 = http.createServer(app3.handler); await new Promise((ok) => s3.listen(0, ok)); base = `http://127.0.0.1:${s3.address().port}`;
  try { const c = new Client(); await c.req('POST', '/api/auth/login', { email: a.email, password: 'password-123' }); const r = await c.req('POST', '/api/ai/nutrition/analyze', { task: 'suggest' }); assert.equal(r.status, 502); assert.doesNotMatch(JSON.stringify(r.body), /987654/); } finally { base = old; s3.close(); }
});
test('nutrition AI works with the development mock and reports unavailability cleanly when AI is off', async () => {
  const a = await mk('Wes'); const r = await a.c.req('POST', '/api/ai/nutrition/analyze', { task: 'plan', days: 2 }); assert.equal(r.status, 200); assert.equal(r.body.days.length, 1 + 1 - 0 === 2 ? 2 : r.body.days.length);
  const off = createApp(db, { aiProvider: { ...fake(() => ''), configured: () => false } }); const s2 = http.createServer(off.handler); await new Promise((ok) => s2.listen(0, ok)); const old = base; base = `http://127.0.0.1:${s2.address().port}`;
  try { const c = new Client(); await c.req('POST', '/api/auth/login', { email: a.email, password: 'password-123' }); assert.equal((await c.req('GET', '/api/ai/status')).body.available, false); const x = await c.req('POST', '/api/ai/chat', { message: 'hi' }); assert.equal(x.status, 503); assert.match(x.body.error, /AI_PROVIDER/);
    assert.equal((await c.req('GET', '/api/nutrition/day')).status, 200); } finally { base = old; s2.close(); }
});

/* ---------------- workout generator ---------------- */
const libNames = () => new Set(db.prepare('SELECT name FROM exercises').all().map((r) => r.name));
test('workout generator: the rules builder returns library exercises only and the plan can be saved as a normal plan', async () => {
  const a = await mk('Xena'), lib = libNames();
  const r = await a.c.req('POST', '/api/ai/workout/generate', { mode: 'plan', goal: 'Strength', level: 'Beginner', days: 4, durationMin: 45, equipment: ['dumbbell', 'none'], useAi: false });
  assert.equal(r.status, 200); assert.equal(r.body.plan.source, 'rules'); assert.equal(r.body.plan.data.days.length, 4);
  for (const d of r.body.plan.data.days) { assert.ok(d.items.length >= 3); for (const it of d.items) assert.ok(lib.has(it.n), it.n); }
  const sv = await a.c.req('POST', '/api/training-plans', { name: r.body.plan.name, kind: 'generated', category: r.body.plan.category, data: r.body.plan.data, source: 'rules' }); assert.equal(sv.status, 200);
  assert.equal(sv.body.state.plans[0].source, 'rules'); assert.equal(sv.body.state.plans[0].approval, 'none');
});
test('workout generator: equipment, level and injury restrictions are honoured', async () => {
  const a = await mk('Yan');
  const r = await a.c.req('POST', '/api/ai/workout/generate', { mode: 'plan', goal: 'Hypertrophy', level: 'Beginner', days: 3, durationMin: 60, equipment: ['none'], restrictions: 'bad knees, no squats or lunges', useAi: false });
  const rows = db.prepare('SELECT name,equipment,level FROM exercises').all(), by = new Map(rows.map((x) => [x.name, x]));
  for (const d of r.body.plan.data.days) for (const it of d.items) { const e = by.get(it.n); assert.equal(e.equipment, 'none', it.n); assert.notEqual(e.level, 'Advanced', it.n); assert.doesNotMatch(it.n, /squat|lunge/i, it.n); }
});
test('workout generator: an AI plan with made-up exercises is rejected or repaired, never shown as-is', async () => {
  const a = await mk('Zed'), lib = libNames();
  const prov = fake((r) => ({ name: 'Fantasy', split: 'x', summary: 's', days: [{ name: 'D1', items: [{ exercise_id: 123456, sets: 3, reps: '10', rest: '60s' }, { exercise_name: 'Unicorn press', sets: 3, reps: '10', rest: '60s' }] }], notes: [] }));
  const app2 = createApp(db, { aiProvider: prov }); const s2 = http.createServer(app2.handler); await new Promise((ok) => s2.listen(0, ok)); const old = base; base = `http://127.0.0.1:${s2.address().port}`;
  try { const c = new Client(); await c.req('POST', '/api/auth/login', { email: a.email, password: 'password-123' });
    const r = await c.req('POST', '/api/ai/workout/generate', { mode: 'plan', goal: 'Strength', level: 'Beginner', days: 3, durationMin: 45, equipment: ['dumbbell', 'none'] });
    assert.equal(r.status, 200); assert.ok(r.body.fallback, 'falls back to the rules builder'); assert.equal(r.body.plan.source, 'rules');
    for (const d of r.body.plan.data.days) for (const it of d.items) assert.ok(lib.has(it.n));
  } finally { base = old; s2.close(); }
});
test('workout generator: alternatives respect equipment and exclude exercises already in the day', async () => {
  const a = await mk('Abe'); const r = await a.c.req('POST', '/api/workout/alternatives', { name: 'Push-up', level: 'Beginner', equipment: ['none'], inDay: ['Incline push-up'] });
  assert.equal(r.status, 200); const by = new Map(db.prepare('SELECT name,equipment FROM exercises').all().map((x) => [x.name, x.equipment]));
  for (const x of r.body.alternatives) { assert.equal(by.get(x.name), 'none'); assert.notEqual(x.name, 'Incline push-up'); assert.notEqual(x.name, 'Push-up'); }
  assert.equal((await a.c.req('POST', '/api/workout/alternatives', { name: 'No such move' })).status, 400);
});
test('workout generator: input is validated', async () => {
  const a = await mk('Bea');
  for (const bad of [{ mode: 'plan', days: 0, durationMin: 45 }, { mode: 'plan', days: 9, durationMin: 45 }, { mode: 'plan', days: 3, durationMin: 5 }, { mode: 'plan', days: 3, durationMin: 500 }, { mode: 'plan', days: 3, durationMin: 45, goal: 'Nonsense' }])
    assert.equal((await a.c.req('POST', '/api/ai/workout/generate', { equipment: ['none'], level: 'Beginner', goal: 'Strength', ...bad })).status, 400, JSON.stringify(bad));
});
test('workout review: the rules checks work without AI and the AI review is validated', async () => {
  const a = await mk('Cid'), names = db.prepare("SELECT name FROM exercises WHERE muscle='Chest' LIMIT 3").all().map((x) => x.name);
  const plan = { split: 'Custom', level: 'Beginner', style: 'muscle', equipment: ['none', 'dumbbell'], days: [{ d: 0, name: 'Push', items: names.map((n) => ({ n, s: 3, r: '10', t: '60s' })) }] };
  const r = await a.c.req('POST', '/api/ai/workout/review', { plan, level: 'Beginner' }); assert.equal(r.status, 200); assert.ok(r.body.facts.exercises >= 3); assert.equal(r.body.source, 'ai');
  assert.equal((await a.c.req('POST', '/api/ai/workout/review', { plan: { days: [{ d: 0, name: 'x', items: [{ n: 'Not real', s: 1, r: '1', t: '1' }] }] } })).status, 400);
});

/* ---------------- plan completion and trainer approval ---------------- */
test('plans: completing a session logs a workout and lifts once per day; approval resets when the plan is edited', async () => {
  const a = await mk('Dee'), names = db.prepare("SELECT name FROM exercises WHERE muscle='Chest' LIMIT 2").all().map((x) => x.name);
  const data = { split: 'Custom', level: 'Beginner', style: 'muscle', equipment: ['none', 'dumbbell'], days: [{ d: 0, name: 'Push', items: names.map((n) => ({ n, s: 3, r: '8–12', t: '60s' })) }] };
  const id = (await a.c.req('POST', '/api/training-plans', { name: 'Push day plan', kind: 'custom', category: 'Strength', data })).body.id;
  const c1 = await a.c.req('POST', `/api/training-plans/${id}/complete`, { day: 0, minutes: 45, sets: [{ exercise: names[0], weight_kg: 20, reps: 10, sets: 3 }] }); assert.equal(c1.status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM workouts WHERE user_id=? AND plan_id=?').get(a.id, id).n, 1); assert.equal(db.prepare('SELECT COUNT(*) n FROM strength_records WHERE user_id=?').get(a.id).n, 1);
  assert.equal((await a.c.req('POST', `/api/training-plans/${id}/complete`, { day: 0, minutes: 45 })).status, 409);   // not twice on the same date
  assert.equal((await a.c.req('POST', `/api/training-plans/${id}/complete`, { day: 3, minutes: 45 })).status, 400);   // a day that is not in the plan
  assert.equal((await a.c.req('POST', `/api/training-plans/${id}/complete`, { day: 0, minutes: 45, sets: [{ exercise: 'Not in plan', weight_kg: 1, reps: 1 }] })).status, 409);
});
test('trainer review: only eligible coaches can be asked, only that coach can decide, members cannot', async () => {
  const m = await mk('Eli'), other = await mk('Fay'), t = await mk('Coachy', 'trainer'), t2 = await mk('Coachz', 'trainer');
  db.prepare("INSERT INTO coaches(id,name,speciality,price,tags,active,user_id) VALUES('c1','Coachy','x',1000,'[]',1,?)").run(t.id); db.prepare("INSERT INTO coaches(id,name,speciality,price,tags,active,user_id) VALUES('c2','Coachz','x',1000,'[]',1,?)").run(t2.id);
  const names = db.prepare("SELECT name FROM exercises WHERE muscle='Chest' LIMIT 2").all().map((x) => x.name);
  const data = { split: 'Custom', level: 'Beginner', style: 'muscle', equipment: ['none', 'dumbbell'], days: [{ d: 0, name: 'Push', items: names.map((n) => ({ n, s: 3, r: '10', t: '60s' })) }] };
  const id = (await m.c.req('POST', '/api/training-plans', { name: 'Push plan', kind: 'custom', category: 'Strength', data, source: 'ai' })).body.id;
  assert.equal((await m.c.req('POST', `/api/training-plans/${id}/request-review`, { coachId: 'c1' })).status, 400);       // not their coach yet
  assert.equal((await other.c.req('GET', `/api/training-plans/${id}/review`)).status, 404);                              // someone else's plan
  db.prepare('UPDATE users SET trainer_id=? WHERE id=?').run('c1', m.id);
  assert.equal((await m.c.req('POST', `/api/training-plans/${id}/request-review`, { coachId: 'c2' })).status, 400);       // still not coach c2's client
  assert.equal((await m.c.req('POST', `/api/training-plans/${id}/request-review`, { coachId: 'c1' })).status, 200);
  assert.equal((await m.c.req('GET', '/api/trainer/plan-reviews')).status, 403);
  assert.equal((await m.c.req('POST', `/api/trainer/plan-reviews/${id}`, { decision: 'approved' })).status, 403);
  assert.equal((await t2.c.req('GET', '/api/trainer/plan-reviews')).body.rows.length, 0);                                // another trainer sees nothing
  assert.equal((await t2.c.req('POST', `/api/trainer/plan-reviews/${id}`, { decision: 'approved' })).status, 404);
  const list = (await t.c.req('GET', '/api/trainer/plan-reviews')).body.rows; assert.equal(list.length, 1); assert.equal(list[0].member, 'Eli'); assert.doesNotMatch(JSON.stringify(list), /eli@x\.test/);
  assert.equal((await t.c.req('POST', `/api/trainer/plan-reviews/${id}`, { decision: 'changes_requested' })).status, 400);  // a note is required
  assert.equal((await t.c.req('POST', `/api/trainer/plan-reviews/${id}`, { decision: 'approved', note: 'Looks good' })).status, 200);
  assert.equal((await m.c.req('GET', `/api/training-plans/${id}/review`)).body.status, 'approved');
  const upd = await m.c.req('PUT', `/api/training-plans/${id}`, { name: 'Push plan 2', kind: 'custom', category: 'Strength', data: { ...data, days: [{ ...data.days[0], items: [data.days[0].items[0]] }] } });
  assert.equal(upd.body.plans.find((p) => p.id === id).approval, 'none');                                                // editing the plan needs a new review
});

/* ---------------- migration safety ---------------- */
test('migration v7 is additive: existing tables keep their data and the new tables exist', () => {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
  for (const t of ['fitness_profiles', 'ai_conversations', 'ai_messages', 'ai_usage', 'nutrition_targets', 'food_items', 'meal_logs', 'meal_log_items', 'meal_plans', 'progress_metrics', 'strength_records', 'progress_reports']) assert.ok(tables.includes(t), t);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM exercises').get().n, 360); assert.ok(db.prepare('SELECT COUNT(*) n FROM food_items').get().n >= 70);
  assert.ok(db.prepare('SELECT 1 FROM schema_migrations WHERE version=7').get());
});

// Calculator: protein follows the goal and body weight, and macros always add back up to the calorie target.
import { splitMacros } from '../src/nutrition.js';
test('macro split: protein depends on goal and weight, and the macros add up to the calories', () => {
  const cases = [[2200, 70, 'maintain'], [1800, 70, 'lose'], [2800, 85, 'gain'], [1200, 110, 'lose'], [1500, 45, 'maintain'], [3200, 120, 'gain']];
  for (const [kcal, w, goal] of cases) {
    const m = splitMacros(kcal, w, goal), sum = m.protein_g * 4 + m.carbs_g * 4 + m.fat_g * 9;
    assert.ok(Math.abs(sum - kcal) <= 12, `${goal} ${kcal}: macros give ${sum} kcal`);
    assert.ok(m.carbs_g >= 0 && m.fat_g >= 0 && m.protein_g > 0);
    assert.ok(m.protein_g * 4 <= kcal * 0.35 + 4, 'protein stays under 35% of calories');
  }
  assert.equal(splitMacros(2200, 70, 'lose').protein_g, 140);
  assert.equal(splitMacros(2200, 70, 'maintain').protein_g, 112);
  assert.equal(splitMacros(2200, 70, 'gain').protein_g, 126);
  assert.ok(splitMacros(2200, 90, 'maintain').protein_g > splitMacros(2200, 60, 'maintain').protein_g, 'heavier person needs more protein');
  const cut = estimateTargets({ age: 30, sex: 'female', height_cm: 160, weight_kg: 120, activity: 'sedentary' }, 'lose');
  assert.ok(cut.kcal >= 1200 && Math.abs(cut.protein_g * 4 + cut.carbs_g * 4 + cut.fat_g * 9 - cut.kcal) <= 12);
});

test('workouts: any sensible activity name is accepted, junk is not', async () => {
  const { cleanType, TYPES } = await import('../src/workout-types.js');
  assert.ok(TYPES.length >= 50 && TYPES.includes('Running') && TYPES.includes('Badminton'));
  assert.equal(cleanType('running'), 'Running'); assert.equal(cleanType('  Padel   tennis '), 'Padel tennis'); assert.equal(cleanType("Women's <b>football"), "Women's b football");
  assert.equal(cleanType(''), null); assert.equal(cleanType('x'), null); assert.equal(cleanType('!!'), null); assert.equal(cleanType(42 + ''), '42');
});
