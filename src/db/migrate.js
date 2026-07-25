// Applies schema.sql and seed.sql to the database in DATABASE_URL.
// Usage: npm run migrate
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import 'dotenv/config';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
  });
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const seed = fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8');
  await pool.query(schema);
  await pool.query(seed);

  // Backfill: technicians registered before signup created their profile row
  // are invisible to the admin verification queue. Give them a pending profile.
  const backfill = await pool.query(
    `INSERT INTO technician_profiles (user_id)
     SELECT u.id FROM users u
      WHERE u.role = 'technician'
        AND NOT EXISTS (SELECT 1 FROM technician_profiles tp WHERE tp.user_id = u.id)
     RETURNING user_id`
  );
  // Wallets are created at signup too, but backfill defensively for the same reason.
  await pool.query(
    `INSERT INTO wallets (user_id)
     SELECT u.id FROM users u
      WHERE NOT EXISTS (SELECT 1 FROM wallets w WHERE w.user_id = u.id)`
  );

  console.log('Schema and seed applied successfully.');
  if (backfill.rowCount) {
    console.log(`Backfilled ${backfill.rowCount} technician profile(s) into the verification queue.`);
  }
  await pool.end();
}

main().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
