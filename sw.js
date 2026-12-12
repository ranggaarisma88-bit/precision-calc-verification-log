const CACHE_NAME = 'cal-track-app-cache-v4';

const CORE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './script.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

const CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js',
  'https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore-compat.js'
];

// Helper agar response hasil redirect aman disimpan ke cache navigasi
async function toCleanResponse(resp) {
  if (!resp || !resp.redirected) return resp;
  const body = await resp.clone().blob();
  return new Response(body, {
    status: resp.status,
    statusText: resp.statusText,
    headers: resp.headers
  });
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    await Promise.allSettled([
      ...CORE_ASSETS.map(url =>
        fetch(url, { cache: 'reload' })
          .then(async resp => {
            if (resp && resp.ok) {
              const clean = await toCleanResponse(resp);
              return cache.put(url, clean);
            }
          })
          .catch(err => console.warn('[SW] Pre-cache core skip:', url, err))
      ),
      ...CDN_ASSETS.map(url =>
        fetch(url, { cache: 'default' })
          .then(resp => {
            if (resp && resp.ok) return cache.put(url, resp);
          })
          .catch(err => console.warn('[SW] Pre-cache CDN skip:', url, err))
      )
    ]);
    // JANGAN panggil self.skipWaiting() di sini agar tidak bentrok dengan script.js
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;

  // Jangan intersep sw.js atau request Firebase/Firestore
  if (
    (isSameOrigin && url.pathname.endsWith('/sw.js')) ||
    url.hostname.includes('firestore.googleapis.com') ||
    url.hostname.includes('firebaseio.com') ||
    url.hostname.includes('firebase.googleapis.com') ||
    url.hostname.includes('identitytoolkit.googleapis.com') ||
    url.hostname.includes('securetoken.googleapis.com')
  ) {
    return;
  }

  const isAppShell = req.mode === 'navigate' || (
    isSameOrigin && (
      url.pathname.endsWith('/') ||
      url.pathname.endsWith('.html') ||
      url.pathname.endsWith('.js') ||
      url.pathname.endsWith('.css') ||
      url.pathname.endsWith('manifest.json')
    )
  );

  // 1. HTML, JS, CSS, Manifest -> Network-First (timeout 4 detik)
  if (isAppShell) {
    event.respondWith((async () => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 4000) : null;
      try {
        const fetchOpts = { cache: 'no-cache' };
        if (ctrl) fetchOpts.signal = ctrl.signal;

        const resp = await fetch(req, fetchOpts);
        if (timer) clearTimeout(timer);

        if (resp && resp.ok) {
          const clean = await toCleanResponse(resp.clone());
          event.waitUntil(
            caches.open(CACHE_NAME).then(cache => cache.put(req, clean))
          );
          return resp.redirected ? toCleanResponse(resp) : resp;
        }
        return resp;
      } catch (err) {
        if (timer) clearTimeout(timer);

        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;

        if (req.mode === 'navigate') {
          return (
            (await caches.match('./index.html', { ignoreSearch: true })) ||
            (await caches.match('./', { ignoreSearch: true })) ||
            Response.error()
          );
        }
        return Response.error();
      }
    })());
    return;
  }

  // 2. Gambar, ikon, dan library CDN -> Cache-First
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(cached => {
      if (cached) return cached;
      return fetch(req).then(resp => {
        if (resp && resp.ok) {
          const clone = resp.clone();
          event.waitUntil(
            caches.open(CACHE_NAME).then(cache => cache.put(req, clone))
          );
        }
        return resp;
      }).catch(() => Response.error());
    })
  );
});

self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING' || (event.data && event.data.type === 'SKIP_WAITING')) {
    self.skipWaiting();
  }
});