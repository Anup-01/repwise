// Member <-> coach chat. People talk through the site only: nobody's email or phone number is ever sent to the other side.
//
// Who can chat: a member and the coach they have a paid session with (confirmed, completed or no-show), or the coach an administrator
// assigned them to (that chat stays open for as long as the assignment lasts).
// A session chat stays open until `cfg.chatWindowDays` after the last such session ends, then becomes read-only.
// A coach is the trainer account linked to a coach profile (coaches.user_id). Administrators cannot read chats here.
//
// Live delivery: each signed-in page keeps one Server-Sent Events connection open (GET /api/chat/stream). New messages, edits,
// deletes, read receipts, typing and online status are pushed to the other person at once. The hub lives in memory, so it
// assumes one server process; with several servers, put a shared channel (such as Redis pub/sub) behind `send()`.
import { HttpError, bad } from './util.js';
import { cfg } from './config.js';

const PAID = "('confirmed','completed','no_show')";
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const MAX_TABS = 5;

// Phone numbers: ten or more digits written as one number or in groups of three or more ("98765 43210", "+91 98765 43210", "987-654-3210").
// Short groups such as "60 65 70 75 80" (weights and reps) are fine.
export function hasContactInfo(text) {
  if (EMAIL.test(text)) return true;
  for (const m of text.matchAll(/\+?\d[\d\s().-]{7,}\d/g)) {
    const cand = m[0], tokens = cand.split(/\D+/).filter(Boolean);
    if (tokens.join('').length >= 10 && tokens.every((t, i) => t.length >= 3 || (i === 0 && cand.startsWith('+')))) return true;
  }
  return false;
}

