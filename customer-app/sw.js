// Offline shell: app files are precached; data refreshes network-first; diagrams and fonts cache on first view.
const VERSION = 'solarmall-1.9.0';
const SHELL = ['./', './index.html', './config.js', './manifest.webmanifest', './assets/style.css', './assets/app.mjs', './assets/lib.mjs', './assets/api.mjs', './assets/pay.mjs', './assets/cookies.js',
  './assets/logo.png', './assets/solarmallgh-logo.jpg', './assets/favicon-32.png', './assets/apple-touch-icon.png', './assets/icon-192.png', './assets/icon-512.png', './assets/icon-maskable-512.png', './data/catalogue.json', './data/packages.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return; // API posts always go to the network
  const sameOrigin = url.origin === location.origin;
  const isFont = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!sameOrigin && !isFont) return;
  if (sameOrigin && (url.pathname.endsWith('.json') || url.pathname.endsWith('config.js'))) {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); return r; }).catch(() => caches.match(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: sameOrigin && url.pathname.endsWith('/') }).then(hit => hit || fetch(req).then(r => {
    if (r.ok && (isFont || url.pathname.includes('/schematics/') || SHELL.some(s => url.pathname.endsWith(s.slice(1))))) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return r;
  })));
});
