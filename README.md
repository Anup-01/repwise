# Repwise: backend and website

One Node.js program serves the website, the API and the database. It has **no npm dependencies**: nothing to install.

## Run it
1. Install **Node 22.13 or newer** (`node -v`).
2. `cp .env.example .env` and set `SESSION_SECRET` (32+ random characters).
3. `npm start`, then open http://localhost:3000
4. `npm test` runs the 18 end-to-end tests (member API and admin area).
5. Create your first administrator (see **Admin area** below), then open http://localhost:3000/admin

With no Razorpay keys the server uses **mock payments** (development only, refused when `NODE_ENV=production`), so you can click through every payment screen without paying.

## What is in the box
| Folder | What it does |
|---|---|
| `public/index.html` | The website. `public/app-api.js` connects it to the API. |
| `src/app.js` | All API routes, validation, payments, security. |
| `src/db.js` | SQLite database tables, plus the 62 exercises and 4 coaches. |
| `src/payments.js` | Razorpay orders and signature checks. |
| `test/` | End-to-end tests. |

## API
| Method and path | What it does |
|---|---|
| `POST /api/auth/signup`, `/login`, `/logout` | Accounts. Passwords are salted scrypt hashes. The session is an HttpOnly cookie. |
| `GET /api/state` | Everything the dashboard needs for the signed-in user. |
| `POST /api/workouts`, `PATCH /api/workouts/:id`, `DELETE /api/workouts/:id`, `DELETE /api/workouts/day/:date` | Add, edit, remove. A date holds at most 1,440 minutes; dates run from one year back to one year ahead. |
| `PUT /api/goal` | Weekly goal, 10 to 3,000 minutes. |
| `PUT /api/plan`, `DELETE /api/plan` | Saved weekly plan (HTML is cleaned before it is stored). |
| `GET /api/exercises` | The exercise list (public). |
| `GET /api/exercises/demos` and `GET /media/demos/:file` | Demo videos, **only for active subscribers**. |
| `GET /api/coaches`, `PATCH /api/bookings/:id`, `DELETE /api/bookings/:id` | Coaches, reschedule, cancel. |
| `POST /api/payments/orders` then `POST /api/payments/verify` | Pay for a plan or a coaching session. |
| `POST /api/webhooks/razorpay` | Razorpay confirms payments here, even if the browser closes. |
| `POST /api/subscription/cancel`, `POST /api/newsletter`, `GET /healthz` | Cancel, newsletter signup, health check. |

## How payments stay safe
* The **server decides the price** (plan price, 10% member discount on coaching). The browser never sends an amount.
* A plan or session is delivered **only after payment is verified**: Razorpay's signature on checkout, or the signed webhook. Both paths are safe to run twice.
* Plans can only be **upgraded** (monthly, half-yearly, yearly). An upgrade is a full-price purchase and the new term starts today.
* If two people pay for the same coaching slot, the second payment is marked `needs_refund` in the `payments` table.

## Switch on real payments (Razorpay)
1. Create an account at razorpay.com and copy your **Key ID** and **Key Secret** into `.env`.
2. In the Razorpay dashboard add a webhook to `https://YOUR-DOMAIN/api/webhooks/razorpay` with events `payment.captured` and `order.paid`, choose a secret, and put it in `RAZORPAY_WEBHOOK_SECRET`.
3. Start with test-mode keys and test the full flow before using live keys.

## Demo videos
Put MP4 files in `private-media/demos/`, named after the exercise in lowercase with dashes: `push-up.mp4`, `goblet-squat.mp4`, `band-pull-apart.mp4`. Exercises without a file keep the placeholder panel. The files are never public: the server streams them only to logged-in, subscribed users.

## Deploying
* Needs a host that runs a long-lived Node 22 process and keeps a disk (Render, Railway, Fly.io, a VPS). Mount a persistent disk for `data/` and `private-media/`, and back up `data/repwise.db`.
* Set `NODE_ENV=production`, `SESSION_SECRET`, `APP_ORIGIN=https://your-domain`, `TRUST_PROXY=1` (behind a proxy), and serve over HTTPS.
* The database uses Node's built-in `node:sqlite`, which Node still labels experimental. For a busy site move to PostgreSQL: all queries are in `src/app.js` and `src/db.js`.
* Rate limits are held in memory, which is fine for one server. Use a shared store such as Redis if you run several.

