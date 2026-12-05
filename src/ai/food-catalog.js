// Repwise food catalogue: builds up to 25,000 distinct foods without inventing anything.
//
// How the numbers are made (all values are per 100 g and all records are labelled "estimated", never "verified"):
//   1. BASE foods: typical reference values per 100 g (IFCT 2017 / USDA FoodData Central, rounded). See catalog-base.js and food-data-extra.js.
//   2. COOKING: a base food cooked by a named method. The server calculates the cooked values from a yield (water gained or lost) and the
//      oil absorbed. Example: 100 g raw chicken breast, pan-fried, becomes 72 g cooked plus 6 g oil; the nutrients are then divided by that weight.
//   3. RECIPES: dishes built from base or cooked foods in stated grams and a finished weight. Hand-written recipes plus recipe templates
//      (curry, stir-fry, soup, smoothie, bowl, ...) applied to the foods they suit. Nutrients are summed from the ingredients.
//   4. VARIANTS: restaurant-style, low-oil, Jain and high-protein versions of recipes (oil, cream and protein amounts change; the maths is redone).
// There are no brands and no packaged products here: those need a label or the Open Food Facts importer (scripts/import-foods.js).
import { ING, D, PH, R1 } from './food-data-extra.js';
import { GROUPS } from './catalog-base.js';
import { DISH_ROWS } from './catalog-dishes.js';
import { checkFood, norm } from '../food-import.js';

export const CATALOG_SOURCE = 'repwise-catalog';
export const MAX_FOODS = 25000;
const RANK = { vegan: 0, veg: 1, egg: 2, nonveg: 3 }, BACK = ['vegan', 'veg', 'egg', 'nonveg'];
const REGION = { N: 'North Indian', S: 'South Indian', E: 'East Indian', W: 'West Indian', P: 'Pan-Indian', I: 'International' };

// ---------- categories (shown in the admin list and the food search) ----------
export const CATEGORIES = ['Grains & cereals', 'Breads & rotis', 'Rice dishes', 'Breakfast', 'Pulses & legumes', 'Dal & curries', 'Vegetables', 'Leafy greens', 'Vegetable dishes',
  'Fruits', 'Fruit juices & smoothies', 'Dairy & eggs', 'Egg dishes', 'Poultry', 'Red meat', 'Fish', 'Seafood', 'Chicken & meat dishes', 'Fish & seafood dishes', 'Soy & plant protein',
  'Paneer, tofu & soya dishes', 'Nuts & seeds', 'Oils & fats', 'Sugars & sweeteners', 'Spices & herbs', 'Sauces & condiments', 'Bread & bakery', 'Snacks', 'Chaat & street food',
  'Sweets & desserts', 'Beverages', 'Tea & coffee', 'Soups', 'Salads', 'Sandwiches & wraps', 'Pasta & noodles', 'Pizza & burgers', 'Sports nutrition', 'High-protein meals',
  'Healthy bowls', 'Cooked vegetables', 'Cooked meat & fish', 'Cooked grains & pulses', 'International dishes'];

// ---------- base registry ----------
const B = new Map();
const isEgg = (n) => /\begg(s|\b)/i.test(n) && !/eggplant|egg[- ]?free|eggless|vegan/i.test(n);
const addBase = (key, name, cat, kind, diet0, kcal, p, c, f, fib, aliases, extra = {}) => {
  const diet = diet0 !== 'nonveg' && isEgg(name) ? 'egg' : diet0;
  B.set(key, { key, name, cat, kind, diet, kcal: +kcal, p: +p, c: +c, f: +f, fib: +fib, aliases: aliases || '', ...extra });
};
const kindOf = {};
const setKind = (kind, keys) => keys.split(/\s+/).filter(Boolean).forEach((k) => { kindOf[k] = kind; });
setKind('leafy', 'spinach methi coriander');
setKind('veg', 'potato onion tomato2 cauliflower cabbage brinjal bhindi peas carrot beans capsicum lauki pumpkin cucumber2 radish beetroot drumstick karela turai sweet_potato mushroom corn chilli ginger garlic');
setKind('grain', 'rice rice_brown quinoa oats');
setKind('flour', 'atta maida rava besan ragi bajra jowar makki');
setKind('ready', 'poha sabudana vermicelli bread');
setKind('pasta', 'pasta');
setKind('pulse', 'urad toor moong moong_whole masoor chana_dal chickpea kala_chana rajma lobia sattu soya');
setKind('fruit', 'pineapple pear kiwi strawberry muskmelon chikoo lychee jackfruit custard_apple fig avocado blueberry plum peach lemon dates raisins');
setKind('nut', 'coconut coconut_milk copra peanuts2 almond2 cashew walnut pistachio flax chia sesame sunflower pumpkin_seeds pb');
setKind('dairy', 'milk curd2 paneer2 cream cheese khoa');
setKind('oil', 'ghee2 butter2 oil mustard_oil coconut_oil olive_oil');
setKind('poultry', 'chicken_breast chicken');
setKind('redmeat', 'mutton');
setKind('fish', 'rohu salmon_raw tuna');
setKind('shellfish', 'prawn');
setKind('egg', 'egg');
setKind('plantprotein', 'tofu2');
setKind('sweetener', 'sugar2 jaggery2 honey2');
setKind('spice', 'curry_powder chilli_powder turmeric cumin mustard');
setKind('condiment', 'tamarind');
for (const r of ING) { const [key, name, cat, diet, kcal, p, c, f, fib, aliases] = r; addBase(key, name, cat, kindOf[key] || 'other', diet, kcal, p, c, f, fib, aliases, { orig: true }); }
for (const [k, v] of Object.entries(PH)) addBase(k, v[0], 'Fruits', 'hidden', v[6], v[1], v[2], v[3], v[4], v[5], '');
for (const g of GROUPS) for (const line of g.rows.trim().split('\n')) {
  const [key, name, kcal, p, c, f, fib, aliases, diet] = line.split('|');
  if (B.has(key)) throw new Error('catalog: duplicate base key ' + key);
  addBase(key, name, g.cat, g.kind, diet || g.diet, kcal, p, c, f, fib, aliases);
}
// Labels: the short name used inside dish names ("Chicken breast", not "Chicken breast, raw, skinless").
const STOP = /^(raw|dry|dried|uncooked|per 100 g|fresh|ripe|as sold|whole|edible portion|raw \(per 100 g\)|raw, per 100 g|curry cut)$/i;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const labelOf = (b) => {
  if (b.label) return b.label;
  const parts = b.name.replace(/\s*\([^)]*\)/g, '').split(',').map((x) => x.trim()).filter(Boolean);
  const keep = parts.filter((x, i) => i === 0 || !STOP.test(x));
  return keep.length > 1 ? cap(`${keep.slice(1).join(' ')} ${keep[0].charAt(0).toLowerCase()}${keep[0].slice(1)}`) : keep[0];
};
const LABELS = { chicken_breast: 'Chicken breast', chicken: 'Chicken', chicken_thigh_raw: 'Chicken thigh (boneless)', chicken_thigh_skin: 'Chicken thigh (with skin)', chicken_drumstick: 'Chicken drumstick', chicken_wing: 'Chicken wings', chicken_whole: 'Whole chicken', chicken_liver: 'Chicken liver', chicken_gizzard: 'Chicken gizzard', chicken_keema: 'Chicken mince (keema)', chicken_breast_skin: 'Chicken breast (with skin)',
  turkey_breast: 'Turkey breast', turkey_mince: 'Turkey mince', duck_meat: 'Duck', quail_meat: 'Quail', country_chicken: 'Country chicken', mutton: 'Mutton', mutton_leg: 'Mutton leg', mutton_shoulder: 'Mutton shoulder', mutton_ribs: 'Mutton ribs', mutton_keema: 'Mutton mince (keema)', mutton_liver: 'Mutton liver', mutton_brain: 'Mutton brain', mutton_paya: 'Mutton paya',
  lamb_chop: 'Lamb chops', lamb_leg: 'Lamb leg', beef_sirloin: 'Beef sirloin', beef_ribeye: 'Beef ribeye', beef_tenderloin: 'Beef tenderloin', beef_mince_lean: 'Lean beef mince', beef_mince: 'Beef mince', beef_liver: 'Beef liver', buffalo_meat: 'Buffalo meat', pork_loin: 'Pork loin', pork_belly: 'Pork belly', pork_shoulder: 'Pork shoulder', pork_mince: 'Pork mince', rabbit: 'Rabbit', venison: 'Venison',
  rohu: 'Rohu', salmon_raw: 'Salmon', tuna: 'Tuna', prawn: 'Prawns', tofu2: 'Tofu (firm)', soya: 'Soya chunks', egg: 'Egg', rice: 'White rice', rice_brown: 'Brown rice', oats: 'Rolled oats', quinoa: 'Quinoa', pasta: 'Pasta', potato: 'Potato', tomato2: 'Tomato', brinjal: 'Brinjal', cucumber2: 'Cucumber', mushroom: 'Mushroom', corn: 'Sweet corn', cauliflower: 'Cauliflower', cabbage: 'Cabbage', bhindi: 'Okra (bhindi)', peas: 'Green peas', carrot: 'Carrot', beans: 'French beans', capsicum: 'Capsicum', lauki: 'Bottle gourd (lauki)', pumpkin: 'Pumpkin', radish: 'Radish', beetroot: 'Beetroot', drumstick: 'Drumstick', karela: 'Bitter gourd (karela)', turai: 'Ridge gourd (turai)', sweet_potato: 'Sweet potato', onion: 'Onion', spinach: 'Spinach', methi: 'Fenugreek leaves (methi)', coriander: 'Coriander leaves',
  banana: 'Banana', apple: 'Apple', mango: 'Mango', orange: 'Orange', papaya_ripe: 'Papaya', guava_fruit: 'Guava', pomegranate: 'Pomegranate', watermelon: 'Watermelon', pineapple: 'Pineapple', pear: 'Pear', kiwi: 'Kiwi', strawberry: 'Strawberry', muskmelon: 'Muskmelon', chikoo: 'Sapota (chikoo)', lychee: 'Lychee', jackfruit: 'Jackfruit', custard_apple: 'Custard apple', fig: 'Fig', avocado: 'Avocado', blueberry: 'Blueberry', plum: 'Plum', peach: 'Peach', lemon: 'Lemon',
  broccoli_raw: 'Broccoli', zucchini: 'Zucchini', red_pepper: 'Red capsicum', yellow_pepper: 'Yellow capsicum', eggplant_round: 'Round brinjal', eggplant_long: 'Long brinjal', eggplant_baby: 'Baby brinjal', potato_baby: 'Baby potato', chana_green: 'Green chickpeas (hara chana)', mung_sprouts: 'Moong sprouts', chana_sprouts: 'Chana sprouts', salmon_fillet: 'Salmon', rice_basmati: 'Basmati rice', noodles_dry: 'Wheat noodles', pasta_whole: 'Whole wheat pasta', roasted_oats: 'Steel-cut oats', french_beans: 'French beans', beans: 'French beans' };
for (const [k, v] of Object.entries(LABELS)) if (B.has(k)) B.get(k).label = v;
const L = (k) => { const b = B.get(k); if (!b) throw new Error('catalog: unknown key ' + k); return labelOf(b); };
const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const has = (k) => B.has(k);

// ---------- output ----------
const out = [], seen = new Set(), SPECS = [];
const ST = 'Calculated by Repwise from typical reference values (IFCT 2017 / USDA FoodData Central, rounded) and a standard cooking or recipe model; estimate, not lab-measured.';
function mk(s) {
  const nn = norm(s.name); if (seen.has(nn)) return null;
  let kcal = 0, p = 0, c = 0, f = 0, fib = 0, g = 0, rank = 0;
  for (const [k, gr] of s.list) {
    const b = B.get(k); if (!b) throw new Error(`catalog: unknown ingredient "${k}" in "${s.name}"`);
    const m = gr / 100; kcal += b.kcal * m; p += b.p * m; c += b.c * m; f += b.f * m; fib += b.fib * m; g += gr; rank = Math.max(rank, RANK[b.diet]);
  }
  const W = s.w ?? (s.f ?? 1) * g, k100 = 100 / W;
  const r = { name: s.name, category: s.cat, subcategory: s.sub || null, diet: s.diet || BACK[rank], state: s.state || 'cooked', prep: s.prep || null, servingName: s.srv ? s.srv[0] : '100 g', servingG: s.srv ? s.srv[1] : 100,
    kcal: Math.round(kcal * k100), protein: R1(p * k100), carbs: R1(c * k100), fat: R1(f * k100), fiber: R1(fib * k100), aliases: (s.aliases || '').slice(0, 160), description: s.desc || recipeText(s, W), popular: s.pop || 0 };
  { const bad = checkFood({ ...r, verification: 'estimated' }); if (bad) { dropped++; DROPS.push(r.name + ': ' + bad); return null; } }
  seen.add(nn); out.push(r); if (!s.noVar) SPECS.push(s); return r;
}
let dropped = 0; const DROPS = [];
const recipeText = (s, W) => `Calculated from ${s.list.filter(([k]) => k !== 'water').slice(0, 9).map(([k, g]) => `${B.get(k).label || labelOf(B.get(k))} ${g} g`).join(', ')}${s.list.length > 10 ? ' and others' : ''}; finished weight ${Math.round(W)} g. Real dishes vary with oil, portion and recipe.`;
const rl = (str) => str.split(';').filter(Boolean).map((x) => { const [k, g] = x.split(':'); return [k, +g]; });
const alias = (...keys) => keys.map((k) => (B.get(k) || {}).aliases || '').filter(Boolean).join(', ').split(', ').slice(0, 5).join(', ');

