# RepairHub API Documentation

Complete reference for every endpoint of the RepairHub backend
(Node.js + Express + PostgreSQL). Ready-to-run examples for each endpoint are in
[`../api-examples.http`](../api-examples.http) (VS Code REST Client / Postman).

## Conventions

- **Base URL:** `https://repairhubbackend.onrender.com/api` (all paths below are relative to this)
- **Auth:** send `Authorization: Bearer <token>` — the token comes from register/login.
- **Content type:** `application/json` for all request bodies.
- **Errors:** every error is `{ "error": "<message>" }` with an appropriate status:
  `400` (validation), `401` (missing/invalid token), `403` (wrong role or not yours),
  `404` (not found), `409` (duplicate unique value, e.g. email), `500` (server fault).
- **Roles:** `customer`, `technician`, `admin`. Role-restricted endpoints return `403`
  for other roles. The admin account is seeded from `ADMIN_EMAIL`/`ADMIN_PASSWORD`.
- **Money:** all amounts are in naira. Numeric database columns are returned as
  strings (e.g. `"35000.00"`) — parse client-side.
- **Status lifecycles:**
  - repair request: `open → booked → in_progress → completed` (or `cancelled`)
  - quotation: `pending → accepted | rejected | withdrawn`
  - booking: `scheduled → in_progress → completed` (or `cancelled`)
  - payment: `pending → paid` (or `refunded`)

### Health

`GET /health` — public liveness check.

```json
{ "status": "ok", "service": "repairhub-api" }
```

## Auth

### Register — `POST /auth/register` (public)

Body: `name`*, `email`*, `password`* (min 8 chars), `phone`, `role` (`customer` default, or `technician`).

```json
{ "name": "Ada Customer", "email": "ada@example.com", "password": "password123", "role": "customer" }
```

`201`:

```json
{
  "token": "<jwt>",
  "user": { "id": 2, "name": "Ada Customer", "email": "ada@example.com", "phone": null, "role": "customer", "created_at": "2026-07-19T09:00:00.000Z" }
}
```

Errors: `400` missing fields / short password / bad role, `409` email already registered.

### Login — `POST /auth/login` (public)

Body: `email`*, `password`*. `200` returns the same `{ token, user }` shape as register.
Errors: `401` invalid credentials.

### Current user — `GET /auth/me` (any logged-in user)

`200`: `{ "user": { ... } }` — same user shape as above.

## Service categories

### List — `GET /categories` (public)

```json
{ "categories": [ { "id": 1, "name": "Smartphones", "slug": "smartphones" } ] }
```

16 categories are seeded (electronics, appliances, furniture, home services, automotive).

### Create — `POST /categories` (admin)

Body: `name`*. `201`: `{ "category": { "id": 17, "name": "Solar Systems", "slug": "solar-systems" } }`

## Technicians

### Create/update my profile — `PUT /technicians/me` (technician)

All fields optional; only provided fields change. `category_ids` replaces the full set.
If `lat`/`lng` are omitted, the server geocodes `address`; a brand-new profile with
neither falls back to the caller's IP location.

```json
{
  "bio": "Phone repair specialist, 5 years experience",
  "skills": "screen replacement, battery, water damage",
  "address": "Ikeja, Lagos",
  "lat": 6.6018, "lng": 3.3515,
  "service_radius_km": 25,
  "base_fee": 2000,
  "id_document_url": "https://res.cloudinary.com/.../id-card.jpg",
  "is_available": true,
  "category_ids": [1, 2]
}
```

`200`:

```json
{
  "profile": {
    "id": 1, "user_id": 3, "bio": "...", "skills": "...", "address": "Ikeja, Lagos",
    "lat": 6.6018, "lng": 3.3515, "service_radius_km": 25, "base_fee": "2000.00",
    "id_document_url": "https://...", "bank_code": null, "account_number": null,
    "account_name": null, "paystack_recipient_code": null,
    "verification_status": "pending", "is_available": true,
    "rating_avg": "0.00", "rating_count": 0, "created_at": "...",
    "categories": [ { "id": 1, "name": "Smartphones", "slug": "smartphones" } ]
  }
}
```

New profiles start as `verification_status: "pending"` — an admin must approve before
the technician can see requests or quote.

### My profile — `GET /technicians/me` (technician)

`200`: `{ "profile": { ... } }` (same shape). `400` if no profile exists yet.

### Verify bank account — `POST /technicians/me/bank` (technician)

Resolves the account name with Paystack (free) and registers a transfer recipient for
payouts. Required before `POST /wallet/withdraw`.

