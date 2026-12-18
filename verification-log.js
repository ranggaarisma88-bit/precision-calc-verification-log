/* ====================================================================
   verification-log.js - Modul Log Verifikasi (kalibrasi bertahap, tabel, grafik, PDF)

   ISI (nomor bagian sama dengan yang dulu di script.js)
     0 Konstanta & state    17 Tabel & ringkasan     20 Cetak / PDF
     15 Pengaturan & simpan 18 Import, input, auto   (grafik: 19)
     16 Range, target & PV     step

   TANGGUNG JAWAB
   - Seluruh fitur tab "Verification Log": pengaturan & penyimpanan (localStorage
     kunci log_settings / log_logs), range & PV, tabel & ringkasan, import tabel
     referensi, auto step, grafik error, cetak / PDF.
   - Menyentuh DOM milik tab log saja (id berawalan "log-"). Tidak punya state
     kalkulator; semua yang dibutuhkan dari kalkulator masuk lewat deps.

   KONTRAK DENGAN script.js
   - Dimuat SEBELUM script.js (urutan: flow-engine.js -> verification-log.js ->
     script.js -> oleo-density.js). Mengekspor window.VerificationLog.
   - script.js memanggil VerificationLog.create(deps). deps berisi helper bersama
     (daftar di REQUIRED_DEPS di bawah). Fungsi yang dikembalikan hanya yang
     dipakai di luar modul (daftar di return createVerificationLog).
   - Nama fungsi dipertahankan persis seperti saat masih di script.js, termasuk
     handler inline HTML (onclick="logDeleteRow(..)") yang didaftarkan lewat
     PUBLIC_API di script.js.

   ATURAN SAAT UPGRADE
   - Ubah fitur log di sini saja. State log (logData, dst.) bersifat privat modul;
     jangan dibaca atau ditulis dari script.js.
   - Butuh helper baru dari script.js -> tambahkan ke REQUIRED_DEPS DAN ke
     pemanggilan create() di script.js (bagian 15-20). Butuh fungsi log dari luar
     -> tambahkan ke return di bawah, lalu ke destructuring di script.js.
   - Perubahan bentuk deps / ekspor -> naikkan API_VERSION di sini DAN
     EXPECTED_LOG_API di script.js.
   - Tambah ./verification-log.js ke PRECACHE di sw.js, dan naikkan VERSION sw.js.
   ==================================================================== */
