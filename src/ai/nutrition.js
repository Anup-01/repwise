// AI Nutrition Assistant. The model chooses foods by id from the food list and says why; the server calculates every calorie and macro from stored values.
// Foods the list does not have come back as labelled estimates and are never mixed into "reference" totals silently.
import { bad } from '../util.js';
import { NUTRITION } from './prompts/index.js';
import { S } from './schema.js';
import { screenInput, guidanceFor } from './safety.js';
import { MEALS, macrosFor, atwaterOk, r1 } from '../nutrition.js';

const item = S.obj({ food_id: S.int(1, 1e9), grams: S.num(1, 2000) });
const why = S.str({ max: 220 });
const SCHEMAS = {
  suggest: S.obj({ suggestions: S.arr(S.obj({ title: S.str({ max: 80 }), meal: S.enm(MEALS), items: S.arr(item, { min: 1, max: 8 }), why }), { min: 1, max: 4 }), tips: S.arr(S.str({ max: 200 }), { max: 4 }) }, ['suggestions']),
  alternatives: S.obj({ alternatives: S.arr(S.obj({ food_id: S.int(1, 1e9), grams: S.num(1, 2000), why }), { min: 1, max: 5 }), note: S.str({ max: 200 }) }, ['alternatives']),
  plan: S.obj({ days: S.arr(S.obj({ label: S.str({ max: 30 }), meals: S.arr(S.obj({ meal: S.enm(MEALS), items: S.arr(item, { min: 1, max: 8 }) }), { min: 1, max: 5 }) }), { min: 1, max: 7 }), notes: S.arr(S.str({ max: 200 }), { max: 5 }) }, ['days']),
  log_parse: S.obj({ items: S.arr(item, { max: 12 }), unmatched: S.arr(S.obj({ name: S.str({ max: 80 }), grams: S.num(1, 2000), kcal: S.num(0, 6000), protein: S.num(0, 600), carbs: S.num(0, 900), fat: S.num(0, 500) }), { max: 6 }), questions: S.arr(S.str({ max: 160 }), { max: 4 }) }, ['items']),
  review_day: S.obj({ summary: S.str({ max: 300 }), wins: S.arr(S.str({ max: 200 }), { max: 4 }), gaps: S.arr(S.str({ max: 200 }), { max: 4 }), suggestions: S.arr(S.str({ max: 200 }), { max: 4 }) }, ['summary']),
};
// The model was told not to write numbers. Any sentence that still contains a digit is dropped, because the server shows the real numbers.
const noDigits = (t) => String(t || '').split(/(?<=[.!?])\s+/).filter((s) => !/\d/.test(s)).join(' ').trim();

