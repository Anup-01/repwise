import { fmtIn } from './time.js';
import { cfg } from './config.js';

// Plain-text emails. Times are shown in the recipient's own time zone (their saved zone, or the coach's zone if they have not set one).
const inr = (p) => '\u20b9' + (p / 100).toLocaleString('en-IN');
const sign = `\n\n\u2014 ${cfg.businessName}${cfg.supportEmail ? `\nQuestions? ${cfg.supportEmail}` : ''}`;
const base = () => (cfg.origin || '').replace(/\/$/, '');

// Everything the templates need about one booking.
export function bookingCtx(db, id) {
  const b = db.prepare('SELECT * FROM bookings WHERE id=?').get(id); if (!b) return null;
  const member = db.prepare('SELECT id,name,email,tz,notify_rem_24h r24,notify_rem_1h r1 FROM users WHERE id=?').get(b.user_id);
  const coach = db.prepare('SELECT c.id,c.name,c.tz,u.id uid,u.email,u.tz utz,u.notify_rem_24h r24,u.notify_rem_1h r1 FROM coaches c LEFT JOIN users u ON u.id=c.user_id WHERE c.id=?').get(b.coach_id);
  return { b, member, coach };
}
const when = (b, tz, fallback) => fmtIn(b.start_at, tz || fallback);

export function messages(kind, { b, member, coach }, extra = {}) {
  const dur = `${b.duration_min} minutes`, out = [];
  const mTz = member.tz || b.member_tz, mTime = when(b, mTz, coach.tz), tTime = when(b, coach.utz, coach.tz);
  const link = b.meeting_url ? `\nJoin: ${b.meeting_url}` : '';
  const m = (subject, body) => out.push({ to: member.email, userId: member.id, who: 'member', subject, body: `Hi ${member.name},\n\n${body}${sign}` });
  const t = (subject, body) => coach.email && out.push({ to: coach.email, userId: coach.uid, who: 'trainer', subject, body: `Hi ${coach.name},\n\n${body}${sign}` });
  switch (kind) {
    case 'confirmed':
      m('Your coaching session is confirmed', `Your ${dur} session with ${coach.name} is confirmed.\n\nWhen: ${mTime}\nFocus: ${b.g}\nReference: ${b.ref}\n\nYour video link will be emailed to you as soon as it is ready. You can see it on your dashboard too.\n\nYou can reschedule or cancel from your dashboard. Cancelling at least ${cfg.cancelWindowH} hours before the start is refunded in full.`);
      t('New coaching session booked', `${member.name} booked a ${dur} session with you.\n\nWhen: ${tTime}\nFocus: ${b.g}\nReference: ${b.ref}\n\nThe video link will be sent to you once it is ready.`); break;
    case 'meeting':
      m('Your session video link is ready', `Here is the video link for your session with ${coach.name}.\n\nWhen: ${mTime}${link}`);
      t('Session video link is ready', `Here is the video link for your session with ${member.name}.\n\nWhen: ${tTime}${link}`); break;
    case 'cancelled': {
      const r = extra.refund ? `A full refund of ${inr(extra.refund)} has been started. It usually reaches your original payment method in 5 to 7 working days.` : extra.noRefund ? `This cancellation was inside the ${cfg.cancelWindowH}-hour window, so it is not eligible for an automatic refund.` : 'No payment was taken for this session.';
      m('Your coaching session was cancelled', `The session on ${mTime} with ${coach.name} was cancelled${extra.by === 'member' ? ' at your request' : ` by ${extra.by === 'staff' ? 'our team' : 'us'}`}.${extra.reason && extra.by !== 'member' ? `\nReason: ${extra.reason}` : ''}\n\n${r}`);
      t('A coaching session was cancelled', `The session with ${member.name} on ${tTime} was cancelled.${extra.reason ? `\nReason: ${extra.reason}` : ''}`); break;
    }
    case 'rescheduled':
      m('Your coaching session was rescheduled', `Your session with ${coach.name} has moved.\n\nNew time: ${mTime}\nPrevious time: ${fmtIn(extra.oldStart, mTz || coach.tz)}\n\nYour video link stays the same.${link}`);
      t('A coaching session was rescheduled', `The session with ${member.name} has moved.\n\nNew time: ${tTime}\nPrevious time: ${fmtIn(extra.oldStart, coach.utz || coach.tz)}`); break;
    case 'rem24': case 'rem1': {
      const lead = kind === 'rem24' ? 'tomorrow' : 'in about an hour';
      m(`Reminder: coaching session ${lead}`, `Your session with ${coach.name} starts ${lead}.\n\nWhen: ${mTime}${link || '\nYour video link is on your dashboard.'}`);
      t(`Reminder: session ${lead}`, `Your session with ${member.name} starts ${lead}.\n\nWhen: ${tTime}${link}`); break;
    }
    default: throw new Error('Unknown message ' + kind);
  }
  return out;
}

export function receiptMail(user, pay, desc) {
  return { subject: `Payment receipt ${pay.ref}`, body: `Hi ${user.name},\n\nThank you. We received your payment.\n\nReceipt: ${pay.ref}\nFor: ${desc}\nAmount: ${inr(pay.amount)}\n\nYou can view and print this receipt after logging in: ${base()}/api/receipts/${pay.ref}${sign}` };
}
export function pastDueMail(user, plan) {
  return { subject: 'We could not renew your membership', body: `Hi ${user.name},\n\nThe latest payment for your ${plan} membership did not go through. Your access continues until the period you have already paid for ends.\n\nPlease update your payment method with your bank or UPI app, or renew from your dashboard so you do not lose access.${sign}` };
}
export function cancelledSubMail(user, plan, endsOn) {
  return { subject: 'Your membership will not renew', body: `Hi ${user.name},\n\nYour ${plan} membership has been cancelled and will not renew. You keep full access until ${endsOn}.\n\nNo refund is issued for the time remaining. You can start a new plan whenever you like.${sign}` };
}
