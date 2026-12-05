/* Repwise dashboard: a header with quick actions, tabs (Overview, Training, Plans, Coaching, Billing), session cards with
   live countdowns, and a redesigned membership and billing view. It runs after the older dashboard code has drawn its cards
   and arranges them into panels, so the numbers, charts and logging form keep working as before. */
(() => {
  'use strict';
  const $ = (i) => document.getElementById(i);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const I = (n, s) => window.RWI.i(n, s);
  const api = (m, p, b) => window.RWcall(m, p, b);
  const money = (p) => '\u20b9' + (p / 100).toLocaleString('en-IN');
  const tabList = (u) => (u && u.role === 'trainer' ? [TABS[0], ['trainer', 'Trainer'], ...TABS.slice(1)] : TABS);
  const TABS = [['overview', 'Overview'], ['training', 'Training'], ['plans', 'My plans'], ['offers', 'Events & programs'], ['coaching', 'Coaching'], ['billing', 'Billing']];
  const DB = { tab: 'overview', billing: null, bseq: 0, urlSeen: null };

  /* ================= coaching sessions ================= */
  const tzOf = () => 'Asia/Kolkata'; // sessions are always shown in Indian Standard Time
  const part = (d, o) => { try { return new Intl.DateTimeFormat('en-IN', { timeZone: tzOf(), ...o }).format(d); } catch { return new Intl.DateTimeFormat('en-IN', o).format(d); } };
  const STATUS = { pending: 'Awaiting payment', confirmed: 'Confirmed', completed: 'Completed', no_show: 'No-show' };
  const SCLS = { pending: 'warn', confirmed: 'ok', completed: '', no_show: 'bad' };
  function split(u) {
    const now = Date.now(), up = [], past = [];
    (u.bookings || []).forEach((b, i) => { const live = (!b.s || ['pending', 'confirmed'].includes(b.s)) && Date.parse(b.end || b.start) > now; (live ? up : past).push({ b, i, live }); });
    up.sort((a, c) => Date.parse(a.b.start) - Date.parse(c.b.start)); past.sort((a, c) => Date.parse(c.b.start) - Date.parse(a.b.start));
    return { up, past };
  }
  function countdown(startIso, endIso) {
    const s = Date.parse(startIso), e = Date.parse(endIso || startIso), n = Date.now();
    if (n >= s && n < e) return 'In progress'; const m = Math.round((s - n) / 60000);
    if (m <= 0) return 'Starting now'; if (m < 60) return `Starts in ${m} min`;
    const h = Math.floor(m / 60); if (h < 24) return new Date(s).toDateString() === new Date(n).toDateString() ? `Today, in ${h} h` : `In ${h} h`;
    const d = Math.round(h / 24); return d === 1 ? 'Tomorrow' : `In ${d} days`;
  }
  /* Calendar helpers: a Google Calendar link per session, and one .ics file that adds every upcoming session at once (works with any calendar app). */
  const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const coachName = (b) => { const co = (typeof COACH !== 'undefined' ? COACH : []).find((x) => x.id === b.c); return co ? co.n : 'your coach'; };
  const gcal = (b) => { const link = b.m && /^https:\/\//.test(b.m) ? b.m : ''; return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: 'Repwise coaching with ' + coachName(b), dates: stamp(b.start) + '/' + stamp(b.end || b.start), details: 'Repwise 1-to-1 video session (' + b.dur + ' min).' + (link ? '\nJoin: ' + link : '') + (b.ref ? '\nBooking ' + b.ref : ''), location: link || 'Video call' }).toString(); };
  const icsText = (list) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Repwise//Coaching//EN', 'CALSCALE:GREGORIAN', ...list.flatMap(({ b }) => { const link = b.m && /^https:\/\//.test(b.m) ? b.m : ''; return ['BEGIN:VEVENT', `UID:rw-${b.ref || b.id || stamp(b.start)}@repwise`, 'DTSTAMP:' + stamp(new Date().toISOString()), 'DTSTART:' + stamp(b.start), 'DTEND:' + stamp(b.end || b.start), 'SUMMARY:Repwise coaching with ' + coachName(b), 'DESCRIPTION:' + ('Video session (' + b.dur + ' min).' + (link ? ' Join: ' + link : '')).replace(/[\n,;]/g, ' '), link ? 'URL:' + link : '', 'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:Coaching session in 30 minutes', 'END:VALARM', 'END:VEVENT'].filter(Boolean); }), 'END:VCALENDAR'].join('\r\n');
  function downloadIcs(list, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([icsText(list)], { type: 'text/calendar' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  window.RWics = { one: (i) => { const x = split(U()).up.find((r) => r.i === i); if (x) downloadIcs([x], 'repwise-session.ics'); }, all: () => { const { up } = split(U()); if (up.length) downloadIcs(up, 'repwise-sessions.ics'); } };
  const dayKey = (iso) => part(new Date(iso), { year: 'numeric', month: '2-digit', day: '2-digit' });
  function dayLabel(iso) { const k = dayKey(iso), t = dayKey(new Date().toISOString()), tm = dayKey(new Date(Date.now() + 864e5).toISOString()); return k === t ? 'Today' : k === tm ? 'Tomorrow' : part(new Date(iso), { weekday: 'long', day: 'numeric', month: 'short' }); }
  function groupedUpcoming(up) { const g = []; up.forEach((r) => { const k = dayKey(r.b.start), last = g[g.length - 1]; if (last && last.k === k) last.items.push(r); else g.push({ k, label: dayLabel(r.b.start), items: [r] }); });
    return g.map((d) => `<div class="sday"><div class="sday-h"><h4>${esc(d.label)}</h4><span>${d.items.length} session${d.items.length === 1 ? '' : 's'}${new Set(d.items.map((r) => r.b.c)).size > 1 ? ` with ${new Set(d.items.map((r) => r.b.c)).size} coaches` : ''}</span></div><div class="slist">${d.items.map(sessionCard).join('')}</div></div>`).join(''); }
  function sessionCard({ b, i, live }) {
    const co = (typeof COACH !== 'undefined' ? COACH : []).find((x) => x.id === b.c), d = new Date(b.start);
    const soon = live && Date.parse(b.start) - Date.now() < 30 * 60000, link = b.m && /^https:\/\//.test(b.m) ? b.m : '';
    const note = link ? '' : b.s === 'confirmed' && live ? (b.ms === 'failed' ? 'We could not create the video link automatically. Your coach or our team will send you one before the session.' : 'Your video link will be emailed before the session.') : '';
    return `<article class="scard ${live ? 'up' : 'past'} ${esc(b.s || '')}"><div class="sdate" aria-hidden="true"><em>${esc(part(d, { weekday: 'short' }))}</em><b>${esc(part(d, { day: 'numeric' }))}</b><span>${esc(part(d, { month: 'short' }))}</span></div>
<div class="sbody"><div class="stop"><img class="avs" src="${esc(co && co.img ? co.img : `/img/coaches/${b.c}.svg`)}" alt="" width="44" height="44"><div class="sname"><h4>${esc(co ? co.n : 'Your coach')}</h4><p>${esc(b.g || (co ? co.s : ''))}</p></div><span class="sbadge ${SCLS[b.s] ?? ''}">${esc(STATUS[b.s] || b.s || 'Booked')}</span></div>
<div class="smeta"><span>${I('clock', 16)}${esc(part(d, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }))}</span><span>${I('video', 16)}${b.dur} min video call</span>${live ? `<span class="cd" data-cd="${esc(b.start)}|${esc(b.end || '')}">${esc(countdown(b.start, b.end))}</span>` : ''}</div>
${note ? `<p class="snote">${esc(note)}</p>` : ''}${b.paid ? `<p class="snote">Paid ${esc(b.paid)} · ref ${esc(b.ref)}</p>` : ''}
<div class="sact">${link ? `<a class="btn ${soon ? 'hot' : 'ghost'} sm" href="${esc(link)}" target="_blank" rel="noopener">${I('video', 16)}Join video call</a>` : ''}${live ? `<a class="btn ghost sm" href="${esc(gcal(b))}" target="_blank" rel="noopener">${I('calendar', 16)}Google Calendar</a><button type="button" class="btn ghost sm" data-x="ics-one" data-i="${i}">.ics</button>` : ''}${['confirmed', 'completed', 'no_show'].includes(b.s) ? `<a class="btn ghost sm" href="/messages?coach=${esc(b.c)}">${I('chat', 16)}Message coach</a>` : ''}
${live ? `<button type="button" class="btn ghost sm" data-a="resched" data-i="${i}">Reschedule</button><button type="button" class="btn ghost sm danger" data-a="unbook" data-i="${i}">Cancel</button>` : ''}</div></div></article>`;
  }
  function sessionsHtml(u) {
    if (!u) return '<p class="fine">Log in to see your booked sessions.</p>';
    if (!(u.bookings || []).length) return `<div class="empty"><b>No sessions yet</b>Book a one-to-one video session with a coach.<br><a class="btn hot sm" href="/coaching">Book a session</a></div>`;
    const { up, past } = split(u);
    return `${up.length ? `<div class="sup-head"><h4 class="sub">Upcoming</h4>${up.length > 1 ? '<button type="button" class="btn ghost sm" data-x="ics-all">Add all to calendar (.ics)</button>' : ''}</div>${groupedUpcoming(up)}` : '<div class="empty small"><b>No upcoming sessions</b>Pick a time with your coach.<br><a class="btn hot sm" href="/coaching">Book a session</a></div>'}
${past.length ? `<details class="past"${up.length ? '' : ' open'}><summary>Past sessions <span>${past.length}</span></summary><div class="slist">${past.map(sessionCard).join('')}</div></details>` : ''}`;
  }
  window.sess = () => sessionsHtml(U());
  const coachingCard = (u) => { const { up, past } = split(u); return `<div class="card csess" data-panel="coaching"><div class="pn-head"><div><h3>Coaching sessions</h3><p class="fine">${up.length} upcoming · ${past.length} past</p></div><a class="btn hot sm" href="/coaching">${I('plus', 16)}Book a session</a></div>${sessionsHtml(u)}</div>`; };
  setInterval(() => document.querySelectorAll('[data-cd]').forEach((el) => { const [s, e] = el.dataset.cd.split('|'); el.textContent = countdown(s, e); }), 30000);

  /* ================= membership and billing ================= */
  const BSTAT = { active: 'Active', past_due: 'Payment failed', cancelled: 'Cancelled', expired: 'Expired', pending: 'Payment pending', none: 'Free plan' };
  const BCLS = { active: 'ok', past_due: 'bad', cancelled: '', expired: '', pending: 'warn', none: '' };
  function periodBar(m) {
    if (!m.startsAt || !m.endsAt) return ''; const s = Date.parse(m.startsAt), e = Date.parse(m.endsAt), n = Date.now(); if (!(e > s)) return '';
    const pct = Math.max(0, Math.min(100, ((n - s) / (e - s)) * 100)), days = Math.max(0, Math.ceil((e - n) / 864e5));
    return `<div class="period"><div class="pbar2" role="progressbar" aria-label="Membership period used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><b style="width:${pct.toFixed(1)}%"></b></div><div class="pl"><span>${esc(m.startedOn)}</span><b>${days} day${days === 1 ? '' : 's'} left</b><span>${esc(m.endsOn)}</span></div></div>`;
  }
  function payStatus(h) {
    if (h.refunded >= h.amount && h.amount) return ['Refunded', 'vio']; if (h.refunded) return [`Partly refunded (${money(h.refunded)})`, 'vio']; if (h.refundPending) return ['Refund pending', 'warn'];
    return h.status === 'paid' ? ['Paid', 'ok'] : h.status === 'failed' ? ['Failed', 'bad'] : h.status === 'needs_refund' ? ['Refund due', 'warn'] : ['Pending', 'warn'];
  }
  function billingHtml(r) {
    const m = r.membership, st = m.status, member = ['active', 'past_due', 'cancelled'].includes(st), free = st === 'none' || st === 'expired' || st === 'pending';
    const line = st === 'none' ? 'You are on the Free plan. Upgrade to unlock exercise demos and save on coaching.' : st === 'pending' ? 'Your payment is being confirmed. This page updates when the payment provider confirms it.' : st === 'expired' ? `Your ${esc(m.label)} membership ended on ${esc(m.endsOn)}.`
      : st === 'cancelled' ? `Cancelled on ${esc(m.cancelledOn)}. You keep access until ${esc(m.endsOn)} and will not be charged again.` : st === 'past_due' ? `Your latest renewal payment failed. Access continues until ${esc(m.endsOn)}.` : m.autoRenew ? `Renews automatically on ${esc(m.endsOn)}.` : `Paid until ${esc(m.endsOn)}. This plan does not renew by itself.`;
    const facts = member
      ? [['Plan', esc(m.label)], ['Started', esc(m.startedOn)], [st === 'cancelled' ? 'Access until' : m.autoRenew ? 'Renews on' : 'Paid until', esc(m.endsOn)], ['Renewal', m.autoRenew ? 'Automatic' : 'Manual (prepaid)']]
      : [['Plan', st === 'expired' ? esc(m.label) + ' (ended)' : 'Free'], ['Exercise demos', 'Locked'], ['Coaching discount', 'Not included']];
    const paid = r.history.filter((h) => h.status === 'paid'), total = paid.reduce((n, h) => n + h.amount - h.refunded, 0), refunded = r.history.reduce((n, h) => n + (h.refunded || 0), 0);
    const ben = member
      ? [['check', 'All exercise demos unlocked'], ['check', `${m.discount}% off every coaching session`]]
      : [['lock', 'Exercise demos', 'Pro'], ['lock', 'Discount on every coaching session', 'Pro']];
    const hist = r.history.length ? `<div class="pays" role="table" aria-label="Payment history"><div class="pay head" role="row"><span role="columnheader">Date</span><span role="columnheader">Description</span><span role="columnheader">Amount</span><span role="columnheader">Status</span><span></span></div>${r.history.map((h) => {
      const [label, cls] = payStatus(h), d = new Date(h.date.replace(' ', 'T') + (/Z$/.test(h.date) ? '' : 'Z'));
      return `<div class="pay" role="row"><span class="pdate" role="cell"><b>${esc(d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))}</b>${h.method ? `<small>${esc(h.method)}</small>` : ''}</span><span class="pdesc" role="cell">${esc(h.description)}${h.reason ? `<small class="why">${esc(h.reason)}</small>` : ''}</span><span class="pamt" role="cell">${money(h.amount)}</span><span role="cell"><span class="sbadge ${cls}">${esc(label)}</span></span><span class="prec" role="cell">${h.receipt ? `<a href="${esc(h.receipt)}" target="_blank" rel="noopener">${I('receipt', 15)}Receipt</a>` : ''}</span></div>`;
    }).join('')}</div>` : '<div class="empty small"><b>No payments yet</b>Your receipts will be listed here.</div>';
    return `<div class="pn-head"><div><h3>Membership and billing</h3></div></div>
<div class="bill-hero ${esc(st)}"><div class="bh-main"><span class="sbadge ${BCLS[st] ?? ''}">${esc(BSTAT[st] || st)}</span><h4>${member || st === 'expired' ? esc(m.label) : 'Free plan'}</h4><p>${line}</p>${member ? periodBar(m) : ''}
<div class="bh-act">${free && st !== 'pending' ? `<a class="btn hot" href="/pricing">${I('sparkle', 16)}${st === 'expired' ? 'Renew membership' : 'Upgrade to Pro'}</a>` : ''}${member ? '<a class="btn ghost" href="/pricing">Change or renew plan</a>' : ''}${['active', 'past_due'].includes(st) ? '<button class="btn ghost danger" data-x="cancel-sub">Cancel membership</button>' : ''}</div></div>
<dl class="bh-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></div>
${st === 'past_due' ? `<div class="bill-alert bad" role="alert">${I('alert', 20)}<div><b>Your renewal payment failed</b><p>Check your bank or UPI app, or renew now. You keep access until ${esc(m.endsOn)}.</p></div><a class="btn hot sm" href="/pricing">Renew now</a></div>` : ''}
<ul class="bh-ben">${ben.map(([ic, t, tag]) => `<li class="${ic === 'lock' ? 'locked' : ''}">${I(ic, 18)}<span>${esc(t)}</span>${tag ? `<em>${tag}</em>` : ''}</li>`).join('')}</ul>
<div class="bill-stats"><div><b>${money(total)}</b><span>Total paid</span></div><div><b>${paid.length}</b><span>Payment${paid.length === 1 ? '' : 's'}</span></div>${refunded ? `<div><b>${money(refunded)}</b><span>Refunded</span></div>` : ''}</div>
<h4 class="sub">Payment history</h4>${hist}
<details class="terms"><summary>Billing terms</summary><p><b>Cancellation.</b> ${esc(r.terms.cancellation)}</p><p><b>Renewal.</b> ${esc(r.terms.renewal)}</p><p><b>Coaching sessions.</b> ${esc(r.terms.sessions)}</p></details>`;
  }
  async function loadBilling(card) {
    const my = ++DB.bseq;
    try { const r = await api('GET', '/billing'); if (my !== DB.bseq || !card.isConnected) return; DB.billing = r; card.innerHTML = billingHtml(r); }
    catch (e) { if (my === DB.bseq && card.isConnected) card.innerHTML = `<h3>Membership and billing</h3><div class="banner" role="alert"><p>${esc(e.message)}</p><button class="btn ghost sm" data-x="bill-retry">Try again</button></div>`; }
  }
  window.RWM.afterDash = () => {
    const root = $('dashBody'); if (!root || !U()) return; const card = document.createElement('div'); card.className = 'card billing'; card.id = 'billingBox';
    card.innerHTML = DB.billing ? billingHtml(DB.billing) : '<h3>Membership and billing</h3><div class="sk t" style="width:60%"></div><div class="sk b" style="height:120px"></div>'; root.appendChild(card); loadBilling(card);
  };

  /* ================= overview extras: week at a glance and AI shortcuts ================= */
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function weekCard(u) {
    const now = new Date(), mon = new Date(now); mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const days = [...Array(7)].map((_, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); const k = ymd(d); return { k, l: d.toLocaleDateString('en-IN', { weekday: 'short' }), m: (u.logs || []).filter((x) => x.d === k).reduce((s, x) => s + x.m, 0), now: k === ymd(now), fut: k > ymd(now) }; });
    const mx = Math.max(45, ...days.map((x) => x.m)), tot = days.reduce((s, x) => s + x.m, 0), goal = u.goal || 150, pct = Math.min(100, Math.round((100 * tot) / goal));
    return `<div class="card wk-card"><div class="pn-head"><div><h3>This week at a glance</h3><p class="fine">Minutes trained each day</p></div><span class="sbadge ${pct >= 100 ? 'ok' : 'warn'}">${tot} / ${goal} min</span></div>
<div class="wbars" role="img" aria-label="Minutes per day this week">${days.map((x) => `<div class="wb ${x.now ? 'now' : ''} ${x.fut ? 'fut' : ''}" title="${x.l}: ${x.m} min"><em>${x.m || ''}</em><div class="wcol"><i style="height:${x.m ? Math.max(6, Math.round((x.m / mx) * 100)) : 0}%"></i></div><span>${x.l}</span></div>`).join('')}</div></div>`;
  }
  function aiCard() {
    const T = [['chat', 'Ask the coach', 'Training and recovery questions', '/ai-coach'], ['sparkle', 'Generate a workout', 'A plan built around your week', '/workout-generator'], ['receipt', 'Nutrition log', 'Meals, macros and targets', '/nutrition'], ['chart', 'Progress report', 'Weekly and monthly insights', '/progress/insights']];
    return `<div class="card ai-card"><div class="pn-head"><div><h3>AI Coach</h3><p class="fine">Your assistant for training, food and progress</p></div><span class="sbadge vio">AI</span></div><div class="ai-tiles">${T.map(([ic, t, s, h], i) => `<a class="ai-t a${i}" href="${h}"><span>${I(ic, 20)}</span><b>${t}</b><small>${s}</small></a>`).join('')}</div></div>`;
  }
  function extras(root, u) {
    const today = root.querySelector(':scope > .today'); if (!today) return;
    ['plan', 'chart', 'video', 'clock'].forEach((ic, i) => { const c = today.children[i], h = c && c.querySelector('h4'); if (h && !h.querySelector('.ci')) { c.classList.add('tc' + i); h.insertAdjacentHTML('afterbegin', `<span class="ci">${I(ic, 17)}</span>`); } });
    root.querySelectorAll(':scope > .stats .stat').forEach((s, i) => s.classList.add('sc' + i));
    const row = document.createElement('div'); row.className = 'ov-row'; row.dataset.panel = 'overview'; row.innerHTML = weekCard(u) + aiCard(); today.after(row);
  }

  /* ================= header, tabs, panels ================= */
  function head(u) {
    const hr = new Date().getHours(), g = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening', pro = u.tier && u.tier !== 'free', m = u.membership || {}, n = window.RWchat ? window.RWchat.unread() : 0;
    return `<div class="dash-head" id="dashHead" data-panel="head"><div class="dh-who"><p class="dh-date">${esc(new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()))}</p><h3>${g}, ${esc((u.name || '').split(' ')[0])}</h3><span class="plan-chip ${pro ? 'pro' : ''}">${pro ? esc(m.label || 'Pro') : 'Free plan'}</span></div>
<div class="dh-actions"><button type="button" class="btn ghost sm" data-x="dh-log">${I('plus', 16)}Log workout</button><a class="btn ghost sm" href="/ai-coach">${I('sparkle', 16)}AI Coach</a><a class="btn ghost sm" href="/plan">${I('plan', 16)}Plan builder</a><a class="btn ghost sm" href="/coaching">${I('video', 16)}Book a session</a><a class="btn ghost sm" href="/messages">${I('chat', 16)}Messages<b class="dot" id="dhMsgN" ${n ? '' : 'hidden'}>${n}</b></a>${pro ? '' : `<a class="btn hot sm" href="/pricing">${I('sparkle', 16)}Upgrade to Pro</a>`}</div></div>`;
  }
  function tabs(u) {
    const plans = (u.plans || []).length + (u.saved ? 1 : 0), up = split(u).up.length, due = u.membership && u.membership.status === 'past_due';
    const badge = { plans: plans ? `<em>${plans}</em>` : '', coaching: up ? `<em>${up}</em>` : '', billing: due ? '<i class="alert-dot" aria-label="Payment failed"></i>' : '' };
    return `<nav class="dash-tabs" role="tablist" aria-label="Dashboard sections">${tabList(u).map(([id, label]) => `<button type="button" role="tab" id="dtab-${id}" data-x="dash-tab" data-v="${id}" aria-selected="${DB.tab === id}" tabindex="${DB.tab === id ? 0 : -1}">${label}${badge[id] || ''}</button>`).join('')}</nav>`;
  }
  function organize() {
    const root = $('dashBody'), u = U(); if (!root || !u || !u.plans || !root.firstElementChild) return;
    if (DB.urlSeen !== location.search) { DB.urlSeen = location.search; const t = new URLSearchParams(location.search).get('tab'); if (tabList(u).some(([id]) => id === t)) { DB.tab = t; DB.picked = true; } }
    if (u.role === 'trainer' && !DB.picked) DB.tab = 'trainer'; // a trainer's first stop is their own sessions
    else if (u.role !== 'trainer' && DB.tab === 'trainer') DB.tab = 'overview';
    root.querySelectorAll(':scope > .dash-head, :scope > .dash-tabs').forEach((e) => e.remove());
    const kids = [...root.children]; kids[0].dataset.panel = 'legacy'; // the old greeting card is replaced by the header below
    let zone = 'overview';
    for (const el of kids.slice(1)) {
      if (el.id === 'myPlans') { el.dataset.panel = 'plans'; zone = 'done'; }
      else if (el.id === 'myOffers') el.dataset.panel = 'offers';
      else if (el.id === 'trainerPanel') el.dataset.panel = 'trainer';
      else if (el.id === 'billingBox') el.dataset.panel = 'billing';
      else if (el.querySelector && (el.querySelector(':scope > h3') || {}).textContent === 'Upcoming coaching sessions') { const t = document.createElement('div'); t.innerHTML = coachingCard(u); el.replaceWith(t.firstElementChild); }
      else if (zone === 'overview') { el.dataset.panel = 'overview'; if (el.classList.contains('stats')) zone = 'training'; }
      else if (zone === 'training') el.dataset.panel = 'training';
    }
    kids[0].insertAdjacentHTML('afterend', head(u) + tabs(u)); root.dataset.tab = DB.tab; extras(root, u); glimpse(root, u);
  }

  /* Without a membership the dashboard is a glimpse: tracking and logging are locked, and your own numbers stay blurred.
     The server only sends the three latest entries to a free account, so nothing hidden here is in the page. */
  const SAMPLE = '<div class="card gl-sample" aria-hidden="true"><h3>Your progress</h3><div class="gls-row">' + [38, 52, 44, 70, 58, 82, 64].map((h) => `<i style="height:${h}%"></i>`).join('') + '</div><div class="gls-stats"><span><b>12</b>workouts</span><span><b>5</b>day streak</span><span><b>8.4h</b>this month</span></div></div>';
  function glimpse(root, u) {
    const a = u.access; if (!a || !window.RWacc) return; const A = window.RWacc;
    root.querySelectorAll('.gl-note').forEach((n) => n.remove());
    if (!a.tracking) {
      root.querySelectorAll(':scope > .stats').forEach((st) => { st.classList.add('gl-blur'); st.insertAdjacentHTML('afterend', `<div class="gl-note" data-panel="overview">${A.lock('tracking', { slim: true })}</div>`); });
      root.querySelectorAll(':scope > [data-panel=training]').forEach((el) => { el.hidden = true; el.dataset.glimpseHidden = '1'; });
      const last = [...root.querySelectorAll(':scope > [data-panel=training]')].pop() || root.querySelector(':scope > [data-panel=overview]:last-of-type');
      (last || root.lastElementChild).insertAdjacentHTML('afterend', `<div class="gl gl-note" data-panel="training">${SAMPLE.replace('class="card gl-sample"', 'class="card gl-sample gl-blur"')}<div class="gl-over">${A.lock('tracking')}</div></div>`);
    }
    if (!a.events || !a.programs) { const o = root.querySelector(':scope > [data-panel=offers]'); if (o) o.insertAdjacentHTML('afterbegin', `<div class="gl-note">${A.lock('events', { slim: true, title: 'Events and programs are for members', text: 'You can see what you booked before. Registering for events and enrolling in programs needs a membership.' })}</div>`); }
    if (!a.coaching) { const c = root.querySelector('[data-panel=coaching]'); if (c) c.insertAdjacentHTML('afterbegin', `<div class="gl-note">${A.lock('coaching', { slim: true })}</div>`); }
  }

  const _dash = dash; dash = function () { _dash(); organize(); };
  function setTab(id, focus) {
    const root = $('dashBody'); if (!root || !tabList(U()).some(([t]) => t === id)) return; DB.tab = id; DB.picked = true; root.dataset.tab = id;
    root.querySelectorAll('.dash-tabs [role=tab]').forEach((b) => { const on = b.dataset.v === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
    history.replaceState(null, '', id === 'overview' ? '/dashboard' : `/dashboard?tab=${id}`); DB.urlSeen = location.search;
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-x]'); if (!el) return; const x = el.dataset.x;
    if (x === 'dash-tab') setTab(el.dataset.v);
    else if (x === 'ics-one') window.RWics.one(+el.dataset.i);
    else if (x === 'ics-all') window.RWics.all();
    else if (x === 'dh-log') { setTab('training'); requestAnimationFrame(() => { const lm = $('lm'); if (lm) { lm.scrollIntoView({ block: 'center' }); lm.focus(); } }); }
    else if (x === 'bill-retry') { const c = $('billingBox'); if (c) loadBilling(c); }
  });
  document.addEventListener('keydown', (e) => {
    const t = e.target.closest && e.target.closest('.dash-tabs [role=tab]'); if (!t || !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault(); const ids = tabList(U()).map(([id]) => id), i = ids.indexOf(t.dataset.v), n = e.key === 'Home' ? 0 : e.key === 'End' ? ids.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + ids.length) % ids.length; setTab(ids[n], true);
  });
  window.addEventListener('rw:unread', (e) => { const n = $('dhMsgN'); if (n) { n.textContent = e.detail.count; n.hidden = !e.detail.count; } });
  window.addEventListener('rw:page', (e) => { if (e.detail.page === 'dashboard') { DB.urlSeen = null; const t = new URLSearchParams(location.search).get('tab'); if (tabList(U()).some(([id]) => id === t)) { DB.tab = t; DB.picked = true; const root = $('dashBody'); if (root && root.querySelector('.dash-tabs')) setTab(t); } } });

  /* ================= training: quick minutes and workout type chips in the Add workout panel ================= */
  const syncLog = () => {
    const lm = $('lm'), lt = $('lt'); if (!lm || !lt) return;
    document.querySelectorAll('[data-lg=min]').forEach((b) => b.setAttribute('aria-pressed', String(+lm.value === +b.dataset.v)));
    document.querySelectorAll('[data-lg=type]').forEach((b) => b.setAttribute('aria-pressed', String(lt.value === b.dataset.v)));
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lg]'); if (!b) return; const lm = $('lm'), lt = $('lt'); if (!lm || !lt) return;
    if (b.dataset.lg === 'min') { lm.value = b.dataset.v; DR.m = lm.value; } else { lt.value = b.dataset.v; DR.t = b.dataset.v; }
    syncLog();
  });
  document.addEventListener('input', (e) => { if (e.target.id === 'lm') syncLog(); });
})();
