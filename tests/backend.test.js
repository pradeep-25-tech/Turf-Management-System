/**
 * Integration Tests for TurfGrid Node 24 Cloud SQLite + REST + SSE Backend (3-Role RBAC & 7-Sport Catalog).
 * Run with: node --test tests/backend.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const format = require('../js/utils/format.js');
const { createTurfServer } = require('../server/server.js');
const { syncStarterAccounts } = require('../server/seed.js');

const TEST_ACCOUNTS = [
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

async function startTestServer(opts) {
  const refNow = new Date();
  const optionsObj = opts || {};
  const { server, turfDb } = createTurfServer({
    dbPath: ':memory:',
    refDate: refNow,
    accountsConfig: optionsObj.accountsConfig !== undefined ? optionsObj.accountsConfig : TEST_ACCOUNTS,
    ...optionsObj,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function apiFetch(method, path, body, token, extraHeaders) {
    const headers = { 'Content-Type': 'application/json', ...(extraHeaders || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data, headers: res.headers };
  }

  function close() {
    return new Promise((resolve) => {
      server.close(() => {
        try {
          turfDb.db.close();
        } catch (_err) {
          // ignore
        }
        resolve();
      });
    });
  }

  return { baseUrl, apiFetch, close, turfDb, refNow };
}

test('Cloud SQLite backend exposes health, 10 public verified arenas across 7 sports, and open matches', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const health = await ctx.apiFetch('GET', '/api/v1/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.mode, 'cloud-sqlite');

  const boot = await ctx.apiFetch('GET', '/api/v1/bootstrap');
  assert.equal(boot.status, 200);
  // 11 total seeded turfs minus Kabir's pending arena = 10 public visible turfs
  assert.equal(boot.data.turfs.length, 10);
  const sports = new Set(boot.data.turfs.map((item) => item.sport));
  for (const s of ['Football', 'Cricket', 'Badminton', 'Tennis', 'Basketball', 'Volleyball', 'Kabaddi']) {
    assert.ok(sports.has(s), `Missing public sport ${s}`);
  }
  assert.ok(boot.data.activeSlotLocks.length >= 2);
  assert.deepEqual(boot.data.bookings, []);

  const matches = await ctx.apiFetch('GET', '/api/v1/matches');
  assert.equal(matches.status, 200);
  assert.ok(matches.data.matches.length >= 2);
});

test('JWT Auth + 3-Role RBAC isolates Customer, Turf Owner (own business + verification gate), and Website Admin', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const targetDate = format.addDaysIso(format.getTodayIso(ctx.refNow), 2);
  const unauthBook = await ctx.apiFetch('POST', '/api/v1/bookings', {
    turfId: 'turf-apex-football',
    date: targetDate,
    hours: [18],
  });
  assert.equal(unauthBook.status, 401);

  const customerLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', {
    email: 'aarav@turfgrid.in',
    password: 'Player@123',
  });
  assert.equal(customerLogin.status, 200);
  assert.ok(customerLogin.data.token);
  assert.equal(customerLogin.data.user.role, 'customer');

  // Customer blocked from Owner & Platform Admin endpoints
  const rogueOwner = await ctx.apiFetch(
    'POST',
    '/api/v1/owner/slots/block',
    { turfId: 'turf-apex-football', date: targetDate, hour: 15 },
    customerLogin.data.token
  );
  assert.equal(rogueOwner.status, 403);

  const roguePlatformAdmin = await ctx.apiFetch('GET', '/api/v1/admin/overview', undefined, customerLogin.data.token);
  assert.equal(roguePlatformAdmin.status, 403);

  // Open Turf Owner signup application succeeds with verificationStatus='pending' and no invite code
  const ownerReg = await ctx.apiFetch('POST', '/api/v1/auth/register', {
    name: 'Nova Owner',
    email: 'nova.owner@turfgrid.in',
    phone: '9888877777',
    password: 'StrongPass1',
    role: 'owner',
    businessName: 'Nova Sports Arena',
    businessCity: 'Bengaluru',
    licenseNumber: 'KA-TRG-555',
  });
  assert.equal(ownerReg.status, 201);
  assert.equal(ownerReg.data.user.role, 'owner');
  assert.equal(ownerReg.data.user.verificationStatus, 'pending');

  // Pending owner cannot create arenas until verified
  const pendingAddTurf = await ctx.apiFetch(
    'POST',
    '/api/v1/owner/turfs',
    { name: 'Pending Turf', sport: 'Football', baseRate: 1200, primeRate: 1600 },
    ownerReg.data.token
  );
  assert.equal(pendingAddTurf.status, 403);

  // Verified owner Vikram can access own business, cannot mutate Neha's arena, and cannot access Website Admin overview
  const vikramLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', {
    email: 'owner@turfgrid.in',
    password: 'Owner@123',
  });
  assert.equal(vikramLogin.status, 200);
  assert.equal(vikramLogin.data.user.role, 'owner');

  const vikramCrossOwner = await ctx.apiFetch(
    'POST',
    '/api/v1/owner/slots/block',
    { turfId: 'turf-aether-badminton', date: targetDate, hour: 15 },
    vikramLogin.data.token
  );
  assert.equal(vikramCrossOwner.status, 403);

  const vikramToAdmin = await ctx.apiFetch('GET', '/api/v1/admin/overview', undefined, vikramLogin.data.token);
  assert.equal(vikramToAdmin.status, 403);
});

test('ACID SQLite composite primary key prevents concurrent double-booking race condition', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const [p1, p2] = await Promise.all([
    ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'aarav@turfgrid.in', password: 'Player@123' }),
    ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'meera.vip@turfgrid.in', password: 'Vip@1234' }),
  ]);

  const targetDate = format.addDaysIso(format.getTodayIso(ctx.refNow), 3);
  const payload = {
    turfId: 'turf-hoops-basketball',
    date: targetDate,
    hours: [20],
    paymentMethod: 'UPI',
    paymentMode: 'full',
  };

  const [res1, res2] = await Promise.all([
    ctx.apiFetch('POST', '/api/v1/bookings', payload, p1.data.token),
    ctx.apiFetch('POST', '/api/v1/bookings', payload, p2.data.token),
  ]);

  const statuses = [res1.status, res2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [201, 409]);
});

test('5-minute checkout hold blocks competing customer and releases cleanly on DELETE', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const [p1, p2] = await Promise.all([
    ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'aarav@turfgrid.in', password: 'Player@123' }),
    ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'meera.vip@turfgrid.in', password: 'Vip@1234' }),
  ]);

  const date = format.addDaysIso(format.getTodayIso(ctx.refNow), 4);
  const holdRes = await ctx.apiFetch(
    'POST',
    '/api/v1/slots/hold',
    { turfId: 'turf-titan-football', date, hours: [19] },
    p1.data.token
  );
  assert.equal(holdRes.status, 200);
  assert.equal(holdRes.data.held, true);

  const p2Slots = await ctx.apiFetch('GET', `/api/v1/turfs/turf-titan-football/slots?date=${date}`, undefined, p2.data.token);
  assert.equal(p2Slots.data.matrix.find((s) => s.hour === 19).status, 'held');

  const p2Attempt = await ctx.apiFetch(
    'POST',
    '/api/v1/bookings',
    { turfId: 'turf-titan-football', date, hours: [19] },
    p2.data.token
  );
  assert.equal(p2Attempt.status, 409);

  const relRes = await ctx.apiFetch('DELETE', '/api/v1/slots/hold', undefined, p1.data.token);
  assert.equal(relRes.status, 200);

  const p2Success = await ctx.apiFetch(
    'POST',
    '/api/v1/bookings',
    { turfId: 'turf-titan-football', date, hours: [19] },
    p2.data.token
  );
  assert.equal(p2Success.status, 201);
});

test('Payment order + Waitlist alerts + Open Matchmaking Join + Owner QR Check-In work end-to-end', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const [p1, p2, owner] = await Promise.all([
    ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'aarav@turfgrid.in', password: 'Player@123' }),
    ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'meera.vip@turfgrid.in', password: 'Vip@1234' }),
    ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'owner@turfgrid.in', password: 'Owner@123' }),
  ]);

  const date = format.addDaysIso(format.getTodayIso(ctx.refNow), 5);
  const ord = await ctx.apiFetch(
    'POST',
    '/api/v1/payments/create-order',
    { amountInr: 2000, turfId: 'turf-apex-football', date, hours: [20] },
    p1.data.token
  );
  assert.equal(ord.status, 201);
  assert.ok(ord.data.orderId.startsWith('order_'));

  const bookRes = await ctx.apiFetch(
    'POST',
    '/api/v1/bookings',
    {
      turfId: 'turf-apex-football',
      date,
      hours: [20],
      paymentOrderId: ord.data.orderId,
      paymentTxnId: 'txn_test_01',
      openMatch: { totalSpots: 14, spotsFilled: 12, skillLevel: 'Competitive' },
    },
    p1.data.token
  );
  assert.equal(bookRes.status, 201);
  const bookingId = bookRes.data.bookings[0].id;
  const checkInPin = bookRes.data.bookings[0].checkInPin;

  const wlRes = await ctx.apiFetch(
    'POST',
    '/api/v1/waitlist',
    { turfId: 'turf-apex-football', date, hour: 20 },
    p2.data.token
  );
  assert.equal(wlRes.status, 201);

  const matchesRes = await ctx.apiFetch('GET', '/api/v1/matches', undefined, p2.data.token);
  const createdMatch = matchesRes.data.matches.find((m) => m.bookingId === bookingId);
  assert.ok(createdMatch);
  assert.equal(createdMatch.spotsFilled, 12);

  const joinRes = await ctx.apiFetch(
    'POST',
    `/api/v1/matches/${createdMatch.id}/join`,
    { spots: 2 },
    p2.data.token
  );
  assert.equal(joinRes.status, 200);
  assert.equal(joinRes.data.status, 'full');
  assert.equal(joinRes.data.checkInPin.length, 4);

  const p1Notifs = await ctx.apiFetch('GET', '/api/v1/notifications', undefined, p1.data.token);
  assert.ok(p1Notifs.data.notifications.some((n) => n.kind === 'match_join'));

  const checkRes = await ctx.apiFetch(
    'POST',
    '/api/v1/owner/checkin',
    { bookingId, pin: checkInPin },
    owner.data.token
  );
  assert.equal(checkRes.status, 200);
  assert.equal(checkRes.data.booking.status, 'completed');
  assert.equal(checkRes.data.booking.checkedIn, true);

  const date2 = format.addDaysIso(date, 1);
  const b2 = await ctx.apiFetch(
    'POST',
    '/api/v1/bookings',
    { turfId: 'turf-sovereign-football', date: date2, hours: [18] },
    p1.data.token
  );
  await ctx.apiFetch('POST', '/api/v1/waitlist', { turfId: 'turf-sovereign-football', date: date2, hour: 18 }, p2.data.token);
  const cancelRes = await ctx.apiFetch(
    'POST',
    `/api/v1/bookings/${b2.data.bookings[0].id}/cancel`,
    {},
    p1.data.token
  );
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.notifiedCount, 1);

  const p2Notifs = await ctx.apiFetch('GET', '/api/v1/notifications', undefined, p2.data.token);
  assert.ok(p2Notifs.data.notifications.some((n) => n.kind === 'waitlist_open'));
});

test('Website Admin REST APIs handle owner verification, user suspension, and arena moderation', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const adminLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', {
    email: 'admin@turfgrid.in',
    password: 'Admin@123',
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');

  const overview = await ctx.apiFetch('GET', '/api/v1/admin/overview', undefined, adminLogin.data.token);
  assert.equal(overview.status, 200);
  assert.equal(overview.data.kpis.pendingOwnersCount, 1);
  assert.equal(overview.data.kpis.publicArenasCount, 10);

  // Verify pending owner Kabir -> arena becomes public
  const verifyRes = await ctx.apiFetch(
    'POST',
    '/api/v1/admin/owners/user-owner-kabir/verify',
    { status: 'verified', note: 'Kabaddi docs verified' },
    adminLogin.data.token
  );
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.data.owner.verificationStatus, 'verified');

  const bootAfterVerify = await ctx.apiFetch('GET', '/api/v1/bootstrap');
  assert.equal(bootAfterVerify.data.turfs.length, 11);
  assert.ok(bootAfterVerify.data.turfs.some((tItem) => tItem.id === 'turf-metro-kabaddi'));

  // Moderate turf-apex-football -> suspended from public explore & slots return 404
  const modRes = await ctx.apiFetch(
    'PATCH',
    '/api/v1/admin/turfs/turf-apex-football/moderation',
    { moderationStatus: 'suspended' },
    adminLogin.data.token
  );
  assert.equal(modRes.status, 200);
  const bootAfterMod = await ctx.apiFetch('GET', '/api/v1/bootstrap');
  assert.ok(!bootAfterMod.data.turfs.some((tItem) => tItem.id === 'turf-apex-football'));

  const targetDate = format.addDaysIso(format.getTodayIso(ctx.refNow), 2);
  const suspendedSlots = await ctx.apiFetch('GET', `/api/v1/turfs/turf-apex-football/slots?date=${targetDate}`);
  assert.equal(suspendedSlots.status, 404);

  // Suspend user Aarav -> login returns 403; reactivate -> login returns 200
  const suspUser = await ctx.apiFetch(
    'PATCH',
    '/api/v1/admin/users/user-player-aarav/status',
    { accountStatus: 'suspended' },
    adminLogin.data.token
  );
  assert.equal(suspUser.status, 200);
  const suspendedLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', {
    email: 'aarav@turfgrid.in',
    password: 'Player@123',
  });
  assert.equal(suspendedLogin.status, 403);

  await ctx.apiFetch(
    'PATCH',
    '/api/v1/admin/users/user-player-aarav/status',
    { accountStatus: 'active' },
    adminLogin.data.token
  );
  const restoredLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', {
    email: 'aarav@turfgrid.in',
    password: 'Player@123',
  });
  assert.equal(restoredLogin.status, 200);
});

test('SSE /api/v1/events streams initial connected frame cleanly', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const chunk = await new Promise((resolve, reject) => {
    const req = http.get(`${ctx.baseUrl}/api/v1/events`, (res) => {
      assert.equal(res.statusCode, 200);
      res.once('data', (buf) => {
        req.destroy();
        resolve(buf.toString('utf8'));
      });
    });
    req.on('error', (err) => {
      if (err.code !== 'ECONNRESET') reject(err);
    });
  });

  assert.match(chunk, /event: connected/);
});

test('Phase 1-5 Completion APIs: security headers, rate limiting, webhook, upload, bulk block, archive, verified reviews, promos, tickets & audit logs', async (t) => {
  const ctx = await startTestServer({ rateLimitMax: 4 });
  t.after(() => ctx.close());

  // 1. Security headers present & login rate limiting
  const boot = await ctx.apiFetch('GET', '/api/v1/bootstrap');
  assert.equal(boot.status, 200);
  assert.equal(boot.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(boot.headers.get('x-frame-options'), 'DENY');
  assert.ok(boot.data.promoCodes && boot.data.promoCodes.FIRSTKICK);

  // Trigger 429 on 5th rapid /reset-request
  for (let i = 0; i < 4; i++) {
    const okReset = await ctx.apiFetch('POST', '/api/v1/auth/reset-request', { email: 'aarav@turfgrid.in' });
    assert.equal(okReset.status, 200);
  }
  const limited = await ctx.apiFetch('POST', '/api/v1/auth/reset-request', { email: 'aarav@turfgrid.in' });
  assert.equal(limited.status, 429);

  // 2. Customer, Owner & Admin login
  const aaravLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'aarav@turfgrid.in', password: 'Player@123' });
  const vikramLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'owner@turfgrid.in', password: 'Owner@123' });
  const adminLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'admin@turfgrid.in', password: 'Admin@123' });
  assert.equal(aaravLogin.status, 200);
  assert.equal(vikramLogin.status, 200);
  assert.equal(adminLogin.status, 200);

  // 3. Admin creates dynamic promo code & updates commission %
  const promoRes = await ctx.apiFetch(
    'POST',
    '/api/v1/admin/promos',
    { code: 'BACKEND20', type: 'percent', value: 20, maxDiscount: 600, minSubtotal: 1000, usageLimit: 5, label: '20% Backend Test' },
    adminLogin.data.token
  );
  assert.equal(promoRes.status, 200);
  assert.equal(promoRes.data.promo.code, 'BACKEND20');

  const commRes = await ctx.apiFetch('PATCH', '/api/v1/admin/settings', { commissionPct: 12 }, adminLogin.data.token);
  assert.equal(commRes.status, 200);
  assert.equal(commRes.data.commissionPct, 12);

  // 4. Customer cannot post unbooked review (403)
  const unbookedRev = await ctx.apiFetch(
    'POST',
    '/api/v1/turfs/turf-aether-badminton/reviews',
    { rating: 5, comment: 'Never visited' },
    aaravLogin.data.token
  );
  assert.equal(unbookedRev.status, 403);

  // 5. Customer books deposit booking, checks in with UPI gate balance, reviews & opens ticket
  const targetDate = format.addDaysIso(format.getTodayIso(ctx.refNow), 2);
  const bookingRes = await ctx.apiFetch(
    'POST',
    '/api/v1/bookings',
    {
      turfId: 'turf-apex-football',
      date: targetDate,
      hours: [19],
      paymentMode: 'advance',
      promoCode: 'BACKEND20',
      playerName: 'Aarav',
      playerPhone: '9876543210',
    },
    aaravLogin.data.token
  );
  assert.equal(bookingRes.status, 201);
  const booked = bookingRes.data.bookings[0];
  assert.ok(booked.platformFee > 0);

  const checkinRes = await ctx.apiFetch(
    'POST',
    '/api/v1/owner/checkin',
    { bookingId: booked.id, pin: booked.checkInPin, gatePaymentMethod: 'UPI' },
    vikramLogin.data.token
  );
  assert.equal(checkinRes.status, 200);
  assert.equal(checkinRes.data.booking.gatePaymentMethod, 'UPI');
  assert.equal(checkinRes.data.booking.balanceAtVenue, 0);

  const revRes = await ctx.apiFetch(
    'POST',
    '/api/v1/turfs/turf-apex-football/reviews',
    { rating: 5, comment: 'Top floodlit pitch!' },
    aaravLogin.data.token
  );
  assert.equal(revRes.status, 201);

  const replyRes = await ctx.apiFetch(
    'POST',
    `/api/v1/owner/reviews/${revRes.data.review.id}/reply`,
    { reply: 'Thanks for playing with us!' },
    vikramLogin.data.token
  );
  assert.equal(replyRes.status, 200);
  assert.equal(replyRes.data.review.ownerReply, 'Thanks for playing with us!');

  const ticketRes = await ctx.apiFetch(
    'POST',
    '/api/v1/tickets',
    { bookingId: booked.id, turfId: 'turf-apex-football', subject: 'Parking lighting dim', message: 'Bay 4 lamp flickering.' },
    aaravLogin.data.token
  );
  assert.equal(ticketRes.status, 201);

  const resolveTicket = await ctx.apiFetch(
    'PATCH',
    `/api/v1/admin/tickets/${ticketRes.data.ticket.id}`,
    { status: 'resolved', adminNote: 'Technician scheduled.' },
    adminLogin.data.token
  );
  assert.equal(resolveTicket.status, 200);
  assert.equal(resolveTicket.data.ticket.status, 'resolved');

  // 6. Owner bulk block & upload validation
  const bulkRes = await ctx.apiFetch(
    'POST',
    '/api/v1/owner/slots/bulk-block',
    { turfId: 'turf-apex-football', dates: [targetDate], hours: [8, 9], action: 'block', note: 'Turf brushing' },
    vikramLogin.data.token
  );
  assert.equal(bulkRes.status, 200);
  assert.equal(bulkRes.data.updatedCount, 2);

  // 7. Admin overview includes payouts, promos, auditLogs & tickets
  const overview = await ctx.apiFetch('GET', '/api/v1/admin/overview', undefined, adminLogin.data.token);
  assert.equal(overview.status, 200);
  assert.ok(Array.isArray(overview.data.payouts) && overview.data.payouts.length > 0);
  assert.ok(Array.isArray(overview.data.auditLogs) && overview.data.auditLogs.length > 0);
  assert.ok(Array.isArray(overview.data.tickets) && overview.data.tickets.some((tItem) => tItem.id === ticketRes.data.ticket.id));
});

test('Production Hardening: static allowlist blocks sensitive files, HEAD /health works, media persists in SQLite, proxy rate limit & reschedule pricing sync', async (t) => {
  const ctx = await startTestServer({ rateLimitMax: 2, allowAdminReset: false });
  t.after(() => ctx.close());

  // 1. Static allowlist blocks internal repo files, allows web shell
  for (const blockedPath of ['/.env', '/server/server.js', '/tests/backend.test.js', '/render.yaml', '/supabase/schema.sql', '/package.json']) {
    const blocked = await fetch(`${ctx.baseUrl}${blockedPath}`);
    assert.equal(blocked.status, 403, `Expected 403 for ${blockedPath}`);
  }
  const indexRes = await fetch(`${ctx.baseUrl}/`);
  assert.equal(indexRes.status, 200);
  const headHealth = await fetch(`${ctx.baseUrl}/api/v1/health`, { method: 'HEAD' });
  assert.equal(headHealth.status, 200);

  // 2. X-Forwarded-For separates rate-limit buckets per client IP behind proxy
  const ip1A = await ctx.apiFetch('POST', '/api/v1/auth/reset-request', { email: 'aarav@turfgrid.in' }, null, { 'x-forwarded-for': '203.0.113.10' });
  const ip1B = await ctx.apiFetch('POST', '/api/v1/auth/reset-request', { email: 'aarav@turfgrid.in' }, null, { 'x-forwarded-for': '203.0.113.10' });
  const ip1Blocked = await ctx.apiFetch('POST', '/api/v1/auth/reset-request', { email: 'aarav@turfgrid.in' }, null, { 'x-forwarded-for': '203.0.113.10' });
  const ip2Allowed = await ctx.apiFetch('POST', '/api/v1/auth/reset-request', { email: 'aarav@turfgrid.in' }, null, { 'x-forwarded-for': '203.0.113.25' });
  assert.equal(ip1A.status, 200);
  assert.equal(ip1B.status, 200);
  assert.equal(ip1Blocked.status, 429);
  assert.equal(ip2Allowed.status, 200);

  // 3. Production reset endpoint disabled (allowAdminReset: false -> 403)
  const adminLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'admin@turfgrid.in', password: 'Admin@123' }, null, { 'x-forwarded-for': '198.51.100.1' });
  assert.equal(adminLogin.status, 200);
  const ov = await ctx.apiFetch('GET', '/api/v1/admin/overview', undefined, adminLogin.data.token);
  assert.equal('allowDemoReset' in ov.data, false);
  const blockedReset = await ctx.apiFetch('POST', '/api/v1/admin/reset', {}, adminLogin.data.token);
  assert.equal(blockedReset.status, 403);

  // 4. Media upload persists in SQLite uploaded_media and serves binary over /api/v1/media/:id
  const ownerLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'owner@turfgrid.in', password: 'Owner@123' }, null, { 'x-forwarded-for': '198.51.100.2' });
  assert.equal(ownerLogin.status, 200);
  const tinyPngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const upRes = await ctx.apiFetch(
    'POST',
    '/api/v1/owner/uploads',
    { filename: 'pitch.png', dataUrl: `data:image/png;base64,${tinyPngB64}` },
    ownerLogin.data.token
  );
  assert.equal(upRes.status, 201);
  assert.match(upRes.data.url, /^\/api\/v1\/media\/arena-/);

  const imgFetch = await fetch(`${ctx.baseUrl}${upRes.data.url}`);
  assert.equal(imgFetch.status, 200);
  assert.equal(imgFetch.headers.get('content-type'), 'image/png');
  const buf = Buffer.from(await imgFetch.arrayBuffer());
  assert.ok(buf.length > 20);

  // 5. Reschedule keeps live DB promo discount and special date priceOverrides in sync
  const nextDate = format.addDaysIso(format.getTodayIso(ctx.refNow), 3);
  await ctx.apiFetch(
    'POST',
    '/api/v1/admin/promos',
    { code: 'RESCHED20', type: 'percent', value: 20, maxDiscount: 1000, minSubtotal: 500, label: '20% Resched' },
    adminLogin.data.token
  );
  await ctx.apiFetch(
    'POST',
    '/api/v1/owner/turfs',
    {
      id: 'turf-apex-football',
      name: 'Apex Arena 7v7 Turf',
      sport: 'Football',
      neighborhood: 'Koramangala',
      city: 'Bengaluru',
      baseRate: 1800,
      primeRate: 2400,
      priceOverrides: { [nextDate]: { baseRate: 3000, primeRate: 4000 } },
    },
    ownerLogin.data.token
  );

  const aaravLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', { email: 'aarav@turfgrid.in', password: 'Player@123' }, null, { 'x-forwarded-for': '198.51.100.3' });
  const initialDate = format.addDaysIso(format.getTodayIso(ctx.refNow), 2);
  const bRes = await ctx.apiFetch(
    'POST',
    '/api/v1/bookings',
    { turfId: 'turf-apex-football', date: initialDate, hours: [19], promoCode: 'RESCHED20', playerName: 'Aarav', playerPhone: '9876543210' },
    aaravLogin.data.token
  );
  assert.equal(bRes.status, 201);
  const resch = await ctx.apiFetch(
    'PATCH',
    `/api/v1/bookings/${bRes.data.bookings[0].id}/reschedule`,
    { date: nextDate, hours: [19] },
    aaravLogin.data.token
  );
  assert.equal(resch.status, 200);
  // 4000 prime override -> 20% off (800) => 3200 + 5% GST (160) => 3360
  assert.equal(resch.data.booking.discountAmount, 800);
  assert.equal(resch.data.booking.grandTotal, 3360);
});

test('End-to-End Real Auth: Email OTP verification, account lockout, HttpOnly revocable cookie sessions, password reset & Google OAuth', async (t) => {
  const prevGid = process.env.GOOGLE_CLIENT_ID;
  const prevGsec = process.env.GOOGLE_CLIENT_SECRET;
  process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
  process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

  const ctx = await startTestServer({ rateLimitMax: 25, exposeDevOtp: true });
  t.after(() => {
    if (prevGid === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevGid;
    if (prevGsec === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = prevGsec;
    return ctx.close();
  });

  // 1. Auth providers capability endpoint reflects Google OAuth
  const prov = await ctx.apiFetch('GET', '/api/v1/auth/providers');
  assert.equal(prov.status, 200);
  assert.equal(prov.data.googleEnabled, true);

  // 2. Google OAuth redirect & CSRF state cookie
  const oauthInit = await fetch(`${ctx.baseUrl}/api/v1/auth/google`, { redirect: 'manual' });
  assert.equal(oauthInit.status, 302);
  const loc = oauthInit.headers.get('location') || '';
  assert.match(loc, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth/);
  assert.match(oauthInit.headers.get('set-cookie') || '', /tg_oauth_state=/);

  // 3. Signup creates unverified user, sets HttpOnly cookie, issues OTP -> verify OTP works
  const regRaw = await fetch(`${ctx.baseUrl}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Riya Kapoor',
      email: 'riya.auth@turfgrid.in',
      phone: '9876501234',
      password: 'RiyaPass123',
      role: 'customer',
    }),
  });
  assert.equal(regRaw.status, 201);
  const setCookie = regRaw.headers.get('set-cookie') || '';
  assert.match(setCookie, /tg_session=/);
  assert.match(setCookie, /HttpOnly/i);
  const cookiePair = setCookie.split(';')[0];

  const regJson = await regRaw.json();
  assert.equal(regJson.user.emailVerified, false);
  assert.match(regJson.devPreviewCode, /^\d{6}$/);

  // Cookie auth works on /api/v1/auth/me without Authorization Bearer header
  const meCookie = await fetch(`${ctx.baseUrl}/api/v1/auth/me`, { headers: { Cookie: cookiePair } });
  assert.equal(meCookie.status, 200);

  // Wrong OTP rejected, right OTP flips emailVerified to true
  const badOtp = await fetch(`${ctx.baseUrl}/api/v1/auth/verify-email/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
    body: JSON.stringify({ code: '000000' }),
  });
  assert.equal(badOtp.status, 400);

  const okOtp = await fetch(`${ctx.baseUrl}/api/v1/auth/verify-email/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
    body: JSON.stringify({ code: regJson.devPreviewCode }),
  });
  assert.equal(okOtp.status, 200);
  assert.equal((await okOtp.json()).user.emailVerified, true);

  // 4. Multiple device sessions & change-password revokes secondary sessions
  const dev2Login = await ctx.apiFetch('POST', '/api/v1/auth/login', {
    email: 'riya.auth@turfgrid.in',
    password: 'RiyaPass123',
  });
  assert.equal(dev2Login.status, 200);
  const sessList = await ctx.apiFetch('GET', '/api/v1/auth/sessions', undefined, regJson.token);
  assert.equal(sessList.status, 200);
  assert.ok(sessList.data.sessions.length >= 2);

  const chPw = await ctx.apiFetch(
    'POST',
    '/api/v1/auth/change-password',
    { currentPassword: 'RiyaPass123', newPassword: 'RiyaNewPass99' },
    regJson.token
  );
  assert.equal(chPw.status, 200);

  // Device 2 JWT is revoked cleanly on server, while Device 1 stays active
  const dev2Me = await ctx.apiFetch('GET', '/api/v1/auth/me', undefined, dev2Login.data.token);
  assert.equal(dev2Me.status, 401);
  const dev1Me = await ctx.apiFetch('GET', '/api/v1/auth/me', undefined, regJson.token);
  assert.equal(dev1Me.status, 200);

  // 5. Logout revokes Device 1 session immediately
  const out = await ctx.apiFetch('POST', '/api/v1/auth/logout', {}, regJson.token);
  assert.equal(out.status, 200);
  const dev1AfterOut = await ctx.apiFetch('GET', '/api/v1/auth/me', undefined, regJson.token);
  assert.equal(dev1AfterOut.status, 401);

  // 6. 5 consecutive wrong passwords lock out account (429)
  for (let i = 0; i < 5; i++) {
    const wrong = await ctx.apiFetch('POST', '/api/v1/auth/login', {
      email: 'riya.auth@turfgrid.in',
      password: 'WrongPassword0',
    });
    assert.equal(wrong.status, 401);
  }
  const locked = await ctx.apiFetch('POST', '/api/v1/auth/login', {
    email: 'riya.auth@turfgrid.in',
    password: 'RiyaNewPass99',
  });
  assert.equal(locked.status, 429);

  // 7. Reset password unlocks account cleanly
  const rstReq = await ctx.apiFetch('POST', '/api/v1/auth/reset-request', { email: 'riya.auth@turfgrid.in' });
  assert.equal(rstReq.status, 200);
  assert.match(rstReq.data.resetToken, /^\d{6}$/);
  const rstConf = await ctx.apiFetch('POST', '/api/v1/auth/reset-confirm', {
    email: 'riya.auth@turfgrid.in',
    token: rstReq.data.resetToken,
    newPassword: 'RiyaUnlocked88',
  });
  assert.equal(rstConf.status, 200);
  const loginAfterReset = await ctx.apiFetch('POST', '/api/v1/auth/login', {
    email: 'riya.auth@turfgrid.in',
    password: 'RiyaUnlocked88',
  });
  assert.equal(loginAfterReset.status, 200);
});

test('Production hardening: CSP headers, favicon/robots, guest session check, CSRF guard, no demo toggles, and Admin-only VIP governance', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const guestSes = await ctx.apiFetch('GET', '/api/v1/auth/session');
  assert.equal(guestSes.status, 200);
  assert.equal(guestSes.data.authenticated, false);
  assert.equal(guestSes.data.user, null);

  const healthRes = await fetch(`${ctx.baseUrl}/api/v1/health`);
  assert.equal(healthRes.status, 200);
  const csp = healthRes.headers.get('content-security-policy') || '';
  assert.ok(csp.includes("default-src 'self'"), 'Expected strict default-src self CSP header');

  const favRes = await fetch(`${ctx.baseUrl}/favicon.ico`);
  assert.equal(favRes.status, 204);

  const robotsRes = await fetch(`${ctx.baseUrl}/robots.txt`);
  assert.equal(robotsRes.status, 200);
  const robotsText = await robotsRes.text();
  assert.ok(robotsText.includes('User-agent: *'));

  const providersRes = await ctx.apiFetch('GET', '/api/v1/auth/providers');
  assert.equal(providersRes.status, 200);
  assert.equal('demoVipToggleEnabled' in providersRes.data, false);

  const reg = await ctx.apiFetch('POST', '/api/v1/auth/register', {
    name: 'Kabir Tester',
    email: 'kabir.hardening@turfgrid.in',
    phone: '9876543111',
    password: 'Password@123',
    role: 'customer',
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.user.vipMember, false);
  assert.equal('devPreviewCode' in reg.data, false);

  const setCookie = reg.headers.get('set-cookie') || '';
  const cookiePair = setCookie.split(';')[0];
  assert.ok(cookiePair.startsWith('tg_session='), 'Expected HttpOnly session cookie on register');

  // Cross-origin cookie-only mutation must be rejected by CSRF origin guard
  const csrfBlocked = await ctx.apiFetch(
    'PATCH',
    '/api/v1/auth/profile',
    { name: 'Tampered Name' },
    null,
    {
      Cookie: cookiePair,
      Origin: 'https://evil.example.com',
    }
  );
  assert.equal(csrfBlocked.status, 403);

  // Customer cannot self-promote to VIP in profile endpoint (VIP is strictly Admin-governed)
  const selfVipAttempt = await ctx.apiFetch(
    'PATCH',
    '/api/v1/auth/profile',
    { name: 'Kabir Verified', vipMember: true },
    reg.data.token
  );
  assert.equal(selfVipAttempt.status, 200);
  assert.equal(selfVipAttempt.data.user.vipMember, false);

  // Admin can grant and revoke VIP status for the customer
  const adminLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', {
    email: 'admin@turfgrid.in',
    password: process.env.ADMIN_PASSWORD || 'Admin@123',
  });
  assert.equal(adminLogin.status, 200);

  const grantRes = await ctx.apiFetch(
    'PATCH',
    `/api/v1/admin/users/${encodeURIComponent(reg.data.user.id)}/vip`,
    { vipMember: true },
    adminLogin.data.token
  );
  assert.equal(grantRes.status, 200);
  assert.equal(grantRes.data.user.vipMember, true);

  const revokeRes = await ctx.apiFetch(
    'PATCH',
    `/api/v1/admin/users/${encodeURIComponent(reg.data.user.id)}/vip`,
    { vipMember: false },
    adminLogin.data.token
  );
  assert.equal(revokeRes.status, 200);
  assert.equal(revokeRes.data.user.vipMember, false);
});

test('Production seeding randomizes starter passwords without overrides & syncStarterAccounts updates modified credentials', async () => {
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    JWT_SECRET: process.env.JWT_SECRET,
    KEEP_STARTER_PASSWORDS: process.env.KEEP_STARTER_PASSWORDS,
    KEEP_DEMO_PASSWORDS: process.env.KEEP_DEMO_PASSWORDS,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  };
  let ctx = null;
  try {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'prod-test-strong-secret-0123456789abcdef';
    process.env.ADMIN_PASSWORD = 'ProdAdminStrongPassword99!';
    delete process.env.KEEP_STARTER_PASSWORDS;
    delete process.env.KEEP_DEMO_PASSWORDS;

    ctx = await startTestServer({ accountsConfig: null, ignoreLocalAccountsFile: true });
    const providersRes = await ctx.apiFetch('GET', '/api/v1/auth/providers');
    assert.equal(providersRes.status, 200);
    assert.equal('demoVipToggleEnabled' in providersRes.data, false);

    // Fallback example customer must NOT log in with template placeholder password in production
    const badDemoLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', {
      email: 'player1@example.com',
      password: 'ReplaceWithStrongPassword1',
    });
    assert.equal(badDemoLogin.status, 401);

    // Configured ADMIN_PASSWORD still works cleanly
    const prodAdminLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', {
      email: 'admin@example.com',
      password: 'ProdAdminStrongPassword99!',
    });
    assert.equal(prodAdminLogin.status, 200);

    // syncStarterAccounts updates modified account name, email & password cleanly
    const updatedAccounts = TEST_ACCOUNTS.map((a) =>
      a.id === 'user-player-aarav'
        ? { ...a, name: 'Rohan Updated', email: 'rohan.new@turfgrid.in', password: 'CustomNewPass77!' }
        : a
    );
    process.env.KEEP_STARTER_PASSWORDS = 'true';
    const syncRes = syncStarterAccounts(ctx.turfDb, { accountsConfig: updatedAccounts });
    assert.equal(syncRes.skippedUnchanged, false);

    const oldLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', {
      email: 'aarav@turfgrid.in',
      password: 'Player@123',
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', {
      email: 'rohan.new@turfgrid.in',
      password: 'CustomNewPass77!',
    });
    assert.equal(newLogin.status, 200);
    assert.equal(newLogin.data.user.name, 'Rohan Updated');
  } finally {
    if (ctx) await ctx.close();
    for (const key of Object.keys(prevEnv)) {
      if (prevEnv[key] === undefined) delete process.env[key];
      else process.env[key] = prevEnv[key];
    }
  }
});

test('Automated Razorpay refunds on cancellation, webhook updates, and Supabase Storage media upload vs SQLite fallback', async () => {
  const nodeCrypto = require('node:crypto');
  const prevEnv = {
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_MEDIA_BUCKET: process.env.SUPABASE_MEDIA_BUCKET,
  };

  const recordedRequests = [];
  let refundMode = 'pending';
  const mockFetch = async (url, init) => {
    const u = String(url);
    recordedRequests.push({ url: u, method: init?.method || 'GET', headers: init?.headers || {}, body: init?.body });

    if (u.startsWith('https://api.razorpay.com/v1/payments/') && u.endsWith('/refund')) {
      if (refundMode === 'error') {
        return {
          ok: false,
          status: 502,
          json: async () => ({ error: { description: 'Upstream Razorpay gateway error' } }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'rfnd_test_9001', status: refundMode }),
      };
    }

    if (u.includes('/storage/v1/bucket')) {
      return { ok: true, status: 200, json: async () => ({ name: 'turfgrid-media' }) };
    }
    if (u.includes('/storage/v1/object/turfgrid-media/')) {
      return { ok: true, status: 200, json: async () => ({ Key: 'turfgrid-media/uploaded.png' }) };
    }
    throw new Error(`Unexpected external fetch URL in test: ${u}`);
  };

  const refNow = new Date(2026, 10, 27, 10, 0, 0);
  const today = format.getTodayIso(refNow);
  const tomorrow = format.addDaysIso(today, 1);

  let ctx = null;
  try {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_key_1';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_1';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_wh_secret_1';
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const { server, turfDb } = createTurfServer({
      dbPath: ':memory:',
      refDate: refNow,
      accountsConfig: TEST_ACCOUNTS,
      fetchImpl: mockFetch,
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const apiFetch = async (method, p, body, token, extraHeaders) => {
      const headers = { 'Content-Type': 'application/json', ...(extraHeaders || {}) };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${baseUrl}${p}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, data: await res.json() };
    };
    ctx = { server, turfDb, baseUrl, apiFetch, close: () => new Promise((r) => server.close(() => { turfDb.db.close(); r(); })) };

    const [playerLogin, ownerLogin, adminLogin] = await Promise.all([
      apiFetch('POST', '/api/v1/auth/login', { email: 'aarav@turfgrid.in', password: 'Player@123' }),
      apiFetch('POST', '/api/v1/auth/login', { email: 'owner@turfgrid.in', password: 'Owner@123' }),
      apiFetch('POST', '/api/v1/auth/login', { email: 'admin@turfgrid.in', password: 'Admin@123' }),
    ]);

    // 1. Upload fallback to SQLite when SUPABASE env vars are missing
    const tinyPngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const localUp = await apiFetch(
      'POST',
      '/api/v1/owner/uploads',
      { filename: 'local.png', dataUrl: `data:image/png;base64,${tinyPngB64}` },
      ownerLogin.data.token
    );
    assert.equal(localUp.status, 201);
    assert.equal(localUp.data.storage, 'sqlite');
    assert.match(localUp.data.url, /^\/api\/v1\/media\/arena-/);
    assert.equal(turfDb.db.prepare('SELECT COUNT(*) AS cnt FROM uploaded_media').get().cnt, 1);

    // 2. Supabase Storage object upload bypasses SQLite uploaded_media BLOB table when configured
    process.env.SUPABASE_URL = 'https://demo-proj.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'supabase-service-secret';
    process.env.SUPABASE_MEDIA_BUCKET = 'turfgrid-media';

    const cloudUp = await apiFetch(
      'POST',
      '/api/v1/owner/uploads',
      { filename: 'cloud.png', dataUrl: `data:image/png;base64,${tinyPngB64}` },
      ownerLogin.data.token
    );
    assert.equal(cloudUp.status, 201);
    assert.equal(cloudUp.data.storage, 'supabase');
    assert.match(cloudUp.data.url, /^https:\/\/demo-proj\.supabase\.co\/storage\/v1\/object\/public\/turfgrid-media\/arena-/);
    assert.equal(turfDb.db.prepare('SELECT COUNT(*) AS cnt FROM uploaded_media').get().cnt, 1);

    // 3. Create Razorpay order + verified booking, then cancel >= 6h -> triggers Razorpay refund API
    const ordRes = await apiFetch(
      'POST',
      '/api/v1/payments/create-order',
      { amountInr: 2520, turfId: 'turf-apex-football', date: tomorrow, hours: [19] },
      playerLogin.data.token
    );
    assert.equal(ordRes.status, 201);
    const payId = 'pay_rzp_live_101';
    const sig = nodeCrypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${ordRes.data.orderId}|${payId}`)
      .digest('hex');

    const bookRes = await apiFetch(
      'POST',
      '/api/v1/bookings',
      {
        turfId: 'turf-apex-football',
        date: tomorrow,
        hours: [19],
        playerName: playerLogin.data.user.name,
        playerPhone: playerLogin.data.user.phone,
        paymentOrderId: ordRes.data.orderId,
        paymentTxnId: payId,
        paymentSignature: sig,
      },
      playerLogin.data.token
    );
    assert.equal(bookRes.status, 201);
    const bookingId = bookRes.data.bookings[0].id;
    const paidAmount = bookRes.data.bookings[0].payableNow;
    assert.equal(bookRes.data.bookings[0].capturedAmount, paidAmount);

    const cancelRes = await apiFetch('POST', `/api/v1/bookings/${bookingId}/cancel`, {}, playerLogin.data.token);
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.booking.status, 'cancelled');
    assert.equal(cancelRes.data.booking.refundId, 'rfnd_test_9001');
    assert.equal(cancelRes.data.booking.refundStatus, 'pending');
    assert.equal(cancelRes.data.booking.refundAmount, paidAmount);
    assert.equal(cancelRes.data.booking.refundPolicy, 'full_6h_plus');

    const rzpCall = recordedRequests.find((r) => r.url === `https://api.razorpay.com/v1/payments/${payId}/refund`);
    assert.ok(rzpCall, 'Expected POST to Razorpay refunds REST API');
    assert.match(rzpCall.headers.Authorization, /^Basic /);
    assert.equal(JSON.parse(rzpCall.body).amount, paidAmount * 100);

    // 4. Signed webhook refund.processed flips pending -> refunded
    const whBody = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_test_9001',
            payment_id: payId,
            amount: paidAmount * 100,
            status: 'processed',
          },
        },
      },
    });
    const whSig = nodeCrypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(whBody)
      .digest('hex');

    const whRes = await fetch(`${baseUrl}/api/v1/payments/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': whSig },
      body: whBody,
    });
    assert.equal(whRes.status, 200);

    const ovRes = await apiFetch('GET', '/api/v1/admin/overview', undefined, adminLogin.data.token);
    assert.equal(ovRes.status, 200);
    assert.equal(ovRes.data.kpis.totalRefunded, paidAmount);
    const trackedRefund = ovRes.data.refunds.find((r) => r.id === bookingId);
    assert.equal(trackedRefund.refundStatus, 'refunded');

    // 5. Gateway failure marks refundStatus = 'failed' while releasing slots cleanly
    refundMode = 'error';
    const ord2 = await apiFetch(
      'POST',
      '/api/v1/payments/create-order',
      { amountInr: 1890, turfId: 'turf-apex-football', date: today, hours: [14] }, // 4h from 10 AM -> 50%
      playerLogin.data.token
    );
    const payId2 = 'pay_rzp_live_202';
    const sig2 = nodeCrypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${ord2.data.orderId}|${payId2}`)
      .digest('hex');
    const book2 = await apiFetch(
      'POST',
      '/api/v1/bookings',
      {
        turfId: 'turf-apex-football',
        date: today,
        hours: [14],
        playerName: playerLogin.data.user.name,
        playerPhone: playerLogin.data.user.phone,
        paymentOrderId: ord2.data.orderId,
        paymentTxnId: payId2,
        paymentSignature: sig2,
      },
      playerLogin.data.token
    );
    assert.equal(book2.status, 201);
    const b2Id = book2.data.bookings[0].id;
    const cancel2 = await apiFetch('POST', `/api/v1/bookings/${b2Id}/cancel`, {}, playerLogin.data.token);
    assert.equal(cancel2.status, 200);
    assert.equal(cancel2.data.booking.status, 'cancelled');
    assert.equal(cancel2.data.booking.refundPolicy, 'partial_2h_to_6h');
    assert.equal(cancel2.data.booking.refundAmount, Math.round(book2.data.bookings[0].payableNow * 0.5));
    assert.equal(cancel2.data.booking.refundStatus, 'failed');
  } finally {
    if (ctx) await ctx.close();
    for (const key of Object.keys(prevEnv)) {
      if (prevEnv[key] === undefined) delete process.env[key];
      else process.env[key] = prevEnv[key];
    }
  }
});

test('GET /api/v1/keepalive pings Supabase PostgREST cleanly and /api/v1/health reports overwrite guard state', async () => {
  const prevEnv = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  let ctxNoSupa = null;
  let ctxOkSupa = null;
  let ctxFailSupa = null;

  try {
    // 1. Unconfigured local mode: returns 200 skipped:true and health includes cloudBackupOverwriteProtected
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    ctxNoSupa = await startTestServer();

    const healthRes = await ctxNoSupa.apiFetch('GET', '/api/v1/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.data.cloudBackupOverwriteProtected, false);

    const localKeep = await ctxNoSupa.apiFetch('GET', '/api/v1/keepalive');
    assert.equal(localKeep.status, 200);
    assert.equal(localKeep.data.ok, true);
    assert.equal(localKeep.data.supabaseConfigured, false);
    assert.equal(localKeep.data.skipped, true);

    const headKeep = await fetch(`${ctxNoSupa.baseUrl}/api/v1/keepalive`, { method: 'HEAD' });
    assert.equal(headKeep.status, 200);
    await ctxNoSupa.close();
    ctxNoSupa = null;

    // 2. Configured Supabase mode: pings GET ${SUPABASE_URL}/rest/v1/ with service key headers
    process.env.SUPABASE_URL = 'https://keepalive-test.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb-keepalive-secret-key';
    const seenKeepaliveRequests = [];
    ctxOkSupa = await startTestServer({
      fetchImpl: async (url, init) => {
        seenKeepaliveRequests.push({
          url: String(url),
          method: init && init.method,
          apikey: init && init.headers && init.headers.apikey,
          auth: init && init.headers && init.headers.Authorization,
        });
        return new Response(JSON.stringify({ openapi: '3.0.0' }), { status: 200 });
      },
    });
    const supaOkRes = await ctxOkSupa.apiFetch('GET', '/api/v1/keepalive');
    assert.equal(supaOkRes.status, 200);
    assert.equal(supaOkRes.data.ok, true);
    assert.equal(supaOkRes.data.supabaseConfigured, true);
    assert.equal(supaOkRes.data.supabaseAlive, true);
    assert.equal(seenKeepaliveRequests.length, 1);
    assert.equal(seenKeepaliveRequests[0].url, 'https://keepalive-test.supabase.co/rest/v1/');
    assert.equal(seenKeepaliveRequests[0].apikey, 'sb-keepalive-secret-key');
    assert.equal(seenKeepaliveRequests[0].auth, 'Bearer sb-keepalive-secret-key');
    await ctxOkSupa.close();
    ctxOkSupa = null;

    // 3. Configured Supabase upstream failure / paused project: returns 503 alert
    ctxFailSupa = await startTestServer({
      fetchImpl: async () => new Response('Paused project', { status: 503 }),
    });
    const supaFailRes = await ctxFailSupa.apiFetch('GET', '/api/v1/keepalive');
    assert.equal(supaFailRes.status, 503);
    assert.equal(supaFailRes.data.ok, false);
    assert.equal(supaFailRes.data.supabaseConfigured, true);
    assert.equal(supaFailRes.data.supabaseAlive, false);
  } finally {
    if (ctxNoSupa) await ctxNoSupa.close();
    if (ctxOkSupa) await ctxOkSupa.close();
    if (ctxFailSupa) await ctxFailSupa.close();
    for (const key of Object.keys(prevEnv)) {
      if (prevEnv[key] === undefined) delete process.env[key];
      else process.env[key] = prevEnv[key];
    }
  }
});

test('Google OAuth 2.0 callback links existing accounts, creates customers with backup-password setup, and enforces security checks', async () => {
  const prevEnv = {
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    APP_BASE_URL: process.env.APP_BASE_URL,
  };
  let ctx = null;
  let nextProfile = null;
  const seenGoogleTokenBodies = [];

  try {
    process.env.GOOGLE_CLIENT_ID = 'google-client-e2e';
    process.env.GOOGLE_CLIENT_SECRET = 'google-secret-e2e';
    // Non-loopback APP_BASE_URL should automatically stay on 127.0.0.1 for local loopback requests
    process.env.APP_BASE_URL = 'https://turfgrid-prod.onrender.com';

    ctx = await startTestServer({
      rateLimitMax: 40,
      fetchImpl: async (url, init) => {
        const urlStr = String(url);
        if (urlStr === 'https://oauth2.googleapis.com/token') {
          seenGoogleTokenBodies.push(String(init && init.body ? init.body.toString() : ''));
          return new Response(JSON.stringify({ access_token: 'mock-google-access-token' }), { status: 200 });
        }
        if (urlStr === 'https://openidconnect.googleapis.com/v1/userinfo') {
          return new Response(JSON.stringify(nextProfile), { status: 200 });
        }
        throw new Error(`Unexpected external fetch URL: ${urlStr}`);
      },
    });

    async function beginOAuth(redirectHash = '#/') {
      const res = await fetch(`${ctx.baseUrl}/api/v1/auth/google?redirect=${encodeURIComponent(redirectHash)}`, {
        redirect: 'manual',
      });
      assert.equal(res.status, 302);
      const locUrl = new URL(res.headers.get('location'));
      const rawCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      const stateCookie = (rawCookies.find((c) => c.startsWith('tg_oauth_state=')) || '').split(';')[0];
      assert.ok(stateCookie.startsWith('tg_oauth_state='));
      return {
        state: locUrl.searchParams.get('state'),
        redirectUri: locUrl.searchParams.get('redirect_uri'),
        stateCookie,
      };
    }

    function extractCookies(headers) {
      const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
      return list.map((c) => c.split(';')[0]);
    }

    // 1. New customer Google signup preserves loopback redirect_uri, sets session + flash cookie, and supports initial backup password
    const init1 = await beginOAuth('#/bookings');
    assert.equal(init1.redirectUri, `${ctx.baseUrl}/api/v1/auth/google/callback`);
    nextProfile = {
      sub: 'google-sub-priya-1',
      email: 'priya.google@gmail.com',
      name: 'Priya Google',
      email_verified: true,
    };
    const cb1 = await fetch(
      `${ctx.baseUrl}/api/v1/auth/google/callback?code=auth-code-priya&state=${encodeURIComponent(init1.state)}`,
      { redirect: 'manual', headers: { Cookie: init1.stateCookie } }
    );
    assert.equal(cb1.status, 302);
    assert.equal(cb1.headers.get('location'), '/#/bookings');
    const cookies1 = extractCookies(cb1.headers);
    const sessionCookie1 = cookies1.find((c) => c.startsWith('tg_session='));
    assert.ok(sessionCookie1);
    assert.ok(cookies1.some((c) => c === 'tg_auth_flash=google'));
    assert.match(seenGoogleTokenBodies[0], /redirect_uri=http%3A%2F%2F127\.0\.0\.1/);

    const sessRes1 = await fetch(`${ctx.baseUrl}/api/v1/auth/session`, { headers: { Cookie: sessionCookie1 } });
    const sessJson1 = await sessRes1.json();
    assert.equal(sessJson1.authenticated, true);
    assert.equal(sessJson1.user.email, 'priya.google@gmail.com');
    assert.equal(sessJson1.user.role, 'customer');
    assert.equal(sessJson1.user.authProvider, 'google');
    assert.equal(sessJson1.user.emailVerified, true);
    assert.equal(sessJson1.user.hasLocalPassword, false);

    // Email password login before setting backup password gives helpful Google hint
    const earlyPwLogin = await ctx.apiFetch('POST', '/api/v1/auth/login', {
      email: 'priya.google@gmail.com',
      password: 'AnyPassword1',
    });
    assert.equal(earlyPwLogin.status, 401);
    assert.match(earlyPwLogin.data.error, /Continue with Google/i);

    // Authenticated Google user can set initial backup password without currentPassword
    const setPwRes = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie1 },
      body: JSON.stringify({ currentPassword: '', newPassword: 'PriyaBackup99' }),
    });
    assert.equal(setPwRes.status, 200);
    const setPwJson = await setPwRes.json();
    assert.equal(setPwJson.user.hasLocalPassword, true);

    // Once set, changing password again requires currentPassword, and email login works
    const blockedChange = await fetch(`${ctx.baseUrl}/api/v1/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie1 },
      body: JSON.stringify({ currentPassword: '', newPassword: 'AnotherPass88' }),
    });
    assert.equal(blockedChange.status, 400);

    const localLoginAfter = await ctx.apiFetch('POST', '/api/v1/auth/login', {
      email: 'priya.google@gmail.com',
      password: 'PriyaBackup99',
    });
    assert.equal(localLoginAfter.status, 200);

    // 2. Existing verified Turf Owner links seamlessly and retains role: 'owner'
    const initOwner = await beginOAuth('#/owner');
    nextProfile = {
      sub: 'google-sub-vikram-owner',
      email: 'owner@turfgrid.in',
      name: 'Vikramaditya Singh',
      email_verified: true,
    };
    const cbOwner = await fetch(
      `${ctx.baseUrl}/api/v1/auth/google/callback?code=auth-code-owner&state=${encodeURIComponent(initOwner.state)}`,
      { redirect: 'manual', headers: { Cookie: initOwner.stateCookie } }
    );
    assert.equal(cbOwner.status, 302);
    assert.equal(cbOwner.headers.get('location'), '/#/owner');
    const ownerSession = extractCookies(cbOwner.headers).find((c) => c.startsWith('tg_session='));
    const ownerMe = await fetch(`${ctx.baseUrl}/api/v1/auth/session`, { headers: { Cookie: ownerSession } });
    const ownerMeJson = await ownerMe.json();
    assert.equal(ownerMeJson.user.role, 'owner');
    assert.equal(ownerMeJson.user.verificationStatus, 'verified');

    // 3. Rejection paths: unverified email, suspended account, cancelled OAuth, and invalid state
    const initUnver = await beginOAuth('#/');
    nextProfile = { sub: 'google-sub-unver', email: 'unver@gmail.com', email_verified: false };
    const cbUnver = await fetch(
      `${ctx.baseUrl}/api/v1/auth/google/callback?code=c1&state=${encodeURIComponent(initUnver.state)}`,
      { redirect: 'manual', headers: { Cookie: initUnver.stateCookie } }
    );
    assert.match(cbUnver.headers.get('location') || '', /auth_error=.*verified/i);

    ctx.turfDb.db.prepare("UPDATE users SET account_status = 'suspended' WHERE email = ?").run('priya.google@gmail.com');
    const initSusp = await beginOAuth('#/');
    nextProfile = { sub: 'google-sub-priya-1', email: 'priya.google@gmail.com', email_verified: true };
    const cbSusp = await fetch(
      `${ctx.baseUrl}/api/v1/auth/google/callback?code=c2&state=${encodeURIComponent(initSusp.state)}`,
      { redirect: 'manual', headers: { Cookie: initSusp.stateCookie } }
    );
    assert.match(cbSusp.headers.get('location') || '', /auth_error=.*suspended/i);

    const cbCancel = await fetch(`${ctx.baseUrl}/api/v1/auth/google/callback?error=access_denied`, {
      redirect: 'manual',
    });
    assert.match(cbCancel.headers.get('location') || '', /auth_error=.*cancelled/i);

    const cbBadState = await fetch(`${ctx.baseUrl}/api/v1/auth/google/callback?code=c3&state=tampered`, {
      redirect: 'manual',
    });
    assert.match(cbBadState.headers.get('location') || '', /auth_error=.*Invalid/i);
  } finally {
    if (ctx) await ctx.close();
    for (const key of Object.keys(prevEnv)) {
      if (prevEnv[key] === undefined) delete process.env[key];
      else process.env[key] = prevEnv[key];
    }
  }
});