// ---------- 2. cooked foods ----------
// Method: [label, yield (cooked g per 100 g raw, before oil), oil absorbed g per 100 g raw, extra [key,g] per 100 g raw]
const veg = [['boiled', .95, 0], ['steamed', .95, 0], ['pressure-cooked', .95, 0], ['stir-fried in oil', .8, 6], ['sautéed in butter', .85, 0, [['butter_unsalted', 5]]], ['roasted with oil', .75, 5], ['grilled', .8, 2], ['air-fried', .78, 1.5], ['baked', .82, 1]];
const leafy = [['boiled', .78, 0], ['steamed', .8, 0], ['sautéed with garlic', .7, 5, [['garlic', 2]]], ['stir-fried in oil', .72, 6], ['wilted in butter', .7, 0, [['butter_unsalted', 5]]]];
const root = [['boiled', .98, 0], ['steamed', .97, 0], ['baked', .88, 1], ['roasted with oil', .8, 6], ['air-fried', .8, 2], ['pan-fried', .75, 8], ['deep-fried', .55, 20], ['mashed with milk and butter', 1.02, 0, [['milk', 10], ['butter_unsalted', 4]]]];
const poultry = [['boiled', .7, 0], ['poached', .75, 0], ['steamed', .78, 0], ['grilled', .72, 1], ['roasted', .72, 2], ['baked', .74, 2], ['pan-fried', .72, 6], ['air-fried', .72, 1], ['deep-fried', .7, 12], ['stir-fried', .7, 6], ['tandoori-style', .72, 3, [['curd2', 15]]], ['slow-cooked', .66, 0]];
const offal = [['boiled', .7, 0], ['pan-fried', .72, 6], ['sautéed with onion', .7, 5, [['onion', 15]]]];
const redmeat = [['boiled', .62, 0], ['pressure-cooked', .66, 0], ['grilled', .68, 1], ['roasted', .68, 2], ['baked', .7, 2], ['pan-fried', .68, 6], ['stir-fried', .66, 6], ['braised', .66, 4], ['tandoori-style', .7, 3, [['curd2', 15]]], ['air-fried', .68, 1]];
const fish = [['steamed', .85, 0], ['poached', .85, 0], ['grilled', .8, 2], ['baked', .82, 2], ['pan-fried', .8, 6], ['deep-fried', .75, 12], ['air-fried', .8, 1], ['tandoori-style', .8, 3, [['curd2', 15]]], ['stir-fried', .78, 5]];
const shell = [['boiled', .85, 0], ['steamed', .85, 0], ['grilled', .8, 2], ['sautéed in oil', .82, 5], ['deep-fried', .75, 12], ['stir-fried', .8, 6], ['air-fried', .8, 1]];
const pulse = (y) => [['boiled', y, 0], ['pressure-cooked', y + .2, 0], ['soaked overnight', 2, 0]];
const grain = (y) => [['cooked', y, 0], ['steamed', y, 0], ['pressure-cooked', y - .1, 0], ['cooked with ghee', y, 0, [['ghee2', 6]]]];
const NOBOIL = new Set('cucumber2 cucumber_english pickling_cuke alfalfa sprouts_bean'.split(' '));
const AROMA = new Set('onion chilli green_chilli garlic ginger horseradish raw_turmeric shallot red_onion white_onion spring_onion'.split(' '));
const ROOT = new Set('potato potato_baby potato_red sweet_potato yam colocasia tapioca purple_yam parsnip swede turnip'.split(' '));
const COOK_GRAIN = { rice: 2.9, rice_brown: 2.7, rice_basmati: 3, rice_parboiled: 2.9, rice_red: 2.7, rice_black: 2.7, rice_wild: 2.6, rice_jasmine: 2.9, rice_sona: 2.9, rice_short: 2.9, wheat_whole: 2.4, dalia: 2.8, barley: 3, millet_foxtail: 2.6, millet_kodo: 2.6, millet_little: 2.6, millet_barnyard: 2.6, millet_proso: 2.6, millet_browntop: 2.6, amaranth_grain: 2.5, buckwheat: 2.6, rye: 2.4, spelt: 2.4, couscous: 2.4, bulgur: 2.8, freekeh: 2.6, farro: 2.6, teff: 2.8, sorghum_grain: 2.6, quinoa: 2.8, roasted_oats: 3.5 };
const COOK_PASTA = { pasta: 2.3, spaghetti: 2.3, macaroni: 2.3, penne: 2.3, fusilli: 2.3, pasta_whole: 2.3, noodles_dry: 2.2, noodles_rice: 2.6, noodles_egg: 2.2, glass_noodles: 3, soba: 2.4, vermicelli: 2.4 };
const PULSE_Y = { chickpea: 2.2, kala_chana: 2.2, rajma: 2.6, lobia: 2.4, soybean: 2.2, matki: 2.6, kulthi: 2.6, vaal: 2.5, green_peas_dry: 2.4, white_peas: 2.4, white_bean: 2.5, navy_bean: 2.5, pinto: 2.5, black_bean: 2.5, lima: 2.5, cannellini: 2.5, adzuki: 2.5, fava: 2.4, lentil_brown: 2.6, lentil_green: 2.6, lentil_black: 2.6, cowpea_dry: 2.4, hyacinth_bean: 2.4, urad_whole: 2.6 };
const NOCOOK_MEAT = new Set('ham bacon sausage_pork sausage_chicken salami smoked_salmon tuna_canned_oil sardine_canned dried_fish tuna oyster mutton_brain'.split(' '));
const DEEPFRY_VEG = new Set('brinjal bhindi cauliflower karela raw_banana zucchini mushroom onion capsicum eggplant_round eggplant_long eggplant_baby kantola tinda pointed_gourd'.split(' '));
const COOKED = new Map(); // key -> [{id, key@id}] cooked variants registered as ingredients
function cookOne(key, [id, y, oilG, extra], kind, cat, srv) {
  const b = B.get(key), list = [[key, 100]], oil = oilG ? [['oil', oilG]] : [], ex = extra || [];
  let kcal = b.kcal, p = b.p, c = b.c, f = b.f, fib = b.fib, w = 100 * y, rank = RANK[b.diet];
  for (const [k, g] of [...oil, ...ex]) { const x = B.get(k); kcal += (x.kcal * g) / 100; p += (x.p * g) / 100; c += (x.c * g) / 100; f += (x.f * g) / 100; fib += (x.fib * g) / 100; w += g; rank = Math.max(rank, RANK[x.diet]); }
  const label = L(key), name = `${label}, ${id}`, ck = `${key}@${id}`, s = 100 / w;
  const rec = { name, category: cat, subcategory: id[0].toUpperCase() + id.slice(1), diet: BACK[rank], state: 'cooked', prep: id, servingName: srv[0], servingG: srv[1], kcal: Math.round(kcal * s), protein: R1(p * s), carbs: R1(c * s), fat: R1(f * s), fiber: R1(fib * s),
    aliases: (b.aliases || '').split(', ').slice(0, 4).join(', '), description: `Calculated: 100 g ${lc(b.name.split(',')[0])} (raw) ${id}${oilG ? ` with ${oilG} g oil absorbed` : ''} gives about ${Math.round(w)} g cooked. A typical cooking model, not a lab value.`, popular: 0 };
  if (!seen.has(norm(name)) && !checkFood({ ...rec, verification: 'estimated' })) { seen.add(norm(name)); out.push(rec); }
  B.set(ck, { key: ck, name, cat, kind: 'cooked', diet: rec.diet, kcal: kcal * s, p: p * s, c: c * s, f: f * s, fib: fib * s, aliases: '', label: name });
}
const cookAll = (key, methods, cat, srv, skip = []) => { if (!has(key)) return; for (const m of methods) if (!skip.includes(m[0])) cookOne(key, m, B.get(key).kind, cat, srv); };

