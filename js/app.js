/**
 * Application Bootstrap, Session Hydration & Popup-Guarded Hash Router.
 */
(function (root) {
  'use strict';

  const turfGrid = (root.TurfGrid = root.TurfGrid || {});
  const { store, dom, auth, components, views } = turfGrid;

  function parseRoute(hash) {
    const raw = String(hash || '#/').replace(/^#/, '') || '/';
    const [pathPart, searchPart] = raw.split('?');
    const query = {};
    if (searchPart) {
      const params = new URLSearchParams(searchPart);
      params.forEach((value, key) => {
        query[key] = value;
      });
    }

    if (pathPart.startsWith('/turf/')) {
      const id = decodeURIComponent(pathPart.slice('/turf/'.length));
      return { name: 'detail', path: pathPart, params: { id }, query };
    }
    if (pathPart.startsWith('/bookings')) {
      return { name: 'bookings', path: '/bookings', params: {}, query };
    }
    if (pathPart.startsWith('/profile')) {
      return { name: 'profile', path: '/profile', params: {}, query };
    }
    if (pathPart.startsWith('/owner')) {
      return { name: 'owner', path: '/owner', params: {}, query };
    }
    if (pathPart.startsWith('/admin')) {
      return { name: 'admin', path: '/admin', params: {}, query };
    }
    if (pathPart.startsWith('/auth')) {
      return { name: 'auth', path: '/auth', params: {}, query };
    }
    return { name: 'explore', path: '/', params: {}, query };
  }

  async function renderCurrentRoute(preserveScroll) {
    const appRoot = document.getElementById('app-root');
    if (!appRoot) return;

    const route = parseRoute(window.location.hash);
    if (route.query && route.query.auth_error) {
      dom.showToast(route.query.auth_error, 'error');
      window.history.replaceState(null, '', '#/');
    }
    const currentUser = store.getState().currentUser;

    // Open minimal login popup over the active/explore backdrop for protected routes or #/auth
    if (
      route.name === 'auth' ||
      ((route.name === 'bookings' || route.name === 'profile' || route.name === 'owner' || route.name === 'admin') && !currentUser)
    ) {
      const targetPath =
        route.name === 'auth' ? (route.query.redirect || '/') : route.path;

      if (!appRoot.children.length || route.name === 'auth') {
        store.setRoute({ name: 'explore', path: '/', params: {}, query: {} });
        await components.navbar.renderNavbar();
        await views.explore.renderExploreView(appRoot);
      } else {
        await components.navbar.renderNavbar();
      }

      if (currentUser && route.name === 'auth') {
        window.location.hash = `#${targetPath.startsWith('/') ? targetPath : `/${targetPath}`}`;
        return;
      }

      const subtitleByTarget = {
        '/bookings': 'Sign in to view your passes and bookings.',
        '/profile': 'Sign in to manage your account.',
        '/owner': 'Sign in with a Turf Owner business account.',
        '/admin': 'Sign in with a Website Admin platform account.',
      };

      components.authModal.openAuthModal({
        title: route.path === '/owner' ? 'Turf Owner sign in' : route.path === '/admin' ? 'Website Admin sign in' : 'Sign in',
        subtitle: subtitleByTarget[targetPath] || 'Access your TurfGrid passes & bookings.',
        initialMode: route.query.mode || 'signin',
        onSuccess: (user) => {
          const nextHash =
            targetPath && targetPath !== '/' && targetPath !== '/auth'
              ? `#${targetPath.startsWith('/') ? targetPath : `/${targetPath}`}`
              : user.role === 'admin' && route.name === 'auth'
                ? '#/admin'
                : user.role === 'owner' && route.name === 'auth'
                  ? '#/owner'
                  : '#/';
          if (window.location.hash === nextHash) {
            renderCurrentRoute(false);
          } else {
            window.location.hash = nextHash;
          }
        },
        onDismiss: () => {
          if (route.name !== 'explore' && route.name !== 'detail') {
            window.location.hash = '#/';
          }
        },
      });
      return;
    }

    store.setRoute(route);
    await components.navbar.renderNavbar();

    try {
      if (route.name === 'detail') {
        await views.detail.renderDetailView(appRoot, route.params.id);
      } else if (route.name === 'bookings') {
        await views.bookings.renderBookingsView(appRoot);
      } else if (route.name === 'profile') {
        await views.profile.renderProfileView(appRoot, route.query);
      } else if (route.name === 'owner') {
        await views.owner.renderOwnerView(appRoot);
      } else if (route.name === 'admin') {
        await views.admin.renderAdminView(appRoot);
      } else {
        await views.explore.renderExploreView(appRoot);
      }
    } catch (err) {
      appRoot.innerHTML = `
        <div class="container page-section">
          <div class="surface-card empty-state" style="padding:2.2rem 1.5rem; max-width:540px; margin:2rem auto;">
            <h2 style="color:var(--text-primary); margin-bottom:0.4rem;">Unable to load this view</h2>
            <p style="font-size:0.9rem; color:var(--text-secondary);">${dom.escapeHtml((err && err.message) || 'Network interruption occurred. Please try again.')}</p>
            <div style="display:flex; gap:0.65rem; justify-content:center; margin-top:1.1rem;">
              <button type="button" class="btn btn-primary btn-sm" id="route-retry-btn">Retry</button>
              <a href="#/" class="btn btn-secondary btn-sm">Explore Arenas</a>
            </div>
          </div>
        </div>
      `;
      appRoot.querySelector('#route-retry-btn')?.addEventListener('click', () => renderCurrentRoute(false));
    }

    if (!preserveScroll) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }

  async function detectBackendConnection(options) {
    const opts = options || {};
    const cfg = opts.config || (root.TurfGrid && root.TurfGrid.config);
    if (!cfg) return { mode: 'local', reachable: false, attempts: 0 };

    const fetchFn = opts.fetchImpl || (typeof fetch === 'function' ? fetch : null);
    const loc = opts.location || root.location;
    const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 15000;
    const maxAttempts = Number(opts.maxAttempts) >= 1 ? Number(opts.maxAttempts) : 2;
    const retryDelayMs = opts.retryDelayMs !== undefined ? Number(opts.retryDelayMs) : 1200;
    const setTimer =
      opts.setTimeoutFn ||
      ((fn, ms) => (typeof root.setTimeout === 'function' ? root.setTimeout(fn, ms) : setTimeout(fn, ms)));
    const clearTimer =
      opts.clearTimeoutFn ||
      ((id) => (typeof root.clearTimeout === 'function' ? root.clearTimeout(id) : clearTimeout(id)));

    let reachable = false;
    let attempts = 0;

    if (cfg.resolveInitialMode() === 'api') {
      const base = cfg.getApiBaseUrl();
      if (fetchFn) {
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          attempts = attempt;
          const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timer = ctrl ? setTimer(() => ctrl.abort(), timeoutMs) : null;
          try {
            const res = await fetchFn(`${base}/api/v1/health`, {
              method: 'GET',
              cache: 'no-store',
              signal: ctrl ? ctrl.signal : undefined,
            });
            if (res && res.ok) {
              reachable = true;
              break;
            }
          } catch (_err) {
            // Transient Render cold-start wake timeout or 502/503 gateway error; retry before falling back
          } finally {
            if (timer) clearTimer(timer);
          }
          if (!reachable && attempt < maxAttempts && retryDelayMs > 0) {
            await new Promise((resolve) => setTimer(resolve, retryDelayMs));
          }
        }
      }

      const protocol = String((loc && loc.protocol) || '').toLowerCase();
      const isHostedHttp = protocol === 'http:' || protocol === 'https:';
      if (reachable || isHostedHttp) {
        cfg.setActiveMode('api');
      } else {
        cfg.setActiveMode('local');
      }
    }

    if (typeof document !== 'undefined') {
      const pill = document.getElementById('footer-connection-pill');
      if (pill) {
        pill.textContent =
          cfg.getActiveMode() === 'api' && !reachable ? 'Cloud SQLite Waking...' : cfg.getModeLabel();
      }
    }

    return {
      mode: cfg.getActiveMode(),
      reachable,
      attempts,
    };
  }

  async function bootstrap() {
    await detectBackendConnection();

    try {
      const user = await auth.getSessionUser();
      if (user) {
        store.setCurrentUser(user);
        if (typeof document !== 'undefined' && /(?:^|;\s*)tg_auth_flash=google(?:;|$)/.test(document.cookie || '')) {
          document.cookie = 'tg_auth_flash=; Path=/; Max-Age=0; SameSite=Lax';
          dom.showToast(`Welcome, ${user.name}! Signed in with Google.`, 'success');
        }
      }
    } catch (_err) {
      // Proceed cleanly as unauthenticated guest
    }

    if (root.TurfGrid.realtime && root.TurfGrid.config?.getActiveMode() === 'api') {
      root.TurfGrid.realtime.connect();
      root.TurfGrid.realtime.subscribe((eventName) => {
        if (eventName === 'connected') {
          const pill = typeof document !== 'undefined' ? document.getElementById('footer-connection-pill') : null;
          if (pill && root.TurfGrid.config) {
            pill.textContent = root.TurfGrid.config.getModeLabel();
          }
        }
        if (eventName === 'slots:changed') {
          store.bumpRevision();
          const activeRoute = store.getState().route?.name;
          if (activeRoute === 'explore' || activeRoute === 'detail' || activeRoute === 'owner' || activeRoute === 'admin') {
            renderCurrentRoute(true);
          }
        }
        if (eventName === 'notifications:changed') {
          components.navbar.renderNavbar();
        }
      });
    }

    window.addEventListener('hashchange', () => renderCurrentRoute(false));

    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        dom.closeModal();
      }
    });

    store.subscribe((state, reason) => {
      if (reason === 'theme' || reason === 'data' || reason === 'auth') {
        components.navbar.renderNavbar();
      }
      if (reason === 'vip' || (reason === 'auth' && (state.route.name === 'explore' || state.route.name === 'detail'))) {
        renderCurrentRoute(true);
      }
    });

    renderCurrentRoute(false);

    const termsBtn = document.getElementById('footer-terms-btn');
    if (termsBtn) {
      termsBtn.addEventListener('click', () => {
        dom.openModal({
          title: 'Terms of Play & Cancellation Policy',
          subtitle: 'TurfGrid Arena Booking Guidelines',
          compact: true,
          contentHtml: `
            <div style="display:grid; gap:0.85rem; font-size:0.9rem; color:var(--text-secondary); line-height:1.6;">
              <p><strong style="color:var(--text-primary);">1. Slot Reservations &amp; Check-In:</strong> Arrive 10 minutes before kickoff with your QR Booking Pass. Slots start and end strictly at the reserved clock window.</p>
              <p><strong style="color:var(--text-primary);">2. Cancellation &amp; Refunds:</strong> Customer cancellations at least 6 hours before the slot receive a full wallet or gateway refund depending on payment mode. Later cancellations may forfeit peak-hour fees per arena rules.</p>
              <p><strong style="color:var(--text-primary);">3. Arena Conduct &amp; Gear:</strong> Non-marking turf shoes or studs matching the arena surface are mandatory. Owners may refuse unsafe play without refund.</p>
              <p><strong style="color:var(--text-primary);">4. Support Escalation:</strong> Disputes regarding lighting, surface availability, or payment capture can be raised directly from <em>My Bookings &rarr; Raise Support Ticket</em>.</p>
            </div>
          `,
        });
      });
    }

    const privacyBtn = document.getElementById('footer-privacy-btn');
    if (privacyBtn) {
      privacyBtn.addEventListener('click', () => {
        dom.openModal({
          title: 'Privacy & Data Security Policy',
          subtitle: 'How TurfGrid Handles Account & Session Data',
          compact: true,
          contentHtml: `
            <div style="display:grid; gap:0.85rem; font-size:0.9rem; color:var(--text-secondary); line-height:1.6;">
              <p><strong style="color:var(--text-primary);">1. Credentials &amp; Sessions:</strong> Passwords are salted and hashed with PBKDF2-SHA512. Active login sessions are stored with revocable HttpOnly session tokens and can be revoked individually from your Profile.</p>
              <p><strong style="color:var(--text-primary);">2. Email &amp; OAuth Data:</strong> Account emails, verification OTP hashes, and optional Google profile identifiers are used solely for authentication, booking receipts, and support resolution.</p>
              <p><strong style="color:var(--text-primary);">3. Payments &amp; Media:</strong> Online checkout is processed by Razorpay when enabled; TurfGrid never stores raw card numbers or UPI PINs.</p>
              <p><strong style="color:var(--text-primary);">4. Account Requests:</strong> Email or account changes can be managed in <em>Profile</em> or escalated via our support ticket workflow.</p>
            </div>
          `,
        });
      });
    }

    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  turfGrid.detectBackendConnection = detectBackendConnection;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootstrap);
    } else {
      bootstrap();
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { detectBackendConnection };
  }
})(typeof window !== 'undefined' ? window : globalThis);
