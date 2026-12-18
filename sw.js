// sw.js - Precision Calc & Verification Log
// Versi stabil: cache-first untuk aset, network-first untuk HTML
// Naikkan VERSION setiap deploy agar SW baru ter-install.
//
// PENTING: urutan & isi PRECACHE harus sama dengan <script> di index.html.
// script.js memeriksa versi API semua modul (EXPECTED_*_API) saat dimuat; bila
// salah satu modul tidak ada di cache / beda versi, script.js langsung error.
// Menambah / mengganti nama file JS => update PRECACHE DAN naikkan VERSION.

const VERSION = 'v24';                          // ← NAIKKAN SETIAP DEPLOY
const CACHE_NAME = 'precision-calc-' + VERSION;
const PRECACHE = [
    './',
    './index.html',
    // modul JS (dimuat SEBELUM script.js)
    './flow-engine.js',
    './verification-log.js',
    './sensor-math.js',
    './flow-popup.js',
    './global-dp-ui.js',
    // aplikasi utama & tambahan
    './script.js',
    './oleo-density.js',
    // panel geser Level & Displacer
    './level-slide.js',
    './level.html',
    './displacer.html',
    './tool-theme.js',
    './tool-spec.js',
    './modern-select.js',
    // aset
    './style.css',
    './manifest.json',
    './icon-192.png',
    './icon-512.png'
];
// Catatan: Jika file icon.svg benar-benar ada di folder project, Anda boleh menambahkannya ke PRECACHE.
// Catatan: cache.addAll() bersifat atomik. Satu file di PRECACHE yang 404 (salah nama / belum di-upload)
// membatalkan seluruh install SW baru, dan SW lama tetap berjalan. Pastikan semua file sudah ter-upload.

/* ==================== INSTALL ==================== */
self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            // cache: 'reload' -> lewati HTTP cache browser agar semua modul JS (API_VERSION) dan script.js
            // yang masuk precache selalu versi terbaru dari jaringan (tidak bentrok API_VERSION).
            .then(cache => cache.addAll(PRECACHE.map(url => new Request(url, { cache: 'reload' }))))
            .then(() => self.skipWaiting())
    );
});

/* ==================== ACTIVATE ==================== */
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys
                    .filter(k => k.startsWith('precision-calc-'))
                    .filter(k => k !== CACHE_NAME)
                    .map(k => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

/* ==================== FETCH ==================== */
self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;
    if (!req.url.startsWith('http')) return;

    const url = new URL(req.url);

    // 1) Navigasi HTML → network-first, fallback ke cache index
    if (req.mode === 'navigate') {
        // level.html / displacer.html (iframe) juga navigasi: simpan terpisah agar tidak menimpa index.html
        const tool = url.pathname.match(/\/(level|displacer)(\.html)?$/);
        const page = tool ? './' + tool[1] + '.html' : './index.html';
        event.respondWith(
            fetch(req)
                .then(resp => {
                    if (resp && resp.ok) {
                        const clone = resp.clone();
                        caches.open(CACHE_NAME).then(c => c.put(page, clone));
                    }
                    return resp;
                })
                .catch(() => caches.match(page))
        );
        return;
    }

    // 2) Aset same-origin → cache-first + revalidate di background
    if (url.origin === location.origin) {
        event.respondWith(
            caches.match(req).then(cached => {
                if (cached) {
                    fetch(req).then(resp => {
                        if (resp && resp.status === 200) {
                            caches.open(CACHE_NAME).then(c => c.put(req, resp));
                        }
                    }).catch(() => {});
                    return cached;
                }
                return fetch(req).then(resp => {
                    if (resp && resp.status === 200) {
                        const clone = resp.clone();
                        caches.open(CACHE_NAME).then(c => c.put(req, clone));
                    }
                    return resp;
                });
            })
        );
        return;
    }

    // 3) Third-party → network biasa
    event.respondWith(fetch(req).catch(() => caches.match(req)));
});

/* ==================== MESSAGE ==================== */
self.addEventListener('message', event => {
    if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

/* ==================== PUSH ==================== */
self.addEventListener('push', event => {
    const options = {
        body: event.data ? event.data.text() : 'Precision Calc Update',
        icon: './icon-192.png',
        badge: './icon-192.png'
    };
    event.waitUntil(
        self.registration.showNotification('Precision Calc', options)
    );
});

/* ==================== NOTIFICATION CLICK ==================== */
self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil(clients.openWindow(self.registration.scope));
});
