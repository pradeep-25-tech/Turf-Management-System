/**
 * Storage Adapter Layer (v2 Schema with Automatic v1 Migration & Auth User Hydration)
 * - LocalStorageAdapter: Active Phase 1 client persistence.
 * - CloudApiAdapter: Documented Phase 2 interface ready for Firebase/Supabase/REST swap.
 */
(function (root) {
  'use strict';

  const seed = root.TurfGrid && root.TurfGrid.seed
    ? root.TurfGrid.seed
    : require('../data/seed.js');

  const LEGACY_V1_KEY = 'turfgrid_v1_database';
  const STORAGE_KEY = 'turfgrid_v2_database';

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  const LEGACY_TURF_ID_MAP = {
    'turf-apex-7v7': 'turf-apex-football',
    'turf-sovereign-11v11': 'turf-sovereign-football',
    'turf-titan-dome': 'turf-titan-football',
    'turf-hoops-3x3': 'turf-hoops-basketball',
    'turf-metro-padel': 'turf-deccan-kabaddi',
    'turf-aura-pickleball': 'turf-marina-volleyball',
    'turf-velocity-padel': 'turf-velocity-tennis',
    'turf-skyline-5v5': 'turf-apex-football',
    'turf-volt-futsal': 'turf-titan-football',
  };

  const LEGACY_SPORT_MAP = {
    '7v7 Football': 'Football',
    '5v5 Football': 'Football',
    '11v11 Football': 'Football',
    Futsal: 'Football',
    'Box Cricket': 'Cricket',
    'Lawn Tennis': 'Tennis',
    '3x3 Basketball': 'Basketball',
    Padel: 'Tennis',
    Pickleball: 'Volleyball',
  };

  function normalizeLegacyBooking(b, allowedSports) {
    return {
      ...b,
      turfId: LEGACY_TURF_ID_MAP[b.turfId] || b.turfId,
      sport: allowedSports.has(b.sport) ? b.sport : (LEGACY_SPORT_MAP[b.sport] || 'Football'),
    };
  }

  class LocalStorageAdapter {
    constructor(storageEngine, seedOptions) {
      this.storage =
        storageEngine ||
        (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
      this.seedOptions = seedOptions || null;
      this.memoryFallback = null;
    }

    _hydrateSnapshotDefaults(snapshot) {
      let changed = false;
      const fresh = seed.createInitialSeed(undefined, this.seedOptions);
      const allowedSports = new Set(seed.SPORTS_CATALOG.map((s) => s.name));
      const hasLegacySports =
        Array.isArray(snapshot.turfs) &&
        snapshot.turfs.some((t) => !allowedSports.has(t.sport));

      if (!Array.isArray(snapshot.users) || snapshot.users.length === 0) {
        snapshot.users = fresh.users;
        snapshot.passwordResets = snapshot.passwordResets || [];
        const bookingUserById = new Map(fresh.bookings.map((b) => [b.id, b.userId]));
        snapshot.bookings = (snapshot.bookings || []).map((b) =>
          b.userId ? b : { ...b, userId: bookingUserById.get(b.id) || 'user-player-aarav' }
        );
        changed = true;
      }

      // Ensure 3-role defaults & platform admin user exist when upgrading v2 -> v3
      const existingIds = new Set((snapshot.users || []).map((u) => u.id));
      fresh.users.forEach((su) => {
        if (!existingIds.has(su.id)) {
          snapshot.users.push(su);
          changed = true;
        }
      });
      snapshot.users.forEach((u) => {
        if (u.role === 'player') {
          u.role = 'customer';
          changed = true;
        }
        if (!u.accountStatus) {
          u.accountStatus = 'active';
          changed = true;
        }
        if (u.verificationStatus === undefined) {
          u.verificationStatus = u.role === 'owner' ? 'verified' : u.role === 'admin' ? 'verified' : 'none';
          changed = true;
        }
        if (!allowedSports.has(u.favoriteSport)) {
          u.favoriteSport = 'Football';
          changed = true;
        }
      });

      if (Number(snapshot.schemaVersion || 0) < 3 || hasLegacySports) {
        snapshot.schemaVersion = 3;
        snapshot.turfs = fresh.turfs;
        snapshot.categories = fresh.categories;
        snapshot.addons = fresh.addons;
        snapshot.favorites = fresh.favorites;

        const seedBookingIds = new Set(fresh.bookings.map((b) => b.id));
        const customBookings = (snapshot.bookings || [])
          .filter((b) => b && !seedBookingIds.has(b.id))
          .map((b) => normalizeLegacyBooking(b, allowedSports));
        snapshot.bookings = [...customBookings, ...fresh.bookings];
        changed = true;
      }

      if (Array.isArray(snapshot.turfs)) {
        snapshot.turfs.forEach((t) => {
          if (!t.ownerId) {
            t.ownerId = 'user-owner-vikram';
            changed = true;
          }
          if (!t.moderationStatus) {
            t.moderationStatus = 'approved';
            changed = true;
          }
        });
      }

      if (!snapshot.categories || !Array.isArray(snapshot.categories.sportCategories)) {
        snapshot.categories = fresh.categories;
        changed = true;
      }

      if (!Array.isArray(snapshot.addons) || snapshot.addons.length === 0) {
        snapshot.addons = fresh.addons;
        changed = true;
      }

      if (!snapshot.promoCodes || typeof snapshot.promoCodes !== 'object') {
        snapshot.promoCodes = { ...seed.PROMO_CODES };
        changed = true;
      }
      if (snapshot.commissionPct === undefined) {
        snapshot.commissionPct = 10;
        changed = true;
      }
      if (!Array.isArray(snapshot.supportTickets)) {
        snapshot.supportTickets = [];
        changed = true;
      }
      if (!Array.isArray(snapshot.auditLogs)) {
        snapshot.auditLogs = [];
        changed = true;
      }

      if (changed) {
        this._writeRaw(snapshot);
      }
      return snapshot;
    }

    _migrateLegacyBookings(freshV2) {
      if (!this.storage) return freshV2;
      const legacyRaw = this.storage.getItem(LEGACY_V1_KEY);
      if (!legacyRaw) return freshV2;

      try {
        const legacy = JSON.parse(legacyRaw);
        const seedIds = new Set(freshV2.bookings.map((b) => b.id));
        const validTurfIds = new Set(freshV2.turfs.map((t) => t.id));
        const allowedSports = new Set(seed.SPORTS_CATALOG.map((s) => s.name));
        const customBookings = (legacy.bookings || [])
          .filter((b) => b && !seedIds.has(b.id))
          .map((b) => normalizeLegacyBooking(b, allowedSports))
          .filter((b) => validTurfIds.has(b.turfId));
        if (customBookings.length > 0) {
          freshV2.bookings = [...customBookings, ...freshV2.bookings];
        }
      } catch (_err) {
        // Ignore malformed legacy payload
      }
      return freshV2;
    }

    _readRaw() {
      if (this.storage) {
        const raw = this.storage.getItem(STORAGE_KEY);
        if (raw) {
          try {
            return this._hydrateSnapshotDefaults(JSON.parse(raw));
          } catch (_err) {
            // Fall through to clean seed regeneration
          }
        }
      } else if (this.memoryFallback) {
        return clone(this._hydrateSnapshotDefaults(this.memoryFallback));
      }

      const initial = this._migrateLegacyBookings(seed.createInitialSeed(undefined, this.seedOptions));
      this._writeRaw(initial);
      return clone(initial);
    }

    _writeRaw(data) {
      const payload = clone(data);
      if (this.storage) {
        this.storage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } else {
        this.memoryFallback = payload;
      }
      return payload;
    }

    async fetchSnapshot() {
      return this._readRaw();
    }

    async saveSnapshot(nextData) {
      return this._writeRaw(nextData);
    }

    async resetSnapshot(refDate) {
      const fresh = seed.createInitialSeed(refDate, this.seedOptions);
      return this._writeRaw(fresh);
    }
  }

  /**
   * Phase 2 Cloud Backend Blueprint:
   * Replace LocalStorageAdapter with CloudApiAdapter in api.js when connecting
   * Firebase Firestore, Supabase, or a Cloud Run REST API.
   */
  class CloudApiAdapter {
    constructor(baseUrl, authTokenProvider) {
      this.baseUrl = baseUrl;
      this.getAuthToken = authTokenProvider || (async () => null);
    }

    async _request(path, options) {
      const token = await this.getAuthToken();
      const headers = Object.assign(
        { 'Content-Type': 'application/json' },
        token ? { Authorization: `Bearer ${token}` } : {},
        (options && options.headers) || {}
      );
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...options,
        headers,
      });
      if (!response.ok) {
        throw new Error(`Cloud API request failed (${response.status})`);
      }
      return response.json();
    }

    async fetchSnapshot() {
      return this._request('/api/v1/bootstrap', { method: 'GET' });
    }

    async saveSnapshot(_nextData) {
      throw new Error('Use granular Cloud REST endpoints in Phase 2 backend.');
    }
  }

  const exported = {
    LEGACY_V1_KEY,
    STORAGE_KEY,
    LocalStorageAdapter,
    CloudApiAdapter,
  };

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.storageAdapter = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
