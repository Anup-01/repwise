/* Repwise exercise library: category, muscle, equipment and level filters, four exercises per page with arrows,
   a how-to dialog, and the picker the plan builder uses to add exercises. Shares globals with the page (EX, EQ, dlg, toast, demo). */
(() => {
  'use strict';
  const $ = (i) => document.getElementById(i);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const I = (n, s, c) => window.RWI.i(n, s, c);
  const PER = 4, REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
  const MUSCLES = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core', 'Calves', 'Full Body', 'Mobility', 'Conditioning'];
  const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
  const eqName = (e) => (typeof EQ !== 'undefined' && EQ[e]) || e;
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const ready = () => typeof EX !== 'undefined' && EX.length && EX.some((x) => x.c);
  const cats = () => window.RWPlan.CATS;

  const LB = { q: '', cat: 'All', m: 'All', e: 'All', l: 'All', page: 0, dir: 'next', built: false };

  function filter(f, list = EX) {
    const nq = norm(f.q);
    return list.filter((x) => (f.cat === 'All' || (x.c || []).includes(f.cat)) && (f.m === 'All' || x.m === f.m) && (f.e === 'All' || x.e === f.e) && (f.l === 'All' || x.l === f.l)
      && (!nq || norm(x.n).includes(nq) || norm(x.m).includes(nq) || norm(x.t).includes(nq)));
  }
  const media = (x) => `<div class="xmedia" data-m="${esc(x.m)}"><span class="xlv lv-${esc(x.l)}">${esc(x.l)}</span>${typeof demoState === 'function' && demoState(x) !== 'ok' ? '<span class="xlock" title="Demo video locked at your level">Video locked</span>' : ''}${I(x.e, 54)}<span class="xeq">${esc(eqName(x.e))}</span></div>`;

  /* ---------- the library page ---------- */
  function build() {
    const app = $('libApp'); if (!app) return;
    app.innerHTML = `<div class="lib">
<div class="lib-top"><label class="searchbox">${I('search', 20)}<input id="lbQ" type="search" placeholder="Search ${EX.length} exercises" aria-label="Search exercises" autocomplete="off" value="${esc(LB.q)}"></label>
<div class="lib-sels"><select data-lbsel="cat" id="lbCats" aria-label="Category"></select><select data-lbsel="m" id="lbMuscles" aria-label="Muscle"></select><select data-lbsel="e" id="lbEquip" aria-label="Equipment"></select><select data-lbsel="l" id="lbLevel" aria-label="Level"></select></div></div>
<div class="lib-bar" id="lbBar"></div><div class="lib-grid" id="lbGrid" role="list"></div><div class="lib-pager" id="lbPager"></div></div>`;
    LB.built = true;
  }
  const pill = (x, v, label, on, extra = '') => `<button type="button" class="pill" data-x="${x}" data-v="${esc(v)}" aria-pressed="${on}">${label}${extra}</button>`;
  function drawFilters() {
    const count = (c) => EX.filter((x) => (x.c || []).includes(c)).length, opt = (v, label, cur) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${label}</option>`;
    $('lbCats').innerHTML = opt('All', 'All categories', LB.cat) + cats().map((c) => opt(c.id, `${esc(c.id)} (${count(c.id)})`, LB.cat)).join('');
    $('lbMuscles').innerHTML = opt('All', 'All muscles', LB.m) + MUSCLES.map((m) => opt(m, m, LB.m)).join('');
    $('lbEquip').innerHTML = opt('All', 'All equipment', LB.e) + window.RWPlan.EQUIP.map(([id, n]) => opt(id, esc(n), LB.e)).join('');
    $('lbLevel').innerHTML = opt('All', 'All levels', LB.l) + LEVELS.map((x) => opt(x, x, LB.l)).join('');
  }
  function card(x) {
    return `<article class="xcard" role="listitem" data-m="${esc(x.m)}">${media(x)}<div class="xbody">
<div class="xcats">${(x.c || []).slice(0, 2).map((c) => `<span>${esc(c)}</span>`).join('')}</div><h3>${esc(x.n)}</h3>
<p class="xmeta"><i class="mdot" data-m="${esc(x.m)}"></i>${esc(x.m)} · ${esc(eqName(x.e))}</p><p class="xtrain">${esc(x.t)}</p>
<div class="xact"><button type="button" class="btn ghost sm" data-x="lb-open" data-n="${esc(x.n)}">How to</button><button type="button" class="btn sm" data-x="lb-add" data-n="${esc(x.n)}">${I('plus', 15)}Add to plan</button></div></div></article>`;
  }
  function draw() {
    if (!$('lbGrid')) return;
    const r = filter(LB), pages = Math.max(1, Math.ceil(r.length / PER)); LB.page = Math.max(0, Math.min(LB.page, pages - 1));
    const a = LB.page * PER, shown = r.slice(a, a + PER), dirty = LB.q || LB.cat !== 'All' || LB.m !== 'All' || LB.e !== 'All' || LB.l !== 'All';
    const draft = window.RWtrain && window.RWtrain.draftCount();
    $('lbBar').innerHTML = `<p class="lib-count" role="status">${r.length ? `Showing <b>${a + 1}–${a + shown.length}</b> of <b>${r.length}</b> exercises` : 'No exercises'}</p>
${draft ? `<a class="draft-pill" href="/plan" data-draft>${I('plan', 16)}Your plan: ${draft} exercise${draft === 1 ? '' : 's'}</a>` : ''}
${dirty ? '<button type="button" class="linkbtn" data-x="lb-clear">Clear filters</button>' : ''}
<span class="lib-arrows">${arrow('lb-prev', 'left', 'Previous exercises', LB.page === 0)}${arrow('lb-next', 'right', 'Next exercises', LB.page >= pages - 1)}</span>`;
    $('lbGrid').className = 'lib-grid ' + (REDUCED.matches ? '' : 'slide-' + LB.dir);
    $('lbGrid').innerHTML = shown.length ? shown.map(card).join('') : `<div class="empty" style="grid-column:1/-1"><b>No exercises match</b>Try a different word or clear a filter.<br><button class="btn ghost" data-x="lb-clear">Clear filters</button></div>`;
    $('lbPager').innerHTML = pages > 1 ? `${arrow('lb-prev', 'left', 'Previous exercises', LB.page === 0)}<div class="pg"><span>Page ${LB.page + 1} of ${pages}</span><div class="pbar" aria-hidden="true"><b style="width:${((LB.page + 1) / pages) * 100}%"></b></div></div>${arrow('lb-next', 'right', 'Next exercises', LB.page >= pages - 1)}` : '';
  }
  const arrow = (x, icon, label, off) => `<button type="button" class="arrow" data-x="${x}" aria-label="${label}" ${off ? 'disabled' : ''}>${I(icon, 20)}</button>`;
  function show() {
    const app = $('libApp'); if (!app) return;
    if (!ready()) { app.innerHTML = '<div class="lib-grid"><div class="card"><div class="sk h"></div><div class="sk t"></div></div><div class="card"><div class="sk h"></div><div class="sk t"></div></div><div class="card"><div class="sk h"></div><div class="sk t"></div></div><div class="card"><div class="sk h"></div><div class="sk t"></div></div></div>'; LB.built = false; return; }
    if (!LB.built || !$('lbGrid')) build();
    drawFilters(); draw();
  }
  window.RWlibRefresh = () => { if (window.RWnav && window.RWnav.current() === 'exercises') show(); if (window.RWplansRefresh) window.RWplansRefresh(); };
  document.addEventListener('change', (e) => { const k = e.target.dataset && e.target.dataset.lbsel; if (k) setFilter(k, e.target.value); });
  const turn = (n) => { const pages = Math.max(1, Math.ceil(filter(LB).length / PER)), nx = Math.max(0, Math.min(pages - 1, LB.page + n)); if (nx === LB.page) return; LB.dir = n > 0 ? 'next' : 'prev'; LB.page = nx; draw(); };
  const setFilter = (k, v) => { LB[k] = v; LB.page = 0; LB.dir = 'next'; drawFilters(); draw(); };

  /* ---------- how-to dialog ---------- */
  function detail(name) {
    const x = EX.find((e) => e.n === name); if (!x) return;
    dlg(`<div class="xdetail" data-m="${esc(x.m)}">${media(x)}<h3>${esc(x.n)}</h3>
<div class="tags"><span class="tag">${esc(x.m)}</span><span class="tag">${esc(eqName(x.e))}</span>${(x.c || []).map((c) => `<span class="tag">${esc(c)}</span>`).join('')}</div>
<h4>How to</h4><p>${esc(x.h)}</p><h4>Trains</h4><p>${esc(x.t)}</p>${typeof demo === 'function' ? demo(x) : ''}
<div class="row" style="margin-top:16px"><button class="btn hot" data-x="lb-add" data-n="${esc(x.n)}">${I('plus', 16)}Add to my plan</button><button class="btn ghost" data-a="close">Close</button></div></div>`);
  }

  /* ---------- picker used by the plan builder ---------- */
  const PK = { q: '', cat: 'All', m: 'All', page: 0, o: null };
  function pickerList() {
    const eq = new Set(PK.o.equipment), list = EX.filter((x) => eq.has(x.e)), r = filter({ q: PK.q, cat: PK.cat, m: PK.m, e: 'All', l: 'All' }, list), pages = Math.max(1, Math.ceil(r.length / PER));
    PK.page = Math.max(0, Math.min(PK.page, pages - 1)); const a = PK.page * PER, shown = r.slice(a, a + PER);
    $('pkList').innerHTML = shown.length ? shown.map((x) => { const has = PK.o.has(x.n); return `<div class="pk-row" data-m="${esc(x.m)}"><span class="pk-ic">${I(x.e, 26)}</span><span class="pk-t"><b>${esc(x.n)}</b><small>${esc(x.m)} · ${esc(eqName(x.e))} · ${esc(x.l)}</small></span>
<button type="button" class="btn sm ${has ? 'ghost' : ''}" data-x="pk-add" data-n="${esc(x.n)}" ${has ? 'disabled' : ''}>${has ? I('check', 15) + 'Added' : I('plus', 15) + 'Add'}</button></div>`; }).join('') : '<p class="fine" style="padding:18px 4px">No exercises match. Try another word, muscle or category.</p>';
    $('pkPager').innerHTML = `<span class="fine">${r.length ? `${a + 1}–${a + shown.length} of ${r.length}` : '0 results'}</span><span class="lib-arrows">${arrow('pk-prev', 'left', 'Previous', PK.page === 0)}${arrow('pk-next', 'right', 'Next', PK.page >= pages - 1)}</span>`;
  }
  function pick(o) {
    PK.o = o; PK.q = ''; PK.page = 0; PK.cat = 'All'; PK.m = o.muscle && MUSCLES.includes(o.muscle) ? o.muscle : 'All';
    dlg(`<div class="picker"><div class="pk-head"><h3>Add to ${esc(o.title)}</h3><button type="button" class="arrow" data-a="close" aria-label="Close">${I('close', 18)}</button></div>
<label class="searchbox">${I('search', 20)}<input id="pkQ" type="search" placeholder="Search exercises" aria-label="Search exercises" autocomplete="off"></label>
<div class="pk-filters"><label class="f">Category<select id="pkCat"><option value="All">All categories</option>${cats().map((c) => `<option>${esc(c.id)}</option>`).join('')}</select></label>
<label class="f">Muscle<select id="pkM"><option value="All">All muscles</option>${MUSCLES.map((m) => `<option ${m === PK.m ? 'selected' : ''}>${m}</option>`).join('')}</select></label></div>
<div id="pkList"></div><div class="pk-pager" id="pkPager"></div></div>`);
    pickerList();
  }

  /* ---------- events ---------- */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-x]'); if (!el) return; const x = el.dataset.x, v = el.dataset.v;
    if (x === 'lb-cat') setFilter('cat', v); else if (x === 'lb-m') setFilter('m', v); else if (x === 'lb-e') setFilter('e', v); else if (x === 'lb-l') setFilter('l', v);
    else if (x === 'lb-next') turn(1); else if (x === 'lb-prev') turn(-1);
    else if (x === 'lb-clear') { Object.assign(LB, { q: '', cat: 'All', m: 'All', e: 'All', l: 'All', page: 0 }); const q = $('lbQ'); if (q) q.value = ''; drawFilters(); draw(); }
    else if (x === 'lb-open') detail(el.dataset.n);
    else if (x === 'lb-add') { if (window.RWtrain) { window.RWtrain.addExercise(el.dataset.n); if ($('dlg').open) $('dlg').close(); draw(); } }
    else if (x === 'pk-next') { PK.page++; pickerList(); } else if (x === 'pk-prev') { PK.page--; pickerList(); }
    else if (x === 'pk-add') { PK.o.onAdd(el.dataset.n); pickerList(); }
  });
  let t1; document.addEventListener('input', (e) => {
    if (e.target.id === 'lbQ') { clearTimeout(t1); t1 = setTimeout(() => { LB.q = e.target.value; LB.page = 0; LB.dir = 'next'; draw(); }, 120); }
    else if (e.target.id === 'pkQ') { PK.q = e.target.value; PK.page = 0; pickerList(); }
  });
  document.addEventListener('change', (e) => { if (e.target.id === 'pkCat') { PK.cat = e.target.value; PK.page = 0; pickerList(); } else if (e.target.id === 'pkM') { PK.m = e.target.value; PK.page = 0; pickerList(); } });
  document.addEventListener('keydown', (e) => {
    if (window.RWnav.current() !== 'exercises' || !(e.key === 'ArrowRight' || e.key === 'ArrowLeft') || e.target.closest('input,select,textarea,dialog')) return;
    turn(e.key === 'ArrowRight' ? 1 : -1);
  });
  let sx = null;
  document.addEventListener('touchstart', (e) => { sx = e.target.closest('#lbGrid') ? e.touches[0].clientX : null; }, { passive: true });
  document.addEventListener('touchend', (e) => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 60) turn(dx < 0 ? 1 : -1); }, { passive: true });
  window.addEventListener('rw:page', (e) => { if (e.detail.page === 'exercises') show(); });
  window.RWlib = { pick, refresh: show, filter };
  if (window.RWnav && window.RWnav.current() === 'exercises') show();
})();
