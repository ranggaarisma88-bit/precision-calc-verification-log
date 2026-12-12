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