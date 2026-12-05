# TurfGrid — Multi-Sport Turf & Arena Management System

<p>
  <img alt="Node.js >=24" src="https://img.shields.io/badge/Node.js-%3E%3D24.0.0-10b981?style=flat-square&logo=node.js&logoColor=white" />
  <img alt="Dependencies: Zero" src="https://img.shields.io/badge/npm%20dependencies-0-059669?style=flat-square" />
  <img alt="Database: SQLite ACID" src="https://img.shields.io/badge/SQLite-node%3Asqlite%20ACID-0284c7?style=flat-square&logo=sqlite&logoColor=white" />
  <img alt="Deployment: Render + Supabase" src="https://img.shields.io/badge/Deploy-Render%20%2B%20Supabase%20%240-6366f1?style=flat-square" />
</p>

**TurfGrid** is a full-stack, zero-dependency sports complex discovery, real-time slot reservation, payment, and arena operations platform built natively on **Node.js 24** (`node:http`, `node:sqlite`, `node:crypto`), Server-Sent Events (SSE), and a Progressive Web App (PWA) frontend.

One Node process serves the responsive SPA/PWA, REST + SSE backend, ACID booking engine, email OTP/reset delivery, Google OAuth 2.0, Razorpay webhooks/refunds, and Supabase cloud backup/media persistence with **zero external `npm` packages**.

---

## Key Capabilities

### Player Discovery & ACID Slot Reservations
- **7-Sport Luxury Catalog**: Supports **Football**, **Cricket**, **Badminton**, **Tennis**, **Basketball**, **Volleyball**, and **Kabaddi** across 10 public verified starter arenas with court specs, amenities, rules, floodlight lux ratings, and saved favorites.
- **Race-Condition-Proof Booking Locks**: Composite primary keys on `booking_slots (turf_id, booking_date, hour)` in SQLite reject concurrent double-bookings atomically at the database layer.
- **5-Minute Checkout Holds & Live SSE Sync**: Temporary `slot_holds` prevent competing checkouts while Server-Sent Events (`/api/v1/events`) synchronize slot grids and notifications across tabs/devices.
- **Recurring Series, Open Matches & Waitlist**: Lock 4-week recurring time slots atomically with full rollback on conflict, join Open Matchmaking lobbies with split-per-player pricing, and receive waitlist alerts on cancellations.
- **ISO 18004 QR Passes & GST Invoices**: Pure client-side QR matrix generation for venue check-in and printable itemized GST receipts.

### Dynamic Pricing, Payments & Automated Refunds
- **Dynamic Rate Engine**: Base vs prime-hour pricing, per-date holiday `priceOverrides`, capped promotional codes (`FIRSTKICK`, `NIGHTMATCH`, `WEEKEND10`), Black VIP `-12%`, 4-week series `-10%`, 5% GST, and 30% advance or full online payment options.
- **Razorpay Integration & Webhooks**: Server-side order creation (`POST /api/v1/payments/create-order`), HMAC-SHA256 payment signature verification, and webhook event sync (`POST /api/v1/payments/webhook` for `payment.captured`, `payment.failed`, `refund.created`, `refund.processed`, `refund.failed`).
- **Policy-Enforced Automated Cancellation Refunds**: Two-phase cancellation (`POST /api/v1/bookings/:id/cancel`) releases slots atomically before invoking Razorpay's Refunds REST API (`POST https://api.razorpay.com/v1/payments/{payment_id}/refund`), with automatic offline wallet refund bookkeeping (`ref_local_...`) when payment gateway keys are unset:
  - **Owner / Website Admin Cancellation**: `100%` refund
  - **Customer (`>= 6h` before slot)**: `100%` refund
  - **Customer (`2h–6h` before slot)**: `50%` refund
  - **Customer (`< 2h` before slot)**: `0%` (forfeit)
  - **Walk-in Cash Bookings**: `₹0` online gateway refund

### 3-Role RBAC Dashboards & Authentication
- **Customer**: Explore arenas, reserve slots/series, download passes & invoices, cancel with live refund preview, submit verified reviews, and raise support tickets.
- **Turf Owner**: Track occupancy/revenue KPIs across sports, configure base/prime/date override pricing, bulk-block maintenance slots, upload compressed arena gallery photos (stored in public Supabase Storage `turfgrid-media` bucket with automatic SQLite `uploaded_media` fallback), scan QR passes at the gate, and collect remaining cash/UPI balance.
- **Website Admin**: Verify/reject pending Turf Owner applications, suspend or moderate accounts and arenas, govern Black VIP memberships, manage platform promos/commission rates, track automated refunds, and resolve support tickets.
- **Authentication & Account Security**:
  - Salted `crypto.scrypt` password hashing, 5-attempt failed-login lockout, revocable HttpOnly cookie + Bearer JWT sessions (`Logout All Devices`), CSP/HSTS headers, CSRF origin check, and strict static file allowlist (`403` on `.env`, `.gitignore`, `.db`, `demo-accounts.*.json`, `README.md`).
  - **Email OTP & Password Reset**: Zero-dep SMTP client supporting **Gmail App Passwords** (`node:tls`), **Brevo**, or **Resend**.
  - **Sign in with Google (OAuth 2.0)**: Full Authorization Code flow with loopback/proxy host resolution, role-preserving email linking for existing Owners/Admins, and optional backup local-password setup in Profile.

