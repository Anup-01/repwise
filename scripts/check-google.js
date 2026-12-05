// Verifies the Google connection end to end: creates a throw-away calendar event with a Meet room, reads it back, deletes it.
// Connect Google first from Admin > Coaching > Google Meet. Run:  npm run check:google
import { openDb } from '../src/db.js';
import { makeGoogle, newEventId, newRequestId } from '../src/google.js';

const db = openDb(), g = makeGoogle(db), st = g.status();
if (!st.configured) { console.error('Google is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and TOKEN_ENCRYPTION_KEY.'); process.exit(1); }
if (!st.connected) { console.error('Google is not connected yet. Sign in as an administrator, open Coaching > Google Meet and press Connect Google.'); process.exit(1); }
const id = newEventId(), start = new Date(Date.now() + 7 * 864e5).toISOString(), end = new Date(Date.now() + 7 * 864e5 + 15 * 60000).toISOString();
try {
  let r = await g.ensureMeet({ eventId: id, requestId: newRequestId(), start, end, duration: 15, focus: 'Connection test', ref: 'TEST' }, { member: { name: 'Repwise test', email: null }, coach: { name: 'Repwise', email: null } });
  for (let i = 0; i < 6 && r.state === 'pending'; i++) { await new Promise((ok) => setTimeout(ok, 2000)); r = await g.pollMeet(id); }
  console.log(r.state === 'created' ? `OK: Google created a Meet room (${r.url}) on calendar ${st.calendarId}. The test event was removed.` : `Google answered but no Meet link was created (state: ${r.state}). Check that Meet is enabled for the connected account.`);
  process.exitCode = r.state === 'created' ? 0 : 1;
} catch (e) { console.error('FAILED:', e.message); process.exitCode = 1; }
finally { await g.remove(id).catch(() => {}); db.close(); }
