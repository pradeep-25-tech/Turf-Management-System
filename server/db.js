/**
 * Node 24 Built-in SQLite ACID Database & Schema Manager.
 * Zero external npm dependencies; uses PRIMARY KEY constraints for atomic slot locking.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

class TurfDb {
  constructor(dbPath) {
    this.dbPath = dbPath || process.env.DB_PATH || path.join(__dirname, 'turfgrid.db');
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    if (this.dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA busy_timeout = 5000;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
    this._initSchema();
  }

  _initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        phone TEXT NOT NULL,
        role TEXT NOT NULL,
        vip_member INTEGER NOT NULL DEFAULT 0,
        favorite_sport TEXT NOT NULL DEFAULT 'Football',
        account_status TEXT NOT NULL DEFAULT 'active',
        verification_status TEXT NOT NULL DEFAULT 'none',
        business_name TEXT DEFAULT '',
        business_city TEXT DEFAULT '',
        license_number TEXT DEFAULT '',
        verification_note TEXT DEFAULT '',
        salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        email_verified INTEGER NOT NULL DEFAULT 1,
        auth_provider TEXT NOT NULL DEFAULT 'local',
        google_sub TEXT DEFAULT '',
        has_local_password INTEGER NOT NULL DEFAULT 1,
        failed_login_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER NOT NULL DEFAULT 0,
        last_login_at TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS password_resets (
        email TEXT PRIMARY KEY,
        token TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS email_verifications (
        email TEXT PRIMARY KEY,
        code_hash TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_sent_at INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS auth_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_agent TEXT DEFAULT '',
        ip_address TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked_at TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS turfs (
        id TEXT PRIMARY KEY,
        owner_id TEXT DEFAULT 'user-owner-vikram',
        name TEXT NOT NULL,
        sport TEXT NOT NULL,
        category TEXT,
        neighborhood TEXT NOT NULL,
        city TEXT NOT NULL,
        surface TEXT NOT NULL,
        certification TEXT,
        dimensions TEXT NOT NULL,
        capacity TEXT NOT NULL,
        default_players INTEGER NOT NULL DEFAULT 14,
        lighting_lux TEXT NOT NULL,
        shock_absorption TEXT,
        parking_bays TEXT,
        base_rate INTEGER NOT NULL,
        prime_rate INTEGER NOT NULL,
        rating REAL NOT NULL DEFAULT 5.0,
        review_count INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'active',
        moderation_status TEXT NOT NULL DEFAULT 'approved',
        featured INTEGER NOT NULL DEFAULT 0,
        vip_eligible INTEGER NOT NULL DEFAULT 1,
        image TEXT NOT NULL,
        gallery_json TEXT NOT NULL DEFAULT '[]',
        address TEXT DEFAULT '',
        map_url TEXT DEFAULT '',
        price_overrides_json TEXT NOT NULL DEFAULT '{}',
        is_archived INTEGER NOT NULL DEFAULT 0,
        amenities_json TEXT NOT NULL,
        rules_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS categories_store (
        id TEXT PRIMARY KEY,
        data_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS addons (
        id TEXT PRIMARY KEY,
        category_id TEXT NOT NULL,
        name TEXT NOT NULL,
        price INTEGER NOT NULL,
        sports_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bookings (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        series_id TEXT,
        series_index INTEGER,
        series_total INTEGER,
        turf_id TEXT NOT NULL,
        turf_name TEXT NOT NULL,
        sport TEXT NOT NULL,
        booking_date TEXT NOT NULL,
        hours_json TEXT NOT NULL,
        player_name TEXT NOT NULL,
        player_phone TEXT NOT NULL,
        addons_json TEXT NOT NULL,
        promo_code TEXT DEFAULT '',
        vip_member INTEGER NOT NULL DEFAULT 0,
        repeat_weeks INTEGER NOT NULL DEFAULT 1,
        payment_method TEXT NOT NULL,
        payment_mode TEXT NOT NULL,
        payment_order_id TEXT,
        payment_txn_id TEXT,
        slot_subtotal INTEGER NOT NULL,
        addons_total INTEGER NOT NULL,
        discount_amount INTEGER NOT NULL,
        gst_amount INTEGER NOT NULL,
        grand_total INTEGER NOT NULL,
        payable_now INTEGER NOT NULL,
        balance_at_venue INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'confirmed',
        checked_in INTEGER NOT NULL DEFAULT 0,
        checkin_pin TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'online',
        custom_tag TEXT DEFAULT '',
        gate_payment_method TEXT DEFAULT '',
        platform_fee INTEGER NOT NULL DEFAULT 0,
        captured_amount INTEGER NOT NULL DEFAULT 0,
        refund_amount INTEGER NOT NULL DEFAULT 0,
        refund_id TEXT DEFAULT '',
        refund_status TEXT NOT NULL DEFAULT 'none',
        refund_policy TEXT DEFAULT '',
        refund_note TEXT DEFAULT '',
        refunded_at TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        cancelled_at TEXT
      );

      -- ACID slot lock: unique (turf_id, slot_date, slot_hour) guarantees zero double-bookings
      CREATE TABLE IF NOT EXISTS booking_slots (
        turf_id TEXT NOT NULL,
        slot_date TEXT NOT NULL,
        slot_hour INTEGER NOT NULL,
        booking_id TEXT NOT NULL,
        PRIMARY KEY (turf_id, slot_date, slot_hour)
      );

      -- Temporary 5-minute checkout slot holds
      CREATE TABLE IF NOT EXISTS slot_holds (
        turf_id TEXT NOT NULL,
        slot_date TEXT NOT NULL,
        slot_hour INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        PRIMARY KEY (turf_id, slot_date, slot_hour)
      );

      CREATE TABLE IF NOT EXISTS blocked_slots (
        turf_id TEXT NOT NULL,
        slot_date TEXT NOT NULL,
        slot_hour INTEGER NOT NULL,
        id TEXT NOT NULL,
        reason TEXT NOT NULL,
        PRIMARY KEY (turf_id, slot_date, slot_hour)
      );

      CREATE TABLE IF NOT EXISTS reviews (
        id TEXT PRIMARY KEY,
        turf_id TEXT NOT NULL,
        user_id TEXT DEFAULT '',
        author TEXT NOT NULL,
        rating INTEGER NOT NULL,
        comment TEXT NOT NULL,
        owner_reply TEXT DEFAULT '',
        owner_reply_at TEXT DEFAULT '',
        date TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS promo_codes (
        code TEXT PRIMARY KEY,
        promo_type TEXT NOT NULL DEFAULT 'percent',
        value INTEGER NOT NULL,
        max_discount INTEGER NOT NULL,
        min_subtotal INTEGER NOT NULL DEFAULT 0,
        label TEXT DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        expires_at TEXT DEFAULT '',
        usage_limit INTEGER NOT NULL DEFAULT 0,
        used_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_id TEXT NOT NULL,
        actor_email TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS support_tickets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        booking_id TEXT DEFAULT '',
        turf_id TEXT DEFAULT '',
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        admin_note TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        resolved_at TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS platform_settings (
        id TEXT PRIMARY KEY,
        commission_pct INTEGER NOT NULL DEFAULT 10,
        currency TEXT NOT NULL DEFAULT 'INR'
      );

      CREATE TABLE IF NOT EXISTS favorites (
        user_id TEXT NOT NULL,
        turf_id TEXT NOT NULL,
        PRIMARY KEY (user_id, turf_id)
      );

      CREATE TABLE IF NOT EXISTS slot_waitlist (
        id TEXT PRIMARY KEY,
        turf_id TEXT NOT NULL,
        slot_date TEXT NOT NULL,
        slot_hour INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_phone TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'waiting',
        created_at TEXT NOT NULL,
        UNIQUE(turf_id, slot_date, slot_hour, user_id)
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        link_hash TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS open_matches (
        id TEXT PRIMARY KEY,
        booking_id TEXT UNIQUE NOT NULL,
        turf_id TEXT NOT NULL,
        captain_id TEXT NOT NULL,
        captain_name TEXT NOT NULL,
        sport TEXT NOT NULL,
        match_date TEXT NOT NULL,
        hours_json TEXT NOT NULL,
        skill_level TEXT NOT NULL DEFAULT 'Intermediate',
        total_spots INTEGER NOT NULL,
        spots_filled INTEGER NOT NULL DEFAULT 1,
        price_per_spot INTEGER NOT NULL,
        notes TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS match_participants (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        player_name TEXT NOT NULL,
        player_phone TEXT NOT NULL,
        spots_claimed INTEGER NOT NULL DEFAULT 1,
        amount_paid INTEGER NOT NULL,
        checkin_pin TEXT NOT NULL,
        joined_at TEXT NOT NULL,
        UNIQUE(match_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS payment_orders (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        amount_inr INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'INR',
        status TEXT NOT NULL DEFAULT 'created',
        provider TEXT NOT NULL DEFAULT 'standard_verified',
        payment_id TEXT DEFAULT '',
        captured_amount INTEGER NOT NULL DEFAULT 0,
        refund_id TEXT DEFAULT '',
        refund_status TEXT NOT NULL DEFAULT 'none',
        refund_amount INTEGER NOT NULL DEFAULT 0,
        payload_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS uploaded_media (
        id TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        data BLOB NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS meta_kv (
        k TEXT PRIMARY KEY,
        v TEXT NOT NULL
      );
    `);
    this._ensureMigrations();
  }

  _ensureMigrations() {
    const userCols = new Set(this.db.prepare("PRAGMA table_info('users')").all().map((c) => c.name));
    if (!userCols.has('account_status')) {
      this.db.exec("ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'");
    }
    if (!userCols.has('verification_status')) {
      this.db.exec("ALTER TABLE users ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'none'");
    }
    if (!userCols.has('business_name')) {
      this.db.exec("ALTER TABLE users ADD COLUMN business_name TEXT DEFAULT ''");
    }
    if (!userCols.has('business_city')) {
      this.db.exec("ALTER TABLE users ADD COLUMN business_city TEXT DEFAULT ''");
    }
    if (!userCols.has('license_number')) {
      this.db.exec("ALTER TABLE users ADD COLUMN license_number TEXT DEFAULT ''");
    }
    if (!userCols.has('verification_note')) {
      this.db.exec("ALTER TABLE users ADD COLUMN verification_note TEXT DEFAULT ''");
    }
    if (!userCols.has('email_verified')) {
      this.db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1');
    }
    if (!userCols.has('auth_provider')) {
      this.db.exec("ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'local'");
    }
    if (!userCols.has('google_sub')) {
      this.db.exec("ALTER TABLE users ADD COLUMN google_sub TEXT DEFAULT ''");
    }
    if (!userCols.has('has_local_password')) {
      this.db.exec('ALTER TABLE users ADD COLUMN has_local_password INTEGER NOT NULL DEFAULT 1');
    }
    if (!userCols.has('failed_login_attempts')) {
      this.db.exec('ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0');
    }
    if (!userCols.has('locked_until')) {
      this.db.exec('ALTER TABLE users ADD COLUMN locked_until INTEGER NOT NULL DEFAULT 0');
    }
    if (!userCols.has('last_login_at')) {
      this.db.exec("ALTER TABLE users ADD COLUMN last_login_at TEXT DEFAULT ''");
    }

    const resetCols = new Set(this.db.prepare("PRAGMA table_info('password_resets')").all().map((c) => c.name));
    if (!resetCols.has('attempts')) {
      this.db.exec('ALTER TABLE password_resets ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0');
    }

    const turfCols = new Set(this.db.prepare("PRAGMA table_info('turfs')").all().map((c) => c.name));
    if (!turfCols.has('owner_id')) {
      this.db.exec("ALTER TABLE turfs ADD COLUMN owner_id TEXT DEFAULT 'user-owner-vikram'");
    }
    if (!turfCols.has('moderation_status')) {
      this.db.exec("ALTER TABLE turfs ADD COLUMN moderation_status TEXT NOT NULL DEFAULT 'approved'");
    }
    if (!turfCols.has('gallery_json')) {
      this.db.exec("ALTER TABLE turfs ADD COLUMN gallery_json TEXT NOT NULL DEFAULT '[]'");
    }
    if (!turfCols.has('address')) {
      this.db.exec("ALTER TABLE turfs ADD COLUMN address TEXT DEFAULT ''");
    }
    if (!turfCols.has('map_url')) {
      this.db.exec("ALTER TABLE turfs ADD COLUMN map_url TEXT DEFAULT ''");
    }
    if (!turfCols.has('price_overrides_json')) {
      this.db.exec("ALTER TABLE turfs ADD COLUMN price_overrides_json TEXT NOT NULL DEFAULT '{}'");
    }
    if (!turfCols.has('is_archived')) {
      this.db.exec('ALTER TABLE turfs ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0');
    }

    const bookingCols = new Set(this.db.prepare("PRAGMA table_info('bookings')").all().map((c) => c.name));
    if (!bookingCols.has('gate_payment_method')) {
      this.db.exec("ALTER TABLE bookings ADD COLUMN gate_payment_method TEXT DEFAULT ''");
    }
    if (!bookingCols.has('platform_fee')) {
      this.db.exec('ALTER TABLE bookings ADD COLUMN platform_fee INTEGER NOT NULL DEFAULT 0');
    }
    if (!bookingCols.has('captured_amount')) {
      this.db.exec('ALTER TABLE bookings ADD COLUMN captured_amount INTEGER NOT NULL DEFAULT 0');
    }
    if (!bookingCols.has('refund_amount')) {
      this.db.exec('ALTER TABLE bookings ADD COLUMN refund_amount INTEGER NOT NULL DEFAULT 0');
    }
    if (!bookingCols.has('refund_id')) {
      this.db.exec("ALTER TABLE bookings ADD COLUMN refund_id TEXT DEFAULT ''");
    }
    if (!bookingCols.has('refund_status')) {
      this.db.exec("ALTER TABLE bookings ADD COLUMN refund_status TEXT NOT NULL DEFAULT 'none'");
    }
    if (!bookingCols.has('refund_policy')) {
      this.db.exec("ALTER TABLE bookings ADD COLUMN refund_policy TEXT DEFAULT ''");
    }
    if (!bookingCols.has('refund_note')) {
      this.db.exec("ALTER TABLE bookings ADD COLUMN refund_note TEXT DEFAULT ''");
    }
    if (!bookingCols.has('refunded_at')) {
      this.db.exec("ALTER TABLE bookings ADD COLUMN refunded_at TEXT DEFAULT ''");
    }

    const payCols = new Set(this.db.prepare("PRAGMA table_info('payment_orders')").all().map((c) => c.name));
    if (!payCols.has('payment_id')) {
      this.db.exec("ALTER TABLE payment_orders ADD COLUMN payment_id TEXT DEFAULT ''");
    }
    if (!payCols.has('captured_amount')) {
      this.db.exec('ALTER TABLE payment_orders ADD COLUMN captured_amount INTEGER NOT NULL DEFAULT 0');
    }
    if (!payCols.has('refund_id')) {
      this.db.exec("ALTER TABLE payment_orders ADD COLUMN refund_id TEXT DEFAULT ''");
    }
    if (!payCols.has('refund_status')) {
      this.db.exec("ALTER TABLE payment_orders ADD COLUMN refund_status TEXT NOT NULL DEFAULT 'none'");
    }
    if (!payCols.has('refund_amount')) {
      this.db.exec('ALTER TABLE payment_orders ADD COLUMN refund_amount INTEGER NOT NULL DEFAULT 0');
    }
    if (!payCols.has('updated_at')) {
      this.db.exec("ALTER TABLE payment_orders ADD COLUMN updated_at TEXT DEFAULT ''");
    }

    const reviewCols = new Set(this.db.prepare("PRAGMA table_info('reviews')").all().map((c) => c.name));
    if (!reviewCols.has('user_id')) {
      this.db.exec("ALTER TABLE reviews ADD COLUMN user_id TEXT DEFAULT ''");
    }
    if (!reviewCols.has('owner_reply')) {
      this.db.exec("ALTER TABLE reviews ADD COLUMN owner_reply TEXT DEFAULT ''");
    }
    if (!reviewCols.has('owner_reply_at')) {
      this.db.exec("ALTER TABLE reviews ADD COLUMN owner_reply_at TEXT DEFAULT ''");
    }
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn(this.db);
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch (_rollbackErr) {
        // Ignore rollback failure if connection closed
      }
      throw err;
    }
  }

  purgeExpiredHolds() {
    this.db.prepare('DELETE FROM slot_holds WHERE expires_at <= ?').run(Date.now());
  }

  close() {
    this.db.close();
  }
}

function mapTurfRow(row) {
  return {
    id: row.id,
    ownerId: row.owner_id || 'user-owner-vikram',
    name: row.name,
    sport: row.sport,
    category: row.category || undefined,
    neighborhood: row.neighborhood,
    city: row.city,
    surface: row.surface,
    certification: row.certification || undefined,
    dimensions: row.dimensions,
    capacity: row.capacity,
    defaultPlayers: row.default_players,
    lightingLux: row.lighting_lux,
    shockAbsorption: row.shock_absorption || undefined,
    parkingBays: row.parking_bays || undefined,
    baseRate: row.base_rate,
    primeRate: row.prime_rate,
    rating: row.rating,
    reviewCount: row.review_count,
    status: row.status,
    moderationStatus: row.moderation_status || 'approved',
    featured: Boolean(row.featured),
    vipEligible: Boolean(row.vip_eligible),
    image: row.image,
    gallery: JSON.parse(row.gallery_json || '[]'),
    address: row.address || '',
    mapUrl: row.map_url || '',
    priceOverrides: JSON.parse(row.price_overrides_json || '{}'),
    isArchived: Boolean(row.is_archived),
    amenities: JSON.parse(row.amenities_json || '[]'),
    rules: JSON.parse(row.rules_json || '[]'),
  };
}

function mapReviewRow(row) {
  return {
    id: row.id,
    turfId: row.turf_id,
    userId: row.user_id || undefined,
    author: row.author,
    rating: row.rating,
    comment: row.comment,
    ownerReply: row.owner_reply || '',
    ownerReplyAt: row.owner_reply_at || undefined,
    date: row.date,
  };
}

function mapBookingRow(row) {
  return {
    id: row.id,
    userId: row.user_id || undefined,
    seriesId: row.series_id || undefined,
    seriesIndex: row.series_index || undefined,
    seriesTotal: row.series_total || undefined,
    turfId: row.turf_id,
    turfName: row.turf_name,
    sport: row.sport,
    date: row.booking_date,
    hours: JSON.parse(row.hours_json || '[]'),
    playerName: row.player_name,
    playerPhone: row.player_phone,
    addOnIds: JSON.parse(row.addons_json || '[]'),
    promoCode: row.promo_code || '',
    vipMember: Boolean(row.vip_member),
    repeatWeeks: row.repeat_weeks,
    paymentMethod: row.payment_method,
    paymentMode: row.payment_mode,
    paymentOrderId: row.payment_order_id || undefined,
    paymentTxnId: row.payment_txn_id || undefined,
    slotSubtotal: row.slot_subtotal,
    addOnsTotal: row.addons_total,
    discountAmount: row.discount_amount,
    gstAmount: row.gst_amount,
    grandTotal: row.grand_total,
    payableNow: row.payable_now,
    balanceAtVenue: row.balance_at_venue,
    status: row.status,
    checkedIn: Boolean(row.checked_in),
    checkInPin: row.checkin_pin,
    source: row.source,
    customTag: row.custom_tag || '',
    gatePaymentMethod: row.gate_payment_method || '',
    platformFee: Number(row.platform_fee || 0),
    capturedAmount:
      Number(row.captured_amount || 0) > 0
        ? Number(row.captured_amount)
        : row.source === 'walk-in'
          ? 0
          : Number(row.payable_now || 0),
    refundAmount: Number(row.refund_amount || 0),
    refundId: row.refund_id || '',
    refundStatus: row.refund_status || 'none',
    refundPolicy: row.refund_policy || '',
    refundNote: row.refund_note || '',
    refundedAt: row.refunded_at || undefined,
    createdAt: row.created_at,
    cancelledAt: row.cancelled_at || undefined,
  };
}

function mapUserRow(row, includeSecrets) {
  if (!row) return null;
  const safe = {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    vipMember: Boolean(row.vip_member),
    favoriteSport: row.favorite_sport,
    accountStatus: row.account_status || 'active',
    verificationStatus: row.verification_status || 'none',
    businessName: row.business_name || '',
    businessCity: row.business_city || '',
    licenseNumber: row.license_number || '',
    verificationNote: row.verification_note || '',
    emailVerified: row.email_verified === undefined ? true : Boolean(row.email_verified),
    authProvider: row.auth_provider || 'local',
    hasLocalPassword: row.has_local_password === undefined ? true : Boolean(row.has_local_password),
    lastLoginAt: row.last_login_at || '',
    createdAt: row.created_at,
  };
  if (includeSecrets) {
    safe.salt = row.salt;
    safe.passwordHash = row.password_hash;
  }
  return safe;
}

module.exports = {
  TurfDb,
  mapTurfRow,
  mapBookingRow,
  mapUserRow,
  mapReviewRow,
};
