// Shared food-import logic: used by the startup seed and by scripts/import-foods.js. Safe to run repeatedly (duplicates are skipped, never overwritten).
// Rules: nothing is invented. Missing nutrients stay NULL, values are range-checked, and every record keeps its source and verification level.
export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const NONVEG = /\b(chicken|mutton|lamb|goat|fish|rohu|catla|salmon|tuna|prawn|shrimp|crab|beef|pork|bacon|ham|keema|biryani, (?:chicken|mutton)|sausage|squid|hilsa|pomfret|sardine|mackerel)\b/;
const EGG = /\b(egg|eggs|omelette|omelet|anda|bhurji, egg)\b/;
const DAIRY = /\b(milk|curd|dahi|yogurt|yoghurt|paneer|cheese|butter|ghee|cream|khoa|mawa|lassi|chaas|buttermilk|whey|honey)\b/;
// Best-effort label for foods that arrive without one. Only 'nonveg' and 'egg' are assigned from names; anything else is left to the source (or null).
export function guessDiet(name) {
  const n = norm(name); if (NONVEG.test(n)) return 'nonveg'; if (EGG.test(n)) return 'egg'; if (DAIRY.test(n)) return 'veg'; return null;
}
const num = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : NaN);
export const VERIFICATION = ['verified', 'estimated', 'user', 'incomplete'];
export const DIETS = ['vegan', 'veg', 'egg', 'nonveg'];

// Validate one record. Returns an error string, or null when it is safe to store.
export function checkFood(f) {
  if (!f.name || String(f.name).trim().length < 2) return 'missing name';
  for (const k of ['kcal', 'protein', 'carbs', 'fat']) { const v = num(f[k]); if (v === null || Number.isNaN(v) || v < 0) return `bad ${k}`; }
  if (f.kcal > 900 || f.protein > 100 || f.carbs > 100 || f.fat > 100) return 'value out of range for 100 g';
  if (f.protein + f.carbs + f.fat > 105) return 'macros exceed 100 g';
  const fib = Math.min(Math.max(num(f.fiber) || 0, 0), f.carbs); // fibre carries about half the energy of other carbohydrate
  if (Math.abs(f.kcal - (4 * f.protein + 4 * (f.carbs - fib) + 2 * fib + 9 * f.fat)) > Math.max(35, f.kcal * 0.3)) return 'calories do not match macros';
  if (f.diet && !DIETS.includes(f.diet)) return 'bad diet';
  if (f.verification && !VERIFICATION.includes(f.verification)) return 'bad verification';
  return null;
}

// db: node:sqlite handle. records: [{name,category,brand,subcategory,aliases,description,servingName,servingG,kcal,protein,carbs,fat,fiber,sugar,sodium_mg,sat_fat,cholesterol_mg,state,prep,diet,verification,externalId,source}]
// Returns {inserted, duplicates, rejected:[{name,reason}]}. Wrapped in one transaction per batch.
export function importFoods(db, records, { source, verification = 'estimated', basis = 'estimate', batch = 500 } = {}) {
  const res = { inserted: 0, duplicates: 0, rejected: [] };
  const hasExt = db.prepare('SELECT 1 FROM food_items WHERE data_source=? AND external_id=?');
  const hasKey = db.prepare('SELECT 1 FROM food_items WHERE owner_id IS NULL AND name_norm=? AND COALESCE(brand,\'\')=? AND COALESCE(state,\'\')=? AND COALESCE(prep,\'\')=?');
  const ins = db.prepare(`INSERT OR IGNORE INTO food_items(name,category,serving_name,serving_g,kcal,protein,carbs,fat,fiber,basis,source,owner_id,name_norm,aliases,brand,subcategory,description,prep,state,diet,sugar,sodium_mg,sat_fat,cholesterol_mg,data_source,external_id,verification,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const now = new Date().toISOString();
  for (let i = 0; i < records.length; i += batch) {
    db.exec('BEGIN');
    try {
      for (const r of records.slice(i, i + batch)) {
        const f = { ...r, kcal: num(r.kcal), protein: num(r.protein), carbs: num(r.carbs), fat: num(r.fat), verification: r.verification || verification };
        const bad = checkFood(f); if (bad) { res.rejected.push({ name: r.name, reason: bad }); continue; }
        const brand = String(r.brand || '').trim(), base = String(r.name).trim().replace(/\s+/g, ' ').slice(0, 120);
        const name = brand && !norm(base).includes(norm(brand)) ? `${base} (${brand})`.slice(0, 140) : base, nn = norm(name), src = r.source || source || '';
        if ((r.externalId && hasExt.get(src, String(r.externalId))) || hasKey.get(nn, brand.toLowerCase(), r.state || '', r.prep || '')) { res.duplicates++; continue; }
        const sg = Number(r.servingG) > 0 && Number(r.servingG) <= 2000 ? Number(r.servingG) : 100, opt = (v) => { const n = num(v); return n === null || Number.isNaN(n) || n < 0 ? null : n; };
        const x = ins.run(name, String(r.category || 'Other').slice(0, 40), String(r.servingName || `${sg} g`).slice(0, 40), sg, f.kcal, f.protein, f.carbs, f.fat, opt(r.fiber) ?? 0, basis, src,
          nn, norm(r.aliases || '').slice(0, 400), brand || null, r.subcategory || null, r.description || null, r.prep || null, r.state || null, r.diet || guessDiet(name), opt(r.sugar), opt(r.sodium_mg), opt(r.sat_fat), opt(r.cholesterol_mg), src, r.externalId ? String(r.externalId) : null, f.verification, now);
        if (x.changes) res.inserted++; else res.duplicates++; // the unique (owner, lower(name)) index caught it
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  return res;
}
