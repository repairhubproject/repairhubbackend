import { ApiError, asyncH } from '../middleware/error.js';
import { geocodeAddress, locateByIp } from '../utils/geocode.js';

// GET /api/geo/locate — approximate the caller's location from their IP.
// City-level accuracy; frontends should prefer the device GPS and use this
// as the no-permission fallback.
export const locate = asyncH(async (req, res) => {
  const location = await locateByIp(req.ip);
  if (!location) throw new ApiError(503, 'Could not determine location from IP');
  res.json({ location: { ...location, source: 'ip' } });
});

// GET /api/geo/geocode?q=<address> — turn a text address into coordinates.
export const geocode = asyncH(async (req, res) => {
  const { q } = req.query;
  if (!q) throw new ApiError(400, 'Query parameter "q" is required');
  const location = await geocodeAddress(q);
  if (!location) throw new ApiError(404, `Could not geocode "${q}"`);
  res.json({ location: { ...location, source: 'geocoded' } });
});
