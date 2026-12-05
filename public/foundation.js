/* Repwise foundation layer.
   Loads after the page script and app-api.js and builds on their globals (U, EX, COACH, TIERS, render, dlg, toast, ...).
   It adds: loading / error / empty states, the "today" dashboard block, library difficulty filter and exercise details,
   timer presets and validation, password reset, account settings and mobile navigation.
   Everything here talks to the real API; nothing is stored in the browser except the theme choice. */
(() => {
  'use strict';
  const byId = (i) => document.getElementById(i);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const api = (m, p, b) => window.RWcall(m, p, b);
  const L = { state: false, coaches: false, plans: false, exercises: false, fail: {} };
  try { localStorage.removeItem('rw'); } catch { /* the old demo data is no longer used */ }

  /* ---------- small helpers ---------- */
  const greet = () => { const h = new Date().getHours(); return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
  window.RW = { greet };
  const skeleton = (n = 3) => Array.from({ length: n }, () => '<div class="card"><div class="sk h" style="width:55%"></div><div class="sk t" style="width:90%"></div><div class="sk t" style="width:70%"></div><div class="sk b"></div></div>').join('');
  const banner = (msg, retry) => `<div class="banner" role="alert"><p>${esc(msg)}</p><button class="btn ghost sm" data-x="${retry}">Try again</button></div>`;
  const setErr = (id, msg) => { const i = byId(id), e = byId(id + '-e'); if (e) e.textContent = msg || ''; if (i) { if (msg) { i.setAttribute('aria-invalid', 'true'); i.setAttribute('aria-describedby', id + '-e'); } else { i.removeAttribute('aria-invalid'); } } return !msg; };
  const field = (id, label, attrs = '') => `<label class="f" for="${id}">${label}<input class="in" id="${id}" name="${id}" ${attrs}></label><p class="field-err" id="${id}-e" role="alert"></p>`;
  const busy = (btn, on, label) => { if (!btn) return; if (on) { btn.dataset.l = btn.textContent; btn.textContent = label || 'Please wait...'; btn.disabled = true; } else { btn.textContent = btn.dataset.l || btn.textContent; btn.disabled = false; } };
  const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const fmtDay = (k) => new Date(k + 'T00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

  /* dialogs get an accessible name from their heading, and the settings dialog is styled by class */
  const _dlg = dlg;
  dlg = function (h) { _dlg(h); const d = byId('dlg'), t = d.querySelector('h3'); if (t) d.setAttribute('aria-label', t.textContent); };
  byId('dlg').addEventListener('close', () => byId('dlg').classList.remove('set-dlg'));

  /* ---------- loading and error states ---------- */
  window.addEventListener('rw:load', (e) => {
    const { k, ok, status } = e.detail; L[k] = true; if (!ok) L.fail[k] = status || true; else delete L.fail[k];
    render();
    if (k === 'exercises' || k === 'coaches') facts();
    if (k === 'exercises') previews();
  });
  byId('dashBody').innerHTML = skeleton(2); byId('coachCards').innerHTML = skeleton(3); byId('tiers').innerHTML = skeleton(3);

  const _dash = dash;
  dash = function () {
    const el = byId('dashBody');
    if (!L.state || !(L.coaches || L.fail.coaches)) { el.innerHTML = skeleton(2); return; }
    if (L.fail.state) { el.innerHTML = banner('We could not load your account. Check your connection and try again.', 'retry-boot'); return; }
    try { _dash(); } catch (err) { console.error(err); el.innerHTML = banner('Something went wrong while showing your dashboard.', 'retry-boot'); return; }
    const u = U(); if (!u) return;
    const first = el.firstElementChild; if (first) first.insertAdjacentHTML('afterend', todayBlock(u));
    window.RWM.afterDash();
  };
  const _coaches = coaches;
  coaches = function () {
    const el = byId('coachCards');
    if (!L.coaches) { el.innerHTML = skeleton(3); return; }
    if (L.fail.coaches) { el.innerHTML = banner('We could not load the coaches.', 'retry-boot'); byId('sessions').innerHTML = ''; return; }
    if (!COACH.length) { el.innerHTML = '<div class="empty" style="grid-column:1/-1"><b>No coaches available yet</b>Check back soon, or build your own plan in the meantime.<br><a class="btn ghost" href="#plan">Build a plan</a></div>'; byId('sessions').innerHTML = ''; return; }
    _coaches();
    el.querySelectorAll('.card').forEach((c, i) => { c.classList.add('coach-card'); const n = (COACH[i] || {}).n || ''; c.insertAdjacentHTML('afterbegin', `<div class="avatar" aria-hidden="true">${esc(n.split(/\s+/).map((w) => w[0]).slice(0, 2).join(''))}</div>`); });
  };
  const _pricing = pricing;
  pricing = function () {
    if (!L.plans) { byId('tiers').innerHTML = skeleton(3); return; }
    byId('tiers').innerHTML = window.RWM.pricing();
  };
  const _render = render;
  render = function () {
    _render();
    const u = U(), box = byId('authBox');
    if (u) box.querySelector('[data-a=logout]')?.insertAdjacentHTML('beforebegin', '<button class="btn ghost sm" data-x="account">Account</button>');
    const start = byId('start'); if (start) start.hidden = !!u;
  };

  /* ---------- dashboard: greeting, today's workout, weekly completion, streak, next session, recent activity ---------- */
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  function streakOf(u) { const days = new Set(u.logs.map((x) => x.d)); let d = new Date(), n = 0; if (!days.has(ymd(d))) d = addDays(d, -1); while (days.has(ymd(d))) { n++; d = addDays(d, -1); } return n; }
  function weekOf2(u) { const t = new Date(), mon = addDays(t, -((t.getDay() + 6) % 7)), a = ymd(mon), b = ymd(t), logs = u.logs.filter((x) => x.d >= a && x.d <= b); return { min: logs.reduce((s, x) => s + x.m, 0), days: new Set(logs.map((x) => x.d)).size }; }
  function todaySession(u) {
    const idx = (new Date().getDay() + 6) % 7, tk = ymd(new Date()), done = u.logs.filter((x) => x.d === tk).reduce((s, x) => s + x.m, 0);
    let body;
    const fromPlans = window.RWtrain && window.RWtrain.todayBody(u, idx, tk);
    if (fromPlans) body = fromPlans;
    else if (!u.saved) body = `<p class="fine" style="margin:0">You have no saved plan yet. Build one and your session for each day shows up here.</p><div class="row"><a class="btn hot sm" href="#plan">Build a plan</a></div>`;
    else {
      const box = document.createElement('div'); box.innerHTML = u.saved.html; const card = box.querySelector('.d' + idx), scheduled = box.querySelector('.d0,.d1,.d2,.d3,.d4,.d5,.d6');
      if (!scheduled || !card) body = `<p class="fine" style="margin:0">Your saved plan has no weekday schedule. Build it again to see today's session.</p><div class="row"><a class="btn hot sm" href="#plan">Rebuild plan</a></div>`;
      else if (card.classList.contains('rest')) body = `<div class="big">Rest day</div><p class="fine" style="margin:0">Recovery counts as training. Walk, stretch and sleep well.</p>`;
      else {
        const name = card.querySelector('small')?.textContent.split('·')[0].trim() || 'Training day';
        const items = [...card.querySelectorAll('li')].map((li) => `<li>${esc(li.firstChild?.textContent || '')}<span>${esc(li.querySelector('span')?.textContent || '')}</span></li>`).join('');
        body = `<div class="big">${esc(name)}</div><ul>${items}</ul><div class="row"><button class="btn hot sm" data-x="to-timer">Start timer</button><button class="btn ghost sm" data-a="addday" data-k="${tk}">Log it</button></div>`;
      }
    }
    return `<div class="card"><h4>Today's workout</h4>${done ? `<p class="ok-note" style="margin:0">Logged ${done} min today</p>` : ''}${body}</div>`;
  }
  function todayBlock(u) {
    const w = weekOf2(u), goal = u.goal || 150, pct = Math.min(100, Math.round((100 * w.min) / goal)), planned = window.RWtrain ? window.RWtrain.planned(u) : u.saved ? +u.saved.days || 0 : 0, st = streakOf(u), tk = ymd(new Date());
    const next = (u.bookings || []).filter((b) => b.start && Date.parse(b.end) > Date.now() && (!b.s || ['pending', 'confirmed'].includes(b.s))).sort((a, b) => a.start.localeCompare(b.start))[0];
    const coach = next && COACH.find((c) => c.id === next.c);
    const session = next
      ? `<div class="big">${esc(window.RWM.when(next.start))}</div><p style="margin:0">${esc(coach ? coach.n : 'Your coach')} · ${esc(next.g)}</p>${next.m && /^https:\/\//.test(next.m) ? '' : `<p class="fine" style="margin:0">${next.s === 'confirmed' ? 'Your video link will be emailed and shown here once it is ready.' : 'Awaiting payment.'}</p>`}<div class="row">${next.m && /^https:\/\//.test(next.m) ? `<a class="btn hot sm" href="${esc(next.m)}" target="_blank" rel="noopener">Join video call</a>` : ''}<button class="btn ghost sm" data-a="resched" data-i="${u.bookings.indexOf(next)}">Reschedule</button></div>`
      : `<p class="fine" style="margin:0">No upcoming session. Book one-to-one time with a coach for form, fat loss or strength.</p><div class="row"><a class="btn ghost sm" href="#coaching">Book a session</a></div>`;
    const recent = [...u.logs].sort((a, b) => b.d.localeCompare(a.d) || b.id - a.id).filter((x) => x.d <= tk).slice(0, 3);
    const act = recent.length ? `<ul>${recent.map((x) => `<li>${esc(fmtDay(x.d))}<span>${x.m} min · ${esc(x.t)}</span></li>`).join('')}</ul>` : `<p class="fine" style="margin:0">Nothing logged yet. Your first workout will show up here.</p>`;
    return `<div class="today" aria-label="Today">${todaySession(u)}
<div class="card"><h4>This week</h4><div class="big">${w.min} <span style="font-size:15px;color:var(--mute);font-weight:500">of ${goal} min</span></div><div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Weekly goal"><i style="width:${pct}%"></i></div><p class="fine" style="margin:0">${w.days} active day${w.days === 1 ? '' : 's'}${planned ? ` of ${planned} planned` : ''}${pct >= 100 ? ' · goal reached' : ''}</p>
<h4 style="margin-top:6px">Streak</h4><div class="streak"><b>${st}</b><span>${st === 1 ? 'day' : 'days'} in a row</span></div></div>
<div class="card"><h4>Next coaching session</h4>${session}</div>
<div class="card"><h4>Recent activity</h4>${act}</div></div>`;
  }

  /* ---------- hero facts ---------- */
  function facts() {
    const f = byId('facts'); if (!f || !L.exercises && !L.coaches) return; const li = ['Free plan builder'];
    if (EX.length) li.push(`${EX.length} exercises with filters`); if (COACH.length && !L.fail.coaches) li.push(`${COACH.length} coaches for one-to-one sessions`);
    f.innerHTML = li.map((x) => `<li>${esc(x)}</li>`).join('');
  }

  /* ---------- exercise library: search, muscle, equipment and difficulty filters, details dialog ---------- */
  // The library page is built by library.js; app-api.js calls lib() whenever the exercise list or the demos change.
  lib = function () { if (window.RWlibRefresh) window.RWlibRefresh(); };

  /* ---------- interval timer: presets, validation, total time, screen stays awake ---------- */
  const PRESETS = [['Tabata', 20, 10, 8], ['Intervals', 40, 20, 8], ['Circuit', 45, 15, 6], ['Strength rests', 30, 90, 5]];
  byId('tpre').innerHTML = PRESETS.map(([n, w, r, c]) => `<button class="chip" type="button" data-x="preset" data-w="${w}" data-r="${r}" data-n="${c}" aria-pressed="false" title="${w}s work, ${r}s rest, ${c} rounds">${n}</button>`).join('');
  function timerCheck() {
    const w = +byId('tw').value, r = byId('tr').value === '' ? 0 : +byId('tr').value, n = +byId('tn').value; let msg = '';
    if (!Number.isInteger(w) || w < 5 || w > 600) msg = 'Work time must be 5 to 600 seconds.'; else if (!Number.isInteger(r) || r < 0 || r > 600) msg = 'Rest time must be 0 to 600 seconds.'; else if (!Number.isInteger(n) || n < 1 || n > 50) msg = 'Rounds must be 1 to 50.';
    byId('terr').textContent = msg; byId('tsum').textContent = msg ? '' : `${w}s work, ${r}s rest, ${n} rounds · ${fmt(n * (w + r))} in total`;
    document.querySelectorAll('#tpre .chip').forEach((c) => c.setAttribute('aria-pressed', String(+c.dataset.w === w && +c.dataset.r === r && +c.dataset.n === n)));
    return !msg;
  }
  ['tw', 'tr', 'tn'].forEach((i) => byId(i).addEventListener('input', timerCheck)); timerCheck();
  byId('go').addEventListener('click', (e) => { if (!T.run && (T.phase === 'ready' || T.phase === 'done') && !timerCheck()) { e.stopImmediatePropagation(); } }, true);
  let wl = null;
  const lock = async () => { try { if ('wakeLock' in navigator && !wl) { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); } } catch { /* optional */ } };
  const unlock = () => { try { wl && wl.release(); } catch { /* optional */ } wl = null; };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && T.run) lock(); });
  const _draw = draw;
  draw = function () { _draw(); byId('timer').classList.toggle('done', T.phase === 'done'); if (T.run) lock(); else unlock(); };
  draw();

  /* ---------- workout previews: admin templates when they exist, otherwise sessions built from the library ---------- */
  function sampleSessions() {
    const lv = ['none', 'band', 'dumbbell'], pick1 = (m, used) => EX.find((x) => (m === 'Triceps' || m === 'Biceps' ? x.m === 'Arms' && x.t.startsWith(m) : x.m === m) && lv.includes(x.e) && x.l !== 'Advanced' && !used.has(x.n));
    return ['push', 'pull', 'legs'].map((k) => { const d = DAYS[k], used = new Set(), items = d.m.map((m) => { const x = pick1(m, used); if (x) used.add(x.n); return x; }).filter(Boolean); return { name: d.n + ' day', trains: d.t, items }; }).filter((s) => s.items.length);
  }
  let TPL = null;
  async function previews() {
    const g = byId('pvGrid'); if (!g) return;
    if (TPL === null) { try { TPL = (await api('GET', '/templates')).rows || []; } catch { TPL = []; } }
    if (TPL.length) {
      byId('pvLead').textContent = 'Programmes from the Repwise team. Open the exercise library to learn any movement.';
      g.innerHTML = TPL.map((t) => { return `<div class="card pv"><h3>${esc(t.name)}</h3><div class="meta"><span class="tag">${esc(t.level)}</span><span class="tag">${esc(t.goal)}</span><span class="tag lv">${t.days.length} session${t.days.length === 1 ? '' : 's'}</span></div>${t.description ? `<p class="note">${esc(t.description)}</p>` : ''}${t.days.map((d) => `<details class="template-day"><summary>${esc(d.name)} · ${d.exercises.length} exercises</summary><ul>${d.exercises.map((x) => `<li>${esc(x)} — ${d.sets || 3} sets × ${esc(d.reps || '8–12')} reps, ${Math.round((d.restSeconds || 90)/60*10)/10} min rest</li>`).join('')}</ul></details>`).join('')}<a class="btn ghost sm" href="#plan">Build a plan like this</a></div>`; }).join('');
      return;
    }
    const s = sampleSessions();
    if (!s.length) { g.innerHTML = '<div class="empty" style="grid-column:1/-1"><b>Sessions will appear here</b>Build your own plan in the meantime.<br><a class="btn ghost" href="#plan">Build a plan</a></div>'; return; }
    byId('pvLead').textContent = 'Example sessions built from the exercise library: three sets of ten, resting 60 to 90 seconds. Make your own in the plan builder.';
    g.innerHTML = s.map((x) => `<div class="card pv"><h3>${esc(x.name)}</h3><div class="meta"><span class="tag">Dumbbells or less</span><span class="tag lv">${x.items.length} exercises</span></div><p class="note">Trains: ${esc(x.trains)}</p><ul>${x.items.map((i) => `<li>${esc(i.n)}</li>`).join('')}</ul><a class="btn ghost sm" href="#plan">Build a plan like this</a></div>`).join('');
  }
  previews();

  /* ---------- latest articles on the landing page (hidden when there are none) ---------- */
  api('GET', '/articles?pageSize=3').then((r) => {
    if (!r.rows.length) return; byId('journal').hidden = false;
    byId('jrGrid').innerHTML = r.rows.map((a) => `<a class="card art-card" href="/articles/${encodeURIComponent(a.slug)}"><div class="cover" data-cover="${esc(a.cover_image || '')}"></div><div class="body"><span class="cat">${esc(a.category)}</span><h3>${esc(a.title)}</h3><time datetime="${esc(a.published_at)}">${new Date(a.published_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</time></div></a>`).join('');
    byId('jrGrid').querySelectorAll('[data-cover]').forEach((c) => { if (/^https:\/\//.test(c.dataset.cover)) c.style.backgroundImage = `url("${encodeURI(c.dataset.cover)}")`; });
  }).catch(() => { /* the section simply stays hidden */ });

  /* ---------- password reset and forgot password ---------- */
  const _auth = authView;
  authView = function (mode, err) { let h = _auth(mode, err); if (mode === 'login') h = h.replace("<p class='err'", "<p class='fine' style='margin:0'><button type='button' class='linkbtn' data-x='forgot'>Forgot your password?</button></p><p class='err'"); return h; };
  const forgotView = (err) => `<h3>Reset your password</h3><p class="fine" style="margin:0 0 12px">Enter your email and we will send you a link that works for one hour.</p><form data-fx="forgot" novalidate>${field('fg-email', 'Email', 'type="email" autocomplete="email" required')}<p class="err" role="alert">${esc(err || '')}</p><div class="row"><button class="btn" type="submit">Send reset link</button><button class="btn ghost" type="button" data-x="open-login">Back to log in</button></div></form>`;
  const resetView = (err) => `<h3>Choose a new password</h3><form data-fx="reset" novalidate>${field('rs-pw', 'New password (at least 8 characters)', 'type="password" autocomplete="new-password" minlength="8" required')}${field('rs-pw2', 'Repeat new password', 'type="password" autocomplete="new-password" required')}<p class="err" role="alert">${esc(err || '')}</p><div class="row"><button class="btn" type="submit">Save new password</button></div></form>`;
  let RESET = null;
  function fromHash() {
    const h = location.hash;
    if (h.startsWith('#reset=')) { RESET = h.slice(7); history.replaceState(null, '', location.pathname + location.search); dlg(resetView()); }
    else if (h === '#login') { history.replaceState(null, '', location.pathname); if (!U()) dlg(authView('login')); } else if (h === '#signup') { history.replaceState(null, '', location.pathname); if (!U()) dlg(authView('signup')); }
  }

  /* ---------- account settings ---------- */
  function tzOptions() { return '<option value="Asia/Kolkata" selected>India Standard Time (IST, UTC+05:30)</option>'; } // all coaching times are in IST
  function accountView() {
    const u = U(); if (!u) { dlg(authView('login')); return; }
    const pro = u.plan !== 'free';
    dlg(`<h3>Account settings</h3><p class="fine" style="margin:0">Plan: <span class="badge ${pro ? 'pro' : ''}">${pro ? esc(u.membership.label || 'Pro') : 'Free'}</span>${pro ? ` · ${u.membership.status === 'cancelled' ? 'cancelled, access until' : u.membership.autoRenew ? 'renews on' : 'paid until'} ${esc(u.renew)}` : ''}</p>
<h4>Profile</h4><form data-fx="profile" novalidate>${field('pf-name', 'Name', `value="${esc(u.name)}" maxlength="60" autocomplete="name" required`)}${field('pf-email', 'Email', `type="email" value="${esc(u.email)}" autocomplete="email" required`)}${field('pf-cur', 'Current password (only needed to change your email)', 'type="password" autocomplete="current-password"')}<p class="err" role="alert" id="pf-msg"></p><div class="row"><button class="btn" type="submit">Save profile</button></div></form>
<hr><h4>Password</h4><form data-fx="password" novalidate>${field('pw-cur', 'Current password', 'type="password" autocomplete="current-password" required')}${field('pw-new', 'New password (at least 8 characters)', 'type="password" autocomplete="new-password" minlength="8" required')}${field('pw-new2', 'Repeat new password', 'type="password" autocomplete="new-password" required')}<p class="err" role="alert" id="pw-msg"></p><div class="row"><button class="btn" type="submit">Change password</button></div><p class="fine">Changing your password signs you out on your other devices.</p></form>
<hr><h4>Time zone and reminders</h4><form data-fx="prefs" novalidate><label class="f" for="pr-tz">Your time zone<select class="in" id="pr-tz" name="pr-tz">${tzOptions(u.prefs && u.prefs.tz)}</select></label><label class="f" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" id="pr-24" ${u.prefs && u.prefs.remind24 === false ? '' : 'checked'}> Email me 24 hours before a session</label><label class="f" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" id="pr-1" ${u.prefs && u.prefs.remind1 === false ? '' : 'checked'}> Email me 1 hour before a session</label><p class="fine" style="margin:0">Booking confirmations, receipts, cancellations and schedule changes are always sent. Session times in emails and on screen use this time zone.</p><p class="err" role="alert" id="pr-msg"></p><div class="row"><button class="btn" type="submit">Save preferences</button></div></form>
<hr><div class="row" style="margin-top:14px">${u.role === 'admin' || u.role === 'trainer' ? '<a class="btn ghost" href="/admin">Open admin area</a>' : ''}<button class="btn ghost" data-x="logout">Log out</button><button class="btn ghost" data-a="close">Close</button></div>`);
    byId('dlg').classList.add('set-dlg');
  }

  /* ---------- form submissions (capture phase, so the older demo handlers never see these forms) ---------- */
  document.addEventListener('submit', async (e) => {
    const f = e.target, k = f.dataset && f.dataset.fx; if (!k) return;
    e.preventDefault(); e.stopPropagation(); const btn = f.querySelector('[type=submit]'), v = (id) => byId(id).value, msg = f.querySelector('.err');
    try {
      if (k === 'forgot') {
        const em = v('fg-email').trim(); if (!setErr('fg-email', EMAIL.test(em) ? '' : 'Enter a valid email address.')) return;
        busy(btn, true, 'Sending...'); const r = await api('POST', '/auth/forgot', { email: em });
        dlg(`<h3>Check your email</h3><p>${esc(r.message)}</p><p class="fine">Nothing arrived? Check your spam folder, or try again in a minute.</p><div class="row"><button class="btn" data-x="open-login">Back to log in</button></div>`);
      } else if (k === 'reset') {
        const a = v('rs-pw'), b = v('rs-pw2'); const ok1 = setErr('rs-pw', a.length >= 8 ? '' : 'Use at least 8 characters.'), ok2 = setErr('rs-pw2', a === b ? '' : 'The passwords do not match.'); if (!ok1 || !ok2) return;
        busy(btn, true, 'Saving...'); await api('POST', '/auth/reset', { token: RESET, password: a }); RESET = null; dlg(authView('login')); toast('Password updated. Log in with your new password.');
      } else if (k === 'profile') {
        const name = v('pf-name').trim(), email = v('pf-email').trim(), cur = v('pf-cur'), u = U(), changed = email.toLowerCase() !== u.email;
        const a = setErr('pf-name', name && name.length <= 60 ? '' : 'Enter your name.'), b = setErr('pf-email', EMAIL.test(email) ? '' : 'Enter a valid email address.'), c = setErr('pf-cur', changed && !cur ? 'Enter your current password to change your email.' : ''); if (!(a && b && c)) return;
        busy(btn, true, 'Saving...'); const s = await api('PATCH', '/profile', { name, email, currentPassword: cur || undefined }); s.rs = u.rs || 0; window.RWsetState(s); byId('dlg').close(); toast('Profile updated.');
      } else if (k === 'prefs') {
        busy(btn, true, 'Saving...'); const s = await api('PUT', '/prefs', { tz: v('pr-tz'), remind24: byId('pr-24').checked, remind1: byId('pr-1').checked }); window.RWsetState(s); byId('dlg').close(); toast('Preferences saved.'); window.RWM.reload();
      } else if (k === 'password') {
        const cur = v('pw-cur'), a = v('pw-new'), b = v('pw-new2');
        const o1 = setErr('pw-cur', cur ? '' : 'Enter your current password.'), o2 = setErr('pw-new', a.length >= 8 ? '' : 'Use at least 8 characters.'), o3 = setErr('pw-new2', a === b ? '' : 'The passwords do not match.'); if (!(o1 && o2 && o3)) return;
        busy(btn, true, 'Saving...'); await api('POST', '/auth/password', { current: cur, next: a }); f.reset(); byId('dlg').close(); toast('Password changed. Your other devices were signed out.');
      }
    } catch (x) { if (msg) msg.textContent = x.message; else toast(x.message); if (k === 'reset' && /invalid|expired/i.test(x.message)) { dlg(`<h3>This link has expired</h3><p>${esc(x.message)}</p><div class="row"><button class="btn" data-x="forgot">Request a new link</button></div>`); } } finally { busy(btn, false); }
  }, true);

  /* ---------- clicks ---------- */
  const menu = byId('menuDlg');
  document.addEventListener('click', async (e) => {
    const gd = e.target.closest('#dlg [data-a=go]'); if (gd) byId('dlg').close();
    if (e.target === menu) menu.close(); // a click on the backdrop
    const a = e.target.closest('#menuDlg nav a'); if (a) menu.close();
    const el = e.target.closest('[data-x]'); if (!el) return; const x = el.dataset.x; if (el.tagName === 'A') e.preventDefault();
    if (x === 'menu') menu.showModal();
    else if (x === 'close-menu') menu.close();
    else if (x === 'account') { if (menu.open) menu.close(); accountView(); }
    else if (x === 'theme') { menu.close(); byId('themeBtn').click(); }
    else if (x === 'forgot') dlg(forgotView());
    else if (x === 'open-login') { e.preventDefault(); if (menu.open) menu.close(); dlg(authView('login')); }
    else if (x === 'open-signup') { e.preventDefault(); dlg(authView('signup')); }
    else if (x === 'logout') { byId('dlg').close(); try { await api('POST', '/auth/logout'); window.RWsetState(null); toast('Logged out.'); } catch (err) { toast(err.message); } }
    else if (x === 'retry-boot') { L.fail = {}; L.state = L.coaches = L.plans = false; render(); window.RWboot(); }
    else if (x === 'preset') { byId('tw').value = el.dataset.w; byId('tr').value = el.dataset.r; byId('tn').value = el.dataset.n; byId('rs').click(); timerCheck(); }
    else if (x === 'to-timer') { window.RWnav.go('/', '#timer'); byId('go').focus({ preventScroll: true }); }
    else if (x === 'print') { document.body.classList.add('printing-plan'); window.addEventListener('afterprint', () => document.body.classList.remove('printing-plan'), { once: true }); window.print(); }
  });
  window.addEventListener('hashchange', fromHash);

  /* ---------- highlight the section being read, in the header and the mobile tab bar ---------- */
  const map = { plan: 'plan', library: 'library', tools: 'library', coaching: 'coaching', pricing: 'coaching', dashboard: 'dashboard' };
  const mark = (id) => {
    if (document.body.dataset.page && document.body.dataset.page !== 'home') return; // dedicated pages are highlighted by pages.js
    document.querySelectorAll('header nav a').forEach((a) => { const on = a.getAttribute('href') === '#' + id; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    const tab = map[id] || 'top'; document.querySelectorAll('#tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.t === tab));
  };
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) mark(en.target.id || 'top'); }), { rootMargin: '-40% 0px -55% 0px' });
    ['plan', 'library', 'tools', 'coaching', 'pricing', 'dashboard'].forEach((i) => { const s = byId(i); if (s) io.observe(s); });
    const hero = document.querySelector('.hero'); if (hero) { hero.id = hero.id || 'hero'; io.observe(hero); }
  }
  mark('top'); facts(); render(); fromHash();
})();
