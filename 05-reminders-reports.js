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