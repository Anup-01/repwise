/* Repwise Progress insights: the numbers are calculated by the server from your logs; the AI report only explains them.
   This page turns those numbers into charts (shown on screen and drawn into a downloadable PDF report). */
(() => {
  'use strict';
  const { esc, api, busy, spinner, errBox, gateHtml, aiStatus, usageLine, aiBanner, fmtDate, fmt1 } = window.RWai;
  const $ = (i) => document.getElementById(i);
  const S = { period: 'week', tab: 'charts', ov: null, reports: [], report: null, lifts: [], body: [], err: '', msg: '', status: null, loading: false, exercises: [] };
  const here = () => document.body.dataset.page === 'insights';
  const app = () => $('insightsApp');
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const short = (k) => new Date(k + 'T12:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const wday = (k) => new Date(k + 'T12:00').toLocaleDateString('en-IN', { weekday: 'short' });
  const COL = ['amber', 'violet', 'teal', 'sky', 'rose', 'green'];                 // screen: CSS palette tokens
  const HEX = { amber: '#f59e0b', violet: '#6d5ef0', teal: '#0f9f90', sky: '#1e88d6', rose: '#e0446a', green: '#12a37a' }; // paper: tones that read on white
  const v = (c) => `var(--p-${c})`;
  const arrow = (n, goodUp = true) => (!n ? '<em>no change</em>' : `<em class="${(n > 0) === goodUp ? 'up' : 'down'}">${n > 0 ? '▲' : '▼'} ${fmt1(Math.abs(n))}</em>`);
  const list = (t, a) => (a && a.length ? `<h4>${esc(t)}</h4><ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  const sigText = (p) => (typeof p === 'string' ? p : p.text || p.note || '');

  /* ---------------- chart data (one source for the screen and the PDF) ---------------- */
  function chartData() {
    const o = S.ov; if (!o) return null;
    const logs = (typeof U === 'function' && U() && U().logs) || [], w = o.window, daily = [];
    for (const d = new Date(w.start + 'T12:00'); ymd(d) <= w.end && daily.length < 62; d.setDate(d.getDate() + 1)) { const k = ymd(d); daily.push({ k, m: logs.filter((x) => x.d === k && x.d <= w.end).reduce((s, x) => s + x.m, 0) }); }
    const types = Object.entries(o.current.byType || {}).map(([name, t], i) => ({ name, min: t.minutes, sessions: t.sessions, c: COL[i % COL.length] })).sort((a, b) => b.min - a.min);
    const by = {}; S.lifts.forEach((r) => { (by[r.exercise] = by[r.exercise] || []).push({ k: String(r.d).slice(0, 10), v: r.weightKg > 0 ? r.est1rm : r.reps, loaded: r.weightKg > 0 }); });
    const lifts = Object.entries(by).sort((a, b) => b[1].length - a[1].length).slice(0, 4).map(([name, pts], i) => ({ name, c: COL[(i + 2) % COL.length], loaded: pts[0].loaded, pts: pts.sort((a, b) => a.k.localeCompare(b.k)) }));
    const body = S.body.slice().sort((a, b) => a.d.localeCompare(b.d)).map((r) => ({ k: String(r.d).slice(0, 10), v: r.value }));
    const c = o.current, p = o.previous || { sessions: 0, minutes: 0, strength: { volumeKg: 0 } };
    return { w, daily, types, lifts, body, goalDay: o.goal.expectedMinutes && w.days ? o.goal.expectedMinutes / w.days : 0,
      compare: [['Sessions', c.sessions, p.sessions, 'amber'], ['Active minutes', c.minutes, p.minutes, 'teal'], ['Lifting volume (kg)', c.strength.volumeKg, p.strength ? p.strength.volumeKg : 0, 'violet']] };
  }

  /* ---------------- on-screen SVG charts ---------------- */
  const empty = (t) => `<div class="chart-empty"><span aria-hidden="true">○</span>${esc(t)}</div>`;
  function barSvg(cd) {
    const d = cd.daily; if (!d.some((x) => x.m)) return empty('No workouts logged in this period.');
    const W = 640, H = 200, L = 34, B = 24, T = 18, mx = Math.max(30, cd.goalDay * 1.15, ...d.map((x) => x.m)), bw = (W - L - 6) / d.length, y = (m) => T + (H - T - B) * (1 - m / mx);
    const grid = [0, 0.5, 1].map((f) => `<line x1="${L}" x2="${W}" y1="${y(mx * f)}" y2="${y(mx * f)}" class="gl"/><text x="${L - 6}" y="${y(mx * f) + 4}" text-anchor="end" class="ax">${Math.round(mx * f)}</text>`).join('');
    const bars = d.map((x, i) => { const bx = L + i * bw + bw * 0.16, h = (H - T - B) * (x.m / mx), lab = d.length <= 7 ? wday(x.k) : i % 5 === 0 ? short(x.k) : '';
      return `<rect x="${bx}" y="${H - B - h}" width="${bw * 0.68}" height="${Math.max(h, x.m ? 2 : 0)}" rx="${Math.min(6, bw * 0.3)}" fill="url(#gBar)"><title>${short(x.k)}: ${x.m} min</title></rect>${d.length <= 7 && x.m ? `<text x="${bx + bw * 0.34}" y="${H - B - h - 5}" text-anchor="middle" class="val">${x.m}</text>` : ''}${lab ? `<text x="${bx + bw * 0.34}" y="${H - 6}" text-anchor="middle" class="ax">${lab}</text>` : ''}`; }).join('');
    const goal = cd.goalDay ? `<line x1="${L}" x2="${W}" y1="${y(cd.goalDay)}" y2="${y(cd.goalDay)}" class="goal"/><text x="${L + 6}" y="${y(cd.goalDay) - 5}" class="goal-t">daily goal pace ${Math.round(cd.goalDay)} min</text>` : '';
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Minutes trained per day"><defs><linearGradient id="gBar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--p-teal)"/><stop offset="1" stop-color="var(--p-sky)"/></linearGradient></defs>${grid}${bars}${goal}</svg>`;
  }
  function donutSvg(cd) {
    const t = cd.types, tot = t.reduce((s, x) => s + x.min, 0); if (!tot) return empty('Log workouts with a type to see the split.');
    const R = 52, C = 2 * Math.PI * R; let off = 0;
    const seg = t.map((x) => { const l = (C * x.min) / tot, s = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${v(x.c)}" stroke-width="22" stroke-dasharray="${l.toFixed(1)} ${(C - l).toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}" transform="rotate(-90 70 70)"><title>${esc(x.name)}: ${x.min} min</title></circle>`; off += l; return s; }).join('');
    return `<div class="donut-wrap"><svg viewBox="0 0 140 140" role="img" aria-label="Minutes by workout type"><circle cx="70" cy="70" r="${R}" fill="none" stroke="var(--surface-2)" stroke-width="22"/>${seg}<text x="70" y="68" text-anchor="middle" class="big">${tot}</text><text x="70" y="84" text-anchor="middle" class="ax">minutes</text></svg>
<ul class="leg">${t.map((x) => `<li><i style="background:${v(x.c)}"></i><span>${esc(x.name)}</span><b>${x.min} min</b><small>${Math.round((100 * x.min) / tot)}%</small></li>`).join('')}</ul></div>`;
  }
  function gaugeSvg(o) {
    const pct = Math.min(100, o.goal.completionPct || 0), C = 2 * Math.PI * 54, met = o.goal.met;
    return `<div class="gauge"><svg viewBox="0 0 140 140" role="img" aria-label="Goal completion ${pct}%"><circle cx="70" cy="70" r="54" fill="none" stroke="var(--surface-2)" stroke-width="14"/><circle cx="70" cy="70" r="54" fill="none" stroke="${met ? 'var(--p-green)' : 'var(--p-amber)'}" stroke-width="14" stroke-linecap="round" stroke-dasharray="${((C * pct) / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 70 70)"/><text x="70" y="72" text-anchor="middle" class="big">${fmt1(o.goal.completionPct)}%</text><text x="70" y="90" text-anchor="middle" class="ax">of goal</text></svg>
<p><b>${o.goal.actualMinutes}</b> of ${o.goal.expectedMinutes} min<br><span class="ai-tag ${met ? 'ok' : 'est'}">${met ? 'Goal met' : `${Math.max(0, o.goal.expectedMinutes - o.goal.actualMinutes)} min to go`}</span></p></div>`;
  }
  function compareHtml(cd) {
    return `<div class="cmp">${cd.compare.map(([l, cur, prev, c]) => { const mx = Math.max(cur, prev, 1); return `<div class="cmp-row"><div class="cmp-h"><span>${l}</span><b style="color:${v(c)}">${fmt1(cur)}</b></div><div class="cmp-bar"><i style="width:${(100 * cur) / mx}%;background:${v(c)}"></i></div><div class="cmp-bar prev"><i style="width:${(100 * prev) / mx}%"></i></div><small>Previous period: ${fmt1(prev)}</small></div>`; }).join('')}</div>`;
  }
  function lineSvg(series, unit) {
    const pts = series.flatMap((s) => s.pts); if (!pts.length) return empty('Nothing logged yet.');
    const ks = [...new Set(pts.map((p) => p.k))].sort(), W = 420, H = 190, L = 40, B = 26, T = 14, lo0 = Math.min(...pts.map((p) => p.v)), hi0 = Math.max(...pts.map((p) => p.v)), pad = (hi0 - lo0 || hi0 || 1) * 0.15, lo = Math.max(0, lo0 - pad), hi = hi0 + pad;
    const x = (k) => (ks.length === 1 ? (L + W) / 2 : L + ((W - L - 10) * ks.indexOf(k)) / (ks.length - 1)), y = (n) => T + (H - T - B) * (1 - (n - lo) / (hi - lo || 1));
    const grid = [0, 0.5, 1].map((f) => { const n = lo + (hi - lo) * f; return `<line x1="${L}" x2="${W}" y1="${y(n)}" y2="${y(n)}" class="gl"/><text x="${L - 6}" y="${y(n) + 4}" text-anchor="end" class="ax">${fmt1(n)}</text>`; }).join('');
    const lines = series.map((s) => `<polyline points="${s.pts.map((p) => `${x(p.k)},${y(p.v)}`).join(' ')}" fill="none" stroke="${v(s.c)}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${s.pts.map((p) => `<circle cx="${x(p.k)}" cy="${y(p.v)}" r="3.6" fill="${v(s.c)}"><title>${esc(s.name)} · ${short(p.k)}: ${fmt1(p.v)} ${unit}</title></circle>`).join('')}`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend over time">${grid}${lines}<text x="${L}" y="${H - 7}" class="ax">${short(ks[0])}</text><text x="${W}" y="${H - 7}" text-anchor="end" class="ax">${short(ks[ks.length - 1])}</text></svg><ul class="leg inline">${series.map((s) => `<li><i style="background:${v(s.c)}"></i>${esc(s.name)}</li>`).join('')}</ul>`;
  }

  /* ---------------- screen sections ---------------- */
  function tiles() {
    const o = S.ov, c = o.current, ch = o.change;
    return `<div class="tiles"><div class="tile t1"><span>Sessions</span><b>${c.sessions}</b>${arrow(ch.sessions)}</div><div class="tile t2"><span>Active minutes</span><b>${c.minutes}</b>${arrow(ch.minutes)}</div><div class="tile t3"><span>Lifting volume</span><b>${fmt1(c.strength.volumeKg)}<small> kg</small></b>${arrow(ch.volumeKg)}</div><div class="tile t4"><span>Goal completion</span><b>${fmt1(o.goal.completionPct)}%</b><em>${o.goal.actualMinutes} of ${o.goal.expectedMinutes} min</em></div></div>`;
  }
  const cc = (cls, title, sub, body) => `<section class="chart-card ${cls}"><div class="cc-h"><h4>${title}</h4>${sub ? `<small>${sub}</small>` : ''}</div>${body}</section>`;
  function chartsTab() {
    const cd = chartData(), o = S.ov, loaded = cd.lifts.filter((l) => l.loaded);
    const main = `${cc('w2 c-teal', 'Minutes per day', `${short(cd.w.start)} – ${short(cd.w.end)}`, barSvg(cd))}${cc('c-amber', 'Goal completion', '', gaugeSvg(o))}${cc('c-violet', 'Workout types', '', donutSvg(cd))}${cc('c-sky', 'This period vs the last', '', compareHtml(cd))}`;
    const more = `${cc('c-rose', 'Strength trend', loaded.length ? 'Estimated 1RM, kg' : 'Reps', lineSvg(cd.lifts, loaded.length ? 'kg' : ''))}${cc('c-green', 'Body weight', 'kg', lineSvg(cd.body.length ? [{ name: 'Body weight', c: 'green', pts: cd.body }] : [], 'kg'))}${o.personalRecords.length ? `<section class="chart-card c-amber"><div class="cc-h"><h4>Personal records</h4></div><ul class="plain">${o.personalRecords.slice(0, 5).map((p) => `<li><b>${esc(p.exercise)}</b> ${esc(String(p.weightKg ?? p.est1rm))} kg${p.reps ? ` × ${p.reps}` : ''} <span class="ai-meta">${fmtDate(p.d)}</span></li>`).join('')}</ul></section>` : ''}`;
    return `<div class="chart-grid">${main}${S.moreCharts ? more : ''}</div><div class="more-row"><button class="btn ghost sm" data-in="morecharts">${S.moreCharts ? 'Show fewer charts' : 'More charts: strength, body weight, records'}</button></div>`;
  }
  function reportView() {
    const r = S.report; if (!r) return `<div class="empty small"><b>No report yet for this ${S.period}</b>Generate one from your logged data. You can download it as a PDF with charts.</div>`;
    const n = r.narrative;
    return `<div class="rep"><p class="rep-head"><b>${esc(n.headline)}</b></p><p class="ai-meta">${esc(r.period === 'week' ? 'Weekly' : 'Monthly')} report · ${fmtDate(r.start)} to ${fmtDate(r.end)} · ${r.source === 'ai' ? 'AI interpretation of calculated numbers' : 'calculated data only (AI not used)'}</p>
<div class="rep-cols">${[['What improved', n.improved, 'green'], ['What declined', n.declined, 'rose'], ['What stayed consistent', n.consistent, 'sky'], ['Where to focus', n.areas_to_improve, 'amber'], ['Next steps', n.next_steps, 'violet'], ['Caveats', n.caveats, 'teal']].filter(([, a]) => a && a.length).map(([t, a, c]) => `<div class="rep-box c-${c}">${list(t, a)}</div>`).join('')}</div></div>`;
  }
  function reportTab() {
    return `<div class="split-2"><section class="chart-card c-violet"><div class="cc-h"><h4>AI progress report</h4><small>Explains your numbers in plain words.</small></div>${S.msg ? `<p class="ai-meta" role="status">${esc(S.msg)}</p>` : ''}${reportView()}</section>
<section class="chart-card c-sky"><div class="cc-h"><h4>Report history</h4></div>${S.reports.length ? S.reports.map((r) => `<div class="hist"><span><b>${r.period === 'week' ? 'Week' : 'Month'}</b> ${fmtDate(r.start)} – ${fmtDate(r.end)}<small>${esc(r.headline)}</small></span><button class="btn ghost sm" data-in="view" data-id="${r.id}">View</button><button class="btn ghost sm" data-in="rdel" data-id="${r.id}" aria-label="Delete report">✕</button></div>`).join('') : '<p class="ai-meta">Reports you generate are kept here.</p>'}</section></div>`;
  }
  function logTab() {
    return `<div class="split-2"><div class="stack"><section class="chart-card c-rose"><div class="cc-h"><h4>Log a lift</h4><small>Estimated 1RM uses the Epley formula.</small></div><form id="liftForm" class="profile-panel"><label class="ai-field">Exercise<input name="exercise" list="exList" required placeholder="Start typing, e.g. Barbell bench press" autocomplete="off"><datalist id="exList">${S.exercises.map((x) => `<option value="${esc(x)}">`).join('')}</datalist></label><div class="ai-grid three"><label class="ai-field">Weight kg<input name="weight_kg" type="number" min="0" max="1000" step="0.5" value="0" required></label><label class="ai-field">Reps<input name="reps" type="number" min="1" max="200" required></label><label class="ai-field">Sets<input name="sets" type="number" min="1" max="30" value="1" required></label></div><div class="ai-row"><button class="btn" type="submit">Save lift</button><span class="ai-meta" id="liftMsg" role="status"></span></div></form></section>
<section class="chart-card c-green"><div class="cc-h"><h4>Log body measurement</h4></div><form id="bodyForm" class="profile-panel"><div class="ai-grid two"><label class="ai-field">Measure<select name="kind"><option value="bodyweight">Body weight (kg)</option><option value="waist">Waist (cm)</option><option value="body_fat">Body fat (%)</option></select></label><label class="ai-field">Value<input name="value" type="number" step="0.1" min="1" required></label></div><div class="ai-row"><button class="btn" type="submit">Save</button><span class="ai-meta" id="bodyMsg" role="status"></span></div></form></section></div>
<section class="chart-card c-amber"><div class="cc-h"><h4>Recent lifts</h4></div>${S.lifts.length ? S.lifts.slice(0, 10).map((l) => `<div class="hist"><span>${esc(l.exercise)}<small>${fmtDate(l.d)} · ${fmt1(l.weightKg)} kg × ${l.reps} × ${l.sets} · est. 1RM ${fmt1(l.est1rm)} kg</small></span><span></span><button class="btn ghost sm" data-in="ldel" data-id="${l.id}" aria-label="Delete lift">✕</button></div>`).join('') : '<p class="ai-meta">No lifts logged yet.</p>'}</section></div>`;
  }
  function draw() {
    const el = app(); if (!el || !here()) return;
    if (!window.RWai.loggedIn()) { el.innerHTML = gateHtml('progress insights'); return; }
    const off = S.status && !S.status.available, TABS = [['charts', 'Charts'], ['report', 'Report'], ['log', 'Log data']];
    el.innerHTML = `${aiBanner(S.status)}${S.err ? errBox(S.err) : ''}<div class="ai-bar"><div class="chips" role="group" aria-label="Period"><button class="chip" data-in="period" data-v="week" aria-pressed="${S.period === 'week'}">This week</button><button class="chip" data-in="period" data-v="month" aria-pressed="${S.period === 'month'}">This month</button></div>
<div class="ai-bar-act"><span class="ai-meta">${esc(usageLine(S.status && S.status.usage))}</span><button class="btn ghost" data-in="analyze" ${off ? 'disabled' : ''}>Generate ${S.period === 'week' ? 'weekly' : 'monthly'} AI report</button><button class="btn hot" data-in="pdf" ${S.ov ? '' : 'disabled'}><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0l-5-5m5 5l5-5M4 21h16"/></svg>Download PDF</button></div></div>
${S.loading || !S.ov ? spinner('Loading your numbers…') : `${tiles()}${S.ov.quality && S.ov.quality.notes && S.ov.quality.notes.length ? `<p class="ai-meta data-note">${esc(S.ov.quality.notes[0])}</p>` : ''}
<div class="ai-tabs2" role="tablist" aria-label="Progress sections">${TABS.map(([id, l]) => `<button role="tab" class="t-${id}" data-in="tab" data-v="${id}" aria-selected="${S.tab === id}">${l}</button>`).join('')}</div>
<div class="ai-pane" role="tabpanel">${S.tab === 'charts' ? chartsTab() : S.tab === 'report' ? reportTab() : logTab()}</div>`}
<p class="ai-disc">Not medical advice.</p>`;
  }

  /* ---------------- PDF report ---------------- */
  function pdf() {
    const o = S.ov, cd = chartData(), d = window.RWpdf.create(), M = 40, CW = 515, INK = '#1b1f2a', MUTE = '#667085', LINE = '#e4e7ec', per = S.period === 'week' ? 'Weekly' : 'Monthly';
    const user = (typeof U === 'function' && U()) || {}, tint = (hex, a) => { const n = hex.replace('#', ''), c = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16)); return '#' + c.map((x) => Math.round(255 - (255 - x) * a).toString(16).padStart(2, '0')).join(''); };
    let y = 0;
    const first = () => { d.page(); d.rect(0, 0, 595, 100, { fill: '#2d2a8c' }); d.rect(0, 100, 595, 4, { fill: HEX.amber }); d.text(M, 52, `${per} progress report`, { size: 24, bold: true, color: '#ffffff' }); d.text(M, 74, `${short(cd.w.start)} to ${short(cd.w.end)}${cd.w.end.slice(0, 4) ? ' ' + cd.w.end.slice(0, 4) : ''}  ·  ${user.name || 'Member'}`, { size: 11, color: '#d8d6ff' }); d.text(555, 52, 'repwise', { size: 18, bold: true, color: '#ffffff', align: 'right' }); y = 126; };
    const next = () => { d.page(); d.rect(0, 0, 595, 6, { fill: '#2d2a8c' }); d.text(M, 30, `${per} progress report`, { size: 9, color: MUTE }); d.text(555, 30, 'repwise', { size: 9, bold: true, color: MUTE, align: 'right' }); y = 54; };
    const need = (h) => { if (y + h > 800) next(); };
    const head = (t, c) => { need(40); d.rect(M, y, 4, 15, { fill: HEX[c] }); d.text(M + 12, y + 12, t, { size: 13, bold: true, color: INK }); y += 26; };
    const card = (x, yy, w, h, t, c) => { d.rect(x, yy, w, h, { fill: '#ffffff', stroke: LINE, r: 8 }); d.rect(x, yy + 8, 3, 18, { fill: HEX[c] }); d.text(x + 14, yy + 21, t, { size: 10, bold: true, color: INK }); };
    first();
    // stat tiles
    const T = [['Sessions', String(o.current.sessions), o.change.sessions, 'amber'], ['Active minutes', String(o.current.minutes), o.change.minutes, 'teal'], ['Lifting volume', fmt1(o.current.strength.volumeKg) + ' kg', o.change.volumeKg, 'violet'], ['Goal completion', fmt1(o.goal.completionPct) + '%', null, 'sky'], ['Current streak', o.consistency.streakDays + (o.consistency.streakDays === 1 ? ' day' : ' days'), null, 'rose']], tw = (CW - 32) / 5;
    T.forEach(([l, val, ch, c], i) => { const x = M + i * (tw + 8); d.rect(x, y, tw, 62, { fill: tint(HEX[c], 0.12), stroke: tint(HEX[c], 0.45), r: 8 }); d.rect(x, y + 10, 3, 42, { fill: HEX[c] }); d.text(x + 12, y + 18, l, { size: 7.5, color: MUTE }); d.text(x + 12, y + 39, val, { size: 15, bold: true, color: HEX[c] }); d.text(x + 12, y + 54, ch === null ? (i === 3 ? `${o.goal.actualMinutes} of ${o.goal.expectedMinutes} min` : `${fmt1(o.consistency.sessionsPerWeek)} days a week`) : ch === 0 ? 'no change' : `${ch > 0 ? '+' : '-'}${fmt1(Math.abs(ch))} vs before`, { size: 7.5, color: ch === null || ch === 0 ? MUTE : ch > 0 ? '#0d8a63' : '#c4264f' }); });
    y += 80;
    // minutes per day
    head('Training volume', 'teal'); card(M, y, CW, 190, `Minutes per day  (${short(cd.w.start)} – ${short(cd.w.end)})`, 'teal');
    { const x0 = M + 36, x1 = M + CW - 14, yT = y + 40, yB = y + 160, mx = Math.max(30, cd.goalDay * 1.15, ...cd.daily.map((a) => a.m)), bw = (x1 - x0) / cd.daily.length;
      [0, 0.5, 1].forEach((f) => { const yy = yB - (yB - yT) * f; d.line(x0, yy, x1, yy, { color: LINE, w: 0.6 }); d.text(x0 - 6, yy + 3, String(Math.round(mx * f)), { size: 7, color: MUTE, align: 'right' }); });
      cd.daily.forEach((a, i) => { const h = ((yB - yT) * a.m) / mx, bx = x0 + i * bw + bw * 0.16; if (a.m) d.rect(bx, yB - h, bw * 0.68, h, { fill: HEX.teal, r: Math.min(3, bw * 0.2) }); if (cd.daily.length <= 7) { if (a.m) d.text(bx + bw * 0.34, yB - h - 4, String(a.m), { size: 7.5, bold: true, color: INK, align: 'center' }); d.text(bx + bw * 0.34, yB + 12, wday(a.k), { size: 7.5, color: MUTE, align: 'center' }); } else if (i % 5 === 0) d.text(bx + bw * 0.34, yB + 12, short(a.k), { size: 7, color: MUTE, align: 'center' }); });
      if (cd.goalDay) { const gy = yB - ((yB - yT) * cd.goalDay) / mx; d.line(x0, gy, x1, gy, { color: HEX.amber, w: 1, dash: 3 }); d.text(x0 + 4, gy - 3, `daily goal pace ${Math.round(cd.goalDay)} min`, { size: 7, color: '#b45309' }); } }
    y += 206;
    // donut + goal
    need(190); const hw = (CW - 12) / 2; card(M, y, hw, 170, 'Workout types', 'violet'); card(M + hw + 12, y, hw, 170, 'Goal completion', 'amber');
    { const tot = cd.types.reduce((s, a) => s + a.min, 0), cx = M + 62, cy = y + 100; if (tot) { let a0 = 0; cd.types.forEach((t) => { const a1 = a0 + (360 * t.min) / tot; d.arc(cx, cy, 36, a0, Math.min(a1, a0 + 359.9), { color: HEX[t.c], w: 18 }); a0 = a1; }); d.text(cx, cy + 3, String(tot), { size: 15, bold: true, color: INK, align: 'center' }); d.text(cx, cy + 14, 'minutes', { size: 7, color: MUTE, align: 'center' }); cd.types.slice(0, 6).forEach((t, i) => { const ly = y + 56 + i * 18; d.rect(M + 118, ly - 7, 9, 9, { fill: HEX[t.c], r: 2 }); d.text(M + 132, ly, t.name, { size: 8.5, color: INK }); d.text(M + hw - 12, ly, `${t.min} min  ${Math.round((100 * t.min) / tot)}%`, { size: 8, color: MUTE, align: 'right' }); }); } else d.text(M + hw / 2, y + 100, 'No typed workouts in this period', { size: 9, color: MUTE, align: 'center' });
      const gx = M + hw + 12 + 62, pct = Math.min(100, o.goal.completionPct || 0); d.arc(gx, cy, 36, 0, 359.9, { color: '#eceef3', w: 14 }); if (pct) d.arc(gx, cy, 36, 0, Math.max(2, Math.min(359.9, 3.6 * pct)), { color: o.goal.met ? HEX.green : HEX.amber, w: 14 }); d.text(gx, cy + 5, `${fmt1(o.goal.completionPct)}%`, { size: 15, bold: true, color: INK, align: 'center' });
      d.text(M + hw + 12 + 130, y + 80, `${o.goal.actualMinutes} of ${o.goal.expectedMinutes} min`, { size: 11, bold: true, color: INK }); d.text(M + hw + 12 + 130, y + 98, o.goal.met ? 'Goal met' : `${Math.max(0, o.goal.expectedMinutes - o.goal.actualMinutes)} min to go`, { size: 9, bold: true, color: o.goal.met ? '#0d8a63' : '#b45309' }); d.text(M + hw + 12 + 130, y + 114, `Weekly goal: ${o.goal.weeklyMinutes} min`, { size: 8, color: MUTE }); }
    y += 186;
    // comparison
    need(120); card(M, y, CW, 104, 'This period vs the one before', 'sky');
    cd.compare.forEach(([l, cur, prev, c], i) => { const ry = y + 40 + i * 20, mx = Math.max(cur, prev, 1), bx = M + 150, bwid = 250; d.text(M + 14, ry + 5, l, { size: 8.5, color: INK }); d.rect(bx, ry - 4, bwid, 6, { fill: '#eef0f4', r: 3 }); if (cur) d.rect(bx, ry - 4, Math.max(3, (bwid * cur) / mx), 6, { fill: HEX[c], r: 3 }); d.rect(bx, ry + 4, bwid, 4, { fill: '#f3f4f7', r: 2 }); if (prev) d.rect(bx, ry + 4, Math.max(3, (bwid * prev) / mx), 4, { fill: '#b8bdc9', r: 2 }); d.text(bx + bwid + 12, ry + 5, `${fmt1(cur)}  (was ${fmt1(prev)})`, { size: 8, color: MUTE }); });
    y += 122;
    // strength + body trends
    const trend = (x, w, title, c, series, unit) => { card(x, y, w, 170, title, c); const pts = series.flatMap((s) => s.pts); if (!pts.length) { d.text(x + w / 2, y + 96, 'Nothing logged yet', { size: 9, color: MUTE, align: 'center' }); return; }
      const ks = [...new Set(pts.map((p) => p.k))].sort(), lo0 = Math.min(...pts.map((p) => p.v)), hi0 = Math.max(...pts.map((p) => p.v)), pad = (hi0 - lo0 || hi0 || 1) * 0.15, lo = Math.max(0, lo0 - pad), hi = hi0 + pad, x0 = x + 38, x1 = x + w - 14, yT = y + 38, yB = y + 126;
      const px = (k) => (ks.length === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * ks.indexOf(k)) / (ks.length - 1)), py = (n) => yB - ((yB - yT) * (n - lo)) / (hi - lo || 1);
      [0, 0.5, 1].forEach((f) => { const n = lo + (hi - lo) * f; d.line(x0, py(n), x1, py(n), { color: LINE, w: 0.6 }); d.text(x0 - 5, py(n) + 3, fmt1(n), { size: 7, color: MUTE, align: 'right' }); });
      series.forEach((s) => { const P = s.pts.map((p) => [px(p.k), py(p.v)]); if (P.length > 1) d.poly(P, { stroke: HEX[s.c], w: 2 }); P.forEach((q) => d.circle(q[0], q[1], 2.6, { fill: HEX[s.c] })); });
      d.text(x0, yB + 13, short(ks[0]), { size: 7, color: MUTE }); d.text(x1, yB + 13, short(ks[ks.length - 1]), { size: 7, color: MUTE, align: 'right' });
      let lx = x + 14; series.slice(0, 4).forEach((s) => { d.rect(lx, y + 151, 8, 8, { fill: HEX[s.c], r: 2 }); const w2 = d.text(lx + 12, y + 158, s.name.length > 22 ? s.name.slice(0, 21) + '…' : s.name, { size: 7.5, color: INK }); lx += w2 + 26; }); d.text(x + w - 12, y + 21, unit, { size: 7.5, color: MUTE, align: 'right' }); };
    need(190); trend(M, hw, 'Strength trend', 'rose', cd.lifts, cd.lifts.some((l) => l.loaded) ? 'est. 1RM, kg' : 'reps'); trend(M + hw + 12, hw, 'Body weight', 'green', cd.body.length ? [{ name: 'Body weight', c: 'green', pts: cd.body }] : [], 'kg');
    y += 188;
    // records and signals
    const prs = o.personalRecords.slice(0, 6);
    if (prs.length) { head('Personal records', 'amber'); prs.forEach((p, i) => { need(22); if (i % 2 === 0) d.rect(M, y - 12, CW, 20, { fill: '#f7f8fa', r: 4 }); d.text(M + 10, y + 1, p.exercise, { size: 9, bold: true, color: INK }); d.text(M + 330, y + 1, `${p.weightKg ?? p.est1rm} kg${p.reps ? ` x ${p.reps}` : ''}`, { size: 9, color: INK }); d.text(M + CW - 10, y + 1, fmtDate(p.d), { size: 8.5, color: MUTE, align: 'right' }); y += 20; }); y += 10; }
    const para = (t, o2 = {}) => { d.wrap(t, o2.w || CW - 16, o2.size || 9.5, o2.bold).forEach((ln) => { need(15); d.text(o2.x || M + 8, y, ln, { size: o2.size || 9.5, bold: o2.bold, color: o2.color || INK }); y += (o2.size || 9.5) + 4.5; }); };
    const bullets = (t, arr, c) => { if (!arr || !arr.length) return; need(40); d.text(M, y, t, { size: 10, bold: true, color: HEX[c] }); y += 15; arr.forEach((b) => { const L = d.wrap(b, CW - 28, 9.5); L.forEach((ln, i) => { need(15); if (i === 0) d.circle(M + 10, y - 3, 1.7, { fill: HEX[c] }); d.text(M + 20, y, ln, { size: 9.5, color: INK }); y += 14; }); y += 2; }); y += 6; };
    const r = S.report, n = r && r.narrative;
    if (n) { head(`${per} report`, 'violet'); para(n.headline, { bold: true, size: 11 }); y += 4; d.text(M + 8, y, `${r.source === 'ai' ? 'AI interpretation of calculated numbers' : 'Calculated data only'}  ·  ${fmtDate(r.start)} to ${fmtDate(r.end)}`, { size: 8, color: MUTE }); y += 18;
      bullets('What improved', n.improved, 'green'); bullets('What declined', n.declined, 'rose'); bullets('What stayed consistent', n.consistent, 'sky'); bullets('Where to focus', n.areas_to_improve, 'amber'); bullets('Next steps', n.next_steps, 'violet'); bullets('Caveats', n.caveats, 'teal'); }
    else { const sg = (o.signals || []).map(sigText).filter(Boolean); if (sg.length) { head('Signals from your data', 'violet'); bullets('', sg, 'violet'); } }
    if (o.stagnation.length) bullets('Possible plateaus', o.stagnation.map((p) => `${p.exercise}: ${p.note || `no estimated 1RM increase in ${p.daysSinceLastPr} days`}`), 'rose');
    const pages = d.pageCount; for (let i = 0; i < pages; i++) { d.use(i); d.line(M, 818, M + CW, 818, { color: LINE, w: 0.6 }); d.text(M, 831, 'General fitness information, not medical advice. All numbers are calculated from your Repwise logs.', { size: 7, color: MUTE }); d.text(M + CW, 831, `Page ${i + 1} of ${pages}`, { size: 7, color: MUTE, align: 'right' }); }
    d.save(`repwise-${S.period}-report-${cd.w.end}.pdf`);
  }

  /* ---------------- data loading and events ---------------- */
  async function load() {
    if (!window.RWai.loggedIn()) return draw();
    S.loading = true; S.err = ''; draw();
    try {
      const [st, ov, rp, ls, bd, ex] = await Promise.all([aiStatus(true), api('GET', '/progress/overview?period=' + S.period), api('GET', '/progress/reports?period=' + S.period), api('GET', '/progress/strength?limit=120'), api('GET', '/progress/metrics?kind=bodyweight').catch(() => ({ rows: [] })), S.exercises.length ? { exercises: null } : fetch('/api/exercises').then((r) => r.json())]);
      S.status = st; S.ov = ov; S.reports = rp.reports; S.lifts = ls.rows; S.body = bd.rows || []; if (ex.exercises) S.exercises = ex.exercises.map((x) => x.n || x.name).filter(Boolean);
      S.report = null; if (S.reports[0]) { try { S.report = (await api('GET', '/progress/reports/' + S.reports[0].id)).report; } catch { /* none */ } }
    } catch (e) { S.err = e.message; }
    S.loading = false; draw();
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-in]'); if (!b || !app() || !app().contains(b)) return; const k = b.dataset.in;
    if (k === 'period') { S.period = b.dataset.v; S.msg = ''; load(); }
    else if (k === 'morecharts') { S.moreCharts = !S.moreCharts; draw(); }
    else if (k === 'tab') { S.tab = b.dataset.v; draw(); }
    else if (k === 'pdf') { try { pdf(); } catch (er) { S.err = 'The PDF could not be built: ' + er.message; draw(); } }
    else if (k === 'analyze') {
      busy(b, true, 'Analysing…'); S.msg = '';
      try { const r = await api('POST', '/ai/progress/analyze', { period: S.period }); S.report = r.report; S.tab = 'report'; if (r.notice) S.msg = r.notice; if (r.usage && S.status) S.status.usage = r.usage; S.reports = (await api('GET', '/progress/reports?period=' + S.period)).reports; } catch (er) { S.err = er.message; }
      draw();
    } else if (k === 'view') { try { S.report = (await api('GET', '/progress/reports/' + b.dataset.id)).report; S.err = ''; } catch (er) { S.err = er.message; } draw(); }
    else if (k === 'rdel') { if (!confirm('Delete this report?')) return; try { await api('DELETE', '/progress/reports/' + b.dataset.id); if (S.report && S.report.id === +b.dataset.id) S.report = null; S.reports = S.reports.filter((r) => r.id !== +b.dataset.id); } catch (er) { S.err = er.message; } draw(); }
    else if (k === 'ldel') { try { await api('DELETE', '/progress/strength/' + b.dataset.id); load(); } catch (er) { S.err = er.message; draw(); } }
  });
  document.addEventListener('submit', async (e) => {
    const f = e.target; if (f.id !== 'liftForm' && f.id !== 'bodyForm') return; e.preventDefault();
    const fd = Object.fromEntries(new FormData(f)), msg = $(f.id === 'liftForm' ? 'liftMsg' : 'bodyMsg'), btn = f.querySelector('button[type=submit]'); busy(btn, true, 'Saving…');
    try {
      const t = window.RWai.todayIso();
      if (f.id === 'liftForm') await api('POST', '/progress/strength', { exercise: fd.exercise, weight_kg: +fd.weight_kg, reps: +fd.reps, sets: +fd.sets, d: t });
      else await api('POST', '/progress/metrics', { kind: fd.kind, value: +fd.value, d: t });
      await load(); const m2 = $(f.id === 'liftForm' ? 'liftMsg' : 'bodyMsg'); if (m2) m2.textContent = 'Saved.';
    } catch (er) { msg.textContent = er.message; msg.style.color = 'var(--hot)'; busy(btn, false); }
  });
  window.addEventListener('rw:page', () => { if (here()) load(); });
  window.addEventListener('rw:auth', () => { S.report = null; S.reports = []; S.ov = null; if (here()) load(); });
  if (here()) load();
})();
