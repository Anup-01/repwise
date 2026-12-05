import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openDb } from '../src/db.js';

const self = {}; new Function('self', fs.readFileSync(new URL('../public/plan-engine.js', import.meta.url), 'utf8'))(self);
const P = self.RWPlan, db = openDb(':memory:');
const EX = db.prepare('SELECT name n,muscle m,equipment e,level l,trains t,categories c FROM exercises').all().map((x) => ({ ...x, c: JSON.parse(x.c) }));
const byName = new Map(EX.map((x) => [x.n, x]));
const FULL = P.EQUIP.map((e) => e[0]), rank = (l) => P.LEVELS.indexOf(l) + 1;

test('every category offers at least two splits, and every split exists', () => {
  assert.ok(Object.keys(P.SPLITS).length >= 12);
  for (const c of P.CATS) { assert.ok(c.splits.length >= 2, c.id); for (const s of c.splits) assert.ok(P.SPLITS[s], `${c.id} -> ${s}`); }
});

test('full gym: every category, split, day count and level makes a sound plan', () => {
  let plans = 0;
  for (const c of P.CATS) for (const sp of c.splits) for (const days of [2, 3, 4, 5, 6]) for (const level of P.LEVELS) {
    const plan = P.generate({ exercises: EX, category: c.id, split: sp, days, level, equipment: FULL, seed: days * 7 + plans }); plans++;
    assert.equal(plan.days.length, days, `${c.id}/${sp}/${days}/${level}: expected ${days} training days`);
    for (const d of plan.days) {
      assert.ok(d.items.length >= 3, `${c.id}/${sp}/${days}/${level}: "${d.name}" has ${d.items.length} exercises`);
      assert.equal(new Set(d.items.map((i) => i.n)).size, d.items.length, 'no repeated exercise inside a day');
      for (const i of d.items) { const x = byName.get(i.n); assert.ok(x, i.n); assert.ok(rank(x.l) <= Math.min(3, rank(level) + 1), `${i.n} is too hard for ${level}`); assert.ok(i.s >= 1 && i.r && i.t); }
    }
  }
  assert.ok(plans > 300);
});

test('equipment is respected', () => {
  for (const eq of [['none'], ['none', 'band', 'dumbbell', 'kettlebell']]) for (const c of P.CATS) {
    const plan = P.generate({ exercises: EX, category: c.id, split: c.splits[0], days: 4, level: 'Intermediate', equipment: eq, seed: 3 });
    const ok = new Set(['none', ...eq]); assert.ok(plan.days.length >= 1, `${c.id} gave nothing for ${eq}`);
    for (const d of plan.days) for (const i of d.items) assert.ok(ok.has(byName.get(i.n).e), `${i.n} needs ${byName.get(i.n).e}`);
  }
  const body = P.generate({ exercises: EX, category: 'Calisthenics', split: 'cali', days: 3, level: 'Beginner', equipment: FULL, seed: 1 });
  assert.ok(body.days.every((d) => d.items.every((i) => byName.get(i.n).e === 'none')), 'the bodyweight split never uses equipment');
});

test('the category steers the exercises, and the big-lift split uses the big lifts', () => {
  const plan = P.generate({ exercises: EX, category: 'Powerlifting', split: 'sbd', days: 4, level: 'Advanced', equipment: FULL, seed: 5 });
  assert.match(plan.days[0].items[0].n, /squat/i); assert.match(plan.days[1].items[0].n, /bench press/i); assert.match(plan.days[2].items[0].n, /deadlift/i);
  assert.equal(plan.days[0].items[0].s, 5);                                                   // heavy lifts get five sets of low reps
  const core = P.generate({ exercises: EX, category: 'Core stability', split: 'core', days: 3, level: 'Intermediate', equipment: FULL, seed: 2 });
  assert.ok(core.days[0].items.every((i) => byName.get(i.n).m === 'Core'));
  const mob = P.generate({ exercises: EX, category: 'Mobility', split: 'mobility', days: 2, level: 'Beginner', equipment: FULL, seed: 2 });
  assert.equal(mob.style, 'mobility'); assert.ok(mob.days.every((d) => d.items.length >= 5));
});

test('the same seed gives the same plan; a new seed gives a different one; swap keeps the muscle', () => {
  const o = { exercises: EX, category: 'Hypertrophy', split: 'ppl', days: 3, level: 'Intermediate', equipment: FULL };
  const a = P.generate({ ...o, seed: 11 }), b = P.generate({ ...o, seed: 11 }), c = P.generate({ ...o, seed: 12 });
  assert.deepEqual(a, b); assert.notDeepEqual(a, c);
  const before = a.days[0].items[0].n, muscle = byName.get(before).m, got = P.swap(EX, a, 0, 0, 99);
  assert.ok(got && got !== before); assert.equal(byName.get(got).m, muscle); assert.equal(a.days[0].items[0].n, got);
  assert.equal(new Set(a.days[0].items.map((i) => i.n)).size, a.days[0].items.length);
});

test('swapping stays inside the plan’s category when there is a choice', () => {
  const plan = P.generate({ exercises: EX, category: 'Powerlifting', split: 'sbd', days: 4, level: 'Advanced', equipment: FULL, seed: 5 });
  for (let k = 0; k < 20; k++) { const got = P.swap(EX, plan, 0, 3, k, 'Powerlifting'); if (got) assert.ok(byName.get(got).c.includes('Powerlifting') || byName.get(got).m === 'Core', got); }
});
