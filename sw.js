const CACHE_NAME = 'turfgrid-shell-v10';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/tokens.css',
  './css/base.css',
  './css/components.css',
  './css/views.css',
  './css/admin.css',
  './js/config.js',
  './js/utils/format.js',
  './js/utils/crypto.js',
  './js/utils/icons.js',
  './js/utils/qr.js',
  './js/utils/dom.js',
  './js/data/seed.js',
  './js/services/pricing.js',
  './js/services/storage-adapter.js',
  './js/services/auth.js',
  './js/services/api.js',
  './js/services/realtime.js',
  './js/state/store.js',
  './js/components/navbar.js',
  './js/components/turf-card.js',
  './js/components/slot-grid.js',
  './js/components/auth-modal.js',
  './js/components/split-invite-modal.js',
  './js/components/qr-scanner-modal.js',
  './js/components/checkout-modal.js',
  './js/components/charts.js',
  './js/views/explore-view.js',
  './js/views/detail-view.js',
  './js/views/bookings-view.js',
  './js/views/owner-modals.js',
  './js/views/owner-view.js',
  './js/views/admin-view.js',
  './js/views/profile-view.js',
  './js/app.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache dynamic backend API endpoints or Server-Sent Events streams
  if (url.pathname.startsWith('/api/') || url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
