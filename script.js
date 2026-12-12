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
/* ==========================================================
   SESI 2/6 : Duplicate Scanner, Cloud Sync, Offline Queue,
              Realtime Delta Sync, Auth & Session
   ========================================================== */

/* ==========================================================
   DUPLICATE SCANNER
   ========================================================== */
function findDuplicatesByTag(tag, dept, section, site, excludeId) {
    if (!tag) return [];
    var t = String(tag).trim().toLowerCase();
    var d = String(dept || '').trim().toLowerCase();
    var sec = String(section || '').trim().toLowerCase();
    var s = String(site || '').trim().toLowerCase();
    return allData.filter(function (x) {
        if (excludeId && x.id === excludeId) return false;
        var matchTag = String(x.tag || '').trim().toLowerCase() === t;
        var matchDept = String(x.deptPlant || '').trim().toLowerCase() === d;
        var matchSite = String(x.site || '').trim().toLowerCase() === s;
        var secOther = String(x.section || '').trim().toLowerCase();
        var matchSection = (sec !== '' && secOther !== '') ? (sec === secOther) : true;
        return matchTag && matchDept && matchSite && matchSection;
    });
}

function scanAllDuplicates(silent) {
    var baseGroups = {};
    allData.forEach(function (i) {
        var t = String(i.tag || '').trim().toLowerCase();
        var d = String(i.deptPlant || '').trim().toLowerCase();
        var s = String(i.site || '').trim().toLowerCase();
        if (!t) return;
        var baseKey = t + '|' + d + '|' + s;
        if (!baseGroups[baseKey]) baseGroups[baseKey] = [];
        baseGroups[baseKey].push(i);
    });
    var finalGroups = {};
    Object.keys(baseGroups).forEach(function (bKey) {
        var items = baseGroups[bKey];
        if (items.length < 2) return;
        var hasEmptySec = items.some(function (x) { return String(x.section || '').trim() === ''; });
        if (hasEmptySec) {
            finalGroups[bKey] = items;
        } else {
            var secMap = {};
            items.forEach(function (x) {
                var sec = String(x.section || '').trim().toLowerCase();
                if (!secMap[sec]) secMap[sec] = [];
                secMap[sec].push(x);
            });
            Object.keys(secMap).forEach(function (sec) {
                if (secMap[sec].length > 1) finalGroups[bKey + '|' + sec] = secMap[sec];
            });
        }
    });
    var dupKeys = Object.keys(finalGroups);
    _duplicateGroups = finalGroups;
    _duplicateTags = dupKeys;
    if (dupKeys.length === 0) {
        markDuplicatesInTable({});
        if (!silent) showToast('No duplicate entries found.', 'success');
        return 0;
    }
    var totalDup = dupKeys.reduce(function (sum, k) { return sum + (finalGroups[k].length - 1); }, 0);
    if (!silent) showToast(dupKeys.length + ' duplicate groups (' + totalDup + ' extra rows)', 'warn');
    markDuplicatesInTable(finalGroups);
    return dupKeys.length;
}

function markDuplicatesInTable(groups) {
    document.querySelectorAll('.dup-row').forEach(function (el) { el.classList.remove('dup-row'); });
    document.querySelectorAll('.dup-badge').forEach(function (el) { el.remove(); });
    if (!groups) return;
    Object.keys(groups).forEach(function (key) {
        if (groups[key].length < 2) return;
        groups[key].forEach(function (item) {
            var row = document.querySelector('tr[data-row-id="' + item.id + '"]');
            if (!row) {
                var editBtn = document.querySelector('#tabelBody button[data-edit="' + item.id + '"]');
                row = editBtn ? editBtn.closest('tr') : null;
            }
            if (row) {
                row.classList.add('dup-row');
                var tagCell = row.children[3];
                if (tagCell && !tagCell.querySelector('.dup-badge')) {
                    var b = document.createElement('span');
                    b.className = 'dup-badge';
                    b.textContent = 'DUP';
                    b.title = groups[key].length + ' entries';
                    tagCell.appendChild(b);
                }
            }
            var card = document.querySelector('.cal-card[data-card-id="' + item.id + '"]');
            if (card) {
                card.classList.add('dup-row');
                var ccTag = card.querySelector('.cc-tag');
                if (ccTag && !ccTag.querySelector('.dup-badge')) {
                    var b2 = document.createElement('span');
                    b2.className = 'dup-badge';
                    b2.textContent = 'DUP';
                    ccTag.appendChild(b2);
                }
            }
        });
    });
}

function showDuplicateWarning(tag, duplicates, onProceed, onCancel) {
    var existing = document.getElementById('modalDupWarn');
    if (existing) existing.remove();
    var list = duplicates.map(function (d) {
        return '<div class="dup-item-row"><div>'
            + '<b style="color:var(--gold)">' + escHTML(d.tag) + '</b>'
            + ' &middot; WO: ' + escHTML(d.wo || '-')
            + ' &middot; Dept: ' + escHTML(d.deptPlant || '-')
            + ' &middot; Sec: ' + escHTML(d.section || '-')
            + ' &middot; Site: ' + escHTML(d.site || '-')
            + ' &middot; Exp: ' + fmtTgl(d.tglExp)
            + '</div></div>';
    }).join('');
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay active';
    overlay.id = 'modalDupWarn';
    overlay.style.zIndex = '100000';
    overlay.innerHTML =
        '<div class="modal-box modal-sm" style="border-color:var(--orange)">'
        + '<h3 style="color:var(--orange)">DUPLICATE DETECTED</h3>'
        + '<div class="dialog-msg warn">Tag <b>"' + escHTML(tag) + '"</b> already exists <b>'
        + duplicates.length + 'x</b> in this location:</div>'
        + '<div class="dup-list-wrap" style="max-height:180px;margin-bottom:12px">' + list + '</div>'
        + '<button type="button" class="btn-submit" id="btnDupProceed" style="background:var(--orange);color:#0b0c0e">SAVE ANYWAY</button>'
        + '<button type="button" class="btn-submit btn-secondary" id="btnDupCancel">CANCEL</button>'
        + '</div>';
    document.body.appendChild(overlay);
    overlay.querySelector('#btnDupProceed').onclick = function () { overlay.remove(); if (onProceed) onProceed(); };
    overlay.querySelector('#btnDupCancel').onclick = function () { overlay.remove(); if (onCancel) onCancel(); };
    overlay.addEventListener('click', function (e) {
        if (e.target === overlay) { overlay.remove(); if (onCancel) onCancel(); }
    });
}

function showDuplicateList() {
    scanAllDuplicates(false);
    if (!_duplicateTags || _duplicateTags.length === 0) return;
    var groups = _duplicateGroups;
    var html = '<div class="dup-list-wrap">';
    _duplicateTags.forEach(function (key) {
        var items = groups[key];
        var parts = key.split('|');
        var displayKey = parts[0].toUpperCase()
            + ' (Dept: ' + (parts[1] || '-')
            + ' | Site: ' + (parts[2] || '-')
            + ' | Sec: ' + (parts[3] || '-') + ')';
        html += '<div class="dup-group-card">';
        html += '<div class="dup-group-title">' + escHTML(displayKey) + ' (' + items.length + 'x)</div>';
        items.forEach(function (i) {
            html += '<div class="dup-item-row">'
                + '<div>WO: ' + escHTML(i.wo || '-') + ' &middot; Exp: ' + fmtTgl(i.tglExp) + '</div>'
                + '<button type="button" class="btn-action" data-edit="' + escHTML(i.id) + '">Edit</button>'
                + '</div>';
        });
        html += '</div>';
    });
    html += '</div>';
    var existing = document.getElementById('modalDupList');
    if (existing) existing.remove();
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay active';
    overlay.id = 'modalDupList';
    overlay.style.zIndex = '100000';
    overlay.innerHTML =
        '<div class="modal-box">'
        + '<h3 style="color:var(--orange)">DUPLICATE LIST</h3>'
        + '<div style="font-size:11.5px;color:var(--text-muted);text-align:center;margin-bottom:10px">'
        + _duplicateTags.length + ' groups &middot; '
        + _duplicateTags.reduce(function (s, k) { return s + _duplicateGroups[k].length; }, 0) + ' rows'
        + '</div>'
        + html
        + '<button type="button" class="btn-submit btn-secondary" id="btnCloseDupList" style="margin-top:12px">CLOSE</button>'
        + '</div>';
    document.body.appendChild(overlay);
    overlay.querySelector('#btnCloseDupList').onclick = function () { overlay.remove(); };
    overlay.addEventListener('click', function (ev) {
        if (ev.target === overlay || ev.target.hasAttribute('data-edit')) overlay.remove();
    });
}

/* ==========================================================
   CLOUD SYNC, OFFLINE QUEUE & REALTIME DELTA SYNC
   ========================================================== */
function stopRealtimeSync() {
    if (_resubTimer) { clearTimeout(_resubTimer); _resubTimer = null; }
    if (_realtimeUnsub) {
        try { _realtimeUnsub(); } catch { /* abaikan */ }
        _realtimeUnsub = null;
    }
}

function updateSyncUI(status, message) {
    var dot = document.getElementById('syncDot');
    var line = document.getElementById('syncLine');
    var text = document.getElementById('syncStatusText');
    var time = document.getElementById('syncTime');
    if (!dot || !text) return;
    dot.className = 'sync-dot ' + status;
    if (line) line.className = 'sync-line ' + status;
    text.className = 'sync-status-text ' + status;
    text.textContent = message;
    if (time) {
        if (status === 'synced') {
            var ls = localStorage.getItem('lastSyncTime');
            time.textContent = ls
                ? 'Last: ' + new Date(parseInt(ls, 10)).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
                : 'Just now';
        } else if (status === 'syncing') {
            time.textContent = 'In progress...';
        } else {
            time.textContent = '';
        }
    }
}

function getPending() {
    try { return JSON.parse(localStorage.getItem('calTrack_pending')) || []; } catch (e) { return []; }
}

function savePending(p) {
    localStorage.setItem('calTrack_pending', JSON.stringify(p));
}

function addPending(type, data, id) {
    var p = getPending();
    p.push({ type: type, data: data, id: id, timestamp: Date.now() });
    savePending(p);
    updateBadges();
    showToast('Saved offline. Waiting for connection.', 'warn');
}

function processPending() {
    if (isSyncingPending || !navigator.onLine || !db) return;
    var pending = getPending();
    if (pending.length === 0) return;
    isSyncingPending = true;
    showToast('Syncing ' + pending.length + ' pending changes...', 'info');
    var chunks = [];
    for (var i = 0; i < pending.length; i += 400) chunks.push(pending.slice(i, i + 400));
    var chain = Promise.resolve();
    chunks.forEach(function (chunk) {
        chain = chain.then(function () {
            var batch = db.batch();
            chunk.forEach(function (item) {
                var ref = db.collection('instruments').doc(item.id || generateOfflineId());
                if (item.type === 'add') {
                    var addPayload = cleanPayloadForFirestore(item.data);
                    addPayload.updatedAt = safeTimestamp();
                    batch.set(ref, addPayload);
                } else if (item.type === 'update') {
                    var updPayload = cleanPayloadForFirestore(item.data);
                    updPayload.updatedAt = safeTimestamp();
                    batch.set(ref, updPayload, { merge: true });
                } else if (item.type === 'delete') {
                    batch.set(ref, { deleted: true, updatedAt: safeTimestamp() }, { merge: true });
                }
            });
            return batch.commit().then(function () {
                var sent = chunk.map(function (x) { return JSON.stringify(x); });
                savePending(getPending().filter(function (x) {
                    var at = sent.indexOf(JSON.stringify(x));
                    if (at === -1) return true;
                    sent.splice(at, 1);
                    return false;
                }));
                updateBadges();
            });
        });
    });
    chain.then(function () {
        isSyncingPending = false;
        updateBadges();
        showToast('Offline changes synced!', 'success');
        // Update lokal tanpa full read
        localStorage.setItem(LAST_DELTA_SYNC_KEY, String(Date.now()));
        if (!_realtimeUnsub) startRealtimeSync();
        processPending();
    }).catch(function (err) {
        isSyncingPending = false;
        showToast('Sync failed: ' + (err.message || err), 'error');
    });
}

function updateBadges() {
    var offlineBadge = document.getElementById('offlineBadge');
    var pendingBadge = document.getElementById('pendingBadge');
    if (!offlineBadge || !pendingBadge) return;
    var pending = getPending();
    if (!navigator.onLine) offlineBadge.classList.add('show');
    else offlineBadge.classList.remove('show');
    if (pending.length > 0) {
        pendingBadge.classList.add('show');
        pendingBadge.textContent = 'PENDING SYNC: ' + pending.length + ' changes waiting for connection';
    } else {
        pendingBadge.classList.remove('show');
    }
}

function saveToCache(data) {
    allData = data;
    try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(allData));
        localStorage.setItem(CACHE_TIME_KEY, Date.now());
        if (navigator.onLine) localStorage.setItem('lastSyncTime', Date.now());
    } catch (e) {
        console.warn('Cache save failed:', e);
    }
}

function parseCachedData(raw) {
    var arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter(function (d) { return d && d.deleted !== true; }) : [];
}

function isSameCalPoints(pa, pb) {
    var a = Array.isArray(pa) ? pa : [];
    var b = Array.isArray(pb) ? pb : [];
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
        if (strVal(a[i] && a[i].inp) !== strVal(b[i] && b[i].inp)
            || strVal(a[i] && a[i].target) !== strVal(b[i] && b[i].target)
            || strVal(a[i] && a[i].actual) !== strVal(b[i] && b[i].actual)) return false;
    }
    return true;
}

function isSameInstrumentData(a, b) {
    return (a.wo || '') === (b.wo || '')
        && isPrinted(a) === isPrinted(b)
        && (a.tag || '') === (b.tag || '')
        && (a.deptPlant || '') === (b.deptPlant || '')
        && (a.section || '') === (b.section || '')
        && (a.site || '') === (b.site || '')
        && Number(a.period || 12) === Number(b.period || 12)
        && (a.tglCal || '') === (b.tglCal || '')
        && (a.tglExp || '') === (b.tglExp || '')
        && (a.ket || '') === (b.ket || '')
        && (a.repairCal || '') === (b.repairCal || '')
        && strVal(a.calRange) === strVal(b.calRange)
        && strVal(a.calUnit) === strVal(b.calUnit)
        && strVal(a.tolerance) === strVal(b.tolerance)
        && isSameCalPoints(a.calPoints, b.calPoints);
}

function mergeDeltaDocs(snap) {
    var indexById = {};
    for (var i = 0; i < allData.length; i++) indexById[allData[i].id] = i;
    var maxMs = parseInt(localStorage.getItem(LAST_DELTA_SYNC_KEY), 10) || 0;
    var changedCount = 0;
    var visualCount = 0;

    function removeDoc(id) {
        if (Object.prototype.hasOwnProperty.call(indexById, id)) {
            allData[indexById[id]] = null;
            delete indexById[id];
            changedCount++;
            visualCount++;
        }
    }

    function applyDoc(doc) {
        var d = doc.data();
        d.id = doc.id;
        var ms = Math.ceil(tsToMillis(d.updatedAt));
        if (ms > maxMs) maxMs = ms;
        if (d.deleted === true) { removeDoc(d.id); return; }
        if (Object.prototype.hasOwnProperty.call(indexById, d.id)) {
            var idx = indexById[d.id];
            if (!isSameInstrumentData(allData[idx], d)) visualCount++;
            allData[idx] = d;
        } else {
            indexById[d.id] = allData.length;
            allData.push(d);
            visualCount++;
        }
        changedCount++;
    }

    var changes = typeof snap.docChanges === 'function' ? snap.docChanges() : null;
    if (changes) {
        for (var c = 0; c < changes.length; c++) {
            var ch = changes[c];
            if (ch.type !== 'removed' && ch.doc.metadata && ch.doc.metadata.hasPendingWrites) continue;
            if (ch.type === 'added' || ch.type === 'modified') applyDoc(ch.doc);
            else if (ch.type === 'removed') removeDoc(ch.doc.id);
        }
    } else {
        snap.forEach(applyDoc);
    }

    allData = allData.filter(function (x) { return x !== null; });
    if (maxMs > 0) localStorage.setItem(LAST_DELTA_SYNC_KEY, String(maxMs));
    return { changedCount: changedCount, visualCount: visualCount };
}

function startRealtimeSync() {
    stopRealtimeSync();
    if (!navigator.onLine || !db || !localStorage.getItem(ROLE_KEY)) return;
    var lastDeltaMs = parseInt(localStorage.getItem(LAST_DELTA_SYNC_KEY), 10) || 0;
    if (!lastDeltaMs) {
        lastDeltaMs = getMaxUpdatedMillis(allData);
        if (lastDeltaMs > 0) {
            localStorage.setItem(LAST_DELTA_SYNC_KEY, String(lastDeltaMs));
        } else {
            refreshFromServer(true);
            return;
        }
    }
    var cursor = (firebase.firestore.Timestamp && typeof firebase.firestore.Timestamp.fromMillis === 'function')
        ? firebase.firestore.Timestamp.fromMillis(lastDeltaMs)
        : new Date(lastDeltaMs);

    _realtimeUnsub = db.collection('instruments')
        .where('updatedAt', '>', cursor)
        .onSnapshot(function (snap) {
            var changes = typeof snap.docChanges === 'function' ? snap.docChanges() : [];
            if (snap.empty && changes.length === 0) {
                localStorage.setItem(CACHE_TIME_KEY, Date.now());
                localStorage.setItem('lastSyncTime', Date.now());
                updateSyncUI('synced', 'Live - ' + allData.length + ' data');
                return;
            }
            var res = mergeDeltaDocs(snap);
            if (res.changedCount > 0) saveToCache(allData);
            updateSyncUI('synced', 'Live - ' + allData.length + ' data');
            if (res.visualCount > 0) {
                renderAll();
                if (!document.querySelector('#modalForm.active')) loadDropdownOptions();
                setTimeout(function () { scanAllDuplicates(true); }, 300);
            }
            var newCursor = parseInt(localStorage.getItem(LAST_DELTA_SYNC_KEY), 10) || 0;
            if (newCursor > lastDeltaMs) {
                lastDeltaMs = newCursor;
                // Listener tetap hidup — resubscribe berkala tiap 1 jam untuk reset snapshot memory
                var _nowMs = Date.now();
                if (!window._lastResubAt) window._lastResubAt = _nowMs;
                if (_nowMs - window._lastResubAt > 3600000) {
                    window._lastResubAt = _nowMs;
                    if (_resubTimer) clearTimeout(_resubTimer);
                    _resubTimer = setTimeout(function () {
                        _resubTimer = null;
                        startRealtimeSync();
                    }, 2000);
                }
            }
        }, function (err) {
            console.warn('Realtime sync error:', err);
            stopRealtimeSync();
            updateSyncUI('synced', 'Cached - ' + allData.length + ' data');
        });
}

function showTableSkeleton() {
    var skCols = localStorage.getItem(ROLE_KEY) === 'admin' ? 16 : 15;
    var tb = document.getElementById('tabelBody');
    if (tb) {
        var skRows = '';
        for (var r = 0; r < 6; r++) {
            skRows += '<tr><td colspan="' + skCols + '">'
                + '<div class="skeleton-bar" style="width:' + (80 + ((r * 7) % 20)) + '%;margin:4px auto"></div>'
                + '</td></tr>';
        }
        tb.innerHTML = skRows;
    }
    var cv = document.getElementById('cardView');
    if (cv) {
        var skCards = '';
        for (var c = 0; c < 3; c++) {
            skCards += '<div class="cal-card" style="padding:16px">'
                + '<div class="skeleton-bar" style="width:40%;margin-bottom:10px"></div>'
                + '<div class="skeleton-bar" style="width:90%"></div></div>';
        }
        cv.innerHTML = skCards;
    }
}

function loadData(forceRefresh) {
    processPending();
    updateSyncUI('syncing', 'Loading...');
    var cached = localStorage.getItem(CACHE_KEY);
    var cachedTime = localStorage.getItem(CACHE_TIME_KEY);
    var cacheAge = cachedTime ? (Date.now() - parseInt(cachedTime, 10)) : Infinity;

    var fullSyncAge = Date.now() - (parseInt(localStorage.getItem(LAST_FULL_SYNC_KEY), 10) || 0);
    var canFetch = navigator.onLine && db;

    if (cached && !forceRefresh && cacheAge < CACHE_DURATION && (!canFetch || fullSyncAge < CACHE_DURATION)) {
        try {
            allData = parseCachedData(cached);
            updateSyncUI(navigator.onLine ? 'synced' : 'offline',
                (navigator.onLine ? 'Cached - ' : 'Offline - ') + allData.length + ' data');
            renderAll();
            loadDropdownOptions();
            setTimeout(function () {
                scanAllDuplicates(true);
                cekReminderExpiredWO();
                startRealtimeSync();
            }, 400);
            return;
        } catch { /* abaikan */ }
    }

    if (!navigator.onLine || !db) {
        if (cached) {
            try {
                allData = parseCachedData(cached);
                updateSyncUI('offline', 'Offline - ' + allData.length + ' cached');
                renderAll();
                loadDropdownOptions();
                setTimeout(function () {
                    scanAllDuplicates(true);
                    cekReminderExpiredWO();
                }, 1000);
            } catch (e) {
                allData = [];
                updateSyncUI('offline', 'No cache');
                renderAll();
            }
        } else {
            allData = [];
            updateSyncUI('offline', 'No cache');
            renderAll();
        }
        return;
    }

    if (cached && !forceRefresh) {
        try {
            allData = parseCachedData(cached);
            renderAll();
            loadDropdownOptions();
        } catch { /* abaikan */ }
    } else {
        showTableSkeleton();
    }

    db.collection('instruments').orderBy('tglExp').get({ source: 'default' }).then(function (snap) {
        var rawDocs = [];
        snap.forEach(function (doc) {
            var d = doc.data();
            d.id = doc.id;
            rawDocs.push(d);
        });
        var newData = rawDocs.filter(function (d) { return d.deleted !== true; });
        if (snap.metadata && snap.metadata.fromCache) {
            if (localStorage.getItem(CACHE_KEY)) throw new Error('Server unreachable');
            allData = newData;
            updateSyncUI('offline', 'Offline - ' + allData.length + ' cached');
            renderAll();
            loadDropdownOptions();
            return;
        }
        var maxMs = getMaxUpdatedMillis(rawDocs);
        localStorage.setItem(LAST_DELTA_SYNC_KEY, String(maxMs > 0 ? maxMs : Date.now()));
        localStorage.setItem(LAST_FULL_SYNC_KEY, String(Date.now()));
        saveToCache(newData);
        updateSyncUI('synced', 'Live - ' + allData.length + ' data');
        renderAll();
        loadDropdownOptions();
        startRealtimeSync();
        setTimeout(function () {
            scanAllDuplicates(true);
            cekReminderExpiredWO();
        }, 1200);
    }).catch(function (err) {
        console.warn('Load failed:', err);
        var list = null;
        try {
            var latest = localStorage.getItem(CACHE_KEY);
            if (latest) list = parseCachedData(latest);
        } catch { /* abaikan */ }
        allData = list || [];
        updateSyncUI('offline', list ? 'Server error - ' + list.length + ' cached' : 'Server error - no data');
        renderAll();
        loadDropdownOptions();
        if (list) startRealtimeSync();
        else showToast('Could not load data. Press Refresh to retry.', 'error');
    });
}

function refreshFromServer(silent) {
    if (!navigator.onLine || !db) {
        if (!silent) showToast('Offline mode: using cached data.', 'warn');
        return;
    }
    updateSyncUI('syncing', 'Syncing...');
    db.collection('instruments').orderBy('tglExp').get({ source: 'server' }).then(function (snap) {
        var rawDocs = [];
        snap.forEach(function (doc) {
            var d = doc.data();
            d.id = doc.id;
            rawDocs.push(d);
        });
        var maxMs = getMaxUpdatedMillis(rawDocs);
        var newData = rawDocs.filter(function (d) { return d.deleted !== true; });
        localStorage.setItem(LAST_DELTA_SYNC_KEY, String(maxMs > 0 ? maxMs : Date.now()));
        localStorage.setItem(LAST_FULL_SYNC_KEY, String(Date.now()));
        saveToCache(newData);
        updateSyncUI('synced', 'Live - ' + allData.length + ' data');
        renderAll();
        loadDropdownOptions();
        startRealtimeSync();
        setTimeout(function () {
            scanAllDuplicates(true);
            cekReminderExpiredWO();
        }, 1200);
        if (!silent) showToast('Synced successfully (' + allData.length + ' data)', 'success');
    }).catch(function (err) {
        updateSyncUI('synced', 'Cached - ' + allData.length + ' data');
        if (!silent) showToast('Sync failed: ' + (err.message || err), 'error');
    });
}

/* ==========================================================
   AUTH & SESSION (SHA-256)
   ========================================================== */
var _loginBusy = false;

function doLogin() {
    var inputEl = document.getElementById('codeInput');
    var errorEl = document.getElementById('loginError');
    if (!inputEl || !errorEl || _loginBusy) return;
    var input = inputEl.value.trim();
    function showError(text) {
        errorEl.style.display = 'block';
        errorEl.textContent = text;
    }
    if (!input) {
        showError('Please enter your code or PIN');
        return;
    }
    var btn = document.getElementById('btnLogin');
    _loginBusy = true;
    if (btn) btn.disabled = true;
    if (db && navigator.onLine && !_authSynced) showError('Verifying...');
    function unlock() {
        _loginBusy = false;
        if (btn) btn.disabled = false;
    }
    credentialsReady.then(function () {
        return waitForAuthSync(AUTH_LOGIN_WAIT);
    }).then(function () {
        return Promise.all([hashSecret(input), hashSecret(DEFAULT_ENGINEER_CODE), hashSecret(DEFAULT_VIEWER_PIN)]);
    }).then(function (hashes) {
        unlock();
        var inputHash = hashes[0];
        var role = '';
        if (inputHash === localStorage.getItem(ENGINEER_HASH_KEY)) role = 'admin';
        else if (/^\d{4}$/.test(input) && inputHash === localStorage.getItem(VIEWER_HASH_KEY)) role = 'viewer';
        if (!role) {
            showError('Wrong Code or PIN! Try again.');
            inputEl.value = '';
            inputEl.focus();
            return;
        }
        var isDefault = inputHash === hashes[1] || inputHash === hashes[2];
        if (isDefault && !_authDenied && !localStorage.getItem(AUTH_SYNCED_KEY)) {
            showError('First login on this device needs an internet connection.');
            return;
        }
        errorEl.style.display = 'none';
        inputEl.value = '';
        setSession(role);
        if (_authDenied) showToast('Code/PIN sync blocked by Firestore Rules. Using this device copy.', 'error');
    }).catch(function (e) {
        unlock();
        console.warn('Login error:', e);
        showError('Login failed. Please try again.');
    });
}

function setSession(r) {
    var now = Date.now();
    _lastActivityWrite = now;
    localStorage.setItem(ROLE_KEY, r);
    localStorage.setItem(LOGIN_TIME_KEY, now);
    seedRemoteAuth();
    var ls = document.getElementById('loginScreen');
    var ma = document.getElementById('mainApp');
    if (!ls || !ma) return;
    ls.style.display = 'none';
    ma.style.display = 'block';
    var b = document.getElementById('userBadge');
    if (b) {
        b.textContent = r === 'admin' ? 'ENGINEER' : 'VIEWER';
        b.classList.remove('admin', 'viewer');
        b.classList.add('user-badge-mini', r);
    }
    var isAdmin = (r === 'admin');
    ['btnTambah', 'btnCekDup'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.style.display = isAdmin ? '' : 'none';
    });
    /* Tombol Settings tampil untuk semua role (viewer hanya mendapat pengaturan Theme) */
    var bs = document.getElementById('btnSettings');
    if (bs) {
        bs.style.display = '';
        /* Engineer: ikon gear (Settings). Viewer: ikon tema "contrast" monokrom,
           pakai currentColor supaya otomatis ikut warna semua tema. */
        if (!bs._gearHTML) bs._gearHTML = bs.innerHTML;
        if (isAdmin) {
            bs.innerHTML = bs._gearHTML;
            bs.title = 'Settings';
            bs.setAttribute('aria-label', 'Settings');
        } else {
            bs.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>';
            bs.title = 'Theme';
            bs.setAttribute('aria-label', 'Theme');
        }
    }
    ['btnImport', 'btnBackupCSV'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    var br = document.getElementById('btnResetSettings');
    if (br) br.style.display = isAdmin ? '' : 'none';
    var th = document.getElementById('thAksi');
    if (th) th.style.display = isAdmin ? '' : 'none';
    var al = document.getElementById('autoLogoutSelect');
    if (al) al.value = (AUTO_LOGOUT / 60000);
    var rd = document.getElementById('recentDaysSelect');
    if (rd) rd.value = RECENT_DAYS;
    loadViewMode();
    startLogoutTimer();
    startClock();
    updateCloudStatus();
    loadData();
}

