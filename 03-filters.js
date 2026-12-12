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