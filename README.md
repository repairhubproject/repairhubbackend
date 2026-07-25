# RepairHub — Backend API

Trusted repair services marketplace connecting customers with verified repair technicians.
Built with **Node.js + Express + PostgreSQL** (TechCrush Capstone — Group 9, Backend track).

## Features

- JWT authentication with role-based access control (customer, technician, admin)
- Technician service profiles, categories, service areas, and admin verification workflow
- Bank-account verification via Paystack account resolution (lightweight KYC) + transfer recipients
- Repair requests with photo URLs, location, and category matching
- **Cloudinary** signed direct uploads (`POST /api/uploads/signature`)
- Quotation submission, comparison, and acceptance → booking
- Repair job status tracking with progress notes
- Notification fan-out: in-app + **Socket.IO** realtime + **Resend** email + **FCM** push
- Background reminders (appointment, warranty expiry) via **BullMQ/Redis**, with an in-process timer fallback
- Warranty issuance and customer warranty history
- Payments via **Paystack** (with a built-in mock mode), platform commission, technician wallet, and payouts via **Paystack Transfers**
- Automatic location: client GPS → server-side address geocoding → IP fallback
- Ratings and reviews with technician rating aggregation
- Admin analytics (jobs completed, revenue, commission, top categories)

Every external integration degrades gracefully: with no keys in `.env` the API runs
fully in mock/skip mode, so the complete flow works locally with zero credentials.

## Quick start (no database needed)

```bash
npm install
cp .env.example .env
# in .env set: USE_PG_MEM=true
npm start
```

The API boots on `http://localhost:4000` with an in-memory Postgres, seeded service
categories, and an admin account (`admin@repairhub.ng` / `Admin123!` by default).
Data resets on restart — use this for demos and local development.

## Running with a real PostgreSQL

1. Create a free Postgres database (Neon, Supabase, Railway, or local install).
2. In `.env`, set `DATABASE_URL` (and `PGSSL=true` for cloud providers) and `USE_PG_MEM=false`.
3. Apply the schema and seed data, then start:

```bash
npm run migrate
npm start
```

## End-to-end smoke test

Runs the entire marketplace lifecycle (register → verify → request → quote → book →
repair → warranty → pay → wallet → review → analytics) against the in-memory DB:

```bash
npm run smoke
```

## Payments

If `PAYSTACK_SECRET_KEY` is empty the API runs in **mock mode**: `initialize` returns a
fake checkout URL and `verify` always succeeds, so the full flow works in demos.
With a real Paystack test key, `initialize` returns a genuine Paystack checkout URL and
the webhook (`POST /api/payments/webhook`, HMAC-verified) settles payments automatically.
Commission is `PLATFORM_COMMISSION_PCT` (default 10%); the remainder is credited to the
technician's wallet on successful payment.

## API overview

All endpoints are prefixed with `/api`. Authenticated routes require
`Authorization: Bearer <token>`.

**Full API documentation** (request/response examples, errors, lifecycles):
[`api/doc.md`](api/doc.md) · runnable examples: [`api-examples.http`](api-examples.http)

