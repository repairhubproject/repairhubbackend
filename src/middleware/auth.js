import jwt from 'jsonwebtoken';
import db from '../config/db.js';
import { ApiError, asyncH } from './error.js';

export const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

export function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}

// auth() — any logged-in user; auth('admin', 'technician') — restrict to roles.
export function auth(...roles) {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return next(new ApiError(401, 'Authentication required'));
    let payload;
    try {
      payload = jwt.verify(token, JWT_SECRET);
    } catch {
      return next(new ApiError(401, 'Invalid or expired token'));
    }
    if (roles.length && !roles.includes(payload.role)) {
      return next(new ApiError(403, 'You do not have permission to perform this action'));
    }
    req.user = payload;
    next();
  };
}

// Loads the technician profile for the logged-in technician onto req.technician.
export const loadTechnician = asyncH(async (req, res, next) => {
  const { rows } = await db.query('SELECT * FROM technician_profiles WHERE user_id = $1', [req.user.id]);
  if (!rows.length) throw new ApiError(400, 'Complete your technician profile first (PUT /api/technicians/me)');
  req.technician = rows[0];
  next();
});
