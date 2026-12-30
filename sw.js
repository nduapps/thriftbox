// Drug Track service worker – keeps the app working offline. Change VERSION in every update.
const VERSION = '0.10.0';
const CACHE = 'drugtrack-' + VERSION;
// Needed to open the app.
const CORE = ['./', './index.html', './app-0100.js', './chunk-SQE76S5B.js', './styles.css', './config.js', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png'];
// Languages and the barcode scanner. If one fails to download, the app still installs.
const EXTRA = ['./chunk-ISR5BKIN.js', './chunk-PGXSXAE6.js', './chunk-HSSXJYB3.js', './chunk-S2MSMLQL.js', './chunk-PI4XUR5Y.js', './chunk-QDDZ7NOU.js', './chunk-scan090.js'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    await c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })));
    await Promise.allSettled(EXTRA.map((u) => c.add(u)));
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('drugtrack-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
const put = (key, res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); } return res; };
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url), scope = new URL(self.registration.scope).pathname;
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const page = req.mode === 'navigate';
  const isApp = url.pathname === scope || url.pathname === scope + 'index.html';
  if (page || url.pathname.endsWith('/config.js')) {
    // Latest version first (3 seconds at most on a slow connection), saved copy otherwise.
    // Only the app itself is saved as the app, never the public pages.
    const key = page ? (isApp ? './index.html' : url.pathname) : './config.js';
    const net = fetch(req).then((r) => put(key, r));
    e.respondWith(Promise.race([net, new Promise((_, no) => setTimeout(no, 3000))])
      .catch(() => caches.match(key).then((r) => r || net)));
    return;
  }
  e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => put(req, res))));
});
