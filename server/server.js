/**
 * TurfGrid Full-Stack Server (Node 24 built-in HTTP + SQLite ACID + SSE Realtime + Static Host).
 * Run: node server/server.js
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const format = require('../js/utils/format.js');
const pricing = require('../js/services/pricing.js');
const seedMod = require('../js/data/seed.js');
const { TurfDb, mapTurfRow, mapBookingRow, mapUserRow, mapReviewRow } = require('./db.js');
const authSec = require('./auth.js');
const mailer = require('./mailer.js');
const { seedDatabaseIfEmpty, resetDatabase } = require('./seed.js');
const {
  restoreDatabaseIfAvailable,
  createBackupScheduler,
  uploadMediaObject,
  pingSupabaseKeepAlive,
} = require('./cloud-backup.js');

if (require.main === module && typeof process.loadEnvFile === 'function') {
  const envFile = path.resolve(__dirname, '..', '.env');
  if (fs.existsSync(envFile)) {
    try {
      process.loadEnvFile(envFile);
    } catch (err) {
      console.warn(`[Env] Skipped .env load: ${err.message}`);
    }
  }
}

const ROOT_DIR = path.resolve(__dirname, '..');
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const PUBLIC_ASSET_PREFIXES = ['/css/', '/js/', '/assets/'];
const PUBLIC_EXACT_FILES = new Set(['/', '/index.html', '/manifest.webmanifest', '/sw.js']);
const HOLD_TTL_MS = 5 * 60 * 1000;
const RESET_TTL_MS = 15 * 60 * 1000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function createTurfServer(options) {
  const opts = options || {};
  authSec.assertProductionAuthConfig();
  const turfDb = new TurfDb(opts.dbPath);
  seedDatabaseIfEmpty(turfDb, opts.refDate, opts);
  const backupScheduler = createBackupScheduler(turfDb, { fetchFn: opts.fetchImpl });

  const sseClients = new Set();
  const rateBuckets = new Map();

  function isAdminResetEnabled() {
    if (typeof opts.allowAdminReset === 'boolean') return opts.allowAdminReset;
    return process.env.ALLOW_ADMIN_RESET === 'true';
  }

  function getSecurityHeaders(req) {
    const headers = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS, HEAD',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(self), microphone=()',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com; frame-src https://api.razorpay.com; object-src 'none'; base-uri 'self'",
    };
    if (req && authSec.isRequestSecure(req)) {
      headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
    }
    return headers;
  }

  function verifyCookieCsrfOrigin(req) {
    const hasAuthBearer = String((req.headers && req.headers.authorization) || '').startsWith('Bearer ');
    if (hasAuthBearer) return true;
    const cookies = authSec.parseCookies(req);
    if (!cookies.tg_session) return true;
    const originHeader = String((req.headers && req.headers.origin) || '').trim();
    if (!originHeader) return true;
    try {
      const originHost = new URL(originHeader).host;
      const reqHost = String((req.headers && req.headers.host) || '').trim();
      if (originHost && reqHost && originHost === reqHost) return true;
      if (ALLOWED_ORIGIN !== '*' && originHeader === ALLOWED_ORIGIN) return true;
      return false;
    } catch (_err) {
      return false;
    }
  }

  function resolveOAuthOrigin(req) {
    const proto = authSec.isRequestSecure(req) ? 'https' : 'http';
    const rawHost = String((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '127.0.0.1:8787')
      .split(',')[0]
      .trim();
    const reqOrigin = `${proto}://${rawHost}`;
    const configured = String(process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
    if (!configured) return reqOrigin;
    try {
      const reqHostname = new URL(reqOrigin).hostname.toLowerCase();
      const cfgHostname = new URL(configured).hostname.toLowerCase();
      const isLoopback = (h) => h === '127.0.0.1' || h === 'localhost' || h === '[::1]' || h === '::1';
      if (isLoopback(reqHostname) && !isLoopback(cfgHostname)) {
        return reqOrigin;
      }
    } catch (_err) {
      return reqOrigin;
    }
    return configured;
  }

  function sanitizeOAuthRedirectHash(rawRedirect) {
    const candidate = String(rawRedirect || '#/').trim().slice(0, 240);
    if (/^#[A-Za-z0-9/_?&=%.-]*$/.test(candidate)) {
      return candidate || '#/';
    }
    return '#/';
  }

  function getClientIp(req) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return fwd || (req.socket && req.socket.remoteAddress) || 'local';
  }

  function checkRateLimit(req, bucketName, maxRequests, windowMs) {
    const limit = Number(opts.rateLimitMax || maxRequests || 40);
    const span = Number(windowMs || 60000);
    const ip = getClientIp(req);
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    if (rateBuckets.size > 500) {
      for (const [bKey, tsList] of rateBuckets.entries()) {
        const fresh = tsList.filter((ts) => now - ts < span);
        if (fresh.length) rateBuckets.set(bKey, fresh);
        else rateBuckets.delete(bKey);
      }
    }
    const recent = (rateBuckets.get(key) || []).filter((ts) => now - ts < span);
    if (recent.length >= limit) {
      rateBuckets.set(key, recent);
      return false;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    return true;
  }

  function broadcastEvent(eventName, payload) {
    const data = `event: ${eventName}\ndata: ${JSON.stringify(payload || {})}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(data);
      } catch (_err) {
        sseClients.delete(res);
      }
    }
  }

  function sendJson(res, statusCode, data, extraHeaders, triggerBackup) {
    if (triggerBackup) {
      backupScheduler.scheduleBackup();
    }
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      ...getSecurityHeaders(),
      ...(extraHeaders || {}),
    });
    res.end(JSON.stringify(data));
  }

  function readRawBody(req, maxBytes = 1024 * 1024) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      req.on('data', (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          reject(new Error('Request payload too large.'));
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  async function readBody(req, maxBytes = 1024 * 1024) {
    const raw = await readRawBody(req, maxBytes);
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch (_err) {
      throw new Error('Invalid JSON payload.');
    }
  }

  function issueAuthSession(req, userRow, options) {
    const optsSes = options || {};
    const rememberMe = optsSes.rememberMe !== false;
    const ttlSec = rememberMe ? authSec.SESSION_TTL_SEC : 24 * 60 * 60;
    const sid = `ses_${crypto.randomBytes(12).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const expiresAt = Date.now() + ttlSec * 1000;
    const ua = String((req && req.headers && req.headers['user-agent']) || '').slice(0, 180);
    const ip = getClientIp(req);

    turfDb.db
      .prepare(
        'INSERT INTO auth_sessions (id, user_id, user_agent, ip_address, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(sid, userRow.id, ua, ip, nowIso, expiresAt, '');

    turfDb.db
      .prepare('UPDATE users SET last_login_at = ?, failed_login_attempts = 0, locked_until = 0 WHERE id = ?')
      .run(nowIso, userRow.id);

    const token = authSec.signJwt({ userId: userRow.id, role: userRow.role, sid }, undefined, ttlSec);
    const cookieHeader = authSec.buildSessionCookie(token, {
      maxAgeSec: rememberMe ? authSec.SESSION_TTL_SEC : undefined,
      isSecure: authSec.isRequestSecure(req),
    });
    return { token, cookieHeader, sid };
  }

  function revokeUserSessions(userId, exceptSid) {
    const nowIso = new Date().toISOString();
    if (exceptSid) {
      turfDb.db
        .prepare("UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at = ''")
        .run(nowIso, userId, exceptSid);
    } else {
      turfDb.db
        .prepare("UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at = ''")
        .run(nowIso, userId);
    }
  }

  async function issueAndSendEmailOtp(userRow) {
    const code = authSec.generateOtpCode();
    const now = Date.now();
    turfDb.db
      .prepare(
        'INSERT OR REPLACE INTO email_verifications (email, code_hash, expires_at, attempts, last_sent_at) VALUES (?, ?, ?, 0, ?)'
      )
      .run(userRow.email, authSec.sha256Hex(code), now + RESET_TTL_MS, now);

    const mailRes = await mailer.sendAuthOtpEmail({
      to: userRow.email,
      purpose: 'verify',
      code,
      name: userRow.name,
    });
    const isProdOrMailer = process.env.NODE_ENV === 'production' || mailer.isConfigured();
    const exposeOtp = Boolean(opts.exposeDevOtp) && !isProdOrMailer;
    return {
      sent: Boolean(mailRes.sent || isProdOrMailer),
      ...(exposeOtp ? { devPreviewCode: code } : {}),
    };
  }

  function getAuthContext(req) {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookies = authSec.parseCookies(req);
    const token = bearer || cookies.tg_session || '';
    if (!token) return null;

    const claims = authSec.verifyJwt(token);
    if (!claims || !claims.userId) return null;

    if (claims.sid) {
      const ses = turfDb.db.prepare('SELECT * FROM auth_sessions WHERE id = ? AND user_id = ?').get(claims.sid, claims.userId);
      if (!ses || ses.revoked_at || Date.now() > Number(ses.expires_at)) return null;
    }

    const row = turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(claims.userId);
    if (!row || row.account_status === 'suspended') return null;
    return { user: mapUserRow(row, false), sid: claims.sid || '' };
  }

  function getAuthUser(req) {
    const ctx = getAuthContext(req);
    return ctx ? ctx.user : null;
  }

  function isTurfRowPublic(turfRow) {
    if (!turfRow || turfRow.is_archived || turfRow.moderation_status === 'suspended') return false;
    const owner = turfDb.db
      .prepare('SELECT account_status, verification_status FROM users WHERE id = ?')
      .get(turfRow.owner_id);
    if (!owner) return false;
    return owner.account_status !== 'suspended' && owner.verification_status === 'verified';
  }

  function getPromoCatalog() {
    const rows = turfDb.db.prepare('SELECT * FROM promo_codes').all();
    const map = {};
    for (const r of rows) {
      map[r.code] = {
        code: r.code,
        type: r.promo_type || 'percent',
        value: Number(r.value),
        maxDiscount: Number(r.max_discount),
        minSubtotal: Number(r.min_subtotal || 0),
        label: r.label || '',
        active: Boolean(r.active),
        expiresAt: r.expires_at || '',
        usageLimit: Number(r.usage_limit || 0),
        usedCount: Number(r.used_count || 0),
      };
    }
    return map;
  }

  function getPlatformCommissionPct() {
    const row = turfDb.db.prepare("SELECT commission_pct FROM platform_settings WHERE id = 'default'").get();
    return row ? Number(row.commission_pct) : 10;
  }

  function recordAuditLog(actor, action, targetType, targetId, details) {
    turfDb.db
      .prepare(
        'INSERT INTO audit_logs (id, actor_id, actor_email, action, target_type, target_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        actor ? actor.id : 'system',
        actor ? actor.email : 'system',
        action,
        targetType,
        targetId,
        JSON.stringify(details || {}),
        new Date().toISOString()
      );
  }

  async function issueRazorpayRefund({ paymentId, amountInr, bookingId, policy }) {
    const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keyId || !keySecret || !paymentId) return null;

    const authToken = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const fetchFn = opts.fetchImpl || fetch;
    const resp = await fetchFn(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Math.max(100, Math.round(Number(amountInr) * 100)),
          speed: 'normal',
          notes: { bookingId, policy },
        }),
      }
    );
    let payload = {};
    try {
      payload = await resp.json();
    } catch (_err) {
      payload = {};
    }
    if (!resp.ok || !payload.id) {
      const errMsg = (payload && payload.error && payload.error.description) || `Razorpay refund HTTP ${resp.status}`;
      throw new Error(errMsg);
    }
    return {
      id: String(payload.id),
      status: payload.status === 'processed' ? 'refunded' : 'pending',
    };
  }

  function loadSnapshotData(user, options) {
    const opts = options || {};
    turfDb.purgeExpiredHolds();
    const db = turfDb.db;
    const rawTurfs = db.prepare('SELECT * FROM turfs WHERE is_archived = 0').all();
    let turfs;
    if (opts.ownerOnly && user && user.role === 'owner') {
      turfs = rawTurfs.filter((r) => r.owner_id === user.id).map(mapTurfRow);
    } else {
      turfs = rawTurfs.filter(isTurfRowPublic).map(mapTurfRow);
    }
    const visibleTurfIds = new Set(turfs.map((t) => t.id));

    const catRow = db.prepare('SELECT data_json FROM categories_store WHERE id = ?').get('default');
    const categories = catRow ? JSON.parse(catRow.data_json) : seedMod.createDefaultCategories();
    const addons = db
      .prepare('SELECT * FROM addons')
      .all()
      .map((r) => ({
        id: r.id,
        categoryId: r.category_id,
        name: r.name,
        price: r.price,
        sports: JSON.parse(r.sports_json || '["all"]'),
      }));

    let bookingRows;
    if (user && user.role === 'owner') {
      const allOwnerBookings = db.prepare('SELECT * FROM bookings ORDER BY booking_date DESC, created_at DESC').all();
      bookingRows = allOwnerBookings.filter((b) => visibleTurfIds.has(b.turf_id));
    } else if (user && user.role === 'admin') {
      bookingRows = db.prepare('SELECT * FROM bookings ORDER BY booking_date DESC, created_at DESC').all();
    } else if (user) {
      bookingRows = db
        .prepare('SELECT * FROM bookings WHERE user_id = ? OR player_phone = ? ORDER BY booking_date DESC, created_at DESC')
        .all(user.id, user.phone);
    } else {
      bookingRows = [];
    }

    const activeSlotLocks = db
      .prepare('SELECT turf_id, slot_date, slot_hour, booking_id FROM booking_slots')
      .all()
      .map((r) => ({ turfId: r.turf_id, date: r.slot_date, hour: r.slot_hour, bookingId: r.booking_id }));

    const blockedSlots = db
      .prepare('SELECT * FROM blocked_slots')
      .all()
      .filter((r) => !opts.ownerOnly || visibleTurfIds.has(r.turf_id))
      .map((r) => ({ id: r.id, turfId: r.turf_id, date: r.slot_date, hour: r.slot_hour, reason: r.reason }));

    const holds = db
      .prepare('SELECT * FROM slot_holds WHERE expires_at > ?')
      .all(Date.now())
      .filter((r) => !opts.ownerOnly || visibleTurfIds.has(r.turf_id))
      .map((r) => ({
        turfId: r.turf_id,
        date: r.slot_date,
        hour: r.slot_hour,
        userId: r.user_id,
        expiresAt: r.expires_at,
      }));

    const reviews = db.prepare('SELECT * FROM reviews ORDER BY date DESC').all().map(mapReviewRow);
    const promoCodes = getPromoCatalog();
    const commissionPct = getPlatformCommissionPct();
    const favorites = user
      ? db.prepare('SELECT turf_id FROM favorites WHERE user_id = ?').all(user.id).map((r) => r.turf_id)
      : [];

    const waitlist = user
      ? db
          .prepare('SELECT * FROM slot_waitlist WHERE user_id = ? AND status = ?')
          .all(user.id, 'waiting')
          .map((r) => ({ turfId: r.turf_id, date: r.slot_date, hour: r.slot_hour }))
      : [];

    return {
      turfs,
      categories,
      addons,
      promoCodes,
      commissionPct,
      bookings: bookingRows.map(mapBookingRow),
      activeSlotLocks,
      blockedSlots,
      holds,
      reviews,
      favorites,
      waitlist,
      ...(opts.ownerOnly && user
        ? {
            ownerVerification: {
              status: user.verificationStatus || 'pending',
              note: user.verificationNote || '',
              businessName: user.businessName || '',
            },
          }
        : {}),
    };
  }

  function buildServerDayMatrix(turf, dateStr, ignoreBookingId, requesterUserId, nowDate) {
    turfDb.purgeExpiredHolds();
    const db = turfDb.db;
    const lockRows = db
      .prepare('SELECT slot_hour, booking_id FROM booking_slots WHERE turf_id = ? AND slot_date = ?')
      .all(turf.id, dateStr)
      .filter((r) => !ignoreBookingId || r.booking_id !== ignoreBookingId);

    const syntheticBookings = lockRows.map((r) => ({
      id: r.booking_id,
      turfId: turf.id,
      date: dateStr,
      hours: [r.slot_hour],
      status: 'confirmed',
    }));

    const blockedRows = db
      .prepare('SELECT * FROM blocked_slots WHERE turf_id = ? AND slot_date = ?')
      .all(turf.id, dateStr)
      .map((r) => ({ id: r.id, turfId: r.turf_id, date: r.slot_date, hour: r.slot_hour, reason: r.reason }));

    const holdRows = db
      .prepare('SELECT slot_hour, user_id FROM slot_holds WHERE turf_id = ? AND slot_date = ? AND expires_at > ?')
      .all(turf.id, dateStr, Date.now());
    const holdByHour = new Map(holdRows.map((h) => [Number(h.slot_hour), h.user_id]));

    const matrix = pricing.buildSlotMatrix(turf, dateStr, syntheticBookings, blockedRows, nowDate || opts.refDate);
    return matrix.map((slot) => {
      if (slot.status === 'available' && holdByHour.has(slot.hour)) {
        const holderId = holdByHour.get(slot.hour);
        if (!requesterUserId || holderId !== requesterUserId) {
          return { ...slot, status: 'held', reason: 'Held in another player checkout' };
        }
      }
      return slot;
    });
  }

  function insertNotification(userId, kind, title, message, linkHash) {
    turfDb.db
      .prepare(
        'INSERT INTO notifications (id, user_id, kind, title, message, link_hash, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
      )
      .run(
        `ntf-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        userId,
        kind,
        title,
        message,
        linkHash || '#/',
        new Date().toISOString()
      );
  }

  function isPublicStaticPath(cleanPath) {
    if (cleanPath.includes('..') || cleanPath.split('/').some((seg) => seg.startsWith('.'))) {
      return false;
    }
    if (PUBLIC_EXACT_FILES.has(cleanPath)) return true;
    return PUBLIC_ASSET_PREFIXES.some((prefix) => cleanPath.startsWith(prefix));
  }

  function serveStaticFile(reqPath, method, res) {
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, getSecurityHeaders());
      res.end('Method Not Allowed');
      return;
    }

    let cleanPath;
    try {
      const rawPath = reqPath === '/' ? '/index.html' : reqPath.split('?')[0];
      cleanPath = decodeURIComponent(rawPath);
    } catch (_err) {
      res.writeHead(400, getSecurityHeaders());
      res.end('Bad Request');
      return;
    }

    if (cleanPath === '/favicon.ico') {
      res.writeHead(204, { ...getSecurityHeaders(), 'Cache-Control': 'public, max-age=86400' });
      res.end();
      return;
    }

    if (cleanPath === '/robots.txt') {
      const txt = 'User-agent: *\nAllow: /\nDisallow: /api/\n';
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=86400',
        'Content-Length': Buffer.byteLength(txt),
        ...getSecurityHeaders(),
      });
      if (method !== 'HEAD') res.end(txt);
      else res.end();
      return;
    }

    if (!isPublicStaticPath(cleanPath)) {
      res.writeHead(403, getSecurityHeaders());
      res.end('Forbidden');
      return;
    }

    const resolved = path.resolve(ROOT_DIR, '.' + cleanPath);
    if (!resolved.startsWith(ROOT_DIR)) {
      res.writeHead(403, getSecurityHeaders());
      res.end('Forbidden');
      return;
    }

    fs.stat(resolved, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, getSecurityHeaders());
        res.end('Not Found');
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      const cacheControl =
        cleanPath === '/index.html' || cleanPath === '/sw.js' || cleanPath === '/manifest.webmanifest'
          ? 'no-cache'
          : cleanPath.startsWith('/assets/')
            ? 'public, max-age=86400'
            : 'public, max-age=3600';
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': cacheControl,
        'Content-Length': stat.size,
        ...getSecurityHeaders(),
      });
      if (method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(resolved).pipe(res);
    });
  }

  async function handleApiRequest(req, res, urlObj) {
    const pathname = urlObj.pathname;
    const method = req.method;
    if ((method === 'POST' || method === 'PATCH' || method === 'DELETE') && pathname !== '/api/v1/payments/webhook') {
      if (!verifyCookieCsrfOrigin(req)) {
        return sendJson(res, 403, { error: 'Cross-origin cookie request rejected.' });
      }
    }
    const authCtx = getAuthContext(req);
    const user = authCtx ? authCtx.user : null;

    if (pathname === '/api/v1/health' && (method === 'GET' || method === 'HEAD')) {
      const payload = {
        ok: true,
        mode: 'cloud-sqlite',
        cloudBackupEnabled: backupScheduler.enabled,
        cloudBackupOverwriteProtected: backupScheduler.overwriteProtected,
        razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
        timestamp: new Date().toISOString(),
      };
      if (method === 'HEAD') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...getSecurityHeaders(req) });
        res.end();
        return;
      }
      return sendJson(res, 200, payload);
    }

    if (pathname === '/api/v1/keepalive' && (method === 'GET' || method === 'HEAD')) {
      if (!checkRateLimit(req, 'keepalive', 20)) {
        return sendJson(res, 429, { error: 'Too many keepalive pings. Try again shortly.' });
      }
      const ping = await pingSupabaseKeepAlive({ fetchFn: opts.fetchImpl });
      const statusCode = ping.configured && !ping.ok ? 503 : 200;
      const payload = {
        ok: statusCode === 200,
        server: 'ok',
        supabaseConfigured: Boolean(ping.configured),
        supabaseAlive: Boolean(ping.ok),
        skipped: Boolean(ping.skipped),
        status: ping.status || statusCode,
        ...(ping.error ? { error: ping.error } : {}),
        ...(ping.message ? { message: ping.message } : {}),
        timestamp: new Date().toISOString(),
      };
      if (method === 'HEAD') {
        res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', ...getSecurityHeaders(req) });
        res.end();
        return;
      }
      return sendJson(res, statusCode, payload);
    }

    const mediaMatch = pathname.match(/^\/api\/v1\/media\/([A-Za-z0-9_.-]+)$/);
    if (mediaMatch && (method === 'GET' || method === 'HEAD')) {
      const mediaId = mediaMatch[1];
      const mediaRow = turfDb.db.prepare('SELECT mime_type, data FROM uploaded_media WHERE id = ?').get(mediaId);
      if (!mediaRow) {
        return sendJson(res, 404, { error: 'Media asset not found.' });
      }
      const bin = Buffer.from(mediaRow.data);
      res.writeHead(200, {
        'Content-Type': mediaRow.mime_type,
        'Content-Length': bin.length,
        'Cache-Control': 'public, max-age=31536000, immutable',
        ...getSecurityHeaders(),
      });
      if (method === 'HEAD') {
        res.end();
        return;
      }
      res.end(bin);
      return;
    }

    if (pathname === '/api/v1/events' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // AUTH ENDPOINTS
    if (pathname === '/api/v1/auth/providers' && method === 'GET') {
      return sendJson(res, 200, {
        googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
        mailerConfigured: mailer.isConfigured(),
        mailerProvider: mailer.getProviderName(),
      });
    }

    if (pathname === '/api/v1/auth/google' && method === 'GET') {
      const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
      const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
      if (!clientId || !clientSecret) {
        return sendJson(res, 501, { error: 'Google OAuth is not configured on this server yet.' });
      }
      const baseOrigin = resolveOAuthOrigin(req);
      const callbackUrl = `${baseOrigin}/api/v1/auth/google/callback`;
      const redirectHash = sanitizeOAuthRedirectHash(urlObj.searchParams.get('redirect'));
      const stateJwt = authSec.signOAuthState({ redirect: redirectHash, redirectUri: callbackUrl });
      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('client_id', clientId);
      authUrl.searchParams.set('redirect_uri', callbackUrl);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', 'openid email profile');
      authUrl.searchParams.set('state', stateJwt);
      authUrl.searchParams.set('prompt', 'select_account');

      const stateCookie = authSec.buildSessionCookie(stateJwt, {
        maxAgeSec: 600,
        isSecure: authSec.isRequestSecure(req),
        cookieName: 'tg_oauth_state',
      });
      res.writeHead(302, {
        Location: authUrl.toString(),
        'Set-Cookie': stateCookie,
        ...getSecurityHeaders(req),
      });
      res.end();
      return;
    }

    if (pathname === '/api/v1/auth/google/callback' && method === 'GET') {
      const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
      const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
      const fetchFn = opts.fetchImpl || fetch;
      const clearOAuthCookie = authSec.buildClearSessionCookie({
        isSecure: authSec.isRequestSecure(req),
        cookieName: 'tg_oauth_state',
      });
      const redirectWithError = (errMsg) => {
        res.writeHead(302, {
          Location: `/#/?auth_error=${encodeURIComponent(errMsg)}`,
          'Set-Cookie': clearOAuthCookie,
          ...getSecurityHeaders(req),
        });
        res.end();
      };

      if (!clientId || !clientSecret) return redirectWithError('Google OAuth is not configured.');
      if (urlObj.searchParams.get('error')) {
        return redirectWithError('Google sign-in was cancelled.');
      }

      const code = urlObj.searchParams.get('code');
      const state = urlObj.searchParams.get('state');
      const cookies = authSec.parseCookies(req);
      const verifiedState = state && cookies.tg_oauth_state === state ? authSec.verifyOAuthState(state) : null;
      if (!code || !verifiedState) {
        return redirectWithError('Invalid or expired Google OAuth session state.');
      }

      const callbackUrl = verifiedState.redirectUri || `${resolveOAuthOrigin(req)}/api/v1/auth/google/callback`;

      try {
        const tokenRes = await fetchFn('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code,
            client_id: clientId,
            client_secret: clientSecret,
            redirect_uri: callbackUrl,
            grant_type: 'authorization_code',
          }),
        });
        const tokenJson = await tokenRes.json();
        if (!tokenRes.ok || !tokenJson.access_token) {
          return redirectWithError('Unable to verify Google authorization code.');
        }

        const profileRes = await fetchFn('https://openidconnect.googleapis.com/v1/userinfo', {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        });
        const gUser = await profileRes.json();
        if (!profileRes.ok || !gUser.email || !gUser.sub) {
          return redirectWithError('Unable to read Google profile details.');
        }
        if (gUser.email_verified === false) {
          return redirectWithError('Please use a verified Google email address.');
        }

        const cleanEmail = String(gUser.email).trim().toLowerCase();
        let row = turfDb.db.prepare('SELECT * FROM users WHERE google_sub = ? OR email = ?').get(gUser.sub, cleanEmail);
        if (row) {
          if (row.account_status === 'suspended') {
            return redirectWithError('Account suspended by Website Admin.');
          }
          turfDb.db
            .prepare('UPDATE users SET google_sub = ?, email_verified = 1 WHERE id = ?')
            .run(gUser.sub, row.id);
          row = turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(row.id);
        } else {
          const { salt, hash } = authSec.hashPasswordScrypt(crypto.randomBytes(24).toString('hex'));
          const userId = `user-customer-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
          const nowIso = new Date().toISOString();
          const cleanName = String(gUser.name || cleanEmail.split('@')[0] || 'TurfGrid Player').trim().slice(0, 60);
          turfDb.db
            .prepare(`
              INSERT INTO users (
                id, name, email, phone, role, vip_member, favorite_sport,
                account_status, verification_status, business_name, business_city, license_number, verification_note,
                salt, password_hash, email_verified, auth_provider, google_sub, has_local_password, created_at
              ) VALUES (?, ?, ?, ?, 'customer', 0, 'Football', 'active', 'none', '', '', '', '', ?, ?, 1, 'google', ?, 0, ?)
            `)
            .run(userId, cleanName, cleanEmail, '9000000000', salt, hash, gUser.sub, nowIso);
          row = turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
        }

        const { cookieHeader } = issueAuthSession(req, row, { rememberMe: true });
        const flashCookie = `tg_auth_flash=google; Path=/; Max-Age=60; SameSite=Lax${
          authSec.isRequestSecure(req) ? '; Secure' : ''
        }`;
        const destHash = sanitizeOAuthRedirectHash(verifiedState.redirect);
        res.writeHead(302, {
          Location: `/${destHash}`,
          'Set-Cookie': [cookieHeader, clearOAuthCookie, flashCookie],
          ...getSecurityHeaders(req),
        });
        res.end();
        return;
      } catch (_err) {
        return redirectWithError('Google authentication encountered a temporary error.');
      }
    }

    if (pathname === '/api/v1/auth/session' && method === 'GET') {
      return sendJson(res, 200, { authenticated: Boolean(user), user: user || null });
    }

    if (pathname === '/api/v1/auth/me' && method === 'GET') {
      if (!user) return sendJson(res, 401, { error: 'Not authenticated.' });
      return sendJson(res, 200, { user });
    }

    if (pathname === '/api/v1/auth/login' && method === 'POST') {
      if (!checkRateLimit(req, 'auth_login')) {
        return sendJson(res, 429, { error: 'Too many login attempts. Please wait a minute.' }, { 'Retry-After': '60' });
      }
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const row = turfDb.db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (row && Number(row.locked_until) > Date.now()) {
        const minsLeft = Math.max(1, Math.ceil((Number(row.locked_until) - Date.now()) / 60000));
        return sendJson(
          res,
          429,
          { error: `Account temporarily locked after repeated wrong passwords. Try again in ${minsLeft} minute(s) or reset your password.` },
          { 'Retry-After': String(minsLeft * 60) }
        );
      }

      if (!row || !authSec.verifyPasswordScrypt(password, row.salt, row.password_hash)) {
        if (row) {
          const nextAttempts = Number(row.failed_login_attempts || 0) + 1;
          const lockUntil = nextAttempts >= 5 ? Date.now() + 15 * 60 * 1000 : 0;
          turfDb.db
            .prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?')
            .run(nextAttempts >= 5 ? 0 : nextAttempts, lockUntil, row.id);
        }
        if (row && Number(row.has_local_password) === 0 && row.auth_provider === 'google') {
          return sendJson(res, 401, {
            error: 'This account uses Google Sign-In. Click "Continue with Google" or use Forgot password to create a local password.',
          });
        }
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }
      if (row.account_status === 'suspended') {
        return sendJson(res, 403, { error: 'Account suspended by Website Admin. Contact platform support.' });
      }
      const { token, cookieHeader } = issueAuthSession(req, row, { rememberMe: body.rememberMe !== false });
      const freshUser = mapUserRow(turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(row.id), false);
      return sendJson(res, 200, { user: freshUser, token }, { 'Set-Cookie': cookieHeader });
    }

    if (pathname === '/api/v1/auth/register' && method === 'POST') {
      if (!checkRateLimit(req, 'auth_register')) {
        return sendJson(res, 429, { error: 'Too many signup requests. Please wait a minute.' }, { 'Retry-After': '60' });
      }
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const phone = String(body.phone || '').replace(/\D/g, '');
      const password = String(body.password || '');
      const role = body.role === 'owner' ? 'owner' : 'customer';
      const businessName = String(body.businessName || '').trim();
      const businessCity = String(body.businessCity || '').trim();
      const licenseNumber = String(body.licenseNumber || '').trim();

      if (name.length < 2) return sendJson(res, 400, { error: 'Please enter your full name.' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { error: 'Valid email required.' });
      if (phone.length !== 10) return sendJson(res, 400, { error: 'Valid 10-digit mobile number required.' });
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        return sendJson(res, 400, { error: 'Password must be 8+ chars with a letter and a number.' });
      }
      if (role === 'owner') {
        if (businessName.length < 2) return sendJson(res, 400, { error: 'Business or turf complex name required.' });
        if (businessCity.length < 2) return sendJson(res, 400, { error: 'Operating city required.' });
        if (licenseNumber.length < 3) return sendJson(res, 400, { error: 'Business license or GST ref required.' });
      }

      const exists = turfDb.db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (exists) return sendJson(res, 409, { error: 'An account with this email already exists.' });

      const { salt, hash } = authSec.hashPasswordScrypt(password);
      const userId = `user-${role}-${Date.now()}`;
      const createdAt = new Date().toISOString();
      const verificationStatus = role === 'owner' ? 'pending' : 'none';
      turfDb.db
        .prepare(`
          INSERT INTO users (
            id, name, email, phone, role, vip_member, favorite_sport,
            account_status, verification_status, business_name, business_city, license_number, verification_note,
            salt, password_hash, email_verified, auth_provider, created_at
          ) VALUES (?, ?, ?, ?, ?, 0, 'Football', 'active', ?, ?, ?, ?, '', ?, ?, 0, 'local', ?)
        `)
        .run(
          userId,
          name,
          email,
          phone,
          role,
          verificationStatus,
          businessName,
          businessCity,
          licenseNumber,
          salt,
          hash,
          createdAt
        );

      const userRow = turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      const otpRes = await issueAndSendEmailOtp(userRow);
      const { token, cookieHeader } = issueAuthSession(req, userRow, { rememberMe: body.rememberMe !== false });
      const newUser = mapUserRow(turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(userId), false);
      broadcastEvent('notifications:changed', {});
      return sendJson(
        res,
        201,
        {
          user: newUser,
          token,
          verificationSent: otpRes.sent,
          ...(otpRes.devPreviewCode ? { devPreviewCode: otpRes.devPreviewCode } : {}),
        },
        { 'Set-Cookie': cookieHeader }
      );
    }

    if (pathname === '/api/v1/auth/logout' && method === 'POST') {
      if (authCtx && authCtx.sid) {
        turfDb.db.prepare('UPDATE auth_sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), authCtx.sid);
      }
      return sendJson(
        res,
        200,
        { ok: true },
        { 'Set-Cookie': authSec.buildClearSessionCookie({ isSecure: authSec.isRequestSecure(req) }) }
      );
    }

    if (pathname === '/api/v1/auth/logout-all' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      revokeUserSessions(user.id, null);
      return sendJson(
        res,
        200,
        { ok: true },
        { 'Set-Cookie': authSec.buildClearSessionCookie({ isSecure: authSec.isRequestSecure(req) }) }
      );
    }

    if (pathname === '/api/v1/auth/sessions' && method === 'GET') {
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const now = Date.now();
      const rows = turfDb.db
        .prepare("SELECT id, user_agent, ip_address, created_at, expires_at FROM auth_sessions WHERE user_id = ? AND revoked_at = '' AND expires_at > ? ORDER BY created_at DESC")
        .all(user.id, now);
      return sendJson(res, 200, {
        sessions: rows.map((r) => ({
          id: r.id,
          userAgent: r.user_agent || 'Browser Session',
          ipAddress: r.ip_address || '',
          createdAt: r.created_at,
          isCurrent: Boolean(authCtx && authCtx.sid === r.id),
        })),
      });
    }

    if (pathname === '/api/v1/auth/verify-email/send' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      if (!checkRateLimit(req, 'auth_verify_send', 10)) {
        return sendJson(res, 429, { error: 'Too many verification code requests. Please wait a minute.' });
      }
      const row = turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      if (row.email_verified) return sendJson(res, 200, { ok: true, alreadyVerified: true, user });
      const prev = turfDb.db.prepare('SELECT last_sent_at FROM email_verifications WHERE email = ?').get(row.email);
      if (prev && Date.now() - Number(prev.last_sent_at) < 45 * 1000) {
        const waitSec = Math.ceil((45 * 1000 - (Date.now() - Number(prev.last_sent_at))) / 1000);
        return sendJson(res, 429, { error: `Please wait ${waitSec}s before requesting another code.` });
      }
      const otpRes = await issueAndSendEmailOtp(row);
      return sendJson(res, 200, {
        ok: true,
        sent: otpRes.sent,
        message: 'A 6-digit verification code has been sent to your email.',
        ...(otpRes.devPreviewCode ? { devPreviewCode: otpRes.devPreviewCode } : {}),
      });
    }

    if (pathname === '/api/v1/auth/verify-email/confirm' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      if (!checkRateLimit(req, 'auth_verify_confirm', 15)) {
        return sendJson(res, 429, { error: 'Too many verification attempts. Please wait a minute.' }, { 'Retry-After': '60' });
      }
      const body = await readBody(req);
      const code = String(body.code || '').trim();
      if (!/^\d{6}$/.test(code)) {
        return sendJson(res, 400, { error: 'Enter the 6-digit verification code sent to your email.' });
      }
      const entry = turfDb.db.prepare('SELECT * FROM email_verifications WHERE email = ?').get(user.email);
      if (!entry || Date.now() > Number(entry.expires_at)) {
        return sendJson(res, 400, { error: 'Verification code expired. Request a new code.' });
      }
      if (Number(entry.attempts || 0) >= 5) {
        return sendJson(res, 429, { error: 'Too many invalid code attempts. Request a fresh verification code.' });
      }
      if (authSec.sha256Hex(code) !== entry.code_hash) {
        turfDb.db.prepare('UPDATE email_verifications SET attempts = attempts + 1 WHERE email = ?').run(user.email);
        return sendJson(res, 400, { error: 'Incorrect verification code.' });
      }
      turfDb.db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(user.id);
      turfDb.db.prepare('DELETE FROM email_verifications WHERE email = ?').run(user.email);
      const freshUser = mapUserRow(turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id), false);
      return sendJson(res, 200, { ok: true, user: freshUser });
    }

    if (pathname === '/api/v1/auth/reset-request' && method === 'POST') {
      if (!checkRateLimit(req, 'auth_reset')) {
        return sendJson(res, 429, { error: 'Too many recovery attempts. Please wait a minute.' }, { 'Retry-After': '60' });
      }
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const row = turfDb.db.prepare('SELECT id, name, email FROM users WHERE email = ?').get(email);
      if (!row) return sendJson(res, 404, { error: 'No account found with that email address.' });
      const token = authSec.generateOtpCode();
      turfDb.db
        .prepare('INSERT OR REPLACE INTO password_resets (email, token, expires_at, attempts) VALUES (?, ?, ?, 0)')
        .run(email, authSec.sha256Hex(token), Date.now() + RESET_TTL_MS);

      const mailRes = await mailer.sendAuthOtpEmail({
        to: email,
        purpose: 'reset',
        code: token,
        name: row.name,
      });
      const isProdOrMailer = process.env.NODE_ENV === 'production' || mailer.isConfigured();
      const exposeOtp = Boolean(opts.exposeDevOtp) && !isProdOrMailer;
      return sendJson(res, 200, {
        email,
        sent: mailRes.sent || isProdOrMailer,
        message: 'A 6-digit verification code has been issued for your account.',
        ...(exposeOtp ? { resetToken: token } : {}),
      });
    }

    if (pathname === '/api/v1/auth/reset-confirm' && method === 'POST') {
      if (!checkRateLimit(req, 'auth_reset_confirm', 15)) {
        return sendJson(res, 429, { error: 'Too many recovery attempts. Please wait a minute.' }, { 'Retry-After': '60' });
      }
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const token = String(body.token || '').trim();
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        return sendJson(res, 400, { error: 'Password must be 8+ chars with a letter and a number.' });
      }
      const entry = turfDb.db.prepare('SELECT * FROM password_resets WHERE email = ?').get(email);
      if (!entry || Date.now() > Number(entry.expires_at)) {
        return sendJson(res, 400, { error: 'Invalid or expired recovery code.' });
      }
      if (Number(entry.attempts || 0) >= 5) {
        return sendJson(res, 429, { error: 'Too many wrong recovery attempts. Request a new code.' });
      }
      if (authSec.sha256Hex(token) !== entry.token) {
        turfDb.db.prepare('UPDATE password_resets SET attempts = attempts + 1 WHERE email = ?').run(email);
        return sendJson(res, 400, { error: 'Invalid recovery code.' });
      }
      const { salt, hash } = authSec.hashPasswordScrypt(newPassword);
      const targetUser = turfDb.db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      turfDb.db
        .prepare('UPDATE users SET salt = ?, password_hash = ?, has_local_password = 1, failed_login_attempts = 0, locked_until = 0 WHERE email = ?')
        .run(salt, hash, email);
      turfDb.db.prepare('DELETE FROM password_resets WHERE email = ?').run(email);
      if (targetUser) revokeUserSessions(targetUser.id, null);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/v1/auth/profile' && method === 'PATCH') {
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const body = await readBody(req);
      const nextName = body.name !== undefined ? String(body.name).trim() : user.name;
      const nextPhone = body.phone !== undefined ? String(body.phone).replace(/\D/g, '') : user.phone;
      const nextSport = body.favoriteSport !== undefined ? String(body.favoriteSport) : user.favoriteSport;

      if (nextName.length < 2) return sendJson(res, 400, { error: 'Name must be at least 2 characters.' });
      if (nextPhone.length !== 10) return sendJson(res, 400, { error: 'Phone must be 10 digits.' });

      turfDb.db
        .prepare('UPDATE users SET name = ?, phone = ?, favorite_sport = ? WHERE id = ?')
        .run(nextName, nextPhone, nextSport, user.id);
      const updated = mapUserRow(turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id), false);
      return sendJson(res, 200, { user: updated });
    }

    if (pathname === '/api/v1/auth/change-password' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const body = await readBody(req);
      const row = turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      const hasLocalPw = row.has_local_password === undefined ? true : Boolean(row.has_local_password);
      if (hasLocalPw && !authSec.verifyPasswordScrypt(body.currentPassword || '', row.salt, row.password_hash)) {
        return sendJson(res, 400, { error: 'Current password is incorrect.' });
      }
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        return sendJson(res, 400, { error: 'Password must be 8+ chars with a letter and a number.' });
      }
      const { salt, hash } = authSec.hashPasswordScrypt(newPassword);
      turfDb.db
        .prepare('UPDATE users SET salt = ?, password_hash = ?, has_local_password = 1 WHERE id = ?')
        .run(salt, hash, user.id);
      revokeUserSessions(user.id, authCtx ? authCtx.sid : null);
      const updatedUser = mapUserRow(turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id), false);
      return sendJson(res, 200, { ok: true, user: updatedUser });
    }

    // BOOTSTRAP & PUBLIC EXPLORE DATA
    if (pathname === '/api/v1/bootstrap' && method === 'GET') {
      return sendJson(res, 200, loadSnapshotData(user));
    }

    const slotsMatch = pathname.match(/^\/api\/v1\/turfs\/([^/]+)\/slots$/);
    if (slotsMatch && method === 'GET') {
      const turfId = decodeURIComponent(slotsMatch[1]);
      const dateStr = urlObj.searchParams.get('date') || format.getTodayIso();
      const ignoreId = urlObj.searchParams.get('ignoreBookingId') || null;
      const turfRow = turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(turfId);
      const ownerOrAdminViewing =
        user && ((user.role === 'owner' && turfRow && turfRow.owner_id === user.id) || user.role === 'admin');
      if (!turfRow || (!ownerOrAdminViewing && !isTurfRowPublic(turfRow))) {
        return sendJson(res, 404, { error: 'Turf not found.' });
      }
      const matrix = buildServerDayMatrix(mapTurfRow(turfRow), dateStr, ignoreId, user ? user.id : null);
      return sendJson(res, 200, { matrix });
    }

    if (pathname === '/api/v1/favorites/toggle' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Sign in to save favorite arenas.' });
      const body = await readBody(req);
      const turfId = String(body.turfId || '');
      const existing = turfDb.db
        .prepare('SELECT 1 FROM favorites WHERE user_id = ? AND turf_id = ?')
        .get(user.id, turfId);
      if (existing) {
        turfDb.db.prepare('DELETE FROM favorites WHERE user_id = ? AND turf_id = ?').run(user.id, turfId);
      } else {
        turfDb.db.prepare('INSERT INTO favorites (user_id, turf_id) VALUES (?, ?)').run(user.id, turfId);
      }
      const favs = turfDb.db.prepare('SELECT turf_id FROM favorites WHERE user_id = ?').all(user.id).map((r) => r.turf_id);
      return sendJson(res, 200, { isFavorite: !existing, favorites: favs });
    }

    const reviewMatch = pathname.match(/^\/api\/v1\/turfs\/([^/]+)\/reviews$/);
    if (reviewMatch && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Sign in with your booking account to post a verified review.' });
      const turfId = decodeURIComponent(reviewMatch[1]);
      const body = await readBody(req);
      const author = String(body.author || user.name || '').trim();
      const comment = String(body.comment || '').trim();
      const rating = Math.min(5, Math.max(1, Number(body.rating) || 5));
      if (!author || !comment) return sendJson(res, 400, { error: 'Author and comment required.' });
      const turfRow = turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(turfId);
      if (!turfRow) return sendJson(res, 404, { error: 'Turf not found.' });

      if (user.role !== 'admin') {
        const hasBooking = turfDb.db
          .prepare(
            "SELECT id FROM bookings WHERE turf_id = ? AND (user_id = ? OR player_phone = ?) AND status IN ('confirmed', 'completed') LIMIT 1"
          )
          .get(turfId, user.id, user.phone);
        if (!hasBooking) {
          return sendJson(res, 403, { error: 'Only customers with an existing booking at this arena can submit a review.' });
        }
      }

      const rev = {
        id: `rev-${Date.now()}`,
        turfId,
        userId: user.id,
        author,
        rating,
        comment,
        ownerReply: '',
        date: format.getTodayIso(),
      };
      turfDb.transaction(() => {
        turfDb.db
          .prepare('INSERT INTO reviews (id, turf_id, user_id, author, rating, comment, date) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(rev.id, rev.turfId, rev.userId, rev.author, rev.rating, rev.comment, rev.date);
        const nextCount = turfRow.review_count + 1;
        const nextRating = Number(((turfRow.rating * turfRow.review_count + rating) / nextCount).toFixed(1));
        turfDb.db.prepare('UPDATE turfs SET rating = ?, review_count = ? WHERE id = ?').run(nextRating, nextCount, turfId);
      });
      return sendJson(res, 201, { review: rev });
    }

    // TEMPORARY 5-MINUTE SLOT HOLD
    if (pathname === '/api/v1/slots/hold' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Authentication required to hold slots.' });
      const body = await readBody(req);
      const turfId = String(body.turfId || '');
      const dateStr = String(body.date || '');
      const hours = [...new Set((body.hours || []).map(Number))].filter((h) => !Number.isNaN(h));
      if (!hours.length) return sendJson(res, 400, { error: 'Select slots to hold.' });

      try {
        const expiresAt = Date.now() + HOLD_TTL_MS;
        turfDb.transaction(() => {
          turfDb.purgeExpiredHolds();
          const turfRow = turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(turfId);
          if (!turfRow || !isTurfRowPublic(turfRow)) {
            throw Object.assign(new Error('Turf is not available for public holds.'), { status: 404 });
          }
          const matrix = buildServerDayMatrix(mapTurfRow(turfRow), dateStr, null, user.id);
          for (const h of hours) {
            const slot = matrix.find((s) => s.hour === h);
            if (!slot || slot.status !== 'available') {
              throw Object.assign(new Error(`Slot ${format.formatHourLabel(h)} is unavailable.`), { status: 409 });
            }
          }
          const upsertHold = turfDb.db.prepare(
            'INSERT OR REPLACE INTO slot_holds (turf_id, slot_date, slot_hour, user_id, expires_at) VALUES (?, ?, ?, ?, ?)'
          );
          for (const h of hours) {
            upsertHold.run(turfId, dateStr, h, user.id, expiresAt);
          }
        });
        broadcastEvent('slots:changed', { turfId, date: dateStr });
        return sendJson(res, 200, { held: true, expiresAt });
      } catch (err) {
        return sendJson(res, err.status || 409, { error: err.message });
      }
    }

    if (pathname === '/api/v1/slots/hold' && method === 'DELETE') {
      if (!user) return sendJson(res, 401, { error: 'Auth required.' });
      turfDb.db.prepare('DELETE FROM slot_holds WHERE user_id = ?').run(user.id);
      broadcastEvent('slots:changed', {});
      return sendJson(res, 200, { released: true });
    }

    // PAYMENT ORDER CREATION & VERIFICATION
    if (pathname === '/api/v1/payments/create-order' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Sign in required for checkout.' });
      const body = await readBody(req);
      const amountInr = Math.max(100, Math.round(Number(body.amountInr) || 0));
      const orderId = `order_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const provider = process.env.RAZORPAY_KEY_ID ? 'razorpay' : 'standard_verified';
      turfDb.db
        .prepare(
          'INSERT INTO payment_orders (id, user_id, amount_inr, currency, status, provider, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(orderId, user.id, amountInr, 'INR', 'created', provider, JSON.stringify(body), new Date().toISOString());

      return sendJson(res, 201, {
        orderId,
        amountInr,
        currency: 'INR',
        provider,
        razorpayKeyId: process.env.RAZORPAY_KEY_ID || null,
      });
    }

    if (pathname === '/api/v1/payments/webhook' && method === 'POST') {
      const rawBody = await readRawBody(req);
      const signature = req.headers['x-razorpay-signature'] || '';
      if (process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET) {
        if (!authSec.verifyRazorpayWebhookSignature({ rawBody, signature })) {
          return sendJson(res, 400, { error: 'Invalid webhook signature.' });
        }
      }
      let eventPayload = {};
      try {
        eventPayload = JSON.parse(rawBody || '{}');
      } catch (_err) {
        return sendJson(res, 400, { error: 'Invalid webhook payload.' });
      }
      const paymentEntity = eventPayload?.payload?.payment?.entity;
      const refundEntity = eventPayload?.payload?.refund?.entity;
      const nowIso = new Date().toISOString();

      if (paymentEntity && paymentEntity.order_id) {
        const nextStatus =
          eventPayload.event === 'payment.failed'
            ? 'failed'
            : eventPayload.event === 'payment.captured'
              ? 'captured'
              : 'verified';
        const capInr = paymentEntity.amount ? Math.round(Number(paymentEntity.amount) / 100) : 0;
        turfDb.db
          .prepare(
            'UPDATE payment_orders SET status = ?, payment_id = COALESCE(NULLIF(?, \'\'), payment_id), captured_amount = CASE WHEN ? > 0 THEN ? ELSE captured_amount END, updated_at = ? WHERE id = ?'
          )
          .run(nextStatus, paymentEntity.id || '', capInr, capInr, nowIso, paymentEntity.order_id);
      }

      if (refundEntity && (refundEntity.id || refundEntity.payment_id)) {
        const nextRefundStatus =
          eventPayload.event === 'refund.failed' || refundEntity.status === 'failed'
            ? 'failed'
            : eventPayload.event === 'refund.processed' || refundEntity.status === 'processed'
              ? 'refunded'
              : 'pending';
        const refundAmtInr = refundEntity.amount ? Math.round(Number(refundEntity.amount) / 100) : 0;
        const matchedBooking =
          (refundEntity.id &&
            turfDb.db.prepare('SELECT * FROM bookings WHERE refund_id = ?').get(String(refundEntity.id))) ||
          (refundEntity.payment_id &&
            turfDb.db
              .prepare("SELECT * FROM bookings WHERE payment_txn_id = ? AND status = 'cancelled' ORDER BY cancelled_at DESC LIMIT 1")
              .get(String(refundEntity.payment_id)));

        if (matchedBooking) {
          turfDb.db
            .prepare(
              'UPDATE bookings SET refund_id = COALESCE(NULLIF(?, \'\'), refund_id), refund_status = ?, refund_amount = CASE WHEN ? > 0 THEN ? ELSE refund_amount END, refunded_at = ? WHERE id = ?'
            )
            .run(
              refundEntity.id || '',
              nextRefundStatus,
              refundAmtInr,
              refundAmtInr,
              nextRefundStatus === 'refunded' ? nowIso : matchedBooking.refunded_at || '',
              matchedBooking.id
            );
          if (matchedBooking.payment_order_id) {
            turfDb.db
              .prepare(
                'UPDATE payment_orders SET refund_id = COALESCE(NULLIF(?, \'\'), refund_id), refund_status = ?, refund_amount = CASE WHEN ? > 0 THEN ? ELSE refund_amount END, updated_at = ? WHERE id = ?'
              )
              .run(refundEntity.id || '', nextRefundStatus, refundAmtInr, refundAmtInr, nowIso, matchedBooking.payment_order_id);
          }
          if (matchedBooking.user_id) {
            insertNotification(
              matchedBooking.user_id,
              'booking_refund',
              nextRefundStatus === 'refunded' ? 'Refund Processed' : nextRefundStatus === 'failed' ? 'Refund Issue' : 'Refund Initiated',
              nextRefundStatus === 'refunded'
                ? `Refund of ${format.formatINR(refundAmtInr || matchedBooking.refund_amount)} for booking ${matchedBooking.id} has been processed.`
                : `Refund update (${nextRefundStatus}) for booking ${matchedBooking.id}.`,
              '#/bookings'
            );
            broadcastEvent('notifications:changed', {});
          }
          recordAuditLog(null, `webhook_refund_${nextRefundStatus}`, 'booking', matchedBooking.id, {
            refundId: refundEntity.id || '',
            paymentId: refundEntity.payment_id || '',
          });
        }
      }
      return sendJson(res, 200, { received: true });
    }

    // ATOMIC BOOKING / RECURRING SERIES CREATION
    if (pathname === '/api/v1/bookings' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Sign in required to confirm booking.' });
      if (!checkRateLimit(req, 'bookings_create', 20)) {
        return sendJson(res, 429, { error: 'Too many booking requests. Please slow down.' }, { 'Retry-After': '60' });
      }
      const body = await readBody(req);
      const playerName = String(body.playerName || user.name).trim();
      const playerPhone = String(body.playerPhone || user.phone).replace(/\D/g, '');
      if (!playerName || playerPhone.length !== 10) {
        return sendJson(res, 400, { error: 'Valid player name and 10-digit mobile number required.' });
      }

      if (process.env.RAZORPAY_KEY_SECRET && (body.paymentSignature || process.env.NODE_ENV === 'production')) {
        const okSig = authSec.verifyRazorpaySignature({
          orderId: body.paymentOrderId,
          paymentId: body.paymentTxnId,
          signature: body.paymentSignature,
        });
        if (!okSig) {
          return sendJson(res, 400, { error: 'Payment signature verification failed.' });
        }
      }

      const repeatWeeks = Math.max(1, Math.min(4, Math.round(Number(body.repeatWeeks) || 1)));
      const sortedHours = [...new Set((body.hours || []).map(Number))].sort((a, b) => a - b);
      if (!sortedHours.length) return sendJson(res, 400, { error: 'Select at least one slot.' });

      try {
        const result = turfDb.transaction(() => {
          turfDb.purgeExpiredHolds();
          const turfRow = turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(body.turfId);
          if (!turfRow) throw Object.assign(new Error('Selected turf does not exist.'), { status: 404 });
          if (!isTurfRowPublic(turfRow)) {
            throw Object.assign(new Error('This turf is unavailable until its owner is verified and approved.'), { status: 403 });
          }
          const turf = mapTurfRow(turfRow);

          const dates = [];
          for (let w = 0; w < repeatWeeks; w += 1) {
            dates.push(format.addDaysIso(body.date, w * 7));
          }

          for (const d of dates) {
            const matrix = buildServerDayMatrix(turf, d, null, user.id);
            for (const h of sortedHours) {
              const slot = matrix.find((s) => s.hour === h);
              if (!slot || slot.status !== 'available') {
                throw Object.assign(
                  new Error(`${d} ${format.formatHourLabel(h)} is unavailable (${slot ? slot.reason : 'invalid'}).`),
                  { status: 409 }
                );
              }
            }
          }

          const allAddOns = turfDb.db
            .prepare('SELECT * FROM addons')
            .all()
            .map((r) => ({ id: r.id, categoryId: r.category_id, name: r.name, price: r.price, sports: JSON.parse(r.sports_json) }));

          const promoCatalog = getPromoCatalog();
          const commissionPct = getPlatformCommissionPct();
          const quote = pricing.calculateQuote({
            turf,
            dateStr: body.date,
            hours: sortedHours,
            addOnIds: body.addOnIds || [],
            allAddOns,
            promoCode: body.promoCode || '',
            promoCatalog,
            paymentMode: body.paymentMode || 'full',
            vipMember: Boolean(body.vipMember ?? user.vipMember),
            repeatWeeks,
            playerCount: body.playerCount,
          });

          if (quote.promoCode) {
            turfDb.db.prepare('UPDATE promo_codes SET used_count = used_count + 1 WHERE code = ?').run(quote.promoCode);
          }

          const seriesId = repeatWeeks > 1 ? `SER-${Date.now().toString().slice(-6)}` : null;
          const paymentOrderId = body.paymentOrderId || `ord_${Date.now()}`;
          const paymentTxnId = body.paymentTxnId || `txn_${Date.now()}`;
          const createdBookings = [];
          let remGrand = quote.grandTotal;
          let remPayable = quote.payableNow;

          const insertB = turfDb.db.prepare(`
            INSERT INTO bookings (
              id, user_id, series_id, series_index, series_total, turf_id, turf_name, sport, booking_date,
              hours_json, player_name, player_phone, addons_json, promo_code, vip_member, repeat_weeks,
              payment_method, payment_mode, payment_order_id, payment_txn_id, slot_subtotal, addons_total,
              discount_amount, gst_amount, grand_total, payable_now, balance_at_venue, status, checked_in,
              checkin_pin, source, custom_tag, platform_fee, captured_amount, refund_status, created_at, cancelled_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', 0, ?, ?, '', ?, ?, 'none', ?, NULL)
          `);
          const insertLock = turfDb.db.prepare(
            'INSERT INTO booking_slots (turf_id, slot_date, slot_hour, booking_id) VALUES (?, ?, ?, ?)'
          );

          for (let i = 0; i < dates.length; i += 1) {
            const isLast = i === dates.length - 1;
            const perGrand = isLast ? remGrand : Math.round(quote.grandTotal / repeatWeeks);
            const perPayable = isLast ? remPayable : Math.round(quote.payableNow / repeatWeeks);
            remGrand -= perGrand;
            remPayable -= perPayable;
            const feeInr = Math.round((perGrand * commissionPct) / 100);
            const capturedInr = body.source === 'walk-in' ? 0 : perPayable;

            const bookingId = format.generateBookingId();
            const pin = format.generateCheckInPin();
            const createdAt = new Date().toISOString();

            insertB.run(
              bookingId,
              user.id,
              seriesId,
              repeatWeeks > 1 ? i + 1 : null,
              repeatWeeks > 1 ? repeatWeeks : null,
              turf.id,
              turf.name,
              turf.sport,
              dates[i],
              JSON.stringify(quote.hours),
              playerName,
              playerPhone,
              JSON.stringify(quote.selectedAddOns.map((a) => a.id)),
              quote.promoCode,
              body.vipMember ?? user.vipMember ? 1 : 0,
              repeatWeeks,
              body.paymentMethod || 'UPI',
              quote.paymentMode,
              paymentOrderId,
              paymentTxnId,
              Math.round(quote.slotSubtotal / repeatWeeks),
              Math.round(quote.addOnsTotal / repeatWeeks),
              Math.round(quote.discountAmount / repeatWeeks),
              Math.round(quote.gstAmount / repeatWeeks),
              perGrand,
              perPayable,
              Math.max(0, perGrand - perPayable),
              pin,
              body.source || 'online',
              feeInr,
              capturedInr,
              createdAt
            );

            for (const h of quote.hours) {
              insertLock.run(turf.id, dates[i], h, bookingId);
              turfDb.db
                .prepare('DELETE FROM slot_holds WHERE turf_id = ? AND slot_date = ? AND slot_hour = ?')
                .run(turf.id, dates[i], h);
            }

            createdBookings.push(mapBookingRow(turfDb.db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId)));
          }

          if (body.paymentOrderId && body.source !== 'walk-in') {
            turfDb.db
              .prepare(
                'UPDATE payment_orders SET payment_id = ?, captured_amount = ?, status = ?, updated_at = ? WHERE id = ?'
              )
              .run(paymentTxnId, quote.payableNow, 'captured', new Date().toISOString(), paymentOrderId);
          }

          if (body.openMatch && createdBookings[0]) {
            const first = createdBookings[0];
            const totalSpots = Math.max(2, Number(body.openMatch.totalSpots) || turf.defaultPlayers || 10);
            const spotsFilled = Math.max(1, Math.min(totalSpots - 1, Number(body.openMatch.spotsFilled) || Math.floor(totalSpots / 2)));
            const pricePerSpot = Math.max(50, Math.ceil(first.grandTotal / totalSpots));
            turfDb.db
              .prepare(`
                INSERT INTO open_matches (
                  id, booking_id, turf_id, captain_id, captain_name, sport, match_date, hours_json,
                  skill_level, total_spots, spots_filled, price_per_spot, notes, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
              `)
              .run(
                `MATCH-${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`,
                first.id,
                turf.id,
                user.id,
                playerName,
                turf.sport,
                first.date,
                JSON.stringify(first.hours),
                body.openMatch.skillLevel || 'Intermediate',
                totalSpots,
                spotsFilled,
                pricePerSpot,
                String(body.openMatch.notes || '').trim() || `Join ${playerName}'s ${turf.sport} match!`,
                new Date().toISOString()
              );
          }

          turfDb.db.prepare("UPDATE payment_orders SET status = 'verified' WHERE id = ?").run(paymentOrderId);
          return { bookings: createdBookings, turf, quote };
        });

        broadcastEvent('slots:changed', { turfId: body.turfId, date: body.date });
        if (body.openMatch) broadcastEvent('matches:changed', {});
        return sendJson(res, 201, result);
      } catch (err) {
        return sendJson(res, err.status || 409, { error: err.message });
      }
    }

    const reschedMatch = pathname.match(/^\/api\/v1\/bookings\/([^/]+)\/reschedule$/);
    if (reschedMatch && method === 'PATCH') {
      if (!user) return sendJson(res, 401, { error: 'Auth required.' });
      const bookingId = decodeURIComponent(reschedMatch[1]);
      const body = await readBody(req);
      const newDate = String(body.date || '');
      const sortedHours = [...new Set((body.hours || []).map(Number))].sort((a, b) => a - b);

      try {
        const updated = turfDb.transaction(() => {
          const bRow = turfDb.db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
          if (!bRow) throw Object.assign(new Error('Booking not found.'), { status: 404 });
          if (user.role === 'owner') {
            const ownerTurf = turfDb.db.prepare('SELECT owner_id FROM turfs WHERE id = ?').get(bRow.turf_id);
            if (!ownerTurf || ownerTurf.owner_id !== user.id) {
              throw Object.assign(new Error('Unauthorized: owners can only modify bookings on their own arenas.'), { status: 403 });
            }
          } else if (user.role !== 'admin' && bRow.user_id !== user.id && bRow.player_phone !== user.phone) {
            throw Object.assign(new Error('Unauthorized: you can only modify your own bookings.'), { status: 403 });
          }
          if (bRow.status !== 'confirmed') throw Object.assign(new Error('Only confirmed bookings can be rescheduled.'), { status: 400 });

          const turf = mapTurfRow(turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(bRow.turf_id));
          const matrix = buildServerDayMatrix(turf, newDate, bookingId, user.id);
          for (const h of sortedHours) {
            const slot = matrix.find((s) => s.hour === h);
            if (!slot || slot.status !== 'available') {
              throw Object.assign(new Error(`Slot ${format.formatHourLabel(h)} is unavailable.`), { status: 409 });
            }
          }

          const liveAddOns = turfDb.db
            .prepare('SELECT * FROM addons')
            .all()
            .map((r) => ({ id: r.id, categoryId: r.category_id, name: r.name, price: r.price, sports: JSON.parse(r.sports_json || '["all"]') }));
          const promoCatalog = getPromoCatalog();
          const commissionPct = getPlatformCommissionPct();
          const quote = pricing.calculateQuote({
            turf,
            dateStr: newDate,
            hours: sortedHours,
            addOnIds: JSON.parse(bRow.addons_json || '[]'),
            allAddOns: liveAddOns.length ? liveAddOns : seedMod.ADDONS,
            promoCode: bRow.promo_code || '',
            promoCatalog,
            paymentMode: bRow.payment_mode || 'full',
            vipMember: Boolean(bRow.vip_member),
            repeatWeeks: 1,
          });
          const updatedFee = Math.round((quote.grandTotal * commissionPct) / 100);

          turfDb.db.prepare('DELETE FROM booking_slots WHERE booking_id = ?').run(bookingId);
          const insertLock = turfDb.db.prepare(
            'INSERT INTO booking_slots (turf_id, slot_date, slot_hour, booking_id) VALUES (?, ?, ?, ?)'
          );
          for (const h of quote.hours) {
            insertLock.run(turf.id, newDate, h, bookingId);
          }

          turfDb.db
            .prepare(`
              UPDATE bookings SET booking_date = ?, hours_json = ?, slot_subtotal = ?, addons_total = ?, discount_amount = ?,
              gst_amount = ?, grand_total = ?, payable_now = ?, balance_at_venue = ?, platform_fee = ? WHERE id = ?
            `)
            .run(
              newDate,
              JSON.stringify(quote.hours),
              quote.slotSubtotal,
              quote.addOnsTotal,
              quote.discountAmount,
              quote.gstAmount,
              quote.grandTotal,
              quote.payableNow,
              quote.balanceAtVenue,
              updatedFee,
              bookingId
            );

          return mapBookingRow(turfDb.db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId));
        });

        broadcastEvent('slots:changed', { turfId: updated.turfId, date: updated.date });
        return sendJson(res, 200, { booking: updated });
      } catch (err) {
        return sendJson(res, err.status || 409, { error: err.message });
      }
    }

    const cancelMatch = pathname.match(/^\/api\/v1\/bookings\/([^/]+)\/cancel$/);
    if (cancelMatch && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Auth required.' });
      const bookingId = decodeURIComponent(cancelMatch[1]);

      try {
        const resPayload = turfDb.transaction(() => {
          const bRow = turfDb.db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
          if (!bRow) throw Object.assign(new Error('Booking not found.'), { status: 404 });
          if (user.role === 'owner') {
            const ownerTurf = turfDb.db.prepare('SELECT owner_id FROM turfs WHERE id = ?').get(bRow.turf_id);
            if (!ownerTurf || ownerTurf.owner_id !== user.id) {
              throw Object.assign(new Error('Unauthorized: owners can only cancel bookings on their own arenas.'), { status: 403 });
            }
          } else if (user.role !== 'admin' && bRow.user_id !== user.id && bRow.player_phone !== user.phone) {
            throw Object.assign(new Error('Unauthorized: you can only cancel your own bookings.'), { status: 403 });
          }

          const mapped = mapBookingRow(bRow);
          const policyRes = pricing.calculateCancellationRefund({
            booking: mapped,
            nowDate: opts.refDate || new Date(),
            cancelledByRole: user.role,
          });
          if (!policyRes.allowed) {
            throw Object.assign(new Error(policyRes.reason || 'Booking cannot be cancelled.'), { status: 400 });
          }

          const payOrder = bRow.payment_order_id
            ? turfDb.db.prepare('SELECT provider FROM payment_orders WHERE id = ?').get(bRow.payment_order_id)
            : null;
          const isRazorpayActive = Boolean(
            process.env.RAZORPAY_KEY_ID &&
            process.env.RAZORPAY_KEY_SECRET &&
            bRow.payment_txn_id &&
            (String(bRow.payment_txn_id).startsWith('pay_') || (payOrder && payOrder.provider === 'razorpay'))
          );

          const cancelledAt = new Date().toISOString();
          const needsGatewayRefund = isRazorpayActive && policyRes.refundAmount > 0;
          const initialRefundStatus = policyRes.refundAmount <= 0 ? 'none' : needsGatewayRefund ? 'pending' : 'refunded';
          const initialRefundId = policyRes.refundAmount > 0 && !needsGatewayRefund ? `ref_local_${Date.now()}` : '';
          const initialRefundedAt = initialRefundStatus === 'refunded' ? cancelledAt : '';

          turfDb.db
            .prepare(
              `UPDATE bookings SET
                status = 'cancelled',
                cancelled_at = ?,
                captured_amount = ?,
                refund_amount = ?,
                refund_id = ?,
                refund_status = ?,
                refund_policy = ?,
                refunded_at = ?
              WHERE id = ?`
            )
            .run(
              cancelledAt,
              policyRes.capturedAmount,
              policyRes.refundAmount,
              initialRefundId,
              initialRefundStatus,
              policyRes.policy,
              initialRefundedAt,
              bookingId
            );

          if (bRow.payment_order_id && policyRes.refundAmount > 0 && !needsGatewayRefund) {
            turfDb.db
              .prepare('UPDATE payment_orders SET refund_id = ?, refund_status = ?, refund_amount = ?, updated_at = ? WHERE id = ?')
              .run(initialRefundId, initialRefundStatus, policyRes.refundAmount, cancelledAt, bRow.payment_order_id);
          }

          turfDb.db.prepare('DELETE FROM booking_slots WHERE booking_id = ?').run(bookingId);
          turfDb.db.prepare("UPDATE open_matches SET status = 'cancelled' WHERE booking_id = ?").run(bookingId);

          // Notify any waitlisted players on freed slots
          const freedHours = JSON.parse(bRow.hours_json || '[]');
          const notifiedUsers = [];
          for (const h of freedHours) {
            const waiters = turfDb.db
              .prepare("SELECT * FROM slot_waitlist WHERE turf_id = ? AND slot_date = ? AND slot_hour = ? AND status = 'waiting'")
              .all(bRow.turf_id, bRow.booking_date, h);
            for (const w of waiters) {
              turfDb.db.prepare("UPDATE slot_waitlist SET status = 'notified' WHERE id = ?").run(w.id);
              insertNotification(
                w.user_id,
                'waitlist_open',
                'Waitlisted Slot Opened!',
                `${bRow.turf_name} on ${bRow.booking_date} at ${format.formatHourLabel(h)} just became available.`,
                `#/turf/${bRow.turf_id}`
              );
              notifiedUsers.push(w.user_id);
            }
          }

          return {
            booking: mapBookingRow(turfDb.db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId)),
            policyRes,
            needsGatewayRefund,
            paymentTxnId: bRow.payment_txn_id || '',
            paymentOrderId: bRow.payment_order_id || '',
            notifiedUsers,
          };
        });

        let finalBooking = resPayload.booking;
        if (resPayload.needsGatewayRefund) {
          const nowIso = new Date().toISOString();
          try {
            const rzpRefund = await issueRazorpayRefund({
              paymentId: resPayload.paymentTxnId,
              amountInr: resPayload.policyRes.refundAmount,
              bookingId,
              policy: resPayload.policyRes.policy,
            });
            const nextStatus = rzpRefund ? rzpRefund.status : 'refunded';
            const nextId = rzpRefund ? rzpRefund.id : `ref_local_${Date.now()}`;
            turfDb.db
              .prepare('UPDATE bookings SET refund_id = ?, refund_status = ?, refunded_at = ? WHERE id = ?')
              .run(nextId, nextStatus, nextStatus === 'refunded' ? nowIso : '', bookingId);
            if (resPayload.paymentOrderId) {
              turfDb.db
                .prepare('UPDATE payment_orders SET refund_id = ?, refund_status = ?, refund_amount = ?, updated_at = ? WHERE id = ?')
                .run(nextId, nextStatus, resPayload.policyRes.refundAmount, nowIso, resPayload.paymentOrderId);
            }
          } catch (rzpErr) {
            turfDb.db
              .prepare('UPDATE bookings SET refund_status = ?, refund_note = ? WHERE id = ?')
              .run('failed', String(rzpErr.message || 'Gateway refund error.').slice(0, 200), bookingId);
          }
          finalBooking = mapBookingRow(turfDb.db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId));
        }

        if (finalBooking.userId && finalBooking.refundAmount > 0) {
          insertNotification(
            finalBooking.userId,
            'booking_refund',
            finalBooking.refundStatus === 'failed' ? 'Refund Requires Review' : 'Booking Cancelled & Refund Recorded',
            finalBooking.refundStatus === 'failed'
              ? `Booking ${bookingId} was cancelled, but automatic gateway refund failed (${finalBooking.refundNote || 'support notified'}).`
              : `Booking ${bookingId} cancelled. ${format.formatINR(finalBooking.refundAmount)} refund (${finalBooking.refundStatus}) initiated.`,
            '#/bookings'
          );
        }

        recordAuditLog(user, 'booking_cancelled_refund', 'booking', bookingId, {
          refundAmount: finalBooking.refundAmount,
          refundStatus: finalBooking.refundStatus,
          refundPolicy: finalBooking.refundPolicy,
          refundId: finalBooking.refundId,
        });

        broadcastEvent('slots:changed', { turfId: finalBooking.turfId, date: finalBooking.date });
        if (resPayload.notifiedUsers.length || (finalBooking.userId && finalBooking.refundAmount > 0)) {
          broadcastEvent('notifications:changed', {});
        }
        return sendJson(res, 200, {
          booking: finalBooking,
          refund: resPayload.policyRes,
          notifiedCount: resPayload.notifiedUsers.length,
        });
      } catch (err) {
        return sendJson(res, err.status || 400, { error: err.message });
      }
    }

    // WAITLIST & NOTIFICATIONS (TRACK 2)
    if (pathname === '/api/v1/waitlist' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Sign in to join slot waitlist.' });
      const body = await readBody(req);
      const id = `wl-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      turfDb.db
        .prepare(
          `INSERT OR IGNORE INTO slot_waitlist (id, turf_id, slot_date, slot_hour, user_id, user_name, user_phone, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', ?)`
        )
        .run(id, body.turfId, body.date, Number(body.hour), user.id, user.name, user.phone, new Date().toISOString());
      return sendJson(res, 201, { waitlisted: true });
    }

    if (pathname === '/api/v1/notifications' && method === 'GET') {
      if (!user) return sendJson(res, 200, { notifications: [] });
      const rows = turfDb.db
        .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
        .all(user.id)
        .map((r) => ({
          id: r.id,
          kind: r.kind,
          title: r.title,
          message: r.message,
          linkHash: r.link_hash,
          isRead: Boolean(r.is_read),
          createdAt: r.created_at,
        }));
      return sendJson(res, 200, { notifications: rows });
    }

    if (pathname === '/api/v1/notifications/read' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Auth required.' });
      turfDb.db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(user.id);
      return sendJson(res, 200, { ok: true });
    }

    // OPEN MATCHMAKING LOBBY (TRACK 2)
    if (pathname === '/api/v1/matches' && method === 'GET') {
      const today = format.getTodayIso(opts.refDate);
      const rows = turfDb.db
        .prepare("SELECT * FROM open_matches WHERE status != 'cancelled' AND match_date >= ? ORDER BY match_date ASC, created_at DESC")
        .all(today);
      const rawTurfRows = turfDb.db.prepare('SELECT * FROM turfs').all();
      const publicTurfById = new Map(rawTurfRows.filter(isTurfRowPublic).map((t) => [t.id, mapTurfRow(t)]));
      const matches = rows
        .filter((r) => publicTurfById.has(r.turf_id))
        .map((r) => {
          const participants = turfDb.db
            .prepare('SELECT id, user_id, player_name, spots_claimed, checkin_pin FROM match_participants WHERE match_id = ?')
            .all(r.id);
          const myPart = user ? participants.find((p) => p.user_id === user.id) : null;
          return {
            id: r.id,
            bookingId: r.booking_id,
            turfId: r.turf_id,
            turf: publicTurfById.get(r.turf_id) || null,
            captainId: r.captain_id,
            captainName: r.captain_name,
            sport: r.sport,
            date: r.match_date,
            hours: JSON.parse(r.hours_json || '[]'),
            skillLevel: r.skill_level,
            totalSpots: r.total_spots,
            spotsFilled: r.spots_filled,
            pricePerSpot: r.price_per_spot,
            notes: r.notes,
            status: r.status,
            joinedByMe: Boolean(myPart),
            myCheckInPin: myPart ? myPart.checkin_pin : undefined,
            participants: participants.map((p) => ({ name: p.player_name, spots: p.spots_claimed })),
          };
        });
      return sendJson(res, 200, { matches });
    }

    if (pathname === '/api/v1/matches' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const body = await readBody(req);
      const bRow = turfDb.db.prepare('SELECT * FROM bookings WHERE id = ?').get(body.bookingId);
      if (!bRow || bRow.status !== 'confirmed') return sendJson(res, 404, { error: 'Active booking not found.' });
      const turfRow = turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(bRow.turf_id);
      const isOwnerOfTurf = user.role === 'owner' && turfRow && turfRow.owner_id === user.id;
      if (user.role !== 'admin' && !isOwnerOfTurf && bRow.user_id !== user.id) {
        return sendJson(res, 403, { error: 'Unauthorized.' });
      }

      const existing = turfDb.db.prepare('SELECT id FROM open_matches WHERE booking_id = ?').get(bRow.id);
      if (existing) return sendJson(res, 409, { error: 'Match lobby already active for this booking.' });
      const totalSpots = Math.max(2, Number(body.totalSpots) || (turfRow ? turfRow.default_players : 10));
      const spotsFilled = Math.max(1, Math.min(totalSpots - 1, Number(body.spotsFilled) || Math.floor(totalSpots / 2)));
      const pricePerSpot = Math.max(50, Math.ceil(bRow.grand_total / totalSpots));
      const matchId = `MATCH-${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`;

      turfDb.db
        .prepare(`
          INSERT INTO open_matches (
            id, booking_id, turf_id, captain_id, captain_name, sport, match_date, hours_json,
            skill_level, total_spots, spots_filled, price_per_spot, notes, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
        `)
        .run(
          matchId,
          bRow.id,
          bRow.turf_id,
          user.id,
          bRow.player_name,
          bRow.sport,
          bRow.booking_date,
          bRow.hours_json,
          body.skillLevel || 'Intermediate',
          totalSpots,
          spotsFilled,
          pricePerSpot,
          String(body.notes || '').trim() || `Open spots for ${bRow.turf_name}`,
          new Date().toISOString()
        );
      broadcastEvent('matches:changed', {});
      return sendJson(res, 201, { matchId });
    }

    const joinMatchRoute = pathname.match(/^\/api\/v1\/matches\/([^/]+)\/join$/);
    if (joinMatchRoute && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Sign in required to join an open match.' });
      const matchId = decodeURIComponent(joinMatchRoute[1]);
      const body = await readBody(req);
      const spotsClaimed = Math.max(1, Math.min(4, Math.round(Number(body.spots) || 1)));

      try {
        const joined = turfDb.transaction(() => {
          const m = turfDb.db.prepare('SELECT * FROM open_matches WHERE id = ?').get(matchId);
          if (!m || m.status === 'cancelled') throw Object.assign(new Error('Match not found.'), { status: 404 });
          if (m.captain_id === user.id) throw Object.assign(new Error('You are already the match captain.'), { status: 400 });
          if (m.spots_filled + spotsClaimed > m.total_spots) {
            throw Object.assign(new Error('Not enough open spots left in this match.'), { status: 409 });
          }

          const already = turfDb.db
            .prepare('SELECT id FROM match_participants WHERE match_id = ? AND user_id = ?')
            .get(matchId, user.id);
          if (already) throw Object.assign(new Error('You already joined this match.'), { status: 409 });

          const pin = format.generateCheckInPin();
          const amountPaid = spotsClaimed * m.price_per_spot;
          turfDb.db
            .prepare(
              'INSERT INTO match_participants (id, match_id, user_id, player_name, player_phone, spots_claimed, amount_paid, checkin_pin, joined_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )
            .run(`mp-${Date.now()}`, matchId, user.id, user.name, user.phone, spotsClaimed, amountPaid, pin, new Date().toISOString());

          const nextFilled = m.spots_filled + spotsClaimed;
          const nextStatus = nextFilled >= m.total_spots ? 'full' : 'open';
          turfDb.db.prepare('UPDATE open_matches SET spots_filled = ?, status = ? WHERE id = ?').run(nextFilled, nextStatus, matchId);

          insertNotification(
            m.captain_id,
            'match_join',
            'Player Joined Your Match!',
            `${user.name} claimed ${spotsClaimed} spot(s) in your ${m.sport} game on ${m.match_date}.`,
            '#/bookings'
          );

          return { matchId, spotsFilled: nextFilled, status: nextStatus, checkInPin: pin, amountPaid };
        });

        broadcastEvent('matches:changed', {});
        broadcastEvent('notifications:changed', {});
        return sendJson(res, 200, joined);
      } catch (err) {
        return sendJson(res, err.status || 400, { error: err.message });
      }
    }

    // TURF OWNER BUSINESS CONSOLE ENDPOINTS (Strict own-business isolation)
    if (pathname.startsWith('/api/v1/owner/')) {
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      if (user.role !== 'owner') return sendJson(res, 403, { error: 'Turf Owner authorization required.' });

      if (pathname === '/api/v1/owner/bootstrap' && method === 'GET') {
        return sendJson(res, 200, loadSnapshotData(user, { ownerOnly: true }));
      }

      if (user.verificationStatus !== 'verified') {
        return sendJson(res, 403, {
          error:
            user.verificationStatus === 'rejected'
              ? `Verification rejected${user.verificationNote ? ': ' + user.verificationNote : '.'}`
              : 'Your Turf Owner business application is pending Website Admin verification.',
        });
      }

      if (pathname === '/api/v1/owner/uploads' && method === 'POST') {
        if (!checkRateLimit(req, 'owner_upload', 20)) {
          return sendJson(res, 429, { error: 'Too many uploads. Please wait a minute.' }, { 'Retry-After': '60' });
        }
        const body = await readBody(req, 4 * 1024 * 1024);
        const dataUrl = String(body.dataUrl || '');
        const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
        if (!match) return sendJson(res, 400, { error: 'Valid PNG, JPEG, or WebP base64 image required.' });
        const rawMime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
        const ext = rawMime === 'image/png' ? 'png' : rawMime === 'image/webp' ? 'webp' : 'jpg';
        const buf = Buffer.from(match[2], 'base64');
        if (buf.length > 2 * 1024 * 1024) {
          return sendJson(res, 400, { error: 'Uploaded image must be under 2 MB.' });
        }
        const mediaId = `arena-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
        try {
          const cloudMedia = await uploadMediaObject({
            mediaId,
            mimeType: rawMime,
            buffer: buf,
            fetchFn: opts.fetchImpl,
          });
          if (cloudMedia) {
            return sendJson(res, 201, { url: cloudMedia.url, storage: cloudMedia.storage });
          }
        } catch (upErr) {
          return sendJson(res, 502, { error: upErr.message || 'Cloud media storage upload failed.' });
        }

        turfDb.db
          .prepare('INSERT INTO uploaded_media (id, mime_type, data, created_at) VALUES (?, ?, ?, ?)')
          .run(mediaId, rawMime, buf, new Date().toISOString());
        return sendJson(res, 201, { url: `/api/v1/media/${mediaId}`, storage: 'sqlite' });
      }

      if (pathname === '/api/v1/owner/slots/bulk-block' && method === 'POST') {
        const body = await readBody(req);
        const turfId = String(body.turfId || '');
        const turfRow = turfDb.db.prepare('SELECT id, owner_id FROM turfs WHERE id = ?').get(turfId);
        if (!turfRow) return sendJson(res, 404, { error: 'Arena not found.' });
        if (turfRow.owner_id !== user.id) return sendJson(res, 403, { error: 'You can only manage slots for your own arenas.' });

        const dates = [...new Set((body.dates || []).map((d) => String(d).trim()).filter(Boolean))];
        const hours = [...new Set((body.hours || []).map(Number).filter((h) => !Number.isNaN(h)))];
        if (!dates.length || !hours.length) return sendJson(res, 400, { error: 'Dates and hours are required.' });
        const modeAction = body.action === 'unblock' ? 'unblock' : 'block';
        const reason = String(body.reason || '').trim() || 'Tournament / Bulk Maintenance';

        let updatedCount = 0;
        let skippedCount = 0;
        turfDb.transaction(() => {
          for (const d of dates) {
            for (const h of hours) {
              if (modeAction === 'unblock') {
                const info = turfDb.db
                  .prepare('DELETE FROM blocked_slots WHERE turf_id = ? AND slot_date = ? AND slot_hour = ?')
                  .run(turfId, d, h);
                if (info.changes > 0) updatedCount += 1;
              } else {
                const locked = turfDb.db
                  .prepare('SELECT 1 FROM booking_slots WHERE turf_id = ? AND slot_date = ? AND slot_hour = ?')
                  .get(turfId, d, h);
                if (locked) {
                  skippedCount += 1;
                  continue;
                }
                turfDb.db
                  .prepare('INSERT OR REPLACE INTO blocked_slots (turf_id, slot_date, slot_hour, id, reason) VALUES (?, ?, ?, ?, ?)')
                  .run(turfId, d, h, `blk-${Date.now()}-${Math.floor(Math.random() * 1000)}`, reason);
                updatedCount += 1;
              }
            }
          }
        });
        broadcastEvent('slots:changed', { turfId });
        return sendJson(res, 200, { ok: true, action: modeAction, updatedCount, skippedCount });
      }

      if (pathname === '/api/v1/owner/slots/block' && method === 'POST') {
        const body = await readBody(req);
        const turfId = body.turfId;
        const turfRow = turfDb.db.prepare('SELECT id, owner_id FROM turfs WHERE id = ?').get(turfId);
        if (!turfRow) return sendJson(res, 404, { error: 'Arena not found.' });
        if (turfRow.owner_id !== user.id) return sendJson(res, 403, { error: 'You can only manage slots for your own arenas.' });

        const dateStr = body.date;
        const hour = Number(body.hour);
        const existing = turfDb.db
          .prepare('SELECT id FROM blocked_slots WHERE turf_id = ? AND slot_date = ? AND slot_hour = ?')
          .get(turfId, dateStr, hour);
        if (existing) {
          turfDb.db
            .prepare('DELETE FROM blocked_slots WHERE turf_id = ? AND slot_date = ? AND slot_hour = ?')
            .run(turfId, dateStr, hour);
          broadcastEvent('slots:changed', { turfId, date: dateStr });
          return sendJson(res, 200, { blocked: false });
        }

        const locked = turfDb.db
          .prepare('SELECT booking_id FROM booking_slots WHERE turf_id = ? AND slot_date = ? AND slot_hour = ?')
          .get(turfId, dateStr, hour);
        if (locked) {
          return sendJson(res, 409, { error: 'Cannot block a slot that already has an active customer booking.' });
        }

        turfDb.db
          .prepare('INSERT INTO blocked_slots (turf_id, slot_date, slot_hour, id, reason) VALUES (?, ?, ?, ?, ?)')
          .run(turfId, dateStr, hour, `blk-${Date.now()}`, String(body.reason || '').trim() || 'Maintenance / Reserved');
        broadcastEvent('slots:changed', { turfId, date: dateStr });
        return sendJson(res, 200, { blocked: true });
      }

      if (pathname === '/api/v1/owner/turfs' && method === 'POST') {
        const body = await readBody(req);
        const name = String(body.name || '').trim();
        if (!name) return sendJson(res, 400, { error: 'Turf name is required.' });
        const baseRate = Math.max(400, Number(body.baseRate) || 1200);
        const primeRate = Math.max(baseRate, Number(body.primeRate) || baseRate + 400);
        const validSports = new Set(seedMod.SPORTS_CATALOG.map((s) => s.name));
        const sportName = validSports.has(body.sport) ? body.sport : 'Football';
        const sportImageMap = {
          Football: 'assets/images/turf-apex-7v7.jpg',
          Cricket: 'assets/images/turf-strikezone-cricket.jpg',
          Badminton: 'assets/images/turf-aether-badminton.jpg',
          Tennis: 'assets/images/turf-grandslam-tennis.jpg',
          Basketball: 'assets/images/turf-hoops-3x3.jpg',
          Volleyball: 'assets/images/turf-volleyball.jpg',
          Kabaddi: 'assets/images/turf-kabaddi.jpg',
        };
        const galleryInput = Array.isArray(body.gallery)
          ? body.gallery.map((u) => String(u || '').trim()).filter(Boolean)
          : [];
        const cleanAddress = String(body.address || '').trim();
        const cleanMapUrl = String(body.mapUrl || '').trim();
        const priceOverridesObj =
          body.priceOverrides && typeof body.priceOverrides === 'object' ? body.priceOverrides : null;

        if (body.id) {
          const existingTurf = turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(body.id);
          if (!existingTurf) return sendJson(res, 404, { error: 'Arena not found.' });
          if (existingTurf.owner_id !== user.id) {
            return sendJson(res, 403, { error: 'You can only edit your own arenas.' });
          }
          const nextImage = String(body.image || existingTurf.image).trim();
          const nextGallery = galleryInput.length
            ? galleryInput
            : JSON.parse(existingTurf.gallery_json || '[]').length
              ? JSON.parse(existingTurf.gallery_json || '[]')
              : [nextImage];
          const nextOverrides = priceOverridesObj
            ? JSON.stringify(priceOverridesObj)
            : existingTurf.price_overrides_json || '{}';
          turfDb.db
            .prepare(`
              UPDATE turfs SET
                name = ?, sport = ?, category = ?, neighborhood = ?, city = ?, base_rate = ?, prime_rate = ?,
                status = ?, image = ?, gallery_json = ?, address = ?, map_url = ?, price_overrides_json = ?
              WHERE id = ?
            `)
            .run(
              name,
              sportName,
              body.category || null,
              body.neighborhood,
              body.city,
              baseRate,
              primeRate,
              body.status || 'active',
              nextImage,
              JSON.stringify(nextGallery),
              cleanAddress || existingTurf.address || '',
              cleanMapUrl || existingTurf.map_url || '',
              nextOverrides,
              body.id
            );
          const updated = mapTurfRow(turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(body.id));
          broadcastEvent('slots:changed', { turfId: body.id });
          return sendJson(res, 200, { turf: updated });
        }

        const primaryImage = String(body.image || '').trim() || sportImageMap[sportName] || 'assets/images/turf-titan-dome.jpg';
        const finalGallery = galleryInput.length ? galleryInput : [primaryImage];
        const hood = body.neighborhood || 'Central Zone';
        const city = body.city || user.businessCity || 'Bengaluru';
        const resolvedMapUrl =
          cleanMapUrl || `https://maps.google.com/?q=${encodeURIComponent(`${name}, ${hood}, ${city}`)}`;
        const meta = seedMod.SPORTS_CATALOG.find((s) => s.name === sportName) || { defaultPlayers: 10 };
        const id = `turf-${Date.now()}`;
        turfDb.db
          .prepare(`
            INSERT INTO turfs (
              id, owner_id, name, sport, category, neighborhood, city, surface, certification, dimensions, capacity,
              default_players, lighting_lux, shock_absorption, parking_bays, base_rate, prime_rate, rating,
              review_count, status, moderation_status, featured, vip_eligible, image, gallery_json, address, map_url,
              price_overrides_json, is_archived, amenities_json, rules_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 5.0, 1, 'active', 'approved', 0, 1, ?, ?, ?, ?, ?, 0, ?, ?)
          `)
          .run(
            id,
            user.id,
            name,
            sportName,
            body.category || null,
            hood,
            city,
            'Pro Tournament Surface',
            'Club Pro Certified',
            '38m × 22m',
            `${meta.defaultPlayers} Players`,
            meta.defaultPlayers,
            '450 Lux LED',
            '58% Pro Cushion',
            '25 Club Bays',
            baseRate,
            primeRate,
            primaryImage,
            JSON.stringify(finalGallery),
            cleanAddress || `${hood}, ${city}`,
            resolvedMapUrl,
            JSON.stringify(priceOverridesObj || {}),
            JSON.stringify(['Floodlights', 'Drinking Water', 'Free Parking', 'Changing Rooms']),
            JSON.stringify(['Non-marking / turf-sole footwear only.'])
          );
        const created = mapTurfRow(turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(id));
        broadcastEvent('slots:changed', { turfId: id });
        return sendJson(res, 201, { turf: created });
      }

      const deleteTurfMatch = pathname.match(/^\/api\/v1\/owner\/turfs\/([^/]+)$/);
      if (deleteTurfMatch && method === 'DELETE') {
        const turfId = decodeURIComponent(deleteTurfMatch[1]);
        const existingTurf = turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(turfId);
        if (!existingTurf) return sendJson(res, 404, { error: 'Arena not found.' });
        if (existingTurf.owner_id !== user.id) {
          return sendJson(res, 403, { error: 'You can only archive your own arenas.' });
        }
        const today = format.getTodayIso(opts.refDate);
        const activeFuture = turfDb.db
          .prepare("SELECT COUNT(*) AS cnt FROM bookings WHERE turf_id = ? AND booking_date >= ? AND status = 'confirmed'")
          .get(turfId, today).cnt;
        if (activeFuture > 0) {
          return sendJson(res, 409, {
            error: `Cannot archive while ${activeFuture} upcoming confirmed booking(s) exist on this arena.`,
          });
        }
        turfDb.db.prepare("UPDATE turfs SET is_archived = 1, status = 'maintenance' WHERE id = ?").run(turfId);
        broadcastEvent('slots:changed', { turfId });
        return sendJson(res, 200, { archived: true, turfId });
      }

      if (pathname === '/api/v1/owner/checkin' && method === 'POST') {
        const body = await readBody(req);
        const bookingId = String(body.bookingId || '').trim();
        const pinInput = String(body.pin || '').trim();
        const gatePaymentMethod = String(body.gatePaymentMethod || 'Cash').trim();
        const row = turfDb.db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
        if (!row) return sendJson(res, 404, { error: 'Booking not found.' });
        const ownerTurf = turfDb.db.prepare('SELECT owner_id FROM turfs WHERE id = ?').get(row.turf_id);
        if (!ownerTurf || ownerTurf.owner_id !== user.id) {
          return sendJson(res, 403, { error: 'You can only check in bookings for your own arenas.' });
        }
        if (row.status !== 'confirmed') return sendJson(res, 400, { error: 'Only confirmed bookings can be checked in.' });
        if (pinInput && pinInput !== row.checkin_pin) return sendJson(res, 400, { error: 'Incorrect Check-In PIN.' });
        const collectedMethod = row.balance_at_venue > 0 ? gatePaymentMethod : (row.gate_payment_method || 'Paid Online');
        turfDb.db
          .prepare(
            "UPDATE bookings SET checked_in = 1, status = 'completed', payable_now = grand_total, balance_at_venue = 0, gate_payment_method = ? WHERE id = ?"
          )
          .run(collectedMethod, bookingId);
        const updated = mapBookingRow(turfDb.db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId));
        return sendJson(res, 200, { booking: updated });
      }

      const replyMatch = pathname.match(/^\/api\/v1\/owner\/reviews\/([^/]+)\/reply$/);
      if (replyMatch && method === 'POST') {
        const revId = decodeURIComponent(replyMatch[1]);
        const revRow = turfDb.db.prepare('SELECT * FROM reviews WHERE id = ?').get(revId);
        if (!revRow) return sendJson(res, 404, { error: 'Review not found.' });
        const ownerTurf = turfDb.db.prepare('SELECT owner_id FROM turfs WHERE id = ?').get(revRow.turf_id);
        if (!ownerTurf || ownerTurf.owner_id !== user.id) {
          return sendJson(res, 403, { error: 'You can only reply to reviews on your own arenas.' });
        }
        const body = await readBody(req);
        const replyText = String(body.reply || '').trim();
        if (!replyText) return sendJson(res, 400, { error: 'Reply message is required.' });
        const repliedAt = format.getTodayIso(opts.refDate);
        turfDb.db
          .prepare('UPDATE reviews SET owner_reply = ?, owner_reply_at = ? WHERE id = ?')
          .run(replyText, repliedAt, revId);
        const updatedRev = mapReviewRow(turfDb.db.prepare('SELECT * FROM reviews WHERE id = ?').get(revId));
        return sendJson(res, 200, { review: updatedRev });
      }

      if (pathname === '/api/v1/owner/categories' && method === 'POST') {
        const body = await readBody(req);
        const { kind, payload } = body;
        const name = String((payload && payload.name) || '').trim();
        if (!name) return sendJson(res, 400, { error: 'Category name is required.' });
        const catRow = turfDb.db.prepare('SELECT data_json FROM categories_store WHERE id = ?').get('default');
        const categories = catRow ? JSON.parse(catRow.data_json) : seedMod.createDefaultCategories();
        const keyMap = { sport: 'sportCategories', addon: 'addonCategories', tag: 'bookingTags' };
        const bucket = keyMap[kind];
        if (!bucket) return sendJson(res, 400, { error: 'Invalid category kind.' });

        const list = categories[bucket];
        if (list.some((c) => c.name.toLowerCase() === name.toLowerCase() && c.id !== payload.id)) {
          return sendJson(res, 409, { error: `Category "${name}" already exists.` });
        }

        let saved;
        if (payload.id) {
          saved = list.find((c) => c.id === payload.id);
          if (!saved) return sendJson(res, 404, { error: 'Category not found.' });
          const prev = saved.name;
          saved.name = name;
          saved.color = payload.color || saved.color;
          saved.description = String(payload.description ?? saved.description).trim();
          if (kind === 'sport' && Array.isArray(payload.sports)) saved.sports = [...payload.sports];
          if (kind === 'sport' && prev !== name) {
            turfDb.db.prepare('UPDATE turfs SET category = ? WHERE category = ? AND owner_id = ?').run(name, prev, user.id);
          }
        } else {
          saved = {
            id: `${kind}cat-${Date.now()}`,
            name,
            color: payload.color || '#10b981',
            description: String(payload.description || '').trim() || `${name} operations group`,
            ...(kind === 'sport' ? { sports: Array.isArray(payload.sports) ? [...payload.sports] : [] } : {}),
          };
          list.push(saved);
        }

        turfDb.db.prepare('UPDATE categories_store SET data_json = ? WHERE id = ?').run(JSON.stringify(categories), 'default');
        return sendJson(res, 200, { category: saved, categories });
      }

      if (pathname === '/api/v1/owner/categories' && method === 'DELETE') {
        const body = await readBody(req);
        const { kind, id } = body;
        const catRow = turfDb.db.prepare('SELECT data_json FROM categories_store WHERE id = ?').get('default');
        const categories = catRow ? JSON.parse(catRow.data_json) : seedMod.createDefaultCategories();
        const keyMap = { sport: 'sportCategories', addon: 'addonCategories', tag: 'bookingTags' };
        const bucket = keyMap[kind];
        if (!bucket) return sendJson(res, 400, { error: 'Invalid category kind.' });
        const target = categories[bucket].find((c) => c.id === id);
        if (!target) return sendJson(res, 404, { error: 'Category not found.' });

        if (kind === 'sport') {
          const turfs = turfDb.db.prepare('SELECT * FROM turfs').all().map(mapTurfRow);
          if (turfs.some((t) => (t.category || seedMod.getCategoryForSport(t.sport, categories)) === target.name)) {
            return sendJson(res, 409, { error: `Cannot delete "${target.name}" while arenas are assigned to it.` });
          }
        }
        if (kind === 'addon') {
          const used = turfDb.db.prepare('SELECT 1 FROM addons WHERE category_id = ?').get(id);
          if (used) return sendJson(res, 409, { error: `Cannot delete "${target.name}" while gear items use it.` });
        }

        categories[bucket] = categories[bucket].filter((c) => c.id !== id);
        turfDb.db.prepare('UPDATE categories_store SET data_json = ? WHERE id = ?').run(JSON.stringify(categories), 'default');
        return sendJson(res, 200, { ok: true, categories });
      }

      if (pathname === '/api/v1/owner/addons' && method === 'POST') {
        const body = await readBody(req);
        const name = String(body.name || '').trim();
        const price = Math.max(50, Math.round(Number(body.price) || 0));
        if (!name) return sendJson(res, 400, { error: 'Item name required.' });
        const id = body.id || `addon-${Date.now()}`;
        const sports = JSON.stringify(Array.isArray(body.sports) && body.sports.length ? body.sports : ['all']);
        turfDb.db
          .prepare('INSERT OR REPLACE INTO addons (id, category_id, name, price, sports_json) VALUES (?, ?, ?, ?, ?)')
          .run(id, body.categoryId || 'acat-equipment', name, price, sports);
        return sendJson(res, 200, { addon: { id, categoryId: body.categoryId || 'acat-equipment', name, price, sports: JSON.parse(sports) } });
      }

      const tagMatch = pathname.match(/^\/api\/v1\/owner\/bookings\/([^/]+)\/tag$/);
      if (tagMatch && method === 'PATCH') {
        const bookingId = decodeURIComponent(tagMatch[1]);
        const bRow = turfDb.db.prepare('SELECT turf_id FROM bookings WHERE id = ?').get(bookingId);
        if (!bRow) return sendJson(res, 404, { error: 'Booking not found.' });
        const ownerTurf = turfDb.db.prepare('SELECT owner_id FROM turfs WHERE id = ?').get(bRow.turf_id);
        if (!ownerTurf || ownerTurf.owner_id !== user.id) {
          return sendJson(res, 403, { error: 'You can only tag bookings for your own arenas.' });
        }
        const body = await readBody(req);
        turfDb.db.prepare('UPDATE bookings SET custom_tag = ? WHERE id = ?').run(String(body.tagName || '').trim(), bookingId);
        return sendJson(res, 200, { ok: true });
      }
    }

    // SUPPORT & ISSUE RESOLUTION TICKETS (Customer -> Owner / Website Admin)
    if (pathname === '/api/v1/tickets' && method === 'GET') {
      if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
      const db = turfDb.db;
      let rows = [];
      if (user.role === 'admin') {
        rows = db.prepare('SELECT * FROM support_tickets ORDER BY created_at DESC').all();
      } else if (user.role === 'owner') {
        const ownedIds = new Set(db.prepare('SELECT id FROM turfs WHERE owner_id = ?').all(user.id).map((r) => r.id));
        rows = db
          .prepare('SELECT * FROM support_tickets ORDER BY created_at DESC')
          .all()
          .filter((r) => r.user_id === user.id || ownedIds.has(r.turf_id));
      } else {
        rows = db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC').all(user.id);
      }
      return sendJson(res, 200, {
        tickets: rows.map((r) => ({
          id: r.id,
          userId: r.user_id,
          bookingId: r.booking_id,
          turfId: r.turf_id,
          subject: r.subject,
          message: r.message,
          status: r.status,
          adminNote: r.admin_note,
          createdAt: r.created_at,
          resolvedAt: r.resolved_at,
        })),
      });
    }

    if (pathname === '/api/v1/tickets' && method === 'POST') {
      if (!user) return sendJson(res, 401, { error: 'Sign in required to submit a support ticket.' });
      if (!checkRateLimit(req, 'tickets_create', 15)) {
        return sendJson(res, 429, { error: 'Too many support requests. Please wait a minute.' }, { 'Retry-After': '60' });
      }
      const body = await readBody(req);
      const subject = String(body.subject || '').trim();
      const message = String(body.message || '').trim();
      if (subject.length < 3 || message.length < 5) {
        return sendJson(res, 400, { error: 'Please include a clear subject and description.' });
      }
      const id = `TKT-${Date.now().toString().slice(-6)}`;
      const createdAt = new Date().toISOString();
      const bookingId = String(body.bookingId || '').trim();
      const turfId = String(body.turfId || '').trim();
      turfDb.db
        .prepare(
          "INSERT INTO support_tickets (id, user_id, booking_id, turf_id, subject, message, status, admin_note, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, 'open', '', ?, '')"
        )
        .run(id, user.id, bookingId, turfId, subject, message, createdAt);

      const admins = turfDb.db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
      for (const a of admins) {
        insertNotification(a.id, 'support_ticket', `New Ticket ${id}`, `${user.name}: ${subject}`, '#/admin');
      }
      broadcastEvent('notifications:changed', {});
      return sendJson(res, 201, {
        ticket: { id, userId: user.id, bookingId, turfId, subject, message, status: 'open', adminNote: '', createdAt },
      });
    }

    // WEBSITE ADMIN PLATFORM GOVERNANCE ENDPOINTS
    if (pathname.startsWith('/api/v1/admin/')) {
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      if (user.role !== 'admin') return sendJson(res, 403, { error: 'Website Admin authorization required.' });

      if (pathname === '/api/v1/admin/overview' && method === 'GET') {
        const db = turfDb.db;
        const today = format.getTodayIso(opts.refDate);
        const userRows = db.prepare('SELECT * FROM users ORDER BY id ASC').all();
        const usersList = userRows.map((r) => mapUserRow(r, false));
        const userById = new Map(usersList.map((u) => [u.id, u]));
        const rawTurfs = db.prepare('SELECT * FROM turfs').all();
        const turfsList = rawTurfs.map(mapTurfRow);
        const bookingRows = db.prepare('SELECT * FROM bookings').all().map(mapBookingRow);
        const activeBookings = bookingRows.filter((b) => b.status !== 'cancelled');

        const owners = usersList
          .filter((u) => u.role === 'owner')
          .map((owner) => {
            const ownerTurfs = turfsList.filter((t) => t.ownerId === owner.id);
            const ownerTurfIds = new Set(ownerTurfs.map((t) => t.id));
            const ownerBookings = activeBookings.filter((b) => ownerTurfIds.has(b.turfId));
            return {
              ...owner,
              turfCount: ownerTurfs.length,
              bookingCount: ownerBookings.length,
              totalRevenue: ownerBookings.reduce((s, b) => s + Number(b.grandTotal || 0), 0),
            };
          })
          .sort((a, b) => {
            const rank = { pending: 0, rejected: 1, verified: 2 };
            return (rank[a.verificationStatus] ?? 9) - (rank[b.verificationStatus] ?? 9);
          });

        const enrichedUsers = usersList.map((u) => ({
          ...u,
          bookingCount: bookingRows.filter((b) => b.userId === u.id).length,
          turfCount: turfsList.filter((t) => t.ownerId === u.id).length,
        }));

        const enrichedTurfs = rawTurfs.map((raw) => {
          const t = mapTurfRow(raw);
          const owner = userById.get(t.ownerId);
          const tBookings = activeBookings.filter((b) => b.turfId === t.id);
          return {
            ...t,
            ownerName: owner ? owner.name : 'Unassigned',
            ownerBusinessName: owner ? owner.businessName : '',
            ownerVerified: owner ? owner.verificationStatus === 'verified' : false,
            ownerAccountStatus: owner ? owner.accountStatus : 'active',
            bookingCount: tBookings.length,
            revenue: tBookings.reduce((s, b) => s + Number(b.grandTotal || 0), 0),
          };
        });

        const chartDates = [-4, -3, -2, -1, 0, 1, 2].map((offset) => format.addDaysIso(today, offset));
        const dailySeries = chartDates.map((iso) => ({
          iso,
          label: iso === today ? 'Today' : format.formatDateHuman(iso, opts.refDate).split(',')[0],
          revenue: activeBookings.filter((b) => b.date === iso).reduce((s, b) => s + Number(b.grandTotal || 0), 0),
          isToday: iso === today,
        }));

        const mixMap = {};
        activeBookings.forEach((b) => {
          mixMap[b.sport] = mixMap[b.sport] || { category: b.sport, revenue: 0, bookings: 0 };
          mixMap[b.sport].revenue += Number(b.grandTotal || 0);
          mixMap[b.sport].bookings += 1;
        });
        const sportMixSeries = Object.values(mixMap).sort((a, b) => b.revenue - a.revenue);

        const commissionPct = getPlatformCommissionPct();
        const promoCodes = Object.values(getPromoCatalog());
        const payouts = owners.map((o) => {
          const commissionAmount = Math.round((o.totalRevenue * commissionPct) / 100);
          return {
            ownerId: o.id,
            ownerName: o.name,
            businessName: o.businessName || o.name,
            bookingCount: o.bookingCount,
            grossRevenue: o.totalRevenue,
            commissionPct,
            platformCommission: commissionAmount,
            netPayout: Math.max(0, o.totalRevenue - commissionAmount),
          };
        });
        const refunds = bookingRows
          .filter((b) => b.status === 'cancelled' && (b.refundAmount > 0 || (b.refundStatus && b.refundStatus !== 'none')))
          .sort((a, b) => String(b.cancelledAt || b.createdAt).localeCompare(String(a.cancelledAt || a.createdAt)))
          .slice(0, 30);
        const auditLogs = db
          .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 40')
          .all()
          .map((r) => ({
            id: r.id,
            actorId: r.actor_id,
            actorEmail: r.actor_email,
            action: r.action,
            targetType: r.target_type,
            targetId: r.target_id,
            details: JSON.parse(r.details_json || '{}'),
            createdAt: r.created_at,
          }));
        const tickets = db
          .prepare('SELECT * FROM support_tickets ORDER BY created_at DESC LIMIT 50')
          .all()
          .map((r) => {
            const reporter = userById.get(r.user_id);
            return {
              id: r.id,
              userId: r.user_id,
              userName: reporter ? reporter.name : 'Customer',
              userEmail: reporter ? reporter.email : '',
              bookingId: r.booking_id,
              turfId: r.turf_id,
              subject: r.subject,
              message: r.message,
              status: r.status,
              adminNote: r.admin_note,
              createdAt: r.created_at,
              resolvedAt: r.resolved_at,
            };
          });

        return sendJson(res, 200, {
          kpis: {
            platformGmv: activeBookings.reduce((s, b) => s + Number(b.grandTotal || 0), 0),
            todayGmv: activeBookings.filter((b) => b.date === today).reduce((s, b) => s + Number(b.grandTotal || 0), 0),
            totalCustomers: usersList.filter((u) => u.role === 'customer' || u.role === 'player').length,
            verifiedOwnersCount: owners.filter((o) => o.verificationStatus === 'verified').length,
            pendingOwnersCount: owners.filter((o) => o.verificationStatus === 'pending').length,
            suspendedUsersCount: usersList.filter((u) => u.accountStatus === 'suspended').length,
            publicArenasCount: rawTurfs.filter(isTurfRowPublic).length,
            totalArenasCount: rawTurfs.length,
            suspendedArenasCount: rawTurfs.filter((t) => t.moderation_status === 'suspended').length,
            openTicketsCount: tickets.filter((t) => t.status !== 'resolved').length,
            platformCommissionRevenue: payouts.reduce((s, p) => s + p.platformCommission, 0),
            totalRefunded: refunds.reduce((s, b) => s + Number(b.refundAmount || 0), 0),
          },
          settings: { commissionPct },
          dailySeries,
          sportMixSeries,
          owners,
          users: enrichedUsers,
          turfs: enrichedTurfs,
          promoCodes,
          payouts,
          refunds,
          auditLogs,
          tickets,
        });
      }

      const verifyMatch = pathname.match(/^\/api\/v1\/admin\/owners\/([^/]+)\/verify$/);
      if (verifyMatch && method === 'POST') {
        const ownerId = decodeURIComponent(verifyMatch[1]);
        const target = turfDb.db.prepare("SELECT * FROM users WHERE id = ? AND role = 'owner'").get(ownerId);
        if (!target) return sendJson(res, 404, { error: 'Turf Owner account not found.' });
        const body = await readBody(req);
        const cleanStatus = ['verified', 'rejected', 'pending'].includes(body.status) ? body.status : 'pending';
        const cleanNote = String(body.note || '').trim();
        turfDb.db
          .prepare('UPDATE users SET verification_status = ?, verification_note = ? WHERE id = ?')
          .run(cleanStatus, cleanNote, ownerId);

        insertNotification(
          ownerId,
          'owner_verification',
          cleanStatus === 'verified' ? 'Business Verified!' : 'Owner Verification Update',
          cleanStatus === 'verified'
            ? `${target.business_name || target.name} is verified! Your arenas are now live for customer bookings.`
            : `Verification status changed to ${cleanStatus}${cleanNote ? ': ' + cleanNote : ''}`,
          '#/owner'
        );
        recordAuditLog(user, `owner_${cleanStatus}`, 'owner', ownerId, { note: cleanNote });

        broadcastEvent('slots:changed', {});
        broadcastEvent('notifications:changed', {});
        const updated = mapUserRow(turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(ownerId), false);
        return sendJson(res, 200, { owner: updated });
      }

      const userStatusMatch = pathname.match(/^\/api\/v1\/admin\/users\/([^/]+)\/status$/);
      if (userStatusMatch && method === 'PATCH') {
        const targetId = decodeURIComponent(userStatusMatch[1]);
        if (targetId === user.id) return sendJson(res, 400, { error: 'Cannot suspend your own Website Admin account.' });
        const target = turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
        if (!target) return sendJson(res, 404, { error: 'User not found.' });
        const body = await readBody(req);
        const cleanStatus = body.accountStatus === 'suspended' ? 'suspended' : 'active';
        turfDb.db.prepare('UPDATE users SET account_status = ? WHERE id = ?').run(cleanStatus, targetId);
        if (cleanStatus === 'suspended') {
          revokeUserSessions(targetId, null);
        }
        recordAuditLog(user, `user_${cleanStatus}`, 'user', targetId, { email: target.email });
        broadcastEvent('slots:changed', {});
        const updated = mapUserRow(turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(targetId), false);
        return sendJson(res, 200, { user: updated });
      }

      const userVipMatch = pathname.match(/^\/api\/v1\/admin\/users\/([^/]+)\/vip$/);
      if (userVipMatch && method === 'PATCH') {
        const targetId = decodeURIComponent(userVipMatch[1]);
        const target = turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
        if (!target) return sendJson(res, 404, { error: 'User not found.' });
        const body = await readBody(req);
        const nextVip = body.vipMember ? 1 : 0;
        turfDb.db.prepare('UPDATE users SET vip_member = ? WHERE id = ?').run(nextVip, targetId);
        recordAuditLog(user, nextVip ? 'user_vip_granted' : 'user_vip_revoked', 'user', targetId, { email: target.email });
        const updated = mapUserRow(turfDb.db.prepare('SELECT * FROM users WHERE id = ?').get(targetId), false);
        return sendJson(res, 200, { user: updated });
      }

      const turfModMatch = pathname.match(/^\/api\/v1\/admin\/turfs\/([^/]+)\/moderation$/);
      if (turfModMatch && method === 'PATCH') {
        const turfId = decodeURIComponent(turfModMatch[1]);
        const target = turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(turfId);
        if (!target) return sendJson(res, 404, { error: 'Arena not found.' });
        const body = await readBody(req);
        const cleanStatus = body.moderationStatus === 'suspended' ? 'suspended' : 'approved';
        turfDb.db.prepare('UPDATE turfs SET moderation_status = ? WHERE id = ?').run(cleanStatus, turfId);
        recordAuditLog(user, `arena_${cleanStatus}`, 'turf', turfId, { name: target.name });
        broadcastEvent('slots:changed', { turfId });
        const updated = mapTurfRow(turfDb.db.prepare('SELECT * FROM turfs WHERE id = ?').get(turfId));
        return sendJson(res, 200, { turf: updated });
      }

      if (pathname === '/api/v1/admin/promos' && method === 'POST') {
        const body = await readBody(req);
        const code = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        if (!code || code.length < 3) return sendJson(res, 400, { error: 'Promo code must be at least 3 alphanumeric chars.' });
        const promoType = body.type === 'flat' ? 'flat' : 'percent';
        const value = Math.max(1, Math.round(Number(body.value) || 10));
        const maxDiscount = Math.max(
          promoType === 'flat' ? value : 50,
          Math.round(Number(body.maxDiscount) || (promoType === 'percent' ? 500 : value))
        );
        const minSubtotal = Math.max(0, Math.round(Number(body.minSubtotal) || 0));
        const usageLimit = Math.max(0, Math.round(Number(body.usageLimit) || 0));
        const active = body.active === false ? 0 : 1;
        const expiresAt = String(body.expiresAt || '').trim();
        const label =
          String(body.label || '').trim() ||
          (promoType === 'percent' ? `${value}% off up to ₹${maxDiscount}` : `₹${value} off`);

        const existing = turfDb.db.prepare('SELECT used_count FROM promo_codes WHERE code = ?').get(code);
        const usedCount = existing ? existing.used_count : 0;
        turfDb.db
          .prepare(
            'INSERT OR REPLACE INTO promo_codes (code, promo_type, value, max_discount, min_subtotal, label, active, expires_at, usage_limit, used_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .run(code, promoType, value, maxDiscount, minSubtotal, label, active, expiresAt, usageLimit, usedCount);
        recordAuditLog(user, 'promo_upsert', 'promo', code, { promoType, value, active: Boolean(active) });
        return sendJson(res, 200, { promo: getPromoCatalog()[code] });
      }

      const promoDelMatch = pathname.match(/^\/api\/v1\/admin\/promos\/([^/]+)$/);
      if (promoDelMatch && method === 'DELETE') {
        const code = decodeURIComponent(promoDelMatch[1]).toUpperCase();
        turfDb.db.prepare('DELETE FROM promo_codes WHERE code = ?').run(code);
        recordAuditLog(user, 'promo_delete', 'promo', code, {});
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/v1/admin/settings' && method === 'PATCH') {
        const body = await readBody(req);
        const pct = Math.min(30, Math.max(0, Math.round(Number(body.commissionPct))));
        if (Number.isNaN(pct)) return sendJson(res, 400, { error: 'Commission percentage must be between 0 and 30.' });
        turfDb.db.prepare("INSERT OR REPLACE INTO platform_settings (id, commission_pct, currency) VALUES ('default', ?, 'INR')").run(pct);
        recordAuditLog(user, 'settings_update', 'platform_settings', 'default', { commissionPct: pct });
        return sendJson(res, 200, { commissionPct: pct });
      }

      const ticketMatch = pathname.match(/^\/api\/v1\/admin\/tickets\/([^/]+)$/);
      if (ticketMatch && method === 'PATCH') {
        const ticketId = decodeURIComponent(ticketMatch[1]);
        const row = turfDb.db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketId);
        if (!row) return sendJson(res, 404, { error: 'Support ticket not found.' });
        const body = await readBody(req);
        const status = ['open', 'investigating', 'resolved'].includes(body.status) ? body.status : row.status;
        const adminNote = String(body.adminNote ?? row.admin_note).trim();
        const resolvedAt = status === 'resolved' ? new Date().toISOString() : '';
        turfDb.db
          .prepare('UPDATE support_tickets SET status = ?, admin_note = ?, resolved_at = ? WHERE id = ?')
          .run(status, adminNote, resolvedAt, ticketId);
        insertNotification(
          row.user_id,
          'support_update',
          `Ticket ${ticketId} ${status}`,
          adminNote || `Your support request "${row.subject}" is now marked ${status}.`,
          '#/bookings'
        );
        recordAuditLog(user, `ticket_${status}`, 'support_ticket', ticketId, { adminNote });
        broadcastEvent('notifications:changed', {});
        return sendJson(res, 200, { ticket: { id: ticketId, status, adminNote, resolvedAt } });
      }

      if (pathname === '/api/v1/admin/reset' && method === 'POST') {
        if (!isAdminResetEnabled()) {
          return sendJson(res, 403, { error: 'Platform reset endpoint is disabled.' });
        }
        resetDatabase(turfDb, opts.refDate, opts);
        recordAuditLog(user, 'platform_reset', 'platform', 'default', {});
        broadcastEvent('slots:changed', {});
        broadcastEvent('matches:changed', {});
        return sendJson(res, 200, { ok: true });
      }
    }

    return sendJson(res, 404, { error: 'Endpoint not found.' });
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...getSecurityHeaders(),
      });
      res.end();
      return;
    }

    const urlObj = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    if (urlObj.pathname.startsWith('/api/v1/')) {
      try {
        await handleApiRequest(req, res, urlObj);
        if (req.method !== 'GET' && req.method !== 'HEAD' && res.statusCode < 400 && urlObj.pathname !== '/api/v1/auth/login') {
          backupScheduler.scheduleBackup();
        }
      } catch (err) {
        sendJson(res, 500, { error: err.message || 'Internal server error.' });
      }
      return;
    }

    serveStaticFile(urlObj.pathname, req.method, res);
  });

  return { server, turfDb, backupScheduler };
}

if (require.main === module) {
  (async () => {
    const port = Number(process.env.PORT) || 8787;
    const host = process.env.HOST || '0.0.0.0';
    const resolvedDbPath = process.env.DB_PATH || path.join(__dirname, 'turfgrid.db');
    await restoreDatabaseIfAvailable(resolvedDbPath);

    const { server, turfDb, backupScheduler } = createTurfServer({ dbPath: resolvedDbPath });
    server.listen(port, host, () => {
      const googleReady = Boolean(
        String(process.env.GOOGLE_CLIENT_ID || '').trim() && String(process.env.GOOGLE_CLIENT_SECRET || '').trim()
      );
      console.log(`TurfGrid Cloud Server listening on http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`);
      console.log(
        `[Auth] Google OAuth 2.0 ${
          googleReady
            ? 'enabled (Continue with Google active)'
            : 'disabled (add GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in .env to enable Continue with Google)'
        }`
      );
    });

    const shutdown = async (signal) => {
      console.info(`[Server] Received ${signal}, flushing state and shutting down cleanly...`);
      await backupScheduler.uploadSnapshotNow();
      server.close(() => {
        try {
          turfDb.db.close();
        } catch (_err) {
          // ignore
        }
        process.exit(0);
      });
      setTimeout(() => process.exit(0), 4000).unref();
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  })();
}

module.exports = { createTurfServer };