Body: `bank_code`*, `account_number`* (get codes from `GET /payments/banks`).

`200`:

```json
{
  "bank_account": { "id": 1, "bank_code": "058", "account_number": "0123456789", "account_name": "Tunde Technician" },
  "verified_via": "paystack",
  "note": "Account name resolved from the bank — admins compare it with the registered name during verification."
}
```

### Search — `GET /technicians` (public)

Query params (all optional): `category` (slug), `lat`, `lng`, `radius_km`, `q` (matches name/skills).
Only approved + available technicians are returned. With no `lat`/`lng` the search
auto-centers on the caller's IP. Results are distance-sorted and filtered by each
technician's own `service_radius_km` (or your `radius_km` override).

`200`:

```json
{
  "technicians": [
    {
      "id": 1, "name": "Tunde Technician", "phone": "+234...", "bio": "...", "skills": "...",
      "address": "Ikeja, Lagos", "lat": 6.6018, "lng": 3.3515, "service_radius_km": 25,
      "base_fee": "2000.00", "verification_status": "approved", "is_available": true,
      "rating_avg": "5.00", "rating_count": 1, "distance_km": 12.4,
      "categories": [ { "id": 1, "name": "Smartphones", "slug": "smartphones" } ]
    }
  ],
  "search_center": { "lat": 6.5244, "lng": 3.3792, "city": "Lagos", "source": "ip" }
}
```

`search_center.source` is `"client"` (you sent coords) or `"ip"`; it is `null` when
no center could be determined (then no distance filtering is applied).

### Public profile — `GET /technicians/:id` (public)

`200`: `{ "technician": { ...profile, "name": "...", "categories": [...], "reviews": [ { "rating": 5, "comment": "...", "created_at": "...", "customer_name": "Ada" } ] } }`
`404` if not found.

## Geo (automatic location)

### Locate by IP — `GET /geo/locate` (public)

City-level location of the caller. `200`:

```json
{ "location": { "lat": 6.5244, "lng": 3.3792, "city": "Lagos", "region": "Lagos", "source": "ip" } }
```

`503` if the IP service is unreachable.

### Geocode an address — `GET /geo/geocode?q=Yaba Lagos` (public)

`200`:

```json
{ "location": { "lat": 6.5115, "lng": 3.37, "display_name": "Yaba, ... Lagos, Nigeria", "source": "geocoded" } }
```

`400` missing `q`, `404` address not found.

## Repair requests

### Create — `POST /requests` (customer)

Body: `category_id`*, `title`*, `description`, `photos` (array of URLs), `address`, `lat`, `lng`.
Location auto-resolves (GPS > geocoded address > IP). Verified technicians serving the
category are notified immediately.

```json
{
  "category_id": 1,
  "title": "Cracked iPhone 12 screen",
  "description": "Dropped it, screen shattered but phone still works.",
  "photos": ["https://res.cloudinary.com/.../crack1.jpg"],
  "address": "Yaba, Lagos"
}
```

`201`:

```json
{
  "request": {
    "id": 1, "customer_id": 2, "category_id": 1, "title": "Cracked iPhone 12 screen",
    "description": "...", "photos": ["https://..."], "address": "Yaba, Lagos",
    "lat": 6.5115, "lng": 3.37, "status": "open", "created_at": "..."
  },
  "location_source": "geocoded"
}
```

Errors: `400` missing/unknown category, non-array `photos`.

### My requests — `GET /requests/mine` (customer)

`200`: `{ "requests": [ { ...request, "category_name": "Smartphones" } ] }` — newest first.

### Available requests — `GET /requests/available` (technician, approved only)

Open requests in the technician's categories, within their service radius, that they
have not already quoted. Each includes `distance_km` (null if either side lacks coords).
`403` if the profile is not yet approved.

### Request detail — `GET /requests/:id` (owner, technicians, admin)

`200`: `{ "request": { ...with category_name } }`. Customers can only view their own (`403`).

### Cancel — `PATCH /requests/:id/cancel` (customer)

Only while still `open`. `200`: `{ "request": { ..., "status": "cancelled" } }`.
`400` if not found, not yours, or already booked/closed.

## Quotations

### Submit — `POST /requests/:id/quotations` (technician, approved only)

One quote per technician per request. Body: `amount`*, `message`, `estimated_days`.
The customer is notified.

`201`:

