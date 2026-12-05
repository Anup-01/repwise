// Smart Workout Generator. The existing plan engine (public/plan-engine.js) builds the rules-based plan and is the fallback;
// the AI, when available, chooses and orders exercises FROM A POOL taken out of the exercise library. Exercise names in the result always come
// from the database row for the chosen id, never from model text, and the final plan passes the same validator as hand-built plans.
import { readFileSync } from 'node:fs';
import { bad } from '../util.js';
import { WORKOUT, REVIEW } from './prompts/index.js';
import { S } from './schema.js';
import { screenInput } from './safety.js';
import { cleanPlan } from '../plans.js';
import { CATEGORIES } from '../categories.js';

const self = {}; new Function('self', readFileSync(new URL('../../public/plan-engine.js', import.meta.url), 'utf8'))(self);
const P = self.RWPlan;
const LEVELS = P.LEVELS, EQUIP = P.EQUIP.map((e) => e[0]), MUSCLES = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core', 'Calves', 'Full Body', 'Conditioning', 'Mobility'];
const SCHEDULE = { 1: [0], ...P.SCHEDULE, 7: [0, 1, 2, 3, 4, 5, 6] };
const rank = (l) => LEVELS.indexOf(l) + 1;
const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// Plain-keyword filters for what a member says they cannot do. A basic safety net, not medical advice; the AI also reads the text.
const RESTRICT = [
  [/jump|impact|plyo|high.?impact/i, /jump|burpee|hop|bound|skater|plyo|box|sprint|clap|mountain/i, 'impact and jumping moves'],
  [/knee/i, /lunge|squat|jump|step-?up|bulgarian|wall sit|pistol|sissy/i, 'deep knee-bending moves'],
  [/shoulder/i, /overhead|military|arnold|pike|dip\b|upright row|snatch|handstand|behind/i, 'overhead and shoulder-stress moves'],
  [/(lower )?back|spine|disc/i, /deadlift|good morning|bent-?over|barbell row|superman|swing|clean|snatch|rollout/i, 'heavy hinging and spine-loading moves'],
  [/wrist/i, /push-?up|plank|burpee|renegade|handstand|clean|bear crawl|climber/i, 'wrist-loading moves'],
];
const REPS = /^\d{1,3}(\s?[-–]\s?\d{1,3})?(\s?(s|sec|min|reps))?$/i, REST = /^\d{1,3}(\s?[-–]\s?\d{1,3})?\s?(s|sec|min)$/i;
const fixRange = (t) => String(t).replace(/\s?-\s?/, '–').replace(/\s?(sec)\b/i, 's');

const GOAL_STYLE = { Hypertrophy: 'muscle', Strength: 'strength', Powerlifting: 'strength', Calisthenics: 'muscle', Conditioning: 'endurance', 'Athletic performance': 'strength', 'Core stability': 'muscle', 'Home fitness': 'muscle', 'General fitness': 'muscle', Mobility: 'mobility' };
const SCHEMA = (mode) => S.obj({ name: S.str({ max: 60 }), split: S.str({ max: 60 }), summary: S.str({ max: 300 }),
  days: S.arr(S.obj({ name: S.str({ max: 40 }), items: S.arr(S.obj({ exercise_id: S.int(1, 1e9), sets: S.int(1, 8), reps: S.str({ max: 16 }), rest: S.str({ max: 20 }), note: S.str({ max: 100 }) }, ['exercise_id', 'sets', 'reps', 'rest']), { min: 1, max: 10 }) }), { min: 1, max: mode === 'session' ? 1 : 7 }),
  notes: S.arr(S.str({ max: 200 }), { max: 5 }) }, ['name', 'days']);

