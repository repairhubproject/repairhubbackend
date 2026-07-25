import db from '../config/db.js';
import { ApiError, asyncH } from '../middleware/error.js';
import { notify } from '../utils/notify.js';

// POST /api/reviews/bookings/:id — customer reviews a completed booking
export const createReview = asyncH(async (req, res) => {
  const { rating, comment } = req.body;
  const stars = Number(rating);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    throw new ApiError(400, 'rating must be an integer from 1 to 5');
  }
  const bRows = await db.query(
    `SELECT b.*, rr.title FROM bookings b
       JOIN repair_requests rr ON rr.id = b.request_id
      WHERE b.id = $1 AND b.customer_id = $2`,
    [req.params.id, req.user.id]
  );
  if (!bRows.rows.length) throw new ApiError(404, 'Booking not found');
  const booking = bRows.rows[0];
  if (booking.status !== 'completed') throw new ApiError(400, 'You can only review completed repairs');

  const { rows } = await db.query(
    `INSERT INTO reviews (booking_id, customer_id, technician_id, rating, comment)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [booking.id, req.user.id, booking.technician_id, stars, comment || null]
  );

  // Recompute the technician's aggregate rating.
  const agg = await db.query(
    'SELECT count(*) AS cnt, avg(rating) AS avg FROM reviews WHERE technician_id = $1',
    [booking.technician_id]
  );
  await db.query(
    'UPDATE technician_profiles SET rating_avg = $2, rating_count = $3 WHERE id = $1',
    [booking.technician_id, Number(agg.rows[0].avg).toFixed(2), Number(agg.rows[0].cnt)]
  );

  const tech = await db.query(
    'SELECT user_id FROM technician_profiles WHERE id = $1', [booking.technician_id]);
  await notify(tech.rows[0].user_id, 'review_received', 'New review',
    `You received a ${stars}-star review for "${booking.title}".`);

  res.status(201).json({ review: rows[0] });
});
