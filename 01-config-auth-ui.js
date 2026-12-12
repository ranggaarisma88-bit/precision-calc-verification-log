/* ==========================================================
   E&I CAL TRACK - APPLICATION ENGINE
   SESI 1/6 : Config, Firebase Init, SHA-256, Theme, Helpers,
              Calibration Result Helpers, Toast & Dialog Modal
   ----------------------------------------------------------
   CARA GABUNG:
   1. Tempel Sesi 1 -> 2 -> 3 -> 4 -> 5 -> 6 berurutan dalam
      1 file script.js.
   2. Sesi 1 membuka IIFE, Sesi 6 menutupnya. Jangan dipisah
      menjadi beberapa tag <script>.
   ========================================================== */
(function () {
'use strict';

/* ---------- Global State ---------- */
var isSaving = false;
var isSyncingPending = false;
var lastSavedId = null;
var _duplicateGroups = {};
var _duplicateTags = [];
var _lastActivityWrite = 0;
var _realtimeUnsub = null;
var _resubTimer = null;
var _woCleared = false;

/* ---------- Firebase Init (Safe Offline Fallback) ---------- */
var db = null;
try {
    if (typeof firebase !== 'undefined') {
        if (!firebase.apps || !firebase.apps.length) {
            firebase.initializeApp({
                apiKey: "AIzaSyC9KPimvuD-1mBXOT3qj1QE6V_NZlsxAAg",
                authDomain: "cal-track-e215e.firebaseapp.com",
                projectId: "cal-track-e215e",
                storageBucket: "cal-track-e215e.firebasestorage.app",
                messagingSenderId: "278218576584",
                appId: "1:278218576584:web:5926e1667240eb507d4bfd"
            });
        }
        db = firebase.firestore();
        db.enablePersistence({ synchronizeTabs: true }).catch(function (e) {
            console.warn('Persistence error:', e);
        });
    }
} catch (e) {
    console.warn('Firebase init error:', e);
}

/* ---------- Storage Keys ---------- */
var LEGACY_ENGINEER_CODE_KEY = 'calTrack_engineerCode';
var LEGACY_VIEWER_PIN_KEY    = 'calTrack_viewerPin';
var ENGINEER_HASH_KEY        = 'calTrack_engineerHash';
var VIEWER_HASH_KEY          = 'calTrack_viewerHash';
var AUTH_SALT                = 'CalTrack_EI_SHA256_v1:';
var DEFAULT_ENGINEER_CODE    = 'C4l-Tr4ck!';
var DEFAULT_VIEWER_PIN       = '0000';
var ROLE_KEY            = 'calTrack_role';
var LOGIN_TIME_KEY      = 'calTrack_loginTime';
var CACHE_KEY           = 'calTrack_cachedData';
var CACHE_TIME_KEY      = 'calTrack_cacheTime';
var LAST_DELTA_SYNC_KEY = 'calTrack_lastDeltaSyncMs';
var LAST_FULL_SYNC_KEY  = 'calTrack_lastFullSyncMs';
var SAVE_ACK_TIMEOUT    = 8000;
var THEME_KEY           = 'calTrack_theme';
var VIEW_MODE_KEY       = 'calTrack_viewMode';
var CACHE_DURATION      = 48 * 60 * 60 * 1000;

var _rawAutoLogout = parseInt(localStorage.getItem('calTrack_autoLogout'), 10);
var AUTO_LOGOUT    = isNaN(_rawAutoLogout) ? (15 * 60 * 1000) : _rawAutoLogout;
var _rawRecentDays = parseInt(localStorage.getItem('calTrack_recentDays'), 10);
var RECENT_DAYS    = (isNaN(_rawRecentDays) || _rawRecentDays <= 0) ? 30 : _rawRecentDays;

/* ---------- UI State ---------- */
var tableVisible   = true;
var currentPage    = 1;
var rowsPerPage    = 50;
var cardPage       = 1;
var cardPerPage    = 15;
var logoutInterval = null;
var clockInterval  = null;
var sortColumn     = null;
var sortDirection  = 'asc';
var allData        = [];
var chartBulanInstance = null;
var chartWOInstance    = null;
var filterCheckboxes = {
    fWOSt: {}, fDeptPlant: {}, fSection: {},
    fSite: {}, fPeriod: {}, fStatus: {}
};
var settingMode = 'engineer';

/* ==========================================================
   SHA-256 (WebCrypto + Pure JS Fallback)
   ========================================================== */
function utf8ToBytes(str) {
    var s = String(str == null ? '' : str);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    var bytes = [];
    for (var i = 0; i < s.length; i++) {
        var c = s.charCodeAt(i);
        if (c < 0x80) {
            bytes.push(c);
        } else if (c < 0x800) {
            bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
        } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
            var c2 = s.charCodeAt(++i);
            var cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
            bytes.push(
                0xf0 | (cp >> 18),
                0x80 | ((cp >> 12) & 0x3f),
                0x80 | ((cp >> 6) & 0x3f),
                0x80 | (cp & 0x3f)
            );
        } else {
            bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
        }
    }
    return new Uint8Array(bytes);
}

function sha256PureJS(str) {
    var K = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var raw = utf8ToBytes(str);
    var origLen = raw.length;
    var bitLen = origLen * 8;
    var totalLen = Math.ceil((origLen + 9) / 64) * 64;
    var msg = new Uint8Array(totalLen);
    msg.set(raw);
    msg[origLen] = 0x80;
    var hi = Math.floor(bitLen / 0x100000000);
    var lo = bitLen >>> 0;
    msg[totalLen - 8] = (hi >>> 24) & 0xff;
    msg[totalLen - 7] = (hi >>> 16) & 0xff;
    msg[totalLen - 6] = (hi >>> 8) & 0xff;
    msg[totalLen - 5] = hi & 0xff;
    msg[totalLen - 4] = (lo >>> 24) & 0xff;
    msg[totalLen - 3] = (lo >>> 16) & 0xff;
    msg[totalLen - 2] = (lo >>> 8) & 0xff;
    msg[totalLen - 1] = lo & 0xff;
    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
    var w = new Int32Array(64);
    for (var offset = 0; offset < totalLen; offset += 64) {
        for (var i = 0; i < 16; i++) {
            var j = offset + i * 4;
            w[i] = (msg[j] << 24) | (msg[j + 1] << 16) | (msg[j + 2] << 8) | msg[j + 3];
        }
        for (var i2 = 16; i2 < 64; i2++) {
            var s0 = rotr(w[i2 - 15], 7) ^ rotr(w[i2 - 15], 18) ^ (w[i2 - 15] >>> 3);
            var s1 = rotr(w[i2 - 2], 17) ^ rotr(w[i2 - 2], 19) ^ (w[i2 - 2] >>> 10);
            w[i2] = (w[i2 - 16] + s0 + w[i2 - 7] + s1) | 0;
        }
        var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
        for (var r = 0; r < 64; r++) {
            var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
            var ch = (e & f) ^ ((~e) & g);
            var temp1 = (h + S1 + ch + K[r] + w[r]) | 0;
            var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
            var maj = (a & b) ^ (a & c) ^ (b & c);
            var temp2 = (S0 + maj) | 0;
            h = g; g = f; f = e; e = (d + temp1) | 0;
            d = c; c = b; b = a; a = (temp1 + temp2) | 0;
        }
        H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0;
        H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
        H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0;
        H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var hex = '';
    for (var k = 0; k < 8; k++) hex += ('00000000' + (H[k] >>> 0).toString(16)).slice(-8);
    return hex;
}

function sha256(str) {
    var s = String(str == null ? '' : str);
    if (window.crypto && window.crypto.subtle && typeof window.crypto.subtle.digest === 'function') {
        try {
            var bytes = utf8ToBytes(s);
            return window.crypto.subtle.digest('SHA-256', bytes).then(function (buf) {
                var arr = new Uint8Array(buf), hex = '';
                for (var i = 0; i < arr.length; i++) hex += ('0' + arr[i].toString(16)).slice(-2);
                return hex;
            }).catch(function () { return sha256PureJS(s); });
        } catch (e) { return Promise.resolve(sha256PureJS(s)); }
    }
    return Promise.resolve(sha256PureJS(s));
}

function hashSecret(raw) {
    return sha256(AUTH_SALT + String(raw == null ? '' : raw));
}

function migrateCredentials() {
    var tasks = [];
    var legacyEng = localStorage.getItem(LEGACY_ENGINEER_CODE_KEY);
    if (legacyEng) {
        tasks.push(hashSecret(legacyEng).then(function (h) {
            localStorage.setItem(ENGINEER_HASH_KEY, h);
            localStorage.removeItem(LEGACY_ENGINEER_CODE_KEY);
        }));
    } else if (!localStorage.getItem(ENGINEER_HASH_KEY)) {
        tasks.push(hashSecret(DEFAULT_ENGINEER_CODE).then(function (h) {
            localStorage.setItem(ENGINEER_HASH_KEY, h);
        }));
    }
    var legacyView = localStorage.getItem(LEGACY_VIEWER_PIN_KEY);
    if (legacyView) {
        tasks.push(hashSecret(legacyView).then(function (h) {
            localStorage.setItem(VIEWER_HASH_KEY, h);
            localStorage.removeItem(LEGACY_VIEWER_PIN_KEY);
        }));
    } else if (!localStorage.getItem(VIEWER_HASH_KEY)) {
        tasks.push(hashSecret(DEFAULT_VIEWER_PIN).then(function (h) {
            localStorage.setItem(VIEWER_HASH_KEY, h);
        }));
    }
    return Promise.all(tasks);
}
var credentialsReady = migrateCredentials();

/* ==========================================================
   SINKRON ENGINEER CODE & VIEWER PIN (FIRESTORE)
   ========================================================== */
var AUTH_COLLECTION   = 'settings';
var AUTH_DOC_ID       = 'auth';
var AUTH_SYNCED_KEY   = 'calTrack_authSyncedAt';
var AUTH_LOGIN_WAIT   = 5000;
var AUTH_SAVE_TIMEOUT = 10000;
var _authUnsub = null;
var _authSynced = false;
var _authDenied = false;
var _authRemote = null;
var _authSeeding = false;
var _authWaiters = [];

function isValidHash(h) {
    return typeof h === 'string' && /^[0-9a-f]{64}$/.test(h);
}

function authDocRef() {
    return db.collection(AUTH_COLLECTION).doc(AUTH_DOC_ID);
}

function authError(message) {
    var e = new Error(message);
    e.isAuthMessage = true;
    return e;
}

function applyRemoteAuth(data) {
    if (isValidHash(data.engineerHash)) localStorage.setItem(ENGINEER_HASH_KEY, data.engineerHash);
    if (isValidHash(data.viewerHash)) localStorage.setItem(VIEWER_HASH_KEY, data.viewerHash);
}

function settleAuthWaiters() {
    var waiters = _authWaiters;
    _authWaiters = [];
    waiters.forEach(function (done) { done(); });
}

function startAuthSync() {
    if (_authUnsub || !db) return;
    try {
        _authUnsub = authDocRef().onSnapshot({ includeMetadataChanges: true }, function (snap) {
            if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) {
                _authSynced = false;
                return;
            }
            _authDenied = false;
            _authRemote = snap.exists ? snap.data() : {};
            applyRemoteAuth(_authRemote);
            _authSynced = true;
            localStorage.setItem(AUTH_SYNCED_KEY, String(Date.now()));
            settleAuthWaiters();
            seedRemoteAuth();
        }, function (err) {
            console.warn('Auth sync error:', err);
            _authUnsub = null;
            _authSynced = false;
            _authDenied = !!err && err.code === 'permission-denied';
            settleAuthWaiters();
        });
    } catch (e) {
        console.warn('Auth sync error:', e);
        _authUnsub = null;
    }
}

function waitForAuthSync(ms) {
    if (_authSynced || !db || !navigator.onLine) return Promise.resolve();
    startAuthSync();
    if (!_authUnsub) return Promise.resolve();
    return new Promise(function (resolve) {
        var timer = null;
        function done() { clearTimeout(timer); resolve(); }
        timer = setTimeout(done, ms);
        _authWaiters.push(done);
    });
}

function seedRemoteAuth() {
    if (_authSeeding || !_authSynced || !_authRemote) return;
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    if (isValidHash(_authRemote.engineerHash) && isValidHash(_authRemote.viewerHash)) return;
    _authSeeding = true;
    Promise.all([hashSecret(DEFAULT_ENGINEER_CODE), hashSecret(DEFAULT_VIEWER_PIN)]).then(function (defaults) {
        var ref = authDocRef();
        return db.runTransaction(function (tx) {
            return tx.get(ref).then(function (snap) {
                var data = snap.exists ? snap.data() : {};
                var engLocal = localStorage.getItem(ENGINEER_HASH_KEY);
                var viewLocal = localStorage.getItem(VIEWER_HASH_KEY);
                var patch = {};
                if (!isValidHash(data.engineerHash) && isValidHash(engLocal) && engLocal !== defaults[0]) {
                    patch.engineerHash = engLocal;
                }
                if (!isValidHash(data.viewerHash) && isValidHash(viewLocal) && viewLocal !== defaults[1]) {
                    patch.viewerHash = viewLocal;
                }
                if (!Object.keys(patch).length) return;
                patch.updatedAt = firebase.firestore.FieldValue.serverTimestamp();
                tx.set(ref, patch, { merge: true });
            });
        });
    }).catch(function (e) {
        console.warn('Auth seed failed:', e);
        if (e && e.code === 'permission-denied') {
            showToast('Code/PIN not uploaded: check Firestore Rules.', 'error');
        }
    }).then(function () { _authSeeding = false; });
}

function saveRemoteSecret(mode, oldHash, newHash) {
    var isEng = mode === 'engineer';
    var ref = authDocRef();
    var write = db.runTransaction(function (tx) {
        return tx.get(ref).then(function (snap) {
            var data = snap.exists ? snap.data() : {};
            var curEng = isValidHash(data.engineerHash) ? data.engineerHash : localStorage.getItem(ENGINEER_HASH_KEY);
            var curView = isValidHash(data.viewerHash) ? data.viewerHash : localStorage.getItem(VIEWER_HASH_KEY);
            if (isEng && oldHash !== curEng) throw authError('Incorrect current code!');
            if (newHash === (isEng ? curView : curEng)) {
                throw authError('Engineer Code and Viewer PIN must be different!');
            }
            var patch = { updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
            patch[isEng ? 'engineerHash' : 'viewerHash'] = newHash;
            tx.set(ref, patch, { merge: true });
        });
    }).then(function () {
        localStorage.setItem(isEng ? ENGINEER_HASH_KEY : VIEWER_HASH_KEY, newHash);
    });
    return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
            reject(authError('No response from server. It may still be saved; try the new one before retrying.'));
        }, AUTH_SAVE_TIMEOUT);
        write.then(function () { clearTimeout(timer); resolve(); },
            function (e) { clearTimeout(timer); reject(e); });
    });
}

