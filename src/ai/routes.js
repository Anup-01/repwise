// Wires the AI ecosystem into the app: one provider, one usage ledger, one context builder, and every endpoint that uses them.
import { HttpError, bad } from '../util.js';
import { CATEGORIES } from '../categories.js';
import { makeProvider } from './provider.js';
import { makeUsage } from './usage.js';
import { makeContext, profileOf } from './context.js';
import { makeOrchestrator } from './orchestrator.js';
import { makeCoach } from './coach.js';
import { makeAnalyst } from './analyst.js';
import { makeNutritionAi } from './nutrition.js';
import { makeWorkoutGenerator } from './workout-generator.js';
import { makeNutrition, nutritionRoutes } from '../nutrition.js';
import { progressRoutes } from '../progress.js';
import { planReviewRoutes } from '../plan-review.js';
import { DISCLAIMER } from './safety.js';

const LEVELS = ['Beginner', 'Intermediate', 'Advanced'], EQUIP = ['none', 'band', 'dumbbell', 'barbell', 'cable', 'machine', 'kettlebell'], DIETS = ['vegetarian', 'eggetarian', 'vegan', 'non-vegetarian'], ACT = ['sedentary', 'light', 'moderate', 'active'];
const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v, lo, hi, what) => { if (v === null || v === '' || v === undefined) return null; const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw bad(`${what} must be between ${lo} and ${hi}.`); return n; };