export function chatRoutes({ R, q, all, run, need, limit }) {
  // A trainer keeps their chats even when their public booking profile is switched off.
  const coachOf = (uid) => (q("SELECT id FROM coaches WHERE user_id=?", uid) || {}).id || null;
  const cutoff = () => new Date(Date.now() - cfg.chatWindowDays * 864e5).toISOString();
  // Is this pair allowed to send messages right now?
  const assigned = (memberId, coachId) => !!q('SELECT 1 FROM users WHERE id=? AND trainer_id=?', memberId, coachId);
  const isOpen = (memberId, coachId) => assigned(memberId, coachId) || !!q(`SELECT 1 FROM bookings WHERE user_id=? AND coach_id=? AND status IN ${PAID} AND COALESCE(end_at,created_at)>? LIMIT 1`, memberId, coachId, cutoff());

  /* ---------- live hub ---------- */
  const clients = new Map(); // user id -> open stream responses (one per browser tab)
  const isOnline = (uid) => !!uid && (clients.get(uid)?.size || 0) > 0;
  function send(uid, event, data) {
    if (!uid) return;
    for (const res of clients.get(uid) || []) { try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* the connection is closing; its close handler cleans up */ } }
  }
  const peerUser = (cv, uid) => (uid === cv.member_id ? (q('SELECT user_id FROM coaches WHERE id=?', cv.coach_id) || {}).user_id : cv.member_id);
  const convsOf = (uid) => all('SELECT * FROM conversations WHERE member_id=? OR coach_id=?', uid, coachOf(uid) || '');
  const announce = (uid, on) => { for (const cv of convsOf(uid)) send(peerUser(cv, uid), 'presence', { conv: cv.id, online: on }); };

  const dto = (m, uid) => ({ id: m.id, mine: m.sender_id === uid, body: m.deleted_at ? '' : m.body, at: m.created_at, read: !!m.read_at, edited: !!m.edited_at, deleted: !!m.deleted_at });

  // Make sure every member-coach pair with a paid session, or an admin assignment, has a conversation row. Safe to repeat.
  function ensure(uid, myCoach) {
    for (const r of all(`SELECT DISTINCT coach_id FROM bookings WHERE user_id=? AND status IN ${PAID}`, uid)) run('INSERT OR IGNORE INTO conversations(member_id,coach_id) VALUES(?,?)', uid, r.coach_id);
    const mine = q('SELECT trainer_id FROM users WHERE id=?', uid); if (mine && mine.trainer_id && q('SELECT 1 FROM coaches WHERE id=?', mine.trainer_id)) run('INSERT OR IGNORE INTO conversations(member_id,coach_id) VALUES(?,?)', uid, mine.trainer_id);
    if (myCoach) {
      for (const r of all(`SELECT DISTINCT user_id FROM bookings WHERE coach_id=? AND status IN ${PAID}`, myCoach)) run('INSERT OR IGNORE INTO conversations(member_id,coach_id) VALUES(?,?)', r.user_id, myCoach);
      for (const r of all('SELECT id FROM users WHERE trainer_id=?', myCoach)) run('INSERT OR IGNORE INTO conversations(member_id,coach_id) VALUES(?,?)', r.id, myCoach);
    }
  }
  // The caller's view of one conversation, or a 404 when they are not part of it (never reveal that it exists).
  function inConv(uid, id) {
    const myCoach = coachOf(uid), cv = q('SELECT * FROM conversations WHERE id=?', id);
    if (!cv || (cv.member_id !== uid && cv.coach_id !== myCoach)) throw new HttpError(404, 'Conversation not found.');
    return { uid, cv, asMember: cv.member_id === uid };
  }
  const mine = (c) => inConv(need(c), +c.params.id);
  const peerOf = (cv, asMember) => asMember
    ? (() => { const co = q('SELECT id,name,speciality,photo FROM coaches WHERE id=?', cv.coach_id); return { name: co.name, line: co.speciality, coachId: co.id, photo: co.photo || '' }; })()
    : (() => { const u = q('SELECT name FROM users WHERE id=?', cv.member_id); return { name: u.name, line: 'Client' }; })(); // name only: never an email or phone number
  // Marks the other person's messages as read and tells them, so their "Seen" appears at once.
  function markRead(cv, uid) {
    const upTo = (q('SELECT MAX(id) n FROM messages WHERE conversation_id=? AND sender_id<>? AND read_at IS NULL AND deleted_at IS NULL', cv.id, uid) || {}).n;
    if (!upTo) return;
    run('UPDATE messages SET read_at=? WHERE conversation_id=? AND sender_id<>? AND read_at IS NULL', new Date().toISOString(), cv.id, uid);
    send(peerUser(cv, uid), 'read', { conv: cv.id, upTo });
  }
  function checkBody(raw) {
    const body = String(raw ?? '').replace(/\r\n/g, '\n').trim();
    if (!body) throw bad('Write a message first.');
    if (body.length > 2000) throw bad('Messages can be up to 2,000 characters.');
    if (cfg.chatBlockContacts && hasContactInfo(body)) throw bad('For everyone’s privacy, phone numbers and email addresses can’t be sent here. Keep the conversation on Repwise.');
    return body;
  }

  /* ---------- the live stream ---------- */
  R('GET', '/api/chat/stream', (c) => {
    const uid = need(c), res = c.res;
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    let set = clients.get(uid); if (!set) clients.set(uid, set = new Set());
    while (set.size >= MAX_TABS) { const old = set.values().next().value; set.delete(old); try { old.end(); } catch { /* already closed */ } }
    const first = set.size === 0; set.add(res);
    const online = {}; for (const cv of convsOf(uid)) online[cv.id] = isOnline(peerUser(cv, uid));
    res.write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ online })}\n\n`);
    if (first) announce(uid, true);
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closing */ } }, 25000); beat.unref?.();
    let done = false;
    const bye = () => { if (done) return; done = true; clearInterval(beat); set.delete(res); if (!set.size) { clients.delete(uid); announce(uid, false); } };
    c.req.on('close', bye); res.on('close', bye);
    return { __stream: true };
  });

  /* ---------- conversations ---------- */
  R('GET', '/api/chat/conversations', (c) => {
    const uid = need(c), myCoach = coachOf(uid); ensure(uid, myCoach);
    const rows = all('SELECT * FROM conversations WHERE member_id=? OR coach_id=? ORDER BY COALESCE(last_message_at,created_at) DESC', uid, myCoach || '');
    return {
      rows: rows.map((cv) => {
        const asMember = cv.member_id === uid, last = q('SELECT sender_id,body,created_at,deleted_at FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 1', cv.id);
        const unread = q('SELECT COUNT(*) n FROM messages WHERE conversation_id=? AND sender_id<>? AND read_at IS NULL AND deleted_at IS NULL', cv.id, uid).n;
        return { id: cv.id, as: asMember ? 'member' : 'trainer', peer: peerOf(cv, asMember), open: isOpen(cv.member_id, cv.coach_id), unread, online: isOnline(peerUser(cv, uid)),
          last: last ? { body: last.deleted_at ? '' : last.body.slice(0, 120), deleted: !!last.deleted_at, at: last.created_at, mine: last.sender_id === uid } : null };
      }),
      windowDays: cfg.chatWindowDays, editMinutes: cfg.chatEditMinutes,
    };
  });

  R('GET', '/api/chat/unread', (c) => {
    const uid = need(c), myCoach = coachOf(uid);
    return { count: q('SELECT COUNT(*) n FROM messages m JOIN conversations cv ON cv.id=m.conversation_id WHERE m.sender_id<>? AND m.read_at IS NULL AND m.deleted_at IS NULL AND (cv.member_id=? OR cv.coach_id=?)', uid, uid, myCoach || '').n };
  });

  R('GET', '/api/chat/conversations/:id/messages', (c) => {
    limit(c, 'chatread', 240);
    const { uid, cv, asMember } = mine(c), after = Math.max(0, parseInt(c.url.searchParams.get('after'), 10) || 0);
    const rows = after
      ? all('SELECT * FROM messages WHERE conversation_id=? AND id>? ORDER BY id LIMIT 200', cv.id, after)
      : all('SELECT * FROM (SELECT * FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 100) ORDER BY id', cv.id);
    markRead(cv, uid);
    return {
      peer: peerOf(cv, asMember), open: isOpen(cv.member_id, cv.coach_id), windowDays: cfg.chatWindowDays, editMinutes: cfg.chatEditMinutes, online: isOnline(peerUser(cv, uid)),
      messages: rows.map((m) => dto(m, uid)),
      // Lets the sender see which of their messages the other person has read.
      readUpTo: (q('SELECT MAX(id) n FROM messages WHERE conversation_id=? AND sender_id=? AND read_at IS NOT NULL', cv.id, uid) || {}).n || 0,
    };
  });

  R('POST', '/api/chat/conversations/:id/read', (c) => { limit(c, 'chatread', 240); const { uid, cv } = mine(c); markRead(cv, uid); return { ok: true }; });

  R('POST', '/api/chat/conversations/:id/typing', (c) => { limit(c, 'chattyping', 300); const { uid, cv } = mine(c); send(peerUser(cv, uid), 'typing', { conv: cv.id, on: c.body.on !== false }); return { ok: true }; });

  R('POST', '/api/chat/conversations/:id/messages', (c) => {
    limit(c, 'chatsend', 40);
    const { uid, cv } = mine(c), body = checkBody(c.body.body);
    if (!isOpen(cv.member_id, cv.coach_id)) throw new HttpError(403, `This chat is closed. It stays open for ${cfg.chatWindowDays} days after your last session. Book another session to continue, or ask an administrator to assign you a trainer.`);
    const id = Number(run('INSERT INTO messages(conversation_id,sender_id,body) VALUES(?,?,?)', cv.id, uid, body).lastInsertRowid), m = q('SELECT * FROM messages WHERE id=?', id);
    run('UPDATE conversations SET last_message_at=? WHERE id=?', m.created_at, cv.id);
    const peer = peerUser(cv, uid);
    send(peer, 'message', { conv: cv.id, message: dto(m, peer) });
    send(uid, 'message', { conv: cv.id, message: dto(m, uid) }); // the sender's other tabs
    send(peer, 'typing', { conv: cv.id, on: false });
    return { message: dto(m, uid) };
  });

  /* ---------- edit and delete (own messages only) ---------- */
  function ownMessage(c) {
    const uid = need(c), m = q('SELECT * FROM messages WHERE id=?', +c.params.id);
    if (!m) throw new HttpError(404, 'Message not found.');
    const { cv } = inConv(uid, m.conversation_id); // strangers get "not found"
    if (m.sender_id !== uid) throw new HttpError(403, 'You can only change your own messages.');
    return { uid, cv, m };
  }
  const both = (cv, uid, event, data) => { send(uid, event, data); send(peerUser(cv, uid), event, data); };

  R('PUT', '/api/chat/messages/:id', (c) => {
    limit(c, 'chatedit', 60);
    const { uid, cv, m } = ownMessage(c);
    if (m.deleted_at) throw bad('This message was deleted.');
    if (cfg.chatEditMinutes > 0 && Date.now() - Date.parse(m.created_at) > cfg.chatEditMinutes * 60000) throw new HttpError(403, `Messages can be edited for ${cfg.chatEditMinutes} minutes after they are sent.`);
    if (!isOpen(cv.member_id, cv.coach_id)) throw new HttpError(403, 'This chat is closed, so messages can no longer be edited.');
    const body = checkBody(c.body.body);
    if (body === m.body) return { message: dto(m, uid) };
    const at = new Date().toISOString(); run('UPDATE messages SET body=?,edited_at=? WHERE id=?', body, at, m.id);
    both(cv, uid, 'edit', { conv: cv.id, id: m.id, body, editedAt: at });
    return { message: dto(q('SELECT * FROM messages WHERE id=?', m.id), uid) };
  });

  R('DELETE', '/api/chat/messages/:id', (c) => {
    limit(c, 'chatedit', 60);
    const { uid, cv, m } = ownMessage(c);
    if (!m.deleted_at) { run("UPDATE messages SET body='',deleted_at=? WHERE id=?", new Date().toISOString(), m.id); both(cv, uid, 'delete', { conv: cv.id, id: m.id }); }
    return { ok: true };
  });
}
