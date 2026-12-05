import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { hasContactInfo } from '../src/chat.js';
import { cfg } from '../src/config.js';

let srv, base, db;
before(async () => { db = openDb(':memory:'); srv = http.createServer(createApp(db).handler); await new Promise((r) => srv.listen(0, r)); base = `http://127.0.0.1:${srv.address().port}`; });
after(() => { srv.closeAllConnections?.(); srv.close(); });

class Client {
  cookie = '';
  async req(method, path, body) {
    const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => ({})) };
  }
}
const signup = async (name, email) => { const c = new Client(); const r = await c.req('POST', '/api/auth/signup', { name, email, password: 'longenough1' }); assert.equal(r.status, 200); c.id = db.prepare('SELECT id FROM users WHERE email=?').get(email).id; return c; };
let slot = 0;
const book = (userId, coach, status, endIso) => db.prepare('INSERT INTO bookings(user_id,coach_id,d,t,g,paid,ref,status,start_at,end_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
  .run(userId, coach, '2030-01-01', 'slot ' + ++slot, 'Build muscle', '₹1,999', 'R' + Math.random(), status, endIso, endIso);
const future = () => new Date(Date.now() + 864e5).toISOString();

test('contact details are detected, weights and reps are not', () => {
  for (const t of ['call me on 9876543210', 'my number is +91 98765 43210', '987-654-3210', 'mail me at a.b@example.com']) assert.equal(hasContactInfo(t), true, t);
  for (const t of ['I did 60 65 70 75 80 85 today', 'squat 100kg x 5, bench 80kg x 8', 'see you at 7:00 on 12/11/2026']) assert.equal(hasContactInfo(t), false, t);
});

test('chat opens only after a paid session, and only the two people involved can use it', async () => {
  const asha = await signup('Asha Rao', 'asha@example.com'), ben = await signup('Ben Roy', 'ben@example.com'), coach = await signup('Coach Aarav', 'aarav@example.com'), other = await signup('Other Coach', 'other@example.com');
  db.prepare("UPDATE users SET role='trainer' WHERE id IN (?,?)").run(coach.id, other.id);
  db.prepare("UPDATE coaches SET user_id=? WHERE id='a'").run(coach.id); db.prepare("UPDATE coaches SET user_id=? WHERE id='b'").run(other.id);

  assert.equal((await new Client().req('GET', '/api/chat/conversations')).status, 401);
  assert.deepEqual((await asha.req('GET', '/api/chat/conversations')).body.rows, []);          // nothing booked, nothing to chat about
  book(asha.id, 'a', 'pending', future());                                                      // unpaid sessions do not open a chat
  assert.deepEqual((await asha.req('GET', '/api/chat/conversations')).body.rows, []);
  book(asha.id, 'a', 'confirmed', future());

  const list = (await asha.req('GET', '/api/chat/conversations')).body.rows; assert.equal(list.length, 1);
  const cid = list[0].id; assert.equal(list[0].as, 'member'); assert.equal(list[0].peer.name, 'Aarav Mehta'); assert.equal(list[0].open, true);
  const tl = (await coach.req('GET', '/api/chat/conversations')).body.rows; assert.equal(tl.length, 1); assert.equal(tl[0].as, 'trainer'); assert.equal(tl[0].peer.name, 'Asha Rao');
  assert.equal(JSON.stringify(tl).includes('asha@example.com'), false);                       // the trainer never receives the client's email

  let r = await asha.req('POST', `/api/chat/conversations/${cid}/messages`, { body: 'Hi coach, I train at home with dumbbells.' }); assert.equal(r.status, 200); assert.equal(r.body.message.mine, true);
  assert.equal((await coach.req('GET', '/api/chat/unread')).body.count, 1);
  r = await coach.req('GET', `/api/chat/conversations/${cid}/messages`); assert.equal(r.body.messages.length, 1); assert.equal(r.body.messages[0].mine, false); assert.equal(r.body.peer.name, 'Asha Rao');
  assert.equal((await coach.req('GET', '/api/chat/unread')).body.count, 0);                    // reading marks it read
  r = await coach.req('POST', `/api/chat/conversations/${cid}/messages`, { body: 'Great. Send me what you have and we will plan week one.' }); assert.equal(r.status, 200);
  r = await asha.req('GET', `/api/chat/conversations/${cid}/messages?after=1`); assert.equal(r.body.messages.length, 1); assert.equal(r.body.messages[0].mine, false);

  // strangers get "not found", never "forbidden": they cannot tell that the conversation exists
  for (const who of [ben, other]) {
    assert.equal((await who.req('GET', `/api/chat/conversations/${cid}/messages`)).status, 404);
    assert.equal((await who.req('POST', `/api/chat/conversations/${cid}/messages`, { body: 'hello' })).status, 404);
  }
});

test('contact details, empty and oversized messages are refused', async () => {
  const cl = await signup('Cara Das', 'cara@example.com'); book(cl.id, 'c', 'completed', future());
  const cid = (await cl.req('GET', '/api/chat/conversations')).body.rows[0].id, send = (body) => cl.req('POST', `/api/chat/conversations/${cid}/messages`, { body });
  assert.equal((await send('call me 98765 43210')).status, 400);
  assert.match((await send('write to me at cara@example.com')).body.error, /phone numbers and email/);
  assert.equal((await send('   ')).status, 400);
  assert.equal((await send('x'.repeat(2001))).status, 400);
  assert.equal((await send('Knee feels better, 3 sets of 12 today.')).status, 200);
});

test('chat closes after the window, history stays readable, and a new session reopens it', async () => {
  const dev = await signup('Dev Shah', 'dev@example.com'), old = new Date(Date.now() - 40 * 864e5).toISOString();
  book(dev.id, 'd', 'completed', old);
  let row = (await dev.req('GET', '/api/chat/conversations')).body.rows[0]; assert.equal(row.open, false);
  assert.equal((await dev.req('POST', `/api/chat/conversations/${row.id}/messages`, { body: 'Hello?' })).status, 403);
  book(dev.id, 'd', 'confirmed', future());
  row = (await dev.req('GET', '/api/chat/conversations')).body.rows[0]; assert.equal(row.open, true);
  assert.equal((await dev.req('POST', `/api/chat/conversations/${row.id}/messages`, { body: 'Hello again.' })).status, 200);
});

test('coach photo and bio are public, pages are served', async () => {
  const cs = await (await fetch(base + '/api/coaches')).json(); assert.ok(cs[0].b.length > 40); assert.equal(cs[0].img, '/img/coaches/a.svg');
  for (const p of ['/templates', '/coaching', '/pricing', '/dashboard', '/messages']) { const r = await fetch(base + p); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /html/); }
});

