/* Membership access on the pages. The server decides everything (src/access.js); this file only shows it.
   - window.RWacc.can('tracking')   true when this account may use the feature
   - window.RWacc.lock('ai')        HTML for a "members only" card
   - window.RWacc.upsell('events')  opens the upgrade dialog
   A 403 { code: 'membership_required' } from any request opens the same dialog by itself (see app-api.js). */
(() => {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const LOCK = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
  const acc = () => { const u = (typeof U === 'function' ? U() : null); return (u && u.access) || null; };
  const can = (f) => !!(acc() && acc()[f]);

  const COPY = {
    customBuild: ['Build your own plan is for members', 'Choose your training days, pick every exercise yourself and save the plan to your dashboard.', ['Any membership unlocks it: 1 month, 6 months or 1 year', 'The generated plans stay free for everyone']],
    tracking: ['Tracking and logging are for members', 'Log workouts, follow your streak and see your progress charts. Without a membership you only see a small glimpse of the dashboard.', ['Any membership unlocks it']],
    events: ['Events are for members', 'Register for live workshops and clinics. Any membership unlocks registration.', null],
    coaching: ['Coaching is for members', 'Book one-to-one sessions with a coach and message them. Any membership unlocks booking.', null],
    programs: ['Training programs are for members', 'Enrol in a coached program and follow it week by week. Any membership unlocks enrolment.', null],
    templates: ['Template sessions are for members', 'See the exercises, sets and reps inside every workout template. Any membership unlocks them.', null],
    ai: ['The AI Coach is for members', 'Ask questions, get workouts, nutrition guidance and progress insights. Any membership unlocks the AI Coach.', null],
    videos: ['More demo videos with a membership', 'Free accounts watch Beginner demos. 1-month and 6-month members watch up to Intermediate. A 1-year membership unlocks every level.', null],
    articles: ['Keep reading with a membership', 'Free accounts read 1 article a day and 1-month members read 3. A 6-month or 1-year membership gives you unlimited reading.', null],
    login: ['Log in to continue', 'Create a free account to read articles and watch Beginner demo videos.', null],
  };
  const actions = (feature) => {
    const u = (typeof U === 'function' ? U() : null);
    if (!u) return `<button type="button" class="btn hot" data-a="signup">Create free account</button><button type="button" class="btn ghost" data-a="login">Log in</button>`;
    if (feature === 'login') return '';
    return `<button type="button" class="btn hot" data-ax="plans">See memberships</button>`;
  };
  // A card that explains what is locked and how to unlock it. { slim: true } makes a compact one for banners.
  function lock(feature, o = {}) {
    const c = COPY[feature] || COPY.tracking, text = o.text || c[1], u = (typeof U === 'function' ? U() : null), head = !u && feature !== 'login' ? c[0] : c[0];
    return `<div class="lockc${o.slim ? ' slim' : ''}" role="note"><span class="lockc-ic">${LOCK}</span><div><h3>${esc(o.title || head)}</h3><p>${esc(text)}</p>${!o.slim && c[2] ? `<ul>${c[2].map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div><div class="lockc-a">${o.noActions ? '' : actions(feature)}</div></div>`;
  }
  function upsell(feature, o = {}) {
    const c = COPY[feature] || COPY.tracking; if (typeof dlg !== 'function') return false;
    dlg(`${lock(feature, { ...o })}<div class="row" style="margin-top:12px"><button type="button" class="btn ghost" data-ax="close">Not now</button></div>`); return false;
  }
  // A thin bar at the top of a page that is mostly locked (events, coaching, programs).
  const bar = (feature, text) => `<div class="gate-bar" data-gate="${feature}"><p><b>${esc((COPY[feature] || COPY.tracking)[0])}.</b> ${esc(text || '')}</p>${actions(feature)}</div>`;

  window.RWacc = { get: acc, can, lock, upsell, bar, COPY };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-ax]'); if (!el) return;
    if (el.dataset.ax === 'close') { const d = document.getElementById('dlg'); if (d && d.open) d.close(); }
    if (el.dataset.ax === 'plans') { const d = document.getElementById('dlg'); if (d && d.open) d.close(); window.RWnav.go('/pricing'); }
  });
  // Any request the server refuses for membership reasons opens the dialog, whichever page made it.
  window.addEventListener('rw:gate', (e) => { const d = e.detail || {}; if (d.method === 'GET') return; // page loads are explained by the banner; only clicks open the dialog
    if (d.code === 'membership_required') upsell(d.feature, { text: d.message }); else if (d.code === 'login_required') upsell('login', { text: d.message }); });

  /* ---------- gate bars on the member-only pages ---------- */
  const AI_TXT = 'Here is a preview. Asking the AI Coach, generating workouts, nutrition and insights need a membership.';
  const PAGES = { coaching: ['coaching', 'You can look around. Booking a session and messaging a coach needs a membership.'], events: ['events', 'You can see what is coming up. Registering needs a membership.'], event: ['events', 'Registering for this event needs a membership.'],
    templates: ['templates', 'You can see every template. The exercises inside each session are for members.'], aicoach: ['ai', AI_TXT], insights: ['ai', AI_TXT], nutrition: ['ai', AI_TXT], wgen: ['ai', AI_TXT] };
  const SECTION = { templates: 'previews' };
  function pageBars() {
    document.querySelectorAll('.gate-bar[data-auto]').forEach((b) => b.remove()); document.querySelectorAll('.locked-ai').forEach((x) => x.classList.remove('locked-ai'));
    const page = document.body.dataset.page, cfg = PAGES[page]; if (!cfg || can(cfg[0])) return;
    const host = document.getElementById(SECTION[page] || page); if (!host) return;
    const wrap = host.querySelector('.wrap') || host, t = document.createElement('div'); t.innerHTML = bar(cfg[0], cfg[1]); const b = t.firstChild; b.dataset.auto = '1'; wrap.insertBefore(b, wrap.firstChild);
    if (cfg[0] === 'ai') wrap.classList.add('locked-ai'); // the page stays visible as a preview but cannot be used
  }
  ['rw:page', 'rw:user'].forEach((n) => window.addEventListener(n, () => setTimeout(pageBars, 60)));
  window.addEventListener('rw:load', () => setTimeout(pageBars, 120));
})();
