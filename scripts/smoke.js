// End-to-end smoke test of the full RepairHub flow against the in-memory DB.
// Usage: npm run smoke
process.env.USE_PG_MEM = 'true';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'smoke-test-secret';

// Dynamic imports so the env vars above are set before any module reads them.
const { default: bcrypt } = await import('bcryptjs');
const { default: app } = await import('../src/app.js');
const { default: db } = await import('../src/config/db.js');

const PORT = 4155;
const BASE = `http://localhost:${PORT}/api`;

let passed = 0;
let failed = 0;

function check(name, cond, detail) {
  if (cond) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? ` — ${JSON.stringify(detail)}` : ''}`);
  }
}

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  return { status: res.status, data };
}

async function main() {
  const hash = await bcrypt.hash('Admin123!', 10);
  await db.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ('Platform Admin', 'admin@repairhub.ng', $1, 'admin')`, [hash]);

  const server = app.listen(PORT);
  try {
    // 1. Health
    let r = await api('GET', '/health');
    check('health check', r.status === 200 && r.data.status === 'ok', r.data);

    // 2. Register customer + technician, login admin
    r = await api('POST', '/auth/register', {
      body: { name: 'Ada Customer', email: 'ada@test.ng', password: 'password123', role: 'customer' },
    });
    check('register customer', r.status === 201 && r.data.token, r.data);
    const customer = r.data.token;

    r = await api('POST', '/auth/register', {
      body: { name: 'Tunde Technician', email: 'tunde@test.ng', password: 'password123', role: 'technician' },
    });
    check('register technician', r.status === 201 && r.data.token, r.data);
    check('technician signup creates pending profile',
      r.data.profile?.verification_status === 'pending', r.data);
    const tech = r.data.token;

    r = await api('GET', '/notifications', { token: tech });
    check('technician notified that verification is pending',
      r.status === 200 && r.data.notifications.some((n) => n.type === 'verification'), r.data);

    r = await api('POST', '/auth/register', {
      body: { name: 'Ada Again', email: 'ada@test.ng', password: 'password123' },
    });
    check('duplicate email rejected (409)', r.status === 409, r.data);

    r = await api('POST', '/auth/login', { body: { email: 'admin@repairhub.ng', password: 'Admin123!' } });
    check('admin login', r.status === 200 && r.data.user.role === 'admin', r.data);
    const admin = r.data.token;

    // Signup alone must reach the queue and the admins — before any profile edit.
    r = await api('GET', '/admin/technicians?status=pending', { token: admin });
    check('signup alone puts technician in verification queue',
      r.status === 200 && r.data.technicians.length === 1, r.data);

    r = await api('GET', '/notifications', { token: admin });
    check('admin notified of technician signup',
      r.status === 200 && r.data.notifications.some((n) => n.type === 'technician_signup'), r.data);

    // 3. Categories
    r = await api('GET', '/categories');
    check('list seeded categories', r.status === 200 && r.data.categories.length >= 16, r.data);
    const phoneCat = r.data.categories.find((c) => c.slug === 'smartphones');

    // 4. Technician profile + admin verification
    r = await api('PUT', '/technicians/me', {
      token: tech,
      body: {
        bio: 'Phone repair specialist, 5 years experience',
        skills: 'screen replacement, battery, water damage',
        address: 'Ikeja, Lagos', lat: 6.6018, lng: 3.3515,
        service_radius_km: 25, base_fee: 2000,
        id_document_url: 'https://res.cloudinary.com/demo/id-card.jpg',
        category_ids: [phoneCat.id],
      },
    });
    check('technician creates profile', r.status === 200 && r.data.profile.categories.length === 1, r.data);
    const techProfileId = r.data.profile.id;

    r = await api('GET', '/requests/available', { token: tech });
    check('unverified technician blocked from requests (403)', r.status === 403, r.data);

    r = await api('GET', '/admin/technicians?status=pending', { token: admin });
    check('admin sees pending technician', r.status === 200 && r.data.technicians.length === 1, r.data);

    r = await api('PATCH', `/admin/technicians/${techProfileId}/verify`, {
      token: admin, body: { decision: 'approved' },
    });
    check('admin approves technician', r.status === 200 && r.data.profile.verification_status === 'approved', r.data);

    r = await api('PATCH', `/admin/technicians/${techProfileId}/verify`, { token: customer, body: { decision: 'approved' } });
    check('customer blocked from admin route (403)', r.status === 403, r.data);

    // 5. Technician search
    r = await api('GET', '/technicians?category=smartphones&lat=6.45&lng=3.39');
    check('search finds nearby technician', r.status === 200 && r.data.technicians.length === 1
      && r.data.technicians[0].distance_km < 25, r.data);

    // 6. Customer creates repair request
    r = await api('POST', '/requests', {
      token: customer,
      body: {
        category_id: phoneCat.id,
        title: 'Cracked iPhone 12 screen',
        description: 'Dropped it, screen shattered but phone still works.',
        photos: ['https://res.cloudinary.com/demo/crack1.jpg'],
        address: 'Yaba, Lagos', lat: 6.5095, lng: 3.3711,
      },
    });
    check('customer creates repair request', r.status === 201 && r.data.request.status === 'open', r.data);
    const requestId = r.data.request.id;

    r = await api('GET', '/notifications', { token: tech });
    check('technician notified of new request',
      r.status === 200 && r.data.notifications.some((n) => n.type === 'new_request'), r.data);

    // 7. Technician quotes
    r = await api('GET', '/requests/available', { token: tech });
    check('technician sees matching open request', r.status === 200 && r.data.requests.length === 1, r.data);

    r = await api('POST', `/requests/${requestId}/quotations`, {
      token: tech, body: { amount: 35000, message: 'Original screen, same-day fix', estimated_days: 1 },
    });
    check('technician submits quotation', r.status === 201, r.data);
    const quoteId = r.data.quotation.id;

    // 8. Customer compares + accepts -> booking
    r = await api('GET', `/requests/${requestId}/quotations`, { token: customer });
    check('customer sees quotations', r.status === 200 && r.data.quotations.length === 1, r.data);

    r = await api('POST', `/quotations/${quoteId}/accept`, {
      token: customer, body: { scheduled_at: new Date(Date.now() + 86400000).toISOString() },
    });
    check('customer accepts quote -> booking created', r.status === 201 && r.data.booking.status === 'scheduled', r.data);
    const bookingId = r.data.booking.id;

    // 9. Technician progresses the job
    r = await api('PATCH', `/bookings/${bookingId}/status`, {
      token: tech, body: { status: 'in_progress', note: 'Screen ordered, starting repair' },
    });
    check('technician sets in_progress', r.status === 200 && r.data.booking.status === 'in_progress', r.data);

    r = await api('PATCH', `/bookings/${bookingId}/status`, {
      token: tech, body: { status: 'completed', note: 'Screen replaced and tested' },
    });
    check('technician sets completed', r.status === 200 && r.data.booking.status === 'completed', r.data);

    r = await api('POST', `/bookings/${bookingId}/warranty`, {
      token: tech, body: { duration_days: 30, terms: 'Covers screen defects, not new physical damage' },
    });
    check('warranty issued', r.status === 201 && r.data.warranty.duration_days === 30, r.data);

    // 10. Payment (mock Paystack)
    r = await api('POST', `/payments/bookings/${bookingId}/initialize`, { token: customer });
    check('payment initialized (mock mode)', r.status === 201 && r.data.mock_mode === true, r.data);
    const reference = r.data.reference;

    r = await api('GET', `/payments/verify/${reference}`, { token: customer });
    check('payment verified -> paid', r.status === 200 && r.data.payment.status === 'paid', r.data);

    r = await api('GET', '/wallet', { token: tech });
    check('technician wallet credited (35000 - 10% = 31500)',
      r.status === 200 && r.data.balance === 31500, r.data);

    // Payouts require a verified bank account (Paystack resolve + transfer recipient)
    r = await api('POST', '/wallet/withdraw', { token: tech, body: { amount: 10000 } });
    check('withdraw blocked without bank account (400)', r.status === 400, r.data);

    r = await api('GET', '/payments/banks', { token: tech });
    check('banks list available', r.status === 200 && r.data.banks.length > 0, r.data);

    r = await api('POST', '/technicians/me/bank', {
      token: tech, body: { bank_code: '058', account_number: '0123456789' },
    });
    check('bank account resolved + transfer recipient created',
      r.status === 200 && r.data.bank_account.account_name === 'Tunde Technician', r.data);

    r = await api('POST', '/wallet/withdraw', { token: tech, body: { amount: 10000 } });
    check('technician withdraws payout via transfer',
      r.status === 200 && r.data.balance === 21500 && r.data.transfer_code, r.data);

    // 11. Review
    r = await api('POST', `/reviews/bookings/${bookingId}`, {
      token: customer, body: { rating: 5, comment: 'Fast and professional!' },
    });
    check('customer leaves review', r.status === 201 && r.data.review.rating === 5, r.data);

    r = await api('GET', `/technicians/${techProfileId}`);
    check('technician rating updated', r.status === 200
      && Number(r.data.technician.rating_avg) === 5 && r.data.technician.reviews.length === 1, r.data);

    // 12. Warranty history + booking detail
    r = await api('GET', '/warranties/mine', { token: customer });
    check('customer warranty history', r.status === 200 && r.data.warranties.length === 1, r.data);

    r = await api('GET', `/bookings/${bookingId}`, { token: customer });
    check('booking detail with updates/warranty/payment', r.status === 200
      && r.data.job_updates.length === 2 && r.data.warranty && r.data.payment.status === 'paid', r.data);

    // 13. Admin analytics
    r = await api('GET', '/admin/analytics', { token: admin });
    check('admin analytics', r.status === 200
      && r.data.counts.jobs_completed === 1
      && r.data.revenue.platform_commission === 3500, r.data);

    // 14. Upload signature + device token registration
    r = await api('POST', '/uploads/signature', { token: customer });
    check('upload signature endpoint (mock without Cloudinary keys)',
      r.status === 200 && r.data.mock_mode === true && r.data.timestamp, r.data);

    r = await api('POST', '/notifications/devices', {
      token: customer, body: { token: 'fcm-test-device-token', platform: 'android' },
    });
    check('FCM device token registered', r.status === 201 && r.data.device.token === 'fcm-test-device-token', r.data);

    // 15. Auto location resolution (mocked geo services under NODE_ENV=test)
    r = await api('GET', '/geo/locate');
    check('IP geolocation endpoint', r.status === 200 && typeof r.data.location.lat === 'number', r.data);

    r = await api('GET', '/geo/geocode?q=Yaba%20Lagos');
    check('address geocoding endpoint', r.status === 200 && typeof r.data.location.lat === 'number', r.data);

    r = await api('POST', '/requests', {
      token: customer,
      body: {
        category_id: phoneCat.id,
        title: 'Laptop keyboard replacement',
        address: 'Surulere, Lagos', // no lat/lng — server should geocode
      },
    });
    check('request with address only auto-geocoded',
      r.status === 201 && r.data.location_source === 'geocoded' && r.data.request.lat !== null, r.data);
    const geoRequestId = r.data.request.id;

    r = await api('PATCH', `/requests/${geoRequestId}/cancel`, { token: customer });
    check('geo test request cancelled', r.status === 200, r.data);

    r = await api('GET', '/technicians?category=smartphones'); // no lat/lng at all
    check('search auto-centers on caller IP',
      r.status === 200 && r.data.search_center?.source === 'ip'
      && typeof r.data.technicians[0]?.distance_km === 'number', r.data);

    // 16. Auth guards
    r = await api('GET', '/requests/mine');
    check('unauthenticated request rejected (401)', r.status === 401, r.data);
  } finally {
    server.close();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('Smoke test crashed:', err);
  process.exit(1);
});
