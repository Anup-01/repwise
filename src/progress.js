// Progress tracking: logged lifts (weight x reps x sets), body measurements, calculated overviews and saved AI reports.
// Everything numeric is calculated in ai/metrics.js from these tables and the existing workout log.
import { HttpError, bad } from './util.js';
import { computeMetrics, epley, addDays, todayUtc } from './ai/metrics.js';

const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
const KINDS = { bodyweight: 'kg', waist: 'cm', body_fat: '%' };

export function progressRoutes({ R, q, all, run, need, limit, db }) {
  const day = (v) => { const d = v || todayUtc(); if (!isDate(d)) throw bad('Pick a valid date.'); if (d < addDays(todayUtc(), -366) || d > addDays(todayUtc(), 1)) throw bad('Dates run from one year back to tomorrow.'); return d; };

  R('POST', '/api/progress/strength', (c) => {
    const uid = need(c); limit(c, 'strength', 120); const b = c.body, d = day(b.d), w = Number(b.weight_kg ?? 0), reps = Number(b.reps), sets = Number(b.sets ?? 1);
    const ex = q('SELECT id,name FROM exercises WHERE name=?', String(b.exercise || '')); if (!ex) throw bad('Choose an exercise from the library.');
    if (!(w >= 0 && w <= 1000)) throw bad('Weight must be between 0 and 1,000 kg. Use 0 for bodyweight moves.');
    if (!Number.isInteger(reps) || reps < 1 || reps > 200) throw bad('Reps must be a whole number from 1 to 200.');
    if (!Number.isInteger(sets) || sets < 1 || sets > 30) throw bad('Sets must be a whole number from 1 to 30.');
    const id = Number(run('INSERT INTO strength_records(user_id,exercise_id,d,weight_kg,reps,sets,est_1rm) VALUES(?,?,?,?,?,?,?)', uid, ex.id, d, w, reps, sets, epley(w, reps)).lastInsertRowid);
    return { id, exercise: ex.name, d, weightKg: w, reps, sets, est1rm: epley(w, reps) };
  });
  R('GET', '/api/progress/strength', (c) => {
    const uid = need(c), s = c.url.searchParams, ex = s.get('exercise'), lim = Math.min(200, Math.max(1, +s.get('limit') || 50));
    const rows = all(`SELECT r.id,e.name exercise,r.d,r.weight_kg weightKg,r.reps,r.sets,r.est_1rm est1rm FROM strength_records r JOIN exercises e ON e.id=r.exercise_id WHERE r.user_id=? ${ex ? 'AND e.name=?' : ''} ORDER BY r.d DESC,r.id DESC LIMIT ?`, ...[uid, ...(ex ? [ex] : []), lim]);
    return { rows, note: 'Estimated 1RM uses the Epley formula (weight x (1 + reps/30), reps capped at 15). It is an estimate, not a tested max.' };
  });
  R('DELETE', '/api/progress/strength/:id', (c) => { const uid = need(c); if (!q('SELECT 1 FROM strength_records WHERE id=? AND user_id=?', +c.params.id, uid)) throw new HttpError(404, 'Record not found.'); run('DELETE FROM strength_records WHERE id=?', +c.params.id); return { ok: true }; });

  R('POST', '/api/progress/metrics', (c) => {
    const uid = need(c); limit(c, 'strength', 120); const kind = c.body.kind, v = Number(c.body.value);
    if (!KINDS[kind]) throw bad('Choose body weight, waist or body fat.');
    if (!(v > 0 && v < (kind === 'body_fat' ? 70 : 400))) throw bad('Enter a realistic value.');
    run("INSERT INTO progress_metrics(user_id,d,kind,value,note) VALUES(?,?,?,?,?) ON CONFLICT(user_id,d,kind) DO UPDATE SET value=excluded.value,note=excluded.note", uid, day(c.body.d), kind, v, String(c.body.note || '').slice(0, 120));
    return { ok: true };
  });
  R('GET', '/api/progress/metrics', (c) => { const uid = need(c), k = c.url.searchParams.get('kind') || 'bodyweight'; if (!KINDS[k]) throw bad('Unknown measurement.'); return { kind: k, unit: KINDS[k], rows: all('SELECT id,d,value,note FROM progress_metrics WHERE user_id=? AND kind=? ORDER BY d DESC LIMIT 120', uid, k) }; });
  R('DELETE', '/api/progress/metrics/:id', (c) => { const uid = need(c); if (!q('SELECT 1 FROM progress_metrics WHERE id=? AND user_id=?', +c.params.id, uid)) throw new HttpError(404, 'Entry not found.'); run('DELETE FROM progress_metrics WHERE id=?', +c.params.id); return { ok: true }; });

  // Calculated numbers only. No AI is involved and nothing is spent from the AI allowance.
  R('GET', '/api/progress/overview', (c) => { const uid = need(c); limit(c, 'overview', 60); return computeMetrics(db, uid, { period: c.url.searchParams.get('period') === 'month' ? 'month' : 'week' }); });

  const shape = (r, full) => ({ id: r.id, period: r.period, start: r.start_d, end: r.end_d, source: r.source, model: r.model, promptVersion: r.prompt_version, createdAt: r.created_at, narrative: JSON.parse(r.narrative), ...(full ? { metrics: JSON.parse(r.metrics) } : {}) });
  R('GET', '/api/progress/reports', (c) => {
    const uid = need(c), p = c.url.searchParams.get('period');
    return { reports: all(`SELECT * FROM progress_reports WHERE user_id=? ${p === 'week' || p === 'month' ? 'AND period=?' : ''} ORDER BY end_d DESC,id DESC LIMIT 60`, ...[uid, ...(p === 'week' || p === 'month' ? [p] : [])]).map((r) => { const s = shape(r); return { id: s.id, period: s.period, start: s.start, end: s.end, source: s.source, createdAt: s.createdAt, headline: s.narrative.headline }; }) };
  });
  R('GET', '/api/progress/reports/:id', (c) => { const uid = need(c), r = q('SELECT * FROM progress_reports WHERE id=? AND user_id=?', +c.params.id, uid); if (!r) throw new HttpError(404, 'Report not found.'); return { report: shape(r, true) }; });
  R('DELETE', '/api/progress/reports/:id', (c) => { const uid = need(c); if (!q('SELECT 1 FROM progress_reports WHERE id=? AND user_id=?', +c.params.id, uid)) throw new HttpError(404, 'Report not found.'); run('DELETE FROM progress_reports WHERE id=?', +c.params.id); return { ok: true }; });
}
