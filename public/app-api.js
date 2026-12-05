/* Connects the Repwise page to the server. It loads after the page script and shares its globals:
   it hands over every action that changes data (log, edit, goal, plan, payment, booking, login) to the API,
   then redraws the page from the state the server sends back. */
(() => {
  const call = async (method, path, body) => {
    const r = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(j.error || 'Something went wrong. Please try again.'); e.status = r.status; e.code = j.code; e.data = j;
      if (j.code === 'membership_required' || (j.code === 'login_required' && path !== '/state')) { e.gated = true; window.dispatchEvent(new CustomEvent('rw:gate', { detail: { code: j.code, feature: j.feature, message: j.error, method } })); } // access.js shows the upgrade dialog
      throw e;
    }
    return j;
  };
  store.set = () => {}; // nothing is kept in the browser any more
  // Tells the rest of the page (foundation.js) when a first-load request finishes, so it can show loading, error and empty states.
  const note = (k, ok, status) => window.dispatchEvent(new CustomEvent('rw:load', { detail: { k, ok, status } }));
  window.RWcall = call;

  // Exercise demo videos: the server only returns links to subscribers, and only serves the files to them.
  let DEMOS = {}; const placeholder = window.demo, played = new Set();
  const RANK = { Beginner: 0, Intermediate: 1, Advanced: 2 };
  // Free accounts watch Beginner demos, 1 and 6 month members up to Intermediate, 1-year members every level. The server checks it again for every video.
  window.demoState = (x) => { const u = U(), a = u && u.access; if (!u) return 'login'; return a && (RANK[x.l] ?? 0) <= (RANK[a.videoMax] ?? 0) ? 'ok' : 'upgrade'; };
  window.demo = (x) => { // a demo is either a private video file or a YouTube embed set by the admin
    const st = window.demoState(x);
    if (st === 'login') return `<div class='vlocked'><span><b>Log in to watch demos</b>A free account watches Beginner demos.</span><button type='button' class='btn ghost sm' data-a='login'>Log in</button></div>`;
    if (st === 'upgrade') { const need = x.l === 'Advanced' ? 'A 1-year membership unlocks Advanced demos.' : 'A 1-month or 6-month membership unlocks Intermediate demos.'; return `<div class='vlocked'><span><b>${x.l} demo locked</b>${need}</span><button type='button' class='btn ghost sm' data-ax='plans'>See memberships</button></div>`; }
    const v = DEMOS[x.n]; if (!v) return placeholder(x);
    return `<button type='button' class='vbtn' data-pl='${encodeURIComponent(x.n)}'><span class='vplay' aria-hidden='true'>\u25B6</span><span><b>Watch demo</b><small>Plays here, no new tab</small></span></button>`;
  };
  window.RWdemo = (name) => { const v = DEMOS[name]; if (!v) return null; return typeof v === 'string' ? { kind: 'file', src: v } : v.yt ? { kind: 'yt', src: v.yt } : { kind: 'file', src: v.url }; };
  document.addEventListener('rw:play', (e) => { const n = e.detail; if (!played.has(n)) { played.add(n); call('POST', '/exercises/play', { name: n }).catch(() => {}); } });
  document.addEventListener('toggle', (e) => { // counts demo opens so the admin can see which exercises are used
    const d = e.target; if (!(d.matches && d.matches('details[data-play]') && d.open) || played.has(d.dataset.play)) return;
    played.add(d.dataset.play); call('POST', '/exercises/play', { name: decodeURIComponent(d.dataset.play) }).catch(() => {});
  }, true);
  async function loadDemos() { DEMOS = {}; if (U()) { try { DEMOS = await call('GET', '/exercises/demos'); } catch { /* not subscribed */ } } lib(); }

  function setState(s) {
    const rs = U() ? U().rs || 0 : 0; // "clear recent list" is a view setting and stays in the browser
    if (s) { s.rs = rs; DB = { users: { [s.email]: s }, cur: s.email }; } else DB = { users: {}, cur: null };
    render(); loadDemos(); window.dispatchEvent(new Event('rw:user'));
  }
  window.RWsetState = setState;
  const later = (fn) => { if (U()) return fn(); after = fn; dlg(authView('login')); };
  const safe = (fn) => Promise.resolve().then(fn).catch((x) => toast(x.message));
  const rsFix = (u, idx) => { let rs = u.rs || 0; idx.forEach((i) => { if (i < (u.rs || 0)) rs--; }); u.rs = Math.max(0, rs); };

  const ACT = {
    async log() {
      const d = $('ld').value, m = Math.round(+$('lm').value), er = logErr(U(), d, m, -1); if (er) { $('lmsg').textContent = er; return; }
      let s; try { s = await call('POST', '/workouts', { d, t: $('lt').value, m }); } catch (x) { $('lmsg').textContent = x.message; return; }
      SD = d; WK = Math.max(-52, Math.min(52, weekOf(d))); YR = null; setState(s);
      toast(d > ymd(new Date()) ? `Planned ${m} minutes for ${fd(d)}.` : `Logged ${m} minutes on ${fd(d)}.`);
    },
    async unlog(el) { const u = U(), i = +el.dataset.i, s = await call('DELETE', '/workouts/' + u.logs[i].id); rsFix(u, [i]); setState(s); toast('Workout removed.'); },
    async clearday2(el) {
      const u = U(), k = el.dataset.k, idx = u.logs.map((x, i) => (x.d === k ? i : -1)).filter((i) => i >= 0);
      const s = await call('DELETE', '/workouts/day/' + k); rsFix(u, idx); $('dlg').close(); setState(s); toast('Workouts removed for that day.');
    },
    async goal(el) {
      const v = el.dataset.v ? +el.dataset.v : Math.round(+$('gl').value);
      if (!(v >= 10 && v <= 3000)) { $('gmsg').textContent = 'Enter a goal between 10 and 3,000 minutes a week.'; return; }
      setState(await call('PUT', '/goal', { goal: v })); toast('Weekly goal set to ' + v + ' minutes.');
    },
    save() {
      later(() => safe(async () => {
        setState(await call('PUT', '/plan', { html: $('planOut').innerHTML, split: $('split').selectedOptions[0].text, goal: $('goal').selectedOptions[0].text, days: $('days').value }));
        toast('Plan saved to your dashboard.');
      }));
    },
    async rmplan() { setState(await call('DELETE', '/plan')); toast('Saved plan removed.'); },
    async cancel2() { setState(await call('POST', '/subscription/cancel')); $('dlg').close(); toast('Subscription cancelled.'); },
    unbook(el) { RWM.askCancel(U().bookings[+el.dataset.i]); },
    async logout() { await call('POST', '/auth/logout'); setState(null); toast('Logged out.'); },
  };
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-a]'), f = el && ACT[el.dataset.a]; if (!f) return;
    e.stopImmediatePropagation(); try { await f(el); } catch (x) { toast(x.message); }
  }, true);

  // Razorpay Checkout window (real payments). Without Razorpay keys the server uses mock orders and this is skipped.
  const rzp = (o) => new Promise((ok, no) => {
    const open = () => new Razorpay({ key: o.keyId, ...(o.subscriptionId ? { subscription_id: o.subscriptionId } : { order_id: o.orderId, amount: o.amount, currency: 'INR' }), name: 'Repwise', description: o.desc,
      prefill: { name: U().name, email: U().email }, handler: (r) => ok({ razorpay_payment_id: r.razorpay_payment_id, razorpay_signature: r.razorpay_signature }),
      modal: { ondismiss: () => no(new Error('Payment cancelled.')) } }).open();
    if (window.Razorpay) return open();
    const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = open; s.onerror = () => no(new Error('Could not load the payment window.')); document.head.appendChild(s);
  });
  window.RWrzp = rzp; // used by events and programs checkout (offers.js)
  async function pay(f) {
    const c = f.dataset.c, book = c === 'book', m = $('dlg').dataset.pm || 'upi', L = { upi: 'UPI', card: 'Card', bank: 'Net banking' };
    const btn = f.querySelector('[type=submit]'), err = $('perr'); btn.disabled = true; btn.textContent = 'Processing payment...';
    try {
      const o = await call('POST', '/payments/orders', book ? { kind: 'session', coach: PB.c, service: PB.svc, start: PB.start, focus: PB.g, tz: PB.tz } : { kind: 'subscription', plan: c });
      let v = { orderId: o.orderId, method: L[m] };
      if (o.provider === 'razorpay') { $('dlg').close(); v = { ...v, ...(await rzp(o)) }; } else v.mock = true;
      const r = await call('POST', '/payments/verify', v); setState(r.state);
      const msg = book ? `Your session with ${COACH.find((x) => x.id === PB.c).n} is confirmed for ${PB.when}. We will email you the video link as soon as it is ready.` : `${(window.RWplans || []).find((x) => x.id === c)?.title || 'Your plan'} is now active until ${r.state.renew}.${o.recurring ? ' It renews automatically until you cancel.' : ''}`;
      PB = null; dlg(receipt(msg, r.receipt.amount, r.receipt.method, r.receipt.ref)); toast(book ? 'Session confirmed.' : 'Membership active.'); if (book && window.RWM) RWM.reload();
    } catch (x) { if ($('dlg').open) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Try again'; } else toast(x.message); }
  }

  document.addEventListener('submit', async (e) => {
    const f = e.target, k = f.dataset && f.dataset.f; if (!k && f.id !== 'sf') return;
    e.preventDefault(); e.stopImmediatePropagation(); const d = Object.fromEntries(new FormData(f));
    try {
      if (k === 'login' || k === 'signup') {
        let s; try { s = await call('POST', '/auth/' + k, { name: d.n, email: d.e, password: d.p }); } catch (x) { dlg(authView(k, x.message)); return; }
        $('dlg').close(); setState(s); toast(k === 'signup' ? 'Account created. Welcome!' : 'Logged in.');
        if (after) { const a = after; after = null; a(); }
      } else if (k === 'editlog') {
        const u = U(), i = +f.dataset.i, m = Math.round(+d.m), er = logErr(u, d.d, m, i); if (er) { $('eerr').textContent = er; return; }
        let s; try { s = await call('PATCH', '/workouts/' + u.logs[i].id, { d: d.d, t: d.t, m }); } catch (x) { $('eerr').textContent = x.message; return; }
        $('dlg').close(); setState(s); toast('Workout updated.');
      } else if (k === 'resched') {
        const b = U().bookings[+f.dataset.i]; let s;
        try { s = await call('PATCH', '/bookings/' + b.id, { date: d.d, time: d.t }); } catch (x) { $('eerr').textContent = x.message; return; }
        $('dlg').close(); setState(s); toast('Session rescheduled.');
      } else if (k === 'pay') await pay(f);
      else if (f.id === 'sf') { await call('POST', '/newsletter', { email: $('em').value }); $('msg').textContent = 'You\u2019re in! Your first workout lands on Monday.'; $('em').value = ''; }
    } catch (x) { toast(x.message); }
  }, true);

  // Start up: coaches and prices come from the server, then the signed-in user's data.
  const boot = () => {
    call('GET', '/coaches').then((c) => { COACH.splice(0, COACH.length, ...c); coaches(); if (window.RWM) RWM.reload(); note('coaches', true); }).catch((e) => note('coaches', false, e.status));
    call('GET', '/exercises').then((r) => { EX.splice(0, EX.length, ...r.exercises); lib(); note('exercises', true); }).catch((e) => note('exercises', false, e.status)); // the library the admin edits
    call('GET', '/plans').then((pl) => { window.RWplans = pl; pl.forEach((x) => { const t = TIERS.find((y) => y.id === x.id); if (t) { t.n = x.title; t.f = x.features; } }); pricing(); note('plans', true); }).catch((e) => note('plans', false, e.status));
    call('GET', '/state').then((s) => { setState(s); note('state', true); }).catch((e) => { setState(null); note('state', e.status === 401, e.status); });
  };
  window.RWboot = boot; boot();
  const st = document.createElement('style'); st.textContent = '[data-a=sample]{display:none!important}'; document.head.appendChild(st);
})();
