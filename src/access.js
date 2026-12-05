// Membership access rules: what a visitor, a free account and each kind of membership may use.
//
// A member's level comes from the length of their current paid plan (complimentary plans count the same way):
//   free = no active plan      m1 = 1 month      m6 = 6 months (2 to 11)      m12 = 1 year or longer
// Administrators and trainers always have full access.
//
// The limits below are the defaults. An administrator can change them in Admin > Access (they are stored in the `settings` table).
// Every check runs here on the server; the pages only reflect it.
import { HttpError, bad } from './util.js';

export const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
export const TIERS = ['free', 'm1', 'm6', 'm12'];
export const TIER_LABEL = { free: 'Free account', m1: '1-month membership', m6: '6-month membership', m12: '1-year membership' };
export const FEATURES = {
  customBuild: 'Custom plan builder', tracking: 'Tracking and logging', events: 'Events', coaching: 'Coaching sessions',
  programs: 'Training programs', templates: 'Workout template sessions', ai: 'AI Coach, nutrition and insights',
};
export const DEFAULTS = Object.freeze({
  videos: { free: 'Beginner', m1: 'Intermediate', m6: 'Intermediate', m12: 'Advanced' },   // highest exercise level whose demo videos can be watched
  articlesPerDay: { free: 1, m1: 3, m6: null, m12: null },                               // null = unlimited
  memberOnly: { customBuild: true, tracking: true, events: true, coaching: true, programs: true, templates: true, ai: true },
});
export const tierOfMonths = (m) => (!m ? 'free' : m >= 12 ? 'm12' : m >= 6 ? 'm6' : 'm1');
export const levelRank = (l) => Math.max(0, LEVELS.indexOf(l));

// Articles are counted per calendar day in Indian Standard Time, the same clock the coaching pages use.
export const istDay = (d = new Date()) => new Date(d.getTime() + 5.5 * 36e5).toISOString().slice(0, 10);
const nextIstMidnight = () => new Date(new Date(istDay() + 'T00:00:00Z').getTime() + 864e5 - 5.5 * 36e5).toISOString();

const WHY = {
  customBuild: 'The custom plan builder is for members. Any membership unlocks it.',
  tracking: 'Tracking and logging workouts is for members. Any membership unlocks it.',
  events: 'Events are for members. Any membership unlocks registration.',
  coaching: 'Booking coaching sessions is for members. Any membership unlocks it.',
  programs: 'Training programs are for members. Any membership unlocks enrolment.',
  templates: 'Full workout template sessions are for members. Any membership unlocks them.',
  ai: 'The AI Coach is for members. Any membership unlocks it.',
};

export function cleanRules(b) {
  b = b || {}; const out = { videos: {}, articlesPerDay: {}, memberOnly: {} };
  for (const t of TIERS) {
    const v = b.videos && b.videos[t]; if (!LEVELS.includes(v)) throw bad(`Choose a video level for ${TIER_LABEL[t]}.`); out.videos[t] = v;
    const a = b.articlesPerDay ? b.articlesPerDay[t] : undefined;
    if (a === null) out.articlesPerDay[t] = null;
    else if (Number.isInteger(a) && a >= 0 && a <= 100) out.articlesPerDay[t] = a;
    else throw bad(`Articles per day for ${TIER_LABEL[t]} must be a whole number from 0 to 100, or unlimited.`);
  }
  for (const f of Object.keys(FEATURES)) { if (typeof (b.memberOnly || {})[f] !== 'boolean') throw bad(`Choose members only or open to everyone for ${FEATURES[f]}.`); out.memberOnly[f] = b.memberOnly[f]; }
  return out;
}