## Foundation update (design system, new pages, account tools)
* **Design**: `public/base.css` (original styles) + `public/foundation.css` (dark, lime-accent design system; the Theme button still switches to light). Behaviour added in `public/foundation.js`.
* **Landing**: benefits, workout previews (admin templates, or sessions built from the library), coaching features, pricing incl. a Coaching card, FAQ. There is **no testimonials section on purpose**; add one only with real, permitted quotes.
* **Planner**: 7-day week with rest days, sets, reps, rest times and load guidance; the dashboard shows today's session from the saved plan.
* **Dashboard**: greeting, today's workout, weekly progress, streak, next coaching session, recent activity (above the existing charts).
* **Library**: difficulty filter, empty state, exercise details dialog. **Timer**: presets, validation, total time, keeps the screen awake.
* **Articles**: `/articles` and `/articles/<slug>` (search, categories, related). `npm run seed-articles` adds 4 optional starter articles; edit them in the admin area.
* **Account**: password reset (`POST /api/auth/forgot`, `/api/auth/reset`), profile (`PATCH /api/profile`), change password (`POST /api/auth/password`), all in the Account dialog.
* **Mobile**: bottom tab bar and a Menu sheet.

### Password-reset email
Set `RESEND_API_KEY` and `MAIL_FROM` (see `.env.example`). Without them, in development the reset link is printed in the server console; in production no email is sent. Set `APP_ORIGIN` so links use your domain. Reset tokens are random, expire after 1 hour, work once, are stored only as hashes, and sign the user out everywhere.

## Pages, coaching showcase and chat

**Dedicated pages.** Workout templates, coaching, pricing, the dashboard and messages each have their own address (`/templates`, `/coaching`, `/pricing`, `/dashboard`, `/messages`). The server sends the same page shell for each; `public/pages.js` shows the right section, keeps the Back button working and highlights the current link. Old `/#coaching` style links still work.

**Workout templates.** `/templates` opens with a "What to expect" video player and playlist, then shows templates four at a time with previous/next arrows (arrow keys and swipe also work). The four videos are short motion-graphic explainers in `public/videos/` (`expect-1.mp4` to `expect-4.mp4`, with `.jpg` posters). To use your own footage, replace those files or edit the `VIDEOS` list at the top of the templates section in `public/pages.js`.

**Coach pictures and bios.** The coaching page shows two coaches at a time, alternating picture and description, joined by a line. Pictures are illustrated placeholders in `public/img/coaches/<coach id>.svg`. To use a real photo, put an image at `public/img/coaches/<id>.jpg` and set the coach's `photo` column to `/img/coaches/<id>.jpg`, or to any `https://` address. Bios are the `bio` field on each coach.

**Chat between members and coaches.** People talk through the site only; neither side ever receives the other's email or phone number.
- A member and a coach can chat once the member has a paid session (confirmed, completed or no-show) with that coach. Unpaid, pending and cancelled bookings do not open a chat.
- The chat stays open for `CHAT_WINDOW_DAYS` (default 30) after the last session ends, then becomes read-only. A new session reopens it.
- A coach is the trainer account linked to a coach profile. Coaches see their clients' names only.
- Messages that contain a phone number or email address are refused, so people keep contact details private. Set `CHAT_BLOCK_CONTACTS=off` to allow them. The check catches numbers and addresses written in the usual way, not every way of spelling one out.
- **Live.** Each signed-in page keeps one Server-Sent Events connection open (`GET /api/chat/stream`). New messages, edits, deletes, read receipts ("Seen"), typing and online status reach the other person at once. If the stream drops, the page falls back to checking every few seconds and reconnects by itself. The hub is in memory, so it assumes one server process; with several, put a shared channel such as Redis pub/sub behind `send()` in `src/chat.js`. If you use a reverse proxy, turn off response buffering for `/api/chat/stream` (the server already sends `X-Accel-Buffering: no`).
- **Edit and delete.** A sender can edit their own message for `CHAT_EDIT_MINUTES` (default 60; 0 means no limit) while the chat is open; it shows "edited". A sender can delete their own message at any time; it disappears for both people and leaves "This message was deleted". The same contact-detail check applies to edits. Nobody can change anyone else's message, and edit history is not kept. Administrators cannot read conversations.
- The header shows an unread count.
- API: `GET /api/chat/stream`, `GET /api/chat/conversations`, `GET /api/chat/unread`, `GET` and `POST /api/chat/conversations/:id/messages`, `POST /api/chat/conversations/:id/read`, `POST /api/chat/conversations/:id/typing`, `PUT` and `DELETE /api/chat/messages/:id`. Someone who is not part of a conversation always gets "not found".

