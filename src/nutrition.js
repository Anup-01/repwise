// Nutrition tracking: food list, meal logs, daily targets and history. Every calorie and macro figure is calculated here from stored per-100 g values.
// AI never supplies a number that ends up in a total. Values typed in by a member or estimated by AI are labelled as such ("basis") everywhere they are shown.
import { HttpError, bad } from './util.js';
import { KCAL_FLOOR, KCAL_CEIL, clampTargets } from './ai/safety.js';
import { buildCatalog, CATALOG_SOURCE } from './ai/food-catalog.js';
import { norm } from './food-import.js';
const FOOD_SOURCE_NAME = 'Repwise food database (calculated from typical values per 100 g)';
import { addDays, todayUtc } from './ai/metrics.js';

const VERIF = ['verified', 'estimated', 'user', 'incomplete'];
function editDistance(a, b) { if (a === b) return 0; const m = a.length, n = b.length; let prev = Array.from({ length: n + 1 }, (_, i) => i); for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[n]; }
export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
export const r1 = (n) => Math.round(n * 10) / 10;
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export const macrosFor = (f, grams) => ({ kcal: r1((f.kcal * grams) / 100), protein: r1((f.protein * grams) / 100), carbs: r1((f.carbs * grams) / 100), fat: r1((f.fat * grams) / 100) });
// 4 kcal per gram of protein and carbohydrate, 9 per gram of fat. Labels round, so some difference is normal.
export const atwaterOk = (kcal, p, c, f) => Math.abs(kcal - (4 * p + 4 * c + 9 * f)) <= Math.max(35, kcal * 0.3);

export const CATALOG_ID = CATALOG_SOURCE;
export function seedFoods(db) {
  // The Repwise catalogue (up to 25,000 calculated per-100 g records, see src/ai/food-catalog.js). A normal startup only counts rows.
  // INSERT OR IGNORE keeps admin edits and any member or imported food that already uses the same name.
  const have = db.prepare('SELECT COUNT(*) n FROM food_items WHERE data_source=?').get(CATALOG_ID).n;
  if (have >= buildCatalog().length) return;
  const ins = db.prepare("INSERT OR IGNORE INTO food_items(name,category,subcategory,serving_name,serving_g,kcal,protein,carbs,fat,fiber,basis,source,owner_id,name_norm,aliases,description,prep,state,diet,data_source,verification,popular) VALUES(?,?,?,?,?,?,?,?,?,?,'reference',?,NULL,?,?,?,?,?,?,?,'estimated',?)");
  db.exec('BEGIN');
  try {
    for (const f of buildCatalog()) ins.run(f.name, f.category, f.subcategory || null, f.servingName, f.servingG, f.kcal, f.protein, f.carbs, f.fat, f.fiber || 0, FOOD_SOURCE_NAME, norm(f.name), norm(f.aliases || '').slice(0, 400), f.description || null, f.prep || null, f.state || null, f.diet, CATALOG_ID, f.popular ? 1 : 0);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Mifflin-St Jeor resting energy, an activity multiplier, then a goal adjustment. Always an estimate.
const ACTIVITY = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 };
const PROTEIN_PER_KG = { lose: 2.0, maintain: 1.6, gain: 1.8 }, GOAL_ADJ = { lose: 0.85, maintain: 1, gain: 1.1 };
// Protein is set per kg of body weight for the goal (capped at 35% of calories), fat is about 25% of calories (never under 0.6 g/kg),
// and carbohydrate is what remains, so protein x 4 + carbs x 4 + fat x 9 always adds back up to the calorie target.
export function splitMacros(kcal, weightKg, goal = 'maintain') {
  const notes = []; let protein = Math.round(weightKg * (PROTEIN_PER_KG[goal] ?? PROTEIN_PER_KG.maintain));
  const maxP = Math.floor((kcal * 0.35) / 4); if (protein > maxP) { protein = maxP; notes.push('Protein was capped at 35% of calories.'); }
  let fat = Math.max(Math.round((kcal * 0.25) / 9), Math.round(weightKg * 0.6)), carbs = Math.round((kcal - protein * 4 - fat * 9) / 4);
  if (carbs < 0) { fat = Math.max(0, Math.round((kcal - protein * 4) / 9)); carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4)); notes.push('Fat was lowered so the numbers fit the calories.'); }
  return { protein_g: protein, carbs_g: carbs, fat_g: fat, notes };
}
export function estimateTargets(p, goal = 'maintain') {
  if (!p || !p.weight_kg || !p.height_cm || !p.age || !['male', 'female'].includes(p.sex)) return null;
  if (!(goal in GOAL_ADJ)) goal = 'maintain';
  const bmr = 10 * p.weight_kg + 6.25 * p.height_cm - 5 * p.age + (p.sex === 'male' ? 5 : -161), tdee = bmr * (ACTIVITY[p.activity] || 1.375);
  const kcal = Math.min(KCAL_CEIL, Math.max(KCAL_FLOOR, Math.round(tdee * GOAL_ADJ[goal]))), m = splitMacros(kcal, p.weight_kg, goal);
  return clampTargets({ kcal, protein_g: m.protein_g, carbs_g: m.carbs_g, fat_g: m.fat_g }, { weightKg: p.weight_kg });
}

