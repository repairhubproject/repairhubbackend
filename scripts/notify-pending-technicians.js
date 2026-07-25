// Sends the "verification pending" announcement to technicians who have a
// pending profile but were never notified — i.e. accounts that predate signup
// creating the profile row, recovered by the migrate.js backfill.
//
// Idempotent: skips anyone who already has a 'verification' notification, so
// re-running it cannot double-notify. Pass --dry to preview without sending.
//
// Usage: node scripts/notify-pending-technicians.js [--dry]
import 'dotenv/config';
import db from '../src/config/db.js';
import { announceTechnicianSignup } from '../src/utils/notify.js';

const dryRun = process.argv.includes('--dry');

async function main() {
  const { rows } = await db.query(`
    SELECT u.id, u.name, u.email FROM users u
      JOIN technician_profiles tp ON tp.user_id = u.id
     WHERE tp.verification_status = 'pending'
       AND NOT EXISTS (
         SELECT 1 FROM notifications n
          WHERE n.user_id = u.id AND n.type = 'verification')
     ORDER BY u.created_at`);

  if (!rows.length) {
    console.log('No pending technicians are missing their verification notice.');
    return;
  }

  console.log(`${dryRun ? '[dry run] would notify' : 'Notifying'} ${rows.length} technician(s):`);
  for (const u of rows) console.log(`  #${u.id}  ${u.name}  <${u.email}>`);
  if (dryRun) return;

  for (const u of rows) {
    await announceTechnicianSignup(u);
    console.log(`  sent -> #${u.id} ${u.email}`);
  }
  console.log('Done. In-app notices are persisted; email/push are best-effort.');
}

main()
  .catch((err) => { console.error('Failed:', err.message); process.exitCode = 1; })
  .finally(() => db.pool.end());
