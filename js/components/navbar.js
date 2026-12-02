/**
 * Top Navigation Bar & Mobile Bottom Navigation Component (Authenticated Account Menu).
 */
(function (root) {
  'use strict';

  const { store, api, auth, icons, format, dom } = root.TurfGrid;

  async function renderNavbar() {
    const headerEl = document.getElementById('navbar-root');
    const mobileNavEl = document.getElementById('mobile-nav-root');
    if (!headerEl || !mobileNavEl) return;

    const state = store.getState();
    const user = state.currentUser;
    const isOwner = Boolean(user && user.role === 'owner');
    const isAdmin = Boolean(user && user.role === 'admin');
    const isCustomer = !user || user.role === 'customer' || user.role === 'player';
    const routeName = state.route.name;
    const isDark = state.theme === 'dark';

    let upcomingCount = 0;
    let savedCount = 0;
    let notifications = [];
    if (user) {
      try {
        const today = format.getTodayIso();
        const [{ bookings }, notifList, catalogRes] = await Promise.all([
          api.BookingService.listBookings(user),
          api.NotificationService ? api.NotificationService.listNotifications(user) : Promise.resolve([]),
          api.TurfService ? api.TurfService.listTurfs({ date: today }) : Promise.resolve({ favorites: [] }),
        ]);
        upcomingCount = bookings.filter((b) => b.status === 'confirmed' && b.date >= today).length;
        savedCount = Array.isArray(catalogRes?.favorites) ? catalogRes.favorites.length : 0;
        notifications = Array.isArray(notifList) ? notifList : [];
      } catch (_err) {
        upcomingCount = 0;
        savedCount = 0;
        notifications = [];
      }
    }
    const unreadCount = notifications.filter((n) => !n.isRead).length;

    const initials = user
      ? user.name
          .split(/\s+/)
          .slice(0, 2)
          .map((p) => p[0] || '')
          .join('')
          .toUpperCase()
      : '';
    const shortName = user ? user.name.split(' ')[0] : '';

    headerEl.innerHTML = `
      <div class="container nav-inner">
        <a href="#/" class="brand-link" aria-label="TurfGrid Home">
          <span class="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <rect x="2" y="4" width="20" height="16" rx="3" />
              <line x1="12" y1="4" x2="12" y2="20" />
              <circle cx="12" cy="12" r="3.5" />
            </svg>
          </span>
          <span class="brand-wordmark">Turf<span>Grid</span></span>
        </a>

        <nav class="nav-links" aria-label="Primary Navigation">
          <a href="#/" class="nav-tab ${routeName === 'explore' || routeName === 'detail' ? 'is-active' : ''}">
            ${icons.ui('compass', 15)}
            <span>Explore Arenas</span>
          </a>
          ${!isAdmin ? `
            <a href="#/matches" class="nav-tab ${routeName === 'matches' ? 'is-active' : ''}">
              ${icons.ui('flame', 15)}
              <span>Open Matches</span>
            </a>
          ` : ''}
          ${isCustomer ? `
            <a href="#/bookings" class="nav-tab ${routeName === 'bookings' ? 'is-active' : ''}">
              ${icons.ui('ticket', 15)}
              <span>My Bookings</span>
              ${upcomingCount > 0 ? `<span class="nav-count">${upcomingCount}</span>` : ''}
            </a>
          ` : ''}
          ${isOwner ? `
            <a href="#/owner" class="nav-tab ${routeName === 'owner' ? 'is-active' : ''}">
              ${icons.ui('building', 15)}
              <span>Owner Console</span>
            </a>
          ` : ''}
          ${isAdmin ? `
            <a href="#/admin" class="nav-tab ${routeName === 'admin' ? 'is-active' : ''}">
              ${icons.ui('shield', 15)}
              <span>Platform Admin</span>
            </a>
          ` : ''}
        </nav>

        <div class="nav-actions">
          ${isCustomer ? `
            <button
              type="button"
              class="vip-pill-btn ${state.vipMember ? 'is-active' : ''}"
              id="vip-toggle-btn"
              aria-pressed="${state.vipMember ? 'true' : 'false'}"
              title="Toggle TurfGrid Black VIP Membership (12% off slot rates)"
            >
              ${icons.ui('crown', 14)}
              <span>${state.vipMember ? 'Black VIP -12%' : 'Black VIP'}</span>
            </button>
          ` : ''}

          <button type="button" class="btn btn-secondary btn-sm" id="theme-toggle-btn" aria-label="Switch to ${isDark ? 'light' : 'dark'} theme">
            ${icons.ui(isDark ? 'sun' : 'moon', 15)}
            <span>${isDark ? 'Daylight' : 'Floodlit'}</span>
          </button>

          ${user ? `
            <div class="notif-menu-wrap" id="notif-menu-wrap">
              <button type="button" class="notif-bell-btn" id="notif-bell-btn" aria-label="Notifications" aria-expanded="false">
                ${icons.ui('bell', 16)}
                ${unreadCount > 0 ? `<span class="notif-count-badge" id="notif-count-badge">${unreadCount}</span>` : ''}
              </button>
              <div class="notif-dropdown" id="notif-dropdown" role="region" aria-label="Activity notifications">
                <div style="display:flex; justify-content:space-between; align-items:center; padding-bottom:0.35rem; border-bottom:1px solid var(--border-subtle);">
                  <strong style="font-size:0.84rem;">Alerts &amp; Waitlist</strong>
                  <span style="font-size:0.74rem; color:var(--text-secondary);">${notifications.length} recent</span>
                </div>
                ${
                  notifications.length
                    ? notifications
                        .slice(0, 8)
                        .map(
                          (n) => `
                        <a href="${dom.escapeHtml(n.linkHash || '#/')}" class="notif-item-card ${n.isRead ? '' : 'is-unread'}">
                          <strong style="display:block; font-size:0.8rem;">${dom.escapeHtml(n.title)}</strong>
                          <span style="display:block; font-size:0.75rem; color:var(--text-secondary); margin-top:0.15rem;">${dom.escapeHtml(n.message)}</span>
                        </a>
                      `
                        )
                        .join('')
                    : `<div style="padding:0.75rem 0.25rem; text-align:center; font-size:0.8rem; color:var(--text-secondary);">No new waitlist or match alerts yet.</div>`
                }
              </div>
            </div>

            <div class="account-menu-wrap" id="account-menu-wrap">
              <button type="button" class="account-trigger" id="account-menu-trigger" aria-expanded="false" aria-haspopup="menu">
                <span class="avatar-circle ${user.vipMember ? 'is-vip' : ''}">${dom.escapeHtml(initials)}</span>
                <span>${dom.escapeHtml(shortName)}</span>
                ${isAdmin ? '<span class="badge badge-gold" style="font-size:0.65rem; padding:0.1rem 0.4rem;">Admin</span>' : isOwner ? '<span class="badge badge-emerald" style="font-size:0.65rem; padding:0.1rem 0.4rem;">Owner</span>' : ''}
              </button>
              <div class="account-dropdown" id="account-dropdown" role="menu">
                <div class="account-dd-head">
                  <div style="font-weight:700; font-size:0.88rem;">${dom.escapeHtml(user.name)}</div>
                  <div class="mono" style="font-size:0.72rem; color:var(--text-secondary);">${dom.escapeHtml(user.email)}</div>
                </div>
                <a href="#/profile" class="account-dd-item" role="menuitem">
                  ${icons.ui('user', 15)}
                  <span>Profile &amp; Account</span>
                </a>
                ${!isAdmin ? `
                  <a href="#/profile?section=saved" class="account-dd-item" role="menuitem">
                    ${icons.ui('heart', 15, savedCount > 0)}
                    <span>Saved Arenas (${savedCount})</span>
                  </a>
                ` : ''}
                ${isCustomer ? `
                  <a href="#/bookings" class="account-dd-item" role="menuitem">
                    ${icons.ui('ticket', 15)}
                    <span>My Bookings (${upcomingCount})</span>
                  </a>
                ` : ''}
                ${isOwner ? `
                  <a href="#/owner" class="account-dd-item" role="menuitem">
                    ${icons.ui('building', 15)}
                    <span>Owner Console</span>
                  </a>
                ` : ''}
                ${isAdmin ? `
                  <a href="#/admin" class="account-dd-item" role="menuitem">
                    ${icons.ui('shield', 15)}
                    <span>Platform Admin</span>
                  </a>
                ` : ''}
                <button type="button" class="account-dd-item is-danger" id="nav-signout-btn" role="menuitem">
                  ${icons.ui('logout', 15)}
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ` : `
            <button type="button" class="btn btn-primary btn-sm" id="nav-signin-btn">
              ${icons.ui('lock', 14)}
              <span>Sign In</span>
            </button>
          `}
        </div>
      </div>
    `;

    mobileNavEl.innerHTML = `
      <a href="#/" class="mobile-nav-item ${routeName === 'explore' || routeName === 'detail' ? 'is-active' : ''}">
        ${icons.ui('compass', 18)}
        <span>Explore</span>
      </a>
      ${!isAdmin ? `
        <a href="#/matches" class="mobile-nav-item ${routeName === 'matches' ? 'is-active' : ''}">
          ${icons.ui('flame', 18)}
          <span>Matches</span>
        </a>
      ` : ''}
      ${isCustomer ? `
        <a href="#/bookings" class="mobile-nav-item ${routeName === 'bookings' ? 'is-active' : ''}">
          ${icons.ui('ticket', 18)}
          <span>Bookings${upcomingCount > 0 ? ` (${upcomingCount})` : ''}</span>
        </a>
      ` : ''}
      ${isAdmin ? `
        <a href="#/admin" class="mobile-nav-item ${routeName === 'admin' ? 'is-active' : ''}">
          ${icons.ui('shield', 18)}
          <span>Admin</span>
        </a>
        <a href="#/profile" class="mobile-nav-item ${routeName === 'profile' ? 'is-active' : ''}">
          ${icons.ui('user', 18)}
          <span>Profile</span>
        </a>
      ` : isOwner ? `
        <a href="#/owner" class="mobile-nav-item ${routeName === 'owner' ? 'is-active' : ''}">
          ${icons.ui('building', 18)}
          <span>Owner</span>
        </a>
      ` : user ? `
        <a href="#/profile" class="mobile-nav-item ${routeName === 'profile' ? 'is-active' : ''}">
          ${icons.ui('user', 18)}
          <span>Profile</span>
        </a>
      ` : `
        <button type="button" class="mobile-nav-item" id="mobile-signin-btn" style="border:0; background:transparent;">
          ${icons.ui('lock', 18)}
          <span>Sign In</span>
        </button>
      `}
    `;

    const signInBtn = headerEl.querySelector('#nav-signin-btn');
    if (signInBtn) {
      signInBtn.addEventListener('click', () => {
        root.TurfGrid.components.authModal.openAuthModal();
      });
    }

    const mobileSignInBtn = mobileNavEl.querySelector('#mobile-signin-btn');
    if (mobileSignInBtn) {
      mobileSignInBtn.addEventListener('click', () => {
        root.TurfGrid.components.authModal.openAuthModal();
      });
    }

    const vipBtn = headerEl.querySelector('#vip-toggle-btn');
    if (vipBtn) {
      vipBtn.addEventListener('click', async () => {
        if (user && (user.role === 'customer' || user.role === 'player')) {
          const updated = await auth.updateProfile(user.id, { vipMember: !state.vipMember });
          store.setCurrentUser(updated);
        } else {
          store.toggleVipMember();
        }
      });
    }

    headerEl.querySelector('#theme-toggle-btn').addEventListener('click', () => {
      store.toggleTheme();
    });

    const trigger = headerEl.querySelector('#account-menu-trigger');
    const dropdown = headerEl.querySelector('#account-dropdown');
    if (trigger && dropdown) {
      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        headerEl.querySelector('#notif-dropdown')?.classList.remove('is-open');
        const isOpen = dropdown.classList.toggle('is-open');
        trigger.setAttribute('aria-expanded', String(isOpen));
      });
      dropdown.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', () => dropdown.classList.remove('is-open'));
      });
    }

    const notifBell = headerEl.querySelector('#notif-bell-btn');
    const notifDropdown = headerEl.querySelector('#notif-dropdown');
    if (notifBell && notifDropdown) {
      notifBell.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (dropdown) dropdown.classList.remove('is-open');
        const isOpen = notifDropdown.classList.toggle('is-open');
        notifBell.setAttribute('aria-expanded', String(isOpen));
        if (isOpen && unreadCount > 0 && api.NotificationService && user) {
          try {
            await api.NotificationService.markAllRead(user);
            headerEl.querySelector('#notif-count-badge')?.remove();
          } catch (_err) {
            // ignore
          }
        }
      });
      notifDropdown.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', () => notifDropdown.classList.remove('is-open'));
      });
    }

    if (!root._tgNavDocClickBound) {
      root._tgNavDocClickBound = true;
      document.addEventListener('click', () => {
        const openDd = document.getElementById('account-dropdown');
        const openTrig = document.getElementById('account-menu-trigger');
        const openNotif = document.getElementById('notif-dropdown');
        const openNotifBtn = document.getElementById('notif-bell-btn');
        if (openDd) openDd.classList.remove('is-open');
        if (openTrig) openTrig.setAttribute('aria-expanded', 'false');
        if (openNotif) openNotif.classList.remove('is-open');
        if (openNotifBtn) openNotifBtn.setAttribute('aria-expanded', 'false');
      });
    }

    const signOutBtn = headerEl.querySelector('#nav-signout-btn');
    if (signOutBtn) {
      signOutBtn.addEventListener('click', async () => {
        await auth.signOut();
        store.setCurrentUser(null);
        dom.showToast('Signed out.', 'info');
        if (routeName === 'bookings' || routeName === 'admin' || routeName === 'owner' || routeName === 'profile') {
          window.location.hash = '#/';
        }
      });
    }
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.components = root.TurfGrid.components || {};
  root.TurfGrid.components.navbar = { renderNavbar };
})(window);
