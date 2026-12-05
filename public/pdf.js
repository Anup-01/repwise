/* Repwise PDF writer: a tiny, dependency-free PDF generator (A4, Helvetica) used for progress reports and workout plans.
   Everything is drawn as vector graphics, so charts stay sharp. Coordinates are in points with the origin at the top left. */
(function (root) {
  'use strict';
  // Helvetica advance widths for ASCII 32..126 (per 1000 em)
  const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  const MAP = { '–': 0x96, '—': 0x97, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '…': 0x85, '×': 0xd7, '·': 0xb7, '°': 0xb0, '≈': 0x7e, '→': 0x3e };
  const REPL = { '₹': 'Rs ', '▲': '+', '▼': '-', '✕': 'x', '≥': '>=', '≤': '<=' };

  const clean = (s) => String(s ?? '').replace(/[₹▲▼✕≥≤]/g, (c) => REPL[c]).replace(/\s+/g, ' ');
  const code = (ch) => { const c = ch.charCodeAt(0); if (c >= 32 && c < 127) return c; if (MAP[ch]) return MAP[ch]; if (c >= 0xa0 && c <= 0xff) return c; return 0x3f; };
  const width = (s, size, bold) => { let w = 0; for (const ch of clean(s)) { const c = code(ch); w += c >= 32 && c < 127 ? W[c - 32] : 556; } return (w * size * (bold ? 1.06 : 1)) / 1000; };
  const esc = (s) => { let o = ''; for (const ch of clean(s)) { const c = code(ch); o += c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : String.fromCharCode(c); } return o; };
  const rgb = (hex) => { const h = String(hex || '#000000').replace('#', ''), n = h.length === 3 ? h.replace(/./g, '$&$&') : h; return [0, 2, 4].map((i) => (parseInt(n.slice(i, i + 2), 16) / 255).toFixed(3)).join(' '); };
  const f = (n) => (Math.round(n * 100) / 100).toString();

  function create() {
    const PW = 595, PH = 842, pages = []; let cur = null;
    const d = {
      PW, PH,
      page() { cur = []; pages.push(cur); return d; },
      use(i) { cur = pages[i]; return d; },
      get pageCount() { return pages.length; },
      text(x, y, s, o = {}) { const size = o.size || 10, w = width(s, size, o.bold); let px = x; if (o.align === 'right') px = x - w; else if (o.align === 'center') px = x - w / 2; cur.push(`BT /${o.bold ? 'F2' : 'F1'} ${size} Tf ${rgb(o.color)} rg ${f(px)} ${f(PH - y)} Td (${esc(s)}) Tj ET`); return w; },
      width: (s, size, bold) => width(s, size, bold),
      wrap(s, maxW, size, bold) {
        const out = []; for (const para of String(s ?? '').split('\n')) {
          let line = ''; for (const word of clean(para).split(' ')) { const t = line ? line + ' ' + word : word; if (width(t, size, bold) > maxW && line) { out.push(line); line = word; } else line = t; }
          out.push(line);
        } return out;
      },
      rect(x, y, w, h, o = {}) { const r = Math.min(o.r || 0, w / 2, h / 2); const ops = []; if (o.fill) ops.push(`${rgb(o.fill)} rg`); if (o.stroke) ops.push(`${rgb(o.stroke)} RG ${f(o.lw || 1)} w`);
        const X = x, Y = PH - y - h; let p;
        if (r > 0) { const k = r * 0.5523; p = `${f(X + r)} ${f(Y)} m ${f(X + w - r)} ${f(Y)} l ${f(X + w - r + k)} ${f(Y)} ${f(X + w)} ${f(Y + r - k)} ${f(X + w)} ${f(Y + r)} c ${f(X + w)} ${f(Y + h - r)} l ${f(X + w)} ${f(Y + h - r + k)} ${f(X + w - r + k)} ${f(Y + h)} ${f(X + w - r)} ${f(Y + h)} c ${f(X + r)} ${f(Y + h)} l ${f(X + r - k)} ${f(Y + h)} ${f(X)} ${f(Y + h - r + k)} ${f(X)} ${f(Y + h - r)} c ${f(X)} ${f(Y + r)} l ${f(X)} ${f(Y + r - k)} ${f(X + r - k)} ${f(Y)} ${f(X + r)} ${f(Y)} c h`; }
        else p = `${f(X)} ${f(Y)} ${f(w)} ${f(h)} re`;
        cur.push(`q ${ops.join(' ')} ${p} ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'} Q`); return d; },
      line(x1, y1, x2, y2, o = {}) { cur.push(`q ${rgb(o.color || '#999999')} RG ${f(o.w || 1)} w ${o.dash ? `[${o.dash} ${o.dash}] 0 d` : ''} ${f(x1)} ${f(PH - y1)} m ${f(x2)} ${f(PH - y2)} l S Q`); return d; },
      poly(pts, o = {}) { if (pts.length < 2) return d; const path = pts.map((p, i) => `${f(p[0])} ${f(PH - p[1])} ${i ? 'l' : 'm'}`).join(' ');
        if (o.fill) cur.push(`q ${rgb(o.fill)} rg ${path} ${f(pts[pts.length - 1][0])} ${f(PH - o.base)} l ${f(pts[0][0])} ${f(PH - o.base)} l h f Q`);
        if (o.stroke) cur.push(`q ${rgb(o.stroke)} RG ${f(o.w || 2)} w 1 j 1 J ${path} S Q`); return d; },
      circle(cx, cy, r, o = {}) { const k = r * 0.5523, X = cx, Y = PH - cy; cur.push(`q ${o.fill ? rgb(o.fill) + ' rg' : ''} ${o.stroke ? rgb(o.stroke) + ' RG ' + f(o.w || 1) + ' w' : ''} ${f(X + r)} ${f(Y)} m ${f(X + r)} ${f(Y + k)} ${f(X + k)} ${f(Y + r)} ${f(X)} ${f(Y + r)} c ${f(X - k)} ${f(Y + r)} ${f(X - r)} ${f(Y + k)} ${f(X - r)} ${f(Y)} c ${f(X - r)} ${f(Y - k)} ${f(X - k)} ${f(Y - r)} ${f(X)} ${f(Y - r)} c ${f(X + k)} ${f(Y - r)} ${f(X + r)} ${f(Y - k)} ${f(X + r)} ${f(Y)} c ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'} Q`); return d; },
      // a ring segment from angle a0 to a1 (degrees, 0 = 12 o'clock, clockwise), drawn as a thick stroked arc
      arc(cx, cy, r, a0, a1, o = {}) {
        const pts = [], steps = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 6));
        for (let i = 0; i <= steps; i++) { const a = ((a0 + ((a1 - a0) * i) / steps - 90) * Math.PI) / 180; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
        cur.push(`q ${rgb(o.color)} RG ${f(o.w || 10)} w 0 J 0 j ${pts.map((p, i) => `${f(p[0])} ${f(PH - p[1])} ${i ? 'l' : 'm'}`).join(' ')} S Q`); return d;
      },
      build() {
        const objs = []; const add = (s) => { objs.push(s); return objs.length; };
        add('<< /Type /Catalog /Pages 2 0 R >>'); add(''); // 2 = pages, filled below
        add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
        add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
        const kids = [];
        for (const p of pages) { const body = p.join('\n'), c = add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`); kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${c} 0 R >>`)); }
        objs[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] >>`;
        let out = '%PDF-1.4\n', offs = [];
        objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
        const xr = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF`;
        const u = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) u[i] = out.charCodeAt(i) & 255; return u;
      },
      save(name) {
        const blob = new Blob([d.build()], { type: 'application/pdf' }), url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
      },
    };
    return d;
  }

  /* A simple document builder for text-and-table PDFs (workout plans, nutrition logs).
     spec: { title, subtitle, file, accent, blocks: [ {type:'h', t, c} | {type:'p', t} | {type:'tiles', items:[[label, value, colour]]} | {type:'table', head:[..], cols:[widthFractions], rows:[[..]], c} | {type:'bullets', items:[..], c} ] } */
  const HEX = { amber: '#f59e0b', violet: '#6d5ef0', teal: '#0f9f90', sky: '#1e88d6', rose: '#e0446a', green: '#12a37a' };
  const tint = (hex, a) => { const n = hex.replace('#', ''), c = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16)); return '#' + c.map((x) => Math.round(255 - (255 - x) * a).toString(16).padStart(2, '0')).join(''); };
  function fit(s, maxW, size, bold) { s = clean(s); if (width(s, size, bold) <= maxW) return s; while (s.length > 1 && width(s + '...', size, bold) > maxW) s = s.slice(0, -1); return s + '...'; }
  function document_(spec) {
    const d = create(), M = 40, CW = 515, INK = '#1b1f2a', MUTE = '#667085', LINE = '#e4e7ec', acc = spec.accent || '#2d2a8c'; let y = 0;
    const first = () => { d.page(); d.rect(0, 0, 595, 96, { fill: acc }); d.rect(0, 96, 595, 4, { fill: HEX.amber }); d.text(M, 50, spec.title, { size: 22, bold: true, color: '#ffffff' }); if (spec.subtitle) d.text(M, 72, spec.subtitle, { size: 10.5, color: '#e6e4ff' }); d.text(555, 50, 'repwise', { size: 17, bold: true, color: '#ffffff', align: 'right' }); y = 122; };
    const next = () => { d.page(); d.rect(0, 0, 595, 6, { fill: acc }); d.text(M, 30, spec.title, { size: 9, color: MUTE }); d.text(555, 30, 'repwise', { size: 9, bold: true, color: MUTE, align: 'right' }); y = 54; };
    const need = (h) => { if (y + h > 800) next(); };
    first();
    for (const b of spec.blocks || []) {
      if (b.type === 'h') { need(44); d.rect(M, y, 4, 15, { fill: HEX[b.c] || acc }); d.text(M + 12, y + 12, b.t, { size: 13, bold: true, color: INK }); if (b.r) d.text(M + CW, y + 12, b.r, { size: 9, color: MUTE, align: 'right' }); y += 32; }
      else if (b.type === 'p') { for (const ln of d.wrap(b.t, CW - 8, 9.5)) { need(15); d.text(M + 4, y, ln, { size: 9.5, color: b.color || INK }); y += 14; } y += 4; }
      else if (b.type === 'tiles') { need(70); const n = b.items.length, w = (CW - (n - 1) * 8) / n; b.items.forEach(([l, val, c], i) => { const x = M + i * (w + 8), col = HEX[c] || acc; d.rect(x, y, w, 56, { fill: tint(col, 0.12), stroke: tint(col, 0.45), r: 8 }); d.rect(x, y + 10, 3, 36, { fill: col }); d.text(x + 12, y + 18, l, { size: 7.5, color: MUTE }); d.text(x + 12, y + 40, val, { size: 15, bold: true, color: col }); }); y += 72; }
      else if (b.type === 'table') {
        const xs = []; let acx = M + 8; for (const f of b.cols) { xs.push(acx); acx += f * (CW - 16); }
        const row = (cells, hd, i) => { need(22); if (hd) d.rect(M, y - 13, CW, 21, { fill: tint(HEX[b.c] || acc, 0.16), r: 4 }); else if (i % 2 === 0) d.rect(M, y - 13, CW, 21, { fill: '#f7f8fa', r: 4 }); cells.forEach((c, k) => { const w = b.cols[k] * (CW - 16) - 8, right = b.align && b.align[k] === 'right'; d.text(right ? xs[k] + w : xs[k], y + 1, fit(c, w, 9, hd || k === 0), { size: 9, bold: hd || k === 0, color: hd ? INK : k === 0 ? INK : '#344054', align: right ? 'right' : 'left' }); }); y += 21; };
        if (b.head) row(b.head, true, 0); b.rows.forEach((r, i) => row(r, false, i)); y += 10;
      }
      else if (b.type === 'bullets') { for (const it of b.items) { const L = d.wrap(it, CW - 28, 9.5); L.forEach((ln, i) => { need(15); if (i === 0) d.circle(M + 10, y - 3, 1.7, { fill: HEX[b.c] || acc }); d.text(M + 20, y, ln, { size: 9.5, color: INK }); y += 14; }); y += 2; } y += 6; }
    }
    const n = d.pageCount; for (let i = 0; i < n; i++) { d.use(i); d.line(M, 818, M + CW, 818, { color: LINE, w: 0.6 }); d.text(M, 831, spec.footer || 'General fitness information, not medical advice.', { size: 7, color: MUTE }); d.text(M + CW, 831, `Page ${i + 1} of ${n}`, { size: 7, color: MUTE, align: 'right' }); }
    return d;
  }
  const api = { create, width, document: document_ };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RWpdf = api;
})(typeof window !== 'undefined' ? window : globalThis);
