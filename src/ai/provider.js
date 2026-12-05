// The one place that talks to an AI vendor. Everything else in Repwise calls complete() or stream() and never sees a URL, a key or a vendor format.
// Supported: anthropic (Messages API), openai (Chat Completions, also OpenAI-compatible servers through AI_BASE_URL) and mock (development only).
// The API key is read on the server from the environment and is never sent to the browser or written to a log.
import { cfg } from '../config.js';
import { mockComplete } from './mock.js';

export class ProviderError extends Error {
  constructor(kind, message, status) { super(message); this.kind = kind; this.status = status; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function describeFailure(status, body) {
  const detail = String(body?.error?.message || body?.error || body?.message || '').slice(0, 160);
  if (status === 401 || status === 403) return new ProviderError('auth', 'The AI service rejected the server credentials. ' + detail, status);
  if (status === 429) return new ProviderError('rate', 'The AI service is busy. ' + detail, status);
  if (status >= 500) return new ProviderError('server', 'The AI service had an error. ' + detail, status);
  return new ProviderError('bad_request', 'The AI service refused the request. ' + detail, status);
}

async function* sseData(res) {
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let i; while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
      if (data) yield data;
    }
  }
}

const ADAPTERS = {
  anthropic: {
    url: (a) => (a.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '') + '/v1/messages',
    headers: (a) => ({ 'x-api-key': a.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }),
    body: (a, r, stream) => ({ model: a.model, max_tokens: r.maxTokens, system: r.system, messages: r.messages.map((m) => ({ role: m.role, content: m.content })), ...(stream ? { stream: true } : {}) }),
    read: (j) => ({ text: (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''), usage: { in: j.usage?.input_tokens || 0, out: j.usage?.output_tokens || 0 }, model: j.model }),
    delta: (ev, acc) => {
      if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') return ev.delta.text;
      if (ev.type === 'message_start') { acc.in = ev.message?.usage?.input_tokens || acc.in; acc.model = ev.message?.model || acc.model; }
      if (ev.type === 'message_delta') acc.out = ev.usage?.output_tokens || acc.out;
      if (ev.type === 'error') throw new ProviderError('server', 'The AI service stopped early. ' + String(ev.error?.message || '').slice(0, 120));
      return '';
    },
  },
  openai: {
    url: (a) => (a.baseUrl || 'https://api.openai.com').replace(/\/$/, '') + '/v1/chat/completions',
    headers: (a) => ({ authorization: 'Bearer ' + a.key, 'content-type': 'application/json' }),
    body: (a, r, stream) => {
      const official = !a.baseUrl || /api\.openai\.com/.test(a.baseUrl);
      return { model: a.model, [official ? 'max_completion_tokens' : 'max_tokens']: r.maxTokens, messages: [{ role: 'system', content: r.system }, ...r.messages.map((m) => ({ role: m.role, content: m.content }))],
        ...(r.json ? { response_format: { type: 'json_object' } } : {}), ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}) };
    },
    read: (j) => ({ text: j.choices?.[0]?.message?.content || '', usage: { in: j.usage?.prompt_tokens || 0, out: j.usage?.completion_tokens || 0 }, model: j.model }),
    delta: (ev, acc) => { if (ev.usage) { acc.in = ev.usage.prompt_tokens || acc.in; acc.out = ev.usage.completion_tokens || acc.out; } acc.model = ev.model || acc.model; return ev.choices?.[0]?.delta?.content || ''; },
  },
};

export function makeProvider(getCfg = () => cfg.ai) {
  const a = () => getCfg();
  const name = () => a().provider;
  const configured = () => { const c = a(); return c.provider === 'mock' ? !cfg.prod : !!(ADAPTERS[c.provider] && c.key && c.model); };
  const label = () => (name() === 'mock' ? 'mock' : name());
  const model = () => (name() === 'mock' ? 'mock-1' : a().model);

  async function http(ad, r, stream, signal) {
    const c = a();
    let res;
    try { res = await fetch(ad.url(c), { method: 'POST', headers: ad.headers(c), body: JSON.stringify(ad.body(c, r, stream)), signal }); }
    catch (e) { throw new ProviderError(e.name === 'TimeoutError' || e.name === 'AbortError' ? 'timeout' : 'network', e.name === 'TimeoutError' || e.name === 'AbortError' ? 'The AI service took too long to answer.' : 'The AI service could not be reached.'); }
    if (!res.ok) throw describeFailure(res.status, await res.json().catch(() => ({})));
    return res;
  }
  const timeout = (extra) => { const t = AbortSignal.timeout(a().timeoutMs); return extra ? AbortSignal.any([t, extra]) : t; };

  async function complete(r) {
    if (!configured()) throw new ProviderError('not_configured', 'AI is not configured on this server.');
    r = { maxTokens: a().maxOutputTokens, ...r };
    if (name() === 'mock') return mockComplete(r);
    const ad = ADAPTERS[name()];
    for (let attempt = 0; ; attempt++) {
      try { const res = await http(ad, r, false, timeout(r.signal)); const out = ad.read(await res.json()); if (!out.text) throw new ProviderError('server', 'The AI service returned an empty answer.'); return { ...out, model: out.model || a().model }; }
      catch (e) { if (attempt < (a().retries ?? 1) && e instanceof ProviderError && ['rate', 'server', 'timeout', 'network'].includes(e.kind)) { await sleep(a().retryDelayMs ?? 500); continue; } throw e; }
    }
  }
  async function stream(r, onDelta) {
    if (!configured()) throw new ProviderError('not_configured', 'AI is not configured on this server.');
    r = { maxTokens: a().maxOutputTokens, ...r };
    if (name() === 'mock') { const out = await mockComplete(r); for (const piece of out.text.match(/\S+\s*/g) || []) { onDelta(piece); await sleep(8); } return out; }
    const ad = ADAPTERS[name()], acc = { in: 0, out: 0, model: a().model }; let text = '';
    const res = await http(ad, r, true, timeout(r.signal));
    try {
      for await (const data of sseData(res)) {
        if (data === '[DONE]') break;
        let ev; try { ev = JSON.parse(data); } catch { continue; }
        const piece = ad.delta(ev, acc); if (piece) { text += piece; onDelta(piece); }
      }
    } catch (e) { if (e instanceof ProviderError) throw e; throw new ProviderError(e.name === 'TimeoutError' ? 'timeout' : 'network', 'The AI service connection was interrupted.'); }
    if (!text) throw new ProviderError('server', 'The AI service returned an empty answer.');
    return { text, usage: { in: acc.in, out: acc.out }, model: acc.model };
  }
  return { name, label, model, configured, complete, stream, supportsStream: () => name() === 'mock' || !!ADAPTERS[name()] };
}