## Plan builder, categories, saved plans and the exercise library

**Pages.** The plan builder is at `/plan` and the exercise library at `/exercises`, alongside `/templates`, `/coaching`, `/pricing`, `/dashboard` and `/messages`. The home page is now a short landing page with the timer, calculators and links to each page.

**Categories.** Every one of the 360 exercises belongs to one or more of ten categories (Hypertrophy, Strength, Powerlifting, Calisthenics, Conditioning, Athletic performance, Core stability, Home fitness, General fitness, Mobility). They match the goals used by the workout templates. Rules live in `src/categories.js`; a migration fills them in for existing data and new exercises get them automatically. The admin exercise endpoints accept an optional `categories` list to override the automatic choice.

**Training splits.** `public/plan-engine.js` defines 13 splits (push/pull/legs, upper/lower, full body, one muscle a day, opposing pairs, leg and glute focus, squat/bench/deadlift/press, strength A/B, bodyweight push/pull/legs, conditioning circuits, power/strength/speed, core and stability, mobility flow). Each category offers the splits that suit it. The generator respects level and equipment, uses the category to choose exercises, and sets sets, reps and rest for the chosen goal. It has no page code, and `test/plan-engine.test.js` checks every category, split, day count and level against the real library.

**Building and saving plans.** "Generate for me" builds a plan from a category, split, days per week, level and equipment. "Build my own" starts empty: pick days, then add exercises with the picker. Both can be edited by hand (swap, move, remove, change sets, reps and rest), saved to the dashboard, and printed. A member can keep up to 12 saved plans and mark one as active; the active plan drives "Today's workout". API: `POST /api/training-plans`, `PUT` and `DELETE /api/training-plans/:id`, `POST /api/training-plans/:id/activate`. Saved plans come back in the normal account state as `plans`. Exercise names must exist in the library. Plans saved with the older single-plan tool still show on the dashboard as "Earlier plan".

**Exercise library.** Filter by category, muscle, equipment and level, or search. Four exercises show at a time with previous and next arrows (arrow keys and swipe also work). "Add to plan" puts an exercise into a custom plan draft.

## Dashboard

The dashboard is split into tabs: Overview, Training, Plans, Coaching and Billing (`/dashboard?tab=billing` links straight to one). `public/dashboard.js` arranges the cards the older dashboard code draws, so the numbers, charts and workout log are unchanged. Coaching shows upcoming and past sessions as cards with the coach, date, a live countdown, the video link and Reschedule, Cancel and Message actions. Billing shows the plan status, how much of the period has passed, renewal details, what the plan includes, totals, a payment table with receipts, and the billing terms.

## Not included yet
Welcome/receipt/newsletter/session-reminder emails, automatic refunds when a member cancels a paid session (needs your refund policy), account deletion, and per-exercise weight tracking (the planner gives load guidance, not logged weights).

# Admin area

Open `/admin`. Staff sign in with their normal Repwise email and password.

## First administrator
Public signup always creates a **member**. Staff accounts can only be created by someone with access to the server:

    ADMIN_PASSWORD='a-long-password-12+' npm run create-admin -- owner@example.com "Owner Name"

If the email already exists the account is promoted instead. After that, administrators change roles inside the admin area. Every role change signs that person out everywhere and is written to the audit log.

## Roles
| | Member | Trainer | Administrator |
|---|---|---|---|
| Use the website | yes | yes | yes |
| Admin area | no | own clients, own sessions, own profile | everything |
| Sees member emails and billing | no | no | yes |
| Overview, revenue, refunds, content, exports, audit log | no | no | yes |

Every `/api/admin/*` route checks the role **on the server**; the page hiding a button is never the protection. Trainers can only open members who are assigned to them or have booked with them. Administrator sessions older than 12 hours must sign in again. Suspending or deactivating an account, or changing its role, invalidates its sessions immediately.

