import crypto from 'node:crypto';
import { cfg } from './config.js';
import { hmacHex, safeEq, HttpError } from './util.js';

// Google Calendar + Meet, called from the server only.
//  - Scope: calendar.events (create/change/delete events on a calendar the connected account can edit). Nothing else is requested.
//  - The refresh token is encrypted with AES-256-GCM (TOKEN_ENCRYPTION_KEY) in the integrations table. Access tokens live only in memory.
//  - Event ids are chosen by us (stable per booking) and the conference request id is stored before the first call, so retries and duplicate
//    requests converge on one event and one Meet link instead of creating copies.
export const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const key = () => { const k = Buffer.from(cfg.tokenKey || '', 'base64'); if (k.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes, base64 encoded.'); return k; };
export function seal(text) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv), ct = Buffer.concat([c.update(text, 'utf8'), c.final()]); return 'v1.' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url'); }
export function unseal(v) { const b = Buffer.from(String(v).replace(/^v1\./, ''), 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); }

const form = (o) => new URLSearchParams(o).toString();
export const newEventId = () => 'rv' + crypto.randomUUID().replace(/-/g, ''); // Calendar ids allow a-v and 0-9
export const newRequestId = () => 'rwmeet-' + crypto.randomUUID();

export function makeGoogle(db) {
  const G = cfg.google; let cache = null; // { token, exp }
  const row = () => db.prepare("SELECT * FROM integrations WHERE provider='google'").get();
  const ready = () => cfg.googleReady;
  const redirectUri = () => G.redirect || (cfg.origin ? cfg.origin.replace(/\/$/, '') + '/api/google/callback' : '');
  const fail = (e) => db.prepare("UPDATE integrations SET status='reconnect_needed',last_error=? WHERE provider='google'").run(String(e).slice(0, 200));

  function status() {
    const r = row();
    return { configured: ready(), connected: !!r && r.status === 'connected', needsReconnect: !!r && r.status === 'reconnect_needed', account: r ? r.account_label : null, calendarId: r ? r.calendar_id : G.calendarId,
      connectedAt: r ? r.connected_at : null, lastError: r ? r.last_error : null, redirectUri: redirectUri(), scope: SCOPE };
  }
  const connected = () => ready() && !!row() && row().status === 'connected';
  const state = (adminId) => { const p = Buffer.from(JSON.stringify({ u: adminId, e: Date.now() + 10 * 60000, n: crypto.randomBytes(8).toString('hex') })).toString('base64url'); return p + '.' + hmacHex(cfg.secret, 'gstate' + p); };
  function readState(s) { const [p, sg] = String(s || '').split('.'); if (!p || !sg || !safeEq(sg, hmacHex(cfg.secret, 'gstate' + p))) return null; try { const o = JSON.parse(Buffer.from(p, 'base64url')); return o.e > Date.now() ? o : null; } catch { return null; } }
  function authUrl(adminId) {
    if (!ready()) throw new HttpError(400, 'Google is not configured: set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and TOKEN_ENCRYPTION_KEY.');
    if (!redirectUri()) throw new HttpError(400, 'Set APP_ORIGIN or GOOGLE_REDIRECT_URI so Google knows where to send you back.');
    return `${G.authBase}/o/oauth2/v2/auth?` + form({ client_id: G.clientId, redirect_uri: redirectUri(), response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state: state(adminId) });
  }

  async function tokenCall(body) {
    let r; try { r = await fetch(G.oauthBase + '/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_id: G.clientId, client_secret: G.clientSecret, ...body }), signal: AbortSignal.timeout(15000) }); }
    catch (e) { const x = new Error('Could not reach Google: ' + e.message); x.retry = true; throw x; }
    const j = await r.json().catch(() => ({})); if (!r.ok) { const x = new Error(j.error_description || j.error || 'Google refused the request.'); x.code = j.error; x.retry = r.status >= 500 || r.status === 429; throw x; }
    return j;
  }
  async function accessToken(force = false) {
    if (!force && cache && cache.exp > Date.now() + 60000) return cache.token;
    const r = row(); if (!r || r.status !== 'connected') { const x = new Error('Google Calendar is not connected.'); x.retry = false; x.notConnected = true; throw x; }
    try { const j = await tokenCall({ grant_type: 'refresh_token', refresh_token: unseal(r.enc_refresh_token) }); cache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }; return cache.token; }
    catch (e) { if (e.code === 'invalid_grant') { cache = null; fail('Google access was revoked or expired. Connect again.'); e.retry = false; e.notConnected = true; } throw e; }
  }
  // A Calendar API call. 401 refreshes the token once; 429 and 5xx are marked retryable.
  async function cal(method, path, body, retried = false) {
    const tk = await accessToken(retried); let r;
    try { r = await fetch(G.apiBase + path, { method, headers: { authorization: 'Bearer ' + tk, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) }); }
    catch (e) { const x = new Error('Could not reach Google Calendar: ' + e.message); x.retry = true; throw x; }
    if (r.status === 401 && !retried) return cal(method, path, body, true);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const reason = j.error?.errors?.[0]?.reason || ''; const x = new Error(j.error?.message || 'Google Calendar error ' + r.status); x.status = r.status; x.retry = r.status === 429 || r.status >= 500 || /rateLimit/i.test(reason); throw x; }
    return j;
  }
  const calId = () => (row() && row().calendar_id) || G.calendarId;
  const evPath = (id = '') => `/calendar/v3/calendars/${encodeURIComponent(calId())}/events${id ? '/' + encodeURIComponent(id) : ''}`;

  // Finishes the OAuth flow. The authorisation code is exchanged server-side; the member never sees any token.
  async function connect(code, adminId) {
    if (!ready()) throw new HttpError(400, 'Google is not configured.');
    let j; try { j = await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirectUri() }); } catch (e) { throw new HttpError(400, 'Google did not accept the sign-in: ' + e.message); }
    if (!j.refresh_token) throw new HttpError(400, 'Google did not return a refresh token. Remove Repwise from your Google account\u2019s third-party access list and connect again.');
    if (!String(j.scope || '').split(' ').includes(SCOPE)) throw new HttpError(400, 'The calendar permission was not granted. Connect again and tick the calendar box.');
    const cid = (row() && row().calendar_id) || G.calendarId;
    db.prepare(`INSERT INTO integrations(provider,status,enc_refresh_token,scope,calendar_id,connected_by,connected_at,last_error) VALUES('google','connected',?,?,?,?,?,NULL)
      ON CONFLICT(provider) DO UPDATE SET status='connected',enc_refresh_token=excluded.enc_refresh_token,scope=excluded.scope,connected_by=excluded.connected_by,connected_at=excluded.connected_at,last_error=NULL`)
      .run(seal(j.refresh_token), j.scope, cid, adminId, new Date().toISOString());
    cache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
    try { const p = await cal('GET', evPath() + '?maxResults=1'); db.prepare("UPDATE integrations SET account_label=? WHERE provider='google'").run(String(p.summary || cid).slice(0, 120)); }
    catch (e) { db.prepare("UPDATE integrations SET last_error=? WHERE provider='google'").run('Connected, but the calendar could not be read: ' + e.message.slice(0, 150)); }
    return status();
  }
  async function disconnect() {
    const r = row(); if (!r) return; try { await fetch(G.oauthBase + '/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ token: unseal(r.enc_refresh_token) }), signal: AbortSignal.timeout(10000) }); } catch { /* revoking is best effort */ }
    db.prepare("DELETE FROM integrations WHERE provider='google'").run(); cache = null;
  }
  async function setCalendar(id) {
    if (!row()) throw new HttpError(400, 'Connect Google first.'); const old = row().calendar_id;
    db.prepare("UPDATE integrations SET calendar_id=? WHERE provider='google'").run(id);
    try { const p = await cal('GET', evPath() + '?maxResults=1'); db.prepare("UPDATE integrations SET account_label=?,last_error=NULL WHERE provider='google'").run(String(p.summary || id).slice(0, 120)); }
    catch (e) { db.prepare("UPDATE integrations SET calendar_id=? WHERE provider='google'").run(old); throw new HttpError(400, 'That calendar cannot be used: ' + e.message); }
  }

  const meetUrl = (ev) => ev.hangoutLink || (ev.conferenceData?.entryPoints || []).find((e) => e.entryPointType === 'video')?.uri || null;
  const confState = (ev) => ev.conferenceData?.createRequest?.status?.statusCode || (meetUrl(ev) ? 'success' : null);
  const settle = (ev) => { const st = confState(ev), url = meetUrl(ev); return st === 'success' && url ? { state: 'created', url } : st === 'failure' ? { state: 'failed', retry: true, rotate: true, error: 'Google could not create the Meet room.' } : { state: 'pending' }; };

  // Creates the event with a Meet request, or converges on the one that already exists. Safe to call repeatedly for the same booking.
  async function ensureMeet(bk, people) {
    const body = {
      id: bk.eventId, summary: `Coaching: ${people.member.name} with ${people.coach.name}`, description: `Repwise 1-to-1 coaching session (${bk.duration} min). Focus: ${bk.focus}. Booking ${bk.ref}.`,
      start: { dateTime: bk.start }, end: { dateTime: bk.end }, guestsCanModify: false, guestsCanInviteOthers: false,
      attendees: [people.member.email, people.coach.email].filter(Boolean).map((email) => ({ email })),
      conferenceData: { createRequest: { requestId: bk.requestId, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    };
    let ev;
    try { ev = await cal('POST', evPath() + '?conferenceDataVersion=1&sendUpdates=none', body); }
    catch (e) {
      if (e.status !== 409) throw e; // 409: this event id already exists, so an earlier attempt succeeded. Read it instead of creating another.
      ev = await cal('GET', evPath(bk.eventId));
      if (ev.status === 'cancelled') ev = await cal('PUT', evPath(bk.eventId) + '?conferenceDataVersion=1&sendUpdates=none', { ...body, status: 'confirmed' });
      else if (!meetUrl(ev) && confState(ev) !== 'pending') ev = await cal('PATCH', evPath(bk.eventId) + '?conferenceDataVersion=1&sendUpdates=none', { conferenceData: body.conferenceData });
    }
    return settle(ev);
  }
  async function pollMeet(eventId) { return settle(await cal('GET', evPath(eventId))); }
  const move = (eventId, start, end) => cal('PATCH', evPath(eventId) + '?sendUpdates=none', { start: { dateTime: start }, end: { dateTime: end } });
  async function remove(eventId) { try { await cal('DELETE', evPath(eventId) + '?sendUpdates=none'); } catch (e) { if (e.status !== 404 && e.status !== 410) throw e; } }
  return { ready, connected, status, authUrl, readState, connect, disconnect, setCalendar, ensureMeet, pollMeet, move, remove, redirectUri };
}
