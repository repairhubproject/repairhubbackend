import db from '../config/db.js';
import { ApiError, asyncH } from '../middleware/error.js';
import { notify } from '../utils/notify.js';
import { scheduleJob } from '../jobs/scheduler.js';

const BOOKING_SELECT = `
  SELECT b.*, rr.title, rr.description, c.name AS category_name,
         cu.name AS customer_name, tu.name AS technician_name,
         q.amount AS quoted_amount
    FROM bookings b
    JOIN repair_requests rr ON rr.id = b.request_id
    JOIN service_categories c ON c.id = rr.category_id
    JOIN users cu ON cu.id = b.customer_id
    JOIN technician_profiles tp ON tp.id = b.technician_id
    JOIN users tu ON tu.id = tp.user_id
    JOIN quotations q ON q.id = b.quotation_id`;

async function getBookingForUser(bookingId, user) {
  const { rows } = await db.query(`${BOOKING_SELECT} WHERE b.id = $1`, [bookingId]);
  if (!rows.length) throw new ApiError(404, 'Booking not found');
  const booking = rows[0];
  if (user.role === 'customer' && booking.customer_id !== user.id) {
    throw new ApiError(403, 'Not your booking');
  }
  if (user.role === 'technician') {
    const tp = await db.query('SELECT id FROM technician_profiles WHERE user_id = $1', [user.id]);
    if (!tp.rows.length || tp.rows[0].id !== booking.technician_id) {
      throw new ApiError(403, 'Not your booking');
    }
  }
  return booking;
}

// GET /api/bookings/mine — customer or technician view of their bookings
export const myBookings = asyncH(async (req, res) => {
  let rows;
  if (req.user.role === 'customer') {
    ({ rows } = await db.query(
      `${BOOKING_SELECT} WHERE b.customer_id = $1 ORDER BY b.created_at DESC`, [req.user.id]));
  } else {
    const tp = await db.query('SELECT id FROM technician_profiles WHERE user_id = $1', [req.user.id]);
    if (!tp.rows.length) return res.json({ bookings: [] });
    ({ rows } = await db.query(
      `${BOOKING_SELECT} WHERE b.technician_id = $1 ORDER BY b.created_at DESC`, [tp.rows[0].id]));
  }
  res.json({ bookings: rows });
});

// GET /api/bookings/:id — includes job updates, warranty, payment status
export const getBooking = asyncH(async (req, res) => {
  const booking = await getBookingForUser(req.params.id, req.user);
  const updates = await db.query(
    'SELECT id, status, note, created_at FROM job_updates WHERE booking_id = $1 ORDER BY created_at',
    [booking.id]
  );
  const warranty = await db.query('SELECT * FROM warranties WHERE booking_id = $1', [booking.id]);
  const payment = await db.query(
    `SELECT reference, amount, status, paid_at FROM payments
      WHERE booking_id = $1 ORDER BY created_at DESC`,
    [booking.id]
  );
  res.json({
    booking,
    job_updates: updates.rows,
    warranty: warranty.rows[0] || null,
    payment: payment.rows[0] || null,
  });
});

// PATCH /api/bookings/:id/status — technician updates repair progress
export const updateStatus = asyncH(async (req, res) => {
  const { status, note } = req.body;
  if (!['in_progress', 'completed'].includes(status)) {
    throw new ApiError(400, 'status must be "in_progress" or "completed"');
  }
  const booking = await getBookingForUser(req.params.id, req.user);
  if (['completed', 'cancelled'].includes(booking.status)) {
    throw new ApiError(400, `Booking is already ${booking.status}`);
  }

  const completedAt = status === 'completed' ? new Date() : null;
  const { rows } = await db.query(
    `UPDATE bookings SET status = $2, completed_at = COALESCE($3, completed_at)
      WHERE id = $1 RETURNING *`,
    [booking.id, status, completedAt]
  );
  await db.query(
    `UPDATE repair_requests SET status = $2 WHERE id = $1`,
    [booking.request_id, status]
  );
  await db.query(
    `INSERT INTO job_updates (booking_id, technician_id, status, note) VALUES ($1, $2, $3, $4)`,
    [booking.id, req.technician.id, status, note || null]
  );
  await notify(booking.customer_id, 'job_status', 'Repair status update',
    status === 'completed'
      ? `Your repair "${booking.title}" is complete. Please pay to release funds and leave a review.`
      : `Work has started on "${booking.title}".${note ? ` Note: ${note}` : ''}`);
  res.json({ booking: rows[0] });
});

// POST /api/bookings/:id/warranty — technician attaches a warranty after completion
export const addWarranty = asyncH(async (req, res) => {
  const { duration_days, terms } = req.body;
  if (!duration_days || duration_days < 1) throw new ApiError(400, 'duration_days must be at least 1');
  const booking = await getBookingForUser(req.params.id, req.user);
  if (booking.status !== 'completed') throw new ApiError(400, 'Warranty can only be added to a completed repair');

  const expiresAt = new Date(Date.now() + duration_days * 24 * 60 * 60 * 1000);
  const { rows } = await db.query(
    `INSERT INTO warranties (booking_id, duration_days, expires_at, terms)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [booking.id, duration_days, expiresAt, terms || null]
  );
  await notify(booking.customer_id, 'warranty_issued', 'Warranty issued',
    `Your repair "${booking.title}" now has a ${duration_days}-day warranty.`);

  // Remind the customer 7 days before the warranty runs out.
  await scheduleJob('warranty_expiry',
    expiresAt.getTime() - 7 * 24 * 60 * 60 * 1000,
    { customerUserId: booking.customer_id, title: booking.title, expiresAt: expiresAt.toISOString() });

  res.status(201).json({ warranty: rows[0] });
});

// GET /api/warranties/mine — customer's warranty/repair history
export const myWarranties = asyncH(async (req, res) => {
  const { rows } = await db.query(
    `SELECT w.*, b.completed_at, rr.title, c.name AS category_name
       FROM warranties w
       JOIN bookings b ON b.id = w.booking_id
       JOIN repair_requests rr ON rr.id = b.request_id
       JOIN service_categories c ON c.id = rr.category_id
      WHERE b.customer_id = $1 ORDER BY w.created_at DESC`,
    [req.user.id]
  );
  res.json({ warranties: rows });
});