```json
{ "quotation": { "id": 1, "request_id": 1, "technician_id": 1, "amount": "35000.00", "message": "Original screen, same-day fix", "estimated_days": 1, "status": "pending", "created_at": "..." } }
```

Errors: `400` non-positive amount or request no longer open, `403` unapproved, `409` already quoted.

### Compare — `GET /requests/:id/quotations` (customer, own request)

Sorted cheapest first, with the technician's reputation attached:

```json
{ "quotations": [ { "id": 1, "amount": "35000.00", "message": "...", "estimated_days": 1, "status": "pending", "technician_name": "Tunde Technician", "rating_avg": "5.00", "rating_count": 1, "base_fee": "2000.00" } ] }
```

### Accept — `POST /quotations/:id/accept` (customer)

Body: `scheduled_at` (ISO datetime, optional). Accepting: marks this quote `accepted`,
auto-rejects all other pending quotes, sets the request to `booked`, creates the
booking, notifies the technician, and schedules an appointment reminder (1 hour before
`scheduled_at`) for both parties.

`201`:

```json
{ "booking": { "id": 1, "request_id": 1, "quotation_id": 1, "customer_id": 2, "technician_id": 1, "scheduled_at": "2026-07-20T10:00:00.000Z", "status": "scheduled", "completed_at": null, "created_at": "..." } }
```

Errors: `403` not your request, `400` request already booked or quote no longer pending.

### Withdraw — `POST /quotations/:id/withdraw` (technician)

Only while `pending`. `200`: `{ "quotation": { ..., "status": "withdrawn" } }`.

## Bookings & warranties

### My bookings — `GET /bookings/mine` (customer or technician)

`200`: `{ "bookings": [ { ...booking, "title": "...", "description": "...", "category_name": "...", "customer_name": "...", "technician_name": "...", "quoted_amount": "35000.00" } ] }`

### Booking detail — `GET /bookings/:id` (its customer/technician, or admin)

```json
{
  "booking": { "id": 1, "status": "completed", "title": "...", "quoted_amount": "35000.00" },
  "job_updates": [ { "id": 1, "status": "in_progress", "note": "Screen ordered", "created_at": "..." } ],
  "warranty": { "id": 1, "duration_days": 30, "expires_at": "...", "terms": "..." },
  "payment": { "reference": "RH-1-...", "amount": "35000.00", "status": "paid", "paid_at": "..." }
}
```

`warranty`/`payment` are `null` until they exist.

### Update status — `PATCH /bookings/:id/status` (its technician)

Body: `status`* (`in_progress` or `completed`), `note`. Appends a job update, syncs the
repair request status, and notifies the customer. `completed` also stamps `completed_at`.
`400` if already completed/cancelled.

### Issue warranty — `POST /bookings/:id/warranty` (its technician, after completion)

Body: `duration_days`* (≥1), `terms`. Notifies the customer and schedules an expiry
reminder 7 days before the warranty ends.

`201`: `{ "warranty": { "id": 1, "booking_id": 1, "duration_days": 30, "expires_at": "...", "terms": "...", "created_at": "..." } }`
Errors: `400` booking not completed, `409` warranty already issued.

### My warranty history — `GET /warranties/mine` (customer)

`200`: `{ "warranties": [ { ...warranty, "completed_at": "...", "title": "...", "category_name": "..." } ] }`

## Payments & wallet

### Banks list — `GET /payments/banks` (any user)

`200`: `{ "banks": [ { "name": "GTBank", "code": "058" } ], "mock_mode": false }`

### Initialize payment — `POST /payments/bookings/:id/initialize` (its customer)

Only after the technician marks the repair `completed`. Computes the commission split
and creates a pending payment.

`201`:

```json
{ "reference": "RH-1-1752900000000", "authorization_url": "https://checkout.paystack.com/...", "mock_mode": false, "amount": 35000 }
```

Redirect the user to `authorization_url` to pay. In mock mode the URL points at the
built-in mock checkout. Errors: `400` not completed yet or already paid.

### Verify payment — `GET /payments/verify/:reference` (its customer)

Confirms with Paystack; on success marks the payment `paid`, credits the technician's
wallet with `amount − commission`, and notifies both sides. Idempotent — verifying an
already-paid reference returns it unchanged.

`200`: `{ "payment": { "id": 1, "booking_id": 1, "amount": "35000.00", "commission": "3500.00", "technician_earnings": "31500.00", "reference": "RH-1-...", "status": "paid", "paid_at": "..." } }`

### Webhook — `POST /payments/webhook` (Paystack servers)

