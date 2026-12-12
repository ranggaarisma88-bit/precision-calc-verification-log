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