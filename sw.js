// ThriftBox service worker: keeps the app itself on the phone so it opens without internet.
// When you upload a new version, change the number below so phones pick up the new files.
const VERSION = 'thriftbox-v6.1.0';
const SHELL = [
  './', './index.html', './css/app.css', './manifest.webmanifest',
  './js/start.js', './js/i18n.js', './js/app.js', './js/format.js', './js/lang-en-GB.js', './js/countries.js', './js/firebase-config.js',
  './js/lang/es.js', './js/lang/fr.js', './js/lang/ha.js', './js/lang/pt.js', './js/lang/sw.js',
  './icons/icon-192.png', './icons/icon-512.png'
];
const FIREBASE = 'https://www.gstatic.com/firebasejs/';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Firebase library files never change for a given version number: keep them for good.
  if (req.url.startsWith(FIREBASE)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  // Only handle this app's own files. Database traffic is left to Firebase.
  if (url.origin !== self.location.origin) return;

  // The information pages (get, privacy, terms and delete-data) come from the internet, not the app.
  const root = new URL('./', self.location).pathname;
  if (req.mode === 'navigate' && url.pathname !== root && url.pathname !== root + 'index.html') return;

  if (req.mode === 'navigate') {
    e.respondWith(caches.match('./index.html').then(hit => hit || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req)));
});