(function (root) {
    'use strict';

    const API_VERSION = 1;

    const REQUIRED_DEPS = [
        'calc$', 'log$', 'calcToNum', 'escapeHtml',
        'showToast', 'vibrate', 'isTcMode', 'isFlowMode',
        'todayISO', 'calcSanitizeInput', 'calcGetRefTablePoints', 'calcSensorTempToRaw',
        'calcSensorRawToTemp', 'calcPT100_TtoR', 'calcPT100_RtoT', 'calcIsOutOfSensorRange'
    ];

    function createVerificationLog(deps) {
        const missing = REQUIRED_DEPS.filter(k => typeof (deps && deps[k]) !== 'function');
        if (missing.length) throw new Error('VerificationLog.create: deps kurang: ' + missing.join(', '));
        const {
            calc$, log$, calcToNum, escapeHtml,
            showToast, vibrate, isTcMode, isFlowMode,
            todayISO, calcSanitizeInput, calcGetRefTablePoints, calcSensorTempToRaw,
            calcSensorRawToTemp, calcPT100_TtoR, calcPT100_RtoT, calcIsOutOfSensorRange
        } = deps;

        /* ====================================================================
           0. KONSTANTA & STATE LOG
           ==================================================================== */
        const logClampMap = {
            ma: { min: 3.6, max: 21.0, unit: 'mA' },
            pt: { min: 18.52, max: 390.48, unit: 'Ω' },
            tk: { min: -6.458, max: 54.886, unit: 'mV' },
            ts: { min: -0.236, max: 18.693, unit: 'mV' }
        };

        const LOG_STEPS_UP = [0, 25, 50, 75, 100];
        const LOG_STEPS_DOWN = [100, 75, 50, 25, 0];

        // Log verifikasi
        let logData = [];
        let logCurrentDir = 'up';
        let logCurrentState = 'found';
        let logTolMode = 'none';
        let logConfirmTimer = null;
        let logConfirmState = null;
        let logAutoStepIdx = -1;
        let logAutoStepActive = false;
        let logActiveSteps = LOG_STEPS_UP;
        let logChartRaf = null;
        let logIsPrinting = false;


    /* ====================================================================
           15. LOG - PENGATURAN & PENYIMPANAN
           ==================================================================== */
        function logGetCJ() {
            const m = log$('log-vMode').value;
            if (!isTcMode(m)) return 0;
            const cj = calcToNum(log$('log-coldJunction')?.value);
            return isNaN(cj) ? 0 : cj;
        }

        function logGetLead() {
            const m = log$('log-vMode').value;
            if (m !== 'pt') return 0;
            const l = calcToNum(log$('log-leadOhm')?.value);
            return isNaN(l) ? 0 : l;
        }

        // Nilai terukur di luar batas. Mode sensor dinilai SETELAH koreksi CJC / lead
        function logIsOutOfLimit(meas) {
            const m = log$('log-vMode').value;
            if (m === 'ma') return meas < logClampMap.ma.min || meas > logClampMap.ma.max;
            return calcIsOutOfSensorRange(m, meas, logGetCJ(), logGetLead());
        }

        function logLimitNote() {
            const m = log$('log-vMode').value;
            if (isTcMode(m)) return ' after CJC';
            return (m === 'pt' && logGetLead() !== 0) ? ' after lead correction' : '';
        }

        // Satu-satunya aturan PASS/FAIL (tabel, ringkasan, dan PDF)
        function logIsPass(errPct, meas, tolPct) {
            const measNum = calcToNum(meas);
            if (log$('log-vMode').value !== 'ma' && !isNaN(measNum) && logIsOutOfLimit(measNum)) return false;
            return !isNaN(errPct) && Math.abs(errPct) <= tolPct + 1e-9; // 1e-9: tepat di batas tetap PASS
        }

        function logSetDir(d) {
            vibrate(15);
            logCurrentDir = d;
            log$('log-dirUp').classList.toggle('active', d === 'up');
            log$('log-dirDown').classList.toggle('active', d === 'down');
        }

        function logSetState(s) {
            vibrate(15);
            logCurrentState = s;
            log$('log-stateFound').classList.toggle('found-active', s === 'found');
            log$('log-stateLeft').classList.toggle('active', s === 'left');
        }

        function logSetTolMode(mode) {
            vibrate(15);
            const safeMode = mode === 'active' ? 'active' : 'none';
            logTolMode = safeMode;
            log$('log-tolModeNone').classList.toggle('active', safeMode === 'none');
            log$('log-tolModeActive').classList.toggle('active', safeMode === 'active');
            log$('log-tolInputRow').style.display = safeMode === 'active' ? 'flex' : 'none';
            log$('log-tolValue').disabled = safeMode === 'none';
            logUpdateTolUnit();
            logRebuildTable();
            logDrawChart();
            logSaveSettings();
        }

        function logGetTolValue() {
            if (logTolMode === 'none') return null;
            const v = calcToNum(log$('log-tolValue').value);
            return isNaN(v) || v <= 0 ? null : v;
        }

        function logGetTolUnit() { return log$('log-unit').value || 'UNIT'; }
        function logUpdateTolUnit() { log$('log-tolUnitDisplay').innerText = logGetTolUnit(); }
        function logGetDispUnit() { return log$('log-unit').value || 'UNIT'; }

        function logLsSet(k, v) {
            try { localStorage.setItem('log_' + k, JSON.stringify(v)); } catch (e) {}
        }

        function logLsGet(k, fb) {
            try {
                const r = localStorage.getItem('log_' + k);
                if (r === null || r === undefined) return fb;
                const p = JSON.parse(r);
                return (p !== null && p !== undefined) ? p : fb;
            } catch (e) { return fb; }
        }

        function logSaveSettings() {
            logLsSet('settings', {
                lrv: log$('log-lrv').value,
                urv: log$('log-urv').value,
                unit: log$('log-unit').value,
                mode: log$('log-vMode').value,
                tech: log$('log-tech').value,
                tag: log$('log-tag').value,
                sn: log$('log-sn').value,
                area: log$('log-area').value,
                date: log$('log-date').value,
                cj: log$('log-coldJunction')?.value ?? '',
                leadOhm: log$('log-leadOhm')?.value ?? '0',
                tolMode: logTolMode,
                tolValue: log$('log-tolValue').value
            });
        }

        function logLoadSettings() {
            let s = logLsGet('settings', {});
            if (!s || typeof s !== 'object') s = {};
            log$('log-tech').value = s.tech || '';
            log$('log-tag').value = s.tag || '';
            log$('log-sn').value = s.sn || '';
            log$('log-area').value = s.area || '';
            log$('log-lrv').value = (s.lrv !== undefined && s.lrv !== null) ? s.lrv : '';
            log$('log-urv').value = (s.urv !== undefined && s.urv !== null) ? s.urv : '';
            log$('log-unit').value = s.unit || '';
            logSyncUnitDropdownActive();
            const validMode = s.mode && Array.from(log$('log-vMode').options).some(o => o.value === s.mode);
            log$('log-vMode').value = validMode ? s.mode : 'ma';
            if (log$('log-coldJunction')) log$('log-coldJunction').value = (s.cj !== undefined && s.cj !== null) ? s.cj : '';
            if (log$('log-leadOhm')) log$('log-leadOhm').value = (s.leadOhm !== undefined && s.leadOhm !== null && s.leadOhm !== '') ? s.leadOhm : '0';
            if (s.date) log$('log-date').value = s.date;
            if (s.tolValue !== undefined && s.tolValue !== null) log$('log-tolValue').value = s.tolValue;
            logTolMode = s.tolMode === 'active' ? 'active' : 'none';
            logSetTolMode(logTolMode);
            logUpdateTolUnit();
        }

        function logSaveLogs() { logLsSet('logs', logData); }

        function logLoadLogs() {
            const saved = logLsGet('logs', []);
            logData = Array.isArray(saved) ? saved.filter(r => r && typeof r === 'object') : [];
            logRebuildTable();
            logDrawChart();
        }

        function logResetConfirmButtons() {
            clearTimeout(logConfirmTimer);
            logConfirmState = null;
            const b1 = log$('log-btnClear'), b2 = log$('log-btnResetAll');
            if (b1) b1.textContent = 'RESET LOG ONLY';
            if (b2) b2.textContent = 'RESET ALL SETTINGS';
        }

        function logClearLogs() {
            vibrate(30);
            if (logConfirmState !== 'clear') {
                logResetConfirmButtons();
                logConfirmState = 'clear';
                log$('log-btnClear').textContent = 'TAP AGAIN TO CONFIRM CLEAR LOG';
                logConfirmTimer = setTimeout(logResetConfirmButtons, 3500);
                return;
            }
            logResetConfirmButtons();
            logData = [];
            logSaveLogs();
            logRebuildTable();
            log$('log-actIn').value = '';
            log$('log-maMeasured').value = '';
            log$('log-convOut').innerText = '';
            log$('log-maIdeal').innerText = '---';
            log$('log-unitIdeal').innerText = '';
            if (log$('log-measWarn')) log$('log-measWarn').style.display = 'none';
            if (log$('log-tableWarn')) log$('log-tableWarn').style.display = 'none';
            logAutoStepActive = false;
            logAutoStepIdx = -1;
            logResetAutoBtn();
            logDrawChart();
            showToast('Log measurement cleared');
        }

        function logResetAll() {
            vibrate(50);
            if (logConfirmState !== 'all') {
                logResetConfirmButtons();
                logConfirmState = 'all';
                log$('log-btnResetAll').textContent = 'TAP AGAIN TO RESET ALL DATA';
                logConfirmTimer = setTimeout(logResetConfirmButtons, 3500);
                return;
            }
            logResetConfirmButtons();
            try { localStorage.removeItem('log_settings'); } catch (e) {}
            try { localStorage.removeItem('log_logs'); } catch (e) {}
            ['log-tech', 'log-tag', 'log-sn', 'log-area', 'log-lrv', 'log-urv', 'log-unit', 'log-actIn', 'log-maMeasured'].forEach(id => log$(id).value = '');
            logCloseUnitDropdown();
            logSyncUnitDropdownActive();
            log$('log-vMode').value = 'ma';
            if (log$('log-coldJunction')) log$('log-coldJunction').value = '';
            if (log$('log-leadOhm')) log$('log-leadOhm').value = '0';
            log$('log-convOut').innerText = '';
            log$('log-maIdeal').innerText = '---';
            log$('log-unitIdeal').innerText = '';
            if (log$('log-measWarn')) log$('log-measWarn').style.display = 'none';
            if (log$('log-tableWarn')) log$('log-tableWarn').style.display = 'none';
            log$('log-date').value = todayISO();
            logCurrentDir = 'up';
            logCurrentState = 'found';
            logTolMode = 'none';
            log$('log-tolValue').value = '';
            log$('log-dirUp').classList.add('active');
            log$('log-dirDown').classList.remove('active');
            log$('log-stateFound').classList.add('found-active');
            log$('log-stateLeft').classList.remove('active');
            logData = [];
            logSetTolMode('none');
            logAutoStepActive = false;
            logAutoStepIdx = -1;
            logResetAutoBtn();
            log$('log-validationMsg').style.display = 'none';
            logUpdateTolUnit();
            logChgMode();
            logDrawChart();
            showToast('All log data reset');
        }


        /* ====================================================================
           16. LOG - RANGE, TARGET & PV
           ==================================================================== */
        function logValidateRange() {
            const lrv = calcToNum(log$('log-lrv').value),
                  urv = calcToNum(log$('log-urv').value);
            if (isNaN(lrv) || isNaN(urv) || urv <= lrv) {
                log$('log-validationMsg').style.display = 'block';
                return false;
            }
            log$('log-validationMsg').style.display = 'none';
            return true;
        }

        function logGetSpan() {
            const lrv = calcToNum(log$('log-lrv').value),
                  urv = calcToNum(log$('log-urv').value);
            if (isNaN(lrv) || isNaN(urv)) return NaN;
            return urv - lrv;
        }

        function logChgMode(preserveUnit) {
            vibrate(15);
            const m = log$('log-vMode').value;
            log$('log-cjRow').style.display = isTcMode(m) ? 'flex' : 'none';
            if (log$('log-leadRow')) log$('log-leadRow').style.display = (m === 'pt') ? 'flex' : 'none';
            const unitInput = log$('log-unit');
            const wasLocked = unitInput.disabled;
            if (m === 'ma') {
                unitInput.disabled = false;
                unitInput.style.background = 'var(--input)';
                unitInput.style.borderColor = 'var(--border2)';
                if (!preserveUnit && wasLocked && (unitInput.value === '°C' || unitInput.value === 'Ω' || unitInput.value === 'mV')) {
                    unitInput.value = '';
                }
            } else {
                unitInput.value = '°C';
                unitInput.disabled = true;
                unitInput.style.background = 'var(--card)';
                unitInput.style.borderColor = 'var(--gold)';
                logCloseUnitDropdown();
            }
            logSyncUnitDropdownActive();
            log$('log-clampMsg').innerText = logGetClampMsg();
            logUpdateTolUnit();
            logUpd();
            logRecalcAllRows();
            logDrawChart();
            logSaveSettings();
        }

        function logGetClampMsg() {
            const m = log$('log-vMode').value,
                  c = logClampMap[m];
            let msg = c ? `Sensor range: ${c.min}–${c.max} ${c.unit}` : '';
            if (isTcMode(m)) {
                msg += ` | CJC: ${logGetCJ().toFixed(1)}°C`;
            } else if (m === 'pt') {
                const lVal = logGetLead();
                if (lVal !== 0) msg += ` | Lead: ${lVal.toFixed(2)}Ω`;
            }
            return msg;
        }

        function logGetTarget(act) {
            const m = log$('log-vMode').value;
            const lrv = calcToNum(log$('log-lrv').value);
            const s = logGetSpan();
            if (isNaN(lrv) || isNaN(s) || s <= 0) return NaN;
            if (m === 'ma') return ((act - lrv) / s) * 16 + 4;
            if (m === 'pt') return calcPT100_TtoR(act, logGetLead());
            if (isTcMode(m)) return calcSensorTempToRaw(m, act, logGetCJ(), 0);
            return NaN;
        }

        function logGetPV(meas) {
            const m = log$('log-vMode').value;
            const lrv = calcToNum(log$('log-lrv').value);
            const s = logGetSpan();
            if (isNaN(lrv) || isNaN(s) || s <= 0) return NaN;
            if (m === 'ma') return ((meas - 4) / 16) * s + lrv;
            if (m === 'pt') return calcPT100_RtoT(meas, logGetLead());
            if (isTcMode(m)) return calcSensorRawToTemp(m, meas, logGetCJ(), 0);
            return NaN;
        }

        function logUpd() {
            const m = log$('log-vMode').value,
                  act = calcToNum(log$('log-actIn').value);
            const unit = logGetDispUnit(),
                  uOut = (m === 'ma' ? 'mA' : m === 'pt' ? 'Ω' : 'mV');
            log$('log-th-in').innerText = `INPUT (${unit})`;
            log$('log-th-meas').innerText = `MEAS (${uOut})`;
            log$('log-th-pv').innerText = `PV (${unit})`;
            log$('log-th-tar').innerText = `TARGET (${uOut})`;
            log$('log-clampMsg').innerText = logGetClampMsg();

            if (!logValidateRange()) {
                log$('log-maIdeal').innerText = 'ERR';
                log$('log-unitIdeal').innerText = uOut;
                log$('log-convOut').innerText = '';
                return;
            }
            if (isNaN(act)) {
                log$('log-maIdeal').innerText = '---';
                log$('log-unitIdeal').innerText = uOut;
                logConvLive();
                return;
            }
            const ideal = logGetTarget(act);
            if (isNaN(ideal)) {
                log$('log-maIdeal').innerText = 'ERR';
                log$('log-unitIdeal').innerText = uOut;
                logConvLive();
                return;
            }
            log$('log-maIdeal').innerText = ideal.toFixed(4);
            log$('log-unitIdeal').innerText = uOut;
            logConvLive();
        }

        function logConvLive() {
            const meas = calcToNum(log$('log-maMeasured').value),
                  unit = logGetDispUnit(),
                  m = log$('log-vMode').value,
                  warnEl = log$('log-measWarn');
            if (isNaN(meas)) {
                log$('log-convOut').innerText = '';
                if (warnEl) warnEl.style.display = 'none';
                return;
            }
            const c = logClampMap[m];
            if (warnEl && c && logIsOutOfLimit(meas)) {
                warnEl.textContent = `Warning: ${meas} ${c.unit} outside sensor/NAMUR limit${logLimitNote()} (${c.min}–${c.max} ${c.unit})`;
                warnEl.style.display = 'block';
            } else if (warnEl) {
                warnEl.style.display = 'none';
            }
            const pv = logGetPV(meas);
            log$('log-convOut').innerText = !isNaN(pv) ? `≈ ${pv.toFixed(3)} ${unit}` : '';
        }


        /* ====================================================================
           17. LOG - TABEL & RINGKASAN
           ==================================================================== */
        function logRebuildTable() {
            log$('log-logBody').innerHTML = '';
            logData.forEach((l, idx) => logAppendRow(l, idx));
            logUpdateTableWarn();
            logUpdateLiveMetrics();
        }

        function logTolToPct() {
            const tolVal = logGetTolValue();
            if (tolVal === null) return null;
            const span = logGetSpan();
            if (isNaN(span) || span <= 0) return null;
            return (tolVal / span) * 100;
        }

        function logUpdateTableWarn() {
            const warnEl = log$('log-tableWarn');
            if (!warnEl) return;
            const m = log$('log-vMode').value;
            const c = logClampMap[m];
            if (!c) {
                warnEl.style.display = 'none';
                return;
            }
            const outRows = [];
            logData.forEach((l, i) => {
                if (l.meas === '' || l.meas === undefined) return;
                const v = calcToNum(l.meas);
                if (!isNaN(v) && logIsOutOfLimit(v)) {
                    outRows.push(`#${i + 1}: ${v} ${c.unit}`);
                }
            });
            if (outRows.length > 0) {
                warnEl.textContent = `Warning outside limit${logLimitNote()} (${c.min}–${c.max} ${c.unit}) → ${outRows.join(', ')}`;
                warnEl.style.display = 'block';
            } else {
                warnEl.style.display = 'none';
            }
        }

        function logOnRowMeasInput(idx, inputEl) {
            calcSanitizeInput(inputEl);
            const rowData = logData[idx];
            if (!rowData) return;
            const tr = inputEl.closest('tr');
            const meas = calcToNum(inputEl.value);
            const act = calcToNum(rowData.act);
            const s = logGetSpan();
            const ideal = !isNaN(act) ? logGetTarget(act) : NaN;
            if (!isNaN(ideal)) rowData.target = ideal.toFixed(4);
            const tolPct = logTolToPct();

            const pvCell = tr?.querySelector('.log-cell-pv');
            const targetCell = tr?.querySelector('.log-cell-target');
            const errCell = tr?.querySelector('.log-cell-err');
            const statusCell = tr?.querySelector('.log-cell-status');
            const printSpan = tr?.querySelector('.log-cell-meas-print');

            const targetNum = calcToNum(rowData.target);
            if (targetCell) targetCell.textContent = !isNaN(targetNum) ? targetNum.toFixed(3) : '-';

            if (isNaN(meas)) {
                rowData.meas = '';
                rowData.pv = '';
                rowData.err = '';
                inputEl.classList.remove('warn');
                if (printSpan) printSpan.textContent = '-';
                if (pvCell) pvCell.textContent = '-';
                if (errCell) {
                    errCell.textContent = '-';
                    errCell.style.color = 'var(--text3)';
                }
                if (statusCell) {
                    statusCell.textContent = '-';
                    statusCell.className = 'log-td log-cell-status';
                }
            } else {
                rowData.meas = inputEl.value;
                const outLimit = logIsOutOfLimit(meas);
                const pv = logGetPV(meas);
                const validSpan = !isNaN(pv) && !isNaN(act) && !isNaN(s) && s > 0;
                const errNum = validSpan ? Number((((pv - act) / s) * 100).toFixed(3)) : NaN;
                rowData.pv = validSpan ? pv.toFixed(3) : '';
                rowData.err = validSpan ? errNum.toFixed(3) : '';

                inputEl.classList.toggle('warn', outLimit);
                if (printSpan) printSpan.textContent = meas.toFixed(3);
                if (pvCell) pvCell.textContent = validSpan ? rowData.pv : (outLimit && log$('log-vMode').value !== 'ma' ? 'OUT' : 'ERR');

                const sensorOutFail = log$('log-vMode').value !== 'ma' && outLimit;
                if (validSpan) {
                    if (errCell) {
                        errCell.textContent = rowData.err + '%';
                        errCell.style.color = tolPct !== null ? (logIsPass(errNum, meas, tolPct) ? 'var(--green)' : 'var(--red)') : 'var(--text3)';
                    }
                    if (statusCell) {
                        if (tolPct !== null) {
                            const passed = logIsPass(errNum, meas, tolPct);
                            statusCell.textContent = passed ? 'PASS' : 'FAIL';
                            statusCell.className = 'log-td log-cell-status ' + (passed ? 'pass' : 'fail');
                        } else {
                            statusCell.textContent = '-';
                            statusCell.className = 'log-td log-cell-status';
                        }
                    }
                } else {
                    if (errCell) {
                        errCell.textContent = '-';
                        errCell.style.color = sensorOutFail ? 'var(--red)' : 'var(--text3)';
                    }
                    if (statusCell) {
                        if (tolPct !== null && sensorOutFail) {
                            statusCell.textContent = 'FAIL';
                            statusCell.className = 'log-td log-cell-status fail';
                        } else {
                            statusCell.textContent = '-';
                            statusCell.className = 'log-td log-cell-status';
                        }
                    }
                }
            }

            logUpdateTableWarn();
            logUpdateLiveMetrics();
            logSaveLogs();
            logDrawChart();
        }

        function logOnRowMeasBlur(idx, inputEl) {
            const rowData = logData[idx];
            if (!rowData) return;
            const meas = calcToNum(inputEl.value);
            if (isNaN(meas)) {
                inputEl.value = '';
                rowData.meas = '';
                rowData.pv = '';
                rowData.err = '';
                logOnRowMeasInput(idx, inputEl);
                return;
            }
            inputEl.value = meas.toFixed(3);
            const tr = inputEl.closest('tr');
            const printSpan = tr?.querySelector('.log-cell-meas-print');
            if (printSpan) printSpan.textContent = meas.toFixed(3);
            logSaveLogs();
        }

        function logOnRowMeasKey(e, idx) {
            if (e.key === 'Enter') {
                e.preventDefault();
                const inputs = document.querySelectorAll('#log-logBody .log-cell-meas');
                if (inputs[idx + 1]) {
                    inputs[idx + 1].focus();
                    inputs[idx + 1].select();
                } else {
                    e.target.blur();
                }
            }
        }

        function logRecalcAllRows() {
            if (!logData.length) return;
            const lrv = calcToNum(log$('log-lrv').value);
            const urv = calcToNum(log$('log-urv').value);
            if (isNaN(lrv) || isNaN(urv) || urv <= lrv) return;
            const s = urv - lrv;
            logData.forEach(l => {
                const act = calcToNum(l.act);
                const ideal = !isNaN(act) ? logGetTarget(act) : NaN;
                if (!isNaN(ideal)) l.target = ideal.toFixed(4);
                const meas = (l.meas !== '' && l.meas !== undefined) ? calcToNum(l.meas) : NaN;
                if (!isNaN(meas)) {
                    const pv = logGetPV(meas);
                    const validPv = !isNaN(pv) && !isNaN(act);
                    l.pv = validPv ? pv.toFixed(3) : '';
                    l.err = validPv ? (((pv - act) / s) * 100).toFixed(3) : '';
                }
            });
            logRebuildTable();
            logSaveLogs();
        }

        function logAppendRow(l, idx) {
            const body = log$('log-logBody'),
                  row = body.insertRow(-1);
            row.className = 'log-tr';
            const tolPct = logTolToPct();
            const measNum = (l.meas !== '' && l.meas !== undefined) ? calcToNum(l.meas) : NaN;
            const hasMeas = !isNaN(measNum);
            const errNum = (l.err !== '' && l.err !== undefined) ? calcToNum(l.err) : NaN;
            const hasErr = !isNaN(errNum);
            const pvNum = (l.pv !== '' && l.pv !== undefined) ? calcToNum(l.pv) : NaN;
            const targetNum = (l.target !== '' && l.target !== undefined) ? calcToNum(l.target) : NaN;
            const isWarn = hasMeas && logIsOutOfLimit(measNum);
            const sensorOutFail = log$('log-vMode').value !== 'ma' && isWarn;

            let status = '-', statusClass = '';
            if (hasMeas && tolPct !== null && (hasErr || sensorOutFail)) {
                const passed = logIsPass(errNum, measNum, tolPct);
                status = passed ? 'PASS' : 'FAIL';
                statusClass = passed ? 'pass' : 'fail';
            }
            const stateCode = (l.state === 'AL') ? 'AL' : 'AF';
            const stateClass = (stateCode === 'AL') ? 'al' : 'af';
            const measDisplay = hasMeas ? measNum.toFixed(3) : '';
            const measPrint = hasMeas ? measDisplay : '-';
            const pvDisplay = (hasMeas && !isNaN(pvNum)) ? pvNum.toFixed(3) : (sensorOutFail ? 'OUT' : '-');
            const targetDisplay = !isNaN(targetNum) ? targetNum.toFixed(3) : '-';
            const errDisplay = (hasMeas && hasErr) ? (errNum.toFixed(3) + '%') : '-';
            const errColor = (hasMeas && hasErr)
                ? (tolPct !== null ? (logIsPass(errNum, measNum, tolPct) ? 'var(--green)' : 'var(--red)') : 'var(--text3)')
                : (sensorOutFail ? 'var(--red)' : 'var(--text3)');

            row.innerHTML =
                `<td class="log-td ${stateClass}">${stateCode}</td>` +
                `<td class="log-td">${escapeHtml(l.dir)}</td>` +
                `<td class="log-td">${escapeHtml(l.act)}</td>` +
                `<td class="log-td">` +
                    `<input type="text" class="log-cell-meas${isWarn ? ' warn' : ''}" value="${escapeHtml(measDisplay)}" placeholder="0.000" lang="en" inputmode="decimal" autocomplete="off" autocorrect="off" spellcheck="false">` +
                    `<span class="log-cell-meas-print">${escapeHtml(measPrint)}</span>` +
                `</td>` +
                `<td class="log-td log-cell-pv">${pvDisplay}</td>` +
                `<td class="log-td log-cell-target">${targetDisplay}</td>` +
                `<td class="log-td log-cell-err" style="color:${errColor}">${errDisplay}</td>` +
                `<td class="log-td log-cell-status ${statusClass}">${status}</td>` +
                `<td class="log-td log-no-print"><button class="log-btn-del-box">x</button></td>`;

            const input = row.querySelector('.log-cell-meas');
            input.addEventListener('input', () => logOnRowMeasInput(idx, input));
            input.addEventListener('blur', () => logOnRowMeasBlur(idx, input));
            input.addEventListener('keydown', e => logOnRowMeasKey(e, idx));
            row.querySelector('.log-btn-del-box').addEventListener('click', () => logDeleteRow(idx));
        }

        function logDeleteRow(idx) {
            vibrate(20);
            logData.splice(idx, 1);
            logSaveLogs();
            logRebuildTable();
            logDrawChart();
        }

        function logComputeSummaryMetrics() {
            const vMode = log$('log-vMode').value;
            const errRows = [];
            const evalRows = [];
            logData.forEach(d => {
                const measNum = (d.meas !== '' && d.meas !== undefined) ? calcToNum(d.meas) : NaN;
                if (isNaN(measNum)) return;
                const errNum = (d.err !== '' && d.err !== undefined) ? calcToNum(d.err) : NaN;
                const hasErr = !isNaN(errNum);
                const sensorOutFail = vMode !== 'ma' && logIsOutOfLimit(measNum);
                if (hasErr) errRows.push(d);
                if (hasErr || sensorOutFail) evalRows.push(d);
            });

            const afRows = evalRows.filter(d => (d.state || 'AF') === 'AF');
            const alRows = evalRows.filter(d => d.state === 'AL');
            const tolPct = logTolToPct();
            const maxAbsErr = errRows.reduce((m, d) => Math.max(m, Math.abs(calcToNum(d.err) || 0)), 0);

            let maxHyst = 0, hasHyst = false;
            const ups = errRows.filter(d => d.dir === '▲');
            const downs = errRows.filter(d => d.dir === '▼');
            ups.forEach(u => {
                downs.forEach(dw => {
                    const uAct = calcToNum(u.act), dwAct = calcToNum(dw.act);
                    if ((u.state || 'AF') === (dw.state || 'AF') && !isNaN(uAct) && !isNaN(dwAct) && Math.abs(uAct - dwAct) < 1e-3) {
                        hasHyst = true;
                        maxHyst = Math.max(maxHyst, Math.abs(calcToNum(u.err) - calcToNum(dw.err)));
                    }
                });
            });

            const evalSet = rows => {
                if (rows.length === 0 || tolPct === null) return null;
                const pass = rows.filter(r => {
                    const eNum = (r.err !== '' && r.err !== undefined) ? calcToNum(r.err) : NaN;
                    return logIsPass(eNum, r.meas, tolPct);
                }).length;
                return { pass, total: rows.length, allPass: pass === rows.length };
            };

            return {
                total: evalRows.length, errCount: errRows.length, rowCount: logData.length,
                tolPct, maxAbsErr, maxHyst, hasHyst,
                afEval: evalSet(afRows), alEval: evalSet(alRows), allEval: evalSet(evalRows)
            };
        }

        function logUpdateLiveMetrics() {
            const box = log$('log-liveMetrics');
            if (!box) return;
            if (logData.length === 0) {
                box.style.display = 'none';
                return;
            }
            const m = logComputeSummaryMetrics();
            box.style.display = 'flex';
            const afTxt = m.afEval ? `${m.afEval.pass}/${m.afEval.total}` : '—';
            const alTxt = m.alEval ? `${m.alEval.pass}/${m.alEval.total}` : '—';
            box.innerHTML =
                `<div><div style="font-size:8.5px;color:var(--text3);">MAX ERR</div><div style="font-weight:bold;">${m.errCount > 0 ? m.maxAbsErr.toFixed(3) + '%' : '—'}</div></div>` +
                `<div><div style="font-size:8.5px;color:var(--text3);">HYSTERESIS</div><div style="font-weight:bold;color:var(--blue);">${m.hasHyst ? m.maxHyst.toFixed(3) + '%' : 'N/A'}</div></div>` +
                `<div><div style="font-size:8.5px;color:var(--text3);">AS FOUND</div><div style="font-weight:bold;color:${!m.afEval ? 'var(--text3)' : m.afEval.allPass ? 'var(--green)' : 'var(--red)'};">${afTxt}</div></div>` +
                `<div><div style="font-size:8.5px;color:var(--text3);">AS LEFT</div><div style="font-weight:bold;color:${!m.alEval ? 'var(--text3)' : m.alEval.allPass ? 'var(--green)' : 'var(--red)'};">${alTxt}</div></div>`;
        }
/* ====================================================================
           18. LOG - IMPORT, INPUT DATA & AUTO STEP
           ==================================================================== */
        function logSyncConfigFromConverter(silent) {
            const cLrv = calcToNum(calc$('lrv').value);
            const cUrv = calcToNum(calc$('urv').value);
            if (isNaN(cLrv) || isNaN(cUrv) || cUrv <= cLrv) {
                if (!silent) showToast('Set valid LRV & URV in Converter first');
                return false;
            }
            const sm = calc$('sm').value;
            const fm = calc$('fm').value;
            if (isFlowMode(fm)) {
                if (!silent) showToast('Flow √ΔP is process calc — use LINEAR in Converter to sync');
                return false;
            }
            if (sm === 'ma-rev') {
                if (!silent) showToast('Verification Log only supports Direct 4-20 mA');
                return false;
            }
            let targetMode = 'ma';
            if (sm === 'pt' || sm === 'tk' || sm === 'ts') targetMode = sm;
            log$('log-vMode').value = targetMode;
            log$('log-lrv').value = calc$('lrv').value;
            log$('log-urv').value = calc$('urv').value;
            if (targetMode === 'ma' && calc$('unit')) log$('log-unit').value = calc$('unit').value;
            if (log$('log-coldJunction') && calc$('cjcTemp')) log$('log-coldJunction').value = calc$('cjcTemp').value;
            if (log$('log-leadOhm') && calc$('leadOhm')) log$('log-leadOhm').value = calc$('leadOhm').value;
            logChgMode(true);
            if (!silent) showToast('Synced config from Converter');
            return true;
        }

        function logOrderRefPoints(pts, dir) {
            if (pts.length <= 1) return pts.slice();
            let isAsc = true, isDesc = true;
            for (let i = 1; i < pts.length; i++) {
                if (pts[i].value < pts[i - 1].value) isAsc = false;
                if (pts[i].value > pts[i - 1].value) isDesc = false;
            }
            if (dir === 'down') return (isDesc && !isAsc) ? pts.slice() : pts.slice().reverse();
            return (isDesc && !isAsc) ? pts.slice().reverse() : pts.slice();
        }

        function logImportRefTable() {
            vibrate(25);
            const sm = calc$('sm').value;
            const fm = calc$('fm').value;
            if (isFlowMode(fm)) {
                showToast('Flow √ΔP is process calc — switch Converter to LINEAR to import');
                return;
            }
            if (sm === 'ma-rev') {
                showToast('Verification Log only supports Direct 4-20 mA');
                return;
            }
            const res = calcGetRefTablePoints();
            if (!res.ok) {
                showToast(res.reason);
                return;
            }
            logSyncConfigFromConverter(true);
            if (!logValidateRange()) {
                showToast('Set valid LRV & URV in Converter or Verification Log first');
                return;
            }

            const ordered = logOrderRefPoints(res.points, logCurrentDir);
            const stateCode = logCurrentState === 'found' ? 'AF' : 'AL';
            const dirChar = logCurrentDir === 'up' ? '▲' : '▼';
            const startIdx = logData.length;

            ordered.forEach(pt => {
                const ideal = logGetTarget(pt.value);
                logData.push({
                    state: stateCode,
                    dir: dirChar,
                    act: pt.value,
                    meas: '',
                    pv: '',
                    target: !isNaN(ideal) ? ideal.toFixed(4) : '',
                    err: ''
                });
            });

            logSaveLogs();
            logRebuildTable();
            logDrawChart();

            const inputs = document.querySelectorAll('#log-logBody .log-cell-meas');
            if (inputs[startIdx]) {
                inputs[startIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
                setTimeout(() => inputs[startIdx].focus(), 180);
            }

            showToast(`Imported ${ordered.length} ${res.modeLabel} rows (${stateCode} ${dirChar}) to Log`);
        }

        function logAddLog() {
            vibrate(25);
            if (!logValidateRange()) {
                showToast('LRV & URV invalid (URV > LRV)');
                return;
            }
            const act = calcToNum(log$('log-actIn').value),
                  meas = calcToNum(log$('log-maMeasured').value);
            if (isNaN(act) || isNaN(meas)) {
                showToast('Fill Input Reference & Measured Output');
                return;
            }
            const s = logGetSpan();
            if (isNaN(s) || s <= 0) {
                showToast('Span must be > 0');
                return;
            }
            const ideal = logGetTarget(act),
                  pv = logGetPV(meas);
            if (isNaN(ideal) || isNaN(pv)) {
                showToast('Input or Measured value outside valid sensor range');
                return;
            }
            const err = ((pv - act) / s) * 100;
            logData.push({
                state: logCurrentState === 'found' ? 'AF' : 'AL',
                dir: logCurrentDir === 'up' ? '▲' : '▼',
                act,
                meas: meas.toFixed(4),
                pv: pv.toFixed(3),
                target: ideal.toFixed(4),
                err: err.toFixed(3)
            });
            logAppendRow(logData[logData.length - 1], logData.length - 1);
            logUpdateTableWarn();
            logUpdateLiveMetrics();
            log$('log-actIn').value = '';
            log$('log-maMeasured').value = '';
            log$('log-convOut').innerText = '';
            if (log$('log-measWarn')) log$('log-measWarn').style.display = 'none';
            logUpd();
            logSaveLogs();
            logDrawChart();
            if (logAutoStepActive) logAdvanceAutoStep();
        }

        function logResetAutoBtn() {
            const btn = log$('log-btnAuto');
            btn.innerText = 'AUTO STEP (0%–100%)';
            btn.classList.remove('running');
        }

        function logAutoStep() {
            vibrate(20);
            if (logAutoStepActive) {
                logAutoStepActive = false;
                logAutoStepIdx = -1;
                log$('log-actIn').value = '';
                log$('log-maMeasured').value = '';
                log$('log-convOut').innerText = '';
                logResetAutoBtn();
                logUpd();
                showToast('Auto Step cancelled');
                return;
            }
            if (!logValidateRange()) {
                showToast('URV must be greater than LRV');
                return;
            }
            const lrv = calcToNum(log$('log-lrv').value),
                  s = logGetSpan();
            if (isNaN(lrv) || isNaN(s) || s <= 0) {
                showToast('Span must be > 0');
                return;
            }
            logActiveSteps = (logCurrentDir === 'down') ? LOG_STEPS_DOWN : LOG_STEPS_UP;
            logAutoStepIdx = 0;
            logAutoStepActive = true;
            logSetAutoRef(lrv, s, 0);
        }

        function logSetAutoRef(lrv, s, i) {
            const ref = Number((lrv + (s * logActiveSteps[i] / 100)).toFixed(4));
            log$('log-actIn').value = ref;
            log$('log-maMeasured').value = '';
            log$('log-convOut').innerText = '';
            logUpd();
            const btn = log$('log-btnAuto');
            btn.innerText = `AUTO STEP ${logActiveSteps[i]}% (${i + 1}/5) — TAP TO STOP`;
            btn.classList.add('running');
            log$('log-maMeasured').focus();
        }

        function logAdvanceAutoStep() {
            const lrv = calcToNum(log$('log-lrv').value),
                  s = logGetSpan();
            logAutoStepIdx++;
            if (logAutoStepIdx >= logActiveSteps.length) {
                logAutoStepActive = false;
                logAutoStepIdx = -1;
                logResetAutoBtn();
                showToast('Auto Step complete (5/5)');
                return;
            }
            logSetAutoRef(lrv, s, logAutoStepIdx);
        }


        /* ====================================================================
           19. LOG - GRAFIK ERROR
           ==================================================================== */
        function logDrawChart() {
            if (logChartRaf) cancelAnimationFrame(logChartRaf);
            logChartRaf = requestAnimationFrame(logDrawChartNow);
        }

        function logDrawChartNow() {
            logChartRaf = null;
            const cvs = log$('log-errorChart');
            if (!cvs) return;
            const ctx = cvs.getContext('2d');
            const container = cvs.parentElement;
            const isPrint = logIsPrinting;
            const dpr = isPrint ? 2 : Math.min(window.devicePixelRatio || 1, 3);
            const w = isPrint ? 560 : Math.max(280, (container.offsetWidth || 360) - 24);
            const h = isPrint ? 215 : Math.max(165, Math.round(w * 0.44));

            cvs.width = Math.round(w * dpr);
            cvs.height = Math.round(h * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            const mrg = { top: 18, right: 16, bottom: 28, left: 46 },
                  pw = w - mrg.left - mrg.right,
                  ph = h - mrg.top - mrg.bottom;

            const cs = getComputedStyle(document.documentElement);
            const colBg = isPrint ? '#ffffff' : (cs.getPropertyValue('--card').trim() || '#15171c');
            const colBorder = isPrint ? '#000000' : (cs.getPropertyValue('--border2').trim() || '#2e333d');
            const colGrid = isPrint ? '#dddddd' : (cs.getPropertyValue('--border2').trim() || '#2e333d');
            const colText = isPrint ? '#333333' : (cs.getPropertyValue('--text3').trim() || '#969da8');

            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = colBg;
            ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = colBorder;
            ctx.lineWidth = isPrint ? 1.5 : 1;
            ctx.strokeRect(0.5, 0.5, w - 1, h - 1);

            const validData = logData.filter(d =>
                d.meas !== '' && d.meas !== undefined &&
                d.err !== '' && d.err !== undefined &&
                !isNaN(calcToNum(d.err)) &&
                !isNaN(calcToNum(d.act))
            );

            const midY = mrg.top + ph / 2;
            const tolPct = logTolToPct();
            const maxDataErr = validData.reduce((m, d) => Math.max(m, Math.abs(calcToNum(d.err) || 0)), 0);
            const maxNeeded = Math.max(maxDataErr * 1.18, (tolPct || 0) * 1.25, 2.0);
            const yHalfMax = maxNeeded <= 2.5 ? 2.5 : maxNeeded <= 5 ? 5 : maxNeeded <= 10 ? 10 : Math.ceil(maxNeeded / 5) * 5;
            const yToPx = errPct => midY - (errPct / yHalfMax) * (ph / 2);

            ctx.font = '600 9px Inter, sans-serif';
            ctx.textAlign = 'right';
            [-yHalfMax, -yHalfMax / 2, 0, yHalfMax / 2, yHalfMax].forEach(v => {
                const y = yToPx(v);
                ctx.strokeStyle = v === 0 ? colText : colGrid;
                ctx.lineWidth = v === 0 ? 0.9 : 0.5;
                ctx.beginPath();
                ctx.moveTo(mrg.left, y);
                ctx.lineTo(w - mrg.right, y);
                ctx.stroke();

                ctx.fillStyle = colText;
                ctx.fillText((v > 0 ? '+' : '') + Number(v.toFixed(2)) + '%', mrg.left - 5, y + 3);
            });

            if (tolPct !== null && tolPct > 0) {
                const x1 = mrg.left, x2 = mrg.left + pw;
                const yTop = yToPx(tolPct), yBot = yToPx(-tolPct);
                ctx.strokeStyle = '#ff9500';
                ctx.lineWidth = 1.25;
                ctx.setLineDash([4, 4]);
                ctx.beginPath(); ctx.moveTo(x1, yTop); ctx.lineTo(x2, yTop); ctx.stroke();
                ctx.beginPath(); ctx.moveTo(x1, yBot); ctx.lineTo(x2, yBot); ctx.stroke();
                ctx.setLineDash([]);
            }

            ctx.strokeStyle = isPrint ? '#000000' : colText;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(mrg.left, h - mrg.bottom);
            ctx.lineTo(w - mrg.right, h - mrg.bottom);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(mrg.left, mrg.top);
            ctx.lineTo(mrg.left, h - mrg.bottom);
            ctx.stroke();

            if (validData.length === 0) {
                ctx.fillStyle = colText;
                ctx.font = '600 11px Inter, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(
                    logData.length > 0 ? 'Fill valid MEAS values in table to plot' : 'No data points recorded',
                    mrg.left + pw / 2,
                    midY - 10
                );
                return;
            }

            const lrv = calcToNum(log$('log-lrv').value), urv = calcToNum(log$('log-urv').value);
            const hasRange = !isNaN(lrv) && !isNaN(urv) && urv > lrv;
            const actVals = validData.map(d => calcToNum(d.act));
            const minData = Math.min(...actVals);
            const maxData = Math.max(...actVals);
            const xMin = hasRange ? Math.min(lrv, minData) : minData;
            const xMax = hasRange ? Math.max(urv, maxData) : maxData;
            const xSpan = xMax - xMin;
            const xToPx = actVal => xSpan > 0 ? mrg.left + ((actVal - xMin) / xSpan) * pw : mrg.left + pw / 2;

            ctx.fillStyle = colText;
            ctx.font = '600 8.5px JetBrains Mono, monospace';
            ctx.textAlign = 'center';
            const xTicks = xSpan > 0 ? [0, 0.25, 0.5, 0.75, 1] : [0.5];
            xTicks.forEach(frac => {
                const ref = xMin + xSpan * frac;
                ctx.fillText(ref.toFixed(1), mrg.left + pw * frac, h - 7);
            });

            const showLabels = validData.length <= 10;
            const hasAsLeft = validData.some(d => d.state === 'AL');
            const drawSeries = (dirChar, color, labelOffset) => {
                const pts = validData.filter(d => d.dir === dirChar).slice().sort((a, b) => calcToNum(a.act) - calcToNum(b.act));
                if (pts.length === 0) return;
                ['AF', 'AL'].forEach(state => {
                    const line = pts.filter(d => (d.state === 'AL' ? 'AL' : 'AF') === state);
                    if (line.length < 2) return;
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 1.6;
                    ctx.setLineDash(state === 'AF' && hasAsLeft ? [5, 3] : []);
                    ctx.beginPath();
                    line.forEach((d, i) => {
                        const x = xToPx(calcToNum(d.act));
                        const y = Math.max(mrg.top, Math.min(h - mrg.bottom, yToPx(calcToNum(d.err))));
                        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                    });
                    ctx.stroke();
                    ctx.setLineDash([]);
                });
                pts.forEach(d => {
                    const x = xToPx(calcToNum(d.act));
                    const errVal = calcToNum(d.err);
                    const y = Math.max(mrg.top, Math.min(h - mrg.bottom, yToPx(errVal)));
                    ctx.beginPath();
                    ctx.arc(x, y, 4.2, 0, Math.PI * 2);
                    ctx.fillStyle = color;
                    ctx.fill();
                    ctx.strokeStyle = isPrint ? '#000000' : '#ffffff';
                    ctx.lineWidth = 1.1;
                    ctx.stroke();

                    if (showLabels) {
                        ctx.fillStyle = isPrint ? '#000000' : color;
                        ctx.font = '700 8px JetBrains Mono, monospace';
                        ctx.textAlign = 'center';
                        const ly = Math.max(mrg.top + 8, Math.min(h - mrg.bottom - 5, y + labelOffset));
                        ctx.fillText((errVal >= 0 ? '+' : '') + errVal.toFixed(2) + '%', x, ly);
                    }
                });
            };
            drawSeries('▲', '#00d4ff', -8);
            drawSeries('▼', '#ff3b30', 13);
        }


        /* ====================================================================
           20. LOG - CETAK / PDF (pakai window.exportCalibrationPdf bila ada)
           ==================================================================== */
        function logSavePdf() {
            vibrate(30);
            const tech = log$('log-tech').value || '-';
            const tag = log$('log-tag').value || '-';
            const sn = log$('log-sn').value || '-';
            const area = log$('log-area').value || '-';
            const range = (log$('log-lrv').value || '0') + ' to ' + (log$('log-urv').value || '0') + ' ' + (log$('log-unit').value || '');
            const d = log$('log-date').value;
            let formattedDate = '-';
            if (d) {
                const parts = d.split('-');
                formattedDate = parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : d;
            }

            log$('log-p-tech').innerText = tech;
            log$('log-p-tag').innerText = tag;
            log$('log-p-sn').innerText = sn;
            log$('log-p-area').innerText = area;
            log$('log-p-range').innerText = range;
            log$('log-p-date').innerText = formattedDate;

            const tolVal = logGetTolValue(),
                  tolUnit = logGetTolUnit();
            const sum = logComputeSummaryMetrics();
            const toleranceText = tolVal !== null
                ? `± ${tolVal} ${tolUnit}` + (sum.tolPct !== null ? ` (±${sum.tolPct.toFixed(2)}% Span)` : '')
                : 'VERIFICATION ONLY';

            if (tolVal !== null) {
                log$('log-p-tolerance').innerText = toleranceText;
                log$('log-p-tolerance').style.color = '#000';
            } else {
                log$('log-p-tolerance').innerText = 'VERIFICATION ONLY';
                log$('log-p-tolerance').style.color = '#666';
            }

            const outOfRange = log$('log-vMode').value === 'ma' ? 0
                : logData.filter(l => !isNaN(calcToNum(l.meas)) && logIsOutOfLimit(calcToNum(l.meas))).length;
            const errStat = sum.errCount > 0 ? `Max Err: ${sum.maxAbsErr.toFixed(3)}%` : 'Max Err: N/A';
            const extraStats = errStat + (sum.hasHyst ? ` | Hysteresis: ${sum.maxHyst.toFixed(3)}%` : '') +
                (outOfRange ? ` | Out of sensor range: ${outOfRange}` : '');
            let summaryResultText = 'NO DATA';
            let summaryOk = null;
            let summaryDetailText = 'No verification points recorded.';

            if (sum.total === 0) {
                log$('log-p-summary-result').innerHTML = '<span style="color:#333;">NO DATA</span>';
                log$('log-p-summary-detail').innerText = summaryDetailText;
            } else if (sum.tolPct === null) {
                summaryResultText = 'VERIFICATION ONLY';
                summaryDetailText = `${sum.total} points recorded | ${extraStats}`;
                log$('log-p-summary-result').innerHTML = '<span style="color:#333;">VERIFICATION ONLY</span>';
                log$('log-p-summary-detail').innerHTML = `<span style="color:#333;">${escapeHtml(summaryDetailText)}</span>`;
            } else {
                const finalEval = sum.alEval || sum.afEval || sum.allEval;
                const ok = finalEval.allPass,
                      pct = ok ? 100 : Math.min(99, Math.round((finalEval.pass / finalEval.total) * 100));
                const afText = sum.afEval ? `AF: ${sum.afEval.pass}/${sum.afEval.total}` : '';
                const alText = sum.alEval ? `AL: ${sum.alEval.pass}/${sum.alEval.total}` : '';
                const splitInfo = [afText, alText].filter(Boolean).join(' · ');
                summaryOk = ok;
                summaryResultText = ok ? 'PASSED' : 'FAILED';
                summaryDetailText = `${splitInfo} (${pct}% within ±${tolVal} ${tolUnit}) | ${extraStats}`;
                log$('log-p-summary-result').innerHTML = ok ? '<span style="color:#006600;">PASSED</span>' : '<span style="color:#cc0000;">FAILED</span>';
                log$('log-p-summary-detail').innerHTML = `<span style="color:${ok ? '#006600' : '#cc0000'};">${escapeHtml(summaryDetailText)}</span>`;
            }
            logSaveSettings();

            logIsPrinting = true;
            logDrawChartNow();
            let chartDataUrl = '';
            try {
                const cvs = log$('log-errorChart');
                if (cvs) chartDataUrl = cvs.toDataURL('image/png', 1.0);
            } catch (e) {}
            logIsPrinting = false;
            logDrawChartNow();

            if (typeof window.exportCalibrationPdf === 'function') {
                try {
                    const modeSel = log$('log-vMode');
                    const modeLabel = modeSel && modeSel.selectedIndex >= 0 ? modeSel.options[modeSel.selectedIndex].text : modeSel?.value || '';
                    const tolPct = sum.tolPct;
                    const vMode = log$('log-vMode').value;
                    const rows = logData.map(l => {
                        const measNum = (l.meas !== '' && l.meas !== undefined) ? calcToNum(l.meas) : NaN;
                        const hasMeas = !isNaN(measNum);
                        const errNum = (l.err !== '' && l.err !== undefined) ? calcToNum(l.err) : NaN;
                        const hasErr = !isNaN(errNum);
                        const pvNum = (l.pv !== '' && l.pv !== undefined) ? calcToNum(l.pv) : NaN;
                        const targetNum = (l.target !== '' && l.target !== undefined) ? calcToNum(l.target) : NaN;
                        const sensorOutFail = hasMeas && vMode !== 'ma' && logIsOutOfLimit(measNum);
                        const status = (hasMeas && tolPct !== null && (hasErr || sensorOutFail))
                            ? (logIsPass(errNum, measNum, tolPct) ? 'PASS' : 'FAIL')
                            : '-';
                        return {
                            state: (l.state === 'AL') ? 'AL' : 'AF',
                            dir: l.dir,
                            act: String(l.act),
                            meas: hasMeas ? measNum.toFixed(3) : '-',
                            pv: (hasMeas && !isNaN(pvNum)) ? pvNum.toFixed(3) : (sensorOutFail ? 'OUT' : '-'),
                            target: !isNaN(targetNum) ? targetNum.toFixed(3) : '-',
                            err: (hasMeas && hasErr) ? errNum.toFixed(3) : '-',
                            status
                        };
                    });
                    const headers = [
                        'STATE', 'DIR',
                        log$('log-th-in').innerText || 'INPUT',
                        log$('log-th-meas').innerText || 'MEAS',
                        log$('log-th-pv').innerText || 'PV',
                        log$('log-th-tar').innerText || 'TARGET',
                        'ERR', 'STATUS'
                    ];
                    window.exportCalibrationPdf({
                        tech, tag, sn, area, date: formattedDate, modeLabel, range,
                        toleranceText, summaryResult: summaryResultText, summaryOk,
                        summaryDetail: summaryDetailText, headers, rows, chartDataUrl
                    });
                    showToast('PDF downloaded');
                    return;
                } catch (e) {}
            }

            logIsPrinting = true;
            logDrawChartNow();
            setTimeout(() => { window.print(); }, 100);
            setTimeout(() => { logIsPrinting = false; logDrawChart(); }, 1000);
        }

        /* ====================================================================
           20b. LOG - DROPDOWN SATUAN UNIT
           ==================================================================== */
        const LOG_UNIT_GROUPS = [
            { label: 'Temperature', items: ['°C', '°F', 'K'] },
            { label: 'Pressure', items: ['bar', 'mbar', 'kPa', 'MPa', 'psi', 'kg/cm²', 'mmH₂O', 'inH₂O', 'mmHg'] },
            { label: 'Flow', items: ['m³/h', 'Nm³/h', 'Sm³/h', 'SCFM', 'L/min', 'L/h', 'kg/h', 't/h', 'lb/h', 'GPM'] },
            { label: 'Level & Process', items: ['%', 'mm', 'cm', 'm', 'pH', 'ppm', 'μS/cm', 'Hz', 'RPM'] }
        ];

        function logSyncUnitDropdownActive() {
            const cur = (log$('log-unit')?.value || '').trim();
            let matched = false;
            document.querySelectorAll('#logUnitDropdown .unit-dd-chip').forEach(btn => {
                const isMatch = cur !== '' && btn.dataset.unit === cur;
                btn.classList.toggle('active', isMatch);
                btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
                if (isMatch) matched = true;
            });
            const customInp = log$('logUnitCustomInp');
            if (customInp) customInp.value = (!matched && cur !== '') ? cur : '';
        }

        function logOpenUnitDropdown() {
            const wrap = log$('logUnitPickerWrap');
            const dd = log$('logUnitDropdown');
            const inp = log$('log-unit');
            if (!wrap || !dd || !inp || inp.disabled) return;
            logSyncUnitDropdownActive();
            wrap.classList.add('open');
            dd.classList.add('show');
            wrap.closest('.ui-card')?.classList.add('unit-card-open');
            inp.setAttribute('aria-expanded', 'true');
        }

        function logCloseUnitDropdown() {
            const wrap = log$('logUnitPickerWrap');
            const dd = log$('logUnitDropdown');
            const inp = log$('log-unit');
            if (!wrap || !dd) return;
            wrap.classList.remove('open');
            dd.classList.remove('show');
            wrap.closest('.ui-card')?.classList.remove('unit-card-open');
            if (inp) inp.setAttribute('aria-expanded', 'false');
        }

        function logToggleUnitDropdown() {
            const dd = log$('logUnitDropdown');
            const inp = log$('log-unit');
            if (!dd || !inp || inp.disabled) return;
            vibrate(10);
            if (dd.classList.contains('show')) logCloseUnitDropdown();
            else logOpenUnitDropdown();
        }

        function logSelectUnitOption(val) {
            const inp = log$('log-unit');
            if (!inp || inp.disabled) return;
            inp.value = val;
            logSyncUnitDropdownActive();
            logUpd();
            logUpdateTolUnit();
            logSaveSettings();
            logCloseUnitDropdown();
        }

        function logInitUnitDropdown() {
            const dd = log$('logUnitDropdown');
            const inp = log$('log-unit');
            const wrap = log$('logUnitPickerWrap');
            if (!dd || !inp || !wrap) return;

            const groupsHtml = LOG_UNIT_GROUPS.map(g =>
                `<div class="unit-dd-group">` +
                    `<div class="unit-dd-cat">${escapeHtml(g.label)}</div>` +
                    `<div class="unit-dd-grid">` +
                        g.items.map(u => `<button type="button" class="unit-dd-chip" role="option" data-unit="${escapeHtml(u)}">${escapeHtml(u)}</button>`).join('') +
                    `</div>` +
                `</div>`
            ).join('');

            dd.innerHTML =
                `<div class="unit-dd-scroll">${groupsHtml}</div>` +
                `<div class="unit-dd-custom">` +
                    `<input type="text" class="unit-dd-custom-inp" id="logUnitCustomInp" placeholder="Custom unit..." maxlength="8" autocomplete="off">` +
                    `<button type="button" class="unit-dd-custom-btn" id="logUnitCustomApply">OK</button>` +
                    `<button type="button" class="unit-dd-clear-btn" id="logUnitCustomClear" title="Kosongkan unit" aria-label="Kosongkan unit">✕</button>` +
                `</div>`;

            inp.addEventListener('click', logToggleUnitDropdown);
            inp.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    logToggleUnitDropdown();
                }
            });

            dd.addEventListener('click', e => {
                e.stopPropagation();
                const chip = e.target.closest('.unit-dd-chip');
                if (chip) {
                    vibrate(12);
                    logSelectUnitOption(chip.dataset.unit || '');
                }
            });

            const customInp = log$('logUnitCustomInp');
            const applyBtn = log$('logUnitCustomApply');
            const clearBtn = log$('logUnitCustomClear');
            if (applyBtn && customInp) {
                applyBtn.addEventListener('click', () => {
                    vibrate(12);
                    logSelectUnitOption(customInp.value.trim());
                });
                customInp.addEventListener('keydown', e => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        vibrate(12);
                        logSelectUnitOption(customInp.value.trim());
                    }
                });
            }
            if (clearBtn) {
                clearBtn.addEventListener('click', () => {
                    vibrate(12);
                    logSelectUnitOption('');
                });
            }

            document.addEventListener('click', e => {
                if (wrap.classList.contains('open') && !wrap.contains(e.target)) {
                    logCloseUnitDropdown();
                }
            });
            document.addEventListener('keydown', e => {
                if (e.key === 'Escape') logCloseUnitDropdown();
            });

            logSyncUnitDropdownActive();
        }

        logInitUnitDropdown();

        return {
            logAddLog, logAutoStep, logChgMode, logClearLogs,
            logConvLive, logDeleteRow, logDrawChart, logGetClampMsg,
            logImportRefTable, logLoadLogs, logLoadSettings, logOnRowMeasBlur,
            logOnRowMeasInput, logOnRowMeasKey, logRebuildTable, logRecalcAllRows,
            logResetAll, logSaveLogs, logSavePdf, logSaveSettings,
            logSetDir, logSetState, logSetTolMode, logSyncConfigFromConverter,
            logUpd, logUpdateLiveMetrics, logUpdateTableWarn, logUpdateTolUnit,
            logValidateRange
        };
    }

    /* ====================================================================
       EKSPOR
       ==================================================================== */
    const VerificationLog = Object.freeze({
        API_VERSION,
        create: createVerificationLog
    });

    if (typeof module === 'object' && module.exports) module.exports = VerificationLog; // Node (pengujian)
    else root.VerificationLog = VerificationLog;                                        // browser
})(typeof window !== 'undefined' ? window : globalThis);