### 6-Month Unattended Cloud Reliability ($0 Stack)
- **Cold-Start Resilient Client**: `/api/v1/health` probe waits `15000ms` with automatic retry and keeps `'api'` mode active over `http:`/`https:` during Render Free container wakes rather than dropping visitors into empty offline storage.
- **SQLite Snapshot Backup + Overwrite Guard**: Restores `turfgrid.db` from private Supabase Storage (`turfgrid-db`) on boot, allows clean initial deploys (`404` / `not_found`), and activates an in-memory overwrite guard blocking `uploadSnapshotNow()` if an upstream outage (`5xx`, timeout, network error, truncated payload) prevents restore.
- **Postgres Keep-Alive Endpoint**: Public `GET /api/v1/keepalive` pings `GET ${SUPABASE_URL}/rest/v1/` (designed for a 3-day `cron-job.org` schedule) so Supabase Free PostgreSQL projects stay active indefinitely.

---

## Architecture

```mermaid
flowchart LR
  User["Browser PWA (HTML + CSS + Vanilla JS + SW)"] -->|"REST API + HttpOnly Cookie / JWT"| Server["Node 24 Server (server/server.js)"]
  User <-->|"Live Slot & Alert Sync (SSE)"| Server
  Server <-->|"ACID Locks + Schema Migrations"| SQLite["SQLite (node:sqlite)"]
  Server -.->|"Snapshot Backup/Restore & Media Bucket"| Supabase["Supabase Storage & PostgREST Keep-Alive"]
  Server -.->|"Orders, Webhooks & Auto Refunds"| Razorpay["Razorpay API"]
  Server -.->|"OAuth 2.0 Authorization Code"| Google["Google OAuth"]
  Server -.->|"Email OTP & Password Reset"| Mailer["Gmail SMTP / Brevo / Resend"]
```

---

## Project Structure

```text
.
├── assets/
│   └── images/                  # Curated sport arena photographs
├── css/                         # Design tokens, base layout, components, owner/admin styles
├── js/
│   ├── app.js                   # Hash router, SSE hydration, cold-start health check
│   ├── config.js                # Runtime execution mode ('auto' | 'api' | 'supabase' | 'local')
│   ├── components/              # Navbar, auth modal, checkout modal, slot grid, QR scanner, charts
│   ├── data/seed.js             # 7-sport catalog & public venue seed definitions
│   ├── services/                # Pricing/refund math, auth client, API router, localStorage adapter, SSE
│   ├── state/store.js           # Client state store & reactive subscriptions
│   ├── utils/                   # Client crypto, DOM helpers, INR/date formatting, SVG icons, ISO QR encoder
│   └── views/                   # Explore, detail, bookings, owner console, admin console, profile views
├── server/
│   ├── auth.js                  # Scrypt hashing, JWT signing, OTP hashes, cookie & Razorpay HMAC verification
│   ├── cloud-backup.js          # Supabase Storage DB snapshot backup/restore guard, media upload, keep-alive
│   ├── db.js                    # SQLite schema initialization, safe ALTER migrations & row mappers
│   ├── mailer.js                # Zero-dep Gmail SMTP / Brevo / Resend email sender
│   ├── seed.js                  # Starter data & non-destructive starter account SHA-256 sync
│   ├── server.js                # HTTP server, REST API routes, SSE broadcaster, static allowlist
│   └── sync-accounts.js         # CLI script to sync starter credentials without wiping bookings/turfs
├── supabase/
│   └── schema.sql               # Optional Postgres table reference schema
├── tests/
│   ├── unit.test.js             # Unit tests (pricing, refunds, cold-start check, backup guard, QR, offline engine)
│   └── backend.test.js          # HTTP/SQLite integration tests (RBAC, double-booking locks, OAuth, webhooks, keepalive)
├── .env.example                 # Template environment variables
├── .node-version                # Pinned Node 24 runtime
├── demo-accounts.example.json   # Starter account template (copy to gitignored demo-accounts.local.json)
├── DEPLOY_CLOUD.md              # Step-by-step free Render + Supabase + Google + Gmail setup guide
├── Dockerfile                   # Multi-platform container build on node:24-alpine
├── index.html                   # App shell
├── manifest.webmanifest         # PWA manifest
├── package.json                 # Node scripts (zero third-party dependencies)
├── render.yaml                  # Render Blueprint spec (free plan, Docker, /api/v1/health)
└── sw.js                        # Service Worker caching shell assets (bypasses /api/*)
```