export function makeNutritionAi({ db, orch, ctx, nut }) {
  function priceItems(uid, items) {
    return items.map((it) => { const f = nut.food(it.food_id, uid); if (!f) return null; const g = Math.min(2000, Math.max(5, Math.round(it.grams))); return { food_id: f.id, name: f.name, grams: g, ...macrosFor(f, g), basis: f.basis }; }).filter(Boolean);
  }
  const total = (items) => ({ kcal: Math.round(items.reduce((n, i) => n + i.kcal, 0)), protein: r1(items.reduce((n, i) => n + i.protein, 0)), carbs: r1(items.reduce((n, i) => n + i.carbs, 0)), fat: r1(items.reduce((n, i) => n + i.fat, 0)) });

  async function analyze({ uid, body, signal }) {
    const task = body.task; if (!SCHEMAS[task]) throw bad('Choose a nutrition task: suggest, alternatives, plan, log_parse or review_day.');
    const note = String(body.notes || body.text || '').slice(0, 400), screen = screenInput(note);
    if (screen.level === 'block') return { blocked: true, reply: screen.reply };
    const diet = ['veg', 'vegan', 'egg', 'nonveg'].includes(body.diet) ? body.diet : undefined, foods = nut.shortlist(uid, [note, body.text, body.meal].filter(Boolean).join(' '), { diet }), day = nut.dayLog(uid, body.d && nut.isDate(body.d) ? body.d : new Date().toISOString().slice(0, 10));
    const req = { task, meal: MEALS.includes(body.meal) ? body.meal : undefined, days: task === 'plan' ? Math.min(7, Math.max(1, parseInt(body.days, 10) || 1)) : undefined, text: task === 'log_parse' ? String(body.text || '').slice(0, 400) : undefined, notes: note || undefined };
    if (task === 'log_parse' && !req.text.trim()) throw bad('Describe what you ate.');
    if (task === 'alternatives') { const f = nut.food(+body.foodId, uid); if (!f) throw bad('Choose a food to replace.'); req.replace = { id: f.id, name: f.name, category: f.category }; }
    const c = ctx.forMember(uid, ['profile', 'nutrition']);
    const md = { ...c.data, today: { logged_totals: day.totals, remaining_vs_targets: day.remaining } };
    const foodList = foods.map((f) => ({ id: f.id, name: f.name, cat: f.category, diet: f.diet || undefined, est: f.verification === 'verified' ? undefined : 1, serving: f.serving_name, serving_g: f.serving_g, per100g: [f.kcal, f.protein, f.carbs, f.fat] }));
    const system = NUTRITION.system(task, guidanceFor(screen.topics)) + `\n\nFOODS (a shortlist from the Repwise food database; diet = vegan|veg|egg|nonveg when known; est = value is an estimate; per100g = [kcal, protein g, carbs g, fat g]):\n${JSON.stringify(foodList)}\n\n<member_data>\n${JSON.stringify(md)}\n</member_data>`;
    const r = await orch.call({ uid, feature: 'nutrition', promptVersion: NUTRITION.version, system, messages: [{ role: 'user', content: 'REQUEST:\n' + JSON.stringify(req) }], schema: SCHEMAS[task], hint: { feature: 'nutrition', task, foods: foods.slice(0, 12), meal: req.meal, days: req.days, d: body.d },
      extraCheck: (v) => { const used = [...(v.suggestions || []).flatMap((s) => s.items), ...(v.alternatives || []), ...(v.days || []).flatMap((d) => d.meals.flatMap((m) => m.items)), ...(v.items || [])]; const badId = used.filter((i) => !nut.food(i.food_id, uid)).map((i) => i.food_id); return badId.length ? [`food_id ${badId.slice(0, 4).join(', ')} is not in FOODS. Use only ids from FOODS.`] : []; }, signal });
    const v = r.value, out = { task, source: 'ai', model: r.model, promptVersion: r.promptVersion, estimateNote: 'Calories and macros are calculated from reference values and are approximate. Items marked "estimate" were estimated by AI.' };
    if (task === 'suggest') { out.suggestions = v.suggestions.map((s) => { const items = priceItems(uid, s.items); return { title: s.title, meal: s.meal, why: noDigits(s.why), items, totals: total(items) }; }); out.tips = v.tips.map(noDigits).filter(Boolean); }
    if (task === 'alternatives') { out.alternatives = v.alternatives.map((a) => { const items = priceItems(uid, [a]); return items[0] ? { ...items[0], why: noDigits(a.why) } : null; }).filter(Boolean); out.note = noDigits(v.note); }
    if (task === 'plan') { out.days = v.days.map((d) => { const meals = d.meals.map((m) => ({ meal: m.meal, items: priceItems(uid, m.items) })); return { label: d.label, meals, totals: total(meals.flatMap((m) => m.items)) }; }); out.notes = v.notes.map(noDigits).filter(Boolean); out.target = nut.targetsOf(uid); }
    if (task === 'log_parse') {
      out.items = priceItems(uid, v.items); out.questions = v.questions.map(noDigits).filter(Boolean);
      out.estimates = v.unmatched.filter((u) => atwaterOk(u.kcal, u.protein, u.carbs, u.fat)).map((u) => ({ name: u.name, grams: u.grams, kcal: r1(u.kcal), protein: r1(u.protein), carbs: r1(u.carbs), fat: r1(u.fat), basis: 'estimate' }));
      const dropped = v.unmatched.length - out.estimates.length; if (dropped) out.questions.push(`${dropped} item${dropped > 1 ? 's' : ''} could not be estimated reliably. Add ${dropped > 1 ? 'them' : 'it'} from a package label.`);
      out.note = 'Nothing is saved until you confirm. Check the amounts first.';
    }
    if (task === 'review_day') { out.summary = noDigits(v.summary); out.wins = v.wins.map(noDigits).filter(Boolean); out.gaps = v.gaps.map(noDigits).filter(Boolean); out.suggestions = v.suggestions.map(noDigits).filter(Boolean); out.day = { totals: day.totals, targets: day.targets, remaining: day.remaining }; }
    return out;
  }
  return { analyze };
}
