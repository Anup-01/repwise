/* Repwise plan engine. Pure logic with no page code, so it runs in the browser and in the tests.
   Turns a category (Hypertrophy, Strength, Calisthenics, ...), a training split, days per week, level and equipment
   into a weekly plan built from the exercise library.

   Plan shape: { split, level, style, equipment: [...], days: [{ d: 0-6 (Mon-Sun), name, items: [{ n, s, r, t }] }] }
   n = exercise name, s = sets, r = reps, t = rest. Days that are not listed are rest days. */
(function (g) {
  'use strict';
  const WK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
  const EQUIP = [['none', 'Bodyweight'], ['band', 'Bands'], ['dumbbell', 'Dumbbells'], ['kettlebell', 'Kettlebell'], ['barbell', 'Barbell'], ['cable', 'Cables'], ['machine', 'Machines']];
  const EQ_LABEL = Object.fromEntries(EQUIP);
  const PRESETS = [['Bodyweight', ['none']], ['Home', ['none', 'band', 'dumbbell', 'kettlebell']], ['Full gym', EQUIP.map((e) => e[0])]];
  const SCHEDULE = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5] };

  // Day templates: [muscle, how many exercises, optional name pattern to prefer].
  const D = (name, ...slots) => ({ name, slots });
  const SPLITS = {
    ppl: { name: 'Push / Pull / Legs', note: 'Press, pull and leg days', days: [
      D('Push', ['Chest', 2], ['Shoulders', 2], ['Triceps', 1]), D('Pull', ['Back', 3], ['Biceps', 1], ['Core', 1]), D('Legs', ['Legs', 4], ['Calves', 1])] },
    ul: { name: 'Upper / Lower', note: 'Top half, bottom half', days: [
      D('Upper body', ['Chest', 1], ['Back', 2], ['Shoulders', 1], ['Biceps', 1], ['Triceps', 1]), D('Lower body', ['Legs', 4], ['Calves', 1], ['Core', 1])] },
    full: { name: 'Full body', note: 'Everything, every session', days: [
      D('Full body A', ['Legs', 1], ['Chest', 1], ['Back', 1], ['Shoulders', 1], ['Core', 1]), D('Full body B', ['Legs', 1], ['Back', 1], ['Chest', 1], ['Arms', 1], ['Core', 1])] },
    bro: { name: 'One muscle a day', note: 'Chest, back, legs, shoulders, arms', days: [
      D('Chest', ['Chest', 5]), D('Back', ['Back', 5]), D('Legs', ['Legs', 4], ['Calves', 1]), D('Shoulders', ['Shoulders', 5]), D('Arms', ['Biceps', 3], ['Triceps', 3])] },
    antag: { name: 'Opposing pairs', note: 'Chest + back, shoulders + arms, legs + core', days: [
      D('Chest and back', ['Chest', 3], ['Back', 3]), D('Shoulders and arms', ['Shoulders', 2], ['Biceps', 2], ['Triceps', 2]), D('Legs and core', ['Legs', 4], ['Core', 2])] },
    legs: { name: 'Leg and glute focus', note: 'Extra volume for the lower body', days: [
      D('Quads and glutes', ['Legs', 4], ['Calves', 1]), D('Upper body', ['Chest', 1], ['Back', 2], ['Shoulders', 1], ['Arms', 1]), D('Hamstrings and glutes', ['Legs', 4], ['Core', 1])] },
    sbd: { name: 'Squat, bench, deadlift, press', note: 'One main lift per day', days: [
      D('Squat day', ['Legs', 1, /squat/i], ['Legs', 2], ['Core', 1]), D('Bench day', ['Chest', 1, /bench press/i], ['Chest', 1], ['Triceps', 2], ['Back', 1]),
      D('Deadlift day', ['Back', 1, /deadlift/i], ['Legs', 2], ['Back', 1], ['Core', 1]), D('Press day', ['Shoulders', 1, /overhead press|military/i], ['Shoulders', 1], ['Back', 2], ['Biceps', 1])] },
    ab: { name: 'Strength A / B', note: 'Two heavy full-body days', days: [
      D('Strength A', ['Legs', 1, /squat/i], ['Chest', 1, /bench press/i], ['Back', 1, /row/i], ['Core', 1]), D('Strength B', ['Legs', 1, /deadlift/i], ['Shoulders', 1, /press/i], ['Back', 1, /pull-?up|pulldown|chin/i], ['Core', 1])] },
    cali: { name: 'Bodyweight push / pull / legs', note: 'No equipment needed', only: ['none'], days: [
      D('Push', ['Chest', 2], ['Shoulders', 2], ['Triceps', 1]), D('Pull', ['Back', 3], ['Biceps', 1], ['Core', 1]), D('Legs and core', ['Legs', 3], ['Core', 2])] },
    circuit: { name: 'Conditioning circuits', note: 'Full-body and cardio rounds', days: [
      D('Full-body circuit', ['Full Body', 3], ['Conditioning', 2], ['Core', 1]), D('HIIT', ['Conditioning', 4], ['Legs', 1], ['Core', 1]), D('Core and cardio', ['Core', 3], ['Conditioning', 3])] },
    athletic: { name: 'Power, strength, speed', note: 'Train like an athlete', days: [
      D('Power', ['Full Body', 2], ['Legs', 2], ['Conditioning', 1]), D('Strength', ['Legs', 2], ['Chest', 1], ['Back', 1], ['Shoulders', 1]), D('Speed and agility', ['Conditioning', 3], ['Core', 2])] },
    core: { name: 'Core and stability', note: 'Trunk strength and balance', days: [
      D('Core A', ['Core', 5]), D('Stability and legs', ['Legs', 2], ['Core', 2], ['Mobility', 1]), D('Core B', ['Core', 4], ['Back', 1])] },
    mobility: { name: 'Mobility flow', note: 'Move better, recover faster', days: [D('Mobility flow A', ['Mobility', 6]), D('Mobility flow B', ['Mobility', 6])] },
  };
  Object.values(SPLITS).forEach((s, i) => { s.id = Object.keys(SPLITS)[i]; });

  // Categories match the ones on the exercises and on the workout templates.
  const CATS = [
    { id: 'Hypertrophy', blurb: 'Build muscle size', style: 'muscle', icon: 'hypertrophy', splits: ['ppl', 'ul', 'bro', 'antag', 'legs', 'full'] },
    { id: 'Strength', blurb: 'Get stronger', style: 'strength', icon: 'strength', splits: ['ab', 'sbd', 'ul', 'full', 'ppl'] },
    { id: 'Powerlifting', blurb: 'Squat, bench, deadlift', style: 'strength', icon: 'powerlifting', splits: ['sbd', 'ab', 'ul'] },
    { id: 'Calisthenics', blurb: 'Bodyweight strength', style: 'muscle', icon: 'calisthenics', splits: ['cali', 'full'] },
    { id: 'Conditioning', blurb: 'Fat loss and stamina', style: 'endurance', icon: 'conditioning', splits: ['circuit', 'full', 'athletic'] },
    { id: 'Athletic performance', blurb: 'Power and speed', style: 'strength', icon: 'athletic', splits: ['athletic', 'full', 'ul'] },
    { id: 'Core stability', blurb: 'Strong, steady trunk', style: 'endurance', icon: 'core', splits: ['core', 'full'] },
    { id: 'Home fitness', blurb: 'Train anywhere', style: 'muscle', icon: 'home', splits: ['full', 'ul', 'cali', 'antag', 'ppl'] },
    { id: 'General fitness', blurb: 'Stay fit and healthy', style: 'muscle', icon: 'general', splits: ['full', 'ul', 'ppl', 'antag'] },
    { id: 'Mobility', blurb: 'Move and recover', style: 'mobility', icon: 'mobility', splits: ['mobility', 'core'] },
  ];
  const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));
  const STYLES = [['muscle', 'Build muscle'], ['strength', 'Get stronger'], ['endurance', 'Stamina and fat loss']];

  const rank = (l) => Math.max(0, LEVELS.indexOf(l)) + 1;
  const matches = (x, m) => (m === 'Triceps' || m === 'Biceps') ? x.m === 'Arms' && x.t.toLowerCase().includes(m.toLowerCase()) : x.m === m;
  const TIMED = /plank|hold|wall sit|hang|l-sit|isometric|carry|hollow/i, HEAVY = /squat|deadlift|press|row|thrust|pull-?up|chin/i;

  function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // Sets, reps and rest for one exercise in a given training style.
  function scheme(style, x) {
    if (style === 'mobility') return { s: 2, r: '30–45s', t: '15s' };
    if (TIMED.test(x.n)) return { s: 3, r: '30–45s', t: '30–45s' };
    const heavy = x.e === 'barbell' || (x.e !== 'none' && HEAVY.test(x.n));
    if (style === 'strength') return heavy ? { s: 5, r: '3–5', t: '2–3 min' } : { s: 3, r: '6–8', t: '90s' };
    if (style === 'endurance') return { s: 3, r: '12–15', t: '30–45s' };
    return x.e === 'none' ? { s: 3, r: '10–15', t: '60s' } : heavy ? { s: 4, r: '6–10', t: '90s' } : { s: 3, r: '10–12', t: '60–90s' };
  }

  // Exercises that fit the person's equipment and level (and, when it helps, the category).
  function allowed(list, o) {
    const eq = new Set(['none', ...(o.equipment || [])]), lv = rank(o.level || 'Advanced');
    return list.filter((x) => eq.has(x.e) && rank(x.l) <= lv);
  }

  function generate(o) {
    const list = o.exercises || [], cat = CAT[o.category], split = SPLITS[o.split] || SPLITS[(cat ? cat.splits[0] : 'full')];
    const lvl = o.level || 'Intermediate', days = Math.max(2, Math.min(6, +o.days || 3)), style = o.style || (cat ? cat.style : 'muscle'), rnd = mulberry(o.seed == null ? 1 : o.seed);
    const equipment = split.only ? split.only : (o.equipment && o.equipment.length ? o.equipment : ['none']);
    const base = allowed(list, { equipment, level: lvl });
    const wider = allowed(list, { equipment, level: LEVELS[Math.min(2, rank(lvl))] }); // one level up, when a beginner pool runs dry
    const used = new Map(), out = [];
    SCHEDULE[days].forEach((wd, i) => {
      const tpl = split.days[i % split.days.length], inDay = new Set(), items = [];
      for (const [m, count, pref] of tpl.slots) for (let k = 0; k < count; k++) {
        let pool = base.filter((x) => matches(x, m) && !inDay.has(x.n));
        if (pool.length < 2) pool = wider.filter((x) => matches(x, m) && !inDay.has(x.n));
        if (cat && o.category) { const c = pool.filter((x) => x.c && x.c.includes(o.category)); if (c.length >= 2) pool = c; }
        if (pref) { const p = pool.filter((x) => pref.test(x.n)); if (p.length) pool = p; }
        if (!pool.length) continue;
        const fresh = pool.filter((x) => !used.get(x.n)); if (fresh.length) pool = fresh;
        const x = pool[Math.floor(rnd() * pool.length)]; inDay.add(x.n); used.set(x.n, (used.get(x.n) || 0) + 1);
        items.push({ n: x.n, ...scheme(style, x) });
      }
      out.push({ d: wd, name: tpl.name, items });
    });
    return { split: split.name, level: lvl, style, equipment, days: out.filter((d) => d.items.length) };
  }

  // Another exercise for the same muscle, not already in that day.
  function alternatives(list, plan, dayIdx, itemIdx, o) {
    const day = plan.days[dayIdx], cur = list.find((x) => x.n === day.items[itemIdx].n); if (!cur) return [];
    const inDay = new Set(day.items.map((i) => i.n)), pool = allowed(list, { equipment: plan.equipment, level: o && o.level || plan.level });
    let alt = pool.filter((x) => x.m === cur.m && !inDay.has(x.n) && (cur.m !== 'Arms' || cur.t.split(',')[0] === x.t.split(',')[0]));
    const cat = o && o.category; if (cat) { const same = alt.filter((x) => x.c && x.c.includes(cat)); if (same.length) alt = same; } // stay inside the plan's category when there is a choice
    if (!alt.length) alt = pool.filter((x) => x.m === cur.m && !inDay.has(x.n));
    return alt;
  }
  function swap(list, plan, dayIdx, itemIdx, seed, category) {
    const alt = alternatives(list, plan, dayIdx, itemIdx, { category }); if (!alt.length) return null;
    const x = alt[Math.floor(mulberry(seed == null ? Date.now() : seed)() * alt.length)], it = plan.days[dayIdx].items[itemIdx];
    Object.assign(it, { n: x.n, ...scheme(plan.style, x) }); return x.n;
  }
  const blank = () => ({ split: 'Custom', level: '', style: 'muscle', equipment: EQUIP.map((e) => e[0]), days: [] });
  const count = (plan) => ({ days: plan.days.filter((d) => d.items.length).length, items: plan.days.reduce((n, d) => n + d.items.length, 0) });

  g.RWPlan = { WK, WEEKDAYS, LEVELS, EQUIP, EQ_LABEL, PRESETS, SCHEDULE, SPLITS, CATS, CAT, STYLES, scheme, allowed, generate, alternatives, swap, blank, count };
})(typeof self !== 'undefined' ? self : globalThis);
