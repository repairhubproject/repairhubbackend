import db from '../config/db.js';
import { ApiError, asyncH } from '../middleware/error.js';
import { notify } from '../utils/notify.js';

// GET /api/admin/technicians?status=pending — verification queue
export const listTechnicians = asyncH(async (req, res) => {
  const status = req.query.status || 'pending';
  const { rows } = await db.query(
    `SELECT tp.*, u.name, u.email, u.phone FROM technician_profiles tp
       JOIN users u ON u.id = tp.user_id
      WHERE tp.verification_status = $1 ORDER BY tp.created_at`,
    [status]
  );
  res.json({ technicians: rows });
});

// PATCH /api/admin/technicians/:id/verify — approve or reject
export const verifyTechnician = asyncH(async (req, res) => {
  const { decision } = req.body;
  if (!['approved', 'rejected'].includes(decision)) {
    throw new ApiError(400, 'decision must be "approved" or "rejected"');
  }
  const { rows } = await db.query(
    'UPDATE technician_profiles SET verification_status = $2 WHERE id = $1 RETURNING *',
    [req.params.id, decision]
  );
  if (!rows.length) throw new ApiError(404, 'Technician profile not found');
  await notify(rows[0].user_id, 'verification', 'Verification update',
    decision === 'approved'
      ? 'Your technician profile has been approved. You can now receive repair requests.'
      : 'Your technician profile was rejected. Please update your details and documents.');
  res.json({ profile: rows[0] });
});

// GET /api/admin/users
export const listUsers = asyncH(async (req, res) => {
  const { rows } = await db.query(
    'SELECT id, name, email, phone, role, created_at FROM users ORDER BY created_at DESC');
  res.json({ users: rows });
});

// GET /api/admin/analytics — platform KPIs
export const analytics = asyncH(async (req, res) => {
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  const counts = {
    customers: Number((await one(`SELECT count(*) c FROM users WHERE role = 'customer'`)).c),
    technicians_total: Number((await one(`SELECT count(*) c FROM technician_profiles`)).c),
    technicians_approved: Number((await one(
      `SELECT count(*) c FROM technician_profiles WHERE verification_status = 'approved'`)).c),
    repair_requests: Number((await one(`SELECT count(*) c FROM repair_requests`)).c),
    bookings: Number((await one(`SELECT count(*) c FROM bookings`)).c),
    jobs_completed: Number((await one(`SELECT count(*) c FROM bookings WHERE status = 'completed'`)).c),
  };
  const revenue = await one(
    `SELECT COALESCE(sum(amount), 0) gross, COALESCE(sum(commission), 0) commission
       FROM payments WHERE status = 'paid'`);
  const topCategories = await db.query(
    `SELECT c.name, count(*) AS requests FROM repair_requests rr
       JOIN service_categories c ON c.id = rr.category_id
      GROUP BY c.name ORDER BY requests DESC LIMIT 5`);
  res.json({
    counts,
    revenue: { gross: Number(revenue.gross), platform_commission: Number(revenue.commission) },
    top_categories: topCategories.rows,
  });
});

