/**
 * Application Bootstrap, Session Hydration & Popup-Guarded Hash Router.
 */
(function (root) {
  'use strict';

  const { store, dom, auth, components, views } = root.TurfGrid;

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
    if (pathPart.startsWith('/matches')) {
      return { name: 'matches', path: '/matches', params: {}, query };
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
      } else if (route.name === 'matches') {
        await views.matches.renderMatchesView(appRoot);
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

  async function detectBackendConnection() {
    const cfg = root.TurfGrid.config;
    if (!cfg) return;
    if (cfg.resolveInitialMode() === 'api') {
      const base = cfg.getApiBaseUrl();
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? window.setTimeout(() => ctrl.abort(), 1400) : null;
      try {
        const res = await fetch(`${base}/api/v1/health`, {
          method: 'GET',
          signal: ctrl ? ctrl.signal : undefined,
        });
        if (res.ok) {
          cfg.setActiveMode('api');
        } else {
          cfg.setActiveMode('local');
        }
      } catch (_err) {
        cfg.setActiveMode('local');
      } finally {
        if (timer) window.clearTimeout(timer);
      }
    }
    const pill = document.getElementById('footer-connection-pill');
    if (pill) {
      pill.textContent = cfg.getModeLabel();
    }
  }

  async function bootstrap() {
    await detectBackendConnection();

    try {
      const user = await auth.getSessionUser();
      if (user) {
        store.setCurrentUser(user);
      }
    } catch (_err) {
      // Proceed cleanly as unauthenticated guest
    }

    if (root.TurfGrid.realtime && root.TurfGrid.config?.getActiveMode() === 'api') {
      root.TurfGrid.realtime.connect();
      root.TurfGrid.realtime.subscribe((eventName) => {
        if (eventName === 'slots:changed' || eventName === 'matches:changed') {
          store.bumpRevision();
          const activeRoute = store.getState().route?.name;
          if (activeRoute === 'explore' || activeRoute === 'detail' || activeRoute === 'matches' || activeRoute === 'owner' || activeRoute === 'admin') {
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

    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})(window);
