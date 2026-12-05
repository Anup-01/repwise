/* Repwise events: a list at /events and one page per event at /events/<slug>.
   Each event has a banner picture and a colour. Registration sits in a ticket card beside the details:
   free events take a name and email (two steps), paid events continue to checkout (three steps) and need an account. */
(() => {
  'use strict';
  const $ = (i) => document.getElementById(i);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const api = (m, p, b) => window.RWcall(m, p, b);
  const KIND = { workshop: 'Workshop', webinar: 'Webinar', challenge: 'Challenge', meetup: 'Meetup' };
  const svg = (d, s = 16) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = { cal: svg('<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M8 2.5v4M16 2.5v4M3 10h18"/>'), clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    pin: svg('<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'), video: svg('<rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10.5l5-3v9l-5-3"/>'),
    user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>'), share: svg('<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/>'),
    check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 14), lock: svg('<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>') };
  const ARROW = '<svg class="arr" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const when = (iso, long) => new Date(iso).toLocaleString('en-IN', long ? { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' } : { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}` : `${m} min`);
  const price = (e) => (e.priceInr ? '₹' + e.priceInr.toLocaleString('en-IN') : 'Free');
  const spots = (e) => (e.past ? 'Event ended' : e.full ? 'Full' : e.spotsLeft !== null ? `${e.spotsLeft} spot${e.spotsLeft === 1 ? '' : 's'} left` : 'Open to all');
  const img = (e, cls = '') => `<img class="${cls}" src="${esc(e.image)}" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='/img/events/${esc(e.kind)}.svg'">`;
  const badge = (e) => { const d = new Date(e.startsAt); return `<span class="ev-date" aria-hidden="true"><b>${d.getDate()}</b><small>${d.toLocaleString('en-IN', { month: 'short' })}</small></span>`; };
  const refresh = async () => { if (typeof U === 'function' && U()) { try { window.RWsetState(await api('GET', '/state')); } catch { /* the page keeps what it has */ } } };
  const where = (e) => (e.mode === 'online' ? 'Online' : 'In person');

  /* ---------- list ---------- */
  const card = (e) => `<a class="ev-card c-${esc(e.accent)}" href="/events/${esc(e.slug)}"><div class="ev-img">${img(e)}${badge(e)}<span class="ev-kind">${KIND[e.kind] || 'Event'}</span><span class="ev-price ${e.priceInr ? 'paid' : ''}">${price(e)}</span></div>
<div class="ev-main"><h3>${esc(e.title)}</h3><p>${esc(e.summary)}</p>
<ul class="ev-meta"><li>${IC.cal}${when(e.startsAt)}</li><li>${e.mode === 'online' ? IC.video : IC.pin}${dur(e.durationMin)} · ${where(e)}</li></ul>
<div class="ev-foot"><span class="ev-spots ${e.full ? 'full' : ''}">${spots(e)}</span><span class="btn-reg sm">${e.registeredByMe ? 'Registered' : e.priceInr ? 'Get ticket' : 'Register'}${ARROW}</span></div></div></a>`;
  const feature = (e) => `<a class="ev-feat c-${esc(e.accent)}" href="/events/${esc(e.slug)}">${img(e)}<div class="ev-feat-in"><span class="ev-kind">Next up · ${KIND[e.kind] || 'Event'}</span><h3>${esc(e.title)}</h3><p>${esc(e.summary)}</p>
<ul class="ev-chips"><li>${IC.cal}${when(e.startsAt)}</li><li>${IC.clock}${dur(e.durationMin)}</li><li>${price(e)}</li><li>${spots(e)}</li></ul><span class="btn-reg">${e.registeredByMe ? 'You are registered' : e.priceInr ? 'Get your ticket' : 'Reserve your spot'}${ARROW}</span></div></a>`;

  const FL = svg('<path d="M12 2c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .2 1.5 1 2 2 2-1-3 0-6 1-8z"/>', 17);
  const fcard = (e) => `<a class="fx-card c-${esc(e.accent)}" href="/events/${esc(e.slug)}">${img(e)}<span class="fx-tag">${KIND[e.kind] || 'Event'}</span><span class="fx-tag r ${e.registeredByMe ? 'ok' : ''}">${e.registeredByMe ? 'Registered' : price(e)}</span>
<div class="fx-in"><h3 class="fx-title">${esc(e.title)}</h3><p class="fx-sum">${esc(e.summary)}</p><ul class="fx-meta"><li>${IC.cal}${when(e.startsAt)}</li><li>${IC.clock}${dur(e.durationMin)}</li><li>${e.mode === 'online' ? IC.video : IC.pin}${where(e)}</li><li class="fx-price">${esc(spots(e))}</li></ul></div></a>`;

  const S = { all: null, kinds: new Set(), price: 'Any', mode: 'Any', past: false, sort: 'soon' };
  function gridList() {
    const g = $('evGrid'); if (!g || !S.all) return;
    let l = S.all.filter((e) => (!S.kinds.size || S.kinds.has(e.kind)) && (S.price === 'Any' || (S.price === 'Free') === !e.priceInr) && (S.mode === 'Any' || (S.mode === 'Online') === (e.mode === 'online')));
    if (S.sort === 'price') l = [...l].sort((a, b) => a.priceInr - b.priceInr);
    $('evCount').textContent = `${l.length} ${S.past ? 'past ' : ''}event${l.length === 1 ? '' : 's'} for you`;
    g.innerHTML = l.map(fcard).join('') || `<div class="empty" style="grid-column:1/-1"><b>${S.past ? 'No past events match' : 'No upcoming events match'}</b>Try clearing a filter.</div>`;
  }
  async function loadList() {
    const g = $('evGrid'); if (!g) return; g.innerHTML = '<div class="ev-skel"></div><div class="ev-skel"></div>';
    try { S.all = (await api('GET', `/events?when=${S.past ? 'past' : 'upcoming'}`)).events; } catch (e) { g.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    gridList();
  }
  function drawList() {
    const el = $('eventsApp'); if (!el) return;
    const opt = (type, name, v, on, d) => `<label class="fx-opt"><input type="${type}" ${name ? `name="${name}"` : ''} data-ev="f-${d}" value="${esc(v)}" ${on ? 'checked' : ''}><span>${esc(v === 'Any' ? 'Any' : v)}</span></label>`;
    el.innerHTML = `<div class="fx"><aside class="fx-side" aria-label="Filter events">
<fieldset class="fx-box"><legend>Event type</legend>${Object.entries(KIND).map(([k, l]) => `<label class="fx-opt"><input type="checkbox" data-ev="f-kind" value="${k}" ${S.kinds.has(k) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</fieldset>
<fieldset class="fx-box"><legend>Price</legend>${['Any', 'Free', 'Paid'].map((v) => opt('radio', 'evPrice', v, S.price === v, 'price')).join('')}</fieldset>
<fieldset class="fx-box"><legend>Format</legend>${['Any', 'Online', 'In person'].map((v) => opt('radio', 'evMode', v, S.mode === v, 'mode')).join('')}</fieldset>
<fieldset class="fx-box"><legend>When</legend>${[['Upcoming', false], ['Past', true]].map(([v, p]) => `<label class="fx-opt"><input type="radio" name="evWhen" data-ev="f-when" value="${v}" ${S.past === p ? 'checked' : ''}><span>${v}</span></label>`).join('')}</fieldset></aside>
<div><div class="fx-head"><h3 id="evCount" aria-live="polite"></h3><button type="button" class="fx-toggle" data-fx="toggle" aria-expanded="false">Filters</button><label class="fx-sort"><span class="sr">Sort by</span><select data-ev="f-sort"><option value="soon" ${S.sort === 'soon' ? 'selected' : ''}>Soonest first</option><option value="price" ${S.sort === 'price' ? 'selected' : ''}>Price: low to high</option></select></label></div>
<div class="fx-grid" id="evGrid"></div></div></div>`;
    loadList();
  }
  document.addEventListener('change', (e) => { const t = e.target, k = t.dataset && t.dataset.ev; if (!k || !k.startsWith('f-')) return;
    if (k === 'f-kind') { t.checked ? S.kinds.add(t.value) : S.kinds.delete(t.value); } else if (k === 'f-price') S.price = t.value; else if (k === 'f-mode') S.mode = t.value; else if (k === 'f-sort') S.sort = t.value;
    else if (k === 'f-when') { S.past = t.value === 'Past'; loadList(); return; }
    gridList(); });

  /* ---------- detail ---------- */
  const body = (t) => String(t || '').split(/\n{2,}/).map((blk) => { const lines = blk.split('\n'); return lines.every((l) => /^- /.test(l)) ? `<ul>${lines.map((l) => `<li>${esc(l.slice(2))}</li>`).join('')}</ul>` : `<p>${esc(blk)}</p>`; }).join('');
  const ics = (e) => { const f = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''), end = new Date(new Date(e.startsAt).getTime() + e.durationMin * 6e4);
    return 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Repwise//Events//EN\r\nBEGIN:VEVENT\r\nUID:' + e.slug + '@repwise\r\nDTSTAMP:' + f(Date.now()) + '\r\nDTSTART:' + f(e.startsAt) + '\r\nDTEND:' + f(end) + '\r\nSUMMARY:' + e.title.replace(/[,;]/g, ' ') + '\r\nLOCATION:' + (e.location || '').replace(/[,;]/g, ' ') + '\r\nEND:VEVENT\r\nEND:VCALENDAR'; };
  const stepper = (paid, at) => { const L = paid ? ['Details', 'Payment', 'Confirmed'] : ['Details', 'Confirmed'];
    return `<ol class="stp" aria-label="Registration steps">${L.map((t, n) => `<li class="${n < at ? 'done' : n === at ? 'on' : ''}" ${n === at ? 'aria-current="step"' : ''}><span>${n < at ? IC.check : n + 1}</span>${t}</li>`).join('')}</ol>`; };
  const bar = (e) => (e.capacity ? `<div class="tk-bar" role="img" aria-label="${e.registered} of ${e.capacity} places taken"><i style="width:${Math.min(100, Math.round((100 * e.registered) / e.capacity))}%"></i></div><p class="tk-sp ${e.full ? 'full' : ''}">${e.full ? 'Sold out' : `${e.registered} of ${e.capacity} places taken · ${spots(e)}`}</p>` : '<p class="tk-sp">Open to everyone. No limit on places.</p>');

  function ticket(e, u) {
    const paid = e.priceInr > 0, open = !e.past && !e.full && e.status === 'published';
    const head = `<div class="tk-top"><div class="tk-price"><b>${price(e)}</b>${paid ? '<small>per person, one-off</small>' : '<small>no payment needed</small>'}</div>${bar(e)}</div>`;
    if (e.registeredByMe) return `${head}<div class="tk-ok"><span class="tick" aria-hidden="true">${IC.check.replace('width="14" height="14"', 'width="26" height="26"')}</span><h2>You are registered</h2><p class="fine">We have your place. Add it to your calendar so you do not miss it.</p>
<button class="btn-reg" data-ev="ics">Add to calendar${ARROW}</button><a class="btn ghost" href="/dashboard">See it on my dashboard</a>${paid ? '<p class="fine">Need to cancel a paid ticket? Email us and we will arrange the refund.</p>' : '<button class="linkbtn" data-ev="cancel">Cancel my registration</button>'}</div>`;
    if (!open) return `${head}<div class="tk-ok"><h2>${e.past ? 'This event has ended' : e.status === 'cancelled' ? 'This event was cancelled' : 'This event is full'}</h2><p class="fine">Have a look at our other events.</p><a class="btn-reg" href="/events">See other events${ARROW}</a></div>`;
    const needAcct = paid && !u;
    return `${head}${stepper(paid, 0)}<form class="tk-form" id="evForm" novalidate>
<label class="f">Full name<input name="name" autocomplete="name" required maxlength="80" value="${esc((u && u.name) || '')}" placeholder="As you want it on your ticket"><span class="fe" data-for="name"></span></label>
<label class="f">Email<input name="email" type="email" autocomplete="email" required maxlength="254" value="${esc((u && u.email) || '')}" placeholder="you@example.com"><span class="fe" data-for="email"></span></label>
<label class="f">Phone <small>(optional)</small><input name="phone" type="tel" autocomplete="tel" maxlength="20" placeholder="+91 98765 43210"><span class="fe" data-for="phone"></span></label>
${needAcct ? `<p class="tk-note">${IC.lock} Paid events need a free Repwise account. We will ask you to log in or sign up next.</p>` : ''}
<button class="btn-reg" type="submit">${paid ? `Continue to payment · ${price(e)}` : 'Confirm registration'}${ARROW}</button><p class="err" id="evErr" role="alert"></p>
<p class="fine tk-fine">${paid ? 'Secure checkout by Razorpay. We never see your card or UPI details.' : 'We will email you the joining details. No payment, no spam.'}</p></form>`;
  }

  async function drawDetail() {
    const el = $('eventApp'); if (!el) return; const slug = decodeURIComponent(location.pathname.split('/')[2] || '');
    el.innerHTML = '<div class="ev-skel tall"></div>'; let e;
    try { e = (await api('GET', '/events/' + encodeURIComponent(slug))).event; } catch (er) { el.innerHTML = `<div class="empty"><b>Event not found</b>${esc(er.message)}<br><a class="btn ghost" href="/events">See all events</a></div>`; return; }
    document.title = e.title + ' – Repwise';
    const u = typeof U === 'function' ? U() : null; S.cur = e;
    el.innerHTML = `<a class="crumb" href="/events">← All events</a>
<div class="ev-hero c-${esc(e.accent)}">${img(e, 'ev-hero-img')}<div class="ev-hero-in"><span class="ev-kind">${KIND[e.kind] || 'Event'}</span><h1>${esc(e.title)}</h1><p class="lead">${esc(e.summary)}</p>
<ul class="ev-chips"><li>${IC.cal}${when(e.startsAt, true)}</li><li>${IC.clock}${dur(e.durationMin)}</li><li>${e.mode === 'online' ? IC.video : IC.pin}${where(e)}</li><li class="${e.priceInr ? 'paid' : ''}">${price(e)}</li></ul></div></div>
<div class="ev-layout"><div><div class="prose ev-body">${body(e.body)}</div>
<div class="ev-host card c-${esc(e.accent)}"><span class="av" aria-hidden="true">${IC.user.replace('width="16" height="16"', 'width="22" height="22"')}</span><div><small>Hosted by</small><b>${esc(e.host)}</b></div><button class="btn ghost sm" data-ev="share">${IC.share}Share</button></div></div>
<aside class="tkt c-${esc(e.accent)}" id="evReg" aria-label="Registration">${ticket(e, u)}
<dl class="tk-dl"><dt>When</dt><dd>${when(e.startsAt, true)}</dd><dt>Length</dt><dd>${dur(e.durationMin)}</dd><dt>Where</dt><dd>${esc(e.location || (e.mode === 'online' ? 'Online' : 'To be announced'))}</dd></dl></aside></div>
${!e.past && !e.full && !e.registeredByMe && e.status === 'published' ? `<div class="ev-sticky c-${esc(e.accent)}"><span><b>${price(e)}</b><small>${esc(spots(e))}</small></span><button class="btn-reg" data-ev="jump">${e.priceInr ? 'Get ticket' : 'Register'}${ARROW}</button></div>` : ''}`;
  }

  function route() {
    const p = window.RWnav ? window.RWnav.current() : document.body.dataset.page;
    if (p === 'events') drawList(); else if (p === 'event') drawDetail(); else if (p === 'home') homeTeaser();
  }
  async function homeTeaser() {
    const g = $('homeEventsGrid'); if (!g || g.dataset.done) return;
    try { const r = await api('GET', '/events?when=upcoming'); g.innerHTML = r.events.slice(0, 3).map(card).join('') || '<p class="fine">No upcoming events right now.</p>'; g.dataset.done = '1'; } catch { g.closest('section').hidden = true; }
  }
  // After a member logs in or out the ticket card is drawn again so the name and email are filled in.
  const redraw = () => { if (document.body.dataset.page === 'event' && $('evForm') === null && $('evReg') && S.cur) drawDetail(); else if (document.body.dataset.page === 'event' && $('evForm')) { const u = typeof U === 'function' ? U() : null, f = $('evForm'); if (u && f) { if (!f.name.value) f.name.value = u.name; if (!f.email.value) f.email.value = u.email; } } };

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ev]'); if (!b || b.dataset.ev.startsWith('f-')) return; const k = b.dataset.ev;
    if (k === 'jump') { const r = $('evReg'); if (r) { r.scrollIntoView({ behavior: 'smooth', block: 'start' }); const i = r.querySelector('input'); if (i) setTimeout(() => i.focus({ preventScroll: true }), 400); } }
    else if (k === 'share' && S.cur) { const url = location.origin + '/events/' + S.cur.slug; try { if (navigator.share) await navigator.share({ title: S.cur.title, url }); else { await navigator.clipboard.writeText(url); toast('Link copied.'); } } catch { /* cancelled */ } }
    else if (k === 'ics' && S.cur) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics(S.cur)], { type: 'text/calendar' })); a.download = S.cur.slug + '.ics'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); }
    else if (k === 'cancel' && S.cur) { try { await api('POST', `/events/${S.cur.slug}/cancel`); await refresh(); drawDetail(); } catch (er) { toast(er.message); } }
  });

  const rules = { name: (v) => (v.trim().length < 2 ? 'Enter your name.' : ''), email: (v) => (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim()) ? '' : 'Enter a valid email address.'), phone: (v) => (!v.trim() || /^[0-9+()\-\s]{7,20}$/.test(v.trim()) ? '' : 'Use digits, spaces and + only.') };
  const mark = (f, k) => { const i = f.elements[k], m = rules[k](i.value), s = f.querySelector(`.fe[data-for=${k}]`); i.setAttribute('aria-invalid', m ? 'true' : 'false'); if (s) s.textContent = m; return !m; };
  document.addEventListener('focusout', (e) => { const f = e.target.form; if (f && f.id === 'evForm' && rules[e.target.name] && e.target.value) mark(f, e.target.name); });
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'evForm') return; e.preventDefault(); const f = e.target, btn = f.querySelector('button[type=submit]'), err = $('evErr'); err.textContent = '';
    const ok = ['name', 'email', 'phone'].map((k) => mark(f, k)).every(Boolean); if (!ok) { const bad = f.querySelector('[aria-invalid=true]'); if (bad) bad.focus(); return; }
    const d = Object.fromEntries(new FormData(f)), ev = S.cur;
    if (ev.priceInr > 0) { // paid: log in if needed, then checkout. The server decides the price.
      needLogin(() => window.RWcheckout({ title: ev.title, image: ev.image, lines: [when(ev.startsAt, true), `${dur(ev.durationMin)} · ${where(ev)}`], priceInr: ev.priceInr, kindLabel: 'Event ticket',
        order: { kind: 'event', slug: ev.slug, name: d.name, email: d.email, phone: d.phone }, success: `You are registered for ${ev.title}. We will email you the joining details at ${d.email}.`, after: () => drawDetail() }));
      return;
    }
    btn.disabled = true;
    try { const r = await api('POST', `/events/${ev.slug}/register`, d); S.cur = r.event; refresh();
      const reg = $('evReg'), top = reg.querySelector('.tk-top');
      reg.innerHTML = `${top ? top.outerHTML : ''}${stepper(false, 2)}<div class="tk-ok"><span class="tick" aria-hidden="true">${IC.check.replace('width="14" height="14"', 'width="26" height="26"')}</span><h2>You are in!</h2><p class="fine">${esc(r.message)}</p><button class="btn-reg" data-ev="ics">Add to calendar${ARROW}</button><a class="btn ghost" href="/events">More events</a></div>`; }
    catch (er) { err.textContent = er.message; btn.disabled = false; }
  });
  window.addEventListener('rw:page', route);
  window.addEventListener('rw:user', redraw);
  route();
})();
