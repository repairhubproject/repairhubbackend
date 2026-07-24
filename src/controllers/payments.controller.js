import crypto from 'crypto';
import db from '../config/db.js';
import { ApiError, asyncH } from '../middleware/error.js';
import { initializeTransaction, verifyTransaction, listBanks as paystackListBanks, mockMode } from '../utils/paystack.js';
import { notify } from '../utils/notify.js';

const COMMISSION_PCT = Number(process.env.PLATFORM_COMMISSION_PCT || 10);

// POST /api/payments/bookings/:id/initialize — customer starts payment for a completed repair
export const initializePayment = asyncH(async (req, res) => {
  const bRows = await db.query(
    `SELECT b.*, q.amount, rr.title FROM bookings b
       JOIN quotations q ON q.id = b.quotation_id
       JOIN repair_requests rr ON rr.id = b.request_id
      WHERE b.id = $1 AND b.customer_id = $2`,
    [req.params.id, req.user.id]
  );
  if (!bRows.rows.length) throw new ApiError(404, 'Booking not found');
  const booking = bRows.rows[0];
  if (booking.status !== 'completed') {
    throw new ApiError(400, 'Payment is made after the technician marks the repair completed');
  }
  const existing = await db.query(
    `SELECT * FROM payments WHERE booking_id = $1 AND status = 'paid'`, [booking.id]);
  if (existing.rows.length) throw new ApiError(400, 'This booking has already been paid');

  const amount = Number(booking.amount);
  const commission = Math.round(amount * COMMISSION_PCT) / 100;
  const earnings = amount - commission;
  const reference = `RH-${booking.id}-${Date.now()}`;

  const user = await db.query('SELECT email FROM users WHERE id = $1', [req.user.id]);
  const init = await initializeTransaction({ email: user.rows[0].email, amount, reference });

  await db.query(
    `INSERT INTO payments (booking_id, customer_id, amount, commission, technician_earnings, reference)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [booking.id, req.user.id, amount, commission, earnings, reference]
  );
  res.status(201).json({
    reference,
    authorization_url: init.authorization_url,
    mock_mode: mockMode,
    amount,
  });
});

// Marks a pending payment as paid, credits the technician wallet, notifies both sides.
async function settlePayment(payment) {
  await db.query(
    `UPDATE payments SET status = 'paid', paid_at = $2 WHERE id = $1`,
    [payment.id, new Date()]
  );
  const bRows = await db.query(
    `SELECT b.*, tp.user_id AS technician_user_id, rr.title FROM bookings b
       JOIN technician_profiles tp ON tp.id = b.technician_id
       JOIN repair_requests rr ON rr.id = b.request_id
      WHERE b.id = $1`,
    [payment.booking_id]
  );
  const booking = bRows.rows[0];

  const wallet = await db.query(
    'SELECT * FROM wallets WHERE user_id = $1', [booking.technician_user_id]);
  let walletId;
  if (wallet.rows.length) {
    walletId = wallet.rows[0].id;
    await db.query('UPDATE wallets SET balance = balance + $2 WHERE id = $1',
      [walletId, payment.technician_earnings]);
  } else {
    const w = await db.query(
      'INSERT INTO wallets (user_id, balance) VALUES ($1, $2) RETURNING id',
      [booking.technician_user_id, payment.technician_earnings]);
    walletId = w.rows[0].id;
  }
  await db.query(
    `INSERT INTO wallet_transactions (wallet_id, amount, type, description)
     VALUES ($1, $2, 'credit', $3)`,
    [walletId, payment.technician_earnings,
     `Earnings for "${booking.title}" (ref ${payment.reference})`]
  );
  await notify(booking.technician_user_id, 'payment_released', 'Payment released',
    `₦${Number(payment.technician_earnings).toLocaleString()} has been credited to your wallet for "${booking.title}".`);
  await notify(booking.customer_id, 'payment_confirmed', 'Payment confirmed',
    `Your payment of ₦${Number(payment.amount).toLocaleString()} for "${booking.title}" was successful.`);
}

// GET /api/payments/verify/:reference — customer confirms payment after checkout
export const verifyPayment = asyncH(async (req, res) => {
  const { rows } = await db.query(
    'SELECT * FROM payments WHERE reference = $1 AND customer_id = $2',
    [req.params.reference, req.user.id]
  );
  if (!rows.length) throw new ApiError(404, 'Payment not found');
  const payment = rows[0];
  if (payment.status === 'paid') return res.json({ payment, message: 'Already verified' });

  const result = await verifyTransaction(payment.reference);
  if (result.status !== 'success') {
    return res.status(400).json({ error: `Payment not successful yet (status: ${result.status})` });
  }
  await settlePayment(payment);
  const updated = await db.query('SELECT * FROM payments WHERE id = $1', [payment.id]);
  res.json({ payment: updated.rows[0] });
});

// POST /api/payments/webhook — Paystack webhook (charge.success)
export const webhook = asyncH(async (req, res) => {
  if (!mockMode) {
    const signature = crypto
      .createHmac('sha512', process.env.PAYSTACK_SECRET_KEY)
      .update(JSON.stringify(req.body))
      .digest('hex');
    if (signature !== req.headers['x-paystack-signature']) {
      throw new ApiError(401, 'Invalid webhook signature');
    }
  }
  const event = req.body;
  if (event.event === 'charge.success') {
    const { rows } = await db.query(
      `SELECT * FROM payments WHERE reference = $1 AND status = 'pending'`,
      [event.data.reference]
    );
    if (rows.length) await settlePayment(rows[0]);
  }
  res.json({ received: true });
});

// GET /api/payments/banks — Nigerian banks list for the payout-account form
export const listBanks = asyncH(async (req, res) => {
  const banks = await paystackListBanks();
  res.json({ banks, mock_mode: mockMode });
});

// GET /api/payments/mock-checkout/:reference — stand-in checkout page in mock mode
export function mockCheckout(req, res) {
  res.json({
    message: 'Mock Paystack checkout. Call GET /api/payments/verify/' +
      req.params.reference + ' (as the customer) to complete the payment.',
  });
}