// ---- live delivery, edit and delete ----
async function openStream(client) {
  const ac = new AbortController(), events = [], res = await fetch(base + '/api/chat/stream', { headers: { cookie: client.cookie }, signal: ac.signal });
  assert.equal(res.status, 200); assert.match(res.headers.get('content-type'), /text\/event-stream/);
  (async () => {
    const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '';
    try { for (;;) { const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf('\n\n')) >= 0) { const block = buf.slice(0, i); buf = buf.slice(i + 2); const ev = /^event: (.+)$/m.exec(block), data = /^data: (.+)$/m.exec(block); if (ev && data) events.push({ event: ev[1], data: JSON.parse(data[1]) }); } } } catch { /* closed */ }
  })();
  const waitFor = async (event, pred = () => true) => { for (let k = 0; k < 100; k++) { const hit = events.find((e) => e.event === event && pred(e.data)); if (hit) return hit.data; await new Promise((r) => setTimeout(r, 20)); } throw new Error(`no "${event}" event; got ${JSON.stringify(events.map((e) => e.event))}`); };
  return { events, waitFor, close: () => ac.abort() };
}

test('live chat: messages, read receipts, typing, presence, edit and delete', async () => {
  const asha = await signup('Asha Live', 'asha.live@example.com'), coach = await signup('Coach Live', 'coach.live@example.com'), stranger = await signup('Nosy Parker', 'nosy@example.com');
  db.prepare("UPDATE users SET role='trainer' WHERE id=?").run(coach.id); db.prepare("UPDATE coaches SET user_id=? WHERE id='b'").run(coach.id);
  book(asha.id, 'b', 'confirmed', future());
  const cid = (await asha.req('GET', '/api/chat/conversations')).body.rows[0].id, url = (p = '') => `/api/chat/conversations/${cid}${p}`;

  const cs = await openStream(coach); const hello = await cs.waitFor('hello'); assert.equal(hello.online[cid], false);        // the coach connects first: the client is offline
  const as = await openStream(asha); assert.equal((await as.waitFor('hello')).online[cid], true);                            // the client sees the coach is online
  assert.equal((await cs.waitFor('presence')).online, true);                                                                  // and the coach is told the client arrived

  // a message reaches the other person at once, and the sender's own stream too
  let r = await asha.req('POST', url('/messages'), { body: 'Ready for tomorrow?' }); const id = r.body.message.id;
  const got = await cs.waitFor('message', (d) => d.message.id === id); assert.equal(got.message.mine, false); assert.equal(got.message.body, 'Ready for tomorrow?');
  assert.equal((await as.waitFor('message', (d) => d.message.id === id)).message.mine, true);

  // reading it tells the sender
  await coach.req('POST', url('/read')); assert.equal((await as.waitFor('read')).upTo, id);
  assert.equal((await coach.req('GET', '/api/chat/unread')).body.count, 0);

  // typing
  await asha.req('POST', url('/typing'), { on: true }); assert.equal((await cs.waitFor('typing', (d) => d.on === true)).conv, cid);
  assert.equal((await stranger.req('POST', url('/typing'), { on: true })).status, 404);

  // edit: only the sender, only text that passes the same checks
  assert.equal((await coach.req('PUT', `/api/chat/messages/${id}`, { body: 'hijack' })).status, 403);
  assert.equal((await stranger.req('PUT', `/api/chat/messages/${id}`, { body: 'hijack' })).status, 404);
  assert.equal((await asha.req('PUT', `/api/chat/messages/${id}`, { body: '  ' })).status, 400);
  assert.equal((await asha.req('PUT', `/api/chat/messages/${id}`, { body: 'call 98765 43210' })).status, 400);
  r = await asha.req('PUT', `/api/chat/messages/${id}`, { body: 'Ready for tomorrow at 7?' }); assert.equal(r.status, 200); assert.equal(r.body.message.edited, true);
  assert.equal((await cs.waitFor('edit')).body, 'Ready for tomorrow at 7?');
  assert.equal((await coach.req('GET', url('/messages'))).body.messages[0].edited, true);

  // the edit window
  cfg.chatEditMinutes = 1; db.prepare('UPDATE messages SET created_at=? WHERE id=?').run(new Date(Date.now() - 5 * 60000).toISOString(), id);
  r = await asha.req('PUT', `/api/chat/messages/${id}`, { body: 'too late' }); assert.equal(r.status, 403); assert.match(r.body.error, /1 minutes/); cfg.chatEditMinutes = 60;

  // delete: only the sender; it disappears for both, leaving a note
  assert.equal((await coach.req('DELETE', `/api/chat/messages/${id}`)).status, 403);
  assert.equal((await stranger.req('DELETE', `/api/chat/messages/${id}`)).status, 404);
  await coach.req('POST', url('/messages'), { body: 'See you there.' });
  const before = (await asha.req('GET', '/api/chat/unread')).body.count; assert.equal(before, 1);
  const second = (await asha.req('GET', url('/messages'))).body.messages.at(-1).id;
  assert.equal((await coach.req('DELETE', `/api/chat/messages/${second}`)).status, 200);
  assert.equal((await as.waitFor('delete')).id, second);
  const list = (await asha.req('GET', url('/messages'))).body.messages; assert.equal(list.at(-1).deleted, true); assert.equal(list.at(-1).body, '');
  assert.equal((await asha.req('PUT', `/api/chat/messages/${second}`, { body: 'x' })).status, 403);                           // not hers
  assert.equal((await coach.req('PUT', `/api/chat/messages/${second}`, { body: 'x' })).status, 400);                          // already deleted
  assert.equal((await asha.req('GET', '/api/chat/unread')).body.count, 0);                                                    // a deleted message is not "unread"
  assert.equal((await coach.req('DELETE', `/api/chat/messages/${second}`)).status, 200);                                      // deleting twice is harmless
  assert.equal((await asha.req('GET', '/api/chat/conversations')).body.rows[0].last.deleted, true);

  // a closed chat refuses edits but still allows deleting your own words
  db.prepare("UPDATE bookings SET end_at=? WHERE user_id=?").run(new Date(Date.now() - 40 * 864e5).toISOString(), asha.id);
  assert.equal((await asha.req('PUT', `/api/chat/messages/${id}`, { body: 'again' })).status, 403);
  assert.equal((await asha.req('DELETE', `/api/chat/messages/${id}`)).status, 200);

  // going offline is announced
  as.close(); assert.equal((await cs.waitFor('presence', (d) => d.online === false)).conv, cid); cs.close();
});

test('the live stream needs a login', async () => {
  const r = await fetch(base + '/api/chat/stream'); assert.equal(r.status, 401);
});
