/* Repwise membership and coaching screens: pricing from the server's plan list, checkout summaries, billing history and receipts,
   booking with slots shown in the member's own time zone, and cancel / reschedule with the refund rules spelled out.
   All prices, refunds and access are decided by the server; this file only displays them and sends the member's choices. */
(() => {
  'use strict';
  const $ = (i) => document.getElementById(i);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const api = (m, p, b) => window.RWcall(m, p, b);
  const FOCUS = (window.RWfocus = ['Build muscle', 'Lose fat', 'Get stronger', 'Fix my form']);
  const IST = (window.RWTZ = 'Asia/Kolkata'); // every booking is shown and made in Indian Standard Time
  const tz = () => IST;
  const f = (iso, o) => new Intl.DateTimeFormat('en-IN', { timeZone: tz(), ...o }).format(new Date(iso));
  const when = (iso) => f(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const dayKey = (iso) => f(iso, { year: 'numeric', month: '2-digit', day: '2-digit' }).split('/').reverse().join('-');
  const money = (p) => '\u20b9' + (p / 100).toLocaleString('en-IN');
  let CFG = null, cfgFail = false;
  const M = window.RWM;
  M.when = (iso) => when(iso);

  const planList = () => window.RWplans || [];
  const rank = (id) => { const p = planList().find((x) => x.id === id); return p && p.months ? (p.tier === 'coaching' ? 1000 : 0) + p.months : 0; };
  const per = (m) => (m === 1 ? '/month' : m === 12 ? '/year' : m === 6 ? '/6 months' : `/${m} months`);
  // The member's own coaching discount, or what a Pro plan would give a visitor.
  M.disc = () => { const u = U(); if (u && u.membership && u.membership.discount) return u.membership.discount; const p = planList().find((x) => x.tier === 'pro'); return p ? p.discount : 10; };

  /* ---------- pricing ---------- */
  M.pricing = () => {
    const u = U(), cur = u ? u.plan : null, ms = u ? u.membership : null, paid = planList().filter((p) => p.id !== 'free').sort((a, b) => rank(a.id) - rank(b.id));
    const perMonth = (p) => p.price / p.months, bestId = paid.filter((p) => p.tier === 'pro').sort((a, b) => perMonth(a) - perMonth(b))[0]?.id;
    const free = planList().find((p) => p.id === 'free') || { title: 'Free', features: [] };
    const btnFree = !u ? `<button class="btn ghost" data-a="signup">Create free account</button>` : cur === 'free' ? `<button class="btn ghost" disabled>Your current plan</button>` : '';
    const cards = [`<div class="card tier t-free"><span class="tier-tag">Start here</span><h3>${esc(free.title)}</h3><p class="tier-sub">Everything you need to begin</p><div class="price">\u20b90<small> forever</small></div><ul>${free.features.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${btnFree}</div>`];
    for (const p of paid) {
      const soon = ms && ms.endsAt && new Date(ms.endsAt) - Date.now() <= 7 * 864e5, same = cur === p.id;
      let b;
      if (same && !(soon && !ms.autoRenew && ms.status !== 'expired')) b = `<button class="btn ghost" disabled>${ms && ms.status === 'cancelled' ? 'Cancelled, ends ' + esc(ms.endsOn) : 'Your current plan'}</button>`;
      else if (cur && cur !== 'free' && rank(cur) > rank(p.id)) b = `<p class="fine">You are on a higher plan.</p>`;
      else b = `<button class="btn ${p.id === bestId ? 'hot' : ''}" data-a="sub" data-c="${esc(p.id)}">${same ? 'Renew this plan' : cur && cur !== 'free' ? 'Upgrade to this plan' : 'Subscribe'}</button>`;
      cards.push(`<div class="card tier t-m${p.months} ${p.tier === 'coaching' ? 't-coach' : ''} ${p.id === bestId ? 'best' : ''}"><span class="tier-tag">${p.tier === 'coaching' ? 'Coaching' : 'Pro'}</span><h3>${esc(p.title)}</h3><div class="price">${money(p.price * 100)}<small>${per(p.months)}</small></div><p class="fine" style="margin:0 0 10px">${p.months > 1 ? `About ${money(Math.round(perMonth(p)) * 100)} a month. ` : ''}${p.autoRenew ? 'Renews automatically until you cancel.' : 'One payment. Does not renew by itself.'}</p><ul>${p.features.map((x) => `<li>${esc(x.replace(/Premium/g, 'Pro'))}</li>`).join('')}${p.features.some((x) => /off.*coaching/i.test(x)) ? '' : `<li>${p.discount}% off every coaching session</li>`}</ul>${b}</div>`);
    }
    const min = COACH.length ? Math.min(...COACH.map((c) => c.p)) : 0;
    cards.push(`<div class="card tier coach-tier"><div class="ct-head"><span class="tier-tag">One-to-one</span><h3>Coaching sessions</h3><div class="price">${min ? rupee(min) : 'Per session'}<small>${min ? ' from, per session' : ''}</small></div></div><ul><li>One-to-one video session with a coach you choose</li><li>Pick a service, date and time in your own time zone</li><li>Full refund up to ${CFG ? CFG.policy.cancelWindowHours : 24} hours before the start</li><li>Pro members get a discount</li></ul><a class="btn ghost" href="#coaching">Book a session</a></div>`);
    return cards.join('');
  };

  /* ---------- checkout summary (payment details are entered in Razorpay's window, never on this page) ---------- */
  const payBox = (label, disabled) => `<form data-f="pay" data-c="BOOK_OR_PLAN" novalidate><p class="err" id="perr" role="alert"></p><div class="row"><button class="btn hot" type="submit" ${disabled ? 'disabled' : ''}>${label}</button><button class="btn ghost" type="button" data-a="close">Back</button></div></form>`;
  const payLabel = (amount) => !CFG ? 'Loading...' : CFG.payments === 'mock' ? 'Pay (test mode, no money moves)' : CFG.payments === 'none' ? 'Payments are not available yet' : `Pay ${amount} securely`;
  const note = () => `<p class="fine">Payments are handled by Razorpay. Repwise never sees or stores your card, UPI or bank details.</p>`;
  window.checkoutView = function (c, bk) {
    const dis = !CFG || CFG.payments === 'none';
    if (bk) {
      const co = COACH.find((x) => x.id === bk.c), pol = CFG ? CFG.policy : { cancelWindowHours: 24, holdMinutes: 15 };
      return `<h3>Pay for your coaching session</h3><div class="card" style="margin:0 0 12px"><p style="margin:0"><b>${esc(co.n)}</b> \u00b7 ${esc(bk.svcName)} (${bk.dur} min)</p><p style="margin:4px 0">${esc(bk.when)}</p><p class="fine" style="margin:0">Focus: ${esc(bk.g)} \u00b7 times in ${esc(tz())}</p></div>
<p style="margin:0 0 6px">${bk.o > bk.a ? `Price ${rupee(bk.o)}, member discount \u2212${rupee(bk.o - bk.a)}, <b>you pay ${rupee(bk.a)}</b>.` : `<b>You pay ${rupee(bk.a)}</b>.`}</p>
<p class="fine">Your slot is held for ${pol.holdMinutes} minutes while you pay. The session is confirmed only after Razorpay confirms the payment. Cancel at least ${pol.cancelWindowHours} hours before the start for a full refund; later cancellations are not refunded automatically. You can reschedule up to ${pol.rescheduleWindowHours || pol.cancelWindowHours} hours before the start.</p>${note()}${payBox(payLabel(rupee(bk.a)), dis).replace('BOOK_OR_PLAN', 'book')}`;
    }
    const p = planList().find((x) => x.id === c); if (!p) return '<h3>Plan not found</h3><p>Please close this window and try again.</p>';
    const end = new Date(), u = U(); end.setMonth(end.getMonth() + p.months); const up = u && u.plan !== 'free' && u.plan !== c;
    return `<h3>${esc(p.title)}</h3><p style="margin:0 0 8px"><b>${money(p.price * 100)}</b> ${per(p.months)}</p>
<p>${p.autoRenew ? `You are charged ${money(p.price * 100)} now and again every ${p.months === 1 ? 'month' : p.months === 12 ? 'year' : p.months + ' months'} until you cancel. Your bank or UPI app asks you to approve the repeat payments.` : `One payment for ${p.months === 12 ? 'a year' : p.months + ' month' + (p.months > 1 ? 's' : '')}, until about ${end.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}. It does not renew by itself.`}</p>
${up ? `<p class="fine">Switching plans: you pay the full price and the new plan replaces the remaining time on your current one.</p>` : ''}
<p class="fine"><b>Cancellation:</b> cancel any time from your dashboard. You keep access to the end of the period you have paid for and are not charged again. We do not refund the unused part of a period.</p>${note()}${payBox(payLabel(money(p.price * 100)), dis).replace('BOOK_OR_PLAN', esc(c))}`;
  };

  /* ---------- slot picker: a month calendar plus time chips, always in Indian Standard Time ---------- */
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const istDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const istHour = (iso) => parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', hour12: false }).format(new Date(iso)), 10) % 24;
  const PARTS = [['Morning', (h) => h < 12], ['Afternoon', (h) => h >= 12 && h < 17], ['Evening', (h) => h >= 17]];
  function picker(el, { coach, service, onPick, kept }) {
    let seq = 0, by = {}, day = null, ym = null;
    const today = istDate(), skel = '<div class="sk h" style="width:40%"></div><div class="sk b" style="height:220px"></div>';
    el.innerHTML = skel;
    async function load() {
      const my = ++seq; el.innerHTML = skel;
      try {
        const span = Math.min(90, (CFG && CFG.policy && CFG.policy.horizonDays) || 60) + 1, froms = [];
        for (let o = 0; o < span; o += 14) { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + o); froms.push(d.toISOString().slice(0, 10)); }
        const rs = await Promise.all(froms.map((fr) => api('GET', `/coaches/${encodeURIComponent(coach)}/slots?service=${encodeURIComponent(service)}&from=${fr}&days=14`))); if (my !== seq) return;
        by = {}; rs.forEach((r) => r.slots.forEach((s) => { (by[dayKey(s.start)] = by[dayKey(s.start)] || []).push(s); })); Object.values(by).forEach((a) => a.sort((x, y) => x.start.localeCompare(y.start)));
        const keys = Object.keys(by).sort(); day = kept && by[dayKey(kept)] ? dayKey(kept) : keys[0] || null; ym = (day || today).slice(0, 7); draw();
      } catch (e) { if (my === seq) el.innerHTML = `<div class="banner" role="alert"><p>${esc(e.message)}</p><button class="btn ghost sm" type="button" data-x="slots-retry">Try again</button></div>`; }
    }
    function calendar() {
      const [y, m] = ym.split('-').map(Number), first = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7, n = new Date(Date.UTC(y, m, 0)).getUTCDate(), keys = Object.keys(by).sort();
      const prevOk = ym > today.slice(0, 7), nextOk = keys.length && ym < keys[keys.length - 1].slice(0, 7), cells = [];
      for (let i = 0; i < first; i++) cells.push('<span class="cal-pad"></span>');
      for (let d = 1; d <= n; d++) {
        const k = `${ym}-${String(d).padStart(2, '0')}`, has = by[k], cls = ['cal-d', has ? 'has' : '', k === today ? 'today' : '', k === day ? 'sel' : ''].join(' ');
        cells.push(`<button type="button" class="${cls}" data-d="${k}" ${has ? '' : 'disabled'} aria-pressed="${k === day}" aria-label="${d} ${MONTHS[m - 1]}${has ? ', ' + has.length + ' times open' : ', no times'}"><b>${d}</b>${has ? `<i>${has.length}</i>` : ''}</button>`);
      }
      return `<div class="cal" role="group" aria-label="Choose a date"><div class="cal-head"><button type="button" class="cal-nav" data-mo="-1" ${prevOk ? '' : 'disabled'} aria-label="Previous month">&lsaquo;</button><h4>${MONTHS[m - 1]} ${y}</h4><button type="button" class="cal-nav" data-mo="1" ${nextOk ? '' : 'disabled'} aria-label="Next month">&rsaquo;</button></div>
<div class="cal-wd">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => `<span>${w}</span>`).join('')}</div><div class="cal-grid">${cells.join('')}</div>
<p class="cal-key"><span><i class="k-has"></i>Times open</span><span><i class="k-today"></i>Today</span><span><i class="k-sel"></i>Selected</span></p></div>`;
    }
    function times() {
      if (!day) return '<div class="empty small"><b>Pick a date</b>Open days are marked on the calendar.</div>';
      const list = by[day] || [], label = f(list[0].start, { weekday: 'long', day: 'numeric', month: 'long' });
      const groups = PARTS.map(([name, test]) => { const g = list.filter((s) => test(istHour(s.start))); return g.length ? `<div class="tm-grp"><h5>${name}</h5><div class="tm-chips">${g.map((s) => `<button type="button" class="tm" data-s="${s.start}" aria-pressed="${kept === s.start}">${esc(f(s.start, { hour: 'numeric', minute: '2-digit' }))}</button>`).join('')}</div></div>` : ''; }).join('');
      return `<div class="tm-head"><h4>${esc(label)}</h4><span class="tz-badge">IST · UTC+5:30</span></div>${groups}<p class="tm-sel" id="tmSel">${kept && by[day].some((s) => s.start === kept) ? 'Selected: ' + esc(when(kept)) : 'Choose a time to continue.'}</p>`;
    }
    function draw() {
      if (!Object.keys(by).length) { el.innerHTML = '<div class="empty"><b>No open times</b>This coach has no free slots right now. Try another coach.</div>'; return; }
      el.innerHTML = `<div class="slotpick">${calendar()}<div class="times" id="tmBox">${times()}</div></div>`;
    }
    el.onclick = (e) => {
      const d = e.target.closest('[data-d]'), s = e.target.closest('[data-s]'), r = e.target.closest('[data-x=slots-retry]'), mo = e.target.closest('[data-mo]');
      if (r) load();
      else if (mo) { const [y, m] = ym.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 + +mo.dataset.mo, 1)); ym = t.toISOString().slice(0, 7); draw(); }
      else if (d && !d.disabled) { day = d.dataset.d; draw(); }
      else if (s) { kept = s.dataset.s; el.querySelectorAll('[data-s]').forEach((b) => b.setAttribute('aria-pressed', String(b === s))); const t = $('tmSel'); if (t) t.textContent = 'Selected: ' + when(kept); onPick(kept); }
    };
    load(); return { reload: load };
  }

  /* ---------- the booking panel ---------- */
  const B = { coach: null, service: null, start: null, focus: FOCUS[0], pk: null };
  const svc = () => (CFG ? CFG.services.find((s) => s.id === B.service) || CFG.services[0] : null);
  M.pick = (id) => { B.coach = id; B.start = null; drawBook(); };
  M.reload = () => { if (!CFG && !cfgFail) loadCfg(); else drawBook(); };
  function priceFor(co, sv) { const list = Math.round(co.p * sv.pricePct / 100); return { o: list, a: Math.round(list * (100 - (U() && U().membership && U().membership.discount ? U().membership.discount : 0)) / 100) }; }
  function drawBook() {
    const el = $('bookBox'); if (!el) return;
    if (cfgFail) { el.innerHTML = `<div class="banner" role="alert"><p>We could not load the booking options.</p><button class="btn ghost sm" data-x="cfg-retry">Try again</button></div>`; return; }
    if (!CFG || !COACH.length) { el.innerHTML = COACH.length || !CFG ? '<div class="sk h" style="width:50%"></div><div class="sk b"></div>' : '<div class="empty"><b>No coaches available yet</b>Check back soon.</div>'; return; }
    if (!B.coach || !COACH.find((c) => c.id === B.coach)) B.coach = COACH[0].id; if (!B.service) B.service = CFG.services[0].id;
    const co = COACH.find((c) => c.id === B.coach), sv = svc(), pr = priceFor(co, sv);
    el.innerHTML = `<div class="form"><label class="f">Coach<select id="bk-coach">${COACH.map((c) => `<option value="${esc(c.id)}" ${c.id === B.coach ? 'selected' : ''}>${esc(c.n)}</option>`).join('')}</select></label>
<label class="f">Service<select id="bk-svc">${CFG.services.map((s) => `<option value="${esc(s.id)}" ${s.id === B.service ? 'selected' : ''}>${esc(s.name)} (${s.durationMin} min)</option>`).join('')}</select></label>
<label class="f">Focus<select id="bk-focus">${FOCUS.map((x) => `<option ${x === B.focus ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label></div>
<p class="fine" style="margin:14px 0 10px">All times are in <b>Indian Standard Time (IST, UTC+5:30)</b>.</p><div id="bk-slots"></div>
<p style="margin:14px 0 6px">${pr.o > pr.a ? `<s style="color:var(--mute)">${rupee(pr.o)}</s> <b>${rupee(pr.a)}</b> <span class="badge pro">${M.disc()}% member discount</span>` : `<b>${rupee(pr.a)}</b>`} for ${sv.durationMin} minutes</p>
<p class="fine" style="margin:0 0 10px">Free cancellation up to ${CFG.policy.cancelWindowHours} hours before the start. ${CFG.meetings === 'automatic' ? 'A Google Meet link is created for every confirmed session.' : 'Your coach sends the video link before the session.'}</p>
<button class="btn" id="bk-go" type="button" ${B.start ? '' : 'disabled'}>${B.start ? 'Continue to payment' : 'Choose a time'}</button>`;
    B.pk = picker($('bk-slots'), { coach: B.coach, service: B.service, kept: B.start, onPick: (s) => { B.start = s; const g = $('bk-go'); g.disabled = false; g.textContent = 'Continue to payment'; $('bmsg').textContent = ''; } });
  }
  document.addEventListener('change', (e) => {
    if (e.target.id === 'bk-coach') { B.coach = e.target.value; B.start = null; drawBook(); } else if (e.target.id === 'bk-svc') { B.service = e.target.value; B.start = null; drawBook(); } else if (e.target.id === 'bk-focus') B.focus = e.target.value;
  });
  document.addEventListener('click', async (e) => {
    const x = e.target.closest('[data-x]'); const k = x && x.dataset.x;
    if (k === 'cfg-retry') { cfgFail = false; loadCfg(); return; }
    if (e.target.id === 'bk-go') {
      if (!U()) { $('bmsg').textContent = 'Please log in or create an account to book.'; dlg(authView('signup')); return; }
      const co = COACH.find((c) => c.id === B.coach), sv = svc(), pr = priceFor(co, sv);
      PB = { c: co.id, svc: sv.id, svcName: sv.name, dur: sv.durationMin, start: B.start, g: B.focus, tz: tz(), when: when(B.start), a: pr.a, o: pr.o }; $('dlg').dataset.pm = 'upi'; dlg(checkoutView('book', PB));
    } else if (k === 'cancel-sub' || e.target.closest('[data-a=cancel]')) { e.preventDefault(); e.stopImmediatePropagation(); askCancelSub(); }
    else if (k === 'do-cancel-sub') doCancelSub(x);
    else if (k === 'do-cancel') doCancel(+x.dataset.id, x);
    else if (k === 'do-resched') doResched(x);
    else if (e.target.closest('[data-a=resched]')) { e.preventDefault(); e.stopImmediatePropagation(); askResched(U().bookings[+e.target.closest('[data-a=resched]').dataset.i]); }
  }, true);

  /* ---------- the member's sessions ---------- */
  const STATUS = { pending: 'Awaiting payment', confirmed: 'Confirmed', completed: 'Completed', no_show: 'No-show' };
  window.sess = function () {
    const u = U(); if (!u) return '<p class="fine">Log in to see your booked sessions.</p>'; if (!u.bookings.length) return '<div class="empty"><b>No sessions yet</b>Choose a time above to book your first one-to-one session.</div>';
    return u.bookings.map((b, i) => {
      const co = COACH.find((x) => x.id === b.c), live = !b.s || ['pending', 'confirmed'].includes(b.s);
      const link = b.m ? `<a href="${esc(b.m)}" target="_blank" rel="noopener">Join video call</a>` : b.s !== 'confirmed' ? '' : b.ms === 'failed' ? 'We could not create the video link automatically. Your coach or our team will send you one before the session.' : (CFG && CFG.meetings === 'automatic') ? 'Video link: being prepared. We will email it as soon as it is ready.' : 'Your coach will send you the video link before the session.';
      return `<div class="sess"><span><b>${esc(co ? co.n : 'Your coach')}</b> \u00b7 <span class="badge">${esc(STATUS[b.s] || b.s)}</span><br>${esc(when(b.start))} \u00b7 ${b.dur} min \u00b7 ${esc(b.g)}<br><small>${link}${b.paid ? ` Paid ${esc(b.paid)} (ref ${esc(b.ref)}).` : ''}</small></span>${live ? `<span><button class="chip" data-a="resched" data-i="${i}">Reschedule</button> <button class="chip" data-a="unbook" data-i="${i}">Cancel</button></span>` : ''}${['confirmed', 'completed', 'no_show'].includes(b.s) ? `<span><a class="chip msg" href="/messages?coach=${esc(b.c)}">Message coach</a></span>` : ''}</div>`;
    }).join('');
  };
  const hoursLeft = (b) => (Date.parse(b.start) - Date.now()) / 36e5;
  M.askCancel = (b) => {
    const pol = CFG ? CFG.policy : { cancelWindowHours: 24 }, paid = !!b.paid, eligible = paid && hoursLeft(b) >= pol.cancelWindowHours;
    dlg(`<h3>Cancel this session?</h3><p>${esc(when(b.start))}</p><p>${!paid ? 'No payment was taken, so there is nothing to refund.' : eligible ? `You will get a <b>full refund of ${esc(b.paid)}</b>. It usually reaches your original payment method in 5 to 7 working days.` : `This is less than ${pol.cancelWindowHours} hours before the start, so it is <b>not refunded automatically</b>. If something urgent happened, contact your coach.`}</p><p class="err" id="cerr" role="alert"></p><div class="row"><button class="btn ghost" data-a="close">Keep session</button><button class="btn" data-x="do-cancel" data-id="${b.id}">Cancel session</button></div>`);
  };
  async function doCancel(id, btn) {
    btn.disabled = true; btn.textContent = 'Cancelling...';
    try { const s = await api('DELETE', '/bookings/' + id); window.RWsetState(s); $('dlg').close(); const c = s.cancel || {}; toast(c.refunded ? 'Session cancelled. Your refund has been started.' : c.refundStatus === 'failed' ? 'Session cancelled. The refund needs a manual check, and we will email you.' : 'Session cancelled.'); M.reload(); }
    catch (e) { $('cerr').textContent = e.message; btn.disabled = false; btn.textContent = 'Cancel session'; }
  }
  function askResched(b) {
    const pol = CFG ? CFG.policy : { rescheduleWindowHours: 24, maxReschedules: 2 }, left = pol.maxReschedules - (b.rc || 0);
    if (hoursLeft(b) < pol.rescheduleWindowHours) return dlg(`<h3>Too late to reschedule</h3><p>Sessions can be rescheduled up to ${pol.rescheduleWindowHours} hours before the start. Please contact your coach, or cancel the session.</p><div class="row"><button class="btn ghost" data-a="close">Close</button></div>`);
    if (left <= 0) return dlg(`<h3>Reschedule limit reached</h3><p>A session can be rescheduled ${pol.maxReschedules} times. Please contact your coach.</p><div class="row"><button class="btn ghost" data-a="close">Close</button></div>`);
    dlg(`<h3>Reschedule session</h3><p class="fine">Now: ${esc(when(b.start))}. Times are in IST. You can reschedule ${left} more time${left === 1 ? '' : 's'}. Your video link stays the same.</p><div id="rs-slots"></div><p class="err" id="rerr" role="alert"></p><div class="row"><button class="btn ghost" data-a="close">Keep current time</button><button class="btn" data-x="do-resched" data-id="${b.id}" disabled id="rs-go">Choose a new time</button></div>`);
    let pick = null; picker($('rs-slots'), { coach: b.c, service: b.svc || 'session-45', onPick: (s) => { pick = s; const g = $('rs-go'); g.disabled = false; g.textContent = 'Move to ' + when(s); g.dataset.start = s; } });
  }
  async function doResched(btn) {
    btn.disabled = true; try { const s = await api('PATCH', '/bookings/' + btn.dataset.id, { start: btn.dataset.start }); window.RWsetState(s); $('dlg').close(); toast('Session rescheduled. We have emailed you both.'); M.reload(); }
    catch (e) { $('rerr').textContent = e.message; btn.disabled = false; }
  }

  /* ---------- billing card on the dashboard ---------- */
  const BSTAT = { active: 'Active', past_due: 'Payment failed', cancelled: 'Cancelled', expired: 'Expired', pending: 'Payment pending', none: 'Free plan' };
  let bseq = 0;
  M.afterDash = () => {
    const root = $('dashBody'), u = U(); if (!root || !u) return; const card = document.createElement('div'); card.className = 'card'; card.id = 'billingBox'; card.style.marginTop = '14px';
    card.innerHTML = '<h3 style="font-size:22px">Membership and billing</h3><div class="sk t" style="width:60%"></div><div class="sk b" style="height:80px"></div>'; root.appendChild(card); loadBilling(card);
  };
  async function loadBilling(card) {
    const my = ++bseq;
    try {
      const r = await api('GET', '/billing'); if (my !== bseq || !card.isConnected) return; const m = r.membership, st = m.status;
      const line = st === 'none' ? 'You are on the Free plan.' : st === 'pending' ? 'Your payment is being confirmed. This page updates when the payment provider confirms it.' : st === 'expired' ? `Your ${esc(m.label)} membership ended on ${esc(m.endsOn)}.` : st === 'cancelled' ? `${esc(m.label)} \u00b7 cancelled on ${esc(m.cancelledOn)}. <b>You keep access until ${esc(m.endsOn)}</b> and will not be charged again.` : st === 'past_due' ? `${esc(m.label)} \u00b7 your latest renewal payment failed. <b>Access continues until ${esc(m.endsOn)}.</b> Check your bank or UPI app, or renew now.` : `${esc(m.label)} \u00b7 ${m.autoRenew ? `renews automatically on ${esc(m.endsOn)}` : `paid until ${esc(m.endsOn)}, does not renew by itself`}.`;
      const hist = r.history.length ? `<div style="overflow-x:auto"><table class="bill"><thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>${r.history.map((h) => `<tr><td>${esc(new Date(h.date.replace(' ', 'T') + (/Z$/.test(h.date) ? '' : 'Z')).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))}</td><td>${esc(h.description)}</td><td>${money(h.amount)}</td><td>${h.refunded >= h.amount && h.amount ? 'Refunded' : h.refunded ? 'Partly refunded (' + money(h.refunded) + ')' : h.refundPending ? 'Refund pending' : esc(h.status === 'paid' ? 'Paid' : h.status === 'failed' ? 'Failed' : h.status === 'needs_refund' ? 'Refund due' : 'Pending')}${h.reason ? `<br><small>${esc(h.reason)}</small>` : ''}</td><td>${h.receipt ? `<a href="${esc(h.receipt)}" target="_blank" rel="noopener">Receipt</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><b>No payments yet</b>Your receipts will be listed here.</div>';
      card.innerHTML = `<div class="row" style="justify-content:space-between;align-items:center"><h3 style="font-size:22px;margin:0">Membership and billing</h3><span class="badge ${st === 'active' ? 'pro' : ''}">${esc(BSTAT[st] || st)}</span></div><p style="margin:10px 0">${line}</p>
<div class="row"><a class="btn ghost sm" href="#pricing">${st === 'none' || st === 'expired' ? 'See plans' : 'Change or renew plan'}</a>${['active', 'past_due'].includes(st) ? '<button class="btn ghost sm" data-x="cancel-sub">Cancel membership</button>' : ''}</div>
<h4 style="margin:18px 0 8px">Payment history</h4>${hist}<h4 style="margin:18px 0 6px">Terms</h4><p class="fine" style="margin:0 0 6px"><b>Cancellation.</b> ${esc(r.terms.cancellation)}</p><p class="fine" style="margin:0 0 6px"><b>Renewal.</b> ${esc(r.terms.renewal)}</p><p class="fine" style="margin:0"><b>Coaching sessions.</b> ${esc(r.terms.sessions)}</p>`;
    } catch (e) { if (my === bseq && card.isConnected) card.innerHTML = `<h3 style="font-size:22px">Membership and billing</h3><div class="banner" role="alert"><p>${esc(e.message)}</p><button class="btn ghost sm" data-x="billing-retry">Try again</button></div>`; }
  }
  document.addEventListener('click', (e) => { if (e.target.closest('[data-x=billing-retry]')) { const c = $('billingBox'); if (c) loadBilling(c); } });
  function askCancelSub() {
    const u = U(), m = u && u.membership; if (!m || !['active', 'past_due'].includes(m.status)) return dlg('<h3>No active membership</h3><p>You have no membership to cancel.</p><div class="row"><button class="btn ghost" data-a="close">Close</button></div>');
    dlg(`<h3>Cancel your membership?</h3><p>${m.autoRenew ? 'Automatic renewal stops and you will not be charged again. ' : 'It will not renew. '}<b>You keep access to Pro features until ${esc(m.endsOn)}</b>, the end of the period you have paid for.</p><p class="fine">We do not refund the unused part of a period. You can start a new plan whenever you like.</p><p class="err" id="cserr" role="alert"></p><div class="row"><button class="btn ghost" data-a="close">Keep membership</button><button class="btn" data-x="do-cancel-sub">Cancel membership</button></div>`);
  }
  async function doCancelSub(btn) {
    btn.disabled = true; btn.textContent = 'Cancelling...';
    try { const s = await api('POST', '/subscription/cancel'); window.RWsetState(s); $('dlg').close(); toast('Membership cancelled. You keep access until ' + s.membership.endsOn + '.'); }
    catch (e) { $('cserr').textContent = e.message; btn.disabled = false; btn.textContent = 'Cancel membership'; }
  }

  /* ---------- load configuration, remember the browser's time zone for new accounts ---------- */
  async function loadCfg() { try { CFG = await api('GET', '/coaching/config'); cfgFail = false; } catch { cfgFail = true; } drawBook(); render(); }
  // Remember the browser's time zone once per account, so emails and reminders use the member's local time.
  let tzTried = false;
  const _render = render;
  render = function () {
    _render(); const u = U();
    if (u && !tzTried && u.prefs && u.prefs.tz !== IST) { tzTried = true; api('PUT', '/prefs', { tz: IST, remind24: u.prefs.remind24 !== false, remind1: u.prefs.remind1 !== false }).then((s) => window.RWsetState(s)).catch(() => {}); }
  };
  loadCfg();
})();
