/* Repwise offers: the shared checkout for events and training programs, the Coaching sub-sections (Coaches | Training programs),
   the programs list and detail, and the "My events and programs" card on the dashboard.
   Prices and enrolment are decided by the server; this file only shows them and starts the payment. */
(() => {
  'use strict';
  const $ = (i) => document.getElementById(i);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const api = (m, p, b) => window.RWcall(m, p, b);
  const rupee = (n) => '₹' + Number(n).toLocaleString('en-IN');
  const svg = (d, s = 16) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = { cal: svg('<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M8 2.5v4M16 2.5v4M3 10h18"/>'), repeat: svg('<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>'),
    user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>'), check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 15), lock: svg('<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    pin: svg('<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'), video: svg('<rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10.5l5-3v9l-5-3"/>') };
  const ARROW = '<svg class="arr" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const day = (ymd) => new Date(ymd + 'T00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const mondayAfterToday = () => { const d = new Date(), add = ((8 - d.getDay()) % 7) || 7; d.setDate(d.getDate() + add); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  let MODE = null; api('GET', '/coaching/config').then((c) => { MODE = c.payments; }).catch(() => {});

  /* ================= checkout (events and programs) ================= */
  let CO = null;
  window.RWcheckout = (o) => {
    CO = o;
    const disabled = MODE === 'none', label = MODE === 'mock' ? `Pay ${rupee(o.payInr ?? o.priceInr)} (test mode, no money moves)` : disabled ? 'Payments are not available yet' : `Pay ${rupee(o.payInr ?? o.priceInr)} securely`;
    const save = o.priceInr > (o.payInr ?? o.priceInr);
    dlg(`<div class="co"><p class="co-kind">${esc(o.kindLabel || 'Checkout')}</p><div class="co-item">${o.image ? `<img src="${esc(o.image)}" alt="" width="96" height="72">` : ''}<div><b>${esc(o.title)}</b>${(o.lines || []).map((l) => `<small>${esc(l)}</small>`).join('')}</div></div>
<dl class="co-rows"><dt>Price</dt><dd>${rupee(o.priceInr)}</dd>${save ? `<dt>Member discount</dt><dd class="good">−${rupee(o.priceInr - o.payInr)}</dd>` : ''}<dt>Total</dt><dd><b>${rupee(o.payInr ?? o.priceInr)}</b></dd></dl>
${o.note ? `<p class="fine">${esc(o.note)}</p>` : ''}<p class="fine">${IC.lock} Payment is handled by Razorpay. Repwise never sees or stores your card, UPI or bank details. You are registered only after the payment is confirmed.</p>
<p class="err" id="coErr" role="alert"></p><div class="row"><button class="btn hot" data-o="co-pay" ${disabled ? 'disabled' : ''}>${label}</button><button class="btn ghost" data-a="close">Not now</button></div></div>`);
  };
  async function pay(btn) {
    const o = CO; if (!o) return; const err = $('coErr'); btn.disabled = true; btn.textContent = 'Processing payment...'; err.textContent = '';
    try {
      const r0 = await api('POST', '/payments/orders', o.order); let v = { orderId: r0.orderId, method: 'Online' };
      if (r0.provider === 'razorpay') { $('dlg').close(); v = { ...v, ...(await window.RWrzp(r0)) }; } else v.mock = true;
      const r = await api('POST', '/payments/verify', v); window.RWsetState(r.state);
      dlg(receipt(esc(o.success), r.receipt.amount, r.receipt.method, r.receipt.ref) + `<button class="btn ghost wide" style="margin-top:10px" data-o="go" data-href="/dashboard">See it on my dashboard</button>`);
      toast('Payment confirmed.'); CO = null; if (o.after) o.after(r.state);
    } catch (x) { if ($('dlg').open) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Try again'; } else toast(x.message); }
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-o=co-pay]'); if (b) { e.preventDefault(); pay(b); } });

  document.addEventListener('click', (e) => { const b = e.target.closest('[data-fx=toggle]'); if (!b) return; const side = b.closest('.fx').querySelector('.fx-side'), on = side.classList.toggle('open'); b.setAttribute('aria-expanded', String(on)); });

  /* ================= coaching sub-sections ================= */
  const T = { tab: 'coaches' };
  function setTab(t, focus) {
    T.tab = t === 'programs' ? 'programs' : 'coaches';
    document.querySelectorAll('[data-o=ct]').forEach((b) => { const on = b.dataset.v === T.tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
    const c = $('coachPanel'), p = $('programs'); if (c) c.hidden = T.tab !== 'coaches'; if (p) p.hidden = T.tab !== 'programs';
    if (T.tab === 'programs') loadPrograms();
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-o=ct]'); if (!b) return; setTab(b.dataset.v);
    const u = new URL(location.href); u.hash = b.dataset.v === 'programs' ? '#programs' : ''; history.replaceState(null, '', u.pathname + u.search + u.hash);
  });
  document.addEventListener('keydown', (e) => { const b = e.target.closest && e.target.closest('[data-o=ct]'); if (!b || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); setTab(T.tab === 'coaches' ? 'programs' : 'coaches', true); });
  window.addEventListener('rw:page', (e) => { if (e.detail.page === 'coaching') setTab(location.hash === '#programs' ? 'programs' : T.tab); });
  window.addEventListener('hashchange', () => { if (document.body.dataset.page === 'coaching') setTab(location.hash === '#programs' ? 'programs' : 'coaches'); });
  // A coach picked from a program page (or anywhere else) always shows the coaches tab so the booking panel is visible.
  document.addEventListener('click', (e) => { if (e.target.closest('[data-a=pick]')) setTab('coaches'); }, true);

  /* ================= programs ================= */
  const P = { list: null, fail: false, goals: new Set(), level: 'Any', maxWeeks: 12, sort: 'rec' };
  const pic = (p, cls = '') => `<img class="${cls}" src="${esc(p.image)}" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='/img/programs/${esc(p.slug)}.svg'">`;
  const FLAME = svg('<path d="M12 2c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .2 1.5 1 2 2 2-1-3 0-6 1-8z"/>', 17), CLOCK = svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 17);
  const pcard = (p, u) => `<article class="fx-card c-${esc(p.accent)}">${pic(p)}<button class="fx-hit" data-o="pg-open" data-slug="${esc(p.slug)}" aria-label="${esc(p.title)}: view details"></button>
<span class="fx-tag">${esc(p.goal)}</span>${p.enrolled ? `<span class="fx-tag r ok">${IC.check} Enrolled</span>` : `<span class="fx-tag r">${esc(p.level)}</span>`}
<div class="fx-in"><h3 class="fx-title">${esc(p.title)}</h3><p class="fx-sum">${esc(p.summary)}</p>
<ul class="fx-meta"><li>${CLOCK}${p.weeks} weeks</li><li>${FLAME}${p.sessionsPerWeek}× a week</li>${p.coach ? `<li>${IC.user}${esc(p.coach.name)}</li>` : ''}<li class="fx-price">${p.enrolled ? 'View' : u && p.discountPct ? `<s>${rupee(p.priceInr)}</s> ${rupee(p.youPayInr)}` : rupee(p.priceInr)}</li></ul></div></article>`;
  const SORTS = { rec: 'Most popular', low: 'Price: low to high', short: 'Shortest first' };
  function gridPrograms() {
    const g = $('pgxGrid'); if (!g || !P.list) return; const u = U();
    let l = P.list.filter((p) => (!P.goals.size || P.goals.has(p.goal)) && (P.level === 'Any' || p.level === P.level) && p.weeks <= P.maxWeeks);
    if (P.sort === 'low') l = [...l].sort((a, b) => a.priceInr - b.priceInr); else if (P.sort === 'short') l = [...l].sort((a, b) => a.weeks - b.weeks);
    $('pgxCount').textContent = `${l.length} program${l.length === 1 ? '' : 's'} for you`;
    g.innerHTML = l.map((p) => pcard(p, u)).join('') || '<div class="empty" style="grid-column:1/-1"><b>No programs match these filters</b><button class="btn ghost sm" data-o="pg-reset">Clear filters</button></div>';
  }
  function drawPrograms() {
    const el = $('programsApp'); if (!el) return;
    if (P.fail) { el.innerHTML = `<div class="banner" role="alert"><p>We could not load the training programs.</p><button class="btn ghost sm" data-o="pg-retry">Try again</button></div>`; return; }
    if (!P.list) { el.innerHTML = '<div class="fx-grid"><div class="ev-skel"></div><div class="ev-skel"></div></div>'; return; }
    const goals = [...new Set(P.list.map((p) => p.goal))], levels = ['Any', ...new Set(P.list.map((p) => p.level))], wk = Math.max(...P.list.map((p) => p.weeks)), wmin = Math.min(...P.list.map((p) => p.weeks));
    P.maxWeeks = Math.min(Math.max(P.maxWeeks, wmin), wk);
    el.innerHTML = `<div class="fx"><aside class="fx-side" aria-label="Filter programs">
<fieldset class="fx-box"><legend>Goal</legend>${goals.map((g) => `<label class="fx-opt"><input type="checkbox" data-o="pg-goal" value="${esc(g)}" ${P.goals.has(g) ? 'checked' : ''}><span>${esc(g)}</span></label>`).join('')}</fieldset>
<fieldset class="fx-box"><legend>Level</legend>${levels.map((l) => `<label class="fx-opt"><input type="radio" name="pgLevel" data-o="pg-level" value="${esc(l)}" ${P.level === l ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</fieldset>
<fieldset class="fx-box"><legend>Length</legend><input type="range" class="fx-range" data-o="pg-weeks" min="${wmin}" max="${wk}" step="1" value="${P.maxWeeks}" aria-label="Longest program, in weeks"><div class="fx-scale"><span>${wmin}</span><b id="pgWk">Up to ${P.maxWeeks} weeks</b><span>${wk}</span></div></fieldset></aside>
<div><div class="fx-head"><h3 id="pgxCount" aria-live="polite"></h3><button type="button" class="fx-toggle" data-fx="toggle" aria-expanded="false">Filters</button><label class="fx-sort"><span class="sr">Sort by</span><select data-o="pg-sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${P.sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
<div class="fx-grid" id="pgxGrid"></div></div></div>`;
    gridPrograms();
  }
  async function loadPrograms(force) {
    if (P.list && !force) return drawPrograms();
    P.fail = false; P.list = null; drawPrograms();
    try { P.list = (await api('GET', '/programs')).programs; } catch { P.fail = true; } drawPrograms();
  }
  const bodyHtml = (t) => String(t || '').split(/\n{2,}/).map((blk) => { const lines = blk.split('\n'); return lines.every((l) => /^- /.test(l)) ? `<ul>${lines.map((l) => `<li>${esc(l.slice(2))}</li>`).join('')}</ul>` : `<p>${esc(blk)}</p>`; }).join('');
  async function openProgram(slug) {
    let p; try { p = (await api('GET', '/programs/' + encodeURIComponent(slug))).program; } catch (er) { toast(er.message); return; }
    const u = U(), paying = u ? p.youPayInr : p.priceInr, off = u && p.discountPct;
    dlg(`<div class="pg-dlg c-${esc(p.accent)}"><div class="pg-dimg">${pic(p)}<span class="pg-level">${esc(p.level)}</span></div><h3>${esc(p.title)}</h3>
<ul class="pg-meta"><li>${IC.cal}${p.weeks} weeks</li><li>${IC.repeat}${p.sessionsPerWeek} sessions a week</li><li>${esc(p.goal)}</li>${p.coach ? `<li>${IC.user}Coach ${esc(p.coach.name)}</li>` : ''}</ul>
<div class="prose pg-body">${bodyHtml(p.body)}</div>
<div class="pg-buy"><div><b class="pg-big">${off ? `<s>${rupee(p.priceInr)}</s> ` : ''}${rupee(paying)}</b><small>${off ? `Includes your ${p.discountPct}% member discount.` : u ? 'One payment, no subscription.' : `One payment. Pro members pay ${rupee(p.memberPriceInr)}.`}</small></div>
${p.enrolled ? `<button class="btn ghost" data-o="go" data-href="/dashboard">${IC.check}You are enrolled. Open dashboard</button>` : `<button class="btn hot" data-o="pg-buy" data-slug="${esc(p.slug)}">Enrol and pay${ARROW}</button>`}</div>
<p class="fine">${p.enrolled ? '' : `Your program starts on <b>${day(mondayAfterToday())}</b>. ${u ? '' : 'You will create a free account first (20 seconds). '}`}Training programs are general fitness coaching, not medical advice. <button class="linkbtn" data-a="close">Close</button></p></div>`);
    P.cur = p;
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-o]'); if (!b) return; const k = b.dataset.o;
    if (k === 'go') { $('dlg').close(); if (window.RWnav) window.RWnav.go(b.dataset.href); }
    else if (k === 'pg-open') openProgram(b.dataset.slug);
    else if (k === 'pg-reset') { P.goals.clear(); P.level = 'Any'; P.maxWeeks = 99; drawPrograms(); }
    else if (k === 'pg-retry') loadPrograms(true);
    else if (k === 'pg-buy') {
      const slug = b.dataset.slug;
      needLogin(async () => { // the price can differ after logging in (member discount), so ask the server again
        let p; try { p = (await api('GET', '/programs/' + encodeURIComponent(slug))).program; } catch (er) { toast(er.message); return; }
        if (p.enrolled) { toast('You are already enrolled in this program.'); return; }
        window.RWcheckout({ kindLabel: 'Training program', title: p.title, image: p.image, lines: [`${p.weeks} weeks · ${p.sessionsPerWeek} sessions a week`, `Starts ${day(mondayAfterToday())}`], priceInr: p.priceInr, payInr: p.youPayInr,
          order: { kind: 'program', slug: p.slug }, success: `You are enrolled in ${p.title}. It starts on ${day(mondayAfterToday())}; you will find it on your dashboard.`, after: () => loadPrograms(true) });
      });
    }
  });
  document.addEventListener('change', (e) => { const t = e.target, k = t.dataset && t.dataset.o; if (!k || !k.startsWith('pg-')) return;
    if (k === 'pg-goal') { t.checked ? P.goals.add(t.value) : P.goals.delete(t.value); } else if (k === 'pg-level') P.level = t.value; else if (k === 'pg-sort') P.sort = t.value; gridPrograms(); });
  document.addEventListener('input', (e) => { const t = e.target; if (t.dataset && t.dataset.o === 'pg-weeks') { P.maxWeeks = +t.value; const l = $('pgWk'); if (l) l.textContent = `Up to ${P.maxWeeks} weeks`; t.style.setProperty('--v', (100 * (t.value - t.min)) / (t.max - t.min) + '%'); gridPrograms(); } });
  window.addEventListener('rw:user', () => { if (P.list) { P.list = null; if (T.tab === 'programs') loadPrograms(); } });

  /* ================= dashboard: my events and programs ================= */
  const progress = (p) => {
    const start = new Date(p.startsOn + 'T00:00'), now = new Date(), days = Math.floor((now - start) / 864e5);
    if (days < 0) return { text: `Starts ${day(p.startsOn)}`, pct: 0, state: 'soon' };
    const wk = Math.floor(days / 7) + 1; if (wk > p.weeks) return { text: 'Completed', pct: 100, state: 'done' };
    return { text: `Week ${wk} of ${p.weeks}`, pct: Math.round(((wk - 1) / p.weeks) * 100), state: 'on' };
  };
  const evWhen = (iso) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const inDays = (iso) => { const t = new Date(iso), n = new Date(), d = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5); return d <= 0 ? (t - n < 0 ? 'Happening now' : 'Today') : d === 1 ? 'Tomorrow' : `In ${d} days`; };
  const evCard = (e, i) => { const d = new Date(e.startsAt), mins = e.durationMin ? `${e.durationMin} min` : '';
    return `<a class="my-ev c-${esc(e.accent)}${i === 0 ? ' next' : ''}" href="/events/${esc(e.slug)}"><span class="my-date" aria-hidden="true"><b>${d.getDate()}</b><i>${d.toLocaleString('en-IN', { month: 'short' })}</i></span>
<span class="my-ev-body">${i === 0 ? '<em class="my-next">Next up</em>' : ''}<b>${esc(e.title)}</b><small>${d.toLocaleString('en-IN', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}${mins ? ' · ' + mins : ''}</small>
<span class="my-tags"><span class="my-tag when">${inDays(e.startsAt)}</span><span class="my-tag">${e.mode === 'online' ? 'Online' : 'In person'}</span>${e.priceInr ? '<span class="my-tag">Paid</span>' : '<span class="my-tag">Free</span>'}</span></span><i class="my-go" aria-hidden="true">${ARROW}</i></a>`; };
  const prCard = (p) => { const g = progress(p), spw = Math.max(1, p.spw || 1), dots = Array.from({ length: Math.min(p.weeks, 12) }, (_, k) => { const done = g.state === 'done' || (g.state === 'on' && k < Math.round((g.pct / 100) * Math.min(p.weeks, 12))); return `<i class="${done ? 'on' : ''}"></i>`; }).join('');
    return `<a class="my-prog c-${esc(p.accent)}" href="/coaching#programs"><img src="${esc(p.image)}" alt="" width="120" height="80" loading="lazy"><div><span class="my-state ${g.state}">${esc(g.text)}</span><b>${esc(p.title)}</b>
<small>${p.coach ? 'Coach ' + esc(p.coach) + ' · ' : ''}${esc(p.level || '')}${p.level ? ' · ' : ''}${spw} session${spw > 1 ? 's' : ''} a week</small>
<div class="my-bar" role="img" aria-label="${esc(g.text)}, ${g.pct}% complete"><i style="width:${g.pct}%"></i></div><div class="my-dots" aria-hidden="true">${dots}<em>${g.pct}%</em></div></div></a>`; };
  const emptyBox = (t, a, href, label) => `<div class="my-empty"><p>${t}</p><a class="btn ghost sm" href="${href}">${label}</a></div>`;
  function mineCard(u) {
    const ev = u.myEvents || [], pr = u.myPrograms || [], act = pr.filter((p) => progress(p).state !== 'done').length;
    const evs = ev.length ? ev.slice(0, 4).map(evCard).join('') + (ev.length > 4 ? `<a class="my-more" href="/events">View all ${ev.length} events</a>` : '') : emptyBox('No upcoming events yet. Workshops, meetups and challenges you join will show up here.', '', '/events', 'Browse events');
    const prs = pr.length ? pr.map(prCard).join('') : emptyBox('You are not on a training program yet. Pick one with a coach and track your weeks here.', '', '/coaching#programs', 'See programs');
    return `<div class="card mydash" id="myOffers" data-panel="offers"><div class="mp-head"><div><h3>My events &amp; programs</h3><p class="fine">${ev.length} upcoming event${ev.length === 1 ? '' : 's'} · ${act} active program${act === 1 ? '' : 's'}</p></div><span class="mp-act"><a class="btn ghost sm" href="/events">Find events</a> <a class="btn hot sm" href="/coaching#programs">Find programs</a></span></div>
<div class="my-cols"><section class="my-col" aria-labelledby="myEvH"><h4 id="myEvH">Upcoming events <span>${ev.length}</span></h4>${evs}</section><section class="my-col" aria-labelledby="myPrH"><h4 id="myPrH">Training programs <span>${pr.length}</span></h4>${prs}</section></div></div>`;
  }
  function enhanceDash() {
    const el = $('dashBody'), u = U(); if (!el || !u || el.querySelector('#myOffers')) return;
    const html = mineCard(u), anchor = el.querySelector('#myPlans') || [...el.querySelectorAll(':scope > .card')].pop();
    if (anchor) anchor.insertAdjacentHTML('beforebegin', html); else el.insertAdjacentHTML('beforeend', html);
  }
  const _dash = dash; dash = function () { _dash(); enhanceDash(); };
  window.addEventListener('rw:page', (e) => { if (e.detail.page === 'dashboard') { const el = $('dashBody'); if (el && U() && !el.querySelector('#myOffers')) enhanceDash(); } });
  setTab(location.hash === '#programs' && /^\/coaching/.test(location.pathname) ? 'programs' : 'coaches');
})();
