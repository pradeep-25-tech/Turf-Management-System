/**
 * Pure Slot Matrix & Dynamic Pricing Engine (Single Source of Truth).
 * Supports Off-Peak/Standard/Prime tiers, TurfGrid Black VIP (12% off slots),
 * Weekly Series (10% off 2-4 weeks), Promo Codes, 5% GST, and Per-Player Split.
 */
(function (root) {
  'use strict';

  const format = root.TurfGrid && root.TurfGrid.format
    ? root.TurfGrid.format
    : require('../utils/format.js');
  const seed = root.TurfGrid && root.TurfGrid.seed
    ? root.TurfGrid.seed
    : require('../data/seed.js');

  const OPERATING_HOURS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];
  const VIP_SLOT_DISCOUNT_RATE = 0.12;
  const SERIES_DISCOUNT_RATE = 0.1;

  function getSlotTier(hour) {
    const h = Number(hour);
    if (h >= 6 && h <= 8) {
      return { id: 'offPeak', label: 'Morning Off-Peak' };
    }
    if (h >= 17 && h <= 22) {
      return { id: 'prime', label: 'Prime Floodlit' };
    }
    return { id: 'standard', label: 'Daylight Standard' };
  }

  function resolveEffectiveTurf(turf, dateStr) {
    if (!turf || !dateStr || !turf.priceOverrides || !turf.priceOverrides[dateStr]) return turf;
    const ov = turf.priceOverrides[dateStr];
    return {
      ...turf,
      baseRate: Number(ov.baseRate) || turf.baseRate,
      primeRate: Number(ov.primeRate) || turf.primeRate,
    };
  }

  function getSlotPrice(turf, hour, dateStr) {
    const effTurf = resolveEffectiveTurf(turf, dateStr);
    const tier = getSlotTier(hour).id;
    const base = Number(effTurf.baseRate) || 1200;
    const prime = Number(effTurf.primeRate) || Math.round(base * 1.35);

    if (tier === 'offPeak') {
      return Math.round((base * 0.85) / 10) * 10;
    }
    if (tier === 'prime') {
      return prime;
    }
    return base;
  }

  function buildSlotMatrix(turf, dateStr, bookings, blockedSlots, nowDate, holds, currentUserId) {
    const now = nowDate instanceof Date ? nowDate : new Date();
    const nowMs = now.getTime();
    const todayIso = format.getTodayIso(now);
    const currentHour = now.getHours();
    const effTurf = resolveEffectiveTurf(turf, dateStr);

    const activeBookings = (bookings || []).filter(
      (b) => b.turfId === turf.id && b.date === dateStr && b.status !== 'cancelled'
    );
    const activeBlocks = (blockedSlots || []).filter(
      (blk) => blk.turfId === turf.id && blk.date === dateStr
    );
    const activeHolds = (holds || []).filter(
      (h) =>
        h.turfId === turf.id &&
        h.date === dateStr &&
        Number(h.expiresAt) > nowMs &&
        (!currentUserId || h.userId !== currentUserId)
    );

    return OPERATING_HOURS.map((hour) => {
      const tier = getSlotTier(hour);
      const price = getSlotPrice(effTurf, hour);
      const isPast = dateStr < todayIso || (dateStr === todayIso && hour <= currentHour);

      if (isPast) {
        return {
          hour,
          label: format.formatHourLabel(hour),
          range: format.formatHourRange(hour),
          tier: tier.id,
          tierLabel: tier.label,
          price,
          status: 'past',
          reason: 'Elapsed slot',
        };
      }

      const matchedBooking = activeBookings.find(
        (b) => Array.isArray(b.hours) && b.hours.includes(hour)
      );
      if (matchedBooking) {
        return {
          hour,
          label: format.formatHourLabel(hour),
          range: format.formatHourRange(hour),
          tier: tier.id,
          tierLabel: tier.label,
          price,
          status: 'booked',
          bookingId: matchedBooking.id,
          reason: 'Already booked',
        };
      }

      const matchedBlock = activeBlocks.find((blk) => Number(blk.hour) === hour);
      if (matchedBlock || turf.status === 'maintenance') {
        return {
          hour,
          label: format.formatHourLabel(hour),
          range: format.formatHourRange(hour),
          tier: tier.id,
          tierLabel: tier.label,
          price,
          status: 'blocked',
          reason: matchedBlock ? matchedBlock.reason : 'Arena under maintenance',
        };
      }

      const matchedHold = activeHolds.find((h) => Number(h.hour) === hour);
      if (matchedHold) {
        return {
          hour,
          label: format.formatHourLabel(hour),
          range: format.formatHourRange(hour),
          tier: tier.id,
          tierLabel: tier.label,
          price,
          status: 'held',
          expiresAt: Number(matchedHold.expiresAt),
          reason: '5-min checkout hold',
        };
      }

      return {
        hour,
        label: format.formatHourLabel(hour),
        range: format.formatHourRange(hour),
        tier: tier.id,
        tierLabel: tier.label,
        price,
        status: 'available',
        reason: '',
      };
    });
  }

  function calculateQuote({
    turf,
    dateStr,
    hours,
    addOnIds,
    allAddOns,
    promoCode,
    promoCatalog,
    paymentMode,
    vipMember = false,
    repeatWeeks = 1,
    playerCount,
  }) {
    const cleanHours = [...new Set((hours || []).map(Number))].sort((a, b) => a - b);
    const catalogAddOns = allAddOns || seed.ADDONS;
    const promos = promoCatalog || seed.PROMO_CODES;
    const weeks = Math.max(1, Math.min(4, Math.round(Number(repeatWeeks) || 1)));
    const effTurf = resolveEffectiveTurf(turf, dateStr);

    const singleSlotSubtotal = cleanHours.reduce((sum, h) => sum + getSlotPrice(effTurf, h), 0);
    const selectedAddOns = catalogAddOns.filter((item) => (addOnIds || []).includes(item.id));
    const singleAddOnsTotal = selectedAddOns.reduce((sum, item) => sum + item.price, 0);

    const slotSubtotal = singleSlotSubtotal * weeks;
    const addOnsTotal = singleAddOnsTotal * weeks;

    const vipDiscount = vipMember && slotSubtotal > 0
      ? Math.round(slotSubtotal * VIP_SLOT_DISCOUNT_RATE)
      : 0;

    const seriesDiscount = weeks >= 2 && slotSubtotal > 0
      ? Math.round((slotSubtotal - vipDiscount) * SERIES_DISCOUNT_RATE)
      : 0;

    const prePromoTotal = Math.max(0, slotSubtotal + addOnsTotal - vipDiscount - seriesDiscount);

    const normalizedCode = String(promoCode || '').trim().toUpperCase();
    let promoDiscount = 0;
    let promoStatus = { state: 'none', message: '' };

    if (normalizedCode) {
      const promo = promos[normalizedCode];
      const todayIso = format.getTodayIso();
      if (!promo) {
        promoStatus = { state: 'error', message: 'Invalid promo code. Try FIRSTKICK or NIGHTMATCH.' };
      } else if (promo.active === false) {
        promoStatus = { state: 'error', message: 'This promo code is currently paused.' };
      } else if (promo.expiresAt && promo.expiresAt < todayIso) {
        promoStatus = { state: 'error', message: 'This promo code has expired.' };
      } else if (Number(promo.usageLimit) > 0 && Number(promo.usedCount || 0) >= Number(promo.usageLimit)) {
        promoStatus = { state: 'error', message: 'Promo code usage limit reached.' };
      } else if (prePromoTotal < promo.minSubtotal) {
        promoStatus = {
          state: 'error',
          message: `Requires minimum order of ${format.formatINR(promo.minSubtotal)}`,
        };
      } else {
        const rawDiscount =
          promo.type === 'percent'
            ? Math.round((prePromoTotal * promo.value) / 100)
            : promo.value;
        promoDiscount = Math.min(rawDiscount, promo.maxDiscount, prePromoTotal);
        promoStatus = { state: 'valid', message: `${promo.code} applied (${promo.label})` };
      }
    }

    const discountAmount = vipDiscount + seriesDiscount + promoDiscount;
    const taxableAmount = Math.max(0, prePromoTotal - promoDiscount);
    const gstAmount = cleanHours.length > 0 ? Math.round(taxableAmount * 0.05) : 0;
    const grandTotal = taxableAmount + gstAmount;

    const isAdvance = paymentMode === 'advance';
    const payableNow =
      isAdvance && grandTotal > 0 ? Math.ceil((grandTotal * 0.3) / 10) * 10 : grandTotal;
    const balanceAtVenue = Math.max(0, grandTotal - payableNow);

    const squadSize = Math.max(1, Number(playerCount) || (turf && turf.defaultPlayers) || 10);
    const perPlayerCost = grandTotal > 0 ? Math.ceil(grandTotal / squadSize) : 0;
    const perSessionPerPlayer = grandTotal > 0 ? Math.ceil((grandTotal / weeks) / squadSize) : 0;

    return {
      hours: cleanHours,
      repeatWeeks: weeks,
      vipMember: Boolean(vipMember),
      slotSubtotal,
      addOnsTotal,
      selectedAddOns,
      vipDiscount,
      seriesDiscount,
      promoDiscount,
      discountAmount,
      promoCode: promoStatus.state === 'valid' ? normalizedCode : '',
      promoStatus,
      gstAmount,
      grandTotal,
      payableNow,
      balanceAtVenue,
      paymentMode: isAdvance ? 'advance' : 'full',
      squadSize,
      perPlayerCost,
      perSessionPerPlayer,
    };
  }

  /**
   * Computes deterministic cancellation eligibility and refundable INR amount.
   */
  function calculateCancellationRefund({ booking, nowDate, cancelledByRole } = {}) {
    if (!booking) return { allowed: false, reason: 'Booking details required.' };
    if (booking.status === 'cancelled') return { allowed: false, reason: 'Booking is already cancelled.' };
    if (booking.checkedIn || booking.status === 'completed') {
      return { allowed: false, reason: 'Cannot cancel a completed or checked-in booking.' };
    }

    const now = nowDate instanceof Date ? nowDate : new Date();
    const hours = Array.isArray(booking.hours) && booking.hours.length ? booking.hours.map(Number) : [18];
    const firstHour = Math.min(...hours);
    const slotStart = format.parseIsoDateLocal(booking.date || format.getTodayIso(now));
    slotStart.setHours(firstHour, 0, 0, 0);

    const hoursUntilSlot = (slotStart.getTime() - now.getTime()) / 3600000;
    const isStaffCancel = cancelledByRole === 'owner' || cancelledByRole === 'admin';
    const capturedAmount =
      booking.source === 'walk-in'
        ? 0
        : Math.max(0, Math.round(Number(booking.capturedAmount ?? booking.payableNow) || 0));

    if (!isStaffCancel && hoursUntilSlot < 0) {
      return { allowed: false, reason: 'Cannot cancel a booking after slot kickoff time.' };
    }
    if (capturedAmount <= 0) {
      return {
        allowed: true,
        hoursUntilSlot,
        capturedAmount: 0,
        refundPct: 0,
        refundAmount: 0,
        policy: booking.source === 'walk-in' ? 'walkin_venue_settlement' : 'no_online_capture',
      };
    }

    let refundPct = 100;
    let policy = isStaffCancel ? 'venue_cancelled_full' : 'full_6h_plus';
    if (!isStaffCancel && hoursUntilSlot < 2) {
      refundPct = 0;
      policy = 'late_forfeit_under_2h';
    } else if (!isStaffCancel && hoursUntilSlot < 6) {
      refundPct = 50;
      policy = 'partial_2h_to_6h';
    }

    const refundAmount = Math.round((capturedAmount * refundPct) / 100);
    return { allowed: true, hoursUntilSlot, capturedAmount, refundPct, refundAmount, policy };
  }

  const exported = {
    OPERATING_HOURS,
    VIP_SLOT_DISCOUNT_RATE,
    SERIES_DISCOUNT_RATE,
    getSlotTier,
    getSlotPrice,
    buildSlotMatrix,
    calculateQuote,
    calculateCancellationRefund,
  };

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.pricing = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