// ---------- 3. dish templates ----------
const ON = 'onion', TO = 'tomato2', OIL = 'oil', SP = 'curry_powder';
const SRV = { curry: ['1 katori (150 g)', 150], dry: ['1 katori (120 g)', 120], bowl: ['1 bowl (300 g)', 300], plate: ['1 plate (250 g)', 250], soup: ['1 bowl (250 g)', 250], piece: ['1 piece (60 g)', 60], glass: ['1 glass (250 ml)', 250] };
const CUISINES = [
  ['Chettinad', 'Tamil', 'chettinad', 'coconut:25;shallot:40;black_pepper:3;fennel_seed:2;kashmiri_chilli:4;oil:14;water:100'],
  ['Kerala-style (coconut milk)', 'Kerala', 'kerala coconut', 'coconut_milk:100;shallot:30;coconut_oil:10;curry_leaf:2;kashmiri_chilli:4;ginger:5;water:50'],
  ['Goan-style', 'Goan', 'goan', 'coconut:50;kashmiri_chilli:5;tamarind:8;vinegar:8;oil:10;onion:30;water:80'],
  ['Andhra-style', 'Andhra', 'andhra', 'kashmiri_chilli:8;oil:20;curry_leaf:3;onion:40;tamarind:5;water:80'],
  ['Hyderabadi-style', 'Hyderabadi', 'hyderabadi', 'curd2:40;onion:60;oil:18;ghee2:8;mint:4;curry_powder:3;water:60'],
  ['Bengali-style (jhol)', 'Bengali', 'bengali jhol', 'potato:60;mustard_oil:14;onion:30;turmeric:1;cumin:1;water:150'],
  ['Punjabi dhaba-style', 'Punjabi', 'punjabi dhaba', 'onion:70;tomato2:80;oil:20;curry_powder:3;ginger:5;garlic:5;water:60'],
  ['Mughlai-style', 'Mughlai', 'mughlai', 'cream:20;cashew:15;curd2:40;ghee2:10;onion:50;cardamom:0.5;water:50'],
  ['Thai-style (coconut curry)', 'Thai', 'thai', 'coconut_milk:120;green_chilli:10;basil:6;brinjal:40;oil:6;sugar2:3;water:50'],
  ['Chinese-style (garlic sauce)', 'Chinese', 'chinese garlic sauce', 'soy_sauce:12;garlic:6;cornflour:6;oil:12;sugar2:4;vinegar:5;spring_onion:10;water:60'],
  ['Italian-style (tomato and herb)', 'Italian', 'italian cacciatore', 'tomato_puree:100;olive_oil:10;onion:30;garlic:4;oregano:1;olives_green:10;water:40'],
  ['Mexican-style (fajita)', 'Mexican', 'mexican fajita', 'red_pepper:50;onion:40;oil:10;paprika:2;cumin:1;lemon:8'],
  ['Mediterranean-style (lemon and herb)', 'Mediterranean', 'mediterranean', 'olive_oil:12;lemon:15;oregano:1;garlic:4;tomato2:50;olives_black:15'],
  ['Korean-style (spicy)', 'Korean', 'korean gochujang', 'chilli_sauce:20;soy_sauce:8;sugar2:6;garlic:6;oil:8;spring_onion:8;water:40'],
];
// Protein roles decide which templates apply. pg = grams of the raw main ingredient per serving.
function proteinDishes(key, pg, role) {
  const P = L(key), pl = lc(P), al = alias(key), M = [[key, pg]], nm = (s) => `${P} ${s}`;
  const add = (suffix, cat, rest, f, srv, sub, extraAlias = '') => mk({ name: nm(suffix), cat, sub, list: [...M, ...rl(rest)], f, srv, aliases: [al, extraAlias].filter(Boolean).join(', ') });
  const nonveg = B.get(key).diet === 'nonveg', C = role === 'plant' ? 'Paneer, tofu & soya dishes' : role === 'fish' || role === 'shell' ? 'Fish & seafood dishes' : role === 'egg' ? 'Egg dishes' : 'Chicken & meat dishes';
  const bones = role === 'bone' ? 1.0 : 1;
  add('curry, home style', C, 'onion:50;tomato2:60;oil:14;curry_powder:3;turmeric:1;ginger:5;garlic:5;water:120', .85, SRV.curry, 'North Indian');
  add('masala, restaurant style', C, 'onion:60;tomato2:80;oil:22;cream:15;cashew:8;curry_powder:3;ginger:5;garlic:5;water:80', .85, SRV.curry, 'North Indian');
  add('kadai', C, 'capsicum:40;tomato2:70;onion:40;oil:14;curry_powder:3;ginger:5;water:60', .85, SRV.curry, 'North Indian');
  add('korma', C, 'curd2:50;onion:50;cashew:15;ghee2:10;curry_powder:2;cardamom:0.5;water:70', .85, SRV.curry, 'Mughlai');
  add('butter masala', C, 'butter_salted:15;cream:20;tomato2:120;onion:40;cashew:8;kashmiri_chilli:3;water:40', .85, SRV.curry, 'North Indian');
  add('dry masala fry', C, 'oil:14;onion:30;curry_powder:3;kashmiri_chilli:3;curry_leaf:1;ginger:4;garlic:4', .72, SRV.dry, 'South Indian');
  add('pepper fry', C, 'oil:12;black_pepper:3;onion:40;curry_leaf:2;ginger:4', .72, SRV.dry, 'South Indian');
  add('and vegetable stir fry', C, 'capsicum:40;carrot:25;cabbage:30;oil:10;soy_sauce:8;garlic:4', .8, SRV.plate, 'Indo-Chinese');
  add('with spinach (palak)', C, 'spinach:150;onion:40;oil:12;garlic:5;ginger:4;curry_powder:2', .85, SRV.curry, 'North Indian');
  add('and mushroom curry', C, 'mushroom:80;onion:50;tomato2:60;oil:12;curry_powder:3;water:80', .85, SRV.curry, 'North Indian');
  add('and potato curry', C, 'potato:80;onion:50;tomato2:60;oil:12;curry_powder:3;water:120', .87, SRV.curry, 'North Indian');
  add('soup, clear', 'Soups', 'carrot:20;onion:15;oil:2;black_pepper:1;water:300', 1, SRV.soup, 'International');
  add('stew with vegetables', C, 'potato:50;carrot:30;onion:30;milk:50;oil:6;water:100', .9, SRV.bowl, 'International');
  add('salad bowl', 'Salads', 'iceberg:60;cucumber_english:50;tomato2:50;olive_oil:8;lemon:8', .9, SRV.bowl, 'International');
  add('sandwich', 'Sandwiches & wraps', 'bread_brown:70;iceberg:15;tomato2:20;mayonnaise:8;butter_salted:4', .85, ['1 sandwich (220 g)', 220], 'International');
  add('wrap', 'Sandwiches & wraps', 'tortilla_wheat:60;onion:15;cabbage:20;green_chutney:10;oil:5', .85, ['1 wrap (220 g)', 220], 'International');
  add('burger', 'Pizza & burgers', 'burger_bun:70;iceberg:15;tomato2:20;mayonnaise:10;cheddar:15', .85, ['1 burger (230 g)', 230], 'American');
  add('pulao', 'Rice dishes', 'rice_basmati:90;oil:10;onion:40;curry_powder:2;water:180', .9, SRV.plate, 'Pan-Indian');
  add('biryani', 'Rice dishes', 'rice_basmati:100;curd2:40;ghee2:12;oil:12;onion:60;curry_powder:3;water:150', .9, ['1 plate (320 g)', 320], 'Hyderabadi');
  add('fried rice', 'Rice dishes', 'rice:90;egg:30;oil:12;carrot:20;beans:15;soy_sauce:8;spring_onion:10;water:200', .95, ['1 plate (300 g)', 300], 'Indo-Chinese');
  add('noodles', 'Pasta & noodles', 'noodles_dry:90;oil:12;cabbage:30;carrot:20;soy_sauce:8;garlic:4;water:130', .95, ['1 plate (300 g)', 300], 'Indo-Chinese');
  add('grilled with herbs', C, 'olive_oil:6;lemon:8;oregano:0.5;garlic:3', .72, ['1 serving (110 g)', 110], 'International');
  add('peri peri', C, 'oil:6;kashmiri_chilli:4;lemon:8;garlic:4;paprika:2', .72, ['1 serving (110 g)', 110], 'International');
  add('teriyaki', C, 'soy_sauce:20;sugar2:12;oil:5;ginger:3', .75, ['1 serving (120 g)', 120], 'Japanese');
  add('with lemon and butter', C, 'butter_salted:8;lemon:10;black_pepper:2', .75, ['1 serving (110 g)', 110], 'International');
  if (['bone', 'fish', 'boneless', 'plant', 'redm'].includes(role)) add('tikka', C, 'curd2:30;oil:5;kashmiri_chilli:3;curry_powder:2;lemon:5', .78, ['6 pieces (140 g)', 140], 'Punjabi');
  if (role === 'bone' || role === 'fish') add('tandoori', C, 'curd2:35;oil:6;kashmiri_chilli:4;curry_powder:3;lemon:5', .72, ['1 piece (150 g)', 150], 'Punjabi');
  if (role === 'mince') { add('kebab (seekh)', C, 'onion:15;oil:8;ginger:3;garlic:3;curry_powder:2', .85, ['2 kebabs (100 g)', 100], 'Mughlai'); add('kofta curry', C, 'onion:60;tomato2:70;oil:14;curry_powder:3;besan:8;water:100', .88, SRV.curry, 'North Indian'); add('keema matar', C, 'peas:60;onion:40;tomato2:50;oil:14;curry_powder:3', .8, SRV.curry, 'North Indian'); add('patties (shallow fried)', C, 'onion:20;oil:10;bread:10;black_pepper:1', .8, ['2 patties (120 g)', 120], 'International'); }
  if (role === 'fish' || role === 'shell') { add('in coconut curry', C, 'coconut_milk:80;coconut_oil:8;shallot:30;curry_leaf:2;kashmiri_chilli:4;tamarind:5;water:60', .88, SRV.curry, 'South Indian'); add('in mustard gravy', C, 'mustard:8;mustard_oil:12;green_chilli:4;turmeric:1;water:100', .88, SRV.curry, 'Bengali'); }
  if (role === 'plant') { add('bhurji (scramble)', C, 'onion:30;tomato2:40;oil:10;turmeric:1;green_chilli:2', .8, SRV.dry, 'North Indian'); }
  if (role === 'egg' || role === 'plant' || role === 'shell' || role === 'fish') { /* handled above */ }
  for (const [cn, , ca, rest] of CUISINES) add(`${cn} curry`.replace('Thai-style (coconut curry) curry', 'Thai-style coconut curry'), C, rest, .85, SRV.curry, REGION_OF[cn] || 'International', ca);
}
const REGION_OF = Object.fromEntries(CUISINES.map(([n, r]) => [n, r]));
const PROTEINS = {
  boneless: 'chicken_breast chicken_thigh_raw chicken_breast_skin turkey_breast', bone: 'chicken chicken_thigh_skin chicken_drumstick chicken_wing chicken_whole country_chicken duck_meat quail_meat',
  mince: 'chicken_keema turkey_mince mutton_keema beef_mince_lean beef_mince pork_mince',
  red: 'mutton mutton_leg mutton_shoulder mutton_ribs lamb_chop lamb_leg beef_sirloin beef_ribeye beef_tenderloin buffalo_meat pork_loin pork_shoulder pork_belly rabbit venison mutton_paya',
  fish: 'rohu catla mrigal hilsa pomfret_black pomfret_white surmai bombay_duck mackerel sardine anchovy tuna_fresh tilapia basa cod haddock trout snapper barramundi mahi_mahi herring carp singhi magur tangra pabda koi bata mullet ribbon_fish silver_belly salmon_raw',
  shell: 'prawn tiger_prawn shrimp_small crab lobster squid octopus mussel clam scallop cuttlefish',
  egg: 'egg egg_white egg_duck egg_quail',
  plant: 'paneer2 paneer_low_fat chhena tofu2 tofu_soft tofu_extra_firm tempeh soya soya_chaap soy_granules seitan tvp',
};
const PG = { egg: 100, boneless: 150, bone: 200, mince: 120, red: 160, fish: 150, shell: 150, plant: 100 };

