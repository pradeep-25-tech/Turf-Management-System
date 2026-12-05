/**
 * Turf Owner Business Console:
 * Strict single-business workspace — Overview & Gate Arrivals, Live Slot Desk,
 * Arena Portfolio, Gate Settlement Ledger, and Facility Categories/Catalog.
 */
(function (root) {
  'use strict';

  const { format, dom, api, store, components, icons } = root.TurfGrid;

  const OWNER_TABS = [
    {
      id: 'overview',
      label: 'Overview',
      title: 'Business Overview & Gate Pulse',
      sub: 'Revenue trajectory across your arenas, arrival check-ins, and category mix.',
      icon: 'chart',
    },
    {
      id: 'slots',
      label: 'Live Slot Desk',
      title: 'Live Slot Blocker & Walk-In Desk',
      sub: 'Manage hourly availability, instant walk-ins, and maintenance holds on your turfs.',
      icon: 'clock',
    },
    {
      id: 'arenas',
      label: 'My Arenas',
      title: 'My Arenas & Dynamic Pricing',
      sub: 'Add or update your own turf listings, toggle maintenance status, and tune pricing.',
      icon: 'compass',
    },
    {
      id: 'ledger',
      label: 'Bookings & Gate',
      title: 'Bookings & Gate Settlement Ledger',
      sub: 'Verify customer PINs, collect gate balances, assign tags, and export CSV.',
      icon: 'ticket',
    },
    {
      id: 'categories',
      label: 'Categories & Gear',
      title: 'Facility Categories & Concierge Gear',
      sub: 'Configure facility groups, booking tags, and live checkout add-ons.',
      icon: 'award',
    },
  ];

  const RAIL_STORAGE_KEY = 'turfgrid_owner_rail_collapsed';

  function readRailCollapsed() {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(RAIL_STORAGE_KEY) === '1';
    } catch (_err) {
      return false;
    }
  }

  function writeRailCollapsed(val) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(RAIL_STORAGE_KEY, val ? '1' : '0');
      }
    } catch (_err) {
      // ignore storage failure
    }
  }

  function formatCompactDate(iso) {
    if (!iso) return '';
    return format.formatDateShort(iso);
  }

  async function renderOwnerView(rootEl) {
    const currentUser = store.getState().currentUser;
    if (!currentUser || currentUser.role !== 'owner') {
      rootEl.innerHTML = `
        <div class="container page-section">
          <div class="surface-card empty-state" style="max-width:560px; margin-inline:auto; padding:2.5rem 1.75rem;">
            <span class="badge badge-amber" style="margin-bottom:0.85rem;">${icons.ui('lock', 13)} 403 · Turf Owner Authorization Required</span>
            <h1 style="font-size:1.6rem; color:var(--text-primary); margin-bottom:0.5rem;">Restricted Turf Owner Console</h1>
            <p style="font-size:0.92rem; color:var(--text-secondary);">
              You are currently signed in as <strong>${dom.escapeHtml(currentUser ? currentUser.name : 'Guest')}</strong> (${dom.escapeHtml(currentUser ? currentUser.role : 'unauthenticated')}). Sign in with a Turf Owner account to manage your arenas, slots, gate check-ins, and revenue ledger.
            </p>
            <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:0.65rem; margin-top:1.35rem;">
              <a href="#/" class="btn btn-secondary">Back to Explore</a>
              <button type="button" class="btn btn-primary" id="switch-owner-btn">Sign In as Turf Owner</button>
            </div>
          </div>
        </div>
      `;
      rootEl.querySelector('#switch-owner-btn').addEventListener('click', async () => {
        await root.TurfGrid.auth.signOut();
        store.setCurrentUser(null);
        components.authModal.openAuthModal({
          title: 'Turf Owner Sign In',
          subtitle: 'Sign in with a Turf Owner business account.',
          onSuccess: () => renderOwnerView(rootEl),
          onDismiss: () => {
            window.location.hash = '#/';
          },
        });
      });
      return;
    }

    const ownerModals = root.TurfGrid.views.ownerModals;
    let activeCategory = 'All';
    let activeTab = 'overview';
    let railCollapsed = readRailCollapsed();
    let blockerTurfId = '';
    let blockerDate = format.getTodayIso();
    let arenaStatusFilter = 'all';
    let arenaCityFilter = 'All';
    let ledgerStatusFilter = 'all';
    let ledgerTierFilter = 'all';
    let ledgerPaymentFilter = 'all';
    let ledgerTagFilter = 'all';
    let ledgerQuery = '';

    const paintAdmin = async ({ preserveScroll = false } = {}) => {
      const prevY = preserveScroll && typeof window !== 'undefined' ? window.scrollY : 0;

      const data = await api.OwnerService.getDashboardData(undefined, currentUser, {
        category: activeCategory,
      });

      const verification = data.ownerVerification || {
        status: currentUser.verificationStatus || 'verified',
        note: currentUser.verificationNote || '',
        businessName: currentUser.businessName || currentUser.name,
      };
      const isVerified = verification.status === 'verified';

      const scopedTurfs = data.turfs;
      if (!blockerTurfId || !scopedTurfs.some((t) => t.id === blockerTurfId)) {
        blockerTurfId = scopedTurfs[0] ? scopedTurfs[0].id : '';
      }
      const activeTurf = scopedTurfs.find((t) => t.id === blockerTurfId) || null;
      const blockerMatrix =
        activeTab === 'slots' && activeTurf
          ? await api.BookingService.getDayMatrix(activeTurf.id, blockerDate)
          : [];

      const totalAllTurfs = data.allTurfs.length;
      const utilizationById = new Map((data.turfUtilization || []).map((u) => [u.id, u]));
      const activeTabMeta = OWNER_TABS.find((t) => t.id === activeTab) || OWNER_TABS[0];
      const confirmedCount = data.bookings.filter((b) => b.status === 'confirmed').length;
      const modeLabel = root.TurfGrid.config ? root.TurfGrid.config.getModeLabel() : 'Local Mode';

      const tabBadges = {
        overview: data.kpis.pendingCheckInsTodayCount > 0 ? `${data.kpis.pendingCheckInsTodayCount} due` : '',
        slots: data.blockedSlots.length ? `${data.blockedSlots.length} blk` : '',
        arenas: String(scopedTurfs.length),
        ledger: String(confirmedCount),
        categories: String((data.categories.sportCategories || []).length),
      };

      const renderOverviewTab = () => {
        const arrivals = data.arrivalsQueue || [];
        return `
          <div class="admin-kpi-grid">
            <article class="surface-card admin-kpi-card">
              <div class="admin-kpi-top">
                <span class="kpi-label">${activeCategory === 'All' ? "Today's Gross Revenue" : `${dom.escapeHtml(activeCategory)} Today`}</span>
                <span class="admin-kpi-icon">${icons.ui('chart', 15)}</span>
              </div>
              <span class="kpi-value mono">${format.formatINR(data.kpis.todayRevenue)}</span>
              <div class="admin-kpi-split">
                <span>Online: <strong>${format.formatINR(data.kpis.collectedOnlineToday)}</strong></span>
                ${
                  data.kpis.balanceDueAtGateToday > 0
                    ? `<span class="badge badge-amber">Gate Due: ${format.formatINR(data.kpis.balanceDueAtGateToday)}</span>`
                    : `<span class="badge badge-emerald">All Settled</span>`
                }
              </div>
            </article>

            <article class="surface-card admin-kpi-card">
              <div class="admin-kpi-top">
                <span class="kpi-label">Gate Arrivals Today</span>
                <span class="admin-kpi-icon is-amber">${icons.ui('qrScan', 15)}</span>
              </div>
              <span class="kpi-value mono">${data.kpis.pendingCheckInsTodayCount} pending</span>
              <div class="admin-kpi-split">
                <span>${data.kpis.checkedInTodayCount} checked in</span>
                <span>·</span>
                <span>${data.kpis.upcomingCount} total upcoming</span>
              </div>
            </article>

            <article class="surface-card admin-kpi-card">
              <div class="admin-kpi-top">
                <span class="kpi-label">Today's Occupancy</span>
                <span class="admin-kpi-icon is-info">${icons.ui('clock', 15)}</span>
              </div>
              <span class="kpi-value mono">${data.kpis.occupancyPct}%</span>
              <div class="admin-kpi-split">
                <span>${scopedTurfs.length} arenas in scope</span>
                ${data.kpis.activeHoldsCount > 0 ? `<span class="badge badge-lime">${data.kpis.activeHoldsCount} checkout hold(s)</span>` : ''}
              </div>
            </article>

            <article class="surface-card admin-kpi-card">
              <div class="admin-kpi-top">
                <span class="kpi-label">Portfolio Leader</span>
                <span class="admin-kpi-icon is-gold">${icons.ui('crown', 15)}</span>
              </div>
              <span class="kpi-value" style="font-size:1.12rem; line-height:1.25;">${dom.escapeHtml(data.kpis.topTurfName)}</span>
              <div class="admin-kpi-split">
                <span>Gross: <strong>${format.formatINR(data.kpis.totalRevenue)}</strong></span>
                <span>·</span>
                <span>${data.kpis.vipBookingsCount} Black VIP</span>
              </div>
            </article>
          </div>

          <div class="admin-overview-split">
            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <div>
                  <h2>7-Day Revenue Trajectory</h2>
                  <p style="font-size:0.78rem; color:var(--text-secondary);">Scoped gross revenue trend with Today highlighted in Champagne Gold.</p>
                </div>
                <span class="badge badge-emerald mono">${format.formatINR(data.kpis.totalRevenue)} gross</span>
              </div>
              ${components.charts.renderRevenueBarChart(data.dailySeries)}
            </section>

            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <div>
                  <h2>Live Arrivals &amp; Gate Check-In</h2>
                  <p style="font-size:0.78rem; color:var(--text-secondary);">Next confirmed squads awaiting entry verification.</p>
                </div>
                <button type="button" class="btn btn-secondary btn-xs" id="overview-open-qr-btn">
                  ${icons.ui('qrScan', 13)} Scan QR
                </button>
              </div>
              <div class="admin-arrivals-list">
                ${
                  arrivals.length
                    ? arrivals
                        .map((b) => {
                          const due = Number(b.balanceAtVenue) || 0;
                          return `
                            <div class="arrival-row">
                              <div class="arrival-main">
                                <div class="arrival-title-line">
                                  <strong>${dom.escapeHtml(b.playerName)}</strong>
                                  <span class="badge badge-neutral mono">PIN ${dom.escapeHtml(b.checkInPin)}</span>
                                  ${
                                    due > 0
                                      ? `<span class="badge badge-amber">Collect ${format.formatINR(due)}</span>`
                                      : `<span class="badge badge-emerald">Paid</span>`
                                  }
                                </div>
                                <div class="arrival-meta-line">
                                  ${dom.escapeHtml(b.turfName)} · ${dom.escapeHtml(formatCompactDate(b.date))} · ${dom.escapeHtml(format.formatHoursSummary(b.hours))}
                                </div>
                              </div>
                              <div class="arrival-actions">
                                <button
                                  type="button"
                                  class="btn btn-primary btn-xs"
                                  data-queue-checkin="${dom.escapeHtml(b.id)}"
                                >
                                  Check-In
                                </button>
                              </div>
                            </div>
                          `;
                        })
                        .join('')
                    : `<div class="empty-state" style="padding:1.65rem 1rem;">All confirmed arrivals in this scope are checked in.</div>`
                }
              </div>
            </section>
          </div>

          <div class="admin-three-col">
            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <h2>${activeCategory === 'All' ? 'Category Revenue Mix' : `${dom.escapeHtml(activeCategory)} Sub-Sport Mix`}</h2>
              </div>
              ${components.charts.renderSportMixDonut(data.sportMixSeries)}
            </section>

            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <h2>Channels &amp; City Hubs</h2>
              </div>
              <div>
                <div style="font-size:0.74rem; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:0.45rem;">Booking Tiers</div>
                ${components.charts.renderBreakdownBars(data.bookingTypeMix, 'No bookings in this category.')}
              </div>
              <div style="padding-top:0.65rem; border-top:1px solid var(--border-subtle);">
                <div style="font-size:0.74rem; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:0.45rem;">City Distribution</div>
                ${components.charts.renderBreakdownBars(data.cityMix, 'No city activity in this category.')}
              </div>
            </section>

            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <h2>Top Performing Arenas</h2>
              </div>
              ${components.charts.renderTurfOccupancyBars(data.turfUtilization)}
            </section>
          </div>

          <div class="admin-overview-split" style="margin-top:1.15rem;">
            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <div>
                  <h2>Net Payout &amp; Commission Ledger</h2>
                  <p style="font-size:0.78rem; color:var(--text-secondary);">Scoped gross revenue after ${Number(data.payoutSummary?.commissionPct || 10)}% platform service fee.</p>
                </div>
                <span class="badge badge-gold mono">${Number(data.payoutSummary?.commissionPct || 10)}% Fee</span>
              </div>
              <div style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:0.75rem;">
                <div class="surface-elevated" style="padding:0.8rem;">
                  <div class="spec-box-label">Gross Revenue</div>
                  <div class="mono" style="font-size:1.05rem; font-weight:700; margin-top:0.2rem;">${format.formatINR(data.payoutSummary?.grossRevenue || 0)}</div>
                </div>
                <div class="surface-elevated" style="padding:0.8rem;">
                  <div class="spec-box-label">Platform Commission</div>
                  <div class="mono" style="font-size:1.05rem; font-weight:700; color:var(--accent-gold); margin-top:0.2rem;">-${format.formatINR(data.payoutSummary?.platformCommission || 0)}</div>
                </div>
                <div class="surface-elevated" style="padding:0.8rem;">
                  <div class="spec-box-label">Net Owner Payout</div>
                  <div class="mono" style="font-size:1.05rem; font-weight:700; color:var(--accent-primary); margin-top:0.2rem;">${format.formatINR(data.payoutSummary?.netPayout || 0)}</div>
                </div>
              </div>
            </section>

            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <div>
                  <h2>Recent Arena Reviews &amp; Replies</h2>
                  <p style="font-size:0.78rem; color:var(--text-secondary);">Respond directly to verified player feedback.</p>
                </div>
                <span class="badge badge-neutral">${(data.reviews || []).length} reviews</span>
              </div>
              <div style="display:flex; flex-direction:column; gap:0.6rem; max-height:240px; overflow:auto;">
                ${(data.reviews || []).length ? (data.reviews || []).slice(0, 8).map((rev) => `
                  <div class="surface-elevated" style="padding:0.75rem; display:flex; justify-content:space-between; align-items:flex-start; gap:0.65rem;">
                    <div style="flex:1; min-width:180px;">
                      <div style="display:flex; align-items:center; gap:0.45rem;">
                        <strong style="font-size:0.84rem;">${dom.escapeHtml(rev.author)}</strong>
                        <span class="badge badge-gold">${icons.ui('star', 11, true)} ${rev.rating}.0</span>
                      </div>
                      <p style="font-size:0.8rem; color:var(--text-secondary); margin-top:0.2rem;">${dom.escapeHtml(rev.comment)}</p>
                      ${rev.ownerReply ? `<p style="font-size:0.78rem; color:var(--accent-primary); margin-top:0.25rem;">Replied: ${dom.escapeHtml(rev.ownerReply)}</p>` : ''}
                    </div>
                    <button type="button" class="btn btn-secondary btn-xs" data-reply-review="${dom.escapeHtml(rev.id)}">${rev.ownerReply ? 'Edit Reply' : 'Reply'}</button>
                  </div>
                `).join('') : '<div class="empty-state" style="padding:1rem;">No player reviews in this portfolio scope yet.</div>'}
              </div>
            </section>
          </div>
        `;
      };

      const renderSlotDeskTab = () => {
        const groupedForSelect = {};
        scopedTurfs.forEach((t) => {
          const cat = t.category || 'Other';
          groupedForSelect[cat] = groupedForSelect[cat] || [];
          groupedForSelect[cat].push(t);
        });

        const turfById = new Map(data.allTurfs.map((t) => [t.id, t]));
        const blockCounts = {
          available: blockerMatrix.filter((s) => s.status === 'available').length,
          booked: blockerMatrix.filter((s) => s.status === 'booked').length,
          held: blockerMatrix.filter((s) => s.status === 'held').length,
          blocked: blockerMatrix.filter((s) => s.status === 'blocked').length,
        };

        return `
          <section class="surface-card admin-panel">
            <div class="admin-panel-head">
              <div>
                <h2>Interactive Hour Matrix (${activeTurf ? dom.escapeHtml(activeTurf.name) : 'Select Arena'})</h2>
                <p style="font-size:0.82rem; color:var(--text-secondary);">Tap open slots to log a Walk-In or apply a maintenance block; tap blocked slots to reopen.</p>
              </div>
              <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                <select class="select" id="admin-blocker-turf-select" style="max-width:300px;" aria-label="Select turf to manage slots">
                  ${Object.entries(groupedForSelect).map(([catName, list]) => `
                    <optgroup label="${dom.escapeHtml(catName)} (${list.length})">
                      ${list.map((t) => `<option value="${dom.escapeHtml(t.id)}" ${t.id === blockerTurfId ? 'selected' : ''}>${dom.escapeHtml(t.name)} · ${dom.escapeHtml(t.sport)}</option>`).join('')}
                    </optgroup>
                  `).join('')}
                </select>
                <button type="button" class="btn btn-secondary btn-sm" id="owner-bulk-block-btn">${icons.ui('calendar', 14)} Bulk Block / Unblock</button>
              </div>
            </div>

            <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
              <span class="badge badge-emerald">Open: ${blockCounts.available}</span>
              <span class="badge badge-neutral">Booked: ${blockCounts.booked}</span>
              ${blockCounts.held > 0 ? `<span class="badge badge-lime">5m Holds: ${blockCounts.held}</span>` : ''}
              <span class="badge badge-amber">Maintenance Blocked: ${blockCounts.blocked}</span>
            </div>

            ${activeTurf ? '<div id="admin-slot-grid-wrap"></div>' : '<div class="empty-state">No arenas in this category.</div>'}
          </section>

          <section class="surface-card admin-panel" style="margin-top:1.15rem;">
            <div class="admin-panel-head">
              <h2>Active Maintenance Blocks (${data.blockedSlots.length})</h2>
            </div>
            <table class="admin-ledger-table">
              <thead>
                <tr>
                  <th>Arena &amp; Category</th>
                  <th>Date &amp; Slot</th>
                  <th>Reason</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${data.blockedSlots.length ? data.blockedSlots.map((blk) => {
                  const t = turfById.get(blk.turfId);
                  return `
                    <tr>
                      <td>
                        <strong>${dom.escapeHtml(t ? t.name : blk.turfId)}</strong>
                        <div><span class="badge badge-neutral">${dom.escapeHtml(t ? t.category : 'General')}</span></div>
                      </td>
                      <td class="mono">${dom.escapeHtml(blk.date)} · ${dom.escapeHtml(format.formatHourLabel(blk.hour))}</td>
                      <td>${dom.escapeHtml(blk.reason)}</td>
                      <td>
                        <button type="button" class="btn btn-secondary btn-sm" data-unblock-json="${dom.escapeHtml(JSON.stringify({ turfId: blk.turfId, date: blk.date, hour: blk.hour }))}">
                          Reopen Slot
                        </button>
                      </td>
                    </tr>
                  `;
                }).join('') : '<tr><td colspan="4" style="text-align:center; color:var(--text-secondary);">No maintenance blocks active in this category.</td></tr>'}
              </tbody>
            </table>
          </section>
        `;
      };

      const renderArenasTab = () => {
        const cities = [...new Set(scopedTurfs.map((t) => t.city))].sort();
        const visibleTurfs = scopedTurfs.filter((t) => {
          if (arenaStatusFilter !== 'all' && t.status !== arenaStatusFilter) return false;
          if (arenaCityFilter !== 'All' && t.city !== arenaCityFilter) return false;
          return true;
        });

        const catColorMap = new Map((data.categories.sportCategories || []).map((c) => [c.name, c.color]));
        const grouped = {};
        visibleTurfs.forEach((t) => {
          const cat = t.category || 'Uncategorized';
          grouped[cat] = grouped[cat] || [];
          grouped[cat].push(t);
        });

        return `
          <section class="surface-card admin-panel">
            <div class="admin-panel-head">
              <div>
                <h2>Visual Arenas Portfolio (${visibleTurfs.length})</h2>
                <p style="font-size:0.82rem; color:var(--text-secondary);">Grouped by Sport Category with instant status toggle, utilization tracking, and rate editing.</p>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
                ${['all', 'active', 'maintenance'].map((st) => `
                  <button type="button" class="chip-btn ${arenaStatusFilter === st ? 'is-active' : ''}" data-arena-status="${st}">
                    ${st === 'all' ? 'All Statuses' : st === 'active' ? 'Active' : 'Maintenance'}
                  </button>
                `).join('')}
                <select class="select" id="admin-arena-city" style="width:155px;" aria-label="Filter arenas by city">
                  <option value="All">All Cities</option>
                  ${cities.map((c) => `<option value="${dom.escapeHtml(c)}" ${arenaCityFilter === c ? 'selected' : ''}>${dom.escapeHtml(c)}</option>`).join('')}
                </select>
              </div>
            </div>

            ${Object.keys(grouped).length ? Object.entries(grouped).map(([catName, items]) => `
              <div class="admin-group-header">
                <div style="display:flex; align-items:center; gap:0.5rem;">
                  <span class="cat-color-dot" style="background:${dom.escapeHtml(catColorMap.get(catName) || '#10b981')};"></span>
                  <strong style="font-size:0.95rem;">${dom.escapeHtml(catName)}</strong>
                </div>
                <span class="badge badge-emerald">${items.length} ${items.length === 1 ? 'Arena' : 'Arenas'}</span>
              </div>
              <div class="admin-arena-grid">
                ${items.map((t) => {
                  const util = utilizationById.get(t.id) || { hours: 0, todayOccupancyPct: 0, revenue: 0 };
                  const isActive = t.status === 'active';
                  return `
                    <article class="admin-arena-card">
                      <div class="admin-arena-media">
                        <img src="${dom.escapeHtml(t.image || 'assets/images/turf-titan-dome.jpg')}" alt="${dom.escapeHtml(t.name)}" loading="lazy" />
                        <div class="admin-arena-badges-top">
                          <span class="badge badge-emerald">${icons.getSportIcon(t.sport, 12)} ${dom.escapeHtml(t.sport)}</span>
                          <span class="badge ${isActive ? 'badge-emerald' : 'badge-amber'}">
                            ${isActive ? 'Active' : 'Maintenance'}
                          </span>
                        </div>
                        <div class="admin-arena-title-overlay">
                          <h3>${dom.escapeHtml(t.name)}</h3>
                          <p>${dom.escapeHtml(t.neighborhood)}, ${dom.escapeHtml(t.city)} · ★ ${Number(t.rating || 5).toFixed(1)}</p>
                        </div>
                      </div>
                      <div class="admin-arena-body">
                        <div class="admin-rate-pair">
                          <div class="admin-rate-pill">
                            <div class="admin-rate-label">Daylight Rate</div>
                            <div class="admin-rate-val">${format.formatINR(t.baseRate)}/hr</div>
                          </div>
                          <div class="admin-rate-pill">
                            <div class="admin-rate-label">Prime Night</div>
                            <div class="admin-rate-val" style="color:var(--accent-gold);">${format.formatINR(t.primeRate)}/hr</div>
                          </div>
                        </div>

                        <div>
                          <div style="display:flex; justify-content:space-between; font-size:0.76rem; margin-bottom:0.28rem;">
                            <span style="color:var(--text-secondary);">Today Load: <strong>${util.todayOccupancyPct}%</strong> (${util.hours} total hrs)</span>
                            <strong class="mono">${format.formatINR(util.revenue)}</strong>
                          </div>
                          <div style="height:6px; border-radius:999px; background:var(--bg-elevated); overflow:hidden;">
                            <div style="width:${Math.max(4, util.todayOccupancyPct)}%; height:100%; border-radius:999px; background:linear-gradient(90deg, var(--accent-primary), var(--accent-gold));"></div>
                          </div>
                        </div>

                        <div class="admin-arena-footer">
                          <button
                            type="button"
                            class="btn ${isActive ? 'btn-secondary' : 'btn-primary'} btn-xs"
                            data-toggle-turf-status="${dom.escapeHtml(t.id)}"
                          >
                            ${icons.ui('wrench', 12)} ${isActive ? 'Set Maintenance' : 'Activate'}
                          </button>
                          <div style="display:flex; gap:0.38rem;">
                            <button type="button" class="btn btn-secondary btn-xs" data-edit-turf="${dom.escapeHtml(t.id)}">Edit</button>
                            <button type="button" class="btn btn-ghost btn-xs" data-jump-slots="${dom.escapeHtml(t.id)}">Slots ${icons.ui('arrowRight', 12)}</button>
                          </div>
                        </div>
                      </div>
                    </article>
                  `;
                }).join('')}
              </div>
            `).join('') : '<div class="empty-state">No arenas match your filters.</div>'}
          </section>
        `;
      };

      const renderLedgerTab = () => {
        const bookingTags = data.categories.bookingTags || [];
        return `
          <section class="surface-card admin-panel">
            <div class="admin-panel-head">
              <div>
                <h2>Bookings &amp; Gate Settlement Ledger</h2>
                <p style="font-size:0.82rem; color:var(--text-secondary);">Zero-scroll desktop view with Gate Due totals, PIN verification, and operational tags.</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="admin-export-filtered-csv">
                ${icons.ui('download', 14)} Export Scoped CSV
              </button>
            </div>

            <div class="admin-ledger-filters">
              <input type="search" class="input" id="admin-ledger-search" placeholder="Search ID, player, arena, phone..." value="${dom.escapeHtml(ledgerQuery)}" />
              <select class="select" id="admin-ledger-status" aria-label="Status category">
                <option value="all" ${ledgerStatusFilter === 'all' ? 'selected' : ''}>Status: All</option>
                <option value="confirmed" ${ledgerStatusFilter === 'confirmed' ? 'selected' : ''}>Confirmed</option>
                <option value="completed" ${ledgerStatusFilter === 'completed' ? 'selected' : ''}>Completed</option>
                <option value="cancelled" ${ledgerStatusFilter === 'cancelled' ? 'selected' : ''}>Cancelled</option>
              </select>
              <select class="select" id="admin-ledger-tier" aria-label="Tier category">
                <option value="all" ${ledgerTierFilter === 'all' ? 'selected' : ''}>Tier: All</option>
                <option value="vip" ${ledgerTierFilter === 'vip' ? 'selected' : ''}>Black VIP</option>
                <option value="series" ${ledgerTierFilter === 'series' ? 'selected' : ''}>Weekly Series</option>
                <option value="walkin" ${ledgerTierFilter === 'walkin' ? 'selected' : ''}>Walk-In Desk</option>
                <option value="standard" ${ledgerTierFilter === 'standard' ? 'selected' : ''}>Standard Online</option>
              </select>
              <select class="select" id="admin-ledger-payment" aria-label="Payment category">
                <option value="all" ${ledgerPaymentFilter === 'all' ? 'selected' : ''}>Payment: All</option>
                <option value="full" ${ledgerPaymentFilter === 'full' ? 'selected' : ''}>Full Paid</option>
                <option value="advance" ${ledgerPaymentFilter === 'advance' ? 'selected' : ''}>30% Advance Due</option>
              </select>
              <select class="select" id="admin-ledger-tag" aria-label="Operational tag category">
                <option value="all" ${ledgerTagFilter === 'all' ? 'selected' : ''}>Tags: All</option>
                ${bookingTags.map((tg) => `<option value="${dom.escapeHtml(tg.name)}" ${ledgerTagFilter === tg.name ? 'selected' : ''}>${dom.escapeHtml(tg.name)}</option>`).join('')}
              </select>
            </div>

            <div id="admin-ledger-summary" class="admin-ledger-summary"></div>
            <div id="admin-ledger-table-wrap"></div>
          </section>
        `;
      };

      const renderCategoriesTab = () => {
        const sportCats = data.categories.sportCategories || [];
        const addonCats = data.categories.addonCategories || [];
        const bookingTags = data.categories.bookingTags || [];

        return `
          <div class="admin-two-col" style="margin-top:0;">
            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <div>
                  <h2>Sport Categories (${sportCats.length})</h2>
                  <p style="font-size:0.78rem; color:var(--text-secondary);">Group arenas &amp; sports across telemetry and slot filters.</p>
                </div>
                <button type="button" class="btn btn-primary btn-sm" id="add-sport-cat-btn">+ Sport Category</button>
              </div>
              <div style="display:flex; flex-direction:column; gap:0.65rem;">
                ${sportCats.map((cat) => {
                  const summary = data.categorySummaries.find((s) => s.id === cat.id) || { turfCount: 0, revenue: 0 };
                  return `
                    <div class="surface-elevated" style="padding:0.85rem; display:flex; justify-content:space-between; align-items:flex-start; gap:0.75rem; border-radius:var(--radius-md);">
                      <div>
                        <div style="display:flex; align-items:center; gap:0.45rem;">
                          <span class="cat-color-dot" style="background:${dom.escapeHtml(cat.color)};"></span>
                          <strong>${dom.escapeHtml(cat.name)}</strong>
                          <span class="badge badge-neutral">${summary.turfCount} arenas</span>
                        </div>
                        <p style="font-size:0.78rem; color:var(--text-secondary); margin-top:0.25rem;">${dom.escapeHtml(cat.description)}</p>
                        <div style="font-size:0.72rem; color:var(--text-muted); margin-top:0.25rem;">
                          Sports: ${dom.escapeHtml((cat.sports || []).join(', ') || 'Assigned per arena')}
                        </div>
                      </div>
                      <div style="display:flex; gap:0.35rem;">
                        <button type="button" class="btn btn-secondary btn-xs" data-edit-cat-kind="sport" data-edit-cat-id="${dom.escapeHtml(cat.id)}">Edit</button>
                        <button type="button" class="btn btn-danger btn-xs" data-del-cat-kind="sport" data-del-cat-id="${dom.escapeHtml(cat.id)}">Del</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </section>

            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <div>
                  <h2>Booking Operational Tags (${bookingTags.length})</h2>
                  <p style="font-size:0.78rem; color:var(--text-secondary);">Custom classification tags assignable to Ledger bookings.</p>
                </div>
                <button type="button" class="btn btn-primary btn-sm" id="add-tag-cat-btn">+ Booking Tag</button>
              </div>
              <div style="display:flex; flex-direction:column; gap:0.65rem;">
                ${bookingTags.map((tag) => `
                  <div class="surface-elevated" style="padding:0.85rem; display:flex; justify-content:space-between; align-items:center; gap:0.75rem; border-radius:var(--radius-md);">
                    <div>
                      <div style="display:flex; align-items:center; gap:0.45rem;">
                        <span class="cat-color-dot" style="background:${dom.escapeHtml(tag.color)};"></span>
                        <strong>${dom.escapeHtml(tag.name)}</strong>
                      </div>
                      <p style="font-size:0.78rem; color:var(--text-secondary); margin-top:0.2rem;">${dom.escapeHtml(tag.description)}</p>
                    </div>
                    <div style="display:flex; gap:0.35rem;">
                      <button type="button" class="btn btn-secondary btn-xs" data-edit-cat-kind="tag" data-edit-cat-id="${dom.escapeHtml(tag.id)}">Edit</button>
                      <button type="button" class="btn btn-danger btn-xs" data-del-cat-kind="tag" data-del-cat-id="${dom.escapeHtml(tag.id)}">Del</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            </section>
          </div>

          <section class="surface-card admin-panel" style="margin-top:1.15rem;">
            <div class="admin-panel-head">
              <div>
                <h2>Gear &amp; VIP Concierge Catalog (${addonCats.length} Categories · ${data.addons.length} Items)</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">Items saved or recategorized here update Customer Detail Checkout immediately.</p>
              </div>
              <div style="display:flex; gap:0.5rem;">
                <button type="button" class="btn btn-secondary btn-sm" id="add-addon-cat-btn">+ Add-on Category</button>
                <button type="button" class="btn btn-primary btn-sm" id="add-addon-item-btn">+ Gear / Concierge Item</button>
              </div>
            </div>

            ${addonCats.map((cat) => {
              const catItems = data.addons.filter((a) => a.categoryId === cat.id);
              return `
                <div class="admin-group-header">
                  <div style="display:flex; align-items:center; gap:0.5rem;">
                    <span class="cat-color-dot" style="background:${dom.escapeHtml(cat.color)};"></span>
                    <strong>${dom.escapeHtml(cat.name)}</strong>
                    <span class="badge badge-neutral">${catItems.length} items</span>
                  </div>
                  <div style="display:flex; gap:0.35rem;">
                    <button type="button" class="btn btn-secondary btn-xs" data-edit-cat-kind="addon" data-edit-cat-id="${dom.escapeHtml(cat.id)}">Edit Category</button>
                    <button type="button" class="btn btn-danger btn-xs" data-del-cat-kind="addon" data-del-cat-id="${dom.escapeHtml(cat.id)}">Del</button>
                  </div>
                </div>
                <table class="admin-ledger-table">
                  <thead>
                    <tr>
                      <th>Item Name</th>
                      <th>Applicable Sports</th>
                      <th>Fee</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${catItems.length ? catItems.map((item) => `
                      <tr>
                        <td style="font-weight:600;">${dom.escapeHtml(item.name)}</td>
                        <td>${dom.escapeHtml((item.sports || []).join(', '))}</td>
                        <td class="mono">${format.formatINR(item.price)}</td>
                        <td>
                          <button type="button" class="btn btn-secondary btn-xs" data-edit-addon="${dom.escapeHtml(item.id)}">Edit</button>
                        </td>
                      </tr>
                    `).join('') : '<tr><td colspan="4" style="color:var(--text-secondary);">No items in this category yet.</td></tr>'}
                  </tbody>
                </table>
              `;
            }).join('')}
          </section>
        `;
      };

      let tabBodyHtml = '';
      if (activeTab === 'slots') tabBodyHtml = renderSlotDeskTab();
      else if (activeTab === 'arenas') tabBodyHtml = renderArenasTab();
      else if (activeTab === 'ledger') tabBodyHtml = renderLedgerTab();
      else if (activeTab === 'categories') tabBodyHtml = renderCategoriesTab();
      else tabBodyHtml = renderOverviewTab();

      const verificationBannerHtml = !isVerified
        ? `
          <div class="surface-card" style="padding:1rem 1.2rem; margin-bottom:1.15rem; border-color:${verification.status === 'rejected' ? 'rgba(239, 68, 68, 0.45)' : 'rgba(245, 158, 11, 0.45)'}; background:${verification.status === 'rejected' ? 'rgba(239, 68, 68, 0.08)' : 'rgba(245, 158, 11, 0.08)'}; display:flex; align-items:flex-start; justify-content:space-between; gap:1rem; flex-wrap:wrap;">
            <div style="display:flex; flex-direction:column; gap:0.25rem;">
              <div style="display:flex; align-items:center; gap:0.5rem;">
                <span class="badge ${verification.status === 'rejected' ? 'badge-danger' : 'badge-amber'}">
                  ${icons.ui('shield', 12)} ${verification.status === 'rejected' ? 'Business Verification Rejected' : 'Pending Website Admin Verification'}
                </span>
                <strong>${dom.escapeHtml(verification.businessName || currentUser.name)}</strong>
              </div>
              <p style="font-size:0.86rem; color:var(--text-secondary); margin:0;">
                ${
                  verification.status === 'rejected'
                    ? `Verification note: ${dom.escapeHtml(verification.note || 'Please update your business license details and contact Website Admin.')}`
                    : 'Your business application is under review by a Website Admin. Your arenas remain hidden from public discovery and live publishing/gate operations are locked until verified.'
                }
              </p>
            </div>
            <a href="#/profile" class="btn btn-secondary btn-sm">Review Business Profile</a>
          </div>
        `
        : '';

      rootEl.innerHTML = `
        <div class="admin-shell ${railCollapsed ? 'is-collapsed' : ''}">
          <aside class="admin-sidebar" aria-label="Turf Owner Business Navigation">
            <div class="admin-rail-head">
              <div class="admin-brand-copy">
                <span class="admin-brand-title">${dom.escapeHtml(verification.businessName || 'Owner Workspace')}</span>
                <span class="admin-brand-sub">${isVerified ? 'Verified Owner' : dom.escapeHtml(verification.status.toUpperCase())} · ${dom.escapeHtml(modeLabel)}</span>
              </div>
              <button type="button" class="btn btn-ghost btn-xs" id="admin-rail-toggle" title="${railCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}" aria-label="Toggle owner sidebar">
                ${icons.ui('panelLeft', 16)}
              </button>
            </div>

            <span class="admin-rail-section-label">My Business</span>
            <nav class="admin-rail-nav" role="tablist" aria-label="Turf Owner Console Sections">
              ${OWNER_TABS.map((tab) => `
                <button
                  type="button"
                  role="tab"
                  aria-selected="${activeTab === tab.id ? 'true' : 'false'}"
                  class="admin-nav-item ${activeTab === tab.id ? 'is-active' : ''}"
                  data-admin-tab="${tab.id}"
                  title="${dom.escapeHtml(tab.label)}"
                >
                  <span class="admin-nav-item-main">
                    ${icons.ui(tab.icon, 16)}
                    <span class="admin-nav-text">${dom.escapeHtml(tab.label)}</span>
                  </span>
                  ${tabBadges[tab.id] ? `<span class="admin-rail-badge">${dom.escapeHtml(tabBadges[tab.id])}</span>` : ''}
                </button>
              `).join('')}
            </nav>

            <div class="admin-rail-footer">
              <a href="#/" class="admin-rail-link" title="Explore Arenas">
                ${icons.ui('compass', 15)}
                <span class="admin-nav-text">Public Explore</span>
              </a>
            </div>
          </aside>

          <div class="admin-workspace">
            <header class="admin-topbar">
              <div class="admin-topbar-row">
                <div>
                  <h1 class="admin-topbar-title">${dom.escapeHtml(activeTabMeta.title)}</h1>
                  <p class="admin-topbar-sub">${dom.escapeHtml(activeTabMeta.sub)}</p>
                </div>
                <div class="admin-quick-actions">
                  <button type="button" class="btn btn-primary btn-sm" id="admin-scan-qr-btn" ${isVerified ? '' : 'disabled title="Verification required"'}>
                    ${icons.ui('qrScan', 14)} Scan QR Pass
                  </button>
                  <button type="button" class="btn btn-secondary btn-sm" id="admin-add-turf-btn" ${isVerified ? '' : 'disabled title="Verification required"'}>+ Add Arena</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="admin-export-csv-btn">
                    ${icons.ui('download', 14)} Export CSV
                  </button>
                </div>
              </div>

              <div class="admin-scope-strip" role="region" aria-label="Global Sport Category Filter">
                <span class="admin-scope-label">Category Scope:</span>
                <button type="button" class="chip-btn ${activeCategory === 'All' ? 'is-active' : ''}" data-global-cat="All">
                  <span>All Categories</span>
                  <span style="opacity:0.72; font-size:0.74rem;">(${totalAllTurfs})</span>
                </button>
                ${data.categorySummaries.map((cat) => `
                  <button type="button" class="chip-btn ${activeCategory === cat.name ? 'is-active' : ''}" data-global-cat="${dom.escapeHtml(cat.name)}">
                    <span class="cat-color-dot" style="background:${dom.escapeHtml(cat.color)};"></span>
                    <span>${dom.escapeHtml(cat.name)}</span>
                    <span style="opacity:0.72; font-size:0.74rem;">(${cat.turfCount})</span>
                  </button>
                `).join('')}
              </div>
            </header>

            <div class="admin-content">
              ${verificationBannerHtml}
              ${tabBodyHtml}
            </div>
          </div>
        </div>
      `;

      if (preserveScroll && typeof window !== 'undefined') {
        window.scrollTo({ top: prevY, behavior: 'instant' });
      }

      // Sidebar & Top Command Bar Bindings
      rootEl.querySelector('#admin-rail-toggle')?.addEventListener('click', () => {
        railCollapsed = !railCollapsed;
        writeRailCollapsed(railCollapsed);
        rootEl.querySelector('.admin-shell')?.classList.toggle('is-collapsed', railCollapsed);
      });

      rootEl.querySelectorAll('[data-global-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCategory = btn.getAttribute('data-global-cat');
          paintAdmin({ preserveScroll: true });
        });
      });

      rootEl.querySelectorAll('[data-admin-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeTab = btn.getAttribute('data-admin-tab');
          paintAdmin({ preserveScroll: false });
        });
      });

      const launchQrScanner = () => {
        if (!isVerified) {
          dom.showToast('Business verification required before scanning gate passes.', 'error');
          return;
        }
        if (components.qrScannerModal) {
          components.qrScannerModal.openQrScannerModal({
            onVerified: () => paintAdmin({ preserveScroll: true }),
          });
        }
      };

      rootEl.querySelector('#admin-scan-qr-btn')?.addEventListener('click', launchQrScanner);
      rootEl.querySelector('#overview-open-qr-btn')?.addEventListener('click', launchQrScanner);

      rootEl.querySelector('#admin-add-turf-btn').addEventListener('click', () => {
        if (!isVerified) {
          dom.showToast('Business verification required before adding arenas.', 'error');
          return;
        }
        ownerModals.openTurfEditorModal({
          existingTurf: null,
          activeCategory,
          categories: data.categories,
          currentUser,
          onDone: () => paintAdmin({ preserveScroll: true }),
        });
      });

      rootEl.querySelector('#admin-export-csv-btn').addEventListener('click', () => exportBookingsCsv(data.bookings));

      // Overview Live Arrivals Queue Check-In
      if (activeTab === 'overview') {
        rootEl.querySelectorAll('[data-queue-checkin]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (!isVerified) {
              dom.showToast('Business verification required before checking in customers.', 'error');
              return;
            }
            const id = btn.getAttribute('data-queue-checkin');
            const target = (data.arrivalsQueue || []).find((x) => x.id === id);
            if (!target) return;
            ownerModals.openCheckInModal({
              bookingId: target.id,
              expectedPin: target.checkInPin,
              balanceAtVenue: target.balanceAtVenue,
              playerName: target.playerName,
              currentUser,
              onDone: () => paintAdmin({ preserveScroll: true }),
            });
          });
        });

        rootEl.querySelectorAll('[data-reply-review]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (!isVerified) {
              dom.showToast('Business verification required before replying to reviews.', 'error');
              return;
            }
            const revId = btn.getAttribute('data-reply-review');
            const targetRev = (data.reviews || []).find((r) => r.id === revId);
            if (!targetRev) return;
            dom.openModal({
              title: `Reply to ${targetRev.author}`,
              subtitle: `"${targetRev.comment.slice(0, 80)}${targetRev.comment.length > 80 ? '...' : ''}"`,
              contentHtml: `
                <form id="owner-review-reply-form" style="display:flex; flex-direction:column; gap:0.8rem;">
                  <textarea id="owner-reply-text" class="input" rows="3" required placeholder="Thank the player or share court updates...">${dom.escapeHtml(targetRev.ownerReply || '')}</textarea>
                  <div style="display:flex; justify-content:flex-end; gap:0.5rem;">
                    <button type="button" class="btn btn-ghost btn-sm" id="cancel-reply-btn">Cancel</button>
                    <button type="submit" class="btn btn-primary btn-sm">Publish Reply</button>
                  </div>
                </form>
              `,
              onMount: (dialog) => {
                dialog.querySelector('#cancel-reply-btn').addEventListener('click', () => dom.closeModal());
                dialog.querySelector('#owner-review-reply-form').addEventListener('submit', async (e) => {
                  e.preventDefault();
                  try {
                    await api.OwnerService.replyToReview(
                      revId,
                      dialog.querySelector('#owner-reply-text').value.trim(),
                      currentUser
                    );
                    dom.closeModal();
                    dom.showToast('Review reply published.', 'success');
                    paintAdmin({ preserveScroll: true });
                  } catch (err) {
                    dom.showToast(err.message || 'Unable to publish reply.', 'error');
                  }
                });
              },
            });
          });
        });
      }

      // Slot Desk Bindings
      if (activeTab === 'slots') {
        const selectEl = rootEl.querySelector('#admin-blocker-turf-select');
        if (selectEl) {
          selectEl.addEventListener('change', (e) => {
            blockerTurfId = e.target.value;
            paintAdmin({ preserveScroll: true });
          });
        }
        const bulkBtn = rootEl.querySelector('#owner-bulk-block-btn');
        if (bulkBtn) {
          bulkBtn.addEventListener('click', () => {
            if (!isVerified) {
              dom.showToast('Business verification required before modifying live slots.', 'error');
              return;
            }
            if (activeTurf && ownerModals.openBulkBlockModal) {
              ownerModals.openBulkBlockModal({
                turf: activeTurf,
                currentUser,
                onDone: () => paintAdmin({ preserveScroll: true }),
              });
            }
          });
        }
        if (activeTurf) {
          components.slotGrid.renderSlotGrid(rootEl.querySelector('#admin-slot-grid-wrap'), {
            turf: activeTurf,
            matrix: blockerMatrix,
            selectedDate: blockerDate,
            selectedHours: [],
            mode: 'admin',
            onDateChange: (nextDate) => {
              blockerDate = nextDate;
              paintAdmin({ preserveScroll: true });
            },
            onSlotClick: async (slot) => {
              if (!isVerified) {
                dom.showToast('Business verification required before modifying live slots.', 'error');
                return;
              }
              if (slot.status === 'blocked') {
                await api.OwnerService.toggleSlotBlock(activeTurf.id, blockerDate, slot.hour, undefined, currentUser);
                store.bumpRevision();
                dom.showToast(`${slot.label} reopened for customer bookings.`, 'success');
                paintAdmin({ preserveScroll: true });
              } else if (slot.status === 'available') {
                ownerModals.openSlotActionModal({
                  turf: activeTurf,
                  dateStr: blockerDate,
                  slot,
                  currentUser,
                  onDone: () => paintAdmin({ preserveScroll: true }),
                });
              } else if (slot.status === 'booked') {
                const matchedBooking = data.bookings.find((b) => b.id === slot.bookingId);
                if (matchedBooking && matchedBooking.status === 'confirmed') {
                  ownerModals.openCheckInModal({
                    bookingId: matchedBooking.id,
                    expectedPin: matchedBooking.checkInPin,
                    balanceAtVenue: matchedBooking.balanceAtVenue,
                    playerName: matchedBooking.playerName,
                    currentUser,
                    onDone: () => paintAdmin({ preserveScroll: true }),
                  });
                } else {
                  dom.showToast(`Slot ${slot.label} belongs to booking ${slot.bookingId}.`, 'info');
                }
              }
            },
          });
        }
        rootEl.querySelectorAll('[data-unblock-json]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            if (!isVerified) {
              dom.showToast('Business verification required before modifying live slots.', 'error');
              return;
            }
            const payload = JSON.parse(btn.getAttribute('data-unblock-json'));
            await api.OwnerService.toggleSlotBlock(payload.turfId, payload.date, payload.hour, undefined, currentUser);
            store.bumpRevision();
            dom.showToast('Maintenance block removed.', 'success');
            paintAdmin({ preserveScroll: true });
          });
        });
      }

      // Arenas Portfolio Tab Bindings
      if (activeTab === 'arenas') {
        rootEl.querySelectorAll('[data-arena-status]').forEach((btn) => {
          btn.addEventListener('click', () => {
            arenaStatusFilter = btn.getAttribute('data-arena-status');
            paintAdmin({ preserveScroll: true });
          });
        });
        rootEl.querySelector('#admin-arena-city')?.addEventListener('change', (e) => {
          arenaCityFilter = e.target.value;
          paintAdmin({ preserveScroll: true });
        });
        rootEl.querySelectorAll('[data-edit-turf]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (!isVerified) {
              dom.showToast('Business verification required before editing arenas.', 'error');
              return;
            }
            const t = data.allTurfs.find((x) => x.id === btn.getAttribute('data-edit-turf'));
            if (t) {
              ownerModals.openTurfEditorModal({
                existingTurf: t,
                activeCategory,
                categories: data.categories,
                currentUser,
                onDone: () => paintAdmin({ preserveScroll: true }),
              });
            }
          });
        });
        rootEl.querySelectorAll('[data-toggle-turf-status]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            if (!isVerified) {
              dom.showToast('Business verification required before toggling arena status.', 'error');
              return;
            }
            const t = data.allTurfs.find((x) => x.id === btn.getAttribute('data-toggle-turf-status'));
            if (!t) return;
            const nextStatus = t.status === 'active' ? 'maintenance' : 'active';
            try {
              await api.OwnerService.upsertTurf(
                {
                  id: t.id,
                  name: t.name,
                  sport: t.sport,
                  category: t.category,
                  neighborhood: t.neighborhood,
                  city: t.city,
                  baseRate: t.baseRate,
                  primeRate: t.primeRate,
                  status: nextStatus,
                },
                currentUser
              );
              store.bumpRevision();
              dom.showToast(
                `${t.name} switched to ${nextStatus === 'active' ? 'Active' : 'Maintenance'}.`,
                nextStatus === 'active' ? 'success' : 'info'
              );
              paintAdmin({ preserveScroll: true });
            } catch (err) {
              dom.showToast(err.message, 'error');
            }
          });
        });
        rootEl.querySelectorAll('[data-jump-slots]').forEach((btn) => {
          btn.addEventListener('click', () => {
            blockerTurfId = btn.getAttribute('data-jump-slots');
            activeTab = 'slots';
            paintAdmin({ preserveScroll: false });
          });
        });
      }

      // Ledger Tab Bindings
      if (activeTab === 'ledger') {
        const getFilteredLedger = () => {
          const q = ledgerQuery.trim().toLowerCase();
          return data.bookings.filter((b) => {
            if (ledgerStatusFilter !== 'all' && b.status !== ledgerStatusFilter) return false;
            if (ledgerTierFilter === 'vip' && !b.vipMember) return false;
            if (ledgerTierFilter === 'series' && (b.seriesTotal || 1) <= 1) return false;
            if (ledgerTierFilter === 'walkin' && b.source !== 'walk-in') return false;
            if (ledgerTierFilter === 'standard' && (b.vipMember || (b.seriesTotal || 1) > 1 || b.source === 'walk-in')) {
              return false;
            }
            if (ledgerPaymentFilter !== 'all' && (b.paymentMode || 'full') !== ledgerPaymentFilter) return false;
            if (ledgerTagFilter !== 'all' && b.customTag !== ledgerTagFilter) return false;
            if (q && !`${b.id} ${b.turfName} ${b.playerName} ${b.playerPhone} ${b.category || ''}`.toLowerCase().includes(q)) {
              return false;
            }
            return true;
          });
        };

        const paintLedgerRows = () => {
          const rows = getFilteredLedger();
          const bookingTags = data.categories.bookingTags || [];
          const summaryEl = rootEl.querySelector('#admin-ledger-summary');
          const wrap = rootEl.querySelector('#admin-ledger-table-wrap');

          const activeRows = rows.filter((r) => r.status !== 'cancelled');
          const scopedGross = activeRows.reduce((s, r) => s + Number(r.grandTotal || 0), 0);
          const scopedGateDue = activeRows
            .filter((r) => r.status === 'confirmed' && !r.checkedIn)
            .reduce((s, r) => s + Number(r.balanceAtVenue || 0), 0);

          if (summaryEl) {
            summaryEl.innerHTML = `
              <span>Showing <strong>${rows.length}</strong> bookings (${activeRows.length} active/completed)</span>
              <div style="display:flex; flex-wrap:wrap; gap:0.75rem; align-items:center;">
                <span>Scoped Gross: <strong class="mono">${format.formatINR(scopedGross)}</strong></span>
                <span class="badge ${scopedGateDue > 0 ? 'badge-amber' : 'badge-emerald'}">
                  Collectible at Gate: ${format.formatINR(scopedGateDue)}
                </span>
              </div>
            `;
          }

          wrap.innerHTML = `
            <table class="admin-ledger-table">
              <thead>
                <tr>
                  <th>Pass &amp; Timing</th>
                  <th>Player &amp; Arena</th>
                  <th>Settlement</th>
                  <th>Operational Tag</th>
                  <th>Status &amp; Gate</th>
                </tr>
              </thead>
              <tbody>
                ${rows.length ? rows.map((b) => `
                  <tr>
                    <td>
                      <div class="mono" style="font-weight:700;">${dom.escapeHtml(b.id)}</div>
                      <div class="mono" style="font-size:0.74rem; color:var(--text-secondary); margin-top:0.12rem;">
                        ${dom.escapeHtml(formatCompactDate(b.date))} · ${dom.escapeHtml(format.formatHoursSummary(b.hours))}
                      </div>
                      <div style="margin-top:0.25rem;"><span class="badge badge-neutral">${dom.escapeHtml(b.category || 'General')}</span></div>
                    </td>
                    <td>
                      <strong>${dom.escapeHtml(b.playerName)}</strong>
                      <span class="mono" style="font-size:0.76rem; color:var(--text-secondary);"> (+91 ${dom.escapeHtml(b.playerPhone)})</span>
                      <div style="font-size:0.78rem; color:var(--text-secondary); margin-top:0.15rem;">
                        ${dom.escapeHtml(b.turfName)} · ${dom.escapeHtml(b.sport)}
                      </div>
                    </td>
                    <td>
                      <div class="mono" style="font-weight:700;">${format.formatINR(b.grandTotal)}</div>
                      <div style="display:flex; flex-wrap:wrap; gap:0.3rem; margin-top:0.25rem;">
                        ${b.vipMember ? '<span class="badge badge-gold">Black VIP</span>' : `<span class="badge badge-neutral">${dom.escapeHtml(b.source || 'online')}</span>`}
                        ${
                          b.balanceAtVenue > 0 && b.status === 'confirmed'
                            ? `<span class="badge badge-amber">Gate: ${format.formatINR(b.balanceAtVenue)}</span>`
                            : `<span class="badge badge-emerald">Paid</span>`
                        }
                      </div>
                    </td>
                    <td>
                      <select class="select" style="min-height:32px; padding:0.25rem 0.5rem; font-size:0.78rem; width:165px;" data-assign-tag="${dom.escapeHtml(b.id)}" aria-label="Operational tag for ${dom.escapeHtml(b.id)}">
                        <option value="">No Tag</option>
                        ${bookingTags.map((tg) => `<option value="${dom.escapeHtml(tg.name)}" ${b.customTag === tg.name ? 'selected' : ''}>${dom.escapeHtml(tg.name)}</option>`).join('')}
                      </select>
                    </td>
                    <td>
                      <div style="display:flex; flex-wrap:wrap; align-items:center; gap:0.4rem;">
                        <span class="badge ${b.status === 'confirmed' ? 'badge-emerald' : b.status === 'completed' ? 'badge-neutral' : 'badge-danger'}">
                          ${dom.escapeHtml(b.status)}
                        </span>
                        ${
                          b.status === 'cancelled' && b.refundStatus && b.refundStatus !== 'none'
                            ? `<span class="badge ${b.refundStatus === 'refunded' ? 'badge-emerald' : b.refundStatus === 'pending' ? 'badge-amber' : 'badge-danger'}">${dom.escapeHtml(b.refundStatus)}: ${format.formatINR(b.refundAmount)}</span>`
                            : ''
                        }
                        ${b.status === 'confirmed' ? `
                          <button type="button" class="btn btn-primary btn-xs" data-checkin-id="${dom.escapeHtml(b.id)}">Check-In</button>
                          <button type="button" class="btn btn-danger btn-xs" data-admin-cancel="${dom.escapeHtml(b.id)}">Cancel</button>
                        ` : ''}
                      </div>
                    </td>
                  </tr>
                `).join('') : '<tr><td colspan="5" style="text-align:center; color:var(--text-secondary);">No bookings match the selected filters.</td></tr>'}
              </tbody>
            </table>
          `;

          wrap.querySelectorAll('[data-assign-tag]').forEach((sel) => {
            sel.addEventListener('change', async (e) => {
              const id = sel.getAttribute('data-assign-tag');
              try {
                await api.OwnerService.assignBookingTag(id, e.target.value, currentUser);
                dom.showToast(`Updated tag for ${id}.`, 'info');
                paintAdmin({ preserveScroll: true });
              } catch (err) {
                dom.showToast(err.message, 'error');
              }
            });
          });

          wrap.querySelectorAll('[data-checkin-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
              if (!isVerified) {
                dom.showToast('Business verification required before checking in customers.', 'error');
                return;
              }
              const target = data.bookings.find((b) => b.id === btn.getAttribute('data-checkin-id'));
              if (!target) return;
              ownerModals.openCheckInModal({
                bookingId: target.id,
                expectedPin: target.checkInPin,
                balanceAtVenue: target.balanceAtVenue,
                playerName: target.playerName,
                currentUser,
                onDone: () => paintAdmin({ preserveScroll: true }),
              });
            });
          });

          wrap.querySelectorAll('[data-admin-cancel]').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const id = btn.getAttribute('data-admin-cancel');
              try {
                await api.BookingService.cancelBooking(id, currentUser);
                store.bumpRevision();
                dom.showToast(`Booking ${id} cancelled.`, 'info');
                paintAdmin({ preserveScroll: true });
              } catch (err) {
                dom.showToast(err.message, 'error');
              }
            });
          });
        };

        paintLedgerRows();
        rootEl.querySelector('#admin-ledger-search').addEventListener('input', (e) => {
          ledgerQuery = e.target.value;
          paintLedgerRows();
        });
        rootEl.querySelector('#admin-ledger-status').addEventListener('change', (e) => {
          ledgerStatusFilter = e.target.value;
          paintLedgerRows();
        });
        rootEl.querySelector('#admin-ledger-tier').addEventListener('change', (e) => {
          ledgerTierFilter = e.target.value;
          paintLedgerRows();
        });
        rootEl.querySelector('#admin-ledger-payment').addEventListener('change', (e) => {
          ledgerPaymentFilter = e.target.value;
          paintLedgerRows();
        });
        rootEl.querySelector('#admin-ledger-tag').addEventListener('change', (e) => {
          ledgerTagFilter = e.target.value;
          paintLedgerRows();
        });
        rootEl.querySelector('#admin-export-filtered-csv').addEventListener('click', () => {
          exportBookingsCsv(getFilteredLedger());
        });
      }

      // Categories & Catalog Tab Bindings
      if (activeTab === 'categories') {
        rootEl.querySelector('#add-sport-cat-btn').addEventListener('click', () => {
          if (!isVerified) {
            dom.showToast('Business verification required before editing categories.', 'error');
            return;
          }
          ownerModals.openCategoryModal({ kind: 'sport', existingCat: null, currentUser, onDone: () => paintAdmin({ preserveScroll: true }) });
        });
        rootEl.querySelector('#add-tag-cat-btn').addEventListener('click', () => {
          if (!isVerified) {
            dom.showToast('Business verification required before editing tags.', 'error');
            return;
          }
          ownerModals.openCategoryModal({ kind: 'tag', existingCat: null, currentUser, onDone: () => paintAdmin({ preserveScroll: true }) });
        });
        rootEl.querySelector('#add-addon-cat-btn').addEventListener('click', () => {
          if (!isVerified) {
            dom.showToast('Business verification required before editing categories.', 'error');
            return;
          }
          ownerModals.openCategoryModal({ kind: 'addon', existingCat: null, currentUser, onDone: () => paintAdmin({ preserveScroll: true }) });
        });
        rootEl.querySelector('#add-addon-item-btn').addEventListener('click', () => {
          if (!isVerified) {
            dom.showToast('Business verification required before editing catalog items.', 'error');
            return;
          }
          ownerModals.openAddonModal({ existingItem: null, categories: data.categories, currentUser, onDone: () => paintAdmin({ preserveScroll: true }) });
        });

        rootEl.querySelectorAll('[data-edit-cat-kind]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (!isVerified) {
              dom.showToast('Business verification required before editing categories.', 'error');
              return;
            }
            const kind = btn.getAttribute('data-edit-cat-kind');
            const id = btn.getAttribute('data-edit-cat-id');
            const bucket = kind === 'sport' ? 'sportCategories' : kind === 'addon' ? 'addonCategories' : 'bookingTags';
            const target = (data.categories[bucket] || []).find((c) => c.id === id);
            if (target) {
              ownerModals.openCategoryModal({ kind, existingCat: target, currentUser, onDone: () => paintAdmin({ preserveScroll: true }) });
            }
          });
        });

        rootEl.querySelectorAll('[data-del-cat-kind]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const kind = btn.getAttribute('data-del-cat-kind');
            const id = btn.getAttribute('data-del-cat-id');
            try {
              await api.OwnerService.deleteCategory(kind, id, currentUser);
              store.bumpRevision();
              if (kind === 'sport') activeCategory = 'All';
              dom.showToast('Category deleted.', 'info');
              paintAdmin({ preserveScroll: true });
            } catch (err) {
              dom.showToast(err.message, 'error');
            }
          });
        });

        rootEl.querySelectorAll('[data-edit-addon]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (!isVerified) {
              dom.showToast('Business verification required before editing catalog items.', 'error');
              return;
            }
            const item = data.addons.find((a) => a.id === btn.getAttribute('data-edit-addon'));
            if (item) {
              ownerModals.openAddonModal({ existingItem: item, categories: data.categories, currentUser, onDone: () => paintAdmin({ preserveScroll: true }) });
            }
          });
        });
      }

      function exportBookingsCsv(list) {
        const headers = ['Booking ID', 'Category', 'Turf', 'Sport', 'Date', 'Hours', 'Player', 'Phone', 'Total INR', 'Due At Gate', 'VIP', 'Tag', 'Status', 'Source'];
        const csvRows = list.map((b) => [
          b.id,
          b.category || '',
          b.turfName,
          b.sport,
          b.date,
          format.formatHoursSummary(b.hours),
          b.playerName,
          b.playerPhone,
          b.grandTotal,
          b.balanceAtVenue || 0,
          b.vipMember ? 'VIP' : 'Standard',
          b.customTag || '',
          b.status,
          b.source || 'online',
        ]);
        const csv = format.buildCsvContent(headers, csvRows);
        format.downloadTextFile(`turfgrid-ledger-${format.getTodayIso()}.csv`, csv, 'text/csv;charset=utf-8');
        dom.showToast('Bookings ledger exported to CSV.', 'success');
      }
    };

    await paintAdmin({ preserveScroll: false });
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.views = root.TurfGrid.views || {};
  root.TurfGrid.views.owner = { renderOwnerView };
})(window);