function doLogout() {
    stopRealtimeSync();
    localStorage.removeItem(ROLE_KEY);
    var ls = document.getElementById('loginScreen');
    var ma = document.getElementById('mainApp');
    if (ls) ls.style.display = 'flex';
    if (ma) ma.style.display = 'none';
    var ci = document.getElementById('codeInput');
    if (ci) ci.value = '';
    var dlg = document.getElementById('customDialogModal');
    if (dlg && dlg._close) dlg._close();
    document.querySelectorAll('#modalDupWarn, #modalDupList, .custom-reminder-toast')
        .forEach(function (el) { el.remove(); });
    document.querySelectorAll('.modal-overlay.active')
        .forEach(function (el) { el.classList.remove('active'); });
    stopClock();
    if (logoutInterval) { clearInterval(logoutInterval); logoutInterval = null; }
    var sjb = document.getElementById('searchJumpBubble');
    if (sjb) sjb.classList.remove('show', 'is-empty');
    var fst = document.getElementById('fSearchTag');
    if (fst) fst.value = '';
}

function checkSession() {
    var r = localStorage.getItem(ROLE_KEY);
    var t = localStorage.getItem(LOGIN_TIME_KEY);
    if (!r || !t) { doLogout(); return; }
    if (AUTO_LOGOUT > 0 && Date.now() - parseInt(t, 10) > AUTO_LOGOUT) {
        doLogout();
        showToast('Session expired due to inactivity.', 'warn');
        return;
    }
    setSession(r);
}

function isSessionExpired() {
    var t = parseInt(localStorage.getItem(LOGIN_TIME_KEY), 10);
    return AUTO_LOGOUT > 0 && !!t && Date.now() - t > AUTO_LOGOUT;
}

function resetLogoutTimer() {
    if (!localStorage.getItem(ROLE_KEY)) return;
    if (isSessionExpired()) {
        doLogout();
        showToast('Session expired due to inactivity.', 'warn');
        return;
    }
    var now = Date.now();
    if (now - _lastActivityWrite < 5000) return;
    _lastActivityWrite = now;
    localStorage.setItem(LOGIN_TIME_KEY, now);
}

['click', 'keypress', 'scroll', 'touchstart', 'input', 'change'].forEach(function (evt) {
    document.addEventListener(evt, resetLogoutTimer, { capture: true, passive: true });
});

window.addEventListener('storage', function (e) {
    if (e.key !== ROLE_KEY) return;
    if (!e.newValue) doLogout();
    else if (e.oldValue && e.oldValue !== e.newValue) setSession(e.newValue);
});

function startLogoutTimer() {
    if (logoutInterval) clearInterval(logoutInterval);
    logoutInterval = setInterval(function () {
        var t = localStorage.getItem(LOGIN_TIME_KEY);
        if (!t || AUTO_LOGOUT <= 0) return;
        if (Date.now() - parseInt(t, 10) > AUTO_LOGOUT) {
            doLogout();
            showToast('Session expired.', 'warn');
        }
    }, 30000);
}

function startClock() {
    if (clockInterval) clearInterval(clockInterval);
    tickClock();
    clockInterval = setInterval(tickClock, 1000);
}

function stopClock() {
    if (clockInterval) { clearInterval(clockInterval); clockInterval = null; }
}

function tickClock() {
    var el = document.getElementById('hdrTime');
    if (el) el.textContent = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function ubahAutoLogout(val) {
    var parsed = parseInt(val, 10);
    AUTO_LOGOUT = isNaN(parsed) ? (15 * 60 * 1000) : (parsed * 60 * 1000);
    localStorage.setItem('calTrack_autoLogout', AUTO_LOGOUT);
    showToast(AUTO_LOGOUT === 0 ? 'Auto logout disabled' : ('Auto logout set to ' + parsed + ' minutes'), 'success');
    startLogoutTimer();
}

function ubahRecentDays(val) {
    RECENT_DAYS = parseInt(val, 10) || 30;
    localStorage.setItem('calTrack_recentDays', RECENT_DAYS);
    showToast('Recent period set to ' + RECENT_DAYS + ' days', 'success');
    renderAll();
}

function updateCloudStatus() { updateBadges(); }

window.addEventListener('online', function () {
    showToast('Back online - syncing...', 'info');
    processPending();
    startRealtimeSync();
});

window.addEventListener('offline', function () {
    stopRealtimeSync();
    updateSyncUI('offline', 'Offline - ' + allData.length + ' cached');
    showToast('Offline - local mode active', 'warn');
});

document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !localStorage.getItem(ROLE_KEY)) return;
    if (isSessionExpired()) { resetLogoutTimer(); return; }
    processPending();
    if (!_realtimeUnsub) startRealtimeSync();
});

setInterval(updateCloudStatus, 5000);

/* ====== END OF SESI 2/6 — LANJUT SESI 3/6 ====== */
/* ==========================================================
   SESI 3/6 : Filter/Sort Engine, Active Chips,
              Table/Card Render & Dashboard Update
   ========================================================== */

/* ---------- Small DOM helpers (null-safe) ---------- */
function fVal(id) {
    var el = document.getElementById(id);
    return el ? String(el.value || '') : '';
}
function setFVal(id, v) {
    var el = document.getElementById(id);
    if (el) el.value = v;
}

/* ==========================================================
   FILTER, SORT & CHIPS ENGINE
   ========================================================== */
function clearSortHeaders() {
    document.querySelectorAll('th.sortable').forEach(function (th) {
        th.classList.remove('sorted');
        th.removeAttribute('data-sort-dir');
    });
}

function updateClearSearchBtn() {
    var inp = document.getElementById('fSearchTag');
    var btn = document.getElementById('btnClearSearch');
    if (inp && btn) btn.classList.toggle('show', inp.value.trim().length > 0);
}

function updateClearDateBtn() {
    var d1 = document.getElementById('printDari');
    var d2 = document.getElementById('printSampai');
    var btn = document.getElementById('btnClearDate');
    if (btn) {
        var hasDate = (d1 && d1.value.trim() !== '') || (d2 && d2.value.trim() !== '');
        btn.style.display = hasDate ? 'inline-flex' : 'none';
    }
}

function updateActiveDashboardCards() {
    var st = fVal('fStatus');
    var pr = fVal('fPrinted');
    var rec = !!window._filterRecentlyUpdated;
    var map = {
        cardValid: st === 'ok' && !rec,
        cardWarn: st === 'warn' && !rec,
        cardExp: st === 'exp' && !rec,
        cardPending: st === 'pending' && !rec,
        cardPrinted: pr === 'yes' && !rec,
        cardUnprinted: pr === 'no' && !rec,
        cardUpdated: rec
    };
    Object.keys(map).forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.classList.toggle('active-filter', map[id]);
    });
}

function filterByStatus(s) {
    var fStatus = document.getElementById('fStatus');
    if (!fStatus) return;
    if (fStatus.value === s && !window._filterRecentlyUpdated) {
        fStatus.value = '';
    } else {
        fStatus.value = s;
        setFVal('fPrinted', '');
        window._filterRecentlyUpdated = false;
    }
    setFVal('fSearchTag', '');
    updateClearSearchBtn();
    sortColumn = null;
    clearSortHeaders();
    currentPage = 1;
    cardPage = 1;
    renderAll();
}

function filterByPrinted(v) {
    var fPrinted = document.getElementById('fPrinted');
    if (!fPrinted) return;
    if (fPrinted.value === v && !window._filterRecentlyUpdated) {
        fPrinted.value = '';
    } else {
        fPrinted.value = v;
        setFVal('fStatus', '');
        window._filterRecentlyUpdated = false;
    }
    setFVal('fSearchTag', '');
    updateClearSearchBtn();
    sortColumn = null;
    clearSortHeaders();
    currentPage = 1;
    cardPage = 1;
    renderAll();
}

function filterRecentlyUpdated() {
    if (window._filterRecentlyUpdated) {
        window._filterRecentlyUpdated = false;
    } else {
        setFVal('fStatus', '');
        setFVal('fPrinted', '');
        setFVal('fSearchTag', '');
        updateClearSearchBtn();
        window._filterRecentlyUpdated = true;
        window._filterDate = null;
        setFVal('printDari', '');
        setFVal('printSampai', '');
        setFVal('pickDari', '');
        setFVal('pickSampai', '');
        updateClearDateBtn();
    }
    sortColumn = null;
    clearSortHeaders();
    currentPage = 1;
    cardPage = 1;
    renderAll();
}

function getActiveExpMonthIndex() {
    var sel = document.getElementById('fBulanExp');
    if (!sel || !sel.value) return null;
    var val = sel.value;
    if (val.indexOf('m:') === 0) {
        var mNum = parseInt(val.slice(2), 10);
        return (mNum >= 1 && mNum <= 12) ? (mNum - 1) : null;
    }
    var p = val.split('-');
    if (p.length === 2) {
        var mNum2 = parseInt(p[1], 10);
        return (mNum2 >= 1 && mNum2 <= 12) ? (mNum2 - 1) : null;
    }
    return null;
}

function filterByExpMonthIndex(monthIdx) {
    var sel = document.getElementById('fBulanExp');
    if (!sel || monthIdx < 0 || monthIdx > 11) return;
    var currentIdx = getActiveExpMonthIndex();
    if (currentIdx === monthIdx) {
        sel.value = '';
        var oldDyn = sel.querySelector('option[value^="m:"]');
        if (oldDyn) oldDyn.remove();
        resetPageAndRender();
        return;
    }
    var mmStr = String(monthIdx + 1).padStart(2, '0');
    var bulanNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var matchingYM = new Set();
    allData.forEach(function (i) {
        if (!i.tglExp) return;
        var d = parseItemLocalDate(i.tglExp);
        if (d && d.getMonth() === monthIdx) matchingYM.add(d.getFullYear() + '-' + mmStr);
    });
    var oldDyn2 = sel.querySelector('option[value^="m:"]');
    if (oldDyn2) oldDyn2.remove();
    var ymArr = Array.from(matchingYM);
    if (ymArr.length === 1 && sel.querySelector('option[value="' + ymArr[0] + '"]')) {
        sel.value = ymArr[0];
    } else {
        var opt = document.createElement('option');
        opt.value = 'm:' + mmStr;
        opt.textContent = bulanNames[monthIdx] + ' (All Years)';
        sel.appendChild(opt);
        sel.value = opt.value;
    }
    resetPageAndRender();
}

function resetPageAndRender() {
    currentPage = 1;
    cardPage = 1;
    renderAll();
}

function filterByDate() {
    var d = parseDate(fVal('printDari'));
    var s = parseDate(fVal('printSampai'));
    var next = (d || s) ? { from: d, to: s } : null;
    var prev = window._filterDate || null;
    updateClearDateBtn();
    if (next ? (prev && prev.from === next.from && prev.to === next.to) : !prev) return;
    window._filterDate = next;
    currentPage = 1;
    cardPage = 1;
    renderAll();
}

function sortTable(col) {
    if (sortColumn === col) sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
    else { sortColumn = col; sortDirection = 'asc'; }
    clearSortHeaders();
    var thMap = { tag: 'thTag', dept: 'thDept', section: 'thSec', site: 'thSite', period: 'thPeriod', tglCal: 'thTglCal', tglExp: 'thTglExp' };
    var th = document.getElementById(thMap[col] || ('th' + col.charAt(0).toUpperCase() + col.slice(1)));
    if (th) {
        th.classList.add('sorted');
        th.setAttribute('data-sort-dir', sortDirection);
    }
    currentPage = 1;
    cardPage = 1;
    renderAll();
}

function toggleFilterDropdown(id) {
    var dd = document.getElementById(id + 'Dropdown');
    if (!dd) return;
    document.querySelectorAll('.filter-dropdown').forEach(function (d) { if (d !== dd) d.classList.remove('show'); });
    dd.classList.toggle('show');
    if (dd.classList.contains('show')) buildFilterDropdown(id);
}

function getAvailableSections() {
    var selectedDepts = Object.keys(filterCheckboxes.fDeptPlant || {}).filter(function (k) {
        return filterCheckboxes.fDeptPlant[k];
    });
    var secSet = new Set();
    allData.forEach(function (i) {
        var isDeptMatch = selectedDepts.length === 0 || selectedDepts.indexOf(String(i.deptPlant || '')) !== -1;
        if (isDeptMatch && i.section && String(i.section).trim() !== '') secSet.add(String(i.section));
    });
    return Array.from(secSet).sort();
}

function buildFilterDropdown(id) {
    var dd = document.getElementById(id + 'Dropdown');
    if (!dd) return;
    var values = new Set();
    if (id === 'fWOSt') { values.add('1'); values.add('0'); }
    else if (id === 'fStatus') {
        ['Valid', 'Approaching', 'Expired', 'Pending'].forEach(function (v) { values.add(v); });
    }
    else if (id === 'fSection') {
        getAvailableSections().forEach(function (v) { values.add(v); });
    } else {
        var key = id === 'fDeptPlant' ? 'deptPlant' : id === 'fSite' ? 'site' : id === 'fPeriod' ? 'period' : null;
        if (key) {
            allData.forEach(function (i) {
                if (key === 'period') { values.add(String(getPeriod(i))); return; }
                if (i[key] !== undefined && i[key] !== null && String(i[key]).trim() !== '') values.add(String(i[key]));
            });
        }
    }
    var html = '';
    var sorted = Array.from(values).sort(id === 'fPeriod' ? function (a, b) { return a - b; } : undefined);
    sorted.forEach(function (v) {
        var checked = filterCheckboxes[id] && filterCheckboxes[id][v] ? 'checked' : '';
        var label = v;
        if (id === 'fWOSt') label = (v === '1' ? 'With WO' : 'Without WO');
        else if (id === 'fPeriod') label = v + ' Months';
        html += '<label><input type="checkbox" value="' + escHTML(v) + '" ' + checked
            + ' data-id="' + id + '" data-val="' + escHTML(v) + '"> ' + escHTML(label) + '</label>';
    });
    dd.innerHTML = html || '<div style="font-size:11px;color:var(--text-muted);padding:4px">No options</div>';
}

function updateFilterCheckbox(id, value, checked) {
    if (!filterCheckboxes[id]) filterCheckboxes[id] = {};
    filterCheckboxes[id][value] = checked;
    if (id === 'fDeptPlant') {
        var availableSec = getAvailableSections();
        Object.keys(filterCheckboxes.fSection || {}).forEach(function (sec) {
            if (filterCheckboxes.fSection[sec] && availableSec.indexOf(sec) === -1) {
                delete filterCheckboxes.fSection[sec];
            }
        });
        loadMobileSectionOptions();
        var secDd = document.getElementById('fSectionDropdown');
        if (secDd && secDd.classList.contains('show')) buildFilterDropdown('fSection');
    }
    currentPage = 1;
    cardPage = 1;
    renderAll();
}

function getFilteredData() {
    var f = allData.slice();
    var s = fVal('fSearchTag').trim().toLowerCase();
    var tagEl = document.getElementById('tagStatus');
    if (s) {
        var m = f.filter(function (i) { return i.tag && String(i.tag).toLowerCase().indexOf(s) !== -1; });
        if (tagEl) {
            tagEl.textContent = m.length > 0 ? 'FOUND (' + m.length + ')' : 'NOT FOUND';
            tagEl.style.color = m.length > 0 ? 'var(--green)' : 'var(--red)';
        }
        f = m;
    } else if (tagEl) {
        tagEl.textContent = '';
    }

    var t = fVal('fTahun');
    if (t) f = f.filter(function (i) {
        var dCal = parseItemLocalDate(i.tglCal);
        return dCal ? String(dCal.getFullYear()) === t : false;
    });

    var bc = fVal('fBulanCal');
    if (bc) f = f.filter(function (i) {
        var dCal = parseItemLocalDate(i.tglCal);
        if (!dCal) return false;
        var ym = dCal.getFullYear() + '-' + String(dCal.getMonth() + 1).padStart(2, '0');
        return ym === bc;
    });

    var be = fVal('fBulanExp');
    if (be) {
        if (be.indexOf('m:') === 0) {
            var targetMonth = parseInt(be.slice(2), 10);
            f = f.filter(function (i) {
                var dExp = parseItemLocalDate(i.tglExp);
                return dExp && (dExp.getMonth() + 1) === targetMonth;
            });
        } else {
            f = f.filter(function (i) {
                var dExp = parseItemLocalDate(i.tglExp);
                if (!dExp) return false;
                var ymExp = dExp.getFullYear() + '-' + String(dExp.getMonth() + 1).padStart(2, '0');
                return ymExp === be;
            });
        }
    }

    var st = fVal('fStatus');
    if (st) {
        f = f.filter(function (i) {
            var g = getStatus(i.tglExp);
            if (st === 'ok') return g.cls === 'status-ok';
            if (st === 'warn') return g.cls === 'status-warn';
            if (st === 'exp') return g.cls === 'status-exp';
            if (st === 'pending') return g.cls === 'status-pending';
            return true;
        });
    }

    var pr = fVal('fPrinted');
    if (pr === 'yes') f = f.filter(function (i) { return hasCalWO(i); });
    if (pr === 'no') f = f.filter(function (i) { return !hasCalWO(i); });

    Object.keys(filterCheckboxes).forEach(function (key) {
        var checked = Object.keys(filterCheckboxes[key] || {}).filter(function (k) { return filterCheckboxes[key][k]; });
        if (checked.length > 0) {
            if (key === 'fWOSt') {
                f = f.filter(function (i) {
                    return checked.indexOf(hasCalWO(i) ? '1' : '0') !== -1;
                });
            } else if (key === 'fStatus') {
                f = f.filter(function (i) {
                    var g = getStatus(i.tglExp);
                    var label = g.cls === 'status-ok' ? 'Valid' : g.cls === 'status-warn' ? 'Approaching' : g.cls === 'status-exp' ? 'Expired' : 'Pending';
                    return checked.indexOf(label) !== -1;
                });
            } else {
                var field = key === 'fDeptPlant' ? 'deptPlant' : key === 'fSection' ? 'section' : key === 'fSite' ? 'site' : key === 'fPeriod' ? 'period' : null;
                if (field) f = f.filter(function (i) {
                    var val = field === 'period' ? getPeriod(i) : (i[field] || '');
                    return checked.indexOf(String(val)) !== -1;
                });
            }
        }
    });

    if (window._filterRecentlyUpdated) {
        f = f.filter(function (i) { return isRecent(i) && getStatus(i.tglExp).cls === 'status-ok'; });
    }

    if (window._filterDate) {
        var fd = window._filterDate;
        f = f.filter(function (i) {
            var calDate = parseItemLocalDate(i.tglCal);
            var cal = calDate ? localDateToYMD(calDate) : '';
            if (fd.from && (!cal || cal < fd.from)) return false;
            if (fd.to && (!cal || cal > fd.to)) return false;
            return true;
        });
    }

    if (sortColumn) {
        f.sort(function (a, b) {
            var va, vb;
            switch (sortColumn) {
                case 'tag': va = String(a.tag || '').toLowerCase(); vb = String(b.tag || '').toLowerCase(); break;
                case 'dept': va = String(a.deptPlant || '').toLowerCase(); vb = String(b.deptPlant || '').toLowerCase(); break;
                case 'section': va = String(a.section || '').toLowerCase(); vb = String(b.section || '').toLowerCase(); break;
                case 'site': va = String(a.site || '').toLowerCase(); vb = String(b.site || '').toLowerCase(); break;
                case 'period': va = getPeriod(a); vb = getPeriod(b); break;
                case 'tglCal': va = parseDate(a.tglCal); vb = parseDate(b.tglCal); break;
                case 'tglExp': va = parseDate(a.tglExp); vb = parseDate(b.tglExp); break;
                default: return 0;
            }
            if (sortColumn === 'tglCal' || sortColumn === 'tglExp') {
                if (!va && !vb) return 0;
                if (!va) return 1;
                if (!vb) return -1;
            }
            if (va < vb) return sortDirection === 'asc' ? -1 : 1;
            if (va > vb) return sortDirection === 'asc' ? 1 : -1;
            return 0;
        });
    } else if (!be && (bc || t || window._filterDate || window._filterRecentlyUpdated)) {
        f.sort(function (a, b) {
            var ca = parseDate(a.tglCal);
            var cb = parseDate(b.tglCal);
            if (!ca && !cb) return 0;
            if (!ca) return 1;
            if (!cb) return -1;
            if (ca !== cb) return ca < cb ? -1 : 1;
            var ta = String(a.tag || '').toLowerCase();
            var tb = String(b.tag || '').toLowerCase();
            return ta < tb ? -1 : (ta > tb ? 1 : 0);
        });
    } else {
        f.sort(function (a, b) {
            var ea = parseDate(a.tglExp);
            var eb = parseDate(b.tglExp);
            if (!ea && !eb) return 0;
            if (!ea) return 1;
            if (!eb) return -1;
            if (ea !== eb) return ea < eb ? -1 : 1;
            var ta = String(a.tag || '').toLowerCase();
            var tb = String(b.tag || '').toLowerCase();
            return ta < tb ? -1 : (ta > tb ? 1 : 0);
        });
    }
    return f;
}

function resetFilter() {
    setFVal('fSearchTag', '');
    setFVal('fStatus', '');
    setFVal('fPrinted', '');
    setFVal('fBulanCal', '');
    var fExp = document.getElementById('fBulanExp');
    if (fExp) {
        fExp.value = '';
        var dynOpt = fExp.querySelector('option[value^="m:"]');
        if (dynOpt) dynOpt.remove();
    }
    setFVal('fTahun', '');
    var tagEl = document.getElementById('tagStatus');
    if (tagEl) tagEl.textContent = '';
    filterCheckboxes = { fWOSt: {}, fDeptPlant: {}, fSection: {}, fSite: {}, fPeriod: {}, fStatus: {} };
    document.querySelectorAll('[data-filter-header]').forEach(function (header) { header.classList.remove('checked'); });
    document.querySelectorAll('[data-filter-sub]').forEach(function (sub) { sub.classList.remove('show'); });
    document.querySelectorAll('.sub-option').forEach(function (opt) { opt.classList.remove('selected'); });
    ['mobileDeptList', 'mobileSectionList', 'mobileSiteList'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.innerHTML = '';
    });
    sortColumn = null;
    window._filterRecentlyUpdated = false;
    window._filterDate = null;
    setFVal('printDari', '');
    setFVal('printSampai', '');
    setFVal('pickDari', '');
    setFVal('pickSampai', '');
    updateClearSearchBtn();
    updateClearDateBtn();
    clearSortHeaders();
    currentPage = 1;
    cardPage = 1;
    renderAll();
}

function renderActiveFilterChips() {
    var box = document.getElementById('activeFilterChips');
    if (!box) return;
    var chips = [];
    var s = fVal('fSearchTag').trim();
    if (s) chips.push({ key: 'search', label: 'Tag: "' + s + '"' });
    var st = fVal('fStatus');
    if (st) {
        var stLbl = st === 'ok' ? 'Valid' : st === 'warn' ? 'Approaching' : st === 'exp' ? 'Expired' : 'Pending';
        chips.push({ key: 'status', label: 'Status: ' + stLbl });
    }
    var pr = fVal('fPrinted');
    if (pr) chips.push({ key: 'printed', label: pr === 'yes' ? 'WO: With WO' : 'WO: Without WO' });
    var bc = fVal('fBulanCal');
    if (bc) chips.push({ key: 'bulan', label: 'Cal: ' + bc });
    var fExpEl = document.getElementById('fBulanExp');
    if (fExpEl && fExpEl.value) {
        var selText = fExpEl.options[fExpEl.selectedIndex] ? fExpEl.options[fExpEl.selectedIndex].textContent : fExpEl.value;
        chips.push({ key: 'bulanExp', label: 'Exp: ' + selText });
    }
    var th = fVal('fTahun');
    if (th) chips.push({ key: 'tahun', label: 'Year: ' + th });
    if (window._filterDate) {
        var fromTxt = window._filterDate.from ? ymdToDMY(window._filterDate.from) : '...';
        var toTxt = window._filterDate.to ? ymdToDMY(window._filterDate.to) : '...';
        chips.push({ key: 'date', label: 'Date: ' + fromTxt + ' - ' + toTxt });
    }
    if (window._filterRecentlyUpdated) chips.push({ key: 'recent', label: 'Recent (' + RECENT_DAYS + 'd)' });
    var cbMap = { fWOSt: 'WO', fDeptPlant: 'Dept', fSection: 'Sec', fSite: 'Site', fPeriod: 'Period', fStatus: 'Status' };
    Object.keys(cbMap).forEach(function (id) {
        var vals = Object.keys(filterCheckboxes[id] || {}).filter(function (k) { return filterCheckboxes[id][k]; });
        if (vals.length > 0) {
            var names = id !== 'fWOSt' ? vals : vals.map(function (v) { return v === '1' ? 'With WO' : 'Without WO'; });
            var preview = names.length <= 2 ? names.join(', ') : names.slice(0, 2).join(', ') + ' +' + (names.length - 2);
            chips.push({ key: 'cb:' + id, label: cbMap[id] + ': ' + preview });
        }
    });
    if (!chips.length) {
        box.style.display = 'none';
        box.innerHTML = '';
        return;
    }
    var html = '';
    chips.forEach(function (c) {
        html += '<button type="button" class="af-chip" data-clear-chip="' + escHTML(c.key) + '">'
            + '<span>' + escHTML(c.label) + '</span><span class="af-chip-x">&#10005;</span>'
            + '</button>';
    });
    if (chips.length > 1) {
        html += '<button type="button" class="af-chip-clear" data-clear-chip="all">Reset All</button>';
    }
    box.innerHTML = html;
    box.style.display = 'flex';
}

function clearFilterChip(key) {
    if (!key) return;
    if (key === 'all') { resetFilter(); return; }
    if (key === 'search') {
        setFVal('fSearchTag', '');
        var inp = document.getElementById('fSearchTag');
        if (inp) inp.focus();
        updateClearSearchBtn();
    } else if (key === 'status') {
        setFVal('fStatus', '');
        document.querySelectorAll('[data-sub-options="status"] .sub-option').forEach(function (opt) { opt.classList.remove('selected'); });
    } else if (key === 'printed') {
        setFVal('fPrinted', '');
        document.querySelectorAll('[data-sub-options="wo"] .sub-option').forEach(function (opt) { opt.classList.remove('selected'); });
    } else if (key === 'bulan') {
        setFVal('fBulanCal', '');
    } else if (key === 'bulanExp') {
        var fExp = document.getElementById('fBulanExp');
        if (fExp) {
            fExp.value = '';
            var dynOpt = fExp.querySelector('option[value^="m:"]');
            if (dynOpt) dynOpt.remove();
        }
    } else if (key === 'tahun') {
        setFVal('fTahun', '');
    } else if (key === 'date') {
        setFVal('printDari', '');
        setFVal('printSampai', '');
        setFVal('pickDari', '');
        setFVal('pickSampai', '');
        window._filterDate = null;
        updateClearDateBtn();
    } else if (key === 'recent') {
        window._filterRecentlyUpdated = false;
    } else if (key.indexOf('cb:') === 0) {
        var cbId = key.slice(3);
        filterCheckboxes[cbId] = {};
        document.querySelectorAll('#' + cbId + 'Dropdown input[type="checkbox"]').forEach(function (cb) { cb.checked = false; });
        document.querySelectorAll('input[data-filter-mob="' + cbId + '"]').forEach(function (cb) { cb.checked = false; });
        if (cbId === 'fDeptPlant') loadMobileSectionOptions();
    }
    resetPageAndRender();
}

/* ==========================================================
   RENDERING ENGINE (TABLE, MOBILE CARDS & DASHBOARD)
   ========================================================== */
function renderAll() {
    updateFilterOptions();
    var filtered = getFilteredData();

    renderTabel(filtered);
    renderCard(filtered);
    updateDashboard(filtered);
    updateCharts(filtered);
    updateFilterBadge(filtered);
    renderActiveFilterChips();
    lastSavedId = null;
}

function updateFilterBadge(prefiltered) {
    var f = prefiltered || getFilteredData();
    var el = document.getElementById('filterCountBadge');
    if (el) {
        if (f.length === allData.length) {
            el.style.display = 'none';
        } else {
            el.style.display = 'inline-flex';
            el.innerHTML = 'Filter: ' + f.length + ' / ' + allData.length
                + ' <span id="btnResetBadge" class="btn-reset-badge" role="button" tabindex="0">&#10005; Reset</span>';
        }
    }
}

function toggleTable() {
    tableVisible = !tableVisible;
    var wrap = document.querySelector('.table-wrap');
    var pag = document.querySelector('.pagination');
    var ctrl = document.getElementById('tableControls');
    var btn = document.getElementById('btnToggleTable');
    if (wrap) {
        if (tableVisible) {
            wrap.style.display = 'block';
            wrap.classList.remove('anim-open');
            void wrap.offsetWidth;
            wrap.classList.add('anim-open');
        } else {
            wrap.style.display = 'none';
            wrap.classList.remove('anim-open');
        }
    }
    if (pag) pag.style.display = tableVisible ? 'flex' : 'none';
    if (ctrl) ctrl.classList.toggle('table-hidden', !tableVisible);
    if (btn) {
        btn.classList.toggle('is-on', tableVisible);
        btn.setAttribute('aria-checked', tableVisible ? 'true' : 'false');
        btn.title = tableVisible ? 'Hide Table' : 'Show Table';
    }
}

