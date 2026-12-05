# Subscriptions, coaching bookings, Google Meet and email

This document explains what was built, what each external service needs from you, what the automated tests do and do not prove, and how to take it to production.

## 1. What is real and what is not (read this first)

| Area | Implemented in code | Tested automatically | Verified against the real service |
|---|---|---|---|
| Razorpay orders, checkout verification, webhooks, refunds, subscriptions | Yes | Yes, against a **local fake Razorpay server** with correctly signed requests | **No.** Needs your Razorpay test keys. Run `npm run check:razorpay`, then a test-mode checkout |
| Google OAuth, Calendar events, Meet links | Yes | Yes, against a **local fake Google server** (token, events, conference states, errors) | **No.** Needs your Google Cloud client and a one-time consent. Run `npm run check:google` |
| Email (Resend) | Yes | Yes, against a **local fake email server** | **No.** Needs `RESEND_API_KEY` and a verified sender. Run `npm run check:email -- you@example.com` |
| Slot reservation, overlap prevention, cancel / reschedule / refund rules, reminders, outbox retries, entitlements, idempotency | Yes | Yes (these are Repwise's own logic) | n/a |

Passing tests mean Repwise handles the documented behaviour of these services correctly. They do **not** prove that your accounts are set up, that Razorpay or Google behave exactly as modelled, or that emails reach inboxes. Do the sandbox steps below before taking real money.

Without credentials nothing pretends to work: in production, payments return a clear 503, no Meet links are invented (sessions say "waiting for a link"), and email stays queued and retries.

## 2. Provider choice

**Razorpay** is used for payments: the business is in India (INR, UPI, cards, net banking), and the project already used it. All provider calls live in `src/payments.js` behind a small interface (`createOrder`, `createSubscription`, `cancelSubscription`, `refundPayment`, signature checks). Another provider (for example Stripe, if you sell abroad) means re-implementing that one file and the webhook mapping in `onWebhook()` in `src/app.js`.

In development with no keys a **mock** mode lets you click through the flow; it is disabled in production.

## 3. Schema changes (migration 4, automatic on start)

| Table / column | Purpose |
|---|---|
| `billing_plans` (new) | Configurable plans: name, tier (`pro` / `coaching`), months, price (paise), coaching discount %, optional Razorpay `provider_plan_id`, on-sale flag. Seeded from the old monthly / half-yearly / yearly plans with the same ids and prices, so existing members are unaffected |
| `subscriptions` + `provider_subscription_id`, `auto_renew`, `cancelled_at`, `past_due_since` | Subscription state and the provider link |
| `payments` + `provider_subscription_id`, `method`; unique index on `provider_payment_id` | Links charges to subscriptions; prevents the same provider payment being recorded twice |
| `webhook_events` (new) | One row per provider event id: duplicates are acknowledged and ignored; failed events can be retried |
| `services` (new) | Bookable services: name, length, price as % of the trainer's standard price. Seeded with the existing 45-minute session |
| `coaches.tz` | The time zone the trainer's weekly slots are set in (default `Asia/Kolkata`) |
| `bookings` + `service_id`, `start_at`, `end_at`, `duration_min`, `member_tz`, `hold_expires_at`, `calendar_event_id`, `conference_request_id`, `cal_op`, `meeting_attempts`, `meeting_next_at`, `meeting_error`, `amount_paise`, `booked_at` | Instants in UTC, slot holds, and the Google sync state. Old bookings are back-filled from their date and time (India) |
| `users` + `tz`, `notify_rem_24h`, `notify_rem_1h` | Time zone and reminder choices |
| `email_outbox` (new) | Every email: unique dedupe key, status, attempts, next attempt, last error |
| `integrations` (new) | Google connection. The refresh token is stored **encrypted** (AES-256-GCM); it is never returned by any API |

The migration is additive and keeps old columns (`d`, `t`) in sync, so the previous admin screens keep working.

## 4. Memberships

* Tiers: **Free**, **Pro** (monthly / half-yearly / annual out of the box) and **Coaching** (a higher tier an administrator can create). Admin > Subscriptions > *Billing plans* edits prices, periods, discounts and on-sale status. Price changes apply to new purchases only.
* **Entitlements are checked on the server** (`activeSub`): exercise demos and coaching discounts depend on a membership whose paid period has not ended. The browser cannot grant itself access.
* States: `pending` (checkout started, payment not confirmed), `active`, `past_due` (a renewal failed; access continues to the end of the paid period), `cancelled` (will not renew; access continues to the end of the paid period) and `expired`.
* **Prepaid plans** (no Razorpay plan id): one payment for a fixed term, no automatic renewal, renewable in the last `RENEW_WINDOW_DAYS` days (the new term starts where the old one ends).
* **Automatic renewal**: create a plan in the Razorpay dashboard with the same price and period, paste its `plan_...` id into the Repwise plan. Checkout then opens Razorpay's subscription window; renewals arrive as `subscription.charged` webhooks. Razorpay must have Subscriptions enabled on your account, and repeat card payments in India go through the bank's e-mandate approval (UPI AutoPay is also supported by Razorpay).
* **Never trusting the browser**: the checkout callback is only accepted when its signature verifies with your secret; webhooks are verified on the raw request body. Either path delivers the purchase, exactly once.
* **Cancellation terms** (shown in checkout, FAQ and the billing card): cancel any time; access continues to the end of the paid period; no refund of the unused part. Cancelling an automatic subscription tells Razorpay first; if Razorpay cannot be reached the membership is *not* marked cancelled (so we never say charges stopped when they have not).
* **Refunds**: administrators refund from Admin > Payments (existing screen; it can also cancel the plan or session). Coaching refunds are automatic, see below.
* **Billing history and receipts** appear on the member dashboard; `/api/receipts/<ref>` is a printable receipt for the owner (or an administrator). It states that it is a receipt, **not a GST tax invoice**. If you need GST invoices, add your GSTIN (`BUSINESS_GSTIN`) and have an accountant confirm the invoice format before relying on it.

## 5. Coaching bookings

* A member picks coach, service, a day and a slot. Slots are computed in the **trainer's** zone and shown in the **member's** zone (their saved zone, or the browser's).
* **Holds**: choosing "pay" reserves the slot for `BOOKING_HOLD_MINUTES`. Two people cannot hold the same slot, and a member cannot hold two overlapping sessions. Pressing pay twice reuses the same order. The hold is released when payment fails, or when it runs out.
* A session is **confirmed only when the payment is verified**. If the hold ran out and someone else took the slot, the late payment is refunded automatically.
* **Overlap**: sessions of any length are checked as time ranges (plus an optional buffer), not just start times.
* **Cancellation**: the member cancels from the dashboard; at least `CANCEL_WINDOW_HOURS` before the start they get a full automatic refund, later cancellations are not refunded automatically. Trainer or admin cancellations are always refunded in full. If the provider rejects a refund the booking is still cancelled, the failed refund is recorded and an administrator can retry it from Payments.
* **Rescheduling**: members may reschedule up to `RESCHEDULE_WINDOW_HOURS` before the start, at most `MAX_RESCHEDULES` times; staff can move any session. The calendar event and Meet link are kept; both people are emailed.
* **Status** is visible to the member (dashboard, sessions list) and to the trainer (Admin > Coaching > My sessions, including meeting status and a *Retry Google Meet* button).

## 6. Google Calendar and Meet

1. In the Google Cloud console create a project and enable the **Google Calendar API**.
2. Configure the OAuth consent screen. Repwise requests a single scope, `https://www.googleapis.com/auth/calendar.events`. (While the app is in "Testing" status, add the connecting account as a test user. Tokens for apps left in Testing expire after about 7 days; publish the app, or accept re-connecting weekly.)
3. Create an **OAuth client ID** of type *Web application* with the authorised redirect URI `https://YOUR-DOMAIN/api/google/callback` (or your `GOOGLE_REDIRECT_URI`).
4. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and a generated `TOKEN_ENCRYPTION_KEY` on the server, set `APP_ORIGIN`, restart.
5. Sign in as an administrator > Coaching > **Google Meet** > *Connect Google*, and approve. Then press *Test connection* (or run `npm run check:google`).
6. Optionally choose a different host calendar (the calendar id) in the same screen.

Prerequisites and notes:
* The connecting account must be able to create events on the host calendar. Meet must be enabled for that account (Workspace admin console > Apps > Google Meet). Personal Google accounts work too.
* Members' and trainers' emails are added as event **attendees** (so they can join without asking); Google sends no invitations (`sendUpdates=none`); Repwise sends its own emails.
* Only the server holds tokens. The refresh token is encrypted at rest; the access token lives in memory; no endpoint returns either.
* **Reliability**: each booking gets a stable event id and conference request id, saved *before* the first API call. A retry after a timeout or a lost reply finds the existing event (HTTP 409) instead of creating a second one. A Meet room that is still being prepared is polled. Temporary errors retry with growing delays (up to 8 attempts), then the booking shows "link failed" and staff can retry. If Google is not connected, or access was revoked, sessions wait ("waiting for a link") and are picked up as soon as you reconnect.
* **The meeting link is shown and emailed only after Google confirms it.** The confirmation email says the link will follow. Cancelling deletes the event; rescheduling moves it (the Meet link is unchanged).
* If you do not want Google, set `MEETING_PROVIDER=manual`; coaches paste a link per session in the admin area. `MEETING_PROVIDER=jitsi` restores the old generated `meet.jit.si` rooms, which are **not** confirmed by any API.

## 7. Email and reminders

* Transactional email through **Resend** (HTTP API): set `RESEND_API_KEY` and `MAIL_FROM` (verify your sending domain in Resend). Other providers: replace `src/mailer.js`.
* Sent: booking confirmation (member and trainer), payment receipts, video link ready, cancellation (with refund outcome), reschedule, 24-hour and 1-hour reminders, failed renewal, membership cancelled.
* **No duplicates**: each message has a unique key (for example `rem24:<booking>:<start>:<member>`), so retries and repeated job runs cannot send it twice.
* **Reminders** run from a background job every 30 seconds. A 24-hour reminder is skipped when the session was booked less than 24 hours ahead. Times are written in each person's own zone. Members can switch the two reminders off in Account settings; confirmations, receipts and schedule changes are always sent.
* **Failures**: a rejected message is retried with growing delays (1 min ... 1 h) and marked *failed* after 6 attempts; administrators see failed messages at `/api/admin/notifications/outbox`.
* The background job runs inside the web process. If you run several instances, run the job on one only (or accept that the unique keys make duplicates harmless).

## 8. Going live: checklist

1. Razorpay **test mode**: set keys and webhook secret; register the webhook URL and events (see `.env.example`); `npm run check:razorpay`; make a test purchase and a test session booking; confirm the webhook updates the database; try a refund and a cancellation.
2. If you want automatic renewal: create a test-mode plan, paste its id, subscribe, and watch for `subscription.charged` / `subscription.pending` events. **Confirm the field names in the payloads you actually receive** (`current_end`, `payment.entity.id`) because the handlers rely on them.
3. Google: complete section 6 and `npm run check:google`, then book a session and confirm the invite, the link and the emails.
4. Email: `npm run check:email -- you@example.com`; confirm delivery and that your domain passes SPF/DKIM in Resend.
5. Switch to **live** keys only after the above. Keep `NODE_ENV=production`, HTTPS, a long `SESSION_SECRET`, and back up `TOKEN_ENCRYPTION_KEY` with your database backups' secrets.
6. Have your accountant review receipts / GST invoicing and the cancellation and refund wording, and publish your own terms and privacy pages (none are included).

## 9. Tests

`npm test` runs 39 tests, including: forged and missing signatures, replayed webhooks, duplicate verification, failed and retried payments, renewal and past-due recovery, cancellation with provider errors, slot holds and expiry, double booking and overlap, late payments and automatic refunds, refund rules inside and outside the window, rescheduling limits, Google retries, lost replies, pending and refused conference requests, revoked access, reminders and preferences, email retries, ownership checks, and production mode with no credentials.