export function makeAccess({ q, all, run, activeSub, plansMap }) {
  const rules = () => {
    let saved = null; try { const r = q("SELECT value FROM settings WHERE key='access_rules'"); if (r) saved = JSON.parse(r.value); } catch { /* a bad row falls back to the defaults */ }
    try { return saved ? cleanRules({ videos: { ...DEFAULTS.videos, ...saved.videos }, articlesPerDay: { ...DEFAULTS.articlesPerDay, ...saved.articlesPerDay }, memberOnly: { ...DEFAULTS.memberOnly, ...saved.memberOnly } }) : structuredClone(DEFAULTS); }
    catch { return structuredClone(DEFAULTS); }
  };
  const saveRules = (b, by) => { const r = cleanRules(b); run("INSERT INTO settings(key,value,updated_at,updated_by) VALUES('access_rules',?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by", JSON.stringify(r), new Date().toISOString(), by || null); return r; };

  const isStaff = (uid) => { const u = uid && q('SELECT role FROM users WHERE id=?', uid); return !!u && u.role !== 'member'; };
  // The level of an account: 'free' (also used for visitors who are not signed in), 'm1', 'm6' or 'm12'.
  const tierOf = (uid) => {
    if (!uid) return 'free'; if (isStaff(uid)) return 'm12';
    const s = activeSub(uid); if (!s) return 'free'; const P = plansMap()[s.plan]; return tierOfMonths(P ? P.months : 1);
  };
  const isMember = (uid) => !!uid && (isStaff(uid) || !!activeSub(uid));
  const allowed = (uid, feature, r = rules()) => !r.memberOnly[feature] || isMember(uid);
  const logEvent = (uid, feature, reason, tier) => { try { run('INSERT INTO access_events(user_id,feature,reason,tier,day) VALUES(?,?,?,?,?)', uid || null, feature, reason, tier || tierOf(uid), istDay()); } catch { /* the log must never block a request */ } };
  // Throws 403 with { code: 'membership_required' } so the page can offer the upgrade.
  const must = (uid, feature) => { if (allowed(uid, feature)) return uid; logEvent(uid, feature, 'locked'); throw new HttpError(403, WHY[feature] || 'This is for members.', { code: 'membership_required', feature }); };

  const videoMax = (uid, r = rules()) => (isStaff(uid) ? 'Advanced' : r.videos[tierOf(uid)]);
  const canWatch = (uid, level, r = rules()) => !!uid && levelRank(level) <= levelRank(videoMax(uid, r));

  const readsToday = (uid) => q('SELECT COUNT(*) n FROM article_reads WHERE user_id=? AND day=?', uid, istDay()).n;
  const articleLimit = (uid, r = rules()) => (isStaff(uid) ? null : r.articlesPerDay[tierOf(uid)]);
  // Opens one article for a signed-in reader. Reopening the same article on the same day is free.
  function openArticle(uid, articleId) {
    const tier = tierOf(uid), limit = articleLimit(uid), day = istDay(), had = !!q('SELECT 1 x FROM article_reads WHERE user_id=? AND article_id=? AND day=?', uid, articleId, day);
    let used = readsToday(uid);
    if (limit !== null && !had && used >= limit) {
      logEvent(uid, 'articles', 'limit', tier);
      throw new HttpError(403, limit === 0 ? 'Articles are for members. Any membership unlocks them.' : `You have read your ${limit} article${limit === 1 ? '' : 's'} for today. ${tier === 'free' ? 'A membership gives you more' : 'A 6-month or 1-year membership gives you unlimited reading'}, or come back tomorrow.`,
        { code: 'article_limit', limit, used, tier, resetsAt: nextIstMidnight() });
    }
    if (!had) { run('INSERT OR IGNORE INTO article_reads(user_id,article_id,day) VALUES(?,?,?)', uid, articleId, day); used++; }
    return { limit, used, left: limit === null ? null : Math.max(0, limit - used), tier, resetsAt: nextIstMidnight() };
  }

  // What the pages need to know about this account. Sent inside /api/state.
  function describe(uid) {
    const r = rules(), tier = tierOf(uid), member = isMember(uid), lim = articleLimit(uid, r), out = { tier, tierLabel: isStaff(uid) ? 'Staff' : TIER_LABEL[tier], member, videoMax: videoMax(uid, r), articlesPerDay: lim, articlesLeft: lim === null ? null : Math.max(0, lim - readsToday(uid)) };
    for (const f of Object.keys(FEATURES)) out[f] = allowed(uid, f, r);
    return out;
  }
  // The same for a visitor who is not signed in (used by public pages).
  const anonymous = () => { const r = rules(), out = { tier: 'free', tierLabel: 'Not signed in', member: false, videoMax: null, articlesPerDay: 0, articlesLeft: 0 }; for (const f of Object.keys(FEATURES)) out[f] = !r.memberOnly[f]; return out; };

  // For the admin screen: how many members sit at each level and how often the limits were hit.
  function stats(planOf) {
    const day = istDay(), from = istDay(new Date(Date.now() - 6 * 864e5)), nowIso = new Date().toISOString(), counts = { free: 0, m1: 0, m6: 0, m12: 0 };
    const users = all("SELECT u.id, s.plan FROM users u LEFT JOIN subscriptions s ON s.user_id=u.id AND s.status IN ('active','past_due','cancelled') AND s.expires_at>? WHERE u.role='member' AND u.status='active'", nowIso);
    for (const u of users) counts[u.plan ? tierOfMonths((planOf(u.plan) || { months: 1 }).months) : 'free']++;
    return {
      members: counts,
      articleReadsToday: q('SELECT COUNT(*) n FROM article_reads WHERE day=?', day).n, readersToday: q('SELECT COUNT(DISTINCT user_id) n FROM article_reads WHERE day=?', day).n,
      hits7d: all('SELECT feature, reason, tier, COUNT(*) n, COUNT(DISTINCT user_id) users FROM access_events WHERE day>=? GROUP BY feature, reason, tier ORDER BY n DESC', from),
      from, to: day,
    };
  }
  return { rules, saveRules, tierOf, isMember, isStaff, allowed, must, videoMax, canWatch, openArticle, describe, anonymous, stats, logEvent, readsToday };
}
