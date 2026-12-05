// AI usage: entitlements by plan, a daily request allowance, a per-minute rate limit and a token ledger.
// A request is reserved before the model is called (so ten parallel requests cannot all slip under the limit) and released if the call fails.
import { HttpError } from '../util.js';
import { cfg } from '../config.js';

const dayOf = (d = new Date()) => d.toISOString().slice(0, 10);
const nextReset = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d.toISOString(); };
const STALE_MS = 10 * 60 * 1000;

export function makeUsage({ db, tierOf }) {
  const q = (s, ...a) => db.prepare(s).get(...a), all = (s, ...a) => db.prepare(s).all(...a), run = (s, ...a) => db.prepare(s).run(...a);
  const windows = new Map();
  setInterval(() => { const n = Date.now(); for (const [k, v] of windows) if (!v.some((t) => t > n - 60000)) windows.delete(k); }, 60000).unref();

  function entitlements(uid) {
    const tier = tierOf(uid), a = cfg.ai;
    const dailyLimit = tier === 'coaching' ? a.coachingDailyLimit : tier === 'pro' ? a.dailyLimit : a.freeDailyLimit;
    return { tier, dailyLimit, weeklyReport: true, monthlyReport: tier !== 'free', trainerReview: true };
  }
  const countToday = (uid, day = dayOf()) => q("SELECT COUNT(*) n FROM ai_usage WHERE user_id=? AND day=? AND (status='ok' OR (status='reserved' AND created_at>?))", uid, day, new Date(Date.now() - STALE_MS).toISOString()).n;

  function rate(uid) {
    const now = Date.now(), w = (windows.get(uid) || []).filter((t) => t > now - 60000);
    if (w.length >= cfg.ai.perMinute) throw new HttpError(429, 'You are sending requests very quickly. Please wait a moment and try again.');
    w.push(now); windows.set(uid, w);
  }
  function reserve(uid, feature) {
    const ent = entitlements(uid), used = countToday(uid);
    if (used >= ent.dailyLimit) {
      throw new HttpError(429, ent.tier === 'free'
        ? `You have used all ${ent.dailyLimit} free AI requests for today. Upgrade to Pro for more, or come back tomorrow.`
        : `You have used all ${ent.dailyLimit} AI requests for today. The allowance resets at midnight UTC.`);
    }
    return Number(run("INSERT INTO ai_usage(user_id,day,feature,status) VALUES(?,?,?,'reserved')", uid, dayOf(), feature).lastInsertRowid);
  }
  function finish(id, o = {}) {
    run('UPDATE ai_usage SET status=?,provider=?,model=?,prompt_version=?,tokens_in=?,tokens_out=?,latency_ms=?,error=? WHERE id=?',
      o.status || 'ok', o.provider || null, o.model || null, o.promptVersion || null, o.tokensIn || 0, o.tokensOut || 0, o.latencyMs ?? null, o.error ? String(o.error).slice(0, 200) : null, id);
  }
  function blocked(uid, feature, reason) { run("INSERT INTO ai_usage(user_id,day,feature,status,error) VALUES(?,?,?,'blocked',?)", uid, dayOf(), feature, String(reason).slice(0, 200)); }

  function summary(uid) {
    const ent = entitlements(uid), used = countToday(uid), day = dayOf();
    const tokens = q("SELECT COALESCE(SUM(tokens_in),0) i, COALESCE(SUM(tokens_out),0) o FROM ai_usage WHERE user_id=? AND day=? AND status='ok'", uid, day);
    const by = all("SELECT feature, COUNT(*) n FROM ai_usage WHERE user_id=? AND day=? AND status='ok' GROUP BY feature", uid, day);
    return { tier: ent.tier, dailyLimit: ent.dailyLimit, usedToday: used, remainingToday: Math.max(0, ent.dailyLimit - used), resetsAt: nextReset(), tokensToday: { in: tokens.i, out: tokens.o }, byFeature: Object.fromEntries(by.map((r) => [r.feature, r.n])),
      features: { weeklyReport: ent.weeklyReport, monthlyReport: ent.monthlyReport } };
  }
  function adminSummary(days = 14) {
    const from = dayOf(new Date(Date.now() - (days - 1) * 864e5));
    return {
      days: all("SELECT day, COUNT(*) requests, COUNT(DISTINCT user_id) users, COALESCE(SUM(tokens_in),0) tokens_in, COALESCE(SUM(tokens_out),0) tokens_out FROM ai_usage WHERE day>=? AND status='ok' GROUP BY day ORDER BY day", from),
      byFeature: all("SELECT feature, COUNT(*) requests, COALESCE(SUM(tokens_in+tokens_out),0) tokens FROM ai_usage WHERE day>=? AND status='ok' GROUP BY feature ORDER BY requests DESC", from),
      errors: q("SELECT COUNT(*) n FROM ai_usage WHERE day>=? AND status='error'", from).n, blocked: q("SELECT COUNT(*) n FROM ai_usage WHERE day>=? AND status='blocked'", from).n,
    };
  }
  return { entitlements, countToday, rate, reserve, finish, blocked, summary, adminSummary };
}