// ---------- vegetables, leafy greens, pulses, grains, fruit ----------
const INDIAN_VEG = 'potato cauliflower cabbage brinjal bhindi peas carrot beans capsicum lauki pumpkin radish beetroot drumstick karela turai sweet_potato mushroom corn snake_gourd ash_gourd ivy_gourd cluster_bean broad_bean raw_banana raw_papaya raw_jackfruit lotus_stem banana_flower yam colocasia turnip kohlrabi pointed_gourd sponge_gourd tinda kantola baby_corn potato_baby eggplant_round eggplant_long eggplant_baby tapioca green_peas_pod red_pepper oyster_mushroom zucchini banana_stem bamboo_shoot purple_yam cowpea_pod broccoli_raw'.split(' ');
const WEST_VEG = 'broccoli_raw brussels zucchini asparagus artichoke leek fennel_bulb parsnip swede butternut acorn_squash cherry_tomato portobello shiitake oyster_mushroom snow_peas red_pepper yellow_pepper sweet_corn_cob baby_corn celery tomato2 potato sweet_potato carrot beetroot capsicum mushroom cauliflower cabbage corn peas beans brinjal onion bokchoy red_cabbage'.split(' ');
const RAWSALAD = 'cucumber2 cucumber_english tomato2 carrot beetroot radish radish_white cabbage red_cabbage capsicum red_pepper yellow_pepper onion cherry_tomato corn sprouts_bean mung_sprouts chana_sprouts raw_mango raw_papaya kohlrabi turnip zucchini broccoli_raw mushroom button peas'.split(' ');
const vegList = (ks) => ks.filter((k, i) => has(k) && ks.indexOf(k) === i);
function vegDishes(k) {
  const V = L(k), al = alias(k), nm = (s) => `${V} ${s}`, VG = 'Vegetable dishes', M = [[k, 1]];
  const a = (suffix, cat, rest, f, srv, sub, g = 200, ex = '') => mk({ name: nm(suffix), cat, sub, list: [[k, g], ...rl(rest)], f, srv, aliases: [al, ex].filter(Boolean).join(', ') });
  a('sabzi, dry (home style)', VG, 'oil:10;onion:30;tomato2:30;curry_powder:2;turmeric:1', .75, SRV.dry, 'North Indian');
  a('curry (gravy)', VG, 'oil:12;onion:50;tomato2:60;curry_powder:3;turmeric:1;water:100', .85, SRV.curry, 'North Indian', 150);
  a('masala, restaurant style', VG, 'oil:20;butter_salted:8;onion:60;tomato2:80;cream:15;cashew:8;curry_powder:3;water:60', .85, SRV.curry, 'North Indian', 150);
  a('korma', VG, 'curd2:40;onion:50;cashew:15;coconut:12;ghee2:8;curry_powder:2;water:70', .85, SRV.curry, 'Mughlai', 150);
  a('stir fry (Indo-Chinese)', VG, 'oil:8;garlic:4;soy_sauce:6;spring_onion:10;chilli_sauce:5', .8, SRV.plate, 'Indo-Chinese');
  a('poriyal (South Indian dry curry)', VG, 'coconut:15;coconut_oil:6;mustard:1;curry_leaf:1;green_chilli:2;urad:3', .8, SRV.dry, 'South Indian', 150);
  a('thoran (Kerala)', VG, 'coconut:20;coconut_oil:5;mustard:1;curry_leaf:1;turmeric:0.5;shallot:10', .8, SRV.dry, 'Kerala', 150);
  a('bhaja (Odia and Bengali fry)', VG, 'mustard_oil:12;besan:6;turmeric:1;green_chilli:2', .75, SRV.dry, 'Odia', 150);
  a('with coconut (Gujarati and Maharashtrian style)', VG, 'oil:8;coconut:15;mustard:1;cumin:1;green_chilli:2;sugar2:2', .8, SRV.dry, 'Gujarati', 150);
  a('soup (clear)', 'Soups', 'onion:20;oil:3;black_pepper:1;garlic:2;water:400', .95, SRV.soup, 'International', 120);
  a('soup (creamy)', 'Soups', 'onion:25;butter_salted:8;maida:6;milk:100;black_pepper:1;water:300', .95, SRV.soup, 'International', 120);
  a('paratha (stuffed)', 'Breads & rotis', 'atta:60;oil:8;green_chilli:2;cumin:1', .8, ['1 paratha (100 g)', 100], 'North Indian', 60);
  a('raita', 'Dairy & eggs', 'curd2:120;cumin:0.5;black_salt:0.3', .98, ['1 katori (130 g)', 130], 'North Indian', 40);
  a('cutlet (shallow fried)', 'Snacks', 'potato:60;oil:10;bread:10;curry_powder:1;coriander:3', .85, ['2 cutlets (100 g)', 100], 'Pan-Indian', 100);
  a('pakora (fritters)', 'Snacks', 'besan:40;oil:20;chilli:2;ajwain:0.5', .9, ['5 pieces (80 g)', 80], 'Pan-Indian', 80);
  a('pulao', 'Rice dishes', 'rice_basmati:80;oil:8;onion:25;curry_powder:2;water:160', .9, SRV.plate, 'Pan-Indian', 60);
  a('and paneer curry', 'Paneer, tofu & soya dishes', 'paneer2:60;oil:12;onion:50;tomato2:60;curry_powder:3;water:100', .85, SRV.curry, 'North Indian', 100);
  a('and dal', 'Dal & curries', 'toor:40;oil:8;onion:20;turmeric:1;cumin:1;water:300', .9, SRV.curry, 'North Indian', 80);
  a('sandwich (grilled)', 'Sandwiches & wraps', 'bread:60;butter_salted:6;green_chutney:8;cheese:15', .9, ['1 sandwich (150 g)', 150], 'International', 60);
  a('wrap (roti roll)', 'Sandwiches & wraps', 'atta:50;oil:6;green_chutney:10;onion:15', .85, ['1 roll (150 g)', 150], 'North Indian', 80);
  a('kofta curry', VG, 'besan:12;oil:25;onion:50;tomato2:70;curry_powder:3;cream:10;water:100', .88, SRV.curry, 'Mughlai', 120);
  a('tikki (pan fried)', 'Snacks', 'potato:70;oil:10;besan:6;chilli:2;coriander:3', .85, ['2 tikkis (100 g)', 100], 'North Indian', 80);
  if (!NOBOIL.has(k)) a('and egg stir fry', 'Egg dishes', 'egg:100;oil:10;onion:20;soy_sauce:4', .8, SRV.plate, 'Indo-Chinese', 120);
}
function saladDishes(k) {
  const V = L(k), al = alias(k), S = (suffix, rest, f, srv) => mk({ name: `${V} ${suffix}`, cat: 'Salads', sub: 'Salad', list: [[k, 150], ...rl(rest)], f, srv, aliases: al, state: 'raw' });
  S('salad with lemon and salt', 'lemon:8;onion:15', .98, ['1 bowl (150 g)', 150]);
  S('salad with olive oil dressing', 'olive_oil:8;lemon:8;black_pepper:0.5', .98, ['1 bowl (150 g)', 150]);
  S('salad with yogurt dressing', 'yogurt_plain:50;lemon:5;mint:3', .98, ['1 bowl (180 g)', 180]);
  S('and chickpea salad', 'chickpea:50;onion:20;lemon:8;olive_oil:5;coriander:3', .98, ['1 bowl (200 g)', 200]);
  S('and peanut chaat', 'peanuts2:20;onion:20;lemon:8;chaat_masala:1', .98, ['1 bowl (160 g)', 160]);
  S('and paneer salad', 'paneer_low_fat:60;lemon:8;olive_oil:4;black_pepper:0.5', .98, ['1 bowl (200 g)', 200]);
}
const ELEAFY = [];
function leafyDishes(k) {
  const V = L(k), al = alias(k), VG = 'Vegetable dishes', a = (suffix, cat, rest, f, srv, sub, g = 250) => mk({ name: `${V} ${suffix}`, cat, sub, list: [[k, g], ...rl(rest)], f, srv, aliases: al });
  a('sabzi (sautéed with garlic)', VG, 'oil:8;garlic:5;chilli:2;turmeric:0.5', .45, SRV.dry, 'North Indian');
  a('dal (with toor dal)', 'Dal & curries', 'toor:40;oil:8;garlic:4;turmeric:1;water:300', .9, SRV.curry, 'North Indian', 100);
  a('paratha (stuffed or kneaded)', 'Breads & rotis', 'atta:60;oil:8;cumin:1', .8, ['1 paratha (90 g)', 90], 'North Indian', 50);
  a('and paneer curry', 'Paneer, tofu & soya dishes', 'paneer2:80;onion:40;oil:12;garlic:4;water:80', .8, SRV.curry, 'North Indian', 200);
  a('soup', 'Soups', 'onion:20;oil:3;garlic:2;black_pepper:1;water:350', .95, SRV.soup, 'International', 100);
  a('pakora', 'Snacks', 'besan:40;oil:20;chilli:2', .9, ['5 pieces (80 g)', 80], 'Pan-Indian', 80);
  a('raita', 'Dairy & eggs', 'curd2:120;cumin:0.5', .98, ['1 katori (130 g)', 130], 'North Indian', 30);
  a('smoothie (green)', 'Fruit juices & smoothies', 'banana:80;yogurt_plain:100;water:60;honey_raw:5', 1, ['1 glass (300 ml)', 300], 'International', 40);
  a('thepla (flatbread)', 'Breads & rotis', 'atta:60;besan:10;curd2:10;oil:8;turmeric:0.5', .8, ['1 thepla (60 g)', 60], 'Gujarati', 50);
  a('and egg bhurji', 'Egg dishes', 'egg:100;onion:20;oil:8', .8, SRV.dry, 'North Indian', 100);
  a('and corn sabzi', VG, 'corn:60;oil:8;garlic:3;cream:10', .6, SRV.dry, 'North Indian', 150);
  a('saag (slow-cooked with ghee)', VG, 'ghee2:10;onion:30;ginger:6;garlic:6;makki:10', .45, SRV.curry, 'Punjabi');
}
const DAL = 'toor moong masoor chana_dal urad_split_white split_peas lentil_brown lentil_green'.split(' ');
const WHOLEPULSE = 'chickpea kala_chana rajma lobia matki kulthi vaal white_peas green_peas_dry soybean white_bean black_bean pinto lentil_black cowpea_dry urad_whole moong_whole masoor_whole fava adzuki'.split(' ');
function pulseDishes(k, split) {
  const V = L(k), al = alias(k), DC = 'Dal & curries', a = (suffix, cat, rest, f, srv, sub, g = 50) => mk({ name: `${V} ${suffix}`, cat, sub, list: [[k, g], ...rl(rest)], f, srv, aliases: al });
  if (split) {
    a('tadka (home style)', DC, 'oil:8;onion:20;tomato2:20;cumin:1;turmeric:1;garlic:3;water:300', .95, SRV.curry, 'North Indian');
    a('with ghee tadka', DC, 'ghee2:8;cumin:1;turmeric:1;hing:0.1;chilli:2;water:300', .95, SRV.curry, 'North Indian');
    a('with spinach', DC, 'spinach:100;oil:8;garlic:3;turmeric:1;water:250', .95, SRV.curry, 'North Indian');
    a('with bottle gourd', DC, 'lauki:100;oil:6;turmeric:1;cumin:1;water:250', .95, SRV.curry, 'North Indian');
    a('with tomato (South Indian style)', DC, 'tomato2:60;oil:6;mustard:1;curry_leaf:1;tamarind:4;turmeric:1;water:300', .95, SRV.curry, 'South Indian');
    a('soup', 'Soups', 'carrot:20;onion:15;oil:3;black_pepper:0.5;water:400', .95, SRV.soup, 'International');
    a('khichdi (with rice)', 'Rice dishes', 'rice:50;ghee2:8;turmeric:1;cumin:1;water:450', .95, ['1 bowl (300 g)', 300], 'Pan-Indian');
    a('and vegetable khichdi', 'Rice dishes', 'rice:40;carrot:25;peas:20;oil:8;turmeric:1;water:450', .95, ['1 bowl (300 g)', 300], 'Pan-Indian');
    a('chilla (savoury pancake)', 'Breakfast', 'onion:20;oil:6;chilli:2;cumin:0.5;water:80', .75, ['2 chillas (120 g)', 120], 'North Indian');
    a('vada (fried)', 'Snacks', 'onion:10;oil:18;chilli:2;curry_leaf:1', .85, ['3 vadas (90 g)', 90], 'South Indian');
    a('dosa (with rice)', 'Breakfast', 'rice:30;oil:6;water:80', .9, ['1 dosa (100 g)', 100], 'South Indian', 30);
    a('and rice with curd', 'Rice dishes', 'rice:60;curd2:100;turmeric:0.5;water:350', .95, ['1 plate (350 g)', 350], 'Pan-Indian');
    a('paratha (stuffed)', 'Breads & rotis', 'atta:60;oil:8;onion:10;chilli:1', .8, ['1 paratha (100 g)', 100], 'North Indian', 30);
    a('soup with vegetables (high protein)', 'High-protein meals', 'spinach:50;carrot:30;oil:3;garlic:2;water:350', .95, SRV.soup, 'International', 70);
  } else {
    a('curry (masala)', DC, 'oil:12;onion:50;tomato2:60;curry_powder:3;water:350', .95, SRV.curry, 'North Indian', 60);
    a('curry (South Indian, coconut)', DC, 'coconut:25;oil:8;onion:30;tomato2:30;curry_leaf:1;mustard:1;water:350', .95, SRV.curry, 'South Indian', 60);
    a('salad (boiled, with lemon)', 'Salads', 'onion:20;tomato2:30;lemon:8;coriander:3;chaat_masala:0.5;water:100', .98, ['1 bowl (200 g)', 200], 'Pan-Indian', 60);
    a('sundal (tempered, coconut)', 'Snacks', 'coconut:15;coconut_oil:5;mustard:1;curry_leaf:1;green_chilli:2;water:130', .95, ['1 bowl (120 g)', 120], 'South Indian', 50);
    a('chaat', 'Chaat & street food', 'onion:20;tomato2:30;lemon:8;green_chutney:8;chaat_masala:1;water:100', .98, ['1 bowl (180 g)', 180], 'Pan-Indian', 50);
    a('soup', 'Soups', 'carrot:20;onion:15;oil:3;garlic:2;black_pepper:0.5;water:400', .95, SRV.soup, 'International', 40);
    a('stew with vegetables', 'Dal & curries', 'carrot:30;potato:40;onion:20;oil:6;tomato2:30;water:300', .95, SRV.bowl, 'International', 50);
    a('tikki (patty)', 'Snacks', 'potato:60;oil:12;onion:10;chilli:2;curry_powder:1;water:60', .8, ['2 tikkis (100 g)', 100], 'Pan-Indian', 40);
    a('hummus-style dip', 'Sauces & condiments', 'tahini:20;olive_oil:10;lemon:15;garlic:3;water:60', 1, ['3 tbsp (60 g)', 60], 'Middle Eastern', 70);
    a('and rice bowl', 'Rice dishes', 'rice:60;onion:20;oil:8;curry_powder:2;water:350', .95, ['1 bowl (350 g)', 350], 'Pan-Indian', 40);
    a('sprouts salad', 'Salads', 'cucumber2:40;tomato2:40;onion:15;lemon:8;olive_oil:4;coriander:3', .98, ['1 bowl (200 g)', 200], 'Pan-Indian', 70);
    a('wrap (with veg)', 'Sandwiches & wraps', 'atta:50;onion:15;cabbage:20;green_chutney:10;oil:5;water:30', .85, ['1 wrap (180 g)', 180], 'Pan-Indian', 50);
  }
}
const GRAIN_COOK = Object.keys(COOK_GRAIN);
function grainDishes(k) {
  const V = L(k), al = alias(k), a = (suffix, cat, rest, f, srv, sub, g = 50) => mk({ name: `${V} ${suffix}`, cat, sub, list: [[k, g], ...rl(rest)], f, srv, aliases: al });
  a('porridge with milk', 'Breakfast', 'milk:200;sugar2:5;water:100', 1, ['1 bowl (300 g)', 300], 'International', 40);
  a('porridge with water and jaggery', 'Breakfast', 'jaggery2:10;water:300', 1, ['1 bowl (300 g)', 300], 'Pan-Indian', 40);
  a('upma (savoury)', 'Breakfast', 'onion:25;carrot:15;oil:8;mustard:1;curry_leaf:1;water:300', 1, ['1 bowl (250 g)', 250], 'South Indian', 50);
  a('pulao (vegetable)', 'Rice dishes', 'peas:25;carrot:25;oil:8;onion:25;cumin:1;water:200', .9, SRV.plate, 'Pan-Indian', 70);
  a('khichdi (with moong dal)', 'Rice dishes', 'moong:30;ghee2:8;turmeric:1;cumin:1;water:450', .95, ['1 bowl (300 g)', 300], 'Pan-Indian', 40);
  a('bowl with vegetables and chickpeas', 'Healthy bowls', 'chickpea:30;broccoli_raw:60;carrot:30;olive_oil:8;lemon:8;water:200', .95, ['1 bowl (350 g)', 350], 'International', 60);
  a('salad (cooked and chilled)', 'Salads', 'cucumber_english:50;tomato2:50;onion:15;olive_oil:8;lemon:8;water:150', .95, ['1 bowl (300 g)', 300], 'Mediterranean', 50);
  a('kheer (milk pudding)', 'Sweets & desserts', 'milk:400;sugar2:35;cardamom:0.5;almond2:5', .85, ['1 katori (150 g)', 150], 'Pan-Indian', 30);
  a('cutlet (patty)', 'Snacks', 'potato:60;oil:12;onion:15;chilli:2;curry_powder:1;water:100', .75, ['2 cutlets (100 g)', 100], 'Pan-Indian', 50);
  a('with egg (fried)', 'Rice dishes', 'egg:100;oil:10;onion:20;soy_sauce:6;water:200', .95, SRV.plate, 'Indo-Chinese', 60);
  a('with curd (curd bowl)', 'Rice dishes', 'curd2:120;mustard:1;curry_leaf:1;carrot:15;water:150', .95, ['1 bowl (300 g)', 300], 'South Indian', 50);
  a('stuffed capsicum', 'Vegetable dishes', 'capsicum:120;paneer2:40;onion:15;oil:6;water:80', .9, ['2 halves (200 g)', 200], 'International', 40);
}
const FLOUR = 'atta maida rava ragi bajra jowar makki buckwheat_flour rye_flour barley_flour rice_flour oat_flour multigrain_flour cornmeal besan amaranth_grain rice_flour'.split(' ');
function flourDishes(k) {
  const V = L(k), al = alias(k), a = (suffix, cat, rest, f, srv, sub, g = 60) => mk({ name: `${V} ${suffix}`, cat, sub, list: [[k, g], ...rl(rest)], f, srv, aliases: al });
  a('roti (plain, no oil)', 'Breads & rotis', 'water:40', .95, ['1 roti (45 g)', 45], 'Pan-Indian', 40);
  a('paratha (with oil)', 'Breads & rotis', 'oil:8;water:30', .9, ['1 paratha (70 g)', 70], 'North Indian', 50);
  a('pancake (with milk and egg)', 'Breakfast', 'milk:100;egg:50;oil:4;sugar2:5', .9, ['2 pancakes (150 g)', 150], 'International', 50);
  a('porridge (with milk and jaggery)', 'Breakfast', 'milk:200;jaggery2:10;water:100', 1, ['1 bowl (300 g)', 300], 'International', 30);
  a('chilla (savoury pancake)', 'Breakfast', 'onion:20;tomato2:20;oil:6;cumin:0.5;water:100', .85, ['2 chillas (130 g)', 130], 'North Indian', 50);
  a('dosa (with curd)', 'Breakfast', 'curd2:20;oil:6;water:100', .9, ['2 dosas (160 g)', 160], 'South Indian', 50);
  a('halwa (with ghee and sugar)', 'Sweets & desserts', 'ghee2:25;sugar2:30;water:150', .7, ['1 katori (100 g)', 100], 'Pan-Indian', 50);
  a('laddu (with ghee and jaggery)', 'Sweets & desserts', 'ghee2:20;jaggery2:30', .95, ['1 laddu (40 g)', 40], 'Pan-Indian', 50);
  a('cookies (home baked)', 'Bread & bakery', 'butter_salted:25;sugar_brown:25;egg:15', .85, ['2 cookies (40 g)', 40], 'International', 50);
  a('puri (deep fried)', 'Breads & rotis', 'oil:25;water:30', .9, ['2 puris (50 g)', 50], 'North Indian', 50);
  a('cake (egg-free, with curd)', 'Bread & bakery', 'curd2:50;sugar2:30;oil:20;milk:30', .85, ['1 slice (80 g)', 80], 'International', 50);
}
function fruitDishes(k) {
  const V = L(k), al = alias(k), F = 'Fruit juices & smoothies', a = (suffix, cat, rest, f, srv, g = 100, extra) => mk({ name: `${V} ${suffix}`, cat, sub: 'Fruit', list: [[k, g], ...rl(rest)], f, srv, aliases: al, state: 'prepared' });
  a('juice (fresh, with pulp, no sugar)', F, 'water:50', 1.2, SRV.glass, 150);
  a('juice with sugar', F, 'sugar2:10;water:80', 1.2, SRV.glass, 150);
  a('smoothie with yogurt', F, 'yogurt_plain:100;milk:50;honey_raw:3', 1, ['1 glass (300 ml)', 300]);
  a('milkshake (milk and sugar)', F, 'milk:200;sugar2:10', 1, ['1 glass (300 ml)', 300]);
  a('lassi', F, 'curd2:120;sugar2:8;water:50', 1, ['1 glass (270 ml)', 270], 80);
  a('protein shake (whey and milk)', 'Sports nutrition', 'milk_toned:250;whey_concentrate:30', 1, ['1 shake (400 ml)', 400]);
  a('chia pudding', 'Breakfast', 'chia:20;milk:150;honey_raw:5', 1, ['1 jar (220 g)', 220], 60);
  a('overnight oats', 'Breakfast', 'oats:40;milk:120;chia:5;honey_raw:5', 1, ['1 jar (260 g)', 260], 80);
  a('with Greek yogurt (bowl)', 'Breakfast', 'yogurt_greek_low:100;honey_raw:5', 1, ['1 bowl (210 g)', 210]);
  a('jam (home made)', 'Sauces & condiments', 'sugar2:70;lemon:3', .55, ['1 tbsp (20 g)', 20]);
  a('sorbet (frozen)', 'Sweets & desserts', 'sugar2:20;lemon:5;water:60', 1.1, ['1 scoop (70 g)', 70], 120);
  a('salad with honey and lemon', 'Salads', 'honey_raw:5;lemon:5', 1, ['1 bowl (150 g)', 150], 140);
  a('oat pancakes', 'Breakfast', 'oat_flour:40;egg:50;milk:80', .95, ['2 pancakes (150 g)', 150], 60);
  a('kulfi (home style)', 'Sweets & desserts', 'milk:300;sugar2:25;cardamom:0.3', .4, ['1 kulfi (80 g)', 80], 40);
  a('custard (milk and custard powder)', 'Sweets & desserts', 'milk:200;cornflour:10;sugar2:20', 1, ['1 bowl (150 g)', 150], 80);
  a('ice cream (cream and sugar, no cook)', 'Sweets & desserts', 'cream_whipping:100;milk:100;sugar2:25', 1, ['1 scoop (70 g)', 70], 100);
}

