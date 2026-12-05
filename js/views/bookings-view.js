/**
 * Player Bookings & Digital Passes View (Upcoming, Completed, Cancelled, VIP & Series Tags).
 */
(function (root) {
  'use strict';

  const { format, dom, api, store, components, icons, qr } = root.TurfGrid;

  async function renderBookingsView(rootEl) {
    let activeTab = 'upcoming';
    let searchQuery = '';

    const renderPage = async () => {
      const currentUser = store.getState().currentUser;
      const today = format.getTodayIso();
      const { bookings, turfs, addons } = await api.BookingService.listBookings(currentUser);
      const tickets = api.TicketService ? await api.TicketService.listTickets(currentUser) : [];
      const turfById = new Map((turfs || []).map((t) => [t.id, t]));
      const addonById = new Map((addons || []).map((a) => [a.id, a]));

      const matchesTab = (b) => {
        if (activeTab === 'upcoming') return b.status === 'confirmed' && b.date >= today;
        if (activeTab === 'completed') return b.status === 'completed' || (b.status === 'confirmed' && b.date < today);
        return b.status === 'cancelled';
      };

      const filtered = bookings.filter((b) => {
        if (!matchesTab(b)) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          return `${b.id} ${b.turfName} ${b.playerName} ${b.sport}`.toLowerCase().includes(q);
        }
        return true;
      });

      const counts = {
        upcoming: bookings.filter((b) => b.status === 'confirmed' && b.date >= today).length,
        completed: bookings.filter((b) => b.status === 'completed' || (b.status === 'confirmed' && b.date < today)).length,
        cancelled: bookings.filter((b) => b.status === 'cancelled').length,
      };

      rootEl.innerHTML = `
        <div class="container page-section">
          <div class="bookings-header">
            <div>
              <h1 style="font-size:clamp(1.65rem, 3vw, 2.2rem);">My Bookings &amp; Turf Passes</h1>
              <p style="color:var(--text-secondary); font-size:0.92rem; margin-top:0.25rem;">
                Access scannable QR entry passes, reschedule slots, or download calendar invites.
              </p>
            </div>
            <a href="#/" class="btn btn-primary">+ Book Another Arena</a>
          </div>

          <div class="surface-card" style="padding:1rem 1.15rem; margin-bottom:1.25rem; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.85rem;">
            <div class="sport-chips" role="tablist" aria-label="Filter bookings by status">
              <button type="button" class="chip-btn ${activeTab === 'upcoming' ? 'is-active' : ''}" data-booking-tab="upcoming">
                Upcoming (${counts.upcoming})
              </button>
              <button type="button" class="chip-btn ${activeTab === 'completed' ? 'is-active' : ''}" data-booking-tab="completed">
                Completed (${counts.completed})
              </button>
              <button type="button" class="chip-btn ${activeTab === 'cancelled' ? 'is-active' : ''}" data-booking-tab="cancelled">
                Cancelled (${counts.cancelled})
              </button>
            </div>

            <input
              type="search"
              class="input"
              id="bookings-search-input"
              placeholder="Search Booking ID, arena, player..."
              value="${dom.escapeHtml(searchQuery)}"
              style="max-width:290px;"
            />
          </div>

          <div id="bookings-cards-container"></div>
          <div id="bookings-tickets-section" style="margin-top:2rem;"></div>
        </div>
      `;

      const listContainer = rootEl.querySelector('#bookings-cards-container');
      const ticketsContainer = rootEl.querySelector('#bookings-tickets-section');

      const paintList = (items) => {
        if (!items.length) {
          listContainer.innerHTML = `
            <div class="empty-state">
              <h3 style="color:var(--text-primary); margin-bottom:0.35rem;">No ${dom.escapeHtml(activeTab)} bookings found</h3>
              <p>Reserve any of our 7 sports arenas to generate your QR Turf Pass.</p>
              <a href="#/" class="btn btn-secondary btn-sm" style="margin-top:1rem;">Browse Arenas</a>
            </div>
          `;
          return;
        }

        listContainer.innerHTML = `
          <div class="booking-list">
            ${items.map((b) => {
              const turf = turfById.get(b.turfId);
              const heroImg =
                (turf && turf.image) ||
                (api.SPORT_IMAGE_MAP && api.SPORT_IMAGE_MAP[b.sport]) ||
                'assets/images/turf-apex-7v7.jpg';
              const locationLabel = turf ? `${turf.neighborhood}, ${turf.city}` : 'Verified TurfGrid Arena';
              const isCancelled = b.status === 'cancelled';
              const isCompleted = !isCancelled && (b.checkedIn || b.status === 'completed');
              const statusBadge = isCancelled
                ? '<span class="badge badge-danger">Cancelled</span>'
                : isCompleted
                  ? `<span class="badge badge-neutral">${icons.ui('check', 11)} Checked In</span>`
                  : '<span class="badge badge-emerald"><span class="pass-live-dot"></span> Confirmed</span>';

              const resolvedAddons = (b.addOnIds || [])
                .map((id) => addonById.get(id)?.name)
                .filter(Boolean);

              const paymentChip =
                b.source === 'walk-in'
                  ? 'Walk-In Desk'
                  : b.balanceAtVenue > 0 && !isCancelled
                    ? '30% Advance Split'
                    : 'Paid 100% Online';

              const qrSvg =
                !isCancelled && qr && typeof qr.renderQrSvg === 'function'
                  ? qr.renderQrSvg(`TURFGRID|${b.id}|${b.checkInPin}`, 58)
                  : '';

              return `
                <article class="surface-card booking-card booking-pass ${b.vipMember ? 'is-vip' : ''} ${isCancelled ? 'is-cancelled' : ''}" data-booking-card="${dom.escapeHtml(b.id)}">
                  <div class="booking-pass-hero">
                    <img src="${dom.escapeHtml(heroImg)}" alt="${dom.escapeHtml(b.turfName)}" loading="lazy" />
                    <div class="booking-pass-hero-scrim"></div>
                    <div class="booking-pass-hero-top">
                      <div class="booking-pass-badges">
                        <span class="pass-sport-pill">
                          ${icons.getSportIcon(b.sport, 13)}
                          <span>${dom.escapeHtml(b.sport)}</span>
                        </span>
                        ${b.vipMember ? `<span class="badge badge-gold">${icons.ui('crown', 10)} Black VIP</span>` : ''}
                        ${b.seriesTotal > 1 ? `<span class="badge badge-neutral">${icons.ui('repeat', 10)} Wk ${b.seriesIndex}/${b.seriesTotal}</span>` : ''}
                      </div>
                      ${statusBadge}
                    </div>
                    <div class="booking-pass-hero-bottom">
                      <h3 class="booking-pass-title">
                        <a href="#/turf/${dom.escapeHtml(b.turfId)}">${dom.escapeHtml(b.turfName)}</a>
                      </h3>
                      <div class="booking-pass-location">
                        ${icons.ui('mapPin', 12)}
                        <span>${dom.escapeHtml(locationLabel)}</span>
                      </div>
                    </div>
                  </div>

                  <div class="booking-pass-body">
                    <div class="booking-pass-meta-row">
                      <span class="mono booking-pass-id">${dom.escapeHtml(b.id)}</span>
                      <span class="booking-pass-chip">${dom.escapeHtml(paymentChip)}</span>
                    </div>

                    <div class="booking-pass-metrics">
                      <div class="booking-pass-metric">
                        <span class="pass-metric-label">${icons.ui('calendar', 12)} Date &amp; Kickoff</span>
                        <strong class="pass-metric-value">${dom.escapeHtml(format.formatDateHuman(b.date))}</strong>
                        <span class="mono pass-metric-sub">${dom.escapeHtml(format.formatHoursSummary(b.hours))} · ${b.hours.length}h</span>
                      </div>

                      <div class="booking-pass-metric">
                        <span class="pass-metric-label">${icons.ui('ticket', 12)} Settlement</span>
                        <strong class="mono pass-metric-value">${format.formatINR(b.grandTotal)}</strong>
                        ${
                          b.balanceAtVenue > 0 && b.status === 'confirmed'
                            ? `<span class="pass-metric-sub is-amber">Due at Gate: ${format.formatINR(b.balanceAtVenue)}</span>`
                            : `<span class="pass-metric-sub">${isCancelled ? 'Slot Released' : 'Settled Online'}</span>`
                        }
                      </div>

                      <div class="booking-pass-metric booking-pass-metric--wide">
                        <span class="pass-metric-label">${icons.ui('sparkles', 12)} Concierge &amp; Player</span>
                        <strong class="pass-metric-value">${dom.escapeHtml(b.playerName)}</strong>
                        <span class="pass-metric-sub">
                          ${
                            resolvedAddons.length
                              ? dom.escapeHtml(
                                  resolvedAddons.slice(0, 2).join(', ') +
                                    (resolvedAddons.length > 2 ? ` +${resolvedAddons.length - 2}` : '')
                                )
                              : 'Standard Pitch Access'
                          }
                        </span>
                      </div>
                    </div>
                  </div>

                  <div class="booking-pass-divider" aria-hidden="true"></div>

                  <div class="booking-pass-stub">
                    ${
                      isCancelled
                        ? `
                      <div class="booking-pass-cancelled-note" style="display:flex; flex-direction:column; gap:0.35rem;">
                        <div style="display:flex; flex-wrap:wrap; align-items:center; gap:0.45rem;">
                          ${
                            b.refundStatus === 'refunded'
                              ? `<span class="badge badge-emerald">Refunded ${format.formatINR(b.refundAmount)}</span>`
                              : b.refundStatus === 'pending'
                                ? `<span class="badge badge-amber">Refund Pending · ${format.formatINR(b.refundAmount)}</span>`
                                : b.refundStatus === 'failed'
                                  ? `<span class="badge badge-danger">Refund Failed · Support Notified</span>`
                                  : `<span class="badge badge-neutral">No Online Refund</span>`
                          }
                          ${b.refundId ? `<span class="mono" style="font-size:0.74rem; color:var(--text-muted);">${dom.escapeHtml(b.refundId)}</span>` : ''}
                        </div>
                        <span>Reservation cancelled · Slots released back to live schedule.</span>
                      </div>
                      <div class="booking-pass-actions">
                        <a href="#/turf/${dom.escapeHtml(b.turfId)}" class="btn btn-secondary btn-sm">Rebook Arena</a>
                      </div>
                    `
                        : `
                      <div class="booking-pass-gate-group">
                        ${
                          qrSvg
                            ? `
                          <button type="button" class="booking-pass-qr-tile" data-action="show-pass" data-booking-id="${dom.escapeHtml(b.id)}" title="Open Full Scannable QR Pass">
                            ${qrSvg}
                          </button>
                        `
                            : ''
                        }
                        <div class="booking-pass-pin-wrap">
                          <span class="pass-pin-label">${icons.ui('key', 11)} Gate Entry PIN</span>
                          <div class="mono booking-pass-pin">${dom.escapeHtml(b.checkInPin)}</div>
                          <span class="pass-pin-hint">${isCompleted ? 'Checked in at venue gate' : 'Tap QR or show PIN at gate'}</span>
                        </div>
                      </div>

                      <div class="booking-pass-actions">
                        <button type="button" class="btn btn-primary btn-sm" data-action="show-pass" data-booking-id="${dom.escapeHtml(b.id)}">
                          ${icons.ui('qrScan', 14)} QR Pass
                        </button>
                        <button type="button" class="btn btn-secondary btn-sm" data-action="download-ics" data-booking-id="${dom.escapeHtml(b.id)}">
                          ${icons.ui('calendar', 14)} .ics
                        </button>
                        <button type="button" class="btn btn-secondary btn-sm" data-action="invoice" data-booking-id="${dom.escapeHtml(b.id)}">
                          ${icons.ui('download', 14)} GST Invoice
                        </button>
                        <button type="button" class="btn btn-ghost btn-sm" data-action="report-issue" data-booking-id="${dom.escapeHtml(b.id)}">
                          ${icons.ui('shield', 14)} Report Issue
                        </button>
                        ${
                          b.status === 'confirmed' && b.date >= today
                            ? `
                          <button type="button" class="btn btn-secondary btn-sm" data-action="split-invite" data-booking-id="${dom.escapeHtml(b.id)}">
                            ${icons.ui('share', 14)} Invite &amp; Split
                          </button>
                          <button type="button" class="btn btn-secondary btn-sm" data-action="reschedule" data-booking-id="${dom.escapeHtml(b.id)}">
                            ${icons.ui('clock', 14)} Reschedule
                          </button>
                          <button type="button" class="btn btn-danger btn-sm" data-action="cancel-booking" data-booking-id="${dom.escapeHtml(b.id)}">
                            Cancel
                          </button>
                        `
                            : ''
                        }
                      </div>
                    `
                    }
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        `;

        listContainer.querySelectorAll('[data-action="show-pass"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const b = bookings.find((x) => x.id === btn.getAttribute('data-booking-id'));
            const t = turfs.find((x) => x.id === b.turfId);
            components.checkoutModal.openPassModal(b, t, addons);
          });
        });

        listContainer.querySelectorAll('[data-action="download-ics"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const b = bookings.find((x) => x.id === btn.getAttribute('data-booking-id'));
            const t = turfs.find((x) => x.id === b.turfId);
            const ics = format.buildIcsContent(b, t);
            format.downloadTextFile(`${b.id}.ics`, ics, 'text/calendar;charset=utf-8');
            dom.showToast('Calendar invite downloaded.', 'success');
          });
        });

        listContainer.querySelectorAll('[data-action="split-invite"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const b = bookings.find((x) => x.id === btn.getAttribute('data-booking-id'));
            const t = turfs.find((x) => x.id === b.turfId);
            if (b && components.splitInviteModal) {
              components.splitInviteModal.openSplitInviteModal({
                booking: b,
                turf: t,
                onPublished: () => renderPage(),
              });
            }
          });
        });

        listContainer.querySelectorAll('[data-action="reschedule"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const b = bookings.find((x) => x.id === btn.getAttribute('data-booking-id'));
            const t = turfs.find((x) => x.id === b.turfId);
            if (b && t) openRescheduleModal(b, t);
          });
        });

        listContainer.querySelectorAll('[data-action="invoice"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const b = bookings.find((x) => x.id === btn.getAttribute('data-booking-id'));
            const t = turfs.find((x) => x.id === b.turfId);
            if (b && components.checkoutModal?.openInvoiceModal) {
              components.checkoutModal.openInvoiceModal(b, t);
            }
          });
        });

        listContainer.querySelectorAll('[data-action="report-issue"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const b = bookings.find((x) => x.id === btn.getAttribute('data-booking-id'));
            const t = turfs.find((x) => x.id === b.turfId);
            if (b) openSupportTicketModal(b, t);
          });
        });

        listContainer.querySelectorAll('[data-action="cancel-booking"]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const b = bookings.find((x) => x.id === btn.getAttribute('data-booking-id'));
            if (b) openCancelConfirmModal(b);
          });
        });
      };

      const openCancelConfirmModal = (booking) => {
        const preview = root.TurfGrid.pricing.calculateCancellationRefund({
          booking,
          nowDate: new Date(),
          cancelledByRole: store.getState().currentUser ? store.getState().currentUser.role : 'customer',
        });
        if (!preview.allowed) {
          dom.showToast(preview.reason || 'This booking cannot be cancelled.', 'error');
          return;
        }
        dom.openModal({
          title: `Cancel Booking · ${booking.id}`,
          subtitle: `${booking.turfName} · ${format.formatDateHuman(booking.date)}`,
          compact: true,
          contentHtml: `
            <div style="display:flex; flex-direction:column; gap:0.9rem;">
              <div class="surface-elevated" style="padding:0.9rem; font-size:0.86rem; display:flex; flex-direction:column; gap:0.45rem;">
                <div style="display:flex; justify-content:space-between;">
                  <span>Online Amount Paid</span>
                  <strong class="mono">${format.formatINR(preview.capturedAmount)}</strong>
                </div>
                <div style="display:flex; justify-content:space-between;">
                  <span>Policy Eligibility</span>
                  <strong>${preview.refundPct}% Refundable</strong>
                </div>
                <div style="display:flex; justify-content:space-between; color:var(--accent-primary); font-size:0.95rem;">
                  <strong>Estimated Refund</strong>
                  <strong class="mono">${format.formatINR(preview.refundAmount)}</strong>
                </div>
                <p style="font-size:0.76rem; color:var(--text-secondary); margin-top:0.2rem;">
                  Slots will immediately reopen for other players. Gateway refunds settle via Razorpay back to your source payment method.
                </p>
              </div>
              <div style="display:flex; justify-content:flex-end; gap:0.55rem;">
                <button type="button" class="btn btn-ghost btn-sm" id="cancel-abort-btn">Keep Booking</button>
                <button type="button" class="btn btn-danger btn-sm" id="cancel-confirm-btn">Confirm Cancellation</button>
              </div>
            </div>
          `,
          onMount: (dialog) => {
            dialog.querySelector('#cancel-abort-btn').addEventListener('click', dom.closeModal);
            dialog.querySelector('#cancel-confirm-btn').addEventListener('click', async () => {
              const confirmBtn = dialog.querySelector('#cancel-confirm-btn');
              confirmBtn.disabled = true;
              confirmBtn.textContent = 'Processing...';
              try {
                const cancelled = await api.BookingService.cancelBooking(booking.id, store.getState().currentUser);
                dom.closeModal();
                store.bumpRevision();
                const msg =
                  cancelled.refundAmount > 0
                    ? `Cancelled. ${format.formatINR(cancelled.refundAmount)} refund (${cancelled.refundStatus || 'refunded'}) recorded.`
                    : `Booking ${booking.id} cancelled and slots released.`;
                dom.showToast(msg, 'info');
                renderPage();
              } catch (err) {
                dom.showToast(err.message || 'Unable to cancel booking.', 'error');
                confirmBtn.disabled = false;
                confirmBtn.textContent = 'Confirm Cancellation';
              }
            });
          },
        });
      };

      const openSupportTicketModal = (booking, turf) => {
        dom.openModal({
          title: `Support Ticket · ${booking.id}`,
          subtitle: `${turf ? turf.name : booking.turfName} · ${format.formatDateHuman(booking.date)}`,
          contentHtml: `
            <form id="support-ticket-form" style="display:flex; flex-direction:column; gap:0.85rem;">
              <div class="input-group">
                <label class="input-label" for="ticket-subject">Issue Category / Subject</label>
                <input id="ticket-subject" class="input" required placeholder="e.g., Floodlights issue / Gate access / Balance discrepancy" />
              </div>
              <div class="input-group">
                <label class="input-label" for="ticket-message">Describe what happened</label>
                <textarea id="ticket-message" class="input" rows="4" required placeholder="Include details so the arena team and TurfGrid support can resolve this quickly."></textarea>
              </div>
              <div style="display:flex; justify-content:flex-end; gap:0.5rem;">
                <button type="button" class="btn btn-ghost btn-sm" id="ticket-cancel-btn">Cancel</button>
                <button type="submit" class="btn btn-primary btn-sm">Submit Support Ticket</button>
              </div>
            </form>
          `,
          onMount: (dialog) => {
            dialog.querySelector('#ticket-cancel-btn').addEventListener('click', () => dom.closeModal());
            dialog.querySelector('#support-ticket-form').addEventListener('submit', async (e) => {
              e.preventDefault();
              const subject = dialog.querySelector('#ticket-subject').value.trim();
              const message = dialog.querySelector('#ticket-message').value.trim();
              try {
                await api.TicketService.createTicket(
                  {
                    bookingId: booking.id,
                    turfId: booking.turfId,
                    subject,
                    message,
                  },
                  store.getState().currentUser
                );
                dom.closeModal();
                dom.showToast('Support ticket submitted to TurfGrid Helpdesk.', 'success');
                renderPage();
              } catch (err) {
                dom.showToast(err.message || 'Unable to create ticket.', 'error');
              }
            });
          },
        });
      };

      const paintTickets = () => {
        if (!ticketsContainer) return;
        if (!tickets.length) {
          ticketsContainer.innerHTML = '';
          return;
        }
        ticketsContainer.innerHTML = `
          <div class="card" style="padding:1.2rem;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.85rem;">
              <div>
                <h2 style="font-size:1.15rem;">My Support Tickets</h2>
                <p style="font-size:0.82rem; color:var(--text-secondary);">Disputes and facility feedback tracked by TurfGrid Support.</p>
              </div>
              <span class="badge badge-neutral">${tickets.length} ticket${tickets.length === 1 ? '' : 's'}</span>
            </div>
            <div style="display:flex; flex-direction:column; gap:0.65rem;">
              ${tickets
                .map((t) => {
                  const statusClass =
                    t.status === 'resolved'
                      ? 'badge-emerald'
                      : t.status === 'investigating'
                        ? 'badge-amber'
                        : 'badge-neutral';
                  return `
                    <div style="padding:0.85rem; border-radius:10px; background:var(--bg-elevated); border:1px solid var(--border-subtle); display:flex; justify-content:space-between; align-items:flex-start; gap:0.75rem; flex-wrap:wrap;">
                      <div style="min-width:220px; flex:1;">
                        <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                          <strong style="font-size:0.9rem;">${dom.escapeHtml(t.subject)}</strong>
                          <span class="badge ${statusClass}">${dom.escapeHtml(t.status)}</span>
                          ${t.bookingId ? `<span class="mono" style="font-size:0.75rem; color:var(--text-muted);">${dom.escapeHtml(t.bookingId)}</span>` : ''}
                        </div>
                        <p style="font-size:0.82rem; color:var(--text-secondary); margin-top:0.35rem;">${dom.escapeHtml(t.message)}</p>
                        ${t.adminNote ? `<p style="font-size:0.8rem; color:var(--accent-primary); margin-top:0.3rem;">Support Update: ${dom.escapeHtml(t.adminNote)}</p>` : ''}
                      </div>
                      <span class="mono" style="font-size:0.74rem; color:var(--text-muted);">${dom.escapeHtml((t.createdAt || '').slice(0, 10))}</span>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>
        `;
      };

      const openRescheduleModal = async (booking, turf) => {
        let newDate = booking.date >= today ? booking.date : today;
        let newHours = [...booking.hours];

        dom.openModal({
          title: `Reschedule ${booking.id}`,
          subtitle: `${turf.name} · Select your new date and slots`,
          wide: true,
          contentHtml: `
            <div style="display:flex; flex-direction:column; gap:1rem;">
              <div id="reschedule-slot-grid"></div>
              <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; padding-top:0.75rem; border-top:1px solid var(--border-subtle);">
                <div class="mono" id="reschedule-summary" style="font-size:0.86rem;"></div>
                <button type="button" class="btn btn-primary" id="confirm-reschedule-btn">Save New Slots</button>
              </div>
            </div>
          `,
          onMount: async (dialog) => {
            const gridContainer = dialog.querySelector('#reschedule-slot-grid');
            const summaryEl = dialog.querySelector('#reschedule-summary');
            const saveBtn = dialog.querySelector('#confirm-reschedule-btn');

            const drawGrid = async () => {
              const matrix = await api.BookingService.getDayMatrix(turf.id, newDate, booking.id);
              newHours = newHours.filter((h) => matrix.some((s) => s.hour === h && s.status === 'available'));
              summaryEl.textContent = `${format.formatDateHuman(newDate)} · ${format.formatHoursSummary(newHours)}`;
              saveBtn.disabled = newHours.length === 0;

              components.slotGrid.renderSlotGrid(gridContainer, {
                turf,
                matrix,
                selectedDate: newDate,
                selectedHours: newHours,
                mode: 'book',
                onDateChange: (nextIso) => {
                  newDate = nextIso;
                  newHours = [];
                  drawGrid();
                },
                onSlotClick: (slot) => {
                  if (slot.status !== 'available') return;
                  const idx = newHours.indexOf(slot.hour);
                  if (idx >= 0) newHours.splice(idx, 1);
                  else newHours.push(slot.hour);
                  drawGrid();
                },
              });
            };

            saveBtn.addEventListener('click', async () => {
              try {
                await api.BookingService.rescheduleBooking(
                  booking.id,
                  newDate,
                  newHours,
                  undefined,
                  store.getState().currentUser
                );
                dom.closeModal();
                store.bumpRevision();
                dom.showToast(`Booking ${booking.id} rescheduled.`, 'success');
                renderPage();
              } catch (err) {
                dom.showToast(err.message, 'error');
              }
            });

            await drawGrid();
          },
        });
      };

      paintList(filtered);
      paintTickets();

      rootEl.querySelectorAll('[data-booking-tab]').forEach((tab) => {
        tab.addEventListener('click', () => {
          activeTab = tab.getAttribute('data-booking-tab');
          renderPage();
        });
      });

      rootEl.querySelector('#bookings-search-input').addEventListener('input', (e) => {
        searchQuery = e.target.value;
        const q = searchQuery.trim().toLowerCase();
        const nextFiltered = bookings.filter((b) => {
          if (!matchesTab(b)) return false;
          if (!q) return true;
          return `${b.id} ${b.turfName} ${b.playerName} ${b.sport}`.toLowerCase().includes(q);
        });
        paintList(nextFiltered);
      });
    };

    await renderPage();
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.views = root.TurfGrid.views || {};
  root.TurfGrid.views.bookings = { renderBookingsView };
})(window);
