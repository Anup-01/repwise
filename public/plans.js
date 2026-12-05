/* Repwise plans: the plan builder page (generate by category and split, or build your own), saving several plans,
   the "My plans" section on the dashboard and today's workout. The generator itself is in plan-engine.js. */
(() => {
  'use strict';
  const $ = (i) => document.getElementById(i);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const I = (n, s, c) => window.RWI.i(n, s, c);
  const api = (m, p, b) => window.RWcall(m, p, b);
  const P = window.RWPlan, FULL = P.EQUIP.map((e) => e[0]), MAXI = 12;
  const ready = () => typeof EX !== 'undefined' && EX.length && EX.some((x) => x.c);
  const eqName = (e) => (typeof EQ !== 'undefined' && EQ[e]) || e;
  let exMap = null, exLen = -1;
  const exOf = (n) => { if (exLen !== EX.length) { exMap = new Map(EX.map((x) => [x.n, x])); exLen = EX.length; } return exMap.get(n); };

  const B = { mode: 'auto', cat: 'Hypertrophy', split: 'ppl', days: 3, level: 'Intermediate', eq: FULL.slice(), style: 'muscle', seed: 1, plan: null, sel: 0, dirty: false, stale: false, editId: null, name: '', savedCat: '' };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  // Building your own plan is for members. Generated plans stay open to everyone, but they are read-only for a free account.
  const locked = () => !(window.RWacc && window.RWacc.can('customBuild'));
  const needMember = () => { window.RWacc.upsell('customBuild'); return false; };
  const dayAt = (d) => B.plan && B.plan.days.find((x) => x.d === d);
  const firstDay = () => (B.plan && B.plan.days.length ? B.plan.days[0].d : 0);
  const autoName = () => B.mode === 'auto' ? `${B.cat} ${B.days}-day plan` : 'My custom plan';
  const curCat = () => (B.mode === 'auto' ? B.cat : B.savedCat) || '';
  const itemsOf = (plan) => plan.days.reduce((n, d) => n + d.items.length, 0);

  function regen() {
    B.plan = P.generate({ exercises: EX, category: B.cat, split: B.split, days: B.days, level: B.level, equipment: B.eq, style: B.style, seed: B.seed });
    B.dirty = false; B.stale = false; B.sel = firstDay();
  }
  // Changing an option rebuilds the plan, unless the person has edited it by hand (then they are told, not overwritten).
  const changed = () => { if (B.mode === 'auto') { if (B.dirty) B.stale = true; else regen(); } drawConfig(); drawMain(); };

  /* ================= the builder page ================= */
  function show() {
    const app = $('planApp'); if (!app) return;
    if (!ready()) { app.innerHTML = '<div class="card"><div class="sk h"></div><div class="sk t"></div><div class="sk b"></div></div>'; return; }
    if (!B.plan) { if (B.mode === 'auto') regen(); else B.plan = P.blank(); }
    app.innerHTML = `<div class="pb"><div class="pb-tabs" role="tablist" aria-label="How to build">
<button type="button" role="tab" data-x="pb-mode" data-v="auto" aria-selected="${B.mode === 'auto'}">${I('athletic', 18)}Generate for me</button>
<button type="button" role="tab" data-x="pb-mode" data-v="custom" aria-selected="${B.mode === 'custom'}">${I('plus', 18)}Build my own${locked() ? '<span class="pb-lock" title="Members only">Members</span>' : ''}</button></div>
<div class="pb-wrap"><div class="pb-grid"><aside class="pb-config" id="pbConfig" aria-label="Plan options"></aside><div class="pb-main" id="pbMain"></div></div><aside class="pb-side" id="pbSide" aria-label="Muscle balance"></aside></div></div>`;
    drawConfig(); drawMain();
  }
  window.RWplansRefresh = () => { if (window.RWnav.current() === 'plan') show(); if (window.RWnav.current() === 'dashboard') enhanceDash(); };

  /* A dropdown: a button that opens a short list. Choosing an item uses the same data-x / data-v clicks as every other control. */
  const dd = (id, x, list, cur, label, o = {}) => { const hit = list.find(([v]) => String(v) === String(cur)) || list[0];
    return `<div class="pbc-f"><span class="pbc-l" id="ddl-${id}">${label}</span><details class="dd" data-dd="${id}" ${B.dd === id ? 'open' : ''}><summary aria-labelledby="ddl-${id}" aria-haspopup="listbox">${o.icon && hit[2] ? `<span class="dd-i">${I(hit[2], 15)}</span>` : ''}<span class="dd-v">${esc(hit[1])}</span></summary>
<ul class="dd-list" role="listbox" aria-label="${label}">${list.map(([v, t, ic]) => `<li><button type="button" role="option" data-x="${x}" data-v="${esc(v)}" aria-selected="${String(v) === String(cur)}">${o.icon && ic ? `<span class="dd-i">${I(ic, 15)}</span>` : ''}${esc(t)}</button></li>`).join('')}</ul></details></div>`; };
  const seg = (x, list, cur, label) => `<div class="seg" role="group" aria-label="${label}">${list.map(([v, t]) => `<button type="button" data-x="${x}" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${t}</button>`).join('')}</div>`;
  function eqDd() {
    const preset = P.PRESETS.find(([, ids]) => ids.length === new Set(['none', ...B.eq]).size && ids.every((i) => B.eq.includes(i) || i === 'none')), n = B.eq.filter((i) => i !== 'none').length;
    return `<div class="pbc-f"><span class="pbc-l" id="ddl-eq">Equipment</span><details class="dd dd-wide" data-dd="eq" ${B.dd === 'eq' ? 'open' : ''}><summary aria-labelledby="ddl-eq"><span class="dd-v">${preset ? esc(preset[0]) : 'Custom'} \u00b7 ${n} item${n === 1 ? '' : 's'}</span></summary>
<div class="dd-list dd-eq"><p class="dd-h">Quick choice</p><div class="seg" role="group" aria-label="Equipment preset">${P.PRESETS.map(([nm]) => `<button type="button" data-x="pb-preset" data-v="${esc(nm)}" aria-pressed="${preset && preset[0] === nm}">${esc(nm)}</button>`).join('')}</div>
<p class="dd-h">Or pick items</p><div class="pills small" role="group" aria-label="Equipment">${P.EQUIP.filter(([id]) => id !== 'none').map(([id, nm]) => `<button type="button" class="pill" data-x="pb-eq" data-v="${id}" aria-pressed="${B.eq.includes(id)}">${I(id, 14)}${nm}</button>`).join('')}</div></div></details></div>`;
  }
  function drawConfig() {
    const el = $('pbConfig'); if (!el) return;
    if (B.mode === 'custom') {
      const n = P.WK.filter((w, i) => dayAt(i)).length;
      el.innerHTML = `<div class="cfg"><section class="cfg-days" aria-labelledby="cfgDays"><div class="cfg-h"><h4 id="cfgDays">Training days</h4><span class="cfg-n">${n} of 7 days</span></div>
<p class="cfg-hint">Tap the days you train. The other days stay rest days.</p>
<div class="dayg" role="group" aria-label="Training days">${P.WK.map((w, i) => { const d = dayAt(i), c = d ? d.items.length : 0; return `<button type="button" class="dayt" data-x="pb-daytog" data-v="${i}" aria-pressed="${!!d}"><b>${w}</b><small>${d ? (c ? c + (c === 1 ? '<span class="mv"> move</span>' : '<span class="mv"> moves</span>') : 'Empty') : 'Rest'}</small></button>`; }).join('')}</div></section>
<section class="cfg-eq">${eqDd()}</section>
<section class="cfg-go"><span class="pbc-l">Need a head start?</span><button type="button" class="btn ghost" data-x="pb-fromauto">${I('athletic', 16)}Start from a generated plan</button></section></div>`;
      return;
    }
    const cat = P.CATS.find((c) => c.id === B.cat) || {}, split = P.SPLITS[B.split], cs = P.CAT[B.cat];
    el.innerHTML = `<div class="pbc"><div class="pbc-grid">${dd('cat', 'pb-cat', P.CATS.map((c) => [c.id, c.id, c.icon]), B.cat, 'Goal', { icon: true })}${dd('days', 'pb-days', [2, 3, 4, 5, 6].map((n) => [n, n + ' days a week']), B.days, 'Days')}${dd('level', 'pb-level', P.LEVELS.map((l) => [l, l]), B.level, 'Level')}
${dd('split', 'pb-split', cs.splits.map((id) => [id, P.SPLITS[id].name]), B.split, 'Split')}${dd('style', 'pb-style', P.STYLES.map(([v, t]) => [v, t]), B.style, 'Style')}${split.only ? '<div class="pbc-f"><span class="pbc-l">Equipment</span><p class="fine" style="margin:0;padding:10px 0">Bodyweight only</p></div>' : eqDd()}</div>
<p class="pbc-note">${esc((cat.blurb || '').replace(/\.?$/, '.'))}${split.note ? ' ' + esc(split.note) : ''}</p>
<div class="pbc-actions"><button type="button" class="btn hot sm" data-x="pb-gen">${I('swap', 16)}Generate plan</button></div></div>`;
  }

  function weekStrip() {
    return `<div class="week" role="tablist" aria-label="Week">${P.WK.map((w, i) => { const d = dayAt(i); return `<button type="button" role="tab" class="wk ${d ? '' : 'rest'}" data-x="pb-sel" data-v="${i}" aria-selected="${i === B.sel}"><b>${w}</b><span>${d ? esc(d.name) : 'Rest'}</span><em>${d ? d.items.length + ' ex' : ''}</em></button>`; }).join('')}</div>`;
  }
  function itemRow(it, di, i, n) {
    const x = exOf(it.n) || { m: '', e: 'none', l: '' }, canSwap = P.alternatives(EX, B.plan, B.plan.days.indexOf(dayAt(di)), i, { category: curCat() }).length > 0;
    const act = `<span class="it-act">${canSwap ? `<button type="button" class="ib" data-x="pb-swap" data-i="${i}" aria-label="Swap ${esc(it.n)} for another exercise" title="Swap">${I('swap', 17)}</button>` : ''}<button type="button" class="ib" data-x="pb-up" data-i="${i}" aria-label="Move up" title="Move up" ${i === 0 ? 'disabled' : ''}>${I('up', 17)}</button><button type="button" class="ib" data-x="pb-down" data-i="${i}" aria-label="Move down" title="Move down" ${i === n - 1 ? 'disabled' : ''}>${I('down', 17)}</button><button type="button" class="ib del" data-x="pb-rm" data-i="${i}" aria-label="Remove ${esc(it.n)}" title="Remove">${I('trash', 17)}</button></span>`;
    return `<li class="it" data-m="${esc(x.m)}"><div class="it-top"><span class="it-n">${i + 1}</span><span class="it-ic">${I(x.e, 24)}</span><span class="it-t"><b>${esc(it.n)}</b><small><i class="mdot" data-m="${esc(x.m)}"></i>${esc(x.m)} · ${esc(eqName(x.e))}</small></span>${act}</div>
<div class="it-fields"><label class="it-f f-s"><span>Sets</span><input class="in-s" type="number" min="1" max="10" inputmode="numeric" value="${it.s}" data-i="${i}"></label>
<label class="it-f f-r"><span>Reps</span><input class="in-r" maxlength="16" value="${esc(it.r)}" data-i="${i}" placeholder="8–12"></label>
<label class="it-f f-t"><span>Rest</span><input class="in-t" maxlength="20" value="${esc(it.t)}" data-i="${i}" placeholder="60 sec"></label></div></li>`;
  }
  function dayPanel() {
    const d = dayAt(B.sel), wd = P.WEEKDAYS[B.sel];
    if (!d) return `<div class="rest-card">${I('mobility', 30)}<h4>${wd} is a rest day</h4><p>Recovery counts as training.</p><button type="button" class="btn ghost" data-x="pb-train">${I('plus', 16)}Make it a training day</button></div>`;
    return `<div class="dp-head"><div><h4>${wd}</h4><input class="dname" maxlength="40" value="${esc(d.name)}" aria-label="Name for ${wd}"></div><button type="button" class="linkbtn" data-x="pb-rest">Make it a rest day</button></div>
<ol class="items">${d.items.map((it, i) => itemRow(it, B.sel, i, d.items.length)).join('')}</ol>
${d.items.length ? '' : '<p class="fine" style="margin:8px 0">No exercises yet.</p>'}
<button type="button" class="btn ${d.items.length ? 'ghost' : 'hot'}" data-x="pb-addex" ${d.items.length >= MAXI ? 'disabled' : ''}>${I('plus', 16)}Add exercise${d.items.length >= MAXI ? ' (day is full)' : ''}</button>`;
  }
  /* ---------- plan overview: totals and muscle balance, so the page is never an empty column ---------- */
  const restSec = (t) => { const n = String(t || '').match(/\d+/g); return n ? n.map(Number).reduce((a, b) => a + b, 0) / n.length : 60; };
  function stats(plan) {
    const mus = {}; let sets = 0, sec = 0;
    plan.days.forEach((d) => d.items.forEach((it) => { const x = exOf(it.n) || {}, s = +it.s || 0, m = x.m || 'Other'; sets += s; mus[m] = (mus[m] || 0) + s; sec += s * (40 + restSec(it.t)); }));
    return { sets, mus, mins: Math.round(sec / 60) };
  }
  const hm = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? (m % 60) + 'm' : ''}` : `${m}m`);
  function overview() {
    const c = P.count(B.plan), st = stats(B.plan), rows = Object.entries(st.mus).sort((a, b) => b[1] - a[1]), tot = st.sets || 1, per = c.days ? Math.round(st.mins / c.days) : 0;
    return `<div class="po-line"><span><b>${c.days}</b> day${c.days === 1 ? '' : 's'}</span><span><b>${c.items}</b> exercises</span><span><b>${st.sets}</b> sets</span><span><b>${hm(st.mins)}</b> a week${per ? ` · about ${per} min a session` : ''}</span></div>`;
  }
  function drawSide() {
    const el = $('pbSide'); if (!el) return; if (!B.plan) { el.innerHTML = ''; return; }
    const st = stats(B.plan), rows = Object.entries(st.mus).sort((a, b) => b[1] - a[1]), tot = st.sets || 1, top = rows[0];
    el.innerHTML = `<div class="ps-in"><div class="ps-head"><h3>Muscle balance</h3><p class="fine">Share of weekly sets</p></div>
${rows.length ? `<div class="ps-total"><b>${st.sets}</b><span>sets a week${top ? `<br>Most work: <em data-m="${esc(top[0])}">${esc(top[0])}</em>` : ''}</span></div>
<div class="po-bar" role="img" aria-label="Muscle balance">${rows.map(([m, n]) => `<i data-m="${esc(m)}" style="flex:${n}" title="${esc(m)}: ${n} sets"></i>`).join('')}</div>
<ul class="ps-list">${rows.map(([m, n]) => `<li data-m="${esc(m)}"><span class="ps-n"><i class="mdot"></i>${esc(m)}</span><span class="ps-b"><i style="width:${Math.round((100 * n) / tot)}%"></i></span><b>${Math.round((100 * n) / tot)}%</b></li>`).join('')}</ul>` : '<p class="fine ps-empty">Add exercises and the balance of muscles trained appears here.</p>'}</div>`;
  }
  function drawMain() {
    const el = $('pbMain'); if (!el) return; const c = P.count(B.plan);
    el.innerHTML = `${B.editId ? `<div class="pb-edit">${I('plan', 16)}Editing a saved plan <button type="button" class="linkbtn" data-x="pb-new">Start a new plan</button></div>` : ''}
<div class="pm-head"><label class="pm-name"><span class="sr">Plan name</span><input id="pbName" maxlength="60" value="${esc(B.name)}" placeholder="${esc(autoName())}"></label>
<div class="pm-actions">${B.mode === 'auto' ? `<button type="button" class="btn ghost sm" data-x="pb-gen">${I('swap', 16)}Shuffle</button>` : ''}<button type="button" class="btn ghost sm" data-x="pb-print">${I('print', 16)}Print</button><button type="button" class="btn hot" data-x="pb-save">${B.editId ? 'Save changes' : 'Save to my dashboard'}</button></div></div>
<div class="pm-chips">${B.mode === 'auto' ? `<span>${esc(B.cat)}</span><span>${esc(B.plan.split)}</span>` : '<span>Custom plan</span>'}</div>
${B.stale ? `<div class="pb-stale" role="status">You changed the options. <button type="button" class="linkbtn" data-x="pb-gen">Rebuild the plan</button> (your edits will be replaced).</div>` : ''}
<div class="pb-over" id="pbOver">${overview()}</div>${weekStrip()}<div class="day-panel" id="dayPanel">${dayPanel()}</div>`; drawSide();
  }
  const refreshDay = () => { drawSide(); const ov = $('pbOver'); if (ov) ov.innerHTML = overview(); const w = document.querySelector('.week'); if (w) w.outerHTML = weekStrip(); $('dayPanel').innerHTML = dayPanel(); const ch = document.querySelector('.pm-chips'); if (ch) { const c = P.count(B.plan); ch.innerHTML = `${B.mode === 'auto' ? `<span>${esc(B.cat)}</span><span>${esc(B.plan.split)}</span>` : '<span>Custom</span>'}<span>${c.days} training day${c.days === 1 ? '' : 's'}</span><span>${c.items} exercises</span>`; } };

  /* ---------- editing ---------- */
  const edit = () => { B.dirty = true; };
  function addTo(day, name) {
    const x = exOf(name); if (!x || day.items.length >= MAXI || day.items.some((i) => i.n === name)) return false;
    day.items.push({ n: name, ...P.scheme(B.plan.style, x) }); edit(); return true;
  }
  function ensureDay(d) { let day = dayAt(d); if (!day) { day = { d, name: 'Training day', items: [] }; B.plan.days.push(day); B.plan.days.sort((a, b) => a.d - b.d); edit(); } return day; }
  function confirmDlg(title, text, ok, fn) { CONFIRM = fn; dlg(`<h3>${esc(title)}</h3><p class="fine" style="margin:8px 0 16px">${esc(text)}</p><div class="row"><button class="btn hot" data-x="pb-yes">${esc(ok)}</button><button class="btn ghost" data-a="close">Cancel</button></div>`); }
  let CONFIRM = null;
  const guard = (fn, title, text, ok) => (B.dirty && itemsOf(B.plan) ? confirmDlg(title, text, ok, fn) : fn());

  /* ---------- saving, printing ---------- */
  function saveDialog(asNew) {
    needLogin(() => {
      const u = U(), first = !(u.plans && u.plans.length), name = (B.name || autoName()).slice(0, 60), editing = B.editId && !asNew;
      dlg(`<h3>${editing ? 'Save changes' : 'Save to your dashboard'}</h3><div class="sv-form"><label class="f">Plan name<input id="svName" maxlength="60" value="${esc(name)}"></label>
${first ? '' : `<label class="chk"><input type="checkbox" id="svActive" ${editing ? '' : 'checked'}> Make this my active plan (used for today's workout)</label>`}
<p class="err" id="svErr" role="alert"></p><div class="row"><button class="btn hot" type="button" data-x="pb-savego" id="svGo">Save</button><button type="button" class="btn ghost" data-a="close">Cancel</button></div></div>`);
      $('dlg').dataset.asNew = asNew ? '1' : '';
    });
  }
  async function doSave() {
    const name = $('svName').value.trim(), err = $('svErr'), btn = $('svGo'), editing = B.editId && !$('dlg').dataset.asNew; err.textContent = '';
    if (name.length < 2) { err.textContent = 'Give your plan a name.'; return; }
    const active = $('svActive') ? $('svActive').checked : true, p = B.plan;
    const body = { name, active, kind: B.mode === 'custom' || B.dirty ? 'custom' : 'generated', category: B.mode === 'auto' ? B.cat : B.savedCat || '', data: { split: p.split, level: p.level || B.level, style: p.style, equipment: p.equipment, days: p.days.filter((d) => d.items.length).map((d) => ({ d: d.d, name: d.name, items: d.items.map(({ n, s, r, t }) => ({ n, s, r, t })) })) } };
    btn.disabled = true; btn.textContent = 'Saving...';
    try {
      let st; if (editing) st = await api('PUT', `/training-plans/${B.editId}`, body); else { const r = await api('POST', '/training-plans', body); st = r.state; B.editId = r.id; }
      if (editing && active) st = await api('POST', `/training-plans/${B.editId}/activate`);
      window.RWsetState(st); B.name = name; B.dirty = false;
      dlg(`<div class="saved-ok">${I('check', 34)}<h3>Saved to your dashboard</h3><p class="fine">“${esc(name)}” is in My plans${active ? ' and is now your active plan' : ''}.</p><div class="row" style="justify-content:center"><button class="btn hot" data-x="pb-dash">View dashboard</button><button class="btn ghost" data-a="close">Keep editing</button></div></div>`);
      drawMain();
    } catch (e) { err.textContent = e.message || 'Could not save. Try again.'; btn.disabled = false; btn.textContent = 'Save'; }
  }
  const planView = (p) => `<div class="pv">${p.days.filter((d) => d.items.length).map((d) => `<section class="pv-day"><h5><b>${P.WEEKDAYS[d.d]}</b>${esc(d.name)}</h5><ol>${d.items.map((i) => `<li><span>${esc(i.n)}</span><em>${i.s} × ${esc(i.r)}${i.t ? ' · rest ' + esc(i.t) : ''}</em></li>`).join('')}</ol></section>`).join('')}</div>`;
  function printPlan(name, plan) {
    let s = $('printSheet'); if (!s) { s = document.createElement('div'); s.id = 'printSheet'; document.body.appendChild(s); }
    s.innerHTML = `<h1>${esc(name)}</h1><p class="fine">Repwise · ${P.count(plan).days} training days · ${P.count(plan).items} exercises</p>${planView(plan)}`;
    document.body.classList.add('printing-sheet'); window.addEventListener('afterprint', () => document.body.classList.remove('printing-sheet'), { once: true }); window.print();
  }

  /* ---------- from the library and dashboard ---------- */
  function addExercise(name) {
    if (locked()) return needMember();
    if (B.mode !== 'custom' && !(B.dirty && B.plan)) { B.mode = 'custom'; B.plan = P.blank(); B.name = ''; B.editId = null; B.sel = 0; }
    B.mode = 'custom'; if (!B.plan) B.plan = P.blank();
    const day = dayAt(B.sel) || (B.plan.days[0] || ensureDay(0)); B.sel = day.d;
    if (day.items.some((i) => i.n === name)) { toast(`Already in ${P.WEEKDAYS[day.d]}.`); return; }
    if (!addTo(day, name)) { toast(`${P.WEEKDAYS[day.d]} is full. Pick another day in the plan builder.`); return; }
    toast(`Added to ${P.WEEKDAYS[day.d]} in your plan.`);
  }
  function editSaved(id) {
    if (locked()) return needMember();
    const p = ((U() || {}).plans || []).find((x) => x.id === id); if (!p) return;
    Object.assign(B, { mode: 'custom', plan: { split: p.split, level: p.level, style: p.style, equipment: p.equipment.length ? p.equipment : FULL, days: clone(p.days) }, editId: id, name: p.name, savedCat: p.category, eq: p.equipment.length ? p.equipment : FULL, style: p.style, level: p.level || 'Intermediate', dirty: false, stale: false, sel: p.days.length ? p.days[0].d : 0 });
    window.RWnav.go('/plan');
  }
  const activePlan = (u) => (u.plans || []).find((p) => p.active);
  const todayBody = (u, idx, tk) => {
    const p = activePlan(u); if (!p) return null; const d = p.days.find((x) => x.d === idx);
    if (!d || !d.items.length) return `<div class="big">Rest day</div><p class="fine" style="margin:0">Recovery counts as training. Walk, stretch and sleep well.</p><p class="fine" style="margin:0">${esc(p.name)}</p>`;
    return `<div class="big">${esc(d.name)}</div><p class="fine" style="margin:0">${esc(p.name)}</p><ul>${d.items.map((i) => `<li>${esc(i.n)}<span>${i.s} × ${esc(i.r)}</span></li>`).join('')}</ul><div class="row"><button class="btn hot sm" data-x="to-timer">Start timer</button><button class="btn ghost sm" data-a="addday" data-k="${tk}">Log it</button></div>`;
  };
  const planned = (u) => { const p = activePlan(u); return p ? p.days.filter((d) => d.items.length).length : u.saved ? +u.saved.days || 0 : 0; };

  /* ---------- dashboard: My plans ---------- */
  function planCard(p) {
    const c = P.count(p), has = new Set(p.days.filter((d) => d.items.length).map((d) => d.d));
    return `<article class="pcard ${p.active ? 'active' : ''}" data-id="${p.id}"><div class="pc-top"><span class="tag">${p.kind === 'custom' ? 'Custom' : 'Generated'}</span>${p.category ? `<span class="tag">${esc(p.category)}</span>` : ''}${p.active ? '<span class="tag act">Active</span>' : ''}</div>
<h4>${esc(p.name)}</h4><p class="pc-meta">${c.days} days · ${c.items} exercises${p.split ? ' · ' + esc(p.split) : ''}</p>
<div class="pc-week" aria-label="Training days">${P.WK.map((w, i) => `<i class="${has.has(i) ? 'on' : ''}" title="${w}">${w[0]}</i>`).join('')}</div>
<div class="pc-act"><button type="button" class="chip" data-x="pl-view" data-id="${p.id}" aria-expanded="false">View</button><button type="button" class="chip" data-x="pl-edit" data-id="${p.id}">Edit</button>${p.active ? '' : `<button type="button" class="chip" data-x="pl-active" data-id="${p.id}">Set active</button>`}<button type="button" class="chip" data-x="pl-print" data-id="${p.id}">Print</button><button type="button" class="chip del" data-x="pl-del" data-id="${p.id}">Delete</button></div><div class="pview" hidden></div></article>`;
  }
  function plansCard(u) {
    const list = u.plans || [];
    return `<div class="card myplans" id="myPlans"><div class="mp-head"><h3>My plans</h3><a class="btn hot sm" href="/plan">${I('plus', 16)}New plan</a></div>
${list.length ? `<div class="mp-grid">${list.map(planCard).join('')}</div>` : `<p class="fine" style="margin:6px 0 14px">No saved plans yet. Generate one by category or build your own.</p>`}
${u.saved ? `<div class="mp-legacy"><h4>Earlier plan</h4><p class="fine">${esc(u.saved.split)}, ${esc(u.saved.days)} days a week.</p><div class="plan">${u.saved.html}</div><button class="chip" data-a="rmplan">Remove earlier plan</button></div>` : ''}</div>`;
  }
  function enhanceDash() {
    const el = $('dashBody'), u = U(); if (!el || !u || !u.plans) return;
    const card = [...el.querySelectorAll(':scope > .card')].find((c) => (c.querySelector(':scope > h3') || {}).textContent === 'My weekly plan');
    if (card) card.outerHTML = plansCard(u);
  }
  const _dash = dash; dash = function () { _dash(); enhanceDash(); };

  /* ---------- events ---------- */
  document.addEventListener('toggle', (e) => { const d = e.target; if (d.matches && d.matches('details.dd') && d.dataset.dd) { if (d.open) { B.dd = d.dataset.dd; document.querySelectorAll('details.dd[open]').forEach((o) => { if (o !== d) o.open = false; }); } else if (B.dd === d.dataset.dd) B.dd = null; } }, true);
  document.addEventListener('click', (e) => { if (!e.target.closest('details.dd')) document.querySelectorAll('details.dd[open]').forEach((o) => { o.open = false; }); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const o = document.querySelector('details.dd[open]'); if (o) { o.open = false; o.querySelector('summary').focus(); } } });
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-x]'); if (!el) return; const x = el.dataset.x, v = el.dataset.v, i = +el.dataset.i;
    if (!x.startsWith('pb-') && !x.startsWith('pl-')) return;
    if (['pb-daytog', 'pb-train', 'pb-rest', 'pb-addex', 'pb-swap', 'pb-up', 'pb-down', 'pb-rm'].includes(x) && locked()) return needMember(); // editing a plan by hand is the custom builder
    const day = dayAt(B.sel); if (['pb-cat', 'pb-split', 'pb-days', 'pb-level', 'pb-style', 'pb-preset'].includes(x)) B.dd = null;
    if (x === 'pb-mode') { if (v === B.mode) return; if (v === 'custom') { if (locked()) return needMember(); B.mode = 'custom'; show(); } else guard(() => { B.mode = 'auto'; B.editId = null; B.name = ''; regen(); show(); }, 'Replace your plan?', 'Switching to Generate for me builds a new plan and replaces your edits.', 'Replace'); }
    else if (x === 'pb-more') { B.more = !B.more; drawConfig(); }
    else if (x === 'pb-cat') { B.cat = v; const c = P.CAT[v]; B.style = c.style; if (!c.splits.includes(B.split)) B.split = c.splits[0]; changed(); }
    else if (x === 'pb-split') { B.split = v; changed(); }
    else if (x === 'pb-days') { B.days = +v; changed(); }
    else if (x === 'pb-level') { B.level = v; changed(); }
    else if (x === 'pb-style') { B.style = v; changed(); }
    else if (x === 'pb-preset') { B.eq = P.PRESETS.find(([n]) => n === v)[1].slice(); changed(); }
    else if (x === 'pb-eq') { B.eq = B.eq.includes(v) ? B.eq.filter((e2) => e2 !== v) : [...B.eq, v]; if (B.mode === 'auto') changed(); else drawConfig(); }
    else if (x === 'pb-gen') guard(() => { B.seed++; regen(); drawConfig(); drawMain(); if (matchMedia('(max-width: 900px)').matches) $('pbMain').scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 'Rebuild the plan?', 'This replaces the changes you made by hand.', 'Rebuild');
    else if (x === 'pb-sel') { B.sel = +v; refreshDay(); }
    else if (x === 'pb-daytog') { const d = +v, ex = dayAt(d); if (ex && ex.items.length) confirmDlg('Make it a rest day?', `This removes the ${ex.items.length} exercises on ${P.WEEKDAYS[d]}.`, 'Remove them', () => { B.plan.days = B.plan.days.filter((z) => z.d !== d); edit(); drawConfig(); drawMain(); $('dlg').close(); }); else { if (ex) B.plan.days = B.plan.days.filter((z) => z.d !== d); else ensureDay(d); B.sel = d; drawConfig(); drawMain(); } }
    else if (x === 'pb-fromauto') guard(() => { B.mode = 'auto'; B.editId = null; B.name = ''; regen(); show(); }, 'Replace your plan?', 'This builds a new generated plan you can then edit.', 'Replace');
    else if (x === 'pb-train') { ensureDay(B.sel); if (B.mode === 'custom') drawConfig(); refreshDay(); }
    else if (x === 'pb-rest') { const go = () => { B.plan.days = B.plan.days.filter((z) => z.d !== B.sel); edit(); if (B.mode === 'custom') drawConfig(); refreshDay(); }; if (day && day.items.length) confirmDlg('Make it a rest day?', `This removes the ${day.items.length} exercises on ${P.WEEKDAYS[B.sel]}.`, 'Remove them', () => { go(); $('dlg').close(); }); else go(); }
    else if (x === 'pb-addex') { const d = ensureDay(B.sel); window.RWlib.pick({ title: P.WEEKDAYS[B.sel], equipment: ['none', ...B.eq], has: (n) => d.items.some((z) => z.n === n), onAdd: (n) => { if (addTo(d, n)) refreshDay(); else toast('This day is full.'); } }); }
    else if (x === 'pb-swap') { const di = B.plan.days.indexOf(day); if (P.swap(EX, B.plan, di, i, undefined, curCat())) { edit(); refreshDay(); } else toast('No other exercise fits this slot.'); }
    else if (x === 'pb-up' && i > 0) { [day.items[i - 1], day.items[i]] = [day.items[i], day.items[i - 1]]; edit(); refreshDay(); }
    else if (x === 'pb-down' && i < day.items.length - 1) { [day.items[i + 1], day.items[i]] = [day.items[i], day.items[i + 1]]; edit(); refreshDay(); }
    else if (x === 'pb-rm') { day.items.splice(i, 1); edit(); refreshDay(); }
    else if (x === 'pb-new') guard(() => { Object.assign(B, { mode: 'auto', editId: null, name: '', savedCat: '' }); regen(); show(); }, 'Start a new plan?', 'Unsaved changes will be lost.', 'Start new');
    else if (x === 'pb-save') saveDialog(false);
    else if (x === 'pb-savego') doSave();
    else if (x === 'pb-dash') { $('dlg').close(); window.RWnav.go('/dashboard?tab=plans'); }
    else if (x === 'pb-yes') { const f = CONFIRM; CONFIRM = null; if ($('dlg').open) $('dlg').close(); if (f) f(); }
    else if (x === 'pb-print') printPlan(B.name || autoName(), B.plan);
    else if (x === 'pl-view') { const card = el.closest('.pcard'), box = card.querySelector('.pview'), p = U().plans.find((z) => z.id === +el.dataset.id); const open = box.hidden; box.hidden = !open; box.innerHTML = open ? planView(p) : ''; el.setAttribute('aria-expanded', String(open)); el.textContent = open ? 'Hide' : 'View'; }
    else if (x === 'pl-edit') editSaved(+el.dataset.id);
    else if (x === 'pl-print') { const p = U().plans.find((z) => z.id === +el.dataset.id); printPlan(p.name, p); }
    else if (x === 'pl-active') api('POST', `/training-plans/${el.dataset.id}/activate`).then((s) => { window.RWsetState(s); toast('Active plan updated.'); }).catch((er) => toast(er.message));
    else if (x === 'pl-del') { const p = U().plans.find((z) => z.id === +el.dataset.id); confirmDlg('Delete this plan?', `“${p.name}” will be removed from your dashboard.`, 'Delete', () => api('DELETE', `/training-plans/${p.id}`).then((s) => { window.RWsetState(s); toast('Plan deleted.'); }).catch((er) => toast(er.message))); }
  });
  document.addEventListener('input', (e) => {
    const t = e.target, day = dayAt(B.sel);
    if (t.id === 'pbName') { B.name = t.value; return; }
    if (!day) return;
    if (locked() && t.closest('#dayPanel')) { needMember(); refreshDay(); return; }
    if (t.classList.contains('dname')) { day.name = t.value; edit(); const w = document.querySelector(`.wk[data-v="${B.sel}"] span`); if (w) w.textContent = t.value || 'Training day'; }
    else if (t.classList.contains('in-s')) { day.items[+t.dataset.i].s = Math.max(1, Math.min(10, parseInt(t.value, 10) || 1)); edit(); const ov = $('pbOver'); if (ov) ov.innerHTML = overview(); }
    else if (t.classList.contains('in-r')) { day.items[+t.dataset.i].r = t.value; edit(); }
    else if (t.classList.contains('in-t')) { day.items[+t.dataset.i].t = t.value; edit(); }
  });
  document.addEventListener('keydown', (e) => { if (e.target.id === 'svName' && e.key === 'Enter') { e.preventDefault(); doSave(); } });
  window.addEventListener('rw:page', (e) => { if (e.detail.page === 'plan') show(); else if (e.detail.page === 'dashboard') enhanceDash(); });

  window.RWtrain = { addExercise, draftCount: () => (B.plan && (B.mode === 'custom' || B.dirty) ? itemsOf(B.plan) : 0), todayBody, planned, edit: editSaved };
  if (window.RWnav.current() === 'plan') show();
})();
