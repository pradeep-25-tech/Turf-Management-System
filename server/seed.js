/**
 * Idempotent SQLite Seeder reusing the 10-Sport Catalog, Users, Bookings & Open Matches.
 */
'use strict';

const crypto = require('node:crypto');
const frontendSeed = require('../js/data/seed.js');
const format = require('../js/utils/format.js');
const { hashPasswordScrypt } = require('./auth.js');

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

function seedDatabaseIfEmpty(turfDb, refDate) {
  const db = turfDb.db;
  const existingUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
  if (existingUsers.cnt > 0) {
    const hasAdmin = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'").get().cnt > 0;
    const hasLegacySport = db
      .prepare("SELECT COUNT(*) AS cnt FROM turfs WHERE sport IN ('7v7 Football', '5v5 Football', '11v11 Football', 'Futsal', 'Box Cricket', 'Padel', 'Pickleball', 'Lawn Tennis', '3x3 Basketball')")
      .get().cnt > 0;
    if (hasAdmin && !hasLegacySport) {
      syncProductionAdminCredentials(db);
      // Backfill promo codes & platform settings if upgrading existing DB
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
    return resetDatabase(turfDb, refDate);
  }

  const initial = frontendSeed.createInitialSeed(refDate);
  const today = format.getTodayIso(refDate);
  const tomorrow = format.addDaysIso(today, 1);

  const envAdminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const envAdminPassword = String(process.env.ADMIN_PASSWORD || '');
  if (process.env.NODE_ENV === 'production' && !envAdminPassword) {
    console.warn('[Security] ADMIN_PASSWORD env var is not set; using default seeded admin password until updated.');
  }

  const keepDemoPasswords = process.env.NODE_ENV !== 'production' || process.env.KEEP_DEMO_PASSWORDS === 'true';
  const randDemoPw = () => crypto.randomBytes(18).toString('hex');

  const demoPasswords = {
    'user-player-aarav': keepDemoPasswords ? 'Player@123' : randDemoPw(),
    'user-vip-meera': keepDemoPasswords ? 'Vip@1234' : randDemoPw(),
    'user-owner-vikram': keepDemoPasswords ? 'Owner@123' : randDemoPw(),
    'user-owner-ananya': keepDemoPasswords ? 'Owner@123' : randDemoPw(),
    'user-owner-kabir': keepDemoPasswords ? 'Owner@123' : randDemoPw(),
    'user-admin-platform': envAdminPassword && envAdminPassword.length >= 8 ? envAdminPassword : 'Admin@123',
  };

  turfDb.transaction(() => {
    const insertUser = db.prepare(`
      INSERT INTO users (
        id, name, email, phone, role, vip_member, favorite_sport,
        account_status, verification_status, business_name, business_city, license_number, verification_note,
        salt, password_hash, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const u of initial.users) {
      const resolvedEmail = u.id === 'user-admin-platform' && envAdminEmail ? envAdminEmail : u.email.toLowerCase();
      const pw = demoPasswords[u.id] || 'Player@123';
      const { salt, hash } = hashPasswordScrypt(pw);
      insertUser.run(
        u.id,
        u.name,
        resolvedEmail,
        u.phone,
        u.role,
        u.vipMember ? 1 : 0,
        u.favoriteSport || 'Football',
        u.accountStatus || 'active',
        u.verificationStatus || 'none',
        u.businessName || '',
        u.businessCity || '',
        u.licenseNumber || '',
        u.verificationNote || '',
        salt,
        hash,
        u.createdAt
      );
    }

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

    // Seed 2 Open Community Matches for Track 2 Matchmaking Lobby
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
      'Aarav Mehta',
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
      'Meera Joshi',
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

function resetDatabase(turfDb, refDate) {
  const db = turfDb.db;
  turfDb.transaction(() => {
    const tables = [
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
  return seedDatabaseIfEmpty(turfDb, refDate);
}

module.exports = {
  seedDatabaseIfEmpty,
  resetDatabase,
};
