// Completing a planned session, and trainer review of a plan. A trainer can only ever see plans of their own clients
// (members assigned to them or with a paid session booked with them), and only plans the member sent to them.
import { HttpError, bad } from './util.js';
import { epley } from './ai/metrics.js';

const PAID = "('confirmed','completed','no_show')";

export function planReviewRoutes({ R, q, all, run, need, limit, db, checkWorkout, state, audit }) {
  const mine = (c) => { const uid = need(c), p = q('SELECT * FROM saved_plans WHERE id=? AND user_id=?', +c.params.id, uid); if (!p) throw new HttpError(404, 'Plan not found.'); return { uid, p }; };
  const coachOf = (uid) => (q('SELECT id FROM coaches WHERE user_id=? AND active=1', uid) || {}).id || null;
  const isClient = (memberId, coachId) => !!q(`SELECT 1 FROM users u WHERE u.id=? AND (u.trainer_id=? OR EXISTS(SELECT 1 FROM bookings b WHERE b.user_id=u.id AND b.coach_id=? AND b.status IN ${PAID}))`, memberId, coachId, coachId);
  const eligible = (uid) => all(`SELECT DISTINCT c.id,c.name,c.speciality FROM coaches c WHERE c.active=1 AND (c.id=(SELECT trainer_id FROM users WHERE id=?) OR EXISTS(SELECT 1 FROM bookings b WHERE b.user_id=? AND b.coach_id=c.id AND b.status IN ${PAID})) ORDER BY c.name`, uid, uid);

  // ---- completion: logs a normal workout (so streaks and the dashboard still work) linked to the plan day, plus any lifts
  R('POST', '/api/training-plans/:id/complete', (c) => {
    const { uid, p } = mine(c); limit(c, 'complete', 60); const b = c.body, data = JSON.parse(p.data), day = Number(b.day);
    if (!data.days.some((d) => d.d === day)) throw bad('Choose a day that is in this plan.');
    const w = checkWorkout({ d: b.d || new Date().toISOString().slice(0, 10), t: b.t || 'Strength', m: b.minutes }, uid);
    if (q('SELECT 1 FROM workouts WHERE user_id=? AND plan_id=? AND plan_day=? AND d=?', uid, p.id, day, w.d)) throw new HttpError(409, 'You already marked this session complete for that date.');
    const sets = Array.isArray(b.sets) ? b.sets.slice(0, 40) : [], ex = new Map(all('SELECT id,name FROM exercises').map((e) => [e.name, e.id])), planned = new Set(data.days.find((d) => d.d === day).items.map((i) => i.n));
    const rows = sets.map((s) => { const id = ex.get(String(s.exercise)), wt = Number(s.weight_kg ?? 0), reps = Number(s.reps), n = Number(s.sets ?? 1);
      if (!id || !planned.has(s.exercise)) throw bad('Lifts can only be logged for exercises in this session.'); if (!(wt >= 0 && wt <= 1000) || !Number.isInteger(reps) || reps < 1 || reps > 200 || !Number.isInteger(n) || n < 1 || n > 30) throw bad('Check the weight, reps and sets you entered.'); return { id, wt, reps, n }; });
    db.exec('BEGIN');
    try {
      const wid = Number(run('INSERT INTO workouts(user_id,d,t,m,plan_id,plan_day) VALUES(?,?,?,?,?,?)', uid, w.d, w.t, w.m, p.id, day).lastInsertRowid);
      for (const r of rows) run('INSERT INTO strength_records(user_id,exercise_id,d,weight_kg,reps,sets,est_1rm,workout_id) VALUES(?,?,?,?,?,?,?,?)', uid, r.id, w.d, r.wt, r.reps, r.n, epley(r.wt, r.reps), wid);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return state(uid);
  });
  R('GET', '/api/training-plans/:id/completions', (c) => { const { uid, p } = mine(c); return { rows: all('SELECT id,d,plan_day day,m minutes FROM workouts WHERE user_id=? AND plan_id=? ORDER BY d DESC LIMIT 120', uid, p.id) }; });

  // ---- member side of trainer review
  R('GET', '/api/training-plans/:id/review', (c) => {
    const { uid, p } = mine(c), co = p.approval_coach ? q('SELECT name FROM coaches WHERE id=?', p.approval_coach) : null;
    return { status: p.approval_status, note: p.approval_note, coach: co ? { id: p.approval_coach, name: co.name } : null, at: p.approval_at, trainers: eligible(uid) };
  });
  R('POST', '/api/training-plans/:id/request-review', (c) => {
    const { uid, p } = mine(c); limit(c, 'review', 20); const coach = eligible(uid).find((t) => t.id === String(c.body.coachId));
    if (!coach) throw bad('You can ask a trainer to review a plan after you book a session with them or are assigned to them.');
    run("UPDATE saved_plans SET approval_status='pending',approval_coach=?,approval_note='',approval_by=NULL,approval_at=NULL WHERE id=?", coach.id, p.id); return state(uid);
  });
  R('DELETE', '/api/training-plans/:id/request-review', (c) => { const { uid, p } = mine(c); run("UPDATE saved_plans SET approval_status='none',approval_coach=NULL,approval_note='',approval_by=NULL,approval_at=NULL WHERE id=? AND approval_status='pending'", p.id); return state(uid); });

  // ---- trainer side (administrators can act on any request)
  const staff = (c) => { const uid = need(c), u = q('SELECT role FROM users WHERE id=?', uid); if (u.role === 'member') throw new HttpError(403, 'Trainer access only.'); return { uid, role: u.role, coach: coachOf(uid) }; };
  const row = (p) => ({ id: p.id, name: p.name, category: p.category, source: p.source, status: p.approval_status, note: p.approval_note, member: p.member, requestedAt: p.updated_at, decidedAt: p.approval_at, plan: JSON.parse(p.data) });
  R('GET', '/api/trainer/plan-reviews', (c) => {
    const s = staff(c), rows = all(`SELECT p.*, u.name member FROM saved_plans p JOIN users u ON u.id=p.user_id WHERE p.approval_status IN ('pending','approved','changes_requested') ${s.role === 'admin' ? '' : 'AND p.approval_coach=?'} ORDER BY (p.approval_status='pending') DESC, p.updated_at DESC LIMIT 60`, ...(s.role === 'admin' ? [] : [s.coach || '']))
      .filter((p) => s.role === 'admin' || isClient(p.user_id, s.coach));
    return { rows: rows.map(row) }; // member name only, never email or phone
  });
  R('POST', '/api/trainer/plan-reviews/:id', (c) => {
    const s = staff(c), p = q('SELECT p.*, u.name member FROM saved_plans p JOIN users u ON u.id=p.user_id WHERE p.id=?', +c.params.id);
    if (!p || p.approval_status !== 'pending' || (s.role !== 'admin' && (p.approval_coach !== s.coach || !isClient(p.user_id, s.coach)))) throw new HttpError(404, 'Review request not found.');
    const decision = c.body.decision, note = String(c.body.note || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 500);
    if (!['approved', 'changes_requested'].includes(decision)) throw bad('Choose approve or request changes.'); if (decision === 'changes_requested' && !note) throw bad('Tell the member what to change.');
    run('UPDATE saved_plans SET approval_status=?,approval_note=?,approval_by=?,approval_at=? WHERE id=?', decision, note, s.uid, new Date().toISOString(), p.id);
    c.uid = s.uid; audit(c, 'plan.review', 'plan', p.id, { decision }); return { ok: true };
  });
}
