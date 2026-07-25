import db from '../config/db.js';
import { ApiError, asyncH } from '../middleware/error.js';
import { distanceKm } from '../utils/geo.js';
import { resolveLocation, locateByIp } from '../utils/geocode.js';
import { resolveAccount, createTransferRecipient, mockMode } from '../utils/paystack.js';

async function categoriesFor(technicianIds) {
  if (!technicianIds.length) return {};
  const placeholders = technicianIds.map((_, i) => `$${i + 1}`).join(', ');
  const { rows } = await db.query(
    `SELECT tc.technician_id, c.id, c.name, c.slug
       FROM technician_categories tc
       JOIN service_categories c ON c.id = tc.category_id
      WHERE tc.technician_id IN (${placeholders})`,
    technicianIds
  );
  const map = {};
  for (const r of rows) {
    (map[r.technician_id] ||= []).push({ id: r.id, name: r.name, slug: r.slug });
  }
  return map;
}

// PUT /api/technicians/me — create/update own service profile
export const upsertMyProfile = asyncH(async (req, res) => {
  const {
    bio, skills, address, lat, lng, service_radius_km, base_fee,
    id_document_url, is_available, category_ids,
  } = req.body;

  const existing = await db.query('SELECT id, lat, lng FROM technician_profiles WHERE user_id = $1', [req.user.id]);

  // Auto-resolve coordinates when not supplied: geocode a provided address, or
  // fall back to the caller's IP for brand-new profiles. Existing coordinates
  // are never overwritten unless new location data actually arrives.
  let resolvedLat = lat ?? null;
  let resolvedLng = lng ?? null;
  const hasCoords = existing.rows[0]?.lat != null && existing.rows[0]?.lng != null;
  if ((resolvedLat === null || resolvedLng === null) && (address || !hasCoords)) {
    const location = await resolveLocation({ address, ip: req.ip });
    if (location) {
      resolvedLat = location.lat;
      resolvedLng = location.lng;
    }
  }

  let profile;
  if (existing.rows.length) {
    const { rows } = await db.query(
      `UPDATE technician_profiles SET
         bio = COALESCE($2, bio),
         skills = COALESCE($3, skills),
         address = COALESCE($4, address),
         lat = COALESCE($5, lat),
         lng = COALESCE($6, lng),
         service_radius_km = COALESCE($7, service_radius_km),
         base_fee = COALESCE($8, base_fee),
         id_document_url = COALESCE($9, id_document_url),
         is_available = COALESCE($10, is_available)
       WHERE user_id = $1 RETURNING *`,
      [req.user.id, bio, skills, address, resolvedLat, resolvedLng, service_radius_km, base_fee, id_document_url, is_available]
    );
    profile = rows[0];
  } else {
    const { rows } = await db.query(
      `INSERT INTO technician_profiles
         (user_id, bio, skills, address, lat, lng, service_radius_km, base_fee, id_document_url, is_available)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, 15), $8, $9, COALESCE($10, true))
       RETURNING *`,
      [req.user.id, bio, skills, address, resolvedLat, resolvedLng, service_radius_km, base_fee, id_document_url, is_available]
    );
    profile = rows[0];
  }

  if (Array.isArray(category_ids)) {
    await db.query('DELETE FROM technician_categories WHERE technician_id = $1', [profile.id]);
    for (const cid of category_ids) {
      await db.query(
        'INSERT INTO technician_categories (technician_id, category_id) VALUES ($1, $2)',
        [profile.id, cid]
      );
    }
  }
  const cats = await categoriesFor([profile.id]);
  res.json({ profile: { ...profile, categories: cats[profile.id] || [] } });
});

// GET /api/technicians/me
export const getMyProfile = asyncH(async (req, res) => {
  const cats = await categoriesFor([req.technician.id]);
  res.json({ profile: { ...req.technician, categories: cats[req.technician.id] || [] } });
});

