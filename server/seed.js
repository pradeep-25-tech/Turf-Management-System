/**
 * Idempotent SQLite Seeder & Standalone Accounts Config Sync Engine.
 * Reads account credentials from:
 *  1. options.accountsConfig (test fixtures)
 *  2. process.env.SEED_ACCOUNTS_JSON
 *  3. demo-accounts.local.json (gitignored local file)
 *  4. demo-accounts.example.json (template fallback; non-admin passwords randomized in production)
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const frontendSeed = require('../js/data/seed.js');
const format = require('../js/utils/format.js');
const { hashPasswordScrypt, verifyPasswordScrypt, sha256Hex } = require('./auth.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const LOCAL_ACCOUNTS_FILE = path.join(ROOT_DIR, 'demo-accounts.local.json');
const EXAMPLE_ACCOUNTS_FILE = path.join(ROOT_DIR, 'demo-accounts.example.json');

function normalizeAccountEntry(raw, fallbackDateIso) {
  return {
    id: String(raw.id || '').trim(),
    name: String(raw.name || 'TurfGrid User').trim(),
    email: String(raw.email || '').trim().toLowerCase(),
    phone: String(raw.phone || '9800000000').replace(/\D/g, '').slice(0, 10) || '9800000000',
    password: String(raw.password || ''),
    role: ['customer', 'player', 'owner', 'admin'].includes(raw.role) ? raw.role : 'customer',
    vipMember: Boolean(raw.vipMember),
    favoriteSport: String(raw.favoriteSport || 'Football'),
    accountStatus: raw.accountStatus === 'suspended' ? 'suspended' : 'active',
    verificationStatus: ['none', 'pending', 'verified', 'rejected'].includes(raw.verificationStatus)
      ? raw.verificationStatus
      : raw.role === 'owner'
        ? 'pending'
        : 'none',
    businessName: String(raw.businessName || '').trim(),
    businessCity: String(raw.businessCity || '').trim(),
    licenseNumber: String(raw.licenseNumber || '').trim(),
    verificationNote: String(raw.verificationNote || '').trim(),
    createdAt: String(raw.createdAt || `${fallbackDateIso || '2026-01-01'}T09:00:00`),
  };
}

function loadStarterAccountsConfig(options) {
  const opts = options || {};
  let rawList = null;
  let sourceLabel = 'none';
  let isExplicitOverride = false;

  if (Array.isArray(opts.accountsConfig)) {
    rawList = opts.accountsConfig;
    sourceLabel = 'test-fixture';
    isExplicitOverride = true;
  } else if (process.env.SEED_ACCOUNTS_JSON && !opts.ignoreLocalAccountsFile) {
    try {
      const parsed = JSON.parse(process.env.SEED_ACCOUNTS_JSON);
      rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.accounts) ? parsed.accounts : null;
      if (rawList) {
        sourceLabel = 'SEED_ACCOUNTS_JSON';
        isExplicitOverride = true;
      }
    } catch (err) {
      console.warn(`[Seed] Ignoring invalid SEED_ACCOUNTS_JSON: ${err.message}`);
    }
  }

  if (!rawList && !opts.ignoreLocalAccountsFile && fs.existsSync(LOCAL_ACCOUNTS_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(LOCAL_ACCOUNTS_FILE, 'utf8'));
    rawList = Array.isArray(parsed?.accounts) ? parsed.accounts : Array.isArray(parsed) ? parsed : [];
    sourceLabel = 'demo-accounts.local.json';
    isExplicitOverride = true;
  }

  if (!rawList && fs.existsSync(EXAMPLE_ACCOUNTS_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(EXAMPLE_ACCOUNTS_FILE, 'utf8'));
    rawList = Array.isArray(parsed?.accounts) ? parsed.accounts : Array.isArray(parsed) ? parsed : [];
    sourceLabel = 'demo-accounts.example.json';
    isExplicitOverride = false;
  }

  const todayIso = format.getTodayIso(opts.refDate);
  const accounts = (rawList || [])
    .map((entry) => normalizeAccountEntry(entry, todayIso))
    .filter((entry) => entry.id && entry.email);

  const hashPayload = JSON.stringify({
    sourceLabel,
    accounts,
    adminEmail: String(process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
    adminPasswordLen: String(process.env.ADMIN_PASSWORD || '').length,
  });

  return {
    accounts,
    sourceLabel,
    isExplicitOverride,
    configHash: sha256Hex(hashPayload),
  };
}

function resolveAccountPassword(account, cfgInfo, options) {
  const opts = options || {};
  const envAdminPw = String(process.env.ADMIN_PASSWORD || '');
  if (account.id === 'user-admin-platform' && envAdminPw.length >= 8) {
    return envAdminPw;
  }
  const keepStarter =
    process.env.NODE_ENV !== 'production' ||
    process.env.KEEP_STARTER_PASSWORDS === 'true' ||
    process.env.KEEP_DEMO_PASSWORDS === 'true' ||
    (cfgInfo.isExplicitOverride && !opts.forceRandomizeFallback);

  if (account.id !== 'user-admin-platform' && !keepStarter) {
    return crypto.randomBytes(18).toString('hex');
  }
  if (account.password && account.password.length >= 8) {
    return account.password;
  }
  return crypto.randomBytes(18).toString('hex');
}

function syncProductionAdminCredentials(db) {
  const adminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPw = String(process.env.ADMIN_PASSWORD || '');
  if (!adminEmail && !adminPw) return;

  const existing = db.prepare("SELECT id, email FROM users WHERE id = 'user-admin-platform'").get();
  if (!existing) return;

  if (adminEmail && adminEmail !== existing.email) {
    const conflict = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(adminEmail, existing.id);
    if (!conflict) {
      db.prepare('UPDATE users SET email = ? WHERE id = ?').run(adminEmail, existing.id);
    }
  }
  if (adminPw && adminPw.length >= 8) {
    const { salt, hash } = hashPasswordScrypt(adminPw);
    db.prepare('UPDATE users SET salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, existing.id);
  }
}

function syncStarterAccounts(turfDb, options) {
  const db = turfDb.db;
  const opts = options || {};
  const cfg = loadStarterAccountsConfig(opts);
  const envAdminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const metaRow = db.prepare("SELECT v FROM meta_kv WHERE k = 'starter_accounts_sha256'").get();

  if (!opts.force && metaRow && metaRow.v === cfg.configHash) {
    syncProductionAdminCredentials(db);
    return { syncedCount: 0, skippedUnchanged: true, sourceLabel: cfg.sourceLabel, summary: [] };
  }

  const summary = [];
  turfDb.transaction(() => {
    const insertUser = db.prepare(`
      INSERT INTO users (
        id, name, email, phone, role, vip_member, favorite_sport,
        account_status, verification_status, business_name, business_city, license_number, verification_note,
        salt, password_hash, email_verified, auth_provider, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'local', ?)
    `);

    for (const acc of cfg.accounts) {
      const targetEmail = acc.id === 'user-admin-platform' && envAdminEmail ? envAdminEmail : acc.email;
      const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(acc.id);
      const pw = resolveAccountPassword(acc, cfg, opts);

      if (!existing) {
        const emailConflict = db.prepare('SELECT id FROM users WHERE email = ?').get(targetEmail);
        if (emailConflict) continue;
        const { salt, hash } = hashPasswordScrypt(pw);
        insertUser.run(
          acc.id,
          acc.name,
          targetEmail,
          acc.phone,
          acc.role,
          acc.vipMember ? 1 : 0,
          acc.favoriteSport,
          acc.accountStatus,
          acc.verificationStatus,
          acc.businessName,
          acc.businessCity,
          acc.licenseNumber,
          acc.verificationNote,
          salt,
          hash,
          acc.createdAt
        );
        summary.push({ id: acc.id, name: acc.name, email: targetEmail, role: acc.role });
        continue;
      }

      const emailConflict = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(targetEmail, acc.id);
      const finalEmail = emailConflict ? existing.email : targetEmail;
      const emailChanged = finalEmail !== existing.email;

      let nextSalt = existing.salt;
      let nextHash = existing.password_hash;
      let passwordChanged = false;
      if (acc.password && !verifyPasswordScrypt(pw, existing.salt, existing.password_hash)) {
        const pair = hashPasswordScrypt(pw);
        nextSalt = pair.salt;
        nextHash = pair.hash;
        passwordChanged = true;
      }

      db.prepare(`
        UPDATE users SET
          name = ?,
          email = ?,
          phone = ?,
          role = ?,
          vip_member = ?,
          favorite_sport = ?,
          account_status = ?,
          verification_status = ?,
          business_name = ?,
          business_city = ?,
          license_number = ?,
          verification_note = ?,
          salt = ?,
          password_hash = ?
        WHERE id = ?
      `).run(
        acc.name,
        finalEmail,
        acc.phone,
        acc.role,
        acc.vipMember ? 1 : 0,
        acc.favoriteSport,
        acc.accountStatus,
        acc.verificationStatus,
        acc.businessName,
        acc.businessCity,
        acc.licenseNumber,
        acc.verificationNote,
        nextSalt,
        nextHash,
        acc.id
      );

      if (emailChanged || passwordChanged) {
        db.prepare("UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at = ''").run(
          new Date().toISOString(),
          acc.id
        );
      }

      summary.push({ id: acc.id, name: acc.name, email: finalEmail, role: acc.role });
    }

    syncProductionAdminCredentials(db);
    db.prepare("INSERT OR REPLACE INTO meta_kv (k, v) VALUES ('starter_accounts_sha256', ?)").run(cfg.configHash);
  });

  return {
    syncedCount: summary.length,
    skippedUnchanged: false,
    sourceLabel: cfg.sourceLabel,
    summary,
  };
}

function seedDatabaseIfEmpty(turfDb, refDate, options) {
  const db = turfDb.db;
  const opts = options || {};
  const existingUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
  if (existingUsers.cnt > 0) {
    const hasAdmin = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'").get().cnt > 0;
    const hasLegacySport = db
      .prepare("SELECT COUNT(*) AS cnt FROM turfs WHERE sport IN ('7v7 Football', '5v5 Football', '11v11 Football', 'Futsal', 'Box Cricket', 'Padel', 'Pickleball', 'Lawn Tennis', '3x3 Basketball')")
      .get().cnt > 0;
    if (hasAdmin && !hasLegacySport) {
      syncStarterAccounts(turfDb, { ...opts, force: Boolean(opts.forceSyncAccounts) });
      const promoCnt = db.prepare('SELECT COUNT(*) AS cnt FROM promo_codes').get().cnt;
      if (promoCnt === 0) {
        const insPromo = db.prepare(
          'INSERT OR IGNORE INTO promo_codes (code, promo_type, value, max_discount, min_subtotal, label, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
        );
        for (const [code, meta] of Object.entries(frontendSeed.PROMO_CODES || {})) {
          insPromo.run(code, meta.type || 'percent', meta.value, meta.maxDiscount, meta.minSubtotal || 0, meta.label || '');
        }
      }
      db.prepare("INSERT OR IGNORE INTO platform_settings (id, commission_pct, currency) VALUES ('default', 10, 'INR')").run();
      return false;
    }
    return resetDatabase(turfDb, refDate, opts);
  }

  const cfg = loadStarterAccountsConfig({ ...opts, refDate });
  const initial = frontendSeed.createInitialSeed(refDate, { users: cfg.accounts });
  const today = format.getTodayIso(refDate);
  const tomorrow = format.addDaysIso(today, 1);

  const envAdminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const envAdminPassword = String(process.env.ADMIN_PASSWORD || '');
  if (process.env.NODE_ENV === 'production' && !envAdminPassword) {
    console.warn('[Security] ADMIN_PASSWORD env var is not set; using configured admin starter password until updated.');
  }

  turfDb.transaction(() => {
    const insertUser = db.prepare(`
      INSERT INTO users (
        id, name, email, phone, role, vip_member, favorite_sport,
        account_status, verification_status, business_name, business_city, license_number, verification_note,
        salt, password_hash, email_verified, auth_provider, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'local', ?)
    `);
    for (const acc of cfg.accounts) {
      const resolvedEmail = acc.id === 'user-admin-platform' && envAdminEmail ? envAdminEmail : acc.email;
      const pw = resolveAccountPassword(acc, cfg, opts);
      const { salt, hash } = hashPasswordScrypt(pw);
      insertUser.run(
        acc.id,
        acc.name,
        resolvedEmail,
        acc.phone,
        acc.role,
        acc.vipMember ? 1 : 0,
        acc.favoriteSport,
        acc.accountStatus,
        acc.verificationStatus,
        acc.businessName,
        acc.businessCity,
        acc.licenseNumber,
        acc.verificationNote,
        salt,
        hash,
        acc.createdAt
      );
    }

    db.prepare("INSERT OR REPLACE INTO meta_kv (k, v) VALUES ('starter_accounts_sha256', ?)").run(cfg.configHash);

    const insertTurf = db.prepare(`
      INSERT INTO turfs (
        id, owner_id, name, sport, category, neighborhood, city, surface, certification, dimensions, capacity,
        default_players, lighting_lux, shock_absorption, parking_bays, base_rate, prime_rate, rating,
        review_count, status, moderation_status, featured, vip_eligible, image, gallery_json, address, map_url,
        price_overrides_json, is_archived, amenities_json, rules_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const t of initial.turfs) {
      const addr = t.address || `${t.neighborhood}, ${t.city}`;
      const mUrl = t.mapUrl || `https://maps.google.com/?q=${encodeURIComponent(`${t.name}, ${t.neighborhood}, ${t.city}`)}`;
      insertTurf.run(
        t.id,
        t.ownerId || 'user-owner-vikram',
        t.name,
        t.sport,
        t.category || frontendSeed.getCategoryForSport(t.sport, initial.categories),
        t.neighborhood,
        t.city,
        t.surface,
        t.certification || null,
        t.dimensions,
        t.capacity,
        t.defaultPlayers || 14,
        t.lightingLux,
        t.shockAbsorption || null,
        t.parkingBays || null,
        t.baseRate,
        t.primeRate,
        t.rating,
        t.reviewCount,
        t.status,
        t.moderationStatus || 'approved',
        t.featured ? 1 : 0,
        t.vipEligible !== false ? 1 : 0,
        t.image,
        JSON.stringify(Array.isArray(t.gallery) && t.gallery.length ? t.gallery : [t.image]),
        addr,
        mUrl,
        JSON.stringify(t.priceOverrides || {}),
        0,
        JSON.stringify(t.amenities || []),
        JSON.stringify(t.rules || [])
      );
    }

    const insPromo = db.prepare(
      'INSERT OR IGNORE INTO promo_codes (code, promo_type, value, max_discount, min_subtotal, label, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
    );
    for (const [code, meta] of Object.entries(frontendSeed.PROMO_CODES || {})) {
      insPromo.run(code, meta.type || 'percent', meta.value, meta.maxDiscount, meta.minSubtotal || 0, meta.label || '');
    }
    db.prepare("INSERT OR IGNORE INTO platform_settings (id, commission_pct, currency) VALUES ('default', 10, 'INR')").run();

    db.prepare('INSERT INTO categories_store (id, data_json) VALUES (?, ?)').run(
      'default',
      JSON.stringify(initial.categories)
    );

    const insertAddon = db.prepare(`
      INSERT INTO addons (id, category_id, name, price, sports_json) VALUES (?, ?, ?, ?, ?)
    `);
    for (const a of initial.addons) {
      insertAddon.run(a.id, a.categoryId, a.name, a.price, JSON.stringify(a.sports || ['all']));
    }

    const insertBooking = db.prepare(`
      INSERT INTO bookings (
        id, user_id, series_id, series_index, series_total, turf_id, turf_name, sport, booking_date,
        hours_json, player_name, player_phone, addons_json, promo_code, vip_member, repeat_weeks,
        payment_method, payment_mode, payment_order_id, payment_txn_id, slot_subtotal, addons_total,
        discount_amount, gst_amount, grand_total, payable_now, balance_at_venue, status, checked_in,
        checkin_pin, source, custom_tag, created_at, cancelled_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertSlotLock = db.prepare(`
      INSERT OR IGNORE INTO booking_slots (turf_id, slot_date, slot_hour, booking_id) VALUES (?, ?, ?, ?)
    `);

    for (const b of initial.bookings) {
      insertBooking.run(
        b.id,
        b.userId || null,
        b.seriesId || null,
        b.seriesIndex || null,
        b.seriesTotal || null,
        b.turfId,
        b.turfName,
        b.sport,
        b.date,
        JSON.stringify(b.hours),
        b.playerName,
        b.playerPhone,
        JSON.stringify(b.addOnIds || []),
        b.promoCode || '',
        b.vipMember ? 1 : 0,
        b.repeatWeeks || 1,
        b.paymentMethod || 'UPI',
        b.paymentMode || 'full',
        null,
        null,
        b.slotSubtotal,
        b.addOnsTotal,
        b.discountAmount,
        b.gstAmount,
        b.grandTotal,
        b.payableNow,
        b.balanceAtVenue,
        b.status,
        b.checkedIn ? 1 : 0,
        b.checkInPin,
        b.source || 'online',
        b.customTag || '',
        b.createdAt,
        b.cancelledAt || null
      );

      if (b.status !== 'cancelled') {
        for (const h of b.hours) {
          insertSlotLock.run(b.turfId, b.date, Number(h), b.id);
        }
      }
    }

    const insertBlock = db.prepare(`
      INSERT OR IGNORE INTO blocked_slots (turf_id, slot_date, slot_hour, id, reason) VALUES (?, ?, ?, ?, ?)
    `);
    for (const blk of initial.blockedSlots) {
      insertBlock.run(blk.turfId, blk.date, Number(blk.hour), blk.id, blk.reason);
    }

    const insertReview = db.prepare(`
      INSERT INTO reviews (id, turf_id, author, rating, comment, date) VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const rev of initial.reviews) {
      insertReview.run(rev.id, rev.turfId, rev.author, rev.rating, rev.comment, rev.date);
    }

    const insertFav = db.prepare('INSERT OR IGNORE INTO favorites (user_id, turf_id) VALUES (?, ?)');
    for (const favTurfId of initial.favorites || []) {
      insertFav.run('user-player-aarav', favTurfId);
    }

    const accById = new Map(cfg.accounts.map((u) => [u.id, u]));
    const firstPlayer = accById.get('user-player-aarav');
    const secondPlayer = accById.get('user-vip-meera');

    db.prepare(`
      INSERT INTO open_matches (
        id, booking_id, turf_id, captain_id, captain_name, sport, match_date, hours_json,
        skill_level, total_spots, spots_filled, price_per_spot, notes, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'MATCH-8101',
      'TG-2026-4108',
      'turf-apex-football',
      'user-player-aarav',
      firstPlayer ? firstPlayer.name : 'Squad Captain',
      'Football',
      today,
      JSON.stringify([19, 20]),
      'Intermediate',
      14,
      11,
      340,
      'Friendly floodlit Football match. Need 3 midfield/defense players; bibs & match ball included.',
      'open',
      new Date().toISOString()
    );

    db.prepare(`
      INSERT INTO open_matches (
        id, booking_id, turf_id, captain_id, captain_name, sport, match_date, hours_json,
        skill_level, total_spots, spots_filled, price_per_spot, notes, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'MATCH-8102',
      'TG-2026-4192',
      'turf-strikezone-cricket',
      'user-vip-meera',
      secondPlayer ? secondPlayer.name : 'Cricket Captain',
      'Cricket',
      tomorrow,
      JSON.stringify([18, 19]),
      'Casual',
      16,
      12,
      210,
      'Evening Cricket cage friendly match. Bats and balls ready on pitch.',
      'open',
      new Date().toISOString()
    );
  });

  return true;
}

function resetDatabase(turfDb, refDate, options) {
  const db = turfDb.db;
  turfDb.transaction(() => {
    const tables = [
      'meta_kv',
      'uploaded_media',
      'support_tickets',
      'audit_logs',
      'promo_codes',
      'platform_settings',
      'match_participants',
      'open_matches',
      'notifications',
      'slot_waitlist',
      'payment_orders',
      'slot_holds',
      'booking_slots',
      'blocked_slots',
      'bookings',
      'reviews',
      'favorites',
      'addons',
      'categories_store',
      'turfs',
      'email_verifications',
      'auth_sessions',
      'password_resets',
      'users',
    ];
    for (const tbl of tables) {
      db.exec(`DELETE FROM ${tbl};`);
    }
  });
  return seedDatabaseIfEmpty(turfDb, refDate, options);
}

module.exports = {
  loadStarterAccountsConfig,
  syncStarterAccounts,
  seedDatabaseIfEmpty,
  resetDatabase,
};
