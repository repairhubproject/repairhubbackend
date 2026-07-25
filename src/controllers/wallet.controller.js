import db from '../config/db.js';
import { ApiError, asyncH } from '../middleware/error.js';
import { initiateTransfer } from '../utils/paystack.js';
import { notify } from '../utils/notify.js';

// GET /api/wallet — balance and transaction history
export const getWallet = asyncH(async (req, res) => {
  const wallet = await db.query('SELECT * FROM wallets WHERE user_id = $1', [req.user.id]);
  if (!wallet.rows.length) return res.json({ balance: 0, transactions: [] });
  const tx = await db.query(
    `SELECT amount, type, description, created_at FROM wallet_transactions
      WHERE wallet_id = $1 ORDER BY created_at DESC`,
    [wallet.rows[0].id]
  );
  res.json({ balance: Number(wallet.rows[0].balance), transactions: tx.rows });
});

// POST /api/wallet/withdraw — technician payout via Paystack Transfers.
// Requires a verified bank account (POST /api/technicians/me/bank) first.
export const withdraw = asyncH(async (req, res) => {
  const amount = Number(req.body.amount);
  if (!amount || amount <= 0) throw new ApiError(400, 'A positive amount is required');

  if (!req.technician.paystack_recipient_code) {
    throw new ApiError(400, 'Add and verify your bank account first (POST /api/technicians/me/bank)');
  }
  const wallet = await db.query('SELECT * FROM wallets WHERE user_id = $1', [req.user.id]);
  if (!wallet.rows.length || Number(wallet.rows[0].balance) < amount) {
    throw new ApiError(400, 'Insufficient wallet balance');
  }

  const transfer = await initiateTransfer({
    amount,
    recipient_code: req.technician.paystack_recipient_code,
    reason: 'RepairHub technician payout',
  });

  await db.query('UPDATE wallets SET balance = balance - $2 WHERE id = $1',
    [wallet.rows[0].id, amount]);
  await db.query(
    `INSERT INTO wallet_transactions (wallet_id, amount, type, description)
     VALUES ($1, $2, 'debit', $3)`,
    [wallet.rows[0].id, amount,
     `Payout to ${req.technician.account_name || 'bank account'} (${transfer.transfer_code})`]
  );
  await notify(req.user.id, 'payout', 'Payout initiated',
    `₦${amount.toLocaleString()} is on its way to your ${req.technician.account_name || 'bank'} account.`);

  const updated = await db.query('SELECT balance FROM wallets WHERE id = $1', [wallet.rows[0].id]);
  res.json({
    message: 'Withdrawal processed',
    transfer_code: transfer.transfer_code,
    balance: Number(updated.rows[0].balance),
  });
});