window.addEventListener('online', function () { startAuthSync(); });
window.addEventListener('offline', function () { _authSynced = false; });

/* ==========================================================
   THEME, VIEW MODE & ANIMATION HELPERS
   ========================================================== */
function colorWithAlpha(color, alpha) {
    var a = (typeof alpha === 'number' && isFinite(alpha)) ? Math.max(0, Math.min(1, alpha)) : 1;
    var c = String(color || '').trim();
    if (!c) return 'rgba(229, 184, 75, ' + a + ')';
    if (c.charAt(0) === '#') {
        var hex = c.slice(1);
        if (hex.length === 3) {
            hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
        } else if (hex.length === 8) {
            hex = hex.slice(0, 6);
        }
        if (/^[0-9a-fA-F]{6}$/.test(hex)) {
            var r = parseInt(hex.slice(0, 2), 16);
            var g = parseInt(hex.slice(2, 4), 16);
            var b = parseInt(hex.slice(4, 6), 16);
            return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + a + ')';
        }
    }
    var m = c.match(/^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)/i);
    if (m) return 'rgba(' + m[1] + ', ' + m[2] + ', ' + m[3] + ', ' + a + ')';
    return 'rgba(229, 184, 75, ' + a + ')';
}

function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function animateValue(id, target, suffix) {
    var el = document.getElementById(id);
    if (!el) return;
    var sfx = suffix || '';
    var to = parseInt(target, 10) || 0;
    var from = parseInt(el.dataset.lastVal !== undefined ? el.dataset.lastVal : el.textContent, 10);
    if (isNaN(from)) from = 0;
    el.dataset.lastVal = to;
    if (from === to || prefersReducedMotion()) { el.textContent = to + sfx; return; }
    if (el._animFrame) cancelAnimationFrame(el._animFrame);
    var duration = 380, start = null;
    function step(ts) {
        if (!start) start = ts;
        var p = Math.min((ts - start) / duration, 1);
        var eased = 1 - Math.pow(1 - p, 3);
        el.textContent = Math.round(from + (to - from) * eased) + sfx;
        if (p < 1) el._animFrame = requestAnimationFrame(step);
        else { el.textContent = to + sfx; el._animFrame = null; }
    }
    el._animFrame = requestAnimationFrame(step);
}