function renderTabel(prefiltered) {
    var f = prefiltered || getFilteredData();
    var isAdmin = (localStorage.getItem(ROLE_KEY) === 'admin');
    var tb = document.getElementById('tabelBody');
    if (!tb) return;
    var tbl = tb.closest('table');
    if (tbl && !tbl.classList.contains('cal-table')) tbl.classList.add('cal-table');
    var thAksi = document.getElementById('thAksi');
    if (thAksi && !thAksi.classList.contains('aksi-col')) thAksi.classList.add('aksi-col');

    var total = f.length;
    var totalPages = Math.ceil(total / rowsPerPage) || 1;
    if (currentPage > totalPages) currentPage = Math.max(1, totalPages);
    var start = (currentPage - 1) * rowsPerPage;
    var pageData = f.slice(start, start + rowsPerPage);

    if (total === 0) {
        tb.innerHTML = '<tr><td colspan="' + (isAdmin ? 16 : 15) + '" class="empty-state">No matching instruments found</td></tr>';
    } else {
        var html = '';
        for (var i = 0; i < pageData.length; i++) {
            var item = pageData[i];
            var st = getStatus(item.tglExp);
            var calRes = computeCalResult(item);
            var hasCalDate = !!parseItemLocalDate(item.tglCal);
            var woCount = hasCalDate ? countWO(item) : 0;
            var woDisplay = item.wo || (isPrinted(item) && hasCalDate ? 'CHECKED' : '-');
            var repairBadge = item.repairCal ? '<span class="repair-badge" title="Repair calibration recorded">R</span>' : '';
            var idAttr = escHTML(item.id || '');
            var tagAttr = escHTML(item.tag || 'instrument');
            var aksiCell = isAdmin
                ? '<td class="aksi-col"><div class="row-actions">'
                    + '<button type="button" class="btn-action" data-edit="' + idAttr + '" title="Edit ' + tagAttr + '" aria-label="Edit ' + tagAttr + '">Edit</button>'
                    + '<button type="button" class="btn-action del" data-del="' + idAttr + '" title="Delete ' + tagAttr + '" aria-label="Delete ' + tagAttr + '">Delete</button>'
                    + '</div></td>'
                : '';
            var savedCls = (lastSavedId && item.id === lastSavedId) ? ' class="just-saved"' : '';
            html += '<tr data-row-id="' + idAttr + '" data-period="' + getPeriod(item) + '"' + savedCls + '>'
                + '<td>' + (start + i + 1) + '</td>'
                + '<td>' + escHTML(woDisplay) + '</td>'
                + '<td class="' + (woCount === 0 ? 'wo-count-zero' : 'wo-count-filled') + '">' + woCount + '</td>'
                + '<td>' + escHTML(item.tag) + repairBadge + '</td>'
                + '<td class="txt-left dept-col" title="' + escHTML(item.deptPlant || '') + '">' + escHTML(item.deptPlant || '') + '</td>'
                + '<td>' + escHTML(item.section || '') + '</td>'
                + '<td>' + escHTML(item.site || '') + '</td>'
                + '<td>' + getPeriod(item) + ' Mo</td>'
                + '<td class="tgl-col">' + fmtTgl(item.tglCal) + '</td>'
                + '<td class="tgl-col">' + fmtTgl(item.tglExp) + '</td>'
                + '<td><span class="st-badge ' + st.cls + '">' + escHTML(st.label) + '</span></td>'
                + '<td class="cal-num-col">' + escHTML(fmtRangeTol(item)) + '</td>'
                + '<td title="' + escHTML(calRes.tooltip) + '">'
                    + (calRes.hasPoints
                        ? '<button type="button" class="st-badge btn-verif-badge ' + calRes.cls + '" data-verif-id="' + idAttr + '">' + escHTML(calRes.badgeText) + '</button>'
                        : '-')
                + '</td>'
                + '<td class="txt-left remarks-col" title="' + escHTML(item.ket || '') + '">' + escHTML(item.ket || '') + '</td>'
                + '<td class="tgl-col">' + fmtTgl(item.repairCal) + '</td>'
                + aksiCell
                + '</tr>';
        }
        tb.innerHTML = html;
    }

    var ti = document.getElementById('tableInfo');
    if (ti) ti.textContent = total + ' records | Page ' + currentPage + ' of ' + totalPages;
    var pag = document.getElementById('pagination');
    if (pag) {
        pag.innerHTML = '<button type="button" ' + (currentPage === 1 ? 'disabled' : '') + ' data-page="' + (currentPage - 1) + '">Prev</button>'
            + '<span class="page-num">' + currentPage + '</span>'
            + '<button type="button" ' + (currentPage === totalPages || totalPages === 0 ? 'disabled' : '') + ' data-page="' + (currentPage + 1) + '">Next</button>';
    }
    if (_duplicateTags && _duplicateTags.length > 0) markDuplicatesInTable(_duplicateGroups);
}

function renderCard(prefiltered) {
    var f = prefiltered || getFilteredData();
    var role = localStorage.getItem(ROLE_KEY);
    var container = document.getElementById('cardView');
    var cardPag = document.getElementById('cardPagination');
    if (!container) return;
    var total = f.length;
    var totalPages = Math.ceil(total / cardPerPage) || 1;
    if (cardPage > totalPages) cardPage = Math.max(1, totalPages);
    var start = (cardPage - 1) * cardPerPage;
    var pageData = f.slice(start, start + cardPerPage);

    var html = '<div class="card-summary-bar">Showing ' + (total > 0 ? (start + 1) : 0) + '&ndash;' + (start + pageData.length) + ' of ' + total + ' instruments</div>';
    if (total === 0) html += '<div class="empty-state">No matching instruments found</div>';

    for (var i = 0; i < pageData.length; i++) {
        var item = pageData[i];
        var st = getStatus(item.tglExp);
        var calRes = computeCalResult(item);
        var rtStr = fmtRangeTol(item);
        var hasCalDate = !!parseItemLocalDate(item.tglCal);
        var aksi = role === 'admin'
            ? '<button type="button" class="btn-action" data-edit="' + escHTML(item.id) + '">Edit</button>'
            + '<button type="button" class="btn-action del" data-del="' + escHTML(item.id) + '">Delete</button>'
            : '';
        var tBaseKey = String(item.tag || '').trim().toLowerCase() + '|' + String(item.deptPlant || '').trim().toLowerCase() + '|' + String(item.site || '').trim().toLowerCase();
        var tFullKey = tBaseKey + '|' + String(item.section || '').trim().toLowerCase();
        var isDup = _duplicateTags && (_duplicateTags.indexOf(tBaseKey) !== -1 || _duplicateTags.indexOf(tFullKey) !== -1);
        var dupClass = isDup ? ' dup-row' : '';
        var savedClass = (lastSavedId && item.id === lastSavedId) ? ' just-saved' : '';
        var woCardText = item.wo ? escHTML(item.wo) : (isPrinted(item) && hasCalDate ? 'CHECKED' : '-');
        var hasCardWO = woCardText !== '-';
        var secVal = item.section ? escHTML(item.section) : '';
        var updDate = item.updatedAt ? parseItemLocalDate(item.updatedAt) : null;
        var updStr = updDate ? fmtTgl(localDateToYMD(updDate)) : '-';

        html += '<div class="cal-card' + dupClass + savedClass + '" data-card-id="' + escHTML(item.id) + '" data-period="' + getPeriod(item) + '">';
        html += '<div class="cc-main" data-toggle-card>';
        html += '<div class="cc-header"><span class="cc-tag">' + escHTML(item.tag || '-') + '</span><span class="cc-status ' + st.cls + '">' + escHTML(st.label) + '</span></div>';
        html += '<div class="cc-basic-info">';
        html += '<div>Dept: <span>' + escHTML(item.deptPlant || '-') + '</span></div>';
        html += '<div>Site: <span>' + escHTML(item.site || '-') + '</span></div>';
        html += '<div>Cal: <span>' + fmtTgl(item.tglCal) + '</span></div>';
        html += '<div>Exp: <span>' + fmtTgl(item.tglExp) + '</span></div>';
        html += '<div class="cc-wo-row"><div>WO: <span class="' + (hasCardWO ? 'wo-has' : '') + '">' + woCardText + '</span></div>'
            + (secVal ? '<div>Sec: <span>' + secVal + '</span></div>' : '<div>Period: <span>' + getPeriod(item) + ' Mo</span></div>')
            + '</div>';
        html += '</div></div>';
        html += '<div class="cc-toggle" data-toggle-card role="button" tabindex="0"><span class="arrow">&#9660;</span> <span class="toggle-text">Detail</span></div>';
        html += '<div class="cc-detail"><div class="cc-detail-inner"><div class="cc-detail-grid">';
        if (secVal) html += '<div>Period: <span>' + getPeriod(item) + ' Mo</span></div>';
        html += '<div>WO Count: <span>' + (hasCalDate ? countWO(item) : 0) + '</span></div>';
        html += '<div>Repair Cal: <span>' + fmtTgl(item.repairCal) + '</span></div>';
        html += '<div>Updated: <span>' + updStr + '</span></div>';
        if (rtStr !== '-') html += '<div>Range/Tol: <span>' + escHTML(rtStr) + '</span></div>';
        if (calRes.hasPoints) {
            html += '<div>Max Err: <span>' + escHTML(calRes.maxErrText) + '</span></div>';
            html += '<div>Cal Result: <button type="button" class="st-badge btn-verif-badge ' + calRes.cls + '" data-verif-id="' + escHTML(item.id) + '">' + escHTML(calRes.resultText) + '</button></div>';
        }
        if (item.ket) html += '<div class="cc-remarks-full">Remarks: <span>' + escHTML(item.ket) + '</span></div>';
        html += '</div>';
        if (aksi) html += '<div class="cc-actions">' + aksi + '</div>';
        html += '</div></div></div>';
    }
    container.innerHTML = html;

    if (cardPag) {
        if (totalPages > 1) {
            cardPag.innerHTML = '<button type="button" ' + (cardPage === 1 ? 'disabled' : '') + ' data-card-page="' + (cardPage - 1) + '">Prev</button>'
                + '<span class="page-num">' + cardPage + ' / ' + totalPages + '</span>'
                + '<button type="button" ' + (cardPage === totalPages ? 'disabled' : '') + ' data-card-page="' + (cardPage + 1) + '">Next</button>';
        } else {
            cardPag.innerHTML = '';
        }
    }
    if (_duplicateTags && _duplicateTags.length > 0) {
        setTimeout(function () { markDuplicatesInTable(_duplicateGroups); }, 80);
    }
}

function goPage(p) {
    currentPage = Math.max(1, p);
    var f = getFilteredData();
    renderTabel(f);
    renderCard(f);
    updateFilterBadge(f);
}

function updateDashboard(prefiltered) {
    var fData = prefiltered || getFilteredData();
    var totalFiltered = fData.length;
    var v = 0, a = 0, e = 0, p = 0, pr = 0, un = 0;
    fData.forEach(function (i) {
        var st = getStatus(i.tglExp);
        if (st.cls === 'status-ok') v++;
        else if (st.cls === 'status-warn') a++;
        else if (st.cls === 'status-exp') e++;
        else if (st.cls === 'status-pending') p++;
        if (hasCalWO(i)) pr++; else un++;
    });
    var totalDivisor = totalFiltered || 1;

    animateValue('dashValid', v);
    animateValue('dashApproach', a);
    animateValue('dashExpired', e);
    animateValue('dashPending', p);
    animateValue('dashPrinted', pr);
    animateValue('dashUnprinted', un);
    animateValue('pctValid', Math.round((v / totalDivisor) * 100), '%');
    animateValue('pctApproach', Math.round((a / totalDivisor) * 100), '%');
    animateValue('pctExpired', Math.round((e / totalDivisor) * 100), '%');
    animateValue('pctPending', Math.round((p / totalDivisor) * 100), '%');
    animateValue('pctPrinted', Math.round((pr / totalDivisor) * 100), '%');
    animateValue('pctUnprinted', Math.round((un / totalDivisor) * 100), '%');

    var isFilterActive = Object.keys(filterCheckboxes.fDeptPlant || {}).some(function (k) { return filterCheckboxes.fDeptPlant[k]; })
        || Object.keys(filterCheckboxes.fSection || {}).some(function (k) { return filterCheckboxes.fSection[k]; })
        || Object.keys(filterCheckboxes.fSite || {}).some(function (k) { return filterCheckboxes.fSite[k]; });
    var progressBox = document.getElementById('filterProgressBox');
    if (progressBox) {
        if (isFilterActive && totalFiltered > 0) {
            progressBox.style.display = 'block';
            var filterNames = [];
            ['fDeptPlant', 'fSection', 'fSite'].forEach(function (fk) {
                Object.keys(filterCheckboxes[fk] || {}).forEach(function (k) {
                    if (filterCheckboxes[fk][k]) filterNames.push(k);
                });
            });
            var lblTitle = document.getElementById('lblFilterTitle');
            if (lblTitle) lblTitle.textContent = filterNames.length > 0 ? filterNames.join(' - ') : 'ALL DATA';
            var totalOn = v + a;
            var totalOff = e + p;
            animateValue('lblSelesai', Math.round((totalOn / totalFiltered) * 100), '%');
            animateValue('lblBelum', Math.round((totalOff / totalFiltered) * 100), '%');
            var lsNum = document.getElementById('lblSelesaiNum');
            var lbNum = document.getElementById('lblBelumNum');
            if (lsNum) lsNum.textContent = totalOn + ' Inst';
            if (lbNum) lbNum.textContent = totalOff + ' Inst';
        } else {
            progressBox.style.display = 'none';
        }
    }

    var now = new Date();
    var currentMonth = now.getMonth();
    var currentYear = now.getFullYear();
    var actualCount = 0;
    var woBulanIni = 0;
    var startOfMonthStr = currentYear + '-' + String(currentMonth + 1).padStart(2, '0') + '-01';
    var todayStr = localDateToYMD(now);
    fData.forEach(function (i) {
        var calDate = parseItemLocalDate(i.tglCal);
        if (calDate && !isNaN(calDate.getTime())) {
            var tglCalStr = localDateToYMD(calDate);
            if (tglCalStr && tglCalStr >= startOfMonthStr && tglCalStr <= todayStr) actualCount++;
            if (hasCalWO(i) && calDate.getMonth() === currentMonth && calDate.getFullYear() === currentYear) woBulanIni++;
        }
    });
    animateValue('targetAktual', actualCount);

    var recentCount = fData.filter(function (i) {
        return isRecent(i) && getStatus(i.tglExp).cls === 'status-ok';
    }).length;
    animateValue('dashUpdated', recentCount);
    animateValue('pctUpdated', Math.round((recentCount / totalDivisor) * 100), '%');

    var wp = totalFiltered > 0 ? Math.round((pr / totalFiltered) * 100) : 0;
    var woBar = document.getElementById('woBar');
    if (woBar) {
        woBar.classList.toggle('is-zero', wp <= 0);
        if (!woBar.dataset.hasAnimated && wp > 0 && !prefersReducedMotion()) {
            woBar.dataset.hasAnimated = '1';
            woBar.style.width = '0%';
            requestAnimationFrame(function () {
                requestAnimationFrame(function () {
                    woBar.style.width = wp + '%';
                });
            });
        } else {
            woBar.style.width = wp + '%';
            if (wp > 0) woBar.dataset.hasAnimated = '1';
        }
    }
    animateValue('woPercent', wp, '%');
    animateValue('woDone', pr);
    animateValue('woPending', un);
    animateValue('woTotal', totalFiltered);
    var infoJumlah = document.getElementById('infoJumlah');
    if (infoJumlah) infoJumlah.textContent = allData.length;
    animateValue('targetTotal', totalFiltered);
    animateValue('targetBulanan', Math.round(totalFiltered / 12));
    animateValue('targetMingguan', woBulanIni);
    updateActiveDashboardCards();
}

/* ====== END OF SESI 3/6 — LANJUT SESI 4/6 ====== */
/* ==========================================================
   SESI 4/6 : Charts, Dropdown Option Builders,
              Form Calculation (Expiry & Multi-Point Result) & CRUD
   ========================================================== */

/* ==========================================================
   CHARTS (THEME-AWARE, INTERACTIVE & FILTER-SYNCED)
   ========================================================== */
var _chartThemeKey = null;
var _chartIsMobile = null;
var _chartOutsideTapBound = false;

function bindChartOutsideTap() {
    if (_chartOutsideTapBound) return;
    _chartOutsideTapBound = true;
    document.addEventListener('click', function (e) {
        var c1 = document.getElementById('chartBulan');
        var c2 = document.getElementById('chartWO');
        if (e.target === c1 || e.target === c2) return;
        [chartBulanInstance, chartWOInstance].forEach(function (ch) {
            if (!ch) return;
            var hasActive = ch.getActiveElements && ch.getActiveElements().length > 0;
            var hasTip = ch.tooltip && ch.tooltip.getActiveElements && ch.tooltip.getActiveElements().length > 0;
            if (hasActive || hasTip) {
                try {
                    if (ch.tooltip && ch.tooltip.setActiveElements) ch.tooltip.setActiveElements([], { x: 0, y: 0 });
                    if (ch.setActiveElements) ch.setActiveElements([]);
                    ch.update('none');
                } catch { /* abaikan */ }
            }
        });
    });
}

/* ---------- Helper warna & font untuk chart ---------- */
var CHART_FONT_UI   = '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
var CHART_FONT_MONO = '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace';
var _chartFontApplied = false;

function chartParseColor(color) {
    var c = String(color || '').trim();
    if (c.charAt(0) === '#') {
        var h = c.slice(1);
        if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
        if (/^[0-9a-fA-F]{6}/.test(h)) {
            return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
        }
    }
    var m = c.match(/^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)/i);
    if (m) return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])];
    return [229, 184, 75];
}

function chartMix(color, target, t) {
    var a = chartParseColor(color);
    var k = Math.max(0, Math.min(1, t));
    return 'rgb(' + Math.round(a[0] + (target[0] - a[0]) * k) + ', ' +
        Math.round(a[1] + (target[1] - a[1]) * k) + ', ' +
        Math.round(a[2] + (target[2] - a[2]) * k) + ')';
}
function chartLighten(color, t) { return chartMix(color, [255, 255, 255], t); }
function chartDarken(color, t) { return chartMix(color, [0, 0, 0], t); }

/* Font chart disamakan dengan font aplikasi; digambar ulang sekali setelah font selesai dimuat */
function applyChartFont() {
    if (_chartFontApplied || typeof Chart === 'undefined') return;
    _chartFontApplied = true;
    try { Chart.defaults.font.family = CHART_FONT_UI; } catch { /* abaikan */ }
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () {
            [chartBulanInstance, chartWOInstance].forEach(function (ch) {
                if (ch) { try { ch.update('none'); } catch { /* abaikan */ } }
            });
        });
    }
}

function getChartColors() {
    var cs = getComputedStyle(document.body);
    return {
        surface1: cs.getPropertyValue('--surface-1').trim() || '#181a1f',
        surface3: cs.getPropertyValue('--surface-3').trim() || '#282c34',
        text: cs.getPropertyValue('--text').trim() || '#eef0f4',
        muted: cs.getPropertyValue('--text-muted').trim() || '#8b92a1',
        gold: cs.getPropertyValue('--gold').trim() || '#e5b84b',
        green: cs.getPropertyValue('--green').trim() || '#22c55e',
        border: cs.getPropertyValue('--border').trim() || 'rgba(255,255,255,0.08)'
    };
}

function buildLineAreaGradient(chart, baseColor, topAlpha, midAlpha, lowAlpha) {
    var area = chart.chartArea;
    var top = area ? area.top : 0;
    var bottom = area ? area.bottom : (chart.height || 220);
    var g = chart.ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, colorWithAlpha(baseColor, topAlpha));
    g.addColorStop(0.45, colorWithAlpha(baseColor, midAlpha));
    g.addColorStop(0.85, colorWithAlpha(baseColor, lowAlpha));
    g.addColorStop(1, colorWithAlpha(baseColor, 0));
    return g;
}

/* Garis logam: emas tua di kiri, kilau champagne di tengah, emas penuh di kanan */
function chartMetalStroke(chart, color) {
    var area = chart.chartArea;
    if (!area || !(area.right > area.left)) return color;
    var g = chart.ctx.createLinearGradient(area.left, 0, area.right, 0);
    g.addColorStop(0, chartDarken(color, 0.10));
    g.addColorStop(0.5, chartLighten(color, 0.32));
    g.addColorStop(1, color);
    return g;
}

