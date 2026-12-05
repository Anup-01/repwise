// Background work: release unpaid slot holds, create/update/delete Google Calendar events, queue session reminders and deliver email.
// runOnce() is safe to call at any time (overlapping runs are skipped) and takes the clock as an argument so tests can move time.
export function makeJobs({ coaching, outbox }) {
  let running = false, timer = null, auto = false;
  async function runOnce(now = new Date()) {
    if (running) return false; running = true;
    try { coaching.sweepHolds(now.toISOString()); await coaching.processCalendar(now); coaching.processReminders(now); await outbox.flush(now); }
    catch (e) { console.error('Background job failed:', e.message); }
    finally { running = false; }
    return true;
  }
  // Called by the server after a payment or a booking change so people do not wait for the next tick.
  const kick = () => { if (auto) setImmediate(() => runOnce()); };
  function start(everyMs = 30000) { auto = true; timer = setInterval(() => runOnce(), everyMs); timer.unref(); setTimeout(() => runOnce(), 2000).unref(); }
  const stop = () => { auto = false; if (timer) clearInterval(timer); };
  return { runOnce, kick, start, stop };
}