### Auth
| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/auth/register` | public | Register as `customer` or `technician` |
| POST | `/auth/login` | public | Login, returns JWT |
| GET | `/auth/me` | any user | Current user |

### Categories
| GET | `/categories` | public | List service categories |
| POST | `/categories` | admin | Add a category |

### Technicians
| PUT | `/technicians/me` | technician | Create/update service profile (`category_ids`, location, radius, ID document URL) |
| GET | `/technicians/me` | technician | Own profile |
| GET | `/technicians?category=&lat=&lng=&radius_km=&q=` | public | Search verified technicians, distance-sorted (auto-centers on caller IP if no coords) |
| GET | `/technicians/:id` | public | Profile with reviews |

### Geo (automatic location)
| GET | `/geo/locate` | public | Approximate caller location from IP (ipwho.is, free) |
| GET | `/geo/geocode?q=<address>` | public | Address → coordinates (Nominatim / LocationIQ, free) |

Locations resolve automatically everywhere: explicit GPS coords win, then a text
address is geocoded server-side, then the caller's IP is used as a city-level
fallback — so radius and service-area matching work even when the client sends
no coordinates at all.

### Repair requests
| POST | `/requests` | customer | Create request (auto-locates; notifies matching technicians) |
| GET | `/requests/mine` | customer | Own requests |
| GET | `/requests/available` | technician | Open requests matching categories + service radius |
| GET | `/requests/:id` | owner/tech/admin | Request detail |
| PATCH | `/requests/:id/cancel` | customer | Cancel an open request |

### Quotations
| POST | `/requests/:id/quotations` | technician | Submit a quote |
| GET | `/requests/:id/quotations` | customer | Compare quotes (sorted by price) |
| POST | `/quotations/:id/accept` | customer | Accept quote → creates booking |
| POST | `/quotations/:id/withdraw` | technician | Withdraw a pending quote |

### Bookings & warranties
| GET | `/bookings/mine` | customer/technician | Own bookings |
| GET | `/bookings/:id` | parties/admin | Detail incl. job updates, warranty, payment |
| PATCH | `/bookings/:id/status` | technician | `in_progress` / `completed` (+ note) |
| POST | `/bookings/:id/warranty` | technician | Issue warranty on completed repair |
| GET | `/warranties/mine` | customer | Warranty / repair history |

### Payments & wallet
| POST | `/payments/bookings/:id/initialize` | customer | Start Paystack payment for completed repair |
| GET | `/payments/verify/:reference` | customer | Verify payment → credits technician wallet |
| POST | `/payments/webhook` | Paystack | `charge.success` webhook (HMAC verified) |
| GET | `/payments/banks` | any user | Nigerian banks list (for the payout form) |
| POST | `/technicians/me/bank` | technician | Verify bank account (Paystack resolve) + create transfer recipient |
| GET | `/wallet` | any user | Balance + transaction history |
| POST | `/wallet/withdraw` | technician | Payout via Paystack Transfers (requires verified bank) |

### Uploads
| POST | `/uploads/signature` | any user | Signed params for direct-to-Cloudinary upload |

### Reviews & notifications
| POST | `/reviews/bookings/:id` | customer | Rate a completed repair (1–5) |
| GET | `/notifications` | any user | In-app notifications |
| POST | `/notifications/devices` | any user | Register an FCM device token for push |
| PATCH | `/notifications/:id/read` · `/notifications/read-all` | any user | Mark read |

### Realtime (Socket.IO)
Connect on the same port with the JWT: `io('http://localhost:4000', { auth: { token } })`.
Each user joins a private room and receives `notification` events (new quotes, status
updates, payments, reminders) the moment they happen.

### Admin
| GET | `/admin/technicians?status=pending` | admin | Verification queue |
| PATCH | `/admin/technicians/:id/verify` | admin | `{"decision": "approved" \| "rejected"}` |
| GET | `/admin/users` | admin | All users |
| GET | `/admin/analytics` | admin | KPIs, revenue, top categories |

## Core workflow

```text
Customer: register → create repair request (photos, location, category)
Technicians: notified → view available requests → submit quotations
Customer: compare quotes → accept one → booking created (others auto-rejected)
Technician: in_progress → completed → issue warranty
Customer: pay (Paystack) → platform takes commission → technician wallet credited
Customer: review → technician rating updated
```

## Project structure

```text
src/
  app.js              Express app and route mounting
  server.js           Boot: admin seeding, Socket.IO, job scheduler
  config/db.js        pg Pool (or pg-mem when USE_PG_MEM=true)
  db/schema.sql       Full relational schema (15 tables)
  db/seed.sql         MVP service categories
  db/migrate.js       Applies schema + seed to DATABASE_URL
  middleware/         JWT auth / RBAC, error handling
  controllers/        Request handlers (one module per feature)
  routes/             Thin route wiring (paths + middleware -> controllers)
  jobs/scheduler.js   BullMQ/Redis reminders (in-process timer fallback)
  utils/              Paystack, upload signing, email, push, Socket.IO singleton,
                      geocoding, haversine geo, notify fan-out
api/doc.md            Full API documentation
api-examples.http     Runnable request examples (VS Code REST Client / Postman)
scripts/smoke.js      Full-lifecycle end-to-end test (41 checks)
```

## Free integrations (all implemented)

| Concern | Service | Env vars | Without keys |
|---|---|---|---|
| Payments, commission | Paystack Transactions | `PAYSTACK_SECRET_KEY` | Mock checkout + verify |
| Bank KYC + payouts | Paystack Resolve/Transfers | `PAYSTACK_SECRET_KEY` | Mock resolve + transfer |
| Photo/ID uploads | Cloudinary signed uploads | `CLOUDINARY_*` | Mock signature response |
| Push notifications | FCM HTTP v1 (no SDK) | `FCM_*` | Skipped silently |
| Email | Resend | `RESEND_API_KEY` | Skipped silently |
| Realtime updates | Socket.IO | — | Always on |
| Background reminders | BullMQ + Redis (Upstash) | `REDIS_URL` | In-process timers |
| Geo matching | Haversine in-app | — | Always on |
| Address geocoding | Nominatim / LocationIQ | `LOCATIONIQ_API_KEY` (optional) | Nominatim (keyless) |
| IP geolocation | ipwho.is | — | Always on (keyless) |
| Database hosting | Neon / Supabase free Postgres | `DATABASE_URL` | pg-mem in-memory |