Set this URL in your Paystack dashboard. Validates the `x-paystack-signature` HMAC and
settles `charge.success` events — payment completes even if the customer never returns
to the app. `200`: `{ "received": true }`.

### Mock checkout — `GET /payments/mock-checkout/:reference` (mock mode only)

Stand-in "checkout page" that tells you which verify call completes the payment.

### Wallet — `GET /wallet` (any user)

`200`: `{ "balance": 31500, "transactions": [ { "amount": "31500.00", "type": "credit", "description": "Earnings for \"...\" (ref RH-1-...)", "created_at": "..." } ] }`

### Withdraw — `POST /wallet/withdraw` (technician, verified bank required)

Body: `amount`*. Initiates a Paystack Transfer to the verified bank account and debits
the wallet.

`200`: `{ "message": "Withdrawal processed", "transfer_code": "TRF_...", "balance": 21500 }`
Errors: `400` no verified bank account, or insufficient balance.

## Uploads

### Signed upload — `POST /uploads/signature` (any user)

Returns signed parameters for a **direct-to-Cloudinary** upload (the file never passes
through this API). `200`:

```json
{
  "mock_mode": false, "cloud_name": "your-cloud", "api_key": "1234...",
  "timestamp": 1752900000, "folder": "repairhub", "signature": "sha1hex...",
  "upload_url": "https://api.cloudinary.com/v1_1/your-cloud/auto/upload"
}
```

Client flow: `POST` the file + `api_key`, `timestamp`, `folder`, `signature` to
`upload_url`, then send Cloudinary's returned `secure_url` to this API (in request
`photos` or profile `id_document_url`). Without Cloudinary keys the response has
`mock_mode: true` and a hint message.

## Reviews

### Review a repair — `POST /reviews/bookings/:id` (its customer, completed bookings)

One review per booking. Body: `rating`* (integer 1–5), `comment`. Updates the
technician's aggregate rating and notifies them.

`201`: `{ "review": { "id": 1, "booking_id": 1, "rating": 5, "comment": "Fast and professional!", "created_at": "..." } }`
Errors: `400` invalid rating or booking not completed, `409` already reviewed.

## Notifications

### List — `GET /notifications` (any user)

`200`: `{ "notifications": [ { "id": 1, "type": "quotation_received", "title": "New quotation received", "body": "...", "is_read": false, "created_at": "..." } ] }`

Notification `type` values: `new_request`, `quotation_received`, `quotation_accepted`,
`job_status`, `warranty_issued`, `payment_confirmed`, `payment_released`, `payout`,
`review_received`, `verification`, `appointment_reminder`, `warranty_reminder`.

### Register device for push — `POST /notifications/devices` (any user)

Body: `token`* (FCM device token), `platform` (`android` default / `ios` / `web`).
Re-registering a token moves it to the current user. `201`: `{ "device": { ... } }`

### Mark read — `PATCH /notifications/:id/read` · `PATCH /notifications/read-all` (any user)

`200`: the updated notification / `{ "message": "All notifications marked as read" }`.

## Realtime (Socket.IO)

Connect on the same port with the JWT:

```js
import { io } from 'socket.io-client';
const socket = io('https://repairhubbackend.onrender.com', { auth: { token } });
socket.on('notification', (n) => console.log(n)); // same shape as GET /notifications rows
```

Every notification listed above is also pushed instantly to the user's private room —
new quotes, booking status changes, payments, and reminders appear without polling.

## Admin

All admin endpoints require the `admin` role (`403` otherwise).

### Verification queue — `GET /admin/technicians?status=pending`

`status` may be `pending` (default), `approved`, or `rejected`. Returns full profiles
including `id_document_url`, `account_name`, and the user's `name`/`email`/`phone` so
the admin can cross-check identity before approving.

### Approve/reject — `PATCH /admin/technicians/:id/verify`

Body: `{ "decision": "approved" }` or `"rejected"`. The technician is notified.
`200`: `{ "profile": { ..., "verification_status": "approved" } }`

### Users — `GET /admin/users`

`200`: `{ "users": [ { "id": 1, "name": "...", "email": "...", "phone": null, "role": "customer", "created_at": "..." } ] }`

### Analytics — `GET /admin/analytics`

```json
{
  "counts": { "customers": 1, "technicians_total": 1, "technicians_approved": 1, "repair_requests": 1, "bookings": 1, "jobs_completed": 1 },
  "revenue": { "gross": 35000, "platform_commission": 3500 },
  "top_categories": [ { "name": "Smartphones", "requests": 1 } ]
}
```