function changeTheme(theme) {
    document.body.classList.remove('theme-light', 'theme-navy', 'theme-sepia', 'theme-charcoal', 'theme-dark', 'theme-batik', 'theme-sogan');
    if (theme && theme !== 'charcoal') document.body.classList.add('theme-' + theme);
    localStorage.setItem(THEME_KEY, theme || 'charcoal');
    var metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
        var bgMap = { sogan: '#0e0806', dark: '#050506', navy: '#0b1120', sepia: '#17120c', batik: '#090b1c', charcoal: '#111215' };
        metaTheme.setAttribute('content', bgMap[theme] || '#111215');
    }
    if (typeof updateCharts === 'function') updateCharts();
}

function loadTheme() {
    var saved = localStorage.getItem(THEME_KEY);
    if (!localStorage.getItem('calTrack_defaultCharcoalV1')) {
        if (!saved || saved === 'dark') saved = 'charcoal';
        localStorage.setItem('calTrack_defaultCharcoalV1', '1');
    }
    var theme = saved || 'charcoal';
    /* Clean Daylight sudah diganti Batik Sogan: perangkat yang menyimpan "light" dipindah otomatis */
    if (theme === 'light') theme = 'sogan';
    changeTheme(theme);
    var themeSelect = document.getElementById('themeSelect');
    if (themeSelect) themeSelect.value = theme;
}