// ---------- hand-written dishes and their variants ----------
const classify = (name, old) => {
  const n = name.toLowerCase();
  if (old === 'Beverages' || /chai|coffee|tea\b/.test(n) && /cup/.test(old || '')) return /\b(chai|coffee|kaapi)\b/.test(n) ? 'Tea & coffee' : 'Beverages';
  if (old === 'Sports nutrition') return old; if (old === 'High-protein') return 'High-protein meals'; if (old === 'Sweets') return 'Sweets & desserts'; if (old === 'Breads') return 'Breads & rotis'; if (old === 'Breakfast') return 'Breakfast';
  if (/soup|rasam|thukpa|pho\b|ramen|miso|gazpacho|minestrone|haleem/.test(n)) return 'Soups';
  if (/salad|tabbouleh|ceviche|slaw/.test(n)) return 'Salads';
  if (/sandwich|wrap|roll\b|frankie|burrito|taco|quesadilla|shawarma|gyro|banh mi|croque|hot dog/.test(n)) return 'Sandwiches & wraps';
  if (/pizza|burger/.test(n)) return 'Pizza & burgers';
  if (/pasta|noodle|spaghetti|penne|lasagna|gnocchi|mac and|udon|chow mein|pad thai|maggi/.test(n)) return 'Pasta & noodles';
  if (/biryani|pulao|khichdi|khechudi|fried rice|rice\b|risotto|paella|bibimbap|pongal|pulihora|bhat|jollof/.test(n) && !/kheer|pudding/.test(n)) return 'Rice dishes';
  if (/pani puri|bhel|sev puri|chaat|papdi|kachori|ragda|dahi puri|vada pav|pav bhaji|pakora|samosa|tikki/.test(n)) return 'Chaat & street food';
  if (/dessert|kheer|halwa|ladoo|laddu|barfi|jamun|rasgulla|jalebi|sandesh|payasam|pitha|peda|mishti|rasmalai|pie|cake|brownie|cookie|tiramisu|baklava|waffle|pancake|crepe|scone|bebinca|shrikhand|basundi|chikki|mysore pak|kaju|double ka|shahi tukda|chhena|rasabali|khira|poli|obbattu|churma/.test(n)) return 'Sweets & desserts';
  if (/chicken|mutton|lamb|beef|pork|kebab|keema|duck|rogan|nihari|laal maas|jerk|steak|wings|ribs|salan/.test(n)) return 'Chicken & meat dishes';
  if (/fish|prawn|crab|macher|ilish|hilsa|chingri|meen|seafood|sushi|dim sum|molee|balchao|tenga|masor/.test(n)) return 'Fish & seafood dishes';
  if (/egg|omelette|shakshuka|bhurji/.test(n) && !/paneer|tofu/.test(n)) return 'Egg dishes';
  if (/paneer|tofu|soya|falafel/.test(n)) return 'Paneer, tofu & soya dishes';
  if (/dal|rajma|chole|chana|sambar|kadhi|kootu|pappu|sambhar|curry|masala|korma|stew|tagine/.test(n)) return 'Dal & curries';
  if (/roti|paratha|naan|puri|bhatura|kulcha|thepla|bhakri|rotla|luchi|injera|akki|dosa|idli|uttapam|appam|chilla|adai|poha|upma/.test(n)) return /dosa|idli|uttapam|appam|chilla|adai|poha|upma/.test(n) ? 'Breakfast' : 'Breads & rotis';
  if (/samosa|vada|bhujia|pakora|nachos|fries|momos|spring roll|cutlet|tikki|chips|popcorn|makhana/.test(n)) return 'Snacks';
  return 'Vegetable dishes';
};
const SUBSET = new Set(['North Indian', 'South Indian', 'East Indian', 'West Indian', 'Pan-Indian']);
const HAND = [];
for (const r of D) { // [name, cat, region, servingName, servingG, batchW, recipe, aliases]
  HAND.push({ name: r[0], cat: classify(r[0], r[1]), sub: REGION[r[2]] || r[2], srv: [r[3], r[4]], w: r[5], list: rl(r[6]), aliases: r[7], pop: 1 });
}
for (const r of DISH_ROWS) { // [name, region, servingName, servingG, batchW, recipe, aliases]
  HAND.push({ name: r[0], cat: classify(r[0], ''), sub: r[1], srv: [r[2], r[3]], w: r[4], list: rl(r[5]), aliases: r[6] || '', pop: 1 });
}
// Variants: the same recipe with a stated change, and the maths redone.
const FATS = new Set(['oil', 'mustard_oil', 'coconut_oil', 'olive_oil', 'ghee2', 'butter2', 'butter_salted', 'butter_unsalted', 'ghee_cow']);
const nonvegKeys = (l) => l.some(([k]) => B.get(k) && B.get(k).diet === 'nonveg');
const oilG = (l) => l.reduce((n, [k, g]) => n + (FATS.has(k) ? g : 0), 0);
function variants(h) {
  const gravy = /curry|masala|dal|sabzi|korma|kadhi|paneer|chicken|mutton|fish|prawn|egg|rajma|chole|chana|biryani|pulao|khichdi|stew/i.test(h.name) && h.w > 80;
  const fat = oilG(h.list), vs = [];
  if (gravy && fat >= 8) vs.push(['restaurant style', h.list.map(([k, g]) => (FATS.has(k) ? [k, g * 1.6] : [k, g])).concat(/curry|masala|korma|paneer|dal makhani|butter/i.test(h.name) ? [['cream', 15]] : []), h.w + 12]);
  if (fat >= 8) vs.push(['low oil', h.list.map(([k, g]) => (FATS.has(k) ? [k, g * 0.5] : [k, g])), h.w - fat * 0.2]);
  if (gravy && !nonvegKeys(h.list) && !h.list.some(([k]) => ['egg', 'paneer2', 'soya', 'tofu2'].includes(k))) vs.push(['with paneer added', h.list.concat([['paneer_low_fat', 50]]), h.w + 50], ['with soya chunks added', h.list.concat([['soya', 25], ['water', 60]]), h.w + 80]);
  if (gravy && nonvegKeys(h.list)) vs.push(['with extra protein', h.list.concat([['chicken_breast', 60]]), h.w + 45]);
  if (!nonvegKeys(h.list) && h.list.some(([k]) => k === 'onion' || k === 'garlic') && h.list.some(([k]) => k === 'potato') === false && gravy) vs.push(['Jain style (no onion or garlic)', h.list.filter(([k]) => k !== 'onion' && k !== 'garlic').concat([['tomato2', 30]]), h.w - 15]);
  for (const [label, list, w] of vs) mk({ name: `${h.name} (${label})`, cat: h.cat, sub: h.sub, list, w: Math.max(40, w), srv: h.srv, aliases: h.aliases, pop: 0 });
}
const SRVC = { cooked: ['100 g', 100] };

