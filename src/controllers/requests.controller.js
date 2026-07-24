import db from '../config/db.js';
import { ApiError, asyncH } from '../middleware/error.js';
import { distanceKm } from '../utils/geo.js';
import { resolveLocation } from '../utils/geocode.js';
import { notify } from '../utils/notify.js';

const parsePhotos = (r) => ({ ...r, photos: JSON.parse(r.photos || '[]') });

// POST /api/requests — customer creates a repair request
export const createRequest = asyncH(async (req, res) => {
  const { category_id, title, description, photos, address, lat, lng } = req.body;
  if (!category_id || !title) throw new ApiError(400, 'category_id and title are required');
  const cat = await db.query('SELECT id, name FROM service_categories WHERE id = $1', [category_id]);
  if (!cat.rows.length) throw new ApiError(400, 'Unknown category_id');
  if (photos !== undefined && !Array.isArray(photos)) {
    throw new ApiError(400, 'photos must be an array of URLs');
  }

  // Auto-resolve coordinates: client GPS > geocoded address > caller IP.
  const location = await resolveLocation({ lat, lng, address, ip: req.ip });

  const { rows } = await db.query(
    `INSERT INTO repair_requests (customer_id, category_id, title, description, photos, address, lat, lng)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [req.user.id, category_id, title, description || null,
     JSON.stringify(photos || []), address || null, location?.lat ?? null, location?.lng ?? null]
  );
  const request = rows[0];

  // Notify verified technicians who serve this category.
  const techs = await db.query(
    `SELECT tp.user_id FROM technician_profiles tp
       JOIN technician_categories tc ON tc.technician_id = tp.id
      WHERE tc.category_id = $1 AND tp.verification_status = 'approved' AND tp.is_available = true`,
    [category_id]
  );
  for (const t of techs.rows) {
    await notify(t.user_id, 'new_request', 'New repair request',
      `"${title}" in ${cat.rows[0].name} is open for quotations.`);
  }

  res.status(201).json({ request: parsePhotos(request), location_source: location?.source ?? null });
});

// GET /api/requests/mine — customer's own requests
export const myRequests = asyncH(async (req, res) => {
  const { rows } = await db.query(
    `SELECT rr.*, c.name AS category_name FROM repair_requests rr
       JOIN service_categories c ON c.id = rr.category_id
      WHERE rr.customer_id = $1 ORDER BY rr.created_at DESC`,
    [req.user.id]
  );
  res.json({ requests: rows.map(parsePhotos) });
});

// GET /api/requests/available — open requests matching the technician's categories/area
export const availableRequests = asyncH(async (req, res) => {
  if (req.technician.verification_status !== 'approved') {
    throw new ApiError(403, 'Your technician profile has not been approved yet');
  }
  const { rows } = await db.query(
    `SELECT rr.*, c.name AS category_name FROM repair_requests rr
       JOIN service_categories c ON c.id = rr.category_id
      WHERE rr.status = 'open'
        AND rr.category_id IN (
          SELECT category_id FROM technician_categories WHERE technician_id = $1)
        AND rr.id NOT IN (
          SELECT request_id FROM quotations WHERE technician_id = $1)
      ORDER BY rr.created_at DESC`,
    [req.technician.id]
  );
  const withDistance = rows
    .map((r) => ({
      ...parsePhotos(r),
      distance_km: distanceKm(req.technician.lat, req.technician.lng, r.lat, r.lng),
    }))
    .filter((r) => r.distance_km === null || r.distance_km <= Number(req.technician.service_radius_km));
  res.json({ requests: withDistance });
});

// GET /api/requests/:id — owner, quoting technicians, or admin
export const getRequest = asyncH(async (req, res) => {
  const { rows } = await db.query(
    `SELECT rr.*, c.name AS category_name FROM repair_requests rr
       JOIN service_categories c ON c.id = rr.category_id WHERE rr.id = $1`,
    [req.params.id]
  );
  if (!rows.length) throw new ApiError(404, 'Repair request not found');
  const request = rows[0];
  if (req.user.role === 'customer' && request.customer_id !== req.user.id) {
    throw new ApiError(403, 'Not your repair request');
  }
  res.json({ request: parsePhotos(request) });
});

// PATCH /api/requests/:id/cancel — customer cancels an open request
export const cancelRequest = asyncH(async (req, res) => {
  const { rows } = await db.query(
    `UPDATE repair_requests SET status = 'cancelled'
      WHERE id = $1 AND customer_id = $2 AND status = 'open' RETURNING *`,
    [req.params.id, req.user.id]
  );
  if (!rows.length) throw new ApiError(400, 'Request not found, not yours, or no longer open');
  res.json({ request: parsePhotos(rows[0]) });
});