function setViewMode(mode) {
    var validMode = (mode === 'overview' || mode === 'list') ? mode : 'all';
    localStorage.setItem(VIEW_MODE_KEY, validMode);
    var ov = document.getElementById('overviewSection');
    var ins = document.getElementById('instrumentsSection');
    if (ov) ov.classList.toggle('is-hidden', validMode === 'list');
    if (ins) ins.classList.toggle('is-hidden', validMode === 'overview');
    document.querySelectorAll('#viewTabs .view-tab').forEach(function (btn) {
        btn.classList.toggle('active', btn.getAttribute('data-view') === validMode);
    });
    if (validMode !== 'list') {
        if (typeof scheduleChartRefresh === 'function') scheduleChartRefresh();
        else if (typeof updateCharts === 'function') setTimeout(function () { updateCharts(); }, 40);
    }
}

function loadViewMode() {
    var saved = localStorage.getItem(VIEW_MODE_KEY) || 'all';
    setViewMode(saved);
}

/* ==========================================================
   DATE, SANITIZE, STATUS & CALIBRATION RESULT HELPERS
   ========================================================== */
function sanitizeInput(s) {
    return s ? String(s).trim() : '';
}

function strVal(v) {
    return (v === undefined || v === null) ? '' : String(v);
}

function escHTML(s) {
    var d = document.createElement('div');
    d.textContent = (s === null || s === undefined) ? '' : String(s);
    return d.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function getPeriod(item) {
    var n = parseInt(item && item.period, 10);
    return n > 0 ? n : 12;
}

function safeTimestamp() {
    if (navigator.onLine && typeof firebase !== 'undefined' && firebase.firestore && firebase.firestore.FieldValue) {
        return firebase.firestore.FieldValue.serverTimestamp();
    }
    return new Date().toISOString();
}

function tsToMillis(val) {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    if (typeof val === 'string') { var t = Date.parse(val); return isNaN(t) ? 0 : t; }
    if (typeof val === 'object') {
        if (typeof val.toMillis === 'function') return val.toMillis();
        if (typeof val.toDate === 'function') return val.toDate().getTime();
        if (typeof val.seconds === 'number') return (val.seconds * 1000) + Math.floor((val.nanoseconds || 0) / 1000000);
        if (typeof val._seconds === 'number') return (val._seconds * 1000) + Math.floor((val._nanoseconds || 0) / 1000000);
    }
    return 0;
}

function getMaxUpdatedMillis(items) {
    var maxMs = 0;
    for (var i = 0; i < items.length; i++) {
        var ms = Math.ceil(tsToMillis(items[i].updatedAt));
        if (ms > maxMs) maxMs = ms;
    }
    return maxMs;
}

function generateOfflineId() {
    try { if (db) return db.collection('instruments').doc().id; } catch { /* abaikan */ }
    return 'tmp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
}

function cleanPayloadForFirestore(data) {
    var c = Object.assign({}, data);
    delete c.id;
    return c;
}

function parseDate(s) {
    if (!s) return '';
    if (typeof s === 'object' && (s.toDate || typeof s.seconds === 'number' || typeof s._seconds === 'number')) {
        var ms = tsToMillis(s);
        if (ms) {
            var td = new Date(ms);
            return td.getFullYear() + '-' + String(td.getMonth() + 1).padStart(2, '0') + '-' + String(td.getDate()).padStart(2, '0');
        }
        return '';
    }
    s = String(s).trim();
    if (!s) return '';
    var m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
    if (m) {
        var dd = parseInt(m[1], 10), mm = parseInt(m[2], 10), yyyy = parseInt(m[3], 10);
        if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
            var check = new Date(yyyy, mm - 1, dd);
            if (check.getFullYear() === yyyy && check.getMonth() === mm - 1 && check.getDate() === dd) {
                return m[3] + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0');
            }
        }
        return '';
    }
    var c = s.match(/^(\d{2})(\d{2})(\d{4})$/);
    if (c) {
        var dd2 = parseInt(c[1], 10), mm2 = parseInt(c[2], 10), yyyy2 = parseInt(c[3], 10);
        if (mm2 >= 1 && mm2 <= 12 && dd2 >= 1 && dd2 <= 31) {
            var check2 = new Date(yyyy2, mm2 - 1, dd2);
            if (check2.getFullYear() === yyyy2 && check2.getMonth() === mm2 - 1 && check2.getDate() === dd2) {
                return c[3] + '-' + c[2] + '-' + c[1];
            }
        }
        return '';
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        var p = s.split('-');
        var yy = parseInt(p[0], 10), mo = parseInt(p[1], 10), da = parseInt(p[2], 10);
        var checkIso = new Date(yy, mo - 1, da);
        if (checkIso.getFullYear() === yy && checkIso.getMonth() === mo - 1 && checkIso.getDate() === da) return s;
        return '';
    }
    var y1 = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
    if (y1) return buildYMD(+y1[1], +y1[2], +y1[3]);
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) {
        var d = new Date(s);
        return localDateToYMD(d);
    }
    var a = s.match(/^(\d{1,2})[ \-\/.]+([A-Za-z]{3,9})\.?[ \-\/.,]+(\d{4}|\d{2})$/);
    if (a) return buildYMD(a[3].length === 2 ? 2000 + (+a[3]) : +a[3], monthFromName(a[2]), +a[1]);
    var b = s.match(/^([A-Za-z]{3,9})\.?[ \-]+(\d{1,2})[ ,\-]+(\d{4})$/);
    if (b) return buildYMD(+b[3], monthFromName(b[1]), +b[2]);
    return '';
}

