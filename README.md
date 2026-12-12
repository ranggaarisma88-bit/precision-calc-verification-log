# E&I Cal Track — Paket Modular + PWA

## Isi paket
- `src/01-config-auth-ui.js` — konfigurasi, Firebase, autentikasi, tema, helper, UI dasar.
- `src/02-sync-offline.js` — pemindaian duplikat, sinkronisasi cloud, antrean offline.
- `src/03-filters.js` — filter, pengurutan, dan chip filter aktif.
- `src/04-dashboard-charts.js` — dashboard, grafik, dan builder opsi.
- `src/05-reminders-reports.js` — pengingat, reset, wipe data, dan laporan.
- `src/06-events-pwa-init.js` — event handler, inisialisasi, perbaikan UI, dan PWA.
- `script.js` — bundle aplikasi yang dipanggil `index.html`.
- `build.js` — gabungkan ulang enam bagian source menjadi `script.js`.
- `index.html`, `style.css`, `manifest.json`, `sw.js` — file aplikasi dan PWA.

## Build ulang
Jalankan `node build.js` dari folder ini setelah mengedit file di `src/`. Keenam bagian tetap berada dalam satu IIFE dan digabung sesuai urutan, bukan ES module terpisah, agar shared scope aplikasi tetap terjaga.

## PWA
`index.html` sudah memuat `manifest.json?v=5` dan mereferensikan `icon-192.png` serta `icon-512.png`. Kedua file ikon tersebut tidak termasuk dalam file yang diunggah pada percakapan ini; salin ikon asli ke folder yang sama sebelum deploy agar ikon aplikasi tampil.

Unggah isi folder ini ke satu direktori hosting. Runtime memuat `script.js`; file `src/` hanya untuk pengembangan/build ulang.
