const CACHE_NAME = 'wallet-pwa-v2.17.0';
const CORE_ASSETS = [
  './',
  './index.html',
  './storage.js',
  './freelance.js',
  './finance-pro.js',
  './search-crm.js',
  './routine.js',
  './diary.js',
  './manifest.json',
  './icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(CORE_ASSETS))
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isNav = req.mode === 'navigate';
  const isAppScript = url.pathname.endsWith('.js');
  if (isNav || isAppScript) {
    event.respondWith(
      networkWithTimeout(req, 2500)
        .then(res => {
          const copy = res.clone();
          const cacheKey = isNav ? './index.html' : req;
          caches.open(CACHE_NAME).then(c => c.put(cacheKey, copy));
          return res;
        })
        .catch(() =>
          isNav
            ? caches.match('./index.html').then(r => r || caches.match('./'))
            : caches.match(req)
        )
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(cached => {
      const fetchPromise = fetch(req).then(res => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || fetchPromise;
    })
  );
});

function networkWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req).then(res => {
      clearTimeout(timer);
      if (res && res.status === 200) resolve(res);
      else reject(new Error('bad status'));
    }).catch(err => {
      clearTimeout(timer);
      reject(err);
    });
  });
}
