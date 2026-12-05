// Progress numbers, calculated from the database. The AI never calculates anything: it is handed these results and asked to explain them.
// Windows are rolling: a "week" is the last 7 days ending on `end`, a "month" the last 28 days, each compared with the window just before it.
export const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const todayUtc = () => new Date().toISOString().slice(0, 10);
const weekdayIdx = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; // Monday = 0, to match saved plans
const r1 = (n) => Math.round(n * 10) / 10;
export const epley = (w, reps) => (w > 0 ? r1(reps <= 1 ? w : w * (1 + Math.min(reps, 15) / 30)) : 0);
const SCORE = 'CASE WHEN s.weight_kg>0 THEN s.est_1rm ELSE s.reps END'; // loaded lifts are compared by estimated 1RM, bodyweight moves by reps

export function windowStats(db, uid, start, end) {
  const w = db.prepare('SELECT d,t,m FROM workouts WHERE user_id=? AND d BETWEEN ? AND ?').all(uid, start, end);
  const byType = {}; for (const x of w) { const b = byType[x.t] || (byType[x.t] = { sessions: 0, minutes: 0 }); b.sessions++; b.minutes += x.m; }
  const minutes = w.reduce((n, x) => n + x.m, 0), activeDays = new Set(w.map((x) => x.d)).size;
  const st = db.prepare('SELECT COUNT(*) records, COALESCE(SUM(sets),0) sets, COALESCE(SUM(weight_kg*reps*sets),0) volume, COUNT(DISTINCT d) days, COUNT(DISTINCT exercise_id) exercises FROM strength_records WHERE user_id=? AND d BETWEEN ? AND ?').get(uid, start, end);
  return { sessions: w.length, activeDays, minutes, avgMinutes: w.length ? Math.round(minutes / w.length) : 0, byType, strength: { records: st.records, sets: st.sets, volumeKg: Math.round(st.volume), days: st.days, exercises: st.exercises } };
}

function planInfo(db, uid) {
  const p = db.prepare('SELECT id,name,data FROM saved_plans WHERE user_id=? AND active=1').get(uid); if (!p) return null;
  const data = JSON.parse(p.data); return { id: p.id, name: p.name, weekdays: new Set(data.days.filter((d) => d.items.length).map((d) => d.d)), perWeek: data.days.filter((d) => d.items.length).length };
}
function streakOf(db, uid, end) {
  const have = new Set(db.prepare('SELECT DISTINCT d FROM workouts WHERE user_id=? AND d<=?').all(uid, end).map((r) => r.d));
  let d = have.has(end) ? end : addDays(end, -1), n = 0; while (have.has(d)) { n++; d = addDays(d, -1); } return n;
}
function longestGap(db, uid, start, end) {
  const ds = db.prepare('SELECT DISTINCT d FROM workouts WHERE user_id=? AND d BETWEEN ? AND ? ORDER BY d').all(uid, start, end).map((r) => r.d); if (!ds.length) return null;
  let gap = 0, prev = ds[0]; for (const d of ds.slice(1)) { gap = Math.max(gap, Math.round((Date.parse(d) - Date.parse(prev)) / 864e5) - 1); prev = d; } return gap;
}

