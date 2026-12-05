/* Trainer tools on the member dashboard. They appear only for accounts with the trainer role (an admin sets this in the admin portal).
   Everything here uses the same staff API as before, which still limits a trainer to their own clients and sessions on the server. */
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TIMES = ['7:00 AM', '9:00 AM', '12:00 PM', '5:00 PM', '7:00 PM'], DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const api = (m, p, b) => window.RWcall(m, '/admin' + p, b);
  const isTrainer = () => { const u = typeof U === 'function' ? U() : null; return !!u && u.role === 'trainer'; };
  let T = null, loading = false;
  const day = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const iso = (n = 0) => new Date(Date.now() + 5.5 * 36e5 + n * 864e5).toISOString().slice(0, 10);

  function shell() { return `<div class="card trn" id="trainerPanel" data-panel="trainer"><div class="pn-head"><div><h3>Trainer</h3><p class="fine">Your clients, sessions and availability. Only you and the people you coach can see these.</p></div></div><div id="trnBody"><p class="fine">Loading…</p></div></div>`; }
  const STATUS = { pending: 'Awaiting payment', confirmed: 'Confirmed', completed: 'Completed', no_show: 'No-show' };
  function sessionRow(b, recent) {
    const link = b.meeting_url && /^https:\/\//.test(b.meeting_url) ? b.meeting_url : '', live = b.status === 'pending' || b.status === 'confirmed', due = b.status === 'confirmed' && b.d <= iso(0);
    const state = link ? '<span class="trn-chip ok">Link ready</span>' : (b.meeting_status === 'failed' ? '<span class="trn-chip bad">Auto link failed</span>' : '<span class="trn-chip">No link yet</span>');
    const linkRow = live ? `<div class="trn-linkrow"><label for="lk${b.id}">Meeting link ${state}</label><div class="trn-linkbox"><input id="lk${b.id}" type="url" inputmode="url" placeholder="Paste a Google Meet, Zoom or other https:// link" value="${esc(link)}" data-lk="${b.id}" maxlength="500" autocomplete="off"><button type="button" class="btn hot sm" data-x="trn-link" data-i="${b.id}">${link ? 'Update link' : 'Save link'}</button></div><p class="fine">${link ? 'Your client sees this link on their dashboard and in their reminder.' : 'The link appears on your client’s dashboard as soon as you save it.'}</p></div>` : '';
    return `<li class="trn-s"><div class="trn-when"><b>${esc(day(b.d))}</b><span>${esc(b.t)} · ${b.duration_min || 45} min</span></div><div class="trn-who"><b>${esc(b.member)}</b><span>${esc(b.focus || '')}${b.focus ? ' · ' : ''}${esc(STATUS[b.status] || b.status)}</span></div>
<div class="trn-act">${link ? `<a class="btn hot sm" href="${esc(link)}" target="_blank" rel="noopener">Join call</a><button type="button" class="btn ghost sm" data-x="trn-copy" data-u="${esc(link)}">Copy</button>` : ''}${due ? `<button type="button" class="btn ghost sm" data-x="trn-done" data-i="${b.id}">Mark completed</button><button type="button" class="btn ghost sm" data-x="trn-noshow" data-i="${b.id}">No-show</button>` : ''}</div>${linkRow}</li>`;
  }
  function render() {
    const el = document.getElementById('trnBody'); if (!el) return; if (!T) { el.innerHTML = '<p class="fine">Loading…</p>'; return; }
    if (T.err) { el.innerHTML = `<p class="err" role="alert">${esc(T.err)}</p><button type="button" class="btn ghost sm" data-x="trn-reload">Try again</button>`; return; }
    const t = T.me, today = iso(0), todays = T.sessions.filter((b) => b.d === today), avail = new Set((t.availability || []).map((a) => a.weekday + '|' + a.slot));
    const byDay = []; T.sessions.forEach((b) => { const l = byDay[byDay.length - 1]; if (l && l.d === b.d) l.items.push(b); else byDay.push({ d: b.d, items: [b] }); });
    el.innerHTML = `<div class="trn-stats"><div><b>${T.clients.length}</b><span>Clients</span></div><div><b>${todays.length}</b><span>Sessions today</span></div><div><b>${T.sessions.length}</b><span>Upcoming (60 days)</span></div></div>
<div class="trn-cols"><div class="trn-sec"><h4>Upcoming sessions</h4>${byDay.length ? byDay.map((g) => `<div class="trn-day"><h5>${esc(g.d === today ? 'Today' : day(g.d))} <em>${g.items.length}</em></h5><ul class="trn-list">${g.items.map((b) => sessionRow(b)).join('')}</ul></div>`).join('') : '<p class="fine">No upcoming sessions yet.</p>'}</div>
<div class="trn-sec"><h4>Recent sessions</h4>${T.recent.length ? `<ul class="trn-list">${T.recent.map((b) => sessionRow(b, true)).join('')}</ul>` : '<p class="fine">Sessions from the last 30 days appear here.</p>'}<h4 style="margin-top:16px">My clients</h4>${T.clients.length ? `<ul class="trn-clients">${T.clients.map((m) => `<li><b>${esc(m.name)}</b><span>${esc(m.plan || 'free')}${m.workouts !== undefined ? ' · ' + m.workouts + ' workouts' : ''}</span></li>`).join('')}</ul>` : '<p class="fine">Clients appear here once they book you or an admin assigns them to you.</p>'}</div></div>
<div class="trn-av"><h4>Weekly availability</h4><p class="fine">Tick the times members can book. Saved times apply every week.</p>
<div class="trn-grid" role="group" aria-label="Availability"><span></span>${TIMES.map((s) => `<span class="h">${s}</span>`).join('')}${DAYS.map((d, w) => `<span class="h">${d}</span>${TIMES.map((s) => `<label><input type="checkbox" data-av="${w}|${s}" ${avail.has(w + '|' + s) ? 'checked' : ''}><i></i></label>`).join('')}`).join('')}</div>
<div class="trn-save"><button type="button" class="btn hot sm" data-x="trn-save">Save availability</button><span class="fine" id="trnMsg" role="status"></span></div></div>
<div class="trn-av"><h4>Public profile</h4><label class="fine" for="trnBio">Bio</label><textarea id="trnBio" rows="3" maxlength="600">${esc(t.bio || '')}</textarea><label class="fine" for="trnQual">Qualifications</label><textarea id="trnQual" rows="2" maxlength="300">${esc(t.qualifications || '')}</textarea>
<div class="trn-save"><button type="button" class="btn ghost sm" data-x="trn-profile">Save profile</button></div></div>`;
  }
  async function load(quiet) {
    if (loading) return; loading = true;
    try {
      const tr = (await api('GET', '/trainers')).rows[0];
      if (!tr) { T = { err: 'Your account is a trainer account, but no trainer profile is linked to it yet. Ask an administrator to link it.' }; }
      else {
        const [bk, past, cl] = await Promise.all([api('GET', `/bookings?status=upcoming&from=${iso(0)}&to=${iso(60)}&pageSize=100`), api('GET', `/bookings?from=${iso(-30)}&to=${iso(0)}&pageSize=100`), api('GET', '/users?pageSize=100')]);
        const key = (b) => (b.start_at || b.d) + b.id, up = bk.rows.sort((a, b) => key(a).localeCompare(key(b))), ids = new Set(up.map((b) => b.id));
        // Past days: finished sessions, and confirmed ones still waiting to be marked completed or no-show. Cancelled and unpaid ones are left out.
        const recent = past.rows.filter((b) => !ids.has(b.id) && (b.status === 'completed' || b.status === 'no_show' || (b.status === 'confirmed' && b.d < iso(0)))).sort((a, b) => key(b).localeCompare(key(a))).slice(0, 15);
        T = { me: tr, sessions: up, recent, clients: cl.rows || [] };
      }
    } catch (e) { if (quiet && T && !T.err) { loading = false; return; } T = { err: e.message || 'Could not load trainer tools.' }; }
    loading = false; render();
  }
  document.addEventListener('click', async (e) => {
    const el = e.target.closest && e.target.closest('#trainerPanel [data-x]'); if (!el) return; const x = el.dataset.x, say = (m) => { const s = document.getElementById('trnMsg'); if (s) s.textContent = m; if (window.toast) toast(m); };
    try {
      if (x === 'trn-reload') { T = null; render(); load(); }
      else if (x === 'trn-save') { const slots = [...document.querySelectorAll('#trainerPanel [data-av]:checked')].map((i) => { const [w, s] = i.dataset.av.split('|'); return { weekday: +w, slot: s }; }); await api('PUT', `/trainers/${T.me.id}/availability`, { slots }); T.me.availability = slots; say('Availability saved.'); }
      else if (x === 'trn-profile') { await api('PATCH', `/trainers/${T.me.id}`, { bio: document.getElementById('trnBio').value, qualifications: document.getElementById('trnQual').value }); say('Profile saved.'); }
      else if (x === 'trn-link') { const box = document.querySelector(`#trainerPanel [data-lk="${el.dataset.i}"]`), url = (box && box.value || '').trim(); if (!/^https:\/\/\S+$/.test(url)) { say('Paste a full link that starts with https://'); return; }
        await api('PATCH', `/bookings/${el.dataset.i}`, { meetingUrl: url }); say('Meeting link saved. The client can see it now.'); T = null; render(); load(); }
      else if (x === 'trn-copy') { await navigator.clipboard.writeText(el.dataset.u); say('Link copied.'); }
      else if (x === 'trn-done' || x === 'trn-noshow') { await api('POST', `/bookings/${el.dataset.i}/status`, { status: x === 'trn-done' ? 'completed' : 'no_show' }); T = null; render(); load(); }
    } catch (err) { say(err.message || 'That did not work.'); }
  });
  setInterval(() => { const p = document.getElementById('trainerPanel'); if (p && !document.hidden && T && !T.err && !p.contains(document.activeElement)) load(true); }, 60000);
  function enhance() {
    const root = document.getElementById('dashBody'); if (!root || !isTrainer() || root.querySelector('#trainerPanel')) return;
    root.insertAdjacentHTML('beforeend', shell()); if (T) render(); else load();
  }
  const prev = window.dash; if (typeof prev === 'function') window.dash = function () { const r = prev.apply(this, arguments); setTimeout(enhance, 0); return r; };
  window.addEventListener('rw:page', () => setTimeout(enhance, 50)); window.addEventListener('rw:user', () => { T = null; setTimeout(enhance, 50); });
})();
