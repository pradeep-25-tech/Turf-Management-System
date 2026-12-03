/**
 * Server-Side Authentication Helpers (scrypt Password Hashing + HMAC-SHA256 JWT).
 */
'use strict';

const crypto = require('node:crypto');

const DEFAULT_JWT_SECRET = process.env.JWT_SECRET || 'turfgrid-local-dev-secret-change-in-prod';
const SESSION_TTL_SEC = 7 * 24 * 60 * 60;

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(str) {
  const padded = String(str).replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64').toString('utf8');
}

function hashPasswordScrypt(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), s, 64).toString('hex');
  return { salt: s, hash };
}

function verifyPasswordScrypt(password, salt, expectedHash) {
  const actualBuf = crypto.scryptSync(String(password), String(salt), 64);
  const expectedBuf = Buffer.from(String(expectedHash), 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function signJwt(payload, secret, ttlSeconds) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const nowSec = Math.floor(Date.now() / 1000);
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iat: nowSec,
      exp: nowSec + (ttlSeconds || SESSION_TTL_SEC),
    })
  );
  const signingInput = `${header}.${body}`;
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', secret || DEFAULT_JWT_SECRET).update(signingInput).digest()
  );
  return `${signingInput}.${sig}`;
}

function verifyJwt(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [header, body, sig] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', secret || DEFAULT_JWT_SECRET).update(`${header}.${body}`).digest()
  );

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(body));
    if (!parsed.exp || Math.floor(Date.now() / 1000) > parsed.exp) {
      return null;
    }
    return parsed;
  } catch (_err) {
    return null;
  }
}

function verifyRazorpaySignature({ orderId, paymentId, signature, secret }) {
  const keySecret = secret || process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) return false;
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const a = Buffer.from(String(signature || ''), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyRazorpayWebhookSignature({ rawBody, signature, secret }) {
  const webhookSecret = secret || process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET;
  if (!webhookSecret) return false;
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(String(rawBody || ''))
    .digest('hex');
  const a = Buffer.from(String(signature || ''), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function assertProductionAuthConfig() {
  if (
    process.env.NODE_ENV === 'production' &&
    (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'turfgrid-local-dev-secret-change-in-prod')
  ) {
    throw new Error('FATAL: JWT_SECRET must be set to a strong random secret in production.');
  }
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function parseCookies(req) {
  const header = (req && req.headers && req.headers.cookie) || '';
  const out = {};
  if (!header) return out;
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx <= 0) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch (_err) {
      out[key] = val;
    }
  });
  return out;
}

function isRequestSecure(req) {
  const proto = String((req && req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || Boolean(req && req.socket && req.socket.encrypted);
}

function buildSessionCookie(token, { maxAgeSec, isSecure, cookieName = 'tg_session' } = {}) {
  const parts = [`${cookieName}=${encodeURIComponent(String(token || ''))}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (typeof maxAgeSec === 'number' && maxAgeSec > 0) {
    parts.push(`Max-Age=${Math.floor(maxAgeSec)}`);
  }
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}

function buildClearSessionCookie({ isSecure, cookieName = 'tg_session' } = {}) {
  const parts = [`${cookieName}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}

function signOAuthState(payload) {
  return signJwt({ ...payload, nonce: crypto.randomBytes(12).toString('hex') }, undefined, 10 * 60);
}

function verifyOAuthState(token) {
  return verifyJwt(token);
}

module.exports = {
  DEFAULT_JWT_SECRET,
  SESSION_TTL_SEC,
  hashPasswordScrypt,
  verifyPasswordScrypt,
  signJwt,
  verifyJwt,
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
  assertProductionAuthConfig,
  sha256Hex,
  generateOtpCode,
  parseCookies,
  isRequestSecure,
  buildSessionCookie,
  buildClearSessionCookie,
  signOAuthState,
  verifyOAuthState,
};
