import db from '../config/db.js';
import { ApiError, asyncH } from '../middleware/error.js';
import { notify } from '../utils/notify.js';
import { scheduleJob } from '../jobs/scheduler.js';

// POST /api/requests/:id/quotations — technician submits a quote
export const submitQuotation = asyncH(async (req, res) => {
  if (req.technician.verification_status !== 'approved') {
    throw new ApiError(403, 'Your technician profile has not been approved yet');
  }
  const { amount, message, estimated_days } = req.body;
  if (!amount || Number(amount) <= 0) throw new ApiError(400, 'A positive amount is required');

  const reqRows = await db.query('SELECT * FROM repair_requests WHERE id = $1', [req.params.id]);
  if (!reqRows.rows.length) throw new ApiError(404, 'Repair request not found');
  const request = reqRows.rows[0];
  if (request.status !== 'open') throw new ApiError(400, 'This request is no longer open for quotations');

  const { rows } = await db.query(
    `INSERT INTO quotations (request_id, technician_id, amount, message, estimated_days)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [request.id, req.technician.id, amount, message || null, estimated_days ?? null]
  );
  await notify(request.customer_id, 'quotation_received', 'New quotation received',
    `A technician quoted ₦${Number(amount).toLocaleString()} for "${request.title}".`);
  res.status(201).json({ quotation: rows[0] });
});

// GET /api/requests/:id/quotations — customer compares quotes for their request
export const listQuotationsForRequest = asyncH(async (req, res) => {
  const reqRows = await db.query(
    'SELECT * FROM repair_requests WHERE id = $1 AND customer_id = $2',
    [req.params.id, req.user.id]
  );
  if (!reqRows.rows.length) throw new ApiError(404, 'Repair request not found');
  const { rows } = await db.query(
    `SELECT q.*, u.name AS technician_name, tp.rating_avg, tp.rating_count, tp.base_fee
       FROM quotations q
       JOIN technician_profiles tp ON tp.id = q.technician_id
       JOIN users u ON u.id = tp.user_id
      WHERE q.request_id = $1 AND q.status IN ('pending','accepted')
      ORDER BY q.amount ASC`,
    [req.params.id]
  );
  res.json({ quotations: rows });
});

// POST /api/quotations/:id/accept — customer accepts a quote -> creates booking
export const acceptQuotation = asyncH(async (req, res) => {
  const { scheduled_at } = req.body;
  const qRows = await db.query(
    `SELECT q.*, rr.customer_id, rr.status AS request_status, rr.title
       FROM quotations q JOIN repair_requests rr ON rr.id = q.request_id
      WHERE q.id = $1`,
    [req.params.id]
  );
  if (!qRows.rows.length) throw new ApiError(404, 'Quotation not found');
  const quote = qRows.rows[0];
  if (quote.customer_id !== req.user.id) throw new ApiError(403, 'Not your repair request');
  if (quote.request_status !== 'open') throw new ApiError(400, 'This request has already been booked or closed');
  if (quote.status !== 'pending') throw new ApiError(400, 'This quotation is no longer available');

  await db.query(`UPDATE quotations SET status = 'accepted' WHERE id = $1`, [quote.id]);
  await db.query(
    `UPDATE quotations SET status = 'rejected' WHERE request_id = $1 AND id <> $2 AND status = 'pending'`,
    [quote.request_id, quote.id]
  );
  await db.query(`UPDATE repair_requests SET status = 'booked' WHERE id = $1`, [quote.request_id]);

  const { rows } = await db.query(
    `INSERT INTO bookings (request_id, quotation_id, customer_id, technician_id, scheduled_at)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [quote.request_id, quote.id, req.user.id, quote.technician_id, scheduled_at || null]
  );

  const tech = await db.query('SELECT user_id FROM technician_profiles WHERE id = $1', [quote.technician_id]);
  await notify(tech.rows[0].user_id, 'quotation_accepted', 'Your quotation was accepted',
    `You have been booked for "${quote.title}".`);

  // Remind both parties 1 hour before the appointment.
  if (scheduled_at) {
    await scheduleJob('appointment_reminder',
      new Date(scheduled_at).getTime() - 60 * 60 * 1000,
      {
        customerUserId: req.user.id,
        technicianUserId: tech.rows[0].user_id,
        title: quote.title,
        scheduledAt: scheduled_at,
      });
  }

  res.status(201).json({ booking: rows[0] });
});

// POST /api/quotations/:id/withdraw — technician withdraws a pending quote
export const withdrawQuotation = asyncH(async (req, res) => {
  const { rows } = await db.query(
    `UPDATE quotations SET status = 'withdrawn'
      WHERE id = $1 AND technician_id = $2 AND status = 'pending' RETURNING *`,
    [req.params.id, req.technician.id]
  );
  if (!rows.length) throw new ApiError(400, 'Quotation not found, not yours, or no longer pending');
  res.json({ quotation: rows[0] });
});
