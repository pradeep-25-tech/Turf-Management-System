/**
 * Website Admin Platform Governance Console (#/admin):
 * Platform KPIs & 7-Sport Telemetry, Owner Verification Queue,
 * User Account Moderation, and Cross-Owner Arena Moderation.
 */
(function (root) {
  'use strict';

  const { format, dom, api, store, components, icons, seed } = root.TurfGrid;

  const PLATFORM_TABS = [
    {
      id: 'overview',
      label: 'Platform Overview',
      title: 'Platform Governance & Telemetry',
      sub: 'Marketplace GMV, owner onboarding queue, active customers, and 7-sport revenue mix.',
      icon: 'chart',
    },
    {
      id: 'verification',
      label: 'Owner Verification',
      title: 'Turf Owner Verification Queue',
      sub: 'Approve or reject Turf Owner business applications before their arenas go live.',
      icon: 'verified',
    },
    {
      id: 'users',
      label: 'User Directory',
      title: 'User Accounts & Access Control',
      sub: 'Inspect Customers and Turf Owners across the platform and suspend or reactivate accounts.',
      icon: 'users',
    },
    {
      id: 'arenas',
      label: 'Platform Arenas',
      title: 'All Platform Arenas Moderation',
      sub: 'Audit arenas across every owner and suspend or restore marketplace visibility.',
      icon: 'compass',
    },
    {
      id: 'promos',
      label: 'Promos & Commission',
      title: 'Promo Codes, Commission & Owner Payouts',
      sub: 'Configure dynamic campaign promo codes, platform commission %, and settle owner payout balances.',
      icon: 'award',
    },
    {
      id: 'support',
      label: 'Support & Audit Log',
      title: 'Support Tickets & Immutable Audit Log',
      sub: 'Resolve player/arena disputes and trace every administrative & operational action.',
      icon: 'shield',
    },
  ];

  const ADMIN_RAIL_KEY = 'turfgrid_platform_admin_rail_collapsed';

  function readRailCollapsed() {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(ADMIN_RAIL_KEY) === '1';
    } catch (_err) {
      return false;
    }
  }

  function writeRailCollapsed(val) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ADMIN_RAIL_KEY, val ? '1' : '0');
      }
    } catch (_err) {
      // ignore storage error
    }
  }

  function verificationBadge(status) {
    if (status === 'verified') return '<span class="badge badge-emerald">Verified</span>';
    if (status === 'rejected') return '<span class="badge badge-danger">Rejected</span>';
    return '<span class="badge badge-amber">Pending Review</span>';
  }

  function roleBadge(role) {
    if (role === 'admin') return '<span class="badge badge-gold">Website Admin</span>';
    if (role === 'owner') return '<span class="badge badge-info">Turf Owner</span>';
    return '<span class="badge badge-neutral">Customer</span>';
  }

  function openRejectOwnerModal(owner, currentUser, onDone) {
    dom.openModal({
      title: `Reject Application · ${owner.businessName || owner.name}`,
      subtitle: 'Provide a clear verification note for the Turf Owner applicant.',
      compact: true,
      contentHtml: `
        <form id="reject-owner-form" style="display:flex; flex-direction:column; gap:0.85rem;">
          <label class="field">
            <span class="field-label">Rejection Reason *</span>
            <textarea class="input" id="reject-owner-note" rows="3" placeholder="e.g. Municipal facility trade license number could not be validated." required>${dom.escapeHtml(owner.verificationNote || '')}</textarea>
          </label>
          <div style="display:flex; justify-content:flex-end; gap:0.55rem;">
            <button type="button" class="btn btn-ghost" id="reject-owner-cancel">Cancel</button>
            <button type="submit" class="btn btn-danger">Confirm Rejection</button>
          </div>
        </form>
      `,
      onMount: (dialog) => {
        dialog.querySelector('#reject-owner-cancel').addEventListener('click', dom.closeModal);
        dialog.querySelector('#reject-owner-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const note = dialog.querySelector('#reject-owner-note').value.trim();
            await api.PlatformAdminService.reviewOwnerVerification(
              owner.id,
              { status: 'rejected', note: note || 'Verification documents incomplete.' },
              currentUser
            );
            dom.closeModal();
            store.bumpRevision();
            dom.showToast(`Application for ${owner.businessName || owner.name} marked rejected.`, 'info');
            if (typeof onDone === 'function') onDone();
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });
      },
    });
  }

  async function renderAdminView(rootEl) {
    const currentUser = store.getState().currentUser;
    if (!currentUser || currentUser.role !== 'admin') {
      rootEl.innerHTML = `
        <div class="container page-section">
          <div class="surface-card empty-state" style="max-width:560px; margin-inline:auto; padding:2.5rem 1.75rem;">
            <span class="badge badge-amber" style="margin-bottom:0.85rem;">${icons.ui('lock', 13)} 403 · Website Admin Authorization Required</span>
            <h1 style="font-size:1.6rem; color:var(--text-primary); margin-bottom:0.5rem;">Restricted Website Admin Console</h1>
            <p style="font-size:0.92rem; color:var(--text-secondary);">
              You are currently signed in as <strong>${dom.escapeHtml(currentUser ? currentUser.name : 'Guest')}</strong> (${dom.escapeHtml(currentUser ? currentUser.role : 'unauthenticated')}). Sign in as a Website Admin to verify Turf Owners, govern user accounts, and moderate platform arenas.
            </p>
            <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:0.65rem; margin-top:1.35rem;">
              <a href="#/" class="btn btn-secondary">Back to Explore</a>
              ${currentUser && currentUser.role === 'owner' ? '<a href="#/owner" class="btn btn-secondary">Go to Owner Console</a>' : ''}
              <button type="button" class="btn btn-primary" id="switch-platform-admin-btn">Sign In as Website Admin</button>
            </div>
          </div>
        </div>
      `;
      rootEl.querySelector('#switch-platform-admin-btn').addEventListener('click', async () => {
        await root.TurfGrid.auth.signOut();
        store.setCurrentUser(null);
        components.authModal.openAuthModal({
          title: 'Website Admin Sign In',
          subtitle: 'Sign in with a Website Admin platform account.',
          onSuccess: () => renderAdminView(rootEl),
          onDismiss: () => {
            window.location.hash = '#/';
          },
        });
      });
      return;
    }

    let activeTab = 'overview';
    let railCollapsed = readRailCollapsed();
    let verStatusFilter = 'all';
    let userRoleFilter = 'all';
    let userStatusFilter = 'all';
    let userQuery = '';
    let arenaSportFilter = 'All';
    let arenaModFilter = 'all';
    let arenaQuery = '';

    const paintAdmin = async ({ preserveScroll = false } = {}) => {
      const prevY = preserveScroll && typeof window !== 'undefined' ? window.scrollY : 0;
      const data = await api.PlatformAdminService.getPlatformOverview(undefined, currentUser);
      const { kpis, dailySeries, sportMixSeries, owners, users, turfs } = data;
      const promoCodes = data.promoCodes || {};
      const payouts = data.payouts || [];
      const refunds = data.refunds || [];
      const auditLogs = data.auditLogs || [];
      const tickets = data.tickets || [];
      const settings = data.settings || { commissionPct: 10 };
      const activeTabMeta = PLATFORM_TABS.find((t) => t.id === activeTab) || PLATFORM_TABS[0];
      const modeLabel = root.TurfGrid.config ? root.TurfGrid.config.getModeLabel() : 'Local Mode';

      const openTicketCount = tickets.filter((t) => t.status !== 'resolved').length;
      const tabBadges = {
        verification: kpis.pendingOwnersCount > 0 ? `${kpis.pendingOwnersCount} pending` : String(owners.length),
        users: String(users.length),
        arenas: String(turfs.length),
        promos: String(Object.keys(promoCodes).length),
        support: openTicketCount > 0 ? `${openTicketCount} open` : String(auditLogs.length),
      };

      const renderOwnerActions = (owner) => {
        const btns = [];
        if (owner.verificationStatus !== 'verified') {
          btns.push(`<button type="button" class="btn btn-primary btn-xs" data-verify-owner="${dom.escapeHtml(owner.id)}">Verify &amp; Approve</button>`);
        }
        if (owner.verificationStatus !== 'rejected') {
          btns.push(`<button type="button" class="btn btn-danger btn-xs" data-reject-owner="${dom.escapeHtml(owner.id)}">Reject</button>`);
        }
        if (owner.verificationStatus === 'verified') {
          btns.push(`<button type="button" class="btn btn-secondary btn-xs" data-pending-owner="${dom.escapeHtml(owner.id)}">Revoke</button>`);
        }
        return `<div style="display:flex; flex-wrap:wrap; gap:0.35rem;">${btns.join('')}</div>`;
      };

      const renderOverviewTab = () => {
        const pendingOwners = owners.filter((o) => o.verificationStatus === 'pending');
        return `
          <div class="admin-kpi-grid">
            <article class="surface-card admin-kpi-card">
              <div class="admin-kpi-top">
                <span class="kpi-label">Platform GMV</span>
                <span class="admin-kpi-icon">${icons.ui('chart', 15)}</span>
              </div>
              <div class="kpi-value">${format.formatINR(kpis.platformGmv)}</div>
              <div class="admin-kpi-split">
                <span>Today: <strong class="mono">${format.formatINR(kpis.todayGmv)}</strong></span>
                <span>Refunded: <strong class="mono">${format.formatINR(kpis.totalRefunded || 0)}</strong></span>
              </div>
            </article>

            <article class="surface-card admin-kpi-card">
              <div class="admin-kpi-top">
                <span class="kpi-label">Turf Owners</span>
                <span class="admin-kpi-icon is-amber">${icons.ui('verified', 15)}</span>
              </div>
              <div class="kpi-value">${kpis.verifiedOwnersCount} Verified</div>
              <div class="admin-kpi-split">
                <span>Pending Review: <strong>${kpis.pendingOwnersCount}</strong></span>
                <span>Total: <strong>${owners.length}</strong></span>
              </div>
            </article>

            <article class="surface-card admin-kpi-card">
              <div class="admin-kpi-top">
                <span class="kpi-label">Customers &amp; Access</span>
                <span class="admin-kpi-icon is-info">${icons.ui('users', 15)}</span>
              </div>
              <div class="kpi-value">${kpis.totalCustomers} Customers</div>
              <div class="admin-kpi-split">
                <span>Total Users: <strong>${users.length}</strong></span>
                <span>Suspended: <strong>${kpis.suspendedUsersCount}</strong></span>
              </div>
            </article>

            <article class="surface-card admin-kpi-card">
              <div class="admin-kpi-top">
                <span class="kpi-label">Platform Arenas</span>
                <span class="admin-kpi-icon is-gold">${icons.ui('building', 15)}</span>
              </div>
              <div class="kpi-value">${kpis.publicArenasCount} / ${kpis.totalArenasCount} Live</div>
              <div class="admin-kpi-split">
                <span>Moderated Off: <strong>${kpis.suspendedArenasCount}</strong></span>
                <span>Public Visible</span>
              </div>
            </article>
          </div>

          <div class="admin-overview-split">
            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <div>
                  <h2>7-Day Platform GMV Trajectory</h2>
                  <p style="font-size:0.8rem; color:var(--text-secondary);">Cross-owner gross booking volume across all 7 sports.</p>
                </div>
              </div>
              ${components.charts.renderRevenueBarChart(dailySeries)}
            </section>

            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <div>
                  <h2>7-Sport Revenue Mix</h2>
                  <p style="font-size:0.8rem; color:var(--text-secondary);">Active booking share by sport across the marketplace.</p>
                </div>
              </div>
              ${components.charts.renderSportMixDonut(sportMixSeries)}
            </section>
          </div>

          <section class="surface-card admin-panel" style="margin-top:1.15rem;">
            <div class="admin-panel-head">
              <div>
                <h2>Pending Owner Verification Queue (${pendingOwners.length})</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">New Turf Owner applications stay hidden from Customer search until verified here.</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-admin-jump="verification">Open Full Queue</button>
            </div>
            ${pendingOwners.length ? `
              <table class="admin-ledger-table">
                <thead>
                  <tr>
                    <th>Applicant</th>
                    <th>Business &amp; City</th>
                    <th>License No.</th>
                    <th>Submitted Arenas</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${pendingOwners.map((owner) => `
                    <tr>
                      <td>
                        <strong>${dom.escapeHtml(owner.name)}</strong>
                        <div class="mono" style="font-size:0.75rem; color:var(--text-secondary);">${dom.escapeHtml(owner.email)}</div>
                      </td>
                      <td>
                        <strong>${dom.escapeHtml(owner.businessName || '—')}</strong>
                        <div style="font-size:0.78rem; color:var(--text-secondary);">${dom.escapeHtml(owner.businessCity || '—')}</div>
                      </td>
                      <td class="mono">${dom.escapeHtml(owner.licenseNumber || 'Not supplied')}</td>
                      <td class="mono">${owner.turfCount}</td>
                      <td>${renderOwnerActions(owner)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : `
              <div class="empty-state" style="padding:1.5rem;">
                <p style="color:var(--text-secondary);">All Turf Owner applications have been reviewed.</p>
              </div>
            `}
          </section>
        `;
      };

      const renderVerificationTab = () => {
        const filteredOwners = owners.filter((o) => verStatusFilter === 'all' || o.verificationStatus === verStatusFilter);
        return `
          <section class="surface-card admin-panel">
            <div class="admin-panel-head">
              <div>
                <h2>Owner Verification Applications (${filteredOwners.length})</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">Approving an owner publishes their active arenas to Customer Explore and unlocks their Owner Console.</p>
              </div>
              <div class="admin-inline-filters">
                ${['all', 'pending', 'verified', 'rejected'].map((st) => `
                  <button type="button" class="chip-btn ${verStatusFilter === st ? 'is-active' : ''}" data-ver-filter="${st}">
                    ${st === 'all' ? 'All Applications' : st.charAt(0).toUpperCase() + st.slice(1)}
                  </button>
                `).join('')}
              </div>
            </div>

            <div style="overflow-x:auto;">
              <table class="admin-ledger-table">
                <thead>
                  <tr>
                    <th>Owner &amp; Contact</th>
                    <th>Business &amp; License</th>
                    <th>Portfolio &amp; GMV</th>
                    <th>Status</th>
                    <th>Review Note</th>
                    <th>Decision</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredOwners.length ? filteredOwners.map((owner) => `
                    <tr>
                      <td>
                        <strong>${dom.escapeHtml(owner.name)}</strong>
                        <div class="mono" style="font-size:0.74rem; color:var(--text-secondary);">${dom.escapeHtml(owner.email)} · ${dom.escapeHtml(owner.phone || '')}</div>
                      </td>
                      <td>
                        <strong>${dom.escapeHtml(owner.businessName || 'Unnamed Turf Group')}</strong>
                        <div style="font-size:0.76rem; color:var(--text-secondary);">${dom.escapeHtml(owner.businessCity || '—')} · <span class="mono">${dom.escapeHtml(owner.licenseNumber || 'No License')}</span></div>
                      </td>
                      <td class="mono">
                        ${owner.turfCount} arena(s) · ${owner.bookingCount} bookings<br />
                        <span style="color:var(--accent-primary); font-weight:700;">${format.formatINR(owner.totalRevenue)}</span>
                      </td>
                      <td>${verificationBadge(owner.verificationStatus)}</td>
                      <td style="font-size:0.78rem; color:var(--text-secondary); max-width:220px;">${dom.escapeHtml(owner.verificationNote || '—')}</td>
                      <td>${renderOwnerActions(owner)}</td>
                    </tr>
                  `).join('') : '<tr><td colspan="6" style="color:var(--text-secondary); text-align:center; padding:1.5rem;">No owner applications match this filter.</td></tr>'}
                </tbody>
              </table>
            </div>
          </section>

          <section class="surface-card admin-panel" style="margin-top:1.15rem;">
            <div class="admin-panel-head">
              <div>
                <h2>Automated Refunds &amp; Cancellations (${refunds.length})</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">Tracked cancellation refunds across Razorpay gateway and local ledger.</p>
              </div>
              <span class="badge badge-neutral mono">Total Refunded: ${format.formatINR(kpis.totalRefunded || 0)}</span>
            </div>
            <div style="overflow-x:auto;">
              <table class="admin-ledger-table">
                <thead>
                  <tr>
                    <th>Booking &amp; Arena</th>
                    <th>Captured</th>
                    <th>Refund Amount</th>
                    <th>Policy</th>
                    <th>Status &amp; Ref ID</th>
                  </tr>
                </thead>
                <tbody>
                  ${refunds.length ? refunds.map((r) => `
                    <tr>
                      <td>
                        <strong class="mono">${dom.escapeHtml(r.id)}</strong>
                        <div style="font-size:0.75rem; color:var(--text-secondary);">${dom.escapeHtml(r.turfName)} · ${dom.escapeHtml(r.playerName)}</div>
                      </td>
                      <td class="mono">${format.formatINR(r.capturedAmount || r.payableNow)}</td>
                      <td class="mono" style="font-weight:700;">${format.formatINR(r.refundAmount)}</td>
                      <td class="mono" style="font-size:0.75rem;">${dom.escapeHtml(r.refundPolicy || '—')}</td>
                      <td>
                        <span class="badge ${r.refundStatus === 'refunded' ? 'badge-emerald' : r.refundStatus === 'pending' ? 'badge-amber' : 'badge-danger'}">
                          ${dom.escapeHtml(r.refundStatus || 'none')}
                        </span>
                        ${r.refundId ? `<div class="mono" style="font-size:0.72rem; color:var(--text-muted); margin-top:0.2rem;">${dom.escapeHtml(r.refundId)}</div>` : ''}
                      </td>
                    </tr>
                  `).join('') : '<tr><td colspan="5" style="text-align:center; color:var(--text-secondary);">No booking refunds recorded yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </section>
        `;
      };

      const renderUsersTab = () => {
        const q = userQuery.trim().toLowerCase();
        const filteredUsers = users.filter((u) => {
          const normRole = u.role === 'player' ? 'customer' : u.role;
          if (userRoleFilter !== 'all' && normRole !== userRoleFilter) return false;
          if (userStatusFilter !== 'all' && (u.accountStatus || 'active') !== userStatusFilter) return false;
          if (q) {
            const hay = `${u.name} ${u.email} ${u.phone} ${u.businessName || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        return `
          <section class="surface-card admin-panel">
            <div class="admin-panel-head">
              <div>
                <h2>Platform Users (${filteredUsers.length})</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">Suspending a user immediately revokes login access and hides an owner's arenas from public search.</p>
              </div>
              <div class="admin-inline-filters">
                <input type="search" class="input" id="admin-user-search" value="${dom.escapeHtml(userQuery)}" placeholder="Search name, email, phone..." style="width:220px;" />
                <select class="select" id="admin-user-role" style="width:150px;" aria-label="Filter by role">
                  <option value="all" ${userRoleFilter === 'all' ? 'selected' : ''}>All Roles</option>
                  <option value="customer" ${userRoleFilter === 'customer' ? 'selected' : ''}>Customers</option>
                  <option value="owner" ${userRoleFilter === 'owner' ? 'selected' : ''}>Turf Owners</option>
                  <option value="admin" ${userRoleFilter === 'admin' ? 'selected' : ''}>Website Admins</option>
                </select>
                <select class="select" id="admin-user-status" style="width:140px;" aria-label="Filter by status">
                  <option value="all" ${userStatusFilter === 'all' ? 'selected' : ''}>All Statuses</option>
                  <option value="active" ${userStatusFilter === 'active' ? 'selected' : ''}>Active</option>
                  <option value="suspended" ${userStatusFilter === 'suspended' ? 'selected' : ''}>Suspended</option>
                </select>
              </div>
            </div>

            <div style="overflow-x:auto;">
              <table class="admin-ledger-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Role</th>
                    <th>Details</th>
                    <th>Activity</th>
                    <th>Account Status</th>
                    <th>Access Control</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredUsers.length ? filteredUsers.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    const isSuspended = (u.accountStatus || 'active') === 'suspended';
                    return `
                      <tr>
                        <td>
                          <strong>${dom.escapeHtml(u.name)}</strong>
                          <div class="mono" style="font-size:0.74rem; color:var(--text-secondary);">${dom.escapeHtml(u.email)} · ${dom.escapeHtml(u.phone || '')}</div>
                        </td>
                        <td>${roleBadge(u.role)}</td>
                        <td style="font-size:0.8rem;">
                          ${u.role === 'owner'
                            ? `${dom.escapeHtml(u.businessName || 'Owner Business')} · ${verificationBadge(u.verificationStatus)}`
                            : u.vipMember
                              ? '<span class="badge badge-gold">Club Pro VIP</span>'
                              : '<span style="color:var(--text-secondary);">Standard Member</span>'}
                        </td>
                        <td class="mono" style="font-size:0.78rem;">
                          ${u.role === 'owner' ? `${u.turfCount} arena(s)` : `${u.bookingCount} booking(s)`}
                        </td>
                        <td>
                          <span class="badge ${isSuspended ? 'badge-danger' : 'badge-emerald'}">
                            ${isSuspended ? 'Suspended' : 'Active'}
                          </span>
                        </td>
                        <td>
                          ${isSelf
                            ? '<span style="font-size:0.76rem; color:var(--text-muted);">Current Session</span>'
                            : `<div style="display:flex; flex-wrap:wrap; gap:0.35rem;">
                                ${(u.role === 'customer' || u.role === 'player') ? `
                                  <button type="button" class="btn btn-secondary btn-xs" data-toggle-user-vip="${dom.escapeHtml(u.id)}" data-next-vip="${u.vipMember ? '0' : '1'}">
                                    ${u.vipMember ? 'Revoke VIP' : 'Grant VIP'}
                                  </button>
                                ` : ''}
                                <button type="button" class="btn ${isSuspended ? 'btn-primary' : 'btn-danger'} btn-xs" data-toggle-user-status="${dom.escapeHtml(u.id)}" data-next-status="${isSuspended ? 'active' : 'suspended'}">
                                  ${isSuspended ? 'Reactivate' : 'Suspend'}
                                </button>
                              </div>`}
                        </td>
                      </tr>
                    `;
                  }).join('') : '<tr><td colspan="6" style="color:var(--text-secondary); text-align:center; padding:1.5rem;">No users match the selected filters.</td></tr>'}
                </tbody>
              </table>
            </div>
          </section>

          <section class="surface-card admin-panel" style="margin-top:1.15rem;">
            <div class="admin-panel-head">
              <div>
                <h2>Automated Refunds &amp; Cancellations (${refunds.length})</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">Tracked cancellation refunds across Razorpay gateway and local ledger.</p>
              </div>
              <span class="badge badge-neutral mono">Total Refunded: ${format.formatINR(kpis.totalRefunded || 0)}</span>
            </div>
            <div style="overflow-x:auto;">
              <table class="admin-ledger-table">
                <thead>
                  <tr>
                    <th>Booking &amp; Arena</th>
                    <th>Captured</th>
                    <th>Refund Amount</th>
                    <th>Policy</th>
                    <th>Status &amp; Ref ID</th>
                  </tr>
                </thead>
                <tbody>
                  ${refunds.length ? refunds.map((r) => `
                    <tr>
                      <td>
                        <strong class="mono">${dom.escapeHtml(r.id)}</strong>
                        <div style="font-size:0.75rem; color:var(--text-secondary);">${dom.escapeHtml(r.turfName)} · ${dom.escapeHtml(r.playerName)}</div>
                      </td>
                      <td class="mono">${format.formatINR(r.capturedAmount || r.payableNow)}</td>
                      <td class="mono" style="font-weight:700;">${format.formatINR(r.refundAmount)}</td>
                      <td class="mono" style="font-size:0.75rem;">${dom.escapeHtml(r.refundPolicy || '—')}</td>
                      <td>
                        <span class="badge ${r.refundStatus === 'refunded' ? 'badge-emerald' : r.refundStatus === 'pending' ? 'badge-amber' : 'badge-danger'}">
                          ${dom.escapeHtml(r.refundStatus || 'none')}
                        </span>
                        ${r.refundId ? `<div class="mono" style="font-size:0.72rem; color:var(--text-muted); margin-top:0.2rem;">${dom.escapeHtml(r.refundId)}</div>` : ''}
                      </td>
                    </tr>
                  `).join('') : '<tr><td colspan="5" style="text-align:center; color:var(--text-secondary);">No booking refunds recorded yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </section>
        `;
      };

      const renderArenasTab = () => {
        const q = arenaQuery.trim().toLowerCase();
        const filteredTurfs = turfs.filter((t) => {
          if (arenaSportFilter !== 'All' && t.sport !== arenaSportFilter) return false;
          if (arenaModFilter !== 'all' && (t.moderationStatus || 'approved') !== arenaModFilter) return false;
          if (q) {
            const hay = `${t.name} ${t.sport} ${t.city} ${t.neighborhood} ${t.ownerName} ${t.ownerBusinessName}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        return `
          <section class="surface-card admin-panel">
            <div class="admin-panel-head">
              <div>
                <h2>Platform Arenas Catalog (${filteredTurfs.length} / ${turfs.length})</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">All listings strictly use the 7 supported sports. Suspended listings disappear from Customer Explore immediately.</p>
              </div>
              <div class="admin-inline-filters">
                <input type="search" class="input" id="admin-arena-search" value="${dom.escapeHtml(arenaQuery)}" placeholder="Search arena, owner, city..." style="width:210px;" />
                <select class="select" id="admin-arena-sport" style="width:155px;" aria-label="Filter by sport">
                  <option value="All" ${arenaSportFilter === 'All' ? 'selected' : ''}>All 7 Sports</option>
                  ${seed.SPORTS_CATALOG.map((sp) => `<option value="${dom.escapeHtml(sp.name)}" ${arenaSportFilter === sp.name ? 'selected' : ''}>${dom.escapeHtml(sp.name)}</option>`).join('')}
                </select>
                <select class="select" id="admin-arena-mod" style="width:165px;" aria-label="Filter by moderation status">
                  <option value="all" ${arenaModFilter === 'all' ? 'selected' : ''}>All Visibility</option>
                  <option value="approved" ${arenaModFilter === 'approved' ? 'selected' : ''}>Approved Only</option>
                  <option value="suspended" ${arenaModFilter === 'suspended' ? 'selected' : ''}>Suspended Only</option>
                </select>
              </div>
            </div>

            <div style="overflow-x:auto;">
              <table class="admin-ledger-table">
                <thead>
                  <tr>
                    <th>Arena</th>
                    <th>Sport</th>
                    <th>Turf Owner</th>
                    <th>Pricing</th>
                    <th>Bookings / GMV</th>
                    <th>Platform Moderation</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredTurfs.length ? filteredTurfs.map((t) => {
                    const isModSuspended = (t.moderationStatus || 'approved') === 'suspended';
                    const isPublic = !isModSuspended && t.ownerVerified && t.ownerAccountStatus !== 'suspended' && t.status !== 'maintenance';
                    return `
                      <tr>
                        <td>
                          <strong>${dom.escapeHtml(t.name)}</strong>
                          <div style="font-size:0.75rem; color:var(--text-secondary);">${dom.escapeHtml(t.neighborhood)}, ${dom.escapeHtml(t.city)}</div>
                        </td>
                        <td><span class="badge badge-neutral">${dom.escapeHtml(t.sport)}</span></td>
                        <td>
                          <strong>${dom.escapeHtml(t.ownerBusinessName || t.ownerName)}</strong>
                          <div style="font-size:0.73rem;">${t.ownerVerified ? '<span style="color:var(--accent-primary);">Verified Owner</span>' : '<span style="color:var(--accent-gold);">Owner Pending/Unverified</span>'}</div>
                        </td>
                        <td class="mono" style="font-size:0.78rem;">
                          Day ${format.formatINR(t.baseRate)}<br />Prime ${format.formatINR(t.primeRate)}
                        </td>
                        <td class="mono" style="font-size:0.78rem;">
                          ${t.bookingCount} bookings · ${format.formatINR(t.revenue)}
                        </td>
                        <td>
                          <span class="badge ${isModSuspended ? 'badge-danger' : isPublic ? 'badge-emerald' : 'badge-amber'}">
                            ${isModSuspended ? 'Suspended by Admin' : isPublic ? 'Public & Live' : 'Hidden (Owner/Maint)'}
                          </span>
                        </td>
                        <td>
                          <button type="button" class="btn ${isModSuspended ? 'btn-primary' : 'btn-danger'} btn-xs" data-toggle-turf-mod="${dom.escapeHtml(t.id)}" data-next-mod="${isModSuspended ? 'approved' : 'suspended'}">
                            ${isModSuspended ? 'Restore Listing' : 'Suspend Listing'}
                          </button>
                        </td>
                      </tr>
                    `;
                  }).join('') : '<tr><td colspan="7" style="color:var(--text-secondary); text-align:center; padding:1.5rem;">No arenas match the selected filters.</td></tr>'}
                </tbody>
              </table>
            </div>
          </section>

          <section class="surface-card admin-panel" style="margin-top:1.15rem;">
            <div class="admin-panel-head">
              <div>
                <h2>Automated Refunds &amp; Cancellations (${refunds.length})</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">Tracked cancellation refunds across Razorpay gateway and local ledger.</p>
              </div>
              <span class="badge badge-neutral mono">Total Refunded: ${format.formatINR(kpis.totalRefunded || 0)}</span>
            </div>
            <div style="overflow-x:auto;">
              <table class="admin-ledger-table">
                <thead>
                  <tr>
                    <th>Booking &amp; Arena</th>
                    <th>Captured</th>
                    <th>Refund Amount</th>
                    <th>Policy</th>
                    <th>Status &amp; Ref ID</th>
                  </tr>
                </thead>
                <tbody>
                  ${refunds.length ? refunds.map((r) => `
                    <tr>
                      <td>
                        <strong class="mono">${dom.escapeHtml(r.id)}</strong>
                        <div style="font-size:0.75rem; color:var(--text-secondary);">${dom.escapeHtml(r.turfName)} · ${dom.escapeHtml(r.playerName)}</div>
                      </td>
                      <td class="mono">${format.formatINR(r.capturedAmount || r.payableNow)}</td>
                      <td class="mono" style="font-weight:700;">${format.formatINR(r.refundAmount)}</td>
                      <td class="mono" style="font-size:0.75rem;">${dom.escapeHtml(r.refundPolicy || '—')}</td>
                      <td>
                        <span class="badge ${r.refundStatus === 'refunded' ? 'badge-emerald' : r.refundStatus === 'pending' ? 'badge-amber' : 'badge-danger'}">
                          ${dom.escapeHtml(r.refundStatus || 'none')}
                        </span>
                        ${r.refundId ? `<div class="mono" style="font-size:0.72rem; color:var(--text-muted); margin-top:0.2rem;">${dom.escapeHtml(r.refundId)}</div>` : ''}
                      </td>
                    </tr>
                  `).join('') : '<tr><td colspan="5" style="text-align:center; color:var(--text-secondary);">No booking refunds recorded yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </section>
        `;
      };

      const renderPromosTab = () => {
        const promoEntries = Array.isArray(promoCodes)
          ? promoCodes.map((rule) => [rule.code, rule])
          : Object.entries(promoCodes || {});
        const promoList = promoEntries.map(([code, rule]) => ({
          code: String((rule && rule.code) || code || '').toUpperCase(),
          type: rule.type || 'percent',
          value: Number(rule.value || 0),
          minSubtotal: Number(rule.minSubtotal || 0),
          label: rule.label || '',
          expiresAt: rule.expiresAt || '',
          usageLimit: Number(rule.usageLimit || 0),
          usedCount: Number(rule.usedCount || 0),
          active: rule.active !== false,
        }));

        return `
          <div class="admin-overview-split">
            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <div>
                  <h2>Platform Commission Setting</h2>
                  <p style="font-size:0.8rem; color:var(--text-secondary);">Applied automatically on new customer bookings across TurfGrid.</p>
                </div>
                <span class="badge badge-gold mono">${Number(settings.commissionPct || 10)}% Current Fee</span>
              </div>
              <form id="admin-commission-form" style="display:flex; gap:0.65rem; align-items:flex-end; flex-wrap:wrap;">
                <div class="input-group" style="max-width:200px;">
                  <label class="input-label" for="admin-commission-input">Commission (%)</label>
                  <input id="admin-commission-input" type="number" min="0" max="50" step="0.5" class="input mono" value="${Number(settings.commissionPct || 10)}" required />
                </div>
                <button type="submit" class="btn btn-primary btn-sm">Save Rate</button>
              </form>
            </section>

            <section class="surface-card admin-panel">
              <div class="admin-panel-head">
                <div>
                  <h2>Dynamic Promo Codes (${promoList.length})</h2>
                  <p style="font-size:0.8rem; color:var(--text-secondary);">Live discount campaigns synced directly with customer checkout.</p>
                </div>
                <button type="button" class="btn btn-primary btn-sm" id="admin-add-promo-btn">+ New Promo Code</button>
              </div>
              <div style="overflow-x:auto;">
                <table class="admin-ledger-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Discount</th>
                      <th>Min Subtotal</th>
                      <th>Usage / Expiry</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${promoList.length ? promoList.map((p) => `
                      <tr>
                        <td>
                          <strong class="mono">${dom.escapeHtml(p.code)}</strong>
                          <div style="font-size:0.74rem; color:var(--text-secondary);">${dom.escapeHtml(p.label)}</div>
                        </td>
                        <td class="mono">${p.type === 'percent' ? `${p.value}% OFF` : `${format.formatINR(p.value)} OFF`}</td>
                        <td class="mono">${format.formatINR(p.minSubtotal)}</td>
                        <td class="mono" style="font-size:0.76rem;">
                          ${p.usedCount}${p.usageLimit > 0 ? ` / ${p.usageLimit}` : ' uses'}${p.expiresAt ? `<br />Exp: ${dom.escapeHtml(p.expiresAt.slice(0, 10))}` : ''}
                        </td>
                        <td>
                          <button type="button" class="btn btn-danger btn-xs" data-delete-promo="${dom.escapeHtml(p.code)}">Delete</button>
                        </td>
                      </tr>
                    `).join('') : '<tr><td colspan="5" style="text-align:center; color:var(--text-secondary);">No promo codes configured.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <section class="surface-card admin-panel" style="margin-top:1.15rem;">
            <div class="admin-panel-head">
              <div>
                <h2>Owner Net Payout Ledger (${payouts.length})</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">Verified gross volume minus TurfGrid platform commission per partner.</p>
              </div>
            </div>
            <div style="overflow-x:auto;">
              <table class="admin-ledger-table">
                <thead>
                  <tr>
                    <th>Turf Owner</th>
                    <th>Bookings</th>
                    <th>Gross Revenue</th>
                    <th>Commission</th>
                    <th>Net Payout</th>
                  </tr>
                </thead>
                <tbody>
                  ${payouts.length ? payouts.map((row) => `
                    <tr>
                      <td>
                        <strong>${dom.escapeHtml(row.businessName || row.ownerName)}</strong>
                        <div style="font-size:0.75rem; color:var(--text-secondary);">${dom.escapeHtml(row.ownerName)}</div>
                      </td>
                      <td class="mono">${row.bookingCount}</td>
                      <td class="mono">${format.formatINR(row.grossRevenue)}</td>
                      <td class="mono" style="color:var(--accent-gold);">-${format.formatINR(row.platformCommission)}</td>
                      <td class="mono" style="color:var(--accent-primary); font-weight:700;">${format.formatINR(row.netPayout)}</td>
                    </tr>
                  `).join('') : '<tr><td colspan="5" style="text-align:center; color:var(--text-secondary);">No payout activity recorded yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </section>

          <section class="surface-card admin-panel" style="margin-top:1.15rem;">
            <div class="admin-panel-head">
              <div>
                <h2>Automated Refunds &amp; Cancellations (${refunds.length})</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">Tracked cancellation refunds across Razorpay gateway and local ledger.</p>
              </div>
              <span class="badge badge-neutral mono">Total Refunded: ${format.formatINR(kpis.totalRefunded || 0)}</span>
            </div>
            <div style="overflow-x:auto;">
              <table class="admin-ledger-table">
                <thead>
                  <tr>
                    <th>Booking &amp; Arena</th>
                    <th>Captured</th>
                    <th>Refund Amount</th>
                    <th>Policy</th>
                    <th>Status &amp; Ref ID</th>
                  </tr>
                </thead>
                <tbody>
                  ${refunds.length ? refunds.map((r) => `
                    <tr>
                      <td>
                        <strong class="mono">${dom.escapeHtml(r.id)}</strong>
                        <div style="font-size:0.75rem; color:var(--text-secondary);">${dom.escapeHtml(r.turfName)} · ${dom.escapeHtml(r.playerName)}</div>
                      </td>
                      <td class="mono">${format.formatINR(r.capturedAmount || r.payableNow)}</td>
                      <td class="mono" style="font-weight:700;">${format.formatINR(r.refundAmount)}</td>
                      <td class="mono" style="font-size:0.75rem;">${dom.escapeHtml(r.refundPolicy || '—')}</td>
                      <td>
                        <span class="badge ${r.refundStatus === 'refunded' ? 'badge-emerald' : r.refundStatus === 'pending' ? 'badge-amber' : 'badge-danger'}">
                          ${dom.escapeHtml(r.refundStatus || 'none')}
                        </span>
                        ${r.refundId ? `<div class="mono" style="font-size:0.72rem; color:var(--text-muted); margin-top:0.2rem;">${dom.escapeHtml(r.refundId)}</div>` : ''}
                      </td>
                    </tr>
                  `).join('') : '<tr><td colspan="5" style="text-align:center; color:var(--text-secondary);">No booking refunds recorded yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </section>
        `;
      };

      const renderSupportTab = () => `
        <div class="admin-overview-split">
          <section class="surface-card admin-panel">
            <div class="admin-panel-head">
              <div>
                <h2>Support Tickets &amp; Disputes (${tickets.length})</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">Review customer issues and post resolution notes visible on player booking passes.</p>
              </div>
              <span class="badge ${openTicketCount > 0 ? 'badge-amber' : 'badge-emerald'}">${openTicketCount} Active</span>
            </div>
            <div style="display:flex; flex-direction:column; gap:0.7rem; max-height:460px; overflow:auto;">
              ${tickets.length ? tickets.map((t) => `
                <div class="surface-elevated" style="padding:0.85rem;">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.65rem; flex-wrap:wrap;">
                    <div>
                      <strong style="font-size:0.88rem;">${dom.escapeHtml(t.subject)}</strong>
                      <div class="mono" style="font-size:0.74rem; color:var(--text-muted); margin-top:0.15rem;">
                        ${dom.escapeHtml(t.userName || t.userEmail || 'Player')}${t.bookingId ? ` · Booking ${dom.escapeHtml(t.bookingId)}` : ''}
                      </div>
                    </div>
                    <div style="display:flex; gap:0.4rem; align-items:center;">
                      <select class="select" style="min-height:30px; font-size:0.76rem; width:130px;" data-ticket-status="${dom.escapeHtml(t.id)}" aria-label="Ticket status">
                        <option value="open" ${t.status === 'open' ? 'selected' : ''}>open</option>
                        <option value="investigating" ${t.status === 'investigating' ? 'selected' : ''}>investigating</option>
                        <option value="resolved" ${t.status === 'resolved' ? 'selected' : ''}>resolved</option>
                      </select>
                      <button type="button" class="btn btn-secondary btn-xs" data-edit-ticket-note="${dom.escapeHtml(t.id)}">Add Note</button>
                    </div>
                  </div>
                  <p style="font-size:0.82rem; color:var(--text-secondary); margin-top:0.4rem;">${dom.escapeHtml(t.message)}</p>
                  ${t.adminNote ? `<p style="font-size:0.78rem; color:var(--accent-primary); margin-top:0.35rem;">Admin Note: ${dom.escapeHtml(t.adminNote)}</p>` : ''}
                </div>
              `).join('') : '<div class="empty-state" style="padding:1.5rem;">No support tickets submitted.</div>'}
            </div>
          </section>

          <section class="surface-card admin-panel">
            <div class="admin-panel-head">
              <div>
                <h2>Immutable Audit Trail (${auditLogs.length})</h2>
                <p style="font-size:0.8rem; color:var(--text-secondary);">Tamper-resistant log of verification, moderation, promo, and check-in actions.</p>
              </div>
            </div>
            <div style="overflow:auto; max-height:460px;">
              <table class="admin-ledger-table">
                <thead>
                  <tr>
                    <th>Action</th>
                    <th>Actor</th>
                    <th>Target</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  ${auditLogs.length ? auditLogs.slice(0, 50).map((log) => `
                    <tr>
                      <td>
                        <strong class="mono" style="font-size:0.76rem;">${dom.escapeHtml(log.action)}</strong>
                        ${log.detail ? `<div style="font-size:0.74rem; color:var(--text-secondary);">${dom.escapeHtml(log.detail)}</div>` : ''}
                      </td>
                      <td style="font-size:0.78rem;">${dom.escapeHtml(log.actorName || log.actorId || 'System')} <span class="badge badge-neutral">${dom.escapeHtml(log.actorRole || 'system')}</span></td>
                      <td class="mono" style="font-size:0.75rem;">${dom.escapeHtml(log.targetType)} · ${dom.escapeHtml(log.targetId || '')}</td>
                      <td class="mono" style="font-size:0.72rem; color:var(--text-muted);">${dom.escapeHtml((log.createdAt || '').slice(0, 16).replace('T', ' '))}</td>
                    </tr>
                  `).join('') : '<tr><td colspan="4" style="text-align:center; color:var(--text-secondary);">No audit events recorded yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      `;

      let tabBodyHtml = '';
      if (activeTab === 'verification') tabBodyHtml = renderVerificationTab();
      else if (activeTab === 'users') tabBodyHtml = renderUsersTab();
      else if (activeTab === 'arenas') tabBodyHtml = renderArenasTab();
      else if (activeTab === 'promos') tabBodyHtml = renderPromosTab();
      else if (activeTab === 'support') tabBodyHtml = renderSupportTab();
      else tabBodyHtml = renderOverviewTab();

      rootEl.innerHTML = `
        <div class="admin-shell ${railCollapsed ? 'is-collapsed' : ''}">
          <aside class="admin-sidebar" aria-label="Website Admin Platform Navigation">
            <div class="admin-rail-head">
              <div class="admin-brand-copy">
                <span class="admin-brand-title">Platform Admin</span>
                <span class="admin-brand-sub">${dom.escapeHtml(modeLabel)}</span>
              </div>
              <button type="button" class="btn btn-ghost btn-xs" id="platform-rail-toggle" title="${railCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}" aria-label="Toggle admin sidebar">
                ${icons.ui('panelLeft', 16)}
              </button>
            </div>

            <span class="admin-rail-section-label">Platform Governance</span>
            <nav class="admin-rail-nav" role="tablist" aria-label="Website Admin Console Sections">
              ${PLATFORM_TABS.map((tab) => `
                <button
                  type="button"
                  role="tab"
                  aria-selected="${activeTab === tab.id ? 'true' : 'false'}"
                  class="admin-nav-item ${activeTab === tab.id ? 'is-active' : ''}"
                  data-platform-tab="${tab.id}"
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
                <span class="admin-nav-text">Customer Explore</span>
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
                  <button type="button" class="btn btn-secondary btn-sm" id="admin-refresh-btn">
                    ${icons.ui('refresh', 14)} Refresh Metrics
                  </button>
                </div>
              </div>
            </header>

            <div class="admin-content">
              ${tabBodyHtml}
            </div>
          </div>
        </div>
      `;

      if (preserveScroll && typeof window !== 'undefined') {
        window.scrollTo({ top: prevY, behavior: 'instant' });
      }

      rootEl.querySelector('#platform-rail-toggle')?.addEventListener('click', () => {
        railCollapsed = !railCollapsed;
        writeRailCollapsed(railCollapsed);
        rootEl.querySelector('.admin-shell')?.classList.toggle('is-collapsed', railCollapsed);
      });

      rootEl.querySelectorAll('[data-platform-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeTab = btn.getAttribute('data-platform-tab');
          paintAdmin({ preserveScroll: false });
        });
      });

      rootEl.querySelectorAll('[data-admin-jump]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeTab = btn.getAttribute('data-admin-jump');
          paintAdmin({ preserveScroll: false });
        });
      });

      rootEl.querySelector('#admin-refresh-btn')?.addEventListener('click', () => {
        paintAdmin({ preserveScroll: true });
      });

      // Owner verification button bindings (shared across Overview & Verification tab)
      rootEl.querySelectorAll('[data-verify-owner]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const ownerId = btn.getAttribute('data-verify-owner');
          try {
            await api.PlatformAdminService.reviewOwnerVerification(
              ownerId,
              { status: 'verified', note: 'Verified by Website Admin' },
              currentUser
            );
            store.bumpRevision();
            dom.showToast('Turf Owner verified! Their arenas are now live for customers.', 'success');
            paintAdmin({ preserveScroll: true });
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });
      });

      rootEl.querySelectorAll('[data-pending-owner]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const ownerId = btn.getAttribute('data-pending-owner');
          try {
            await api.PlatformAdminService.reviewOwnerVerification(
              ownerId,
              { status: 'pending', note: 'Returned to review queue by Website Admin' },
              currentUser
            );
            store.bumpRevision();
            dom.showToast('Owner moved back to pending review.', 'info');
            paintAdmin({ preserveScroll: true });
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });
      });

      rootEl.querySelectorAll('[data-reject-owner]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ownerId = btn.getAttribute('data-reject-owner');
          const owner = owners.find((o) => o.id === ownerId);
          if (owner) openRejectOwnerModal(owner, currentUser, () => paintAdmin({ preserveScroll: true }));
        });
      });

      if (activeTab === 'verification') {
        rootEl.querySelectorAll('[data-ver-filter]').forEach((btn) => {
          btn.addEventListener('click', () => {
            verStatusFilter = btn.getAttribute('data-ver-filter');
            paintAdmin({ preserveScroll: true });
          });
        });
      }

      if (activeTab === 'users') {
        rootEl.querySelector('#admin-user-search')?.addEventListener('input', (e) => {
          userQuery = e.target.value;
          paintAdmin({ preserveScroll: true });
        });
        rootEl.querySelector('#admin-user-role')?.addEventListener('change', (e) => {
          userRoleFilter = e.target.value;
          paintAdmin({ preserveScroll: true });
        });
        rootEl.querySelector('#admin-user-status')?.addEventListener('change', (e) => {
          userStatusFilter = e.target.value;
          paintAdmin({ preserveScroll: true });
        });
        rootEl.querySelectorAll('[data-toggle-user-status]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const uid = btn.getAttribute('data-toggle-user-status');
            const nextStatus = btn.getAttribute('data-next-status');
            try {
              await api.PlatformAdminService.updateUserAccountStatus(uid, nextStatus, currentUser);
              store.bumpRevision();
              dom.showToast(nextStatus === 'suspended' ? 'User account suspended.' : 'User account reactivated.', 'info');
              paintAdmin({ preserveScroll: true });
            } catch (err) {
              dom.showToast(err.message, 'error');
            }
          });
        });

        rootEl.querySelectorAll('[data-toggle-user-vip]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const uid = btn.getAttribute('data-toggle-user-vip');
            const nextVip = btn.getAttribute('data-next-vip') === '1';
            try {
              await api.PlatformAdminService.updateUserVipStatus(uid, nextVip, currentUser);
              store.bumpRevision();
              dom.showToast(nextVip ? 'Black VIP membership granted.' : 'Black VIP membership revoked.', 'success');
              paintAdmin({ preserveScroll: true });
            } catch (err) {
              dom.showToast(err.message, 'error');
            }
          });
        });
      }

      if (activeTab === 'arenas') {
        rootEl.querySelector('#admin-arena-search')?.addEventListener('input', (e) => {
          arenaQuery = e.target.value;
          paintAdmin({ preserveScroll: true });
        });
        rootEl.querySelector('#admin-arena-sport')?.addEventListener('change', (e) => {
          arenaSportFilter = e.target.value;
          paintAdmin({ preserveScroll: true });
        });
        rootEl.querySelector('#admin-arena-mod')?.addEventListener('change', (e) => {
          arenaModFilter = e.target.value;
          paintAdmin({ preserveScroll: true });
        });
        rootEl.querySelectorAll('[data-toggle-turf-mod]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const turfId = btn.getAttribute('data-toggle-turf-mod');
            const nextMod = btn.getAttribute('data-next-mod');
            try {
              await api.PlatformAdminService.setTurfModerationStatus(turfId, nextMod, currentUser);
              store.bumpRevision();
              dom.showToast(nextMod === 'suspended' ? 'Arena listing suspended from public search.' : 'Arena listing restored.', 'info');
              paintAdmin({ preserveScroll: true });
            } catch (err) {
              dom.showToast(err.message, 'error');
            }
          });
        });
      }

      if (activeTab === 'promos') {
        rootEl.querySelector('#admin-commission-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const pct = Number(rootEl.querySelector('#admin-commission-input').value);
          try {
            await api.PlatformAdminService.updateCommissionPct(pct, currentUser);
            store.bumpRevision();
            dom.showToast(`Platform commission updated to ${pct}%.`, 'success');
            paintAdmin({ preserveScroll: true });
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });

        rootEl.querySelector('#admin-add-promo-btn')?.addEventListener('click', () => {
          dom.openModal({
            title: 'Create Platform Promo Code',
            subtitle: 'Promo codes activate immediately across checkout & slot quotes.',
            compact: true,
            contentHtml: `
              <form id="create-promo-form" style="display:flex; flex-direction:column; gap:0.8rem;">
                <div class="input-group">
                  <label class="input-label" for="promo-code-fld">Promo Code</label>
                  <input id="promo-code-fld" class="input mono" required placeholder="e.g. SEASON20" style="text-transform:uppercase;" />
                </div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.65rem;">
                  <div class="input-group">
                    <label class="input-label" for="promo-type-fld">Discount Type</label>
                    <select id="promo-type-fld" class="select">
                      <option value="percent">Percent (%)</option>
                      <option value="flat">Flat INR</option>
                    </select>
                  </div>
                  <div class="input-group">
                    <label class="input-label" for="promo-val-fld">Value</label>
                    <input id="promo-val-fld" type="number" min="1" class="input mono" required value="15" />
                  </div>
                </div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.65rem;">
                  <div class="input-group">
                    <label class="input-label" for="promo-min-fld">Min Subtotal (INR)</label>
                    <input id="promo-min-fld" type="number" min="0" class="input mono" value="1000" />
                  </div>
                  <div class="input-group">
                    <label class="input-label" for="promo-max-fld">Max Discount (INR)</label>
                    <input id="promo-max-fld" type="number" min="50" class="input mono" value="500" />
                  </div>
                </div>
                <div class="input-group">
                  <label class="input-label" for="promo-limit-fld">Usage Limit (0 = Unlim.)</label>
                  <input id="promo-limit-fld" type="number" min="0" class="input mono" value="0" />
                </div>
                <div class="input-group">
                  <label class="input-label" for="promo-label-fld">Label</label>
                  <input id="promo-label-fld" class="input" placeholder="15% off weekend prime matches" />
                </div>
                <div style="display:flex; justify-content:flex-end; gap:0.5rem;">
                  <button type="button" class="btn btn-ghost btn-sm" id="promo-cancel-btn">Cancel</button>
                  <button type="submit" class="btn btn-primary btn-sm">Save Promo Code</button>
                </div>
              </form>
            `,
            onMount: (dialog) => {
              dialog.querySelector('#promo-cancel-btn').addEventListener('click', () => dom.closeModal());
              dialog.querySelector('#create-promo-form').addEventListener('submit', async (e) => {
                e.preventDefault();
                try {
                  await api.PlatformAdminService.upsertPromoCode(
                    {
                      code: dialog.querySelector('#promo-code-fld').value.trim().toUpperCase(),
                      type: dialog.querySelector('#promo-type-fld').value,
                      value: Number(dialog.querySelector('#promo-val-fld').value),
                      maxDiscount: Number(dialog.querySelector('#promo-max-fld').value || 500),
                      minSubtotal: Number(dialog.querySelector('#promo-min-fld').value || 0),
                      usageLimit: Number(dialog.querySelector('#promo-limit-fld').value || 0),
                      label: dialog.querySelector('#promo-label-fld').value.trim(),
                      active: true,
                    },
                    currentUser
                  );
                  dom.closeModal();
                  store.bumpRevision();
                  dom.showToast('Promo code saved.', 'success');
                  paintAdmin({ preserveScroll: true });
                } catch (err) {
                  dom.showToast(err.message, 'error');
                }
              });
            },
          });
        });

        rootEl.querySelectorAll('[data-delete-promo]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const code = btn.getAttribute('data-delete-promo');
            try {
              await api.PlatformAdminService.deletePromoCode(code, currentUser);
              store.bumpRevision();
              dom.showToast(`Promo code ${code} deleted.`, 'info');
              paintAdmin({ preserveScroll: true });
            } catch (err) {
              dom.showToast(err.message, 'error');
            }
          });
        });
      }

      if (activeTab === 'support') {
        rootEl.querySelectorAll('[data-ticket-status]').forEach((sel) => {
          sel.addEventListener('change', async (e) => {
            const id = sel.getAttribute('data-ticket-status');
            const status = e.target.value;
            try {
              await api.PlatformAdminService.updateSupportTicket(id, { status }, currentUser);
              dom.showToast(`Ticket updated to ${status}.`, 'success');
              paintAdmin({ preserveScroll: true });
            } catch (err) {
              dom.showToast(err.message, 'error');
            }
          });
        });

        rootEl.querySelectorAll('[data-edit-ticket-note]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-edit-ticket-note');
            const ticket = tickets.find((t) => t.id === id);
            if (!ticket) return;
            dom.openModal({
              title: `Resolution Note · ${ticket.subject}`,
              compact: true,
              contentHtml: `
                <form id="admin-ticket-note-form" style="display:flex; flex-direction:column; gap:0.8rem;">
                  <textarea id="admin-ticket-note-txt" class="input" rows="3" required placeholder="Share response visible on player's booking page...">${dom.escapeHtml(ticket.adminNote || '')}</textarea>
                  <div style="display:flex; justify-content:flex-end; gap:0.5rem;">
                    <button type="button" class="btn btn-ghost btn-sm" id="cancel-tnote-btn">Cancel</button>
                    <button type="submit" class="btn btn-primary btn-sm">Save Note</button>
                  </div>
                </form>
              `,
              onMount: (dialog) => {
                dialog.querySelector('#cancel-tnote-btn').addEventListener('click', () => dom.closeModal());
                dialog.querySelector('#admin-ticket-note-form').addEventListener('submit', async (e) => {
                  e.preventDefault();
                  try {
                    await api.PlatformAdminService.updateSupportTicket(
                      id,
                      { adminNote: dialog.querySelector('#admin-ticket-note-txt').value.trim(), status: ticket.status },
                      currentUser
                    );
                    dom.closeModal();
                    dom.showToast('Support note saved.', 'success');
                    paintAdmin({ preserveScroll: true });
                  } catch (err) {
                    dom.showToast(err.message, 'error');
                  }
                });
              },
            });
          });
        });
      }
    };

    await paintAdmin({ preserveScroll: false });
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.views = root.TurfGrid.views || {};
  root.TurfGrid.views.admin = { renderAdminView };
})(window);
