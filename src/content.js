import { rid } from './util.js';

// YouTube: accept watch, share, embed and shorts links; keep only the 11-character video id.
export function ytId(url) {
  if (!url) return null;
  let u; try { u = new URL(String(url).trim()); } catch { return false; }
  const host = u.hostname.replace(/^(www|m)\./, ''); let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1);
  else if (['youtube.com', 'youtube-nocookie.com'].includes(host)) id = u.pathname === '/watch' ? u.searchParams.get('v') : (/^\/(embed|shorts|live)\/([\w-]{11})/.exec(u.pathname) || [])[2];
  return id && /^[\w-]{11}$/.test(id) ? id : false;
}

// Small, safe Markdown: headings, bold, italic, bullet lists, https links. Everything else is escaped.
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>')
  .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" rel="noopener nofollow" target="_blank">$1</a>');
export function renderMd(src) {
  return String(src || '').replace(/\r/g, '').split(/\n{2,}/).map((blk) => {
    const lines = blk.split('\n'), h = /^(#{1,3}) (.+)/.exec(blk);
    if (h) return `<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`;
    if (lines.every((l) => /^[-*] /.test(l))) return '<ul>' + lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('') + '</ul>';
    return blk.trim() ? `<p>${inline(lines.join(' '))}</p>` : '';
  }).join('\n');
}

// Meeting rooms: every confirmed session gets its own unguessable room on the configured Jitsi server.
// Zoom or Google Meet need their own API credentials; until then a trainer or admin can paste any link by hand.
export function meetingFor(base = process.env.MEETING_BASE || 'https://meet.jit.si') {
  return { url: `${base.replace(/\/$/, '')}/Repwise-${rid(8)}`, status: 'created' };
}
