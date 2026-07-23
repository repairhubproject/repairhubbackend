import db from '../config/db.js';
import { ApiError, asyncH } from '../middleware/error.js';

// GET /api/notifications — current user's notifications, newest first
export const listNotifications = asyncH(async (req, res) => {
  const { rows } = await db.query(
    'SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC',
    [req.user.id]
  );
  res.json({ notifications: rows });
});

// PATCH /api/notifications/:id/read
export const markRead = asyncH(async (req, res) => {
  const { rows } = await db.query(
    'UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2 RETURNING *',
    [req.params.id, req.user.id]
  );
  if (!rows.length) throw new ApiError(404, 'Notification not found');
  res.json({ notification: rows[0] });
});

// PATCH /api/notifications/read-all
export const markAllRead = asyncH(async (req, res) => {
  await db.query('UPDATE notifications SET is_read = true WHERE user_id = $1', [req.user.id]);
  res.json({ message: 'All notifications marked as read' });
});

// POST /api/notifications/devices — register an FCM device token for push
export const registerDevice = asyncH(async (req, res) => {
  const { token, platform = 'android' } = req.body;
  if (!token) throw new ApiError(400, 'token is required');
  // Re-registering an existing token moves it to the current user (shared devices).
  await db.query('DELETE FROM device_tokens WHERE token = $1', [token]);
  const { rows } = await db.query(
    'INSERT INTO device_tokens (user_id, token, platform) VALUES ($1, $2, $3) RETURNING *',
    [req.user.id, token, platform]
  );
  res.status(201).json({ device: rows[0] });
});
