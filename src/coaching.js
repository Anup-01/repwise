import { cfg } from './config.js';
import { HttpError, bad, rid } from './util.js';
import { localToUtc, localParts, addMin, validTz, fmtIn } from './time.js';
import { refundPayment } from './payments.js';
import { messages, bookingCtx } from './notify.js';
import { newEventId, newRequestId } from './google.js';

// Coaching: availability, safe slot reservation, confirmation, cancellation and refunds, rescheduling and the Google Meet sync.
export const TIMES = ['7:00 AM', '9:00 AM', '12:00 PM', '5:00 PM', '7:00 PM'];
const ACTIVE = "status IN ('pending','confirmed','completed','no_show')";
const MAX_MEET_TRIES = 8;

export function makeCoaching({ db, outbox, google, plans, activeSub }) {
  const q = (sql, ...a) => db.prepare(sql).get(...a), all = (sql, ...a) => db.prepare(sql).all(...a), run = (sql, ...a) => db.prepare(sql).run(...a);
  const nowIso = () => new Date().toISOString();
  const ms = (iso) => Date.parse(iso);
  const baseMs = (b) => ms(b.booked_at || (b.created_at || '').replace(' ', 'T') + 'Z');

  const services = () => all('SELECT id,name,duration_min,price_pct FROM services WHERE active=1 ORDER BY sort,id');
  const service = (id) => { const s = q('SELECT * FROM services WHERE id=? AND active=1', String(id || 'session-45')); if (!s) throw bad('Choose a valid service.'); return s; };
  const coachRow = (id) => { const c = q('SELECT * FROM coaches WHERE id=? AND active=1', String(id)); if (!c) throw bad('Unknown coach.'); return c; };

  // A held slot that was never paid for is released. This runs before every availability or reservation check.
  function sweepHolds(now = nowIso()) {
    run("UPDATE bookings SET status='cancelled',cancelled_at=?,cancel_reason='Payment was not completed in time',hold_expires_at=NULL WHERE status='pending' AND hold_expires_at IS NOT NULL AND hold_expires_at<=?", now, now);
  }
  // Does [start,end) overlap another booking of this coach or this member (with the configured buffer)? Held slots count until their hold runs out.
  function clash(col, id, start, end, skipId = 0) {
    const bufMs = cfg.bufferMin * 60000, a = new Date(ms(start) - bufMs).toISOString(), b = new Date(ms(end) + bufMs).toISOString();
    return q(`SELECT id FROM bookings WHERE ${col}=? AND ${ACTIVE} AND id<>? AND start_at<? AND end_at>? AND NOT (status='pending' AND hold_expires_at IS NOT NULL AND hold_expires_at<=?)`, id, skipId, b, a, nowIso());
  }
  // The coach's weekly grid: rows in coach_availability are (weekday, slot label) in the coach's own zone; no rows means every standard slot.
  const gridFor = (coachId) => { const rows = all('SELECT weekday,slot FROM coach_availability WHERE coach_id=?', coachId); return (wd, label) => (rows.length ? rows.some((r) => r.weekday === wd && r.slot === label) : TIMES.includes(label)); };

  function slots({ coachId, serviceId, from, days = 7, now = new Date() }) {
    sweepHolds(); const c = coachRow(coachId), sv = service(serviceId), ok = gridFor(c.id), out = [], t0 = now.getTime() + cfg.minNoticeH * 3600e3, t1 = now.getTime() + cfg.horizonDays * 864e5;
    for (let i = 0; i < Math.min(days, 14); i++) {
      const d = new Date(from + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + i); const date = d.toISOString().slice(0, 10), wd = d.getUTCDay();
      for (const label of TIMES) {
        if (!ok(wd, label)) continue; const start = localToUtc(date, label, c.tz), end = addMin(start, sv.duration_min);
        if (ms(start) < t0 || ms(start) > t1 || clash('coach_id', c.id, start, end)) continue; out.push({ start, end });
      }
    }
    return { tz: c.tz, durationMin: sv.duration_min, slots: out.sort((a, b) => a.start.localeCompare(b.start)) };
  }
  // Throws unless this exact slot can be booked by this member right now.
  function validate({ coach, start, durationMin, userId, skipId = 0, staff = false }) {
    if (typeof start !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(start) || Number.isNaN(ms(start))) throw bad('Choose a time slot.');
    start = new Date(ms(start)).toISOString(); const p = localParts(start, coach.tz);
    if (!TIMES.includes(p.label) || !gridFor(coach.id)(p.weekday, p.label)) throw bad('This coach is not available at that time. Pick another day or time.');
    if (!staff && ms(start) < Date.now() + cfg.minNoticeH * 3600e3) throw bad(`Sessions must be booked at least ${cfg.minNoticeH} hour${cfg.minNoticeH === 1 ? '' : 's'} ahead.`);
    if (ms(start) > Date.now() + cfg.horizonDays * 864e5) throw bad(`You can book up to ${cfg.horizonDays} days ahead.`);
    const end = addMin(start, durationMin);
    if (clash('coach_id', coach.id, start, end, skipId)) throw new HttpError(409, 'That slot is already booked. Pick another time.');
    if (userId && clash('user_id', userId, start, end, skipId)) throw new HttpError(409, 'You already have a session at that time.');
    return { start, end, d: p.date, t: p.label };
  }
  // Legacy callers pass a coach-local date and label.
  const instant = (coach, date, time) => { const s = localToUtc(String(date), String(time), coach.tz); if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw bad('Choose a valid date and time.'); return s; };

  // Price in paise: coach price x service percentage, less the member's plan discount.
  function price(userId, coach, sv) {
    const sub = userId && activeSub(userId), pct = sub && plans()[sub.plan] ? plans()[sub.plan].discount : 0;
    return Math.round(coach.price * sv.price_pct / 100 * (100 - pct) / 100) * 100; // whole rupees, as before
  }

  // Holds the slot while the member pays. Atomic: the check and the insert happen in one write transaction.
  function reserve({ userId, coachId, serviceId, start, date, time, focus, tz, holdMinutes = cfg.holdMin }) {
    const c = coachRow(coachId), sv = service(serviceId); const st = start || instant(c, date, time);
    db.exec('BEGIN IMMEDIATE');
    try {
      sweepHolds(); const v = validate({ coach: c, start: st, durationMin: sv.duration_min, userId });
      const id = Number(run(`INSERT INTO bookings(user_id,coach_id,d,t,g,paid,ref,status,service_id,start_at,end_at,duration_min,member_tz,hold_expires_at,amount_paise)
        VALUES(?,?,?,?,?,'',?,'pending',?,?,?,?,?,?,?)`, userId, c.id, v.d, v.t, focus, 'HOLD' + rid(3), sv.id, v.start, v.end, sv.duration_min, validTz(tz) ? tz : null, new Date(Date.now() + holdMinutes * 60000).toISOString(), price(userId, c, sv)).lastInsertRowid);
      db.exec('COMMIT'); return { id, amount: price(userId, c, sv), service: sv, coach: c, start: v.start };
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  const release = (id) => run("UPDATE bookings SET status='cancelled',cancelled_at=?,cancel_reason='Payment could not be started',hold_expires_at=NULL WHERE id=? AND status='pending'", nowIso(), id);

  // Starts the Meet sync (or a generated room when MEETING_PROVIDER=jitsi). Never writes a link that Google has not confirmed.
  function startMeeting(id) {
    if (cfg.meetingProvider === 'jitsi') { const url = `${cfg.meetingBase.replace(/\/$/, '')}/Repwise-${rid(8)}`; run("UPDATE bookings SET meeting_url=?,meeting_status='created' WHERE id=?", url, id); return; }
    if (cfg.meetingProvider === 'manual') return;
    run("UPDATE bookings SET cal_op='create',meeting_next_at=?,meeting_attempts=0,meeting_error=NULL WHERE id=? AND calendar_event_id IS NULL", nowIso(), id);
  }
  // Called inside the payment transaction. Turns the held booking into a confirmed one.
  function confirmPaid(pay, meta) {
    const label = '\u20b9' + (pay.amount / 100).toLocaleString('en-IN'), now = nowIso(); let b = meta.booking ? q('SELECT * FROM bookings WHERE id=?', meta.booking) : null;
    if (b && b.status === 'pending') run("UPDATE bookings SET status='confirmed',hold_expires_at=NULL,paid=?,ref=?,payment_id=?,amount_paise=?,booked_at=? WHERE id=?", label, pay.ref, pay.id, pay.amount, now, b.id);
    else {
      // The hold ran out before the payment arrived (or this is an order from before holds existed). Take the slot again if it is still free.
      const c = coachRow(b ? b.coach_id : meta.coach), sv = service(b ? b.service_id : 'session-45'), st = b ? b.start_at : instant(c, meta.d, meta.t);
      const v = validate({ coach: c, start: st, durationMin: sv.duration_min, userId: pay.user_id, skipId: b ? b.id : 0, staff: true });
      if (b) run("UPDATE bookings SET status='confirmed',cancelled_at=NULL,cancel_reason=NULL,hold_expires_at=NULL,paid=?,ref=?,payment_id=?,amount_paise=?,booked_at=? WHERE id=?", label, pay.ref, pay.id, pay.amount, now, b.id);
      else b = { id: Number(run(`INSERT INTO bookings(user_id,coach_id,d,t,g,paid,ref,status,service_id,start_at,end_at,duration_min,payment_id,amount_paise,booked_at) VALUES(?,?,?,?,?,?,?,'confirmed',?,?,?,?,?,?,?)`,
        pay.user_id, c.id, v.d, v.t, meta.g, label, pay.ref, sv.id, v.start, v.end, sv.duration_min, pay.id, pay.amount, now).lastInsertRowid) };
    }
    return b.id;
  }
  // After the payment transaction: emails and the meeting sync. Idempotent through the outbox keys.
  function afterConfirmed(id) { startMeeting(id); mailBooking('confirmed', id, `confirmed:${id}`); }
  function mailBooking(kind, id, key, extra = {}, only = null) {
    const ctx = bookingCtx(db, id); if (!ctx) return;
    for (const m of messages(kind, ctx, extra)) if (!only || only === m.who) outbox.queue({ key: `${key}:${m.who}`, userId: m.userId, to: m.to, kind, subject: m.subject, body: m.body });
  }

  async function cancel(id, { by, reason = '' }) {
    sweepHolds(); const b = q('SELECT * FROM bookings WHERE id=?', id); if (!b || !['pending', 'confirmed'].includes(b.status)) throw bad('This session can no longer be cancelled.');
    const hoursLeft = (ms(b.start_at) - Date.now()) / 3600e3, pay = b.payment_id ? q("SELECT * FROM payments WHERE id=? AND status='paid'", b.payment_id) : null;
    if (by === 'member' && hoursLeft < 0) throw bad('This session has already started.');
    const eligible = !!pay && (by !== 'member' || hoursLeft >= cfg.cancelWindowH), now = nowIso();
    db.exec('BEGIN');
    try { // the status change is claimed first, so a double click cannot cancel (or refund) twice
      const r = run("UPDATE bookings SET status='cancelled',cancelled_at=?,cancel_reason=?,hold_expires_at=NULL,cal_op=?,meeting_next_at=?,meeting_attempts=0 WHERE id=? AND status IN ('pending','confirmed')",
        now, by === 'member' ? 'Cancelled by member' : (reason || 'Cancelled'), b.calendar_event_id ? 'delete' : null, now, id);
      if (!Number(r.changes)) throw bad('This session can no longer be cancelled.'); db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    let refund = null, status = null;
    if (eligible) {
      const left = pay.amount - q("SELECT COALESCE(SUM(amount),0) s FROM refunds WHERE payment_id=? AND status<>'failed'", pay.id).s;
      if (left > 0) {
        const why = `Session cancelled ${by === 'member' ? 'by member' : 'by ' + by}`;
        try { const rf = await refundPayment(pay.provider_payment_id, left, why); run('INSERT INTO refunds(payment_id,provider_refund_id,amount,reason,status) VALUES(?,?,?,?,?)', pay.id, rf.id, left, why, rf.status); refund = left; status = rf.status; }
        catch (e) { run("INSERT INTO refunds(payment_id,amount,reason,status) VALUES(?,?,?,'failed')", pay.id, left, why + ' (provider error: ' + String(e.message).slice(0, 120) + ')'); status = 'failed'; }
      }
    }
    mailBooking('cancelled', id, `cancelled:${id}`, { by, reason, refund: status && status !== 'failed' ? refund : 0, noRefund: !!pay && !eligible });
    return { refunded: !!refund && status !== 'failed', refundStatus: status, eligible, hoursLeft };
  }

  function reschedule(id, { start, date, time }, { by }) {
    sweepHolds(); const b = q('SELECT * FROM bookings WHERE id=?', id); if (!b || !['pending', 'confirmed'].includes(b.status)) throw bad('This session can no longer be changed.');
    const c = coachRow(b.coach_id), staff = by !== 'member', hoursLeft = (ms(b.start_at) - Date.now()) / 3600e3;
    if (!staff) {
      if (hoursLeft < cfg.rescheduleWindowH) throw new HttpError(409, `Sessions can be rescheduled up to ${cfg.rescheduleWindowH} hours before the start. Please contact your coach.`);
      if (b.rescheduled_count >= cfg.maxReschedules) throw new HttpError(409, `You have used the ${cfg.maxReschedules} reschedules allowed for a session.`);
    }
    if (start !== undefined && (typeof start !== 'string' || Number.isNaN(Date.parse(start)))) throw bad('Choose a time slot.');
    const st = start || instant(c, date, time); if (new Date(st).toISOString() === b.start_at) throw bad('That is already the time of this session.');
    db.exec('BEGIN IMMEDIATE');
    try {
      const v = validate({ coach: c, start: st, durationMin: b.duration_min, userId: b.user_id, skipId: b.id, staff });
      run("UPDATE bookings SET start_at=?,end_at=?,d=?,t=?,rescheduled_count=rescheduled_count+1,booked_at=?,cal_op=CASE WHEN calendar_event_id IS NOT NULL THEN 'update' ELSE cal_op END,meeting_next_at=?,meeting_attempts=0 WHERE id=?", v.start, v.end, v.d, v.t, nowIso(), nowIso(), b.id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    mailBooking('rescheduled', id, `rescheduled:${id}:${new Date(st).toISOString()}`, { oldStart: b.start_at });
  }

  function setManualLink(id, url) {
    run("UPDATE bookings SET meeting_url=?,meeting_status='manual',meeting_error=NULL,cal_op=CASE WHEN cal_op IN ('create','poll') THEN NULL ELSE cal_op END WHERE id=?", url, id);
    mailBooking('meeting', id, `meeting:${id}:${url}`);
  }
  function retryMeeting(id) { run("UPDATE bookings SET meeting_status='pending',cal_op='create',meeting_attempts=0,meeting_error=NULL,meeting_next_at=? WHERE id=? AND status='confirmed' AND meeting_status<>'manual'", nowIso(), id); }
  const requeueMeetings = () => run("UPDATE bookings SET cal_op='create',meeting_next_at=?,meeting_attempts=0 WHERE status='confirmed' AND meeting_status='pending' AND (cal_op IS NULL OR cal_op IN ('create','poll')) AND start_at>?", nowIso(), nowIso()); // after Google is (re)connected, waiting bookings are tried again at once

  // ---- background work ------------------------------------------------------------------
  const backoff = (n) => Math.min(30 * 2 ** n, 3600) * 1000;
  async function processCalendar(now = new Date()) {
    const due = all("SELECT * FROM bookings WHERE cal_op IS NOT NULL AND (meeting_next_at IS NULL OR meeting_next_at<=?) ORDER BY id LIMIT 20", now.toISOString());
    for (const b of due) {
      const defer = (sec, err) => run('UPDATE bookings SET meeting_next_at=?,meeting_error=? WHERE id=?', new Date(now.getTime() + sec * 1000).toISOString(), err, b.id);
      try {
        if (b.cal_op === 'delete' || b.cal_op === 'update') {
          if (!b.calendar_event_id) { run('UPDATE bookings SET cal_op=NULL WHERE id=?', b.id); continue; }
          if (!google.connected()) { defer(600, 'Google Calendar is not connected, so the calendar event has not been updated yet.'); continue; }
          if (b.cal_op === 'delete') await google.remove(b.calendar_event_id); else await google.move(b.calendar_event_id, b.start_at, b.end_at);
          run('UPDATE bookings SET cal_op=NULL,meeting_attempts=0,meeting_error=NULL WHERE id=?', b.id); continue;
        }
        // create or poll
        if (b.status !== 'confirmed') { run('UPDATE bookings SET cal_op=NULL WHERE id=?', b.id); continue; }
        if (!google.connected()) { defer(600, 'Google Calendar is not connected. The link will be created once it is.'); continue; }
        const eventId = b.calendar_event_id || newEventId(), requestId = b.conference_request_id || newRequestId();
        if (!b.calendar_event_id || !b.conference_request_id) run('UPDATE bookings SET calendar_event_id=?,conference_request_id=? WHERE id=?', eventId, requestId, b.id); // saved before the call so a retry reuses them
        const ctx = bookingCtx(db, b.id);
        const res = b.cal_op === 'poll' ? await google.pollMeet(eventId) : await google.ensureMeet({ eventId, requestId, start: b.start_at, end: b.end_at, duration: b.duration_min, focus: b.g, ref: b.ref }, { member: ctx.member, coach: { name: ctx.coach.name, email: ctx.coach.email } });
        if (res.state === 'created') {
          run("UPDATE bookings SET meeting_url=?,meeting_status='created',cal_op=NULL,meeting_attempts=0,meeting_error=NULL WHERE id=?", res.url, b.id);
          mailBooking('meeting', b.id, `meeting:${b.id}:${res.url}`); // the link is only emailed now that Google has confirmed it
        } else if (res.state === 'pending') {
          const n = b.meeting_attempts + 1; if (n > 12) throw Object.assign(new Error('Google is still preparing the Meet room.'), { retry: true });
          run("UPDATE bookings SET cal_op='poll',meeting_attempts=?,meeting_next_at=? WHERE id=?", n, new Date(now.getTime() + 15000).toISOString(), b.id);
        } else throw Object.assign(new Error(res.error || 'Google could not create the Meet room.'), { retry: true, rotate: !!res.rotate });
      } catch (e) {
        if (e.notConnected) { defer(600, e.message); continue; }
        const n = b.meeting_attempts + 1;
        if (e.retry && n < MAX_MEET_TRIES) run("UPDATE bookings SET cal_op=COALESCE(?,cal_op),meeting_attempts=?,meeting_next_at=?,meeting_error=?,conference_request_id=COALESCE(?,conference_request_id) WHERE id=?", b.cal_op === 'poll' ? 'create' : null, n, new Date(now.getTime() + backoff(n)).toISOString(), String(e.message).slice(0, 200), e.rotate ? newRequestId() : null, b.id);
        else run("UPDATE bookings SET meeting_status=CASE WHEN cal_op IN ('create','poll') THEN 'failed' ELSE meeting_status END,cal_op=NULL,meeting_error=?,meeting_attempts=? WHERE id=?", String(e.message).slice(0, 200), n, b.id);
      }
    }
  }
  // 24-hour and 1-hour reminders. A reminder is skipped when the booking was made too late for it, and each one is sent once per start time.
  function processReminders(now = new Date()) {
    const t = now.getTime();
    for (const b of all("SELECT * FROM bookings WHERE status='confirmed' AND start_at>? AND start_at<=?", now.toISOString(), new Date(t + 24 * 3600e3).toISOString())) {
      const lead = ms(b.start_at) - t, ctx = bookingCtx(db, b.id); if (!ctx) continue;
      for (const [kind, hours, flag] of [['rem24', 24, 'r24'], ['rem1', 1, 'r1']]) {
        if (lead > hours * 3600e3 || ms(b.start_at) - baseMs(b) < hours * 3600e3) continue;
        for (const m of messages(kind, ctx)) {
          const who = m.who === 'member' ? ctx.member : ctx.coach; if (who[flag] === 0) continue; // the recipient turned this reminder off
          outbox.queue({ key: `${kind}:${b.id}:${b.start_at}:${m.who}`, userId: m.userId, to: m.to, kind, subject: m.subject, body: m.body });
        }
      }
    }
  }
  // What a person is allowed to see about a booking's meeting: only its owner, and only once the link really exists.
  const linkFor = (b) => (['created', 'manual'].includes(b.meeting_status) && b.meeting_url ? b.meeting_url : null);

  return { services, service, slots, reserve, release, confirmPaid, afterConfirmed, cancel, reschedule, validate, instant, price, setManualLink, retryMeeting, requeueMeetings, startMeeting, processCalendar, processReminders, sweepHolds, linkFor, coachRow, mailBooking, fmtIn };
}