---

## Local Quick Start

### Prerequisites
- **Node.js `>= 24.0.0`** (uses built-in `node:sqlite`, `node:test`, `fetch`, and `process.loadEnvFile`)

### 1. Clone & Configure Environment
```bash
git clone https://github.com/pradeep-25-tech/Turf-Management-System.git
cd Turf-Management-System
```

Copy the starter config templates cleanly (both local files are excluded from Git via `.gitignore`):
```powershell
Copy-Item .env.example .env
Copy-Item demo-accounts.example.json demo-accounts.local.json
```

Edit **`.env`** to set strong values for `JWT_SECRET` and `ADMIN_PASSWORD` (leave cloud keys blank to run cleanly in local SQLite mode), and customize **`demo-accounts.local.json`** with your starter user/owner/admin accounts.

### 2. Sync Starter Accounts & Start the Server
```bash
npm run sync-accounts
npm start
```

Open **[http://127.0.0.1:8787](http://127.0.0.1:8787)** in your browser.
- When `GMAIL_USER` / `GMAIL_APP_PASSWORD` (or Brevo/Resend) are unset locally, verification and password-reset codes print cleanly in the server console.
- Changing any account in `demo-accounts.local.json` and re-running `npm run sync-accounts` (or restarting the server) updates credentials without erasing existing bookings or arenas.

### 3. Available Scripts
| Command | Purpose |
| :--- | :--- |
| `npm start` | Starts the unified Node 24 HTTP + SQLite + SSE server on port `8787` (or `PORT`). |
| `npm run sync-accounts` | Syncs starter account overrides from `demo-accounts.local.json` / `SEED_ACCOUNTS_JSON` / `ADMIN_*`. |
| `npm test` | Runs all unit (`tests/unit.test.js`) and HTTP integration (`tests/backend.test.js`) tests. |
| `npm run check` | Runs `node --check server/server.js` syntax verification. |

---

## Environment Variables

All keys from [`.env.example`](.env.example):

| Group | Variables | Purpose |
| :--- | :--- | :--- |
| **Core & Security** | `NODE_ENV`, `HOST`, `PORT`, `JWT_SECRET`, `ALLOWED_ORIGIN`, `DB_PATH` | Runtime mode, listening port (`8787`), session signing secret, strict CORS origin, and SQLite path. |
| **Starter Accounts** | `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ALLOW_ADMIN_RESET`, `KEEP_STARTER_PASSWORDS`, `SEED_ACCOUNTS_JSON` | Admin login seed, demo reset toggle (`false` in prod), starter password preservation, and JSON account overrides. |
| **Supabase Backup & Media** | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BACKUP_BUCKET`, `SUPABASE_MEDIA_BUCKET` | Automatic `turfgrid.db` backup/restore (`turfgrid-db`), owner image uploads (`turfgrid-media`), and `/api/v1/keepalive`. |
| **Razorpay Payments** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Order signature verification, HMAC webhook sync, and automated cancellation refunds. |
| **Email OTP & Reset** | `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Real email verification & password recovery delivery (Gmail App Password recommended for zero-touch longevity). |
| **Google OAuth 2.0** | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_BASE_URL` | Enables **Continue with Google** sign-in and sets production callback origin (`https://<app>.onrender.com`). |

---

## Verification & Testing

Run syntax checks and the automated suite using Node's built-in test runner (`node --test`):

```bash
npm run check
npm test
```

- **[tests/unit.test.js](tests/unit.test.js)**: Covers SHA-256 parity, 7-sport catalog integrity, dynamic/VIP/recurring pricing & promos, `calculateCancellationRefund` tiers, slot matrix generation, local double-booking & series rollback, RBAC isolation, ISO 18004 QR matrix rendering, cold-start `detectBackendConnection()` timeout/retry behavior, and `cloud-backup` overwrite protection.
- **[tests/backend.test.js](tests/backend.test.js)**: Covers SQLite ACID double-booking rejection, 3-role RBAC enforcement, 5-minute holds, payment orders + waitlist + open matchmaking + QR gate check-in, security headers/CSP/CSRF/rate-limiting, static allowlist `403` blocking, email OTP/reset/lockout, Google OAuth 2.0 callback & account linking, Razorpay automated refunds & webhooks, Supabase vs SQLite uploads, and `/api/v1/keepalive`.

---

## Free Cloud Deployment ($0 / Month)

TurfGrid includes [`Dockerfile`](Dockerfile) and [`render.yaml`](render.yaml) for one-click deployment on Render's Free tier alongside Supabase Free storage persistence, Gmail SMTP OTPs, Google OAuth 2.0, UptimeRobot (`/api/v1/health`), and `cron-job.org` (`/api/v1/keepalive` every 3 days).

See the complete step-by-step walkthrough in **[DEPLOY_CLOUD.md](DEPLOY_CLOUD.md)**.
