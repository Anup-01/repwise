/* Repwise chat: members and their coaches talk through the site only.
   The server decides who may chat and never sends an email address or phone number to the other side; this file only shows it.
   Live: a Server-Sent Events stream delivers messages, edits, deletes, read receipts, typing and online status the moment they happen.
   If the stream is down, the page falls back to checking for new messages every few seconds. */
(() => {
  'use strict';
  const $ = (i) => document.getElementById(i);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const api = (m, p, b) => window.RWcall(m, p, b);
  const I = (n, s) => (window.RWI ? window.RWI.i(n, s) : '');
  const CH = { rows: null, active: null, lastId: 0, readUpTo: 0, open: true, peer: null, online: false, typing: 0, es: null, live: false, timer: null, tick: 0, want: new URLSearchParams(location.search).get('coach'),
    sending: false, loadedFor: null, windowDays: 30, editMinutes: 60, msgs: new Map(), unread: 0, lastTypingSent: 0, typingTimer: null, readTimer: null };
  const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const time = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const dayLabel = (iso) => {
    const d = new Date(iso), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1); const same = (a, b) => a.toDateString() === b.toDateString();
    return same(d, t) ? 'Today' : same(d, y) ? 'Yesterday' : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  };
  const rel = (iso) => { const d = new Date(iso), t = new Date(); return d.toDateString() === t.toDateString() ? time(iso) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
  const avatar = (p, cls = '', on = false) => `<span class="avw">${p.coachId
    ? `<img class="av ${cls}" src="${esc(/^(\/|https:\/\/)/.test(p.photo || '') ? p.photo : `/img/coaches/${p.coachId}.svg`)}" alt="" width="44" height="44">`
    : `<span class="av ${cls}" aria-hidden="true">${esc(initials(p.name))}</span>`}<i class="pdot ${on ? 'on' : ''}" aria-hidden="true"></i></span>`;
  const onPage = () => window.RWnav && window.RWnav.current() === 'messages';
  const watching = () => onPage() && !document.hidden;
  const rowOf = (id) => (CH.rows || []).find((r) => r.id === id);

  /* ---------- navigation link and unread badge ---------- */
  let unreadSeq = 0;
  function nav() {
    const on = !!U();
    for (const id of ['navMsg', 'menuMsg']) { const a = $(id); if (a) a.hidden = !on; }
    if (!on) { const n = $('navMsgN'); if (n) n.hidden = true; }
  }
  function setUnread(count) {
    CH.unread = count; const n = $('navMsgN');
    if (n) { n.textContent = count > 99 ? '99+' : String(count); n.hidden = !count; n.setAttribute('aria-label', `${count} unread`); }
    window.dispatchEvent(new CustomEvent('rw:unread', { detail: { count } }));
  }
  async function unread() { if (!U()) return; const my = ++unreadSeq; try { const { count } = await api('GET', '/chat/unread'); if (my === unreadSeq) setUnread(count); } catch { /* the badge stays as it was */ } }
  window.RWchat = { unread: () => CH.unread };

  /* ---------- the live stream ---------- */
  function connect() {
    if (CH.es || !U() || !window.EventSource) return;
    const es = new EventSource('/api/chat/stream'); CH.es = es;
    es.addEventListener('hello', (e) => { CH.live = true; const o = JSON.parse(e.data).online || {}; for (const r of CH.rows || []) if (r.id in o) r.online = o[r.id]; liveState(); drawList(); drawHead(); if (CH.active && onPage()) poll(true); }); // after a reconnect, catch up on anything missed
    es.addEventListener('message', (e) => onMessage(JSON.parse(e.data)));
    es.addEventListener('edit', (e) => onEdit(JSON.parse(e.data)));
    es.addEventListener('delete', (e) => onDelete(JSON.parse(e.data)));
    es.addEventListener('read', (e) => { const d = JSON.parse(e.data); if (d.conv === CH.active) { CH.readUpTo = Math.max(CH.readUpTo, d.upTo); seen(); } });
    es.addEventListener('typing', (e) => onTyping(JSON.parse(e.data)));
    es.addEventListener('presence', (e) => { const d = JSON.parse(e.data), r = rowOf(d.conv); if (r) { r.online = d.online; if (!d.online) r.typing = false; drawList(); if (d.conv === CH.active) { CH.online = d.online; if (!d.online) CH.typing = 0; drawHead(); typingRow(); } } });
    es.onerror = () => { CH.live = false; liveState(); if (es.readyState === 2) { CH.es = null; } }; // 2 = closed for good (for example, logged out); otherwise the browser reconnects by itself
  }
  function disconnect() { if (CH.es) { CH.es.close(); CH.es = null; } CH.live = false; }
  const liveState = () => { const p = $('livePill'); if (p) { p.className = 'live-pill ' + (CH.live ? 'on' : ''); p.lastChild.textContent = CH.live ? 'Live' : 'Reconnecting'; } };

  function onMessage({ conv, message: m }) {
    const row = rowOf(conv);
    if (!row) { if (onPage()) loadList().then(drawList); unread(); return; }
    row.last = { body: m.body.slice(0, 120), deleted: false, at: m.at, mine: m.mine }; row.typing = false;
    CH.rows.sort((a, b) => (b.last ? Date.parse(b.last.at) : 0) - (a.last ? Date.parse(a.last.at) : 0));
    if (conv === CH.active && onPage()) {
      if (!$('chatLog').querySelector(`[data-id="${m.id}"]`) && m.id > CH.lastId) { CH.lastId = m.id; CH.typing = 0; bubbles([m], false); typingRow(); }
      if (!m.mine) { if (watching()) markRead(); else { row.unread++; unread(); } }
    } else if (!m.mine) { row.unread++; unread(); if (!onPage() && window.toast) toast(`New message from ${row.peer.name}`); }
    if (onPage()) drawList();
  }
  function onEdit({ conv, id, body, editedAt }) {
    const m = CH.msgs.get(id); if (m) { m.body = body; m.edited = true; }
    if (conv === CH.active) paint(id);
    if (onPage()) loadList().then(drawList);
  }
  function onDelete({ conv, id }) {
    const m = CH.msgs.get(id); if (m) { m.deleted = true; m.body = ''; }
    if (conv === CH.active) paint(id);
    if (onPage()) loadList().then(drawList); unread();
  }
  function onTyping({ conv, on }) {
    const row = rowOf(conv); if (row) { row.typing = on; if (onPage()) drawList(); }
    if (conv !== CH.active) return;
    clearTimeout(CH.typingTimer); CH.typing = on ? 1 : 0; typingRow(); drawHead();
    if (on) CH.typingTimer = setTimeout(() => { CH.typing = 0; typingRow(); drawHead(); if (row) { row.typing = false; drawList(); } }, 5000); // a peer that goes quiet stops "typing"
  }
  async function markRead() {
    clearTimeout(CH.readTimer); CH.readTimer = setTimeout(async () => {
      if (!CH.active) return; try { await api('POST', `/chat/conversations/${CH.active}/read`); const r = rowOf(CH.active); if (r) { r.unread = 0; drawList(); } unread(); } catch { /* the next message tries again */ }
    }, 150);
  }

  const _render = render;
  render = function () { _render(); nav(); const who = U() && U().email; if (who !== CH.loadedFor) { CH.loadedFor = who; CH.rows = null; CH.active = null; stop(); disconnect(); if (who) { unread(); connect(); } else setUnread(0); if (onPage()) enter(); } };
  setInterval(() => { if (U() && !document.hidden && !CH.live) unread(); }, 30000);

  /* ---------- the page ---------- */
  const skeleton = '<div class="card"><div class="sk h" style="width:40%"></div><div class="sk t"></div><div class="sk b"></div></div>';
  function shell() {
    $('chatApp').innerHTML = `<div class="chat" id="chat"><aside class="chat-list" aria-label="Conversations"><div id="chatListBox"></div></aside>
<div class="chat-pane"><div class="chat-head" id="chatHead"></div><div class="chat-log" id="chatLog" role="log" aria-live="polite" aria-label="Messages" tabindex="0"></div><div class="typing-row" id="typingRow" aria-live="polite"></div><div class="chat-foot" id="chatFoot"></div></div></div>`;
  }
  function stop() { clearInterval(CH.timer); CH.timer = null; }
  async function enter() {
    const app = $('chatApp'); if (!app) return;
    if (!U()) { stop(); app.innerHTML = `<div class="card chat-gate"><h3>Log in to see your messages</h3><p class="fine">Chat opens between you and your coach once a coaching session is booked and paid.</p><div class="row"><button class="btn hot" data-a="login">Log in</button><button class="btn ghost" data-a="signup">Create account</button></div></div>`; return; }
    connect();
    if (!$('chat')) app.innerHTML = skeleton;
    try { await loadList(); } catch (e) { app.innerHTML = `<div class="banner" role="alert"><p>${esc(e.message)}</p><button class="btn ghost sm" data-x="chat-retry">Try again</button></div>`; return; }
    if (!CH.rows.length) { stop(); app.innerHTML = `<div class="empty"><b>No conversations yet</b>${U().role === 'trainer' ? 'Your clients will appear here after they book and pay for a session with you, or when an administrator assigns them to you.' : 'Chat with a coach opens after you book and pay for your first session, or when an administrator assigns you a trainer. Your phone number and email stay private.'}<br><a class="btn hot" href="/coaching">${U().role === 'trainer' ? 'View coaching page' : 'Book a session'}</a></div>`; return; }
    if (!$('chat')) shell();
    let pick = CH.rows.find((r) => r.id === CH.active);
    if (!pick && CH.want) { pick = CH.rows.find((r) => r.as === 'member' && r.peer.coachId === CH.want); CH.want = null; history.replaceState(null, '', '/messages'); }
    if (!pick && matchMedia('(min-width: 861px)').matches) pick = CH.rows[0];
    drawList();
    if (pick) await openConv(pick.id); else { drawHead(null); $('chatLog').innerHTML = `<div class="chat-hint"><b>Choose a conversation</b>Your messages appear here.</div>`; $('chatFoot').innerHTML = ''; }
  }
  async function loadList() { const r = await api('GET', '/chat/conversations'); CH.rows = r.rows; CH.windowDays = r.windowDays; CH.editMinutes = r.editMinutes; }
  function drawList() {
    const box = $('chatListBox'); if (!box || !CH.rows) return;
    box.innerHTML = `<h3 class="chat-list-h">Conversations</h3>` + CH.rows.map((r) => {
      const prev = r.typing ? '<em class="typing-t">typing…</em>' : r.last ? (r.last.deleted ? '<i>Message deleted</i>' : (r.last.mine ? 'You: ' : '') + esc(r.last.body)) : (r.open ? 'No messages yet. Say hello.' : 'Chat closed');
      return `<button type="button" class="chat-item" data-x="chat-open" data-id="${r.id}" aria-current="${r.id === CH.active}">${avatar(r.peer, '', r.online)}<span class="ci-txt"><b>${esc(r.peer.name)}</b><small>${prev}</small></span><span class="ci-meta">${r.last ? `<time>${esc(rel(r.last.at))}</time>` : ''}${r.unread ? `<b class="dot" aria-label="${r.unread} unread">${r.unread}</b>` : ''}</span></button>`;
    }).join('');
  }
  function drawHead() {
    const h = $('chatHead'); if (!h) return; const row = rowOf(CH.active), peer = CH.peer;
    if (!peer || !row) { h.innerHTML = ''; return; }
    const status = CH.typing ? '<span class="st typing">typing…</span>' : CH.online ? '<span class="st on">Online</span>' : `<span class="st">${esc(peer.line || '')}</span>`;
    h.innerHTML = `<button type="button" class="arrow back" data-x="chat-back" aria-label="Back to conversations">${I('left', 20)}</button>${avatar(peer, 'lg', CH.online)}<div class="ch-txt"><b>${esc(peer.name)}</b><small>${status}</small></div>
<span class="head-r"><span class="live-pill ${CH.live ? 'on' : ''}" id="livePill" title="${CH.live ? 'Messages arrive instantly' : 'Trying to reconnect'}"><i></i><span>${CH.live ? 'Live' : 'Reconnecting'}</span></span><span class="lock">${I('lock', 15)}Private chat. Contact details stay hidden</span></span>`;
  }
  function typingRow() { const t = $('typingRow'); if (t) t.innerHTML = CH.typing && CH.peer ? `<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span>${esc(CH.peer.name.split(' ')[0])} is typing</span>` : ''; }

  /* ---------- messages ---------- */
  const canEdit = (m) => m.mine && !m.deleted && CH.open && (CH.editMinutes === 0 || Date.now() - Date.parse(m.at) <= CH.editMinutes * 60000);
  function bubble(m) {
    CH.msgs.set(m.id, m);
    if (m.deleted) return `<div class="msg ${m.mine ? 'mine' : 'theirs'} deleted" data-id="${m.id}"><p>${I('trash', 14)}<em>${m.mine ? 'You deleted this message' : 'This message was deleted'}</em></p><time datetime="${esc(m.at)}">${esc(time(m.at))}</time></div>`;
    return `<div class="msg ${m.mine ? 'mine' : 'theirs'}" data-id="${m.id}"><div class="mbody"><p>${esc(m.body).replace(/\n/g, '<br>')}</p></div>
<div class="mmeta"><time datetime="${esc(m.at)}">${esc(time(m.at))}</time>${m.edited ? '<span class="edited">edited</span>' : ''}</div>
${m.mine ? `<button type="button" class="mmenu" data-x="msg-menu" data-id="${m.id}" aria-label="Message options" aria-haspopup="menu" aria-expanded="false">${I('more', 16)}</button>` : ''}</div>`;
  }
  const paint = (id) => { const el = $('chatLog') && $('chatLog').querySelector(`[data-id="${id}"]`), m = CH.msgs.get(id); if (el && m) { el.outerHTML = bubble(m); seen(); } };
  function bubbles(msgs, replace) {
    const log = $('chatLog'); if (!log) return; const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
    if (replace) { log.innerHTML = ''; log.dataset.day = ''; CH.msgs.clear(); }
    let last = log.dataset.day || '';
    for (const m of msgs) {
      const d = dayLabel(m.at);
      if (d !== last) { log.insertAdjacentHTML('beforeend', `<div class="day-sep"><span>${esc(d)}</span></div>`); last = d; }
      log.insertAdjacentHTML('beforeend', bubble(m));
    }
    log.dataset.day = last;
    if (!log.querySelector('.msg')) log.innerHTML = `<div class="chat-hint"><b>No messages yet</b>${CH.open ? 'Say hello and tell them what you want to work on.' : ''}</div>`;
    else log.querySelector('.chat-hint')?.remove();
    seen(); if (replace || atEnd || msgs.some((m) => m.mine)) log.scrollTop = log.scrollHeight;
  }
  function seen() { // "Seen" under the newest of my messages that the other person has read
    const log = $('chatLog'); if (!log) return; log.querySelector('.seen')?.remove();
    const mine = [...log.querySelectorAll('.msg.mine:not(.deleted)')].filter((e) => +e.dataset.id <= CH.readUpTo).pop(); if (mine) mine.insertAdjacentHTML('beforeend', '<span class="seen">Seen</span>');
  }
  function drawFoot() {
    const f = $('chatFoot'); if (!f) return;
    if (!CH.open) { const mem = rowOf(CH.active)?.as === 'member'; f.innerHTML = `<div class="chat-closed"><p><b>This chat is closed.</b> ${mem ? `It stays open for ${CH.windowDays} days after your last session. Book another session to continue the conversation.` : 'This client has no recent session with you, so new messages are switched off. You can still read the history.'}</p>${mem ? '<a class="btn hot sm" href="/coaching">Book a session</a>' : ''}</div>`; return; }
    if ($('chatText')) return;
    f.innerHTML = `<form class="composer" id="chatForm" novalidate><label for="chatText" class="sr">Write a message</label><textarea id="chatText" rows="2" maxlength="2000" placeholder="Write a message"></textarea><button class="btn hot" type="submit" id="chatSend">Send</button></form><p class="fine composer-note">Enter sends, Shift+Enter adds a line. Please don’t share phone numbers or email addresses. They are blocked to keep everyone’s details private.</p><p class="err" id="chatErr" role="alert"></p>`;
  }
  async function openConv(id) {
    CH.active = id; CH.lastId = 0; CH.readUpTo = 0; CH.typing = 0; stop(); drawList(); $('chat').classList.add('thread-open'); closeMenus();
    $('chatLog').innerHTML = '<div class="chat-hint"><div class="sk t" style="width:50%"></div></div>'; $('chatFoot').innerHTML = ''; typingRow();
    try {
      const r = await api('GET', `/chat/conversations/${id}/messages`); if (CH.active !== id) return;
      CH.peer = r.peer; CH.open = r.open; CH.readUpTo = r.readUpTo; CH.online = r.online; CH.editMinutes = r.editMinutes; CH.lastId = r.messages.length ? r.messages[r.messages.length - 1].id : 0;
      const row = rowOf(id); if (row) { row.online = r.online; row.unread = 0; }
      drawHead(); bubbles(r.messages, true); drawFoot(); drawList(); unread();
      CH.timer = setInterval(() => poll(false), 4000);
    } catch (e) { $('chatLog').innerHTML = `<div class="banner" role="alert"><p>${esc(e.message)}</p></div>`; }
  }
  // The safety net: while the live stream is up this only runs now and then, to repair anything missed; without it, every few seconds.
  async function poll(force) {
    if (document.hidden || !onPage() || !CH.active) return; if (!force && CH.live && ++CH.tick % 8) return; const id = CH.active;
    try {
      const r = await api('GET', `/chat/conversations/${id}/messages?after=${CH.lastId}`); if (CH.active !== id) return;
      const wasOpen = CH.open; CH.open = r.open; CH.readUpTo = r.readUpTo; CH.online = r.online;
      const fresh = r.messages.filter((m) => !$('chatLog').querySelector(`[data-id="${m.id}"]`));
      if (fresh.length) { CH.lastId = Math.max(CH.lastId, fresh[fresh.length - 1].id); bubbles(fresh, false); unread(); } else seen();
      if (wasOpen !== CH.open) { $('chatFoot').replaceChildren(); drawFoot(); }
      if (++CH.tick % 4 === 0 || force) { await loadList(); drawList(); }
    } catch (e) { if (e.status === 401) stop(); }
  }
  async function send() {
    const t = $('chatText'), err = $('chatErr'), btn = $('chatSend'), body = t.value.trim(); if (!body || CH.sending) return;
    CH.sending = true; btn.disabled = true; err.textContent = '';
    try {
      const { message } = await api('POST', `/chat/conversations/${CH.active}/messages`, { body });
      t.value = ''; CH.lastTypingSent = 0; if (!$('chatLog').querySelector(`[data-id="${message.id}"]`)) { CH.lastId = Math.max(CH.lastId, message.id); bubbles([message], false); }
      const row = rowOf(CH.active); if (row) { row.last = { body: message.body.slice(0, 120), deleted: false, at: message.at, mine: true }; drawList(); }
    } catch (e) { err.textContent = e.message; if (e.status === 403) { CH.open = false; drawFoot(); } }
    finally { CH.sending = false; btn.disabled = false; t.focus(); }
  }

  /* ---------- edit and delete ---------- */
  function closeMenus() { document.querySelectorAll('.mpop').forEach((p) => p.remove()); document.querySelectorAll('.mmenu[aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false')); }
  function openMenu(btn) {
    const was = btn.getAttribute('aria-expanded') === 'true'; closeMenus(); if (was) return;
    const m = CH.msgs.get(+btn.dataset.id); if (!m) return; btn.setAttribute('aria-expanded', 'true');
    const pop = document.createElement('div'); pop.className = 'mpop'; pop.setAttribute('role', 'menu');
    pop.innerHTML = `${canEdit(m) ? `<button type="button" role="menuitem" data-x="msg-edit" data-id="${m.id}">${I('edit', 16)}Edit</button>` : ''}<button type="button" role="menuitem" class="del" data-x="msg-del" data-id="${m.id}">${I('trash', 16)}Delete</button>${!canEdit(m) && CH.open ? `<small>Editing is available for ${CH.editMinutes} minutes.</small>` : ''}`;
    btn.parentElement.appendChild(pop); const lg = $('chatLog').getBoundingClientRect(), bt = btn.getBoundingClientRect(); if (lg.bottom - bt.bottom < 130) pop.classList.add('up'); pop.querySelector('button').focus();
  }
  function startEdit(id) {
    closeMenus(); const m = CH.msgs.get(id), el = $('chatLog').querySelector(`[data-id="${id}"]`); if (!m || !el) return;
    el.classList.add('editing'); el.querySelector('.mbody').innerHTML = `<div class="medit"><label class="sr" for="medit-${id}">Edit message</label><textarea id="medit-${id}" rows="2" maxlength="2000">${esc(m.body)}</textarea>
<div class="medit-act"><button type="button" class="btn sm hot" data-x="msg-save" data-id="${id}">Save</button><button type="button" class="btn sm ghost" data-x="msg-cancel" data-id="${id}">Cancel</button></div><p class="err" role="alert"></p></div>`;
    const ta = el.querySelector('textarea'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  }
  async function saveEdit(id) {
    const el = $('chatLog').querySelector(`[data-id="${id}"]`), ta = el && el.querySelector('textarea'), err = el && el.querySelector('.err'), btn = el && el.querySelector('[data-x=msg-save]'); if (!ta) return;
    const body = ta.value.trim(); if (!body) { err.textContent = 'A message can’t be empty. Delete it instead.'; return; }
    btn.disabled = true;
    try { const { message } = await api('PUT', `/chat/messages/${id}`, { body }); CH.msgs.set(id, { ...CH.msgs.get(id), ...message }); paint(id); loadList().then(drawList); }
    catch (e) { err.textContent = e.message; btn.disabled = false; }
  }
  const cancelEdit = (id) => paint(id);
  function askDelete(id) {
    closeMenus(); const m = CH.msgs.get(id); if (!m) return;
    dlg(`<h3>Delete this message?</h3><p class="fine" style="margin:6px 0 10px">It will be removed for both of you. This can’t be undone.</p><blockquote class="quote">${esc(m.body.length > 140 ? m.body.slice(0, 140) + '…' : m.body)}</blockquote><div class="row" style="margin-top:14px"><button class="btn hot" data-x="msg-del-yes" data-id="${id}">Delete</button><button class="btn ghost" data-a="close">Cancel</button></div>`);
  }
  async function doDelete(id) {
    try { await api('DELETE', `/chat/messages/${id}`); } catch (e) { if ($('dlg').open) $('dlg').close(); if (window.toast) toast(e.message); return; }
    if ($('dlg').open) $('dlg').close(); const m = CH.msgs.get(id); if (m) { m.deleted = true; m.body = ''; paint(id); } loadList().then(drawList);
  }

  /* ---------- events ---------- */
  document.addEventListener('submit', (e) => { if (e.target.id === 'chatForm') { e.preventDefault(); send(); } });
  document.addEventListener('keydown', (e) => {
    if (e.target.id === 'chatText' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    else if (e.target.matches && e.target.matches('.medit textarea')) { const id = +e.target.closest('.msg').dataset.id; if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); saveEdit(id); } else if (e.key === 'Escape') { e.preventDefault(); cancelEdit(id); } }
    else if (e.key === 'Escape' && document.querySelector('.mpop')) { const b = document.querySelector('.mmenu[aria-expanded="true"]'); closeMenus(); if (b) b.focus(); }
  });
  document.addEventListener('input', (e) => { // tell the other person we are typing, at most every 2.5 seconds
    if (e.target.id !== 'chatText' || !CH.active || !e.target.value || !CH.live) return; const n = Date.now();
    if (n - CH.lastTypingSent > 2500) { CH.lastTypingSent = n; api('POST', `/chat/conversations/${CH.active}/typing`, { on: true }).catch(() => {}); }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.mpop') && !e.target.closest('.mmenu')) closeMenus();
    const el = e.target.closest('[data-x]'); if (!el) return; const x = el.dataset.x, id = +el.dataset.id;
    if (x === 'chat-open') openConv(id);
    else if (x === 'chat-back') { $('chat').classList.remove('thread-open'); stop(); CH.active = null; drawList(); }
    else if (x === 'chat-retry') enter();
    else if (x === 'msg-menu') openMenu(el);
    else if (x === 'msg-edit') startEdit(id);
    else if (x === 'msg-save') saveEdit(id);
    else if (x === 'msg-cancel') cancelEdit(id);
    else if (x === 'msg-del') askDelete(id);
    else if (x === 'msg-del-yes') doDelete(id);
  });
  window.addEventListener('rw:page', (e) => { if (e.detail.page === 'messages') enter(); else stop(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (U() && !CH.es) connect(); if (onPage() && CH.active) { poll(true); markRead(); } });
  window.addEventListener('online', () => { if (U() && !CH.es) connect(); });
  nav(); if (U()) { unread(); connect(); } if (onPage()) enter();
})();
