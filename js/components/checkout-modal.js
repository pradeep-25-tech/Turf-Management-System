/**
 * Multi-Step Luxury Checkout & Digital QR Turf Pass Modal (Supports Single & Weekly Series).
 */
(function (root) {
  'use strict';

  const { format, dom, pricing, api, store, seed, icons } = root.TurfGrid;

  function renderDigitalPassHtml(bookingsList, turf, allAddOns) {
    const list = Array.isArray(bookingsList) ? bookingsList : [bookingsList];
    const primary = list[0];
    const isSeries = list.length > 1;
    const addOnCatalog = allAddOns || seed.ADDONS;
    const addOnNames = (primary.addOnIds || [])
      .map((id) => addOnCatalog.find((a) => a.id === id))
      .filter(Boolean)
      .map((a) => a.name);

    const totalGrand = list.reduce((s, b) => s + b.grandTotal, 0);
    const totalPayableNow = list.reduce((s, b) => s + b.payableNow, 0);
    const totalDueAtVenue = list.reduce((s, b) => s + b.balanceAtVenue, 0);

    return `
      <div style="display:flex; flex-direction:column; gap:1rem;">
        <div style="display:flex; flex-wrap:wrap; gap:0.45rem;">
          <span class="badge badge-emerald">
            ${icons.ui('check', 13)}
            <span>${isSeries ? `${list.length}-Week Series Locked` : 'Slot Reserved & Pass Generated'}</span>
          </span>
          ${primary.vipMember ? `<span class="badge badge-gold">${icons.ui('crown', 12)} TurfGrid Black VIP</span>` : ''}
        </div>

        <div class="ticket-card" id="printable-turf-pass">
          <div class="ticket-top">
            <div>
              <span class="mono" style="font-size:0.78rem; color:var(--accent-primary); font-weight:600;">
                ${dom.escapeHtml(primary.id)}${isSeries ? ` · ${dom.escapeHtml(primary.seriesId)}` : ''}
              </span>
              <h3 style="font-size:1.2rem; margin-top:0.15rem;">${dom.escapeHtml(primary.turfName)}</h3>
              <p style="font-size:0.84rem; color:var(--text-secondary); margin-top:0.2rem;">
                ${dom.escapeHtml(primary.sport)} · ${isSeries ? `Starts ${dom.escapeHtml(format.formatDateHuman(primary.date))}` : dom.escapeHtml(format.formatDateHuman(primary.date))}
              </p>
            </div>
            <div style="text-align:right;">
              <div style="font-size:0.72rem; color:var(--text-secondary);">GATE PIN</div>
              <div class="mono" style="font-size:1.4rem; font-weight:700; color:var(--accent-gold); letter-spacing:0.12em;">
                ${dom.escapeHtml(primary.checkInPin)}
              </div>
            </div>
          </div>

          <div class="ticket-bottom">
            <div style="display:flex; flex-direction:column; gap:0.45rem; font-size:0.88rem;">
              <div><strong>Slots:</strong> <span class="mono">${dom.escapeHtml(format.formatHoursSummary(primary.hours))}</span></div>
              ${isSeries ? `
                <div>
                  <strong>Series Dates:</strong>
                  <span class="mono" style="font-size:0.8rem;">${list.map((b) => dom.escapeHtml(b.date)).join(', ')}</span>
                </div>
              ` : ''}
              <div><strong>Player:</strong> ${dom.escapeHtml(primary.playerName)} (+91 ${dom.escapeHtml(primary.playerPhone)})</div>
              ${addOnNames.length ? `<div><strong>Concierge &amp; Gear:</strong> ${dom.escapeHtml(addOnNames.join(', '))}</div>` : ''}
              <div>
                <strong>Paid (${dom.escapeHtml(primary.paymentMethod)}):</strong>
                <span class="mono">${format.formatINR(totalPayableNow)}</span>
                ${totalDueAtVenue > 0 ? `<span class="badge badge-amber" style="margin-left:0.4rem;">Pay at Venue: ${format.formatINR(totalDueAtVenue)}</span>` : `<span class="badge badge-emerald" style="margin-left:0.4rem;">Paid in Full (${format.formatINR(totalGrand)})</span>`}
              </div>
              <div style="font-size:0.78rem; color:var(--text-secondary);">
                Location: ${dom.escapeHtml(turf ? `${turf.neighborhood}, ${turf.city}` : 'TurfGrid Arena')}
              </div>
            </div>

            <div class="ticket-qr-wrap">
              ${dom.renderTicketQrSvg(`TURFGRID|${primary.id}|${primary.checkInPin}`)}
            </div>
          </div>
        </div>

        <div class="no-print" style="display:flex; flex-wrap:wrap; gap:0.6rem; justify-content:space-between; margin-top:0.25rem;">
          <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
            <button type="button" class="btn btn-secondary btn-sm" id="pass-split-btn">${icons.ui('share', 14)} Invite Squad &amp; Split</button>
            <button type="button" class="btn btn-secondary btn-sm" id="pass-ics-btn">Add to Calendar (.ics)</button>
            <button type="button" class="btn btn-secondary btn-sm" id="pass-invoice-btn">GST Invoice</button>
            <button type="button" class="btn btn-secondary btn-sm" id="pass-print-btn">Print Pass</button>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="pass-bookings-btn">View in My Bookings</button>
        </div>
      </div>
    `;
  }

  function openInvoiceModal(booking, turf) {
    const halfGst = Math.round((Number(booking.gstAmount) || 0) / 2);
    const otherHalfGst = Math.max(0, (Number(booking.gstAmount) || 0) - halfGst);
    const invNo = `INV-${booking.id}`;
    dom.openModal({
      title: `Tax Invoice · ${invNo}`,
      subtitle: `${booking.turfName} · GSTIN: 29AABCT1234F1Z5`,
      contentHtml: `
        <div style="display:flex; flex-direction:column; gap:0.85rem;">
          <div class="surface-elevated" style="padding:1rem; display:flex; flex-direction:column; gap:0.55rem; font-size:0.86rem;">
            <div style="display:flex; justify-content:space-between;">
              <span>Invoice Date</span>
              <strong class="mono">${dom.escapeHtml((booking.createdAt || booking.date).slice(0, 10))}</strong>
            </div>
            <div style="display:flex; justify-content:space-between;">
              <span>Billed To</span>
              <strong>${dom.escapeHtml(booking.playerName)} (+91 ${dom.escapeHtml(booking.playerPhone)})</strong>
            </div>
            <div style="display:flex; justify-content:space-between;">
              <span>Arena &amp; Match Slot</span>
              <span>${dom.escapeHtml(booking.turfName)} (${dom.escapeHtml(booking.date)} · ${dom.escapeHtml(format.formatHoursSummary(booking.hours))})</span>
            </div>
            <hr style="border:0; border-top:1px solid var(--border-subtle);" />
            <div style="display:flex; justify-content:space-between;">
              <span>Turf Slot Charges</span>
              <span class="mono">${format.formatINR(booking.slotSubtotal)}</span>
            </div>
            ${booking.addOnsTotal > 0 ? `<div style="display:flex; justify-content:space-between;"><span>Gear &amp; Concierge</span><span class="mono">${format.formatINR(booking.addOnsTotal)}</span></div>` : ''}
            ${booking.discountAmount > 0 ? `<div style="display:flex; justify-content:space-between; color:var(--accent-primary);"><span>Discounts Applied</span><span class="mono">-${format.formatINR(booking.discountAmount)}</span></div>` : ''}
            <div style="display:flex; justify-content:space-between;"><span>CGST (2.5%)</span><span class="mono">${format.formatINR(halfGst)}</span></div>
            <div style="display:flex; justify-content:space-between;"><span>SGST (2.5%)</span><span class="mono">${format.formatINR(otherHalfGst)}</span></div>
            <hr style="border:0; border-top:1px solid var(--border-subtle);" />
            <div style="display:flex; justify-content:space-between; font-size:1rem;">
              <strong>Grand Total</strong>
              <strong class="mono">${format.formatINR(booking.grandTotal)}</strong>
            </div>
            <div style="display:flex; justify-content:space-between; color:var(--accent-primary);">
              <span>Paid (${dom.escapeHtml(booking.paymentMethod)}${booking.gatePaymentMethod ? ' + ' + dom.escapeHtml(booking.gatePaymentMethod) : ''})</span>
              <span class="mono">${format.formatINR(booking.payableNow)}</span>
            </div>
            ${booking.balanceAtVenue > 0 ? `<div style="display:flex; justify-content:space-between; color:var(--accent-amber);"><span>Balance Due at Gate</span><span class="mono">${format.formatINR(booking.balanceAtVenue)}</span></div>` : ''}
          </div>
          <div class="no-print" style="display:flex; justify-content:flex-end; gap:0.55rem;">
            <button type="button" class="btn btn-primary btn-sm" id="invoice-print-btn">Print / Save PDF</button>
          </div>
        </div>
      `,
      onMount: (dlg) => {
        dlg.querySelector('#invoice-print-btn')?.addEventListener('click', () => window.print());
      },
    });
  }

  function bindPassActions(dialog, bookingsList, turf) {
    const list = Array.isArray(bookingsList) ? bookingsList : [bookingsList];
    const primary = list[0];
    const splitBtn = dialog.querySelector('#pass-split-btn');
    const icsBtn = dialog.querySelector('#pass-ics-btn');
    const invoiceBtn = dialog.querySelector('#pass-invoice-btn');
    const printBtn = dialog.querySelector('#pass-print-btn');
    const bookingsBtn = dialog.querySelector('#pass-bookings-btn');

    if (splitBtn) {
      splitBtn.addEventListener('click', () => {
        if (root.TurfGrid.components.splitInviteModal) {
          root.TurfGrid.components.splitInviteModal.openSplitInviteModal({
            booking: primary,
            turf,
          });
        }
      });
    }

    if (icsBtn) {
      icsBtn.addEventListener('click', () => {
        const ics = format.buildIcsContent(primary, turf);
        format.downloadTextFile(`${primary.id}.ics`, ics, 'text/calendar;charset=utf-8');
        dom.showToast('Calendar invite (.ics) downloaded.', 'success');
      });
    }

    if (invoiceBtn) {
      invoiceBtn.addEventListener('click', () => openInvoiceModal(primary, turf));
    }

    if (printBtn) {
      printBtn.addEventListener('click', () => window.print());
    }

    if (bookingsBtn) {
      bookingsBtn.addEventListener('click', () => {
        dom.closeModal();
        window.location.hash = '#/bookings';
      });
    }
  }

  function openPassModal(booking, turf, allAddOns) {
    dom.openModal({
      title: 'Digital Turf Pass',
      subtitle: 'Present this QR code or 4-digit PIN at the arena concierge.',
      contentHtml: renderDigitalPassHtml(booking, turf, allAddOns),
      onMount: (dialog) => bindPassActions(dialog, booking, turf),
    });
  }

  function openCheckoutModal({
    turf,
    dateStr,
    hours,
    addOnIds,
    allAddOns,
    promoCode,
    promoCatalog,
    vipMember = false,
    repeatWeeks = 1,
    playerCount,
    holdExpiresAt = null,
    onSuccess,
  }) {
    let paymentMode = 'full';
    let paymentMethod = 'UPI';
    let openMatchEnabled = false;
    let completedBooking = false;
    const activePromos = promoCatalog && Object.keys(promoCatalog).length ? promoCatalog : seed.PROMO_CODES;
    const currentUser = store.getState().currentUser;
    const defaultName = currentUser ? currentUser.name : '';
    const defaultPhone = currentUser ? currentUser.phone : '';

    const renderFormBody = () => {
      const quote = pricing.calculateQuote({
        turf,
        dateStr,
        hours,
        addOnIds,
        allAddOns: allAddOns || seed.ADDONS,
        promoCode,
        promoCatalog: activePromos,
        paymentMode,
        vipMember,
        repeatWeeks,
        playerCount,
      });

      const totalSavings = quote.discountAmount;

      return `
        <form id="checkout-form" style="display:flex; flex-direction:column; gap:1rem;">
          <div class="surface-elevated" style="padding:0.95rem; display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap;">
            <div>
              <div style="display:flex; flex-wrap:wrap; align-items:center; gap:0.4rem;">
                <strong>${dom.escapeHtml(turf.name)}</strong>
                ${vipMember ? `<span class="badge badge-gold">${icons.ui('crown', 11)} Black VIP</span>` : ''}
                ${repeatWeeks > 1 ? `<span class="badge badge-emerald">${icons.ui('repeat', 11)} ${repeatWeeks}-Wk Series</span>` : ''}
              </div>
              <div style="font-size:0.82rem; color:var(--text-secondary); margin-top:0.2rem;">
                ${dom.escapeHtml(format.formatDateHuman(dateStr))} · <span class="mono">${dom.escapeHtml(format.formatHoursSummary(hours))}</span>
              </div>
              ${totalSavings > 0 ? `<div style="font-size:0.76rem; color:var(--accent-primary); margin-top:0.2rem;">Total Privileges &amp; Discounts Applied: -${format.formatINR(totalSavings)}</div>` : ''}
            </div>
            <div style="text-align:right;">
              <div class="mono" style="font-size:1.22rem; font-weight:700; color:var(--accent-primary);">
                ${format.formatINR(quote.grandTotal)}
              </div>
              <div class="mono" style="font-size:0.74rem; color:var(--text-secondary);">
                ~${format.formatINR(quote.perSessionPerPlayer)}/player (${quote.squadSize} squad)
              </div>
            </div>
          </div>

          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:0.75rem;">
            <label class="field">
              <span class="field-label">Player / Captain Name *</span>
              <input class="input" type="text" name="playerName" id="checkout-name" value="${dom.escapeHtml(defaultName)}" placeholder="e.g. Arjun Verma" required />
            </label>
            <label class="field">
              <span class="field-label">Mobile Number (+91) *</span>
              <input class="input mono" type="tel" name="playerPhone" id="checkout-phone" value="${dom.escapeHtml(defaultPhone)}" placeholder="9876543210" maxlength="10" pattern="[0-9]{10}" required />
            </label>
          </div>

          <div>
            <span class="field-label">Payment Split</span>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.6rem; margin-top:0.35rem;">
              <button type="button" class="btn ${paymentMode === 'full' ? 'btn-primary' : 'btn-secondary'}" data-pay-mode="full">
                Full Pay (${format.formatINR(quote.grandTotal)})
              </button>
              <button type="button" class="btn ${paymentMode === 'advance' ? 'btn-primary' : 'btn-secondary'}" data-pay-mode="advance">
                30% Advance (${format.formatINR(Math.ceil((quote.grandTotal * 0.3) / 10) * 10)})
              </button>
            </div>
          </div>

          <div>
            <span class="field-label">Payment Method</span>
            <div style="display:flex; flex-wrap:wrap; gap:0.5rem; margin-top:0.35rem;">
              ${['UPI', 'Card', 'NetBanking'].map((m) => `
                <button type="button" class="chip-btn ${paymentMethod === m ? 'is-active' : ''}" data-pay-method="${m}">${m}</button>
              `).join('')}
            </div>
          </div>

          <div class="surface-elevated" style="padding:0.85rem; font-size:0.84rem; color:var(--text-secondary);">
            ${holdExpiresAt ? '<div style="margin-bottom:0.4rem;"><span class="badge badge-lime">5-Min Exclusive Slot Hold Active</span></div>' : ''}
            ${paymentMethod === 'UPI' ? 'Verified instant UPI order token via TurfGrid Checkout Gateway.' : ''}
            ${paymentMethod === 'Card' ? 'Visa / Mastercard / RuPay encrypted token verification.' : ''}
            ${paymentMethod === 'NetBanking' ? 'Instant NetBanking authorization for turf confirmation.' : ''}
          </div>

          <div class="surface-elevated" style="padding:0.75rem 0.85rem;">
            <label style="display:flex; align-items:center; gap:0.55rem; cursor:pointer; font-size:0.86rem; font-weight:600;">
              <input type="checkbox" id="checkout-open-match-chk" ${openMatchEnabled ? 'checked' : ''} />
              <span>Short on players? Open remaining spots to Matchmaking Lobby</span>
            </label>
            <div id="checkout-match-fields" style="display:${openMatchEnabled ? 'grid' : 'none'}; grid-template-columns:1fr 1fr; gap:0.65rem; margin-top:0.65rem;">
              <label class="field">
                <span class="field-label">Spots Still Needed</span>
                <input class="input" id="checkout-open-spots" type="number" min="1" max="${Math.max(1, (Number(playerCount) || turf.defaultPlayers || 10) - 1)}" value="2" />
              </label>
              <label class="field">
                <span class="field-label">Match Skill Tier</span>
                <select class="select" id="checkout-match-skill">
                  <option value="All Levels">All Levels</option>
                  <option value="Casual">Casual</option>
                  <option value="Intermediate" selected>Intermediate</option>
                  <option value="Competitive">Competitive</option>
                </select>
              </label>
            </div>
          </div>

          <div id="checkout-error" class="badge badge-danger" style="display:none; white-space:normal;"></div>

          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; padding-top:0.4rem; border-top:1px solid var(--border-subtle);">
            <div>
              <div style="font-size:0.76rem; color:var(--text-secondary);">Payable Now</div>
              <div class="mono" style="font-size:1.25rem; font-weight:700;">${format.formatINR(quote.payableNow)}</div>
            </div>
            <button type="submit" class="btn ${vipMember ? 'btn-gold' : 'btn-primary'} btn-lg" id="confirm-pay-btn">
              Confirm &amp; Generate Pass
            </button>
          </div>
        </form>
      `;
    };

    const mountCheckoutHandlers = (dialog) => {
      const nameInput = dialog.querySelector('#checkout-name');
      const phoneInput = dialog.querySelector('#checkout-phone');
      const savedName = nameInput ? nameInput.value : '';
      const savedPhone = phoneInput ? phoneInput.value : '';

      dialog.querySelectorAll('[data-pay-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const prevName = dialog.querySelector('#checkout-name').value;
          const prevPhone = dialog.querySelector('#checkout-phone').value;
          paymentMode = btn.getAttribute('data-pay-mode');
          dialog.querySelector('#modal-body-slot').innerHTML = renderFormBody();
          mountCheckoutHandlers(dialog);
          dialog.querySelector('#checkout-name').value = prevName;
          dialog.querySelector('#checkout-phone').value = prevPhone;
        });
      });

      dialog.querySelectorAll('[data-pay-method]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const prevName = dialog.querySelector('#checkout-name').value;
          const prevPhone = dialog.querySelector('#checkout-phone').value;
          paymentMethod = btn.getAttribute('data-pay-method');
          dialog.querySelector('#modal-body-slot').innerHTML = renderFormBody();
          mountCheckoutHandlers(dialog);
          dialog.querySelector('#checkout-name').value = prevName;
          dialog.querySelector('#checkout-phone').value = prevPhone;
        });
      });

      if (savedName) dialog.querySelector('#checkout-name').value = savedName;
      if (savedPhone) dialog.querySelector('#checkout-phone').value = savedPhone;

      const matchChk = dialog.querySelector('#checkout-open-match-chk');
      const matchFields = dialog.querySelector('#checkout-match-fields');
      if (matchChk && matchFields) {
        matchChk.addEventListener('change', () => {
          openMatchEnabled = matchChk.checked;
          matchFields.style.display = openMatchEnabled ? 'grid' : 'none';
        });
      }

      dialog.querySelector('#checkout-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const errBox = dialog.querySelector('#checkout-error');
        const submitBtn = dialog.querySelector('#confirm-pay-btn');
        errBox.style.display = 'none';
        submitBtn.disabled = true;
        submitBtn.textContent = 'Verifying Payment & Locking Slots...';

        try {
          const totalRoster = Math.max(2, Number(playerCount) || turf.defaultPlayers || 10);
          const openSpotsInput = Number(dialog.querySelector('#checkout-open-spots')?.value || 2);
          const skillVal = dialog.querySelector('#checkout-match-skill')?.value || 'Intermediate';
          const openMatchPayload = openMatchEnabled
            ? {
                totalSpots: totalRoster,
                spotsFilled: Math.max(1, totalRoster - Math.max(1, Math.min(totalRoster - 1, openSpotsInput))),
                skillLevel: skillVal,
              }
            : undefined;

          const activeQuote = pricing.calculateQuote({
            turf,
            dateStr,
            hours,
            addOnIds,
            allAddOns: allAddOns || seed.ADDONS,
            promoCode,
            promoCatalog: activePromos,
            paymentMode,
            vipMember,
            repeatWeeks,
            playerCount,
          });

          const loadRazorpaySdk = () =>
            new Promise((resolve, reject) => {
              if (root.Razorpay) {
                resolve(root.Razorpay);
                return;
              }
              const s = document.createElement('script');
              s.src = 'https://checkout.razorpay.com/v1/checkout.js';
              s.onload = () => (root.Razorpay ? resolve(root.Razorpay) : reject(new Error('Razorpay SDK unavailable.')));
              s.onerror = () => reject(new Error('Unable to load Razorpay Checkout SDK.'));
              document.head.appendChild(s);
            });

          const orderRes = api.PaymentService
            ? await api.PaymentService.createOrder({
                amountInr: activeQuote.payableNow,
                turfId: turf.id,
                date: dateStr,
                hours,
              })
            : { orderId: `order_${Date.now()}` };

          let paymentTxnId = `txn_${Date.now()}`;
          let paymentSignature = '';
          if (orderRes && orderRes.razorpayKeyId && typeof document !== 'undefined') {
            const Rzp = await loadRazorpaySdk();
            const rzpResult = await new Promise((resolve, reject) => {
              const rzp = new Rzp({
                key: orderRes.razorpayKeyId,
                amount: Math.round(activeQuote.payableNow * 100),
                currency: 'INR',
                name: 'TurfGrid Sports Arenas',
                description: `${turf.name} · ${dateStr}`,
                order_id: orderRes.orderId,
                prefill: {
                  name: dialog.querySelector('#checkout-name').value,
                  contact: dialog.querySelector('#checkout-phone').value,
                  email: currentUser ? currentUser.email : '',
                },
                handler: (resp) => resolve(resp),
                modal: { ondismiss: () => reject(new Error('Payment window closed before completion.')) },
              });
              rzp.open();
            });
            paymentTxnId = rzpResult.razorpay_payment_id || paymentTxnId;
            paymentSignature = rzpResult.razorpay_signature || '';
          }

          const { bookings, turf: latestTurf } = await api.BookingService.createRecurringSeries(
            {
              turfId: turf.id,
              userId: currentUser ? currentUser.id : undefined,
              date: dateStr,
              hours,
              addOnIds,
              promoCode,
              vipMember,
              repeatWeeks,
              playerCount,
              paymentMode,
              paymentMethod,
              paymentOrderId: orderRes.orderId,
              paymentTxnId,
              paymentSignature,
              openMatch: openMatchPayload,
              playerName: dialog.querySelector('#checkout-name').value,
              playerPhone: dialog.querySelector('#checkout-phone').value,
            },
            undefined,
            currentUser
          );

          completedBooking = true;
          store.bumpRevision();
          dom.showToast(
            bookings.length > 1
              ? `${bookings.length}-week series ${bookings[0].seriesId} locked!`
              : `Booking ${bookings[0].id} confirmed!`,
            'success'
          );
          if (typeof onSuccess === 'function') onSuccess(bookings[0]);

          dialog.querySelector('#modal-title-heading').textContent = 'Digital Turf Pass';
          dialog.querySelector('#modal-body-slot').innerHTML = renderDigitalPassHtml(bookings, latestTurf, allAddOns);
          bindPassActions(dialog, bookings, latestTurf);
        } catch (err) {
          errBox.textContent = err.message || 'Unable to complete booking.';
          errBox.style.display = 'inline-flex';
          submitBtn.disabled = false;
          submitBtn.textContent = 'Confirm & Generate Pass';
        }
      });
    };

    dom.openModal({
      title: 'Confirm Slot & Checkout',
      subtitle: 'Atomic lock · Instant QR gate pass · Flexible slot rescheduling',
      contentHtml: renderFormBody(),
      onMount: mountCheckoutHandlers,
      onClose: () => {
        if (!completedBooking && api.HoldService) {
          api.HoldService.releaseHolds(currentUser).catch(() => {});
        }
      },
    });
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.components = root.TurfGrid.components || {};
  root.TurfGrid.components.checkoutModal = { openCheckoutModal, openPassModal, openInvoiceModal };
})(window);
