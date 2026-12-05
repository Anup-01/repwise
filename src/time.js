// Time-zone helpers built on Intl, so there is no dependency. Instants are stored as UTC ISO strings;
// a coach's weekly slots ("7:00 PM") are wall-clock times in the coach's own zone and are converted here.
export const validTz = (tz) => { if (typeof tz !== 'string' || tz.length > 64) return false; try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };

// Offset of a zone from UTC, in minutes, at a given instant.
export function offsetMin(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000) / 60000;
}
export const parseLabel = (t) => { const m = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(t); if (!m) return null; let h = +m[1] % 12; if (m[3] === 'PM') h += 12; return { h, m: +m[2] }; };
// Wall-clock date ("2026-11-03") and label ("7:00 PM") in a zone -> UTC ISO instant.
export function localToUtc(date, label, tz) {
  const t = parseLabel(label); if (!t) return null; const [y, mo, d] = date.split('-').map(Number);
  let guess = Date.UTC(y, mo - 1, d, t.h, t.m); guess -= offsetMin(guess, tz) * 60000; guess = Date.UTC(y, mo - 1, d, t.h, t.m) - offsetMin(guess, tz) * 60000;
  return new Date(guess).toISOString();
}
// UTC ISO instant -> wall-clock date, weekday (0 = Sunday) and "7:00 PM" label in a zone.
export function localParts(iso, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  const h = +p.hour, label = `${h % 12 || 12}:${p.minute} ${h >= 12 ? 'PM' : 'AM'}`, date = `${p.year}-${p.month}-${p.day}`;
  return { date, label, weekday: new Date(date + 'T00:00:00Z').getUTCDay() };
}
// "Tue, 3 Nov 2026, 7:00 PM IST" for emails and screens.
export const fmtIn = (iso, tz) => new Intl.DateTimeFormat('en-IN', { timeZone: validTz(tz) ? tz : 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso));
export const addMin = (iso, n) => new Date(new Date(iso).getTime() + n * 60000).toISOString();
