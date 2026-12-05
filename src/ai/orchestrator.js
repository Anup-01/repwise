// The single door every AI request goes through: availability, per-minute rate limit, daily allowance, the vendor call, structured-answer validation
// (with one repair attempt), token and usage logging, and safe error messages. Features (coach, analyst, nutrition, workout) only describe WHAT to ask.
import { HttpError } from '../util.js';
import { ProviderError } from './provider.js';
import { check, parseJson } from './schema.js';
import { sanitizeOutput } from './safety.js';

export const NOT_CONFIGURED = 'AI is not set up on this server yet. The site owner needs to add AI_PROVIDER, AI_API_KEY and AI_MODEL to the server settings.';

function mapError(e) {
  if (e instanceof HttpError) return e;
  if (e instanceof ProviderError) {
    if (e.kind === 'not_configured') return new HttpError(503, NOT_CONFIGURED);
    if (e.kind === 'timeout') return new HttpError(504, 'The AI took too long to answer. Please try again.');
    if (e.kind === 'rate') return new HttpError(503, 'The AI service is busy right now. Please try again in a minute.');
    if (e.kind === 'auth') console.error('AI provider rejected the server credentials (check AI_API_KEY and AI_MODEL):', e.message);
    return new HttpError(502, 'The AI service is not available right now. Please try again later.');
  }
  console.error('AI request failed:', e.message);
  return new HttpError(500, 'The AI request failed. Please try again.');
}

export function makeOrchestrator({ provider, usage }) {
  const available = () => provider.configured();
  async function call(o) {
    if (!available()) throw new HttpError(503, NOT_CONFIGURED);
    usage.rate(o.uid);
    const rid = usage.reserve(o.uid, o.feature), t0 = Date.now(); let tin = 0, tout = 0, model = provider.model();
    const add = (r) => { tin += r.usage?.in || 0; tout += r.usage?.out || 0; model = r.model || model; };
    try {
      const req = { system: o.system, messages: o.messages, json: !!o.schema, maxTokens: o.maxTokens, hint: o.hint, signal: o.signal };
      let res = o.onDelta && !o.schema ? await provider.stream(req, o.onDelta) : await provider.complete(req); add(res);
      let value;
      if (o.schema) {
        const attempt = (text) => { try { const v = parseJson(text), r = check(o.schema, v); const extra = r.ok && o.extraCheck ? o.extraCheck(r.value) : []; return { value: r.value, problems: [...r.errors, ...extra] }; } catch (e) { return { problems: [e.message] }; } };
        let r = attempt(res.text);
        if (r.problems.length) {
          const fix = await provider.complete({ ...req, messages: [...o.messages, { role: 'assistant', content: String(res.text).slice(0, 4000) }, { role: 'user', content: 'That answer had problems:\n- ' + r.problems.slice(0, 8).join('\n- ') + '\nReturn the corrected JSON object only.' }] }); add(fix);
          r = attempt(fix.text);
        }
        if (r.problems.length) throw new HttpError(502, 'The AI answered in an unexpected format. Please try again.');
        value = r.value;
      }
      usage.finish(rid, { status: 'ok', provider: provider.label(), model, promptVersion: o.promptVersion, tokensIn: tin, tokensOut: tout, latencyMs: Date.now() - t0 });
      return { value, text: o.schema ? undefined : sanitizeOutput(res.text), model, tokens: { in: tin, out: tout }, promptVersion: o.promptVersion };
    } catch (e) {
      const err = mapError(e);
      usage.finish(rid, { status: 'error', provider: provider.label(), model, promptVersion: o.promptVersion, tokensIn: tin, tokensOut: tout, latencyMs: Date.now() - t0, error: e.message });
      throw err;
    }
  }
  return { call, available };
}
