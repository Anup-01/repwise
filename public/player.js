/* In-page exercise video player. One player for the whole site: it never opens a new tab.
   States: normal (centred), max (fills the window), mini (small, bottom-right, the page stays usable). Esc shrinks, then closes. */
(function () {
  let el = null, state = 'normal', cur = null;
  const ESC = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const IC = { min: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 19h14"/></svg>', max: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>', rest: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>', x: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>' };
  function media(v, title) {
    if (v.kind === 'yt') return `<iframe src="${ESC(v.src)}${v.src.includes('?') ? '&' : '?'}autoplay=1&rel=0&modestbranding=1&playsinline=1" title="${ESC(title)} demo" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    return `<video src="${ESC(v.src)}" controls autoplay playsinline preload="metadata"></video>`;
  }
  function set(s) { state = s; if (!el) return; el.dataset.state = s; el.querySelector('[data-pa=max]').innerHTML = s === 'max' ? IC.rest : IC.max; el.querySelector('[data-pa=max]').setAttribute('aria-label', s === 'max' ? 'Restore size' : 'Maximize'); el.querySelector('[data-pa=min]').setAttribute('aria-label', s === 'mini' ? 'Expand' : 'Minimize'); el.querySelector('[data-pa=min]').innerHTML = s === 'mini' ? IC.rest : IC.min; document.documentElement.classList.toggle('rwp-lock', s !== 'mini'); }
  function close() { if (!el) return; el.remove(); el = null; cur = null; document.documentElement.classList.remove('rwp-lock'); }
  function open(name) {
    const v = window.RWdemo && window.RWdemo(name); if (!v) { if (window.toast) toast('This demo is not available yet.'); return; }
    const d = document.getElementById('dlg'); if (d && d.open) d.close(); close(); cur = name;
    el = document.createElement('div'); el.id = 'rwPlayer'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', name + ' demo video');
    el.innerHTML = `<div class="rwp-back" data-pa="close"></div><div class="rwp-box"><div class="rwp-bar"><b>${ESC(name)}</b><span><button type="button" data-pa="min" aria-label="Minimize">${IC.min}</button><button type="button" data-pa="max" aria-label="Maximize">${IC.max}</button><button type="button" data-pa="close" aria-label="Close video">${IC.x}</button></span></div><div class="rwp-media">${media(v, name)}</div></div>`;
    document.body.appendChild(el); set('normal'); el.querySelector('[data-pa=close]+.rwp-box [data-pa=max]').focus();
    document.dispatchEvent(new CustomEvent('rw:play', { detail: name }));
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-pl]'); if (b) { e.preventDefault(); open(decodeURIComponent(b.dataset.pl)); return; }
    const a = e.target.closest && e.target.closest('#rwPlayer [data-pa]'); if (!a) return; const k = a.dataset.pa;
    if (k === 'close') close(); else if (k === 'max') set(state === 'max' ? 'normal' : 'max'); else if (k === 'min') set(state === 'mini' ? 'normal' : 'mini');
  });
  document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !el) return; e.preventDefault(); if (state === 'max') set('normal'); else close(); });
  window.RWplayer = { open, close };
})();