// ---------- fitness meal combinations (built from cooked foods) ----------
const T = (k, id) => `${k}@${id}`;
const PRO_C = [['chicken_breast', 'grilled'], ['chicken_thigh_raw', 'grilled'], ['chicken_breast', 'pan-fried'], ['turkey_breast', 'grilled'], ['salmon_raw', 'baked'], ['rohu', 'steamed'], ['basa', 'grilled'], ['tiger_prawn', 'grilled'], ['beef_sirloin', 'grilled'], ['mutton_leg', 'roasted'], ['tofu_extra_firm', null], ['paneer_low_fat', null], ['egg', 'boiled'], ['chickpea', 'boiled'], ['rajma', 'boiled'], ['moong', 'boiled'], ['tempeh', null], ['soya', null]];
const CARB_C = [['rice_basmati', 'cooked'], ['rice_brown', 'cooked'], ['quinoa', 'cooked'], ['sweet_potato', 'baked'], ['potato', 'boiled'], ['millet_foxtail', 'cooked'], ['couscous', 'cooked'], ['pasta', 'cooked, al dente']];
const VEG_C = [['broccoli_raw', 'steamed'], ['spinach', 'sautéed with garlic'], ['beans', 'stir-fried in oil'], ['carrot', 'steamed'], ['zucchini', 'grilled'], ['mushroom', 'sautéed in butter'], ['cauliflower', 'roasted with oil'], ['capsicum', 'grilled']];
const METH = { 'roasted with oil': 'roasted', 'stir-fried in oil': 'stir-fried', 'sautéed in butter': 'butter-sautéed', 'sautéed with garlic': 'garlic-sautéed', 'wilted in butter': 'butter-wilted' };
const lcw = (t) => (/^(French|Indian|Swiss)/.test(t) ? t : lc(t));
const have = (k, id) => id === null ? has(k) : has(T(k, id));
const ref = (k, id) => (id === null ? k : T(k, id));
function bowls() {
  for (const [pk, pid] of PRO_C) for (const [ck, cid] of CARB_C) for (const [vk, vid] of VEG_C) {
    if (!have(pk, pid) || !have(ck, cid) || !have(vk, vid)) continue;
    const pn = pid === null ? L(pk) : `${pid} ${lc(L(pk))}`, cn = cid.startsWith('cooked') ? lcw(L(ck)) : `${cid} ${lcw(L(ck))}`, vn = `${METH[vid] || vid} ${lcw(L(vk))}`;
    const pg = pk === 'soya' || pk === 'moong' ? 60 : 150, plant = ['chickpea', 'rajma', 'moong', 'soya', 'tofu_extra_firm', 'paneer_low_fat', 'tempeh', 'egg'].includes(pk);
    const pk2 = pid === null && pk === 'soya' ? 'soya@boiled' : ref(pk, pid);
    mk({ name: `${pn.charAt(0).toUpperCase() + pn.slice(1)} with ${cn} and ${vn}`, cat: 'High-protein meals', sub: 'Meal prep', list: [[B.has(pk2) ? pk2 : pk, pg], [ref(ck, cid), 150], [ref(vk, vid), 100]], f: 1, srv: ['1 meal box (400 g)', 400], aliases: 'meal prep, gym meal, bulking meal, macro meal', state: 'cooked' });
  }
}
const POWDERS = [['whey_concentrate', 'Whey protein'], ['whey_isolate', 'Whey isolate'], ['casein', 'Casein protein'], ['soy_protein_iso', 'Soy protein'], ['pea_protein', 'Pea protein'], ['rice_protein', 'Brown rice protein']];
const BASES = [['water', 'water', 250], ['milk_toned', 'toned milk', 250], ['milk_skim', 'skimmed milk', 250], ['milk', 'whole milk', 250], ['almond_milk_plain', 'almond milk', 250], ['soya_milk_plain', 'soy milk', 250], ['oat_milk', 'oat milk', 250], ['curd_low_fat', 'low-fat curd and water', 250]];
const ADDINS = [[null, ''], ['banana', ' and banana'], ['strawberry', ' and strawberry'], ['mango', ' and mango'], ['blueberry', ' and blueberries'], ['peanut_butter_natural', ' and peanut butter'], ['oats', ' and oats'], ['dates_medjool', ' and dates'], ['cocoa_powder', ' and cocoa'], ['coffee_instant_powder', ' and coffee'], ['almond_butter', ' and almond butter'], ['chia', ' and chia seeds'], ['apple', ' and apple'], ['papaya_ripe', ' and papaya']];
const ADD_G = { banana: 100, strawberry: 80, mango: 100, blueberry: 60, peanut_butter_natural: 20, oats: 30, dates_medjool: 30, cocoa_powder: 8, coffee_instant_powder: 3, almond_butter: 20, chia: 12, apple: 100, papaya_ripe: 100 };
function shakes() {
  for (const [pk, pn] of POWDERS) for (const [bk, bn, bg] of BASES) for (const [ak, an] of ADDINS) {
    if (!has(pk) || !has(bk)) continue;
    const list = [[pk, 30], [bk === 'curd_low_fat' ? 'curd_low_fat' : bk, bk === 'curd_low_fat' ? 125 : bg]]; if (bk === 'curd_low_fat') list.push(['water', 125]); if (ak) list.push([ak, ADD_G[ak]]);
    mk({ name: `${pn} shake with ${bn}${an}`, cat: 'Sports nutrition', sub: 'Protein shakes', list, f: 1, srv: ['1 shake (400 ml)', 400], aliases: 'protein shake, post workout, gym shake', state: 'prepared' });
  }
}
const FSM = 'banana apple mango orange pineapple_fresh papaya_ripe strawberry blueberry kiwi guava_fruit pomegranate watermelon pear peach chikoo grapes_green avocado raspberry cherry litchi musk_melon cantaloupe dragon_fruit blackberry apricot plum'.split(' ');
const FSMALL = FSM.map((k) => (has(k) ? k : k === 'pineapple_fresh' ? 'pineapple' : k === 'musk_melon' ? 'muskmelon' : k === 'chikoo' ? 'chikoo' : k === 'litchi' ? 'lychee' : k)).filter((k) => has(k));
function smoothiePairs() {
  for (let i = 0; i < FSMALL.length; i++) for (let j = i + 1; j < FSMALL.length; j++) {
    const a = FSMALL[i], b = FSMALL[j];
    for (const [bn, bl, bg] of [['milk', 'with milk', 'milk_toned'], ['curd', 'with curd', 'yogurt_plain'], ['water', 'with water (no dairy)', 'water']]) {
      mk({ name: `${L(a)} and ${lc(L(b))} smoothie ${bl}`, cat: 'Fruit juices & smoothies', sub: 'Smoothies', list: [[a, 90], [b, 90], [bg, bn === 'water' ? 100 : 150], ...(bn === 'water' ? [] : [['honey_raw', 3]])], f: 1, srv: ['1 glass (300 ml)', 300], aliases: alias(a, b), state: 'prepared' });
    }
  }
}
const TEAS = [['Tea', 'tea_black', 100], ['Green tea', 'tea_green', 200], ['Black coffee', 'coffee_black', 200], ['Filter coffee', 'coffee_black', 80], ['Masala chai', 'tea_black', 90], ['Latte', 'espresso', 40], ['Cappuccino', 'espresso', 40]];
const MILKS = [['', null], ['with whole milk', 'milk'], ['with toned milk', 'milk_toned'], ['with double toned milk', 'milk_double_toned'], ['with skimmed milk', 'milk_skim'], ['with buffalo milk', 'milk_buffalo'], ['with almond milk', 'almond_milk_plain'], ['with oat milk', 'oat_milk'], ['with soy milk', 'soya_milk_plain'], ['with coconut milk beverage', 'coconut_milk_bev']];
const SWEET = [['no sugar', null, 0], ['1 tsp sugar', 'sugar_white', 4], ['2 tsp sugar', 'sugar_white', 8], ['1 tsp honey', 'honey_raw', 7], ['1 tsp jaggery', 'jaggery2', 5], ['1 tsp brown sugar', 'sugar_brown', 4]];
function hotDrinks() {
  for (const [dn, dk, dg] of TEAS) for (const [mn, mk2] of MILKS) for (const [sn, sk, sg] of SWEET) {
    if (!has(dk) || (mk2 && !has(mk2))) continue; if (!mk2 && /Latte|Cappuccino|Filter|Masala/.test(dn)) continue; if (mk2 && /Green|Black coffee/.test(dn) && !/almond|soy|oat/.test(mn)) continue;
    const mg = /Latte/.test(dn) ? 180 : /Cappuccino/.test(dn) ? 120 : 60, list = [[dk, dg]]; if (mk2) list.push([mk2, mg]); if (sk) list.push([sk, sg]); if (/Masala/.test(dn)) list.push(['ginger', 3], ['cardamom', 0.3]);
    mk({ name: `${dn} ${mn} ${sn}`.replace(/\s+/g, ' ').trim(), cat: 'Tea & coffee', sub: 'Hot drinks', list, f: 1, srv: ['1 cup (200 ml)', 200], aliases: 'chai, coffee, cuppa', state: 'prepared' });
  }
}
const SW_FORMS = [['halwa', 'Sweets & desserts', (k) => [[k, 150], ['ghee2', 25], ['sugar2', 40], ['milk', 100]], .45, ['1 katori (100 g)', 100]], ['kheer', 'Sweets & desserts', (k) => [[k, 40], ['milk', 400], ['sugar2', 35]], .85, ['1 katori (150 g)', 150]], ['laddu', 'Sweets & desserts', (k) => [[k, 60], ['ghee2', 20], ['jaggery2', 30]], .95, ['1 laddu (40 g)', 40]], ['barfi', 'Sweets & desserts', (k) => [[k, 80], ['milk_powder_whole', 30], ['ghee2', 12], ['sugar2', 30]], .9, ['1 piece (40 g)', 40]],
  ['pudding', 'Sweets & desserts', (k) => [[k, 60], ['milk', 250], ['cornflour', 10], ['sugar2', 20]], 1, ['1 bowl (150 g)', 150]], ['milkshake', 'Fruit juices & smoothies', (k) => [[k, 40], ['milk', 250], ['sugar2', 10]], 1, ['1 glass (300 ml)', 300]], ['energy balls (no sugar)', 'Snacks', (k) => [[k, 50], ['dates_medjool', 40], ['oats', 15]], .95, ['2 balls (40 g)', 40]], ['pancakes', 'Breakfast', (k) => [[k, 50], ['egg', 50], ['milk', 100], ['oat_flour', 30]], .95, ['2 pancakes (150 g)', 150]], ['cookies (baked)', 'Bread & bakery', (k) => [[k, 40], ['maida', 40], ['butter_salted', 25], ['sugar_brown', 25]], .85, ['2 cookies (40 g)', 40]], ['smoothie bowl', 'Breakfast', (k) => [[k, 60], ['yogurt_plain', 120], ['banana', 60], ['granola', 20]], 1, ['1 bowl (260 g)', 260]]];
