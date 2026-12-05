/**
 * Automated Unit Tests for TurfGrid (7 Sports, 3-Role RBAC, VIP Pricing, Recurring Series, Auth & Multi-Owner Isolation).
 * Run with: node --test tests/unit.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const nodeCrypto = require('node:crypto');

const format = require('../js/utils/format.js');
const cryptoMod = require('../js/utils/crypto.js');
const icons = require('../js/utils/icons.js');
const dom = require('../js/utils/dom.js');
const seed = require('../js/data/seed.js');
const pricing = require('../js/services/pricing.js');
const { LocalStorageAdapter, STORAGE_KEY, LEGACY_V1_KEY } = require('../js/services/storage-adapter.js');
const { createAuthService } = require('../js/services/auth.js');
const { createServices } = require('../js/services/api.js');

function createMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

function createFixtureUsers() {
  return [
    {
      id: 'user-player-aarav',
      name: 'Aarav Mehta',
      email: 'aarav@turfgrid.in',
      phone: '9876543210',
      password: 'Player@123',
      role: 'customer',
      vipMember: false,
      favoriteSport: 'Football',
      accountStatus: 'active',
      verificationStatus: 'none',
    },
    {
      id: 'user-vip-meera',
      name: 'Meera Joshi',
      email: 'meera.vip@turfgrid.in',
      phone: '9764112200',
      password: 'Vip@1234',
      role: 'customer',
      vipMember: true,
      favoriteSport: 'Badminton',
      accountStatus: 'active',
      verificationStatus: 'none',
    },
    {
      id: 'user-owner-vikram',
      name: 'Vikramaditya Singh',
      email: 'owner@turfgrid.in',
      phone: '9800011122',
      password: 'Owner@123',
      role: 'owner',
      vipMember: false,
      favoriteSport: 'Football',
      accountStatus: 'active',
      verificationStatus: 'verified',
      businessName: 'Apex Sports Ventures',
      businessCity: 'Bengaluru',
      licenseNumber: 'KA-TURF-2026-8841',
    },
    {
      id: 'user-owner-ananya',
      name: 'Neha Deshmukh',
      email: 'neha.owner@turfgrid.in',
      phone: '9811122334',
      password: 'Owner@123',
      role: 'owner',
      vipMember: false,
      favoriteSport: 'Badminton',
      accountStatus: 'active',
      verificationStatus: 'verified',
      businessName: 'Deccan Athletic Collective',
      businessCity: 'Hyderabad',
      licenseNumber: 'TS-SPORT-2026-4410',
    },
    {
      id: 'user-owner-kabir',
      name: 'Kabir Malhotra',
      email: 'kabir.pending@turfgrid.in',
      phone: '9833344556',
      password: 'Owner@123',
      role: 'owner',
      vipMember: false,
      favoriteSport: 'Kabaddi',
      accountStatus: 'active',
      verificationStatus: 'pending',
      businessName: 'Metro Arena Partners',
      businessCity: 'Mumbai',
      licenseNumber: 'MH-CLUB-2026-9912',
    },
    {
      id: 'user-admin-platform',
      name: 'Siddharth Rao (Platform Admin)',
      email: 'admin@turfgrid.in',
      phone: '9900099000',
      password: 'Admin@123',
      role: 'admin',
      vipMember: false,
      favoriteSport: 'Football',
      accountStatus: 'active',
      verificationStatus: 'verified',
      businessName: 'TurfGrid Platform Operations',
      businessCity: 'Bengaluru',
      licenseNumber: 'PLATFORM-ROOT',
    },
  ];
}

function buildTestHarness(refDate) {
  const local = createMockStorage();
  const session = createMockStorage();
  const fixtureOpts = { users: createFixtureUsers() };
  const adapter = new LocalStorageAdapter(local, fixtureOpts);
  const freshSeed = seed.createInitialSeed(refDate, fixtureOpts);
  local.setItem(STORAGE_KEY, JSON.stringify(freshSeed));
  const authService = createAuthService(adapter, { local, session });
  return { local, session, adapter, authService, ...createServices(adapter) };
}

test('crypto.sha256Hex matches Node built-in FIPS 180-4 SHA-256 across ASCII and Unicode', () => {
  const samples = ['', 'abc', 'turfgrid:seed_salt_aarav1:Player@123', 'TurfGrid-₹-⚽-2026'];
  for (const s of samples) {
    const expected = nodeCrypto.createHash('sha256').update(s, 'utf8').digest('hex');
    assert.equal(cryptoMod.sha256Hex(s), expected);
  }
});

test('catalog covers strictly the 7 sports with bespoke SVG icons, court blueprints, and zero public browser passwords', () => {
  const ref = new Date(2026, 10, 27, 9, 0, 0);
  const publicSeed = seed.createInitialSeed(ref);
  assert.equal(publicSeed.users.length, 0);

  const initial = seed.createInitialSeed(ref, { users: createFixtureUsers() });
  const expectedSports = ['Football', 'Cricket', 'Badminton', 'Tennis', 'Basketball', 'Volleyball', 'Kabaddi'];
  assert.equal(seed.SPORTS_CATALOG.length, 7);
  assert.deepEqual(
    seed.SPORTS_CATALOG.map((s) => s.name),
    expectedSports
  );
  assert.equal(initial.turfs.length, 11);
  assert.equal(initial.users.length, 6);
  assert.match(format.formatDateShort('2026-11-27', ref), /^Today,/);
  assert.equal(format.formatDateShort('2026-11-28', ref), '28 Nov');

  const seededSports = new Set(initial.turfs.map((t) => t.sport));
  for (const sportEntry of seed.SPORTS_CATALOG) {
    assert.ok(seededSports.has(sportEntry.name), `Missing seeded arena for ${sportEntry.name}`);
    const iconSvg = icons.getSportIcon(sportEntry.name, 16);
    assert.match(iconSvg, /^<svg/);
  }

  for (const turf of initial.turfs) {
    const pitchSvg = dom.renderPitchSvg(turf);
    assert.match(pitchSvg, /<svg/);
  }
});

test('pricing tiers and dynamic hourly rates calculate accurately', () => {
  const turf = { baseRate: 1200, primeRate: 1650 };
  assert.equal(pricing.getSlotTier(7).id, 'offPeak');
  assert.equal(pricing.getSlotPrice(turf, 7), 1020);
  assert.equal(pricing.getSlotTier(14).id, 'standard');
  assert.equal(pricing.getSlotPrice(turf, 14), 1200);
  assert.equal(pricing.getSlotTier(20).id, 'prime');
  assert.equal(pricing.getSlotPrice(turf, 20), 1650);
});

test('calculateQuote applies add-ons, capped promo codes, 5% GST, and 30% advance split', () => {
  const turf = { baseRate: 1800, primeRate: 2400, defaultPlayers: 14 };
  const quote = pricing.calculateQuote({
    turf,
    hours: [19, 20],
    addOnIds: ['addon-football-bibs'],
    allAddOns: seed.ADDONS,
    promoCode: 'FIRSTKICK',
    promoCatalog: seed.PROMO_CODES,
    paymentMode: 'advance',
  });

  assert.equal(quote.slotSubtotal, 4800);
  assert.equal(quote.addOnsTotal, 150);
  assert.equal(quote.discountAmount, 500);
  assert.equal(quote.gstAmount, Math.round(4450 * 0.05));
  assert.equal(quote.grandTotal, 4673);
  assert.equal(quote.payableNow + quote.balanceAtVenue, quote.grandTotal);
  assert.equal(quote.payableNow, Math.ceil((4673 * 0.3) / 10) * 10);
});

test('calculateQuote computes Black VIP (-12%), 4-week series (-10%), and per-player split', () => {
  const turf = { baseRate: 1000, primeRate: 1500, defaultPlayers: 10 };
  const quote = pricing.calculateQuote({
    turf,
    hours: [14],
    addOnIds: [],
    allAddOns: seed.ADDONS,
    promoCode: '',
    promoCatalog: seed.PROMO_CODES,
    paymentMode: 'full',
    vipMember: true,
    repeatWeeks: 4,
    playerCount: 10,
  });

  assert.equal(quote.slotSubtotal, 4000);
  assert.equal(quote.vipDiscount, 480);
  assert.equal(quote.seriesDiscount, 352);
  assert.equal(quote.discountAmount, 832);
  assert.equal(quote.gstAmount, Math.round(3168 * 0.05));
  assert.equal(quote.grandTotal, 3326);
  assert.equal(quote.perSessionPerPlayer, Math.ceil(3326 / 4 / 10));
});

test('buildSlotMatrix marks past, booked, blocked, and available slots accurately', () => {
  const refNow = new Date(2026, 10, 27, 13, 30, 0);
  const today = format.getTodayIso(refNow);
  const turf = { id: 't1', baseRate: 1000, primeRate: 1400, status: 'active' };

  const matrix = pricing.buildSlotMatrix(
    turf,
    today,
    [{ id: 'b1', turfId: 't1', date: today, hours: [18], status: 'confirmed' }],
    [{ id: 'blk1', turfId: 't1', date: today, hour: 19, reason: 'Maintenance' }],
    refNow
  );

  assert.equal(matrix.find((s) => s.hour === 13).status, 'past');
  assert.equal(matrix.find((s) => s.hour === 14).status, 'available');
  assert.equal(matrix.find((s) => s.hour === 18).status, 'booked');
  assert.equal(matrix.find((s) => s.hour === 19).status, 'blocked');
});

test('BookingService creates booking, rejects double-booking, reschedules atomically, and releases cancelled slots', async () => {
  const refNow = new Date(2026, 10, 27, 9, 0, 0);
  const today = format.getTodayIso(refNow);
  const tomorrow = format.addDaysIso(today, 1);
  const services = buildTestHarness(refNow);

  const { booking } = await services.BookingService.createBooking(
    {
      turfId: 'turf-grandslam-tennis',
      date: tomorrow,
      hours: [16, 17],
      playerName: 'Test Customer',
      playerPhone: '9876543210',
      promoCode: 'NIGHTMATCH',
      paymentMode: 'full',
    },
    refNow
  );

  assert.ok(booking.id.startsWith('TG-'));
  assert.equal(booking.status, 'confirmed');

  await assert.rejects(
    () =>
      services.BookingService.createBooking(
        {
          turfId: 'turf-grandslam-tennis',
          date: tomorrow,
          hours: [17],
          playerName: 'Other Customer',
          playerPhone: '9123456789',
        },
        refNow
      ),
    /unavailable/i
  );

  await assert.rejects(
    () => services.BookingService.rescheduleBooking(booking.id, tomorrow, [25], refNow),
    /unavailable/i
  );

  const moved = await services.BookingService.rescheduleBooking(booking.id, tomorrow, [17, 18], refNow);
  assert.deepEqual(moved.hours, [17, 18]);

  const matrixAfterMove = await services.BookingService.getDayMatrix('turf-grandslam-tennis', tomorrow, null, refNow);
  assert.equal(matrixAfterMove.find((s) => s.hour === 16).status, 'available');
  assert.equal(matrixAfterMove.find((s) => s.hour === 18).status, 'booked');

  await services.BookingService.cancelBooking(booking.id, undefined, refNow);
  const matrixAfterCancel = await services.BookingService.getDayMatrix('turf-grandslam-tennis', tomorrow, null, refNow);
  assert.equal(matrixAfterCancel.find((s) => s.hour === 17).status, 'available');
  assert.equal(matrixAfterCancel.find((s) => s.hour === 18).status, 'available');
});

test('BookingService.createRecurringSeries locks 4 weeks atomically and rolls back on conflict', async () => {
  const refNow = new Date(2026, 10, 27, 9, 0, 0);
  const today = format.getTodayIso(refNow);
  const tomorrow = format.addDaysIso(today, 1);
  const week3Date = format.addDaysIso(tomorrow, 14);
  const services = buildTestHarness(refNow);

  await services.BookingService.createBooking(
    {
      turfId: 'turf-hoops-basketball',
      date: week3Date,
      hours: [19],
      playerName: 'Blocker Customer',
      playerPhone: '9000011111',
    },
    refNow
  );

  await assert.rejects(
    () =>
      services.BookingService.createRecurringSeries(
        {
          turfId: 'turf-hoops-basketball',
          date: tomorrow,
          hours: [19],
          repeatWeeks: 4,
          playerName: 'Series Captain',
          playerPhone: '9888877777',
          vipMember: true,
        },
        refNow
      ),
    /unavailable/i
  );

  const tomorrowMatrix = await services.BookingService.getDayMatrix('turf-hoops-basketball', tomorrow, null, refNow);
  assert.equal(tomorrowMatrix.find((s) => s.hour === 19).status, 'available');

  const seriesRes = await services.BookingService.createRecurringSeries(
    {
      turfId: 'turf-hoops-basketball',
      date: tomorrow,
      hours: [20],
      repeatWeeks: 4,
      playerName: 'Series Captain',
      playerPhone: '9888877777',
      vipMember: true,
    },
    refNow
  );
  assert.equal(seriesRes.bookings.length, 4);
  assert.equal(seriesRes.bookings[0].seriesTotal, 4);
  assert.equal(
    seriesRes.bookings.reduce((s, b) => s + b.grandTotal, 0),
    seriesRes.quote.grandTotal
  );
});

test('AuthService supports Customer Sign Up, Open Owner Business Application (pending verification), Sign In & Sign Out', async () => {
  const { authService, local, session } = buildTestHarness(new Date(2026, 10, 27, 9, 0, 0));

  const aarav = await authService.signIn({
    email: 'AARAV@TURFGRID.IN',
    password: 'Player@123',
    rememberMe: true,
  });
  assert.equal(aarav.role, 'customer');
  assert.equal(aarav.passwordHash, undefined);
  assert.equal(aarav.salt, undefined);
  assert.ok(local.getItem('turfgrid_v2_session'));

  const restored = await authService.getSessionUser();
  assert.equal(restored.email, 'aarav@turfgrid.in');

  await assert.rejects(
    () => authService.signIn({ email: 'aarav@turfgrid.in', password: 'WrongPassword1' }),
    /Invalid email or password/i
  );

  await authService.signOut();
  assert.equal(await authService.getSessionUser(), null);

  await assert.rejects(
    () =>
      authService.signUp({
        name: 'New Customer',
        email: 'new@turfgrid.in',
        phone: '9988776655',
        password: 'short',
      }),
    /at least 8 characters/i
  );

  // Owner application without businessName rejected cleanly
  await assert.rejects(
    () =>
      authService.signUp({
        name: 'Unnamed Owner',
        email: 'unnamed@turfgrid.in',
        phone: '9988776655',
        password: 'Strong123',
        role: 'owner',
        businessName: '',
      }),
    /business or turf complex name/i
  );

  // Valid customer signup with rememberMe=false writes to sessionStorage
  const newUser = await authService.signUp({
    name: 'Priya Sharma',
    email: 'priya@turfgrid.in',
    phone: '9988776655',
    password: 'PriyaPass99',
    rememberMe: false,
  });
  assert.equal(newUser.role, 'customer');
  assert.ok(session.getItem('turfgrid_v2_session'));

  // Duplicate email rejected
  await assert.rejects(
    () =>
      authService.signUp({
        name: 'Priya Clone',
        email: 'priya@turfgrid.in',
        phone: '9988776655',
        password: 'PriyaPass99',
      }),
    /already exists/i
  );

  // Valid open Turf Owner application starts as verificationStatus='pending' (no invite code)
  const newOwner = await authService.signUp({
    name: 'Partner Club',
    email: 'partner@turfgrid.in',
    phone: '9111222333',
    password: 'OwnerPass99',
    role: 'owner',
    businessName: 'Deccan Sports Arena',
    businessCity: 'Pune',
    licenseNumber: 'MH-TRG-401',
  });
  assert.equal(newOwner.role, 'owner');
  assert.equal(newOwner.verificationStatus, 'pending');
  assert.equal(newOwner.businessName, 'Deccan Sports Arena');
});

test('AuthService handles password reset tokens, profile updates, and password changes', async () => {
  const { authService } = buildTestHarness(new Date(2026, 10, 27, 9, 0, 0));

  const { resetToken } = await authService.requestPasswordReset('meera.vip@turfgrid.in');
  assert.equal(resetToken.length, 6);

  await assert.rejects(
    () =>
      authService.confirmPasswordReset({
        email: 'meera.vip@turfgrid.in',
        token: '000000',
        newPassword: 'NewVip999',
      }),
    /Invalid or expired/i
  );

  await authService.confirmPasswordReset({
    email: 'meera.vip@turfgrid.in',
    token: resetToken,
    newPassword: 'NewVip999',
  });

  const meera = await authService.signIn({
    email: 'meera.vip@turfgrid.in',
    password: 'NewVip999',
  });
  assert.equal(meera.vipMember, true);

  const updated = await authService.updateProfile(meera.id, {
    name: 'Meera J. Nair',
    favoriteSport: 'Kabaddi',
  });
  assert.equal(updated.name, 'Meera J. Nair');
  assert.equal(updated.favoriteSport, 'Kabaddi');

  await authService.changePassword(meera.id, {
    currentPassword: 'NewVip999',
    newPassword: 'RotatedVip88',
  });
  const afterRotate = await authService.signIn({
    email: 'meera.vip@turfgrid.in',
    password: 'RotatedVip88',
  });
  assert.equal(afterRotate.id, meera.id);
});

test('BookingService & OwnerService enforce user-scoped visibility and strict multi-owner authorization', async () => {
  const refNow = new Date(2026, 10, 27, 9, 0, 0);
  const today = format.getTodayIso(refNow);
  const tomorrow = format.addDaysIso(today, 1);
  const { authService, BookingService, OwnerService } = buildTestHarness(refNow);

  const aarav = await authService.signIn({ email: 'aarav@turfgrid.in', password: 'Player@123' });
  const meera = await authService.signIn({ email: 'meera.vip@turfgrid.in', password: 'Vip@1234' });
  const vikram = await authService.signIn({ email: 'owner@turfgrid.in', password: 'Owner@123' });
  const neha = await authService.signIn({ email: 'neha.owner@turfgrid.in', password: 'Owner@123' });

  const { booking: aaravBooking } = await BookingService.createBooking(
    {
      turfId: 'turf-apex-football',
      date: tomorrow,
      hours: [15],
      playerName: aarav.name,
      playerPhone: aarav.phone,
    },
    refNow,
    aarav
  );

  const meeraList = await BookingService.listBookings(meera);
  assert.ok(!meeraList.bookings.some((b) => b.id === aaravBooking.id));

  // Customer Meera cannot cancel Aarav's booking
  await assert.rejects(() => BookingService.cancelBooking(aaravBooking.id, meera), /Unauthorized/i);

  // Customer cannot invoke OwnerService operations
  await assert.rejects(() => OwnerService.getDashboardData(refNow, aarav), /Owner authorization/i);
  await assert.rejects(
    () => OwnerService.toggleSlotBlock('turf-apex-football', today, 15, 'Hack', aarav),
    /Owner authorization/i
  );

  // Neha cannot manage Vikram's arena or cancel Vikram's booking
  await assert.rejects(
    () => OwnerService.toggleSlotBlock('turf-apex-football', tomorrow, 14, 'Hostile Block', neha),
    /only manage slots for your own/i
  );
  await assert.rejects(() => BookingService.cancelBooking(aaravBooking.id, neha), /only cancel bookings for your own/i);

  // Vikram sees ONLY his 7 arenas and can cancel Aarav's booking on his own arena
  const vikramDash = await OwnerService.getDashboardData(refNow, vikram);
  const nehaDash = await OwnerService.getDashboardData(refNow, neha);
  assert.equal(vikramDash.allTurfs.length, 7);
  assert.equal(nehaDash.allTurfs.length, 3);
  assert.ok(vikramDash.bookings.some((b) => b.id === aaravBooking.id));
  assert.ok(!nehaDash.bookings.some((b) => b.id === aaravBooking.id));

  await BookingService.cancelBooking(aaravBooking.id, vikram);
});

test('LocalStorageAdapter migrates pre-v3 snapshots, legacy sports to 7-sport catalog, and v1 bookings', async () => {
  const storage = createMockStorage();
  storage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      schemaVersion: 2,
      turfs: seed.createInitialSeed().turfs,
      bookings: [
        {
          id: 'TG-EXISTING-1',
          turfId: 'turf-apex-7v7',
          sport: '7v7 Football',
          date: '2026-12-01',
          hours: [18],
          grandTotal: 2520,
          status: 'confirmed',
        },
      ],
      blockedSlots: [],
      reviews: [],
      favorites: [],
    })
  );

  const adapter = new LocalStorageAdapter(storage, { users: createFixtureUsers() });
  const hydrated = await adapter.fetchSnapshot();
  assert.equal(hydrated.schemaVersion, 3);
  assert.equal(hydrated.users.length, 6);
  const migratedBooking = hydrated.bookings.find((b) => b.id === 'TG-EXISTING-1');
  assert.equal(migratedBooking.turfId, 'turf-apex-football');
  assert.equal(migratedBooking.sport, 'Football');

  // Test fresh v1 -> v3 migration
  const storageV1 = createMockStorage();
  storageV1.setItem(
    LEGACY_V1_KEY,
    JSON.stringify({
      bookings: [
        {
          id: 'TG-CUSTOM-1111',
          turfId: 'turf-metro-padel',
          turfName: 'Legacy Padel Arena',
          sport: 'Padel',
          date: '2026-12-01',
          hours: [18],
          grandTotal: 2520,
          status: 'confirmed',
        },
      ],
    })
  );
  const adapterV1 = new LocalStorageAdapter(storageV1, { users: createFixtureUsers() });
  const migrated = await adapterV1.fetchSnapshot();
  assert.equal(migrated.turfs.length, 11);
  assert.equal(migrated.users.length, 6);
  assert.ok(migrated.bookings.some((b) => b.id === 'TG-CUSTOM-1111'));
});

test('OwnerService blocks/unblocks slots, creates 7-sport turfs, and computes sportMixSeries', async () => {
  const refNow = new Date(2026, 10, 27, 9, 0, 0);
  const today = format.getTodayIso(refNow);
  const services = buildTestHarness(refNow);
  const owner = await services.authService.signIn({ email: 'owner@turfgrid.in', password: 'Owner@123' });

  await assert.rejects(
    () => services.OwnerService.toggleSlotBlock('turf-apex-football', today, 19, 'Test', owner),
    /active (player|customer) booking/i
  );

  const blkRes = await services.OwnerService.toggleSlotBlock('turf-apex-football', today, 15, 'Line repaint', owner);
  assert.equal(blkRes.blocked, true);

  const unblkRes = await services.OwnerService.toggleSlotBlock('turf-apex-football', today, 15, undefined, owner);
  assert.equal(unblkRes.blocked, false);

  const created = await services.OwnerService.upsertTurf(
    {
      name: 'Apex Volleyball Sanctuary',
      sport: 'Volleyball',
      neighborhood: 'Whitefield',
      city: 'Bengaluru',
      baseRate: 950,
      primeRate: 1300,
    },
    owner
  );
  assert.equal(created.image, 'assets/images/turf-volleyball.jpg');
  assert.equal(created.ownerId, owner.id);

  const dashboard = await services.OwnerService.getDashboardData(refNow, owner);
  assert.equal(dashboard.turfs.length, 8);
  assert.ok(dashboard.sportMixSeries.length >= 2);
  assert.ok(dashboard.kpis.vipBookingsCount >= 1);
});

test('CSV and ICS formatters produce valid escaped output', () => {
  const csv = format.buildCsvContent(['Name', 'Note'], [['Apex, Arena', 'Say "Hi"']]);
  assert.equal(csv, 'Name,Note\r\n"Apex, Arena","Say ""Hi"""');

  const ics = format.buildIcsContent(
    {
      id: 'TG-2026-9999',
      turfName: 'Apex Arena',
      sport: 'Football',
      date: '2026-11-28',
      hours: [19, 20],
      checkInPin: '1234',
    },
    { name: 'Apex Arena', neighborhood: 'Indiranagar', city: 'Bengaluru' }
  );
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /DTSTART:20261128T190000/);
  assert.match(ics, /DTEND:20261128T210000/);
});

test('OwnerService scopes KPIs/analytics by Sport Category and computes tier and city breakdowns', async () => {
  const refNow = new Date(2026, 10, 27, 9, 0, 0);
  const { authService, OwnerService } = buildTestHarness(refNow);
  const owner = await authService.signIn({ email: 'owner@turfgrid.in', password: 'Owner@123' });

  const allDash = await OwnerService.getDashboardData(refNow, owner, { category: 'All' });
  assert.equal(allDash.turfs.length, 7);
  assert.equal(allDash.categorySummaries.length, 4);
  assert.ok(allDash.bookingTypeMix.some((b) => b.label === 'Black VIP' && b.bookings >= 1));
  assert.ok(allDash.cityMix.length >= 2);

  const pitchDash = await OwnerService.getDashboardData(refNow, owner, { category: 'Pitch Sports' });
  assert.equal(pitchDash.activeCategory, 'Pitch Sports');
  assert.equal(pitchDash.turfs.length, 4);
  assert.ok(pitchDash.turfs.every((t) => t.category === 'Pitch Sports'));
  assert.ok(pitchDash.bookings.every((b) => b.category === 'Pitch Sports'));
  assert.ok(pitchDash.kpis.totalRevenue < allDash.kpis.totalRevenue);
});

test('OwnerService manages Sport/Addon/Tag categories, live add-ons, and booking tags with owner auth', async () => {
  const refNow = new Date(2026, 10, 27, 9, 0, 0);
  const { authService, OwnerService, TurfService } = buildTestHarness(refNow);
  const owner = await authService.signIn({ email: 'owner@turfgrid.in', password: 'Owner@123' });
  const customer = await authService.signIn({ email: 'aarav@turfgrid.in', password: 'Player@123' });

  await assert.rejects(
    () => OwnerService.upsertCategory('sport', { name: 'Squash' }, customer),
    /Owner authorization/i
  );

  await assert.rejects(
    () => OwnerService.deleteCategory('sport', 'cat-pitch', owner),
    /while arenas are assigned/i
  );

  const newCat = await OwnerService.upsertCategory(
    'sport',
    { name: 'Youth Academies', color: '#38bdf8', description: 'Weekend coaching blocks' },
    owner
  );
  assert.equal(newCat.name, 'Youth Academies');
  await OwnerService.deleteCategory('sport', newCat.id, owner);

  const customAddon = await OwnerService.upsertAddon(
    { name: 'Pro Goalkeeper Gloves Pair', price: 220, categoryId: 'acat-equipment', sports: ['Football'] },
    owner
  );
  const detail = await TurfService.getTurfDetail('turf-apex-football');
  assert.ok(detail.addons.some((a) => a.id === customAddon.id));

  const tagged = await OwnerService.assignBookingTag('TG-2026-4108', 'Corporate / Tournament', owner);
  assert.equal(tagged.customTag, 'Corporate / Tournament');
});

test('LocalStorageAdapter backfills default categories and addons on existing snapshots', async () => {
  const storage = createMockStorage();
  const base = seed.createInitialSeed(undefined, { users: createFixtureUsers() });
  delete base.categories;
  delete base.addons;
  storage.setItem(STORAGE_KEY, JSON.stringify(base));

  const adapter = new LocalStorageAdapter(storage, { users: createFixtureUsers() });
  const hydrated = await adapter.fetchSnapshot();
  assert.equal(hydrated.categories.sportCategories.length, 4);
  assert.equal(hydrated.categories.addonCategories.length, 3);
  assert.equal(hydrated.categories.bookingTags.length, 3);
  assert.equal(hydrated.addons.length, 11);
});

test('qr.encodeQrMatrix and renderQrSvg generate genuine ISO 18004 QR matrices across payload sizes', () => {
  const qrMod = require('../js/utils/qr.js');

  const shortQr = qrMod.encodeQrMatrix('TURFGRID|TG-2026-4108|4819');
  assert.ok(shortQr.version >= 2 && shortQr.version <= 6);
  assert.equal(shortQr.modules.length, shortQr.size);
  assert.equal(shortQr.modules[0][0], 1);
  assert.equal(shortQr.modules[0][6], 1);
  assert.equal(shortQr.modules[6][0], 1);
  assert.equal(shortQr.modules[3][3], 1);
  assert.equal(shortQr.modules[1][1], 0);
  assert.equal(shortQr.modules[shortQr.size - 8][8], 1);

  const svg = qrMod.renderQrSvg('TURFGRID|TG-2026-4108|4819', 112);
  assert.match(svg, /^<svg /);
  assert.match(svg, /<path d="M/);
});

test('Offline engine supports HoldService, Waitlist triggers, NotificationService, and Open Matchmaking Lobby', async () => {
  const refNow = new Date(2026, 10, 27, 9, 0, 0);
  const tomorrow = format.addDaysIso(format.getTodayIso(refNow), 1);
  const { authService, BookingService, HoldService, WaitlistService, NotificationService, MatchmakingService } =
    buildTestHarness(refNow);

  const aarav = await authService.signIn({ email: 'aarav@turfgrid.in', password: 'Player@123' });
  const meera = await authService.signIn({ email: 'meera.vip@turfgrid.in', password: 'Vip@1234' });

  const hold = await HoldService.holdSlots({ turfId: 'turf-apex-football', date: tomorrow, hours: [19] }, aarav, refNow);
  assert.equal(hold.held, true);

  await assert.rejects(
    () => HoldService.holdSlots({ turfId: 'turf-apex-football', date: tomorrow, hours: [19] }, meera, refNow),
    /held or unavailable/i
  );

  const { booking } = await BookingService.createBooking(
    {
      turfId: 'turf-apex-football',
      date: tomorrow,
      hours: [19],
      playerName: aarav.name,
      playerPhone: aarav.phone,
      openMatch: { totalSpots: 4, spotsFilled: 2, skillLevel: 'Competitive' },
    },
    refNow,
    aarav
  );

  const matches = await MatchmakingService.listMatches(meera, refNow);
  const myMatch = matches.find((m) => m.bookingId === booking.id);
  assert.ok(myMatch);
  assert.equal(myMatch.spotsFilled, 2);

  const joined = await MatchmakingService.joinMatch(myMatch.id, 2, meera);
  assert.equal(joined.status, 'full');
  assert.equal(joined.checkInPin.length, 4);

  const captainNotifs = await NotificationService.listNotifications(aarav);
  assert.ok(captainNotifs.some((n) => n.kind === 'match_join'));

  await WaitlistService.joinWaitlist({ turfId: 'turf-apex-football', date: tomorrow, hour: 19 }, meera);
  await BookingService.cancelBooking(booking.id, aarav, refNow);

  const waiterNotifs = await NotificationService.listNotifications(meera);
  assert.ok(waiterNotifs.some((n) => n.kind === 'waitlist_open'));
  await NotificationService.markAllRead(meera);
  const afterRead = await NotificationService.listNotifications(meera);
  assert.ok(afterRead.every((n) => n.isRead));
});

test('OwnerService.getDashboardData computes gate balance due, arrivalsQueue, occupancy & turf maintenance toggle', async () => {
  const refNow = new Date(2026, 10, 27, 9, 0, 0);
  const today = format.getTodayIso(refNow);
  const { authService, OwnerService, BookingService, HoldService } = buildTestHarness(refNow);
  const owner = await authService.signIn({ email: 'owner@turfgrid.in', password: 'Owner@123' });
  const aarav = await authService.signIn({ email: 'aarav@turfgrid.in', password: 'Player@123' });

  const { booking } = await BookingService.createBooking(
    {
      turfId: 'turf-grandslam-tennis',
      date: today,
      hours: [21],
      playerName: aarav.name,
      playerPhone: aarav.phone,
      paymentMode: 'advance',
    },
    refNow,
    aarav
  );

  await HoldService.holdSlots({ turfId: 'turf-grandslam-tennis', date: today, hours: [20] }, aarav, refNow);

  const dash = await OwnerService.getDashboardData(refNow, owner, { category: 'Court & Racket' });
  assert.ok(dash.kpis.balanceDueAtGateToday >= booking.balanceAtVenue);
  assert.ok(dash.kpis.pendingCheckInsTodayCount >= 1);
  assert.ok(dash.kpis.activeHoldsCount >= 1);
  assert.ok(Array.isArray(dash.arrivalsQueue));
  assert.ok(dash.arrivalsQueue.some((a) => a.id === booking.id));

  const tennis = dash.turfs.find((t) => t.id === 'turf-grandslam-tennis');
  const toggled = await OwnerService.upsertTurf({ ...tennis, status: 'maintenance' }, owner);
  assert.equal(toggled.status, 'maintenance');
});

test('Website Admin PlatformAdminService governs owner verification, user suspension, and arena moderation', async () => {
  const refNow = new Date(2026, 10, 27, 9, 0, 0);
  const today = format.getTodayIso(refNow);
  const { authService, TurfService, OwnerService, PlatformAdminService } = buildTestHarness(refNow);

  const aarav = await authService.signIn({ email: 'aarav@turfgrid.in', password: 'Player@123' });
  const kabirPending = await authService.signIn({ email: 'kabir.pending@turfgrid.in', password: 'Owner@123' });
  const admin = await authService.signIn({ email: 'admin@turfgrid.in', password: 'Admin@123' });

  // Initially Kabir is pending -> public listing excludes turf-metro-kabaddi (10 public turfs out of 11 total)
  const initialExplore = await TurfService.listTurfs({});
  assert.equal(initialExplore.turfs.length, 10);
  assert.ok(!initialExplore.turfs.some((t) => t.id === 'turf-metro-kabaddi'));
  assert.equal(await TurfService.getTurfDetail('turf-metro-kabaddi'), null);

  // Pending owner can view own dashboard state, but cannot publish arenas or block slots
  const kabirDash = await OwnerService.getDashboardData(refNow, kabirPending);
  assert.equal(kabirDash.ownerVerification.status, 'pending');
  await assert.rejects(
    () => OwnerService.toggleSlotBlock('turf-metro-kabaddi', today, 15, 'Block', kabirPending),
    /verification pending Website Admin/i
  );

  // Customer cannot call PlatformAdminService
  await assert.rejects(() => PlatformAdminService.getPlatformOverview(refNow, aarav), /Website Admin authorization/i);

  // Website Admin verifies Kabir -> Kabir's turf goes live publicly (11 public turfs)
  const verRes = await PlatformAdminService.reviewOwnerVerification(
    'user-owner-kabir',
    { status: 'verified', note: 'Approved Kabaddi License' },
    admin
  );
  assert.equal(verRes.owner.verificationStatus, 'verified');

  const afterVerifyExplore = await TurfService.listTurfs({});
  assert.equal(afterVerifyExplore.turfs.length, 11);
  assert.ok(afterVerifyExplore.turfs.some((t) => t.id === 'turf-metro-kabaddi'));

  // Website Admin suspends arena -> hidden from Customer Explore and detail returns null
  await PlatformAdminService.setTurfModerationStatus('turf-apex-football', 'suspended', admin);
  const afterModExplore = await TurfService.listTurfs({});
  assert.ok(!afterModExplore.turfs.some((t) => t.id === 'turf-apex-football'));
  assert.equal(await TurfService.getTurfDetail('turf-apex-football'), null);

  // Website Admin suspends Customer Aarav -> login rejected; Reactivate -> login succeeds
  await PlatformAdminService.updateUserAccountStatus('user-player-aarav', 'suspended', admin);
  await assert.rejects(
    () => authService.signIn({ email: 'aarav@turfgrid.in', password: 'Player@123' }),
    /suspended/i
  );
  await PlatformAdminService.updateUserAccountStatus('user-player-aarav', 'active', admin);
  const reactivatedAarav = await authService.signIn({ email: 'aarav@turfgrid.in', password: 'Player@123' });
  assert.equal(reactivatedAarav.id, 'user-player-aarav');
});

test('Phase 1-5 Completion: per-date priceOverrides, promo expiry/limits, verified reviews + owner replies, bulk block, archive & tickets', async () => {
  const refNow = new Date(2026, 10, 27, 9, 0, 0);
  const tomorrow = format.addDaysIso(format.getTodayIso(refNow), 1);
  const { authService, TurfService, BookingService, OwnerService, TicketService, PlatformAdminService } = buildTestHarness(refNow);

  const aarav = await authService.signIn({ email: 'aarav@turfgrid.in', password: 'Player@123' });
  const vikram = await authService.signIn({ email: 'owner@turfgrid.in', password: 'Owner@123' });
  const admin = await authService.signIn({ email: 'admin@turfgrid.in', password: 'Admin@123' });

  // Promo expiry & usage limits in calculateQuote + Admin promo CRUD + Commission %
  const promoSave = await PlatformAdminService.upsertPromoCode(
    { code: 'TOURNAMENT10', type: 'percent', value: 10, maxDiscount: 500, minSubtotal: 500, usageLimit: 1, usedCount: 0, label: '10% Cup Special', active: true },
    admin
  );
  assert.equal(promoSave.promo.code, 'TOURNAMENT10');
  const customPromos = { TOURNAMENT10: promoSave.promo };

  const apex = (await TurfService.listTurfs({})).turfs.find((t) => t.id === 'turf-apex-football');
  const overrideTurf = {
    ...apex,
    priceOverrides: { [tomorrow]: { baseRate: 3000, primeRate: 4200 } },
  };
  const overrideQuote = pricing.calculateQuote({
    turf: overrideTurf,
    hours: [20],
    dateStr: tomorrow,
    promoCode: 'TOURNAMENT10',
    promoCatalog: customPromos,
  });
  assert.equal(overrideQuote.slotSubtotal, 4200);
  assert.equal(overrideQuote.promoDiscount, 420);

  // Exhausted usage limit rejects cleanly
  const exhaustedQuote = pricing.calculateQuote({
    turf: apex,
    hours: [20],
    promoCode: 'TOURNAMENT10',
    promoCatalog: { TOURNAMENT10: { ...customPromos.TOURNAMENT10, usedCount: 1 } },
  });
  assert.equal(exhaustedQuote.promoStatus.state, 'error');

  // Review gated on booking + Owner reply
  await assert.rejects(
    () => TurfService.addReview('turf-aether-badminton', { author: 'Aarav', rating: 5, comment: 'Never played here!' }, aarav),
    /booking at this arena/i
  );

  const bookingRes = await BookingService.createRecurringSeries(
    {
      turfId: 'turf-apex-football',
      date: tomorrow,
      hours: [18],
      paymentMode: 'advance',
      playerName: aarav.name,
      playerPhone: aarav.phone,
    },
    refNow,
    aarav
  );
  const createdBooking = bookingRes.bookings[0];
  assert.ok(createdBooking.platformFee > 0);

  // Gate collection with Cash/UPI
  const checked = await OwnerService.checkInBooking(createdBooking.id, createdBooking.checkInPin, vikram, 'UPI');
  assert.equal(checked.checkedIn, true);
  assert.equal(checked.balanceAtVenue, 0);
  assert.equal(checked.gatePaymentMethod, 'UPI');

  // Verified review + owner reply
  const rev = await TurfService.addReview('turf-apex-football', { author: aarav.name, rating: 5, comment: 'Crisp floodlights!' }, aarav);
  assert.equal(rev.rating, 5);
  const replied = await OwnerService.replyToReview(rev.id, 'Thank you Aarav, glad you enjoyed the pitch!', vikram);
  assert.match(replied.ownerReply, /Thank you Aarav/);

  // Bulk slot block + archive arena
  const bulkRes = await OwnerService.bulkBlockSlots(
    { turfId: 'turf-apex-football', dates: [tomorrow], hours: [6, 7], action: 'block', note: 'Pitch resurfacing' },
    vikram
  );
  assert.equal(bulkRes.updatedCount, 2);

  // Commission setting + payout calculation + support tickets
  await PlatformAdminService.updateCommissionPct(15, admin);
  const dash = await OwnerService.getDashboardData(refNow, vikram);
  assert.equal(dash.payoutSummary.commissionPct, 15);

  const ticket = await TicketService.createTicket(
    { bookingId: createdBooking.id, turfId: 'turf-apex-football', subject: 'Locker key stuck', message: 'Locker 4 jammed.' },
    aarav
  );
  assert.equal(ticket.status, 'open');
  const resolved = await PlatformAdminService.updateSupportTicket(ticket.id, { status: 'resolved', adminNote: 'Replaced locker.' }, admin);
  assert.equal(resolved.ticket.status, 'resolved');

  const archiveTarget = dash.turfs.find((t) => t.id !== 'turf-apex-football') || dash.turfs[0];
  const archived = await OwnerService.archiveTurf(archiveTarget.id, vikram);
  assert.equal(archived.archived, true);
  assert.equal(await TurfService.getTurfDetail(archiveTarget.id), null);
});

test('Local BookingService.rescheduleBooking respects live DB priceOverrides, dynamic promos & platformFee', async () => {
  const refNow = new Date(2026, 10, 27, 9, 0, 0);
  const d1 = format.addDaysIso(format.getTodayIso(refNow), 1);
  const d2 = format.addDaysIso(format.getTodayIso(refNow), 2);
  const { authService, BookingService, OwnerService, PlatformAdminService } = buildTestHarness(refNow);

  const aarav = await authService.signIn({ email: 'aarav@turfgrid.in', password: 'Player@123' });
  const vikram = await authService.signIn({ email: 'owner@turfgrid.in', password: 'Owner@123' });
  const admin = await authService.signIn({ email: 'admin@turfgrid.in', password: 'Admin@123' });

  await PlatformAdminService.upsertPromoCode(
    { code: 'FLEX20', type: 'percent', value: 20, maxDiscount: 1000, minSubtotal: 500, label: '20% Flex', active: true },
    admin
  );
  await OwnerService.upsertTurf(
    {
      id: 'turf-apex-football',
      name: 'Apex Arena 7v7 Turf',
      sport: 'Football',
      neighborhood: 'Koramangala',
      city: 'Bengaluru',
      baseRate: 1800,
      primeRate: 2400,
      priceOverrides: { [d2]: { baseRate: 3000, primeRate: 4000 } },
    },
    vikram
  );

  const created = await BookingService.createRecurringSeries(
    { turfId: 'turf-apex-football', date: d1, hours: [19], promoCode: 'FLEX20', playerName: aarav.name, playerPhone: aarav.phone },
    refNow,
    aarav
  );
  const updated = await BookingService.rescheduleBooking(created.bookings[0].id, d2, [19], refNow, aarav);
  assert.equal(updated.discountAmount, 800);
  assert.equal(updated.grandTotal, 3360);
  assert.equal(updated.platformFee, 336);
});

test('pricing.calculateCancellationRefund computes policy tiers cleanly and local cancelBooking stores wallet refund', async () => {
  const refNow = new Date(2026, 10, 27, 10, 0, 0); // 10:00 AM
  const today = format.getTodayIso(refNow);
  const tomorrow = format.addDaysIso(today, 1);

  const fullWindow = pricing.calculateCancellationRefund({
    booking: { date: tomorrow, hours: [18], payableNow: 2000, status: 'confirmed', source: 'online' },
    nowDate: refNow,
    cancelledByRole: 'customer',
  });
  assert.equal(fullWindow.allowed, true);
  assert.equal(fullWindow.refundPct, 100);
  assert.equal(fullWindow.refundAmount, 2000);
  assert.equal(fullWindow.policy, 'full_6h_plus');

  const partialWindow = pricing.calculateCancellationRefund({
    booking: { date: today, hours: [14], payableNow: 2000, status: 'confirmed', source: 'online' }, // 4h before kickoff
    nowDate: refNow,
    cancelledByRole: 'customer',
  });
  assert.equal(partialWindow.allowed, true);
  assert.equal(partialWindow.refundPct, 50);
  assert.equal(partialWindow.refundAmount, 1000);
  assert.equal(partialWindow.policy, 'partial_2h_to_6h');

  const forfeitWindow = pricing.calculateCancellationRefund({
    booking: { date: today, hours: [11], payableNow: 2000, status: 'confirmed', source: 'online' }, // 1h before kickoff
    nowDate: refNow,
    cancelledByRole: 'customer',
  });
  assert.equal(forfeitWindow.allowed, true);
  assert.equal(forfeitWindow.refundPct, 0);
  assert.equal(forfeitWindow.refundAmount, 0);
  assert.equal(forfeitWindow.policy, 'late_forfeit_under_2h');

  const elapsed = pricing.calculateCancellationRefund({
    booking: { date: today, hours: [9], payableNow: 2000, status: 'confirmed', source: 'online' }, // already past
    nowDate: refNow,
    cancelledByRole: 'customer',
  });
  assert.equal(elapsed.allowed, false);

  const ownerOverride = pricing.calculateCancellationRefund({
    booking: { date: today, hours: [11], payableNow: 2000, status: 'confirmed', source: 'online' },
    nowDate: refNow,
    cancelledByRole: 'owner',
  });
  assert.equal(ownerOverride.allowed, true);
  assert.equal(ownerOverride.refundPct, 100);
  assert.equal(ownerOverride.refundAmount, 2000);

  const walkIn = pricing.calculateCancellationRefund({
    booking: { date: tomorrow, hours: [18], payableNow: 2000, status: 'confirmed', source: 'walk-in' },
    nowDate: refNow,
    cancelledByRole: 'owner',
  });
  assert.equal(walkIn.refundAmount, 0);

  const { authService, BookingService } = buildTestHarness(refNow);
  const aarav = await authService.signIn({ email: 'aarav@turfgrid.in', password: 'Player@123' });
  const created = await BookingService.createBooking(
    { turfId: 'turf-apex-football', date: tomorrow, hours: [19], playerName: aarav.name, playerPhone: aarav.phone },
    refNow,
    aarav
  );
  const cancelled = await BookingService.cancelBooking(created.booking.id, aarav, refNow);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.refundStatus, 'refunded');
  assert.ok(cancelled.refundAmount > 0);
  assert.match(cancelled.refundId, /^ref_local_/);
});

test('detectBackendConnection uses 15000ms wake timeout, retries once, and preserves api mode on http/https', async () => {
  const { detectBackendConnection } = require('../js/app.js');

  function makeMockConfig() {
    let active = 'api';
    return {
      resolveInitialMode: () => 'api',
      getApiBaseUrl: () => '',
      setActiveMode: (m) => {
        active = m;
        return active;
      },
      getActiveMode: () => active,
      getModeLabel: () => (active === 'api' ? 'Cloud SQLite Live' : 'Offline Mode'),
    };
  }

  // 1. Verifies default timeout is 15000ms and clears timer on fast 200 OK
  const cfg1 = makeMockConfig();
  const observedTimeouts = [];
  const res1 = await detectBackendConnection({
    config: cfg1,
    location: { protocol: 'https:' },
    fetchImpl: async () => ({ ok: true, status: 200 }),
    setTimeoutFn: (fn, ms) => {
      observedTimeouts.push(ms);
      return setTimeout(fn, ms);
    },
    clearTimeoutFn: (id) => clearTimeout(id),
  });
  assert.equal(observedTimeouts[0], 15000);
  assert.equal(res1.reachable, true);
  assert.equal(res1.mode, 'api');
  assert.equal(res1.attempts, 1);

  // 2. Retries after initial 503 wake response and recovers cleanly
  const cfg2 = makeMockConfig();
  let callCount = 0;
  const res2 = await detectBackendConnection({
    config: cfg2,
    location: { protocol: 'https:' },
    retryDelayMs: 0,
    fetchImpl: async () => {
      callCount += 1;
      return callCount === 1 ? { ok: false, status: 503 } : { ok: true, status: 200 };
    },
  });
  assert.equal(callCount, 2);
  assert.equal(res2.reachable, true);
  assert.equal(res2.attempts, 2);
  assert.equal(res2.mode, 'api');

  // 3. Keeps 'api' mode active on http/https even when all wake attempts fail (avoids empty localStorage users)
  const cfg3 = makeMockConfig();
  const res3 = await detectBackendConnection({
    config: cfg3,
    location: { protocol: 'https:' },
    retryDelayMs: 0,
    fetchImpl: async () => {
      throw new Error('Cold start timeout');
    },
  });
  assert.equal(res3.reachable, false);
  assert.equal(res3.mode, 'api');
  assert.equal(cfg3.getActiveMode(), 'api');

  // 4. Falls back to 'local' outside http/https when server is absent
  const cfg4 = makeMockConfig();
  const res4 = await detectBackendConnection({
    config: cfg4,
    location: { protocol: 'file:' },
    retryDelayMs: 0,
    fetchImpl: async () => {
      throw new Error('Offline');
    },
  });
  assert.equal(res4.reachable, false);
  assert.equal(res4.mode, 'local');
  assert.equal(cfg4.getActiveMode(), 'local');
});

test('cloud-backup allows first upload on 404/not_found and blocks snapshot overwrite after upstream restore failure', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { TurfDb } = require('../server/db.js');
  const cloudBackup = require('../server/cloud-backup.js');

  const prevEnv = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'turfgrid-backup-guard-'));
  const openDbs = [];

  try {
    process.env.SUPABASE_URL = 'https://guard-test.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb-guard-role-key';

    // 1. Clean initial deploy (HTTP 404 and Supabase 400 Object not found) allows initial snapshot upload
    const dbPathMissing = path.join(tmpDir, 'fresh-404.db');
    const r404 = await cloudBackup.restoreDatabaseIfAvailable(dbPathMissing, {
      fetchFn: async () => new Response('Not found', { status: 404 }),
    });
    assert.equal(r404.restored, false);
    assert.equal(r404.overwriteBlocked, false);
    assert.equal(r404.reason, 'not_found');
    assert.equal(cloudBackup.isOverwriteProtected(dbPathMissing), false);

    const r400NotFound = await cloudBackup.restoreDatabaseIfAvailable(dbPathMissing, {
      fetchFn: async () =>
        new Response(JSON.stringify({ statusCode: '404', error: 'not_found', message: 'Object not found' }), {
          status: 400,
        }),
    });
    assert.equal(r400NotFound.overwriteBlocked, false);
    assert.equal(r400NotFound.reason, 'not_found');

    const freshDb = new TurfDb(dbPathMissing);
    openDbs.push(freshDb);
    const postedCalls = [];
    const allowScheduler = cloudBackup.createBackupScheduler(freshDb, {
      fetchFn: async (url, init) => {
        postedCalls.push({ url, method: init && init.method });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });
    assert.equal(allowScheduler.overwriteProtected, false);
    const uploadedOk = await allowScheduler.uploadSnapshotNow();
    assert.equal(uploadedOk, true);
    assert.ok(postedCalls.some((c) => c.method === 'POST' && c.url.includes('/storage/v1/object/')));

    // 2. Upstream 503 (or paused/unreachable Supabase) activates overwrite guard and blocks uploadSnapshotNow()
    const dbPathUpstreamFail = path.join(tmpDir, 'upstream-503.db');
    const r503 = await cloudBackup.restoreDatabaseIfAvailable(dbPathUpstreamFail, {
      fetchFn: async () => new Response('Project paused or error', { status: 503 }),
    });
    assert.equal(r503.restored, false);
    assert.equal(r503.overwriteBlocked, true);
    assert.equal(r503.reason, 'upstream_http_503');
    assert.equal(cloudBackup.isOverwriteProtected(dbPathUpstreamFail), true);

    const seededAfterFailDb = new TurfDb(dbPathUpstreamFail);
    openDbs.push(seededAfterFailDb);
    let blockedUploadCalls = 0;
    const guardedScheduler = cloudBackup.createBackupScheduler(seededAfterFailDb, {
      fetchFn: async () => {
        blockedUploadCalls += 1;
        return new Response('{}', { status: 200 });
      },
    });
    assert.equal(guardedScheduler.overwriteProtected, true);
    const blockedResult = await guardedScheduler.uploadSnapshotNow();
    assert.equal(blockedResult, false);
    assert.equal(blockedUploadCalls, 0);

    // 3. Network failure and truncated payload also activate overwrite guard; valid restore clears guard
    const dbPathNet = path.join(tmpDir, 'net-fail.db');
    const rNet = await cloudBackup.restoreDatabaseIfAvailable(dbPathNet, {
      fetchFn: async () => {
        throw new Error('ECONNRESET');
      },
    });
    assert.equal(rNet.overwriteBlocked, true);
    assert.equal(rNet.reason, 'network_error');

    const rTrunc = await cloudBackup.restoreDatabaseIfAvailable(dbPathNet, {
      fetchFn: async () => new Response(Buffer.alloc(128, 1), { status: 200 }),
    });
    assert.equal(rTrunc.overwriteBlocked, true);
    assert.equal(rTrunc.reason, 'corrupt_snapshot');

    const rRecover = await cloudBackup.restoreDatabaseIfAvailable(dbPathNet, {
      fetchFn: async () => new Response(Buffer.alloc(2048, 7), { status: 200 }),
    });
    assert.equal(rRecover.restored, true);
    assert.equal(rRecover.overwriteBlocked, false);
    assert.equal(cloudBackup.isOverwriteProtected(dbPathNet), false);
    assert.equal(fs.readFileSync(dbPathNet).length, 2048);

    cloudBackup.clearRestoreGuard(dbPathUpstreamFail);
    cloudBackup.clearRestoreGuard(dbPathNet);
  } finally {
    openDbs.forEach((d) => {
      try {
        d.db.close();
      } catch (_err) {
        // ignore
      }
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const key of Object.keys(prevEnv)) {
      if (prevEnv[key] === undefined) delete process.env[key];
      else process.env[key] = prevEnv[key];
    }
  }
});