export function makeNutrition(db, profileOf) {
  const q = (s, ...a) => db.prepare(s).get(...a), all = (s, ...a) => db.prepare(s).all(...a), run = (s, ...a) => db.prepare(s).run(...a);
  const foodOut = (f, uid) => ({ id: f.id, name: f.name, category: f.category, subcategory: f.subcategory, brand: f.brand, servingName: f.serving_name, servingG: f.serving_g, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, fiber: f.fiber,
    sugar: f.sugar, sodiumMg: f.sodium_mg, satFat: f.sat_fat, cholesterolMg: f.cholesterol_mg, diet: f.diet, state: f.state, prep: f.prep, aliases: f.aliases || undefined, description: f.description || undefined, basis: f.basis, verification: f.verification, source: f.source, mine: f.owner_id === uid });
  const visible = (uid) => all('SELECT * FROM food_items WHERE owner_id IS NULL OR owner_id=? ORDER BY category,name', uid);
  const DIET_SETS = { veg: ['veg', 'vegan'], vegan: ['vegan'], egg: ['egg'], nonveg: ['nonveg'] };
  // Search: every word must appear in the name, an alias or the brand. Exact and prefix matches rank first. If nothing matches, one-or-two-letter typos are tolerated.
  function search(uid, { q: term = '', category, diet, state, verification, brand, limit = 20, offset = 0 } = {}) {
    const toks = norm(term).split(' ').filter(Boolean).slice(0, 6), where = ['(owner_id IS NULL OR owner_id=?)'], args = [uid];
    if (category) { where.push('category=?'); args.push(category); }
    if (DIET_SETS[diet]) { where.push(`diet IN (${DIET_SETS[diet].map(() => '?').join(',')})`); args.push(...DIET_SETS[diet]); }
    if (['raw', 'cooked', 'dry', 'as sold', 'prepared'].includes(state)) { where.push('state=?'); args.push(state); }
    if (VERIF.includes(verification)) { where.push('verification=?'); args.push(verification); }
    if (brand) { where.push("lower(COALESCE(brand,'')) LIKE ?"); args.push(`%${norm(brand)}%`); }
    const fw = where.join(' AND '), fa = [...args]; // filters only, reused by the typo fallback
    for (const t of toks) { where.push("(name_norm LIKE ? OR aliases LIKE ? OR lower(COALESCE(brand,'')) LIKE ?)"); args.push(`%${t}%`, `%${t}%`, `%${t}%`); }
    const w = where.join(' AND '), full = norm(term), rank = toks.length ? "CASE WHEN name_norm=? THEN 0 WHEN name_norm LIKE ? THEN 1 WHEN name_norm LIKE ? THEN 2 WHEN aliases LIKE ? THEN 3 ELSE 4 END" : 'CASE WHEN 1 THEN 0 END', ra = toks.length ? [full, `${full}%`, `% ${full}%`, `%${full}%`] : [];
    let total = q(`SELECT COUNT(*) n FROM food_items WHERE ${w}`, ...args).n, rows = all(`SELECT * FROM food_items WHERE ${w} ORDER BY ${rank}, length(name_norm), name_norm LIMIT ? OFFSET ?`, ...args, ...ra, limit, offset);
    if (!total && full.length >= 3 && toks.length) { // typo fallback over names and aliases only
      const cand = all(`SELECT id,name_norm,aliases FROM food_items WHERE ${fw}`, ...fa), scored = [];
      for (const c of cand) { const words = (c.name_norm + ' ' + c.aliases).split(' ').filter(Boolean); let sc = 0; for (const t of toks) { let best = 9; for (const wd of words) { const d = editDistance(t, wd.slice(0, t.length + 1)); if (d < best) best = d; if (!best) break; } if (best > (t.length <= 4 ? 1 : 2)) { sc = -1; break; } sc += best; } if (sc >= 0) scored.push([sc, c]); }
      scored.sort((x, y) => x[0] - y[0] || x[1].name_norm.length - y[1].name_norm.length); total = scored.length;
      const ids = scored.slice(offset, offset + limit).map((x) => x[1].id), byId = new Map(all(`SELECT * FROM food_items WHERE id IN (${ids.map(() => '?').join(',') || 'NULL'})`, ...ids).map((r) => [r.id, r])); rows = ids.map((i) => byId.get(i));
    }
    return { rows, total };
  }
  // The AI cannot be shown 25,000 foods. It gets the member's own foods, the best matches for what they asked for, and a core set of everyday foods.
  function shortlist(uid, text, { diet, n = 200 } = {}) {
    const seen = new Map(), add = (r) => { for (const x of r) if (x && !seen.has(x.id) && seen.size < n) seen.set(x.id, x); };
    add(all('SELECT * FROM food_items WHERE owner_id=? LIMIT 40', uid));
    for (const t of norm(text).split(' ').filter((w) => w.length > 2).slice(0, 8)) add(search(uid, { q: t, diet, limit: 12 }).rows);
    const ds = DIET_SETS[diet] || []; add(all(`SELECT * FROM food_items WHERE owner_id IS NULL AND popular=1${ds.length ? ` AND diet IN (${ds.map(() => '?').join(',')})` : ''} ORDER BY id`, ...ds));
    add(search(uid, { diet, limit: n }).rows);
    return [...seen.values()].sort((x, y) => (x.category + x.name).localeCompare(y.category + y.name));
  }
  const categories = () => all('SELECT category, COUNT(*) n FROM food_items WHERE owner_id IS NULL GROUP BY category ORDER BY category').map((r) => r.category);
  const food = (id, uid) => q('SELECT * FROM food_items WHERE id=? AND (owner_id IS NULL OR owner_id=?)', id, uid);
  const targetsOf = (uid) => { const t = q('SELECT kcal,protein_g,carbs_g,fat_g,method,updated_at FROM nutrition_targets WHERE user_id=?', uid); return t || null; };
  const sum = (rows) => ({ kcal: Math.round(rows.reduce((n, r) => n + r.kcal, 0)), protein: r1(rows.reduce((n, r) => n + r.protein, 0)), carbs: r1(rows.reduce((n, r) => n + r.carbs, 0)), fat: r1(rows.reduce((n, r) => n + r.fat, 0)) });

  function dayLog(uid, d) {
    const meals = {}; let items = [];
    for (const m of MEALS) {
      const log = q('SELECT id FROM meal_logs WHERE user_id=? AND d=? AND meal=?', uid, d, m);
      const rows = log ? all('SELECT id,food_id,name,grams,kcal,protein,carbs,fat,basis FROM meal_log_items WHERE meal_log_id=? ORDER BY id', log.id) : [];
      meals[m] = { items: rows, totals: sum(rows) }; items = items.concat(rows);
    }
    const totals = sum(items), t = targetsOf(uid);
    return { d, meals, totals, estimatedItems: items.filter((i) => i.basis !== 'reference' && i.basis !== 'user').length, targets: t,
      remaining: t ? { kcal: t.kcal - totals.kcal, protein: r1(t.protein_g - totals.protein), carbs: r1(t.carbs_g - totals.carbs), fat: r1(t.fat_g - totals.fat) } : null };
  }
  function range(uid, from, to) {
    const rows = all(`SELECT l.d, SUM(i.kcal) kcal, SUM(i.protein) protein, SUM(i.carbs) carbs, SUM(i.fat) fat, COUNT(i.id) items FROM meal_logs l JOIN meal_log_items i ON i.meal_log_id=l.id WHERE l.user_id=? AND l.d BETWEEN ? AND ? GROUP BY l.d ORDER BY l.d`, uid, from, to);
    return new Map(rows.map((r) => [r.d, { d: r.d, kcal: Math.round(r.kcal), protein: r1(r.protein), carbs: r1(r.carbs), fat: r1(r.fat), items: r.items }]));
  }
  function summary(uid, days) {
    const end = todayUtc(), start = addDays(end, -(days - 1)), have = range(uid, start, end), list = [];
    for (let d = start; d <= end; d = addDays(d, 1)) list.push(have.get(d) || { d, kcal: 0, protein: 0, carbs: 0, fat: 0, items: 0 });
    const logged = list.filter((x) => x.items), n = logged.length, avg = n ? { kcal: Math.round(logged.reduce((s, x) => s + x.kcal, 0) / n), protein: r1(logged.reduce((s, x) => s + x.protein, 0) / n), carbs: r1(logged.reduce((s, x) => s + x.carbs, 0) / n), fat: r1(logged.reduce((s, x) => s + x.fat, 0) / n) } : null;
    const weeks = []; for (let i = 0; i < list.length; i += 7) { const w = list.slice(i, i + 7).filter((x) => x.items); weeks.push({ from: list[i].d, daysLogged: w.length, kcal: w.length ? Math.round(w.reduce((s, x) => s + x.kcal, 0) / w.length) : null, protein: w.length ? r1(w.reduce((s, x) => s + x.protein, 0) / w.length) : null }); }
    const t = targetsOf(uid);
    return { from: start, to: end, days: list, daysLogged: n, average: avg, weeks, targets: t, daysOnTarget: t ? logged.filter((x) => x.kcal >= t.kcal * 0.9 && x.kcal <= t.kcal * 1.1).length : null, note: 'Averages use only the days you logged. A day with nothing logged is not counted as zero.' };
  }

  // One logged item from a request body. A food from the list is calculated from its stored values; anything else must be a labelled estimate.
  function resolveItem(uid, it) {
    const grams = it.servings !== undefined && it.food_id ? null : Number(it.grams);
    if (it.food_id) {
      const f = food(+it.food_id, uid); if (!f) throw bad('That food is not in your food list.');
      const g = it.servings !== undefined ? r1(Number(it.servings) * f.serving_g) : grams;
      if (!(g > 0 && g <= 5000)) throw bad('Enter an amount between 1 and 5,000 grams.');
      return { food_id: f.id, name: f.name, grams: g, ...macrosFor(f, g), basis: f.basis === 'estimate' ? 'estimate' : f.basis };
    }
    const name = txt(it.name, 80), e = it.estimate || {}; if (!name) throw bad('Name the food.');
    if (!(grams > 0 && grams <= 5000)) throw bad('Enter an amount between 1 and 5,000 grams.');
    const k = Number(e.kcal), p = Number(e.protein), c = Number(e.carbs), f = Number(e.fat);
    if (![k, p, c, f].every((n) => Number.isFinite(n) && n >= 0) || k > 6000 || p > 600 || c > 900 || f > 500) throw bad('Enter calories, protein, carbs and fat for this portion.');
    if (!atwaterOk(k, p, c, f)) throw bad(`${name}: the calories do not match the protein, carbs and fat entered. Check the package label.`);
    return { food_id: null, name, grams, kcal: r1(k), protein: r1(p), carbs: r1(c), fat: r1(f), basis: 'estimate' };
  }
  function addItems(uid, d, meal, items) {
    db.exec('BEGIN');
    try {
      run('INSERT OR IGNORE INTO meal_logs(user_id,d,meal) VALUES(?,?,?)', uid, d, meal); const log = q('SELECT id FROM meal_logs WHERE user_id=? AND d=? AND meal=?', uid, d, meal);
      const ins = db.prepare('INSERT INTO meal_log_items(meal_log_id,food_id,name,grams,kcal,protein,carbs,fat,basis) VALUES(?,?,?,?,?,?,?,?,?)');
      for (const x of items) ins.run(log.id, x.food_id, x.name, x.grams, x.kcal, x.protein, x.carbs, x.fat, x.basis);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  return { visible, search, shortlist, categories, food, foodOut, targetsOf, dayLog, summary, resolveItem, addItems, macrosFor, estimateTargets: (uid, goal) => estimateTargets(profileOf(uid), goal), isDate };
}

export function nutritionRoutes({ R, q, all, run, need, limit, nut, profileOf }) {
  const dateParam = (v, fallback = todayUtc()) => { const d = v || fallback; if (!isDate(d)) throw bad('Pick a valid date.'); if (d < addDays(todayUtc(), -366) || d > addDays(todayUtc(), 1)) throw bad('You can log meals from one year back up to tomorrow.'); return d; };

  R('GET', '/api/nutrition/foods', (c) => {
    const uid = need(c), s = c.url.searchParams, lim = Math.min(100, Math.max(1, +s.get('limit') || 20)), off = Math.max(0, Math.min(100000, +s.get('offset') || 0));
    const { rows, total } = nut.search(uid, { q: txt(s.get('q'), 60), category: txt(s.get('category'), 40), diet: txt(s.get('diet'), 10), state: txt(s.get('state'), 10), verification: txt(s.get('verification'), 12), brand: txt(s.get('brand'), 40), limit: lim, offset: off });
    return { foods: rows.map((f) => nut.foodOut(f, uid)), total, offset: off, limit: lim, hasMore: off + rows.length < total, categories: nut.categories(), basisNote: 'Values are per 100 g. "Estimated" means a typical or calculated value, not a lab result. Real foods vary with recipe, oil and brand.' };
  });
  R('POST', '/api/nutrition/foods', (c) => {
    const uid = need(c); limit(c, 'nutr', 60); const b = c.body, name = txt(b.name, 80), cat = txt(b.category, 40) || 'My foods';
    if (name.length < 2) throw bad('Name the food.');
    const v = Object.fromEntries(['kcal', 'protein', 'carbs', 'fat'].map((k) => [k, Number(b[k])])), sg = Number(b.servingG || 100), fiber = Number(b.fiber || 0);
    if (!Object.values(v).every((n) => Number.isFinite(n) && n >= 0) || v.kcal > 900 || v.protein > 100 || v.carbs > 100 || v.fat > 100) throw bad('Enter calories, protein, carbs and fat per 100 g (calories up to 900, each macro up to 100 g).');
    if (!(sg > 0 && sg <= 2000)) throw bad('A serving must be between 1 and 2,000 grams.');
    if (!atwaterOk(v.kcal, v.protein, v.carbs, v.fat)) throw bad('The calories do not match the protein, carbs and fat. Please check the package label (values are per 100 g).');
    if (q('SELECT COUNT(*) n FROM food_items WHERE owner_id=?', uid).n >= 200) throw bad('You can save up to 200 of your own foods.');
    try {
      const id = Number(run("INSERT INTO food_items(name,category,serving_name,serving_g,kcal,protein,carbs,fat,fiber,basis,source,owner_id,name_norm,verification,data_source) VALUES(?,?,?,?,?,?,?,?,?,'user','Entered by you',?,?,'user','user')", name, cat, txt(b.servingName, 40) || `${sg} g`, sg, v.kcal, v.protein, v.carbs, v.fat, Number.isFinite(fiber) ? fiber : 0, uid, norm(name)).lastInsertRowid);
      return { food: nut.foodOut(q('SELECT * FROM food_items WHERE id=?', id), uid) };
    } catch (e) { if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'You already have a food with that name.'); throw e; }
  });
  R('DELETE', '/api/nutrition/foods/:id', (c) => {
    const uid = need(c), f = q('SELECT id FROM food_items WHERE id=? AND owner_id=?', +c.params.id, uid); if (!f) throw new HttpError(404, 'Food not found.');
    run('DELETE FROM food_items WHERE id=?', f.id); return { ok: true };
  });

  R('GET', '/api/nutrition/targets', (c) => {
    const uid = need(c), prof = profileOf(uid);
    return { targets: nut.targetsOf(uid), suggestion: { maintain: nut.estimateTargets(uid, 'maintain'), lose: nut.estimateTargets(uid, 'lose'), gain: nut.estimateTargets(uid, 'gain') }, needsProfile: !prof || !prof.weight_kg || !prof.height_cm || !prof.age || !prof.sex,
      note: 'Suggested targets are estimates from a standard formula (Mifflin-St Jeor). They are not medical advice.' };
  });
  R('PUT', '/api/nutrition/targets', (c) => {
    const uid = need(c); limit(c, 'nutr', 60); let t, method = 'manual';
    if (c.body.auto) { t = nut.estimateTargets(uid, ['lose', 'gain'].includes(c.body.goal) ? c.body.goal : 'maintain'); if (!t) throw bad('Add your age, sex, height and weight in your fitness profile to get a suggested target.'); method = 'estimated'; }
    else {
      t = { kcal: Number(c.body.kcal), protein_g: Number(c.body.protein_g), carbs_g: Number(c.body.carbs_g), fat_g: Number(c.body.fat_g) };
      if (!Object.values(t).every((n) => Number.isFinite(n) && n >= 0)) throw bad('Enter calories, protein, carbs and fat.');
      if (t.kcal < KCAL_FLOOR) throw bad(`Targets below ${KCAL_FLOOR} calories a day should be set with a doctor or dietitian, so Repwise does not save them.`);
      if (t.kcal > 8000 || t.protein_g > 500 || t.carbs_g > 1000 || t.fat_g > 400) throw bad('Those targets are outside the range Repwise can save.');
    }
    run("INSERT INTO nutrition_targets(user_id,kcal,protein_g,carbs_g,fat_g,method,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET kcal=excluded.kcal,protein_g=excluded.protein_g,carbs_g=excluded.carbs_g,fat_g=excluded.fat_g,method=excluded.method,updated_at=excluded.updated_at",
      uid, Math.round(t.kcal), Math.round(t.protein_g), Math.round(t.carbs_g), Math.round(t.fat_g), method, new Date().toISOString());
    return { targets: nut.targetsOf(uid), notes: t.notes || [] };
  });

  R('GET', '/api/nutrition/day', (c) => nut.dayLog(need(c), dateParam(c.url.searchParams.get('d'))));
  R('GET', '/api/nutrition/summary', (c) => { const uid = need(c); return nut.summary(uid, [7, 14, 30].includes(+c.url.searchParams.get('days')) ? +c.url.searchParams.get('days') : 7); });
  R('POST', '/api/nutrition/log', (c) => {
    const uid = need(c); limit(c, 'nutr', 120); const b = c.body, d = dateParam(b.d), meal = b.meal;
    if (!MEALS.includes(meal)) throw bad('Choose breakfast, lunch, dinner or snack.');
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 20) throw bad('Add between 1 and 20 foods.');
    const items = b.items.map((it) => nut.resolveItem(uid, it)); nut.addItems(uid, d, meal, items);
    return nut.dayLog(uid, d);
  });
  const mineItem = (c) => { const uid = need(c), it = q('SELECT i.*,l.d,l.user_id FROM meal_log_items i JOIN meal_logs l ON l.id=i.meal_log_id WHERE i.id=? AND l.user_id=?', +c.params.id, uid); if (!it) throw new HttpError(404, 'Item not found.'); return { uid, it }; };
  R('PATCH', '/api/nutrition/items/:id', (c) => {
    const { uid, it } = mineItem(c), g = Number(c.body.grams); if (!(g > 0 && g <= 5000)) throw bad('Enter an amount between 1 and 5,000 grams.');
    const f = it.food_id ? nut.food(it.food_id, uid) : null, m = f ? nut.macrosFor(f, g) : { kcal: r1(it.kcal * g / it.grams), protein: r1(it.protein * g / it.grams), carbs: r1(it.carbs * g / it.grams), fat: r1(it.fat * g / it.grams) };
    run('UPDATE meal_log_items SET grams=?,kcal=?,protein=?,carbs=?,fat=? WHERE id=?', g, m.kcal, m.protein, m.carbs, m.fat, it.id); return nut.dayLog(uid, it.d);
  });
  R('DELETE', '/api/nutrition/items/:id', (c) => { const { uid, it } = mineItem(c); run('DELETE FROM meal_log_items WHERE id=?', it.id); return nut.dayLog(uid, it.d); });

  R('GET', '/api/nutrition/plans', (c) => { const uid = need(c); return { plans: all('SELECT id,title,data,target,source,created_at FROM meal_plans WHERE user_id=? ORDER BY id DESC LIMIT 30', uid).map((p) => ({ id: p.id, title: p.title, source: p.source, createdAt: p.created_at, target: JSON.parse(p.target), days: JSON.parse(p.data) })) }; });
  R('POST', '/api/nutrition/plans', (c) => {
    const uid = need(c); limit(c, 'nutr', 60); const title = txt(c.body.title, 80) || 'Meal plan', days = c.body.days;
    if (!Array.isArray(days) || !days.length || days.length > 7) throw bad('A meal plan has 1 to 7 days.');
    if (q('SELECT COUNT(*) n FROM meal_plans WHERE user_id=?', uid).n >= 30) throw bad('You can keep up to 30 meal plans. Delete one first.');
    const clean = days.map((d, i) => ({ label: txt(d.label, 30) || `Day ${i + 1}`, meals: (Array.isArray(d.meals) ? d.meals : []).filter((m) => MEALS.includes(m.meal)).map((m) => ({ meal: m.meal, items: (Array.isArray(m.items) ? m.items : []).slice(0, 12).map((it) => { const r = nut.resolveItem(uid, { food_id: it.food_id, grams: it.grams }); return { food_id: r.food_id, name: r.name, grams: r.grams, kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, basis: r.basis }; }) })) }));
    const id = Number(run('INSERT INTO meal_plans(user_id,title,data,target,source) VALUES(?,?,?,?,?)', uid, title, JSON.stringify(clean), JSON.stringify(nut.targetsOf(uid) || {}), c.body.source === 'manual' ? 'manual' : 'ai').lastInsertRowid);
    return { id };
  });
  R('DELETE', '/api/nutrition/plans/:id', (c) => { const uid = need(c); if (!q('SELECT 1 FROM meal_plans WHERE id=? AND user_id=?', +c.params.id, uid)) throw new HttpError(404, 'Meal plan not found.'); run('DELETE FROM meal_plans WHERE id=?', +c.params.id); return { ok: true }; });
  R('POST', '/api/nutrition/plans/:id/log', (c) => {
    const uid = need(c), p = q('SELECT * FROM meal_plans WHERE id=? AND user_id=?', +c.params.id, uid); if (!p) throw new HttpError(404, 'Meal plan not found.');
    const days = JSON.parse(p.data), day = days[+c.body.dayIndex]; if (!day) throw bad('Choose a day of the plan.'); const d = dateParam(c.body.d);
    for (const m of day.meals) nut.addItems(uid, d, m.meal, m.items.map((it) => nut.resolveItem(uid, { food_id: it.food_id, grams: it.grams })));
    return nut.dayLog(uid, d);
  });
}
