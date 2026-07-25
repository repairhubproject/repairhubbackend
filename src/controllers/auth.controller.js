import bcrypt from 'bcryptjs';
import db from '../config/db.js';
import { ApiError, asyncH } from '../middleware/error.js';
import { signToken } from '../middleware/auth.js';
import { announceTechnicianSignup } from '../utils/notify.js';

const publicUser = (u) => ({
  id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, created_at: u.created_at,
});

// POST /api/auth/register — role may be "customer" or "technician"
export const register = asyncH(async (req, res) => {
  const { name, email, phone, password, role = 'customer' } = req.body;
  if (!name || !email || !password) throw new ApiError(400, 'name, email and password are required');
  if (password.length < 8) throw new ApiError(400, 'Password must be at least 8 characters');
  if (!['customer', 'technician'].includes(role)) {
    throw new ApiError(400, 'role must be "customer" or "technician"');
  }
  const password_hash = await bcrypt.hash(password, 10);
  const { rows } = await db.query(
    `INSERT INTO users (name, email, phone, password_hash, role)
     VALUES ($1, lower($2), $3, $4, $5) RETURNING *`,
    [name, email, phone || null, password_hash, role]
  );
  const user = rows[0];
  await db.query('INSERT INTO wallets (user_id) VALUES ($1)', [user.id]);

  // Technicians get their profile row up front so they enter the admin
  // verification queue at signup rather than only after PUT /api/technicians/me.
  let profile = null;
  if (role === 'technician') {
    const created = await db.query(
      `INSERT INTO technician_profiles (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING RETURNING *`,
      [user.id]
    );
    profile = created.rows[0] || null;
    await announceTechnicianSignup(user);
  }

  res.status(201).json({
    token: signToken(user),
    user: publicUser(user),
    ...(profile ? { profile } : {}),
  });
});

// POST /api/auth/login
export const login = asyncH(async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) throw new ApiError(400, 'email and password are required');
  const { rows } = await db.query('SELECT * FROM users WHERE email = lower($1)', [email]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new ApiError(401, 'Invalid email or password');
  }
  res.json({ token: signToken(user), user: publicUser(user) });
});

// GET /api/auth/me
export const me = asyncH(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
  if (!rows.length) throw new ApiError(404, 'User not found');
  res.json({ user: publicUser(rows[0]) });
});