export function makeWorkoutGenerator({ db, orch, ctx }) {
  const all = (s, ...a) => db.prepare(s).all(...a), q = (s, ...a) => db.prepare(s).get(...a);
  const library = () => all('SELECT id,name n,muscle m,equipment e,level l,trains t,categories c FROM exercises ORDER BY id').map((x) => ({ ...x, c: JSON.parse(x.c) }));
  const options = () => ({ categories: CATEGORIES, levels: LEVELS, equipment: P.EQUIP.map(([id, label]) => ({ id, label })), muscles: MUSCLES, days: [1, 2, 3, 4, 5, 6, 7], durations: [20, 30, 45, 60, 75, 90], weekdays: P.WEEKDAYS, splits: Object.entries(P.SPLITS).map(([id, s]) => ({ id, name: s.name })) });

  function cleanInput(b) {
    const mode = b.mode === 'session' ? 'session' : 'plan', goal = CATEGORIES.includes(b.goal) ? b.goal : null, level = LEVELS.includes(b.level) ? b.level : null;
    if (!goal) throw bad('Choose a goal.'); if (!level) throw bad('Choose your experience level.');
    const days = mode === 'session' ? 1 : parseInt(b.days, 10), dur = parseInt(b.durationMin, 10);
    if (!(days >= 1 && days <= 7)) throw bad('Choose 1 to 7 training days.'); if (!(dur >= 15 && dur <= 150)) throw bad('Session length must be 15 to 150 minutes.');
    const equipment = [...new Set((Array.isArray(b.equipment) ? b.equipment : []).filter((e) => EQUIP.includes(e)))]; if (!equipment.length) equipment.push('none');
    const muscles = [...new Set((Array.isArray(b.muscles) ? b.muscles : []).filter((m) => MUSCLES.includes(m)))];
    const known = new Set(library().map((x) => x.n)), avoid = (Array.isArray(b.avoid) ? b.avoid : []).map((x) => txt(x, 80)).filter((x) => known.has(x)).slice(0, 30);
    return { mode, goal, level, days, durationMin: dur, equipment, muscles, preferences: txt(b.preferences, 300), restrictions: txt(b.restrictions, 300), avoid, weekday: Number.isInteger(+b.weekday) && +b.weekday >= 0 && +b.weekday <= 6 ? +b.weekday : (new Date().getUTCDay() + 6) % 7, useAi: b.useAi !== false };
  }
  function poolFor(inp) {
    const filters = []; const bans = [];
    for (const [when, re, label] of RESTRICT) if (when.test(inp.restrictions)) { bans.push(re); filters.push('Left out ' + label + ' because of: ' + inp.restrictions.slice(0, 60)); }
    const eq = new Set(['none', ...inp.equipment]), avoid = new Set(inp.avoid);
    let list = library().filter((x) => eq.has(x.e) && rank(x.l) <= rank(inp.level) && !avoid.has(x.n) && !bans.some((re) => re.test(x.n)));
    if (avoid.size) filters.push(`Left out ${avoid.size} exercise${avoid.size > 1 ? 's' : ''} you chose to avoid.`);
    if (inp.muscles.length) list = list.filter((x) => inp.muscles.includes(x.m));
    return { list, filters };
  }
  const exMinutes = (it) => { const rest = /min/.test(it.t) ? parseFloat(it.t) * 60 : parseFloat(it.t) || 60; return (it.s * (40 + rest)) / 60; };
  const estimate = (items) => Math.round(items.reduce((n, i) => n + exMinutes(i), 0) + 5); // sets x (about 40 s of work + rest) plus a 5-minute warm-up; an estimate
  const perDay = (dur) => Math.max(3, Math.min(9, Math.round(dur / 8)));

  function rulesPlan(inp, list) {
    const style = GOAL_STYLE[inp.goal], n = perDay(inp.durationMin), wd = inp.mode === 'session' ? [inp.weekday] : SCHEDULE[inp.days]; let days, split;
    if (!inp.muscles.length && !(inp.mode === 'plan' && (inp.days === 1 || inp.days === 7))) {
      const cat = P.CAT[inp.goal], sp = inp.mode === 'session' ? 'full' : cat.splits[0];
      const g = P.generate({ exercises: list, category: inp.goal, split: sp, days: inp.mode === 'session' ? 2 : inp.days, level: inp.level, equipment: inp.equipment, style, seed: inp.days * 31 + inp.durationMin });
      days = g.days.slice(0, inp.mode === 'session' ? 1 : g.days.length).map((d, i) => ({ d: wd[i], name: d.name, items: d.items.slice(0, n) })); split = g.split;
    } else {
      const ms = inp.muscles.length ? inp.muscles : ['Full Body', 'Legs', 'Chest', 'Back', 'Shoulders', 'Core'], used = new Map(); days = [];
      wd.forEach((w, i) => {
        const focus = ms.length <= 2 || inp.days <= 2 ? ms : [ms[i % ms.length], ms[(i + 1) % ms.length]], items = [], inDay = new Set();
        for (let k = 0, guard = 0; items.length < n && guard < 200; k++, guard++) {
          const m = focus[k % focus.length], pool = list.filter((x) => x.m === m && !inDay.has(x.n)); if (!pool.length) continue;
          const fresh = pool.filter((x) => !used.get(x.n)), src = fresh.length ? fresh : pool, pick = src[(i * 7 + k * 3) % src.length];
          inDay.add(pick.n); used.set(pick.n, 1); items.push({ n: pick.n, ...P.scheme(style, pick) });
        }
        if (items.length) days.push({ d: w, name: inp.mode === 'session' ? 'Your session' : focus.join(' + ') + ' day', items });
      });
      split = inp.muscles.length ? 'Chosen muscles: ' + inp.muscles.join(', ') : 'Custom';
    }
    return { name: `${inp.goal} ${inp.mode === 'session' ? 'session' : 'plan'}`, split, style, days };
  }
  const toPlan = (inp, r, source) => {
    const known = new Set(library().map((x) => x.n));
    const p = cleanPlan({ name: r.name, kind: 'generated', category: inp.goal, data: { split: r.split, level: inp.level, style: r.style || GOAL_STYLE[inp.goal], equipment: inp.equipment, days: r.days } }, known);
    return { ...p, source, days: p.data.days.map((d) => ({ ...d, minutes: estimate(d.items.map((i) => ({ s: i.s, t: i.t }))) })) };
  };

  async function generate({ uid, body, signal }) {
    const inp = cleanInput(body), scr = screenInput(inp.restrictions + ' ' + inp.preferences);
    if (scr.level === 'block') return { blocked: true, reply: scr.reply };
    const { list, filters } = poolFor(inp);
    if (list.length < 6) throw bad('Too few exercises match those choices. Add equipment, raise the level or pick more muscle groups.');
    let result = null, fallback = null;
    if (inp.useAi && orch.available()) {
      const target = perDay(inp.durationMin), byId = new Map(list.map((x) => [x.id, x]));
      let pool = list; if (pool.length > 140) { const per = Math.ceil(140 / new Set(list.map((x) => x.m)).size); const cnt = {}; pool = list.filter((x) => (x.c.includes(inp.goal) ? (cnt[x.m] = (cnt[x.m] || 0) + 1) <= per : false)).concat(list.filter((x) => !x.c.includes(inp.goal))).slice(0, 140); }
      const ids = new Set(pool.map((x) => x.id)), c = ctx.forMember(uid, ['profile', 'plan', 'history']);
      const req = { mode: inp.mode, goal: inp.goal, level: inp.level, training_days: inp.days, session_minutes: inp.durationMin, exercises_per_day: target, equipment: inp.equipment, muscles: inp.muscles, preferences: inp.preferences, restrictions: inp.restrictions };
      const system = WORKOUT.system(inp.mode) + `\n\nPOOL (the only exercises you may use):\n${JSON.stringify(pool.map((x) => ({ id: x.id, name: x.n, muscle: x.m, equipment: x.e, level: x.l })))}\n\n<member_data>\n${JSON.stringify(c.data)}\n</member_data>`;
      try {
        const r = await orch.call({ uid, feature: 'workout', promptVersion: WORKOUT.version, system, messages: [{ role: 'user', content: 'REQUEST:\n' + JSON.stringify(req) }], schema: SCHEMA(inp.mode), signal,
          hint: { feature: 'workout', pool: pool.slice(0, 80), perDay: target, days: inp.days },
          extraCheck: (v) => {
            const p = []; if (v.days.length !== inp.days) p.push(`Return exactly ${inp.days} day(s).`);
            for (const d of v.days) { const bad = d.items.filter((i) => !ids.has(i.exercise_id)).map((i) => i.exercise_id); if (bad.length) p.push(`exercise_id ${bad.slice(0, 4).join(', ')} is not in POOL.`); const seen = d.items.map((i) => i.exercise_id); if (new Set(seen).size !== seen.length) p.push(`"${d.name}" repeats an exercise.`); }
            if (inp.muscles.length) { const got = new Set(v.days.flatMap((d) => d.items.map((i) => byId.get(i.exercise_id)?.m))); const miss = inp.muscles.filter((m) => !got.has(m)); if (miss.length) p.push('Missing requested muscles: ' + miss.join(', ')); }
            return p;
          } });
        const v = r.value, wd = inp.mode === 'session' ? [inp.weekday] : SCHEDULE[inp.days], style = GOAL_STYLE[inp.goal];
        const days = v.days.map((d, i) => ({ d: wd[i], name: d.name || `Day ${i + 1}`, items: d.items.map((it) => { const x = byId.get(it.exercise_id), base = P.scheme(style, x); return { n: x.n, s: it.sets, r: REPS.test(it.reps.trim()) ? fixRange(it.reps.trim()) : base.r, t: REST.test(it.rest.trim()) ? fixRange(it.rest.trim()) : base.t }; }) }));
        result = { ...toPlan(inp, { name: v.name, split: v.split || 'Custom', style, days }, 'ai'), summary: v.summary, notes: v.notes, model: r.model, promptVersion: r.promptVersion };
      } catch (e) { if (e.status && ![502, 503, 504].includes(e.status)) throw e; fallback = e.status === 503 ? 'AI is not available.' : 'The AI plan did not pass validation, so a rules-based plan was used.'; }
    } else if (inp.useAi) fallback = 'AI is not set up on this server, so a rules-based plan was built with the Repwise plan engine.';
    if (!result) { const r = rulesPlan(inp, list); if (!r.days.length) throw bad('Too few exercises match those choices.'); result = { ...toPlan(inp, r, 'rules'), summary: 'Built with the Repwise plan engine from your choices.', notes: [] }; }
    return { plan: { name: result.name, kind: 'generated', category: result.category, source: result.source, data: result.data }, days: result.days.map((d) => ({ d: d.d, minutes: d.minutes })), summary: result.summary, notes: result.notes, filters, fallback, model: result.model || null, promptVersion: result.promptVersion || null, poolSize: list.length,
      disclaimer: 'General training suggestion, not medical advice. Stop any exercise that causes sharp pain and check with a professional if you have an injury or condition.' };
  }

  function alternatives(body) {
    const lib = library(), cur = lib.find((x) => x.n === body.name); if (!cur) throw bad('Unknown exercise.');
    const level = LEVELS.includes(body.level) ? body.level : 'Advanced', equipment = (Array.isArray(body.equipment) ? body.equipment : []).filter((e) => EQUIP.includes(e)), avoid = new Set((body.avoid || []).map(String)), inDay = new Set((body.inDay || []).map(String));
    const eq = new Set(['none', ...(equipment.length ? equipment : EQUIP)]);
    let alt = lib.filter((x) => x.m === cur.m && x.n !== cur.n && eq.has(x.e) && rank(x.l) <= rank(level) && !avoid.has(x.n) && !inDay.has(x.n) && (cur.m !== 'Arms' || x.t.split(',')[0] === cur.t.split(',')[0]));
    if (body.restrictions) { const bans = RESTRICT.filter(([w]) => w.test(String(body.restrictions))).map(([, re]) => re); alt = alt.filter((x) => !bans.some((re) => re.test(x.n))); }
    const same = alt.filter((x) => x.e === cur.e); alt = [...same, ...alt.filter((x) => x.e !== cur.e)];
    return { exercise: cur.n, alternatives: alt.slice(0, 10).map((x) => ({ name: x.n, muscle: x.m, equipment: x.e, level: x.l, trains: x.t })) };
  }

  function planFacts(plan, level) {
    const by = new Map(library().map((x) => [x.n, x])), muscles = {}, eq = new Set(); let items = 0, tooHard = 0; const seen = new Map();
    for (const d of plan.days) for (const it of d.items) { const x = by.get(it.n); if (!x) continue; items++; muscles[x.m] = (muscles[x.m] || 0) + it.s; eq.add(x.e); seen.set(x.n, (seen.get(x.n) || 0) + 1); if (level && rank(x.l) > rank(level)) tooHard++; }
    const push = (muscles.Chest || 0) + (muscles.Shoulders || 0), pull = muscles.Back || 0;
    const checks = []; if (!muscles.Legs) checks.push('No leg exercises in the plan.'); if (push && pull && push > pull * 1.6) checks.push('Pushing sets clearly outnumber back (pulling) sets.'); if (!muscles.Core) checks.push('No core exercises in the plan.');
    if (tooHard) checks.push(`${tooHard} exercise${tooHard > 1 ? 's are' : ' is'} above the ${level} level.`);
    const days = plan.days.length; if (days < 2) checks.push('Training only one day a week gives little room for progress.'); if (plan.days.some((d) => d.items.length > 9)) checks.push('At least one day has more than 9 exercises, which is hard to finish well.');
    return { trainingDays: days, exercises: items, setsPerMuscle: muscles, equipment: [...eq], repeatedExercises: [...seen].filter(([, n]) => n > 2).map(([n]) => n), estimatedMinutesPerDay: plan.days.map((d) => estimate(d.items.map((i) => ({ s: i.s, t: i.t })))), checks };
  }
  async function review({ uid, body, signal }) {
    let plan = body.plan, level = LEVELS.includes(body.level) ? body.level : '';
    if (body.planId) { const row = q('SELECT data FROM saved_plans WHERE id=? AND user_id=?', +body.planId, uid); if (!row) throw bad('Plan not found.'); plan = JSON.parse(row.data); }
    if (!plan || !Array.isArray(plan.days)) throw bad('Send a plan to review.');
    const clean = cleanPlan({ name: 'Review', kind: 'custom', category: '', data: { ...plan, level: level || plan.level } }, new Set(library().map((x) => x.n))).data;
    const facts = planFacts(clean, level || clean.level);
    const rulesOut = { verdict: facts.checks.length ? 'A few things to look at.' : 'No problems found by the basic checks.', strengths: [], concerns: facts.checks, suggestions: [] };
    if (!orch.available()) return { source: 'rules', facts, review: rulesOut, notice: 'AI is not set up, so only the calculated checks are shown.' };
    const eq = new Set(['none', ...(clean.equipment.length ? clean.equipment : EQUIP)]), pool = library().filter((x) => eq.has(x.e) && rank(x.l) <= rank(level || clean.level || 'Advanced')).slice(0, 120), ids = new Set(pool.map((x) => x.id));
    const c = ctx.forMember(uid, ['profile']);
    const system = REVIEW.system() + `\n\nPOOL:\n${JSON.stringify(pool.map((x) => ({ id: x.id, name: x.n, muscle: x.m, equipment: x.e, level: x.l })))}\n\n<member_data>\n${JSON.stringify(c.data)}\n</member_data>`;
    const schema = S.obj({ verdict: S.str({ max: 200 }), strengths: S.arr(S.str({ max: 200 }), { max: 5 }), concerns: S.arr(S.str({ max: 200 }), { max: 5 }), suggestions: S.arr(S.obj({ action: S.enm(['swap', 'add', 'remove', 'change_volume']), exercise: S.str({ max: 80 }), replacement_id: S.int(1, 1e9), why: S.str({ max: 200 }) }, ['action', 'exercise', 'why']), { max: 5 }) }, ['verdict']);
    const r = await orch.call({ uid, feature: 'review', promptVersion: REVIEW.version, system, messages: [{ role: 'user', content: 'PLAN:\n' + JSON.stringify(clean) + '\n\nFACTS:\n' + JSON.stringify(facts) }], schema, signal, hint: { feature: 'review' },
      extraCheck: (v) => { const b = v.suggestions.filter((s) => s.replacement_id && !ids.has(s.replacement_id)); return b.length ? ['replacement_id must come from POOL.'] : []; } });
    const by = new Map(pool.map((x) => [x.id, x]));
    return { source: 'ai', facts, model: r.model, review: { ...r.value, suggestions: r.value.suggestions.map((s) => ({ action: s.action, exercise: s.exercise, why: s.why, replacement: s.replacement_id ? by.get(s.replacement_id)?.n || null : null })) } };
  }
  return { options, generate, alternatives, review, planFacts };
}
