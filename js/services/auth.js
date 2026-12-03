/**
 * Role-Based Authentication Service & Session Manager.
 * - Uses salted SHA-256 hashes (never stores plaintext passwords).
 * - Includes CloudAuthAdapter blueprint for Phase 2 Cloud Auth integration.
 */
(function (root) {
  'use strict';

  const cryptoMod = root.TurfGrid && root.TurfGrid.crypto
    ? root.TurfGrid.crypto
    : require('../utils/crypto.js');
  const adapterMod = root.TurfGrid && root.TurfGrid.storageAdapter
    ? root.TurfGrid.storageAdapter
    : require('./storage-adapter.js');

  const SESSION_KEY = 'turfgrid_v2_session';
  const JWT_KEY = 'turfgrid_v2_jwt';
  const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const RESET_TTL_MS = 15 * 60 * 1000;

  function sanitizeUser(user) {
    if (!user) return null;
    const { passwordHash, salt, ...safeUser } = user;
    return safeUser;
  }

  function evaluatePasswordStrength(password) {
    const val = String(password || '');
    let score = 0;
    if (val.length >= 8) score += 1;
    if (/[A-Z]/.test(val) && /[a-z]/.test(val)) score += 1;
    if (/\d/.test(val)) score += 1;
    if (/[^A-Za-z0-9]/.test(val) || val.length >= 12) score += 1;

    if (score <= 1) return { score, label: 'Weak', valid: false };
    if (score === 2) return { score, label: 'Fair', valid: val.length >= 8 && /[A-Za-z]/.test(val) && /\d/.test(val) };
    if (score === 3) return { score, label: 'Good', valid: true };
    return { score: 4, label: 'Strong', valid: true };
  }

  function validatePasswordPolicy(password) {
    const val = String(password || '');
    if (val.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }
    if (!/[A-Za-z]/.test(val) || !/\d/.test(val)) {
      throw new Error('Password must include at least one letter and one number.');
    }
  }

  function createAuthService(customAdapter, storageEngines) {
    const adapter = customAdapter || new adapterMod.LocalStorageAdapter();
    const localEng =
      (storageEngines && storageEngines.local) ||
      (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
    const sessionEng =
      (storageEngines && storageEngines.session) ||
      (typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null);
    let memorySession = null;

    function writeSession(sessionPayload, rememberMe) {
      const serialized = JSON.stringify(sessionPayload);
      clearStoredSession();
      if (rememberMe && localEng) {
        localEng.setItem(SESSION_KEY, serialized);
      } else if (sessionEng) {
        sessionEng.setItem(SESSION_KEY, serialized);
      } else if (localEng) {
        localEng.setItem(SESSION_KEY, serialized);
      } else {
        memorySession = serialized;
      }
    }

    function readStoredSession() {
      const raw =
        (sessionEng && sessionEng.getItem(SESSION_KEY)) ||
        (localEng && localEng.getItem(SESSION_KEY)) ||
        memorySession;
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch (_err) {
        return null;
      }
    }

    function clearStoredSession() {
      if (localEng) {
        localEng.removeItem(SESSION_KEY);
        localEng.removeItem(JWT_KEY);
      }
      if (sessionEng) {
        sessionEng.removeItem(SESSION_KEY);
        sessionEng.removeItem(JWT_KEY);
      }
      memorySession = null;
    }

    function writeJwtToken(token, rememberMe) {
      if (localEng) localEng.removeItem(JWT_KEY);
      if (sessionEng) sessionEng.removeItem(JWT_KEY);
      if (!token) return;
      if (rememberMe && localEng) localEng.setItem(JWT_KEY, token);
      else if (sessionEng) sessionEng.setItem(JWT_KEY, token);
      else if (localEng) localEng.setItem(JWT_KEY, token);
    }

    function readJwtToken() {
      return (
        (sessionEng && sessionEng.getItem(JWT_KEY)) ||
        (localEng && localEng.getItem(JWT_KEY)) ||
        ''
      );
    }

    function isRemoteAuthMode() {
      const cfg = root.TurfGrid && root.TurfGrid.config;
      return !customAdapter && cfg && cfg.getActiveMode() === 'api';
    }

    let cachedProviders = null;

    async function authFetch(method, path, body) {
      const cfg = root.TurfGrid && root.TurfGrid.config;
      const base = cfg ? cfg.getApiBaseUrl() : '';
      const headers = { 'Content-Type': 'application/json' };
      const token = readJwtToken();
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${base}${path}`, {
        method,
        headers,
        credentials: 'same-origin',
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      let data = {};
      try {
        data = await res.json();
      } catch (_err) {
        data = {};
      }
      if (!res.ok) {
        throw new Error(data.error || `Authentication failed (${res.status})`);
      }
      return data;
    }

    const AuthService = {
      getAuthToken() {
        return readJwtToken();
      },

      async getProviders(forceRefresh = false) {
        if (!isRemoteAuthMode()) {
          return { googleEnabled: false, mailerConfigured: false, mailerProvider: 'local', demoVipToggleEnabled: true };
        }
        if (cachedProviders && !forceRefresh) return cachedProviders;
        try {
          cachedProviders = await authFetch('GET', '/api/v1/auth/providers');
          return cachedProviders;
        } catch (_err) {
          return { googleEnabled: false, mailerConfigured: false, mailerProvider: 'none', demoVipToggleEnabled: false };
        }
      },

      getGoogleSignInUrl(redirectHash = '#/') {
        const cfg = root.TurfGrid && root.TurfGrid.config;
        const base = cfg ? cfg.getApiBaseUrl() : '';
        return `${base}/api/v1/auth/google?redirect=${encodeURIComponent(redirectHash || '#/')}`;
      },

      async getSessionUser() {
        if (isRemoteAuthMode()) {
          try {
            const res = await authFetch('GET', '/api/v1/auth/me');
            return sanitizeUser(res.user);
          } catch (_err) {
            clearStoredSession();
            return null;
          }
        }
        const session = readStoredSession();
        if (!session || !session.userId || !session.expiresAt) return null;
        if (Date.now() > Number(session.expiresAt)) {
          clearStoredSession();
          return null;
        }
        const db = await adapter.fetchSnapshot();
        const user = (db.users || []).find((u) => u.id === session.userId);
        if (!user || user.accountStatus === 'suspended') {
          clearStoredSession();
          return null;
        }
        return sanitizeUser(user);
      },

      async signIn({ email, password, rememberMe = true }) {
        const cleanEmail = String(email || '').trim().toLowerCase();
        const cleanPassword = String(password || '');
        if (!cleanEmail || !cleanPassword) {
          throw new Error('Please enter both email and password.');
        }

        if (isRemoteAuthMode()) {
          const res = await authFetch('POST', '/api/v1/auth/login', {
            email: cleanEmail,
            password: cleanPassword,
            rememberMe,
          });
          writeJwtToken(res.token, rememberMe);
          return sanitizeUser(res.user);
        }

        const db = await adapter.fetchSnapshot();
        const user = (db.users || []).find((u) => u.email.toLowerCase() === cleanEmail);
        if (!user) {
          throw new Error('Invalid email or password.');
        }

        const computed = cryptoMod.hashPassword(cleanPassword, user.salt);
        if (computed !== user.passwordHash) {
          throw new Error('Invalid email or password.');
        }

        if (user.accountStatus === 'suspended') {
          throw new Error('Account suspended by Website Admin. Contact platform support.');
        }

        const session = {
          token: `sess_${cryptoMod.generateSalt(24)}`,
          userId: user.id,
          role: user.role,
          expiresAt: Date.now() + SESSION_TTL_MS,
        };
        writeSession(session, rememberMe);
        return sanitizeUser(user);
      },

      async signUp({
        name,
        email,
        phone,
        password,
        role = 'customer',
        businessName = '',
        businessCity = '',
        licenseNumber = '',
        rememberMe = true,
      }) {
        const cleanName = String(name || '').trim();
        const cleanEmail = String(email || '').trim().toLowerCase();
        const cleanPhone = String(phone || '').replace(/\D/g, '');
        const normalizedRole = role === 'owner' ? 'owner' : 'customer';
        const cleanBizName = String(businessName || '').trim();
        const cleanBizCity = String(businessCity || '').trim();
        const cleanLicense = String(licenseNumber || '').trim();

        if (!cleanName || cleanName.length < 2) {
          throw new Error('Please enter your full name.');
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          throw new Error('Please enter a valid email address.');
        }
        if (cleanPhone.length !== 10) {
          throw new Error('Please enter a valid 10-digit mobile number.');
        }
        validatePasswordPolicy(password);

        if (normalizedRole === 'owner') {
          if (cleanBizName.length < 2) {
            throw new Error('Please enter your business or turf complex name.');
          }
          if (cleanBizCity.length < 2) {
            throw new Error('Please enter your operating city.');
          }
          if (cleanLicense.length < 3) {
            throw new Error('Please enter your business license or GST reference.');
          }
        }

        if (isRemoteAuthMode()) {
          const res = await authFetch('POST', '/api/v1/auth/register', {
            name: cleanName,
            email: cleanEmail,
            phone: cleanPhone,
            password,
            role: normalizedRole,
            businessName: cleanBizName,
            businessCity: cleanBizCity,
            licenseNumber: cleanLicense,
            rememberMe,
          });
          writeJwtToken(res.token, rememberMe);
          const created = sanitizeUser(res.user);
          if (created) {
            created._verificationMeta = {
              verificationSent: Boolean(res.verificationSent),
              devPreviewCode: res.devPreviewCode || '',
            };
          }
          return created;
        }

        const db = await adapter.fetchSnapshot();
        db.users = db.users || [];
        if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
          throw new Error('An account with this email already exists.');
        }

        const salt = cryptoMod.generateSalt(16);
        const newUser = {
          id: `user-${normalizedRole}-${Date.now()}`,
          name: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          role: normalizedRole,
          vipMember: false,
          favoriteSport: 'Football',
          accountStatus: 'active',
          verificationStatus: normalizedRole === 'owner' ? 'pending' : 'none',
          businessName: cleanBizName,
          businessCity: cleanBizCity,
          licenseNumber: cleanLicense,
          verificationNote: '',
          salt,
          passwordHash: cryptoMod.hashPassword(password, salt),
          createdAt: new Date().toISOString(),
        };

        db.users.push(newUser);
        await adapter.saveSnapshot(db);

        writeSession(
          {
            token: `sess_${cryptoMod.generateSalt(24)}`,
            userId: newUser.id,
            role: newUser.role,
            expiresAt: Date.now() + SESSION_TTL_MS,
          },
          rememberMe
        );

        return sanitizeUser(newUser);
      },

      async requestPasswordReset(email) {
        const cleanEmail = String(email || '').trim().toLowerCase();
        if (!cleanEmail) throw new Error('Enter your registered email address.');

        if (isRemoteAuthMode()) {
          return authFetch('POST', '/api/v1/auth/reset-request', { email: cleanEmail });
        }

        const db = await adapter.fetchSnapshot();
        const user = (db.users || []).find((u) => u.email.toLowerCase() === cleanEmail);
        if (!user) {
          throw new Error('No account found with that email address.');
        }

        const token = String(Math.floor(100000 + Math.random() * 900000));
        db.passwordResets = (db.passwordResets || []).filter((r) => r.email !== cleanEmail);
        db.passwordResets.push({
          email: cleanEmail,
          token,
          expiresAt: Date.now() + RESET_TTL_MS,
        });
        await adapter.saveSnapshot(db);
        return { email: cleanEmail, resetToken: token };
      },

      async confirmPasswordReset({ email, token, newPassword }) {
        const cleanEmail = String(email || '').trim().toLowerCase();
        const cleanToken = String(token || '').trim();
        if (!cleanEmail || !cleanToken) {
          throw new Error('Email and 6-digit recovery code are required.');
        }
        validatePasswordPolicy(newPassword);

        if (isRemoteAuthMode()) {
          await authFetch('POST', '/api/v1/auth/reset-confirm', {
            email: cleanEmail,
            token: cleanToken,
            newPassword,
          });
          return true;
        }

        const db = await adapter.fetchSnapshot();
        const resetEntry = (db.passwordResets || []).find(
          (r) => r.email === cleanEmail && r.token === cleanToken
        );
        if (!resetEntry || Date.now() > Number(resetEntry.expiresAt)) {
          throw new Error('Invalid or expired recovery code.');
        }

        const user = (db.users || []).find((u) => u.email.toLowerCase() === cleanEmail);
        if (!user) throw new Error('Account not found.');

        const newSalt = cryptoMod.generateSalt(16);
        user.salt = newSalt;
        user.passwordHash = cryptoMod.hashPassword(newPassword, newSalt);
        db.passwordResets = (db.passwordResets || []).filter((r) => r.email !== cleanEmail);
        await adapter.saveSnapshot(db);
        return true;
      },

      async updateProfile(userId, patch) {
        if (isRemoteAuthMode()) {
          const res = await authFetch('PATCH', '/api/v1/auth/profile', patch);
          return sanitizeUser(res.user);
        }
        const db = await adapter.fetchSnapshot();
        const user = (db.users || []).find((u) => u.id === userId);
        if (!user) throw new Error('User account not found.');

        if (patch.name !== undefined) {
          const cleanName = String(patch.name || '').trim();
          if (cleanName.length < 2) throw new Error('Name must be at least 2 characters.');
          user.name = cleanName;
        }
        if (patch.phone !== undefined) {
          const cleanPhone = String(patch.phone || '').replace(/\D/g, '');
          if (cleanPhone.length !== 10) throw new Error('Phone must be 10 digits.');
          user.phone = cleanPhone;
        }
        if (patch.favoriteSport !== undefined) {
          user.favoriteSport = String(patch.favoriteSport || 'Football');
        }
        if (patch.vipMember !== undefined && (user.role === 'customer' || user.role === 'player')) {
          user.vipMember = Boolean(patch.vipMember);
        }
        if (patch.businessName !== undefined && user.role === 'owner') {
          user.businessName = String(patch.businessName || '').trim();
        }
        if (patch.businessCity !== undefined && user.role === 'owner') {
          user.businessCity = String(patch.businessCity || '').trim();
        }
        if (patch.licenseNumber !== undefined && user.role === 'owner') {
          user.licenseNumber = String(patch.licenseNumber || '').trim();
        }

        await adapter.saveSnapshot(db);
        return sanitizeUser(user);
      },

      async changePassword(userId, { currentPassword, newPassword }) {
        validatePasswordPolicy(newPassword);
        if (isRemoteAuthMode()) {
          await authFetch('POST', '/api/v1/auth/change-password', {
            currentPassword,
            newPassword,
          });
          return true;
        }
        const db = await adapter.fetchSnapshot();
        const user = (db.users || []).find((u) => u.id === userId);
        if (!user) throw new Error('User account not found.');

        const currentHash = cryptoMod.hashPassword(String(currentPassword || ''), user.salt);
        if (currentHash !== user.passwordHash) {
          throw new Error('Current password is incorrect.');
        }

        const nextSalt = cryptoMod.generateSalt(16);
        user.salt = nextSalt;
        user.passwordHash = cryptoMod.hashPassword(newPassword, nextSalt);
        await adapter.saveSnapshot(db);
        return true;
      },

      async sendEmailVerification() {
        if (!isRemoteAuthMode()) {
          return { ok: true, sent: false, devPreviewCode: '123456' };
        }
        return authFetch('POST', '/api/v1/auth/verify-email/send', {});
      },

      async confirmEmailVerification(code) {
        if (!isRemoteAuthMode()) {
          const session = readStoredSession();
          if (!session) throw new Error('Sign in required.');
          const db = await adapter.fetchSnapshot();
          const u = (db.users || []).find((x) => x.id === session.userId);
          if (!u) throw new Error('Account not found.');
          u.emailVerified = true;
          await adapter.saveSnapshot(db);
          return { ok: true, user: sanitizeUser(u) };
        }
        const res = await authFetch('POST', '/api/v1/auth/verify-email/confirm', { code: String(code || '').trim() });
        return { ok: true, user: sanitizeUser(res.user) };
      },

      async listSessions() {
        if (!isRemoteAuthMode()) return [];
        const res = await authFetch('GET', '/api/v1/auth/sessions');
        return res.sessions || [];
      },

      async logoutAllDevices() {
        if (isRemoteAuthMode()) {
          await authFetch('POST', '/api/v1/auth/logout-all', {});
        }
        clearStoredSession();
        return true;
      },

      async signOut() {
        if (isRemoteAuthMode()) {
          try {
            await authFetch('POST', '/api/v1/auth/logout', {});
          } catch (_err) {
            // ignore network errors on sign out
          }
        }
        clearStoredSession();
      },
    };

    return AuthService;
  }

  /**
   * Phase 2 Cloud Auth Blueprint (Firebase Auth / Supabase Auth / JWT REST).
   */
  class CloudAuthAdapter {
    constructor(baseUrl) {
      this.baseUrl = baseUrl;
    }

    async signIn({ email, password }) {
      const res = await fetch(`${this.baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) throw new Error('Authentication failed.');
      return res.json();
    }
  }

  const defaultAuthService = createAuthService();

  const exported = {
    SESSION_KEY,
    evaluatePasswordStrength,
    createAuthService,
    CloudAuthAdapter,
    ...defaultAuthService,
  };

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.auth = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
