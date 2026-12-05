/* Repwise pages: dedicated URLs (/templates, /coaching, /pricing, /dashboard, /messages), the workout templates page
   (what-to-expect videos and a four-at-a-time carousel) and the coach showcase.
   The server sends the same page shell for each of these URLs; this file shows the right section and keeps the address bar,
   the Back button and the navigation highlight in step. Loads after foundation.js and shares its globals (COACH, dlg, U, ...). */
(() => {
  'use strict';
  const $ = (i) => document.getElementById(i);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const api = (m, p, b) => window.RWcall(m, p, b);
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');

  /* ================= router ================= */
  const PATHS = { '/plan': 'plan', '/exercises': 'exercises', '/templates': 'templates', '/coaching': 'coaching', '/pricing': 'pricing', '/dashboard': 'dashboard', '/messages': 'messages', '/ai-coach': 'aicoach', '/progress/insights': 'insights', '/nutrition': 'nutrition', '/workout-generator': 'wgen', '/events': 'events' };
  const URLS = { plan: '/plan', exercises: '/exercises', templates: '/templates', coaching: '/coaching', pricing: '/pricing', dashboard: '/dashboard', messages: '/messages', aicoach: '/ai-coach', insights: '/progress/insights', nutrition: '/nutrition', wgen: '/workout-generator', events: '/events' };
  const LEGACY = { plan: '/plan', library: '/exercises', exercises: '/exercises', previews: '/templates', templates: '/templates', coaching: '/coaching', pricing: '/pricing', dashboard: '/dashboard', messages: '/messages' }; // old #anchors
  const TITLES = { plan: 'Plan builder – Repwise', exercises: 'Exercise library – Repwise', home: 'Repwise – Workouts that fit your week', templates: 'Workout templates – Repwise', coaching: 'Personal coaching – Repwise', pricing: 'Plans and pricing – Repwise', dashboard: 'My dashboard – Repwise', messages: 'Messages – Repwise', aicoach: 'AI Coach – Repwise', insights: 'Progress insights – Repwise', nutrition: 'Nutrition – Repwise', wgen: 'Workout generator – Repwise', events: 'Events – Repwise', event: 'Event – Repwise' };
  const TAB = { plan: 'plan', exercises: 'library', home: 'top', templates: 'plan', coaching: 'coaching', pricing: 'coaching', dashboard: 'dashboard', messages: 'dashboard', aicoach: 'dashboard', insights: 'dashboard', nutrition: 'dashboard', wgen: 'plan', events: 'events', event: 'events' };
  const AIP = ['aicoach', 'insights', 'nutrition', 'wgen'];
  const pageOf = (p) => PATHS[p.replace(/(.)\/$/, '$1')] || (/^\/events\/[^/]+\/?$/.test(p) ? 'event' : 'home');
  const current = () => document.body.dataset.page || 'home';

  function show(page, scroll = true) {
    document.body.dataset.page = page; document.title = TITLES[page];
    document.querySelectorAll('header nav a[data-route]').forEach((a) => { const on = a.dataset.route === page || (a.dataset.route === 'ai' && AIP.includes(page)); a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    document.querySelectorAll('.aitabs a').forEach((a) => a.classList.toggle('on', a.dataset.ai === page));
    document.querySelectorAll('#tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.t === TAB[page]));
    if (scroll) window.scrollTo(0, 0);
    window.dispatchEvent(new CustomEvent('rw:page', { detail: { page } }));
  }
  function go(url, hash = '') {
    const u = new URL(url, location.origin), page = pageOf(u.pathname);
    history.pushState(null, '', u.pathname + u.search + hash); show(page, !hash);
    if (hash) requestAnimationFrame(() => { const el = $(hash.slice(1)); if (el) el.scrollIntoView(); });
  }
  window.RWnav = { go, current };

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]'); if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    const href = a.getAttribute('href');
    if (href.startsWith('#')) {
      const id = href.slice(1);
      if (LEGACY[id]) { e.preventDefault(); go(LEGACY[id]); }
      else if (id && current() !== 'home' && $(id)) { e.preventDefault(); go('/', href); } // a home-page section, from a dedicated page
      return;
    }
    let u; try { u = new URL(href, location.href); } catch { return; }
    if (u.origin !== location.origin || u.hash) return;
    if (pageOf(u.pathname) !== 'home' || (u.pathname === '/' && current() !== 'home')) { e.preventDefault(); go(u.pathname + u.search); }
  });
  window.addEventListener('popstate', () => show(pageOf(location.pathname), false));
  if (location.pathname === '/' && LEGACY[location.hash.slice(1)]) history.replaceState(null, '', LEGACY[location.hash.slice(1)]); // /#coaching → /coaching
  show(pageOf(location.pathname), false);

  /* ================= workout templates ================= */
  const VIDEOS = [
    { src: '/videos/expect-1.mp4', poster: '/videos/expect-1.jpg', title: 'Pick a template that fits your week', note: 'Filter by goal and level, then open any session.', len: '0:07' },
    { src: '/videos/expect-2.mp4', poster: '/videos/expect-2.jpg', title: 'Every session, laid out', note: 'Exercises, sets, reps and rest, ready to follow.', len: '0:07' },
    { src: '/videos/expect-3.mp4', poster: '/videos/expect-3.jpg', title: 'A rest timer that keeps you honest', note: 'Set work and rest once, then start.', len: '0:07' },
    { src: '/videos/expect-4.mp4', poster: '/videos/expect-4.jpg', title: 'A coach one message away', note: 'Chat with your coach after you book.', len: '0:07' },
  ];
  const PER = 4;
  const T = { rows: null, goal: 'All', level: 'All', page: 0, dir: 'next', fail: false, video: 0, played: false };
  const chev = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const LEFT = 'M15 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7';
  const firstSentence = (s) => { const m = /^(.+?[.!?])(\s|$)/.exec(s || ''); return m ? m[1] : s || ''; };
  const tplFiltered = () => (T.rows || []).filter((t) => (T.goal === 'All' || t.goal === T.goal) && (T.level === 'All' || t.level === T.level));
  const exCount = (t) => t.days.reduce((n, d) => n + d.exercises.length, 0);

  function videoBlock() {
    const v = VIDEOS[T.video];
    return `<div class="expect"><div class="player"><video id="tplVideo" controls playsinline preload="metadata" poster="${esc(v.poster)}" src="${esc(v.src)}" aria-label="${esc(v.title)}"></video><p class="player-err" id="tplVideoErr" role="alert" hidden>This video could not be loaded.</p></div>
<div class="playlist" role="list" aria-label="What to expect"><h3>What to expect</h3>${VIDEOS.map((x, i) => `<button type="button" class="pl-item" role="listitem" data-x="tpl-video" data-i="${i}" aria-current="${i === T.video}"><span class="thumb" style="background-image:url('${esc(x.poster)}')"><i aria-hidden="true">${chev('M8 5v14l11-7z').replace('fill="none"', 'fill="currentColor"')}</i><em>${esc(x.len)}</em></span><span class="pl-txt"><b>${esc(x.title)}</b><small>${esc(x.note)}</small></span></button>`).join('')}</div></div>`;
  }
  function pickVideo(i, play) {
    const v = VIDEOS[i], el = $('tplVideo'); if (!v || !el) return; T.video = i;
    $('tplVideoErr').hidden = true; el.poster = v.poster; el.src = v.src; el.setAttribute('aria-label', v.title); if (play) { T.played = true; el.play().catch(() => {}); }
    document.querySelectorAll('.pl-item').forEach((b) => b.setAttribute('aria-current', String(+b.dataset.i === i)));
  }

  function filterBlock() {
    const goals = ['All', ...new Set(T.rows.map((t) => t.goal))].sort((a, b) => (a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b)));
    const levels = ['All', 'Beginner', 'Intermediate', 'Advanced'].filter((l) => l === 'All' || T.rows.some((t) => t.level === l));
    return `<div class="tpl-filters"><label class="f">Goal<select id="tplGoal">${goals.map((g) => `<option value="${esc(g)}" ${g === T.goal ? 'selected' : ''}>${g === 'All' ? 'All goals' : esc(g)}</option>`).join('')}</select></label>
<div class="chips" role="group" aria-label="Level">${levels.map((l) => `<button type="button" class="chip" data-x="tpl-level" data-v="${esc(l)}" aria-pressed="${l === T.level}">${l === 'All' ? 'All levels' : esc(l)}</button>`).join('')}</div></div>`;
  }

  function carousel() {
    const el = $('tplCar'); if (!el) return;
    const rows = tplFiltered(), pages = Math.max(1, Math.ceil(rows.length / PER)); T.page = Math.max(0, Math.min(T.page, pages - 1));
    const a = T.page * PER, shown = rows.slice(a, a + PER);
    if (!rows.length) { el.innerHTML = `<div class="empty"><b>No templates match</b>Try a different goal or level.<br><button class="btn ghost" data-x="tpl-reset">Show all templates</button></div>`; return; }
    el.innerHTML = `<div class="car-bar"><p class="car-count" role="status">Showing ${a + 1}–${a + shown.length} of ${rows.length} templates</p>
<div class="car-arrows"><button type="button" class="arrow" data-x="tpl-prev" aria-label="Previous templates" ${T.page === 0 ? 'disabled' : ''}>${chev(LEFT)}</button><button type="button" class="arrow" data-x="tpl-next" aria-label="Next templates" ${T.page >= pages - 1 ? 'disabled' : ''}>${chev(RIGHT)}</button></div></div>
<div class="car-grid ${REDUCED.matches ? '' : 'slide-' + T.dir}" id="tplGrid" role="list">${shown.map((t) => `<article class="card tpl" role="listitem" data-level="${esc(t.level)}"><div class="tpl-top"><span class="tag lv">${esc(t.level)}</span><span class="tag">${esc(t.goal)}</span></div>
<h3>${esc(t.name)}</h3><p class="tpl-desc">${esc(firstSentence(t.description))}</p><p class="tpl-meta"><b>${t.days.length}</b> session${t.days.length === 1 ? '' : 's'} · <b>${exCount(t)}</b> exercises</p><button type="button" class="btn ghost sm" data-x="tpl-open" data-id="${t.id}">View sessions</button></article>`).join('')}</div>
${pages > 1 ? `<div class="car-dots" role="group" aria-label="Template pages">${Array.from({ length: pages }, (_, i) => `<button type="button" data-x="tpl-page" data-i="${i}" aria-label="Page ${i + 1} of ${pages}" aria-current="${i === T.page}"></button>`).join('')}</div>` : ''}`;
  }
  const turn = (n) => { const pages = Math.max(1, Math.ceil(tplFiltered().length / PER)), next = Math.max(0, Math.min(pages - 1, T.page + n)); if (next === T.page) return; T.dir = n > 0 ? 'next' : 'prev'; T.page = next; carousel(); };

  function tplDialog(id) {
    const t = (T.rows || []).find((x) => x.id === +id); if (!t) return;
    dlg(`<h3>${esc(t.name)}</h3><div class="tags"><span class="tag lv">${esc(t.level)}</span><span class="tag">${esc(t.goal)}</span><span class="tag">${t.days.length} sessions</span></div><p class="fine" style="margin:12px 0">${esc(t.description)}</p>
<div class="tpl-days">${t.days.map((d) => `<div><h4>${esc(d.name)}</h4><p class="fine" style="margin:0 0 6px">${d.sets || 3} sets × ${esc(d.reps || '8–12')} reps · rest ${Math.round(((d.restSeconds || 90) / 60) * 10) / 10} min</p><ul>${d.exercises.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('')}</div>
<div class="row" style="margin-top:16px"><button class="btn hot" data-x="tpl-build">Build a plan like this</button><button class="btn ghost" data-a="close">Close</button></div>`);
  }

  async function loadTemplates() {
    const app = $('tplApp'); if (!app || T.rows !== null) return;
    try { T.rows = (await api('GET', '/templates')).rows || []; T.fail = false; } catch { T.rows = null; T.fail = true; }
    if (T.fail) { app.innerHTML = `<div class="banner" role="alert"><p>We could not load the templates.</p><button class="btn ghost sm" data-x="tpl-retry">Try again</button></div>`; return; }
    if (!T.rows.length) { app.innerHTML = `${videoBlock()}<div class="empty"><b>Templates are coming soon</b>Build your own weekly plan in the meantime.<br><a class="btn ghost" href="#plan">Build a plan</a></div>`; return; }
    app.innerHTML = `${videoBlock()}${filterBlock()}<div id="tplCar"></div>`; carousel();
    $('tplVideo').addEventListener('ended', () => { if (T.video < VIDEOS.length - 1) pickVideo(T.video + 1, true); });
    $('tplVideo').addEventListener('error', () => { $('tplVideoErr').hidden = false; });
    $('tplGoal').addEventListener('change', (e) => { T.goal = e.target.value; T.page = 0; T.dir = 'next'; carousel(); });
  }
  window.addEventListener('rw:page', (e) => { if (e.detail.page === 'templates') loadTemplates(); else { const v = $('tplVideo'); if (v && !v.paused) v.pause(); } });
  if (current() === 'templates') loadTemplates();

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-x]'); if (!el) return; const x = el.dataset.x;
    if (x === 'tpl-next') turn(1); else if (x === 'tpl-prev') turn(-1);
    else if (x === 'tpl-page') { const i = +el.dataset.i; T.dir = i > T.page ? 'next' : 'prev'; T.page = i; carousel(); }
    else if (x === 'tpl-level') { T.level = el.dataset.v; T.page = 0; T.dir = 'next'; document.querySelectorAll('[data-x=tpl-level]').forEach((b) => b.setAttribute('aria-pressed', String(b === el))); carousel(); }
    else if (x === 'tpl-reset') { T.goal = T.level = 'All'; T.page = 0; $('tplApp').innerHTML = `${videoBlock()}${filterBlock()}<div id="tplCar"></div>`; carousel(); }
    else if (x === 'tpl-open') tplDialog(el.dataset.id);
    else if (x === 'tpl-video') pickVideo(+el.dataset.i, true);
    else if (x === 'tpl-build') { $('dlg').close(); go('/', '#plan'); }
    else if (x === 'tpl-retry') { T.rows = null; $('tplApp').innerHTML = '<div class="card"><div class="sk h"></div><div class="sk t"></div><div class="sk b"></div></div>'; loadTemplates(); }
  });
  // Arrow keys and swipes move through the templates.
  document.addEventListener('keydown', (e) => {
    if (current() !== 'templates' || !(e.key === 'ArrowRight' || e.key === 'ArrowLeft') || e.target.closest('input,select,textarea,video,dialog')) return;
    if (e.target.closest('#tplCar')) turn(e.key === 'ArrowRight' ? 1 : -1);
  });
  let sx = null;
  document.addEventListener('touchstart', (e) => { sx = e.target.closest('#tplGrid') ? e.touches[0].clientX : null; }, { passive: true });
  document.addEventListener('touchend', (e) => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 60) turn(dx < 0 ? 1 : -1); }, { passive: true });

  /* ================= coach showcase: two coaches at a time, picture and words alternating ================= */
  const CS = { page: 0, enter: true };
  const initials = (n) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('');
  const rupeeF = (n) => '\u20b9' + n.toLocaleString('en-IN');
  const pic = (c) => `<div class="cs-pic"><img src="${esc(c.img)}" alt="${esc(c.n)}, coach" width="240" height="240" decoding="async" data-id="${esc(c.id)}"></div>`;
  const words = (c) => `<div class="cs-text"><h3>${esc(c.n)}</h3><p class="cs-spec">${esc(c.s)}</p>${c.b ? `<p class="cs-bio">${esc(c.b)}</p>` : ''}<ul class="cs-tags" aria-label="Expertise">${(c.x || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
<div class="cs-foot"><span class="cs-price">${rupeeF(c.p)} <small>per session</small></span><button class="btn hot sm" data-a="pick" data-id="${esc(c.id)}">Book ${esc(c.n.split(' ')[0])}</button></div></div>`;

  function showcase() {
    const el = $('coachShow'); if (!el) return;
    const cc = $('coachCards');
    if (cc && cc.querySelector('.banner,.empty,.sk')) { el.innerHTML = cc.innerHTML; return; } // loading, error and empty states come from foundation.js
    if (!COACH.length || !COACH[0].img) return;
    const pages = Math.ceil(COACH.length / 2); CS.page = Math.max(0, Math.min(CS.page, pages - 1));
    const [a, b] = COACH.slice(CS.page * 2, CS.page * 2 + 2);
    el.innerHTML = `<div class="cs ${CS.enter && !REDUCED.matches ? 'enter' : ''} ${b ? 'pair' : ''}">
<article class="cs-row">${pic(a)}${words(a)}</article>${b ? `<article class="cs-row flip">${words(b)}${pic(b)}</article>` : ''}</div>
${pages > 1 ? `<div class="cs-pager"><button type="button" class="arrow" data-x="cs-prev" aria-label="Previous coaches" ${CS.page === 0 ? 'disabled' : ''}>${chev(LEFT)}</button><span role="status">Coaches ${CS.page * 2 + 1}–${CS.page * 2 + (b ? 2 : 1)} of ${COACH.length}</span><button type="button" class="arrow" data-x="cs-next" aria-label="Next coaches" ${CS.page >= pages - 1 ? 'disabled' : ''}>${chev(RIGHT)}</button></div>` : ''}`;
  }
  const _coaches = coaches;
  coaches = function () { _coaches(); CS.enter = true; showcase(); };
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-x=cs-prev],[data-x=cs-next]'); if (!el) return;
    CS.page += el.dataset.x === 'cs-next' ? 1 : -1; CS.enter = true; showcase();
  });
  // A picture that fails to load falls back to the coach's initials.
  document.addEventListener('error', (e) => {
    const img = e.target; if (!(img instanceof HTMLImageElement) || !img.closest('.cs-pic')) return;
    const c = COACH.find((x) => x.id === img.dataset.id), fb = `/img/coaches/${img.dataset.id}.svg`;
    if (!img.src.endsWith(fb)) { img.src = fb; return; }
    img.replaceWith(Object.assign(document.createElement('span'), { className: 'cs-initials', textContent: initials(c ? c.n : '?') }));
  }, true);
  showcase();
})();
