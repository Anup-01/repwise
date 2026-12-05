// AI Progress Analyst. Numbers come from metrics.js (database calculations). The model only explains them, and every number it writes about the past is
// checked against the supplied metrics. If the AI is unavailable or keeps inventing numbers, the member gets the calculated results in plain sentences instead.
import { HttpError } from '../util.js';
import { ANALYST } from './prompts/index.js';
import { S, allowedNumbers, ungroundedNumbers } from './schema.js';
import { computeMetrics, dataNarrative, todayUtc } from './metrics.js';

const list = () => S.arr(S.str({ max: 300 }), { max: 5 });
const SCHEMA = S.obj({ headline: S.str({ max: 160 }), improved: list(), declined: list(), consistent: list(), areas_to_improve: list(), next_steps: list(), caveats: list() }, ['headline']);
const empty = { improved: [], declined: [], consistent: [], areas_to_improve: [], next_steps: [], caveats: [] };

export function makeAnalyst({ db, orch, ctx, usage }) {
  const q = (s, ...a) => db.prepare(s).get(...a), run = (s, ...a) => db.prepare(s).run(...a);
  const user = (m) => `METRICS (calculated by Repwise from the member's logs):\n${JSON.stringify({ ...m, signals: undefined })}\n\nSIGNALS (what changed, already classified):\n${JSON.stringify(m.signals.map((s) => ({ key: s.key, bucket: s.bucket, text: s.text })))}\n\nWrite the report.`;

  async function analyze({ uid, period, end, signal }) {
    if (period === 'month' && !usage.entitlements(uid).monthlyReport) throw new HttpError(403, 'Monthly AI reports are part of Pro. Weekly reports are free.');
    const m = computeMetrics(db, uid, { period, end: end || todayUtc() });
    const jobId = Number(run("INSERT INTO ai_jobs(user_id,kind,status,input,started_at) VALUES(?,?,'running',?,?)", uid, 'progress_report', JSON.stringify({ period, end: m.window.end }), new Date().toISOString()).lastInsertRowid);
    const finishJob = (status, ref, error) => run('UPDATE ai_jobs SET status=?,result_ref=?,error=?,finished_at=? WHERE id=?', status, ref ?? null, error ? String(error).slice(0, 200) : null, new Date().toISOString(), jobId);
    let narrative = null, source = 'data-only', model = null, version = null, notice = null;
    const anything = m.current.sessions || m.previous.sessions || m.current.strength.records || m.previous.strength.records;
    if (!anything) notice = 'There is nothing logged in these dates yet, so there is nothing for the AI to explain.';
    else if (!orch.available()) notice = 'AI is not set up on this server, so this report shows your calculated results without an AI explanation.';
    else {
      const allowed = allowedNumbers({ m, signals: m.signals }), c = ctx.forMember(uid, ['profile']);
      const system = ANALYST.system() + '\n\n<member_data>\n' + JSON.stringify(c.data) + '\n</member_data>';
      try {
        const r = await orch.call({ uid, feature: 'analyst', promptVersion: ANALYST.version, system, messages: [{ role: 'user', content: user(m) }], schema: SCHEMA, hint: { feature: 'analyst', signals: m.signals },
          extraCheck: (v) => { const bad = [...new Set([v.headline, ...v.improved, ...v.declined, ...v.consistent].flatMap((t) => ungroundedNumbers(t, allowed)))]; return bad.length ? [`These numbers are not in METRICS: ${bad.slice(0, 6).join(', ')}. Use only numbers that appear in METRICS or SIGNALS when describing the past.`] : []; } });
        narrative = { ...empty, ...r.value }; source = 'ai'; model = r.model; version = r.promptVersion;
      } catch (e) {
        if (!(e instanceof HttpError) || ![502, 503, 504].includes(e.status)) { finishJob('failed', null, e.message); throw e; }
        notice = 'The AI explanation was not available just now, so this report shows your calculated results.';
      }
    }
    narrative = narrative || dataNarrative(m);
    run(`INSERT INTO progress_reports(user_id,period,start_d,end_d,metrics,narrative,source,model,prompt_version) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id,period,start_d) DO UPDATE SET end_d=excluded.end_d,metrics=excluded.metrics,narrative=excluded.narrative,source=excluded.source,model=excluded.model,prompt_version=excluded.prompt_version,created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      uid, period, m.window.start, m.window.end, JSON.stringify(m), JSON.stringify(narrative), source, model, version);
    const rid = q('SELECT id FROM progress_reports WHERE user_id=? AND period=? AND start_d=?', uid, period, m.window.start).id; finishJob('done', rid);
    return { report: { id: rid, period, start: m.window.start, end: m.window.end, source, model, promptVersion: version, narrative, metrics: m }, notice, usage: usage.summary(uid) };
  }
  return { analyze };
}