// Best score per exercise inside a window, personal records, and lifts that have stopped improving.
function liftStats(db, uid, start, end) {
  const rows = db.prepare(`SELECT s.id,s.d,s.exercise_id,e.name,s.weight_kg,s.reps,s.sets,s.est_1rm,(${SCORE}) score FROM strength_records s JOIN exercises e ON e.id=s.exercise_id WHERE s.user_id=? AND s.d<=? ORDER BY s.d,s.id`).all(uid, end);
  const best = new Map(), ex = new Map(), prs = [], lastPr = new Map(), dates = new Map();
  for (const r of rows) {
    const before = best.get(r.exercise_id), isPr = before !== undefined && r.score > before;
    if (before === undefined || r.score > before) best.set(r.exercise_id, r.score);
    if (before === undefined || isPr) lastPr.set(r.exercise_id, r.d);
    (dates.get(r.exercise_id) || dates.set(r.exercise_id, []).get(r.exercise_id)).push(r.d);
    if (r.d < start) { const e = ex.get(r.exercise_id) || ex.set(r.exercise_id, { name: r.name, loaded: r.weight_kg > 0, before: 0, cur: null, volume: 0, sessions: new Set() }).get(r.exercise_id); e.before = Math.max(e.before, r.score); continue; }
    const e = ex.get(r.exercise_id) || ex.set(r.exercise_id, { name: r.name, loaded: r.weight_kg > 0, before: 0, cur: null, volume: 0, sessions: new Set() }).get(r.exercise_id);
    if (!e.cur || r.score > e.cur.score) e.cur = { score: r.score, weight: r.weight_kg, reps: r.reps, d: r.d };
    e.volume += r.weight_kg * r.reps * r.sets; e.sessions.add(r.d); e.loaded = e.loaded || r.weight_kg > 0;
    if (isPr) prs.push({ exercise: r.name, d: r.d, weightKg: r.weight_kg, reps: r.reps, score: r.score, previousBest: r1(before), unit: r.weight_kg > 0 ? 'kg (estimated 1RM)' : 'reps' });
  }
  const lifts = [...ex.values()].filter((e) => e.cur).map((e) => ({ exercise: e.name, unit: e.loaded ? 'kg (estimated 1RM)' : 'reps', best: r1(e.cur.score), bestSet: { weightKg: e.cur.weight, reps: e.cur.reps, d: e.cur.d }, previousBest: e.before ? r1(e.before) : null,
    changePct: e.before ? r1(((e.cur.score - e.before) / e.before) * 100) : null, isNew: !e.before, volumeKg: Math.round(e.volume), sessions: e.sessions.size })).sort((a, b) => b.sessions - a.sessions || a.exercise.localeCompare(b.exercise)).slice(0, 12);
  // Stagnation: at least 3 sessions since the last personal record and at least 3 weeks without one, on lifts trained in the last 8 weeks.
  const stag = []; const since = addDays(end, -55);
  for (const [id, ds] of dates) {
    const recent = [...new Set(ds.filter((d) => d >= since))]; if (recent.length < 3) continue;
    const lp = lastPr.get(id), sessionsSince = new Set(ds.filter((d) => d > lp)).size, daysSince = Math.round((Date.parse(end) - Date.parse(lp)) / 864e5);
    if (sessionsSince >= 3 && daysSince >= 21) stag.push({ exercise: db.prepare('SELECT name FROM exercises WHERE id=?').get(id).name, daysSinceLastPr: daysSince, sessionsSinceLastPr: sessionsSince, best: r1(best.get(id)) });
  }
  return { lifts, prs: prs.slice(-10), stagnation: stag.sort((a, b) => b.daysSinceLastPr - a.daysSinceLastPr).slice(0, 5) };
}

const pct = (cur, prev) => (prev ? r1(((cur - prev) / prev) * 100) : null);
function signal(key, label, cur, prev, o = {}) {
  const { unit = '', good = 'up', tolPct = 10, tolAbs = 0, neutral = false } = o;
  if (!cur && !prev) return null;
  const diff = r1(cur - prev), rel = prev ? Math.abs(diff / prev) * 100 : 100;
  const flat = Math.abs(diff) <= tolAbs || rel < tolPct || diff === 0, direction = flat ? 'flat' : diff > 0 ? 'up' : 'down';
  const bucket = neutral ? 'info' : flat ? 'consistent' : (direction === good ? 'improved' : 'declined');
  const u = unit ? ' ' + unit : '';
  const text = flat ? `${label}: ${cur}${u} (${prev}${u} before), about the same` : `${label}: ${cur}${u} against ${prev}${u} before (${diff > 0 ? '+' : ''}${diff}${u})`;
  return { key, label, direction, bucket, current: cur, previous: prev, change: diff, unit, text };
}

