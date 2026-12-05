// A tiny JSON validator for AI answers. The model is never trusted: every structured answer is parsed and checked against a schema,
// unknown keys are dropped, over-long text is trimmed, and anything that does not fit is reported so the orchestrator can ask once for a fix.
export const S = {
  str: (o = {}) => ({ t: 'string', max: 400, ...o }),
  int: (min, max) => ({ t: 'integer', min, max }),
  num: (min, max) => ({ t: 'number', min, max }),
  bool: () => ({ t: 'boolean' }),
  enm: (values) => ({ t: 'string', values }),
  arr: (items, o = {}) => ({ t: 'array', items, max: 20, ...o }),
  obj: (props, required = Object.keys(props)) => ({ t: 'object', props, required }),
};

export function check(schema, v, path = '$') {
  const errors = [];
  const out = walk(schema, v, path, errors);
  return { ok: !errors.length, value: out, errors };
}
function walk(s, v, path, errors) {
  if (s.t === 'string') {
    if (typeof v === 'number') v = String(v);
    if (typeof v !== 'string') { errors.push(`${path} must be text`); return ''; }
    v = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
    if (s.values) { if (!s.values.includes(v)) errors.push(`${path} must be one of: ${s.values.join(', ')}`); return v; }
    if (s.min && v.length < s.min) errors.push(`${path} is too short`);
    return v.length > s.max ? v.slice(0, s.max) : v;
  }
  if (s.t === 'integer' || s.t === 'number') {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n) || (s.t === 'integer' && !Number.isInteger(n))) { errors.push(`${path} must be ${s.t === 'integer' ? 'a whole number' : 'a number'}`); return 0; }
    if ((s.min != null && n < s.min) || (s.max != null && n > s.max)) errors.push(`${path} must be between ${s.min ?? '-inf'} and ${s.max ?? 'inf'}`);
    return n;
  }
  if (s.t === 'boolean') { if (typeof v !== 'boolean') { errors.push(`${path} must be true or false`); return false; } return v; }
  if (s.t === 'array') {
    if (!Array.isArray(v)) { errors.push(`${path} must be a list`); return []; }
    if (s.min != null && v.length < s.min) errors.push(`${path} needs at least ${s.min} items`);
    if (v.length > s.max) errors.push(`${path} has more than ${s.max} items`);
    return v.slice(0, s.max).map((x, i) => walk(s.items, x, `${path}[${i}]`, errors));
  }
  if (s.t === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) { errors.push(`${path} must be an object`); return {}; }
    const out = {};
    for (const [k, sub] of Object.entries(s.props)) {
      if (v[k] === undefined || v[k] === null) { if (s.required.includes(k)) errors.push(`${path}.${k} is missing`); continue; }
      out[k] = walk(sub, v[k], `${path}.${k}`, errors);
    }
    return out;
  }
  errors.push(`${path}: unknown schema`); return v;
}

// Pulls a JSON value out of model text, tolerating code fences and a sentence before or after it.
export function parseJson(text) {
  let t = String(text || '').trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t); if (fence) t = fence[1].trim();
  try { return JSON.parse(t); } catch { /* try to find the outermost object */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fall through */ } }
  throw new Error('The answer was not valid JSON.');
}

// Every number a piece of text mentions must be one the server supplied. This is how "AI explains the numbers, it does not make them up" is enforced.
export function numbersIn(text) { return [...String(text || '').matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(',', '.'))); }
export function allowedNumbers(obj) {
  const set = new Set(), add = (n) => { if (!Number.isFinite(n)) return; set.add(n); set.add(Math.abs(n)); set.add(Math.round(Math.abs(n))); set.add(Math.round(Math.abs(n) * 10) / 10); };
  const rec = (v) => { if (typeof v === 'number') add(v); else if (typeof v === 'string') numbersIn(v).forEach(add); else if (Array.isArray(v)) v.forEach(rec); else if (v && typeof v === 'object') Object.values(v).forEach(rec); };
  rec(obj); return set;
}
export function ungroundedNumbers(text, allowed) { return numbersIn(text).filter((n) => !allowed.has(n) && !allowed.has(Math.round(n)) && !allowed.has(Math.round(n * 10) / 10)); }
