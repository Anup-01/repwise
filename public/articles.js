/* Articles page: list with search and categories, article detail with related content.
   Reads the public API (/api/articles). Article HTML is produced and sanitised by the server. */
(() => {
  'use strict';
  const $ = (i) => document.getElementById(i);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const dateOf = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const SIZE = 9;
  const S = { q: '', cat: '', rows: [], total: 0, cats: [], seq: 0 };

  async function get(path) {
    const r = await fetch('/api' + path, { credentials: 'same-origin' }), j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || 'Something went wrong. Please try again.'); e.status = r.status; e.data = j; throw e; }
    return j;
  }
  const skeleton = (n) => Array.from({ length: n }, () => '<div class="card art-card"><div class="cover sk" style="border-radius:0"></div><div class="body"><div class="sk t" style="width:30%;margin:0"></div><div class="sk h" style="width:90%"></div><div class="sk t" style="width:40%"></div></div></div>').join('');
  const banner = (msg, act) => `<div class="banner" role="alert" style="grid-column:1/-1"><p>${esc(msg)}</p><button class="btn ghost sm" data-act="${act}">Try again</button></div>`;
  const CATC = { Fitness: 'amber', Recovery: 'teal', Nutrients: 'green', Supplements: 'rose', Biomechanics: 'sky' };
  const catC = (n) => CATC[n] || 'violet';
  const mins = (a) => { const n = +a.readMinutes || +a.read_minutes || 0; return n ? `${n} min read` : ''; };
  const meta = (a) => [dateOf(a.published_at || a.publishedAt), mins(a)].filter(Boolean).join(' \u00b7 ');
  const card = (a) => `<a class="card art-card c-${catC(a.category)}" href="/articles/${encodeURIComponent(a.slug)}" data-nav><div class="cover" data-cover="${esc(a.cover_image || a.coverImage || '')}"><span class="cat">${esc(a.category)}</span></div><div class="body"><h3>${esc(a.title)}</h3><p class="meta"><time datetime="${esc(a.published_at || a.publishedAt)}">${esc(meta(a))}</time><span class="go" aria-hidden="true">Read &rarr;</span></p></div></a>`;
  const feature = (a) => `<a class="art-feature c-${catC(a.category)}" href="/articles/${encodeURIComponent(a.slug)}" data-nav><div class="af-img" data-cover="${esc(a.cover_image || a.coverImage || '')}"></div><div class="af-body"><span class="cat">${esc(a.category)} \u00b7 Featured</span><h2>${esc(a.title)}</h2><p class="meta">${esc(meta(a))}</p><span class="btn hot sm">Read article</span></div></a>`;
  const covers = (root) => root.querySelectorAll('[data-cover]').forEach((c) => { // a missing or broken photo falls back to local artwork for the category
    const ac = ((c.closest('[class*="c-"]') || c).className.match(/\bc-(amber|teal|green|rose|sky|violet)\b/) || [])[1] || 'amber', art = '/img/articles/' + (ac === 'violet' ? 'sky' : ac) + '.svg', use = (u) => c.style.setProperty('--img', 'url("' + encodeURI(u) + '")'), src = c.dataset.cover;
    if (!/^https:\/\//.test(src)) { use(art); return; } const im = new Image(); im.onload = () => use(src); im.onerror = () => use(art); im.src = src; use(art); });

  /* ---------- list ---------- */
  function url() { const p = new URLSearchParams(); if (S.q) p.set('q', S.q); if (S.cat) p.set('category', S.cat); const s = p.toString(); return '/articles' + (s ? '?' + s : ''); }
  function drawCats() {
    const all = S.cats.reduce((n, c) => n + c.n, 0), list = [{ name: '', n: all }, ...S.cats];
    $('cats').innerHTML = S.cats.length ? list.map((c) => `<button class="chip cc-${c.name ? catC(c.name) : 'all'}" type="button" data-cat="${esc(c.name)}" aria-pressed="${S.cat === c.name}">${c.name ? esc(c.name) : 'All'} <small>${c.n}</small></button>`).join('') : '';
  }
  async function load(append = false) {
    const my = ++S.seq, g = $('grid');
    if (!append) { $('featured').innerHTML = ''; g.innerHTML = skeleton(6); $('more').innerHTML = ''; $('count').textContent = 'Loading articles'; }
    try {
      const p = new URLSearchParams({ pageSize: SIZE, page: append ? Math.floor(S.rows.length / SIZE) + 1 : 1 }); if (S.q) p.set('q', S.q); if (S.cat) p.set('category', S.cat);
      const r = await get('/articles?' + p);
      if (my !== S.seq) return; // a newer search replaced this one
      S.rows = append ? S.rows.concat(r.rows) : r.rows; S.total = r.total; S.cats = r.categories; // categories always cover every published article
      drawCats(); drawStats(); draw();
    } catch (e) { if (my !== S.seq) return; g.innerHTML = banner(e.message, 'reload'); $('count').textContent = ''; $('more').innerHTML = ''; }
  }
  function drawStats() {
    const el = $('ahStats'); if (!el || !S.cats.length || S.q || S.cat) return;
    const all = S.cats.reduce((n, c) => n + c.n, 0);
    el.innerHTML = `<div class="s1"><b>${all}</b><span>articles</span></div><div class="s2"><b>${S.cats.length}</b><span>topics</span></div>` + S.cats.slice(0, 2).map((c, i) => `<div class="s${i + 3}"><b>${c.n}</b><span>${esc(c.name)}</span></div>`).join('');
  }
  function draw() {
    const g = $('grid'), filtered = S.q || S.cat;
    if (!S.rows.length) {
      g.innerHTML = filtered ? `<div class="empty" style="grid-column:1/-1"><b>No articles match</b>Try another word or category.<br><button class="btn ghost" data-act="clear">Clear search</button></div>`
        : `<div class="empty" style="grid-column:1/-1"><b>No articles yet</b>We have not published any articles. Meanwhile, build a plan or browse the exercise library.<br><a class="btn ghost" href="/plan">Build a plan</a></div>`;
      $('count').textContent = ''; $('more').innerHTML = ''; $('featured').innerHTML = ''; return;
    }
    const f = $('featured'), big = !S.q && !S.cat && S.rows.length > 3 ? S.rows[0] : null;
    f.innerHTML = big ? feature(big) : ''; covers(f);
    g.innerHTML = (big ? S.rows.slice(1) : S.rows).map(card).join(''); covers(g);
    $('count').textContent = `Showing ${S.rows.length} of ${S.total} article${S.total === 1 ? '' : 's'}`;
    $('more').innerHTML = S.rows.length < S.total ? '<button class="btn ghost" data-act="more">Load more</button>' : '';
  }

  /* ---------- detail ---------- */
  // Free accounts read 1 article a day and 1-month members 3; 6-month and 1-year members read without a limit.
  const counter = (r) => (r && r.limit !== null ? `<p class="arts-count" role="status">Article ${r.used} of ${r.limit} today${r.left === 0 ? ' · <a href="/pricing">Get more</a>' : ''}</p>` : '');
  function locked(e, slug) {
    const d = e.data || {}, t = d.teaser || {}, out = e.status === 403 && d.code === 'login_required', lim = d.code === 'article_limit';
    const title = out ? 'Log in to read this article' : d.limit === 0 ? 'Articles are for members' : `You have read your ${d.limit} article${d.limit === 1 ? '' : 's'} for today`;
    const text = out ? 'Create a free account to read 1 article a day. Members read more: 3 a day with a 1-month membership, unlimited with 6 months or 1 year.'
      : d.tier === 'free' ? 'Free accounts read 1 article a day. A 1-month membership gives you 3 a day, and a 6-month or 1-year membership gives you unlimited reading. Or come back tomorrow.'
      : 'A 1-month membership reads 3 articles a day. A 6-month or 1-year membership gives you unlimited reading. Or come back tomorrow.';
    const btns = out ? '<a class="btn hot" href="/#signup">Create free account</a><a class="btn ghost" href="/#login">Log in</a>' : '<a class="btn hot" href="/pricing">See memberships</a><a class="btn ghost" href="/articles" data-nav>Browse articles</a>';
    return `<div class="ad c-${catC(t.category)}"><a class="crumb" href="/articles" data-nav>&larr; All articles</a><p class="eyebrow">${esc(t.category || '')}</p><h1>${esc(t.title || 'Article')}</h1>
<div class="hero-img" role="img" aria-label="" data-cover="${esc(t.coverImage || '')}"></div>
<div class="prose art-teaser"><p>${esc(t.excerpt || '')}…</p></div>
<div class="lockc" role="note"><span class="lockc-ic"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></span><div><h3>${title}</h3><p>${text}</p>${lim && d.resetsAt ? '<p>Your next article unlocks at midnight, India time.</p>' : ''}</div><div class="lockc-a">${btns}</div></div></div>`;
  }
  async function detail(slug) {
    const v = $('detailView'); v.innerHTML = '<div class="ad"><div class="sk h" style="width:30%"></div><div class="sk h" style="width:80%;height:44px;margin-top:16px"></div><div class="sk b"></div><div class="sk t"></div><div class="sk t" style="width:85%"></div></div>';
    try {
      const a = await get('/articles/' + encodeURIComponent(slug)), words = a.html.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
      document.title = a.title + ' – Repwise'; const rt = Math.max(1, Math.round(words / 200));
      v.innerHTML = `<div class="ad c-${catC(a.category)}"><a class="crumb" href="/articles" data-nav>&larr; All articles</a><p class="eyebrow">${esc(a.category)}</p><h1>${esc(a.title)}</h1><div class="meta">${a.author ? `<span>By ${esc(a.author)}</span>` : ''}<time datetime="${esc(a.publishedAt)}">${dateOf(a.publishedAt)}</time><span>${Math.max(1, Math.round(words / 200))} min read</span></div>
${counter(a.reading)}<div class="hero-img" role="img" aria-label="" data-cover="${esc(a.coverImage || '')}"></div><div class="prose">${a.html}</div>
${a.tags.length ? `<div class="tags">${a.tags.map((t) => `<a class="tag" href="/articles?q=${encodeURIComponent(t)}" data-nav>${esc(t)}</a>`).join('')}</div>` : ''}
${a.related.length ? `<section class="related" aria-labelledby="relh"><h2 id="relh">Related reading</h2><div class="g3">${a.related.map((r) => card({ ...r, cover_image: r.coverImage, published_at: r.publishedAt })).join('')}</div></section>` : ''}</div>`;
      covers(v); v.querySelectorAll('.prose a').forEach((l) => l.setAttribute('rel', 'noopener nofollow'));
    } catch (e) {
      if (e.status === 403 && e.data && (e.data.code === 'login_required' || e.data.code === 'article_limit')) { document.title = ((e.data.teaser || {}).title || 'Article') + ' – Repwise'; v.innerHTML = locked(e, slug); covers(v); window.scrollTo(0, 0); return; }
      document.title = 'Article not found – Repwise';
      v.innerHTML = e.status === 404 ? `<div class="ad"><a class="crumb" href="/articles" data-nav>&larr; All articles</a><div class="empty"><b>Article not found</b>It may have been moved or is not published yet.<br><a class="btn ghost" href="/articles" data-nav>Browse all articles</a></div></div>`
        : `<div class="ad"><a class="crumb" href="/articles" data-nav>&larr; All articles</a>${banner(e.message, 'reload')}</div>`;
    }
    window.scrollTo(0, 0);
  }

  /* ---------- routing ---------- */
  function route() {
    const m = /^\/articles\/([^/]+)\/?$/.exec(location.pathname);
    if (m) { $('listView').hidden = true; $('detailView').hidden = false; detail(decodeURIComponent(m[1])); return; }
    $('detailView').hidden = true; $('listView').hidden = false; document.title = 'Articles – Repwise';
    const p = new URLSearchParams(location.search); S.q = (p.get('q') || '').slice(0, 80); S.cat = (p.get('category') || '').slice(0, 40); $('q').value = S.q; S.rows = []; load();
  }
  const go = (href) => { history.pushState(null, '', href); route(); };
  document.addEventListener('click', (e) => {
    const n = e.target.closest('a[data-nav]'); if (n && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); go(n.getAttribute('href')); return; }
    const c = e.target.closest('[data-cat]'); if (c) { S.cat = c.dataset.cat; history.replaceState(null, '', url()); S.rows = []; load(); return; }
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'more') load(true); else if (a.dataset.act === 'reload') route(); else if (a.dataset.act === 'clear') { S.q = S.cat = ''; $('q').value = ''; history.replaceState(null, '', '/articles'); S.rows = []; load(); }
  });
  let t; $('q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { S.q = e.target.value.trim().slice(0, 80); history.replaceState(null, '', url()); S.rows = []; load(); }, 250); });
  window.addEventListener('popstate', route);
  $('themeBtn').onclick = () => { const r = document.documentElement, next = r.dataset.theme === 'dark' ? 'light' : 'dark'; r.dataset.theme = next; try { localStorage.setItem('theme', next); } catch { /* optional */ } };

  /* ---------- shared navigation (same header, menu sheet and tab bar as the rest of the site) ---------- */
  const menu = $('menuDlg');
  document.addEventListener('click', (e) => {
    const x = e.target.closest('[data-x]');
    if (x && x.dataset.x === 'menu') { e.preventDefault(); menu.showModal(); return; }
    if (x && x.dataset.x === 'close-menu') { menu.close(); return; }
    if (e.target === menu || e.target.closest('#menuDlg nav a')) { if (e.target.id === 'menuTheme') { e.preventDefault(); $('themeBtn').click(); } menu.close(); }
  });
  const bar = $('readBar');
  const progress = () => { const d = $('detailView'); if (!bar || d.hidden) { if (bar) bar.classList.remove('on'); return; } const h = document.documentElement.scrollHeight - innerHeight; bar.classList.add('on'); bar.firstElementChild.style.width = (h > 0 ? Math.min(100, (scrollY / h) * 100) : 0) + '%'; };
  addEventListener('scroll', progress, { passive: true }); addEventListener('resize', progress);
  // signed-in members see Dashboard and Messages instead of Log in / Sign up
  fetch('/api/state', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((u) => {
    if (!u || !u.email) return;
    $('authBox').innerHTML = '<a class="btn ghost sm" href="/dashboard">My dashboard</a>';
    const m = $('navMsg'); if (m) m.hidden = false; const mm = $('menuMsg'); if (mm) mm.hidden = false;
  }).catch(() => {});
  route();
})();
