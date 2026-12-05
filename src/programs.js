// Training programs: multi-week programs sold from the Coaching page. A member pays once and is enrolled; the programs then show on the dashboard.
// Prices are decided here (the browser never sends an amount). The member's plan discount applies, exactly as it does for coaching sessions.
import { HttpError } from './util.js';

const rupees = (paise) => Math.round(paise / 100);
export const programPaise = (priceInr, discountPct) => Math.max(100, Math.round(priceInr * 100 * (1 - (discountPct || 0) / 100)));
export const nextMonday = (now = new Date()) => { // IST calendar day of the next Monday after today
  const ist = new Date(now.getTime() + 5.5 * 36e5), add = ((8 - ist.getUTCDay()) % 7) || 7; ist.setUTCDate(ist.getUTCDate() + add); return ist.toISOString().slice(0, 10);
};

export function programOut(p, { enrolled = false, discount = 0, withBody = false } = {}) {
  const member = rupees(programPaise(p.price_inr, discount));
  const o = { id: p.id, slug: p.slug, title: p.title, level: p.level, goal: p.goal, weeks: p.weeks, sessionsPerWeek: p.sessions_per_week, priceInr: p.price_inr, youPayInr: p.price_inr ? member : 0,
    discountPct: p.price_inr ? discount : 0, summary: p.summary, accent: p.accent, image: p.image || `/img/programs/${p.slug}.svg`, coach: p.coach_id ? { id: p.coach_id, name: p.coach_name || '' } : null, enrolled };
  if (withBody) o.body = p.body;
  return o;
}

export function programsRoutes({ R, q, all, discountFor, proDiscount, optionalUser }) {
  const SEL = 'SELECT p.*, c.name coach_name FROM programs p LEFT JOIN coaches c ON c.id=p.coach_id';
  const enrolledSet = (uid) => new Set(uid ? all('SELECT program_id FROM program_enrollments WHERE user_id=? AND status<>?', uid, 'cancelled').map((r) => r.program_id) : []);
  R('GET', '/api/programs', (c) => {
    const uid = optionalUser(c), mine = enrolledSet(uid), d = uid ? discountFor(uid) : 0;
    return { programs: all(`${SEL} WHERE p.active=1 ORDER BY p.sort, p.id`).map((p) => ({ ...programOut(p, { enrolled: mine.has(p.id), discount: d }), memberPriceInr: rupees(programPaise(p.price_inr, proDiscount())) })), proDiscount: proDiscount() };
  });
  R('GET', '/api/programs/:slug', (c) => {
    const p = q(`${SEL} WHERE p.slug=? AND p.active=1`, String(c.params.slug || '').slice(0, 80)); if (!p) throw new HttpError(404, 'We could not find that program.');
    const uid = optionalUser(c);
    return { program: { ...programOut(p, { enrolled: enrolledSet(uid).has(p.id), discount: uid ? discountFor(uid) : 0, withBody: true }), memberPriceInr: rupees(programPaise(p.price_inr, proDiscount())) } };
  });
}

// Starter programs so the page is never empty. Administrators can change them in the database; prices are plain rupees.
export function seedPrograms(db) {
  if (db.prepare('SELECT COUNT(*) n FROM programs').get().n) return 0;
  const coaches = new Set(db.prepare('SELECT id FROM coaches').all().map((r) => r.id)), co = (id) => (coaches.has(id) ? id : null);
  const P = [
    ['strength-foundations', 'Strength Foundations', 'Beginner', 'Strength', 8, 3, 2999, 'amber', 'a', 'Learn the squat, hinge, press and row and add weight to the bar every week with a coach checking your form.',
      'A progressive 8-week barbell and dumbbell program for people new to lifting.\n\n- 3 full-body sessions a week, 45 to 60 minutes each\n- Weekly form check: send a short clip, get written feedback from your coach\n- A simple load progression so you always know what to lift next\n- Warm-up and recovery guidance, plus a printable plan on your dashboard\n\nYou need access to a gym or a set of dumbbells and a bench.'],
    ['fat-loss-kickstart', '12-Week Fat Loss Kickstart', 'Beginner', 'Fat loss', 12, 4, 3499, 'rose', 'b', 'Strength, steps and simple eating habits that build a fat-loss routine you can keep.',
      'Twelve weeks that combine resistance training, walking targets and a calm approach to food.\n\n- 4 sessions a week: 3 strength, 1 interval day\n- Daily step goal that rises gently each month\n- Habit check-ins every Sunday\n- Use the Repwise calculators and food log to set your own targets\n\nThis is general fitness coaching, not medical or dietitian advice.'],
    ['muscle-gain-block', 'Muscle Gain Block', 'Intermediate', 'Muscle gain', 10, 4, 3999, 'violet', 'a', 'A 10-week upper/lower hypertrophy block with deloads built in.',
      'For people who already train and want a structured block to add size.\n\n- 4-day upper/lower split with weekly volume targets\n- A planned deload in week 5 and week 10\n- Two coach reviews of your logged lifts\n- Eating-for-growth guide that matches the Repwise calculator\n\nExpect to be comfortable with the main barbell lifts.'],
    ['mobility-back-care', 'Mobility & Back Care', 'All levels', 'Mobility', 6, 4, 1999, 'teal', 'c', 'Short daily sessions for stiff hips, shoulders and lower back, with form fixes.',
      'Six weeks of gentle, structured mobility for people who sit a lot or are coming back from a break.\n\n- 4 sessions a week of 20 to 30 minutes\n- Hips, thoracic spine, shoulders and core control\n- Clear stop rules: what to skip if something hurts\n- A 5-minute daily routine you keep afterwards\n\nIf you have an injury or pain, speak to your doctor before you start.'],
    ['home-no-equipment', 'Home Workouts, No Equipment', 'Beginner', 'Home fitness', 6, 4, 1799, 'green', 'b', 'Everything you need is your bodyweight and a bit of floor space.',
      'Six weeks of bodyweight training you can do in a living room.\n\n- 4 sessions a week of about 30 minutes\n- Progressions for push-ups, squats, lunges and planks\n- Low-impact options for small spaces and shared walls\n- A weekly challenge to keep it fun\n\nNo equipment needed.'],
    ['desk-worker-yoga-reset', 'Desk-Worker Yoga Reset', 'All levels', 'Yoga', 4, 5, 1499, 'sky', 'd', 'Four weeks of short yoga flows for posture, neck, back and stress.',
      'A calm four-week reset for long working days.\n\n- 5 short flows a week, 15 to 25 minutes\n- Neck, shoulders, hips and spine\n- Breathing practice for stress and sleep\n- Desk stretches you can do between meetings\n\nBeginners are welcome.'],
  ];
  const ins = db.prepare('INSERT OR IGNORE INTO programs(slug,title,level,goal,weeks,sessions_per_week,price_inr,accent,coach_id,summary,body,sort) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
  let n = 0; P.forEach((p, i) => { n += Number(ins.run(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], co(p[8]), p[9], p[10], i).changes); });
  return n;
}