export function computeMetrics(db, uid, { period = 'week', end = todayUtc() } = {}) {
  const days = period === 'month' ? 28 : 7, start = addDays(end, -(days - 1)), pEnd = addDays(start, -1), pStart = addDays(pEnd, -(days - 1));
  const cur = windowStats(db, uid, start, end), prev = windowStats(db, uid, pStart, pEnd);
  const user = db.prepare('SELECT goal FROM users WHERE id=?').get(uid), plan = planInfo(db, uid), today = todayUtc();
  const cons = (s, e) => {
    if (!plan) return null; const have = new Set(db.prepare('SELECT DISTINCT d FROM workouts WHERE user_id=? AND d BETWEEN ? AND ?').all(uid, s, e).map((r) => r.d)); const missed = []; let planned = 0, done = 0;
    for (let d = s; d <= e; d = addDays(d, 1)) { if (!plan.weekdays.has(weekdayIdx(d)) || d > today) continue; if (d === today && !have.has(d)) continue; planned++; if (have.has(d)) done++; else missed.push(d); }
    return { planned, done, missed: missed.length, missedDates: missed.slice(-10), adherencePct: planned ? Math.round((done / planned) * 100) : null };
  };
  const c = cons(start, end), cp = cons(pStart, pEnd), goalMin = user.goal, expected = Math.round(goalMin * days / 7);
  const lifts = liftStats(db, uid, start, end);
  const bw = (s, e) => db.prepare("SELECT d,value FROM progress_metrics WHERE user_id=? AND kind='bodyweight' AND d BETWEEN ? AND ? ORDER BY d").all(uid, s, e);
  const bwNow = bw(start, end), bwPrev = bw(pStart, pEnd);
  const body = bwNow.length ? { latestKg: bwNow[bwNow.length - 1].value, latestOn: bwNow[bwNow.length - 1].d, changeInWindowKg: bwNow.length > 1 ? r1(bwNow[bwNow.length - 1].value - bwNow[0].value) : null, previousKg: bwPrev.length ? bwPrev[bwPrev.length - 1].value : null } : null;

  const signals = [
    signal('sessions', 'Workout sessions', cur.sessions, prev.sessions, { tolAbs: 0, tolPct: 10 }),
    signal('minutes', 'Training minutes', cur.minutes, prev.minutes, { unit: 'min', tolPct: 10, tolAbs: 10 }),
    signal('active_days', 'Active days', cur.activeDays, prev.activeDays, { tolPct: 10 }),
    c && cp && cp.planned ? signal('adherence', 'Plan adherence', c.adherencePct ?? 0, cp.adherencePct ?? 0, { unit: '%', tolPct: 0, tolAbs: 10 }) : null,
    cur.strength.records || prev.strength.records ? signal('volume', 'Strength volume', cur.strength.volumeKg, prev.strength.volumeKg, { unit: 'kg', tolPct: 10 }) : null,
    ...lifts.lifts.filter((l) => l.previousBest).map((l) => signal('lift:' + l.exercise, l.exercise + ' ' + (l.unit.startsWith('kg') ? 'estimated 1RM' : 'best reps'), l.best, l.previousBest, { unit: l.unit.startsWith('kg') ? 'kg' : 'reps', tolPct: 2 })),
    body && body.previousKg != null ? signal('bodyweight', 'Body weight', body.latestKg, body.previousKg, { unit: 'kg', neutral: true, tolPct: 0.5 }) : null,
  ].filter(Boolean);

  const quality = { workoutsLogged: cur.sessions > 0, strengthLogged: cur.strength.records > 0, activePlan: !!plan, bodyweightLogged: !!body, thinData: cur.sessions < 3,
    notes: [...(cur.sessions ? [] : ['No workouts were logged in this period.']), ...(cur.strength.records ? [] : ['No strength sets were logged, so lifting progress cannot be measured.']), ...(plan ? [] : ['There is no active plan, so adherence and missed workouts are not available.']),
      ...(plan ? ['Missed workouts compare your logs with the weekdays of the plan that is active now.'] : [])] };
  return {
    period, window: { start, end, days }, previousWindow: { start: pStart, end: pEnd }, generatedFor: end,
    current: cur, previous: prev, change: { sessions: cur.sessions - prev.sessions, minutes: cur.minutes - prev.minutes, minutesPct: pct(cur.minutes, prev.minutes), volumeKg: cur.strength.volumeKg - prev.strength.volumeKg },
    consistency: { plan: plan ? { name: plan.name, daysPerWeek: plan.perWeek } : null, now: c, before: cp, streakDays: streakOf(db, uid, end), longestGapDays: longestGap(db, uid, start, end), sessionsPerWeek: r1(cur.activeDays / (days / 7)) },
    goal: { weeklyMinutes: goalMin, expectedMinutes: expected, actualMinutes: cur.minutes, completionPct: expected ? Math.round((cur.minutes / expected) * 100) : null, met: cur.minutes >= expected },
    lifts: lifts.lifts, personalRecords: lifts.prs, stagnation: lifts.stagnation, body, signals, quality,
  };
}

// What the member sees when no AI is available, and what the AI is checked against: the same signals, in plain sentences.
export function dataNarrative(m) {
  const b = (k) => m.signals.filter((s) => s.bucket === k).map((s) => s.text), next = [];
  const q = m.quality, a = m.consistency.now;
  if (!q.workoutsLogged) next.push('Log your next workout so Repwise has something to measure.');
  if (a && a.planned && a.adherencePct < 70) next.push('Choose fixed training days from your plan and book them in your calendar.');
  if (q.workoutsLogged && !q.strengthLogged) next.push('Log weight and reps for your main lifts to unlock strength tracking.');
  if (m.stagnation.length) next.push(`${m.stagnation[0].exercise} has not improved for a while. Try one more rep per set, an extra set, or an easier week before pushing again.`);
  if (!m.goal.met && m.goal.expectedMinutes) next.push('Add one short session to reach your weekly minutes goal.');
  if (!next.length) next.push('Keep the same routine and aim to beat one logged lift this week.');
  const areas = []; if (a && a.missed) areas.push(`${a.missed} planned training day${a.missed === 1 ? ' was' : 's were'} missed.`); for (const s of m.stagnation.slice(0, 2)) areas.push(`${s.exercise}: no personal record for ${s.daysSinceLastPr} days.`);
  return { headline: q.workoutsLogged ? `${m.current.sessions} session${m.current.sessions === 1 ? '' : 's'} and ${m.current.minutes} minutes logged in the last ${m.window.days} days.` : `No workouts logged in the last ${m.window.days} days.`,
    improved: b('improved').slice(0, 5), declined: b('declined').slice(0, 5), consistent: b('consistent').slice(0, 5), areas_to_improve: areas.slice(0, 5), next_steps: next.slice(0, 5), caveats: q.notes.slice(0, 5) };
}