const SW_ING = 'carrot beetroot pumpkin sweet_potato lauki banana apple mango papaya_ripe pineapple coconut_desiccated almond2 cashew pistachio walnut peanuts2 oats ragi besan moong rava sabudana makhana_roasted dates_medjool chocolate_dark cocoa_powder coffee_instant_powder rice vermicelli poha dalia millet_foxtail quinoa amaranth_grain buckwheat_flour soya raisins figs_dried'.split(' ');
function dessertCombos() { for (const k of SW_ING) { if (!has(k)) continue; for (const [fn, cat, fl, f, srv] of SW_FORMS) mk({ name: `${L(k)} ${fn}`, cat, sub: 'Home recipe', list: fl(k), f, srv, aliases: alias(k), state: 'prepared' }); } }
const FILL = [['paneer', [['paneer2', 80]]], ['low-fat paneer', [['paneer_low_fat', 80]]], ['egg', [['egg', 100]]], ['egg white', [['egg_white', 120]]], ['chicken breast', [['chicken_breast', 100]]], ['chicken tikka', [['chicken_breast', 100], ['curd2', 15]]], ['tuna', [['tuna', 80], ['mayonnaise', 10]]], ['mixed vegetable', [['carrot', 30], ['cabbage', 30], ['capsicum', 20]]], ['hummus and cucumber', [['hummus', 40], ['cucumber_english', 40]]], ['cheese', [['cheddar', 30]]], ['avocado', [['avocado', 60]]], ['mushroom', [['mushroom', 80], ['oil', 4]]], ['sweet corn', [['corn', 60], ['butter_salted', 4]]], ['sprouts', [['mung_sprouts', 60], ['onion', 10]]], ['tofu', [['tofu_extra_firm', 80]]], ['peanut butter and banana', [['peanut_butter_natural', 20], ['banana', 60]]], ['potato masala', [['potato', 80], ['oil', 6], ['onion', 15]]], ['soya keema', [['soya', 25], ['onion', 20], ['oil', 6], ['water', 60]]], ['prawn', [['tiger_prawn', 90], ['oil', 5]]], ['fish', [['basa', 100], ['oil', 6]]], ['mutton keema', [['mutton_keema', 90], ['oil', 8]]], ['turkey', [['turkey_breast', 90]]], ['cottage cheese and spinach', [['cottage_cheese', 70], ['spinach', 30]]], ['chickpea salad', [['chickpea', 60], ['onion', 15], ['lemon', 5]]], ['grilled vegetable', [['zucchini', 40], ['red_pepper', 30], ['brinjal', 40], ['olive_oil', 4]]]];
const FORMATS = [['sandwich (toasted)', 'Sandwiches & wraps', [['bread_brown', 70], ['butter_salted', 5]], ['1 sandwich (170 g)', 170]], ['open toast', 'Sandwiches & wraps', [['bread_whole_wheat', 60], ['butter_salted', 3]], ['1 toast (130 g)', 130]], ['wrap (tortilla)', 'Sandwiches & wraps', [['tortilla_wheat', 60], ['green_chutney', 10]], ['1 wrap (200 g)', 200]], ['roti roll (kathi)', 'Sandwiches & wraps', [['atta', 50], ['oil', 6], ['onion', 15], ['green_chutney', 10]], ['1 roll (200 g)', 200]], ['burger', 'Pizza & burgers', [['burger_bun', 70], ['iceberg', 15], ['tomato2', 20], ['mayonnaise', 8]], ['1 burger (220 g)', 220]], ['pita pocket', 'Sandwiches & wraps', [['pita', 70], ['yogurt_plain', 30], ['cucumber_english', 20]], ['1 pita (200 g)', 200]], ['quesadilla', 'Sandwiches & wraps', [['tortilla_wheat', 60], ['mozzarella', 30], ['oil', 4]], ['1 quesadilla (170 g)', 170]], ['bagel', 'Sandwiches & wraps', [['bagel', 90], ['cream_cheese', 20]], ['1 bagel (200 g)', 200]], ['pizza (thin crust, 2 slices)', 'Pizza & burgers', [['pizza_base', 80], ['tomato_puree', 30], ['mozzarella', 40]], ['2 slices (200 g)', 200]], ['rice bowl', 'Healthy bowls', [['rice_basmati', 80], ['water', 160], ['carrot', 30], ['olive_oil', 5]], ['1 bowl (350 g)', 350]]];
function fillings() { for (const [fn, fl] of FILL) for (const [fm, cat, base, srv] of FORMATS) mk({ name: `${fn.charAt(0).toUpperCase() + fn.slice(1)} ${fm}`, cat, sub: 'Fillings', list: [...base, ...fl], f: .9, srv, aliases: 'sandwich, wrap, roll, snack', state: 'cooked' }); }
const PASTAS = ['pasta', 'spaghetti', 'macaroni', 'penne', 'fusilli', 'pasta_whole', 'noodles_dry', 'noodles_rice'];
const SAUCES = [['arrabbiata sauce', [['tomato_puree', 100], ['olive_oil', 10], ['garlic', 4], ['chilli', 5]]], ['alfredo (cream) sauce', [['cream_whipping', 60], ['parmesan', 20], ['butter_salted', 10]]], ['pesto', [['pesto', 40], ['parmesan', 10]]], ['garlic and olive oil (aglio e olio)', [['olive_oil', 15], ['garlic', 6], ['chilli', 3]]], ['white sauce (béchamel)', [['milk', 100], ['butter_salted', 12], ['maida', 10], ['cheese', 20]]], ['red sauce (tomato basil)', [['tomato_puree', 100], ['olive_oil', 10], ['basil', 4], ['onion', 25]]], ['masala (desi style)', [['tomato2', 80], ['oil', 10], ['onion', 40], ['curry_powder', 3]]], ['Schezwan sauce', [['schezwan_sauce', 30], ['oil', 8], ['cabbage', 30], ['carrot', 20]]]];
const ADDP = [['', []], [' with chicken', [['chicken_breast', 80]]], [' with mushrooms', [['mushroom', 80]]], [' with paneer', [['paneer2', 60]]], [' with prawns', [['tiger_prawn', 80]]], [' with tuna', [['tuna', 70]]], [' with egg', [['egg', 50]]], [' with vegetables', [['broccoli_raw', 50], ['carrot', 30], ['capsicum', 30]]]];
function pastas() { for (const k of PASTAS) for (const [sn, sl] of SAUCES) for (const [an, al] of ADDP) { if (!has(k)) continue; const noodle = /noodle/.test(B.get(k).name.toLowerCase()); mk({ name: `${L(k) === 'Pasta' ? 'Pasta' : L(k)} in ${sn}${an}`.replace(/\(dry\)|\(raw\)/g, ''), cat: 'Pasta & noodles', sub: noodle ? 'Noodles' : 'Pasta', list: [[k, 90], ...sl, ...al, ['water', 130]], f: .95, srv: ['1 plate (320 g)', 320], aliases: 'pasta, noodles', state: 'cooked' }); } }
const OMEL = [['egg', 100, '2-egg'], ['egg', 150, '3-egg'], ['egg_white', 150, 'egg white']];
const OMADD = [['spinach', 40], ['mushroom', 50], ['onion', 30], ['tomato2', 40], ['capsicum', 40], ['cheddar', 20], ['mozzarella', 25], ['paneer2', 40], ['corn', 40], ['methi', 25], ['coriander', 15], ['carrot', 30], ['broccoli_raw', 40], ['chicken_keema', 40], ['ham', 30], ['sausage_chicken', 40], ['tomato2', 30], ['feta', 20], ['zucchini', 40], ['spring_onion', 25]];
function omelettes() { for (const [ek, eg, en] of OMEL) for (const [ak, ag] of OMADD) { const name = `${en.charAt(0).toUpperCase() + en.slice(1)} omelette with ${lc(L(ak))}`; mk({ name, cat: 'Egg dishes', sub: 'Omelette', list: [[ek, eg], [ak, ag], ['oil', 5]], f: .9, srv: ['1 omelette (150 g)', 150], aliases: 'omlet, anda, egg', state: 'cooked' }); } }


