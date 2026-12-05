/* Repwise AI: helpers shared by the Coach, Progress, Nutrition and Workout generator pages. Loads after plans.js. */
(() => {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const api = (m, p, b) => window.RWcall(m, p, b);
  const loggedIn = () => !!(typeof U === 'function' && U());
  const fmt1 = (n) => (n === null || n === undefined || Number.isNaN(+n) ? '–' : String(Math.round(+n * 10) / 10));
  const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const fmtDate = (iso) => { const d = new Date(String(iso).slice(0, 10) + 'T00:00:00'); return Number.isNaN(+d) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const onPage = (...ids) => ids.includes(document.body.dataset.page);

  // Small, safe markdown: paragraphs, bullet and numbered lists, **bold**, *italic*, `code`. Everything is escaped first.
  function md(src) {
    const inline = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    const out = []; let list = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    for (const raw of String(src || '').split('\n')) {
      const line = raw.trimEnd(); let m;
      if ((m = /^\s*[-*•]\s+(.*)$/.exec(line))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
      else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
      else if (!line.trim()) close();
      else if ((m = /^#{1,4}\s+(.*)$/.exec(line))) { close(); out.push(`<p><strong>${inline(m[1])}</strong></p>`); }
      else { close(); out.push(`<p>${inline(line)}</p>`); }
    }
    close(); return out.join('');
  }

  // Sends a chat message and reads the server-sent events. Calls onDelta(text) for every piece and resolves with the final result.
  async function stream(path, body, { onDelta, signal } = {}) {
    const r = await fetch('/api' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, stream: true }), credentials: 'same-origin', signal });
    const type = r.headers.get('content-type') || '';
    if (!type.includes('text/event-stream')) { // errors and non-streaming providers come back as plain JSON
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { const e = new Error(j.error || 'Something went wrong. Please try again.'); e.status = r.status; throw e; }
      return j;
    }
    const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '', result = null;
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i; while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = /^event: (.*)$/m.exec(block), data = /^data: (.*)$/m.exec(block); if (!ev || !data) continue;
        let j; try { j = JSON.parse(data[1]); } catch { continue; }
        if (ev[1] === 'delta') onDelta && onDelta(j.text); else if (ev[1] === 'done') result = j; else if (ev[1] === 'error') throw new Error(j.error || 'The AI request failed.');
      }
    }
    if (!result) throw new Error('The connection closed before the answer finished. Please try again.');
    return result;
  }

  const busy = (btn, on, label) => { if (!btn) return; if (on) { btn.dataset.l = btn.textContent; btn.disabled = true; if (label) btn.textContent = label; } else { btn.disabled = false; if (btn.dataset.l) btn.textContent = btn.dataset.l; } };
  const spinner = (t = 'Loading…') => `<div class="ai-load" role="status"><span class="ai-spin" aria-hidden="true"></span>${esc(t)}</div>`;
  const errBox = (msg, retry) => `<div class="banner ai-err" role="alert"><p>${esc(msg)}</p>${retry ? `<button class="btn ghost sm" data-ai-retry="${esc(retry)}">Try again</button>` : ''}</div>`;
  const gateHtml = (what) => `<div class="card ai-gate"><h3>Log in to use ${esc(what)}</h3><p class="fine">Your data stays private to your account.</p><div class="row"><button class="btn" data-a="login">Log in</button><button class="btn ghost" data-a="signup">Create free account</button></div></div>`;

  let status = null;
  const aiStatus = async (force) => { if (status && !force) return status; try { status = await api('GET', '/ai/status'); } catch { status = { available: false, usage: null }; } return status; };
  const usageLine = (u) => (u ? `${u.remainingToday} of ${u.dailyLimit} AI requests left today` : '');
  const aiBanner = (s) => (s && !s.available ? `<div class="banner ai-note" role="status"><p>AI replies are switched off. Charts, numbers and the built-in plan builder still work.</p></div>` : s && s.mock ? `<div class="banner ai-note" role="status"><p>Demo mode: replies are placeholders.</p></div>` : '');

  // Tells the AI pages when the member logs in or out (the header's account box is redrawn on every change).
  let was = null; const authWatch = () => { const now = loggedIn(); if (was !== null && now !== was) { status = null; window.dispatchEvent(new CustomEvent('rw:auth')); } was = now; };
  const box = document.getElementById('authBox'); if (box) new MutationObserver(authWatch).observe(box, { childList: true, subtree: true, characterData: true }); setTimeout(authWatch, 0);

  window.RWai = { esc, api, md, stream, busy, gateHtml, spinner, errBox, onPage, loggedIn, fmtDate, fmt1, todayIso, aiStatus, usageLine, aiBanner, refreshStatus: () => aiStatus(true) };
})();
