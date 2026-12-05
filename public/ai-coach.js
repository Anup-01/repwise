/* Repwise AI Coach page: chat with streaming, history, profile panel. All data comes from the server; no key or member data is kept in the browser. */
(() => {
  'use strict';
  const { esc, api, md, stream, busy, spinner, errBox, gateHtml, aiStatus, usageLine, aiBanner } = window.RWai;
  const $ = (i) => document.getElementById(i);
  const SUGGEST = ['Make me a simple 3-day beginner plan', 'How much protein do I need?', 'How can I break a plateau in my lifts?', 'What should I eat before and after a workout?', 'How do I stay consistent when I am busy?'];
  const S = { convs: [], active: null, msgs: [], sending: false, ac: null, status: null, panel: false, profile: null, err: '', loaded: false };
  const app = () => $('aiCoachApp');
  const here = () => document.body.dataset.page === 'aicoach';

  const bubble = (m) => {
    const safe = m.meta && m.meta.safety === 'redirect';
    const bits = m.role === 'assistant' && m.meta ? [...(m.meta.used || []).map((u) => `<span class="ai-tag ok">${esc(u)}</span>`), ...((m.meta.missing || []).length ? [`<span class="ai-tag est">not provided: ${esc(m.meta.missing.join(', '))}</span>`] : [])] : [];
    return `<div class="msg ${m.role === 'user' ? 'user' : 'ai'} ${safe ? 'safety' : ''}">${m.role === 'user' ? `<p>${esc(m.content)}</p>` : md(m.content)}${bits.length ? `<div class="src" aria-label="Data used">${bits.join('')}</div>` : ''}${m.meta && m.meta.note ? `<p class="ai-meta">${esc(m.meta.note)}</p>` : ''}</div>`;
  };
  const logHtml = () => {
    if (!S.msgs.length && !S.sending) return `<div class="coach-empty"><span class="ce-ic" aria-hidden="true">✦</span><h3>How can I help today?</h3><p>Answers use your profile and logged workouts.</p><div class="suggest-grid">${SUGGEST.slice(0, 4).map((q, i) => `<button class="sg sg${i}" data-ai="ask" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`;
    return S.msgs.map(bubble).join('');
  };
  const side = () => `<aside class="coach-side card" aria-label="Conversations"><div class="ai-row"><button class="btn sm" data-ai="new">New chat</button><button class="btn ghost sm" data-ai="profile">${S.panel ? 'Hide profile' : 'My profile'}</button></div>
<div class="coach-list" role="list">${S.convs.length ? S.convs.map((c) => `<div class="coach-item ${c.id === S.active ? 'on' : ''}" role="listitem"><button data-ai="open" data-id="${c.id}"><b>${esc(c.title)}</b><small>${c.messages} message${c.messages === 1 ? '' : 's'}</small></button><button class="x" data-ai="del" data-id="${c.id}" aria-label="Delete conversation ${esc(c.title)}">✕</button></div>`).join('') : '<p class="ai-meta">No conversations yet.</p>'}</div>
${S.convs.length ? `<button class="btn ghost sm" data-ai="clear">Delete all history</button>` : ''}<p class="ai-meta">${esc(usageLine(S.status && S.status.usage))}</p></aside>`;

  function draw() {
    const el = app(); if (!el || !here()) return;
    if (!window.RWai.loggedIn()) { el.innerHTML = gateHtml('the AI Coach'); return; }
    el.innerHTML = `${aiBanner(S.status)}${S.err ? errBox(S.err) : ''}<div class="coach">${side()}<div class="coach-col"><section class="card coach-main" aria-label="Chat"><div class="coach-log" id="coachLog" role="log" aria-live="polite" aria-relevant="additions">${logHtml()}${S.sending && !S.partial ? `<div class="msg ai"><span class="typing" aria-label="Coach is typing"><i></i><i></i><i></i></span></div>` : ''}${S.partial ? `<div class="msg ai" id="partial">${md(S.partial)}</div>` : ''}</div>

<form class="coach-form" id="coachForm"><label class="sr" for="coachIn">Message to your AI coach</label><textarea id="coachIn" rows="1" maxlength="2000" placeholder="Ask about training, recovery or food…" ${S.sending ? 'disabled' : ''}></textarea>${S.sending ? '<button type="button" class="btn ghost" data-ai="stop">Stop</button>' : '<button class="btn" type="submit">Send</button>'}</form></section>
<p class="ai-disc">${esc((S.status && S.status.disclaimer) || 'General fitness information, not medical advice.')}</p></div></div>${S.panel ? profilePanel() : ''}`;
    const log = $('coachLog'); if (log) log.scrollTop = log.scrollHeight;
  }
  function profilePanel() {
    const p = S.profile || {}, eq = p.equipment || [], opt = (v, list) => list.map(([k, l]) => `<option value="${k}" ${p[v] === k ? 'selected' : ''}>${l}</option>`).join('');
    return `<div class="drawer-bg" data-ai="profile"></div><aside class="drawer" role="dialog" aria-label="What the coach knows about you"><div class="drawer-head"><div><h3>What the coach knows about you</h3><p class="fine">Only used when you ask the AI something. Blank means unknown.</p></div><button type="button" class="chip" data-ai="profile" aria-label="Close profile">Close</button></div><form class="profile-panel" id="profForm">
<div class="ai-grid"><label class="ai-field">Experience<select name="experience"><option value="">Not set</option>${opt('experience', [['Beginner', 'Beginner'], ['Intermediate', 'Intermediate'], ['Advanced', 'Advanced']])}</select></label>
<label class="ai-field">Main goal<input name="goal" list="goalList" value="${esc(p.goal || '')}" maxlength="40"><datalist id="goalList">${['Hypertrophy', 'Strength', 'Powerlifting', 'Calisthenics', 'Conditioning', 'Athletic performance', 'Core stability', 'Home fitness', 'General fitness', 'Mobility'].map((g) => `<option>${g}</option>`).join('')}</datalist></label>
<label class="ai-field">Days per week<input name="daysPerWeek" type="number" min="1" max="7" value="${p.daysPerWeek ?? ''}"></label><label class="ai-field">Session minutes<input name="sessionMin" type="number" min="15" max="150" value="${p.sessionMin ?? ''}"></label>
<label class="ai-field">Age<input name="age" type="number" min="14" max="100" value="${p.age ?? ''}"></label><label class="ai-field">Sex<select name="sex"><option value="">Not set</option>${opt('sex', [['male', 'Male'], ['female', 'Female']])}</select></label>
<label class="ai-field">Height (cm)<input name="heightCm" type="number" min="100" max="250" value="${p.heightCm ?? ''}"></label><label class="ai-field">Weight (kg)<input name="weightKg" type="number" min="30" max="300" step="0.1" value="${p.weightKg ?? ''}"></label>
<label class="ai-field">Diet<select name="diet"><option value="">Not set</option>${opt('diet', [['vegetarian', 'Vegetarian'], ['eggetarian', 'Eggetarian'], ['vegan', 'Vegan'], ['non-vegetarian', 'Non-vegetarian']])}</select></label>
<label class="ai-field">Daily activity<select name="activity"><option value="">Not set</option>${opt('activity', [['sedentary', 'Mostly sitting'], ['light', 'Light'], ['moderate', 'Moderate'], ['active', 'Very active']])}</select></label></div>
<fieldset class="chips eq" style="border:0;padding:0;margin:0"><legend class="fine">Equipment you have</legend>${[['none', 'Bodyweight'], ['band', 'Bands'], ['dumbbell', 'Dumbbells'], ['kettlebell', 'Kettlebell'], ['barbell', 'Barbell'], ['cable', 'Cables'], ['machine', 'Machines']].map(([k, l]) => `<label class="chk"><input type="checkbox" name="equipment" value="${k}" ${eq.includes(k) ? 'checked' : ''}>${l}</label>`).join('')}</fieldset>
<label class="ai-field">Injuries or limits (optional)<textarea name="restrictions" maxlength="300">${esc(p.restrictions || '')}</textarea></label><label class="ai-field">Preferences (optional)<textarea name="preferences" maxlength="300">${esc(p.preferences || '')}</textarea></label>
<label class="chk"><input type="checkbox" name="personalize" ${p.personalize === false ? '' : 'checked'}>Use my data to personalise answers</label>
<div class="ai-row"><button class="btn" type="submit">Save profile</button><span class="ai-meta" id="profMsg" role="status"></span></div></form></aside>`;
  }

  async function init() {
    const el = app(); if (!el) return;
    if (!window.RWai.loggedIn()) { S.loaded = false; draw(); return; }
    if (!S.loaded) el.innerHTML = spinner('Loading your coach…');
    try {
      const [st, cv, pr] = await Promise.all([aiStatus(true), api('GET', '/ai/conversations'), api('GET', '/ai/profile')]);
      S.status = st; S.convs = cv.conversations; S.profile = pr.profile; S.err = ''; S.loaded = true;
    } catch (e) { S.err = e.message; }
    draw();
  }
  async function open(id) {
    try { const r = await api('GET', '/ai/conversations/' + id); S.active = r.conversation.id; S.msgs = r.conversation.messages; S.err = ''; } catch (e) { S.err = e.message; }
    draw();
  }
  async function refreshList() { try { S.convs = (await api('GET', '/ai/conversations')).conversations; } catch { /* keep the old list */ } }
  async function send(text) {
    text = text.trim(); if (!text || S.sending) return;
    S.msgs.push({ role: 'user', content: text, meta: {} }); S.sending = true; S.partial = ''; S.err = ''; draw();
    S.ac = new AbortController();
    try {
      const out = await stream('/ai/chat', { conversationId: S.active || undefined, message: text }, { signal: S.ac.signal, onDelta: (t) => { S.partial += t; const p = $('partial'); if (p) { p.innerHTML = md(S.partial); const l = $('coachLog'); l.scrollTop = l.scrollHeight; } else draw(); } });
      S.active = out.conversation.id; S.msgs.push(out.message); if (out.usage && S.status) S.status.usage = out.usage;
    } catch (e) {
      if (e.name === 'AbortError') { if (S.partial) S.msgs.push({ role: 'assistant', content: S.partial + ' …(stopped)', meta: {} }); }
      else { S.err = e.message; S.msgs.pop(); S.draft = text; }
    }
    S.sending = false; S.partial = ''; S.ac = null; await refreshList(); draw();
    if (S.draft) { const i = $('coachIn'); if (i) i.value = S.draft; S.draft = ''; } else { const i = $('coachIn'); if (i) i.focus(); }
  }

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ai]'); if (!b || !app() || !app().contains(b)) return; const k = b.dataset.ai;
    if (k === 'new') { S.active = null; S.msgs = []; S.err = ''; draw(); const i = $('coachIn'); if (i) i.focus(); }
    else if (k === 'open') open(+b.dataset.id);
    else if (k === 'ask') send(b.dataset.q);
    else if (k === 'stop') S.ac && S.ac.abort();
    else if (k === 'profile') { S.panel = !S.panel; draw(); }
    else if (k === 'del') { if (!confirm('Delete this conversation? This cannot be undone.')) return; try { await api('DELETE', '/ai/conversations/' + b.dataset.id); if (S.active === +b.dataset.id) { S.active = null; S.msgs = []; } await refreshList(); } catch (er) { S.err = er.message; } draw(); }
    else if (k === 'clear') { if (!confirm('Delete all your AI conversations? This cannot be undone.')) return; try { await api('DELETE', '/ai/conversations'); S.active = null; S.msgs = []; S.convs = []; } catch (er) { S.err = er.message; } draw(); }
  });
  document.addEventListener('keydown', (e) => { if (e.target.id === 'coachIn' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(e.target.value); } });
  document.addEventListener('input', (e) => { if (e.target.id === 'coachIn') { e.target.style.height = 'auto'; e.target.style.height = Math.min(140, e.target.scrollHeight) + 'px'; } });
  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'coachForm') { e.preventDefault(); const i = $('coachIn'); const v = i.value; i.value = ''; send(v); }
    else if (e.target.id === 'profForm') {
      e.preventDefault(); const f = new FormData(e.target), body = { equipment: f.getAll('equipment'), personalize: f.get('personalize') === 'on' };
      for (const k of ['experience', 'goal', 'sex', 'diet', 'activity', 'restrictions', 'preferences']) body[k] = f.get(k) || '';
      for (const k of ['daysPerWeek', 'sessionMin', 'age', 'heightCm', 'weightKg']) body[k] = f.get(k) === '' ? null : Number(f.get(k));
      const btn = e.target.querySelector('button[type=submit]'), msg = $('profMsg'); busy(btn, true, 'Saving…');
      try { S.profile = (await api('PUT', '/ai/profile', body)).profile; msg.textContent = 'Saved.'; } catch (er) { msg.textContent = er.message; msg.style.color = 'var(--hot)'; }
      busy(btn, false);
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.panel && here()) { S.panel = false; draw(); } });
  window.addEventListener('rw:page', () => { if (here()) init(); });
  window.addEventListener('rw:auth', () => { S.loaded = false; S.active = null; S.msgs = []; S.convs = []; if (here()) init(); });
  if (here()) init();
})();
