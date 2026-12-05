// Events: free or paid sessions people can register for (workshops, webinars, challenges, meetups).
// Public pages read published events; anyone can register with a name and email (one registration per email per event).
// Capacity is enforced inside a transaction, so two people cannot take the last spot at once.
import { HttpError, bad } from './util.js';

const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export const KINDS = ['workshop', 'webinar', 'challenge', 'meetup'];
export const ACCENTS = ['amber', 'violet', 'teal', 'sky', 'rose', 'green'];
export const slugOf = (t) => clean(t, 80).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function eventOut(e, count, mine) {
  const left = e.capacity ? Math.max(0, e.capacity - count) : null, past = new Date(e.starts_at).getTime() < Date.now();
  return { id: e.id, slug: e.slug, title: e.title, kind: e.kind, summary: e.summary, body: e.body, startsAt: e.starts_at, durationMin: e.duration_min, mode: e.mode, location: e.location, host: e.host,
    capacity: e.capacity, registered: count, spotsLeft: left, full: left === 0, priceInr: e.price_inr, accent: e.accent, status: e.status, past, registeredByMe: !!mine,
    image: e.image || `/img/events/${e.kind}.svg` };
}

// Name, email, phone and note from a registration request. Signed-in members may leave name and email empty; theirs are used.
export function cleanRegistration(b, user) {
  b = b || {};
  const name = clean(b.name || (user && user.name), 80), email = clean(b.email || (user && user.email), 254).toLowerCase(), phone = clean(b.phone, 20), note = clean(b.note, 300);
  if (name.length < 2) throw bad('Enter your name.'); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad('Enter a valid email address.');
  if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone)) throw bad('Enter a valid phone number or leave it empty.');
  return { name, email, phone, note };
}

export function eventsRoutes({ R, q, all, run, db, limit, access, optUser }) {
  const count = (id) => q('SELECT COUNT(*) n FROM event_registrations WHERE event_id=?', id).n;
  const mineOf = (c, id) => (c.uid ? q('SELECT 1 x FROM event_registrations WHERE event_id=? AND user_id=?', id, c.uid) : null);
  R('GET', '/api/events', (c) => {
    const when = c.url.searchParams.get('when') === 'past' ? 'past' : 'upcoming', kind = clean(c.url.searchParams.get('kind'), 20), now = new Date().toISOString();
    const rows = all(`SELECT * FROM events WHERE status='published' AND starts_at ${when === 'past' ? '<' : '>='} ? ${KINDS.includes(kind) ? 'AND kind=?' : ''} ORDER BY starts_at ${when === 'past' ? 'DESC' : 'ASC'} LIMIT 60`, now, ...(KINDS.includes(kind) ? [kind] : []));
    return { events: rows.map((e) => { const o = eventOut(e, count(e.id), mineOf(c, e.id)); delete o.body; return o; }), when };
  });
  R('GET', '/api/events/:slug', (c) => {
    const e = q("SELECT * FROM events WHERE slug=? AND status IN ('published','cancelled')", clean(c.params.slug, 80)); if (!e) throw new HttpError(404, 'We could not find that event.');
    return { event: eventOut(e, count(e.id), mineOf(c, e.id)) };
  });
  R('POST', '/api/events/:slug/register', (c) => {
    limit(c, 'evt', 12);
    const uid = optUser(c); if (!uid) throw new HttpError(401, 'Log in to register for events.', { code: 'login_required' });
    access.must(uid, 'events'); // events are for members (Admin > Access can open them to everyone)
    const e = q("SELECT * FROM events WHERE slug=? AND status='published'", clean(c.params.slug, 80)); if (!e) throw new HttpError(404, 'We could not find that event.');
    if (new Date(e.starts_at).getTime() < Date.now()) throw bad('This event has already taken place.');
    if (e.price_inr > 0) throw bad('This event is paid. Log in and pay to reserve your spot.');
    const user = q('SELECT id,name,email FROM users WHERE id=?', uid), { name, email, phone, note } = cleanRegistration(c.body, user);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (q('SELECT 1 x FROM event_registrations WHERE event_id=? AND email=?', e.id, email)) throw new HttpError(409, 'You are already registered for this event with that email.');
      if (e.capacity && count(e.id) >= e.capacity) throw new HttpError(409, 'Sorry, this event is full.');
      run('INSERT INTO event_registrations(event_id,user_id,name,email,phone,note) VALUES(?,?,?,?,?,?)', e.id, user ? user.id : null, name, email, phone, note);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    return { ok: true, event: eventOut(e, count(e.id), true), message: `You are registered, ${name.split(' ')[0]}. Keep an eye on ${email} for joining details.` };
  });
  R('POST', '/api/events/:slug/cancel', (c) => {
    if (!c.uid) throw new HttpError(401, 'Please log in to cancel your registration.');
    const e = q('SELECT id FROM events WHERE slug=?', clean(c.params.slug, 80)); if (!e) throw new HttpError(404, 'We could not find that event.');
    const paidReg = q('SELECT 1 x FROM event_registrations WHERE event_id=? AND user_id=? AND payment_id IS NOT NULL', e.id, c.uid);
    if (paidReg) throw bad('This is a paid ticket. Please email us to cancel it and arrange your refund.');
    const r = run('DELETE FROM event_registrations WHERE event_id=? AND user_id=?', e.id, c.uid); if (!r.changes) throw new HttpError(404, 'You are not registered for this event.');
    return { ok: true };
  });
}