// POST /api/technicians/me/bank — verify payout account via Paystack account
// resolution (free) and register a transfer recipient for payouts.
export const setBankAccount = asyncH(async (req, res) => {
  const { bank_code, account_number } = req.body;
  if (!bank_code || !account_number) throw new ApiError(400, 'bank_code and account_number are required');

  const user = await db.query('SELECT name FROM users WHERE id = $1', [req.user.id]);
  const resolved = await resolveAccount(account_number, bank_code, user.rows[0].name);
  const recipient = await createTransferRecipient({
    name: resolved.account_name, account_number, bank_code,
  });

  const { rows } = await db.query(
    `UPDATE technician_profiles SET
       bank_code = $2, account_number = $3, account_name = $4, paystack_recipient_code = $5
     WHERE user_id = $1
     RETURNING id, bank_code, account_number, account_name`,
    [req.user.id, bank_code, account_number, resolved.account_name, recipient.recipient_code]
  );
  res.json({
    bank_account: rows[0],
    verified_via: mockMode ? 'mock' : 'paystack',
    note: 'Account name resolved from the bank — admins compare it with the registered name during verification.',
  });
});

// GET /api/technicians — public search: ?category=<slug>&lat=&lng=&radius_km=&q=
export const searchTechnicians = asyncH(async (req, res) => {
  const { category, lat, lng, radius_km, q } = req.query;
  const params = [];
  let sql = `
    SELECT tp.*, u.name, u.phone
      FROM technician_profiles tp
      JOIN users u ON u.id = tp.user_id
     WHERE tp.verification_status = 'approved' AND tp.is_available = true`;
  if (category) {
    params.push(category);
    sql += ` AND tp.id IN (
      SELECT tc.technician_id FROM technician_categories tc
        JOIN service_categories c ON c.id = tc.category_id
       WHERE c.slug = $${params.length})`;
  }
  if (q) {
    params.push(`%${q.toLowerCase()}%`);
    sql += ` AND (lower(u.name) LIKE $${params.length} OR lower(COALESCE(tp.skills, '')) LIKE $${params.length})`;
  }
  const { rows } = await db.query(sql, params);

  // Search center: explicit lat/lng wins; otherwise auto-locate the caller by IP
  // so distance sorting and service-area filtering work with zero client effort.
  let center = null;
  if (lat !== undefined && lng !== undefined) {
    center = { lat: parseFloat(lat), lng: parseFloat(lng), source: 'client' };
  } else {
    const byIp = await locateByIp(req.ip);
    if (byIp) center = { lat: byIp.lat, lng: byIp.lng, city: byIp.city, source: 'ip' };
  }

  let results = rows;
  if (center) {
    const radius = radius_km ? parseFloat(radius_km) : null;
    results = rows
      .map((t) => ({ ...t, distance_km: distanceKm(center.lat, center.lng, t.lat, t.lng) }))
      .filter((t) => {
        if (t.distance_km === null) return true;
        // Inside the technician's own service area, or the radius the caller asked for.
        const limit = radius ?? Number(t.service_radius_km);
        return t.distance_km <= limit;
      })
      .sort((a, b) => (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity));
  }

  const cats = await categoriesFor(results.map((t) => t.id));
  results = results.map(({ id_document_url, user_id, ...t }) => ({
    ...t, categories: cats[t.id] || [],
  }));
  res.json({ technicians: results, search_center: center });
});

// GET /api/technicians/:id — public profile with reviews
export const getTechnician = asyncH(async (req, res) => {
  const { rows } = await db.query(
    `SELECT tp.*, u.name FROM technician_profiles tp
       JOIN users u ON u.id = tp.user_id WHERE tp.id = $1`,
    [req.params.id]
  );
  if (!rows.length) throw new ApiError(404, 'Technician not found');
  const { id_document_url, user_id, ...profile } = rows[0];
  const cats = await categoriesFor([profile.id]);
  const reviews = await db.query(
    `SELECT r.rating, r.comment, r.created_at, u.name AS customer_name
       FROM reviews r JOIN users u ON u.id = r.customer_id
      WHERE r.technician_id = $1 ORDER BY r.created_at DESC`,
    [profile.id]
  );
  res.json({ technician: { ...profile, categories: cats[profile.id] || [], reviews: reviews.rows } });
});
