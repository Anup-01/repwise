// Saved training plans. A member can keep several (auto-generated or built by hand) and mark one as active:
// the active plan drives "Today's workout" on the dashboard.
//
// A plan's data is { split, level, style, equipment: [..], days: [{ d: 0-6 (Mon-Sun), name, items: [{ n, s, r, t }] }] }.
// Days that are not listed are rest days. Exercise names must exist in the library, so a plan can never hold made-up exercises.
import { HttpError, bad } from './util.js';
import { CATEGORIES } from './categories.js';

const MAX_PLANS = 12, MAX_ITEMS = 12, KINDS = ['generated', 'custom'], STYLES = ['muscle', 'strength', 'endurance', 'mobility'];
const LEVELS = ['Beginner', 'Intermediate', 'Advanced'], EQUIP = ['none', 'band', 'dumbbell', 'barbell', 'cable', 'machine', 'kettlebell'];
const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export function cleanPlan(b, known) {
  const name = txt(b.name, 60), kind = b.kind, category = txt(b.category, 40), d = b.data || {};
  if (name.length < 2) throw bad('Give your plan a name.');
  if (!KINDS.includes(kind)) throw bad('Unknown plan type.');
  if (category && !CATEGORIES.includes(category)) throw bad('Unknown category.');
  if (!Array.isArray(d.days) || d.days.length > 7) throw bad('A plan has up to seven days.');
  const seen = new Set(), unknown = new Set();
  const days = d.days.map((x) => {
    const day = Number(x.d); if (!Number.isInteger(day) || day < 0 || day > 6 || seen.has(day)) throw bad('Each weekday can appear once.'); seen.add(day);
    const items = (Array.isArray(x.items) ? x.items : []).map((i) => ({ n: txt(i.n, 80), s: Math.max(1, Math.min(10, parseInt(i.s, 10) || 3)), r: txt(i.r, 16) || '8–12', t: txt(i.t, 20) }));
    if (items.length > MAX_ITEMS) throw bad(`A day holds up to ${MAX_ITEMS} exercises.`);
    for (const i of items) if (!known.has(i.n)) unknown.add(i.n);
    return { d: day, name: txt(x.name, 40) || 'Training day', items };
  }).sort((a, b) => a.d - b.d);
  if (unknown.size) throw bad('These exercises are not in the library: ' + [...unknown].slice(0, 3).join(', '));
  if (!days.some((x) => x.items.length)) throw bad('Add at least one exercise.');
  const data = { split: txt(d.split, 60), level: LEVELS.includes(d.level) ? d.level : '', style: STYLES.includes(d.style) ? d.style : 'muscle', equipment: (Array.isArray(d.equipment) ? d.equipment : []).filter((e) => EQUIP.includes(e)), days };
  return { name, kind, category, data };
}

export function plansOf(all, uid) {
  return all('SELECT id,name,kind,category,data,active,source,approval_status,approval_note,updated_at u FROM saved_plans WHERE user_id=? ORDER BY active DESC, updated_at DESC', uid)
    .map((p) => ({ id: p.id, name: p.name, kind: p.kind, category: p.category, active: !!p.active, updated: p.u, source: p.source, approval: p.approval_status, approvalNote: p.approval_note, ...JSON.parse(p.data) }));
}

export function planRoutes({ R, q, all, run, need, limit, state, access }) {
  const known = () => new Set(all('SELECT name FROM exercises').map((r) => r.name));
  const mine = (c) => { const uid = need(c), p = q('SELECT * FROM saved_plans WHERE id=? AND user_id=?', +c.params.id, uid); if (!p) throw new HttpError(404, 'Plan not found.'); return { uid, p }; };

  R('POST', '/api/training-plans', (c) => {
    const uid = need(c); limit(c, 'plans', 60);
    if (c.body && c.body.kind === 'custom') access.must(uid, 'customBuild'); // generated plans are open to every account; building your own is for members
    if (q('SELECT COUNT(*) n FROM saved_plans WHERE user_id=?', uid).n >= MAX_PLANS) throw bad(`You can keep up to ${MAX_PLANS} plans. Delete one to save another.`);
    const p = cleanPlan(c.body, known()), now = new Date().toISOString(), first = !q('SELECT 1 FROM saved_plans WHERE user_id=?', uid);
    const makeActive = first || c.body.active === true;
    if (makeActive) run('UPDATE saved_plans SET active=0 WHERE user_id=?', uid);
    const id = Number(run('INSERT INTO saved_plans(user_id,name,kind,category,data,active,created_at,updated_at,source) VALUES(?,?,?,?,?,?,?,?,?)', uid, p.name, p.kind, p.category, JSON.stringify(p.data), makeActive ? 1 : 0, now, now, ['ai', 'rules'].includes(c.body.source) ? c.body.source : 'manual').lastInsertRowid);
    return { id, state: state(uid) };
  });
  R('PUT', '/api/training-plans/:id', (c) => {
    const { uid, p } = mine(c); limit(c, 'plans', 60);
    if (p.kind === 'custom' || (c.body && c.body.kind === 'custom')) access.must(uid, 'customBuild');
    const n = cleanPlan(c.body, known()), changed = JSON.stringify(n.data) !== p.data; run('UPDATE saved_plans SET name=?,kind=?,category=?,data=?,updated_at=? WHERE id=?', n.name, n.kind, n.category, JSON.stringify(n.data), new Date().toISOString(), p.id);
    if (changed && p.approval_status !== 'none') run("UPDATE saved_plans SET approval_status='none',approval_coach=NULL,approval_note='',approval_by=NULL,approval_at=NULL WHERE id=?", p.id); // an edited plan needs a fresh review
    return state(uid);
  });
  R('POST', '/api/training-plans/:id/activate', (c) => { const { uid, p } = mine(c); run('UPDATE saved_plans SET active=0 WHERE user_id=?', uid); run('UPDATE saved_plans SET active=1 WHERE id=?', p.id); return state(uid); });
  R('DELETE', '/api/training-plans/:id', (c) => {
    const { uid, p } = mine(c); run('DELETE FROM saved_plans WHERE id=?', p.id);
    if (p.active) { const next = q('SELECT id FROM saved_plans WHERE user_id=? ORDER BY updated_at DESC LIMIT 1', uid); if (next) run('UPDATE saved_plans SET active=1 WHERE id=?', next.id); }
    return state(uid);
  });
}
