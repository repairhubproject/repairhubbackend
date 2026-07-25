// Automatic location resolution (all free services):
//   1. explicit lat/lng from the client (browser/mobile GPS) — most accurate
//   2. forward-geocoding of a text address — Nominatim (no key) or LocationIQ (free key)
//   3. IP-based lookup via ipwho.is (no key) — city-level accuracy, last resort
// In tests (NODE_ENV=test) deterministic Lagos coordinates are returned so the
// suite never depends on external services.

const LOCATIONIQ_KEY = process.env.LOCATIONIQ_API_KEY;
const isTest = process.env.NODE_ENV === 'test';

// Nominatim allows max 1 req/s — cache aggressively (addresses repeat often).
const geocodeCache = new Map();

export async function geocodeAddress(query) {
  if (!query || !query.trim()) return null;
  if (isTest) return { lat: 6.5095, lng: 3.3711, display_name: `${query} (mock)` };

  const key = query.toLowerCase().trim();
  if (geocodeCache.has(key)) return geocodeCache.get(key);
  try {
    let url;
    const headers = {};
    if (LOCATIONIQ_KEY) {
      url = `https://us1.locationiq.com/v1/search?key=${LOCATIONIQ_KEY}&format=json&limit=1&countrycodes=ng&q=${encodeURIComponent(query)}`;
    } else {
      url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ng&q=${encodeURIComponent(query)}`;
      headers['User-Agent'] = 'RepairHub/1.0 (capstone project)'; // required by Nominatim policy
    }
    const res = await fetch(url, { headers });
    if (!res.ok) return null;
    const data = await res.json();
    const hit = Array.isArray(data) && data.length
      ? { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon), display_name: data[0].display_name }
      : null;
    geocodeCache.set(key, hit);
    return hit;
  } catch {
    return null;
  }
}

// Reverse-geocoding: coordinates -> human-readable address. Used to fill the
// address field after the browser hands us precise GPS coordinates.
const reverseCache = new Map();

export async function reverseGeocode(lat, lng) {
  if (lat == null || lng == null || Number.isNaN(Number(lat)) || Number.isNaN(Number(lng))) return null;
  if (isTest) return { display_name: `Lagos, Nigeria (mock ${lat},${lng})` };

  const key = `${Number(lat).toFixed(5)},${Number(lng).toFixed(5)}`;
  if (reverseCache.has(key)) return reverseCache.get(key);
  try {
    let url;
    const headers = {};
    if (LOCATIONIQ_KEY) {
      url = `https://us1.locationiq.com/v1/reverse?key=${LOCATIONIQ_KEY}&format=json&lat=${lat}&lon=${lng}`;
    } else {
      url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;
      headers['User-Agent'] = 'RepairHub/1.0 (capstone project)'; // required by Nominatim policy
    }
    const res = await fetch(url, { headers });
    if (!res.ok) return null;
    const data = await res.json();
    const hit = data && data.display_name ? { display_name: data.display_name } : null;
    reverseCache.set(key, hit);
    return hit;
  } catch {
    return null;
  }
}

const PRIVATE_IP = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fc|fe80)/i;

export async function locateByIp(ip) {
  if (isTest) return { lat: 6.455, lng: 3.3941, city: 'Lagos', region: 'Lagos' };
  try {
    const clean = (ip || '').replace(/^::ffff:/, '');
    // Private/loopback IPs (local dev) — let ipwho.is resolve the server's public IP.
    const target = !clean || PRIVATE_IP.test(clean) ? '' : clean;
    const res = await fetch(`https://ipwho.is/${target}`);
    const data = await res.json();
    if (!data.success) return null;
    return { lat: data.latitude, lng: data.longitude, city: data.city, region: data.region };
  } catch {
    return null;
  }
}

// Best-known coordinates for a request: explicit > geocoded address > caller IP.
// Returns { lat, lng, source } or null when nothing could be resolved.
export async function resolveLocation({ lat, lng, address, ip }) {
  if (lat !== undefined && lat !== null && lng !== undefined && lng !== null) {
    return { lat: Number(lat), lng: Number(lng), source: 'client' };
  }
  const geocoded = await geocodeAddress(address);
  if (geocoded) return { lat: geocoded.lat, lng: geocoded.lng, source: 'geocoded' };
  const byIp = await locateByIp(ip);
  if (byIp) return { lat: byIp.lat, lng: byIp.lng, source: 'ip' };
  return null;
}
