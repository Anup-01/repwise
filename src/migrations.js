// Versioned, one-way migrations. Each runs once inside a transaction and is recorded in schema_migrations.
// Version 1 is the original schema (created by openDb), so existing databases upgrade in place and keep their data.
import { localToUtc, addMin } from './time.js';
import { norm, guessDiet } from './food-import.js';
const has = (db, t, c) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c);
const add = (db, t, c, def) => { if (!has(db, t, c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };

const PLAN_CONTENT = [
  ['free', 'Free', 'Everything you need to start training.', ['Weekly plan builder', '62 exercises with written how-to', 'Calculators', 'Dashboard and workout log']],
  ['monthly', 'Premium monthly', 'Full access, billed for one month at a time.', ['Everything in Free', 'All exercise demos unlocked', '10% off coaching sessions']],
  ['half-yearly', 'Premium half-yearly', 'Six months of Premium at a lower monthly cost.', ['Everything in Premium monthly', 'Save about 17% over monthly']],
  ['yearly', 'Premium yearly', 'Twelve months of Premium at the best price.', ['Everything in Premium monthly', 'Save about 33% over monthly']],
];

export const MIGRATIONS = [
  { v: 1, name: 'baseline schema', up() {} },
  {
    v: 2, name: 'roles, audit log, refunds, coaching management, content',
    up(db) {
      // Accounts: role, status, session revocation counter, assigned trainer
      add(db, 'users', 'role', "TEXT NOT NULL DEFAULT 'member'");
      add(db, 'users', 'status', "TEXT NOT NULL DEFAULT 'active'");
      add(db, 'users', 'status_reason', 'TEXT');
      add(db, 'users', 'token_version', 'INTEGER NOT NULL DEFAULT 0');
      add(db, 'users', 'trainer_id', 'TEXT');
      add(db, 'users', 'last_login_at', 'TEXT');
      db.exec(`
CREATE TRIGGER IF NOT EXISTS users_role_ins BEFORE INSERT ON users WHEN NEW.role NOT IN ('member','trainer','admin') BEGIN SELECT RAISE(ABORT,'invalid role'); END;
CREATE TRIGGER IF NOT EXISTS users_role_upd BEFORE UPDATE OF role ON users WHEN NEW.role NOT IN ('member','trainer','admin') BEGIN SELECT RAISE(ABORT,'invalid role'); END;
CREATE TRIGGER IF NOT EXISTS users_status_ins BEFORE INSERT ON users WHEN NEW.status NOT IN ('active','suspended','deactivated') BEGIN SELECT RAISE(ABORT,'invalid status'); END;
CREATE TRIGGER IF NOT EXISTS users_status_upd BEFORE UPDATE OF status ON users WHEN NEW.status NOT IN ('active','suspended','deactivated') BEGIN SELECT RAISE(ABORT,'invalid status'); END;
CREATE INDEX IF NOT EXISTS users_created ON users(created_at);`);
      // Payments and refunds
      add(db, 'payments', 'provider_payment_id', 'TEXT'); add(db, 'payments', 'failed_at', 'TEXT'); add(db, 'payments', 'failure_reason', 'TEXT');
      add(db, 'subscriptions', 'source', "TEXT NOT NULL DEFAULT 'payment'");
      db.exec(`
CREATE INDEX IF NOT EXISTS payments_paid ON payments(paid_at);
CREATE INDEX IF NOT EXISTS payments_user ON payments(user_id);
CREATE TABLE IF NOT EXISTS refunds(id INTEGER PRIMARY KEY, payment_id INTEGER NOT NULL REFERENCES payments(id), provider_refund_id TEXT UNIQUE, amount INTEGER NOT NULL,
  reason TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','processed','failed')), actor_id INTEGER, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS subscription_events(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, type TEXT NOT NULL,
  plan TEXT, at TEXT NOT NULL, starts_at TEXT, expires_at TEXT, amount INTEGER, payment_id INTEGER, actor_id INTEGER, note TEXT);
CREATE INDEX IF NOT EXISTS sub_events_user ON subscription_events(user_id);`);
      // History for subscriptions bought before this migration is rebuilt from paid payments only
      db.exec(`INSERT INTO subscription_events(user_id,type,plan,at,starts_at,expires_at,amount,payment_id)
        SELECT p.user_id,'purchase',json_extract(p.meta,'$.plan'),p.paid_at,p.paid_at,
          strftime('%Y-%m-%dT%H:%M:%fZ',p.paid_at,'+'||(CASE json_extract(p.meta,'$.plan') WHEN 'monthly' THEN 1 WHEN 'half-yearly' THEN 6 ELSE 12 END)||' months'),p.amount,p.id
        FROM payments p WHERE p.kind='subscription' AND p.status='paid' AND p.paid_at IS NOT NULL`);
      // Coaching
      add(db, 'coaches', 'bio', "TEXT NOT NULL DEFAULT ''"); add(db, 'coaches', 'qualifications', "TEXT NOT NULL DEFAULT ''");
      add(db, 'coaches', 'active', 'INTEGER NOT NULL DEFAULT 1'); add(db, 'coaches', 'user_id', 'INTEGER');
      db.exec('CREATE TABLE IF NOT EXISTS coach_availability(coach_id TEXT NOT NULL REFERENCES coaches(id) ON DELETE CASCADE, weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6), slot TEXT NOT NULL, PRIMARY KEY(coach_id,weekday,slot));');
      if (!has(db, 'bookings', 'status')) db.exec(`
CREATE TABLE bookings_new(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, coach_id TEXT NOT NULL REFERENCES coaches(id),
  d TEXT NOT NULL, t TEXT NOT NULL, g TEXT NOT NULL, paid TEXT NOT NULL, ref TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('pending','confirmed','completed','no_show','cancelled')), rescheduled_count INTEGER NOT NULL DEFAULT 0,
  meeting_url TEXT, meeting_status TEXT NOT NULL DEFAULT 'pending' CHECK(meeting_status IN ('pending','created','manual','failed')),
  cancel_reason TEXT, cancelled_at TEXT, completed_at TEXT, payment_id INTEGER);
INSERT INTO bookings_new(id,user_id,coach_id,d,t,g,paid,ref,created_at) SELECT id,user_id,coach_id,d,t,g,paid,ref,created_at FROM bookings;
DROP TABLE bookings; ALTER TABLE bookings_new RENAME TO bookings;
CREATE UNIQUE INDEX bookings_slot ON bookings(coach_id,d,t) WHERE status<>'cancelled';
CREATE INDEX bookings_d ON bookings(d); CREATE INDEX bookings_user ON bookings(user_id);`);
      // Content
      add(db, 'exercises', 'youtube_id', 'TEXT'); add(db, 'exercises', 'updated_at', 'TEXT');
      db.exec(`
CREATE TABLE IF NOT EXISTS exercise_events(id INTEGER PRIMARY KEY, exercise_id INTEGER NOT NULL REFERENCES exercises(id) ON DELETE CASCADE, user_id INTEGER, kind TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS exercise_events_at ON exercise_events(at);
CREATE TABLE IF NOT EXISTS articles(id INTEGER PRIMARY KEY, title TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, body TEXT NOT NULL, category TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]', cover_image TEXT NOT NULL DEFAULT '', author_id INTEGER REFERENCES users(id), status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
  published_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS workout_templates(id INTEGER PRIMARY KEY, name TEXT NOT NULL, level TEXT NOT NULL, goal TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  days TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS plan_content(plan_id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, features TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), actor_id INTEGER, actor_role TEXT,
  action TEXT NOT NULL, target_type TEXT, target_id TEXT, details TEXT NOT NULL DEFAULT '{}', ip TEXT);
CREATE INDEX IF NOT EXISTS audit_at ON audit_log(at); CREATE INDEX IF NOT EXISTS audit_action ON audit_log(action);`);
      const ip = db.prepare('INSERT OR IGNORE INTO plan_content(plan_id,title,description,features) VALUES(?,?,?,?)');
      for (const [id, t, d, f] of PLAN_CONTENT) ip.run(id, t, d, JSON.stringify(f));
    },
  },
  {
    v: 3, name: 'password reset tokens',
    up(db) {
      // Only a SHA-256 hash of the token is stored, so a leaked database cannot be used to reset passwords.
      db.exec(`
CREATE TABLE IF NOT EXISTS password_resets(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS password_resets_user ON password_resets(user_id);`);
    },
  },
  {
    v: 4, name: 'billing plans, subscription states, webhook log, slot-safe bookings, calendar sync, email outbox',
    up(db) {
      // ---- billing: a configurable plan catalogue. Ids match the old hard-coded plans, so existing subscribers keep working.
      db.exec(`
CREATE TABLE IF NOT EXISTS billing_plans(id TEXT PRIMARY KEY, name TEXT NOT NULL, tier TEXT NOT NULL CHECK(tier IN ('pro','coaching')), months INTEGER NOT NULL CHECK(months BETWEEN 1 AND 24),
  price_paise INTEGER NOT NULL CHECK(price_paise>0), coaching_discount_pct INTEGER NOT NULL DEFAULT 10 CHECK(coaching_discount_pct BETWEEN 0 AND 100),
  provider_plan_id TEXT, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS webhook_events(event_id TEXT PRIMARY KEY, provider TEXT NOT NULL, type TEXT NOT NULL, received_at TEXT NOT NULL, processed_at TEXT, outcome TEXT NOT NULL DEFAULT 'received', error TEXT);`);
      const ip = db.prepare('INSERT OR IGNORE INTO billing_plans(id,name,tier,months,price_paise,coaching_discount_pct,sort) VALUES(?,?,?,?,?,?,?)');
      ip.run('monthly', 'Pro monthly', 'pro', 1, 49900, 10, 1); ip.run('half-yearly', 'Pro half-yearly', 'pro', 6, 249900, 10, 2); ip.run('yearly', 'Pro yearly', 'pro', 12, 399900, 10, 3);
      add(db, 'subscriptions', 'provider_subscription_id', 'TEXT'); add(db, 'subscriptions', 'auto_renew', 'INTEGER NOT NULL DEFAULT 0');
      add(db, 'subscriptions', 'cancelled_at', 'TEXT'); add(db, 'subscriptions', 'past_due_since', 'TEXT');
      add(db, 'payments', 'provider_subscription_id', 'TEXT'); add(db, 'payments', 'method', 'TEXT');
      db.exec('CREATE INDEX IF NOT EXISTS payments_sub ON payments(provider_subscription_id); CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_pay ON payments(provider_payment_id) WHERE provider_payment_id IS NOT NULL;');
      // ---- coaching: services, coach time zone, instants for every booking
      db.exec(`CREATE TABLE IF NOT EXISTS services(id TEXT PRIMARY KEY, name TEXT NOT NULL, duration_min INTEGER NOT NULL CHECK(duration_min BETWEEN 15 AND 180), price_pct INTEGER NOT NULL DEFAULT 100 CHECK(price_pct BETWEEN 1 AND 500), active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);`);
      db.prepare('INSERT OR IGNORE INTO services(id,name,duration_min,price_pct,sort) VALUES(?,?,?,?,?)').run('session-45', '1-to-1 coaching session', 45, 100, 1);
      add(db, 'coaches', 'tz', "TEXT NOT NULL DEFAULT 'Asia/Kolkata'");
      for (const [c, d] of [['service_id', "TEXT NOT NULL DEFAULT 'session-45'"], ['start_at', 'TEXT'], ['end_at', 'TEXT'], ['duration_min', 'INTEGER NOT NULL DEFAULT 45'], ['member_tz', 'TEXT'], ['hold_expires_at', 'TEXT'],
        ['calendar_event_id', 'TEXT'], ['conference_request_id', 'TEXT'], ['cal_op', 'TEXT'], ['meeting_attempts', 'INTEGER NOT NULL DEFAULT 0'], ['meeting_next_at', 'TEXT'], ['meeting_error', 'TEXT'], ['amount_paise', 'INTEGER'], ['booked_at', 'TEXT']]) add(db, 'bookings', c, d);
      for (const b of db.prepare('SELECT id,d,t FROM bookings WHERE start_at IS NULL').all()) { // existing sessions were booked in the coach's local time (India)
        const st = localToUtc(b.d, b.t, 'Asia/Kolkata'); if (st) db.prepare('UPDATE bookings SET start_at=?,end_at=? WHERE id=?').run(st, addMin(st, 45), b.id);
      }
      db.exec(`CREATE INDEX IF NOT EXISTS bookings_start ON bookings(coach_id,start_at); CREATE INDEX IF NOT EXISTS bookings_calop ON bookings(cal_op) WHERE cal_op IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS bookings_conf_req ON bookings(conference_request_id) WHERE conference_request_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS bookings_cal_event ON bookings(calendar_event_id) WHERE calendar_event_id IS NOT NULL;`);
      db.exec(`UPDATE plan_content SET title=REPLACE(title,'Premium','Pro') WHERE title LIKE 'Premium %'`); // the paid tier is now called Pro
      // ---- people: time zone and notification choices
      add(db, 'users', 'tz', 'TEXT'); add(db, 'users', 'notify_rem_24h', 'INTEGER NOT NULL DEFAULT 1'); add(db, 'users', 'notify_rem_1h', 'INTEGER NOT NULL DEFAULT 1');
      // ---- email outbox: one row per message, a unique dedupe key stops duplicates, failures retry with back-off
      db.exec(`CREATE TABLE IF NOT EXISTS email_outbox(id INTEGER PRIMARY KEY, dedupe_key TEXT NOT NULL UNIQUE, user_id INTEGER, to_email TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed','skipped')), attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT, last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), sent_at TEXT);
CREATE INDEX IF NOT EXISTS outbox_due ON email_outbox(status,next_attempt_at);`);
      // ---- Google: the refresh token is stored encrypted (AES-256-GCM); it never leaves the server
      db.exec(`CREATE TABLE IF NOT EXISTS integrations(provider TEXT PRIMARY KEY, status TEXT NOT NULL, account_label TEXT, enc_refresh_token TEXT, scope TEXT, calendar_id TEXT,
  connected_by INTEGER, connected_at TEXT, last_error TEXT);`);
    },
  },
  {
    v: 5, name: 'coach profiles (bio, photo) and member-trainer chat',
    up(db) {
      add(db, 'coaches', 'photo', "TEXT NOT NULL DEFAULT ''");
      // Short public bios for the four starter coaches. Only filled in where an administrator has not written one.
      const BIOS = {
        a: 'Aarav builds strength the patient way: clear technique, steady progress and programmes you can follow on a busy week. He works with first-time lifters and people returning to the barbell.',
        b: 'Simran helps people lose fat without living in the gym. Her sessions are built around home workouts, simple habits and plans that survive travel, work and festivals.',
        c: 'Rohan specialises in getting people moving well again. He pairs mobility work with careful loading so you can come back from injury, fix your form and train with confidence.',
        d: 'Priya teaches yoga and flexibility for people who sit all day. Expect posture work, gentle strength and short routines that ease back and neck tension.',
      };
      for (const [id, bio] of Object.entries(BIOS)) db.prepare("UPDATE coaches SET bio=? WHERE id=? AND bio=''").run(bio, id);
      db.exec(`
CREATE TABLE IF NOT EXISTS conversations(id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, coach_id TEXT NOT NULL REFERENCES coaches(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), last_message_at TEXT, UNIQUE(member_id, coach_id));
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), read_at TEXT);
CREATE INDEX IF NOT EXISTS messages_conv ON messages(conversation_id,id);
CREATE INDEX IF NOT EXISTS conversations_coach ON conversations(coach_id);`);
    },
  },
  {
    v: 6, name: 'exercise categories and saved plans',
    up(db) {
      add(db, 'exercises', 'categories', "TEXT NOT NULL DEFAULT '[]'");
      db.exec(`
CREATE TABLE IF NOT EXISTS saved_plans(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'generated',
  category TEXT NOT NULL DEFAULT '', data TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS saved_plans_user ON saved_plans(user_id);`);
    },
  },
  {
    v: 7, name: 'chat: edit and delete messages',
    up(db) {
      // Rebuild the table so a deleted message can keep an empty body, and add the edit and delete stamps.
      db.exec(`
CREATE TABLE messages_new(id INTEGER PRIMARY KEY, conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK(length(body)<=2000), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), read_at TEXT, edited_at TEXT, deleted_at TEXT);
INSERT INTO messages_new(id,conversation_id,sender_id,body,created_at,read_at) SELECT id,conversation_id,sender_id,body,created_at,read_at FROM messages;
DROP TABLE messages;
ALTER TABLE messages_new RENAME TO messages;
CREATE INDEX IF NOT EXISTS messages_conv ON messages(conversation_id,id);`);
    },
  },
  {
    v: 8, name: 'AI ecosystem: fitness profile, AI conversations and usage, nutrition, strength and progress tracking, plan approval',
    up(db) {
      // Everything here is additive. No existing table is rebuilt and no existing row is touched.
      db.exec(`
CREATE TABLE IF NOT EXISTS fitness_profiles(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, experience TEXT, goal TEXT, days_per_week INTEGER, session_min INTEGER,
  equipment TEXT NOT NULL DEFAULT '[]', preferences TEXT NOT NULL DEFAULT '', restrictions TEXT NOT NULL DEFAULT '', diet TEXT, age INTEGER, sex TEXT, height_cm REAL, weight_kg REAL, activity TEXT,
  ai_personalize INTEGER NOT NULL DEFAULT 1, updated_at TEXT);

CREATE TABLE IF NOT EXISTS ai_conversations(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL DEFAULT 'New conversation', feature TEXT NOT NULL DEFAULT 'coach',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS ai_conv_user ON ai_conversations(user_id, updated_at);
CREATE TABLE IF NOT EXISTS ai_messages(id INTEGER PRIMARY KEY, conversation_id INTEGER NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE, role TEXT NOT NULL CHECK(role IN ('user','assistant')),
  content TEXT NOT NULL, meta TEXT NOT NULL DEFAULT '{}', prompt_version TEXT, model TEXT, tokens_in INTEGER, tokens_out INTEGER, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS ai_msg_conv ON ai_messages(conversation_id, id);
-- One row per AI request. Content is never stored here, only counts, so usage can be audited without reading anyone's conversations.
CREATE TABLE IF NOT EXISTS ai_usage(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, feature TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('reserved','ok','error','blocked')), provider TEXT, model TEXT, prompt_version TEXT, tokens_in INTEGER NOT NULL DEFAULT 0, tokens_out INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER, error TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS ai_usage_user_day ON ai_usage(user_id, day); CREATE INDEX IF NOT EXISTS ai_usage_day ON ai_usage(day);
CREATE TABLE IF NOT EXISTS ai_jobs(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('queued','running','done','failed')),
  input TEXT NOT NULL DEFAULT '{}', result_ref TEXT, error TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), started_at TEXT, finished_at TEXT);
CREATE INDEX IF NOT EXISTS ai_jobs_user ON ai_jobs(user_id, kind, created_at);

CREATE TABLE IF NOT EXISTS nutrition_targets(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, kcal INTEGER NOT NULL CHECK(kcal BETWEEN 800 AND 8000),
  protein_g INTEGER NOT NULL CHECK(protein_g BETWEEN 0 AND 500), carbs_g INTEGER NOT NULL CHECK(carbs_g BETWEEN 0 AND 1000), fat_g INTEGER NOT NULL CHECK(fat_g BETWEEN 0 AND 400),
  method TEXT NOT NULL DEFAULT 'manual', updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
-- Nutrient values are per 100 g. basis: reference = typical published values (shared), user = typed in by a member (private), estimate = AI estimate kept by a member (private, labelled).
CREATE TABLE IF NOT EXISTS food_items(id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, serving_name TEXT NOT NULL DEFAULT '100 g', serving_g REAL NOT NULL DEFAULT 100 CHECK(serving_g>0 AND serving_g<=2000),
  kcal REAL NOT NULL CHECK(kcal>=0 AND kcal<=900), protein REAL NOT NULL CHECK(protein>=0 AND protein<=100), carbs REAL NOT NULL CHECK(carbs>=0 AND carbs<=100), fat REAL NOT NULL CHECK(fat>=0 AND fat<=100), fiber REAL NOT NULL DEFAULT 0,
  basis TEXT NOT NULL DEFAULT 'reference' CHECK(basis IN ('reference','user','estimate')), source TEXT NOT NULL DEFAULT '', owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE UNIQUE INDEX IF NOT EXISTS food_owner_name ON food_items(COALESCE(owner_id,0), lower(name)); CREATE INDEX IF NOT EXISTS food_cat ON food_items(category);
CREATE TABLE IF NOT EXISTS meal_logs(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, d TEXT NOT NULL, meal TEXT NOT NULL CHECK(meal IN ('breakfast','lunch','dinner','snack')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE(user_id, d, meal));
CREATE INDEX IF NOT EXISTS meal_logs_user_d ON meal_logs(user_id, d);
-- Macros are copied onto each item when it is logged, so later edits to the food list never change someone's history.
CREATE TABLE IF NOT EXISTS meal_log_items(id INTEGER PRIMARY KEY, meal_log_id INTEGER NOT NULL REFERENCES meal_logs(id) ON DELETE CASCADE, food_id INTEGER REFERENCES food_items(id) ON DELETE SET NULL,
  name TEXT NOT NULL, grams REAL NOT NULL CHECK(grams>0 AND grams<=5000), kcal REAL NOT NULL, protein REAL NOT NULL, carbs REAL NOT NULL, fat REAL NOT NULL, basis TEXT NOT NULL DEFAULT 'reference',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS meal_items_log ON meal_log_items(meal_log_id);
CREATE TABLE IF NOT EXISTS meal_plans(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, data TEXT NOT NULL, target TEXT NOT NULL DEFAULT '{}',
  source TEXT NOT NULL DEFAULT 'ai', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS meal_plans_user ON meal_plans(user_id);

CREATE TABLE IF NOT EXISTS progress_metrics(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, d TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('bodyweight','waist','body_fat')),
  value REAL NOT NULL CHECK(value>0 AND value<1000), note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE(user_id, d, kind));
CREATE TABLE IF NOT EXISTS strength_records(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, exercise_id INTEGER NOT NULL REFERENCES exercises(id), d TEXT NOT NULL,
  weight_kg REAL NOT NULL CHECK(weight_kg>=0 AND weight_kg<=1000), reps INTEGER NOT NULL CHECK(reps BETWEEN 1 AND 200), sets INTEGER NOT NULL DEFAULT 1 CHECK(sets BETWEEN 1 AND 30), est_1rm REAL NOT NULL,
  workout_id INTEGER REFERENCES workouts(id) ON DELETE SET NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS strength_user_ex ON strength_records(user_id, exercise_id, d); CREATE INDEX IF NOT EXISTS strength_user_d ON strength_records(user_id, d);
CREATE TABLE IF NOT EXISTS progress_reports(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, period TEXT NOT NULL CHECK(period IN ('week','month')), start_d TEXT NOT NULL, end_d TEXT NOT NULL,
  metrics TEXT NOT NULL, narrative TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'ai', model TEXT, prompt_version TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE(user_id, period, start_d));`);
      // Plans: where they came from and whether a trainer has reviewed them. Sessions: which plan day was completed.
      add(db, 'saved_plans', 'source', "TEXT NOT NULL DEFAULT 'manual'"); add(db, 'saved_plans', 'approval_status', "TEXT NOT NULL DEFAULT 'none'");
      add(db, 'saved_plans', 'approval_note', "TEXT NOT NULL DEFAULT ''"); add(db, 'saved_plans', 'approval_coach', 'TEXT'); add(db, 'saved_plans', 'approval_by', 'INTEGER'); add(db, 'saved_plans', 'approval_at', 'TEXT');
      add(db, 'workouts', 'plan_id', 'INTEGER'); add(db, 'workouts', 'plan_day', 'INTEGER');
      db.exec('CREATE INDEX IF NOT EXISTS workouts_plan ON workouts(plan_id) WHERE plan_id IS NOT NULL;');
    },
  },
  {
    v: 9, name: 'food database: search names, aliases, brand, diet, extra nutrients, source and verification',
    up(db) {
      // Additive only: existing food_items rows, meal logs and their copied macros are untouched. Unknown nutrients stay NULL (never guessed).
      const cols = [['name_norm', 'TEXT'], ['aliases', "TEXT NOT NULL DEFAULT ''"], ['brand', 'TEXT'], ['subcategory', 'TEXT'], ['description', 'TEXT'], ['prep', 'TEXT'], ['state', 'TEXT'], ['diet', 'TEXT'],
        ['sugar', 'REAL'], ['sodium_mg', 'REAL'], ['sat_fat', 'REAL'], ['cholesterol_mg', 'REAL'], ['data_source', "TEXT NOT NULL DEFAULT ''"], ['external_id', 'TEXT'], ['verification', "TEXT NOT NULL DEFAULT 'estimated'"], ['updated_at', 'TEXT']];
      for (const [c, d] of cols) add(db, 'food_items', c, d);
      const rows = db.prepare('SELECT id,name,basis FROM food_items').all(), up = db.prepare('UPDATE food_items SET name_norm=?, diet=?, verification=?, updated_at=created_at WHERE id=?');
      for (const r of rows) up.run(norm(r.name), r.basis === 'user' ? null : guessDiet(r.name) || 'veg', r.basis === 'user' ? 'user' : 'estimated', r.id); // the starter list holds only vegetarian, egg and meat foods; members' own foods stay unlabelled
      db.exec(`
CREATE INDEX IF NOT EXISTS food_name_norm ON food_items(name_norm);
CREATE INDEX IF NOT EXISTS food_brand ON food_items(brand) WHERE brand IS NOT NULL;
CREATE INDEX IF NOT EXISTS food_diet ON food_items(diet);
CREATE INDEX IF NOT EXISTS food_verification ON food_items(verification);
CREATE UNIQUE INDEX IF NOT EXISTS food_external ON food_items(data_source, external_id) WHERE external_id IS NOT NULL;`);
    },
  },
  {
    v: 10, name: 'events and event registrations',
    up(db) {
      db.exec(`
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'workshop' CHECK(kind IN ('workshop','webinar','challenge','meetup')),
  summary TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', starts_at TEXT NOT NULL, duration_min INTEGER NOT NULL DEFAULT 60 CHECK(duration_min BETWEEN 5 AND 1440),
  mode TEXT NOT NULL DEFAULT 'online' CHECK(mode IN ('online','in_person')), location TEXT NOT NULL DEFAULT '', host TEXT NOT NULL DEFAULT 'Repwise team',
  capacity INTEGER NOT NULL DEFAULT 0 CHECK(capacity>=0), price_inr INTEGER NOT NULL DEFAULT 0 CHECK(price_inr>=0), accent TEXT NOT NULL DEFAULT 'amber',
  status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft','published','cancelled')), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS events_start ON events(status, starts_at);
CREATE TABLE IF NOT EXISTS event_registrations(id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE(event_id, email));
CREATE INDEX IF NOT EXISTS event_reg_user ON event_registrations(user_id);`);
    },
  },
  {
    v: 11, name: 'event pictures and payments, training programs and enrolments',
    up(db) {
      add(db, 'events', 'image', "TEXT NOT NULL DEFAULT ''");
      add(db, 'event_registrations', 'payment_id', 'INTEGER');
      db.exec(`
CREATE TABLE IF NOT EXISTS programs(id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, level TEXT NOT NULL DEFAULT 'All levels', goal TEXT NOT NULL DEFAULT 'General fitness',
  weeks INTEGER NOT NULL DEFAULT 6 CHECK(weeks BETWEEN 1 AND 52), sessions_per_week INTEGER NOT NULL DEFAULT 3 CHECK(sessions_per_week BETWEEN 1 AND 7), price_inr INTEGER NOT NULL DEFAULT 0 CHECK(price_inr>=0),
  summary TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', accent TEXT NOT NULL DEFAULT 'amber', image TEXT NOT NULL DEFAULT '', coach_id TEXT REFERENCES coaches(id),
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS program_enrollments(id INTEGER PRIMARY KEY, program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_id INTEGER, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','cancelled')), starts_on TEXT NOT NULL, amount_paise INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE(program_id, user_id));
CREATE INDEX IF NOT EXISTS program_enr_user ON program_enrollments(user_id);`);
    },
  },
  {
    v: 12, name: 'exercise video links (direct video files)',
    up(db) { add(db, 'exercises', 'video_url', 'TEXT'); },
  },
  {
    v: 13, name: 'food catalogue of up to 25,000 foods: remove the old 368 seeded foods',
    up(db) {
      add(db, 'food_items', 'popular', 'INTEGER NOT NULL DEFAULT 0');
      // Only Repwise's own seeded rows go. Member foods and imported foods stay, and logged meals keep their copied macros (food_id becomes NULL).
      db.exec("DELETE FROM food_items WHERE owner_id IS NULL AND data_source IN ('repwise-starter','repwise-calculated')");
      db.exec('CREATE INDEX IF NOT EXISTS food_popular ON food_items(popular) WHERE popular=1');
    },
  },
  {
    v: 14, name: 'membership access rules: settings, article reads per day, blocked-access log',
    up(db) {
      db.exec(`
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_by INTEGER);
CREATE TABLE IF NOT EXISTS article_reads(user_id INTEGER NOT NULL, article_id INTEGER NOT NULL, day TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id, article_id, day));
CREATE INDEX IF NOT EXISTS article_reads_day ON article_reads(day, user_id);
CREATE TABLE IF NOT EXISTS access_events(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, feature TEXT NOT NULL, reason TEXT NOT NULL, tier TEXT NOT NULL, day TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS access_events_day ON access_events(day, feature);`);
    },
  },
  {
    v: 15, name: 'plan descriptions list what each membership length unlocks',
    up(db) {
      const NEW = {
        free: ['Beginner exercise demos', '1 article a day', 'Generated weekly plans', 'Calculators and a glimpse of the dashboard'],
        monthly: ['Everything in Free', 'Custom plan builder', 'Tracking, logging, events, coaching, programs and the AI Coach', 'Exercise demos up to Intermediate', '3 articles a day', '10% off coaching sessions'],
        'half-yearly': ['Everything in Pro monthly', 'Unlimited articles', 'Exercise demos up to Intermediate', 'Save about 17% over monthly'],
        yearly: ['Everything in Pro monthly', 'Unlimited articles', 'Every exercise demo, all levels', 'Save about 33% over monthly'],
      }, OLD = { free: PLAN_CONTENT[0][3], monthly: PLAN_CONTENT[1][3], 'half-yearly': PLAN_CONTENT[2][3], yearly: PLAN_CONTENT[3][3] };
      const up = db.prepare('UPDATE plan_content SET features=? WHERE plan_id=? AND features=?');
      for (const id of Object.keys(NEW)) { up.run(JSON.stringify(NEW[id]), id, JSON.stringify(OLD[id])); up.run(JSON.stringify(NEW[id]), id, JSON.stringify(OLD[id].map((f) => f.replace('Premium', 'Pro')))); } // only text an admin has not edited
    },
  },
  {
    v: 16, name: 'existing trainers get a working profile and one free year of membership',
    up(db) {
      // Trainer profiles that were created automatically and left switched off could not be booked and had no chat: switch them on.
      db.exec("UPDATE coaches SET active=1 WHERE active=0 AND user_id IS NOT NULL AND speciality='Personal training' AND price=999 AND COALESCE(bio,'')='' AND COALESCE(qualifications,'')=''");
      const plan = db.prepare("SELECT id FROM billing_plans WHERE months>=12 ORDER BY (tier='pro') DESC, months LIMIT 1").get(); if (!plan) return;
      const now = new Date(), end = new Date(now.getTime() + 365 * 864e5), nowIso = now.toISOString(), endIso = end.toISOString();
      const fmt = now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
      const todo = db.prepare("SELECT u.id FROM users u WHERE u.role='trainer' AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id=u.id AND s.status IN ('active','past_due','cancelled') AND s.expires_at>?)").all(nowIso);
      const up = db.prepare(`INSERT INTO subscriptions(user_id,plan,started_at,expires_at,status,pay,source,auto_renew) VALUES(?,?,?,?,'active',?,'admin',0)
        ON CONFLICT(user_id) DO UPDATE SET plan=excluded.plan,started_at=excluded.started_at,expires_at=excluded.expires_at,status='active',pay=excluded.pay,source='admin',auto_renew=0,cancelled_at=NULL`);
      const ev = db.prepare("INSERT INTO subscription_events(user_id,type,plan,at,starts_at,expires_at,actor_id,note) VALUES(?,'admin_override',?,?,?,?,NULL,'Trainer perk: 1 year free')");
      for (const t of todo) { up.run(t.id, plan.id, nowIso, endIso, JSON.stringify({ a: 'Complimentary', m: 'Trainer perk', d: fmt, ref: 'TRN' + t.id }) ); ev.run(t.id, plan.id, nowIso, nowIso, endIso); }
    },
  },
];

export function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  const done = new Set(db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version));
  for (const m of MIGRATIONS) {
    if (done.has(m.v)) continue;
    db.exec('BEGIN');
    try { m.up(db); db.prepare('INSERT INTO schema_migrations(version,name) VALUES(?,?)').run(m.v, m.name); db.exec('COMMIT'); }
    catch (e) { db.exec('ROLLBACK'); throw new Error(`Migration ${m.v} (${m.name}) failed and was rolled back: ${e.message}`); }
  }
}