function updateCharts(prefiltered) {
    if (typeof Chart === 'undefined') return;
    bindChartOutsideTap();
    applyChartFont();

    var sourceData = prefiltered || getFilteredData();
    var themeNow = localStorage.getItem(THEME_KEY) || 'charcoal';
    var isMobile = window.innerWidth <= 900;
    var isTouchUI = isMobile || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var chartEvents = isTouchUI ? ['click'] : ['mousemove', 'mouseout', 'click'];
    var colors = getChartColors();
    var gridColor = colorWithAlpha(colors.muted, 0.11);
    var animDur = prefersReducedMotion() ? 0 : 850;
    var activeExpMonthIdx = getActiveExpMonthIndex();
    var nowMonthIdx = new Date().getMonth();
    /* Kunci rebuild ikut palet warna: Obsidian & Charcoal berbagi nilai tema yang sama
       tetapi warnanya berbeda, jadi nama tema saja tidak cukup. */
    var chartKey = [themeNow, colors.gold, colors.green, colors.surface1, colors.muted].join('|');
    var needsRebuild = (_chartThemeKey !== chartKey) || (_chartIsMobile !== isMobile);
    if (needsRebuild) {
        try { if (chartBulanInstance) { chartBulanInstance.destroy(); chartBulanInstance = null; } } catch { /* abaikan */ }
        try { if (chartWOInstance) { chartWOInstance.destroy(); chartWOInstance = null; } } catch { /* abaikan */ }
        _chartThemeKey = chartKey;
        _chartIsMobile = isMobile;
    }

    var bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var bulanFull = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var perBulanExp = Array(12).fill(0);
    var perBulanCal = Array(12).fill(0);
    sourceData.forEach(function (i) {
        if (i.tglExp) {
            var dExp = parseItemLocalDate(i.tglExp);
            if (dExp) perBulanExp[dExp.getMonth()]++;
        }
        if (i.tglCal) {
            var dCal = parseItemLocalDate(i.tglCal);
            if (dCal) perBulanCal[dCal.getMonth()]++;
        }
    });

    var hasAnyLineData = perBulanExp.some(function (v) { return v > 0; })
        || perBulanCal.some(function (v) { return v > 0; });

    var ctx1 = document.getElementById('chartBulan');
    if (ctx1) {
        try {
            if (chartBulanInstance) {
                chartBulanInstance.data.datasets[0].data = perBulanExp;
                if (chartBulanInstance.data.datasets[1]) {
                    chartBulanInstance.data.datasets[1].data = perBulanCal;
                }
                chartBulanInstance._calData = perBulanCal;
                chartBulanInstance._uiColors = colors;
                chartBulanInstance._activeExpMonthIdx = activeExpMonthIdx;
                chartBulanInstance._nowIdx = nowMonthIdx;
                if (!chartBulanInstance._hadData && hasAnyLineData && animDur > 0) {
                    chartBulanInstance._hadData = true;
                    chartBulanInstance._revealActive = true;
                    chartBulanInstance._reveal = 0;
                }
                chartBulanInstance.update(animDur ? undefined : 'none');
            } else {
                var lineEffectsPlugin = {
                    id: 'lineEffectsPlugin',
                    beforeInit: function (chart) {
                        chart._hadData = hasAnyLineData;
                        chart._revealActive = hasAnyLineData && animDur > 0;
                        chart._reveal = chart._revealActive ? 0 : 1;
                        /* Status awal untuk opsi scriptable (titik, label sumbu) agar benar sejak render pertama */
                        chart._uiColors = colors;
                        chart._activeExpMonthIdx = activeExpMonthIdx;
                        chart._nowIdx = nowMonthIdx;
                    },
                    beforeDatasetsDraw: function (chart) {
                        /* Pita tipis penanda bulan berjalan */
                        var bArea = chart.chartArea;
                        var bScale = chart.scales && chart.scales.x;
                        if (bArea && bScale && typeof chart._nowIdx === 'number') {
                            var bUi = chart._uiColors || colors;
                            var bx = bScale.getPixelForValue(chart._nowIdx);
                            var bHalf = bArea.width / 22;
                            var bl = Math.max(bArea.left, bx - bHalf);
                            var br = Math.min(bArea.right, bx + bHalf);
                            if (isFinite(bl) && isFinite(br) && br > bl) {
                                var bc = chart.ctx;
                                bc.save();
                                var bg = bc.createLinearGradient(0, bArea.top, 0, bArea.bottom);
                                bg.addColorStop(0, colorWithAlpha(bUi.gold, 0));
                                bg.addColorStop(0.4, colorWithAlpha(bUi.gold, 0.07));
                                bg.addColorStop(1, colorWithAlpha(bUi.gold, 0.015));
                                bc.fillStyle = bg;
                                bc.fillRect(bl, bArea.top, br - bl, bArea.height);
                                bc.restore();
                            }
                        }
                        if (chart._revealActive && chart._reveal < 1 && chart.chartArea) {
                            var rArea = chart.chartArea;
                            var rc = chart.ctx;
                            rc.save();
                            rc.beginPath();
                            rc.rect(rArea.left - 8, 0, (rArea.width + 16) * chart._reveal, chart.height);
                            rc.clip();
                            chart._didRevealClip = true;
                        }
                        var active = (chart.tooltip && chart.tooltip.getActiveElements)
                            ? chart.tooltip.getActiveElements()
                            : [];
                        if ((!active || !active.length) && chart.getActiveElements) {
                            active = chart.getActiveElements();
                        }
                        if (!active || !active.length) return;
                        var ptEl = active[0].element;
                        var area = chart.chartArea;
                        if (!ptEl || !area) return;
                        var ui = chart._uiColors || colors;
                        var c = chart.ctx;
                        c.save();
                        var vGrad = c.createLinearGradient(0, area.top, 0, area.bottom);
                        vGrad.addColorStop(0, colorWithAlpha(ui.gold, 0.05));
                        vGrad.addColorStop(0.5, colorWithAlpha(ui.gold, 0.42));
                        vGrad.addColorStop(1, colorWithAlpha(ui.gold, 0.05));
                        c.beginPath();
                        c.setLineDash([3, 3]);
                        c.lineWidth = 1;
                        c.strokeStyle = vGrad;
                        c.moveTo(ptEl.x, area.top);
                        c.lineTo(ptEl.x, area.bottom);
                        c.stroke();
                        c.restore();
                    },
                    beforeDatasetDraw: function (chart, args) {
                        if (args.index === 0) {
                            var ui = chart._uiColors || colors;
                            var c = chart.ctx;
                            c.save();
                            c.shadowColor = colorWithAlpha(ui.gold, 0.5);
                            c.shadowBlur = 12;
                            c.shadowOffsetY = 2;
                            chart._goldShadowActive = true;
                        }
                    },
                    afterDatasetDraw: function (chart, args) {
                        if (args.index === 0 && chart._goldShadowActive) {
                            chart.ctx.restore();
                            chart._goldShadowActive = false;
                        }
                    },
                    afterDatasetsDraw: function (chart) {
                        var ui = chart._uiColors || colors;
                        var activeArr = (chart.tooltip && chart.tooltip.getActiveElements)
                            ? chart.tooltip.getActiveElements()
                            : (chart.getActiveElements ? chart.getActiveElements() : []);
                        var activeMap = {};
                        if (activeArr) {
                            activeArr.forEach(function (item) {
                                activeMap[item.datasetIndex + ':' + item.index] = true;
                            });
                        }
                        var c = chart.ctx;
                        c.save();
                        [0, 1].forEach(function (dsIdx) {
                            if (typeof chart.isDatasetVisible === 'function' && !chart.isDatasetVisible(dsIdx)) return;
                            var meta = chart.getDatasetMeta(dsIdx);
                            var ds = chart.data.datasets[dsIdx];
                            if (!meta || !meta.data || !ds) return;
                            var baseCol = dsIdx === 0 ? ui.gold : ui.green;
                            meta.data.forEach(function (pt, idx) {
                                if (!pt || pt.skip) return;
                                var val = Number(ds.data[idx]) || 0;
                                var isHovered = !!activeMap[dsIdx + ':' + idx];
                                var isFilteredPt = dsIdx === 0 && chart._activeExpMonthIdx === idx;
                                /* Titik diam: cincin tipis hanya untuk seri Due; seri lain baru bersinar saat disorot */
                                var isRestingDue = dsIdx === 0 && val > 0;
                                if (!isHovered && !isFilteredPt && !isRestingDue) return;

                                var strong = isHovered || isFilteredPt;
                                var ptCol = isFilteredPt ? ui.green : baseCol;
                                var baseR = (pt.options && pt.options.radius) ? pt.options.radius : 3.4;
                                var haloR = baseR + (strong ? 6.5 : 3.6);
                                var haloAlpha = strong ? 0.28 : 0.09;

                                c.beginPath();
                                c.arc(pt.x, pt.y, haloR, 0, Math.PI * 2);
                                c.fillStyle = colorWithAlpha(ptCol, haloAlpha);
                                c.fill();

                                if (strong) {
                                    c.beginPath();
                                    c.arc(pt.x, pt.y, baseR + 2.5, 0, Math.PI * 2);
                                    c.strokeStyle = colorWithAlpha(ptCol, 0.55);
                                    c.lineWidth = 1.5;
                                    c.stroke();
                                }
                            });
                        });
                        c.restore();
                        if (chart._didRevealClip) {
                            chart.ctx.restore();
                            chart._didRevealClip = false;
                        }
                    }
                };

                chartBulanInstance = new Chart(ctx1, {
                    type: 'line',
                    data: {
                        labels: bulan,
                        datasets: [{
                            label: 'Due (Exp)',
                            order: 1,
                            data: perBulanExp,
                            borderColor: function (context) {
                                return chartMetalStroke(context.chart, colors.gold);
                            },
                            backgroundColor: function (context) {
                                return buildLineAreaGradient(context.chart, colors.gold, 0.26, 0.12, 0.04);
                            },
                            borderWidth: isMobile ? 2.6 : 3,
                            borderCapStyle: 'round',
                            borderJoinStyle: 'round',
                            /* Titik hollow: isi mengikuti permukaan kartu, tepi emas. Bulan nol tidak diberi titik. */
                            pointRadius: function (context) {
                                if (context.chart._activeExpMonthIdx === context.dataIndex) return isMobile ? 5 : 6;
                                return (Number(context.raw) || 0) > 0 ? (isMobile ? 2.6 : 3.2) : 0;
                            },
                            pointBackgroundColor: function (context) {
                                var ui = context.chart._uiColors || colors;
                                return context.chart._activeExpMonthIdx === context.dataIndex ? ui.green : ui.surface1;
                            },
                            pointBorderColor: function (context) {
                                var ui = context.chart._uiColors || colors;
                                return context.chart._activeExpMonthIdx === context.dataIndex ? ui.text : ui.gold;
                            },
                            pointBorderWidth: function (context) {
                                return context.chart._activeExpMonthIdx === context.dataIndex ? 2 : 1.7;
                            },
                            pointHoverRadius: isTouchUI ? 6 : 7,
                            pointHoverBackgroundColor: colors.gold,
                            pointHoverBorderColor: colors.text,
                            pointHoverBorderWidth: 2,
                            fill: 'origin',
                            tension: 0.4
                        }, {
                            label: 'Calibrated',
                            order: 2,
                            data: perBulanCal,
                            borderColor: colorWithAlpha(colors.green, 0.7),
                            backgroundColor: function (context) {
                                return buildLineAreaGradient(context.chart, colors.green, 0.13, 0.065, 0.025);
                            },
                            borderWidth: isMobile ? 1.3 : 1.6,
                            borderCapStyle: 'round',
                            borderJoinStyle: 'round',
                            pointBackgroundColor: colors.surface1,
                            pointBorderColor: colors.green,
                            pointBorderWidth: 1.4,
                            pointRadius: function (context) {
                                return (Number(context.raw) || 0) > 0 ? (isMobile ? 1.8 : 2.4) : 0;
                            },
                            pointHoverRadius: isTouchUI ? 5.5 : 6.2,
                            pointHoverBackgroundColor: colors.green,
                            pointHoverBorderColor: colors.text,
                            pointHoverBorderWidth: 2,
                            fill: 'origin',
                            tension: 0.4
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        layout: {
                            padding: { top: 8, right: 10, left: 4, bottom: 0 }
                        },
                        events: chartEvents,
                        animation: {
                            duration: animDur,
                            easing: 'easeOutQuart',
                            onProgress: function (anim) {
                                var ch = anim.chart;
                                if (ch && ch._revealActive) {
                                    ch._reveal = anim.numSteps > 1 ? Math.min(1, anim.currentStep / anim.numSteps) : 1;
                                }
                            },
                            onComplete: function (anim) {
                                var ch = anim.chart;
                                if (ch) {
                                    ch._revealActive = false;
                                    ch._reveal = 1;
                                }
                            }
                        },
                        interaction: { mode: 'index', intersect: false },
                        onClick: function (evt) {
                            if (!chartBulanInstance) return;
                            var pts = chartBulanInstance.getElementsAtEventForMode(evt, 'index', { intersect: false }, true);
                            if (pts && pts.length > 0) filterByExpMonthIndex(pts[0].index);
                        },
                        scales: {
                            y: {
                                beginAtZero: true,
                                grace: '10%',
                                border: { display: false },
                                ticks: {
                                    color: colors.muted,
                                    font: { family: CHART_FONT_MONO, size: isMobile ? 9 : 10 },
                                    precision: 0,
                                    maxTicksLimit: 5,
                                    padding: 8
                                },
                                grid: {
                                    color: gridColor,
                                    drawBorder: false,
                                    drawTicks: false,
                                    tickLength: 0,
                                    tickBorderDash: [2, 5]
                                }
                            },
                            x: {
                                border: { display: false },
                                ticks: {
                                    /* Bulan berjalan = emas tebal; bulan yang sedang difilter = hijau tebal */
                                    color: function (context) {
                                        var ch = context.chart;
                                        var ui = ch._uiColors || colors;
                                        var v = (context.tick && typeof context.tick.value === 'number') ? context.tick.value : context.index;
                                        if (v === ch._activeExpMonthIdx) return ui.green;
                                        return v === ch._nowIdx ? ui.gold : ui.muted;
                                    },
                                    font: function (context) {
                                        var ch = context.chart;
                                        var v = (context.tick && typeof context.tick.value === 'number') ? context.tick.value : context.index;
                                        var on = v === ch._nowIdx || v === ch._activeExpMonthIdx;
                                        return { family: CHART_FONT_UI, size: isMobile ? 9 : 10.5, weight: on ? '700' : '500' };
                                    },
                                    maxRotation: 0,
                                    autoSkip: true,
                                    maxTicksLimit: isMobile ? 6 : 12,
                                    padding: 6
                                },
                                grid: { display: false, drawBorder: false }
                            }
                        },
                        plugins: {
                            legend: {
                                display: true,
                                position: 'top',
                                align: 'end',
                                labels: {
                                    color: colors.muted,
                                    font: { size: isMobile ? 9.5 : 10.5, weight: '500' },
                                    padding: isMobile ? 8 : 12,
                                    usePointStyle: true,
                                    boxWidth: 7,
                                    boxHeight: 7,
                                    generateLabels: function (chart) {
                                        return (chart.data.datasets || []).map(function (ds, idx) {
                                            var sum = (ds.data || []).reduce(function (a, b) { return a + (Number(b) || 0); }, 0);
                                            var isHidden = typeof chart.isDatasetVisible === 'function' ? !chart.isDatasetVisible(idx) : false;
                                            return {
                                                text: ds.label + ' (' + sum + ')',
                                                color: colors.muted,
                                                fontColor: colors.muted,
                                                fillStyle: idx === 0 ? colors.gold : colors.green,
                                                strokeStyle: idx === 0 ? colors.gold : colors.green,
                                                lineWidth: 1.5,
                                                hidden: isHidden,
                                                datasetIndex: idx,
                                                pointStyle: 'circle'
                                            };
                                        });
                                    }
                                }
                            },
                            tooltip: {
                                events: chartEvents,
                                backgroundColor: colorWithAlpha(colors.surface1, 0.97),
                                titleColor: colors.gold,
                                titleFont: { size: 11.5, weight: '700' },
                                bodyColor: colors.text,
                                bodyFont: { size: 11.5, weight: '600' },
                                footerColor: colors.muted,
                                footerFont: { size: 10, weight: '500' },
                                borderColor: colorWithAlpha(colors.gold, 0.38),
                                borderWidth: 1,
                                cornerRadius: 10,
                                padding: { top: 9, right: 12, bottom: 9, left: 12 },
                                titleMarginBottom: 6,
                                bodySpacing: 5,
                                footerMarginTop: 8,
                                caretSize: 5,
                                caretPadding: 8,
                                boxPadding: 5,
                                usePointStyle: true,
                                displayColors: true,
                                callbacks: {
                                    title: function (items) {
                                        if (!items || !items.length) return '';
                                        var idx = items[0].dataIndex;
                                        return bulanFull[idx] || items[0].label;
                                    },
                                    label: function (context) {
                                        return ' ' + context.dataset.label + ': ' + context.parsed.y + ' Inst';
                                    },
                                    labelColor: function (context) {
                                        var col = context.datasetIndex === 0 ? colors.gold : colors.green;
                                        return { borderColor: col, backgroundColor: col, borderWidth: 0 };
                                    },
                                    footer: function () {
                                        return 'Tap/click point to filter Due (Exp) month';
                                    }
                                }
                            }
                        }
                    },
                    plugins: [lineEffectsPlugin]
                });
                chartBulanInstance._calData = perBulanCal;
                chartBulanInstance._uiColors = colors;
                chartBulanInstance._activeExpMonthIdx = activeExpMonthIdx;
                chartBulanInstance._nowIdx = nowMonthIdx;
            }
        } catch (e) { console.error('Line chart error:', e); }
    }

    var pr = 0, un = 0;
    sourceData.forEach(function (i) { if (hasCalWO(i)) pr++; else un++; });
    var totalWO = pr + un;
    var pctWO = totalWO > 0 ? Math.round((pr / totalWO) * 100) : 0;
    /* Ujung cincin dibulatkan hanya bila busur emas cukup panjang untuk dua ujung bulat (>= 5%)
       dan bukan lingkaran penuh; di luar itu ujung dibiarkan lurus agar bentuknya selalu bersih. */
    var ringFrac = totalWO > 0 ? pr / totalWO : 0;
    var ringRadius = (ringFrac >= 0.05 && ringFrac < 0.995) ? 7 : 0;

    var ctx2 = document.getElementById('chartWO');
    if (ctx2) {
        try {
            if (chartWOInstance) {
                chartWOInstance.data.datasets[0].data = [pr, un];
                chartWOInstance.data.datasets[0].borderRadius = ringRadius;
                chartWOInstance._pctWO = pctWO;
                chartWOInstance._uiColors = colors;
                if (chartWOInstance.config && chartWOInstance.config.options && chartWOInstance.config.options.plugins && chartWOInstance.config.options.plugins.centerText) {
                    chartWOInstance.config.options.plugins.centerText.pct = pctWO;
                }
                if (chartWOInstance.options && chartWOInstance.options.plugins && chartWOInstance.options.plugins.centerText) {
                    chartWOInstance.options.plugins.centerText.pct = pctWO;
                }
                chartWOInstance.update(animDur ? undefined : 'none');
            } else {
                /* Segmen "With WO": gradien kerucut (conic) logam sepanjang busur; sisanya transparan
                   karena jalur (track) digambar terpisah di bawahnya. */
                var arcFill = function (context) {
                    var chart = context.chart;
                    var ui = chart._uiColors || colors;
                    if (context.dataIndex !== 0) return 'rgba(0, 0, 0, 0)';
                    var area = chart.chartArea;
                    if (!area) return ui.gold;
                    var vals = chart.data.datasets[0].data;
                    var v0 = Number(vals[0]) || 0;
                    var tot = v0 + (Number(vals[1]) || 0);
                    var frac = tot > 0 ? Math.min(1, Math.max(0.02, v0 / tot)) : 1;
                    var cx = (area.left + area.right) / 2;
                    var cy = (area.top + area.bottom) / 2;
                    var cc = chart.ctx;
                    try {
                        if (typeof cc.createConicGradient === 'function' && isFinite(cx) && isFinite(cy)) {
                            var cg = cc.createConicGradient(-Math.PI / 2, cx, cy);
                            if (frac >= 0.985) {
                                /* Lingkaran hampir/tepat penuh: warna awal = warna akhir agar tidak ada sambungan di jam 12 */
                                cg.addColorStop(0, ui.gold);
                                cg.addColorStop(0.5, chartLighten(ui.gold, 0.30));
                                cg.addColorStop(1, ui.gold);
                            } else {
                                cg.addColorStop(0, chartDarken(ui.gold, 0.12));
                                cg.addColorStop(frac * 0.55, chartLighten(ui.gold, 0.30));
                                cg.addColorStop(frac, ui.gold);
                                cg.addColorStop(1, ui.gold);
                            }
                            return cg;
                        }
                    } catch { /* gunakan cadangan di bawah */ }
                    var lg = cc.createLinearGradient(area.left, area.top, area.right, area.bottom);
                    lg.addColorStop(0, chartLighten(ui.gold, 0.28));
                    lg.addColorStop(1, chartDarken(ui.gold, 0.12));
                    return lg;
                };

                var ringPlugin = {
                    id: 'ringPlugin',
                    beforeInit: function (chart) { chart._uiColors = colors; },
                    /* Jalur cincin penuh di bawah segmen emas */
                    beforeDatasetsDraw: function (chart) {
                        var ui = chart._uiColors || colors;
                        var meta = chart.getDatasetMeta(0);
                        var arc = meta && meta.data && meta.data[0];
                        if (!arc) return;
                        var g = arc.getProps(['x', 'y', 'innerRadius', 'outerRadius']);
                        if (!isFinite(g.x) || !isFinite(g.y) || !(g.outerRadius > 0) || !(g.innerRadius >= 0)) return;
                        var c = chart.ctx;
                        c.save();
                        c.beginPath();
                        c.arc(g.x, g.y, g.outerRadius, 0, Math.PI * 2, false);
                        c.arc(g.x, g.y, g.innerRadius, 0, Math.PI * 2, true);
                        c.closePath();
                        c.fillStyle = colorWithAlpha(ui.muted, 0.15);
                        c.fill();
                        c.restore();
                    },
                    /* Cahaya halus di sekeliling busur emas (segmen kedua transparan sehingga tidak ikut bersinar) */
                    beforeDatasetDraw: function (chart, args) {
                        if (args.index !== 0) return;
                        var ui = chart._uiColors || colors;
                        var c = chart.ctx;
                        c.save();
                        c.shadowColor = colorWithAlpha(ui.gold, 0.42);
                        c.shadowBlur = 14 * (chart.currentDevicePixelRatio || 1);
                        chart._ringGlowActive = true;
                    },
                    afterDatasetDraw: function (chart, args) {
                        if (args.index === 0 && chart._ringGlowActive) {
                            chart.ctx.restore();
                            chart._ringGlowActive = false;
                        }
                    }
                };

                var centerTextPlugin = {
                    id: 'centerTextPlugin',
                    afterDraw: function (chart) {
                        var ui = chart._uiColors || colors;
                        var c = chart.ctx;
                        var area = chart.chartArea;
                        var cx = area ? (area.left + area.right) / 2 : chart.width / 2;
                        var cy = area ? (area.top + area.bottom) / 2 : chart.height / 2;
                        var d = chart.data.datasets[0].data;
                        var a0 = Number(d[0]) || 0;
                        var a1 = Number(d[1]) || 0;
                        var tot = a0 + a1;
                        var pctCfg = chart.options && chart.options.plugins && chart.options.plugins.centerText;
                        var pctVal = typeof chart._pctWO === 'number'
                            ? chart._pctWO
                            : (pctCfg && typeof pctCfg.pct === 'number' ? pctCfg.pct : 0);
                        var act = chart.getActiveElements ? chart.getActiveElements() : [];
                        var hi = (act && act.length) ? act[0].index : -1;

                        /* Teks tengah: ringkasan persen; saat segmen disorot, tampilkan jumlah segmen itu */
                        var big, unit = '', label, sub, labelCol = ui.gold;
                        if (hi === 0 || hi === 1) {
                            var hv = hi === 0 ? a0 : a1;
                            big = String(hv);
                            label = hi === 0 ? 'WITH WO' : 'NO WO';
                            labelCol = hi === 0 ? ui.gold : ui.muted;
                            sub = (tot > 0 ? Math.round((hv / tot) * 100) : 0) + '% of ' + tot;
                        } else {
                            big = String(Math.round(pctVal));
                            unit = '%';
                            label = 'WITH WO';
                            sub = a0 + ' of ' + tot + ' Inst';
                        }

                        var bigPx = isMobile ? 24 : 28;
                        var unitPx = isMobile ? 12 : 14;
                        var holeR = area ? Math.min(area.right - area.left, area.bottom - area.top) / 2 * 0.8 : 60;
                        c.save();
                        c.textBaseline = 'middle';
                        c.textAlign = 'left';
                        c.font = '800 ' + bigPx + 'px ' + CHART_FONT_UI;
                        var wBig = c.measureText(big).width;
                        c.font = '700 ' + unitPx + 'px ' + CHART_FONT_UI;
                        var wUnit = unit ? c.measureText(unit).width + 1 : 0;
                        var x0 = cx - (wBig + wUnit) / 2;
                        var yBig = cy - (holeR < 46 ? 4 : 9);

                        c.font = '800 ' + bigPx + 'px ' + CHART_FONT_UI;
                        c.fillStyle = ui.text;
                        c.fillText(big, x0, yBig);
                        if (unit) {
                            c.font = '700 ' + unitPx + 'px ' + CHART_FONT_UI;
                            c.fillStyle = ui.muted;
                            c.fillText(unit, x0 + wBig + 1, yBig - bigPx * 0.17);
                        }

                        c.textAlign = 'center';
                        if ('letterSpacing' in c) c.letterSpacing = '1.4px';
                        c.font = '700 9.5px ' + CHART_FONT_UI;
                        c.fillStyle = labelCol;
                        c.fillText(label, cx, yBig + bigPx * 0.62 + 4);
                        if (holeR >= 46) {
                            if ('letterSpacing' in c) c.letterSpacing = '0.3px';
                            c.font = '600 10px ' + CHART_FONT_UI;
                            c.fillStyle = ui.muted;
                            c.fillText(sub, cx, yBig + bigPx * 0.62 + 19);
                        }
                        c.restore();
                    }
                };
                chartWOInstance = new Chart(ctx2, {
                    type: 'doughnut',
                    data: {
                        labels: ['With WO', 'Without WO'],
                        datasets: [{
                            data: [pr, un],
                            backgroundColor: arcFill,
                            hoverBackgroundColor: arcFill,
                            borderWidth: 0,
                            hoverBorderWidth: 0,
                            borderRadius: ringRadius,
                            hoverOffset: isTouchUI ? 0 : 4
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        events: chartEvents,
                        cutout: '80%',
                        animation: {
                            animateScale: !prefersReducedMotion(),
                            animateRotate: !prefersReducedMotion(),
                            duration: animDur
                        },
                        plugins: {
                            centerText: { pct: pctWO },
                            tooltip: { enabled: false },
                            legend: {
                                position: 'bottom',
                                labels: {
                                    color: colors.muted,
                                    font: { size: isMobile ? 10 : 11, weight: '500' },
                                    padding: 12,
                                    usePointStyle: true,
                                    boxWidth: 7,
                                    boxHeight: 7,
                                    generateLabels: function (chart) {
                                        var data = chart.data;
                                        if (data.labels.length && data.datasets.length) {
                                            return data.labels.map(function (label, idx) {
                                                var meta = chart.getDatasetMeta(0);
                                                var ds = data.datasets[0];
                                                var arc = meta.data[idx];
                                                var isHidden = typeof chart.getDataVisibility === 'function'
                                                    ? !chart.getDataVisibility(idx)
                                                    : !!(arc && arc.hidden);
                                                var swatch = idx === 0 ? colors.gold : colorWithAlpha(colors.muted, 0.4);
                                                return {
                                                    text: label + ' (' + ds.data[idx] + ')',
                                                    color: colors.muted,
                                                    fontColor: colors.muted,
                                                    fillStyle: swatch,
                                                    strokeStyle: swatch,
                                                    lineWidth: 1,
                                                    hidden: isNaN(ds.data[idx]) || isHidden,
                                                    index: idx,
                                                    pointStyle: 'circle'
                                                };
                                            });
                                        }
                                        return [];
                                    }
                                }
                            }
                        }
                    },
                    plugins: [ringPlugin, centerTextPlugin]
                });
                chartWOInstance._pctWO = pctWO;
                chartWOInstance._uiColors = colors;
            }
        } catch (e) { console.error('Donut chart error:', e); }
    }
}

/* ==========================================================
   FILTER & DROPDOWN OPTION BUILDERS
   ========================================================== */
function updateFilterOptions() {
    var blSet = new Set(), expSet = new Set(), thSet = new Set();
    allData.forEach(function (i) {
        if (i.tglCal) {
            var d = parseItemLocalDate(i.tglCal);
            if (d) {
                thSet.add(d.getFullYear().toString());
                blSet.add(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
            }
        }
        if (i.tglExp) {
            var de = parseItemLocalDate(i.tglExp);
            if (de) expSet.add(de.getFullYear() + '-' + String(de.getMonth() + 1).padStart(2, '0'));
        }
    });
    var bl = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    var s = document.getElementById('fBulanCal');
    if (s) {
        var currentBulan = s.value;
        s.innerHTML = '<option value="">Cal Month</option>';
        Array.from(blSet).sort().reverse().forEach(function (v) {
            var p = v.split('-');
            s.innerHTML += '<option value="' + v + '">' + bl[parseInt(p[1], 10) - 1] + ' ' + p[0] + '</option>';
        });
        s.value = currentBulan;
    }

    var expSel = document.getElementById('fBulanExp');
    if (expSel) {
        var currentExp = expSel.value;
        expSel.innerHTML = '<option value="">Exp Month</option>';
        Array.from(expSet).sort().forEach(function (v) {
            var p = v.split('-');
            expSel.innerHTML += '<option value="' + v + '">' + bl[parseInt(p[1], 10) - 1] + ' ' + p[0] + '</option>';
        });
        if (currentExp && currentExp.indexOf('m:') === 0) {
            var mIdx = parseInt(currentExp.slice(2), 10) - 1;
            if (mIdx >= 0 && mIdx <= 11) {
                var dyn = document.createElement('option');
                dyn.value = currentExp;
                dyn.textContent = bl[mIdx] + ' (All Years)';
                expSel.appendChild(dyn);
            }
        }
        expSel.value = currentExp;
    }

    var sTh = document.getElementById('fTahun');
    if (sTh) {
        var currentTahun = sTh.value;
        sTh.innerHTML = '<option value="">All Years</option>';
        Array.from(thSet).sort().reverse().forEach(function (v) {
            sTh.innerHTML += '<option value="' + v + '">' + v + '</option>';
        });
        sTh.value = currentTahun;
    }
}

function loadDropdownOptions() {
    var deptSet = new Set(), secSet = new Set();
    allData.forEach(function (i) {
        if (i.deptPlant) deptSet.add(i.deptPlant);
        if (i.section) secSet.add(i.section);
    });
    var deptSel = document.getElementById('mDeptPlantSelect');
    if (deptSel) {
        deptSel.innerHTML = '<option value="">-- Select or type below --</option>';
        Array.from(deptSet).sort().forEach(function (v) {
            deptSel.innerHTML += '<option value="' + escHTML(v) + '">' + escHTML(v) + '</option>';
        });
    }
    var secSel = document.getElementById('mSectionSelect');
    if (secSel) {
        secSel.innerHTML = '<option value="">-- Select or type below --</option>';
        Array.from(secSet).sort().forEach(function (v) {
            secSel.innerHTML += '<option value="' + escHTML(v) + '">' + escHTML(v) + '</option>';
        });
    }
}

function renderMobileList(listId, filterKey, dataArray, emptyMsg) {
    var list = document.getElementById(listId);
    if (!list) return;
    if (!dataArray || dataArray.length === 0) {
        list.innerHTML = '<div style="color:var(--text-muted);font-size:11.5px;padding:10px;text-align:center;font-style:italic">' + escHTML(emptyMsg) + '</div>';
        return;
    }
    var html = '';
    dataArray.forEach(function (v) {
        var isChecked = (filterCheckboxes[filterKey] && filterCheckboxes[filterKey][v]) ? 'checked' : '';
        html += '<label class="multi-cb">'
            + '<input type="checkbox" data-filter-mob="' + filterKey + '" data-val="' + escHTML(v) + '" ' + isChecked + '>'
            + '<span>' + escHTML(v) + '</span>'
            + '</label>';
    });
    list.innerHTML = html;
}

function loadMobileDeptOptions() {
    var deptSet = new Set();
    allData.forEach(function (i) { if (i.deptPlant) deptSet.add(i.deptPlant); });
    renderMobileList('mobileDeptList', 'fDeptPlant', Array.from(deptSet).sort(), 'No Dept/Plant data');
}

function loadMobileSectionOptions() {
    renderMobileList('mobileSectionList', 'fSection', getAvailableSections(), 'No sections for selected Dept');
}

function loadMobileSiteOptions() {
    var siteSet = new Set();
    allData.forEach(function (i) { if (i.site) siteSet.add(i.site); });
    renderMobileList('mobileSiteList', 'fSite', Array.from(siteSet).sort(), 'No Site data');
}

/* ==========================================================
   FORM & CRUD
   ========================================================== */
function isiDeptPlant() {
    var v = fVal('mDeptPlantSelect');
    if (v) setFVal('mDeptPlant', v);
}

function isiSection() {
    var v = fVal('mSectionSelect');
    if (v) setFVal('mSection', v);
}

function isiRemarks() {
    var quick = fVal('mKetQuick');
    var input = document.getElementById('mKet');
    if (!input) return;
    if (quick === 'Custom...') { input.value = ''; input.focus(); }
    else if (quick !== '') { input.value = quick; }
}

function validateCalDateField(showError) {
    var inp = document.getElementById('mTglCal');
    var err = document.getElementById('mTglCalErr');
    if (!inp) return true;
    var raw = inp.value.trim();
    if (!raw) { if (err) err.textContent = ''; return true; }
    var parsed = parseDate(raw);
    if (!parsed) {
        if (showError && err) err.textContent = 'Invalid date format. Use DD/MM/YYYY.';
        return false;
    }
    if (err) err.textContent = '';
    return true;
}

function computeExpiry(oldItem, tglCal, period) {
    if (oldItem && parseDate(oldItem.tglCal) === tglCal && (!tglCal || getPeriod(oldItem) === period)) {
        var stored = parseDate(oldItem.tglExp);
        if (stored) return stored;
    }
    var d = ymdToLocalDate(tglCal);
    return d ? localDateToYMD(addMonthsClamped(d, period)) : '';
}

function hitungExpired() {
    var raw = fVal('mTglCal').trim();
    var c = parseDate(raw);
    var p = parseInt(fVal('mPeriod'), 10);
    if ((raw && !c) || !p) { setFVal('mTglExp', ''); return; }
    var eid = fVal('editId');
    var oldItem = eid ? allData.find(function (x) { return x.id === eid; }) : null;
    setFVal('mTglExp', ymdToDMY(computeExpiry(oldItem, c, p)));
}

function readRangeFromForm() {
    var minEl = document.getElementById('mCalRangeMin');
    var maxEl = document.getElementById('mCalRangeMax');
    if (minEl || maxEl) {
        return formatCalRangeText(minEl ? minEl.value : '', maxEl ? maxEl.value : '');
    }
    return sanitizeInput(fVal('mCalRange'));
}

function getFormRangeBounds() {
    var minEl = document.getElementById('mCalRangeMin');
    var maxEl = document.getElementById('mCalRangeMax');
    var minRaw, maxRaw;
    if (minEl || maxEl) {
        minRaw = minEl ? minEl.value : '';
        maxRaw = maxEl ? maxEl.value : '';
    } else {
        var parsed = parseCalRangeText(fVal('mCalRange'));
        minRaw = parsed.min;
        maxRaw = parsed.max;
    }
    var min = parseNumInput(minRaw);
    var max = parseNumInput(maxRaw);
    var valid = !isNaN(min) && !isNaN(max) && max !== min;
    return { min: min, max: max, span: valid ? (max - min) : 0, valid: valid };
}

function setCalResultSwitch(isOn, focusInput) {
    var btn = document.getElementById('btnToggleCalResult');
    var panel = document.getElementById('calResPanel');
    var hdr = document.getElementById('calSwitchHdr');
    var badge = document.getElementById('calSwitchStatus');
    var on = !!isOn;
    if (btn) {
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    if (panel) panel.style.display = on ? 'block' : 'none';
    if (hdr) hdr.classList.toggle('is-collapsed', !on);
    if (badge && !on) {
        badge.textContent = 'OFF';
        badge.className = 'cal-switch-badge';
    } else if (on) {
        updateCalPointsCalc();
        if (focusInput) {
            var rEl = document.getElementById('mCalRangeMin') || document.getElementById('mCalRange');
            if (rEl) setTimeout(function () { try { rEl.focus(); } catch { /* abaikan */ } }, 40);
        }
    }
}

function addCalPointRowHTML(pt) {
    var p = pt || {};
    var inpAuto = p._inpAuto ? ' data-auto="1"' : '';
    var tgtAuto = p._tgtAuto ? ' data-auto="1"' : '';
    return '<tr>'
        + '<td><input type="text" data-cfield="inp"' + inpAuto + ' value="' + escHTML(strVal(p.inp)) + '" placeholder="%" autocomplete="off"></td>'
        + '<td><input type="text" data-cfield="target"' + tgtAuto + ' value="' + escHTML(strVal(p.target)) + '" placeholder="Target" inputmode="decimal" autocomplete="off"></td>'
        + '<td><input type="text" data-cfield="actual" value="' + escHTML(strVal(p.actual)) + '" placeholder="Actual" inputmode="decimal" autocomplete="off"></td>'
        + '<td class="v-err-cell">-</td>'
        + '<td class="v-st-cell">-</td>'
        + '<td><button type="button" class="btn-verif-del-row" title="Remove point">&times;</button></td>'
        + '</tr>';
}

function refreshCalPointPlaceholders() {
    var rows = document.querySelectorAll('#calPtsBody tr');
    var total = rows.length;
    var bounds = getFormRangeBounds();
    rows.forEach(function (tr, idx) {
        var inpEl = tr.querySelector('[data-cfield="inp"]');
        var tgtEl = tr.querySelector('[data-cfield="target"]');
        var ratio = total > 1 ? (idx / (total - 1)) : 0;
        if (inpEl) {
            inpEl.placeholder = total > 0 ? (fmtNum(parseFloat((ratio * 100).toFixed(2))) + '%') : '%';
        }
        if (tgtEl) {
            if (bounds.valid && total > 0) {
                tgtEl.placeholder = fmtNum(parseFloat((bounds.min + ratio * bounds.span).toFixed(4)));
            } else {
                tgtEl.placeholder = 'Target';
            }
        }
    });
}

function syncCalPointsLinear(source, targetTr) {
    var bounds = getFormRangeBounds();

    function applyRow(tr) {
        if (!tr) return;
        var inpEl = tr.querySelector('[data-cfield="inp"]');
        var tgtEl = tr.querySelector('[data-cfield="target"]');
        if (!inpEl || !tgtEl) return;

        if (source === 'target') {
            delete tgtEl.dataset.auto;
            var tRaw = tgtEl.value.trim();
            if (!tRaw) {
                if (inpEl.dataset.auto === '1') {
                    inpEl.value = '';
                    delete inpEl.dataset.auto;
                }
                return;
            }
            if (bounds.valid && (inpEl.value.trim() === '' || inpEl.dataset.auto === '1')) {
                var tNum = parseNumInput(tRaw);
                if (!isNaN(tNum)) {
                    var pct = ((tNum - bounds.min) / bounds.span) * 100;
                    inpEl.value = fmtNum(parseFloat(pct.toFixed(2))) + '%';
                    inpEl.dataset.auto = '1';
                }
            }
        } else if (source === 'inp') {
            delete inpEl.dataset.auto;
            var iRaw = inpEl.value.trim();
            if (!iRaw) {
                if (tgtEl.dataset.auto === '1') {
                    tgtEl.value = '';
                    delete tgtEl.dataset.auto;
                }
                return;
            }
            if (bounds.valid && (tgtEl.value.trim() === '' || tgtEl.dataset.auto === '1')) {
                var pctVal = parsePctInput(iRaw);
                if (!isNaN(pctVal)) {
                    var tVal = bounds.min + (pctVal / 100) * bounds.span;
                    tgtEl.value = fmtNum(parseFloat(tVal.toFixed(4)));
                    tgtEl.dataset.auto = '1';
                }
            }
        } else if (source === 'range') {
            if (!bounds.valid) return;
            var tCur = tgtEl.value.trim();
            var iCur = inpEl.value.trim();
            var tIsAuto = tgtEl.dataset.auto === '1';
            var iIsAuto = inpEl.dataset.auto === '1';

            if (tCur !== '' && !tIsAuto && (iCur === '' || iIsAuto)) {
                var tn = parseNumInput(tCur);
                if (!isNaN(tn)) {
                    var p2 = ((tn - bounds.min) / bounds.span) * 100;
                    inpEl.value = fmtNum(parseFloat(p2.toFixed(2))) + '%';
                    inpEl.dataset.auto = '1';
                }
            } else if (iCur !== '' && (tCur === '' || tIsAuto)) {
                var pv = parsePctInput(iCur);
                if (!isNaN(pv)) {
                    var tv = bounds.min + (pv / 100) * bounds.span;
                    tgtEl.value = fmtNum(parseFloat(tv.toFixed(4)));
                    tgtEl.dataset.auto = '1';
                }
            }
        }
    }

    if (source === 'range') {
        document.querySelectorAll('#calPtsBody tr').forEach(applyRow);
    } else if (targetTr) {
        applyRow(targetTr);
    }
}

function applyLinearPreset(count) {
    var bounds = getFormRangeBounds();
    var minEl = document.getElementById('mCalRangeMin');
    var maxEl = document.getElementById('mCalRangeMax');
    var hasPartialRange = !!(minEl && maxEl && (minEl.value.trim() || maxEl.value.trim()));

    if (!bounds.valid && !hasPartialRange && minEl && maxEl) {
        minEl.value = '4';
        maxEl.value = '20';
        if (!fVal('mCalUnit').trim()) setFVal('mCalUnit', 'mA');
        bounds = getFormRangeBounds();
    }

    var pts = [];
    for (var i = 0; i < count; i++) {
        var ratio = count > 1 ? (i / (count - 1)) : 0;
        var pctStr = fmtNum(parseFloat((ratio * 100).toFixed(2))) + '%';
        var tgtStr = bounds.valid ? fmtNum(parseFloat((bounds.min + ratio * bounds.span).toFixed(4))) : '';
        pts.push({ inp: pctStr, target: tgtStr, actual: '', _inpAuto: true, _tgtAuto: true });
    }
    var tb = document.getElementById('calPtsBody');
    if (tb) {
        tb.innerHTML = pts.map(addCalPointRowHTML).join('');
        updateCalPointsCalc();
    }
}

function readCalPointsFromForm() {
    var pts = [];
    document.querySelectorAll('#calPtsBody tr').forEach(function (tr) {
        var inp = tr.querySelector('[data-cfield="inp"]').value.trim();
        var target = tr.querySelector('[data-cfield="target"]').value.trim();
        var actual = tr.querySelector('[data-cfield="actual"]').value.trim();
        if (inp || target || actual) pts.push({ inp: inp, target: target, actual: actual });
    });
    return {
        calRange: readRangeFromForm(),
        calUnit: sanitizeInput(fVal('mCalUnit')),
        tolerance: sanitizeInput(fVal('mTolerance')),
        calPoints: pts
    };
}

function updateCalPointsCalc() {
    refreshCalPointPlaceholders();
    var formCal = readCalPointsFromForm();
    var allRows = document.querySelectorAll('#calPtsBody tr');
    var rowStates = [];
    allRows.forEach(function (tr) {
        var inp = tr.querySelector('[data-cfield="inp"]').value.trim();
        var target = tr.querySelector('[data-cfield="target"]').value.trim();
        var actual = tr.querySelector('[data-cfield="actual"]').value.trim();
        rowStates.push({ tr: tr, has: !!(inp || target || actual) });
    });

    var res = computeCalResult(formCal);
    var idx = 0;
    rowStates.forEach(function (r) {
        var errCell = r.tr.querySelector('.v-err-cell');
        var stCell = r.tr.querySelector('.v-st-cell');
        if (!r.has) {
            errCell.textContent = '-'; errCell.className = 'v-err-cell';
            stCell.textContent = '-'; stCell.className = 'v-st-cell';
            return;
        }
        var cp = res.points[idx++];
        errCell.textContent = cp ? cp.errText : '-';
        errCell.className = 'v-err-cell ' + (cp ? cp.stCls : '');
        stCell.textContent = cp ? cp.stText : '-';
        stCell.className = 'v-st-cell ' + (cp ? cp.stCls : '');
    });

    var maxEl = document.getElementById('vsMaxErr');
    var tolEl = document.getElementById('vsTol');
    var resEl = document.getElementById('vsResult');
    if (maxEl) maxEl.textContent = res.maxErrText;
    if (tolEl) tolEl.textContent = res.tolText;
    if (resEl) {
        resEl.textContent = res.resultText;
        resEl.className = 'vs-val ' + (res.cls === 'status-ok' ? 'ok' : (res.cls === 'status-exp' ? 'fail' : ''));
    }

    var btn = document.getElementById('btnToggleCalResult');
    var isOn = btn && btn.getAttribute('aria-checked') === 'true';
    var badge = document.getElementById('calSwitchStatus');
    if (badge && isOn) {
        if (res.hasPoints) {
            badge.textContent = res.resultText;
            badge.className = 'cal-switch-badge ' + (res.cls === 'status-ok' ? 'ok' : (res.cls === 'status-exp' ? 'fail' : 'on'));
        } else {
            badge.textContent = 'ON';
            badge.className = 'cal-switch-badge on';
        }
    }
}

function loadCalResultIntoForm(item) {
    var it = item || {};
    var parsedRange = parseCalRangeText(it.calRange);
    setFVal('mCalRangeMin', parsedRange.min);
    setFVal('mCalRangeMax', parsedRange.max);
    setFVal('mCalRange', it.calRange || '');
    setFVal('mCalUnit', it.calUnit || '');
    setFVal('mTolerance', strVal(it.tolerance));

    var rMin = parseNumInput(parsedRange.min);
    var rMax = parseNumInput(parsedRange.max);
    var hasSpan = !isNaN(rMin) && !isNaN(rMax) && rMax !== rMin;

    var tbody = document.getElementById('calPtsBody');
    var pts = getItemCalPoints(it).map(function (p) {
        var copy = { inp: strVal(p.inp), target: strVal(p.target), actual: strVal(p.actual) };
        var tNum = parseNumInput(copy.target);
        if (hasSpan && !isNaN(tNum)) {
            var expectedPct = fmtNum(parseFloat((((tNum - rMin) / (rMax - rMin)) * 100).toFixed(2))) + '%';
            if (!copy.inp.trim() || copy.inp.trim() === '-') {
                copy.inp = expectedPct;
                copy._inpAuto = true;
            } else if (copy.inp.trim() === expectedPct) {
                copy._inpAuto = true;
            }
        }
        return copy;
    });

    if (tbody) {
        var initPts = pts.length ? pts : [{}, {}, {}];
        tbody.innerHTML = initPts.map(addCalPointRowHTML).join('');
    }
    var hasData = computeCalResult(it).hasData;
    setCalResultSwitch(hasData, false);
}

function openVerifPreviewModal(id) {
    var item = allData.find(function (x) { return x.id === id; });
    if (!item) return;
    var res = computeCalResult(item);
    if (!res.hasPoints) return;

    var title = document.getElementById('verifViewTitle');
    if (title) title.textContent = 'CALIBRATION RESULT — ' + (item.tag || '');

    var meta = document.getElementById('verifViewMeta');
    if (meta) {
        meta.innerHTML = '<span>Range: <b>' + escHTML(item.calRange || '-') + '</b></span>'
            + '<span>Unit: <b>' + escHTML(item.calUnit || '-') + '</b></span>'
            + '<span>Cal Date: <b>' + fmtTgl(item.tglCal) + '</b></span>';
    }

    var wrap = document.getElementById('verifViewTableWrap');
    if (wrap) {
        var rowsHtml = res.points.map(function (p) {
            return '<tr>'
                + '<td>' + escHTML(p.inp || '-') + '</td>'
                + '<td>' + escHTML(p.target || '-') + '</td>'
                + '<td>' + escHTML(p.actual || '-') + '</td>'
                + '<td class="' + p.stCls + '">' + escHTML(p.errText) + '</td>'
                + '<td class="' + p.stCls + '" style="font-weight:800">' + escHTML(p.stText) + '</td>'
                + '</tr>';
        }).join('');
        wrap.innerHTML = '<table class="verif-view-table"><thead><tr>'
            + '<th>Input (%)</th><th>Target</th><th>Actual</th><th>Err</th><th>Status</th>'
            + '</tr></thead><tbody>' + rowsHtml + '</tbody></table>';
    }

    var sumEl = document.getElementById('verifViewSummary');
    if (sumEl) {
        var stCls = res.cls === 'status-ok' ? 'ok' : (res.cls === 'status-exp' ? 'fail' : '');
        sumEl.innerHTML = '<div class="vs-item"><span class="vs-lbl">MAX ERR</span><span class="vs-val">' + escHTML(res.maxErrText) + '</span></div>'
            + '<div class="vs-item"><span class="vs-lbl">TOLERANCE</span><span class="vs-val">' + escHTML(res.tolText) + '</span></div>'
            + '<div class="vs-item"><span class="vs-lbl">RESULT</span><span class="vs-val ' + stCls + '">' + escHTML(res.resultText) + '</span></div>';
    }

    var modal = document.getElementById('modalVerifView');
    if (modal) modal.classList.add('active');
}

function setPeriodValue(p) {
    var el = document.getElementById('mPeriod');
    if (!el) return;
    if (el.tagName === 'SELECT') {
        el.querySelectorAll('option[data-dyn]').forEach(function (o) { o.remove(); });
        var exists = Array.prototype.some.call(el.options, function (o) { return o.value === String(p); });
        if (!exists) {
            var opt = document.createElement('option');
            opt.value = String(p);
            opt.textContent = p + ' Months';
            opt.setAttribute('data-dyn', '1');
            el.appendChild(opt);
        }
    }
    el.value = p;
}

function toggleWOCheckbox() {
    var chkWO = document.getElementById('mWOPrinted');
    var inputWO = document.getElementById('mWO');
    if (!chkWO || !inputWO) return;
    var tglCal = fVal('mTglCal').trim();
    var isPending = (tglCal === '' || parseDate(tglCal) === '');
    if (isPending) {
        if (inputWO.dataset.savedWo === undefined && (inputWO.value || chkWO.checked)) {
            inputWO.dataset.savedWo = inputWO.value;
            inputWO.dataset.savedPrinted = chkWO.checked ? '1' : '0';
        }
        chkWO.checked = false;
        chkWO.disabled = true;
        if (chkWO.parentElement) {
            chkWO.parentElement.style.opacity = '0.45';
            chkWO.parentElement.style.cursor = 'not-allowed';
        }
        inputWO.disabled = true;
        inputWO.style.opacity = '0.45';
        inputWO.value = '';
        inputWO.placeholder = 'Enter calibration date first';
    } else {
        chkWO.disabled = false;
        if (chkWO.parentElement) {
            chkWO.parentElement.style.opacity = '1';
            chkWO.parentElement.style.cursor = 'pointer';
        }
        inputWO.disabled = false;
        inputWO.style.opacity = '1';
        inputWO.placeholder = '118775';
        if (inputWO.dataset.savedWo !== undefined) {
            inputWO.value = inputWO.dataset.savedWo;
            chkWO.checked = inputWO.dataset.savedPrinted === '1';
        }
        delete inputWO.dataset.savedWo;
        delete inputWO.dataset.savedPrinted;
    }
}

function bukaModalTambah() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    if (isSaving) { showToast('Still saving. Please wait a moment.', 'warn'); return; }
    _woCleared = false;
    setFVal('editId', '');
    var title = document.getElementById('modalTitle');
    if (title) title.textContent = 'Add Instrument';
    var expBanner = document.getElementById('expiredEditBanner');
    if (expBanner) expBanner.style.display = 'none';
    var err = document.getElementById('mTglCalErr');
    if (err) err.textContent = '';
    ['mWO', 'mTag', 'mDeptPlant', 'mSection', 'mSite', 'mKet', 'mTglCal', 'mTglExp',
     'mRepairCal', 'pickTglCal', 'pickRepairCal'].forEach(function (id) { setFVal(id, ''); });
    var inputWO = document.getElementById('mWO');
    if (inputWO) {
        delete inputWO.dataset.savedWo;
        delete inputWO.dataset.savedPrinted;
    }
    var chk = document.getElementById('mWOPrinted');
    if (chk) chk.checked = false;
    setPeriodValue(12);
    setFVal('mKetQuick', '');
    setFVal('mDeptPlantSelect', '');
    setFVal('mSectionSelect', '');
    loadDropdownOptions();
    toggleWOCheckbox();
    loadCalResultIntoForm(null);
    var modal = document.getElementById('modalForm');
    if (modal) modal.classList.add('active');
    setTimeout(function () {
        var tagEl = document.getElementById('mTag');
        if (tagEl) { try { tagEl.focus(); } catch { /* abaikan */ } }
    }, 60);
}

function editData(id) {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    if (isSaving) { showToast('Still saving. Please wait a moment.', 'warn'); return; }
    _woCleared = false;
    var i = allData.find(function (x) { return x.id === id; });
    if (!i) return;
    setFVal('editId', id);
    var title = document.getElementById('modalTitle');
    if (title) title.textContent = 'Edit Instrument';
    var err = document.getElementById('mTglCalErr');
    if (err) err.textContent = '';

    var isExpired = false;
    if (i.tglExp) {
        var expDate = parseItemLocalDate(i.tglExp);
        var today = new Date();
        today.setHours(0, 0, 0, 0);
        if (expDate && expDate < today) isExpired = true;
    }

    setFVal('mTag', i.tag || '');
    setFVal('mDeptPlant', i.deptPlant || '');
    setFVal('mSection', i.section || '');
    setFVal('mSite', i.site || '');
    setPeriodValue(getPeriod(i));
    setFVal('mKet', i.ket || '');
    setFVal('mRepairCal', i.repairCal ? ymdToDMY(parseDate(i.repairCal)) : '');
    setFVal('mTglCal', ymdToDMY(parseDate(i.tglCal)));
    setFVal('mTglExp', ymdToDMY(parseDate(i.tglExp)));
    setFVal('mWO', i.wo || '');
    var chk = document.getElementById('mWOPrinted');
    if (chk) chk.checked = isPrinted(i);
    setFVal('pickTglCal', parseDate(i.tglCal) || '');
    setFVal('pickRepairCal', parseDate(i.repairCal) || '');

    loadCalResultIntoForm(i);

    var inputWO = document.getElementById('mWO');
    if (inputWO) {
        delete inputWO.dataset.savedWo;
        delete inputWO.dataset.savedPrinted;
    }
    var expBanner = document.getElementById('expiredEditBanner');
    if (expBanner) {
        var hasOldWO = !!(i.wo && String(i.wo).trim()) || isPrinted(i);
        expBanner.style.display = (isExpired && hasOldWO) ? 'flex' : 'none';
    }
    setFVal('mKetQuick', '');
    setFVal('mDeptPlantSelect', '');
    setFVal('mSectionSelect', '');
    loadDropdownOptions();
    toggleWOCheckbox();
    var modal = document.getElementById('modalForm');
    if (modal) modal.classList.add('active');
}

function simpanData() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    if (isSaving) return;

    var rawCal = fVal('mTglCal').trim();
    if (rawCal && !validateCalDateField(true)) {
        showToast('Invalid calibration date. Use DD/MM/YYYY.', 'warn');
        var calEl = document.getElementById('mTglCal');
        if (calEl) calEl.focus();
        return;
    }
    var rawRepair = fVal('mRepairCal').trim();
    if (rawRepair && !parseDate(rawRepair)) {
        showToast('Invalid repair date. Use DD/MM/YYYY.', 'warn');
        var repEl = document.getElementById('mRepairCal');
        if (repEl) repEl.focus();
        return;
    }

    var btnCalSw = document.getElementById('btnToggleCalResult');
    var isCalOn = !!(btnCalSw && btnCalSw.getAttribute('aria-checked') === 'true');
    var calPayload = { calRange: '', calUnit: '', tolerance: '', calPoints: [] };

    if (isCalOn) {
        var formCal = readCalPointsFromForm();
        if (formCal.tolerance) {
            var tolSpec = parseToleranceSpec(formCal.tolerance);
            if (!tolSpec || tolSpec.invalid) {
                showToast('Invalid tolerance format (e.g. 0.05, 0.5%, 1% rdg, 0.5% + 0.02).', 'warn');
                var tolEl = document.getElementById('mTolerance');
                if (tolEl) tolEl.focus();
                return;
            }
            if (tolSpec.mode === 'span') {
                var rB = getFormRangeBounds();
                if (!rB.valid) {
                    showToast('Range Min & Max required for % Span tolerance.', 'warn');
                    var rMinEl = document.getElementById('mCalRangeMin') || document.getElementById('mCalRange');
                    if (rMinEl) rMinEl.focus();
                    return;
                }
            }
            formCal.tolerance = tolSpec.raw;
        }
        var cleanPts = [];
        var rowsDom = document.querySelectorAll('#calPtsBody tr');
        for (var rIdx = 0; rIdx < rowsDom.length; rIdx++) {
            var trEl = rowsDom[rIdx];
            var inpV = trEl.querySelector('[data-cfield="inp"]').value.trim();
            var tEl = trEl.querySelector('[data-cfield="target"]');
            var aEl = trEl.querySelector('[data-cfield="actual"]');
            var tV = tEl.value.trim();
            var aV = aEl.value.trim();
            if (!inpV && !tV && !aV) continue;

            var nT = tV ? parseNumInput(tV) : NaN;
            var nA = aV ? parseNumInput(aV) : NaN;
            if (tV && isNaN(nT)) { showToast('Target must be a valid number.', 'warn'); tEl.focus(); return; }
            if (aV && isNaN(nA)) { showToast('Actual must be a valid number.', 'warn'); aEl.focus(); return; }
            cleanPts.push({ inp: inpV, target: tV, actual: aV });
        }
        calPayload = {
            calRange: formCal.calRange,
            calUnit: formCal.calUnit,
            tolerance: formCal.tolerance,
            calPoints: cleanPts
        };
    }

    var eid = fVal('editId');
    var tglCal = parseDate(rawCal);
    var period = parseInt(fVal('mPeriod'), 10) || 12;
    var repairCal = parseDate(rawRepair);
    var oldItem = eid ? allData.find(function (x) { return x.id === eid; }) : null;
    if (eid && !oldItem) {
        showToast('This record no longer exists (deleted on another device).', 'warn');
        tutupModal('modalForm');
        return;
    }
    var tglExp = computeExpiry(oldItem, tglCal, period);
    var oldStatus = oldItem ? getStatus(oldItem.tglExp).cls : '';
    var newStatus = getStatus(tglExp).cls;
    var isRecalibration = false;
    if (oldItem && oldStatus === 'status-exp' && newStatus === 'status-ok') {
        var today = new Date();
        today.setHours(0, 0, 0, 0);
        var calDate = ymdToLocalDate(tglCal);
        if (calDate) {
            var diffDays = Math.abs(Math.round((today - calDate) / 86400000));
            if (diffDays <= 7) isRecalibration = true;
        }
    }

    var chkWO = document.getElementById('mWOPrinted');
    var data = {
        wo: sanitizeInput(fVal('mWO')),
        woPrinted: !!(chkWO && chkWO.checked),
        tag: sanitizeInput(fVal('mTag')),
        deptPlant: sanitizeInput(fVal('mDeptPlant')),
        section: sanitizeInput(fVal('mSection')),
        site: sanitizeInput(fVal('mSite')),
        period: period,
        tglCal: tglCal,
        tglExp: tglExp,
        calRange: calPayload.calRange,
        calUnit: calPayload.calUnit,
        tolerance: calPayload.tolerance,
        calPoints: calPayload.calPoints,
        targetOut: '',
        actualOut: '',
        ket: sanitizeInput(fVal('mKet')),
        repairCal: repairCal || '',
        updatedAt: safeTimestamp()
    };
    if (isRecalibration) data.lastCalibrated = safeTimestamp();
    if (oldItem && !tglCal && !parseDate(oldItem.tglCal) && !_woCleared) {
        data.wo = oldItem.wo || '';
        data.woPrinted = isPrinted(oldItem);
    }

    if (!data.tag) {
        showToast('Tag No is required!', 'warn');
        var mTag = document.getElementById('mTag');
        if (mTag) mTag.focus();
        return;
    }
    if (!eid) {
        var dups = findDuplicatesByTag(data.tag, data.deptPlant, data.section, data.site);
        if (dups.length > 0) {
            showDuplicateWarning(data.tag, dups,
                function () { doSaveData(eid, data); },
                function () { showToast('Save cancelled - duplicate tag.', 'warn'); }
            );
            return;
        }
    }
    doSaveData(eid, data);
}

function doSaveData(eid, data) {
    if (isSaving) return;
    isSaving = true;
    var btn = document.getElementById('btnSimpan');
    if (btn) { btn.disabled = true; btn.textContent = 'SAVING...'; }

    function finish() {
        isSaving = false;
        if (btn) { btn.disabled = false; btn.textContent = 'SAVE'; }
    }
    function toPayload(docId) {
        var copy = Object.assign({}, data);
        copy.id = docId;
        copy.updatedAt = new Date().toISOString();
        if (copy.lastCalibrated && typeof copy.lastCalibrated !== 'string'
            && typeof copy.lastCalibrated.seconds !== 'number') {
            copy.lastCalibrated = new Date().toISOString();
        }
        return copy;
    }
    function applyLocal(docId) {
        var idx = allData.findIndex(function (x) { return x.id === docId; });
        if (idx >= 0) allData[idx] = Object.assign({}, allData[idx], toPayload(docId));
        else allData.push(toPayload(docId));
        lastSavedId = docId;
        saveToCache(allData);
        tutupModal('modalForm');
        renderAll();
        scanAllDuplicates(true);
        finish();
    }

    if (!navigator.onLine || !db) {
        var offlineId = eid || generateOfflineId();
        addPending(eid ? 'update' : 'add', toPayload(offlineId), offlineId);
        applyLocal(offlineId);
        return;
    }

    var failLabel = eid ? 'Update failed: ' : 'Save failed: ';
    var settled = false;
    var timer = null;
    function onError(err) {
        clearTimeout(timer);
        var late = settled;
        settled = true;
        if (!late) finish();
        showToast(failLabel + (err.message || err), 'error');
        if (late) refreshFromServer(true);
    }
    try {
        var col = db.collection('instruments');
        var ref = eid ? col.doc(eid) : col.doc();
        var payload = cleanPayloadForFirestore(data);
        payload.updatedAt = safeTimestamp();
        var write = eid ? ref.set(payload, { merge: true }) : ref.set(payload);
        timer = setTimeout(function () {
            if (settled) return;
            settled = true;
            applyLocal(ref.id);
            showToast('Saved on this device. Waiting for server confirmation.', 'warn');
        }, SAVE_ACK_TIMEOUT);
        write.then(function () {
            clearTimeout(timer);
            if (settled) return;
            settled = true;
            applyLocal(ref.id);
            showToast(eid ? 'Instrument updated!' : 'Instrument added!', 'success');
        }).catch(onError);
    } catch (err) {
        onError(err);
    }
}

function hapusData(id) {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    var item = allData.find(function (x) { return x.id === id; });
    var tagLabel = item && item.tag ? item.tag : 'this instrument';
    credentialsReady.then(function () {
        showDialogModal({
            title: 'DELETE INSTRUMENT',
            variant: 'danger',
            html: 'You are about to delete <b>' + escHTML(tagLabel) + '</b>.<br>This action cannot be undone.',
            confirmText: 'DELETE RECORD',
            cancelText: 'CANCEL',
            input: {
                label: 'Confirm with Engineer Code',
                placeholder: '******',
                type: 'password',
                maxLength: 20,
                expectedHash: localStorage.getItem(ENGINEER_HASH_KEY),
                errorMessage: 'Wrong Engineer Code! Deletion cancelled.'
            },
            onConfirm: function () {
                var delPayload = { deleted: true, updatedAt: safeTimestamp() };
                if (!navigator.onLine || !db) {
                    addPending('update', delPayload, id);
                    allData = allData.filter(function (x) { return x.id !== id; });
                    saveToCache(allData);
                    renderAll();
                    scanAllDuplicates(true);
                    showToast('Delete queued offline!', 'warn');
                    return;
                }
                var settled = false;
                function removeLocal() {
                    allData = allData.filter(function (x) { return x.id !== id; });
                    saveToCache(allData);
                    renderAll();
                    scanAllDuplicates(true);
                }
                var timer = setTimeout(function () {
                    settled = true;
                    removeLocal();
                    showToast('Deleted on this device. Waiting for server confirmation.', 'warn');
                }, SAVE_ACK_TIMEOUT);
                db.collection('instruments').doc(id).set(delPayload, { merge: true }).then(function () {
                    clearTimeout(timer);
                    if (settled) return;
                    removeLocal();
                    showToast('Instrument deleted!', 'success');
                }).catch(function (err) {
                    clearTimeout(timer);
                    showToast('Delete failed: ' + (err.message || err), 'error');
                    if (settled) refreshFromServer(true);
                });
            }
        });
    });
}

function tutupModal(id) {
    var el = document.getElementById(id);
    if (el) el.classList.remove('active');
    if (typeof swPendingReload !== 'undefined' && swPendingReload
        && typeof isEditingModalOpen === 'function' && !isEditingModalOpen()
        && typeof applyPWAUpdateReload === 'function') {
        swPendingReload = false;
        applyPWAUpdateReload();
    }
}

function bukaModalImport() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    var modal = document.getElementById('modalImport');
    if (modal) modal.classList.add('active');
}

function bukaSettings() {
    var role = localStorage.getItem(ROLE_KEY);
    if (role !== 'admin' && role !== 'viewer') return;
    var isAdmin = (role === 'admin');
    /* Engineer melihat semua menu. Viewer hanya melihat baris Theme dan tombol Close;
       menu lain (kode/PIN, backup, import, reset) khusus Engineer. */
    var menu = document.querySelector('#modalSettings .settings-menu');
    if (menu) {
        Array.prototype.forEach.call(menu.children, function (el) {
            var keep = el.classList.contains('btn-close-settings') || !!el.querySelector('#themeSelect');
            el.style.display = (isAdmin || keep) ? '' : 'none';
        });
    }
    var modal = document.getElementById('modalSettings');
    if (modal) modal.classList.add('active');
}

/* ====== END OF SESI 4/6 — LANJUT SESI 5/6 ====== */
/* ==========================================================
   SESI 5/6 : Smart Reminder, Mass Reset, Wipe Data,
              CSV Import/Export & Print/PDF Report
   ========================================================== */

/* ==========================================================
   SMART REMINDER & MASS RESET
   ========================================================== */
function cekReminderExpiredWO() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    var todayStr = new Date().toDateString();
    if (localStorage.getItem('calTrack_reminderShown') === todayStr) return;
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var count = allData.filter(function (i) {
        if (!i.tglExp) return false;
        var expDate = parseItemLocalDate(i.tglExp);
        var isExpired = expDate && expDate < today;
        var hasWO = (i.wo && String(i.wo).trim() !== '') || isPrinted(i);
        return isExpired && hasWO;
    }).length;
    if (count > 0) {
        localStorage.setItem('calTrack_reminderShown', todayStr);
        var reminderToast = document.createElement('div');
        reminderToast.className = 'custom-reminder-toast';
        reminderToast.innerHTML =
            '<div class="reminder-accent"></div>'
            + '<div class="reminder-content">'
            + '<div class="reminder-text"><b>DAILY REMINDER</b><br>There are <b>' + count
            + ' expired instruments</b> that still have an active WO number attached.</div>'
            + '<button type="button" class="reminder-btn" id="btnGoToReset">CLEAR OLD WO NOW</button>'
            + '</div>';
        document.body.appendChild(reminderToast);
        setTimeout(function () { reminderToast.classList.add('show'); }, 100);
        var goBtn = reminderToast.querySelector('#btnGoToReset');
        if (goBtn) {
            goBtn.onclick = function () {
                reminderToast.classList.remove('show');
                setTimeout(function () { if (reminderToast.parentNode) reminderToast.remove(); }, 350);
                tutupModal('modalSettings');
                massResetExpiredWO();
            };
        }
        setTimeout(function () {
            if (reminderToast.parentNode) {
                reminderToast.classList.remove('show');
                setTimeout(function () { if (reminderToast.parentNode) reminderToast.remove(); }, 350);
            }
        }, 10000);
    }
}

function getExpiredWithWO() {
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    return allData.filter(function (i) {
        if (!i.tglExp) return false;
        var expDate = parseItemLocalDate(i.tglExp);
        var isExpired = expDate && expDate < today;
        var hasWO = (i.wo && String(i.wo).trim() !== '') || isPrinted(i);
        return isExpired && hasWO;
    });
}

function massResetExpiredWO() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    if (!navigator.onLine || !db) {
        showDialogModal({
            title: 'OFFLINE',
            variant: 'warn',
            message: 'You are currently OFFLINE.\nThis bulk operation requires an active internet connection to update Cloud Firestore.\n\nPlease reconnect and try again.',
            confirmText: 'GOT IT',
            cancelText: null
        });
        return;
    }
    var expiredItems = getExpiredWithWO();
    if (expiredItems.length === 0) {
        showToast('All clear! No expired items with active WO.', 'success');
        tutupModal('modalSettings');
        return;
    }
    credentialsReady.then(function () {
        showDialogModal({
            title: 'RESET WO FOR EXPIRED ITEMS',
            variant: 'warn',
            html: 'Found <b>' + expiredItems.length + ' EXPIRED instruments</b> still carrying an old WO number.<br><br>Their WO number and WO Printed flag will be cleared so new WOs can be issued.',
            confirmText: 'CONTINUE',
            cancelText: 'CANCEL',
            onConfirm: function () {
                showDialogModal({
                    title: 'FINAL CONFIRMATION',
                    variant: 'danger',
                    html: 'Confirm clearing old WO data for <b>' + expiredItems.length + ' expired records</b>.',
                    confirmText: 'CLEAR ' + expiredItems.length + ' WOs',
                    cancelText: 'CANCEL',
                    input: {
                        label: 'Security Check: Enter Engineer Code',
                        placeholder: '******',
                        type: 'password',
                        maxLength: 20,
                        expectedHash: localStorage.getItem(ENGINEER_HASH_KEY),
                        errorMessage: 'Wrong Engineer Code! Reset cancelled.'
                    },
                    onConfirm: function () {
                        if (!navigator.onLine) {
                            showToast('Offline: mass reset cancelled.', 'warn');
                            return;
                        }
                        var confirmed = {};
                        expiredItems.forEach(function (x) { confirmed[x.id] = true; });
                        expiredItems = getExpiredWithWO().filter(function (x) { return confirmed[x.id]; });
                        if (!expiredItems.length) {
                            showToast('Nothing left to clear.', 'info');
                            return;
                        }
                        var chunks = [];
                        for (var i = 0; i < expiredItems.length; i += 400) chunks.push(expiredItems.slice(i, i + 400));
                        var chain = Promise.resolve();
                        chunks.forEach(function (chunk) {
                            chain = chain.then(function () {
                                var batch = db.batch();
                                chunk.forEach(function (item) {
                                    var docRef = db.collection('instruments').doc(item.id);
                                    batch.set(docRef, {
                                        wo: '',
                                        woPrinted: false,
                                        updatedAt: safeTimestamp()
                                    }, { merge: true });
                                });
                                return batch.commit();
                            });
                        });
                        chain.then(function () {
                            var nowIso = new Date().toISOString();
                            expiredItems.forEach(function (item) {
                                var idx = allData.findIndex(function (x) { return x.id === item.id; });
                                if (idx >= 0) {
                                    allData[idx].wo = '';
                                    allData[idx].woPrinted = false;
                                    allData[idx].updatedAt = nowIso;
                                }
                            });
                            saveToCache(allData);
                            renderAll();
                            tutupModal('modalSettings');
                            showToast('Cleared WO for ' + expiredItems.length + ' expired items!', 'success');
                        }).catch(function (err) {
                            showToast('Mass reset failed: ' + (err.message || err), 'error');
                        });
                    }
                });
            }
        });
    });
}

function resetAllSettings() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    if (!navigator.onLine || !db) {
        showDialogModal({
            title: 'OFFLINE',
            variant: 'warn',
            message: 'You are currently OFFLINE.\nWiping all records requires an active internet connection to update Cloud Firestore.\n\nPlease reconnect and try again.',
            confirmText: 'GOT IT',
            cancelText: null
        });
        return;
    }
    credentialsReady.then(function () {
        showDialogModal({
            title: 'DANGER ZONE',
            variant: 'danger',
            html: 'This will <b>PERMANENTLY DELETE ALL RECORDS</b> from Cloud Firestore.<br>Deleted data <b>CANNOT</b> be recovered.',
            confirmText: 'I UNDERSTAND, CONTINUE',
            cancelText: 'CANCEL',
            onConfirm: function () {
                showDialogModal({
                    title: 'FINAL WARNING',
                    variant: 'danger',
                    html: 'Make sure you have exported a <b>CSV BACKUP</b> before wiping all records!',
                    confirmText: 'WIPE ALL DATA',
                    cancelText: 'CANCEL',
                    input: {
                        label: 'Security Check: Enter Engineer Code',
                        placeholder: '******',
                        type: 'password',
                        maxLength: 20,
                        expectedHash: localStorage.getItem(ENGINEER_HASH_KEY),
                        errorMessage: 'Wrong Engineer Code! Wipe cancelled.'
                    },
                    onConfirm: function () {
                        db.collection('instruments').get({ source: 'server' }).then(function (snap) {
                            var refs = [];
                            snap.forEach(function (doc) {
                                if (doc.data().deleted !== true) refs.push(doc.ref);
                            });
                            var chain = Promise.resolve();
                            var chunks = [];
                            for (var i = 0; i < refs.length; i += 400) chunks.push(refs.slice(i, i + 400));
                            chunks.forEach(function (chunk) {
                                chain = chain.then(function () {
                                    var batch = db.batch();
                                    chunk.forEach(function (ref) {
                                        batch.set(ref, { deleted: true, updatedAt: safeTimestamp() });
                                    });
                                    return batch.commit();
                                });
                            });
                            return chain;
                        }).then(function () {
                            savePending([]);
                            updateBadges();
                            allData = [];
                            localStorage.setItem(LAST_DELTA_SYNC_KEY, String(Date.now()));
                            localStorage.setItem(LAST_FULL_SYNC_KEY, String(Date.now()));
                            saveToCache(allData);
                            renderAll();
                            scanAllDuplicates(true);
                            showToast('All data wiped!', 'warn');
                        }).catch(function (err) {
                            showToast('Reset failed: ' + (err.message || err), 'error');
                        });
                    }
                });
            }
        });
    });
}