## What each section does
* **Overview**: registered and new members; active, expired and cancelled plans; gross revenue, refunds and net revenue shown separately; session counts by status; membership growth, churn and retention; popular workouts; exercise demo plays. Every number is read from the database for the dates you choose.
* **Members**: search, filter, sort and page through members; profile with plan, subscription history, payments with provider references, coaching sessions and assigned trainer; change role; suspend, deactivate or reactivate (reason required); assign a trainer; grant a complimentary plan; cancel a plan.
* **Subscriptions**: all plans with status and provider references; renewals due; payments including failed ones; refunds through Razorpay.
* **Coaching**: sessions by date, trainer and status; confirm, complete, mark no-show, cancel, reschedule; meeting link and its status; trainer profiles with specialties, qualifications, price, availability and client assignments; double booking is impossible.
* **Content**: exercises with YouTube demo links, articles (draft, scheduled, published, with preview and publish checks), workout templates, plan descriptions.
* **Audit log**: who did what, when and from where. Passwords, tokens and card data are never written to it.

## How the numbers are defined
* **Gross revenue**: payments marked paid in the period (by payment date). **Refunds**: refunds the provider has processed (by refund date). **Net** = gross minus refunds. Complimentary plans and sessions are not revenue.
* **Active / expired / cancelled**: from the current subscription of each member. **Churn** = members who had an active plan at the start of the period and none at the end, divided by those active at the start. **Retention** = 1 minus churn. Both show "Not enough data" until some member has had an active plan.
* **Past due and trialing do not exist**: plans are prepaid fixed terms with no automatic renewal and no trials, so the admin area says "not applicable" instead of showing zeros. Add Razorpay Subscriptions if you want recurring billing; the status columns are ready for it.
* **Subscription history before this upgrade** is rebuilt from paid payments only. Cancellations made earlier have no timestamp.

## Payments and refunds
Payment status changes only after Razorpay's signature on checkout or a verified webhook. Add these webhook events in the Razorpay dashboard: `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`. Refunds started in the admin area call Razorpay; refunds made in the Razorpay dashboard are picked up by the webhook. Card details never touch this server.

## Exports
Members, subscriptions and coaching reports use the same filters as the tables. They contain ids and plan details but no names or emails; an administrator can choose "CSV with names and emails", which is recorded in the audit log. Cells that start with `=`, `+`, `-` or `@` are neutralised so spreadsheets cannot run them.

## Database changes
Migrations are in `src/migrations.js`, run automatically on start-up, each inside a transaction, and are recorded in `schema_migrations`. Existing data is kept: members stay members, old bookings become confirmed sessions, and the unique booking constraint becomes a rule that ignores cancelled sessions so a cancelled slot can be booked again. **Back up `data/repwise.db` before upgrading.** Migrations only move forward.

## Meeting links
Each confirmed session gets its own private room on `MEETING_BASE` (Jitsi, no account needed). Zoom and Google Meet need API credentials, so for those a trainer or admin pastes the link by hand and the status shows `manual`.

## Tests
`npm test` covers: public signup cannot create staff, every admin route returns 401 or 403 to the wrong user, trainer scoping, session revocation, role and status changes with audit entries, revenue, refunds and webhooks, coaching conflicts and availability, content rules, CSV safety and the upgrade of an old database.

## Payments, coaching bookings, Google Meet and email
See **docs/PAYMENTS_AND_COACHING.md** for the design, schema changes, provider setup (Razorpay, Google Cloud, Resend), policies, and exactly which parts are tested against local fakes versus still needing your credentials. Credential checks: `npm run check:razorpay`, `npm run check:google`, `npm run check:email -- you@example.com`.


## Repwise fitness content library

The persistent application database is seeded idempotently with the expanded fitness catalogue when the server opens it: 360 unique exercises (including more than 80 marked Advanced), 30 published articles with cover-image URLs across Fitness, Recovery, Nutrients, Supplements and Biomechanics, and 20 workout templates. Existing article slugs and template names are preserved so administrator edits are not overwritten.

To explicitly run the content seed against the configured database, use:

```bash
npm run seed-library
```

The exercise library shows 20 results per page, with numbered navigation and combined search/difficulty/equipment/muscle filters. The workout-template section expands each session to show the included exercises and default set/rep/rest guidance. Article cover images are loaded from Unsplash image URLs and require an internet connection in the browser.


## AI Coach (merged) and UI refresh

* The AI Coach, Progress insights, Nutrition and Workout generator pages are included (see `docs/AI_API.md`). There is no voice feature.
  Set `AI_PROVIDER` / `AI_API_KEY` / `AI_MODEL` in `.env`; `AI_PROVIDER=mock` works for local development only.
* The AI tables are migration 8 (migration 7 remains the chat edit/delete change).
* `public/theme.css` holds the colour palette and the redesigned plan builder, dashboard and booking calendar.
* Coaching sessions are shown and booked in Indian Standard Time (IST) only.
