// Batch food import. Safe to run repeatedly: duplicates are skipped, nothing is overwritten, and bad rows are reported, not stored.
//   npm run import-foods -- --format usda --dir ./data/fdc          (folder with food.csv and food_nutrient.csv from USDA FoodData Central, SR Legacy or Foundation)
//   npm run import-foods -- --format off  --file ./data/off.csv     (Open Food Facts CSV export, tab separated; add --country india to keep products sold there)
//   npm run import-foods -- --format csv  --file ./data/mine.csv    (columns: name,category,brand,kcal,protein,carbs,fat,fiber,sugar,sodium_mg,sat_fat,cholesterol_mg,serving_name,serving_g,diet,aliases,source,external_id)
// Add --dry-run to validate without writing, --limit N to stop after N rows. See NUTRITION_DATA.md for licences and attribution.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { importFoods } from '../src/food-import.js';

const arg = (k) => { const i = process.argv.indexOf('--' + k); return i < 0 ? null : process.argv[i + 1] ?? true; };
export function splitLine(line, sep) { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const ch = line[i]; if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; } else if (ch === '"') q = true; else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; }
export async function* rows(file, sep = ',') {
  const rl = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity }); let head = null;
  for await (const line of rl) { if (!line.trim()) continue; const c = splitLine(line, sep); if (!head) { head = c.map((h) => h.trim().replace(/^﻿/, '')); continue; } yield Object.fromEntries(head.map((h, i) => [h, c[i]])); }
}
const n = (v) => (v === undefined || v === '' ? null : Number(v));

export async function* usda(dir) {
  const want = { 1008: 'kcal', 1003: 'protein', 1005: 'carbs', 1004: 'fat', 1079: 'fiber', 2000: 'sugar', 1093: 'sodium_mg', 1258: 'sat_fat', 1253: 'cholesterol_mg' }, vals = new Map();
  for await (const r of rows(join(dir, 'food_nutrient.csv'))) { const k = want[r.nutrient_id]; if (!k) continue; const o = vals.get(r.fdc_id) || {}; o[k] = n(r.amount); vals.set(r.fdc_id, o); }
  for await (const r of rows(join(dir, 'food.csv'))) {
    const v = vals.get(r.fdc_id); if (!v || !['sr_legacy_food', 'foundation_food'].includes(r.data_type)) continue; // generic foods only: the per-100 g reference datasets
    yield { name: r.description, category: 'International', externalId: r.fdc_id, ...v, source: 'USDA FoodData Central', verification: 'verified', basis: 'reference' };
  }
}
export async function* off(file, country) {
  for await (const r of rows(file, '\t')) {
    if (!r.product_name || !r.code || (country && !String(r.countries_tags || r.countries_en || '').toLowerCase().includes(country))) continue;
    const k = n(r['energy-kcal_100g']) ?? (n(r['energy_100g']) !== null ? n(r['energy_100g']) / 4.184 : null), na = n(r['sodium_100g']);
    if (k === null || n(r.proteins_100g) === null || n(r.carbohydrates_100g) === null || n(r.fat_100g) === null) continue; // incomplete label: skipped, never filled in
    yield { name: r.product_name, brand: (r.brands || '').split(',')[0].trim(), category: 'Packaged', externalId: r.code, kcal: Math.round(k), protein: n(r.proteins_100g), carbs: n(r.carbohydrates_100g), fat: n(r.fat_100g), fiber: n(r.fiber_100g) ?? 0, sugar: n(r.sugars_100g), sat_fat: n(r['saturated-fat_100g']), sodium_mg: na === null ? null : na * 1000, source: 'Open Food Facts (ODbL)', verification: 'estimated' };
  }
}
export async function* csv(file) { for await (const r of rows(file)) yield { ...r, servingName: r.serving_name, servingG: r.serving_g, externalId: r.external_id }; }

if (process.argv[1] && process.argv[1].endsWith('import-foods.js')) {
  const fmt = arg('format'), src = fmt === 'usda' ? usda(arg('dir')) : fmt === 'off' ? off(arg('file'), (arg('country') || '').toString().toLowerCase()) : fmt === 'csv' ? csv(arg('file')) : null;
  if (!src) { console.error('Use --format usda|off|csv. See the header of this file.'); process.exit(1); }
  const limit = +arg('limit') || Infinity, buf = []; let seen = 0;
  for await (const r of src) { buf.push(r); if (++seen >= limit) break; }
  const db = openDb(), before = db.prepare('SELECT COUNT(*) n FROM food_items').get().n;
  if (arg('dry-run')) { const { checkFood } = await import('../src/food-import.js'); const bad = buf.filter((r) => checkFood({ ...r, kcal: n(r.kcal), protein: n(r.protein), carbs: n(r.carbs), fat: n(r.fat) })); console.log(`Dry run: ${buf.length} rows read, ${bad.length} would be rejected.`); }
  else {
    const res = importFoods(db, buf, { source: fmt, basis: fmt === 'usda' ? 'reference' : 'estimate' });
    console.log(`Read ${buf.length}. Inserted ${res.inserted}, duplicates skipped ${res.duplicates}, rejected ${res.rejected.length}. Foods before ${before}, after ${db.prepare('SELECT COUNT(*) n FROM food_items').get().n}.`);
    for (const x of res.rejected.slice(0, 20)) console.log(`  rejected: ${x.name} (${x.reason})`);
  }
  db.close();
}
