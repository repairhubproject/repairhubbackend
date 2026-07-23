import db from '../config/db.js';
import { ApiError, asyncH } from '../middleware/error.js';

// GET /api/categories — public
export const listCategories = asyncH(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM service_categories ORDER BY name');
  res.json({ categories: rows });
});

// POST /api/categories — admin only
export const createCategory = asyncH(async (req, res) => {
  const { name } = req.body;
  if (!name) throw new ApiError(400, 'name is required');
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
  const { rows } = await db.query(
    'INSERT INTO service_categories (name, slug) VALUES ($1, $2) RETURNING *',
    [name.trim(), slug]
  );
  res.status(201).json({ category: rows[0] });
});

