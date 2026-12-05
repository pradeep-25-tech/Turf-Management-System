/**
 * Asynchronous Service Facade (TurfService, BookingService, AdminService).
 * Supports 7 sports, City Hubs, VIP Pricing, Atomic Recurring Weekly Series & Sport-Mix Analytics.
 */
(function (root) {
  'use strict';

  const format = root.TurfGrid && root.TurfGrid.format
    ? root.TurfGrid.format
    : require('../utils/format.js');
  const pricing = root.TurfGrid && root.TurfGrid.pricing
    ? root.TurfGrid.pricing
    : require('./pricing.js');
  const seed = root.TurfGrid && root.TurfGrid.seed
    ? root.TurfGrid.seed
    : require('../data/seed.js');
  const adapterMod = root.TurfGrid && root.TurfGrid.storageAdapter
    ? root.TurfGrid.storageAdapter
    : require('./storage-adapter.js');

  const SPORT_IMAGE_MAP = {
    Football: 'assets/images/turf-apex-7v7.jpg',
    Cricket: 'assets/images/turf-strikezone-cricket.jpg',
    Badminton: 'assets/images/turf-aether-badminton.jpg',
    Tennis: 'assets/images/turf-grandslam-tennis.jpg',
    Basketball: 'assets/images/turf-hoops-3x3.jpg',
    Volleyball: 'assets/images/turf-volleyball.jpg',
    Kabaddi: 'assets/images/turf-kabaddi.jpg',
  };

  function isTurfPubliclyVisible(turf, users) {
    if (!turf) return false;
    if (turf.isArchived) return false;
    if (turf.moderationStatus === 'suspended') return false;
    if (turf.ownerVerified === false) return false;
    if (Array.isArray(users) && users.length && turf.ownerId) {
      const owner = users.find((u) => u.id === turf.ownerId);
      if (!owner) return false;
      if (owner.accountStatus === 'suspended') return false;
      if (owner.verificationStatus !== 'verified') return false;
    }
    return true;
  }

  function createServices(customAdapter) {
    const adapter = customAdapter || new adapterMod.LocalStorageAdapter();

    function assertSlotsAvailable(turf, dateStr, hours, db, ignoreBookingId, nowDate) {
      if (!Array.isArray(hours) || hours.length === 0) {
        throw new Error('Select at least one hourly slot to continue.');
      }

      const filteredBookings = ignoreBookingId
        ? db.bookings.filter((b) => b.id !== ignoreBookingId)
        : db.bookings;
      const matrix = pricing.buildSlotMatrix(
        turf,
        dateStr,
        filteredBookings,
        db.blockedSlots,
        nowDate
      );

      for (const hour of hours) {
        const slot = matrix.find((item) => item.hour === Number(hour));
        if (!slot || slot.status !== 'available') {
          const reason = slot ? slot.reason : 'Invalid hour';
          throw new Error(`${dateStr} ${format.formatHourLabel(hour)} is unavailable (${reason}).`);
        }
      }
    }

    const TurfService = {
      async listTurfs(filters) {
        const db = await adapter.fetchSnapshot();
        const opts = filters || {};
        const query = String(opts.search || '').trim().toLowerCase();
        const dateStr = opts.date || format.getTodayIso();

        const publicTurfs = db.turfs.filter((t) => isTurfPubliclyVisible(t, db.users));
        const enriched = publicTurfs.map((turf) => {
          const matrix = pricing.buildSlotMatrix(turf, dateStr, db.bookings, db.blockedSlots);
          const openSlots = matrix.filter((s) => s.status === 'available');
          return {
            ...turf,
            openSlotCount: openSlots.length,
            nextAvailableHours: openSlots.slice(0, 3).map((s) => s.hour),
            isFavorite: (db.favorites || []).includes(turf.id),
          };
        });

        const cities = [...new Set(enriched.map((t) => t.city))].sort();
        const sportCounts = {};
        enriched.forEach((t) => {
          sportCounts[t.sport] = (sportCounts[t.sport] || 0) + 1;
        });

        const filtered = enriched.filter((turf) => {
          if (opts.sport && opts.sport !== 'All' && turf.sport !== opts.sport) return false;
          if (opts.city && opts.city !== 'All' && turf.city !== opts.city) return false;
          if (opts.maxPrice && Number(turf.baseRate) > Number(opts.maxPrice)) return false;
          if (opts.amenity && opts.amenity !== 'All' && !turf.amenities.includes(opts.amenity)) return false;
          if (opts.onlyAvailable && turf.openSlotCount === 0) return false;
          if (query) {
            const haystack = `${turf.name} ${turf.neighborhood} ${turf.city} ${turf.sport} ${turf.surface} ${turf.certification || ''}`.toLowerCase();
            if (!haystack.includes(query)) return false;
          }
          if (opts.timeWindow && opts.timeWindow !== 'all') {
            const matchesWindow = (h) => {
              if (opts.timeWindow === 'morning') return h >= 6 && h <= 11;
              if (opts.timeWindow === 'afternoon') return h >= 12 && h <= 16;
              if (opts.timeWindow === 'evening') return h >= 17 && h <= 22;
              return true;
            };
            const matrix = pricing.buildSlotMatrix(turf, dateStr, db.bookings, db.blockedSlots);
            if (!matrix.some((s) => s.status === 'available' && matchesWindow(s.hour))) {
              return false;
            }
          }
          return true;
        });

        const sortBy = opts.sortBy || 'recommended';
        filtered.sort((a, b) => {
          if (sortBy === 'price-asc') return a.baseRate - b.baseRate;
          if (sortBy === 'price-desc') return b.baseRate - a.baseRate;
          if (sortBy === 'rating') return b.rating - a.rating;
          if (sortBy === 'availability') return b.openSlotCount - a.openSlotCount;
          if (a.featured !== b.featured) return a.featured ? -1 : 1;
          return b.rating - a.rating;
        });

        return {
          turfs: filtered,
          cities,
          sportCounts,
          totalCatalogCount: enriched.length,
          favorites: db.favorites || [],
          totalOpenTonight: enriched.reduce((sum, t) => sum + t.openSlotCount, 0),
        };
      },

      async getTurfDetail(turfId, dateStr) {
        const db = await adapter.fetchSnapshot();
        const turf = db.turfs.find((t) => t.id === turfId);
        if (!turf || !isTurfPubliclyVisible(turf, db.users)) return null;

        const targetDate = dateStr || format.getTodayIso();
        const matrix = pricing.buildSlotMatrix(turf, targetDate, db.bookings, db.blockedSlots);
        const reviews = (db.reviews || []).filter((r) => r.turfId === turfId);
        const isFavorite = (db.favorites || []).includes(turfId);

        return {
          turf,
          matrix,
          reviews,
          isFavorite,
          addons: db.addons || seed.ADDONS,
          categories: db.categories || seed.createDefaultCategories(),
          promoCodes: db.promoCodes || seed.PROMO_CODES,
        };
      },

      async toggleFavorite(turfId) {
        const db = await adapter.fetchSnapshot();
        const favs = new Set(db.favorites || []);
        if (favs.has(turfId)) {
          favs.delete(turfId);
        } else {
          favs.add(turfId);
        }
        db.favorites = [...favs];
        await adapter.saveSnapshot(db);
        return { isFavorite: favs.has(turfId), favorites: db.favorites };
      },

      async addReview(turfId, { author, rating, comment }, currentUser) {
        if (!currentUser) {
          throw new Error('Sign in with your booking account to post a verified review.');
        }
        const cleanAuthor = String(author || currentUser.name || '').trim();
        const cleanComment = String(comment || '').trim();
        const numericRating = Math.min(5, Math.max(1, Number(rating) || 5));
        if (!cleanAuthor || !cleanComment) {
          throw new Error('Please provide your name and review comment.');
        }

        const db = await adapter.fetchSnapshot();
        const turf = db.turfs.find((t) => t.id === turfId);
        if (!turf) throw new Error('Arena not found.');

        if (currentUser.role !== 'admin') {
          const hasBooking = (db.bookings || []).some(
            (b) =>
              b.turfId === turfId &&
              (b.userId === currentUser.id || b.playerPhone === currentUser.phone) &&
              (b.status === 'confirmed' || b.status === 'completed')
          );
          if (!hasBooking) {
            throw new Error('Only customers with an existing booking at this arena can submit a review.');
          }
        }

        const review = {
          id: `rev-${Date.now()}`,
          turfId,
          userId: currentUser.id,
          author: cleanAuthor,
          rating: numericRating,
          comment: cleanComment,
          ownerReply: '',
          date: format.getTodayIso(),
        };

        db.reviews.unshift(review);
        const oldWeight = turf.rating * turf.reviewCount;
        turf.reviewCount += 1;
        turf.rating = Number(((oldWeight + numericRating) / turf.reviewCount).toFixed(1));

        await adapter.saveSnapshot(db);
        return review;
      },
    };

    const BookingService = {
      async listBookings(currentUser) {
        const db = await adapter.fetchSnapshot();
        let list = [...db.bookings];
        if (currentUser && currentUser.role === 'owner') {
          const ownedIds = new Set(
            db.turfs.filter((t) => t.ownerId === currentUser.id).map((t) => t.id)
          );
          list = list.filter((b) => ownedIds.has(b.turfId));
        } else if (currentUser && currentUser.role !== 'admin') {
          list = list.filter(
            (b) => b.userId === currentUser.id || (!b.userId && b.playerPhone === currentUser.phone)
          );
        }
        const sorted = list.sort((a, b) => {
          if (a.date !== b.date) return a.date < b.date ? 1 : -1;
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        });
        return { bookings: sorted, turfs: db.turfs, addons: db.addons || seed.ADDONS };
      },

      async getDayMatrix(turfId, dateStr, ignoreBookingId, nowDate) {
        const db = await adapter.fetchSnapshot();
        const turf = db.turfs.find((t) => t.id === turfId);
        if (!turf) throw new Error('Turf not found.');
        const bookings = ignoreBookingId
          ? db.bookings.filter((b) => b.id !== ignoreBookingId)
          : db.bookings;
        return pricing.buildSlotMatrix(turf, dateStr, bookings, db.blockedSlots, nowDate);
      },

      async createBooking(payload, nowDate, currentUser) {
        const res = await BookingService.createRecurringSeries(
          { ...payload, repeatWeeks: 1 },
          nowDate,
          currentUser
        );
        return { booking: res.bookings[0], turf: res.turf, quote: res.quote };
      },

      async createRecurringSeries(payload, nowDate, currentUser) {
        const playerName = String(payload.playerName || '').trim();
        const playerPhone = String(payload.playerPhone || '').replace(/\D/g, '');
        if (!playerName) throw new Error('Player full name is required.');
        if (playerPhone.length !== 10) {
          throw new Error('Enter a valid 10-digit mobile number.');
        }

        const repeatWeeks = Math.max(1, Math.min(4, Math.round(Number(payload.repeatWeeks) || 1)));
        const db = await adapter.fetchSnapshot();
        const turf = db.turfs.find((t) => t.id === payload.turfId);
        if (!turf) throw new Error('Selected turf does not exist.');
        if (!isTurfPubliclyVisible(turf, db.users)) {
          throw new Error('This turf is unavailable until its owner is verified and approved.');
        }

        const sortedHours = [...new Set((payload.hours || []).map(Number))].sort((a, b) => a - b);
        const dates = [];
        for (let w = 0; w < repeatWeeks; w += 1) {
          dates.push(format.addDaysIso(payload.date, w * 7));
        }

        // Atomic validation across every week BEFORE persisting any booking
        for (const targetDate of dates) {
          assertSlotsAvailable(turf, targetDate, sortedHours, db, null, nowDate);
        }

        const promoCatalog = db.promoCodes || seed.PROMO_CODES;
        const commissionPct = Number(db.commissionPct ?? 10);
        const quote = pricing.calculateQuote({
          turf,
          dateStr: payload.date,
          hours: sortedHours,
          addOnIds: payload.addOnIds || [],
          allAddOns: db.addons || seed.ADDONS,
          promoCode: payload.promoCode || '',
          promoCatalog,
          paymentMode: payload.paymentMode || 'full',
          vipMember: Boolean(payload.vipMember),
          repeatWeeks,
          playerCount: payload.playerCount,
        });

        if (quote.promoCode && db.promoCodes && db.promoCodes[quote.promoCode]) {
          db.promoCodes[quote.promoCode].usedCount = Number(db.promoCodes[quote.promoCode].usedCount || 0) + 1;
        }

        const seriesId = repeatWeeks > 1 ? `SER-${Date.now().toString().slice(-6)}` : '';
        const createdBookings = [];
        let remainingGrand = quote.grandTotal;
        let remainingPayable = quote.payableNow;

        for (let i = 0; i < dates.length; i += 1) {
          const isLast = i === dates.length - 1;
          const perGrand = isLast ? remainingGrand : Math.round(quote.grandTotal / repeatWeeks);
          const perPayable = isLast ? remainingPayable : Math.round(quote.payableNow / repeatWeeks);
          remainingGrand -= perGrand;
          remainingPayable -= perPayable;

          const booking = {
            id: format.generateBookingId(),
            userId: payload.userId || (currentUser && currentUser.id) || undefined,
            seriesId: seriesId || undefined,
            seriesIndex: repeatWeeks > 1 ? i + 1 : undefined,
            seriesTotal: repeatWeeks > 1 ? repeatWeeks : undefined,
            turfId: turf.id,
            turfName: turf.name,
            sport: turf.sport,
            date: dates[i],
            hours: quote.hours,
            playerName,
            playerPhone,
            addOnIds: quote.selectedAddOns.map((a) => a.id),
            promoCode: quote.promoCode,
            vipMember: Boolean(payload.vipMember),
            repeatWeeks,
            paymentMethod: payload.paymentMethod || 'UPI',
            paymentMode: quote.paymentMode,
            slotSubtotal: Math.round(quote.slotSubtotal / repeatWeeks),
            addOnsTotal: Math.round(quote.addOnsTotal / repeatWeeks),
            discountAmount: Math.round(quote.discountAmount / repeatWeeks),
            gstAmount: Math.round(quote.gstAmount / repeatWeeks),
            grandTotal: perGrand,
            payableNow: perPayable,
            balanceAtVenue: Math.max(0, perGrand - perPayable),
            platformFee: Math.round((perGrand * commissionPct) / 100),
            gatePaymentMethod: '',
            status: 'confirmed',
            checkedIn: false,
            checkInPin: format.generateCheckInPin(),
            source: payload.source || 'online',
            createdAt: new Date().toISOString(),
          };
          createdBookings.push(booking);
        }

        db.bookings.unshift(...createdBookings);
        await adapter.saveSnapshot(db);
        return { bookings: createdBookings, turf, quote };
      },

      async rescheduleBooking(bookingId, newDate, newHours, nowDate, currentUser) {
        const db = await adapter.fetchSnapshot();
        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking) throw new Error('Booking not found.');
        const bookingTurf = db.turfs.find((t) => t.id === booking.turfId);
        if (currentUser && currentUser.role === 'owner') {
          if (!bookingTurf || bookingTurf.ownerId !== currentUser.id) {
            throw new Error('Unauthorized: you can only modify bookings for your own turfs.');
          }
        } else if (
          currentUser &&
          currentUser.role !== 'admin' &&
          booking.userId !== currentUser.id &&
          booking.playerPhone !== currentUser.phone
        ) {
          throw new Error('Unauthorized: you can only modify your own bookings.');
        }
        if (booking.status !== 'confirmed') {
          throw new Error('Only confirmed upcoming bookings can be rescheduled.');
        }

        const turf = db.turfs.find((t) => t.id === booking.turfId);
        if (!turf) throw new Error('Associated turf not found.');

        const sortedHours = [...new Set((newHours || []).map(Number))].sort((a, b) => a - b);
        assertSlotsAvailable(turf, newDate, sortedHours, db, bookingId, nowDate);

        const updatedQuote = pricing.calculateQuote({
          turf,
          dateStr: newDate,
          hours: sortedHours,
          addOnIds: booking.addOnIds || [],
          allAddOns: db.addons || seed.ADDONS,
          promoCode: booking.promoCode || '',
          promoCatalog: db.promoCodes || seed.PROMO_CODES,
          paymentMode: booking.paymentMode || 'full',
          vipMember: Boolean(booking.vipMember),
          repeatWeeks: 1,
        });

        const commissionPct = Number(db.commissionPct ?? 10);
        booking.date = newDate;
        booking.hours = updatedQuote.hours;
        booking.slotSubtotal = updatedQuote.slotSubtotal;
        booking.addOnsTotal = updatedQuote.addOnsTotal;
        booking.discountAmount = updatedQuote.discountAmount;
        booking.gstAmount = updatedQuote.gstAmount;
        booking.grandTotal = updatedQuote.grandTotal;
        booking.payableNow = updatedQuote.payableNow;
        booking.balanceAtVenue = updatedQuote.balanceAtVenue;
        booking.platformFee = Math.round((updatedQuote.grandTotal * commissionPct) / 100);

        await adapter.saveSnapshot(db);
        return booking;
      },

      async cancelBooking(bookingId, currentUser, nowDate) {
        const db = await adapter.fetchSnapshot();
        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking) throw new Error('Booking not found.');
        const bookingTurf = db.turfs.find((t) => t.id === booking.turfId);
        if (currentUser && currentUser.role === 'owner') {
          if (!bookingTurf || bookingTurf.ownerId !== currentUser.id) {
            throw new Error('Unauthorized: you can only cancel bookings for your own turfs.');
          }
        } else if (
          currentUser &&
          currentUser.role !== 'admin' &&
          booking.userId !== currentUser.id &&
          booking.playerPhone !== currentUser.phone
        ) {
          throw new Error('Unauthorized: you can only cancel your own bookings.');
        }
        if (booking.status === 'cancelled') {
          throw new Error('Booking is already cancelled.');
        }

        const policyRes = pricing.calculateCancellationRefund({
          booking,
          nowDate: nowDate instanceof Date ? nowDate : new Date(),
          cancelledByRole: currentUser ? currentUser.role : 'customer',
        });
        if (!policyRes.allowed) {
          throw new Error(policyRes.reason || 'Booking cannot be cancelled.');
        }

        const cancelledAt = new Date().toISOString();
        booking.status = 'cancelled';
        booking.cancelledAt = cancelledAt;
        booking.capturedAmount = policyRes.capturedAmount;
        booking.refundAmount = policyRes.refundAmount;
        booking.refundPolicy = policyRes.policy;
        booking.refundStatus = policyRes.refundAmount > 0 ? 'refunded' : 'none';
        booking.refundId = policyRes.refundAmount > 0 ? `ref_local_${Date.now()}` : '';
        booking.refundedAt = policyRes.refundAmount > 0 ? cancelledAt : '';
        await adapter.saveSnapshot(db);
        return booking;
      },
    };

    function assertOwner(currentUser) {
      if (currentUser && currentUser.role !== 'owner') {
        throw new Error('Owner authorization required.');
      }
    }

    function assertVerifiedOwner(currentUser, db) {
      assertOwner(currentUser);
      if (!currentUser) return;
      const liveUser = (db && Array.isArray(db.users) ? db.users.find((u) => u.id === currentUser.id) : null) || currentUser;
      const status = liveUser.verificationStatus || 'verified';
      if (status !== 'verified') {
        throw new Error(
          status === 'rejected'
            ? `Verification rejected: ${liveUser.verificationNote || 'Contact Website Admin.'}`
            : 'Owner verification pending Website Admin approval before managing live turf operations.'
        );
      }
      if (liveUser.accountStatus === 'suspended') {
        throw new Error('Your account is currently suspended by Website Admin.');
      }
    }

    function resolveTurfCategory(turf, categories) {
      if (turf && turf.category) return turf.category;
      return seed.getCategoryForSport(turf ? turf.sport : '', categories);
    }

    const AdminService = {
      async getDashboardData(refDate, currentUser, options) {
        assertOwner(currentUser);
        const db = await adapter.fetchSnapshot();
        const today = format.getTodayIso(refDate);
        const opts = options || {};
        const activeCategory = opts.category && opts.category !== 'All' ? opts.category : 'All';
        const categories = db.categories || seed.createDefaultCategories();
        const addons = db.addons || seed.ADDONS;

        const baseTurfs =
          currentUser && currentUser.role === 'owner'
            ? db.turfs.filter((t) => t.ownerId === currentUser.id)
            : db.turfs;
        const ownedTurfIds = new Set(baseTurfs.map((t) => t.id));
        const baseBookings =
          currentUser && currentUser.role === 'owner'
            ? db.bookings.filter((b) => ownedTurfIds.has(b.turfId))
            : db.bookings;

        const liveOwner =
          currentUser && Array.isArray(db.users)
            ? db.users.find((u) => u.id === currentUser.id) || currentUser
            : currentUser;

        const turfById = new Map(baseTurfs.map((t) => [t.id, t]));
        const resolveBookingCategory = (b) => {
          const matchedTurf = turfById.get(b.turfId);
          return matchedTurf && matchedTurf.category
            ? matchedTurf.category
            : seed.getCategoryForSport(b.sport, categories);
        };

        const allActiveBookings = baseBookings.filter((b) => b.status !== 'cancelled');
        const categorySummaries = (categories.sportCategories || []).map((cat) => {
          const catTurfs = baseTurfs.filter((t) => resolveTurfCategory(t, categories) === cat.name);
          const catBookings = allActiveBookings.filter((b) => resolveBookingCategory(b) === cat.name);
          return {
            ...cat,
            turfCount: catTurfs.length,
            bookingCount: catBookings.length,
            revenue: catBookings.reduce((sum, b) => sum + b.grandTotal, 0),
          };
        });

        const scopedTurfs =
          activeCategory === 'All'
            ? baseTurfs
            : baseTurfs.filter((t) => resolveTurfCategory(t, categories) === activeCategory);
        const scopedBookings =
          activeCategory === 'All'
            ? baseBookings
            : baseBookings.filter((b) => resolveBookingCategory(b) === activeCategory);
        const scopedActive = scopedBookings.filter((b) => b.status !== 'cancelled');
        const scopedTurfIds = new Set(scopedTurfs.map((t) => t.id));
        const scopedBlocked = (db.blockedSlots || []).filter((blk) => scopedTurfIds.has(blk.turfId));

        const todayRevenue = scopedActive
          .filter((b) => b.date === today)
          .reduce((sum, b) => sum + b.grandTotal, 0);
        const totalRevenue = scopedActive.reduce((sum, b) => sum + b.grandTotal, 0);
        const upcomingCount = scopedBookings.filter(
          (b) => b.status === 'confirmed' && b.date >= today
        ).length;
        const vipBookingsCount = scopedActive.filter((b) => Boolean(b.vipMember)).length;
        const conciergeAttachCount = scopedActive.filter(
          (b) => Array.isArray(b.addOnIds) && b.addOnIds.length > 0
        ).length;

        const chartDates = [-4, -3, -2, -1, 0, 1, 2].map((offset) => format.addDaysIso(today, offset));
        const dailySeries = chartDates.map((iso) => {
          const dayRev = scopedActive
            .filter((b) => b.date === iso)
            .reduce((sum, b) => sum + b.grandTotal, 0);
          return {
            iso,
            label: iso === today ? 'Today' : format.formatDateHuman(iso, refDate).split(',')[0],
            revenue: dayRev,
            isToday: iso === today,
          };
        });

        const totalPossibleSlots = scopedTurfs.length * pricing.OPERATING_HOURS.length;
        const bookedTodayHours = scopedActive
          .filter((b) => b.date === today)
          .reduce((sum, b) => sum + b.hours.length, 0);
        const occupancyPct = totalPossibleSlots
          ? Math.round((bookedTodayHours / totalPossibleSlots) * 100)
          : 0;

        const mixMap = {};
        scopedActive.forEach((b) => {
          const key = activeCategory === 'All' ? resolveBookingCategory(b) : b.sport;
          if (!mixMap[key]) {
            mixMap[key] = { category: key, revenue: 0, bookings: 0 };
          }
          mixMap[key].revenue += b.grandTotal;
          mixMap[key].bookings += 1;
        });
        const sportMixSeries = Object.values(mixMap).sort((a, b) => b.revenue - a.revenue);

        const typeBuckets = {
          'Black VIP': { label: 'Black VIP', bookings: 0, revenue: 0 },
          'Weekly Series': { label: 'Weekly Series', bookings: 0, revenue: 0 },
          'Walk-In Desk': { label: 'Walk-In Desk', bookings: 0, revenue: 0 },
          'Standard Online': { label: 'Standard Online', bookings: 0, revenue: 0 },
        };
        scopedActive.forEach((b) => {
          let key = 'Standard Online';
          if (b.source === 'walk-in') key = 'Walk-In Desk';
          else if (b.vipMember) key = 'Black VIP';
          else if ((b.seriesTotal || 1) > 1) key = 'Weekly Series';
          typeBuckets[key].bookings += 1;
          typeBuckets[key].revenue += b.grandTotal;
        });
        const bookingTypeMix = Object.values(typeBuckets).sort((a, b) => b.revenue - a.revenue);

        const cityMap = {};
        scopedActive.forEach((b) => {
          const t = turfById.get(b.turfId);
          const city = t ? t.city : 'Other';
          if (!cityMap[city]) {
            cityMap[city] = { label: city, bookings: 0, revenue: 0 };
          }
          cityMap[city].bookings += 1;
          cityMap[city].revenue += b.grandTotal;
        });
        const cityMix = Object.values(cityMap).sort((a, b) => b.revenue - a.revenue);

        const turfUtilization = scopedTurfs.map((turf) => {
          const turfActive = scopedActive.filter((b) => b.turfId === turf.id);
          const hours = turfActive.reduce((sum, b) => sum + b.hours.length, 0);
          const todayHours = turfActive
            .filter((b) => b.date === today)
            .reduce((sum, b) => sum + b.hours.length, 0);
          const rev = turfActive.reduce((sum, b) => sum + b.grandTotal, 0);
          return {
            id: turf.id,
            name: turf.name,
            sport: turf.sport,
            category: resolveTurfCategory(turf, categories),
            hours,
            todayHours,
            todayOccupancyPct: Math.min(100, Math.round((todayHours / pricing.OPERATING_HOURS.length) * 100)),
            revenue: rev,
          };
        });
        turfUtilization.sort((a, b) => b.revenue - a.revenue);

        const nowMs = (refDate instanceof Date ? refDate : new Date()).getTime();
        const todayActive = scopedActive.filter((b) => b.date === today);
        const collectedOnlineToday = todayActive.reduce(
          (sum, b) => sum + Number(b.payableNow !== undefined ? b.payableNow : b.grandTotal),
          0
        );
        const balanceDueAtGateToday = todayActive
          .filter((b) => b.status === 'confirmed' && !b.checkedIn)
          .reduce((sum, b) => sum + Number(b.balanceAtVenue || 0), 0);
        const pendingCheckInsTodayCount = todayActive.filter(
          (b) => b.status === 'confirmed' && !b.checkedIn
        ).length;
        const checkedInTodayCount = todayActive.filter(
          (b) => Boolean(b.checkedIn) || b.status === 'completed'
        ).length;
        const activeHoldsCount = (db.slotHolds || db.holds || []).filter(
          (h) => scopedTurfIds.has(h.turfId) && Number(h.expiresAt) > nowMs
        ).length;

        const arrivalsQueue = scopedActive
          .filter((b) => b.status === 'confirmed' && !b.checkedIn && b.date >= today)
          .map((b) => ({
            ...b,
            category: resolveBookingCategory(b),
            earliestHour: Array.isArray(b.hours) && b.hours.length ? Math.min(...b.hours) : 0,
          }))
          .sort((a, b) =>
            a.date !== b.date ? a.date.localeCompare(b.date) : a.earliestHour - b.earliestHour
          )
          .slice(0, 8);

        return {
          activeCategory,
          kpis: {
            todayRevenue,
            totalRevenue,
            collectedOnlineToday,
            balanceDueAtGateToday,
            pendingCheckInsTodayCount,
            checkedInTodayCount,
            activeHoldsCount,
            upcomingCount,
            occupancyPct,
            vipBookingsCount,
            conciergeAttachCount,
            topTurfName: turfUtilization[0] ? turfUtilization[0].name : '—',
          },
          arrivalsQueue,
          dailySeries,
          sportMixSeries,
          bookingTypeMix,
          cityMix,
          turfUtilization,
          categorySummaries,
          categories,
          addons,
          reviews: (db.reviews || []).filter((r) => scopedTurfIds.has(r.turfId)),
          payoutSummary: (() => {
            const pct = Number(db.commissionPct ?? 10);
            const fee = Math.round((totalRevenue * pct) / 100);
            return {
              commissionPct: pct,
              grossRevenue: totalRevenue,
              platformCommission: fee,
              netPayout: Math.max(0, totalRevenue - fee),
            };
          })(),
          turfs: scopedTurfs.map((t) => ({ ...t, category: resolveTurfCategory(t, categories) })),
          allTurfs: baseTurfs.map((t) => ({ ...t, category: resolveTurfCategory(t, categories) })),
          ownerVerification: {
            status: liveOwner ? (liveOwner.verificationStatus || 'verified') : 'verified',
            note: liveOwner ? (liveOwner.verificationNote || '') : '',
            businessName: liveOwner ? (liveOwner.businessName || '') : '',
          },
          bookings: [...scopedBookings]
            .map((b) => ({ ...b, category: resolveBookingCategory(b) }))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
          blockedSlots: scopedBlocked,
        };
      },

      async toggleSlotBlock(turfId, dateStr, hour, reason, currentUser) {
        const db = await adapter.fetchSnapshot();
        assertVerifiedOwner(currentUser, db);
        const turf = db.turfs.find((t) => t.id === turfId);
        if (!turf) throw new Error('Turf not found.');
        if (currentUser && turf.ownerId !== currentUser.id) {
          throw new Error('Unauthorized: you can only manage slots for your own turfs.');
        }
        const existingIdx = db.blockedSlots.findIndex(
          (blk) => blk.turfId === turfId && blk.date === dateStr && Number(blk.hour) === Number(hour)
        );

        if (existingIdx >= 0) {
          db.blockedSlots.splice(existingIdx, 1);
          await adapter.saveSnapshot(db);
          return { blocked: false };
        }

        const hasBooking = db.bookings.some(
          (b) => b.turfId === turfId && b.date === dateStr && b.status !== 'cancelled' && b.hours.includes(Number(hour))
        );
        if (hasBooking) {
          throw new Error('Cannot block a slot that already has an active player booking.');
        }

        db.blockedSlots.push({
          id: `blk-${Date.now()}`,
          turfId,
          date: dateStr,
          hour: Number(hour),
          reason: String(reason || '').trim() || 'Maintenance / Reserved by Owner',
        });
        await adapter.saveSnapshot(db);
        return { blocked: true };
      },

      async uploadArenaImage({ filename, dataUrl }, currentUser) {
        const db = await adapter.fetchSnapshot();
        assertVerifiedOwner(currentUser, db);
        return { url: dataUrl, filename };
      },

      async bulkBlockSlots({ turfId, dates, hours, action, reason }, currentUser) {
        const db = await adapter.fetchSnapshot();
        assertVerifiedOwner(currentUser, db);
        const targetTurf = db.turfs.find((t) => t.id === turfId);
        if (!targetTurf) throw new Error('Turf not found.');
        if (currentUser && targetTurf.ownerId !== currentUser.id) {
          throw new Error('Unauthorized: you can only manage slots for your own turfs.');
        }
        let updatedCount = 0;
        let skippedCount = 0;
        for (const d of dates || []) {
          for (const h of hours || []) {
            if (action === 'unblock') {
              const before = db.blockedSlots.length;
              db.blockedSlots = db.blockedSlots.filter((b) => !(b.turfId === turfId && b.date === d && Number(b.hour) === Number(h)));
              if (db.blockedSlots.length < before) updatedCount += 1;
            } else {
              const booked = db.bookings.some(
                (b) => b.turfId === turfId && b.date === d && b.status !== 'cancelled' && b.hours.includes(Number(h))
              );
              if (booked) {
                skippedCount += 1;
                continue;
              }
              if (!db.blockedSlots.some((b) => b.turfId === turfId && b.date === d && Number(b.hour) === Number(h))) {
                db.blockedSlots.push({
                  id: `blk-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                  turfId,
                  date: d,
                  hour: Number(h),
                  reason: String(reason || '').trim() || 'Tournament / Bulk Maintenance',
                });
                updatedCount += 1;
              }
            }
          }
        }
        await adapter.saveSnapshot(db);
        return { ok: true, updatedCount, skippedCount };
      },

      async upsertTurf(turfData, currentUser) {
        const db = await adapter.fetchSnapshot();
        assertVerifiedOwner(currentUser, db);
        const name = String(turfData.name || '').trim();
        if (!name) throw new Error('Turf name is required.');

        const baseRate = Math.max(400, Number(turfData.baseRate) || 1200);
        const primeRate = Math.max(baseRate, Number(turfData.primeRate) || baseRate + 400);

        if (turfData.id) {
          const target = db.turfs.find((t) => t.id === turfData.id);
          if (!target) throw new Error('Turf not found.');
          if (currentUser && target.ownerId !== currentUser.id) {
            throw new Error('Unauthorized: you can only edit your own arenas.');
          }
          const nextImage = String(turfData.image || target.image || '').trim();
          const nextGallery = Array.isArray(turfData.gallery) && turfData.gallery.length
            ? turfData.gallery
            : target.gallery && target.gallery.length
              ? target.gallery
              : [nextImage];
          Object.assign(target, {
            name,
            sport: turfData.sport || target.sport,
            category: turfData.category || target.category,
            neighborhood: turfData.neighborhood || target.neighborhood,
            city: turfData.city || target.city,
            surface: turfData.surface || target.surface,
            dimensions: turfData.dimensions || target.dimensions,
            baseRate,
            primeRate,
            status: turfData.status || target.status,
            image: nextImage,
            gallery: nextGallery,
            address: turfData.address !== undefined ? String(turfData.address).trim() : (target.address || ''),
            mapUrl: turfData.mapUrl !== undefined ? String(turfData.mapUrl).trim() : (target.mapUrl || ''),
            priceOverrides: turfData.priceOverrides || target.priceOverrides || {},
          });
          await adapter.saveSnapshot(db);
          return target;
        }

        const sportMeta = seed.SPORTS_CATALOG.find((s) => s.name === turfData.sport) || { defaultPlayers: 14 };
        const sportName = turfData.sport || 'Football';
        const hood = String(turfData.neighborhood || 'Central Zone').trim();
        const city = String(turfData.city || 'Bengaluru').trim();
        const primaryImage = String(turfData.image || '').trim() || SPORT_IMAGE_MAP[sportName] || 'assets/images/turf-apex-7v7.jpg';

        const newTurf = {
          id: `turf-${Date.now()}`,
          ownerId: currentUser ? currentUser.id : 'user-owner-vikram',
          name,
          sport: sportName,
          category: turfData.category || undefined,
          neighborhood: hood,
          city,
          address: String(turfData.address || `${hood}, ${city}`).trim(),
          mapUrl: String(turfData.mapUrl || `https://maps.google.com/?q=${encodeURIComponent(`${name}, ${hood}, ${city}`)}`).trim(),
          surface: String(turfData.surface || 'Pro Tournament Surface').trim(),
          certification: 'Club Pro Certified',
          dimensions: String(turfData.dimensions || '38m × 22m').trim(),
          capacity: `${sportMeta.defaultPlayers} Players`,
          defaultPlayers: sportMeta.defaultPlayers,
          lightingLux: '450 Lux LED',
          shockAbsorption: '58% Pro Cushion',
          parkingBays: '25 Club Bays',
          baseRate,
          primeRate,
          priceOverrides: turfData.priceOverrides || {},
          rating: 5.0,
          reviewCount: 1,
          status: turfData.status || 'active',
          moderationStatus: 'approved',
          isArchived: false,
          featured: false,
          vipEligible: true,
          image: primaryImage,
          gallery: Array.isArray(turfData.gallery) && turfData.gallery.length ? turfData.gallery : [primaryImage],
          amenities: ['Floodlights', 'Drinking Water', 'Free Parking', 'Changing Rooms'],
          rules: ['Non-marking / turf-sole footwear only. Arrive 10 minutes prior for check-in.'],
        };

        db.turfs.push(newTurf);
        await adapter.saveSnapshot(db);
        return newTurf;
      },

      async archiveTurf(turfId, currentUser) {
        const db = await adapter.fetchSnapshot();
        assertVerifiedOwner(currentUser, db);
        const target = db.turfs.find((t) => t.id === turfId);
        if (!target) throw new Error('Turf not found.');
        if (currentUser && target.ownerId !== currentUser.id) {
          throw new Error('Unauthorized: you can only archive your own arenas.');
        }
        const today = format.getTodayIso();
        const futureCount = (db.bookings || []).filter(
          (b) => b.turfId === turfId && b.date >= today && b.status === 'confirmed'
        ).length;
        if (futureCount > 0) {
          throw new Error(`Cannot archive while ${futureCount} upcoming confirmed booking(s) exist on this arena.`);
        }
        target.isArchived = true;
        target.status = 'maintenance';
        await adapter.saveSnapshot(db);
        return { archived: true, turfId };
      },

      async checkInBooking(bookingId, pinInput, currentUser, opts) {
        const db = await adapter.fetchSnapshot();
        assertVerifiedOwner(currentUser, db);
        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking) throw new Error('Booking not found.');
        const turf = db.turfs.find((t) => t.id === booking.turfId);
        if (currentUser && (!turf || turf.ownerId !== currentUser.id)) {
          throw new Error('Unauthorized: you can only check in players for your own arenas.');
        }
        if (booking.status !== 'confirmed') {
          throw new Error('Only confirmed bookings can be checked in.');
        }
        if (pinInput && String(pinInput).trim() !== booking.checkInPin) {
          throw new Error('Incorrect Check-In PIN.');
        }
        if (Number(booking.balanceAtVenue) > 0) {
          const gateMethod = typeof opts === 'string' ? opts : (opts && opts.gatePaymentMethod) || 'Cash';
          booking.gatePaymentMethod = gateMethod;
          booking.payableNow = booking.grandTotal;
          booking.balanceAtVenue = 0;
        } else {
          booking.gatePaymentMethod = booking.gatePaymentMethod || 'Paid Online';
        }
        booking.checkedIn = true;
        booking.status = 'completed';
        await adapter.saveSnapshot(db);
        return booking;
      },

      async replyToReview(reviewId, replyText, currentUser) {
        const db = await adapter.fetchSnapshot();
        assertVerifiedOwner(currentUser, db);
        const rev = (db.reviews || []).find((r) => r.id === reviewId);
        if (!rev) throw new Error('Review not found.');
        const turf = db.turfs.find((t) => t.id === rev.turfId);
        if (currentUser && (!turf || turf.ownerId !== currentUser.id)) {
          throw new Error('Unauthorized: you can only reply to reviews on your own arenas.');
        }
        rev.ownerReply = String(replyText || '').trim();
        rev.ownerReplyAt = format.getTodayIso();
        await adapter.saveSnapshot(db);
        return rev;
      },

      async upsertCategory(kind, payload, currentUser) {
        assertOwner(currentUser);
        const name = String(payload.name || '').trim();
        if (!name) throw new Error('Category name is required.');

        const db = await adapter.fetchSnapshot();
        db.categories = db.categories || seed.createDefaultCategories();
        const keyMap = { sport: 'sportCategories', addon: 'addonCategories', tag: 'bookingTags' };
        const bucketKey = keyMap[kind];
        if (!bucketKey) throw new Error('Unsupported category type.');
        const list = db.categories[bucketKey];

        const duplicate = list.find(
          (c) => c.name.toLowerCase() === name.toLowerCase() && c.id !== payload.id
        );
        if (duplicate) throw new Error(`Category "${name}" already exists.`);

        if (payload.id) {
          const existing = list.find((c) => c.id === payload.id);
          if (!existing) throw new Error('Category not found.');
          const prevName = existing.name;
          existing.name = name;
          existing.color = payload.color || existing.color;
          existing.description = String(payload.description ?? existing.description).trim();
          if (kind === 'sport' && Array.isArray(payload.sports)) {
            existing.sports = [...payload.sports];
          }
          if (kind === 'sport' && prevName !== name) {
            db.turfs.forEach((t) => {
              if (t.category === prevName) t.category = name;
            });
          }
          await adapter.saveSnapshot(db);
          return existing;
        }

        const created = {
          id: `${kind}cat-${Date.now()}`,
          name,
          color: payload.color || '#10b981',
          description: String(payload.description || '').trim() || `${name} operations group`,
          ...(kind === 'sport' ? { sports: Array.isArray(payload.sports) ? [...payload.sports] : [] } : {}),
        };
        list.push(created);
        await adapter.saveSnapshot(db);
        return created;
      },

      async deleteCategory(kind, id, currentUser) {
        assertOwner(currentUser);
        const db = await adapter.fetchSnapshot();
        db.categories = db.categories || seed.createDefaultCategories();
        const keyMap = { sport: 'sportCategories', addon: 'addonCategories', tag: 'bookingTags' };
        const bucketKey = keyMap[kind];
        if (!bucketKey) throw new Error('Unsupported category type.');
        const list = db.categories[bucketKey];
        const target = list.find((c) => c.id === id);
        if (!target) throw new Error('Category not found.');

        if (kind === 'sport') {
          const inUse = db.turfs.some(
            (t) => resolveTurfCategory(t, db.categories) === target.name
          );
          if (inUse) {
            throw new Error(`Cannot delete "${target.name}" while arenas are assigned to it.`);
          }
        }
        if (kind === 'addon') {
          const addonsList = db.addons || seed.ADDONS;
          if (addonsList.some((a) => a.categoryId === id)) {
            throw new Error(`Cannot delete "${target.name}" while gear items use it.`);
          }
        }

        db.categories[bucketKey] = list.filter((c) => c.id !== id);
        await adapter.saveSnapshot(db);
        return true;
      },

      async upsertAddon(payload, currentUser) {
        assertOwner(currentUser);
        const name = String(payload.name || '').trim();
        const price = Math.max(50, Math.round(Number(payload.price) || 0));
        if (!name) throw new Error('Gear / Concierge item name is required.');

        const db = await adapter.fetchSnapshot();
        db.addons = db.addons || seed.ADDONS.map((a) => ({ ...a, sports: [...a.sports] }));
        const sports = Array.isArray(payload.sports) && payload.sports.length ? payload.sports : ['all'];

        if (payload.id) {
          const existing = db.addons.find((a) => a.id === payload.id);
          if (!existing) throw new Error('Add-on item not found.');
          existing.name = name;
          existing.price = price;
          existing.categoryId = payload.categoryId || existing.categoryId;
          existing.sports = sports;
          await adapter.saveSnapshot(db);
          return existing;
        }

        const created = {
          id: `addon-${Date.now()}`,
          name,
          price,
          categoryId: payload.categoryId || 'acat-equipment',
          sports,
        };
        db.addons.push(created);
        await adapter.saveSnapshot(db);
        return created;
      },

      async assignBookingTag(bookingId, tagName, currentUser) {
        const db = await adapter.fetchSnapshot();
        assertVerifiedOwner(currentUser, db);
        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking) throw new Error('Booking not found.');
        const turf = db.turfs.find((t) => t.id === booking.turfId);
        if (currentUser && (!turf || turf.ownerId !== currentUser.id)) {
          throw new Error('Unauthorized: you can only tag bookings for your own arenas.');
        }
        booking.customTag = String(tagName || '').trim();
        await adapter.saveSnapshot(db);
        return booking;
      },
    };

    const HOLD_TTL_MS = 5 * 60 * 1000;

    function isRemoteApiMode() {
      const cfg = root.TurfGrid && root.TurfGrid.config;
      return !customAdapter && cfg && cfg.getActiveMode() === 'api';
    }

    function isSupabaseMode() {
      const cfg = root.TurfGrid && root.TurfGrid.config;
      const c = cfg ? cfg.get() : {};
      return !customAdapter && cfg && cfg.getActiveMode() === 'supabase' && Boolean(c.supabaseUrl && c.supabaseAnonKey);
    }

    async function supabaseRequest(pathWithQuery, options) {
      const cfg = root.TurfGrid.config.get();
      const base = String(cfg.supabaseUrl || '').replace(/\/+$/, '');
      const key = String(cfg.supabaseAnonKey || '');
      const headers = Object.assign(
        {
          apikey: key,
          Authorization: `Bearer ${getAuthToken() || key}`,
          'Content-Type': 'application/json',
        },
        (options && options.headers) || {}
      );
      const res = await fetch(`${base}/rest/v1/${pathWithQuery}`, { ...(options || {}), headers });
      if (!res.ok) throw new Error(`Supabase REST error (${res.status})`);
      return res.json();
    }

    async function fetchSupabaseSnapshot() {
      const [turfs, locks, blocked, reviews, promos] = await Promise.all([
        supabaseRequest('turfs?select=*'),
        supabaseRequest('booking_slots?select=*'),
        supabaseRequest('blocked_slots?select=*'),
        supabaseRequest('reviews?select=*').catch(() => []),
        supabaseRequest('promo_codes?select=*').catch(() => []),
      ]);
      const promoMap = {};
      (promos || []).forEach((p) => {
        promoMap[p.code] = {
          code: p.code,
          type: p.promo_type || 'percent',
          value: p.value,
          maxDiscount: p.max_discount,
          minSubtotal: p.min_subtotal || 0,
          label: p.label || '',
          active: p.active !== false,
          usedCount: p.used_count || 0,
          usageLimit: p.usage_limit || 0,
        };
      });
      return {
        turfs: (turfs || []).map((t) => ({
          ...t,
          ownerId: t.owner_id,
          defaultPlayers: t.default_players,
          lightingLux: t.lighting_lux,
          shockAbsorption: t.shock_absorption,
          parkingBays: t.parking_bays,
          baseRate: t.base_rate,
          primeRate: t.prime_rate,
          reviewCount: t.review_count,
          moderationStatus: t.moderation_status || 'approved',
          vipEligible: t.vip_eligible !== false,
          priceOverrides: t.price_overrides || {},
          isArchived: Boolean(t.is_archived),
        })),
        activeSlotLocks: (locks || []).map((l) => ({
          turfId: l.turf_id,
          date: l.slot_date,
          hour: l.slot_hour,
          bookingId: l.booking_id,
        })),
        blockedSlots: (blocked || []).map((b) => ({
          turfId: b.turf_id,
          date: b.slot_date,
          hour: b.slot_hour,
          reason: b.reason,
        })),
        reviews: reviews || [],
        promoCodes: Object.keys(promoMap).length ? promoMap : seed.PROMO_CODES,
        addons: seed.ADDONS,
        categories: seed.createDefaultCategories(),
        favorites: [],
      };
    }

    function getAuthToken() {
      if (root.TurfGrid && root.TurfGrid.auth && typeof root.TurfGrid.auth.getAuthToken === 'function') {
        return root.TurfGrid.auth.getAuthToken();
      }
      try {
        return (
          (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('turfgrid_v2_jwt')) ||
          (typeof localStorage !== 'undefined' && localStorage.getItem('turfgrid_v2_jwt')) ||
          ''
        );
      } catch (_err) {
        return '';
      }
    }

    async function cloudRequest(method, path, body) {
      const cfg = root.TurfGrid && root.TurfGrid.config;
      const base = cfg ? cfg.getApiBaseUrl() : '';
      const headers = { 'Content-Type': 'application/json' };
      const token = getAuthToken();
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
        const err = new Error(data.error || `Request failed (${res.status})`);
        err.status = res.status;
        throw err;
      }
      return data;
    }

    const origTurf = { ...TurfService };
    const origBooking = { ...BookingService };
    const origAdmin = { ...AdminService };

    function createSnapshotMemoryServices(snapshotObj) {
      const memAdapter = {
        fetchSnapshot: async () => snapshotObj,
        saveSnapshot: async () => snapshotObj,
        resetSnapshot: async () => snapshotObj,
      };
      return createServices(memAdapter);
    }

    function ensureTrack2Collections(db) {
      if (!Array.isArray(db.slotHolds)) db.slotHolds = [];
      if (!Array.isArray(db.slotWaitlist)) db.slotWaitlist = [];
      if (!Array.isArray(db.notifications)) db.notifications = [];
      if (!Array.isArray(db.openMatches)) db.openMatches = seed.createSeededOpenMatches ? seed.createSeededOpenMatches(db.bookings) : [];
      if (!Array.isArray(db.matchParticipants)) db.matchParticipants = [];
      return db;
    }

    function purgeExpiredLocalHolds(db, nowDate) {
      ensureTrack2Collections(db);
      const now = nowDate instanceof Date ? nowDate.getTime() : Date.now();
      db.slotHolds = db.slotHolds.filter((h) => Number(h.expiresAt) > now);
    }

    // Track 1+2 Services supporting live Node SQLite API and local offline engine
    const HoldService = {
      async holdSlots({ turfId, date, hours }, currentUser, nowDate) {
        if (isRemoteApiMode()) {
          return cloudRequest('POST', '/api/v1/slots/hold', { turfId, date, hours });
        }
        const db = await adapter.fetchSnapshot();
        purgeExpiredLocalHolds(db, nowDate);
        const uid = currentUser ? currentUser.id : 'guest-local';
        const cleanHours = [...new Set((hours || []).map(Number))].filter((h) => !Number.isNaN(h));
        if (!cleanHours.length) throw new Error('Select slots to hold.');

        const matrix = await origBooking.getDayMatrix(turfId, date, null, nowDate);
        for (const h of cleanHours) {
          const slot = matrix.find((s) => s.hour === h);
          const otherHold = db.slotHolds.find(
            (x) => x.turfId === turfId && x.date === date && Number(x.hour) === h && x.userId !== uid
          );
          if (!slot || slot.status !== 'available' || otherHold) {
            throw new Error(`Slot ${format.formatHourLabel(h)} is currently held or unavailable.`);
          }
        }
        const baseMs = nowDate instanceof Date ? nowDate.getTime() : Date.now();
        const expiresAt = baseMs + HOLD_TTL_MS;
        db.slotHolds = db.slotHolds.filter((x) => x.userId !== uid);
        for (const h of cleanHours) {
          db.slotHolds.push({ turfId, date, hour: h, userId: uid, expiresAt });
        }
        await adapter.saveSnapshot(db);
        return { held: true, expiresAt };
      },

      async releaseHolds(currentUser) {
        if (isRemoteApiMode()) {
          if (!currentUser && !getAuthToken()) return { released: true };
          return cloudRequest('DELETE', '/api/v1/slots/hold');
        }
        const db = await adapter.fetchSnapshot();
        ensureTrack2Collections(db);
        const uid = currentUser ? currentUser.id : 'guest-local';
        db.slotHolds = db.slotHolds.filter((x) => x.userId !== uid);
        await adapter.saveSnapshot(db);
        return { released: true };
      },
    };

    const PaymentService = {
      async createOrder({ amountInr, turfId, date, hours }) {
        if (isRemoteApiMode()) {
          return cloudRequest('POST', '/api/v1/payments/create-order', { amountInr, turfId, date, hours });
        }
        return {
          orderId: `order_local_${Date.now()}`,
          amountInr: Math.max(100, Math.round(Number(amountInr) || 0)),
          currency: 'INR',
          provider: 'standard_verified',
          razorpayKeyId: null,
        };
      },
    };

    const WaitlistService = {
      async joinWaitlist({ turfId, date, hour }, currentUser) {
        if (!currentUser) throw new Error('Sign in to join the slot waitlist.');
        if (isRemoteApiMode()) {
          return cloudRequest('POST', '/api/v1/waitlist', { turfId, date, hour });
        }
        const db = await adapter.fetchSnapshot();
        ensureTrack2Collections(db);
        const exists = db.slotWaitlist.some(
          (w) => w.turfId === turfId && w.date === date && Number(w.hour) === Number(hour) && w.userId === currentUser.id && w.status === 'waiting'
        );
        if (!exists) {
          db.slotWaitlist.push({
            id: `wl-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            turfId,
            date,
            hour: Number(hour),
            userId: currentUser.id,
            userName: currentUser.name,
            userPhone: currentUser.phone,
            status: 'waiting',
            createdAt: new Date().toISOString(),
          });
          await adapter.saveSnapshot(db);
        }
        return { waitlisted: true };
      },
    };

    const NotificationService = {
      async listNotifications(currentUser) {
        if (!currentUser) return [];
        if (isRemoteApiMode()) {
          const res = await cloudRequest('GET', '/api/v1/notifications');
          return res.notifications || [];
        }
        const db = await adapter.fetchSnapshot();
        ensureTrack2Collections(db);
        return db.notifications
          .filter((n) => n.userId === currentUser.id)
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      },

      async markAllRead(currentUser) {
        if (!currentUser) return true;
        if (isRemoteApiMode()) {
          await cloudRequest('POST', '/api/v1/notifications/read', {});
          return true;
        }
        const db = await adapter.fetchSnapshot();
        ensureTrack2Collections(db);
        db.notifications.forEach((n) => {
          if (n.userId === currentUser.id) n.isRead = true;
        });
        await adapter.saveSnapshot(db);
        return true;
      },
    };

    const MatchmakingService = {
      async listMatches(currentUser, nowDate) {
        if (isRemoteApiMode()) {
          const res = await cloudRequest('GET', '/api/v1/matches');
          return res.matches || [];
        }
        const db = await adapter.fetchSnapshot();
        ensureTrack2Collections(db);
        const today = format.getTodayIso(nowDate);
        const turfById = new Map((db.turfs || []).map((t) => [t.id, t]));
        return db.openMatches
          .filter((m) => {
            if (m.status === 'cancelled' || m.date < today) return false;
            const turf = turfById.get(m.turfId);
            return isTurfPubliclyVisible(turf, db.users);
          })
          .map((m) => {
            const parts = db.matchParticipants.filter((p) => p.matchId === m.id);
            const myPart = currentUser ? parts.find((p) => p.userId === currentUser.id) : null;
            return {
              ...m,
              turf: turfById.get(m.turfId) || null,
              joinedByMe: Boolean(myPart),
              myCheckInPin: myPart ? myPart.checkInPin : undefined,
              participants: parts.map((p) => ({ name: p.playerName, spots: p.spotsClaimed })),
            };
          });
      },

      async createOpenMatch({ bookingId, totalSpots, spotsFilled, skillLevel, notes }, currentUser) {
        if (!currentUser) throw new Error('Sign in to publish an open match.');
        if (isRemoteApiMode()) {
          return cloudRequest('POST', '/api/v1/matches', { bookingId, totalSpots, spotsFilled, skillLevel, notes });
        }
        const db = await adapter.fetchSnapshot();
        ensureTrack2Collections(db);
        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking || booking.status !== 'confirmed') throw new Error('Active confirmed booking not found.');
        if (currentUser.role !== 'owner' && booking.userId !== currentUser.id) {
          throw new Error('Unauthorized.');
        }
        if (db.openMatches.some((m) => m.bookingId === bookingId && m.status !== 'cancelled')) {
          throw new Error('Match lobby already active for this booking.');
        }
        const turf = db.turfs.find((t) => t.id === booking.turfId);
        const total = Math.max(2, Number(totalSpots) || turf?.defaultPlayers || 10);
        const filled = Math.max(1, Math.min(total - 1, Number(spotsFilled) || Math.floor(total / 2)));
        const pricePerSpot = Math.max(50, Math.ceil(booking.grandTotal / total));
        const matchId = `MATCH-${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(100 + Math.random() * 900)}`;
        db.openMatches.unshift({
          id: matchId,
          bookingId: booking.id,
          turfId: booking.turfId,
          captainId: currentUser.id,
          captainName: booking.playerName,
          sport: booking.sport,
          date: booking.date,
          hours: [...booking.hours],
          skillLevel: skillLevel || 'Intermediate',
          totalSpots: total,
          spotsFilled: filled,
          pricePerSpot,
          notes: String(notes || '').trim() || `Open spots for ${booking.turfName}`,
          status: 'open',
          createdAt: new Date().toISOString(),
        });
        await adapter.saveSnapshot(db);
        return { matchId };
      },

      async joinMatch(matchId, spots, currentUser) {
        if (!currentUser) throw new Error('Sign in to join an open match.');
        const spotsClaimed = Math.max(1, Math.min(4, Math.round(Number(spots) || 1)));
        if (isRemoteApiMode()) {
          return cloudRequest('POST', `/api/v1/matches/${encodeURIComponent(matchId)}/join`, { spots: spotsClaimed });
        }
        const db = await adapter.fetchSnapshot();
        ensureTrack2Collections(db);
        const match = db.openMatches.find((m) => m.id === matchId);
        if (!match || match.status === 'cancelled') throw new Error('Match not found.');
        if (match.captainId === currentUser.id) throw new Error('You are already the match captain.');
        if (match.spotsFilled + spotsClaimed > match.totalSpots) {
          throw new Error('Not enough open spots left in this match.');
        }
        if (db.matchParticipants.some((p) => p.matchId === matchId && p.userId === currentUser.id)) {
          throw new Error('You already joined this match.');
        }
        const checkInPin = format.generateCheckInPin();
        const amountPaid = spotsClaimed * match.pricePerSpot;
        db.matchParticipants.push({
          id: `mp-${Date.now()}`,
          matchId,
          userId: currentUser.id,
          playerName: currentUser.name,
          playerPhone: currentUser.phone,
          spotsClaimed,
          amountPaid,
          checkInPin,
          joinedAt: new Date().toISOString(),
        });
        match.spotsFilled += spotsClaimed;
        match.status = match.spotsFilled >= match.totalSpots ? 'full' : 'open';

        db.notifications.unshift({
          id: `ntf-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          userId: match.captainId,
          kind: 'match_join',
          title: 'Player Joined Your Match!',
          message: `${currentUser.name} claimed ${spotsClaimed} spot(s) in your ${match.sport} game on ${match.date}.`,
          linkHash: '#/bookings',
          isRead: false,
          createdAt: new Date().toISOString(),
        });
        await adapter.saveSnapshot(db);
        return { matchId, spotsFilled: match.spotsFilled, status: match.status, checkInPin, amountPaid };
      },
    };

    const RoutedTurfService = {
      async listTurfs(filters) {
        if (isSupabaseMode()) {
          const snap = await fetchSupabaseSnapshot();
          const syntheticLocks = (snap.activeSlotLocks || []).map((l) => ({
            id: l.bookingId,
            turfId: l.turfId,
            date: l.date,
            hours: [l.hour],
            status: 'confirmed',
          }));
          return createSnapshotMemoryServices({ ...snap, bookings: syntheticLocks }).TurfService.listTurfs(filters);
        }
        if (!isRemoteApiMode()) return origTurf.listTurfs(filters);
        const snap = await cloudRequest('GET', '/api/v1/bootstrap');
        const syntheticLocks = (snap.activeSlotLocks || []).map((l) => ({
          id: l.bookingId,
          turfId: l.turfId,
          date: l.date,
          hours: [l.hour],
          status: 'confirmed',
        }));
        const res = await createSnapshotMemoryServices({ ...snap, bookings: syntheticLocks }).TurfService.listTurfs(filters);
        return { ...res, holds: snap.holds || [], promoCodes: snap.promoCodes || seed.PROMO_CODES };
      },

      async getTurfDetail(turfId, dateStr) {
        if (isSupabaseMode()) {
          const snap = await fetchSupabaseSnapshot();
          const targetDate = dateStr || format.getTodayIso();
          const syntheticLocks = (snap.activeSlotLocks || []).map((l) => ({
            id: l.bookingId,
            turfId: l.turfId,
            date: l.date,
            hours: [l.hour],
            status: 'confirmed',
          }));
          return createSnapshotMemoryServices({ ...snap, bookings: syntheticLocks }).TurfService.getTurfDetail(turfId, targetDate);
        }
        if (!isRemoteApiMode()) return origTurf.getTurfDetail(turfId, dateStr);
        const targetDate = dateStr || format.getTodayIso();
        try {
          const [snap, slotRes] = await Promise.all([
            cloudRequest('GET', '/api/v1/bootstrap'),
            cloudRequest('GET', `/api/v1/turfs/${encodeURIComponent(turfId)}/slots?date=${encodeURIComponent(targetDate)}`),
          ]);
          const detail = await createSnapshotMemoryServices(snap).TurfService.getTurfDetail(turfId, targetDate);
          if (!detail) return null;
          return {
            ...detail,
            matrix: slotRes.matrix || detail.matrix,
            holds: snap.holds || [],
            waitlist: snap.waitlist || [],
            promoCodes: snap.promoCodes || seed.PROMO_CODES,
          };
        } catch (err) {
          if (err && err.status === 404) return null;
          throw err;
        }
      },

      async toggleFavorite(turfId) {
        if (!isRemoteApiMode()) return origTurf.toggleFavorite(turfId);
        return cloudRequest('POST', '/api/v1/favorites/toggle', { turfId });
      },

      async addReview(turfId, revPayload, currentUser) {
        if (!isRemoteApiMode()) return origTurf.addReview(turfId, revPayload, currentUser);
        const res = await cloudRequest('POST', `/api/v1/turfs/${encodeURIComponent(turfId)}/reviews`, revPayload);
        return res.review;
      },
    };

    const RoutedBookingService = {
      async getDayMatrix(turfId, dateStr, ignoreBookingId, nowDate) {
        if (isRemoteApiMode()) {
          const q = `date=${encodeURIComponent(dateStr || format.getTodayIso())}&ignoreBookingId=${encodeURIComponent(ignoreBookingId || '')}`;
          const res = await cloudRequest('GET', `/api/v1/turfs/${encodeURIComponent(turfId)}/slots?${q}`);
          return res.matrix || [];
        }
        return origBooking.getDayMatrix(turfId, dateStr, ignoreBookingId, nowDate);
      },

      async listBookings(currentUser) {
        if (!isRemoteApiMode()) return origBooking.listBookings(currentUser);
        const snap = await cloudRequest('GET', '/api/v1/bootstrap');
        return {
          bookings: snap.bookings || [],
          turfs: snap.turfs || [],
          addons: snap.addons || [],
        };
      },

      async createBooking(payload, nowDate, currentUser) {
        if (isRemoteApiMode()) {
          const res = await cloudRequest('POST', '/api/v1/bookings', payload);
          return { ...res, booking: (res.bookings && res.bookings[0]) || null };
        }
        const res = await origBooking.createBooking(payload, nowDate, currentUser);
        if (payload.openMatch && res.booking) {
          await MatchmakingService.createOpenMatch(
            { bookingId: res.booking.id, ...payload.openMatch },
            currentUser || { id: res.booking.userId || 'guest-local', role: 'player' }
          );
        }
        await HoldService.releaseHolds(currentUser);
        return res;
      },

      async createRecurringSeries(payload, nowDate, currentUser) {
        if (isRemoteApiMode()) {
          const res = await cloudRequest('POST', '/api/v1/bookings', payload);
          return { ...res, booking: (res.bookings && res.bookings[0]) || null };
        }
        const res = await origBooking.createRecurringSeries(payload, nowDate, currentUser);
        if (payload.openMatch && res.bookings && res.bookings[0]) {
          await MatchmakingService.createOpenMatch(
            { bookingId: res.bookings[0].id, ...payload.openMatch },
            currentUser || { id: res.bookings[0].userId || 'guest-local', role: 'player' }
          );
        }
        await HoldService.releaseHolds(currentUser);
        return res;
      },

      async rescheduleBooking(bookingId, newDate, newHours, nowDate, currentUser) {
        if (isRemoteApiMode()) {
          const res = await cloudRequest('PATCH', `/api/v1/bookings/${encodeURIComponent(bookingId)}/reschedule`, {
            date: newDate,
            hours: newHours,
          });
          return res.booking;
        }
        return origBooking.rescheduleBooking(bookingId, newDate, newHours, nowDate, currentUser);
      },

      async cancelBooking(bookingId, currentUser, nowDate) {
        if (isRemoteApiMode()) {
          const res = await cloudRequest('POST', `/api/v1/bookings/${encodeURIComponent(bookingId)}/cancel`, {});
          return res.booking;
        }
        const cancelled = await origBooking.cancelBooking(bookingId, currentUser, nowDate);
        const db = await adapter.fetchSnapshot();
        ensureTrack2Collections(db);
        db.openMatches.forEach((m) => {
          if (m.bookingId === bookingId) m.status = 'cancelled';
        });
        let changed = false;
        (cancelled.hours || []).forEach((h) => {
          db.slotWaitlist.forEach((w) => {
            if (w.turfId === cancelled.turfId && w.date === cancelled.date && Number(w.hour) === Number(h) && w.status === 'waiting') {
              w.status = 'notified';
              db.notifications.unshift({
                id: `ntf-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                userId: w.userId,
                kind: 'waitlist_open',
                title: 'Waitlisted Slot Opened!',
                message: `${cancelled.turfName} on ${cancelled.date} at ${format.formatHourLabel(h)} just became available.`,
                linkHash: `#/turf/${cancelled.turfId}`,
                isRead: false,
                createdAt: new Date().toISOString(),
              });
              changed = true;
            }
          });
        });
        if (changed || db.openMatches.some((m) => m.bookingId === bookingId)) {
          await adapter.saveSnapshot(db);
        }
        return cancelled;
      },
    };

    const RoutedOwnerService = {
      async getDashboardData(nowDate, currentUser, opts) {
        if (!isRemoteApiMode()) return origAdmin.getDashboardData(nowDate, currentUser, opts);
        assertOwner(currentUser);
        const snap = await cloudRequest('GET', '/api/v1/owner/bootstrap');
        return createSnapshotMemoryServices(snap).AdminService.getDashboardData(nowDate, currentUser, opts);
      },

      async toggleSlotBlock(turfId, dateStr, hour, reason, currentUser) {
        if (!isRemoteApiMode()) return origAdmin.toggleSlotBlock(turfId, dateStr, hour, reason, currentUser);
        assertOwner(currentUser);
        return cloudRequest('POST', '/api/v1/owner/slots/block', { turfId, date: dateStr, hour, reason });
      },

      async uploadArenaImage({ filename, dataUrl }, currentUser) {
        if (!isRemoteApiMode()) return origAdmin.uploadArenaImage({ filename, dataUrl }, currentUser);
        assertOwner(currentUser);
        return cloudRequest('POST', '/api/v1/owner/uploads', { filename, dataUrl });
      },

      async bulkBlockSlots(payload, currentUser) {
        if (!isRemoteApiMode()) return origAdmin.bulkBlockSlots(payload, currentUser);
        assertOwner(currentUser);
        return cloudRequest('POST', '/api/v1/owner/slots/bulk-block', payload);
      },

      async upsertTurf(turfData, currentUser) {
        if (!isRemoteApiMode()) return origAdmin.upsertTurf(turfData, currentUser);
        assertOwner(currentUser);
        const res = await cloudRequest('POST', '/api/v1/owner/turfs', turfData);
        return res.turf;
      },

      async archiveTurf(turfId, currentUser) {
        if (!isRemoteApiMode()) return origAdmin.archiveTurf(turfId, currentUser);
        assertOwner(currentUser);
        return cloudRequest('DELETE', `/api/v1/owner/turfs/${encodeURIComponent(turfId)}`);
      },

      async checkInBooking(bookingId, pinInput, currentUser, opts) {
        if (!isRemoteApiMode()) return origAdmin.checkInBooking(bookingId, pinInput, currentUser, opts);
        assertOwner(currentUser);
        const res = await cloudRequest('POST', '/api/v1/owner/checkin', {
          bookingId,
          pin: pinInput,
          gatePaymentMethod: typeof opts === 'string' ? opts : (opts && opts.gatePaymentMethod) || 'Cash',
        });
        return res.booking;
      },

      async replyToReview(reviewId, replyText, currentUser) {
        if (!isRemoteApiMode()) return origAdmin.replyToReview(reviewId, replyText, currentUser);
        assertOwner(currentUser);
        const res = await cloudRequest('POST', `/api/v1/owner/reviews/${encodeURIComponent(reviewId)}/reply`, {
          reply: replyText,
        });
        return res.review;
      },

      async upsertCategory(kind, payload, currentUser) {
        if (!isRemoteApiMode()) return origAdmin.upsertCategory(kind, payload, currentUser);
        assertOwner(currentUser);
        const res = await cloudRequest('POST', '/api/v1/owner/categories', { kind, payload });
        return res.category;
      },

      async deleteCategory(kind, id, currentUser) {
        if (!isRemoteApiMode()) return origAdmin.deleteCategory(kind, id, currentUser);
        assertOwner(currentUser);
        await cloudRequest('DELETE', '/api/v1/owner/categories', { kind, id });
        return true;
      },

      async upsertAddon(payload, currentUser) {
        if (!isRemoteApiMode()) return origAdmin.upsertAddon(payload, currentUser);
        assertOwner(currentUser);
        const res = await cloudRequest('POST', '/api/v1/owner/addons', payload);
        return res.addon;
      },

      async assignBookingTag(bookingId, tagName, currentUser) {
        if (!isRemoteApiMode()) return origAdmin.assignBookingTag(bookingId, tagName, currentUser);
        assertOwner(currentUser);
        await cloudRequest('PATCH', `/api/v1/owner/bookings/${encodeURIComponent(bookingId)}/tag`, { tagName });
        return { id: bookingId, customTag: String(tagName || '').trim() };
      },
    };

    function assertWebsiteAdmin(currentUser) {
      if (!currentUser || currentUser.role !== 'admin') {
        throw new Error('Website Admin authorization required.');
      }
    }

    const PlatformAdminService = {
      async getPlatformOverview(refDate, currentUser) {
        assertWebsiteAdmin(currentUser);
        if (isRemoteApiMode()) {
          return cloudRequest('GET', '/api/v1/admin/overview');
        }
        const db = await adapter.fetchSnapshot();
        const today = format.getTodayIso(refDate);
        const usersList = (db.users || []).map((u) => {
          const { passwordHash, salt, ...safe } = u;
          return safe;
        });
        const bookings = db.bookings || [];
        const turfs = db.turfs || [];
        const activeBookings = bookings.filter((b) => b.status !== 'cancelled');
        const userById = new Map(usersList.map((u) => [u.id, u]));

        const owners = usersList
          .filter((u) => u.role === 'owner')
          .map((owner) => {
            const ownerTurfs = turfs.filter((t) => t.ownerId === owner.id);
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
          bookingCount: bookings.filter((b) => b.userId === u.id).length,
          turfCount: turfs.filter((t) => t.ownerId === u.id).length,
        }));

        const enrichedTurfs = turfs.map((t) => {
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
          label: iso === today ? 'Today' : format.formatDateHuman(iso, refDate).split(',')[0],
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

        const commissionPct = Number(db.commissionPct ?? 10);
        const promoCatalogObj = db.promoCodes || seed.PROMO_CODES;
        const promoCodes = Object.values(promoCatalogObj);
        const payouts = owners.map((o) => {
          const fee = Math.round((o.totalRevenue * commissionPct) / 100);
          return {
            ownerId: o.id,
            ownerName: o.name,
            businessName: o.businessName || o.name,
            bookingCount: o.bookingCount,
            grossRevenue: o.totalRevenue,
            commissionPct,
            platformCommission: fee,
            netPayout: Math.max(0, o.totalRevenue - fee),
          };
        });
        const auditLogs = (db.auditLogs || []).slice(0, 40);
        const tickets = (db.supportTickets || []).map((r) => {
          const rep = userById.get(r.userId);
          return {
            ...r,
            userName: rep ? rep.name : 'Customer',
            userEmail: rep ? rep.email : '',
          };
        });

        return {
          kpis: {
            platformGmv: activeBookings.reduce((s, b) => s + Number(b.grandTotal || 0), 0),
            todayGmv: activeBookings.filter((b) => b.date === today).reduce((s, b) => s + Number(b.grandTotal || 0), 0),
            totalCustomers: usersList.filter((u) => u.role === 'customer' || u.role === 'player').length,
            verifiedOwnersCount: owners.filter((o) => o.verificationStatus === 'verified').length,
            pendingOwnersCount: owners.filter((o) => o.verificationStatus === 'pending').length,
            suspendedUsersCount: usersList.filter((u) => u.accountStatus === 'suspended').length,
            publicArenasCount: turfs.filter((t) => isTurfPubliclyVisible(t, usersList)).length,
            totalArenasCount: turfs.length,
            suspendedArenasCount: turfs.filter((t) => t.moderationStatus === 'suspended').length,
            openTicketsCount: tickets.filter((t) => t.status !== 'resolved').length,
            platformCommissionRevenue: payouts.reduce((s, p) => s + p.platformCommission, 0),
            totalRefunded: bookings.reduce((s, b) => s + Number(b.refundAmount || 0), 0),
          },
          settings: { commissionPct },
          dailySeries,
          sportMixSeries,
          owners,
          users: enrichedUsers,
          turfs: enrichedTurfs,
          promoCodes,
          payouts,
          refunds: bookings
            .filter((b) => b.status === 'cancelled' && (Number(b.refundAmount || 0) > 0 || (b.refundStatus && b.refundStatus !== 'none')))
            .slice(0, 30),
          auditLogs,
          tickets,
        };
      },

      async reviewOwnerVerification(ownerId, { status, note }, currentUser) {
        assertWebsiteAdmin(currentUser);
        if (isRemoteApiMode()) {
          return cloudRequest('POST', `/api/v1/admin/owners/${encodeURIComponent(ownerId)}/verify`, { status, note });
        }
        const db = await adapter.fetchSnapshot();
        ensureTrack2Collections(db);
        const target = (db.users || []).find((u) => u.id === ownerId && u.role === 'owner');
        if (!target) throw new Error('Turf Owner account not found.');
        const cleanStatus = ['verified', 'rejected', 'pending'].includes(status) ? status : 'pending';
        target.verificationStatus = cleanStatus;
        target.verificationNote = String(note || '').trim();

        db.notifications.unshift({
          id: `ntf-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          userId: target.id,
          kind: 'owner_verification',
          title: cleanStatus === 'verified' ? 'Business Verified!' : 'Owner Verification Update',
          message:
            cleanStatus === 'verified'
              ? `${target.businessName || target.name} is verified! Your arenas are now live for customer bookings.`
              : `Verification status changed to ${cleanStatus}${target.verificationNote ? ': ' + target.verificationNote : ''}`,
          linkHash: '#/owner',
          isRead: false,
          createdAt: new Date().toISOString(),
        });
        await adapter.saveSnapshot(db);
        const { passwordHash, salt, ...safeUser } = target;
        return { owner: safeUser };
      },

      async updateUserAccountStatus(userId, accountStatus, currentUser) {
        assertWebsiteAdmin(currentUser);
        if (userId === currentUser.id) throw new Error('Cannot suspend your own Website Admin account.');
        if (isRemoteApiMode()) {
          return cloudRequest('PATCH', `/api/v1/admin/users/${encodeURIComponent(userId)}/status`, { accountStatus });
        }
        const db = await adapter.fetchSnapshot();
        const target = (db.users || []).find((u) => u.id === userId);
        if (!target) throw new Error('User not found.');
        target.accountStatus = accountStatus === 'suspended' ? 'suspended' : 'active';
        await adapter.saveSnapshot(db);
        const { passwordHash, salt, ...safeUser } = target;
        return { user: safeUser };
      },

      async updateUserVipStatus(userId, vipMember, currentUser) {
        assertWebsiteAdmin(currentUser);
        if (isRemoteApiMode()) {
          return cloudRequest('PATCH', `/api/v1/admin/users/${encodeURIComponent(userId)}/vip`, {
            vipMember: Boolean(vipMember),
          });
        }
        const db = await adapter.fetchSnapshot();
        const target = (db.users || []).find((u) => u.id === userId);
        if (!target) throw new Error('User not found.');
        target.vipMember = Boolean(vipMember);
        await adapter.saveSnapshot(db);
        const { passwordHash, salt, ...safeUser } = target;
        return { user: safeUser };
      },

      async setTurfModerationStatus(turfId, moderationStatus, currentUser) {
        assertWebsiteAdmin(currentUser);
        if (isRemoteApiMode()) {
          return cloudRequest('PATCH', `/api/v1/admin/turfs/${encodeURIComponent(turfId)}/moderation`, {
            moderationStatus,
          });
        }
        const db = await adapter.fetchSnapshot();
        const target = (db.turfs || []).find((t) => t.id === turfId);
        if (!target) throw new Error('Turf not found.');
        target.moderationStatus = moderationStatus === 'suspended' ? 'suspended' : 'approved';
        await adapter.saveSnapshot(db);
        return { turf: target };
      },

      async upsertPromoCode(payload, currentUser) {
        assertWebsiteAdmin(currentUser);
        if (isRemoteApiMode()) {
          return cloudRequest('POST', '/api/v1/admin/promos', payload);
        }
        const db = await adapter.fetchSnapshot();
        db.promoCodes = db.promoCodes || { ...seed.PROMO_CODES };
        const code = String(payload.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        if (!code || code.length < 3) throw new Error('Promo code must be at least 3 chars.');
        const promoType = payload.type === 'flat' ? 'flat' : 'percent';
        const value = Math.max(1, Math.round(Number(payload.value) || 10));
        const maxDiscount = Math.max(
          promoType === 'flat' ? value : 50,
          Math.round(Number(payload.maxDiscount) || (promoType === 'percent' ? 500 : value))
        );
        const minSubtotal = Math.max(0, Math.round(Number(payload.minSubtotal) || 0));
        const existing = db.promoCodes[code];
        db.promoCodes[code] = {
          code,
          type: promoType,
          value,
          maxDiscount,
          minSubtotal,
          label: String(payload.label || '').trim() || (promoType === 'percent' ? `${value}% off up to ₹${maxDiscount}` : `₹${value} off`),
          active: payload.active !== false,
          expiresAt: String(payload.expiresAt || '').trim(),
          usageLimit: Math.max(0, Math.round(Number(payload.usageLimit) || 0)),
          usedCount: existing ? Number(existing.usedCount || 0) : 0,
        };
        db.auditLogs = db.auditLogs || [];
        db.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          actorId: currentUser.id,
          actorEmail: currentUser.email,
          action: 'promo_upsert',
          targetType: 'promo',
          targetId: code,
          createdAt: new Date().toISOString(),
        });
        await adapter.saveSnapshot(db);
        return { promo: db.promoCodes[code] };
      },

      async deletePromoCode(code, currentUser) {
        assertWebsiteAdmin(currentUser);
        if (isRemoteApiMode()) {
          return cloudRequest('DELETE', `/api/v1/admin/promos/${encodeURIComponent(code)}`);
        }
        const db = await adapter.fetchSnapshot();
        if (db.promoCodes) delete db.promoCodes[String(code).toUpperCase()];
        await adapter.saveSnapshot(db);
        return { ok: true };
      },

      async updateCommissionPct(commissionPct, currentUser) {
        assertWebsiteAdmin(currentUser);
        const pct = Math.min(30, Math.max(0, Math.round(Number(commissionPct))));
        if (Number.isNaN(pct)) throw new Error('Commission must be between 0 and 30%.');
        if (isRemoteApiMode()) {
          return cloudRequest('PATCH', '/api/v1/admin/settings', { commissionPct: pct });
        }
        const db = await adapter.fetchSnapshot();
        db.commissionPct = pct;
        await adapter.saveSnapshot(db);
        return { commissionPct: pct };
      },

      async updateSupportTicket(ticketId, { status, adminNote }, currentUser) {
        assertWebsiteAdmin(currentUser);
        if (isRemoteApiMode()) {
          return cloudRequest('PATCH', `/api/v1/admin/tickets/${encodeURIComponent(ticketId)}`, { status, adminNote });
        }
        const db = await adapter.fetchSnapshot();
        ensureTrack2Collections(db);
        db.supportTickets = db.supportTickets || [];
        const t = db.supportTickets.find((x) => x.id === ticketId);
        if (!t) throw new Error('Support ticket not found.');
        if (status) t.status = status;
        if (adminNote !== undefined) t.adminNote = String(adminNote || '').trim();
        if (t.status === 'resolved') t.resolvedAt = new Date().toISOString();
        db.notifications.unshift({
          id: `ntf-${Date.now()}`,
          userId: t.userId,
          kind: 'support_update',
          title: `Ticket ${t.id} ${t.status}`,
          message: t.adminNote || `Your support request "${t.subject}" is now marked ${t.status}.`,
          linkHash: '#/bookings',
          isRead: false,
          createdAt: new Date().toISOString(),
        });
        await adapter.saveSnapshot(db);
        return { ticket: t };
      },
    };

    const TicketService = {
      async listTickets(currentUser) {
        if (!currentUser) return [];
        if (isRemoteApiMode()) {
          const res = await cloudRequest('GET', '/api/v1/tickets');
          return res.tickets || [];
        }
        const db = await adapter.fetchSnapshot();
        const tickets = db.supportTickets || [];
        if (currentUser.role === 'admin') return tickets;
        if (currentUser.role === 'owner') {
          const ownedIds = new Set((db.turfs || []).filter((t) => t.ownerId === currentUser.id).map((t) => t.id));
          return tickets.filter((t) => t.userId === currentUser.id || ownedIds.has(t.turfId));
        }
        return tickets.filter((t) => t.userId === currentUser.id);
      },

      async createTicket({ bookingId, turfId, subject, message }, currentUser) {
        if (!currentUser) throw new Error('Sign in required to report an issue.');
        if (isRemoteApiMode()) {
          const res = await cloudRequest('POST', '/api/v1/tickets', { bookingId, turfId, subject, message });
          return res.ticket;
        }
        const cleanSub = String(subject || '').trim();
        const cleanMsg = String(message || '').trim();
        if (cleanSub.length < 3 || cleanMsg.length < 5) {
          throw new Error('Please include a clear subject and description.');
        }
        const db = await adapter.fetchSnapshot();
        ensureTrack2Collections(db);
        db.supportTickets = db.supportTickets || [];
        const ticket = {
          id: `TKT-${Date.now().toString().slice(-6)}`,
          userId: currentUser.id,
          bookingId: String(bookingId || '').trim(),
          turfId: String(turfId || '').trim(),
          subject: cleanSub,
          message: cleanMsg,
          status: 'open',
          adminNote: '',
          createdAt: new Date().toISOString(),
          resolvedAt: '',
        };
        db.supportTickets.unshift(ticket);
        await adapter.saveSnapshot(db);
        return ticket;
      },
    };

    return {
      adapter,
      TurfService: RoutedTurfService,
      BookingService: RoutedBookingService,
      OwnerService: RoutedOwnerService,
      AdminService: RoutedOwnerService,
      PlatformAdminService,
      TicketService,
      HoldService,
      PaymentService,
      WaitlistService,
      NotificationService,
      MatchmakingService,
    };
  }

  const defaultServices = createServices();

  const exported = {
    SPORT_IMAGE_MAP,
    createServices,
    ...defaultServices,
  };

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.api = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
