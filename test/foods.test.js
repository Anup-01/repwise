// Food database tests: seed safety, data validity, search, filters, pagination, duplicate prevention and the importer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { makeNutrition, seedFoods, macrosFor } from '../src/nutrition.js';
import { importFoods, checkFood, norm } from '../src/food-import.js';
import { buildExtraFoods } from '../src/ai/food-data-extra.js';
import { off } from '../scripts/import-foods.js';

const setup = () => { const db = openDb(':memory:'); return { db, nut: makeNutrition(db, () => null) }; };
const names = (r) => r.rows.map((x) => x.name);

test('foods: every built-in record is valid, labelled and unique', () => {
  const extra = buildExtraFoods(); assert.ok(extra.length > 250);
  const seen = new Set();
  for (const f of extra) { assert.equal(checkFood({ ...f, verification: 'estimated' }), null, f.name); assert.ok(!seen.has(norm(f.name)), 'duplicate ' + f.name); seen.add(norm(f.name)); }
  const { db } = setup();
  assert.equal(db.prepare("SELECT COUNT(*) n FROM food_items WHERE verification='verified'").get().n, 0, 'nothing built in is claimed as verified');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM (SELECT name_norm FROM food_items GROUP BY name_norm HAVING COUNT(*)>1)').get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM food_items WHERE name_norm IS NULL OR name_norm=''").get().n, 0);
});
test('foods: seeding twice adds nothing, and raw and cooked stay separate foods', () => {
  const { db } = setup(), n = () => db.prepare('SELECT COUNT(*) n FROM food_items').get().n, before = n();
  seedFoods(db); seedFoods(db); assert.equal(n(), before);
  const get = (name) => db.prepare('SELECT kcal FROM food_items WHERE name=?').get(name);
  assert.ok(get('Rice, white, raw').kcal > 300 && get('White rice, cooked').kcal < 150);
  assert.ok(get('Paneer, full fat').kcal > 0 && get('Paneer, low fat').kcal < get('Paneer, full fat').kcal);
  assert.ok(n() >= 20000 && n() <= 25000 + 50, 'the catalogue holds up to 25,000 foods');
});
test('foods: search by name, Hindi alias, brand, and tolerates typos', () => {
  const { db, nut } = setup();
  assert.ok(names(nut.search(1, { q: 'aloo' })).some((x) => /potato/i.test(x)), 'aloo finds potato');
  assert.ok(names(nut.search(1, { q: 'chawal' })).some((x) => /rice/i.test(x)));
  assert.equal(names(nut.search(1, { q: 'masala dosa' }))[0], 'Masala dosa');
  const typo = nut.search(1, { q: 'panner' }); assert.ok(typo.total > 0 && names(typo).some((x) => /paneer/i.test(x)));
  importFoods(db, [{ name: 'Test Oats', brand: 'Acme', category: 'Packaged', kcal: 380, protein: 12, carbs: 65, fat: 7 }], { source: 't' });
  assert.deepEqual(names(nut.search(1, { q: 'acme' })), ['Test Oats (Acme)']);
  assert.equal(nut.search(1, { q: 'zzzzqx' }).total, 0);
});
test('foods: filters and pagination', () => {
  const { nut } = setup();
  const veg = nut.search(1, { diet: 'veg', limit: 500 }), non = nut.search(1, { diet: 'nonveg', limit: 500 });
  assert.ok(veg.total > 1000 && non.total > 500);
  assert.ok(veg.rows.every((f) => ['veg', 'vegan'].includes(f.diet)) && non.rows.every((f) => f.diet === 'nonveg'));
  assert.ok(!names(nut.search(1, { q: 'biryani', diet: 'veg' })).some((x) => /chicken|mutton|egg/i.test(x)));
  assert.ok(nut.search(1, { category: 'Sweets & desserts', limit: 100 }).rows.every((f) => f.category === 'Sweets & desserts'));
  const p1 = nut.search(1, { q: 'dal', limit: 3, offset: 0 }), p2 = nut.search(1, { q: 'dal', limit: 3, offset: 3 });
  assert.equal(p1.rows.length, 3); assert.equal(p1.total, p2.total); assert.ok(p1.rows.every((a) => !p2.rows.some((b) => b.id === a.id)));
  assert.ok(nut.search(1, { q: 'rice', state: 'raw' }).rows.every((f) => f.state === 'raw'));
});
test('foods: a member only sees their own foods, and the AI shortlist is small but relevant', () => {
  const { db, nut } = setup(); db.exec("INSERT INTO users(id,name,email,pw_hash) VALUES(5,'A','a@x.com','x'),(6,'B','b@x.com','x')");
  db.prepare("INSERT INTO food_items(name,category,kcal,protein,carbs,fat,basis,source,owner_id,name_norm,verification) VALUES('Secret shake','My foods',100,10,10,1,'user','u',5,'secret shake','user')").run();
  assert.equal(nut.search(5, { q: 'secret' }).total, 1); assert.equal(nut.search(6, { q: 'secret' }).total, 0);
  const s = nut.shortlist(1, 'high protein paneer dinner', { diet: 'veg' });
  assert.ok(s.length <= 200 && s.some((f) => /paneer/i.test(f.name)) && s.every((f) => ['veg', 'vegan'].includes(f.diet)));
});
test('foods: serving maths scales from per-100 g values', () => {
  const m = macrosFor({ kcal: 290, protein: 18.5, carbs: 3, fat: 22 }, 150); assert.deepEqual(m, { kcal: 435, protein: 27.8, carbs: 4.5, fat: 33 });
});
test('foods: importer skips duplicates, rejects impossible values, never fills in blanks', () => {
  const { db } = setup(), rec = [
    { name: 'Sample Biscuit', brand: 'Brand A', category: 'Packaged', kcal: 480, protein: 6, carbs: 70, fat: 19, externalId: '111' },
    { name: 'Sample Biscuit', brand: 'Brand B', category: 'Packaged', kcal: 470, protein: 6, carbs: 71, fat: 18, externalId: '222' },
    { name: 'Impossible', category: 'Packaged', kcal: 2000, protein: 6, carbs: 70, fat: 19 },
    { name: 'Wrong energy', category: 'Packaged', kcal: 50, protein: 30, carbs: 50, fat: 20 },
    { name: 'No protein', category: 'Packaged', kcal: 100, carbs: 10, fat: 1 },
  ];
  const a = importFoods(db, rec, { source: 'test' }), b = importFoods(db, rec, { source: 'test' });
  assert.equal(a.inserted, 2); assert.equal(a.rejected.length, 3); assert.equal(b.inserted, 0); assert.equal(b.duplicates, 2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM food_items WHERE name LIKE 'Sample Biscuit%'").get().n, 2);
  assert.equal(db.prepare("SELECT sugar FROM food_items WHERE name LIKE 'Sample Biscuit (Brand A)'").get().sugar, null);
});
test('foods: Open Food Facts rows with an incomplete label are skipped', async () => {
  const f = join(mkdtempSync(join(tmpdir(), 'off-')), 'off.csv'), h = 'code\tproduct_name\tbrands\tenergy-kcal_100g\tproteins_100g\tcarbohydrates_100g\tfat_100g\tcountries_tags\n';
  writeFileSync(f, h + '1\tMasala Oats\tSaffola\t380\t11\t66\t7\ten:india\n2\tHalf label\tX\t\t5\t5\t5\ten:india\n3\tFrench Bread\tY\t250\t8\t50\t2\ten:france\n');
  const got = []; for await (const r of off(f, 'india')) got.push(r); assert.deepEqual(got.map((r) => r.name), ['Masala Oats']);
});