export function aiRoutes(deps) {
  const { R, q, all, run, db, need, limit, tierOf } = deps;
  const provider = deps.provider || makeProvider();
  const usage = makeUsage({ db, tierOf }), ctx = makeContext(db), orch = makeOrchestrator({ provider, usage });
  const nut = makeNutrition(db, (uid) => profileOf(db, uid));
  const coach = makeCoach({ db, orch, ctx, usage }), analyst = makeAnalyst({ db, orch, ctx, usage }), nutAi = makeNutritionAi({ db, orch, ctx, nut }), gen = makeWorkoutGenerator({ db, orch, ctx });
  // The AI Coach, nutrition, progress insights and the workout generator are member features (Admin > Access can change that).
  const needAi = (c) => deps.access.must(need(c), 'ai');
  const user = (c) => { const uid = needAi(c); limit(c, 'ai', 90); return uid; };

  R('GET', '/api/ai/status', (c) => { const uid = need(c); return { available: orch.available(), mock: provider.name() === 'mock', streaming: provider.supportsStream(), disclaimer: DISCLAIMER, usage: usage.summary(uid) }; });
  R('GET', '/api/ai/usage', (c) => usage.summary(need(c)));
  R('GET', '/api/ai/admin/usage', (c) => { const uid = need(c); if (q('SELECT role FROM users WHERE id=?', uid).role !== 'admin') throw new HttpError(403, 'Administrator access only.'); return { provider: provider.label() || 'none', model: provider.model() || null, configured: orch.available(), ...usage.adminSummary(Math.min(60, +c.url.searchParams.get('days') || 14)) }; });

  // ---- fitness profile: what the member tells the AI about themselves
  const profOut = (uid) => { const p = profileOf(db, uid); return { profile: p ? { experience: p.experience || '', goal: p.goal || '', daysPerWeek: p.days_per_week, sessionMin: p.session_min, equipment: p.equipment, preferences: p.preferences, restrictions: p.restrictions, diet: p.diet || '', age: p.age, sex: p.sex || '', heightCm: p.height_cm, weightKg: p.weight_kg, activity: p.activity || '', personalize: p.ai_personalize } : { personalize: true, equipment: [] },
    privacy: 'This information is only sent to the AI when you use an AI feature. Switch personalisation off to share nothing personal.' }; };
  R('GET', '/api/ai/profile', (c) => profOut(need(c)));
  R('PUT', '/api/ai/profile', (c) => {
    const uid = need(c); limit(c, 'aiprofile', 30); const b = c.body, cur = profileOf(db, uid) || {}, pick = (k, ck) => (b[k] !== undefined ? b[k] : cur[ck]);
    const one = (v, list, what) => { if (v === '' || v === null || v === undefined) return null; if (!list.includes(v)) throw bad(`Choose a valid ${what}.`); return v; };
    const eq = b.equipment !== undefined ? [...new Set((Array.isArray(b.equipment) ? b.equipment : []).filter((e) => EQUIP.includes(e)))] : cur.equipment || [];
    const row = { experience: one(pick('experience', 'experience'), LEVELS, 'experience level'), goal: one(pick('goal', 'goal'), CATEGORIES, 'goal'), days: num(pick('daysPerWeek', 'days_per_week'), 1, 7, 'Days per week'), session: num(pick('sessionMin', 'session_min'), 15, 150, 'Session length'),
      preferences: b.preferences !== undefined ? txt(b.preferences, 300) : cur.preferences || '', restrictions: b.restrictions !== undefined ? txt(b.restrictions, 300) : cur.restrictions || '', diet: one(pick('diet', 'diet'), DIETS, 'diet'),
      age: num(pick('age', 'age'), 14, 100, 'Age'), sex: one(pick('sex', 'sex'), ['male', 'female'], 'sex'), height: num(pick('heightCm', 'height_cm'), 100, 250, 'Height'), weight: num(pick('weightKg', 'weight_kg'), 30, 300, 'Weight'), activity: one(pick('activity', 'activity'), ACT, 'activity level'),
      personalize: b.personalize === undefined ? (cur.ai_personalize === undefined ? 1 : cur.ai_personalize ? 1 : 0) : b.personalize ? 1 : 0 };
    run(`INSERT INTO fitness_profiles(user_id,experience,goal,days_per_week,session_min,equipment,preferences,restrictions,diet,age,sex,height_cm,weight_kg,activity,ai_personalize,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET experience=excluded.experience,goal=excluded.goal,days_per_week=excluded.days_per_week,session_min=excluded.session_min,equipment=excluded.equipment,preferences=excluded.preferences,restrictions=excluded.restrictions,diet=excluded.diet,age=excluded.age,sex=excluded.sex,height_cm=excluded.height_cm,weight_kg=excluded.weight_kg,activity=excluded.activity,ai_personalize=excluded.ai_personalize,updated_at=excluded.updated_at`,
      uid, row.experience, row.goal, row.days, row.session, JSON.stringify(eq), row.preferences, row.restrictions, row.diet, row.age, row.sex, row.height, row.weight, row.activity, row.personalize, new Date().toISOString());
    return profOut(uid);
  });

  // ---- coach conversations. With { stream: true } the answer arrives as server-sent events: delta..., done (or error).
  R('POST', '/api/ai/chat', async (c) => {
    const uid = user(c), b = c.body;
    if (!b.stream) return coach.chat({ uid, conversationId: b.conversationId, message: b.message });
    const ac = new AbortController(); c.res.on('close', () => { if (!c.res.writableEnded) ac.abort(); });
    let started = false;
    const send = (ev, data) => c.res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
    const start = () => { if (started) return; started = true; c.res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }); };
    try {
      const out = await coach.chat({ uid, conversationId: b.conversationId, message: b.message, signal: ac.signal, onDelta: (t) => { start(); send('delta', { text: t }); } });
      start(); send('done', out); c.res.end();
    } catch (e) {
      if (!started) throw e;
      send('error', { error: e instanceof HttpError ? e.message : 'The AI request failed. Please try again.' }); c.res.end();
    }
    return { __handled: true };
  });
  R('GET', '/api/ai/conversations', (c) => ({ conversations: coach.list(user(c)) }));
  R('GET', '/api/ai/conversations/:id', (c) => ({ conversation: coach.get(user(c), c.params.id) }));
  R('DELETE', '/api/ai/conversations/:id', (c) => { coach.remove(user(c), c.params.id); return { ok: true }; });
  R('DELETE', '/api/ai/conversations', (c) => ({ ok: true, deleted: coach.clearAll(user(c)) }));

  R('POST', '/api/ai/progress/analyze', async (c) => analyst.analyze({ uid: user(c), period: c.body.period === 'month' ? 'month' : 'week' }));
  R('POST', '/api/ai/nutrition/analyze', async (c) => nutAi.analyze({ uid: user(c), body: c.body }));
  R('GET', '/api/workout/options', (c) => { needAi(c); return gen.options(); });
  R('POST', '/api/workout/alternatives', (c) => { needAi(c); limit(c, 'alts', 120); return gen.alternatives(c.body); });
  R('POST', '/api/ai/workout/generate', async (c) => gen.generate({ uid: user(c), body: c.body }));
  R('POST', '/api/ai/workout/review', async (c) => gen.review({ uid: user(c), body: c.body }));

  nutritionRoutes({ R, q, all, run, need: needAi, limit, nut, profileOf: (uid) => profileOf(db, uid) });
  progressRoutes({ R, q, all, run, need: needAi, limit, db });
  planReviewRoutes({ R, q, all, run, need, limit, db, checkWorkout: deps.checkWorkout, state: deps.state, audit: deps.audit });
  return { provider, usage, orch };
}
