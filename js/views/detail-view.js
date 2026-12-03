/**
 * Luxury Turf Detail View: Media/Blueprint/Telemetry Switcher, Slot Matrix,
 * Weekly Series Lock, Black VIP Privilege & Per-Player Split Calculator.
 */
(function (root) {
  'use strict';

  const { format, dom, pricing, api, store, seed, components, icons } = root.TurfGrid;

  async function renderDetailView(rootEl, turfId) {
    let selectedDate = store.getState().selectedDate || format.getTodayIso();
    let selectedHours = [];
    let selectedAddOnIds = [];
    let promoCode = '';
    let repeatWeeks = 1;
    let mediaTab = 'photo'; // 'photo' | 'blueprint' | 'telemetry'
    let galleryIndex = 0;
    let splitPlayers = null;

    const loadAndRender = async () => {
      const state = store.getState();
      const detail = await api.TurfService.getTurfDetail(turfId, selectedDate);
      if (!detail) {
        rootEl.innerHTML = `
          <div class="container page-section">
            <div class="empty-state">
              <h2 style="color:var(--text-primary); margin-bottom:0.5rem;">Arena Not Found</h2>
              <p>This turf may have been removed or the URL is invalid.</p>
              <a href="#/" class="btn btn-primary" style="margin-top:1rem;">Back to Explore</a>
            </div>
          </div>
        `;
        return;
      }

      const { turf, matrix, reviews, isFavorite, addons, categories } = detail;
      const liveAddOns = addons || seed.ADDONS;
      const livePromos = detail.promoCodes && Object.keys(detail.promoCodes).length ? detail.promoCodes : seed.PROMO_CODES;
      const galleryImages = Array.from(
        new Set([turf.image, ...(Array.isArray(turf.gallery) ? turf.gallery : [])].filter(Boolean))
      );
      if (galleryIndex >= galleryImages.length) galleryIndex = 0;
      const activePhoto = galleryImages[galleryIndex] || turf.image;
      const providers = root.TurfGrid.auth && typeof root.TurfGrid.auth.getProviders === 'function'
        ? await root.TurfGrid.auth.getProviders()
        : { demoVipToggleEnabled: false };
      const allowVipToggle = Boolean(providers && providers.demoVipToggleEnabled);
      const addonCatList = (categories && categories.addonCategories) || seed.createDefaultCategories().addonCategories;
      const addonCatMap = new Map(addonCatList.map((c) => [c.id, c.name]));

      if (splitPlayers === null) {
        splitPlayers = turf.defaultPlayers || 10;
      }

      const applicableAddOns = liveAddOns.filter(
        (a) => a.sports.includes('all') || a.sports.includes(turf.sport)
      );

      selectedHours = selectedHours.filter((h) =>
        matrix.some((slot) => slot.hour === h && slot.status === 'available')
      );

      const renderShowcaseStage = () => {
        if (mediaTab === 'blueprint') {
          return `
            <div class="surface-card" style="padding:1.5rem;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem;">
                <h2 style="font-size:1.18rem;">Architectural Court &amp; Pitch Blueprint</h2>
                <span class="badge badge-gold">${dom.escapeHtml(turf.dimensions)}</span>
              </div>
              <div class="surface-elevated" style="padding:1.1rem;">
                ${dom.renderPitchSvg(turf)}
              </div>
            </div>
          `;
        }
        if (mediaTab === 'telemetry') {
          return `
            <div class="surface-card" style="padding:1.5rem;">
              <h2 style="font-size:1.18rem; margin-bottom:0.9rem;">Pro Surface &amp; Stadium Telemetry</h2>
              <div class="telemetry-grid">
                <div class="surface-elevated" style="padding:0.95rem;">
                  <div class="spec-box-label">Governing Certification</div>
                  <div class="spec-box-val" style="color:var(--accent-gold);">${dom.escapeHtml(turf.certification || 'Club Pro Grade')}</div>
                </div>
                <div class="surface-elevated" style="padding:0.95rem;">
                  <div class="spec-box-label">Shock Absorption</div>
                  <div class="spec-box-val">${dom.escapeHtml(turf.shockAbsorption || '60% Pro Elastomer')}</div>
                </div>
                <div class="surface-elevated" style="padding:0.95rem;">
                  <div class="spec-box-label">Floodlight Array</div>
                  <div class="spec-box-val">${dom.escapeHtml(turf.lightingLux)}</div>
                </div>
                <div class="surface-elevated" style="padding:0.95rem;">
                  <div class="spec-box-label">Parking &amp; Valet</div>
                  <div class="spec-box-val">${dom.escapeHtml(turf.parkingBays || '30 Club Bays')}</div>
                </div>
              </div>
            </div>
          `;
        }

        return `
          <div class="detail-hero-banner">
            <img src="${dom.escapeHtml(activePhoto)}" alt="${dom.escapeHtml(turf.name)}" id="detail-hero-main-img" />
            <div class="detail-hero-caption">
              <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-end; gap:1rem;">
                <div>
                  <div style="display:flex; flex-wrap:wrap; gap:0.45rem; margin-bottom:0.5rem;">
                    <span class="badge badge-emerald">${icons.getSportIcon(turf.sport, 13)} ${dom.escapeHtml(turf.sport)}</span>
                    <span class="badge badge-gold">${icons.ui('star', 12, true)} ${turf.rating.toFixed(1)} (${turf.reviewCount})</span>
                    ${turf.certification ? `<span class="badge badge-gold">${icons.ui('shield', 12)} ${dom.escapeHtml(turf.certification)}</span>` : ''}
                  </div>
                  <h1 style="font-size:clamp(1.5rem, 3vw, 2.15rem);">${dom.escapeHtml(turf.name)}</h1>
                  <p style="font-size:0.9rem; opacity:0.88;">
                    ${icons.ui('mapPin', 13)} ${dom.escapeHtml(turf.address || `${turf.neighborhood}, ${turf.city}`)}
                  </p>
                </div>
                <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                  ${turf.mapUrl ? `
                    <a href="${dom.escapeHtml(turf.mapUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">
                      ${icons.ui('compass', 14)} Get Directions
                    </a>
                  ` : ''}
                  <button type="button" class="btn btn-secondary btn-sm" id="detail-fav-btn">
                    ${icons.ui('heart', 14, isFavorite)}
                    <span>${isFavorite ? 'Saved Arena' : 'Save Arena'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
          ${galleryImages.length > 1 ? `
            <div style="display:flex; gap:0.55rem; margin-top:0.65rem; flex-wrap:wrap;" aria-label="Arena gallery">
              ${galleryImages.map((imgUrl, idx) => `
                <button type="button" data-gallery-index="${idx}" style="padding:0; border:2px solid ${idx === galleryIndex ? 'var(--accent-primary)' : 'var(--border-subtle)'}; border-radius:10px; overflow:hidden; width:76px; height:52px; cursor:pointer; background:var(--bg-elevated);">
                  <img src="${dom.escapeHtml(imgUrl)}" alt="${dom.escapeHtml(turf.name)} view ${idx + 1}" style="width:100%; height:100%; object-fit:cover; display:block;" />
                </button>
              `).join('')}
            </div>
          ` : ''}
        `;
      };

      rootEl.innerHTML = `
        <div class="container page-section">
          <nav class="detail-breadcrumb" aria-label="Breadcrumb">
            <a href="#/" style="color:var(--accent-primary); font-weight:600;">← Explore Arenas</a>
            <span aria-hidden="true">/</span>
            <span>${dom.escapeHtml(turf.name)}</span>
          </nav>

          <div class="detail-layout">
            <div>
              <div class="media-switcher-bar" role="tablist" aria-label="Arena showcase views">
                <button type="button" class="chip-btn ${mediaTab === 'photo' ? 'is-active' : ''}" data-media-tab="photo">Arena View</button>
                <button type="button" class="chip-btn ${mediaTab === 'blueprint' ? 'is-active' : ''}" data-media-tab="blueprint">Court Blueprint</button>
                <button type="button" class="chip-btn ${mediaTab === 'telemetry' ? 'is-active' : ''}" data-media-tab="telemetry">Pro Telemetry</button>
              </div>

              ${renderShowcaseStage()}

              <div class="specs-strip">
                <div class="spec-box">
                  <div class="spec-box-label">Pitch Size</div>
                  <div class="spec-box-val">${dom.escapeHtml(turf.dimensions)}</div>
                </div>
                <div class="spec-box">
                  <div class="spec-box-label">Turf Surface</div>
                  <div class="spec-box-val">${dom.escapeHtml(turf.surface)}</div>
                </div>
                <div class="spec-box">
                  <div class="spec-box-label">Floodlights</div>
                  <div class="spec-box-val">${dom.escapeHtml(turf.lightingLux)}</div>
                </div>
                <div class="spec-box">
                  <div class="spec-box-label">Capacity</div>
                  <div class="spec-box-val">${dom.escapeHtml(turf.capacity)}</div>
                </div>
              </div>

              <section class="surface-card detail-card-panel" aria-labelledby="slot-picker-heading">
                <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:0.75rem; margin-bottom:1rem;">
                  <div>
                    <h2 id="slot-picker-heading" style="font-size:1.3rem;">Select Match Date &amp; Hourly Slots</h2>
                    <p style="font-size:0.84rem; color:var(--text-secondary);">Tap one or more open 1-hour slots to reserve your pitch.</p>
                  </div>
                  <span class="badge badge-neutral mono">${dom.escapeHtml(format.formatDateHuman(selectedDate))}</span>
                </div>
                <div id="detail-slot-grid-container"></div>
              </section>

              <section class="surface-card detail-card-panel">
                <h2 style="font-size:1.2rem; margin-bottom:1rem;">Pitch Blueprint &amp; Concierge Amenities</h2>
                <div class="pitch-diagram-wrap">
                  <div class="surface-elevated" style="padding:0.85rem;">
                    ${dom.renderPitchSvg(turf)}
                  </div>
                  <div style="display:flex; flex-direction:column; gap:0.85rem;">
                    <div>
                      <div style="font-size:0.8rem; font-weight:600; color:var(--text-secondary); margin-bottom:0.45rem;">Included Amenities</div>
                      <div class="amenity-grid">
                        ${turf.amenities.map((a) => `<span class="badge badge-emerald">${icons.ui('check', 12)} ${dom.escapeHtml(a)}</span>`).join('')}
                      </div>
                    </div>
                    <div>
                      <div style="font-size:0.8rem; font-weight:600; color:var(--text-secondary); margin-bottom:0.35rem;">Arena Guidelines</div>
                      <ul style="margin:0; padding-left:1.1rem; font-size:0.84rem; color:var(--text-secondary); display:flex; flex-direction:column; gap:0.25rem;">
                        ${turf.rules.map((r) => `<li>${dom.escapeHtml(r)}</li>`).join('')}
                      </ul>
                    </div>
                  </div>
                </div>
              </section>

              <section class="surface-card detail-card-panel">
                <h2 style="font-size:1.2rem; margin-bottom:1rem;">Verified Player Reviews (${reviews.length})</h2>
                <div style="display:flex; flex-direction:column; gap:0.75rem; margin-bottom:1.25rem;">
                  ${reviews.length ? reviews.map((rev) => `
                    <div class="surface-elevated" style="padding:0.9rem;">
                      <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
                        <strong>${dom.escapeHtml(rev.author)}</strong>
                        <span class="rating-pill">${icons.ui('star', 12, true)} ${rev.rating}.0</span>
                      </div>
                      <p style="font-size:0.86rem; color:var(--text-secondary); margin-top:0.35rem;">${dom.escapeHtml(rev.comment)}</p>
                      <div class="mono" style="font-size:0.72rem; color:var(--text-muted); margin-top:0.35rem;">${dom.escapeHtml(rev.date)}</div>
                      ${rev.ownerReply ? `
                        <div style="margin-top:0.55rem; padding:0.55rem 0.7rem; border-left:3px solid var(--accent-primary); background:rgba(16,185,129,0.06); border-radius:6px;">
                          <div style="font-size:0.75rem; font-weight:700; color:var(--accent-primary);">Arena Owner Reply</div>
                          <div style="font-size:0.82rem; color:var(--text-primary); margin-top:0.15rem;">${dom.escapeHtml(rev.ownerReply)}</div>
                        </div>
                      ` : ''}
                    </div>
                  `).join('') : '<p style="font-size:0.86rem; color:var(--text-secondary);">No reviews yet. Be the first player to review!</p>'}
                </div>

                <form id="review-form" class="surface-elevated" style="padding:1rem; display:flex; flex-direction:column; gap:0.75rem;">
                  <strong style="font-size:0.92rem;">Post a Verified Player Review</strong>
                  <div style="display:grid; grid-template-columns:1fr auto; gap:0.65rem;">
                    <input type="text" class="input" id="rev-author" placeholder="Your Name" value="${dom.escapeHtml(state.currentUser ? state.currentUser.name : '')}" required />
                    <select class="select" id="rev-rating" aria-label="Star rating">
                      <option value="5">5.0 Stars</option>
                      <option value="4">4.0 Stars</option>
                      <option value="3">3.0 Stars</option>
                      <option value="2">2.0 Stars</option>
                      <option value="1">1.0 Star</option>
                    </select>
                  </div>
                  <textarea class="textarea" id="rev-comment" placeholder="How was the turf grip, bounce, and floodlight quality?" required></textarea>
                  <button type="submit" class="btn btn-secondary btn-sm" style="align-self:flex-start;">Submit Review</button>
                </form>
              </section>
            </div>

            <aside class="surface-card booking-sidebar" aria-label="Booking Summary">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem;">
                <div>
                  <h2 style="font-size:1.25rem;">Match Concierge</h2>
                  <p style="font-size:0.82rem; color:var(--text-secondary); margin-top:0.2rem;">
                    ${dom.escapeHtml(format.formatDateHuman(selectedDate))} · Instant QR Pass
                  </p>
                </div>
                ${allowVipToggle ? `
                  <button type="button" class="vip-pill-btn ${state.vipMember ? 'is-active' : ''}" id="sidebar-vip-toggle">
                    ${icons.ui('crown', 13)}
                    <span>${state.vipMember ? 'VIP -12%' : 'Unlock -12%'}</span>
                  </button>
                ` : state.vipMember ? `
                  <span class="badge badge-gold">${icons.ui('crown', 12)} VIP -12% Applied</span>
                ` : ''}
              </div>

              <div class="surface-elevated" style="padding:0.85rem;">
                <div style="font-size:0.76rem; color:var(--text-secondary); margin-bottom:0.25rem;">Selected Time Slots</div>
                <div id="summary-slots-label" class="mono" style="font-weight:600; font-size:0.88rem;"></div>
              </div>

              <div>
                <div style="font-size:0.8rem; font-weight:600; color:var(--text-secondary); margin-bottom:0.4rem; display:flex; align-items:center; gap:0.35rem;">
                  ${icons.ui('repeat', 14)}
                  <span>Weekly Series Lock (10% Loyalty Savings)</span>
                </div>
                <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:0.45rem;">
                  ${[
                    { w: 1, label: 'Single Match' },
                    { w: 2, label: '2 Wks (-10%)' },
                    { w: 4, label: '4 Wks (-10%)' },
                  ].map((opt) => `
                    <button type="button" class="chip-btn ${repeatWeeks === opt.w ? 'is-active' : ''}" style="justify-content:center; padding:0.42rem 0.5rem; font-size:0.76rem;" data-series-weeks="${opt.w}">
                      ${opt.label}
                    </button>
                  `).join('')}
                </div>
              </div>

              <div>
                <div style="font-size:0.8rem; font-weight:600; color:var(--text-secondary); margin-bottom:0.45rem;">
                  VIP Concierge &amp; Sport Gear
                </div>
                <div class="addons-list" id="addons-container">
                  ${applicableAddOns.map((addon) => {
                    const checked = selectedAddOnIds.includes(addon.id);
                    const catLabel = addonCatMap.get(addon.categoryId) || 'Add-On';
                    return `
                      <label class="addon-item ${checked ? 'is-checked' : ''}">
                        <span style="display:flex; align-items:center; gap:0.55rem; font-size:0.83rem;">
                          <input type="checkbox" data-addon-id="${dom.escapeHtml(addon.id)}" ${checked ? 'checked' : ''} />
                          <span>
                            <span style="display:block;">${dom.escapeHtml(addon.name)}</span>
                            <span style="font-size:0.7rem; color:var(--text-muted);">${dom.escapeHtml(catLabel)}</span>
                          </span>
                        </span>
                        <span class="mono" style="font-size:0.8rem; font-weight:600;">+${format.formatINR(addon.price)}</span>
                      </label>
                    `;
                  }).join('')}
                </div>
              </div>

              <div>
                <div style="font-size:0.8rem; font-weight:600; color:var(--text-secondary); margin-bottom:0.35rem;">
                  Promo Code
                </div>
                <div style="display:flex; gap:0.45rem;">
                  <input type="text" class="input mono" id="promo-code-input" placeholder="e.g. FIRSTKICK" value="${dom.escapeHtml(promoCode)}" style="text-transform:uppercase;" />
                  <button type="button" class="btn btn-secondary" id="apply-promo-btn">Apply</button>
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:0.35rem; margin-top:0.45rem;">
                  ${Object.keys(livePromos).map((code) => `
                    <button type="button" class="chip-btn" style="padding:0.2rem 0.55rem; font-size:0.72rem;" data-quick-promo="${dom.escapeHtml(code)}">
                      ${dom.escapeHtml(code)}
                    </button>
                  `).join('')}
                </div>
                <div id="promo-feedback" style="margin-top:0.4rem; font-size:0.78rem;"></div>
              </div>

              <div class="split-box">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
                  <span style="font-size:0.8rem; font-weight:700; color:var(--accent-gold); display:inline-flex; align-items:center; gap:0.35rem;">
                    ${icons.ui('users', 14)} Split Cost Estimator
                  </span>
                  <div style="display:inline-flex; align-items:center; gap:0.4rem;">
                    <button type="button" class="btn btn-secondary btn-sm" id="split-dec-btn" style="min-height:28px; padding:0 0.55rem;" aria-label="Decrease player count">-</button>
                    <span class="mono" id="split-count-val" style="font-size:0.84rem; font-weight:700; min-width:56px; text-align:center;">${splitPlayers} players</span>
                    <button type="button" class="btn btn-secondary btn-sm" id="split-inc-btn" style="min-height:28px; padding:0 0.55rem;" aria-label="Increase player count">+</button>
                  </div>
                </div>
                <div class="mono" id="split-per-player" style="font-size:0.86rem; font-weight:700;"></div>
              </div>

              <div class="quote-breakdown" id="quote-breakdown-box"></div>

              <button type="button" class="btn ${state.vipMember ? 'btn-gold' : 'btn-primary'} btn-lg" id="proceed-checkout-btn" style="width:100%;">
                Proceed to Checkout →
              </button>
            </aside>
          </div>
        </div>
      `;

      const updateSidebarQuote = () => {
        const currentVip = store.getState().vipMember;
        const quote = pricing.calculateQuote({
          turf,
          hours: selectedHours,
          addOnIds: selectedAddOnIds,
          allAddOns: liveAddOns,
          promoCode,
          promoCatalog: livePromos,
          paymentMode: 'full',
          vipMember: currentVip,
          repeatWeeks,
          playerCount: splitPlayers,
          dateStr: selectedDate,
        });

        rootEl.querySelector('#summary-slots-label').textContent = format.formatHoursSummary(selectedHours);
        rootEl.querySelector('#split-count-val').textContent = `${splitPlayers} players`;
        rootEl.querySelector('#split-per-player').textContent =
          quote.grandTotal > 0
            ? `${format.formatINR(quote.perSessionPerPlayer)} / player${repeatWeeks > 1 ? ' per match' : ''}`
            : 'Select slots to calculate split';

        const promoFeedback = rootEl.querySelector('#promo-feedback');
        if (quote.promoStatus.state === 'valid') {
          promoFeedback.innerHTML = `<span style="color:var(--accent-primary);">✓ ${dom.escapeHtml(quote.promoStatus.message)}</span>`;
        } else if (quote.promoStatus.state === 'error' && selectedHours.length > 0) {
          promoFeedback.innerHTML = `<span style="color:var(--accent-danger);">${dom.escapeHtml(quote.promoStatus.message)}</span>`;
        } else {
          promoFeedback.textContent = '';
        }

        rootEl.querySelector('#quote-breakdown-box').innerHTML = `
          <div class="quote-row">
            <span>Turf Slots (${quote.hours.length} hr${repeatWeeks > 1 ? ` × ${repeatWeeks} wks` : ''})</span>
            <span class="mono">${format.formatINR(quote.slotSubtotal)}</span>
          </div>
          ${quote.addOnsTotal > 0 ? `
            <div class="quote-row">
              <span>Concierge &amp; Gear</span>
              <span class="mono">${format.formatINR(quote.addOnsTotal)}</span>
            </div>
          ` : ''}
          ${quote.vipDiscount > 0 ? `
            <div class="quote-row" style="color:var(--accent-gold);">
              <span>Black VIP Privilege (-12%)</span>
              <span class="mono">-${format.formatINR(quote.vipDiscount)}</span>
            </div>
          ` : ''}
          ${quote.seriesDiscount > 0 ? `
            <div class="quote-row" style="color:var(--accent-primary);">
              <span>Weekly Series Loyalty (-10%)</span>
              <span class="mono">-${format.formatINR(quote.seriesDiscount)}</span>
            </div>
          ` : ''}
          ${quote.promoDiscount > 0 ? `
            <div class="quote-row" style="color:var(--accent-primary);">
              <span>Promo (${dom.escapeHtml(quote.promoCode)})</span>
              <span class="mono">-${format.formatINR(quote.promoDiscount)}</span>
            </div>
          ` : ''}
          <div class="quote-row">
            <span>Platform &amp; GST (5%)</span>
            <span class="mono">${format.formatINR(quote.gstAmount)}</span>
          </div>
          <div class="quote-row is-total">
            <span>Total Payable</span>
            <span class="mono">${format.formatINR(quote.grandTotal)}</span>
          </div>
        `;

        rootEl.querySelector('#proceed-checkout-btn').disabled = selectedHours.length === 0;
      };

      const mountSlotGrid = () => {
        const container = rootEl.querySelector('#detail-slot-grid-container');
        const waitlistedHours = (detail.waitlist || [])
          .filter((w) => w.date === selectedDate)
          .map((w) => Number(w.hour));

        components.slotGrid.renderSlotGrid(container, {
          turf,
          matrix,
          selectedDate,
          selectedHours,
          waitlistedHours,
          mode: 'book',
          onDateChange: (nextIso) => {
            selectedDate = nextIso;
            selectedHours = [];
            store.setSelectedDate(nextIso);
            loadAndRender();
          },
          onSlotClick: (slot) => {
            if (slot.status !== 'available') return;
            const idx = selectedHours.indexOf(slot.hour);
            if (idx >= 0) selectedHours.splice(idx, 1);
            else selectedHours.push(slot.hour);
            mountSlotGrid();
            updateSidebarQuote();
          },
          onWaitlistClick: async (slot) => {
            const joinWl = async () => {
              const user = store.getState().currentUser;
              try {
                await api.WaitlistService.joinWaitlist(
                  { turfId: turf.id, date: selectedDate, hour: slot.hour },
                  user
                );
                detail.waitlist = detail.waitlist || [];
                if (!detail.waitlist.some((w) => w.date === selectedDate && Number(w.hour) === slot.hour)) {
                  detail.waitlist.push({ turfId: turf.id, date: selectedDate, hour: slot.hour });
                }
                dom.showToast(`Added to waitlist for ${slot.label}. We'll alert you if it frees up!`, 'success');
                mountSlotGrid();
              } catch (err) {
                dom.showToast(err.message, 'error');
              }
            };

            if (!store.getState().currentUser) {
              components.authModal.openAuthModal({
                title: 'Sign In to Join Slot Waitlist',
                subtitle: `Get notified instantly if ${slot.label} becomes available.`,
                onSuccess: joinWl,
              });
              return;
            }
            await joinWl();
          },
        });
      };

      mountSlotGrid();
      updateSidebarQuote();

      rootEl.querySelectorAll('[data-media-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          mediaTab = btn.getAttribute('data-media-tab');
          loadAndRender();
        });
      });

      rootEl.querySelectorAll('[data-gallery-index]').forEach((btn) => {
        btn.addEventListener('click', () => {
          galleryIndex = Number(btn.getAttribute('data-gallery-index')) || 0;
          loadAndRender();
        });
      });

      const favBtn = rootEl.querySelector('#detail-fav-btn');
      if (favBtn) {
        favBtn.addEventListener('click', async () => {
          const res = await api.TurfService.toggleFavorite(turf.id);
          dom.showToast(res.isFavorite ? 'Saved to favorites.' : 'Removed from favorites.', 'info');
          loadAndRender();
        });
      }

      rootEl.querySelector('#sidebar-vip-toggle')?.addEventListener('click', async () => {
        const user = store.getState().currentUser;
        if (user && (user.role === 'customer' || user.role === 'player')) {
          const updated = await root.TurfGrid.auth.updateProfile(user.id, {
            vipMember: !store.getState().vipMember,
          });
          store.setCurrentUser(updated);
        } else {
          store.toggleVipMember();
        }
      });

      rootEl.querySelectorAll('[data-series-weeks]').forEach((btn) => {
        btn.addEventListener('click', () => {
          repeatWeeks = Number(btn.getAttribute('data-series-weeks'));
          loadAndRender();
        });
      });

      rootEl.querySelector('#split-dec-btn').addEventListener('click', () => {
        splitPlayers = Math.max(2, splitPlayers - 1);
        updateSidebarQuote();
      });
      rootEl.querySelector('#split-inc-btn').addEventListener('click', () => {
        splitPlayers = Math.min(24, splitPlayers + 1);
        updateSidebarQuote();
      });

      rootEl.querySelectorAll('[data-addon-id]').forEach((checkbox) => {
        checkbox.addEventListener('change', (e) => {
          const id = checkbox.getAttribute('data-addon-id');
          const labelEl = checkbox.closest('.addon-item');
          if (e.target.checked) {
            if (!selectedAddOnIds.includes(id)) selectedAddOnIds.push(id);
            labelEl.classList.add('is-checked');
          } else {
            selectedAddOnIds = selectedAddOnIds.filter((item) => item !== id);
            labelEl.classList.remove('is-checked');
          }
          updateSidebarQuote();
        });
      });

      rootEl.querySelector('#apply-promo-btn').addEventListener('click', () => {
        promoCode = rootEl.querySelector('#promo-code-input').value.trim().toUpperCase();
        updateSidebarQuote();
      });

      rootEl.querySelectorAll('[data-quick-promo]').forEach((btn) => {
        btn.addEventListener('click', () => {
          promoCode = btn.getAttribute('data-quick-promo');
          rootEl.querySelector('#promo-code-input').value = promoCode;
          updateSidebarQuote();
        });
      });

      rootEl.querySelector('#proceed-checkout-btn').addEventListener('click', () => {
        if (!selectedHours.length) {
          dom.showToast('Please select at least one time slot.', 'error');
          return;
        }
        const launchCheckout = async () => {
          let holdExpiresAt = null;
          try {
            if (api.HoldService) {
              const holdRes = await api.HoldService.holdSlots(
                { turfId: turf.id, date: selectedDate, hours: [...selectedHours] },
                store.getState().currentUser
              );
              holdExpiresAt = holdRes && holdRes.expiresAt ? holdRes.expiresAt : null;
            }
          } catch (err) {
            dom.showToast(err.message || 'One of your selected slots was just held or booked.', 'error');
            loadAndRender();
            return;
          }

          components.checkoutModal.openCheckoutModal({
            turf,
            dateStr: selectedDate,
            hours: [...selectedHours],
            addOnIds: [...selectedAddOnIds],
            promoCode,
            promoCatalog: livePromos,
            allAddOns: liveAddOns,
            vipMember: store.getState().vipMember,
            repeatWeeks,
            playerCount: splitPlayers,
            holdExpiresAt,
            onSuccess: () => {
              selectedHours = [];
              selectedAddOnIds = [];
              promoCode = '';
              repeatWeeks = 1;
              loadAndRender();
            },
          });
        };

        if (!store.getState().currentUser) {
          components.authModal.openAuthModal({
            title: 'Sign In to Complete Booking',
            subtitle: 'Sign in or create a free account to lock your selected slots and receive your QR Pass.',
            onSuccess: () => {
              launchCheckout();
            },
          });
          return;
        }

        launchCheckout();
      });

      rootEl.querySelector('#review-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const submitReview = async () => {
          try {
            await api.TurfService.addReview(
              turf.id,
              {
                author: rootEl.querySelector('#rev-author').value,
                rating: rootEl.querySelector('#rev-rating').value,
                comment: rootEl.querySelector('#rev-comment').value,
              },
              store.getState().currentUser
            );
            dom.showToast('Thanks for reviewing this arena!', 'success');
            loadAndRender();
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        };

        if (!store.getState().currentUser) {
          components.authModal.openAuthModal({
            title: 'Sign In to Post Verified Review',
            subtitle: 'Only players with a booking at this arena can submit a verified review.',
            onSuccess: submitReview,
          });
          return;
        }
        await submitReview();
      });
    };

    await loadAndRender();
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.views = root.TurfGrid.views || {};
  root.TurfGrid.views.detail = { renderDetailView };
})(window);