/* ==========================================================
   CSV IMPORT / EXPORT
   ========================================================== */
function commitCSVImport(items, dupCount) {
    if (!navigator.onLine || !db) {
        showToast('Offline: CSV import requires an active internet connection.', 'warn');
        return;
    }
    var chunks = [];
    for (var j = 0; j < items.length; j += 400) chunks.push(items.slice(j, j + 400));
    var chain = Promise.resolve();
    chunks.forEach(function (chunk) {
        chain = chain.then(function () {
            var batch = db.batch();
            chunk.forEach(function (it) {
                var ref = db.collection('instruments').doc();
                batch.set(ref, it);
            });
            return batch.commit();
        });
    });
    chain.then(function () {
        tutupModal('modalImport');
        refreshFromServer(true);
        showToast('Imported ' + items.length + ' items!' + (dupCount > 0 ? ' (' + dupCount + ' duplicates)' : ''), dupCount > 0 ? 'warn' : 'success');
    }).catch(function (err) {
        showToast('Import failed: ' + (err.message || err), 'error');
    });
}

function detectCSVDelimiter(firstLine) {
    var inQ = false, semi = 0, tab = 0, comma = 0;
    for (var i = 0; i < firstLine.length; i++) {
        var ch = firstLine.charAt(i);
        if (ch === '"') inQ = !inQ;
        else if (!inQ) {
            if (ch === ';') semi++;
            else if (ch === '\t') tab++;
            else if (ch === ',') comma++;
        }
    }
    if (semi > comma && semi >= tab) return ';';
    if (tab > comma && tab > semi) return '\t';
    return ',';
}

