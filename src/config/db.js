import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import 'dotenv/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let pool;

if (process.env.USE_PG_MEM === 'true') {
  // In-memory Postgres for local dev/demo — no database server required.
  const pgMem = await import('pg-mem');
  const newDb = pgMem.newDb ?? pgMem.default.newDb;
  const mem = newDb();
  const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  const seed = fs.readFileSync(path.join(__dirname, '..', 'db', 'seed.sql'), 'utf8');
  mem.public.none(schema);
  mem.public.none(seed);
  const { Pool } = mem.adapters.createPg();
  pool = new Pool();
} else {
  const { default: pg } = await import('pg');
  pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
  });
}

export const query = (text, params) => pool.query(text, params);
export { pool };
export default { query, pool };
