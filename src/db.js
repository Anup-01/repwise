import { DatabaseSync } from 'node:sqlite';
import { seedFoods } from './nutrition.js';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { cfg } from './config.js';
import { EXERCISES } from './seed-data.js';
import { backfillCategories } from './categories.js';
import { migrate } from './migrations.js';
import { seedLibraryContent } from './content-seed.js';
import { seedEvents } from './events.js';
import { seedPrograms } from './programs.js';

const COACHES = [
  ['a', 'Aarav Mehta', 'Strength and muscle building', 1999, ['Muscle gain', 'Strength programs', 'Barbell lifts']],
  ['b', 'Simran Kaur', 'Fat loss and home workouts', 1799, ['Fat loss', 'Home workouts', 'No-equipment plans']],
  ['c', 'Rohan Verma', 'Mobility and injury comebacks', 1599, ['Mobility', 'Injury comebacks', 'Form correction']],
  ['d', 'Priya Nair', 'Yoga and flexibility for desk workers', 1499, ['Yoga', 'Flexibility', 'Posture and back care']],
];
const slug = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.mp4';

export function openDb(path = cfg.dbPath) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pw_hash TEXT NOT NULL,
  goal INTEGER NOT NULL DEFAULT 150, saved_plan TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS workouts(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  d TEXT NOT NULL, t TEXT NOT NULL, m INTEGER NOT NULL CHECK(m BETWEEN 1 AND 1440), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS workouts_user_d ON workouts(user_id, d);
CREATE TABLE IF NOT EXISTS subscriptions(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, plan TEXT NOT NULL,
  started_at TEXT NOT NULL, expires_at TEXT NOT NULL, status TEXT NOT NULL, pay TEXT);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), order_id TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL, meta TEXT NOT NULL, ref TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, paid_at TEXT);
CREATE TABLE IF NOT EXISTS coaches(id TEXT PRIMARY KEY, name TEXT NOT NULL, speciality TEXT NOT NULL, price INTEGER NOT NULL, tags TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bookings(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  coach_id TEXT NOT NULL REFERENCES coaches(id), d TEXT NOT NULL, t TEXT NOT NULL, g TEXT NOT NULL, paid TEXT NOT NULL, ref TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(coach_id, d, t));
CREATE TABLE IF NOT EXISTS exercises(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, muscle TEXT NOT NULL, equipment TEXT NOT NULL,
  level TEXT NOT NULL, how TEXT NOT NULL, trains TEXT NOT NULL, demo TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS newsletter(email TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
  const ic = db.prepare('INSERT OR IGNORE INTO coaches(id,name,speciality,price,tags) VALUES(?,?,?,?,?)');
  for (const [id, n, s, p, x] of COACHES) ic.run(id, n, s, p, JSON.stringify(x));
  const ie = db.prepare('INSERT OR IGNORE INTO exercises(name,muscle,equipment,level,how,trains,demo) VALUES(?,?,?,?,?,?,?)');
  db.exec('BEGIN');
  try { for (const x of EXERCISES) ie.run(x.n, x.m, x.e, x.l, x.h, x.t, slug(x.n)); db.exec('COMMIT'); }
  catch (err) { db.exec('ROLLBACK'); throw err; }
  migrate(db);
  backfillCategories(db); // exercises added by a newer release get their categories here
  seedFoods(db); // the starter food list (INSERT OR IGNORE, so edits made later are kept)
  // Seed public starter content only for persistent application databases; tests using :memory: stay isolated.
  if (path !== ':memory:') { seedLibraryContent(db); seedEvents(db); seedPrograms(db); }
  return db;
}