function parseCSVText(rawText) {
    var text = String(rawText || '').replace(/^\uFEFF/, '');
    var firstNL = text.search(/\r\n|\n|\r/);
    var headerLine = firstNL === -1 ? text : text.slice(0, firstNL);
    var delim = detectCSVDelimiter(headerLine);
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    for (var i = 0; i < text.length; i++) {
        var c = text.charAt(i);
        if (inQuotes) {
            if (c === '"') {
                if (i + 1 < text.length && text.charAt(i + 1) === '"') { field += '"'; i++; }
                else inQuotes = false;
            } else field += c;
        } else {
            if (c === '"' && field.trim() === '') { inQuotes = true; field = ''; }
            else if (c === delim) { row.push(field.trim()); field = ''; }
            else if (c === '\r' || c === '\n') {
                if (c === '\r' && i + 1 < text.length && text.charAt(i + 1) === '\n') i++;
                row.push(field.trim());
                if (row.some(function (cell) { return cell !== ''; })) rows.push(row);
                row = [];
                field = '';
            } else field += c;
        }
    }
    if (field.length > 0 || row.length > 0) {
        row.push(field.trim());
        if (row.some(function (cell) { return cell !== ''; })) rows.push(row);
    }
    return rows;
}

function importCSV(e) {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    if (!navigator.onLine || !db) {
        showToast('Offline: CSV import requires an active internet connection.', 'warn');
        e.target.value = '';
        return;
    }
    var f = e.target.files[0];
    if (!f) return;
    var r = new FileReader();
    r.onload = function (ev) {
        var rows = parseCSVText(ev.target.result);
        if (rows.length < 2) { showToast('CSV file is empty!', 'error'); return; }
        var h = rows[0].map(function (x) { return x.toLowerCase().trim(); });
        var idx = { wo: -1, ws: -1, tag: -1, dp: -1, sec: -1, si: -1, per: -1, tc: -1, te: -1, ket: -1, rc: -1 };
        h.forEach(function (x, i) {
            if (x.indexOf('repair') !== -1) { idx.rc = i; return; }
            if (x.indexOf('wo status') !== -1) idx.ws = i;
            else if (idx.wo === -1 && x.indexOf('wo') !== -1 && x.indexOf('count') === -1) idx.wo = i;
            if (x.indexOf('tag') !== -1) idx.tag = i;
            if (x.indexOf('dept') !== -1) idx.dp = i;
            if (x.indexOf('section') !== -1) idx.sec = i;
            if (x.indexOf('site') !== -1) idx.si = i;
            if (x.indexOf('period') !== -1) idx.per = i;
            if (x.indexOf('calibration') !== -1 || x.indexOf('tgl cal') !== -1) idx.tc = i;
            if (x.indexOf('expiry') !== -1 || x.indexOf('tgl exp') !== -1) idx.te = i;
            if (x.indexOf('remarks') !== -1 || x.indexOf('ket') !== -1) idx.ket = i;
        });
        if (idx.tag === -1) { showToast('Tag No column not found!', 'error'); return; }

        var items = [];
        var seenTags = {};
        var existingTags = {};
        allData.forEach(function (x) { if (x.tag) existingTags[String(x.tag).trim().toLowerCase()] = true; });
        var dupInFile = [];
        var dupInDB = [];
        var badDates = 0;
        function readDate(cols, pos) {
            if (pos === -1) return '';
            var raw = String(cols[pos] || '').trim();
            var ymd = parseDate(raw);
            if (!ymd && raw && raw !== '-') badDates++;
            return ymd;
        }

        for (var i = 1; i < rows.length; i++) {
            var cols = rows[i];
            var tag = sanitizeInput(cols[idx.tag] || '');
            if (!tag) continue;
            var tLower = tag.toLowerCase();
            if (seenTags[tLower]) dupInFile.push(tag);
            if (existingTags[tLower]) dupInDB.push(tag);
            seenTags[tLower] = true;

            var period = idx.per !== -1 ? getPeriod({ period: cols[idx.per] }) : 12;
            var tc = readDate(cols, idx.tc);
            var te = readDate(cols, idx.te);
            if (!te && tc) {
                var dc = ymdToLocalDate(tc);
                if (dc) te = localDateToYMD(addMonthsClamped(dc, period));
            }
            var wsRaw = idx.ws !== -1 ? String(cols[idx.ws] || '').trim().toLowerCase() : '';
            items.push({
                wo: idx.wo !== -1 ? sanitizeInput(cols[idx.wo] || '') : '',
                woPrinted: (wsRaw === '1' || wsRaw === 'true'),
                tag: tag,
                deptPlant: idx.dp !== -1 ? sanitizeInput(cols[idx.dp] || '') : '',
                section: idx.sec !== -1 ? sanitizeInput(cols[idx.sec] || '') : '',
                site: idx.si !== -1 ? sanitizeInput(cols[idx.si] || '') : '',
                period: period,
                tglCal: tc,
                tglExp: te,
                ket: idx.ket !== -1 ? sanitizeInput(cols[idx.ket] || '') : '',
                repairCal: readDate(cols, idx.rc),
                updatedAt: safeTimestamp()
            });
        }

        if (!items.length) { showToast('No rows with a Tag No found.', 'error'); return; }
        var dupCount = dupInFile.length + dupInDB.length;
        if (dupCount > 0 || badDates > 0) {
            var html = '<div style="text-align:left;font-size:12px;line-height:1.6">';
            if (dupInFile.length > 0) {
                html += '<div>&bull; <b>' + dupInFile.length + ' tags</b> appear &gt;1x in file:<br><span style="color:var(--text-muted)">'
                    + escHTML(dupInFile.slice(0, 5).join(', '))
                    + (dupInFile.length > 5 ? ', ... (+' + (dupInFile.length - 5) + ')' : '') + '</span></div>';
            }
            if (dupInDB.length > 0) {
                html += '<div style="margin-top:6px">&bull; <b>' + dupInDB.length + ' tags</b> already exist in database:<br><span style="color:var(--text-muted)">'
                    + escHTML(dupInDB.slice(0, 5).join(', '))
                    + (dupInDB.length > 5 ? ', ... (+' + (dupInDB.length - 5) + ')' : '') + '</span></div>';
            }
            if (badDates > 0) {
                html += '<div style="margin-top:6px">&bull; <b>' + badDates + ' date values</b> could not be read and will be ignored. Use DD/MM/YYYY.</div>';
            }
            html += '<div style="margin-top:10px;text-align:center">Import all <b>' + items.length + ' items</b> anyway?</div></div>';
            showDialogModal({
                title: dupCount > 0 ? 'DUPLICATES DETECTED' : 'CHECK IMPORT',
                variant: 'warn',
                html: html,
                confirmText: 'IMPORT ANYWAY (' + items.length + ')',
                cancelText: 'CANCEL',
                onConfirm: function () { commitCSVImport(items, dupCount); }
            });
            return;
        }
        commitCSVImport(items, 0);
    };
    r.readAsText(f);
    e.target.value = '';
}

function csvEscape(s) {
    s = String(s == null ? '' : s);
    if (s.indexOf(',') !== -1 || s.indexOf('"') !== -1 || s.indexOf('\n') !== -1 || s.indexOf('\r') !== -1) {
        return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
}

function csvDate(v) {
    return parseDate(v) || (typeof v === 'string' ? csvEscape(v) : '');
}

function buildCSVBlob(items) {
    var csv = '\uFEFFWO,WO Status,Tag No,Dept/Plant,Section,Site,Period,Calibration Date,Expiry Date,Remarks,Repair Cal\r\n';
    items.forEach(function (i) {
        csv += csvEscape(i.wo || '') + ',' + (isPrinted(i) ? '1' : '0') + ','
            + csvEscape(i.tag) + ',' + csvEscape(i.deptPlant || '') + ','
            + csvEscape(i.section || '') + ',' + csvEscape(i.site || '') + ','
            + getPeriod(i) + ',' + csvDate(i.tglCal) + ',' + csvDate(i.tglExp) + ','
            + csvEscape(i.ket || '') + ',' + csvDate(i.repairCal) + '\r\n';
    });
    return new Blob([csv], { type: 'text/csv;charset=utf-8' });
}

function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}

function exportCSV() {
    if (!allData.length) { showToast('No data available to export!', 'warn'); return; }
    downloadBlob(buildCSVBlob(allData), 'calibration_' + localDateToYMD(new Date()) + '.csv');
    showToast('CSV backup (' + allData.length + ' records) downloaded!', 'success');
}

/* ==========================================================
   PRINT & PDF REPORT
   ========================================================== */
function formatPDFStatusLabel(st) {
    if (!st || !st.label) return '-';
    return String(st.label);
}

function printAll() {
    var f = getFilteredData();
    if (!f.length) { showToast('No data available to print or export PDF.', 'warn'); return; }
    openPrintModal(f, 'Calibration Report');
}

function openPrintModal(data, title) {
    window._pendingPrintData = data;
    window._pendingPrintTitle = title || 'Calibration Report';
    var summaryEl = document.getElementById('printReportSummary');
    var previewEl = document.getElementById('printPreviewWrap');
    var nowStr = new Date().toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    if (summaryEl) {
        summaryEl.innerHTML = '<span>Total Records: <b>' + data.length + ' Instruments</b></span>'
            + '<span>Generated: <b>' + escHTML(nowStr) + '</b></span>';
    }
    if (previewEl) {
        var limit = Math.min(data.length, 25);
        var previewRows = '';
        for (var idx = 0; idx < limit; idx++) {
            var item = data[idx];
            var st = getStatus(item.tglExp);
            previewRows += '<tr>'
                + '<td>' + (idx + 1) + '</td>'
                + '<td><b>' + escHTML(item.tag || '-') + '</b></td>'
                + '<td class="l">' + escHTML(item.deptPlant || '-') + '</td>'
                + '<td>' + fmtTgl(item.tglCal) + '</td>'
                + '<td>' + fmtTgl(item.tglExp) + '</td>'
                + '<td><span class="' + st.cls + '">' + escHTML(st.label) + '</span></td>'
                + '</tr>';
        }
        var extraHtml = data.length > limit
            ? '<div class="print-preview-more">Previewing ' + limit + ' of ' + data.length + ' records. Full list will be included in PDF.</div>'
            : '';
        previewEl.innerHTML = '<table class="print-preview-table"><thead><tr>'
            + '<th>No</th><th>Tag No</th><th>Dept/Plant</th><th>Calibrated</th><th>Expires</th><th>Status</th>'
            + '</tr></thead><tbody>' + previewRows + '</tbody></table>' + extraHtml;
    }
    var modal = document.getElementById('modalPrintReport');
    if (modal) modal.classList.add('active');
}

function buildPrintAreaHTML(data, title) {
    var rows = '';
    data.forEach(function (i, idx) {
        var st = getStatus(i.tglExp);
        rows += '<tr>'
            + '<td class="c nowrap">' + (idx + 1) + '</td>'
            + '<td class="c nowrap">' + escHTML(i.wo || '-') + '</td>'
            + '<td class="c bold">' + escHTML(i.tag || '-') + '</td>'
            + '<td class="l">' + escHTML(i.deptPlant || '-') + '</td>'
            + '<td class="c">' + escHTML(i.section || '-') + '</td>'
            + '<td class="c">' + escHTML(i.site || '-') + '</td>'
            + '<td class="c nowrap">' + getPeriod(i) + ' Mo</td>'
            + '<td class="c mono nowrap">' + fmtTgl(i.tglCal) + '</td>'
            + '<td class="c mono nowrap">' + fmtTgl(i.tglExp) + '</td>'
            + '<td class="c nowrap bold ' + st.cls + '">' + escHTML(st.label) + '</td>'
            + '<td class="l">' + escHTML(i.ket || '-') + '</td>'
            + '<td class="c mono nowrap">' + fmtTgl(i.repairCal) + '</td>'
            + '</tr>';
    });
    var nowStr = new Date().toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    var printArea = document.getElementById('printArea');
    if (!printArea) {
        printArea = document.createElement('div');
        printArea.id = 'printArea';
        document.body.appendChild(printArea);
    }
    printArea.innerHTML =
        '<div class="pdf-hdr">'
        + '<div><div class="pdf-title">E&amp;I &mdash; ' + escHTML(title) + '</div>'
        + '<div class="pdf-sub">Electrical &amp; Instrument Calibration Tracking System</div></div>'
        + '<div class="pdf-meta"><div><b>Total:</b> ' + data.length + ' Instruments</div>'
        + '<div><b>Printed:</b> ' + escHTML(nowStr) + '</div></div>'
        + '</div>'
        + '<table><colgroup>'
        + '<col style="width:3%"><col style="width:7%"><col style="width:10%"><col style="width:14%">'
        + '<col style="width:6%"><col style="width:5%"><col style="width:6%"><col style="width:8.5%">'
        + '<col style="width:8.5%"><col style="width:8%"><col style="width:15.5%"><col style="width:8.5%">'
        + '</colgroup><thead><tr>'
        + '<th>No</th><th>WO</th><th>Tag No</th><th>Dept/Plant</th><th>Section</th><th>Site</th>'
        + '<th>Period</th><th>Calibrated</th><th>Expires</th><th>Status</th><th>Remarks</th><th>Repair Cal</th>'
        + '</tr></thead><tbody>' + rows + '</tbody></table>';
}

function doPrint(data, title) {
    if (!data || !data.length) return;
    tutupModal('modalPrintReport');
    buildPrintAreaHTML(data, title || 'Calibration Report');
    function cleanupPrint() {
        document.body.classList.remove('is-printing-report');
        window.removeEventListener('afterprint', cleanupPrint);
    }
    window.addEventListener('afterprint', cleanupPrint);
    document.body.classList.add('is-printing-report');
    var startTs = Date.now();
    try {
        if (typeof window.print === 'function') window.print();
        else {
            cleanupPrint();
            showToast('System print dialog unavailable. Use Download PDF.', 'warn');
            return;
        }
    } catch (err) {
        cleanupPrint();
        showToast('System print blocked. Use Download PDF.', 'warn');
        return;
    }
    if (Date.now() - startTs < 40) {
        setTimeout(function () {
            if (document.body.classList.contains('is-printing-report')) cleanupPrint();
        }, 2500);
    } else {
        cleanupPrint();
    }
}

function downloadPDFReport(data, title) {
    if (!data || !data.length) { showToast('No data to export as PDF!', 'warn'); return; }
    if (!window.jspdf || !window.jspdf.jsPDF) {
        showToast('PDF library unavailable offline. Use System Print Dialog.', 'warn');
        return;
    }
    var btn = document.getElementById('btnDownloadPDF');
    var origText = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'GENERATING PDF...'; }
    setTimeout(function () {
        try {
            var jsPDF = window.jspdf.jsPDF;
            var doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
            var autoTableFn = typeof doc.autoTable === 'function'
                ? function (opts) { return doc.autoTable(opts); }
                : (typeof window.autoTable === 'function' ? function (opts) { return window.autoTable(doc, opts); } : null);
            if (!autoTableFn) throw new Error('autoTable plugin not loaded');

            var nowStr = new Date().toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
            var pageW = doc.internal.pageSize.getWidth();
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(13);
            doc.setTextColor(17, 24, 39);
            doc.text('E&I - ' + (title || 'Calibration Report'), 8, 12);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(100, 116, 139);
            doc.text('Electrical & Instrument Calibration Tracking System', 8, 16.5);
            doc.setFontSize(8);
            doc.setTextColor(71, 85, 105);
            doc.text('Total: ' + data.length + ' Instruments   |   Printed: ' + nowStr, pageW - 8, 16.5, { align: 'right' });
            doc.setDrawColor(197, 150, 44);
            doc.setLineWidth(0.6);
            doc.line(8, 19, pageW - 8, 19);

            var statusClasses = [];
            var bodyRows = data.map(function (i, idx) {
                var st = getStatus(i.tglExp);
                statusClasses.push(st.cls);
                return [
                    String(idx + 1),
                    String(i.wo || '-'),
                    String(i.tag || '-'),
                    String(i.deptPlant || '-'),
                    String(i.section || '-'),
                    String(i.site || '-'),
                    String(getPeriod(i) + ' Mo'),
                    fmtTgl(i.tglCal),
                    fmtTgl(i.tglExp),
                    formatPDFStatusLabel(st),
                    String(i.ket || '-'),
                    fmtTgl(i.repairCal)
                ];
            });

            autoTableFn({
                startY: 22,
                margin: { left: 8, right: 8, bottom: 12 },
                head: [['No', 'WO', 'Tag No', 'Dept/Plant', 'Section', 'Site', 'Period', 'Calibrated', 'Expires', 'Status', 'Remarks', 'Repair Cal']],
                body: bodyRows,
                theme: 'grid',
                styles: {
                    font: 'helvetica',
                    fontSize: 7.2,
                    cellPadding: 1.6,
                    textColor: [30, 41, 59],
                    lineColor: [203, 213, 225],
                    lineWidth: 0.15,
                    valign: 'middle',
                    overflow: 'linebreak'
                },
                headStyles: {
                    fillColor: [31, 41, 55],
                    textColor: [248, 250, 252],
                    fontStyle: 'bold',
                    halign: 'center',
                    fontSize: 7.2
                },
                alternateRowStyles: { fillColor: [248, 250, 252] },
                columnStyles: {
                    0: { cellWidth: 9, halign: 'center' },
                    1: { cellWidth: 19, halign: 'center' },
                    2: { cellWidth: 26, halign: 'center', fontStyle: 'bold' },
                    3: { cellWidth: 42, halign: 'left' },
                    4: { cellWidth: 16, halign: 'center' },
                    5: { cellWidth: 14, halign: 'center' },
                    6: { cellWidth: 15, halign: 'center' },
                    7: { cellWidth: 22, halign: 'center' },
                    8: { cellWidth: 22, halign: 'center' },
                    9: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
                    10: { cellWidth: 52, halign: 'left' },
                    11: { cellWidth: 22, halign: 'center' }
                },
                didParseCell: function (hookData) {
                    if (hookData.section === 'body' && hookData.column.index === 9) {
                        var cls = statusClasses[hookData.row.index];
                        if (cls === 'status-ok') hookData.cell.styles.textColor = [21, 128, 61];
                        else if (cls === 'status-warn') hookData.cell.styles.textColor = [194, 65, 12];
                        else if (cls === 'status-exp') hookData.cell.styles.textColor = [185, 28, 28];
                        else if (cls === 'status-pending') hookData.cell.styles.textColor = [161, 98, 7];
                    }
                }
            });

            var totalPages = doc.internal.getNumberOfPages();
            var pageH = doc.internal.pageSize.getHeight();
            for (var p = 1; p <= totalPages; p++) {
                doc.setPage(p);
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(7.5);
                doc.setTextColor(100, 116, 139);
                doc.text('E&I - Cal Track', 8, pageH - 5);
                doc.text('Page ' + p + ' of ' + totalPages, pageW - 8, pageH - 5, { align: 'right' });
            }
            var dateTag = localDateToYMD(new Date());
            downloadBlob(doc.output('blob'), 'Calibration_Report_' + dateTag + '.pdf');
            tutupModal('modalPrintReport');
            showToast('PDF (' + data.length + ' records) downloaded!', 'success');
        } catch (err) {
            console.error('PDF generation error:', err);
            showToast('Failed to generate PDF. Try System Print Dialog.', 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = origText; }
        }
    }, 30);
}

