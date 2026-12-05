// Builds what the AI is allowed to know about ONE member. Everything comes from that member's own rows (the user id is always a query parameter),
// is labelled as "recorded" (from Repwise logs) or "stated" (typed by the member), and lists what is missing so the model has nothing to guess.
// Never included: email address, phone number, payment details, other members, coach chats.
import { computeMetrics, addDays, todayUtc } from './metrics.js';

const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const STATED_FIELDS = ['experience', 'goal', 'days_per_week', 'session_min', 'equipment', 'preferences', 'restrictions', 'diet', 'age', 'sex', 'height_cm', 'weight_kg', 'activity'];

export function profileOf(db, uid) {
  const p = db.prepare('SELECT * FROM fitness_profiles WHERE user_id=?').get(uid);
  if (!p) return null;
  return { ...p, equipment: JSON.parse(p.equipment || '[]'), ai_personalize: !!p.ai_personalize };
}

export function makeContext(db) {
  function planSummary(uid) {
    const p = db.prepare('SELECT id,name,data,source,approval_status FROM saved_plans WHERE user_id=? AND active=1').get(uid); if (!p) return null;
    const d = JSON.parse(p.data);
    return { name: p.name, source: p.source, trainer_review: p.approval_status, split: d.split, level: d.level, style: d.style, equipment: d.equipment,
      days: d.days.map((x) => ({ weekday: WD[x.d], name: x.name, exercises: x.items.map((i) => `${i.n} ${i.s}x${i.r}`) })) };
  }
  function nutritionSummary(uid) {
    const t = db.prepare('SELECT kcal,protein_g,carbs_g,fat_g,method FROM nutrition_targets WHERE user_id=?').get(uid), from = addDays(todayUtc(), -6);
    const rows = db.prepare(`SELECT l.d, SUM(i.kcal) kcal, SUM(i.protein) p, SUM(i.carbs) c, SUM(i.fat) f FROM meal_logs l JOIN meal_log_items i ON i.meal_log_id=l.id WHERE l.user_id=? AND l.d>=? GROUP BY l.d`).all(uid, from);
    const avg = rows.length ? { days_logged: rows.length, kcal: Math.round(rows.reduce((n, r) => n + r.kcal, 0) / rows.length), protein_g: Math.round(rows.reduce((n, r) => n + r.p, 0) / rows.length), carbs_g: Math.round(rows.reduce((n, r) => n + r.c, 0) / rows.length), fat_g: Math.round(rows.reduce((n, r) => n + r.f, 0) / rows.length) } : null;
    return { targets: t || null, last_7_days_average_logged: avg };
  }

  function forMember(uid, scopes = ['profile', 'plan', 'history', 'strength', 'nutrition']) {
    const u = db.prepare('SELECT name,goal FROM users WHERE id=?').get(uid), first = String(u.name || 'Member').split(/\s+/)[0], prof = profileOf(db, uid);
    if (prof && !prof.ai_personalize) return { data: { member: { first_name: first }, not_provided: ['Personalisation is switched off by the member, so no personal data is shared with the AI.'] }, used: [], missing: [], personalised: false };
    const used = [], missing = [], data = { member: { first_name: first } };
    if (scopes.includes('profile')) {
      const stated = {}, none = [];
      for (const k of STATED_FIELDS) { const v = prof && prof[k]; if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) none.push(k); else stated[k] = v; }
      stated.weekly_minutes_goal = u.goal;
      data.stated = stated; if (Object.keys(stated).length > 1) used.push('your profile'); if (none.length) { data.not_provided = none.map((k) => 'stated.' + k); missing.push('profile details'); }
    }
    const rec = {};
    if (scopes.includes('plan')) { const p = planSummary(uid); if (p) { rec.active_plan = p; used.push('your active plan'); } else { (data.not_provided ||= []).push('recorded.active_plan'); missing.push('an active plan'); } }
    if (scopes.includes('history') || scopes.includes('strength')) {
      const m = computeMetrics(db, uid, { period: 'month' });
      if (scopes.includes('history')) {
        if (m.current.sessions || m.previous.sessions) {
          const last = db.prepare('SELECT MAX(d) d FROM workouts WHERE user_id=?').get(uid).d;
          rec.workouts_last_28_days = { sessions: m.current.sessions, minutes: m.current.minutes, active_days: m.current.activeDays, by_type: m.current.byType, current_streak_days: m.consistency.streakDays, last_workout_date: last,
            plan_adherence_percent: m.consistency.now ? m.consistency.now.adherencePct : null, sessions_in_previous_28_days: m.previous.sessions };
          used.push('your workout history');
        } else { (data.not_provided ||= []).push('recorded.workouts_last_28_days'); missing.push('workout history'); }
      }
      if (scopes.includes('strength')) {
        if (m.lifts.length) { rec.strength_last_28_days = { lifts: m.lifts.slice(0, 8).map((l) => ({ exercise: l.exercise, best: l.best, unit: l.unit, best_set: l.bestSet, change_percent_vs_before: l.changePct })), personal_records: m.personalRecords.slice(-5), plateaus: m.stagnation }; used.push('your logged lifts'); }
        else { (data.not_provided ||= []).push('recorded.strength_logs'); missing.push('logged lifts'); }
        if (m.body) { rec.latest_logged_body_weight_kg = m.body.latestKg; used.push('your logged body weight'); }
      }
    }
    if (scopes.includes('nutrition')) { const n = nutritionSummary(uid); if (n.targets || n.last_7_days_average_logged) { rec.nutrition = n; used.push('your nutrition log'); } else (data.not_provided ||= []).push('recorded.nutrition'); }
    if (Object.keys(rec).length) data.recorded = rec;
    return { data, used: [...new Set(used)], missing, personalised: true };
  }
  return { forMember, planSummary, nutritionSummary, profileOf: (uid) => profileOf(db, uid) };
}
