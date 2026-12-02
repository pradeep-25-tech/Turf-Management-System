/**
 * Open Matchmaking Lobby View (#/matches).
 * Browse open pickup games, filter by sport/city/skill, claim spots with split-pay checkout,
 * and share WhatsApp squad invites.
 */
(function (root) {
  'use strict';

  const { format, dom, icons, store } = root.TurfGrid;

  const filterState = {
    sport: 'All',
    city: 'All',
    skill: 'All',
  };

  function formatHoursSpan(hours) {
    const arr = Array.isArray(hours) ? hours : [];
    if (!arr.length) return 'Flexible Hour';
    return `${format.formatHourLabel(arr[0])} – ${format.formatHourLabel(arr[arr.length - 1] + 1)}`;
  }

  function openJoinMatchModal({ match, onJoined }) {
    const spotsLeft = Math.max(0, Number(match.totalSpots) - Number(match.spotsFilled));
    if (spotsLeft <= 0) {
      dom.showToast('This match is already full.', 'warning');
      return;
    }

    const maxClaim = Math.min(4, spotsLeft);
    const currentUser = store.getState().currentUser;

    const html = `
      <form id="join-match-form">
        <div class="summary-breakdown" style="margin-bottom:0.85rem;">
          <div class="summary-row"><span>Arena</span><strong>${dom.escapeHtml(match.turf?.name || match.turfId)}</strong></div>
          <div class="summary-row"><span>Sport & Skill</span><span>${dom.escapeHtml(match.sport)} · ${dom.escapeHtml(match.skillLevel)}</span></div>
          <div class="summary-row"><span>Kickoff</span><span>${dom.escapeHtml(format.formatDateShort(match.date))} · ${dom.escapeHtml(formatHoursSpan(match.hours))}</span></div>
          <div class="summary-row"><span>Captain</span><span>${dom.escapeHtml(match.captainName)}</span></div>
          <div class="summary-row"><span>Per-Spot Share</span><strong>${format.formatINR(match.pricePerSpot)}</strong></div>
        </div>

        <label class="field-label" for="join-spots-select">Spots to Claim</label>
        <select class="select" id="join-spots-select" style="margin-bottom:0.85rem;">
          ${Array.from({ length: maxClaim }, (_, i) => i + 1)
            .map(
              (n) =>
                `<option value="${n}">${n} ${n === 1 ? 'Player Spot' : 'Player Spots'} (${format.formatINR(n * match.pricePerSpot)})</option>`
            )
            .join('')}
        </select>

        <div class="summary-breakdown" style="margin-bottom:0.95rem;">
          <div class="summary-row is-total">
            <span>Split-Pay Total Due Now</span>
            <span id="join-due-total">${format.formatINR(match.pricePerSpot)}</span>
          </div>
        </div>

        <button type="submit" class="btn btn-primary btn-block" id="confirm-join-btn">
          Pay Split & Claim Spot
        </button>
      </form>
    `;

    dom.openModal({
      title: 'Join Open Pickup Match',
      subtitle: 'Claim your split-pay seats and receive a personal QR gate PIN.',
      compact: true,
      contentHtml: html,
      onMount: (dialog) => {
        const spotsSelect = dialog.querySelector('#join-spots-select');
        const totalEl = dialog.querySelector('#join-due-total');
        const form = dialog.querySelector('#join-match-form');

        if (spotsSelect && totalEl) {
          spotsSelect.addEventListener('change', () => {
            const count = Number(spotsSelect.value || 1);
            totalEl.textContent = format.formatINR(count * match.pricePerSpot);
          });
        }

        if (form) {
          form.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const spots = Number(spotsSelect?.value || 1);
            const btn = dialog.querySelector('#confirm-join-btn');
            if (btn) {
              btn.disabled = true;
              btn.textContent = 'Verifying Payment & Spot...';
            }

            try {
              const { MatchmakingService, PaymentService } = root.TurfGrid.api;
              if (PaymentService && typeof PaymentService.createOrder === 'function') {
                await PaymentService.createOrder({
                  amountInr: spots * match.pricePerSpot,
                  turfId: match.turfId,
                  date: match.date,
                  hours: match.hours,
                });
              }

              const result = await MatchmakingService.joinMatch(match.id, spots, currentUser);
              store.bumpRevision();

              const qrPayload = `TURFGRID|${match.bookingId}|${result.checkInPin}`;
              const passHtml = `
                <div class="ticket-card" style="text-align:center;">
                  <span class="badge badge-emerald" style="margin-bottom:0.5rem;">${icons.ui('check', 13)} Spot Confirmed</span>
                  <h3 style="margin:0.35rem 0;">${dom.escapeHtml(match.turf?.name || match.turfId)}</h3>
                  <p style="font-size:0.84rem; color:var(--text-secondary); margin-bottom:0.85rem;">
                    ${dom.escapeHtml(format.formatDateShort(match.date))} · ${dom.escapeHtml(formatHoursSpan(match.hours))}
                  </p>
                  <div style="display:inline-flex; padding:0.65rem; background:#fff; border-radius:12px; margin-bottom:0.75rem;">
                    ${dom.renderTicketQrSvg(qrPayload)}
                  </div>
                  <div class="summary-breakdown" style="text-align:left; margin-bottom:0.85rem;">
                    <div class="summary-row"><span>Gate PIN</span><strong class="mono-code">${dom.escapeHtml(result.checkInPin)}</strong></div>
                    <div class="summary-row"><span>Spots Claimed</span><strong>${spots}</strong></div>
                    <div class="summary-row is-total"><span>Split Paid</span><span>${format.formatINR(result.amountPaid)}</span></div>
                  </div>
                  <button type="button" class="btn btn-primary btn-block" id="join-done-btn">Back to Lobby</button>
                </div>
              `;

              dom.openModal({
                title: 'Player Gate Pass Ready',
                subtitle: 'Present this QR code or 4-digit PIN at the arena concierge.',
                compact: true,
                contentHtml: passHtml,
                onMount: (passDialog) => {
                  passDialog.querySelector('#join-done-btn')?.addEventListener('click', () => {
                    dom.closeModal();
                    if (typeof onJoined === 'function') onJoined();
                  });
                },
              });
              dom.showToast(`Claimed ${spots} spot(s)! Check-in PIN: ${result.checkInPin}`, 'success');
              if (typeof onJoined === 'function') onJoined();
            } catch (err) {
              dom.showToast(err.message, 'error');
              if (btn) {
                btn.disabled = false;
                btn.textContent = 'Pay Split & Claim Spot';
              }
            }
          });
        }
      },
    });
  }

  async function renderMatchesView(container) {
    const { MatchmakingService } = root.TurfGrid.api;
    const { seed } = root.TurfGrid;
    const state = store.getState();
    const currentUser = state.currentUser;

    container.innerHTML = `<div class="empty-state">Loading live pickup matches...</div>`;

    let matches = [];
    try {
      matches = MatchmakingService ? await MatchmakingService.listMatches(currentUser) : [];
    } catch (err) {
      container.innerHTML = `<div class="empty-state">${dom.escapeHtml(err.message)}</div>`;
      return;
    }

    const cities = ['All', ...new Set(matches.map((m) => m.turf?.city).filter(Boolean))];
    const sports = ['All', ...(seed?.SPORTS_CATALOG || []).map((s) => s.name)];
    const skills = ['All', 'All Levels', 'Casual', 'Intermediate', 'Competitive'];

    const filtered = matches.filter((m) => {
      if (filterState.sport !== 'All' && m.sport !== filterState.sport) return false;
      if (filterState.city !== 'All' && m.turf?.city !== filterState.city) return false;
      if (filterState.skill !== 'All' && m.skillLevel !== filterState.skill) return false;
      return true;
    });

    const cardsHtml = filtered.length
      ? filtered
          .map((m) => {
            const pct = Math.min(100, Math.round((Number(m.spotsFilled) / Math.max(1, Number(m.totalSpots))) * 100));
            const spotsLeft = Math.max(0, Number(m.totalSpots) - Number(m.spotsFilled));
            const isCaptain = currentUser && currentUser.id === m.captainId;
            const imgSrc = m.turf?.image || 'assets/images/turf-titan-dome.jpg';

            let actionBtnHtml = '';
            if (m.joinedByMe) {
              actionBtnHtml = `
                <button type="button" class="btn btn-secondary btn-sm" data-view-match-pass="${dom.escapeHtml(m.id)}">
                  ${icons.ui('ticket', 14)} PIN ${dom.escapeHtml(m.myCheckInPin || 'OK')}
                </button>
              `;
            } else if (isCaptain) {
              actionBtnHtml = `
                <button type="button" class="btn btn-secondary btn-sm" data-share-match="${dom.escapeHtml(m.id)}">
                  ${icons.ui('share', 14)} Invite Squad
                </button>
              `;
            } else if (spotsLeft <= 0 || m.status === 'full') {
              actionBtnHtml = `<button type="button" class="btn btn-secondary btn-sm" disabled>Lobby Full</button>`;
            } else {
              actionBtnHtml = `
                <button type="button" class="btn btn-primary btn-sm" data-join-match="${dom.escapeHtml(m.id)}">
                  Join · ${format.formatINR(m.pricePerSpot)}
                </button>
              `;
            }

            return `
              <article class="match-lobby-card" data-match-id="${dom.escapeHtml(m.id)}">
                <div class="match-card-media">
                  <img src="${dom.escapeHtml(imgSrc)}" alt="${dom.escapeHtml(m.turf?.name || m.sport)}" loading="lazy" />
                  <div class="match-card-badges">
                    <span class="badge badge-emerald">${icons.getSportIcon(m.sport, 13)} ${dom.escapeHtml(m.sport)}</span>
                    <span class="badge badge-neutral">${dom.escapeHtml(m.skillLevel)}</span>
                  </div>
                </div>
                <div class="match-card-body">
                  <div class="match-card-top">
                    <div>
                      <h3>${dom.escapeHtml(m.turf?.name || m.turfId)}</h3>
                      <p class="match-card-loc">${icons.ui('mapPin', 13)} ${dom.escapeHtml(m.turf?.neighborhood || '')}${m.turf?.city ? ', ' + dom.escapeHtml(m.turf.city) : ''}</p>
                    </div>
                    <div class="match-price-pill">
                      <strong>${format.formatINR(m.pricePerSpot)}</strong>
                      <span>per spot</span>
                    </div>
                  </div>

                  <div class="match-meta-row">
                    <span>${icons.ui('calendar', 13)} ${dom.escapeHtml(format.formatDateShort(m.date))}</span>
                    <span>${icons.ui('clock', 13)} ${dom.escapeHtml(formatHoursSpan(m.hours))}</span>
                    <span>${icons.ui('user', 13)} Capt. ${dom.escapeHtml(m.captainName)}</span>
                  </div>

                  <p class="match-notes">${dom.escapeHtml(m.notes || 'Pickup match open to players.')}</p>

                  <div class="match-progress-wrap">
                    <div class="match-progress-head">
                      <span>${m.spotsFilled} / ${m.totalSpots} spots filled</span>
                      <strong class="${spotsLeft <= 2 ? 'text-amber' : 'text-emerald'}">
                        ${spotsLeft > 0 ? `${spotsLeft} spot${spotsLeft > 1 ? 's' : ''} left` : 'Full'}
                      </strong>
                    </div>
                    <div class="match-progress-track">
                      <div class="match-progress-fill" style="width:${pct}%"></div>
                    </div>
                  </div>

                  <div class="match-card-footer">
                    <a href="#/turf/${encodeURIComponent(m.turfId)}" class="btn btn-secondary btn-sm">Inspect Arena</a>
                    ${actionBtnHtml}
                  </div>
                </div>
              </article>
            `;
          })
          .join('')
      : `
        <div class="empty-state" style="grid-column:1 / -1;">
          <strong>No open matches match these filters yet.</strong>
          <p style="margin-top:0.35rem;">Book any arena slot and toggle <em>Open to Matchmaking Lobby</em> at checkout or in My Bookings!</p>
          <a href="#/explore" class="btn btn-primary btn-sm" style="margin-top:0.75rem;">Explore Arenas</a>
        </div>
      `;

    container.innerHTML = `
      <section class="view-section">
        <div class="matches-hero-banner">
          <div>
            <span class="hero-eyebrow">${icons.ui('flame', 14)} Live Pickup & Split-Pay Lobby</span>
            <h1 class="section-heading" style="margin-top:0.45rem;">Open Matchmaking Lobby</h1>
            <p class="section-subheading">
              Need 2 players to complete your squad, or looking for a floodlit match tonight? Claim single spots, pay only your share, and get an instant QR gate pass.
            </p>
          </div>
          <div class="matches-hero-actions">
            <a href="#/explore" class="btn btn-primary">Book Arena & Host</a>
            <a href="#/bookings" class="btn btn-secondary">My Passes</a>
          </div>
        </div>

        <div class="matches-filter-bar">
          <div class="filter-field">
            <label class="field-label" for="match-sport-filter">Sport</label>
            <select class="select" id="match-sport-filter">
              ${sports.map((s) => `<option value="${dom.escapeHtml(s)}" ${filterState.sport === s ? 'selected' : ''}>${dom.escapeHtml(s === 'All' ? 'All Sports' : s)}</option>`).join('')}
            </select>
          </div>
          <div class="filter-field">
            <label class="field-label" for="match-city-filter">City</label>
            <select class="select" id="match-city-filter">
              ${cities.map((c) => `<option value="${dom.escapeHtml(c)}" ${filterState.city === c ? 'selected' : ''}>${dom.escapeHtml(c === 'All' ? 'All Cities' : c)}</option>`).join('')}
            </select>
          </div>
          <div class="filter-field">
            <label class="field-label" for="match-skill-filter">Skill Tier</label>
            <select class="select" id="match-skill-filter">
              ${skills.map((sk) => `<option value="${dom.escapeHtml(sk)}" ${filterState.skill === sk ? 'selected' : ''}>${dom.escapeHtml(sk === 'All' ? 'All Skill Tiers' : sk)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="matches-grid">
          ${cardsHtml}
        </div>
      </section>
    `;

    container.querySelector('#match-sport-filter')?.addEventListener('change', (e) => {
      filterState.sport = e.target.value;
      renderMatchesView(container);
    });
    container.querySelector('#match-city-filter')?.addEventListener('change', (e) => {
      filterState.city = e.target.value;
      renderMatchesView(container);
    });
    container.querySelector('#match-skill-filter')?.addEventListener('change', (e) => {
      filterState.skill = e.target.value;
      renderMatchesView(container);
    });

    container.querySelectorAll('[data-join-match]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const matchId = btn.getAttribute('data-join-match');
        const match = filtered.find((m) => m.id === matchId);
        if (!match) return;

        if (!store.getState().currentUser) {
          root.TurfGrid.components.authModal.openAuthModal({
            title: 'Sign In to Claim Your Match Spot',
            onSuccess: () => {
              renderMatchesView(container);
            },
          });
          return;
        }

        openJoinMatchModal({
          match,
          onJoined: () => renderMatchesView(container),
        });
      });
    });

    container.querySelectorAll('[data-share-match]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const matchId = btn.getAttribute('data-share-match');
        const match = filtered.find((m) => m.id === matchId);
        if (!match) return;
        const bookingObj = {
          id: match.bookingId,
          turfId: match.turfId,
          turfName: match.turf?.name || match.turfId,
          sport: match.sport,
          date: match.date,
          hours: match.hours,
          grandTotal: match.pricePerSpot * match.totalSpots,
          playerCount: match.totalSpots,
          status: 'confirmed',
          checkInPin: 'CAPTAIN',
        };
        root.TurfGrid.components.splitInviteModal.openSplitInviteModal({
          booking: bookingObj,
          turf: match.turf,
          existingMatch: match,
        });
      });
    });

    container.querySelectorAll('[data-view-match-pass]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const matchId = btn.getAttribute('data-view-match-pass');
        const match = filtered.find((m) => m.id === matchId);
        if (!match) return;
        const qrPayload = `TURFGRID|${match.bookingId}|${match.myCheckInPin || '0000'}`;
        dom.openModal({
          title: 'Joined Match Gate Pass',
          subtitle: 'Present this QR pass or PIN at the gate.',
          compact: true,
          contentHtml: `
            <div style="text-align:center;">
              <h3 style="margin-bottom:0.35rem;">${dom.escapeHtml(match.turf?.name || match.turfId)}</h3>
              <p style="font-size:0.84rem; color:var(--text-secondary); margin-bottom:0.85rem;">
                ${dom.escapeHtml(format.formatDateShort(match.date))} · ${dom.escapeHtml(formatHoursSpan(match.hours))}
              </p>
              <div style="display:inline-flex; padding:0.65rem; background:#fff; border-radius:12px; margin-bottom:0.75rem;">
                ${dom.renderTicketQrSvg(qrPayload)}
              </div>
              <div class="summary-breakdown" style="text-align:left;">
                <div class="summary-row"><span>Booking Ref</span><span class="mono-code">${dom.escapeHtml(match.bookingId)}</span></div>
                <div class="summary-row"><span>Your Personal Gate PIN</span><strong class="mono-code">${dom.escapeHtml(match.myCheckInPin || '0000')}</strong></div>
                <div class="summary-row"><span>Captain</span><span>${dom.escapeHtml(match.captainName)}</span></div>
              </div>
            </div>
          `,
        });
      });
    });
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.views = root.TurfGrid.views || {};
  root.TurfGrid.views.matches = { renderMatchesView };
  root.TurfGrid.views.matchesView = root.TurfGrid.views.matches;
})(window);