/* ====== END OF SESI 5/6 — LANJUT SESI 6/6 ====== */
/* ==========================================================
   SESI 6/6 : Change Code/PIN, Smart Date Input, Event Wiring,
              Responsive Handler, Chart Bootstrap Fix,
              Action Column Fix, PWA Auto-Update,
              Dashboard UI Polish, Header Compaction, Init &
              Search Jump Bubble
   ========================================================== */

function bind(id, evt, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener(evt, fn);
    return el;
}

/* ==========================================================
   CHANGE CODE / PIN (SHA-256 SECURE)
   ========================================================== */
function bukaGantiEngineerCode() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    settingMode = 'engineer';
    var title = document.getElementById('gantiCodeTitle');
    if (title) title.textContent = 'Change Engineer Code';
    var rowOld = document.getElementById('rowOldCode');
    if (rowOld) rowOld.style.display = '';
    var lbl = document.getElementById('labelNewCode');
    if (lbl) lbl.textContent = 'New Code (min 4 characters)';
    var n = document.getElementById('newCodeInput');
    var c = document.getElementById('confirmCodeInput');
    if (n) { n.maxLength = 20; n.setAttribute('inputmode', 'text'); }
    if (c) { c.maxLength = 20; c.setAttribute('inputmode', 'text'); }
    setFVal('oldCodeInput', '');
    setFVal('newCodeInput', '');
    setFVal('confirmCodeInput', '');
    var msg = document.getElementById('gantiCodeMsg');
    if (msg) msg.textContent = '';
    tutupModal('modalSettings');
    var modal = document.getElementById('modalGantiCode');
    if (modal) modal.classList.add('active');
    setTimeout(function () { if (n) { try { n.focus(); } catch { /* abaikan */ } } }, 60);
}

function bukaGantiViewerPin() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    settingMode = 'viewer';
    var title = document.getElementById('gantiCodeTitle');
    if (title) title.textContent = 'Change Viewer PIN (4 digits)';
    var rowOld = document.getElementById('rowOldCode');
    if (rowOld) rowOld.style.display = 'none';
    var lbl = document.getElementById('labelNewCode');
    if (lbl) lbl.textContent = 'New PIN (4 digits)';
    var n = document.getElementById('newCodeInput');
    var c = document.getElementById('confirmCodeInput');
    if (n) { n.maxLength = 4; n.setAttribute('inputmode', 'numeric'); }
    if (c) { c.maxLength = 4; c.setAttribute('inputmode', 'numeric'); }
    setFVal('oldCodeInput', '');
    setFVal('newCodeInput', '');
    setFVal('confirmCodeInput', '');
    var msg = document.getElementById('gantiCodeMsg');
    if (msg) msg.textContent = '';
    tutupModal('modalSettings');
    var modal = document.getElementById('modalGantiCode');
    if (modal) modal.classList.add('active');
    setTimeout(function () { if (n) { try { n.focus(); } catch { /* abaikan */ } } }, 60);
}

var _codeSaving = false;

function simpanGantiCode() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin' || _codeSaving) return;
    var mode = settingMode;
    var isEng = mode === 'engineer';
    var oldCode = fVal('oldCodeInput').trim();
    var newCode = fVal('newCodeInput').trim();
    var confirmVal = fVal('confirmCodeInput').trim();
    var msg = document.getElementById('gantiCodeMsg');
    function say(text, color) {
        if (msg) { msg.style.color = color; msg.textContent = text; }
    }
    function fail(text) { say(text, 'var(--red)'); }
    if (isEng) {
        if (newCode.length < 4) { fail('Code must be at least 4 characters!'); return; }
    } else {
        if (!/^\d{4}$/.test(newCode)) { fail('PIN must be exactly 4 digits!'); return; }
    }
    if (newCode !== confirmVal) { fail('Confirmation does not match!'); return; }
    if (!db || !navigator.onLine) {
        fail('Internet connection required to change the Code / PIN.');
        return;
    }

    var btn = document.getElementById('btnSimpanCode');
    _codeSaving = true;
    if (btn) btn.disabled = true;
    say('Saving to Firebase...', 'var(--text-muted)');
    function unlock() {
        _codeSaving = false;
        if (btn) btn.disabled = false;
    }
    credentialsReady.then(function () {
        return Promise.all([hashSecret(oldCode), hashSecret(newCode)]);
    }).then(function (hashes) {
        return saveRemoteSecret(mode, hashes[0], hashes[1]);
    }).then(function () {
        unlock();
        say('Saved to Firebase!', 'var(--green)');
        setTimeout(function () {
            tutupModal('modalGantiCode');
            showToast(isEng ? 'Engineer Code updated!' : 'Viewer PIN updated!', 'success');
        }, 700);
    }).catch(function (e) {
        unlock();
        console.warn('Credential update failed:', e);
        if (e && e.isAuthMessage) fail(e.message);
        else if (e && e.code === 'permission-denied') fail('Access denied. Check Firestore Rules for settings/auth.');
        else fail('Failed to update credentials. Check your connection.');
    });
}

/* ==========================================================
   SMART DATE INPUT (TEXT + NATIVE PICKER)
   ========================================================== */
function attachSmartDateInput(textId, pickerId, onValueChange) {
    var el = document.getElementById(textId);
    var picker = pickerId ? document.getElementById(pickerId) : null;
    if (!el) return;

    el.addEventListener('input', function (e) {
        var val = el.value;
        var atEnd = el.selectionStart === val.length && el.selectionEnd === val.length;
        var isTypingForward = e && e.inputType === 'insertText' && e.data && /^\d$/.test(e.data);
        if (isTypingForward && atEnd) {
            if (/^\d{2}$/.test(val) || /^\d{2}\/\d{2}$/.test(val)) el.value = val + '/';
        }
        if (picker) picker.value = parseDate(el.value) || '';
        if (onValueChange) onValueChange(true);
    });

    el.addEventListener('blur', function () {
        var raw = el.value.trim();
        if (raw) {
            var ymd = parseDate(raw);
            if (ymd) {
                el.value = ymdToDMY(ymd);
                if (picker) picker.value = ymd;
            }
        } else if (picker) {
            picker.value = '';
        }
        if (onValueChange) onValueChange(false);
    });

    if (picker) {
        picker.addEventListener('change', function () {
            el.value = picker.value ? ymdToDMY(picker.value) : '';
            if (onValueChange) onValueChange(false);
        });
    }
}

/* ==========================================================
   CORE EVENT LISTENERS & DOM WIRING
   ========================================================== */
bind('btnLogin', 'click', doLogin);
bind('btnLogout', 'click', function () { doLogout(); });
bind('btnRefresh', 'click', function () {
    checkPWAUpdate(true);
    processPending();
    refreshFromServer(false);
});
bind('btnToggleTable', 'click', toggleTable);
bind('btnResetFilter', 'click', resetFilter);
bind('btnPrint', 'click', printAll);

document.querySelectorAll('#viewTabs .view-tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
        setViewMode(this.getAttribute('data-view'));
    });
});

bind('btnClearOldWO', 'click', function () {
    _woCleared = true;
    setFVal('mWO', '');
    var chk = document.getElementById('mWOPrinted');
    if (chk) chk.checked = false;
    var woEl = document.getElementById('mWO');
    if (woEl) {
        delete woEl.dataset.savedWo;
        delete woEl.dataset.savedPrinted;
    }
    var expBanner = document.getElementById('expiredEditBanner');
    if (expBanner) expBanner.style.display = 'none';
    showToast('Old WO cleared. Ready for new calibration.', 'info');
    var cal = document.getElementById('mTglCal');
    if (cal) { try { cal.focus(); } catch { /* abaikan */ } }
});

bind('btnDownloadPDF', 'click', function () {
    downloadPDFReport(window._pendingPrintData || getFilteredData(), window._pendingPrintTitle || 'Calibration Report');
});
bind('btnTriggerSystemPrint', 'click', function () {
    doPrint(window._pendingPrintData || getFilteredData(), window._pendingPrintTitle || 'Calibration Report');
});
bind('btnClosePrintModal', 'click', function () { tutupModal('modalPrintReport'); });
bind('modalPrintReport', 'click', function (ev) {
    if (ev.target === this) tutupModal('modalPrintReport');
});

bind('btnTambah', 'click', bukaModalTambah);
bind('btnCekDup', 'click', showDuplicateList);
bind('btnSimpan', 'click', simpanData);
bind('btnCancel', 'click', function () { tutupModal('modalForm'); });
bind('btnBackupCSV', 'click', exportCSV);
bind('btnImport', 'click', bukaModalImport);
bind('btnSettings', 'click', bukaSettings);
bind('btnCloseSettings', 'click', function () { tutupModal('modalSettings'); });
bind('btnGantiEngineer', 'click', bukaGantiEngineerCode);
bind('btnGantiViewer', 'click', bukaGantiViewerPin);
bind('btnBackupSettings', 'click', function () { tutupModal('modalSettings'); exportCSV(); });
bind('btnImportSettings', 'click', function () { tutupModal('modalSettings'); bukaModalImport(); });
bind('btnResetWOExpired', 'click', function () { tutupModal('modalSettings'); massResetExpiredWO(); });
bind('btnResetSettings', 'click', function () { tutupModal('modalSettings'); resetAllSettings(); });
bind('btnSimpanCode', 'click', simpanGantiCode);
bind('btnCancelCode', 'click', function () { tutupModal('modalGantiCode'); });
bind('btnSelectCSV', 'click', function () {
    var f = document.getElementById('fileCSV');
    if (f) f.click();
});
bind('btnCloseImport', 'click', function () { tutupModal('modalImport'); });
bind('codeInput', 'keypress', function (e) { if (e.key === 'Enter') doLogin(); });

/* ---------- Filter Inputs ---------- */
var _searchDebounceTimer = null;
bind('fSearchTag', 'input', function () {
    updateClearSearchBtn();
    clearTimeout(_searchDebounceTimer);
    _searchDebounceTimer = setTimeout(function () {
        currentPage = 1;
        cardPage = 1;
        renderAll();
    }, 150);
});

bind('btnClearSearch', 'click', function () {
    var inp = document.getElementById('fSearchTag');
    if (inp) { inp.value = ''; try { inp.focus(); } catch { /* abaikan */ } }
    updateClearSearchBtn();
    resetPageAndRender();
});

bind('fStatus', 'change', resetPageAndRender);
bind('fPrinted', 'change', resetPageAndRender);
bind('fBulanCal', 'change', resetPageAndRender);
bind('fBulanExp', 'change', function () {
    if (!this.value || this.value.indexOf('m:') !== 0) {
        var oldDyn = this.querySelector('option[value^="m:"]');
        if (oldDyn) oldDyn.remove();
    }
    resetPageAndRender();
});
bind('fTahun', 'change', resetPageAndRender);

attachSmartDateInput('printDari', 'pickDari', function (isLive) {
    updateClearDateBtn();
    var v = fVal('printDari').trim();
    if (!isLive || !v || parseDate(v)) filterByDate();
});
attachSmartDateInput('printSampai', 'pickSampai', function (isLive) {
    updateClearDateBtn();
    var v = fVal('printSampai').trim();
    if (!isLive || !v || parseDate(v)) filterByDate();
});

bind('btnDateThisMonth', 'click', function () {
    var now = new Date();
    var y = now.getFullYear();
    var m = now.getMonth();
    var lastDay = new Date(y, m + 1, 0);
    var ymdStart = localDateToYMD(new Date(y, m, 1));
    var ymdEnd = localDateToYMD(lastDay);
    setFVal('printDari', ymdToDMY(ymdStart));
    setFVal('printSampai', ymdToDMY(ymdEnd));
    setFVal('pickDari', ymdStart);
    setFVal('pickSampai', ymdEnd);
    filterByDate();
});

bind('btnClearDate', 'click', function () {
    setFVal('printDari', '');
    setFVal('printSampai', '');
    setFVal('pickDari', '');
    setFVal('pickSampai', '');
    window._filterDate = null;
    updateClearDateBtn();
    resetPageAndRender();
});

bind('autoLogoutSelect', 'change', function () { ubahAutoLogout(this.value); });
bind('recentDaysSelect', 'change', function () { ubahRecentDays(this.value); });
bind('themeSelect', 'change', function () { changeTheme(this.value); });
bind('fileCSV', 'change', importCSV);

/* ---------- Form Date & Multi-Point Calibration Helpers ---------- */
attachSmartDateInput('mTglCal', 'pickTglCal', function (isLive) {
    validateCalDateField(!isLive);
    hitungExpired();
    toggleWOCheckbox();
});
attachSmartDateInput('mRepairCal', 'pickRepairCal');

bind('btnTodayCal', 'click', function () {
    var ymd = localDateToYMD(new Date());
    setFVal('mTglCal', ymdToDMY(ymd));
    setFVal('pickTglCal', ymd);
    validateCalDateField(false);
    hitungExpired();
    toggleWOCheckbox();
});

bind('btnTodayRepair', 'click', function () {
    var ymd = localDateToYMD(new Date());
    setFVal('mRepairCal', ymdToDMY(ymd));
    setFVal('pickRepairCal', ymd);
});

bind('mPeriod', 'change', hitungExpired);
bind('mKetQuick', 'change', isiRemarks);
bind('mDeptPlantSelect', 'change', isiDeptPlant);
bind('mSectionSelect', 'change', isiSection);

bind('btnToggleCalResult', 'click', function () {
    var isOn = this.getAttribute('aria-checked') === 'true';
    setCalResultSwitch(!isOn, !isOn);
});
bind('btnAddCalPt', 'click', function () {
    var tb = document.getElementById('calPtsBody');
    if (tb) {
        tb.insertAdjacentHTML('beforeend', addCalPointRowHTML());
        updateCalPointsCalc();
    }
});
bind('btnPreset3Pt', 'click', function () { applyLinearPreset(3); });
bind('btnPreset5Pt', 'click', function () { applyLinearPreset(5); });
bind('btnClearCalPts', 'click', function () {
    setFVal('mCalRangeMin', '');
    setFVal('mCalRangeMax', '');
    setFVal('mCalRange', '');
    setFVal('mCalUnit', '');
    setFVal('mTolerance', '');
    var tb = document.getElementById('calPtsBody');
    if (tb) tb.innerHTML = [{}, {}, {}].map(addCalPointRowHTML).join('');
    updateCalPointsCalc();
});
bind('btnCloseVerifView', 'click', function () { tutupModal('modalVerifView'); });

['mCalRangeMin', 'mCalRangeMax', 'mCalRange'].forEach(function (id) {
    bind(id, 'input', function () {
        syncCalPointsLinear('range');
        updateCalPointsCalc();
    });
});
['mCalUnit', 'mTolerance'].forEach(function (id) {
    bind(id, 'input', updateCalPointsCalc);
});
var tolInpEl = document.getElementById('mTolerance');
if (tolInpEl) {
    if (tolInpEl.type === 'number') tolInpEl.type = 'text';
    if (tolInpEl.getAttribute('inputmode') === 'decimal') tolInpEl.setAttribute('inputmode', 'text');
}
var calPtsBodyEl = document.getElementById('calPtsBody');
if (calPtsBodyEl) {
    calPtsBodyEl.addEventListener('input', function (e) {
        var cf = e.target && e.target.getAttribute ? e.target.getAttribute('data-cfield') : '';
        if (cf === 'target') syncCalPointsLinear('target', e.target.closest('tr'));
        else if (cf === 'inp') syncCalPointsLinear('inp', e.target.closest('tr'));
        updateCalPointsCalc();
    });
    calPtsBodyEl.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('.btn-verif-del-row') : null;
        if (btn) { btn.closest('tr').remove(); updateCalPointsCalc(); }
    });
}

/* ---------- Dashboard Cards (Clickable Filters) ---------- */
function bindClickableCard(id, fn) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', fn);
    el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
    });
}
bindClickableCard('cardValid', function () { filterByStatus('ok'); });
bindClickableCard('cardWarn', function () { filterByStatus('warn'); });
bindClickableCard('cardExp', function () { filterByStatus('exp'); });
bindClickableCard('cardPending', function () { filterByStatus('pending'); });
bindClickableCard('cardPrinted', function () { filterByPrinted('yes'); });
bindClickableCard('cardUnprinted', function () { filterByPrinted('no'); });
bindClickableCard('cardUpdated', filterRecentlyUpdated);

/* ---------- Filter Dropdowns (Desktop) ---------- */
['fWOSt', 'fDeptPlant', 'fSection', 'fSite', 'fPeriod', 'fStatus'].forEach(function (fid) {
    var btn = document.getElementById(fid + 'Btn');
    if (!btn) return;
    btn.addEventListener('click', function () { toggleFilterDropdown(fid); });
    btn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            toggleFilterDropdown(fid);
        }
    });
});

bind('btnFilterBy', 'click', function (e) {
    e.stopPropagation();
    var dd = document.getElementById('filterByDropdown');
    var btn = document.getElementById('btnFilterBy');
    if (dd) dd.classList.toggle('show');
    if (btn) btn.classList.toggle('active');
});

bind('btnFilterByClose', 'click', function () {
    var dd = document.getElementById('filterByDropdown');
    var btn = document.getElementById('btnFilterBy');
    if (dd) dd.classList.remove('show');
    if (btn) btn.classList.remove('active');
});

document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || typeof t.closest !== 'function') return;
    if (!t.closest('.filter-by-wrapper') && !t.closest('.filter-by-dropdown')) {
        var dd = document.getElementById('filterByDropdown');
        var btn = document.getElementById('btnFilterBy');
        if (dd) dd.classList.remove('show');
        if (btn) btn.classList.remove('active');
    }
});

/* ---------- Mobile Filter Headers ---------- */
document.querySelectorAll('[data-filter-header]').forEach(function (header) {
    header.addEventListener('click', function () {
        var type = this.getAttribute('data-filter-header');
        var sub = document.querySelector('[data-filter-sub="' + type + '"]');
        var isChecked = this.classList.contains('checked');
        if (isChecked) {
            this.classList.remove('checked');
            if (sub) {
                sub.classList.remove('show');
                sub.querySelectorAll('.sub-option').forEach(function (o) { o.classList.remove('selected'); });
            }
            if (type === 'wo') setFVal('fPrinted', '');
            else if (type === 'status') setFVal('fStatus', '');
            else if (type === 'dept') filterCheckboxes.fDeptPlant = {};
            else if (type === 'section') filterCheckboxes.fSection = {};
            else if (type === 'site') filterCheckboxes.fSite = {};
            if (type === 'dept') loadMobileSectionOptions();
            resetPageAndRender();
        } else {
            this.classList.add('checked');
            if (sub) sub.classList.add('show');
            if (type === 'dept') loadMobileDeptOptions();
            if (type === 'section') loadMobileSectionOptions();
            if (type === 'site') loadMobileSiteOptions();
        }
    });
});

document.querySelectorAll('[data-sub-options]').forEach(function (container) {
    container.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || typeof t.closest !== 'function') return;
        var option = t.closest('.sub-option');
        if (!option) return;
        var type = this.getAttribute('data-sub-options');
        var value = option.getAttribute('data-value');
        this.querySelectorAll('.sub-option').forEach(function (opt) { opt.classList.remove('selected'); });
        option.classList.add('selected');
        if (type === 'wo') setFVal('fPrinted', value);
        else if (type === 'status') setFVal('fStatus', value);
        resetPageAndRender();
    });
});

/* ---------- Global Event Delegation ---------- */
document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || typeof t.matches !== 'function') return;
    if (t.matches('input[data-filter-mob]')) {
        updateFilterCheckbox(t.getAttribute('data-filter-mob'), t.getAttribute('data-val'), t.checked);
    } else if (t.matches('input[data-id][data-val]')) {
        updateFilterCheckbox(t.getAttribute('data-id'), t.getAttribute('data-val'), t.checked);
    }
});

document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || typeof t.closest !== 'function') return;

    var editBtn = t.closest('[data-edit]');
    if (editBtn) editData(editBtn.getAttribute('data-edit'));

    var delBtn = t.closest('[data-del]');
    if (delBtn) hapusData(delBtn.getAttribute('data-del'));

    var verifBtn = t.closest('[data-verif-id]');
    if (verifBtn) openVerifPreviewModal(verifBtn.getAttribute('data-verif-id'));

    var pageBtn = t.closest('[data-page]');
    if (pageBtn && !pageBtn.disabled) goPage(parseInt(pageBtn.getAttribute('data-page'), 10));

    var cardPageBtn = t.closest('[data-card-page]');
    if (cardPageBtn && !cardPageBtn.disabled) {
        cardPage = parseInt(cardPageBtn.getAttribute('data-card-page'), 10) || 1;
        var fNow = getFilteredData();
        renderCard(fNow);
        updateFilterBadge(fNow);
    }

    var chipBtn = t.closest('[data-clear-chip]');
    if (chipBtn) clearFilterChip(chipBtn.getAttribute('data-clear-chip'));

    if (t.id === 'btnResetBadge' || t.closest('#btnResetBadge')) resetFilter();

    if (t.closest('[data-toggle-card]') && !t.closest('.btn-action')) {
        var card = t.closest('.cal-card');
        if (card) {
            card.classList.toggle('expanded');
            var toggleText = card.querySelector('.toggle-text');
            if (toggleText) toggleText.textContent = card.classList.contains('expanded') ? 'Close' : 'Detail';
        }
    }

    if (!t.closest('.filter-btn') && !t.closest('.filter-dropdown')) {
        document.querySelectorAll('.filter-dropdown').forEach(function (d) { d.classList.remove('show'); });
    }
});

document.addEventListener('keydown', function (e) {
    var t = e.target;
    if (e.key === 'Escape') {
        var open = document.querySelectorAll('.modal-overlay.active');
        var m = document.getElementById('modalDupWarn') || document.getElementById('modalDupList')
            || open[open.length - 1];
        if (m && !document.getElementById('customDialogModal')) {
            if (m.id === 'modalDupWarn' || m.id === 'modalDupList') m.remove();
            else tutupModal(m.id);
        }
        var dd = document.getElementById('filterByDropdown');
        var fb = document.getElementById('btnFilterBy');
        if (dd) dd.classList.remove('show');
        if (fb) fb.classList.remove('active');
        document.querySelectorAll('.filter-dropdown').forEach(function (d) { d.classList.remove('show'); });
    }
    if ((e.key === 'Enter' || e.key === ' ') && t && typeof t.closest === 'function') {
        if (t.id === 'btnResetBadge' || (t.closest('[data-toggle-card]') && t.classList.contains('cc-toggle'))) {
            e.preventDefault();
            t.click();
        }
    }
});

['modalForm', 'modalImport', 'modalSettings', 'modalGantiCode', 'modalVerifView'].forEach(function (id) {
    var modal = document.getElementById(id);
    if (!modal) return;
    modal.addEventListener('click', function (e) { if (e.target === this) tutupModal(id); });
});

/* ---------- Enter-to-Next Field Navigation ---------- */
document.querySelectorAll('#modalForm input:not([type="hidden"]):not([readonly]):not(.native-date-overlay), #modalForm select')
    .forEach(function (inp, idx, arr) {
        inp.addEventListener('keypress', function (e) {
            if (inp.closest('#calResultSection')) return;
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (isSaving) return;
            if (inp.id === 'mKet') { simpanData(); return; }
            for (var n = idx + 1; n < arr.length; n++) {
                if (!arr[n].disabled && arr[n].type !== 'hidden') {
                    try { arr[n].focus(); } catch { /* abaikan */ }
                    return;
                }
            }
            simpanData();
        });
    });

/* ---------- Table Header Sorting ---------- */
var thSortMap = { thTag: 'tag', thDept: 'dept', thSec: 'section', thSite: 'site', thPeriod: 'period', thTglCal: 'tglCal', thTglExp: 'tglExp' };
Object.keys(thSortMap).forEach(function (id) {
    var thEl = document.getElementById(id);
    if (!thEl) return;
    thEl.addEventListener('click', function (e) {
        var t = e.target;
        if (t && typeof t.closest === 'function' && (t.closest('.filter-btn') || t.closest('.filter-dropdown'))) return;
        sortTable(thSortMap[id]);
    });
    thEl.addEventListener('keydown', function (e) {
        if (e.target !== thEl) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sortTable(thSortMap[id]); }
    });
});

/* ==========================================================
   RESPONSIVE VIEWPORT HANDLER
   ========================================================== */
var mq = window.matchMedia('(max-width:900px)');

function handleViewportChange(e) {
    var tw = document.querySelector('.table-wrap');
    var cv = document.getElementById('cardView');
    var cp = document.getElementById('cardPagination');
    var pa = document.querySelector('.pagination');
    if (tw && cv) {
        if (e.matches) {
            tw.style.display = 'none';
            cv.style.display = 'block';
            if (cp) cp.style.display = 'flex';
            if (pa) pa.style.display = 'none';
        } else {
            tw.style.display = tableVisible ? 'block' : 'none';
            cv.style.display = 'none';
            if (cp) cp.style.display = 'none';
            if (pa) pa.style.display = tableVisible ? 'flex' : 'none';
        }
    }
    scheduleChartRefresh();
}

if (typeof mq.addEventListener === 'function') mq.addEventListener('change', handleViewportChange);
else if (typeof mq.addListener === 'function') mq.addListener(handleViewportChange);

var resizeTimer = null;
window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
        var nowMobile = window.innerWidth <= 900;
        if (_chartIsMobile !== nowMobile) scheduleChartRefresh();
    }, 250);
});

/* ==========================================================
   CHART BOOTSTRAP FIX
   ========================================================== */
var _chartsDeferred = false;
var _chartLibTimer = null;

function chartsAreVisible() {
    var ids = ['chartBulan', 'chartWO'];
    var found = 0;
    for (var i = 0; i < ids.length; i++) {
        var c = document.getElementById(ids[i]);
        if (!c) continue;
        found++;
        if (c.offsetParent === null) return false;
        var box = c.parentElement;
        if (!box || box.clientWidth <= 0 || box.clientHeight <= 0) return false;
    }
    return found > 0;
}

function chartsHaveZeroSize() {
    var c1 = document.getElementById('chartBulan');
    if (chartBulanInstance && c1 && (c1.width === 0 || c1.height === 0)) return true;
    var c2 = document.getElementById('chartWO');
    if (chartWOInstance && c2 && (c2.width === 0 || c2.height === 0)) return true;
    return false;
}

function destroyAllCharts() {
    try { if (chartBulanInstance) { chartBulanInstance.destroy(); chartBulanInstance = null; } } catch { /* abaikan */ }
    try { if (chartWOInstance) { chartWOInstance.destroy(); chartWOInstance = null; } } catch { /* abaikan */ }
    _chartThemeKey = null;
    _chartIsMobile = null;
}

function waitForChartLib() {
    if (_chartLibTimer) return;
    var tries = 0;
    _chartLibTimer = setInterval(function () {
        tries++;
        if (typeof Chart !== 'undefined') {
            clearInterval(_chartLibTimer);
            _chartLibTimer = null;
            scheduleChartRefresh();
        } else if (tries > 40) {
            clearInterval(_chartLibTimer);
            _chartLibTimer = null;
        }
    }, 150);
}

function refreshChartsNow() {
    if (typeof Chart === 'undefined') { _chartsDeferred = true; waitForChartLib(); return; }
    if (!chartsAreVisible()) { _chartsDeferred = true; return; }
    if (_chartsDeferred || chartsHaveZeroSize()) {
        _chartsDeferred = true;
        updateCharts();
        return;
    }
    try { if (chartBulanInstance) chartBulanInstance.resize(); } catch { /* abaikan */ }
    try { if (chartWOInstance) chartWOInstance.resize(); } catch { /* abaikan */ }
    if (chartBulanInstance && chartBulanInstance._revealActive) return;
    updateCharts();
}

function scheduleChartRefresh() {
    requestAnimationFrame(function () {
        requestAnimationFrame(refreshChartsNow);
    });
}

var _updateChartsBase = updateCharts;
updateCharts = function (prefiltered) {
    if (typeof Chart === 'undefined') { _chartsDeferred = true; waitForChartLib(); return; }
    if (!chartsAreVisible()) { _chartsDeferred = true; return; }
    if (_chartsDeferred) {
        _chartsDeferred = false;
        destroyAllCharts();
    }
    _updateChartsBase(prefiltered);
};

var _setSessionBase = setSession;
setSession = function (r) {
    _setSessionBase(r);
    enhanceDashboardDOM();
    scheduleChartRefresh();
};

var _setViewModeBase = setViewMode;
setViewMode = function (mode) {
    _setViewModeBase(mode);
    scheduleChartRefresh();
};