// ---------- more combinations ----------
const PAIR_P = 'chicken_breast chicken_thigh_raw chicken mutton beef_sirloin rohu basa surmai tilapia tiger_prawn salmon_raw egg paneer2 tofu_extra_firm soya soya_chaap'.split(' ');
const PAIR_V = 'spinach mushroom capsicum cauliflower broccoli_raw cabbage peas carrot beans potato brinjal bhindi lauki pumpkin corn zucchini methi sweet_potato beetroot baby_corn drumstick raw_banana tomato2 onion radish turnip snake_gourd bitter_gourd karela turai red_pepper yellow_pepper lotus_stem kohlrabi'.split(' ');
function pairDishes() {
  for (const pk of PAIR_P) for (const vk of PAIR_V) {
    if (!has(pk) || !has(vk)) continue; const P = L(pk), V = L(vk), C = B.get(pk).kind === 'fish' || B.get(pk).kind === 'shellfish' ? 'Fish & seafood dishes' : /paneer|tofu|soya/.test(pk) ? 'Paneer, tofu & soya dishes' : pk === 'egg' ? 'Egg dishes' : 'Chicken & meat dishes', pg = pk === 'egg' ? 100 : pk === 'soya' ? 40 : pk === 'tiger_prawn' ? 120 : 130, al = alias(pk, vk);
    mk({ name: `${P} and ${lc(V)} curry`, cat: C, sub: 'Home recipe', list: [[pk, pg], [vk, 100], ['onion', 40], ['tomato2', 50], ['oil', 12], ['curry_powder', 3], ['turmeric', 1], ['water', 120]], f: .85, srv: SRV.curry, aliases: al });
    mk({ name: `${P} and ${lc(V)} stir fry`, cat: C, sub: 'Home recipe', list: [[pk, pg], [vk, 100], ['oil', 9], ['garlic', 4], ['soy_sauce', 8]], f: .78, srv: SRV.plate, aliases: al });
    mk({ name: `${P} and ${lc(V)} dry masala`, cat: C, sub: 'Home recipe', list: [[pk, pg], [vk, 100], ['oil', 10], ['onion', 30], ['curry_powder', 3]], f: .72, srv: SRV.dry, aliases: al });
  }
}
function vegCuisines() {
  const skip = /Hyderabadi|Bengali-style|Mughlai/;
  for (const k of vegList(INDIAN_VEG.concat(WEST_VEG)).filter((x) => B.get(x).kind === 'veg' && !AROMA.has(x))) for (const [cn, rg, ca, rest] of CUISINES) {
    if (skip.test(cn)) continue; mk({ name: `${L(k)} ${cn} curry`.replace('Thai-style (coconut curry) curry', 'Thai-style coconut curry'), cat: 'Vegetable dishes', sub: rg, list: [[k, 150], ...rl(rest)], f: .88, srv: SRV.curry, aliases: [alias(k), ca].filter(Boolean).join(', ') });
  }
}
const SOUPV = 'carrot tomato2 pumpkin spinach mushroom broccoli_raw cauliflower corn peas beetroot sweet_potato cabbage zucchini lauki onion capsicum'.split(' ');
function soupPairs() { for (let i = 0; i < SOUPV.length; i++) for (let j = i + 1; j < SOUPV.length; j++) { const a = SOUPV[i], b = SOUPV[j]; if (!has(a) || !has(b)) continue; mk({ name: `${L(a)} and ${lc(L(b))} soup`, cat: 'Soups', sub: 'Soup', list: [[a, 80], [b, 60], ['onion', 20], ['oil', 3], ['black_pepper', 0.5], ['water', 400]], f: .95, srv: SRV.soup, aliases: alias(a, b) }); mk({ name: `Cream of ${lc(L(a))} and ${lc(L(b))} soup`, cat: 'Soups', sub: 'Soup', list: [[a, 80], [b, 60], ['onion', 20], ['butter_salted', 8], ['milk', 100], ['water', 300]], f: .95, srv: SRV.soup, aliases: alias(a, b) }); } }
function bowlVariants() {
  // fitness portions of the meal-prep boxes: cutting (half carbs), bulking (double carbs) and double protein
  const base = SPECS.filter((s) => s.sub === 'Meal prep' && !/\(/.test(s.name));
  for (const s of base) for (const [lab, mult] of [['cutting portion, half the carbs', [1, .5, 1.2]], ['bulking portion, double carbs', [1, 2, 1]], ['double protein', [1.8, 1, 1]]]) {
    mk({ name: `${s.name} (${lab})`, cat: s.cat, sub: 'Meal prep', list: s.list.map(([k, g], i) => [k, Math.round(g * mult[i])]), f: 1, srv: [`1 meal box (${Math.round(s.list.reduce((n, [, g], i) => n + g * mult[i], 0))} g)`, Math.round(s.list.reduce((n, [, g], i) => n + g * mult[i], 0))], aliases: s.aliases, state: 'cooked', noVar: true });
  }
}
const SALAD_P = [['chicken_breast', 'grilled'], ['chicken_thigh_raw', 'grilled'], ['salmon_raw', 'baked'], ['tiger_prawn', 'grilled'], ['egg', 'boiled (hard)'], ['tofu_extra_firm', null], ['paneer_low_fat', null], ['chickpea', 'boiled'], ['rajma', 'boiled'], ['moong', 'boiled'], ['basa', 'grilled'], ['turkey_breast', 'grilled']];
const SALAD_BASE = [['iceberg', 'iceberg lettuce'], ['romaine', 'romaine'], ['rocket', 'rocket'], ['kale', 'kale'], ['spinach', 'spinach'], ['cabbage', 'cabbage'], ['bokchoy', 'bok choy'], ['cucumber_english', 'cucumber']];
const DRESS = [['olive oil and lemon', [['olive_oil', 10], ['lemon', 10]]], ['yogurt and mint', [['yogurt_greek_low', 50], ['mint', 3]]], ['peanut and soy', [['peanut_butter_natural', 10], ['soy_sauce', 8], ['lemon', 5]]], ['tahini and lemon', [['tahini', 12], ['lemon', 10]]]];
function proteinSalads() { for (const [pk, pid] of SALAD_P) for (const [bk, bn] of SALAD_BASE) for (const [dn, dl] of DRESS) { if (!have(pk, pid)) continue; const pn = pid === null ? L(pk) : `${pid.replace(/ \(hard\)/, '')} ${lc(L(pk))}`; mk({ name: `${pn.charAt(0).toUpperCase() + pn.slice(1)} salad on ${bn} with ${dn} dressing`, cat: 'Salads', sub: 'Protein salad', list: [[ref(pk, pid), 130], [bk, 80], ['tomato2', 50], ['onion', 15], ...dl], f: 1, srv: SRV.bowl, aliases: 'salad, high protein, cutting', state: 'prepared' }); } }
const ROTI_ADD = [['methi', 'methi (fenugreek leaves)', 30], ['spinach', 'palak (spinach)', 40], ['onion', 'onion', 30], ['cabbage', 'cabbage', 40], ['carrot', 'carrot', 40], ['radish', 'mooli (radish)', 50], ['paneer2', 'paneer', 40], ['lauki', 'lauki (bottle gourd)', 50], ['cauliflower', 'gobi (cauliflower)', 50], ['potato', 'aloo (potato)', 60], ['coriander', 'coriander', 15], ['sattu', 'sattu', 30], ['peas', 'matar (peas)', 40], ['beetroot', 'beetroot', 40], ['pumpkin', 'pumpkin', 50]];
const ROTI_F = 'atta ragi bajra jowar makki multigrain_flour oat_flour buckwheat_flour rice_flour barley_flour rye_flour besan'.split(' ');
function rotiAdds() { for (const fk of ROTI_F) for (const [ak, an, ag] of ROTI_ADD) { if (!has(fk) || !has(ak)) continue; mk({ name: `${L(fk)} ${an.split(' ')[0]} roti (with ${an})`.replace(/\s+/g, ' '), cat: 'Breads & rotis', sub: 'Stuffed and mixed rotis', list: [[fk, 50], [ak, ag], ['oil', 5], ['water', 30]], f: .85, srv: ['1 roti (70 g)', 70], aliases: alias(fk, ak) }); } }
const DAIRY_TOP = [['granola', 'granola', 25], ['honey_raw', 'honey', 8], ['strawberry', 'strawberries', 60], ['banana', 'banana', 60], ['mango', 'mango', 70], ['blueberry', 'blueberries', 50], ['almond2', 'almonds', 15], ['walnut', 'walnuts', 15], ['chia', 'chia seeds', 10], ['apple', 'apple', 60], ['pomegranate', 'pomegranate', 50], ['dates_medjool', 'dates', 20], ['flax_ground', 'ground flax', 8], ['oats', 'oats', 25], ['raisins', 'raisins', 15], ['pistachio', 'pistachios', 15], ['papaya_ripe', 'papaya', 70], ['kiwi', 'kiwi', 60]];
const YOG = ['yogurt_plain', 'yogurt_greek_full', 'yogurt_greek_low', 'yogurt_greek_nonfat', 'skyr', 'curd2', 'curd_low_fat', 'curd_hung', 'kefir'];
function yogurtBowls() { for (const y of YOG) for (const [tk, tn, tg] of DAIRY_TOP) { if (!has(y) || !has(tk)) continue; mk({ name: `${L(y).replace(/ \(.*\)/, '')} with ${tn}`.replace('Curd (dahi)', 'Curd'), cat: 'Breakfast', sub: 'Yogurt bowls', list: [[y, 150], [tk, tg]], f: 1, srv: ['1 bowl (200 g)', 200], aliases: 'dahi, yoghurt bowl', state: 'prepared' }); for (const [t2, n2, g2] of DAIRY_TOP.slice(0, 6)) if (t2 !== tk && DAIRY_TOP.findIndex((x) => x[0] === tk) < DAIRY_TOP.findIndex((x) => x[0] === t2)) mk({ name: `${L(y).replace(/ \(.*\)/, '')} with ${tn} and ${n2}`.replace('Curd (dahi)', 'Curd'), cat: 'Breakfast', sub: 'Yogurt bowls', list: [[y, 150], [tk, tg], [t2, g2]], f: 1, srv: ['1 bowl (230 g)', 230], aliases: 'dahi, yoghurt bowl', state: 'prepared' }); } }
function fruitExtra() { for (const [k, b] of B) { if (b.kind !== 'fruit' || /olives|dates|raisins|figs_dried|apricots_dried|prunes|cranberries_dried|mango_dried|banana_dried|amla_dried|avocado|coconut/.test(k)) continue; const V = L(k), al = alias(k), a = (suffix, cat, list, f, srv, st = 'prepared') => mk({ name: `${V} ${suffix}`, cat, sub: 'Fruit', list, f, srv, aliases: al, state: st });
  a('chaat (with chaat masala and lemon)', 'Chaat & street food', [[k, 150], ['lemon', 5], ['chaat_masala', 1]], 1, ['1 bowl (150 g)', 150]); a('stewed with cinnamon and jaggery', 'Sweets & desserts', [[k, 150], ['jaggery2', 10], ['cinnamon', 0.5], ['water', 30]], .8, ['1 bowl (150 g)', 150], 'cooked'); a('baked with honey', 'Sweets & desserts', [[k, 150], ['honey_raw', 8], ['cinnamon', 0.3]], .85, ['1 serving (130 g)', 130], 'cooked');
  a('and oats breakfast bowl', 'Breakfast', [[k, 80], ['oats', 40], ['milk', 150], ['honey_raw', 5]], 1.4, ['1 bowl (300 g)', 300]); a('and peanut butter toast', 'Breakfast', [[k, 60], ['bread_whole_wheat', 60], ['peanut_butter_natural', 15]], 1, ['1 toast (130 g)', 130]); a('and cottage cheese bowl', 'High-protein meals', [[k, 100], ['cottage_cheese', 150]], 1, ['1 bowl (250 g)', 250]); a('and chia pudding (protein)', 'High-protein meals', [[k, 80], ['chia', 20], ['milk_toned', 150], ['whey_concentrate', 15]], 1, ['1 jar (260 g)', 260]); } }
function lowFatVariants() {
  for (const s of SPECS.slice()) { if (s.noVar || /\(/.test(s.name) || !/curry|masala|korma|kadai|butter|fry|bhurji|sabzi|kebab/i.test(s.name)) continue; const fat = oilG(s.list); if (fat < 10) continue;
    mk({ name: `${s.name} (low oil)`, cat: s.cat, sub: s.sub, list: s.list.map(([k, g]) => (FATS.has(k) ? [k, g * 0.5] : [k, g])), w: (s.w ?? (s.f ?? 1) * s.list.reduce((n, [, g]) => n + g, 0)) - fat * 0.2, srv: s.srv, aliases: s.aliases, noVar: true }); }
}

// ---------- build ----------
let built = null, PRECAP = 0;
export function buildCatalog() {
  if (built) return built;
  // base ingredients themselves
  for (const [k, b] of B) {
    if (b.kind === 'cooked' || b.kind === 'hidden') continue;
    const state = /^(Sauces|Bread|Snacks|Beverages|Sports|Oils|Sugars|Spices)/.test(b.cat) ? 'as sold' : /Dairy|Nuts|Soy/.test(b.cat) ? 'as sold' : /Pulses|Grains/.test(b.cat) && !/sprouts/.test(k) ? 'dry' : 'raw';
    const cat = b.cat === 'Dairy & eggs' && /^egg/.test(k) ? 'Dairy & eggs' : b.cat;
    mk({ name: b.name.replace(/, per 100 g$/, '').replace(/ \(per 100 g\)$/, ''), cat: cat === 'Vegetables' && b.kind === 'leafy' ? 'Leafy greens' : cat === 'Grains' ? 'Grains & cereals' : cat === 'Pulses' ? 'Pulses & legumes' : cat === 'Fruit' ? 'Fruits' : cat === 'Dairy' ? 'Dairy & eggs' : cat === 'Protein' ? 'Soy & plant protein' : cat === 'Nuts and fats' ? 'Nuts & seeds' : cat === 'Other' ? 'Sugars & sweeteners' : cat === 'Spices' ? 'Spices & herbs' : cat, sub: null, list: [[k, 100]], w: 100, srv: ['100 g', 100], aliases: b.aliases, state, desc: 'Typical reference value per 100 g (IFCT 2017 / USDA FoodData Central, rounded). Estimate, not lab-measured.', pop: b.orig ? 1 : 0 });
  }
  // cooked foods first (recipes below use them)
  for (const [k, b] of [...B]) {
    if (b.kind === 'cooked' || b.kind === 'hidden') continue;
    const kind = b.kind;
    if (kind === 'veg') { if (NOBOIL.has(k)) continue; const nm = AROMA.has(k) ? veg.filter((m) => /stir-fried|roasted|sautéed/.test(m[0])) : ROOT.has(k) ? root : veg; cookAll(k, nm, 'Cooked vegetables', ['1 katori (100 g)', 100]); if (DEEPFRY_VEG.has(k)) cookOne(k, ['deep-fried', .62, 16], 'veg', 'Cooked vegetables', ['1 katori (80 g)', 80]); }
    else if (kind === 'leafy') { if (!NOBOIL.has(k) && !/mint|basil|curry_leaf|dill|parsley|watercress|rocket|lemongrass|romaine|iceberg/.test(k)) cookAll(k, leafy, 'Cooked vegetables', ['1 katori (100 g)', 100]); }
    else if (kind === 'poultry') cookAll(k, /liver|gizzard/.test(k) ? offal : poultry, 'Cooked meat & fish', ['100 g', 100]);
    else if (kind === 'redmeat') { if (!NOCOOK_MEAT.has(k)) cookAll(k, /liver|brain/.test(k) ? offal : redmeat, 'Cooked meat & fish', ['100 g', 100]); }
    else if (kind === 'fish') { if (!NOCOOK_MEAT.has(k)) cookAll(k, fish, 'Cooked meat & fish', ['100 g', 100]); }
    else if (kind === 'shellfish') { if (!NOCOOK_MEAT.has(k)) cookAll(k, shell, 'Cooked meat & fish', ['100 g', 100]); }
    else if (kind === 'pulse' || WHOLEPULSE.includes(k) || DAL.includes(k)) { if (!/sprouts|sattu|flour|granules|soya$/.test(k) && k !== 'soya') cookAll(k, pulse(PULSE_Y[k] || 2.9), 'Cooked grains & pulses', ['1 katori (150 g)', 150]); }
    else if (kind === 'grain' && COOK_GRAIN[k]) cookAll(k, grain(COOK_GRAIN[k]), 'Cooked grains & pulses', ['1 katori (150 g)', 150]);
    else if ((kind === 'pasta' || kind === 'grain') && COOK_PASTA[k]) cookAll(k, [['cooked, al dente', COOK_PASTA[k], 0], ['cooked, soft', COOK_PASTA[k] + .2, 0]], 'Pasta & noodles', ['1 cup (140 g)', 140]);
  }
  cookOne('oats', ['cooked in water (porridge)', 5, 0], 'grain', 'Cooked grains & pulses', ['1 bowl (250 g)', 250]); cookOne('rice', ['cooked', 2.9, 0], 'grain', 'Cooked grains & pulses', ['1 katori (150 g)', 150]);
  // eggs
  for (const [id, y, oil, label] of [['boiled (hard)', 1, 0], ['boiled (soft)', 1, 0], ['poached', 1, 0], ['fried in oil', .95, 5], ['scrambled with butter', .95, 0, ['butter_unsalted', 5]], ['baked', 1, 0]]) { const ex = label && Array.isArray(label) ? [label] : []; cookOne('egg', [id, y, oil, ex], 'egg', 'Egg dishes', ['1 egg (50 g)', 50]); }
  // protein dishes
  for (const [role, ks] of Object.entries(PROTEINS)) for (const k of ks.split(' ')) if (has(k)) proteinDishes(k, PG[role === 'red' ? 'red' : role], role === 'red' ? 'redm' : role === 'plant' ? 'plant' : role);
  for (const k of vegList(INDIAN_VEG.concat(WEST_VEG)).filter((x) => B.get(x).kind === 'veg' && !AROMA.has(x))) vegDishes(k);
  for (const k of vegList(RAWSALAD)) saladDishes(k);
  for (const [k, b] of B) if (b.kind === 'leafy' && !/mint|basil|curry_leaf|dill|parsley|watercress|lemongrass/.test(k)) leafyDishes(k);
  for (const k of DAL) if (has(k)) pulseDishes(k, true);
  for (const k of WHOLEPULSE) if (has(k)) pulseDishes(k, false);
  for (const k of GRAIN_COOK) if (has(k) && k !== 'wheat_whole') grainDishes(k);
  for (const k of FLOUR) if (has(k)) flourDishes(k);
  for (const [k, b] of B) if (b.kind === 'fruit' && !/olives|dates|raisins|figs_dried|apricots_dried|prunes|cranberries_dried|mango_dried|banana_dried|amla_dried|avocado/.test(k)) fruitDishes(k);
  for (const h of HAND) mk({ ...h });
  for (const h of HAND) variants(h);
  bowls(); bowlVariants(); shakes(); smoothiePairs(); hotDrinks(); dessertCombos(); fillings(); pastas(); omelettes();
  pairDishes(); vegCuisines(); soupPairs(); proteinSalads(); rotiAdds(); yogurtBowls(); fruitExtra(); lowFatVariants();
  PRECAP = out.length; built = out.slice(0, MAX_FOODS);
  return built;
}
export const catalogPrecap = () => { buildCatalog(); return PRECAP; };
export const catalogDrops = () => DROPS;
export const catalogStats = () => ({ total: buildCatalog().length, dropped, categories: Object.entries(buildCatalog().reduce((m, f) => { m[f.category] = (m[f.category] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]) });