// Starter events so the page is never empty. They are Repwise sessions with dates counted from the day the database is first created;
// an administrator can edit, cancel or replace them from the admin area (Content > Events).
export function seedEvents(db, now = new Date()) {
  // INSERT OR IGNORE by slug: existing sites pick up newly added starter events without duplicating the old ones.
  const at = (days, h, m) => { const d = new Date(now.getTime() + days * 864e5); d.setUTCHours(h, m, 0, 0); return d.toISOString(); }; // times are UTC; 12:30 UTC = 18:00 IST
  const E = [
    ['strength-basics-live-workshop', 'Strength Basics: Squat, Hinge, Press', 'workshop', 'A live walk-through of the three lifts every beginner should learn first, with a Q&A at the end.', 9, 12, 30, 75, 'online', 'Live on video', 0, 'amber',
      'Learn how to set up and perform a squat, a hip hinge and an overhead or bench press with safe, simple cues.\n\n- Setup, grip and stance for each lift\n- The three mistakes coaches see most\n- How to pick a starting weight and add load week by week\n\nBring a light bar, dumbbells or just your bodyweight. You can also watch and practise afterwards.'],
    ['mobility-sunday-reset', 'Mobility Sunday: 30-Minute Reset', 'workshop', 'A guided session for tight hips, shoulders and back. No equipment needed.', 14, 3, 30, 30, 'online', 'Live on video', 0, 'teal',
      'A relaxed, follow-along mobility flow to start your week loose.\n\n- Hips, thoracic spine and shoulders\n- Breathing and gentle stretching\n- A 5-minute routine to keep doing at home\n\nWear comfortable clothes and keep some space around you.'],
    ['indian-nutrition-clinic', 'Eat Smart, Train Hard: Indian Nutrition Clinic', 'webinar', 'Practical food choices for Indian training diets: protein, portions and meal timing.', 21, 13, 0, 60, 'online', 'Live on video', 0, 'green',
      'General nutrition education for people who train, built around everyday Indian food.\n\n- Where protein comes from on a vegetarian and a non-vegetarian plate\n- Reading calories and macros in the Repwise food list\n- Simple meal ideas for breakfast, lunch and dinner\n\nThis is general information, not medical or dietitian advice.'],
    ['21-day-consistency-challenge', '21-Day Consistency Challenge: Kick-off', 'challenge', 'Join the kick-off call, set your weekly goal and train along with the community for three weeks.', 28, 12, 0, 45, 'online', 'Live on video', 0, 'violet',
      'The goal is simple: show up. We help you choose a realistic weekly plan, then you log every session on your Repwise dashboard.\n\n- Set a goal you can actually keep\n- Learn how streaks and weekly goals work in Repwise\n- Weekly check-ins by email\n\nAll levels welcome.'],
    ['plan-builder-masterclass', 'Plan Builder Masterclass: Build Your Week', 'workshop', 'Build a plan in the Repwise plan builder together, step by step, and take away a plan you can start on Monday.', 35, 12, 30, 60, 'online', 'Live on video', 0, 'sky',
      'We build a full weekly plan live, choosing a goal, a split and the equipment you have.\n\n- Choose the right split for your days and level\n- Swap exercises without breaking the balance of the week\n- Save the plan and track it from your dashboard\n\nBring your own questions.'],
    ['community-run-and-stretch', 'Community Run & Stretch', 'meetup', 'An easy-paced group run followed by a cool-down stretch. All paces welcome.', 42, 0, 30, 90, 'in_person', 'Venue shared by email after you register', 40, 'rose',
      'Meet other Repwise members for a relaxed run and a stretch.\n\n- Walk, jog or run at your own pace\n- 15-minute guided stretch afterwards\n- Limited to 40 people so everyone gets attention\n\nBring water and wear shoes you can run in.'],
    ['city-strength-meetup', 'City Strength Meetup: Train With a Coach', 'meetup', 'An in-person group training morning with coaches, a shared warm-up and a coached strength circuit.', 49, 3, 30, 120, 'in_person', 'Venue shared by email after you pay', 30, 'amber',
      'Train alongside other members in a small, coached group.\n\n- Guided warm-up and mobility\n- A coached strength circuit for every level\n- Form feedback from a Repwise coach\n- Refreshments and a group cool-down\n\nLimited to 30 people. Wear training shoes and bring a water bottle.'],
    ['30-day-strength-challenge', '30-Day Strength Challenge: Paid Entry', 'challenge', 'A month-long coached challenge with weekly targets, a leaderboard and a finisher badge.', 56, 12, 0, 45, 'online', 'Live on video', 150, 'violet',
      'Thirty days, one clear goal each week, and a coach checking in.\n\n- Kick-off call and weekly live check-ins\n- Weekly targets you log on your dashboard\n- Community leaderboard and finisher badge\n- Your entry fee goes toward coaching and prizes\n\nGeneral fitness challenge, not medical advice.'],
    ['strength-nutrition-masterclass', 'Strength & Nutrition Masterclass (Webinar)', 'webinar', 'A paid live masterclass on training volume, protein and recovery, with a recording and slides afterwards.', 63, 13, 0, 90, 'online', 'Live on video', 0, 'rose',
      'A deeper two-part session for people who want to train and eat with a plan.\n\n- Sets, reps and weekly volume explained\n- Protein, calories and meal timing for your goal\n- Sleep and recovery habits that move results\n- Live Q&A, plus the recording and slides emailed afterwards\n\nGeneral education, not medical or dietitian advice.'],
  ];
  const PRICE = { 'plan-builder-masterclass': 199, 'indian-nutrition-clinic': 149, 'city-strength-meetup': 499, '30-day-strength-challenge': 299, 'strength-nutrition-masterclass': 399 }; // the rest are free
  const ins = db.prepare('INSERT OR IGNORE INTO events(slug,title,kind,summary,body,starts_at,duration_min,mode,location,capacity,price_inr,accent) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
  let n = 0; for (const e of E) n += Number(ins.run(e[0], e[1], e[2], e[3], e[11 + 1], at(e[4], e[5], e[6]), e[7], e[8], e[9], e[10], PRICE[e[0]] || 0, e[11]).changes);
  return n;
}