if (typeof ResizeObserver !== 'undefined') {
    var _chartBoxObserver = new ResizeObserver(function () {
        if (_chartsDeferred) scheduleChartRefresh();
    });
    ['chartBulan', 'chartWO'].forEach(function (id) {
        var c = document.getElementById(id);
        if (c && c.parentElement) _chartBoxObserver.observe(c.parentElement);
    });
}

document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && _chartsDeferred) scheduleChartRefresh();
});
window.addEventListener('online', function () {
    if (_chartsDeferred) scheduleChartRefresh();
});

/* ==========================================================
   DASHBOARD UI POLISH (CLEAN NUMBERS, TRANSLUCENT BADGES & WO BAR)
   ========================================================== */
function injectDashboardUIStyles() {
    if (document.getElementById('uiDashboardPolishStyle')) return;
    var st = document.createElement('style');
    st.id = 'uiDashboardPolishStyle';
    st.textContent = [
        '#userBadge.user-badge-mini{',
        'padding:4px 11px!important;font-size:10.5px!important;',
        'letter-spacing:0.08em!important;line-height:1.2!important;',
        'border-radius:999px!important}',

        '#dashValid,#dashApproach,#dashExpired,#dashPending,#dashPrinted,#dashUnprinted,#dashUpdated,',
        '#targetTotal,#targetBulanan,#targetMingguan,#targetAktual,#woPercent{',
        'color:#f8fafc!important;font-weight:800!important;letter-spacing:-0.02em;',
        'font-variant-numeric:tabular-nums}',
        'body.theme-light #dashValid,body.theme-light #dashApproach,body.theme-light #dashExpired,',
        'body.theme-light #dashPending,body.theme-light #dashPrinted,body.theme-light #dashUnprinted,',
        'body.theme-light #dashUpdated,body.theme-light #targetTotal,body.theme-light #targetBulanan,',
        'body.theme-light #targetMingguan,body.theme-light #targetAktual,body.theme-light #woPercent{',
        'color:#0f172a!important}',

        '#pctValid,#pctApproach,#pctExpired,#pctPending,#pctPrinted,#pctUnprinted,#pctUpdated{',
        'display:inline-flex;align-items:center;justify-content:center;',
        'border:1px solid transparent!important;border-radius:999px!important;',
        'padding:2px 8px!important;font-weight:700!important;font-variant-numeric:tabular-nums}',

        '#pctValid,#pctPrinted,#pctUpdated{',
        'background:rgba(34,197,94,0.14)!important;color:#4ade80!important}',
        'body.theme-light #pctValid,body.theme-light #pctPrinted,body.theme-light #pctUpdated{',
        'background:rgba(22,163,74,0.12)!important;color:#15803d!important}',

        '#pctExpired{',
        'background:rgba(239,68,68,0.15)!important;color:#f87171!important}',
        'body.theme-light #pctExpired{',
        'background:rgba(220,38,38,0.12)!important;color:#b91c1c!important}',

        '#pctApproach,#pctPending{',
        'background:rgba(245,158,11,0.16)!important;color:#fbbf24!important}',
        'body.theme-light #pctApproach,body.theme-light #pctPending{',
        'background:rgba(217,119,6,0.13)!important;color:#b45309!important}',

        '#pctUnprinted{',
        'background:rgba(148,163,184,0.18)!important;color:#cbd5e1!important}',
        'body.theme-light #pctUnprinted{',
        'background:rgba(15,23,42,0.08)!important;color:#475569!important}',
        '#cardUnprinted svg{color:#cbd5e1!important}',
        'body.theme-light #cardUnprinted svg{color:#475569!important}',
        '.ui-unprinted-lbl{color:#cbd5e1!important}',
        'body.theme-light .ui-unprinted-lbl{color:#475569!important}',

        '.ui-wo-track{',
        'height:5px!important;min-height:5px!important;',
        'display:flex!important;align-items:center!important;',
        'border-radius:999px!important;border-color:transparent!important;',
        'background:rgba(255,255,255,0.08)!important;overflow:visible!important}',
        'body.theme-light .ui-wo-track{',
        'background:rgba(15,23,42,0.09)!important}',
        '#overviewSection #woBar,#woBar{',
        'height:8px!important;',
        'background:linear-gradient(90deg,#15803d 0%,#22c55e 65%,#4ade80 100%)!important;',
        'border-radius:999px!important;position:relative;animation:none!important;',
        'transition:width 0.85s cubic-bezier(0.22,1,0.36,1)!important;',
        'box-shadow:0 0 10px rgba(34,197,94,0.38)}',
        '#woBar.is-zero{box-shadow:none!important}',
        '#woBar::before,#woBar::after{content:none!important;display:none!important;animation:none!important}',

        '.ui-wo-pill{',
        'border:1px solid transparent!important;',
        'background:rgba(255,255,255,0.045)!important;',
        'border-radius:10px!important}',
        'body.theme-light .ui-wo-pill{',
        'background:rgba(15,23,42,0.045)!important}',

        '.ui-clean-icon-box{border-color:transparent!important}'
    ].join('');
    document.head.appendChild(st);
}

function findSingleStatContainer(el, otherA, otherB) {
    if (!el) return null;
    var cur = el.parentElement;
    var candidate = null;
    var depth = 0;
    while (cur && depth < 2 && cur !== document.body) {
        if ((otherA && cur.contains(otherA)) || (otherB && cur.contains(otherB))) break;
        candidate = cur;
        cur = cur.parentElement;
        depth++;
    }
    return candidate;
}

function enhanceDashboardDOM() {
    var woBar = document.getElementById('woBar');
    var woDone = document.getElementById('woDone');
    var woPending = document.getElementById('woPending');
    var woTotal = document.getElementById('woTotal');

    if (woBar && woBar.parentElement && woBar.parentElement !== document.body) {
        var track = woBar.parentElement;
        if ((!woDone || !track.contains(woDone)) && (!woTotal || !track.contains(woTotal))) {
            track.classList.add('ui-wo-track');
        }
    }

    var doneBox = findSingleStatContainer(woDone, woPending, woTotal);
    var pendingBox = findSingleStatContainer(woPending, woDone, woTotal);
    var totalBox = findSingleStatContainer(woTotal, woDone, woPending);
    if (doneBox && pendingBox && totalBox && doneBox !== pendingBox && pendingBox !== totalBox) {
        doneBox.classList.add('ui-wo-pill');
        pendingBox.classList.add('ui-wo-pill');
        totalBox.classList.add('ui-wo-pill');
    }

    var cardUnp = document.getElementById('cardUnprinted');
    if (cardUnp) {
        cardUnp.querySelectorAll('span, div, p, small, label').forEach(function (el) {
            if (el.id === 'dashUnprinted' || el.id === 'pctUnprinted') return;
            if (el.children.length === 0 && el.textContent && el.textContent.trim() !== '') {
                el.classList.add('ui-unprinted-lbl');
            }
        });
    }

    var ov = document.getElementById('overviewSection');
    if (ov) {
        ov.querySelectorAll('div, span').forEach(function (el) {
            if (el.children.length === 1 && el.firstElementChild && el.firstElementChild.tagName
                && el.firstElementChild.tagName.toLowerCase() === 'svg'
                && el.textContent.trim() === ''
                && !el.closest('button, a, canvas')) {
                var cs = getComputedStyle(el);
                if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') {
                    el.classList.add('ui-clean-icon-box');
                }
            }
        });
    }
}

/* ==========================================================
   DESKTOP TABLE — ACTION COLUMN FIX
   ========================================================== */
(function injectActionColumnStyles() {
    if (document.getElementById('aksiColFixStyle')) return;
    var st = document.createElement('style');
    st.id = 'aksiColFixStyle';
    st.textContent =
        '.table-wrap{overflow-x:auto;overscroll-behavior-x:contain}'
        + '.table-wrap::-webkit-scrollbar{height:10px}'
        + '.table-wrap::-webkit-scrollbar-track{background:var(--surface-3,#282c34);border-radius:8px}'
        + '.table-wrap::-webkit-scrollbar-thumb{background:var(--gold,#e5b84b);border-radius:8px;border:2px solid var(--surface-3,#282c34)}'
        + '.table-wrap::-webkit-scrollbar-thumb:hover{background:var(--text,#eef0f4)}'
        + '.table-wrap{scrollbar-width:thin;scrollbar-color:var(--gold,#e5b84b) var(--surface-3,#282c34)}'
        + '.cal-table{table-layout:auto;min-width:1260px}'
        + '.cal-table th.aksi-col,.cal-table td.aksi-col{'
        +   'width:1%;white-space:nowrap;text-align:center;vertical-align:middle;'
        +   'padding-left:12px;padding-right:12px;border-left:1px solid var(--border,rgba(255,255,255,.08))}'
        + '.cal-table td.aksi-col .row-actions{'
        +   'display:inline-flex;align-items:center;justify-content:center;'
        +   'gap:6px;flex-wrap:nowrap;white-space:nowrap}'
        + '.cal-table td.aksi-col .btn-action{'
        +   'flex:0 0 auto;margin:0;min-width:62px;text-align:center;'
        +   'white-space:nowrap;transition:transform .14s ease,box-shadow .14s ease,filter .14s ease}'
        + '.cal-table td.aksi-col .btn-action:hover{transform:translateY(-1px);filter:brightness(1.08)}'
        + '.cal-table td.aksi-col .btn-action:active{transform:translateY(0)}'
        + '.cal-table td.aksi-col .btn-action:focus-visible{outline:2px solid var(--gold,#e5b84b);outline-offset:2px}'
        + '@media (prefers-reduced-motion:reduce){'
        +   '.cal-table td.aksi-col .btn-action{transition:none}'
        +   '.cal-table td.aksi-col .btn-action:hover{transform:none}}';
    document.head.appendChild(st);

    var tb = document.getElementById('tabelBody');
    var tbl = tb ? tb.closest('table') : null;
    if (tbl) tbl.classList.add('cal-table');
    var th = document.getElementById('thAksi');
    if (th) th.classList.add('aksi-col');
})();

/* ---------- Scroll To Top ---------- */
var scrollTopBtn = document.getElementById('scrollTopBtn');
if (scrollTopBtn) {
    window.addEventListener('scroll', function () {
        if (window.scrollY > 450) scrollTopBtn.classList.add('show');
        else scrollTopBtn.classList.remove('show');
    }, { passive: true });
    scrollTopBtn.addEventListener('click', function () {
        window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    });
}

/* ---------- PWA Install Prompt ---------- */
window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    if (document.getElementById('installPWA')) return;
    var btn = document.createElement('button');
    btn.id = 'installPWA';
    btn.type = 'button';
    btn.textContent = 'INSTALL APP';
    btn.style.cssText = 'position:fixed;bottom:24px;left:24px;padding:12px 18px;border:none;border-radius:12px;'
        + 'background:var(--gold);color:#0b0c0e;font-weight:800;z-index:99999;'
        + 'box-shadow:0 8px 24px rgba(0,0,0,0.4);cursor:pointer;font-size:12px;letter-spacing:0.8px;';
    document.body.appendChild(btn);
    btn.addEventListener('click', function () {
        btn.remove();
        try {
            e.prompt();
            if (e.userChoice && typeof e.userChoice.then === 'function') {
                e.userChoice.then(function () {}, function () {});
            }
        } catch { /* abaikan */ }
    });
});

/* ==========================================================
   PWA AUTO-UPDATE MANAGER
   ========================================================== */
var swRegistration = null;
var swRefreshing = false;
var swPendingReload = false;
var lastSwCheck = 0;

function isEditingModalOpen() {
    return !!document.querySelector('#modalForm.active, #modalImport.active, #modalGantiCode.active, #modalPrintReport.active, #customDialogModal, #modalDupWarn');
}

function applyPWAUpdateReload() {
    if (swRefreshing) return;
    if (isEditingModalOpen()) {
        swPendingReload = true;
        showToast('App update ready. Will reload after closing the form.', 'info');
        return;
    }
    swRefreshing = true;
    showToast('Updating app to the latest version...', 'info');
    setTimeout(function () { window.location.reload(); }, 900);
}

function checkPWAUpdate(force) {
    if (!swRegistration || !navigator.onLine) return;
    var now = Date.now();
    if (!force && (now - lastSwCheck < 60000)) return;
    lastSwCheck = now;
    try {
        swRegistration.update().catch(function (e) { console.warn('SW update check failed:', e); });
    } catch (e) {
        console.warn('SW update check failed:', e);
    }
}

function initPWAAutoUpdate() {
    if (!('serviceWorker' in navigator)) return;
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController) { hadController = true; return; }
        applyPWAUpdateReload();
    });

    function registerSW() {
        navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(function (reg) {
            swRegistration = reg;
            if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            reg.addEventListener('updatefound', function () {
                var newWorker = reg.installing;
                if (!newWorker) return;
                newWorker.addEventListener('statechange', function () {
                    if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                        newWorker.postMessage({ type: 'SKIP_WAITING' });
                    }
                });
            });
            document.addEventListener('visibilitychange', function () {
                if (document.visibilityState === 'visible') checkPWAUpdate(false);
            });
            window.addEventListener('focus', function () { checkPWAUpdate(false); });
            window.addEventListener('online', function () { checkPWAUpdate(true); });
            setInterval(function () { checkPWAUpdate(false); }, 15 * 60 * 1000);
        }).catch(function (e) {
            console.warn('SW reg failed:', e);
        });
    }

    if (document.readyState === 'complete') registerSW();
    else window.addEventListener('load', registerSW);
}

/* ==========================================================
   INIT & HEADER COMPACTION
   ========================================================== */
function init() {
    injectDashboardUIStyles();
    enhanceDashboardDOM();
    startClock();
    loadTheme();
    initPWAAutoUpdate();
    credentialsReady.then(function () {
        startAuthSync();
        checkSession();
        updateCloudStatus();
        handleViewportChange(mq);
        setTimeout(function () {
            var ci = document.getElementById('codeInput');
            var ls = document.getElementById('loginScreen');
            if (ci && ls && ls.style.display !== 'none') {
                try { ci.focus(); } catch { /* abaikan */ }
            }
        }, 250);
    }).catch(function (e) {
        console.warn('Credential init error:', e);
        checkSession();
        handleViewportChange(mq);
    });
}

(function injectHeaderCompactStyles() {
    var st = document.getElementById('hdrCompactStyle');
    if (!st) {
        st = document.createElement('style');
        st.id = 'hdrCompactStyle';
        document.head.appendChild(st);
    }
    st.textContent = [
        '@media (max-width:900px){',
        '.hdr-brand-row{display:flex!important;align-items:center;gap:10px;flex-wrap:nowrap;',
        'width:100%;box-sizing:border-box;margin:0}',
        '.hdr-brand-row>*{min-width:0;box-sizing:border-box}',
        '.hdr-brand-row>.hdr-title-cell{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;',
        'white-space:nowrap;margin:0}',
        '.hdr-brand-row>.hdr-fixed-cell{flex:0 0 auto}',
        '.hdr-brand-row>.hdr-quick-actions{flex:0 0 auto;margin-left:auto;display:flex;',
        'align-items:center;gap:8px}',
        '.hdr-quick-actions>button{width:44px;height:44px;min-width:44px;min-height:44px;',
        'padding:0!important;margin:0!important;display:flex;align-items:center;',
        'justify-content:center;border-radius:12px;flex:0 0 auto}',
        '.hdr-quick-actions>button svg,.hdr-quick-actions>button .ico,',
        '.hdr-quick-actions>button .btn-icon{margin:0;flex:0 0 auto}',
        '.hdr-quick-actions>button:focus-visible{outline:2px solid var(--gold,#e5b84b);outline-offset:2px}',
        '}'
    ].join('');
})();

var _hdrCompactHome = null;

function hdrCompactParts() {
    var clock = document.getElementById('hdrTime');
    var logout = document.getElementById('btnLogout');
    var settings = document.getElementById('btnSettings');
    var badge = document.getElementById('userBadge');
    if (!logout || !badge) return null;

    var buttons = [];
    if (settings) buttons.push(settings);
    buttons.push(logout);
    if (_hdrCompactHome) {
        return { clock: clock, utilRow: _hdrCompactHome.utilRow, brandRow: _hdrCompactHome.brandRow, buttons: buttons };
    }

    var utilRow = null;
    var p = logout.parentElement;
    var d = 0;
    while (p && d < 4 && p !== document.body) {
        if (!clock || p.contains(clock)) { utilRow = p; break; }
        p = p.parentElement;
        d++;
    }
    if (!utilRow) return null;

    var brandRow = badge.parentElement;
    var b = 0;
    while (brandRow && b < 3 && brandRow !== document.body) {
        if (brandRow !== utilRow && !brandRow.querySelector('#viewTabs') && !brandRow.contains(utilRow)) break;
        brandRow = brandRow.parentElement;
        b++;
    }
    if (!brandRow || brandRow === document.body || brandRow === utilRow) return null;
    if (brandRow.querySelector('#viewTabs') || brandRow.contains(utilRow)) return null;

    return { clock: clock, utilRow: utilRow, brandRow: brandRow, buttons: buttons };
}

function hdrCompactMarkTitle(brandRow, actions) {
    var kids = Array.prototype.slice.call(brandRow.children);
    var titleEl = brandRow.querySelector('h1,h2,.brand-title,.app-title,.hdr-title');
    if (!titleEl) {
        var best = null, bestLen = -1;
        kids.forEach(function (k) {
            if (k === actions) return;
            if (k.id === 'userBadge' || (k.querySelector && k.querySelector('#userBadge'))) return;
            var len = (k.textContent || '').trim().length;
            if (len > bestLen) { bestLen = len; best = k; }
        });
        titleEl = best;
    }
    kids.forEach(function (k) {
        k.classList.remove('hdr-title-cell', 'hdr-fixed-cell');
        if (k === actions) return;
        if (k === titleEl) k.classList.add('hdr-title-cell');
        else k.classList.add('hdr-fixed-cell');
    });
}

function hdrApplyCompact() {
    var parts = hdrCompactParts();
    if (!parts) return;
    var mobile = window.innerWidth <= 900;
    var brandRow = parts.brandRow;
    var utilRow = parts.utilRow;

    if (!_hdrCompactHome) {
        _hdrCompactHome = { utilRow: utilRow, brandRow: brandRow, slots: [] };
        parts.buttons.forEach(function (b) {
            _hdrCompactHome.slots.push({ el: b, parent: b.parentNode, next: b.nextSibling });
        });
    }

    var actions = brandRow.querySelector(':scope > .hdr-quick-actions');
    var visibleBtns = parts.buttons.filter(function (b) {
        return getComputedStyle(b).display !== 'none';
    }).length;
    var sig = (mobile ? 'M' : 'D') + ':' + visibleBtns;
    if (brandRow.dataset.hdrCompactSig === sig) return;
    brandRow.dataset.hdrCompactSig = sig;

    if (!mobile) {
        _hdrCompactHome.slots.slice().reverse().forEach(function (s) {
            if (s.el.parentNode !== s.parent) {
                var anchor = (s.next && s.next.parentNode === s.parent) ? s.next : null;
                s.parent.insertBefore(s.el, anchor);
            }
        });
        if (actions && actions.parentNode) actions.parentNode.removeChild(actions);
        brandRow.classList.remove('hdr-brand-row');
        Array.prototype.slice.call(brandRow.children).forEach(function (k) {
            k.classList.remove('hdr-title-cell', 'hdr-fixed-cell');
        });
        utilRow.style.display = '';
        utilRow.classList.remove('hdr-util-row');
        if (utilRow.style.gridTemplateColumns) utilRow.style.gridTemplateColumns = '';
        if (parts.clock) {
            var cc = parts.clock.closest ? parts.clock.parentElement : null;
            if (cc && cc !== utilRow) cc.style.display = '';
            parts.clock.style.display = '';
        }
        return;
    }

    if (!actions) {
        actions = document.createElement('div');
        actions.className = 'hdr-quick-actions';
    }
    parts.buttons.forEach(function (b) {
        if (b.parentNode !== actions) actions.appendChild(b);
    });
    if (actions.parentNode !== brandRow) brandRow.appendChild(actions);

    brandRow.classList.add('hdr-brand-row');
    hdrCompactMarkTitle(brandRow, actions);

    if (parts.clock) {
        var clockCell = parts.clock.parentElement;
        if (clockCell && clockCell !== utilRow && clockCell.children.length === 1) {
            clockCell.style.display = 'none';
        } else {
            parts.clock.style.display = 'none';
        }
    }

    var leftover = Array.prototype.slice.call(utilRow.children).filter(function (k) {
        var cs = getComputedStyle(k);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && (k.textContent || '').trim() !== '';
    });
    utilRow.classList.remove('hdr-util-row');
    if (utilRow.style.gridTemplateColumns) utilRow.style.gridTemplateColumns = '';
    utilRow.style.display = leftover.length ? '' : 'none';
}

var _hdrCompactTimer = null;
function hdrScheduleCompact() {
    clearTimeout(_hdrCompactTimer);
    _hdrCompactTimer = setTimeout(hdrApplyCompact, 60);
}

var _setSessionCompactBase = setSession;
setSession = function (r) {
    _setSessionCompactBase(r);
    hdrScheduleCompact();
    requestAnimationFrame(hdrApplyCompact);
};

var _doLogoutCompactBase = doLogout;
doLogout = function () {
    _doLogoutCompactBase();
    hdrScheduleCompact();
};

if (typeof MutationObserver !== 'undefined') {
    var _hdrCompactObserver = new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
            var r = records[i];
            var id = r.target && r.target.id;
            if (id === 'btnSettings' || id === 'btnLogout' || id === 'userBadge') { hdrScheduleCompact(); return; }
            if (r.type === 'childList' && r.target && r.target.classList
                && (r.target.classList.contains('hdr-quick-actions') || r.target.classList.contains('hdr-brand-row'))) {
                hdrScheduleCompact();
                return;
            }
        }
    });
    _hdrCompactObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'hidden']
    });
}

window.addEventListener('resize', hdrScheduleCompact);
window.addEventListener('orientationchange', function () { setTimeout(hdrApplyCompact, 220); });
window.addEventListener('load', hdrApplyCompact);
hdrApplyCompact();

init();

})();

(function initSearchJumpBubble() {
    const searchInput = document.getElementById('fSearchTag');
    const clearBtn = document.getElementById('btnClearSearch');
    const resetBtn = document.getElementById('btnResetFilter');
    const bubble = document.getElementById('searchJumpBubble');
    const btnJump = document.getElementById('btnSearchJump');
    const btnClose = document.getElementById('btnSearchJumpClose');
    const txtEl = document.getElementById('searchJumpText');
    const ctaEl = document.getElementById('searchJumpCta');
    const cardView = document.getElementById('cardView');
    const tabelBody = document.getElementById('tabelBody');
    const btnToggleTable = document.getElementById('btnToggleTable');
    const instrumentsSection = document.getElementById('instrumentsSection');
    const viewTabs = document.getElementById('viewTabs');
    const topBar = document.querySelector('.top-bar');

    if (!searchInput || !bubble || !btnJump || !txtEl) return;

    let dismissedQuery = '';
    let fallbackTimer = null;

    const isMobileMode = () => window.innerWidth <= 900;

    function getMatchedCards() {
        if (!cardView) return [];
        return Array.from(cardView.querySelectorAll('.cal-card'));
    }

    function getMatchedRows() {
        if (!tabelBody) return [];
        return Array.from(tabelBody.querySelectorAll('tr')).filter(
            (tr) => !tr.querySelector('.empty-state')
        );
    }

    function pickBestMatch(items, selector, qUpper) {
        if (!items.length) return null;
        return (
            items.find((el) => (el.querySelector(selector)?.textContent || '').trim().toUpperCase() === qUpper) ||
            items.find((el) => (el.querySelector(selector)?.textContent || '').trim().toUpperCase().startsWith(qUpper)) ||
            items[0]
        );
    }

    function hideBubble() {
        bubble.classList.remove('show', 'is-empty');
    }

    function setBubbleText(parts) {
        txtEl.textContent = '';
        parts.forEach(function (p) {
            if (p.b) {
                var b = document.createElement('b');
                b.textContent = p.t;
                txtEl.appendChild(b);
            } else {
                txtEl.appendChild(document.createTextNode(p.t));
            }
        });
    }

    function updateBubble() {
        const q = searchInput.value.trim();
        const appEl = document.getElementById('mainApp');
        if (appEl && getComputedStyle(appEl).display === 'none') {
            hideBubble();
            return;
        }
        if (!q || q === dismissedQuery || instrumentsSection?.classList.contains('is-hidden')) {
            hideBubble();
            return;
        }

        const qUpper = q.toUpperCase();
        const mobile = isMobileMode();
        const items = mobile ? getMatchedCards() : getMatchedRows();

        if (!items.length) {
            bubble.classList.add('is-empty', 'show');
            txtEl.textContent = `Tag "${q}" tidak ditemukan`;
            return;
        }

        bubble.classList.remove('is-empty');
        const target = mobile
            ? pickBestMatch(items, '.cc-tag', qUpper)
            : pickBestMatch(items, 'td:nth-child(4)', qUpper);

        const tagLabel = mobile
            ? (target?.querySelector('.cc-tag')?.textContent || q).trim()
            : (target?.querySelector('td:nth-child(4)')?.textContent || q).trim();

        const summaryBadge = document.getElementById('filterCountBadge')?.textContent || '';
        const countMatch = summaryBadge.match(/\d+/);
        const totalCount = countMatch ? Number(countMatch[0]) : items.length;

        if (totalCount === 1 || items.length === 1) {
            setBubbleText([{ t: 'Ditemukan: ' }, { t: tagLabel, b: true }]);
        } else {
            setBubbleText([{ t: String(totalCount), b: true }, { t: ' hasil (' }, { t: tagLabel, b: true }, { t: '...)' }]);
        }

        if (ctaEl) {
            ctaEl.innerHTML = mobile ? 'Open &darr;' : 'Lihat &darr;';
        }
        bubble.classList.add('show');
    }

    function flashHighlight(el) {
        if (!el) return;
        el.classList.remove('just-saved');
        void el.offsetWidth;
        el.classList.add('just-saved');
    }

    function scrollPageTo(el) {
        if (!el) return;
        const barH = topBar ? topBar.getBoundingClientRect().height : 0;
        const y = el.getBoundingClientRect().top + window.scrollY - barH - 14;
        window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    }

    btnJump.addEventListener('click', () => {
        const q = searchInput.value.trim();
        if (!q) return;

        searchInput.blur();
        const qUpper = q.toUpperCase();

        if (isMobileMode()) {
            const targetCard = pickBestMatch(getMatchedCards(), '.cc-tag', qUpper);
            if (!targetCard) return;

            if (!targetCard.classList.contains('expanded')) {
                const toggleBtn = targetCard.querySelector('.cc-toggle');
                if (toggleBtn) toggleBtn.click();
                if (!targetCard.classList.contains('expanded')) {
                    targetCard.classList.add('expanded');
                }
            }

            dismissedQuery = q;
            hideBubble();

            setTimeout(() => {
                scrollPageTo(targetCard);
                flashHighlight(targetCard);
            }, 90);
        } else {
            if (btnToggleTable && !btnToggleTable.classList.contains('is-on')) {
                btnToggleTable.click();
            }

            const targetRow = pickBestMatch(getMatchedRows(), 'td:nth-child(4)', qUpper);
            if (!targetRow) return;

            dismissedQuery = q;
            hideBubble();

            setTimeout(() => {
                const tableWrap = document.querySelector('.table-wrap');
                if (tableWrap) {
                    scrollPageTo(document.getElementById('tableControls') || tableWrap);
                    const theadH = tableWrap.querySelector('thead')?.offsetHeight || 40;
                    const targetScroll =
                        targetRow.offsetTop - theadH - (tableWrap.clientHeight - theadH) / 2 + targetRow.offsetHeight / 2;
                    tableWrap.scrollTo({ top: Math.max(0, targetScroll), behavior: 'smooth' });
                } else {
                    scrollPageTo(targetRow);
                }
                flashHighlight(targetRow);
            }, 90);
        }
    });

    btnClose?.addEventListener('click', () => {
        dismissedQuery = searchInput.value.trim();
        hideBubble();
    });

    searchInput.addEventListener('input', () => {
        dismissedQuery = '';
        if (!searchInput.value.trim()) {
            hideBubble();
            return;
        }
        clearTimeout(fallbackTimer);
        fallbackTimer = setTimeout(updateBubble, 260);
    });

    const resetAndHide = () => {
        dismissedQuery = '';
        hideBubble();
    };
    clearBtn?.addEventListener('click', resetAndHide);
    resetBtn?.addEventListener('click', resetAndHide);
    viewTabs?.addEventListener('click', () => setTimeout(updateBubble, 50));

    const observer = new MutationObserver(() => {
        if (searchInput.value.trim()) updateBubble();
        else hideBubble();
    });

    if (cardView) observer.observe(cardView, { childList: true });
    if (tabelBody) observer.observe(tabelBody, { childList: true });
})();

/* ====== END OF SESI 6/6 (FINAL) — SCRIPT.JS LENGKAP & SIAP PAKAI ====== */