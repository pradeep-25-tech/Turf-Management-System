/**
 * Interactive 7-Day Date Strip & Hourly Slot Matrix Grid Component.
 * Shared across Turf Detail Booking, Reschedule Modal, and Owner Slot Blocker.
 */
(function (root) {
  'use strict';

  const { format, dom } = root.TurfGrid;

  function renderSlotGrid(container, options) {
    if (!container) return;

    const {
      turf,
      matrix,
      selectedDate,
      selectedHours = [],
      waitlistedHours = [],
      mode = 'book', // 'book' | 'admin'
      onDateChange,
      onSlotClick,
      onWaitlistClick,
    } = options;

    const next7 = format.getNextNDates(7);

    const groups = [
      {
        id: 'offPeak',
        title: 'Morning Off-Peak (6 AM – 9 AM)',
        badgeClass: 'badge-lime',
        badgeText: '15% Off Base',
        slots: matrix.filter((s) => s.tier === 'offPeak'),
      },
      {
        id: 'standard',
        title: 'Daylight Standard (9 AM – 5 PM)',
        badgeClass: 'badge-neutral',
        badgeText: 'Standard Rate',
        slots: matrix.filter((s) => s.tier === 'standard'),
      },
      {
        id: 'prime',
        title: 'Prime Floodlit Evening (5 PM – 11 PM)',
        badgeClass: 'badge-emerald',
        badgeText: 'LED Floodlights',
        slots: matrix.filter((s) => s.tier === 'prime'),
      },
    ];

    const dateStripHtml = next7
      .map(
        (d) => `
          <button
            type="button"
            class="date-pill ${d.iso === selectedDate ? 'is-active' : ''}"
            data-date-iso="${d.iso}"
            aria-pressed="${d.iso === selectedDate ? 'true' : 'false'}"
          >
            <span class="date-pill-day">${d.dayShort}</span>
            <span class="date-pill-num">${d.dayNum}</span>
            <span style="font-size:0.7rem; opacity:0.8;">${d.monthShort}</span>
          </button>
        `
      )
      .join('');

    const groupsHtml = groups
      .map((group) => {
        if (!group.slots.length) return '';
        const samplePrice = group.slots[0].price;
        const buttonsHtml = group.slots
          .map((slot) => {
            const isSelected = selectedHours.includes(slot.hour);
            let stateClass = '';
            let disabled = false;
            let metaText = format.formatINR(slot.price);

            if (slot.status === 'past') {
              stateClass = 'is-past';
              disabled = true;
              metaText = 'Elapsed';
            } else if (slot.status === 'booked') {
              const hasWaitlistHandler = mode === 'book' && typeof onWaitlistClick === 'function';
              const onWl = Array.isArray(waitlistedHours) && waitlistedHours.includes(slot.hour);
              stateClass = hasWaitlistHandler ? 'is-booked is-waitlistable' : 'is-booked';
              disabled = mode === 'book' && !hasWaitlistHandler;
              metaText =
                mode === 'admin'
                  ? `Booked (${slot.bookingId})`
                  : onWl
                    ? 'On Waitlist'
                    : hasWaitlistHandler
                      ? 'Booked · Waitlist'
                      : 'Booked';
            } else if (slot.status === 'held') {
              stateClass = 'is-held';
              disabled = mode === 'book';
              metaText = '5m Checkout Hold';
            } else if (slot.status === 'blocked') {
              stateClass = 'is-blocked';
              disabled = mode === 'book';
              metaText = mode === 'admin' ? 'Blocked · Click Unblock' : 'Blocked';
            } else if (isSelected) {
              stateClass = 'is-selected';
              metaText = `${format.formatINR(slot.price)} · Selected`;
            }

            return `
              <button
                type="button"
                class="slot-btn ${stateClass}"
                data-slot-hour="${slot.hour}"
                ${disabled ? 'disabled' : ''}
                aria-pressed="${isSelected ? 'true' : 'false'}"
                aria-label="${dom.escapeHtml(slot.range)}, ${dom.escapeHtml(slot.tierLabel)}, ${format.formatINR(slot.price)}, ${slot.status}"
                title="${dom.escapeHtml(slot.reason || slot.range)}"
              >
                <span class="slot-time">${dom.escapeHtml(slot.label)}</span>
                <span class="slot-meta">${dom.escapeHtml(metaText)}</span>
              </button>
            `;
          })
          .join('');

        return `
          <div class="slot-tier-group">
            <div class="slot-tier-header">
              <div class="slot-tier-title">
                <span>${dom.escapeHtml(group.title)}</span>
                <span class="badge ${group.badgeClass}">${dom.escapeHtml(group.badgeText)}</span>
              </div>
              <span class="slot-tier-rate">${format.formatINR(samplePrice)}/hr</span>
            </div>
            <div class="slots-grid">${buttonsHtml}</div>
          </div>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="date-strip" role="tablist" aria-label="Select booking date">
        ${dateStripHtml}
      </div>

      <div class="slot-legend">
        <span class="legend-item"><span class="legend-swatch swatch-available"></span> Available</span>
        ${mode === 'book' ? '<span class="legend-item"><span class="legend-swatch swatch-selected"></span> Selected</span>' : ''}
        <span class="legend-item"><span class="legend-swatch swatch-held"></span> Held (5m)</span>
        <span class="legend-item"><span class="legend-swatch swatch-booked"></span> Booked (Click Waitlist)</span>
        <span class="legend-item"><span class="legend-swatch swatch-blocked"></span> Maintenance / Owner Blocked</span>
      </div>

      ${turf.status === 'maintenance' ? `
        <div class="badge badge-amber" style="margin-bottom:0.75rem; padding:0.5rem 0.85rem;">
          This arena is currently marked under maintenance by the owner.
        </div>
      ` : ''}

      ${groupsHtml}
    `;

    container.querySelectorAll('[data-date-iso]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof onDateChange === 'function') {
          onDateChange(btn.getAttribute('data-date-iso'));
        }
      });
    });

    container.querySelectorAll('[data-slot-hour]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hour = Number(btn.getAttribute('data-slot-hour'));
        const slot = matrix.find((item) => item.hour === hour);
        if (!slot) return;
        if (slot.status === 'booked' && mode === 'book') {
          if (typeof onWaitlistClick === 'function') {
            onWaitlistClick(slot);
          }
          return;
        }
        if (typeof onSlotClick === 'function') {
          onSlotClick(slot);
        }
      });
    });
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.components = root.TurfGrid.components || {};
  root.TurfGrid.components.slotGrid = { renderSlotGrid };
})(window);
