import http from 'node:http';
import { cfg } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';

const db = openDb();
const app = createApp(db), server = http.createServer(app.handler);
app.jobs.start(); // reminders, calendar sync and email delivery
server.listen(cfg.port, () => console.log(`Repwise is running at http://localhost:${cfg.port}  (${cfg.rzp ? 'Razorpay payments' : 'mock payments, development only'})`));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { app.jobs.stop(); server.close(() => { db.close(); process.exit(0); }); });
