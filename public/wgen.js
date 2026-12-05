/* Repwise Workout generator: builds a plan from the real exercise library, lets you edit it, then saves it as a normal plan.
   Plans can be sent to a coach for approval and sessions can be marked complete (which logs a workout and your lifts). */
(() => {
  'use strict';
  const { esc, api, busy, spinner, errBox, gateHtml, aiStatus, usageLine, aiBanner, fmtDate, todayIso } = window.RWai;
  const $ = (i) => document.getElementById(i);
  const WK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const S = { trainer: null, opts: null, form: { mode: 'plan', goal: 'Hypertrophy', level: 'Beginner', days: 3, durationMin: 45, equipment: ['none', 'dumbbell'], muscles: [], preferences: '', restrictions: '', useAi: true }, gen: null, alts: null, review: null, plans: [], err: '', msg: '', status: null, loading: false, genBusy: false, rvBusy: false, saved: null, open: null, rev: {}, view: 'build', sel: 0, editForm: false };
  const here = () => document.body.dataset.page === 'wgen';
  const app = () => $('wgenApp');
  const STATUS = { none: '', pending: 'Waiting for coach', approved: 'Coach approved', changes_requested: 'Coach asked for changes' };

  function formHtml() {
    const o = S.opts, f = S.form; if (!o) return '';
    const sel = (id, list, v, lab) => `<label class="ai-field">${lab}<select id="${id}">${list.map((x) => `<option ${String(x) === String(v) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
    return `<section class="card ai-card"><div class="chips" role="group" aria-label="What to build"><button class="chip" data-wg="mode" data-v="plan" aria-pressed="${f.mode === 'plan'}">Weekly plan</button><button class="chip" data-wg="mode" data-v="session" aria-pressed="${f.mode === 'session'}">Single session</button></div>
<div class="ai-grid">${sel('wgGoal', o.categories, f.goal, 'Goal')}${sel('wgLevel', o.levels, f.level, 'Level')}${f.mode === 'plan' ? sel('wgDays', o.days, f.days, 'Days per week') : ''}${sel('wgDur', o.durations, f.durationMin, 'Minutes per session')}</div>
<div class="wg-more">${S.moreOpts ? `<fieldset class="chips eq" style="border:0;padding:0;margin:0"><legend class="fine">Equipment</legend>${o.equipment.map((e) => `<label class="chk"><input type="checkbox" data-wg="eq" value="${e.id}" ${f.equipment.includes(e.id) ? 'checked' : ''}>${esc(e.label)}</label>`).join('')}</fieldset>
${f.mode === 'session' ? `<fieldset class="chips eq" style="border:0;padding:0;margin:12px 0 0"><legend class="fine">Focus muscles</legend>${o.muscles.map((m) => `<label class="chk"><input type="checkbox" data-wg="mu" value="${m}" ${f.muscles.includes(m) ? 'checked' : ''}>${m}</label>`).join('')}</fieldset>` : ''}
<div class="ai-grid" style="margin-top:12px"><label class="ai-field">Injuries to avoid<input id="wgRes" maxlength="300" value="${esc(f.restrictions)}" placeholder="e.g. sore knees"></label><label class="ai-field">Preferences<input id="wgPref" maxlength="300" value="${esc(f.preferences)}" placeholder="e.g. short rests"></label></div>
<label class="chk" style="margin-top:10px"><input type="checkbox" id="wgAi" ${f.useAi ? 'checked' : ''} ${S.status && !S.status.available ? 'disabled' : ''}>Use AI (otherwise the built-in builder is used)</label>` : ''}</div>
<div class="ai-row" style="margin-top:12px">${S.gen ? '<button class="btn ghost" data-wg="cancelform">Back to plan</button>' : ''}<button class="btn ghost" data-wg="moreopts" aria-expanded="${!!S.moreOpts}">${S.moreOpts ? 'Fewer options' : 'More options'}</button><button class="btn hot" data-wg="gen" ${S.genBusy ? 'disabled' : ''}>${S.genBusy ? 'Building…' : 'Generate'}</button><span class="ai-meta">${esc(usageLine(S.status && S.status.usage))}</span></div></section>`;
  }
  function dayHtml(d, di) {
    const mins = (S.gen.days.find((x) => x.d === d.d) || {}).minutes;
    return `<div class="wg-day"><div class="wg-dh"><h4>${WK[d.d]} · ${esc(d.name)}</h4><span class="ai-tag est">${mins ? '~' + mins + ' min' : d.items.length + ' exercises'}</span></div>${d.items.map((it, ii) => { const open = S.alts && S.alts.di === di && S.alts.ii === ii; return `<div class="wg-ex"><span class="wg-n">${ii + 1}</span><div class="wg-t"><b>${esc(it.n)}</b>${open ? `<small>${S.alts.loading ? 'Finding alternatives…' : S.alts.list.length ? 'Replace with:' : 'No alternatives for your equipment and level.'}</small>` : ''}</div>
<div class="nums"><label class="it-f"><span>Sets</span><input type="number" min="1" max="10" value="${it.s}" data-wg="s" data-di="${di}" data-ii="${ii}" aria-label="Sets for ${esc(it.n)}"></label><label class="it-f"><span>Reps</span><input value="${esc(it.r)}" maxlength="10" data-wg="r" data-di="${di}" data-ii="${ii}" aria-label="Reps for ${esc(it.n)}"></label><label class="it-f"><span>Rest</span><input value="${esc(it.t)}" maxlength="10" data-wg="t" data-di="${di}" data-ii="${ii}" aria-label="Rest for ${esc(it.n)}"></label></div>
<span class="acts"><button class="btn ghost sm" data-wg="alt" data-di="${di}" data-ii="${ii}">Replace</button><button class="btn ghost sm danger" data-wg="rm" data-di="${di}" data-ii="${ii}" aria-label="Remove ${esc(it.n)}">Remove</button></span>${open && !S.alts.loading ? `<div class="alts">${S.alts.list.map((a2) => `<button class="chip" data-wg="swap" data-di="${di}" data-ii="${ii}" data-n="${esc(a2.name)}">${esc(a2.name)}</button>`).join('')}</div>` : ''}</div>`; }).join('')}</div>`;
  }
  const planStats = (days) => ({ days: days.length, ex: days.reduce((n, x) => n + x.items.length, 0), sets: days.reduce((n, x) => n + x.items.reduce((m, i) => m + (+i.s || 0), 0), 0) });
  function summaryBar() {
    const f = S.form, eq = (S.opts ? S.opts.equipment : []).filter((e) => f.equipment.includes(e.id)).map((e) => e.label);
    return `<div class="wg-sum"><div class="wg-sum-t"><span class="ai-tag ok">${esc(f.mode === 'plan' ? 'Weekly plan' : 'Single session')}</span><b>${esc(f.goal)}</b><span>${esc(f.level)}</span>${f.mode === 'plan' ? `<span>${f.days} days</span>` : ''}<span>${f.durationMin} min</span><span class="ai-meta">${esc(eq.join(', '))}</span></div><div class="ai-row"><button class="btn ghost sm" data-wg="editform">Edit settings</button><button class="btn sm" data-wg="gen" ${S.genBusy ? 'disabled' : ''}>Regenerate</button></div></div>`;
  }
  function previewHtml() {
    const g = S.gen; if (!g) return '';
    const p = g.plan, rv = S.review, days = p.data.days, st = planStats(days), sel = Math.min(S.sel, days.length - 1), mins = (g.days || []).reduce((n, x) => n + (x.minutes || 0), 0);
    return `<section class="card ai-card wg-prev" id="wgPrev"><div class="wg-ph"><div><h3>${esc(p.name)}</h3><p class="ai-meta">${esc(g.summary || '')}</p></div><span class="ai-tag ${g.fallback ? 'est' : 'ok'}">${p.source === 'ai' ? 'AI-assisted' : 'Rules builder'}</span></div>
<div class="wg-tiles"><div class="tile t1"><span>Training days</span><b>${st.days}</b></div><div class="tile t2"><span>Exercises</span><b>${st.ex}</b></div><div class="tile t3"><span>Total sets</span><b>${st.sets}</b></div><div class="tile t4"><span>Minutes</span><b>${mins || '–'}</b></div></div>
${g.fallback ? `<div class="banner ai-note"><p>${esc(g.fallback)}</p></div>` : ''}${(g.filters || []).length ? `<p class="ai-meta">Applied: ${g.filters.map(esc).join(', ')}</p>` : ''}${(g.notes || []).map((n) => `<p class="ai-meta">• ${esc(n)}</p>`).join('')}
${days.length > 1 ? `<div class="wg-days" role="tablist" aria-label="Training days">${days.map((d, i) => `<button role="tab" class="wg-dtab" data-wg="day" data-v="${i}" aria-selected="${i === sel}"><b>${WK[d.d].slice(0, 3)}</b><span>${esc(d.name)}</span></button>`).join('')}</div>` : ''}
<div class="wg-daybox">${dayHtml(days[sel], sel)}</div>
<p class="ai-meta">Every exercise comes from the Repwise exercise library. Edit anything before saving.</p>
${rv ? `<div class="review-box" role="status"><p><b>${esc(rv.review.verdict)}</b></p>${[['Strengths', rv.review.strengths], ['Concerns', rv.review.concerns]].map(([t, l]) => (l && l.length ? `<h4>${t}</h4><ul>${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '')).join('')}${(rv.review.suggestions || []).length ? `<h4>Suggestions</h4><ul>${rv.review.suggestions.map((s) => `<li>${esc(s.action)} ${esc(s.exercise || '')}${s.replacement ? ` → ${esc(s.replacement)}` : ''}: ${esc(s.why || '')}</li>`).join('')}</ul>` : ''}${rv.notice ? `<p class="ai-meta">${esc(rv.notice)}</p>` : ''}</div>` : ''}
<div class="wg-actions"><button class="btn hot" data-wg="save-active">Save and make active</button><button class="btn" data-wg="save">Save as my plan</button><button class="btn ghost" data-wg="pdf" title="Download this plan as a PDF"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0l-5-5m5 5l5-5M4 21h16"/></svg>Download PDF</button><button class="btn ghost" data-wg="review" ${S.rvBusy || (S.status && !S.status.available) ? 'disabled' : ''}>${S.rvBusy ? 'Reviewing…' : 'Review with AI'}</button></div>
<p class="ai-disc">${esc(g.disclaimer || 'General training suggestion, not medical advice.')}</p></section>`;
  }
  function pdfOf(name, sub, days, extra = []) {
    const st = planStats(days), blocks = [{ type: 'tiles', items: [['Training days', String(st.days), 'amber'], ['Exercises', String(st.ex), 'teal'], ['Total sets', String(st.sets), 'violet'], ['Plan', 'Active', 'sky']].slice(0, 3) }];
    days.forEach((d, i) => blocks.push({ type: 'h', t: `${WK[d.d]} · ${d.name}`, c: ['violet', 'teal', 'amber', 'sky', 'rose', 'green'][i % 6], r: `${d.items.length} exercises` }, { type: 'table', c: ['violet', 'teal', 'amber', 'sky', 'rose', 'green'][i % 6], head: ['Exercise', 'Sets', 'Reps', 'Rest'], cols: [0.55, 0.11, 0.17, 0.17], rows: d.items.map((x) => [x.n, String(x.s), String(x.r), String(x.t)]) }));
    extra.forEach((t) => blocks.push({ type: 'p', t, color: '#667085' }));
    window.RWpdf.document({ title: name, subtitle: sub, blocks }).save(`repwise-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.pdf`);
  }
  function plansHtml() {
    const mine = S.plans.filter((p) => p.source === 'ai' || p.source === 'rules');
    return `<section class="card ai-card"><h3 style="margin-top:0">My generated plans</h3>${mine.length ? mine.map((p) => `<div class="food-row" style="grid-template-columns:minmax(0,1fr) auto"><span><b>${esc(p.name)}</b> ${p.active ? '<span class="ai-tag ok">active</span>' : ''} ${p.approval && p.approval !== 'none' ? `<span class="ai-tag ${p.approval === 'approved' ? 'ok' : 'est'}">${STATUS[p.approval]}</span>` : ''}<small>${esc(p.category)} · ${p.source === 'ai' ? 'AI-assisted' : 'rules'}${p.approvalNote ? ` · Coach note: ${esc(p.approvalNote)}` : ''}</small></span><span class="ai-row"><button class="btn ghost sm" data-wg="dlplan" data-id="${p.id}" title="Download as PDF">PDF</button><button class="btn ghost sm" data-wg="manage" data-id="${p.id}">${S.open === p.id ? 'Close' : 'Manage'}</button></span></div>${S.open === p.id ? manage(p) : ''}`).join('') : '<p class="ai-meta">Plans you generate and save show up here and on your dashboard.</p>'}</section>`;
  }
  const isStaff = () => { const u = typeof U === "function" && U(); return !!u && u.role && u.role !== 'member'; };
  function trainerHtml() {
    if (!isStaff() || !S.trainer) return '';
    const rows = S.trainer;
    return `<section class="card ai-card"><h3 style="margin-top:0">Plans waiting for your review</h3>${rows.length ? rows.map((r) => `<div class="review-box"><p><b>${esc(r.name)}</b> from ${esc(r.member)} <span class="ai-tag ${r.status === 'approved' ? 'ok' : 'est'}">${esc(STATUS[r.status] || r.status)}</span> <span class="ai-tag">${r.source === 'ai' ? 'AI-assisted' : esc(r.source)}</span></p>${r.plan.days.map((d) => `<p class="ai-meta"><b>${WK[d.d]} · ${esc(d.name)}</b>: ${d.items.map((i) => `${esc(i.n)} ${i.s}×${esc(i.r)}`).join(', ')}</p>`).join('')}${r.note ? `<p class="ai-meta">Your note: ${esc(r.note)}</p>` : ''}${r.status === 'pending' ? `<label class="ai-field">Note to member<input id="tn${r.id}" maxlength="500" placeholder="Required if you ask for changes"></label><div class="ai-row" style="margin-top:8px"><button class="btn sm" data-wg="tdec" data-d="approved" data-id="${r.id}">Approve</button><button class="btn ghost sm" data-wg="tdec" data-d="changes_requested" data-id="${r.id}">Request changes</button></div>` : ''}</div>`).join('') : '<p class="ai-meta">No plan reviews right now.</p>'}<p class="ai-disc">Only plans from your own clients appear here. Members' email and phone are never shown.</p></section>`;
  }
  function manage(p) {
    const r = S.rev[p.id] || {}, days = p.days || [];
    return `<div class="review-box"><div class="ai-row"><label class="ai-field" style="flex-direction:row;align-items:center">Mark session complete <select id="cmpDay${p.id}">${days.filter((d) => d.items && d.items.length).map((d) => `<option value="${d.d}">${WK[d.d]} · ${esc(d.name)}</option>`).join('')}</select></label><label class="ai-field" style="flex-direction:row;align-items:center">Minutes <input id="cmpMin${p.id}" type="number" min="5" max="300" value="45" style="width:80px"></label><button class="btn sm" data-wg="complete" data-id="${p.id}">Complete today</button></div>
<p class="ai-meta">This logs a workout for today so your streak and dashboard update.</p><h4 style="margin:14px 0 6px">Coach approval</h4>${!r.loaded ? `<button class="btn ghost sm" data-wg="revload" data-id="${p.id}">Check approval options</button>` : p.approval === 'pending' ? `<p>Waiting for ${esc(r.coach ? r.coach.name : 'your coach')}.</p><button class="btn ghost sm" data-wg="revcancel" data-id="${p.id}">Withdraw request</button>` : r.trainers && r.trainers.length ? `<div class="ai-row"><select id="rvCoach${p.id}" aria-label="Coach">${r.trainers.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select><button class="btn sm" data-wg="reqrev" data-id="${p.id}">Ask coach to review</button></div>` : '<p class="ai-meta">You can ask a coach to review a plan after you book a session with them or are assigned to them.</p>'}</div>`;
  }
  function buildView() {
    if (S.gen && !S.editForm) return `${summaryBar()}${S.genBusy ? spinner('Building your workout…') : previewHtml()}`;
    return `${formHtml()}${S.genBusy ? spinner('Building your workout…') : ''}`;
  }
  function draw() {
    const el = app(); if (!el || !here()) return;
    if (!window.RWai.loggedIn()) { el.innerHTML = gateHtml('the workout generator'); return; }
    const mine = S.plans.filter((p) => p.source === 'ai' || p.source === 'rules').length, tabs = [['build', 'Build', ''], ['plans', 'My plans', mine ? `<em>${mine}</em>` : ''], ...(isStaff() && S.trainer ? [['review', 'Review queue', S.trainer.length ? `<em>${S.trainer.length}</em>` : '']] : [])];
    el.innerHTML = `${aiBanner(S.status)}${S.err ? errBox(S.err) : ''}${S.msg ? `<div class="banner ai-note" role="status"><p>${esc(S.msg)}</p></div>` : ''}<div class="ai-tabs2" role="tablist" aria-label="Workout generator sections">${tabs.map(([id, l, bd]) => `<button role="tab" class="t-${id}" data-wg="view" data-v="${id}" aria-selected="${S.view === id}">${l}${bd}</button>`).join('')}</div>
${S.loading ? spinner() : `<div class="ai-pane" role="tabpanel">${S.view === 'build' ? buildView() : S.view === 'plans' ? plansHtml() : trainerHtml()}</div>`}`;
  }
  async function load() {
    if (!window.RWai.loggedIn()) return draw();
    S.loading = !S.opts; S.err = ''; draw();
    try { const [st, o] = await Promise.all([aiStatus(true), S.opts || api('GET', '/workout/options')]); S.status = st; S.opts = o; if (!st.available) S.form.useAi = false; S.plans = (U() || {}).plans || []; if (isStaff()) S.trainer = (await api('GET', '/trainer/plan-reviews')).rows; } catch (e) { S.err = e.message; }
    S.loading = false; draw();
  }
  const syncForm = () => { const v = (i) => ($(i) || {}).value; const f = S.form; if ($('wgGoal')) { f.goal = v('wgGoal'); f.level = v('wgLevel'); f.durationMin = +v('wgDur'); if ($('wgDays')) f.days = +v('wgDays'); if ($('wgRes')) { f.restrictions = v('wgRes') || ''; f.preferences = v('wgPref') || ''; f.useAi = !!$('wgAi').checked; } } };
  const refreshPlans = () => { S.plans = (U() || {}).plans || []; };
  const done = async (fn) => { S.err = ''; S.msg = ''; try { await fn(); } catch (e) { S.err = e.message; } refreshPlans(); draw(); };
  const save = (active) => done(async () => {
    const p = S.gen.plan, r = await api('POST', '/training-plans', { name: p.name, kind: 'generated', category: p.category, data: p.data, source: p.source === 'ai' ? 'ai' : 'rules', active });
    window.RWsetState(r.state); S.msg = `Saved "${p.name}"${active ? ' and made it your active plan' : ''}. It also appears on your dashboard.`; S.gen = null; S.review = null; S.view = 'plans'; S.editForm = false;
  });

  document.addEventListener('change', (e) => {
    const el = e.target; if (!app() || !app().contains(el)) return; const k = el.dataset.wg;
    if (k === 'eq' || k === 'mu') { const list = k === 'eq' ? S.form.equipment : S.form.muscles, v = el.value, i = list.indexOf(v); if (el.checked && i < 0) list.push(v); if (!el.checked && i >= 0) list.splice(i, 1); }
    else if (k === 's' || k === 'r' || k === 't') { const it = S.gen.plan.data.days[+el.dataset.di].items[+el.dataset.ii]; if (k === 's') it.s = Math.min(10, Math.max(1, +el.value || it.s)); else it[k] = el.value.trim().slice(0, 10) || it[k]; S.review = null; }
    else if (el.id && el.id.startsWith('wg')) syncForm();
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-wg]'); if (!b || !app() || !app().contains(b) || b.tagName === 'INPUT') return; const k = b.dataset.wg, di = +b.dataset.di, ii = +b.dataset.ii, id = +b.dataset.id;
    if (k === 'moreopts') { syncForm(); S.moreOpts = !S.moreOpts; draw(); }
    else if (k === 'view') { S.view = b.dataset.v; draw(); }
    else if (k === 'day') { S.sel = +b.dataset.v; draw(); }
    else if (k === 'editform') { S.editForm = true; draw(); }
    else if (k === 'cancelform') { syncForm(); S.editForm = false; draw(); }
    else if (k === 'pdf') { const p = S.gen.plan; pdfOf(p.name, `${S.form.goal} · ${S.form.level} · ${p.data.days.length} day${p.data.days.length === 1 ? '' : 's'}`, p.data.days, [S.gen.disclaimer || 'General training suggestion, not medical advice.']); }
    else if (k === 'dlplan') { const p = S.plans.find((x) => x.id === id); if (p && p.days) pdfOf(p.name, `${p.category || 'Training plan'}`, p.days.filter((d) => d.items && d.items.length)); }
    else if (k === 'mode') { syncForm(); S.form.mode = b.dataset.v; draw(); }
    else if (k === 'gen') {
      syncForm(); const f = S.form; if (!f.equipment.length) { S.err = 'Choose at least one kind of equipment.'; draw(); return; }
      S.genBusy = true; S.gen = null; S.review = null; S.alts = null; S.err = ''; S.msg = ''; S.sel = 0; S.editForm = false; draw();
      api('POST', '/ai/workout/generate', { mode: f.mode, goal: f.goal, level: f.level, days: f.days, durationMin: f.durationMin, equipment: f.equipment, muscles: f.muscles, preferences: f.preferences, restrictions: f.restrictions, useAi: f.useAi })
        .then(async (g) => { S.gen = g; S.editForm = false; S.status = await aiStatus(true); }).catch((er) => { S.err = er.message; S.editForm = true; }).finally(() => { S.genBusy = false; draw(); const p = $('wgPrev'); if (p) p.scrollIntoView({ block: 'nearest' }); });
    }
    else if (k === 'alt') {
      const day = S.gen.plan.data.days[di], it = day.items[ii]; S.alts = { di, ii, loading: true, list: [] }; draw();
      api('POST', '/workout/alternatives', { name: it.n, level: S.gen.plan.data.level, equipment: S.gen.plan.data.equipment, restrictions: S.form.restrictions, inDay: day.items.map((x) => x.n) })
        .then((r) => { S.alts.list = r.alternatives; }).catch((er) => { S.err = er.message; S.alts = null; }).finally(() => { if (S.alts) S.alts.loading = false; draw(); });
    }
    else if (k === 'swap') { S.gen.plan.data.days[di].items[ii].n = b.dataset.n; S.alts = null; S.review = null; draw(); }
    else if (k === 'rm') { const day = S.gen.plan.data.days[di]; if (day.items.length <= 1) { S.err = 'A training day needs at least one exercise. Remove the day by choosing fewer days per week.'; draw(); return; } day.items.splice(ii, 1); S.alts = null; S.review = null; draw(); }
    else if (k === 'save') save(false); else if (k === 'save-active') save(true);
    else if (k === 'review') { S.rvBusy = true; S.err = ''; draw(); api('POST', '/ai/workout/review', { plan: S.gen.plan.data, level: S.gen.plan.data.level }).then(async (r) => { S.review = r; S.status = await aiStatus(true); }).catch((er) => { S.err = er.message; }).finally(() => { S.rvBusy = false; draw(); }); }
    else if (k === 'tdec') done(async () => { await api('POST', `/trainer/plan-reviews/${id}`, { decision: b.dataset.d, note: ($('tn' + id) || {}).value || '' }); S.trainer = (await api('GET', '/trainer/plan-reviews')).rows; S.msg = b.dataset.d === 'approved' ? 'Plan approved.' : 'Changes requested.'; });
    else if (k === 'manage') { S.open = S.open === id ? null : id; draw(); }
    else if (k === 'revload') done(async () => { S.rev[id] = { ...(await api('GET', `/training-plans/${id}/review`)), loaded: true }; });
    else if (k === 'reqrev') done(async () => { const r = await api('POST', `/training-plans/${id}/request-review`, { coachId: $('rvCoach' + id).value }); window.RWsetState(r); S.rev[id] = { ...(await api('GET', `/training-plans/${id}/review`)), loaded: true }; S.msg = 'Sent to your coach for review.'; });
    else if (k === 'revcancel') done(async () => { window.RWsetState(await api('DELETE', `/training-plans/${id}/request-review`)); S.rev[id] = { ...(await api('GET', `/training-plans/${id}/review`)), loaded: true }; S.msg = 'Review request withdrawn.'; });
    else if (k === 'complete') done(async () => { const r = await api('POST', `/training-plans/${id}/complete`, { day: +$('cmpDay' + id).value, minutes: +$('cmpMin' + id).value, d: todayIso() }); window.RWsetState(r); S.msg = 'Session logged. Nice work.'; });
  });
  window.addEventListener('rw:page', () => { if (here()) load(); });
  window.addEventListener('rw:auth', () => { S.gen = null; S.rev = {}; if (here()) load(); });
  if (here()) load();
})();
