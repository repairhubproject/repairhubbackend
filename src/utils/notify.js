import db from '../config/db.js';
import { emitToUser } from './realtime.js';
import { sendEmail, emailConfigured } from './email.js';
import { sendPush, pushConfigured } from './push.js';

// Central notification fan-out: persists in-app, emits over Socket.IO, and
// best-effort delivers email (Resend) and push (FCM) when those are configured.
export async function notify(userId, type, title, body) {
  const { rows } = await db.query(
    'INSERT INTO notifications (user_id, type, title, body) VALUES ($1, $2, $3, $4) RETURNING *',
    [userId, type, title, body || null]
  );
  emitToUser(userId, 'notification', rows[0]);

  if (!emailConfigured && !pushConfigured) return;
  try {
    const jobs = [];
    if (emailConfigured) {
      const user = await db.query('SELECT email, name FROM users WHERE id = $1', [userId]);
      if (user.rows.length) {
        jobs.push(sendEmail({
          to: user.rows[0].email,
          subject: `RepairHub: ${title}`,
          html: `<p>Hi ${user.rows[0].name},</p><p>${body || title}</p><p>— RepairHub</p>`,
        }));
      }
    }
    if (pushConfigured) {
      const tokens = await db.query('SELECT token FROM device_tokens WHERE user_id = $1', [userId]);
      if (tokens.rows.length) {
        jobs.push(sendPush(tokens.rows.map((t) => t.token), title, body || title, { type }));
      }
    }
    const results = await Promise.allSettled(jobs);
    for (const r of results) {
      if (r.status === 'rejected') console.error('Notification delivery failed:', r.reason?.message);
    }
  } catch (err) {
    // External delivery must never break the request that triggered it.
    console.error('Notification fan-out error:', err.message);
  }
}

// Announces a technician to the verification queue: the technician learns they
// are pending, every admin gets an item to action. Used at signup, and by
// scripts/notify-pending-technicians.js for profiles that predate that.
// Delivery must never fail the request that triggered it.
export async function announceTechnicianSignup(user) {
  try {
    await notify(user.id, 'verification', 'Verification pending',
      'Your technician account is awaiting verification. Complete your profile '
      + '(skills, service area and ID document) so our team can approve you.');
    const admins = await db.query(`SELECT id FROM users WHERE role = 'admin'`);
    for (const a of admins.rows) {
      await notify(a.id, 'technician_signup', 'New technician awaiting verification',
        `${user.name} (${user.email}) signed up as a technician and is pending verification.`);
    }
  } catch (err) {
    console.error('Technician signup notification failed:', err.message);
  }
}
