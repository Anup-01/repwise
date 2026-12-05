/* Repwise Nutrition: day log, targets, food search, and AI suggestions. Macros are always computed by the server from stored per-100 g values. */
(() => {
  'use strict';
  const { esc, api, busy, spinner, errBox, gateHtml, aiStatus, usageLine, aiBanner, fmt1, todayIso } = window.RWai;
  const $ = (i) => document.getElementById(i);
  const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
  const S = { tab: 'today', d: todayIso(), day: null, targets: null, sugg: null, needsProfile: false, meal: 'breakfast', results: [], total: 0, diet: '', cat: '', cats: [], q: '', ai: null, plans: [], err: '', msg: '', status: null, loading: false, summary: null, parsed: null, busyAi: false };
  const here = () => document.body.dataset.page === 'nutrition';
  const app = () => $('nutritionApp');
  const tag = (b) => (b === 'reference' ? '' : `<span class="ai-tag est">${b === 'user' ? 'your value' : 'estimate'}</span>`);
  const DIETS = [['', 'All foods'], ['veg', 'Vegetarian'], ['vegan', 'Vegan'], ['egg', 'Egg'], ['nonveg', 'Non-veg']];
  const find = async (more) => { const r = await api('GET', `/nutrition/foods?limit=12&offset=${more ? S.results.length : 0}&diet=${S.diet}&category=${encodeURIComponent(S.cat)}&q=${encodeURIComponent(S.q.trim())}`); S.results = more ? S.results.concat(r.foods) : r.foods; S.total = r.total; if (r.categories && r.categories.length) S.cats = r.categories; };
  const pct = (v, t) => (t ? Math.min(100, Math.round((v / t) * 100)) : 0);
  const macro = (label, v, t, unit, cls = '') => `<div class="macro"><div class="lbl"><span>${label}</span><span>${fmt1(v)}${t ? ` / ${t}` : ''} ${unit}</span></div><div class="bar-wrap ${v > t * 1.1 && t ? 'over' : cls}" role="progressbar" aria-label="${label}" aria-valuenow="${pct(v, t)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct(v, t)}%"></i></div></div>`;
  const itemsHtml = (items) => items.map((i) => `${esc(i.name)} <small>${i.grams} g · ${Math.round(i.kcal)} kcal</small> ${tag(i.basis)}`).join('<br>');

  function dashboard() {
    const d = S.day; if (!d) return '';
    const t = d.targets, tt = d.totals;
    return `<section class="card ai-card"><div class="ai-row" style="justify-content:space-between"><h3 style="margin:0">${S.d === todayIso() ? 'Today' : esc(S.d)}</h3><label class="ai-field" style="flex-direction:row;align-items:center">Date <input type="date" id="nuDate" value="${esc(S.d)}" max="${todayIso()}"></label></div>
<div class="stat-row" style="margin-top:12px"><div class="stat"><span>Calories</span><b>${Math.round(tt.kcal)}</b>${t ? `<em>${d.remaining.kcal >= 0 ? d.remaining.kcal + ' left' : -d.remaining.kcal + ' over'}</em>` : '<em>no target set</em>'}</div><div class="stat"><span>Protein</span><b>${fmt1(tt.protein)} g</b></div><div class="stat"><span>Carbs</span><b>${fmt1(tt.carbs)} g</b></div><div class="stat"><span>Fat</span><b>${fmt1(tt.fat)} g</b></div></div>
${t ? macro('Calories', tt.kcal, t.kcal, 'kcal') + macro('Protein', tt.protein, t.protein_g, 'g', 'p') + macro('Carbs', tt.carbs, t.carbs_g, 'g') + macro('Fat', tt.fat, t.fat_g, 'g') : '<p class="ai-meta">Set a daily target on the Targets tab to see progress bars.</p>'}
${d.estimatedItems ? `<p class="ai-meta">${d.estimatedItems} item${d.estimatedItems === 1 ? '' : 's'} today use estimated values and are marked "estimate".</p>` : ''}</section>`;
  }
  function meals() {
    const d = S.day; if (!d) return '';
    return MEALS.map((m) => { const x = d.meals[m]; return `<div class="meal card ai-card"><h4><span>${m}</span><span class="ai-meta">${Math.round(x.totals.kcal)} kcal · P ${fmt1(x.totals.protein)} g</span></h4>
${x.items.length ? x.items.map((i) => `<div class="food-row"><span>${esc(i.name)} ${tag(i.basis)}<small>${Math.round(i.kcal)} kcal · P ${fmt1(i.protein)} · C ${fmt1(i.carbs)} · F ${fmt1(i.fat)}</small></span><label class="sr" for="g${i.id}">Grams</label><input id="g${i.id}" type="number" min="1" max="5000" value="${i.grams}" data-nu="grams" data-id="${i.id}" aria-label="Grams of ${esc(i.name)}"><button class="btn ghost sm" data-nu="rm" data-id="${i.id}" aria-label="Remove ${esc(i.name)}">✕</button></div>`).join('') : '<p class="ai-meta">Nothing logged.</p>'}
<button class="btn ghost sm" style="margin-top:8px" data-nu="addto" data-m="${m}">Add food</button></div>`; }).join('');
  }
  function addPanel() {
    return `<section class="card ai-card" id="addPanel"><h3 style="margin-top:0">Add to ${esc(S.meal)}</h3><div class="chips" role="group" aria-label="Meal">${MEALS.map((m) => `<button class="chip" data-nu="addto" data-m="${m}" aria-pressed="${S.meal === m}">${m}</button>`).join('')}</div>
<div class="ai-row"><label class="ai-field" style="flex:1">Search foods, dishes and brands<input id="foodQ" type="search" value="${esc(S.q)}" placeholder="e.g. dal, roti, paneer, aloo" autocomplete="off"></label>
<label class="ai-field">Category<select id="foodCat"><option value="">All categories</option>${S.cats.map((c) => `<option ${S.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
<label class="ai-field">Diet<select id="foodDiet">${DIETS.map(([v, l]) => `<option value="${v}" ${S.diet === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
<div class="search-res" ${S.results.length ? '' : 'hidden'}>${S.results.map((f) => `<button data-nu="pick" data-id="${f.id}" data-g="${f.servingG}"><span>${esc(f.name)} ${f.verification === 'verified' ? '' : '<span class="ai-tag est">estimated</span>'}<small class="ai-meta"> ${f.kcal} kcal · P ${fmt1(f.protein)} · C ${fmt1(f.carbs)} · F ${fmt1(f.fat)} per 100 g</small></span><span>${esc(f.servingName)}</span></button>`).join('')}${S.results.length < S.total ? `<button data-nu="more"><span>Show more (${S.total - S.results.length} left)</span></button>` : ''}</div>
${S.q.trim().length >= 2 && !S.results.length ? '<p class="fine">No foods found. Check the spelling or add it from a package label.</p>' : ''}
<hr style="border:0;border-top:1px solid var(--line);margin:16px 0"><h4 style="margin:0 0 6px">Or describe what you ate</h4><label class="ai-field"><span class="sr">Meal description</span><textarea id="logText" maxlength="400" placeholder="2 rotis, a bowl of dal and some curd"></textarea></label>
<div class="ai-row"><button class="btn" data-nu="parse" ${S.status && !S.status.available ? 'disabled' : ''}>Read my meal</button><span class="ai-meta">${esc(usageLine(S.status && S.status.usage))}</span></div>
${S.parsed ? parsedView() : ''}</section>`;
  }
  function parsedView() {
    const p = S.parsed;
    return `<div class="review-box" role="status"><p><b>Check before saving</b> – ${esc(p.note)}</p>${p.items.map((i, n) => `<div class="food-row"><span>${esc(i.name)} ${tag(i.basis)}<small>${Math.round(i.kcal)} kcal · P ${fmt1(i.protein)} · C ${fmt1(i.carbs)} · F ${fmt1(i.fat)}</small></span><input type="number" min="1" max="5000" value="${i.grams}" data-nu="pgrams" data-i="${n}" aria-label="Grams of ${esc(i.name)}"><button class="btn ghost sm" data-nu="pdrop" data-i="${n}" aria-label="Remove">✕</button></div>`).join('')}${(p.questions || []).map((q) => `<p class="ai-meta">? ${esc(q)}</p>`).join('')}
<div class="ai-row" style="margin-top:8px"><button class="btn" data-nu="psave" ${p.items.length ? '' : 'disabled'}>Log to ${esc(S.meal)}</button><button class="btn ghost" data-nu="pcancel">Discard</button></div></div>`;
  }
  function targets() {
    const t = S.targets, sg = S.sugg;
    return `<section class="card ai-card"><h3 style="margin-top:0">Daily targets</h3>${t ? `<p>${t.kcal} kcal · P ${t.protein_g} g · C ${t.carbs_g} g · F ${t.fat_g} g <span class="ai-tag">${t.method === 'estimated' ? 'estimated' : 'set by you'}</span></p>` : '<p class="ai-meta">No target saved yet.</p>'}
${S.needsProfile ? `<div class="banner ai-note"><p>To get a suggested target, add your age, sex, height and weight in your <a href="/ai-coach">AI Coach profile</a>.</p></div>` : sg ? `<p class="fine">Suggested from your profile (Mifflin-St Jeor estimate – a starting point, not a prescription):</p><div class="ai-row">${['lose', 'maintain', 'gain'].map((g) => `<button class="btn ghost" data-nu="auto" data-g="${g}">${g === 'lose' ? 'Fat loss' : g === 'gain' ? 'Muscle gain' : 'Maintain'}: ${sg[g].kcal} kcal</button>`).join('')}</div>` : ''}
<form id="tgtForm" class="profile-panel" style="margin-top:14px"><div class="ai-grid" style="grid-template-columns:repeat(auto-fit,minmax(120px,1fr))"><label class="ai-field">Calories<input name="kcal" type="number" min="1" required value="${t ? t.kcal : ''}"></label><label class="ai-field">Protein g<input name="protein_g" type="number" min="0" required value="${t ? t.protein_g : ''}"></label><label class="ai-field">Carbs g<input name="carbs_g" type="number" min="0" required value="${t ? t.carbs_g : ''}"></label><label class="ai-field">Fat g<input name="fat_g" type="number" min="0" required value="${t ? t.fat_g : ''}"></label></div><div class="ai-row"><button class="btn" type="submit">Save targets</button></div></form>
<p class="ai-disc">Targets under 1,200 kcal are not saved. Ask a doctor or dietitian.</p></section>`;
  }
  function aiTab() {
    const a = S.ai;
    return `<section class="card ai-card"><h3 style="margin-top:0">AI food help</h3><p class="fine">The AI picks foods from the Repwise food list. Calories and macros are then calculated from the database, not by the AI.</p>
<div class="ai-grid"><label class="ai-field">Meal<select id="aiMeal">${MEALS.map((m) => `<option ${S.meal === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label><label class="ai-field">Notes (optional)<input id="aiNote" maxlength="300" placeholder="e.g. high protein, no onion, quick"></label></div>
<div class="ai-row" style="margin-top:10px"><button class="btn" data-nu="ai" data-t="suggest">Suggest meals</button><button class="btn ghost" data-nu="ai" data-t="review_day">Review my day</button><button class="btn ghost" data-nu="ai" data-t="plan" data-n="1">1-day plan</button><button class="btn ghost" data-nu="ai" data-t="plan" data-n="3">3-day plan</button></div>
<p class="ai-meta">${esc(usageLine(S.status && S.status.usage))}</p>${S.busyAi ? spinner('Thinking…') : ''}${a ? aiResult(a) : ''}</section>
<section class="card ai-card"><h3 style="margin-top:0">Saved meal plans</h3>${S.plans.length ? S.plans.map((p) => `<div class="food-row"><span><b>${esc(p.title)}</b><small>${p.days.length} day${p.days.length === 1 ? '' : 's'} · ${esc(p.source)}</small></span><button class="btn ghost sm" data-nu="plog" data-id="${p.id}">Log day 1 today</button><button class="btn ghost sm" data-nu="pldel" data-id="${p.id}" aria-label="Delete plan">✕</button></div>`).join('') : '<p class="ai-meta">Plans you save appear here.</p>'}</section>`;
  }
  function aiResult(a) {
    const note = `<p class="ai-meta">${esc(a.estimateNote || '')}</p>`;
    if (a.task === 'suggest') return `${(a.suggestions || []).map((s, n) => `<div class="review-box"><b>${esc(s.title)}</b> <span class="ai-tag">${esc(s.meal)}</span><p>${esc(s.why)}</p><p>${itemsHtml(s.items)}</p><p class="ai-meta">Total ${Math.round(s.totals.kcal)} kcal · P ${fmt1(s.totals.protein)} · C ${fmt1(s.totals.carbs)} · F ${fmt1(s.totals.fat)}</p><button class="btn ghost sm" data-nu="logsug" data-n="${n}">Log this meal</button></div>`).join('')}${(a.tips || []).map((t) => `<p class="ai-meta">• ${esc(t)}</p>`).join('')}${note}`;
    if (a.task === 'plan') return `${(a.days || []).map((d) => `<div class="review-box"><b>${esc(d.label)}</b> <span class="ai-meta">${Math.round(d.totals.kcal)} kcal · P ${fmt1(d.totals.protein)}</span>${d.meals.map((m) => `<p><b style="text-transform:capitalize">${m.meal}</b><br>${itemsHtml(m.items)}</p>`).join('')}</div>`).join('')}${(a.notes || []).map((t) => `<p class="ai-meta">• ${esc(t)}</p>`).join('')}<button class="btn" data-nu="saveplan">Save this plan</button> <button class="btn ghost" data-nu="planpdf">Download PDF</button>${note}`;
    if (a.task === 'review_day') return `<div class="review-box"><p>${esc(a.summary)}</p>${[['Going well', a.wins], ['Gaps', a.gaps], ['Ideas', a.suggestions]].map(([t, l]) => (l && l.length ? `<h4>${t}</h4><ul>${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '')).join('')}</div>`;
    return '';
  }
  const PDFC = ['amber', 'teal', 'violet', 'sky'];
  function dayPdf() {
    const d = S.day; if (!d) return; const t = d.targets, tt = d.totals;
    const blocks = [{ type: 'tiles', items: [['Calories', `${Math.round(tt.kcal)}${t ? ' / ' + t.kcal : ''}`, 'amber'], ['Protein', `${fmt1(tt.protein)} g`, 'teal'], ['Carbs', `${fmt1(tt.carbs)} g`, 'violet'], ['Fat', `${fmt1(tt.fat)} g`, 'sky']] }];
    MEALS.forEach((m, i) => { const x = d.meals[m]; if (!x.items.length) return; blocks.push({ type: 'h', t: m[0].toUpperCase() + m.slice(1), c: PDFC[i % 4], r: `${Math.round(x.totals.kcal)} kcal` }, { type: 'table', c: PDFC[i % 4], head: ['Food', 'Grams', 'kcal', 'Protein', 'Carbs', 'Fat'], cols: [0.38, 0.12, 0.12, 0.13, 0.12, 0.13], align: ['left', 'right', 'right', 'right', 'right', 'right'], rows: x.items.map((it) => [it.name + (it.basis === 'reference' ? '' : ' (est.)'), String(it.grams), String(Math.round(it.kcal)), fmt1(it.protein), fmt1(it.carbs), fmt1(it.fat)]) }); });
    if (t) blocks.push({ type: 'p', t: `Daily target: ${t.kcal} kcal, protein ${t.protein_g} g, carbs ${t.carbs_g} g, fat ${t.fat_g} g.`, color: '#667085' });
    blocks.push({ type: 'p', t: 'Food values are typical references per 100 g and vary with recipe and portion, so treat calories as approximate.', color: '#667085' });
    window.RWpdf.document({ title: 'Nutrition log', subtitle: new Date(S.d + 'T12:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), accent: '#7a4a00', footer: 'General guidance only, not medical or dietitian advice.', blocks }).save(`repwise-nutrition-${S.d}.pdf`);
  }
  function planPdf(a) {
    const blocks = []; (a.days || []).forEach((dy, i) => { blocks.push({ type: 'h', t: dy.label, c: PDFC[i % 4], r: `${Math.round(dy.totals.kcal)} kcal · P ${fmt1(dy.totals.protein)} g` }, { type: 'table', c: PDFC[i % 4], head: ['Meal', 'Foods'], cols: [0.18, 0.82], rows: dy.meals.map((m) => [m.meal[0].toUpperCase() + m.meal.slice(1), m.items.map((it) => `${it.name} ${it.grams} g`).join(', ')]) }); });
    (a.notes || []).forEach((n) => blocks.push({ type: 'p', t: n, color: '#667085' }));
    window.RWpdf.document({ title: `${(a.days || []).length}-day meal plan`, subtitle: 'Foods picked from the Repwise food list; calories calculated from the database', accent: '#7a4a00', footer: 'General guidance only, not medical or dietitian advice.', blocks }).save('repwise-meal-plan.pdf');
  }
  function draw() {
    const el = app(); if (!el || !here()) return;
    if (!window.RWai.loggedIn()) { el.innerHTML = gateHtml('nutrition tracking'); return; }
    const tabs = [['today', 'Today'], ['ai', 'AI food help'], ['targets', 'Targets']];
    el.innerHTML = `${aiBanner(S.status)}${S.err ? errBox(S.err) : ''}${S.msg ? `<div class="banner ai-note" role="status"><p>${esc(S.msg)}</p></div>` : ''}<div class="ai-bar"><div class="ai-tabs2" role="tablist" aria-label="Nutrition views">${tabs.map(([k, l]) => `<button class="t-${k}" role="tab" data-nu="tab" data-v="${k}" aria-selected="${S.tab === k}">${l}</button>`).join('')}</div>${S.tab === 'today' && S.day ? '<div class="ai-bar-act"><button class="btn hot" data-nu="daypdf"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0l-5-5m5 5l5-5M4 21h16"/></svg>Download day PDF</button></div>' : ''}</div>
${S.loading ? spinner('Loading nutrition…') : S.tab === 'today' ? `<div class="split"><div>${dashboard()}${meals()}</div><div>${addPanel()}</div></div>` : S.tab === 'ai' ? aiTab() : targets()}
<p class="ai-disc">Typical values per 100 g; real dishes vary. Not medical advice.</p>`;
  }
  async function load() {
    if (!window.RWai.loggedIn()) return draw();
    S.loading = true; S.err = ''; draw();
    try {
      const [st, day, tg, pl] = await Promise.all([aiStatus(true), api('GET', '/nutrition/day?d=' + S.d), api('GET', '/nutrition/targets'), api('GET', '/nutrition/plans'), S.cats.length ? 0 : api('GET', '/nutrition/foods?limit=1').then((r) => { S.cats = r.categories || []; }).catch(() => 0)]);
      S.status = st; S.day = day; S.targets = tg.targets; S.sugg = tg.suggestion; S.needsProfile = tg.needsProfile; S.plans = pl.plans;
    } catch (e) { S.err = e.message; }
    S.loading = false; draw();
  }
  const run = async (fn) => { S.err = ''; S.msg = ''; try { await fn(); } catch (e) { S.err = e.message; } draw(); };
  let t = null;
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'foodQ') return; S.q = e.target.value; clearTimeout(t);
    t = setTimeout(async () => { try { if (S.q.trim().length < 2) { S.results = []; S.total = 0; } else await find(false); } catch { S.results = []; S.total = 0; } const keep = S.q; draw(); const i = $('foodQ'); if (i) { i.focus(); i.setSelectionRange(keep.length, keep.length); } }, 250);
  });
  document.addEventListener('change', (e) => {
    const el = e.target; if (!app() || !app().contains(el)) return;
    if (el.id === 'nuDate') { S.d = el.value || todayIso(); load(); }
    else if (el.id === 'aiMeal') S.meal = el.value;
    else if (el.id === 'foodCat') { S.cat = el.value; if (S.cat || S.q.trim().length >= 2) run(async () => { await find(false); }); else { S.results = []; draw(); } }
    else if (el.id === 'foodDiet') { S.diet = el.value; if (S.q.trim().length >= 2) run(async () => { await find(false); }); }
    else if (el.dataset.nu === 'grams') run(async () => { S.day = await api('PATCH', '/nutrition/items/' + el.dataset.id, { grams: +el.value }); });
    else if (el.dataset.nu === 'pgrams') { const i = S.parsed.items[+el.dataset.i]; const g = Math.max(1, +el.value || i.grams), f = g / i.grams; for (const k of ['kcal', 'protein', 'carbs', 'fat']) i[k] = Math.round(i[k] * f * 10) / 10; i.grams = g; draw(); }
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'tgtForm') return; e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    run(async () => { const r = await api('PUT', '/nutrition/targets', { kcal: +f.kcal, protein_g: +f.protein_g, carbs_g: +f.carbs_g, fat_g: +f.fat_g }); S.targets = r.targets; S.day = await api('GET', '/nutrition/day?d=' + S.d); S.msg = 'Targets saved.'; });
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-nu]'); if (!b || !app() || !app().contains(b) || b.tagName === 'INPUT') return; const k = b.dataset.nu, id = +b.dataset.id;
    if (k === 'tab') { S.tab = b.dataset.v; draw(); }
    else if (k === 'daypdf') { try { dayPdf(); } catch (er) { S.err = 'The PDF could not be built: ' + er.message; draw(); } }
    else if (k === 'planpdf' && S.ai) { try { planPdf(S.ai); } catch (er) { S.err = 'The PDF could not be built: ' + er.message; draw(); } }
    else if (k === 'addto') { S.meal = b.dataset.m; S.tab = 'today'; draw(); const p = $('foodQ'); if (p) { p.focus(); p.scrollIntoView({ block: 'center' }); } }
    else if (k === 'more') run(async () => { await find(true); });
    else if (k === 'pick') run(async () => { S.day = await api('POST', '/nutrition/log', { d: S.d, meal: S.meal, items: [{ food_id: id, grams: +b.dataset.g || 100 }] }); S.results = []; S.q = ''; });
    else if (k === 'rm') run(async () => { S.day = await api('DELETE', '/nutrition/items/' + id); });
    else if (k === 'auto') run(async () => { S.targets = (await api('PUT', '/nutrition/targets', { auto: true, goal: b.dataset.g })).targets; S.day = await api('GET', '/nutrition/day?d=' + S.d); S.msg = 'Estimated targets saved. Adjust them any time.'; });
    else if (k === 'parse') { const text = $('logText').value.trim(); if (!text) { S.err = 'Describe what you ate first.'; draw(); return; } busy(b, true, 'Reading…'); run(async () => { S.parsed = await api('POST', '/ai/nutrition/analyze', { task: 'log_parse', text, meal: S.meal }); S.status = await aiStatus(true); }); }
    else if (k === 'pdrop') { S.parsed.items.splice(+b.dataset.i, 1); draw(); }
    else if (k === 'pcancel') { S.parsed = null; draw(); }
    else if (k === 'psave') run(async () => { S.day = await api('POST', '/nutrition/log', { d: S.d, meal: S.meal, items: S.parsed.items.map((i) => (i.food_id ? { food_id: i.food_id, grams: i.grams } : { name: i.name, grams: i.grams, estimate: { kcal: i.kcal, protein: i.protein, carbs: i.carbs, fat: i.fat } })) }); S.parsed = null; S.msg = 'Logged.'; });
    else if (k === 'ai') { const note = ($('aiNote') || {}).value || ''; S.busyAi = true; S.ai = null; draw(); run(async () => { try { S.ai = await api('POST', '/ai/nutrition/analyze', { task: b.dataset.t, meal: S.meal, days: +b.dataset.n || undefined, notes: note, d: S.d }); S.status = await aiStatus(true); } finally { S.busyAi = false; } }); }
    else if (k === 'logsug') run(async () => { const s = S.ai.suggestions[+b.dataset.n]; S.day = await api('POST', '/nutrition/log', { d: S.d, meal: s.meal || S.meal, items: s.items.map((i) => ({ food_id: i.food_id, grams: i.grams })) }); S.msg = `Logged "${s.title}".`; S.tab = 'today'; });
    else if (k === 'saveplan') run(async () => { await api('POST', '/nutrition/plans', { title: `${S.ai.days.length}-day plan`, source: 'ai', days: S.ai.days.map((d) => ({ label: d.label, meals: d.meals.map((m) => ({ meal: m.meal, items: m.items.map((i) => ({ food_id: i.food_id, grams: i.grams })) })) })) }); S.plans = (await api('GET', '/nutrition/plans')).plans; S.msg = 'Plan saved.'; });
    else if (k === 'plog') run(async () => { S.day = await api('POST', `/nutrition/plans/${id}/log`, { dayIndex: 0, d: todayIso() }); S.d = todayIso(); S.msg = 'Day 1 logged to today.'; S.tab = 'today'; });
    else if (k === 'pldel') { if (!confirm('Delete this meal plan?')) return; run(async () => { await api('DELETE', '/nutrition/plans/' + id); S.plans = S.plans.filter((p) => p.id !== id); }); }
  });
  window.addEventListener('rw:page', () => { if (here()) load(); });
  window.addEventListener('rw:auth', () => { S.day = null; S.ai = null; if (here()) load(); });
  if (here()) load();
})();
