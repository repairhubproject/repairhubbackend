import http from 'http';
import bcrypt from 'bcryptjs';
import app from './app.js';
import db from './config/db.js';
import { initRealtime } from './utils/realtime.js';
import { initScheduler } from './jobs/scheduler.js';

const PORT = process.env.PORT || 4000;

// Creates the platform admin account on first boot.
async function ensureAdmin() {
  const email = (process.env.ADMIN_EMAIL || 'admin@repairhub.ng').toLowerCase();
  const { rows } = await db.query('SELECT id FROM users WHERE email = $1', [email]);
  if (rows.length) return;
  const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD || 'Admin123!', 10);
  await db.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ('Platform Admin', $1, $2, 'admin')`,
    [email, hash]
  );
  console.log(`Seeded admin account: ${email}`);
}

async function start() {
  await ensureAdmin();
  await initScheduler();

  const server = http.createServer(app);
  await initRealtime(server); // Socket.IO live notifications on the same port

  server.listen(PORT, () => {
    console.log(`RepairHub API running on http://localhost:${PORT}`);
    console.log('Socket.IO realtime enabled (connect with auth: { token: <jwt> })');
    if (process.env.USE_PG_MEM === 'true') {
      console.log('Running with in-memory Postgres (pg-mem) — data resets on restart.');
    }
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
