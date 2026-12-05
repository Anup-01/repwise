// Creates the first administrator (or promotes an existing account). Administrators can never be created through public signup.
//   ADMIN_PASSWORD='a-long-password' node scripts/create-admin.js owner@example.com "Owner Name"
import { openDb } from '../src/db.js';
import { hashPw } from '../src/util.js';
const [email, name = 'Administrator'] = process.argv.slice(2), pw = process.env.ADMIN_PASSWORD || '';
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { console.error('Usage: ADMIN_PASSWORD=... node scripts/create-admin.js email@example.com "Full Name"'); process.exit(1); }
const db = openDb(), e = email.trim().toLowerCase(), u = db.prepare('SELECT id,role FROM users WHERE email=?').get(e);
let id;
if (u) { db.prepare("UPDATE users SET role='admin',status='active',token_version=token_version+1 WHERE id=?").run(u.id); id = u.id; console.log(`Promoted existing account ${e} to administrator.`); }
else {
  if (pw.length < 12) { console.error('Set ADMIN_PASSWORD to at least 12 characters for a new account.'); process.exit(1); }
  id = Number(db.prepare("INSERT INTO users(email,name,pw_hash,role) VALUES(?,?,?,'admin')").run(e, name.trim(), hashPw(pw)).lastInsertRowid); console.log(`Created administrator ${e}.`);
}
db.prepare("INSERT INTO audit_log(actor_id,actor_role,action,target_type,target_id,details) VALUES(NULL,'system','admin.bootstrap','user',?,?)").run(String(id), JSON.stringify({ via: 'create-admin script' }));
db.close();