function monthFromName(name) {
    var full = ['january', 'february', 'march', 'april', 'may', 'june', 'july',
        'august', 'september', 'october', 'november', 'december'];
    var n = String(name).toLowerCase();
    for (var i = 0; i < 12; i++) {
        if (full[i].indexOf(n) === 0) return i + 1;
    }
    return 0;
}

function buildYMD(y, m, d) {
    var x = new Date(y, m - 1, d);
    if (x.getFullYear() !== y || x.getMonth() !== m - 1 || x.getDate() !== d) return '';
    return localDateToYMD(x);
}

function fmtTgl(s) {
    if (!s) return '-';
    var ymd = parseDate(s);
    if (ymd) return ymdToDMY(ymd);
    if (typeof s === 'object') return '-';
    return String(s).replace(/[<>&"']/g, '');
}

function ymdToDMY(s) {
    if (!s) return '';
    var p = String(s).split('-');
    if (p.length !== 3) return '';
    return p[2] + '/' + p[1] + '/' + p[0];
}

function ymdToLocalDate(ymd) {
    if (!ymd) return null;
    var p = String(ymd).split('-');
    if (p.length !== 3) return null;
    var d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
    return isNaN(d.getTime()) ? null : d;
}

function addMonthsClamped(dateObj, months) {
    var d = new Date(dateObj.getTime());
    var origDay = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    var maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(origDay, maxDay));
    return d;
}

function localDateToYMD(d) {
    if (!d || isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function parseItemLocalDate(e) {
    if (!e) return null;
    if (typeof e === 'object') {
        var ms = tsToMillis(e);
        if (ms) {
            var td = new Date(ms);
            return new Date(td.getFullYear(), td.getMonth(), td.getDate());
        }
        return null;
    }
    var ymd = parseDate(e);
    return ymd ? ymdToLocalDate(ymd) : null;
}

function getStatus(e) {
    if (!e) return { label: 'Pending', cls: 'status-pending' };
    try {
        var expDate = parseItemLocalDate(e);
        if (!expDate) return { label: 'Pending', cls: 'status-pending' };
        var now = new Date();
        var todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        var diff = Math.round((expDate.getTime() - todayMidnight.getTime()) / 86400000);
        if (diff < 0) return { label: 'Exp ' + Math.abs(diff) + 'd', cls: 'status-exp' };
        if (diff <= 30) return { label: 'Due ' + diff + 'd', cls: 'status-warn' };
        return { label: 'Valid ' + diff + 'd', cls: 'status-ok' };
    } catch (err) {
        return { label: 'Pending', cls: 'status-pending' };
    }
}

/* ---------- Calibration Result Helpers (Multi-Point & Linear) ---------- */
function parseNumInput(v) {
    if (v === null || v === undefined) return NaN;
    var s = String(v).trim().replace(/^(±|\+\/-)\s*/, '').replace(/,/g, '.');
    if (!s) return NaN;
    var n = Number(s);
    return isFinite(n) ? n : NaN;
}

function fmtNum(n) {
    if (!isFinite(n)) return '';
    return String(parseFloat(Number(n).toFixed(4)));
}

function parsePctInput(v) {
    if (v === null || v === undefined) return NaN;
    var s = String(v).trim();
    if (!s) return NaN;
    var m = s.match(/^([+-]?\d+(?:[.,]\d+)?)\s*%?$/);
    if (!m) return NaN;
    var n = Number(m[1].replace(/,/g, '.'));
    return isFinite(n) ? n : NaN;
}

function parseToleranceSpec(raw) {
    var s = strVal(raw).trim();
    if (!s) return null;
    var norm = s.replace(/^(±|\+\/-)\s*/, '').replace(/,/g, '.').trim();
    if (!norm) return null;

    var fixed = Number(norm);
    if (isFinite(fixed)) {
        return fixed >= 0 ? { mode: 'fixed', fixed: fixed, raw: fmtNum(fixed) } : { invalid: true };
    }

    var m = norm.match(/^((?:\d+(?:\.\d+)?|\.\d+))\s*%(?:\s*(?:of\s+)?(fs|span|rdg|reading))?(?:\s*\+\s*((?:\d+(?:\.\d+)?|\.\d+)))?$/i);
    if (m) {
        var pct = Number(m[1]);
        var kind = (m[2] || 'span').toLowerCase();
        var addFixed = m[3] ? Number(m[3]) : 0;
        if (!isFinite(pct) || pct < 0 || !isFinite(addFixed) || addFixed < 0) return { invalid: true };
        return {
            mode: (kind === 'rdg' || kind === 'reading') ? 'rdg' : 'span',
            pct: pct,
            addFixed: addFixed,
            raw: norm
        };
    }

    var m2 = norm.match(/^((?:\d+(?:\.\d+)?|\.\d+))\s*\+\s*((?:\d+(?:\.\d+)?|\.\d+))\s*%(?:\s*(?:of\s+)?(fs|span|rdg|reading))?$/i);
    if (m2) {
        var addFixed2 = Number(m2[1]);
        var pct2 = Number(m2[2]);
        var kind2 = (m2[3] || 'span').toLowerCase();
        if (!isFinite(pct2) || pct2 < 0 || !isFinite(addFixed2) || addFixed2 < 0) return { invalid: true };
        return {
            mode: (kind2 === 'rdg' || kind2 === 'reading') ? 'rdg' : 'span',
            pct: pct2,
            addFixed: addFixed2,
            raw: norm
        };
    }

    return { invalid: true };
}

function parseCalRangeText(raw) {
    var s = strVal(raw).trim();
    if (!s) return { min: '', max: '' };
    var m = s.match(/^\s*([+-]?\d+(?:[.,]\d+)?)\s*(?:to|s\/d|sd|\.\.|~|–|—|-)\s*([+-]?\d+(?:[.,]\d+)?)\s*$/i);
    if (m) return { min: m[1].replace(/,/g, '.'), max: m[2].replace(/,/g, '.') };
    var m2 = s.match(/^\s*([+-]?\d+(?:[.,]\d+)?)\s*(?:to|s\/d|sd|\.\.|~|–|—|-)\s*([+-]?\d+(?:[.,]\d+)?)\s*[a-zA-Z°%\/]+$/i);
    if (m2) return { min: m2[1].replace(/,/g, '.'), max: m2[2].replace(/,/g, '.') };
    return { min: s, max: '' };
}

function formatCalRangeText(minRaw, maxRaw) {
    var a = sanitizeInput(minRaw);
    var b = sanitizeInput(maxRaw);
    if (a && b) return a + ' to ' + b;
    return a || b || '';
}

function getItemCalPoints(item) {
    if (!item) return [];
    if (Array.isArray(item.calPoints) && item.calPoints.length > 0) return item.calPoints;
    var oldT = strVal(item.targetOut).trim();
    var oldA = strVal(item.actualOut).trim();
    if (oldT !== '' || oldA !== '') return [{ inp: '-', target: oldT, actual: oldA }];
    return [];
}

function computeCalResult(item) {
    if (!item) return { hasData: false, hasPoints: false, points: [], maxErrText: '-', tolText: '-', badgeText: '-', resultText: '-', cls: '', tooltip: '' };
    var unit = item.calUnit ? String(item.calUnit).trim() : '';
    var uSfx = unit ? (' ' + unit) : '';
    var tolSpec = parseToleranceSpec(item.tolerance);
    var hasTol = !!(tolSpec && !tolSpec.invalid);
    var rawPts = getItemCalPoints(item);

    var rParsed = parseCalRangeText(item.calRange);
    var rMin = parseNumInput(rParsed.min);
    var rMax = parseNumInput(rParsed.max);
    var hasSpan = !isNaN(rMin) && !isNaN(rMax) && rMax !== rMin;
    var span = hasSpan ? Math.abs(rMax - rMin) : NaN;

    var computedPts = [];
    var maxAbsErr = -1;
    var passCount = 0;
    var evalCount = 0;

    rawPts.forEach(function (p) {
        if (!p) return;
        var inpStr = strVal(p.inp).trim();
        var tStr = strVal(p.target).trim();
        var aStr = strVal(p.actual).trim();
        if (!inpStr && !tStr && !aStr) return;

        var tNum = parseNumInput(tStr);
        var aNum = parseNumInput(aStr);
        if ((!inpStr || inpStr === '-') && hasSpan && !isNaN(tNum)) {
            var autoPct = ((tNum - rMin) / (rMax - rMin)) * 100;
            inpStr = fmtNum(parseFloat(autoPct.toFixed(2))) + '%';
        }

        var errText = '-';
        var stText = '-';
        var stCls = '';

        if (!isNaN(tNum) && !isNaN(aNum)) {
            var diff = parseFloat((aNum - tNum).toFixed(4));
            var absDiff = Math.abs(aNum - tNum);
            if (absDiff > maxAbsErr) maxAbsErr = absDiff;
            var sign = diff > 0 ? '+' : '';
            errText = sign + fmtNum(diff) + uSfx;

            var ptTol = NaN;
            if (hasTol) {
                if (tolSpec.mode === 'fixed') {
                    ptTol = tolSpec.fixed;
                } else if (tolSpec.mode === 'span' && hasSpan) {
                    ptTol = ((tolSpec.pct / 100) * span) + tolSpec.addFixed;
                } else if (tolSpec.mode === 'rdg') {
                    ptTol = ((tolSpec.pct / 100) * Math.abs(tNum)) + tolSpec.addFixed;
                }
            }

            if (!isNaN(ptTol) && ptTol >= 0) {
                evalCount++;
                var isPass = absDiff <= (ptTol + 1e-9);
                if (isPass) { passCount++; stText = 'PASS'; stCls = 'status-ok'; }
                else { stText = 'FAIL'; stCls = 'status-exp'; }
            } else {
                stCls = 'status-pending';
            }
        }
        computedPts.push({ inp: inpStr, target: tStr, actual: aStr, errText: errText, stText: stText, stCls: stCls });
    });

    var hasPoints = computedPts.length > 0;
    var hasRange = !!(item.calRange && String(item.calRange).trim());
    var hasMeta = hasRange || hasTol || !!unit;
    var maxErrVal = maxAbsErr >= 0 ? (fmtNum(parseFloat(maxAbsErr.toFixed(4))) + uSfx) : '-';

    var tolText = '-';
    if (hasTol) {
        if (tolSpec.mode === 'fixed') {
            tolText = '±' + fmtNum(tolSpec.fixed) + uSfx;
        } else if (tolSpec.mode === 'span') {
            if (hasSpan) {
                var spanTolVal = ((tolSpec.pct / 100) * span) + tolSpec.addFixed;
                tolText = '±' + tolSpec.raw + ' (±' + fmtNum(spanTolVal) + uSfx + ')';
            } else {
                tolText = '±' + tolSpec.raw + ' (need range)';
            }
        } else {
            tolText = '±' + tolSpec.raw;
        }
    }

    var allPass = evalCount > 0 && passCount === evalCount;
    var resultText = '-';
    var badgeText = '-';
    var cls = '';
    if (evalCount > 0) {
        resultText = passCount + '/' + evalCount + (allPass ? ' PASS' : ' FAIL');
        badgeText = resultText + (maxErrVal !== '-' ? (' (' + maxErrVal + ')') : '');
        cls = allPass ? 'status-ok' : 'status-exp';
    } else if (hasPoints) {
        resultText = computedPts.length + ' PTS';
        badgeText = maxErrVal !== '-' ? (computedPts.length + ' PTS (' + maxErrVal + ')') : (computedPts.length + ' PTS');
        cls = 'status-pending';
    }

    return {
        hasData: hasPoints || hasMeta,
        hasPoints: hasPoints,
        points: computedPts,
        maxErrText: maxErrVal,
        tolText: tolText,
        resultText: resultText,
        badgeText: badgeText,
        cls: cls,
        tooltip: hasPoints ? ('Max Err: ' + maxErrVal + ' — Click to view ' + computedPts.length + ' points') : ''
    };
}

function fmtRangeTol(item) {
    var r = item && item.calRange ? String(item.calRange).trim() : '';
    var u = item && item.calUnit ? String(item.calUnit).trim() : '';
    var tolSpec = parseToleranceSpec(item && item.tolerance);
    var tolStr = '';
    if (tolSpec && !tolSpec.invalid) {
        tolStr = tolSpec.mode === 'fixed'
            ? ('±' + fmtNum(tolSpec.fixed) + (u ? (' ' + u) : ''))
            : ('±' + tolSpec.raw);
    }

    var rangeWithUnit = r;
    if (r && u) {
        var rLow = r.toLowerCase();
        var uLow = u.toLowerCase();
        var endsWithUnit = rLow === uLow || (!/^\d+$/.test(uLow) && rLow.slice(-uLow.length) === uLow);
        if (!endsWithUnit) rangeWithUnit = r + ' ' + u;
    }

    if (r && tolStr) {
        return (tolSpec && tolSpec.mode === 'fixed')
            ? (r + ' (' + tolStr + ')')
            : (rangeWithUnit + ' (' + tolStr + ')');
    }
    if (rangeWithUnit) return rangeWithUnit;
    return tolStr || u || '-';
}

function isPrinted(i) {
    var v = i.woPrinted;
    return (v === true || String(v).toLowerCase() === 'true' || v === 1 || v === '1');
}

function countWO(item) {
    var c = 0;
    if (item && item.wo && String(item.wo).trim()) {
        var wos = String(item.wo).split(/[,+\-]+/).filter(function (w) { return w.trim() !== ''; });
        c = wos.length;
    }
    if (c === 0 && item && isPrinted(item)) c = 1;
    return c;
}

function hasCalWO(item) {
    return !!(item && parseItemLocalDate(item.tglCal) && countWO(item) > 0);
}

function isRecent(item) {
    if (!item || !item.tglCal) return false;
    var recentAgo = new Date();
    recentAgo.setHours(0, 0, 0, 0);
    recentAgo.setDate(recentAgo.getDate() - RECENT_DAYS);
    var calDate = parseItemLocalDate(item.tglCal);
    return !!(calDate && !isNaN(calDate.getTime()) && calDate.getTime() >= recentAgo.getTime());
}

/* ==========================================================
   TOAST & DIALOG MODAL
   ========================================================== */
function showToast(m, type) {
    var t = document.createElement('div');
    t.className = 'toast' + (type ? ' ' + type : '');
    t.setAttribute('role', 'status');
    t.textContent = m;
    document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.remove(); }, 2800);
}

function showDialogModal(opts) {
    var existing = document.getElementById('customDialogModal');
    if (existing) {
        if (existing._close) existing._close();
        else existing.remove();
    }
    var variant = opts.variant || 'info';
    var titleColor = variant === 'danger' ? 'var(--red)' : variant === 'warn' ? 'var(--orange)' : 'var(--gold)';
    var btnBg = variant === 'danger' ? 'var(--red)' : variant === 'warn' ? 'var(--orange)' : 'var(--gold)';
    var btnTextColor = variant === 'danger' ? '#fff' : '#0b0c0e';
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay active';
    overlay.id = 'customDialogModal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.zIndex = '100001';
    var inputHtml = '';
    if (opts.input) {
        inputHtml = '<div class="modal-row" style="margin-top:8px"><div class="modal-col full">'
            + '<label for="customDialogInput">' + escHTML(opts.input.label || 'Input') + '</label>'
            + '<input type="' + (opts.input.type || 'password') + '" id="customDialogInput" '
            + (opts.input.maxLength ? 'maxlength="' + opts.input.maxLength + '" ' : '')
            + 'placeholder="' + escHTML(opts.input.placeholder || '') + '" autocomplete="off">'
            + '</div></div>'
            + '<div class="dialog-error" id="customDialogErr"></div>';
    }
    var cancelHtml = opts.cancelText === null ? '' : '<button type="button" class="btn-submit btn-secondary" id="customDialogCancel">' + escHTML(opts.cancelText || 'CANCEL') + '</button>';
    overlay.innerHTML = '<div class="modal-box modal-sm" style="border-color:' + titleColor + '">'
        + '<h3 style="color:' + titleColor + '">' + escHTML(opts.title || 'Confirm') + '</h3>'
        + '<div class="dialog-msg ' + (variant === 'danger' || variant === 'warn' ? variant : '') + '">'
        + (opts.html || escHTML(opts.message || '').replace(/\n/g, '<br>')) + '</div>'
        + inputHtml
        + '<button type="button" class="btn-submit" id="customDialogConfirm" style="background:' + btnBg + ';color:' + btnTextColor + '">'
        + escHTML(opts.confirmText || 'OK') + '</button>'
        + cancelHtml + '</div>';
    document.body.appendChild(overlay);
    var inp = overlay.querySelector('#customDialogInput');
    var errEl = overlay.querySelector('#customDialogErr');
    var btnOk = overlay.querySelector('#customDialogConfirm');
    var btnCancel = overlay.querySelector('#customDialogCancel');
    var closed = false;
    var busy = false;
    function closeDialog() {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey);
        if (overlay.parentNode) overlay.remove();
        setTimeout(function () {
            if (typeof swPendingReload !== 'undefined' && swPendingReload && !isEditingModalOpen()) {
                swPendingReload = false;
                applyPWAUpdateReload();
            }
        }, 0);
    }
    overlay._close = closeDialog;
    function handleConfirm() {
        if (closed || busy) return;
        if (opts.input && inp) {
            var val = inp.value;
            if (opts.input.expectedHash !== undefined) {
                busy = true;
                if (btnOk) btnOk.disabled = true;
                credentialsReady.then(function () { return hashSecret(val.trim()); })
                    .then(function (hashedVal) {
                        busy = false;
                        if (closed) return;
                        if (btnOk) btnOk.disabled = false;
                        if (hashedVal !== opts.input.expectedHash) {
                            if (errEl) errEl.textContent = opts.input.errorMessage || 'Wrong Code / PIN!';
                            inp.value = ''; inp.focus();
                            return;
                        }
                        closeDialog();
                        if (opts.onConfirm) opts.onConfirm(val);
                    });
                return;
            }
            if (opts.input.expectedValue !== undefined && val !== opts.input.expectedValue) {
                if (errEl) errEl.textContent = opts.input.errorMessage || 'Wrong Code / PIN!';
                inp.value = ''; inp.focus();
                return;
            }
            closeDialog();
            if (opts.onConfirm) opts.onConfirm(val);
        } else {
            closeDialog();
            if (opts.onConfirm) opts.onConfirm();
        }
    }
    function handleCancel() {
        closeDialog();
        if (opts.onCancel) opts.onCancel();
    }
    function onKey(ev) {
        if (ev.key === 'Escape') { ev.stopImmediatePropagation(); handleCancel(); }
        else if (ev.key === 'Enter' && document.activeElement === inp) { ev.preventDefault(); handleConfirm(); }
    }
    document.addEventListener('keydown', onKey);
    if (btnOk) btnOk.addEventListener('click', handleConfirm);
    if (btnCancel) btnCancel.addEventListener('click', handleCancel);
    overlay.addEventListener('click', function (ev) { if (ev.target === overlay) handleCancel(); });
    if (inp) setTimeout(function () { try { inp.focus(); } catch { /* abaikan */ } }, 50);
}

/* ====== END OF SESI 1/6 — LANJUT SESI 2/6 ====== */