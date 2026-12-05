# TurfGrid Step-by-Step Free Online Deployment Guide ($0 / Month)

TurfGrid runs from **one unified Node 24 server** (`server/server.js`) with **zero external `npm` dependencies** — serving the responsive PWA frontend, REST API (`/api/v1/*`), SQLite ACID booking lock engine, uploaded arena media, and live SSE real-time updates on a single HTTPS URL.

---

## Step 1 — Create a Free GitHub Repository & Push Your Code

Your local folder is initialized on branch `main`, with `.gitignore` and `.dockerignore` already excluding local `.db*` files and `.env`.

1. Sign in to [GitHub](https://github.com) and click **+ → New repository**.
2. Name it `turfgrid-arena-system` (Public or Private — both work free with Render).
3. Leave **"Add a README file"**, **".gitignore"**, and **"License"** unchecked so the repo stays empty. Click **Create repository**.
4. Open PowerShell inside `d:\Final Year Project\TURF MANAGEMENT SYSTEM` and run (replace `<YOUR-USERNAME>`):

```powershell
git remote add origin https://github.com/<YOUR-USERNAME>/turfgrid-arena-system.git
git push -u origin main
```

---

## Step 2 — Set Up $0 Persistent Cloud Backup (Recommended)

Render's Free Web Service wipes its local container disk when the app sleeps or redeploys. Setting up a $0 Supabase Storage bucket keeps all **bookings, registered users, promos, support tickets, and uploaded arena photos** preserved automatically across restarts.

1. Go to [Supabase](https://supabase.com) and create a **Free account** (no credit card required).
2. Click **New Project**, choose any strong database password and the closest region (e.g., `Mumbai ap-south-1`), and wait ~1–2 minutes for provisioning.
3. Open **Project Settings → API** (sidebar gear icon) and copy:
   - **Project URL** → this is your `SUPABASE_URL` (e.g., `https://abcdefgh.supabase.co`)
   - **`service_role` secret key** → this is your `SUPABASE_SERVICE_ROLE_KEY`

> Note: You do **not** need to manually create any Storage buckets — TurfGrid automatically creates the private `turfgrid-db` SQLite backup bucket and public `turfgrid-media` arena photo bucket on first write, and restores `turfgrid.db` on container startup.

*(Skip Step 2 only if temporary container-local SQLite resets on sleep are acceptable.)*

---

## Step 2B — Customize Starter Account Credentials (Separate Config File)

All starter account names, emails, mobile numbers, passwords, and business details live in **`demo-accounts.local.json`** (copied from `demo-accounts.example.json` and excluded from Git via `.gitignore`).

1. Open `demo-accounts.local.json` and update any account's `name`, `email`, `phone`, `password`, `vipMember`, or owner business fields.
2. Apply changes without losing bookings or arenas by running:
   ```powershell
   npm run sync-accounts
   ```
   *(On Render cloud production, set `SEED_ACCOUNTS_JSON` or `ADMIN_EMAIL` / `ADMIN_PASSWORD` in Render Environment Variables so credentials never need to live in Git.)*

---

## Step 3 — Deploy for Free on Render (No Credit Card Required)

1. Go to [Render](https://render.com) and click **Get Started → Continue with GitHub** (**Free Plan — $0/month, no credit card needed**).
2. In the Render Dashboard, click **New + → Blueprint**.
3. Connect/authorize your `turfgrid-arena-system` repository (Render detects `render.yaml` automatically — Docker Node 24 Alpine, `plan: free`, health check `/api/v1/health`).
4. Enter your environment variables when prompted by the Blueprint screen:
   - **`ADMIN_EMAIL`**: e.g., `admin@turfgrid.in` or your own email
   - **`ADMIN_PASSWORD`**: Enter a strong Website Admin password (at least 8 characters with letters & numbers)
   - **`SUPABASE_URL`**: Paste from Step 2 *(leave blank only if skipping cloud persistence)*
   - **`SUPABASE_SERVICE_ROLE_KEY`**: Paste from Step 2 *(leave blank only if skipping cloud persistence)*
   - **`ALLOWED_ORIGIN`**: Leave `*` for the first deploy (you will lock this to your exact `https://...onrender.com` URL in Step 4)
   - **`RAZORPAY_KEY_ID`**, **`RAZORPAY_KEY_SECRET`**, **`RAZORPAY_WEBHOOK_SECRET`**: Optional Razorpay Test/Live keys (leave empty to use standard server-verified checkout)
   - **`GMAIL_USER`** & **`GMAIL_APP_PASSWORD`** *(or `BREVO_API_KEY`)*: Free real email OTP & password reset sender (no custom domain needed — see Step 3B below)
   - **`GOOGLE_CLIENT_ID`** & **`GOOGLE_CLIENT_SECRET`**: Optional free Google Sign-In OAuth keys (see Step 3B below)
5. Click **Apply** and wait ~2–4 minutes for Render to build the Docker image and show **Live** in green.
6. Click your live URL at the top of the Render service page (e.g., `https://turfgrid-arena-system.onrender.com`).

---

## Step 3B — Enable Real Free Email OTP & Continue with Google (~2 Min Setup)

### Option 1: Free Email OTP & Password Reset via Gmail App Password ($0, Recommended for 6+ Months)
1. Sign in to any Google / Gmail account and enable **2-Step Verification** at [myaccount.google.com/security](https://myaccount.google.com/security).
2. Open **App Passwords** (`myaccount.google.com/apppasswords`), create a key named `TurfGrid`, and copy the 16-character password.
3. In Render → **Environment**, set:
   - `GMAIL_USER` = `yourname@gmail.com`
   - `GMAIL_APP_PASSWORD` = `<your-16-char-app-password>`

> Recommended for zero-touch deployments: **Gmail SMTP** does not purge accounts for low seasonal email traffic, whereas free [Brevo](https://www.brevo.com) accounts risk inactivity suspension/deletion after ~4 months without sends (Brevo remains available via `BREVO_API_KEY` + `BREVO_SENDER_EMAIL`).

### Option 2: Free "Continue with Google" OAuth 2.0 Sign-In ($0, No Credit Card Needed)
1. Go to [Google Cloud Console](https://console.cloud.google.com) and create/select a project.
2. Open **APIs & Services → OAuth consent screen**:
   - Choose **External** → enter App Name (`TurfGrid`), User Support Email, and Developer Email.
   - Under **Scopes**, ensure only basic non-sensitive scopes are included (`openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`).
   - Either add Gmail test addresses under **Test users** (or click **Publish App** under Audience so any public player can sign in without Google verification wait since only non-sensitive scopes are used).
3. Open **APIs & Services → Credentials → + Create Credentials → OAuth client ID** → Application type **Web application**:
   - Add **Authorized JavaScript origins**:
     - `http://127.0.0.1:8787`
     - `http://localhost:8787`
     - `https://<your-app>.onrender.com`
   - Add **Authorized redirect URIs**:
     - `http://127.0.0.1:8787/api/v1/auth/google/callback`
     - `http://localhost:8787/api/v1/auth/google/callback`
     - `https://<your-app>.onrender.com/api/v1/auth/google/callback`
4. Paste the Client ID & Client Secret into **`.env`** (locally) and Render → **Environment** (production):
   - `GOOGLE_CLIENT_ID` = `<your-client-id>`
   - `GOOGLE_CLIENT_SECRET` = `<your-client-secret>`
   - `APP_BASE_URL` = `https://<your-app>.onrender.com` *(Render production only; local loopback automatically resolves to `127.0.0.1:8787` or `localhost:8787`)*
5. Restart TurfGrid — **"Continue with Google"** automatically appears in **Sign In** and **Create Account** for instant Customer sign-in and automatic linking of existing Owner/Admin emails.

---

## Step 4 — Post-Deploy Security & Live Verification Checklist

1. **Verify Backend Health & Persistence**:
   Open `https://<your-app>.onrender.com/api/v1/health` in your browser and confirm:
   - `"ok": true`
   - `"cloudBackupEnabled": true` and `"cloudBackupOverwriteProtected": false` (if Supabase keys were added in Step 2)
2. **Lock Strict CORS (`ALLOWED_ORIGIN`)**:
   - In Render → your service → **Environment**, set `ALLOWED_ORIGIN` to your exact site origin without a trailing slash:
     `https://<your-app>.onrender.com`
   - Click **Save, rebuild, and deploy**.
3. **Verify Static File Protection**:
   - Open `https://<your-app>.onrender.com/.env` and `/.gitignore` → confirm both return `403 Forbidden`.
4. **Verify All 3 Roles Live**:
   - **Customer**: Browse 7 sports on Explore, hold & confirm a booking, open the QR pass & **GST Invoice**, submit a verified review or support ticket.
   - **Website Admin**: Sign in using your `ADMIN_EMAIL` and `ADMIN_PASSWORD` from Step 3, open `#/admin` to verify Turf Owners, grant/revoke Black VIP memberships, manage Promos & Commission, and review Support Tickets.
   - **Turf Owner**: Sign in as an approved Turf Owner, upload a compressed arena photo (stored in public Supabase Storage bucket `turfgrid-media`, with automatic SQLite `uploaded_media` fallback locally), check Gate Check-In (`Cash`/`UPI`), and verify Net Payout totals.

---

## Step 5 — 6-Month Zero-Touch Reliability (Keep Render & Supabase Active Free)

1. **Eliminate Render Cold-Start Sleep (UptimeRobot — Every 5 Minutes)**:
   - Create a free monitor on [UptimeRobot](https://uptimerobot.com) ($0 plan, 50 monitors free).
   - Add Monitor → **HTTP(s)** → URL: `https://<your-app>.onrender.com/api/v1/health` → Interval: **Every 5 minutes**.
   - Even if Render sleeps momentarily, TurfGrid's frontend health probe waits `15s` with an automatic retry and keeps `'api'` mode active over HTTPS rather than dropping visitors into empty offline storage.

2. **Prevent Supabase 7-Day PostgreSQL Auto-Pause (`cron-job.org` — Every 3 Days)**:
   - Supabase Free pauses inactive projects after 7 days without database activity (which would pause both `turfgrid.db` snapshot backups and `turfgrid-media` image uploads; TurfGrid also blocks backup overwrites automatically if a restore ever fails upstream).
   - Create a free account at [cron-job.org](https://cron-job.org) and add a Cronjob:
     - **URL**: `https://<your-app>.onrender.com/api/v1/keepalive`
     - **Method**: `GET`
     - **Execution schedule**: **Every 3 days** (e.g., custom cron `0 9 */3 * *`)
   - `/api/v1/keepalive` runs a lightweight authenticated `GET ${SUPABASE_URL}/rest/v1/` PostgREST ping whenever Supabase credentials are configured, keeping Supabase PostgreSQL active across 6+ months with zero manual logins (use **Gmail SMTP** from Step 3B rather than Brevo so email OTPs also avoid 4-month inactivity closure).

---

## Step 6 — Pushing Future Updates

Whenever you update code locally, deploy automatically in 3 commands:

```powershell
git add .
git commit -m "Describe your update"
git push
```

Render automatically rebuilds and rolls out the updated Docker container while restoring your database cleanly from Supabase Storage.
