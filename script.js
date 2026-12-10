/* ====================================================================
   script.js - Signal Converter, Global DP Flow & Verification Log

   PETA ISI
     1 Konstanta          8B Skala & flow       17 Log: tabel & ringkasan
     2 State              9  Damping            18 Log: import & auto step
     3 Utilitas           10 Tampilan hasil     19 Log: grafik
     4 Tema & modal       11 Mode & input       20 Log: cetak / PDF
     5 Konverter tekanan  12 Kalibrasi sensor   20b Popup alur flow
     6 Matematika sensor  13 Tabel referensi    21 UI tambahan & Global DP
     7 Simpan & muat      14 Reset              22 PWA
     8A Termo & ISO 5167  15 Log: pengaturan    23 API publik
                          16 Log: range & PV    24 Init

   ATURAN SAAT UPGRADE
   - Semua kode ada di dalam satu fungsi pembungkus (tidak bocor ke global).
   - Ubah fungsi di tempat aslinya. JANGAN menimpa ulang di akhir file.
   - Damping (termasuk tombol ON/OFF) hanya diubah di bagian 9.
   - File lain yang perlu ikut RESET ALL DATA: dengarkan event 'app:reset'.
     JANGAN membungkus atau menimpa calcClr.
   - Fungsi baru yang dipanggil dari HTML: daftarkan di PUBLIC_API (bagian 23).
   - Fitur di file JS terpisah: bungkus juga, lalu pakai window.InstrumentApp.
   - Kunci localStorage lama dipertahankan agar data pengguna tidak hilang.
   - Naikkan APP_VERSION (dan versi cache di sw.js) setiap rilis.
   ==================================================================== */
(function () {
    'use strict';

    if (window.InstrumentApp) return; // cegah script termuat dua kali

    /* ====================================================================
       1. KONSTANTA
       ==================================================================== */
    const APP_VERSION = '2.1.0';
    const DEFAULT_THEME = 'industrial';
    const THEME_COLORS = {
        industrial: '#0c0d10',
        oled: '#000000',
        light: '#eef1f6',
        blue: '#070b14',
        carbon: '#000000',
        premium: '#06060a'
    };

    const pressureToBar = {
        bar: 1,
        mbar: 0.001,
        kPa: 0.01,
        Pa: 0.00001,
        MPa: 10,
        psi: 0.0689475729,
        mmHg: 0.00133322387,
        mmH2O: 0.0000980665,
        inH2O: 0.0024908891,
        kgcm2: 0.980665,
        atm: 1.01325
    };

    const CALC_MA_MIN = 4, CALC_MA_MAX = 20, CALC_MA_SPAN = 16;
    let flowPopupOpen = false; // status popup alur konversi flow
    const CALC_TABLE_POINTS = [0, 25, 50, 75, 100];
    const CALC_SIEMENS_MAX = 27648, CALC_AB_MAX = 32767, CALC_MITSUBISHI_MAX = 4000, CALC_AB_RAW_LOW = 3277, CALC_AB_RAW_HIGH = 16384;
    // Siemens S7 4-20 mA: modul tetap membaca di luar 0..27648 (under-range / over-range)
    const CALC_SIEMENS_UNDER = -4864, CALC_SIEMENS_OVER = 32511;
    const CALC_NAMUR = { faultLow: 3.6, low: 3.8, high: 20.5, faultHigh: 21.0 };
    // Undo mA: jendela satu rangkaian perubahan (ms) & toleransi "nilai sama" (mA)
    const CALC_UNDO_WINDOW_MS = 700, CALC_UNDO_EPS = 0.0005;

    // Konstanta sensor temperatur (IEC 60751 & NIST ITS-90)
    const CALC_PT100_A = 3.9083e-3, CALC_PT100_B = -5.775e-7, CALC_PT100_C = -4.183e-12, CALC_PT100_R0 = 100;
    const CALC_TC_S_LOW = [0, 5.40313308631e-3, 1.25934289740e-5, -2.32477968689e-8, 3.22028823036e-11, -3.31465196389e-14, 2.55744251786e-17, -1.25068871393e-20, 2.71443176145e-24];
    // NIST ITS-90 Type S: semua rentang memakai pangkat T (bukan T - 1064.18)
    const CALC_TC_S_MID = [1.32900444085, 3.34509311344e-3, 6.54805192818e-6, -1.64856259209e-9, 1.29989605174e-14];     // 1064.18 .. 1664.5
    const CALC_TC_S_HIGH = [1.46628232636e2, -2.58430516752e-1, 1.63693574641e-4, -3.30439046987e-8, -9.43223690612e-15]; // 1664.5 .. 1768
    const CALC_TC_K_LOW = [0.0, 3.94501280250e-2, 2.36223735980e-5, -3.28589067840e-7, -4.99048287770e-9, -6.75090591730e-11, -5.74103274280e-13, -3.10888728940e-15, -1.04516093650e-17, -1.98892668780e-20, -1.63226974860e-23];
    const CALC_TC_K_HIGH = [-1.76004136860e-2, 3.89212049750e-2, 1.85587700320e-5, -9.94575928740e-8, 3.18409457190e-10, -5.60728448890e-13, 5.60750590590e-16, -3.20207200030e-19, 9.71511471520e-23, -1.21047212750e-26];
    const CALC_TC_K_HIGH_A = [1.18597600000e-1, -1.18343200000e-4, 1.26968600000e2];
    const CALC_TC_K_INV_LOW = [0.0, 2.5173462e1, -1.1662878, -1.0833638, -8.9773540e-1, -3.7342377e-1, -8.6632643e-2, -1.0450598e-2, -5.1920577e-4];
    const CALC_TC_K_INV_MID = [0.0, 2.508355e1, 7.860106e-2, -2.503131e-1, 8.315270e-2, -1.228034e-2, 9.804036e-4, -4.413030e-5, 1.057734e-6, -1.052755e-8];
    const CALC_TC_K_INV_HIGH = [-1.318058e2, 4.830222e1, -1.646031, 5.464731e-2, -9.650715e-4, 8.802193e-6, -3.110810e-8];

    const CALC_SENSOR_LIMITS = {
        pt: { minT: -200, maxT: 850, unit: 'Ω' },
        tk: { minT: -270, maxT: 1372, unit: 'mV' },
        ts: { minT: -50, maxT: 1768, unit: 'mV' }
    };

    const logClampMap = {
        ma: { min: 3.6, max: 21.0, unit: 'mA' },
        pt: { min: 18.52, max: 390.48, unit: 'Ω' },
        tk: { min: -6.458, max: 54.886, unit: 'mV' },
        ts: { min: -0.236, max: 18.693, unit: 'mV' }
    };

    const LOG_STEPS_UP = [0, 25, 50, 75, 100];
    const LOG_STEPS_DOWN = [100, 75, 50, 25, 0];

    const CALC_PCT_BUTTONS = {
        linear: [[0, '0%'], [25, '25%'], [50, '50%'], [75, '75%'], [100, '100%']],
        // Nilai = % FLOW. Pengkuadratan ke % DP dilakukan di calcFlowTargetToMA
        flow: [[0, 'F0%'], [25, 'F25%'], [50, 'F50%'], [75, 'F75%'], [100, 'F100%']],
        flowBi: [[-100, 'F-100%'], [-50, 'F-50%'], [0, 'F0%'], [50, 'F+50%'], [100, 'F+100%']]
    };

    // Konstanta Global DP Flow (ISO 5167-2/3/4/5, ASME MFC-3M, AGA-3, CODATA 2018)
    const GAS_CONST_R = 8.314462618; // J / (mol·K)
    const STD_PATM_BAR = 1.01325;    // bar abs (101.325 kPa)

    // IAPWS-95 Wagner-Pruss saturation curve untuk uap air (0.01 .. 373.946 °C)
    const STEAM_WAGNER = {
        tc: 647.096,
        pc: 220.64, // bar abs
        a: [-7.85951783, 1.84408259, -11.7866497, 22.6807411, -15.9618719, 1.80122502]
    };

    // Koefisien ekspansi termal linear rata-rata material (1/°C), ASME MFC-3M / ISO 5167
    const PIPE_MATERIALS = {
        ss316:     { label: '316 / 316L SS', alpha: 16.0e-6 },
        ss304:     { label: '304 / 304L SS', alpha: 17.3e-6 },
        cs:        { label: 'Carbon Steel',  alpha: 11.5e-6 },
        crmo:      { label: 'Cr-Mo Alloy',   alpha: 12.1e-6 },
        monel:     { label: 'Monel 400',     alpha: 13.9e-6 },
        hastelloy: { label: 'Hastelloy C276', alpha: 11.2e-6 },
        none:      { label: 'None (Fa = 1)', alpha: 0 }
    };

    // Elemen primer DP standar global (Yokogawa EJX910A & Rosemount 3051SMV)
    const DP_ELEMENTS = {
        orifice_flange:   { label: 'Orifice - Flange Taps (ISO 5167-2 / AGA-3)', type: 'orifice', tap: 'flange' },
        orifice_corner:   { label: 'Orifice - Corner Taps (ISO 5167-2)',         type: 'orifice', tap: 'corner' },
        orifice_dd2:      { label: 'Orifice - D & D/2 Taps (ISO 5167-2)',        type: 'orifice', tap: 'dd2' },
        nozzle_isa:       { label: 'ISA 1932 Nozzle (ISO 5167-3)',               type: 'nozzle',  tap: 'isa' },
        nozzle_lr:        { label: 'Long-Radius Nozzle (ISO 5167-3)',            type: 'nozzle',  tap: 'lr' },
        venturi_machined: { label: 'Venturi Machined (ISO 5167-4, Cd 0.995)',    type: 'venturi', cdFixed: 0.995 },
        venturi_cast:     { label: 'Venturi Rough-Cast (ISO 5167-4, Cd 0.984)',  type: 'venturi', cdFixed: 0.984 },
        venturi_welded:   { label: 'Venturi Rough-Welded (ISO 5167-4, Cd 0.985)',type: 'venturi', cdFixed: 0.985 },
        vcone:            { label: 'V-Cone / Cone Meter (ISO 5167-5)',           type: 'vcone',   cdFixed: 0.82 },
        pitot:            { label: 'Averaging Pitot / Annubar (K-Factor)',       type: 'pitot',   cdFixed: 0.65 }
    };

    // Pustaka sifat fisik fluida (Reid/Poling/NIST + Peng-Robinson critical constants)
    const FLUID_LIBRARY = {
        custom:     { label: 'Custom Fluid (Manual / Design)', phase: 'auto', mw: 28.9647, tc: 132.53, pc: 37.86, omega: 0.0335, kappa: 1.40, muCp: 0.0185, rhoRef: 840, tRef: 15, betaOil: 0.00085 },
        air:        { label: 'Air (Dry)',           phase: 'gas',    mw: 28.9647, tc: 132.53,  pc: 37.860,  omega: 0.0335, kappa: 1.400, muCp: 0.0185 },
        methane:    { label: 'Methane (CH4)',       phase: 'gas',    mw: 16.0425, tc: 190.564, pc: 45.992,  omega: 0.0114, kappa: 1.304, muCp: 0.0112 },
        natgas:     { label: 'Natural Gas (Typ.)',  phase: 'gas',    mw: 17.8000, tc: 201.000, pc: 46.200,  omega: 0.0250, kappa: 1.290, muCp: 0.0115 },
        n2:         { label: 'Nitrogen (N2)',       phase: 'gas',    mw: 28.0134, tc: 126.192, pc: 33.958,  omega: 0.0372, kappa: 1.400, muCp: 0.0178 },
        o2:         { label: 'Oxygen (O2)',         phase: 'gas',    mw: 31.9988, tc: 154.581, pc: 50.430,  omega: 0.0222, kappa: 1.395, muCp: 0.0206 },
        co2:        { label: 'Carbon Dioxide (CO2)',phase: 'gas',    mw: 44.0095, tc: 304.128, pc: 73.773,  omega: 0.2239, kappa: 1.289, muCp: 0.0150 },
        h2:         { label: 'Hydrogen (H2)',       phase: 'gas',    mw: 2.01588, tc: 33.145,  pc: 12.964,  omega: -0.219, kappa: 1.405, muCp: 0.0089 },
        steam:      { label: 'Steam (H2O Vapor)',   phase: 'steam',  mw: 18.0153, tc: 647.096, pc: 220.640, omega: 0.3443, kappa: 1.310, muCp: 0.0135 },
        water:      { label: 'Water (Liquid)',      phase: 'liquid', mw: 18.0153, rhoRef: 999.10, tRef: 15, betaOil: 0.00021, muCp: 1.002 },
        diesel:     { label: 'Diesel / Gas Oil',    phase: 'liquid', mw: 200.0,   rhoRef: 840.00, tRef: 15, betaOil: 0.00085, muCp: 3.000 },
        crude:      { label: 'Light Crude Oil',     phase: 'liquid', mw: 180.0,   rhoRef: 860.00, tRef: 15, betaOil: 0.00080, muCp: 8.000 }
    };


    /* ====================================================================
       2. STATE (variabel yang berubah; state damping ada di bagian 9)
       ==================================================================== */
    // Kalkulator
    let calcRefMode = 'custom';
    let calibMode = 'target';
    let calcUpdatePending = false;
    let calcSaveTimer = null;
    let calcClrArmed = false;
    let calcClrTimer = null;

    // Undo mA: satu langkah, tidak disimpan ke localStorage
    let calcPrevMa = null;       // mA sebelum satu rangkaian perubahan terakhir
    let calcPrevMaOpen = false;  // true selama rangkaian perubahan itu masih berjalan
    let calcPrevMaTimer = null;
    let calcMaSnap = NaN;        // mA terakhir yang diketahui = nilai "sebelum" untuk ketikan berikutnya

    // EJX-MV Bench Test (SP = DP)
    let ejxBenchActive = false; // true selama mode bench ON (kolom Actual P tetap bebas diketik)
    let ejxBenchAutoKey = '';   // kunci input terakhir yang mengisi Actual P otomatis
    let ejxPaBackup = '';       // nilai Actual P manual sebelum mode bench dinyalakan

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

    // HUD melayang
    let hudElement = null;
    let hudResultOutOfView = false;


    /* ====================================================================
       3. UTILITAS UMUM
       ==================================================================== */
    function calc$(id) { return document.getElementById(id); }
    const log$ = calc$;

    // Elemen yang sering dipakai (script harus dimuat di akhir <body>)
    const calcEl = {
        mi: calc$('mi'), pvVal: calc$('pv_val'), pvUnit: calc$('pv_unit'), tb: calc$('tb'),
        pr: calc$('pr'), pctDisplay: calc$('pct_display'), rangeError: calc$('rangeError'),
        dampedDisplay: calc$('dampedDisplay'), namurLed: calc$('namurLed'),
        actualPVbox: calc$('actualPVbox'), actualPV: calc$('actualPV'), actualUnitLbl: calc$('actualUnitLbl'),
        actualDPbox: calc$('actualDPbox'), actualDP: calc$('actualDP'), actualDpUnitLbl: calc$('actualDpUnitLbl'),
        btnGrid: calc$('btnGrid'), thRaw: calc$('thRaw')
    };

    const isMaMode = mode => mode === 'ma' || mode === 'ma-rev';
    const isTcMode = mode => mode === 'tk' || mode === 'ts';
    const isFlowMode = fm => fm === 'dp' || fm === 'ol' || fm === 'gs' || fm === 'dn';

    function calcClamp(val, min, max) { return Math.max(min, Math.min(max, val)); }
    function calcToNum(s) {
        if (typeof s !== 'string') s = String(s ?? '');
        s = s.trim();
        if (s === '' || s === '-' || s === '.' || s === '-.') return NaN;
        s = s.replace(/,/g, '.');
        const v = parseFloat(s);
        return isNaN(v) ? NaN : v;
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, ch => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[ch]));
    }

    function calcSanitizeInput(el) {
        let v = el.value;
        v = v.replace(/,/g, '.');
        v = v.replace(/[^0-9.\-]/g, '');
        if (v.includes('-')) {
            v = (v[0] === '-' ? '-' : '') + v.replace(/-/g, '');
        }
        const parts = v.split('.');
        if (parts.length > 2) {
            v = parts[0] + '.' + parts.slice(1).join('');
        }
        el.value = v;
    }

    // Buang sisa pembulatan float (0.19999999999999998 -> 0.2) untuk teks rumus
    function fmtNum(n) { return Number(n.toPrecision(12)); }
    function fmtSignedTerm(value, digits) {
        const sign = value >= -0.5 * Math.pow(10, -digits) ? '+' : '-';
        return `${sign} ${Math.abs(value).toFixed(digits)}`;
    }

    function todayISO() {
        const t = new Date();
        return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    }

    // Buka/tutup panel ber-tombol ON/OFF
    function setPanelOpen(contentId, toggleId, labelId, isOpen) {
        const content = calc$(contentId), toggle = calc$(toggleId), label = calc$(labelId);
        if (content) content.style.display = isOpen ? '' : 'none';
        if (toggle) toggle.classList.toggle('calc-toggle-off', !isOpen);
        if (label) label.textContent = isOpen ? 'ON' : 'OFF';
    }

    function vibrate(ms) {
        // Browser menolak getar sebelum halaman pernah disentuh (mis. saat init)
        if (!navigator.vibrate || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return;
        try { navigator.vibrate(ms); } catch (e) {}
    }

    function showToast(msg) {
        const existingToast = document.querySelector('.theme-toast');
        if (existingToast) existingToast.remove();

        const toast = document.createElement('div');
        toast.className = 'theme-toast';
        toast.style.cssText = `
            position: fixed;
            bottom: 76px;
            left: 50%;
            transform: translateX(-50%);
            background: var(--gold);
            color: var(--active-text, #000);
            padding: 9px 18px;
            border-radius: 20px;
            font-size: 11px;
            font-weight: 800;
            z-index: 9999;
            animation: slideUp 0.25s ease;
            letter-spacing: 0.8px;
            box-shadow: 0 6px 22px rgba(0,0,0,0.35);
            white-space: nowrap;
            max-width: 90vw;
            overflow: hidden;
            text-overflow: ellipsis;
        `;
        toast.textContent = msg;
        document.body.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transition = 'opacity 0.25s';
            setTimeout(() => toast.remove(), 250);
        }, 1900);
    }


    /* ====================================================================
       4. TEMA, TAB & MODAL
       ==================================================================== */
    function applyTheme(themeName) {
        document.documentElement.setAttribute('data-theme', themeName);

        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) metaTheme.content = THEME_COLORS[themeName] || THEME_COLORS[DEFAULT_THEME];

        document.querySelectorAll('.theme-option').forEach(btn => {
            btn.classList.remove('active');
            // hanya badge DEFAULT buatan tema; badge lain di HTML (mis. OLED PRO) dibiarkan
            btn.querySelectorAll('.theme-badge').forEach(badge => {
                if (badge.textContent === 'DEFAULT') badge.remove();
            });
        });
        const activeBtn = document.querySelector(`[data-theme-btn="${themeName}"]`);
        if (activeBtn) {
            activeBtn.classList.add('active');
            if (themeName === DEFAULT_THEME) {
                activeBtn.insertAdjacentHTML('beforeend', '<span class="theme-badge">DEFAULT</span>');
            }
        }
    }

    function loadTheme() {
        let saved = DEFAULT_THEME;
        try { saved = localStorage.getItem('app_theme') || DEFAULT_THEME; } catch (e) {}
        applyTheme(saved);
    }

    function setTheme(themeName) {
        vibrate(15);
        try { localStorage.setItem('app_theme', themeName); } catch (e) {}
        applyTheme(themeName);
        setTimeout(closeThemeMenu, 280);
        logDrawChart();
        showToast('Theme: ' + themeName);
    }

    function toggleThemeMenu() {
        vibrate(10);
        document.getElementById('themePopup')?.classList.toggle('show');
    }

    function closeThemeMenu() {
        document.getElementById('themePopup')?.classList.remove('show');
    }

    function switchTab(tab) {
        vibrate(10);
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        if (tab === 'calc') {
            document.querySelectorAll('.tab-btn')[0].classList.add('active');
            document.getElementById('tab-calc').classList.add('active');
            calcScheduleUpdate();
        } else {
            document.querySelectorAll('.tab-btn')[1].classList.add('active');
            document.getElementById('tab-log').classList.add('active');
            setTimeout(() => { logDrawChart(); }, 60);
        }
        closeThemeMenu();
        updateStickyPvHud();
    }

    function openSpecModal() {
        vibrate(15);
        document.getElementById('specModal').classList.add('active');
    }

    function closeSpecModal(event) {
        if (event && event.target !== event.currentTarget) return;
        vibrate(15);
        document.getElementById('specModal').classList.remove('active');
    }

    function bindGlobalEvents() {
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape') return;
            document.getElementById('specModal')?.classList.remove('active');
            closeThemeMenu();
        });
        document.addEventListener('click', e => {
            const popup = document.getElementById('themePopup');
            const themeBtn = document.querySelector('.theme-divider-btn');
            if (popup && popup.classList.contains('show') &&
                !popup.contains(e.target) &&
                themeBtn && !themeBtn.contains(e.target)) {
                closeThemeMenu();
            }
        });
    }


    /* ====================================================================
       5. KONVERTER TEKANAN
       ==================================================================== */
    function convertUnit() {
        const i = document.getElementById('convInput'),
              f = document.getElementById('convFrom'),
              t = document.getElementById('convTo'),
              r = document.getElementById('convResult'),
              u = document.getElementById('convToUnit'),
              box = document.getElementById('convResultBox');
        if (!i || !f || !t) return;
        const v = parseFloat(i.value.replace(/,/g, '.'));
        if (isNaN(v)) {
            r.innerText = '0.00';
            u.innerText = t.value;
            box.classList.remove('active');
            return;
        }
        const fu = f.value, tu = t.value;
        const inBar = v * (pressureToBar[fu] || 1);
        const result = inBar / (pressureToBar[tu] || 1);
        const abs = Math.abs(result);
        if (result !== 0 && (abs < 0.0001 || abs >= 1000000)) r.innerText = result.toExponential(4);
        else if (abs < 1) r.innerText = String(Number(result.toPrecision(6))); // 0.00015 jangan jadi 0.0002
        else r.innerText = String(Number(result.toFixed(4)));
        u.innerText = tu;
        box.classList.add('active');
        calcSaveStateDebounced();
    }

    function swapConvUnit() {
        vibrate(15);
        const f = document.getElementById('convFrom'),
              t = document.getElementById('convTo');
        if (!f || !t) return;
        const tmp = f.value;
        f.value = t.value;
        t.value = tmp;
        convertUnit();
    }


    /* ====================================================================
       6. MATEMATIKA SENSOR (PT100, Thermocouple K & S) - tanpa akses tampilan
       ==================================================================== */
    function calcPoly(coef, x) {
        return coef.reduce((sum, c, i) => sum + c * Math.pow(x, i), 0);
    }

    function calcTcK_TtoV(T) {
        T = calcClamp(T, -270, 1372);
        if (T <= 0) return calcPoly(CALC_TC_K_LOW, T);
        const poly = calcPoly(CALC_TC_K_HIGH, T);
        const [a0, a1, a2] = CALC_TC_K_HIGH_A;
        return poly + a0 * Math.exp(a1 * (T - a2) * (T - a2));
    }

    function calcTcK_mVToTemp(mV) {
        mV = calcClamp(mV, -6.458, 54.886);
        let T;
        if (mV < 0) T = calcPoly(CALC_TC_K_INV_LOW, mV);
        else if (mV <= 20.644) T = calcPoly(CALC_TC_K_INV_MID, mV);
        else T = calcPoly(CALC_TC_K_INV_HIGH, mV);
        for (let i = 0; i < 6; i++) {
            const Vc = calcTcK_TtoV(T), dV = (calcTcK_TtoV(T + 0.01) - Vc) / 0.01;
            if (!isFinite(dV) || Math.abs(dV) < 1e-12) break;
            const delta = (Vc - mV) / dV;
            T -= delta;
            if (Math.abs(delta) < 0.0001) break;
        }
        return calcClamp(T, -270, 1372);
    }

    function calcTcS_TtoV(T) {
        T = calcClamp(T, -50, 1768);
        const coef = T <= 1064.18 ? CALC_TC_S_LOW : T <= 1664.5 ? CALC_TC_S_MID : CALC_TC_S_HIGH;
        return calcPoly(coef, T);
    }

    function calcTcS_VtoT(mV) {
        mV = calcClamp(mV, -0.236, 18.693);
        let T = mV <= 0 ? -10 : 600;
        for (let i = 0; i < 50; i++) {
            const Vc = calcTcS_TtoV(T), step = T > 1767.5 ? -0.05 : 0.05;
            const dV = (calcTcS_TtoV(T + step) - Vc) / step;
            if (!isFinite(dV) || Math.abs(dV) < 1e-12) break;
            const delta = (Vc - mV) / dV;
            T -= calcClamp(delta, -50, 50);
            if (!isFinite(T)) break;
            if (Math.abs(delta) < 0.0001 && T >= -50 && T <= 1768) return T;
        }
        let lo = -50, hi = 1768;
        for (let i = 0; i < 60; i++) {
            T = (lo + hi) / 2;
            const Vc = calcTcS_TtoV(T);
            if (Math.abs(Vc - mV) < 1e-6) return T;
            if (Vc < mV) lo = T; else hi = T;
        }
        return calcClamp(T, -50, 1768);
    }

    function calcPT100_RtoT(measuredR, leadOhm) {
        const lead = isFinite(leadOhm) ? leadOhm : 0;
        const R = measuredR - lead;
        if (!isFinite(R) || R <= 0) return NaN;
        if (R >= CALC_PT100_R0) {
            const disc = CALC_PT100_A * CALC_PT100_A - 4 * CALC_PT100_B * (1 - R / CALC_PT100_R0);
            if (disc < 0) return NaN;
            return calcClamp((-CALC_PT100_A + Math.sqrt(disc)) / (2 * CALC_PT100_B), 0, 850);
        }
        let T = (R - CALC_PT100_R0) / (CALC_PT100_R0 * CALC_PT100_A);
        for (let i = 0; i < 50; i++) {
            const T100 = T - 100,
                  Rt = CALC_PT100_R0 * (1 + CALC_PT100_A * T + CALC_PT100_B * T * T + CALC_PT100_C * T100 * T * T * T),
                  dRt = CALC_PT100_R0 * (CALC_PT100_A + 2 * CALC_PT100_B * T + CALC_PT100_C * T * T * (4 * T - 300));
            if (!isFinite(dRt) || Math.abs(dRt) < 1e-12) break;
            const delta = (Rt - R) / dRt;
            T -= calcClamp(delta, -50, 50);
            if (!isFinite(T) || Math.abs(delta) < 1e-6) break;
        }
        if (!isFinite(T) || T < -250 || T > 900) return NaN;
        return calcClamp(T, -200, 850);
    }

    function calcPT100_TtoR(T, leadOhm) {
        T = calcClamp(T, -200, 850);
        const T100 = T - 100;
        const baseR = T >= 0
            ? CALC_PT100_R0 * (1 + CALC_PT100_A * T + CALC_PT100_B * T * T)
            : CALC_PT100_R0 * (1 + CALC_PT100_A * T + CALC_PT100_B * T * T + CALC_PT100_C * T100 * T * T * T);
        return baseR + (isFinite(leadOhm) ? leadOhm : 0);
    }

    function calcClampSensorTemp(mode, tempC) {
        const lim = CALC_SENSOR_LIMITS[mode];
        if (!lim || !isFinite(tempC)) return tempC;
        return calcClamp(tempC, lim.minT, lim.maxT);
    }

    // true bila nilai mentah efektif (sudah dikoreksi lead / CJC) di luar rentang sensor
    function calcIsOutOfSensorRange(mode, raw, cjcC, leadOhm) {
        const lim = CALC_SENSOR_LIMITS[mode];
        if (!lim || !isFinite(raw)) return false;
        const cj = isFinite(cjcC) ? cjcC : 0;
        let eff;
        if (mode === 'pt') eff = raw - (isFinite(leadOhm) ? leadOhm : 0);
        else eff = raw + (mode === 'tk' ? calcTcK_TtoV(cj) : calcTcS_TtoV(cj));
        const EPS = 0.0005; // toleransi pembulatan 3 desimal
        return eff < calcSensorTempToRaw(mode, lim.minT, 0, 0) - EPS ||
               eff > calcSensorTempToRaw(mode, lim.maxT, 0, 0) + EPS;
    }

    function calcSensorTempToRaw(mode, tempC, cjcC, leadOhm) {
        if (!isFinite(tempC)) return NaN;
        const cj = isFinite(cjcC) ? cjcC : 0;
        if (mode === 'pt') return calcPT100_TtoR(tempC, leadOhm);
        if (mode === 'tk') return calcTcK_TtoV(tempC) - calcTcK_TtoV(cj);
        if (mode === 'ts') return calcTcS_TtoV(tempC) - calcTcS_TtoV(cj);
        return NaN;
    }

    function calcSensorRawToTemp(mode, raw, cjcC, leadOhm) {
        if (!isFinite(raw)) return NaN;
        const cj = isFinite(cjcC) ? cjcC : 0;
        if (mode === 'pt') return calcPT100_RtoT(raw, leadOhm);
        if (mode === 'tk') return calcTcK_mVToTemp(raw + calcTcK_TtoV(cj));
        if (mode === 'ts') return calcTcS_VtoT(raw + calcTcS_TtoV(cj));
        return NaN;
    }
/* ====================================================================
       7. KALKULATOR - SIMPAN & MUAT
       ==================================================================== */
    const GLOBAL_DP_FIELD_IDS = [
        'ejxPBase', 'ejxZBase', 'ejxPressType', 'ejxAdvComp',
        'gDpStdMode', 'gDpOutType', 'gDpElement', 'gDpPipeD', 'gDpBoreD',
        'gDpCdOverride', 'gDpPipeMat', 'gDpPlateMat', 'gDpRefTemp',
        'gDpFluid', 'gDpEosMode', 'gDpMw', 'gDpTc', 'gDpPc', 'gDpOmega',
        'gDpKappa', 'gDpMu', 'gDpPressType', 'gDpPBase', 'gDpTBase',
        'gDpZBase', 'gDpExpOn', 'gDpFaOn', 'gDpLfcMode', 'gDpVcfMode'
    ];

    function calcSaveState() {
        try {
            const refContent = document.getElementById('refTableContent');
            const data = {
                sm: calc$('sm').value,
                cjcTemp: calc$('cjcTemp').value,
                leadOhm: calc$('leadOhm') ? calc$('leadOhm').value : '0',
                lrv: calc$('lrv').value,
                urv: calc$('urv').value,
                unit: calc$('unit').value,
                mi: calc$('mi').value,
                actualPV: calc$('actualPV').value,
                actualDP: calc$('actualDP') ? calc$('actualDP').value : '',
                damping: calc$('damping').value,
                dampingMode: calc$('dampingMode').value,
                fm: calc$('fm').value,
                ejxFixedMode: calc$('ejxFixedMode') ? calc$('ejxFixedMode').value : 'off',
                flowCalcFixed: calc$('flowCalcFixed') ? calc$('flowCalcFixed').value : '',
                ejxBenchMode: calc$('ejxBenchMode') ? calc$('ejxBenchMode').value : 'off',
                ejxSpOffset: calc$('ejxSpOffset') ? calc$('ejxSpOffset').value : '0',
                ejxBaseTemp: calc$('ejxBaseTemp') ? calc$('ejxBaseTemp').value : '0',
                dpDir: calc$('dpDir') ? calc$('dpDir').value : 'uni',
                flowBasis: calc$('flowBasis') ? calc$('flowBasis').value : 'mass',
                lfcPct: calc$('lfcPct') ? calc$('lfcPct').value : '',
                td: calc$('td').value,
                ta: calc$('ta').value,
                pd: calc$('pd').value,
                // saat bench aktif, simpan nilai manual (bukan nilai otomatis dari DP)
                pa: ejxBenchActive ? ejxPaBackup : calc$('pa').value,
                zd: calc$('zd') ? calc$('zd').value : '',
                za: calc$('za') ? calc$('za').value : '',
                pAtm: calc$('pAtm') ? calc$('pAtm').value : '1.01325',
                rhoD: calc$('rhoD') ? calc$('rhoD').value : '',
                rhoA: calc$('rhoA') ? calc$('rhoA').value : '',
                oilBeta: calc$('oilBeta') ? calc$('oilBeta').value : '0.00085',
                ffc: calc$('ffc').value,
                ffm: calc$('ffm').value,
                pb: calc$('pb').value,
                dpLrv: calc$('dpLrv').value,
                dpUrv: calc$('dpUrv').value,
                dpUnit: calc$('dpUnit').value,
                dpShowMode: calc$('dpShowMode').value,
                refMode: calcRefMode,
                refTableOpen: refContent ? refContent.style.display !== 'none' : true,
                calibMode: calibMode,
                calibTarget: calc$('calibTarget') ? calc$('calibTarget').value : '',
                calibSensorMv: calc$('calibSensorMv') ? calc$('calibSensorMv').value : '',
                customPointCount: document.getElementById('customPointCount')?.value || '0',
                convInput: document.getElementById('convInput')?.value || '',
                convFrom: document.getElementById('convFrom')?.value || 'mbar',
                convTo: document.getElementById('convTo')?.value || 'kPa'
            };
            GLOBAL_DP_FIELD_IDS.forEach(id => {
                const el = calc$(id);
                if (el) data[id] = el.value;
            });
            for (let i = 1; i <= 5; i++) {
                const el = document.getElementById('customVal' + i);
                if (el) data['customVal' + i] = el.value;
            }
            localStorage.setItem('calc_state', JSON.stringify(data));
        } catch (e) {}
    }

    function calcSaveStateDebounced() {
        clearTimeout(calcSaveTimer);
        calcSaveTimer = setTimeout(calcSaveState, 300);
    }

    function calcLoadState() {
        let saved = null;
        try { saved = localStorage.getItem('calc_state'); } catch (e) { return false; }
        if (!saved) return false;
        try {
            const data = JSON.parse(saved);
            if (data.sm && Array.from(calc$('sm').options).some(o => o.value === data.sm)) {
                calc$('sm').value = data.sm;
            } else {
                calc$('sm').value = 'ma';
            }
            if (data.cjcTemp !== undefined) calc$('cjcTemp').value = data.cjcTemp;
            if (data.leadOhm !== undefined && calc$('leadOhm')) calc$('leadOhm').value = data.leadOhm;
            if (data.lrv !== undefined) calc$('lrv').value = data.lrv;
            if (data.urv !== undefined) calc$('urv').value = data.urv;
            if (data.unit !== undefined) calc$('unit').value = data.unit;
            if (data.mi !== undefined) {
                calc$('mi').value = data.mi;
                calcDamping.seed(calcToNum(data.mi));
            }
            if (data.actualPV !== undefined) calc$('actualPV').value = data.actualPV;
            if (data.actualDP !== undefined && calc$('actualDP')) calc$('actualDP').value = data.actualDP;
            if (data.damping !== undefined) calc$('damping').value = data.damping;
            if (data.dampingMode) calc$('dampingMode').value = data.dampingMode;
            if (data.fm && Array.from(calc$('fm').options).some(o => o.value === data.fm)) {
                calc$('fm').value = data.fm;
            }
            if (data.ejxFixedMode && calc$('ejxFixedMode')) {
                calc$('ejxFixedMode').value = data.ejxFixedMode === 'on' ? 'on' : 'off';
            } else if (calc$('ejxFixedMode')) {
                calc$('ejxFixedMode').value = 'off';
            }
            if (data.flowCalcFixed !== undefined && calc$('flowCalcFixed')) calc$('flowCalcFixed').value = data.flowCalcFixed;
            if (calc$('ejxBenchMode')) calc$('ejxBenchMode').value = data.ejxBenchMode === 'on' ? 'on' : 'off';
            if (data.ejxSpOffset !== undefined && calc$('ejxSpOffset')) calc$('ejxSpOffset').value = data.ejxSpOffset;
            if (data.ejxBaseTemp !== undefined && calc$('ejxBaseTemp')) calc$('ejxBaseTemp').value = data.ejxBaseTemp;
            if (data.dpDir && calc$('dpDir')) calc$('dpDir').value = data.dpDir;
            if (data.flowBasis && calc$('flowBasis')) calc$('flowBasis').value = data.flowBasis;
            if (data.lfcPct !== undefined && calc$('lfcPct')) calc$('lfcPct').value = data.lfcPct;
            if (data.td !== undefined) calc$('td').value = data.td;
            if (data.ta !== undefined) calc$('ta').value = data.ta;
            if (data.pd !== undefined) calc$('pd').value = data.pd;
            if (data.pa !== undefined) calc$('pa').value = data.pa;
            if (data.zd !== undefined && calc$('zd')) calc$('zd').value = data.zd;
            if (data.za !== undefined && calc$('za')) calc$('za').value = data.za;
            if (data.pAtm !== undefined && calc$('pAtm')) calc$('pAtm').value = data.pAtm;
            if (data.rhoD !== undefined && calc$('rhoD')) calc$('rhoD').value = data.rhoD;
            if (data.rhoA !== undefined && calc$('rhoA')) calc$('rhoA').value = data.rhoA;
            if (data.oilBeta !== undefined && calc$('oilBeta')) calc$('oilBeta').value = data.oilBeta;
            if (data.ffc !== undefined) calc$('ffc').value = data.ffc;
            if (data.ffm) calc$('ffm').value = data.ffm;
            if (data.pb) calc$('pb').value = data.pb;
            if (data.dpLrv !== undefined) calc$('dpLrv').value = data.dpLrv;
            if (data.dpUrv !== undefined) calc$('dpUrv').value = data.dpUrv;
            if (data.dpUnit !== undefined) calc$('dpUnit').value = data.dpUnit;
            if (data.dpShowMode) calc$('dpShowMode').value = data.dpShowMode;
            if (data.calibMode) calibMode = data.calibMode;
            if (data.calibTarget !== undefined && calc$('calibTarget')) calc$('calibTarget').value = data.calibTarget;
            if (data.calibSensorMv !== undefined && calc$('calibSensorMv')) calc$('calibSensorMv').value = data.calibSensorMv;

            GLOBAL_DP_FIELD_IDS.forEach(id => {
                const el = calc$(id);
                if (!el || data[id] === undefined) return;
                if (el.tagName === 'SELECT') {
                    if (Array.from(el.options).some(o => o.value === data[id])) el.value = data[id];
                } else {
                    el.value = data[id];
                }
            });

            if (data.refMode) {
                calcRefMode = data.refMode;
                document.getElementById('refModeStandard').classList.toggle('active', data.refMode === 'standard');
                document.getElementById('refModeCustom').classList.toggle('active', data.refMode === 'custom');
                document.getElementById('customRefPanel').style.display = data.refMode === 'custom' ? 'block' : 'none';
                document.getElementById('standardRefTable').style.display = data.refMode === 'standard' ? 'block' : 'none';
            }
            if (data.refTableOpen === false) {
                document.getElementById('refTableContent').style.display = 'none';
                calc$('refTableLabel').textContent = 'OFF';
                calc$('refTableToggle').classList.add('calc-toggle-off');
            }
            if (data.customPointCount !== undefined) {
                document.getElementById('customPointCount').value = data.customPointCount;
            }
            calcBuildCustomInputs();
            for (let i = 1; i <= 5; i++) {
                if (data['customVal' + i] !== undefined) {
                    const el = document.getElementById('customVal' + i);
                    if (el) el.value = data['customVal' + i];
                }
            }
            if (data.convInput !== undefined && calc$('convInput')) calc$('convInput').value = data.convInput;
            if (data.convFrom && calc$('convFrom')) calc$('convFrom').value = data.convFrom;
            if (data.convTo && calc$('convTo')) calc$('convTo').value = data.convTo;
            convertUnit();
            return true;
        } catch (e) {
            return false;
        }
    }


    /* ====================================================================
       8A. TERMODINAMIKA FLUIDA & PERSAMAAN GLOBAL DP (ISO 5167 / YOKOGAWA / ROSEMOUNT)
       ==================================================================== */
    // Tekanan uap jenuh air/steam (bar abs) memakai IAPWS-95 Wagner-Pruss
    function calcSteamSatPressureBar(tempC) {
        const T = tempC + 273.15;
        if (!isFinite(T) || T <= 273.15 || T >= STEAM_WAGNER.tc) return NaN;
        const theta = 1 - T / STEAM_WAGNER.tc;
        const a = STEAM_WAGNER.a;
        const sum =
            a[0] * theta +
            a[1] * Math.pow(theta, 1.5) +
            a[2] * Math.pow(theta, 3) +
            a[3] * Math.pow(theta, 3.5) +
            a[4] * Math.pow(theta, 4) +
            a[5] * Math.pow(theta, 7.5);
        return STEAM_WAGNER.pc * Math.exp((STEAM_WAGNER.tc / T) * sum);
    }

    // Temperatur saturasi steam T_sat(P) dalam °C melalui bisection terhadap kurva Wagner-Pruss
    function calcSteamSatTempC(pBarAbs) {
        if (!isFinite(pBarAbs) || pBarAbs <= 0.00611657 || pBarAbs >= STEAM_WAGNER.pc) return NaN;
        let lo = 0.01, hi = 373.94;
        for (let i = 0; i < 40; i++) {
            const mid = 0.5 * (lo + hi);
            const pMid = calcSteamSatPressureBar(mid);
            if (!isFinite(pMid)) break;
            if (pMid < pBarAbs) lo = mid; else hi = mid;
            if (hi - lo < 1e-4) break;
        }
        return 0.5 * (lo + hi);
    }

    // Peng-Robinson (1976) Cubic EOS untuk faktor kompresibilitas Z(P, T)
    // Memilih akar berenergi bebas Gibbs (fugasitas) terendah untuk konsistensi fase
    function calcPengRobinsonZ(pBarAbs, tempC, tcK, pcBar, omega, preferVapor) {
        const T = tempC + 273.15;
        if (!isFinite(pBarAbs) || pBarAbs <= 0 || !isFinite(T) || T <= 0 ||
            !isFinite(tcK) || tcK <= 0 || !isFinite(pcBar) || pcBar <= 0 || !isFinite(omega)) {
            return NaN;
        }
        const Tr = T / tcK;
        const Pr = pBarAbs / pcBar;
        const kappaPR = 0.37464 + 1.54226 * omega - 0.26992 * omega * omega;
        const sqrtTr = Math.sqrt(Math.max(1e-6, Tr));
        const alpha = Math.pow(1 + kappaPR * (1 - sqrtTr), 2);
        const A = 0.457235529 * alpha * Pr / (Tr * Tr);
        const B = 0.077796074 * Pr / Tr;

        // Z^3 + c2*Z^2 + c1*Z + c0 = 0
        const c2 = B - 1;
        const c1 = A - 3 * B * B - 2 * B;
        const c0 = -(A * B - B * B - B * B * B);

        const p = c1 - (c2 * c2) / 3;
        const q = (2 * c2 * c2 * c2) / 27 - (c1 * c2) / 3 + c0;
        const disc = (q * q) / 4 + (p * p * p) / 27;

        let roots = [];
        if (disc > 0) {
            const sd = Math.sqrt(disc);
            const u = Math.cbrt(-q / 2 + sd);
            const v = Math.cbrt(-q / 2 - sd);
            roots.push(u + v - c2 / 3);
        } else {
            const m = 2 * Math.sqrt(Math.max(0, -p / 3));
            const den = Math.sqrt(Math.max(1e-30, Math.pow(-p / 3, 3)));
            const arg = calcClamp(-q / (2 * den), -1, 1);
            const phi = Math.acos(arg) / 3;
            for (let k = 0; k < 3; k++) {
                roots.push(m * Math.cos(phi - (2 * Math.PI * k) / 3) - c2 / 3);
            }
        }

        const validRoots = roots.filter(z => isFinite(z) && z > B + 1e-9).sort((a, b) => a - b);
        if (validRoots.length === 0) return Math.max(0.05, roots[roots.length - 1] || 1);
        if (validRoots.length === 1) return validRoots[0];
        if (preferVapor) return validRoots[validRoots.length - 1];

        // Pilih akar dengan fugasitas ln(f/P) terendah
        const sqrt2 = Math.SQRT2;
        let bestZ = validRoots[validRoots.length - 1];
        let minPhi = Infinity;
        validRoots.forEach(z => {
            const num = z + (1 + sqrt2) * B;
            const den = z + (1 - sqrt2) * B;
            if (den <= 0 || num <= 0 || z - B <= 0) return;
            const lnPhi = (z - 1) - Math.log(z - B) - (A / (2 * sqrt2 * B)) * Math.log(num / den);
            if (lnPhi < minPhi) {
                minPhi = lnPhi;
                bestZ = z;
            }
        });
        return bestZ;
    }

    // Densitas gas nyata (kg/m³) dari hukum gas nyata: ρ = (P·Mw)/(Z·R·T)
    function calcRealGasDensityKgM3(pBarAbs, tempC, mwGmol, zFactor) {
        const T = tempC + 273.15;
        if (!isFinite(pBarAbs) || pBarAbs <= 0 || !isFinite(T) || T <= 0 ||
            !isFinite(mwGmol) || mwGmol <= 0 || !isFinite(zFactor) || zFactor <= 0) {
            return NaN;
        }
        return (100 * pBarAbs * mwGmol) / (zFactor * GAS_CONST_R * T);
    }

    // Densitas cairan dengan pilihan Linear atau API MPMS Ch. 11.1 VCF
    function calcLiquidDensityKgM3(rhoRef, tempC, tRefC, betaPerC, vcfMode) {
        if (!isFinite(rhoRef) || rhoRef <= 0 || !isFinite(tempC) || !isFinite(tRefC) || !isFinite(betaPerC)) {
            return NaN;
        }
        const dT = tempC - tRefC;
        if (vcfMode === 'api') {
            return rhoRef * Math.exp(-betaPerC * dT * (1 + 0.8 * betaPerC * dT));
        }
        const denom = 1 + betaPerC * dT;
        return denom > 0 ? (rhoRef / denom) : NaN;
    }

    // Ekspansi termal elemen primer & pipa per ISO 5167 / ASME MFC-3M
    // Mendukung material pipa dan orifice/nozzle yang berbeda
    function calcIsoGeometry(elemKey, d0_mm, D0_mm, alphaPlate, alphaPipe, tempC, refTempC, faEnabled) {
        const elem = DP_ELEMENTS[elemKey] || DP_ELEMENTS.orifice_flange;
        if (!(D0_mm > 0)) return { valid: false, reason: 'Pipe ID D must be > 0' };

        const dT = faEnabled ? ((isFinite(tempC) ? tempC : 20) - (isFinite(refTempC) ? refTempC : 20)) : 0;
        const expPlate = faEnabled ? (1 + (isFinite(alphaPlate) ? alphaPlate : 0) * dT) : 1;
        const expPipe = faEnabled ? (1 + (isFinite(alphaPipe) ? alphaPipe : 0) * dT) : 1;
        if (!(expPlate > 0) || !(expPipe > 0)) {
            return { valid: false, reason: 'Invalid thermal expansion factor' };
        }

        const Df_mm = D0_mm * expPipe;

        if (elem.type === 'pitot') {
            return {
                valid: true,
                elemKey,
                elem,
                D0_mm,
                d0_mm: D0_mm,
                Df_mm,
                df_mm: Df_mm,
                dEff_m: Df_mm / 1000,
                beta0: 1,
                beta: 1,
                E: 1,
                Fa: expPipe * expPipe
            };
        }

        if (!(d0_mm > 0) || d0_mm >= D0_mm) {
            return { valid: false, reason: 'Bore/Cone d must be > 0 and < Pipe D' };
        }

        const df_mm = d0_mm * expPlate;
        if (df_mm >= Df_mm) {
            return { valid: false, reason: 'Expanded bore d >= pipe D' };
        }

        let beta0, beta, dEff_mm, dEff0_mm;
        if (elem.type === 'vcone') {
            // ISO 5167-5 V-Cone: β = √(1 - (dc/D)²), diameter aliran ekivalen = β·D
            beta0 = Math.sqrt(Math.max(1e-6, 1 - Math.pow(d0_mm / D0_mm, 2)));
            beta = Math.sqrt(Math.max(1e-6, 1 - Math.pow(df_mm / Df_mm, 2)));
            dEff0_mm = beta0 * D0_mm;
            dEff_mm = beta * Df_mm;
        } else {
            beta0 = d0_mm / D0_mm;
            beta = df_mm / Df_mm;
            dEff0_mm = d0_mm;
            dEff_mm = df_mm;
        }

        const b4 = Math.pow(beta, 4);
        if (b4 >= 0.9999) return { valid: false, reason: 'Beta too close to 1.0' };
        const E = 1 / Math.sqrt(1 - b4);
        const Fa = Math.pow(dEff_mm / dEff0_mm, 2);

        return {
            valid: true,
            elemKey,
            elem,
            D0_mm,
            d0_mm,
            Df_mm,
            df_mm,
            dEff_m: dEff_mm / 1000,
            beta0,
            beta,
            E,
            Fa
        };
    }

    // Koefisien debit Cd(Re_D) sesuai ISO 5167-2:2003 (Reader-Harris/Gallagher), ISO 5167-3, ISO 5167-4, ISO 5167-5
    function calcIsoDischargeCoeff(elemKey, beta, Df_mm, reD, cdOverride) {
        if (isFinite(cdOverride) && cdOverride > 0) return cdOverride;
        const elem = DP_ELEMENTS[elemKey] || DP_ELEMENTS.orifice_flange;
        if (elem.cdFixed !== undefined) return elem.cdFixed;

        const re = Math.max(500, isFinite(reD) ? reD : 1e6);
        const b = calcClamp(beta, 0.01, 0.95);

        if (elem.type === 'nozzle') {
            if (elem.tap === 'isa') {
                // ISO 5167-3 ISA 1932 Nozzle
                return 0.9900 - 0.2262 * Math.pow(b, 4.1) -
                    (0.00175 * b * b - 0.0033 * Math.pow(b, 4.15)) * Math.pow(1e6 / re, 1.15);
            }
            // ISO 5167-3 Long-Radius Nozzle
            return 0.9965 - 0.00653 * Math.sqrt(b) * Math.sqrt(1e6 / re);
        }

        // ISO 5167-2:2003 / AGA-3 Reader-Harris/Gallagher Orifice Equation
        let L1 = 0, L2p = 0;
        if (elem.tap === 'flange') {
            L1 = 25.4 / Df_mm;
            L2p = 25.4 / Df_mm;
        } else if (elem.tap === 'dd2') {
            L1 = 1.0;
            L2p = 0.47;
        }
        const A = Math.pow((19000 * b) / re, 0.8);
        const M2p = (2 * L2p) / (1 - b);
        const b4 = Math.pow(b, 4);
        const b8 = b4 * b4;

        let cd = 0.5961 +
            0.0261 * b * b -
            0.216 * b8 +
            0.000521 * Math.pow((1e6 * b) / re, 0.7) +
            (0.0188 + 0.0063 * A) * Math.pow(b, 3.5) * Math.pow(1e6 / re, 0.3) +
            (0.043 + 0.080 * Math.exp(-10 * L1) - 0.123 * Math.exp(-7 * L1)) * (1 - 0.11 * A) * (b4 / (1 - b4)) -
            0.031 * (M2p - 0.8 * Math.pow(M2p, 1.1)) * Math.pow(b, 1.3);

        // Koreksi pipa kecil (D < 71.12 mm / 2.8 in) per ISO 5167-2:2003
        if (Df_mm < 71.12) {
            cd += 0.011 * (0.75 - b) * (2.8 - Df_mm / 25.4);
        }
        return calcClamp(cd, 0.45, 0.90);
    }

    // Faktor ekspansi gas Y (ε) per ISO 5167-2:2003 / 5167-3 / 5167-4 / 5167-5
    function calcIsoExpansionFactor(elemKey, beta, kappa, dpBar, p1BarAbs, enabled) {
        if (!enabled || !isFinite(dpBar) || dpBar <= 0 || !isFinite(p1BarAbs) || p1BarAbs <= 0 ||
            !isFinite(kappa) || kappa <= 1) {
            return { Y: 1, dpOverP1: 0, warn: false };
        }
        const elem = DP_ELEMENTS[elemKey] || DP_ELEMENTS.orifice_flange;
        const dpRatioRaw = dpBar / p1BarAbs;
        const dpRatio = calcClamp(dpRatioRaw, 0, 0.99);
        const tau = 1 - dpRatio; // P2 / P1
        const b = calcClamp(beta, 0.01, 0.95);
        const warn = dpRatioRaw > 0.25;

        if (dpRatio < 1e-8) return { Y: 1, dpOverP1: dpRatioRaw, warn: false };

        let Y = 1;
        if (elem.type === 'orifice') {
            const b4 = Math.pow(b, 4);
            const b8 = b4 * b4;
            Y = 1 - (0.351 + 0.256 * b4 + 0.93 * b8) * (1 - Math.pow(tau, 1 / kappa));
        } else if (elem.type === 'nozzle' || elem.type === 'venturi') {
            const b4 = Math.pow(b, 4);
            const tau2k = Math.pow(tau, 2 / kappa);
            const t1 = (kappa * tau2k) / (kappa - 1);
            const t2 = (1 - b4) / Math.max(1e-9, 1 - b4 * tau2k);
            const t3 = (1 - Math.pow(tau, (kappa - 1) / kappa)) / Math.max(1e-9, 1 - tau);
            Y = Math.sqrt(Math.max(0, t1 * t2 * t3));
        } else if (elem.type === 'vcone') {
            Y = 1 - (0.649 + 0.696 * Math.pow(b, 4)) * (dpRatio / kappa);
        } else {
            // Averaging Pitot / Annubar
            Y = 1 - 0.314 * (dpRatio / kappa);
        }
        return { Y: calcClamp(Y, 0.5, 1.05), dpOverP1: dpRatioRaw, warn };
    }

    // Rugi tekanan permanen Δϖ (ISO 5167) dalam bar
    function calcIsoPermanentLossBar(elemKey, beta, cd, dpBar) {
        if (!isFinite(dpBar) || dpBar <= 0) return 0;
        const elem = DP_ELEMENTS[elemKey] || DP_ELEMENTS.orifice_flange;
        const b = calcClamp(beta, 0.01, 0.95);
        if (elem.type === 'venturi') return 0.12 * dpBar; // Venturi khas 10-15% ΔP
        if (elem.type === 'pitot') return 0.05 * dpBar;   // Annubar sangat rendah
        const b2 = b * b;
        const b4 = b2 * b2;
        const rad = Math.sqrt(Math.max(0, 1 - b4 * (1 - cd * cd)));
        const den = rad + cd * b2;
        return den > 0 ? dpBar * ((rad - cd * b2) / den) : dpBar;
    }

    // Solver penuh satu titik aliran berbasis ISO 5167 / ASME MFC-3M (iterasi Re_D <-> Cd)
    // Mengembalikan kg/h, t/h, lb/h, Nm3/h, Sm3/h, m3/h, GPM serta seluruh diagnostik fisika
    function calcSolveIso5167Point(cfg) {
        const {
            dpBar, p1BarAbs, tempC, pBaseBar, tBaseC, zBaseIn,
            elemKey, d0_mm, D0_mm, cdOverride, alphaPlate, alphaPipe, refTempC,
            fluidPhase, mw, tcK, pcBar, omega, kappa, muCp,
            rhoRef, tRefC, betaOil, vcfMode, eosMode, zManual, rhoManual,
            expEnabled, faEnabled
        } = cfg;

        const geom = calcIsoGeometry(elemKey, d0_mm, D0_mm, alphaPlate, alphaPipe, tempC, refTempC, faEnabled);
        if (!geom.valid) return { valid: false, reason: geom.reason };

        const isLiquid = fluidPhase === 'liquid';
        let rhoF = rhoManual;
        let rhoB = rhoManual;
        let zF = isFinite(zManual) && zManual > 0 ? zManual : 1;
        let zB = isFinite(zBaseIn) && zBaseIn > 0 ? zBaseIn : 1;
        let wetSteam = false;
        let tSatC = NaN;

        if (isLiquid) {
            if (!(isFinite(rhoF) && rhoF > 0)) {
                rhoF = calcLiquidDensityKgM3(rhoRef, tempC, tRefC, betaOil, vcfMode);
            }
            if (!(isFinite(rhoF) && rhoF > 0)) return { valid: false, reason: 'Invalid liquid density' };
            rhoB = isFinite(rhoRef) && rhoRef > 0 ? rhoRef : rhoF;
            zF = 1;
            zB = 1;
        } else {
            if (!(isFinite(p1BarAbs) && p1BarAbs > 0)) return { valid: false, reason: 'Abs pressure must be > 0' };
            if (!(isFinite(tempC) && tempC + 273.15 > 0)) return { valid: false, reason: 'Temp must be > -273.15°C' };

            if (fluidPhase === 'steam') {
                tSatC = calcSteamSatTempC(p1BarAbs);
                const pSat = calcSteamSatPressureBar(tempC);
                if ((isFinite(tSatC) && tempC < tSatC - 0.05) || (isFinite(pSat) && p1BarAbs > pSat * 1.002)) {
                    wetSteam = true;
                }
            }

            if (eosMode === 'pr_eos') {
                const zCalcF = calcPengRobinsonZ(p1BarAbs, tempC, tcK, pcBar, omega, fluidPhase !== 'steam' || !wetSteam);
                if (isFinite(zCalcF) && zCalcF > 0) zF = zCalcF;
                if (!(isFinite(zBaseIn) && zBaseIn > 0 && zBaseIn !== 1)) {
                    const zCalcB = calcPengRobinsonZ(pBaseBar, tBaseC, tcK, pcBar, omega, true);
                    if (isFinite(zCalcB) && zCalcB > 0) zB = zCalcB;
                }
            }

            if (!(isFinite(rhoF) && rhoF > 0)) {
                rhoF = calcRealGasDensityKgM3(p1BarAbs, tempC, mw, zF);
            }
            rhoB = calcRealGasDensityKgM3(pBaseBar, tBaseC, mw, zB);
            if (!(isFinite(rhoF) && rhoF > 0)) return { valid: false, reason: 'Invalid gas/steam density (check Mw & P,T)' };
            if (!(isFinite(rhoB) && rhoB > 0)) rhoB = rhoF;
        }

        const dpAbsBar = Math.max(0, isFinite(dpBar) ? dpBar : 0);
        const dpPa = dpAbsBar * 1e5;
        const expRes = isLiquid
            ? { Y: 1, dpOverP1: 0, warn: false }
            : calcIsoExpansionFactor(elemKey, geom.beta, kappa, dpAbsBar, p1BarAbs, expEnabled);

        const area_m2 = (Math.PI / 4) * geom.dEff_m * geom.dEff_m;
        const mu_Pas = (isFinite(muCp) && muCp > 0 ? muCp : (isLiquid ? 1.0 : 0.015)) * 0.001;
        const D_m = geom.Df_mm / 1000;

        // Tebakan awal Cd dan iterasi Re_D <-> Cd
        let cd = calcIsoDischargeCoeff(elemKey, geom.beta, geom.Df_mm, 1e6, cdOverride);
        let qm_kgs = 0;
        let reD = 0;
        if (dpPa > 0) {
            for (let iter = 0; iter < 15; iter++) {
                qm_kgs = cd * geom.E * expRes.Y * area_m2 * Math.sqrt(2 * rhoF * dpPa);
                reD = (4 * qm_kgs) / (Math.PI * D_m * mu_Pas);
                const cdNew = calcIsoDischargeCoeff(elemKey, geom.beta, geom.Df_mm, reD, cdOverride);
                const diff = Math.abs(cdNew - cd);
                cd = 0.7 * cdNew + 0.3 * cd; // under-relaxation halus agar selalu konvergen
                if (diff < 1e-8) {
                    cd = cdNew;
                    qm_kgs = cd * geom.E * expRes.Y * area_m2 * Math.sqrt(2 * rhoF * dpPa);
                    reD = (4 * qm_kgs) / (Math.PI * D_m * mu_Pas);
                    break;
                }
            }
        }

        const qm_kgh = qm_kgs * 3600;
        const qm_th = qm_kgs * 3.6;
        const qm_lbh = qm_kgh / 0.45359237;
        const qa_m3h = rhoF > 0 ? qm_kgh / rhoF : 0;
        const qa_gpm = qa_m3h * 4.402867539;
        const qb_m3h = rhoB > 0 ? qm_kgh / rhoB : qa_m3h;
        const qb_scfm = qb_m3h * 0.58857777;
        const dpLossBar = calcIsoPermanentLossBar(elemKey, geom.beta, cd, dpAbsBar);

        const warnings = [];
        if (wetSteam) warnings.push(`Wet/Saturated Steam (T < Tsat ${tSatC.toFixed(1)}°C)`);
        if (expRes.warn) warnings.push(`ΔP/P1 ${(expRes.dpOverP1 * 100).toFixed(1)}% > 25% ISO limit`);
        if (geom.elem.type === 'orifice' && (geom.beta < 0.1 || geom.beta > 0.75)) {
            warnings.push(`β=${geom.beta.toFixed(3)} outside ISO 5167-2 (0.10–0.75)`);
        }
        if (dpPa > 0 && geom.elem.type === 'orifice' && reD < 5000) {
            warnings.push(`Low ReD (${Math.round(reD)}) < 5000`);
        }

        return {
            valid: true,
            reason: '',
            geom,
            beta: geom.beta,
            E: geom.E,
            Fa: geom.Fa,
            Cd: cd,
            Y: expRes.Y,
            dpOverP1: expRes.dpOverP1,
            ReD: reD,
            rhoF,
            rhoB,
            zF,
            zB,
            wetSteam,
            tSatC,
            dpLossBar,
            qm_kgs,
            qm_kgh,
            qm_th,
            qm_lbh,
            qa_m3h,
            qa_gpm,
            qb_m3h,
            qb_scfm,
            warnings
        };
    }
/* ====================================================================
       8B. KALKULATOR - SKALA SINYAL & KOMPENSASI FLOW UTAMA
       ==================================================================== */
    function calcReadNum(id, fallback) {
        const el = calc$(id);
        if (!el) return fallback;
        const v = calcToNum(el.value);
        return isNaN(v) ? fallback : v;
    }

    function calcReadSensorComp() {
        return { cjc: calcReadNum('cjcTemp', 0), lead: calcReadNum('leadOhm', 0) };
    }

    function isEjxMvActive() {
        return calc$('fm')?.value === 'gs' && calc$('ejxFixedMode')?.value === 'on';
    }

    function isEjxBenchActive() {
        return isEjxMvActive() && calc$('ejxBenchMode')?.value === 'on';
    }

    function isGlobalDpActive() {
        return isFlowMode(calc$('fm')?.value) && calc$('gDpStdMode')?.value === 'on';
    }

    function calcDpUnitToBarFactor(unitStr) {
        const raw = String(unitStr || '').trim();
        if (!raw) return pressureToBar.mbar;
        if (Object.prototype.hasOwnProperty.call(pressureToBar, raw)) return pressureToBar[raw];
        const norm = raw
            .replace(/₂/g, '2')
            .replace(/²/g, '2')
            .replace(/[\/\s·\-]/g, '')
            .toLowerCase();
        const alias = {
            bar: pressureToBar.bar,
            mbar: pressureToBar.mbar,
            kpa: pressureToBar.kPa,
            pa: pressureToBar.Pa,
            mpa: pressureToBar.MPa,
            psi: pressureToBar.psi,
            mmhg: pressureToBar.mmHg,
            torr: pressureToBar.mmHg,
            mmh2o: pressureToBar.mmH2O,
            mmaq: pressureToBar.mmH2O,
            inh2o: pressureToBar.inH2O,
            inwc: pressureToBar.inH2O,
            kgcm2: pressureToBar.kgcm2,
            kgfcm2: pressureToBar.kgcm2,
            atm: pressureToBar.atm
        };
        return alias[norm] || NaN;
    }

    function calcGetDpRange(isBiDir) {
        const dpLrvRaw = calc$('dpLrv') ? calcToNum(calc$('dpLrv').value) : NaN;
        const dpUrvRaw = calc$('dpUrv') ? calcToNum(calc$('dpUrv').value) : NaN;
        const defLrv = isBiDir ? -100 : 0;
        const lrv = !isNaN(dpLrvRaw)
            ? dpLrvRaw
            : (isBiDir && !isNaN(dpUrvRaw) && dpUrvRaw > 0 ? -dpUrvRaw : defLrv);
        const urv = !isNaN(dpUrvRaw) ? dpUrvRaw : 100;
        const hasValid = (!isNaN(dpLrvRaw) || !isNaN(dpUrvRaw)) && urv > lrv;
        const dpUnitVal = calc$('dpUnit') ? calc$('dpUnit').value.trim() : '';
        return {
            hasValid,
            lrv: hasValid ? lrv : defLrv,
            urv: hasValid ? urv : 100,
            unit: dpUnitVal !== '' ? dpUnitVal : 'mbar'
        };
    }

    // Membaca konfigurasi fluida & geometri Global DP (ISO 5167 / Yokogawa / Rosemount)
    function calcReadGlobalDpConfig(fmMode) {
        const fluidKey = calc$('gDpFluid')?.value || (fmMode === 'ol' ? 'diesel' : fmMode === 'gs' ? 'air' : 'custom');
        const lib = FLUID_LIBRARY[fluidKey] || FLUID_LIBRARY.custom;
        let fluidPhase = lib.phase;
        if (fluidPhase === 'auto') {
            fluidPhase = (fmMode === 'ol') ? 'liquid' : (fmMode === 'gs') ? 'gas' : 'gas';
        }
        const elemKey = calc$('gDpElement')?.value || 'orifice_flange';
        const pipeMat = PIPE_MATERIALS[calc$('gDpPipeMat')?.value || 'cs'] || PIPE_MATERIALS.cs;
        const plateMat = PIPE_MATERIALS[calc$('gDpPlateMat')?.value || 'ss316'] || PIPE_MATERIALS.ss316;
        const eosMode = calc$('gDpEosMode')?.value || 'manual';
        const pressType = calc$('gDpPressType')?.value || 'gauge';
        const outType = calc$('gDpOutType')?.value || 'ratio';
        const expEnabled = (calc$('gDpExpOn')?.value || 'on') === 'on';
        const faEnabled = (calc$('gDpFaOn')?.value || 'on') === 'on';
        const vcfMode = calc$('gDpVcfMode')?.value || 'api';

        const mw = calcReadNum('gDpMw', lib.mw || 28.9647);
        const tcK = calcReadNum('gDpTc', lib.tc || 132.53);
        const pcBar = calcReadNum('gDpPc', lib.pc || 37.86);
        const omega = calcReadNum('gDpOmega', lib.omega ?? 0.0335);
        const kappa = calcReadNum('gDpKappa', lib.kappa || 1.40);
        const muCp = calcReadNum('gDpMu', lib.muCp || (fluidPhase === 'liquid' ? 1.0 : 0.015));

        const D0_mm = calcReadNum('gDpPipeD', 102.26);
        const d0_mm = calcReadNum('gDpBoreD', 50.0);
        const cdRaw = calc$('gDpCdOverride') ? calcToNum(calc$('gDpCdOverride').value) : NaN;
        const cdOverride = (!isNaN(cdRaw) && cdRaw > 0) ? cdRaw : NaN;
        const refTempC = calcReadNum('gDpRefTemp', 20);

        const patmBar = Math.max(0.01, calcReadNum('pAtm', STD_PATM_BAR));
        const pBaseBar = calcReadNum('gDpPBase', STD_PATM_BAR);
        const tBaseC = calcReadNum('gDpTBase', 0);
        const zBaseIn = calcReadNum('gDpZBase', 1.0);

        const betaOilRaw = calc$('oilBeta') ? calcToNum(calc$('oilBeta').value) : NaN;
        const betaOil = (!isNaN(betaOilRaw) && betaOilRaw > 0) ? betaOilRaw : (lib.betaOil || 0.00085);

        return {
            fluidKey,
            fluidPhase,
            elemKey,
            D0_mm,
            d0_mm,
            cdOverride,
            alphaPipe: pipeMat.alpha,
            alphaPlate: plateMat.alpha,
            refTempC,
            eosMode,
            pressType,
            outType,
            expEnabled,
            faEnabled,
            vcfMode,
            mw,
            tcK,
            pcBar,
            omega,
            kappa,
            muCp,
            patmBar,
            pBaseBar: pBaseBar > 0 ? pBaseBar : STD_PATM_BAR,
            tBaseC,
            zBaseIn: zBaseIn > 0 ? zBaseIn : 1.0,
            rhoRef: lib.rhoRef || 840,
            tRefC: lib.tRef ?? 15,
            betaOil
        };
    }

    function calcEjxSpOffset() {
        return calcReadNum('ejxSpOffset', 0);
    }

    // Parameter Yokogawa EJX910A Flow Calculation (IM 01C25T01-01EN):
    //   Q = C × Y × Fa × √(ΔP × (T_base/T_act) × (P_act/P_base) × (Z_base/Z_act)) × FlowFix
    // Memisahkan P_base (default 1.01325 bar abs) dari Patm lokal dan mendukung sensor Gauge/Abs.
    function calcGetEjxGasParams(isBiDir, dpActual) {
        const cFixed = calc$('flowCalcFixed') ? calcToNum(calc$('flowCalcFixed').value) : NaN;
        if (isNaN(cFixed) || cFixed <= 0) {
            return { valid: false, reason: 'Enter Flow Calc Fixed > 0' };
        }

        const taR = calcToNum(calc$('ta')?.value);
        if (isNaN(taR)) {
            return { valid: false, reason: 'Enter Actual T (°C)' };
        }
        const tActK = taR + 273.15;
        if (tActK <= 0) {
            return { valid: false, reason: 'Temp must be > -273.15°C' };
        }

        const tBaseR = calc$('ejxBaseTemp') ? calcToNum(calc$('ejxBaseTemp').value) : NaN;
        const tBaseC = isNaN(tBaseR) ? 0 : tBaseR;
        const tBaseK = tBaseC + 273.15;
        if (tBaseK <= 0) {
            return { valid: false, reason: 'Base T must be > -273.15°C' };
        }

        const dpRng = calcGetDpRange(isBiDir);
        const dpBarFactor = calcDpUnitToBarFactor(dpRng.unit);
        const bench = isEjxBenchActive();

        const pAtmR = calc$('pAtm') ? calcToNum(calc$('pAtm').value) : NaN;
        const patmBar = (!isNaN(pAtmR) && pAtmR > 0) ? pAtmR : STD_PATM_BAR;

        // P_base independen dari Patm lokal (default 1.01325 bar abs)
        const pBaseR = calc$('ejxPBase') ? calcToNum(calc$('ejxPBase').value) : NaN;
        const pBaseBar = !isNaN(pBaseR) ? pBaseR : STD_PATM_BAR;
        if (pBaseBar <= 0) {
            return { valid: false, reason: 'Base P must be > 0 bar abs' };
        }
        const pBaseKpa = pBaseBar * 100;

        const ejxPressType = calc$('ejxPressType')?.value || 'gauge';
        let paGauge;
        let pAbsBar;
        let spOffset = 0;
        let dpInBar = 0;

        if (bench) {
            if (isNaN(dpBarFactor) || dpBarFactor <= 0) {
                return { valid: false, reason: 'Invalid DP Unit for Bench P' };
            }
            spOffset = calcEjxSpOffset();
            dpInBar = (typeof dpActual === 'number' && isFinite(dpActual)) ? Math.max(0, dpActual) * dpBarFactor : 0;
            paGauge = spOffset + dpInBar;
            pAbsBar = paGauge + patmBar;
        } else {
            const paIn = calcToNum(calc$('pa')?.value);
            if (isNaN(paIn)) {
                return { valid: false, reason: ejxPressType === 'abs' ? 'Enter Actual P (bar·a)' : 'Enter Actual P (bar·g)' };
            }
            if (ejxPressType === 'abs') {
                pAbsBar = paIn;
                paGauge = pAbsBar - patmBar;
            } else {
                paGauge = paIn;
                pAbsBar = paGauge + patmBar;
            }
        }
        if (pAbsBar <= 0) {
            return { valid: false, reason: 'Abs pressure must be > 0' };
        }

        const advComp = calc$('ejxAdvComp')?.value === 'on';
        const zaR = calc$('za') ? calcToNum(calc$('za').value) : NaN;
        const zbR = calc$('ejxZBase') ? calcToNum(calc$('ejxZBase').value) : NaN;
        // Mode EJX910A Basic tidak memakai input live Actual Z / Base Z (selalu = 1)
        let zAct = (advComp && !isNaN(zaR)) ? zaR : 1;
        let zBase = (advComp && !isNaN(zbR)) ? zbR : 1;
        let yFactor = 1;
        let faFactor = 1;
        let beta = NaN;

        if (advComp) {
            const gCfg = calcReadGlobalDpConfig('gs');
            if (gCfg.eosMode === 'pr_eos') {
                const zAutoF = calcPengRobinsonZ(pAbsBar, taR, gCfg.tcK, gCfg.pcBar, gCfg.omega, true);
                const zAutoB = calcPengRobinsonZ(pBaseBar, tBaseC, gCfg.tcK, gCfg.pcBar, gCfg.omega, true);
                if (isFinite(zAutoF) && zAutoF > 0 && isNaN(zaR)) zAct = zAutoF;
                if (isFinite(zAutoB) && zAutoB > 0 && isNaN(zbR)) zBase = zAutoB;
            }
            const geom = calcIsoGeometry(gCfg.elemKey, gCfg.d0_mm, gCfg.D0_mm, gCfg.alphaPlate, gCfg.alphaPipe, taR, gCfg.refTempC, gCfg.faEnabled);
            if (geom.valid) {
                beta = geom.beta;
                faFactor = geom.Fa;
                if (typeof dpActual === 'number' && isFinite(dpActual) && !isNaN(dpBarFactor)) {
                    const dpBarAbs = Math.abs(dpActual) * dpBarFactor;
                    const expRes = calcIsoExpansionFactor(gCfg.elemKey, geom.beta, gCfg.kappa, dpBarAbs, pAbsBar, gCfg.expEnabled);
                    yFactor = expRes.Y;
                }
            }
        }

        if (zAct <= 0 || zBase <= 0) {
            return { valid: false, reason: 'Z factor must be > 0' };
        }

        let ffFactor = 1;
        if (calc$('ffm')?.value === 'on') {
            const ffcVal = calcToNum(calc$('ffc')?.value);
            const ff = (!isNaN(ffcVal) && ffcVal > 0) ? ffcVal : 100;
            ffFactor = ff / 100;
        }

        return {
            valid: true,
            reason: '',
            cFixed,
            tBaseC,
            tBaseK,
            tActC: taR,
            tActK,
            pBaseKpa,
            pBaseBar,
            paGauge,
            spOffset,
            dpInBar,
            patmBar,
            pAbsBar,
            pressType: ejxPressType,
            zAct,
            zBase,
            yFactor,
            faFactor,
            beta,
            advComp,
            dpRng,
            dpBarFactor,
            bench,
            ffFactor
        };
    }

    // Teks rumus EJX910A dengan angka aktual (dipakai alur PLC dan popup alur konversi)
    function ejxFormulaText(e, isBiDir) {
        const sgn = (isBiDir && e.dpActual < 0) ? '−' : '';
        const dpEff = isBiDir ? Math.abs(e.dpActual) : Math.max(0, e.dpActual);
        const zPart = Math.abs(e.zBase - 1) > 1e-5 ? `${e.zBase.toFixed(4)} ÷ ${e.zAct.toFixed(4)}` : `1 ÷ ${e.zAct.toFixed(4)}`;
        const zExpr = (Math.abs(e.zBase - 1) > 1e-5 || Math.abs(e.zAct - 1) > 1e-5) ? ` × (${zPart})` : '';
        const advTxt = (Math.abs(e.yFactor - 1) > 1e-5 ? ` × Y(${e.yFactor.toFixed(5)})` : '') +
            (Math.abs(e.faFactor - 1) > 1e-5 ? ` × Fa(${e.faFactor.toFixed(5)})` : '');
        const ffTxt = Math.abs(e.ffFactor - 1) > 1e-4 ? ` × ${e.ffFactor.toFixed(4)}` : '';
        return `${sgn}${e.cFixed} × √(${Number(dpEff.toFixed(3))} × (${e.tBaseK.toFixed(2)} ÷ ${e.tActK.toFixed(2)}) × (${e.pAbsBar.toFixed(5)} ÷ ${e.pBaseBar.toFixed(4)})${zExpr})${advTxt}${ffTxt}`;
    }

    // Kompensasi Ratio Dasar (ketika Global ISO 5167 & EJX Fixed tidak aktif)
    function calcGetFlowCompensation(fmMode) {
        let cf = 1;
        let rhoRatio = 1; // ρa / ρd
        const basis = calc$('flowBasis') ? calc$('flowBasis').value : 'mass';
        const vcfMode = calc$('gDpVcfMode')?.value || 'api';
        const pressType = calc$('gDpPressType')?.value || 'gauge';
        const eosMode = calc$('gDpEosMode')?.value || 'manual';

        if (fmMode === 'ol') {
            const tdR = calcToNum(calc$('td').value),
                  taR = calcToNum(calc$('ta').value);
            if (!isNaN(tdR) && !isNaN(taR)) {
                const betaRaw = calc$('oilBeta') ? calcToNum(calc$('oilBeta').value) : NaN;
                const beta = (!isNaN(betaRaw) && betaRaw > 0) ? betaRaw : 0.00085;
                const dT = taR - tdR;
                if (vcfMode === 'api') {
                    rhoRatio *= Math.exp(-beta * dT * (1 + 0.8 * beta * dT));
                } else {
                    const denom = 1 + beta * dT;
                    if (denom <= 0) return { cf: 1, valid: false, reason: 'Invalid Oil β·ΔT' };
                    rhoRatio *= (1 / denom);
                }
            }
        } else if (fmMode === 'gs') {
            const tdR = calcToNum(calc$('td').value),
                  taR = calcToNum(calc$('ta').value),
                  pdR = calcToNum(calc$('pd').value),
                  paR = calcToNum(calc$('pa').value),
                  zdR = calc$('zd') ? calcToNum(calc$('zd').value) : NaN,
                  zaR = calc$('za') ? calcToNum(calc$('za').value) : NaN,
                  pAtmR = calc$('pAtm') ? calcToNum(calc$('pAtm').value) : NaN;

            const patm = (!isNaN(pAtmR) && pAtmR >= 0) ? pAtmR : STD_PATM_BAR;
            let Td = NaN, Ta = NaN, Pd = NaN, Pa = NaN;

            if (!isNaN(tdR) && !isNaN(taR)) {
                Td = tdR + 273.15;
                Ta = taR + 273.15;
                if (Td <= 0 || Ta <= 0) return { cf: 1, valid: false, reason: 'Temp must be > -273.15°C' };
                rhoRatio *= (Td / Ta);
            }
            if (!isNaN(pdR) && !isNaN(paR)) {
                Pd = pressType === 'abs' ? pdR : (pdR + patm);
                Pa = pressType === 'abs' ? paR : (paR + patm);
                if (Pd <= 0 || Pa <= 0) return { cf: 1, valid: false, reason: 'Abs pressure must be > 0' };
                rhoRatio *= (Pa / Pd);
            }
            if (eosMode === 'pr_eos' && !isNaN(Td) && !isNaN(Ta) && !isNaN(Pd) && !isNaN(Pa)) {
                const gCfg = calcReadGlobalDpConfig('gs');
                const zAutoD = isNaN(zdR) ? calcPengRobinsonZ(Pd, tdR, gCfg.tcK, gCfg.pcBar, gCfg.omega, true) : zdR;
                const zAutoA = isNaN(zaR) ? calcPengRobinsonZ(Pa, taR, gCfg.tcK, gCfg.pcBar, gCfg.omega, true) : zaR;
                if (zAutoD > 0 && zAutoA > 0) rhoRatio *= (zAutoD / zAutoA);
            } else if (!isNaN(zdR) || !isNaN(zaR)) {
                const Zd = isNaN(zdR) ? 1 : zdR;
                const Za = isNaN(zaR) ? 1 : zaR;
                if (Zd <= 0 || Za <= 0) return { cf: 1, valid: false, reason: 'Z factor must be > 0' };
                rhoRatio *= (Zd / Za);
            }
        } else if (fmMode === 'dn') {
            const rhoDR = calc$('rhoD') ? calcToNum(calc$('rhoD').value) : NaN,
                  rhoAR = calc$('rhoA') ? calcToNum(calc$('rhoA').value) : NaN;
            if (!isNaN(rhoDR) && !isNaN(rhoAR)) {
                if (rhoDR <= 0 || rhoAR <= 0) return { cf: 1, valid: false, reason: 'Density must be > 0' };
                rhoRatio *= (rhoAR / rhoDR);
            }
        }

        if (fmMode === 'ol' || fmMode === 'gs' || fmMode === 'dn') {
            cf *= (basis === 'vol') ? Math.sqrt(1 / rhoRatio) : Math.sqrt(rhoRatio);
        }

        if (isFlowMode(fmMode) && calc$('ffm').value === 'on') {
            const ffcVal = calcToNum(calc$('ffc').value);
            const ff = (!isNaN(ffcVal) && ffcVal > 0) ? ffcVal : 100;
            cf *= (ff / 100);
        }

        return { cf, valid: true, reason: '' };
    }

    function calcFlowTargetToMA(flowPctSigned, fmMode) {
        const actionMode = (calc$('sm').value === 'ma-rev') ? 'reverse' : 'direct';
        const isBiDir = isFlowMode(fmMode) && calc$('dpDir')?.value === 'bi';
        let u;

        if (!isFlowMode(fmMode)) {
            u = flowPctSigned / 100;
        } else if (!isBiDir) {
            const r = flowPctSigned / 100;
            u = (r >= 0 ? 1 : -1) * r * r;
            const dpRng = calcGetDpRange(false);
            if (dpRng.hasValid && dpRng.urv > 0 && dpRng.lrv !== 0) {
                const dpTarget = u * dpRng.urv;
                u = (dpTarget - dpRng.lrv) / (dpRng.urv - dpRng.lrv);
            }
        } else {
            const flowNorm = flowPctSigned / 100;
            const dpNorm = (flowNorm >= 0 ? 1 : -1) * flowNorm * flowNorm;
            const dpRng = calcGetDpRange(true);
            if (dpRng.hasValid && dpRng.lrv < 0 && dpRng.urv > 0) {
                const dpVal = dpNorm >= 0 ? dpNorm * dpRng.urv : dpNorm * Math.abs(dpRng.lrv);
                u = (dpVal - dpRng.lrv) / (dpRng.urv - dpRng.lrv);
            } else {
                u = (dpNorm + 1) / 2;
            }
        }

        if (actionMode === 'reverse') u = 1 - u;
        return CALC_MA_MIN + u * CALC_MA_SPAN;
    }

    // Pemotongan Low-Flow Cutoff (LFC): mendukung Zero (Rosemount/Yokogawa default) & Linear Slope (Yokogawa EJX)
    function calcApplyLfc(flowPct, dpNorm, lfcRaw, hasLfc, lfcMode) {
        if (!hasLfc) return { flowPct, lfcActive: false };
        const absFlow = Math.abs(flowPct) * 100;
        if (absFlow >= lfcRaw) return { flowPct, lfcActive: false };
        if (lfcMode === 'linear') {
            const c = lfcRaw / 100;
            return { flowPct: dpNorm / c, lfcActive: true };
        }
        return { flowPct: 0, lfcActive: true };
    }

    // Evaluasi Aliran Global ISO 5167 / Rosemount 3051SMV / Yokogawa EJX910A
    function calcComputeGlobalIsoFlow(dpPct, lrv, urv, fmMode, isBiDir) {
        const gCfg = calcReadGlobalDpConfig(fmMode);
        const dpRng = calcGetDpRange(isBiDir);
        const dpBarFactor = calcDpUnitToBarFactor(dpRng.unit);
        if (isNaN(dpBarFactor) || dpBarFactor <= 0) {
            return { valid: false, reason: 'Invalid DP Unit for ISO 5167' };
        }

        const dpActual = dpRng.lrv + dpPct * (dpRng.urv - dpRng.lrv);
        const dpBar = Math.abs(dpActual) * dpBarFactor;
        const dpSign = (isBiDir && dpActual < 0) ? -1 : 1;

        // Hitung dpNorm & flowPct standar untuk progress bar
        let dpNorm;
        if (!isBiDir) {
            dpNorm = (dpRng.hasValid && dpRng.urv > 0 && dpRng.lrv !== 0)
                ? (Math.max(0, dpActual) / dpRng.urv)
                : dpPct;
        } else if (dpRng.hasValid && dpRng.lrv < 0 && dpRng.urv > 0) {
            dpNorm = dpActual >= 0 ? (dpActual / dpRng.urv) : -(Math.abs(dpActual) / Math.abs(dpRng.lrv));
        } else {
            dpNorm = 2 * dpPct - 1;
        }

        // Kondisi Aktual (T_a, P_a, Z_a, ρ_a)
        const taIn = calcToNum(calc$('ta')?.value);
        const taC = !isNaN(taIn) ? taIn : 20;
        const paIn = calcToNum(calc$('pa')?.value);
        let p1Bar = STD_PATM_BAR;
        if (!isNaN(paIn)) {
            p1Bar = gCfg.pressType === 'abs' ? paIn : (paIn + gCfg.patmBar);
        }
        const zaIn = calc$('za') ? calcToNum(calc$('za').value) : NaN;
        const rhoAIn = calc$('rhoA') ? calcToNum(calc$('rhoA').value) : NaN;

        const actSolved = calcSolveIso5167Point({
            dpBar,
            p1BarAbs: p1Bar,
            tempC: taC,
            pBaseBar: gCfg.pBaseBar,
            tBaseC: gCfg.tBaseC,
            zBaseIn: gCfg.zBaseIn,
            elemKey: gCfg.elemKey,
            d0_mm: gCfg.d0_mm,
            D0_mm: gCfg.D0_mm,
            cdOverride: gCfg.cdOverride,
            alphaPlate: gCfg.alphaPlate,
            alphaPipe: gCfg.alphaPipe,
            refTempC: gCfg.refTempC,
            fluidPhase: gCfg.fluidPhase,
            mw: gCfg.mw,
            tcK: gCfg.tcK,
            pcBar: gCfg.pcBar,
            omega: gCfg.omega,
            kappa: gCfg.kappa,
            muCp: gCfg.muCp,
            rhoRef: gCfg.rhoRef,
            tRefC: gCfg.tRefC,
            betaOil: gCfg.betaOil,
            vcfMode: gCfg.vcfMode,
            eosMode: gCfg.eosMode,
            zManual: (fmMode === 'gs' && !isNaN(zaIn)) ? zaIn : NaN,
            rhoManual: (fmMode === 'dn' && !isNaN(rhoAIn)) ? rhoAIn : NaN,
            expEnabled: gCfg.expEnabled,
            faEnabled: gCfg.faEnabled
        });

        if (!actSolved.valid) {
            return { valid: false, reason: actSolved.reason, dpPct, dpNorm, flowPct: 0, isBiDir };
        }

        let ffFactor = 1;
        if (calc$('ffm')?.value === 'on') {
            const ffcVal = calcToNum(calc$('ffc')?.value);
            const ff = (!isNaN(ffcVal) && ffcVal > 0) ? ffcVal : 100;
            ffFactor = ff / 100;
        }

        const lfcRaw = calc$('lfcPct') ? calcToNum(calc$('lfcPct').value) : NaN;
        const hasLfc = !isNaN(lfcRaw) && lfcRaw > 0 && lfcRaw < 100;
        const lfcMode = calc$('gDpLfcMode')?.value || 'zero';

        if (gCfg.outType !== 'ratio') {
            const unitMap = {
                kgh:  { val: actSolved.qm_kgh,  lbl: 'kg/h' },
                th:   { val: actSolved.qm_th,   lbl: 't/h' },
                lbh:  { val: actSolved.qm_lbh,  lbl: 'lb/h' },
                nm3h: { val: actSolved.qb_m3h,  lbl: 'Nm³/h' },
                sm3h: { val: actSolved.qb_m3h,  lbl: 'Sm³/h' },
                scfm: { val: actSolved.qb_scfm, lbl: 'SCFM' },
                m3h:  { val: actSolved.qa_m3h,  lbl: 'm³/h' },
                gpm:  { val: actSolved.qa_gpm,  lbl: 'GPM' }
            };
            const sel = unitMap[gCfg.outType] || unitMap.kgh;

            // Bandingkan terhadap titik DP maksimum (URV) pada kondisi aktual untuk persentase & LFC
            const maxDpBar = Math.max(Math.abs(dpRng.urv), Math.abs(dpRng.lrv)) * dpBarFactor;
            const maxSolved = calcSolveIso5167Point({
                dpBar: maxDpBar,
                p1BarAbs: p1Bar,
                tempC: taC,
                pBaseBar: gCfg.pBaseBar,
                tBaseC: gCfg.tBaseC,
                zBaseIn: gCfg.zBaseIn,
                elemKey: gCfg.elemKey,
                d0_mm: gCfg.d0_mm,
                D0_mm: gCfg.D0_mm,
                cdOverride: gCfg.cdOverride,
                alphaPlate: gCfg.alphaPlate,
                alphaPipe: gCfg.alphaPipe,
                refTempC: gCfg.refTempC,
                fluidPhase: gCfg.fluidPhase,
                mw: gCfg.mw,
                tcK: gCfg.tcK,
                pcBar: gCfg.pcBar,
                omega: gCfg.omega,
                kappa: gCfg.kappa,
                muCp: gCfg.muCp,
                rhoRef: gCfg.rhoRef,
                tRefC: gCfg.tRefC,
                betaOil: gCfg.betaOil,
                vcfMode: gCfg.vcfMode,
                eosMode: gCfg.eosMode,
                zManual: (fmMode === 'gs' && !isNaN(zaIn)) ? zaIn : NaN,
                rhoManual: (fmMode === 'dn' && !isNaN(rhoAIn)) ? rhoAIn : NaN,
                expEnabled: gCfg.expEnabled,
                faEnabled: gCfg.faEnabled
            });
            const maxSelVal = maxSolved.valid ? (unitMap[gCfg.outType] || unitMap.kgh).val : 0;
            let rawFlowPct = maxSelVal > 0 ? dpSign * (sel.val / maxSelVal) : (dpSign * Math.sqrt(Math.abs(dpNorm)));
            const lfcRes = calcApplyLfc(rawFlowPct, dpNorm, lfcRaw, hasLfc, lfcMode);
            let finalQ = dpSign * sel.val * ffFactor;
            if (lfcRes.lfcActive) {
                finalQ = (lfcMode === 'linear' && maxSelVal > 0) ? (lfcRes.flowPct * maxSelVal * ffFactor) : 0;
            }

            return {
                result: finalQ,
                dpPct,
                dpNorm,
                flowPct: lfcRes.flowPct,
                isBiDir,
                cf: ffFactor,
                lfcActive: lfcRes.lfcActive,
                lfcMode,
                valid: true,
                reason: '',
                iso: { ...actSolved, dpActual, dpUnit: dpRng.unit, outLabel: sel.lbl, outType: gCfg.outType, mode: 'abs' }
            };
        }

        // Mode Ratio ISO 5167 (terkompensasi terhadap kondisi desain pada LRV..URV)
        const tdIn = calcToNum(calc$('td')?.value);
        const tdC = !isNaN(tdIn) ? tdIn : taC;
        const pdIn = calcToNum(calc$('pd')?.value);
        let pdBar = p1Bar;
        if (!isNaN(pdIn)) {
            pdBar = gCfg.pressType === 'abs' ? pdIn : (pdIn + gCfg.patmBar);
        }
        const zdIn = calc$('zd') ? calcToNum(calc$('zd').value) : NaN;
        const rhoDIn = calc$('rhoD') ? calcToNum(calc$('rhoD').value) : NaN;
        const dpRefBar = (isBiDir
            ? Math.max(Math.abs(dpRng.urv), Math.abs(dpRng.lrv))
            : Math.max(1e-9, dpRng.urv)) * dpBarFactor;

        const desSolved = calcSolveIso5167Point({
            dpBar: dpRefBar,
            p1BarAbs: pdBar,
            tempC: tdC,
            pBaseBar: gCfg.pBaseBar,
            tBaseC: gCfg.tBaseC,
            zBaseIn: gCfg.zBaseIn,
            elemKey: gCfg.elemKey,
            d0_mm: gCfg.d0_mm,
            D0_mm: gCfg.D0_mm,
            cdOverride: gCfg.cdOverride,
            alphaPlate: gCfg.alphaPlate,
            alphaPipe: gCfg.alphaPipe,
            refTempC: gCfg.refTempC,
            fluidPhase: gCfg.fluidPhase,
            mw: gCfg.mw,
            tcK: gCfg.tcK,
            pcBar: gCfg.pcBar,
            omega: gCfg.omega,
            kappa: gCfg.kappa,
            muCp: gCfg.muCp,
            rhoRef: gCfg.rhoRef,
            tRefC: gCfg.tRefC,
            betaOil: gCfg.betaOil,
            vcfMode: gCfg.vcfMode,
            eosMode: gCfg.eosMode,
            zManual: (fmMode === 'gs' && !isNaN(zdIn)) ? zdIn : NaN,
            rhoManual: (fmMode === 'dn' && !isNaN(rhoDIn)) ? rhoDIn : NaN,
            expEnabled: gCfg.expEnabled,
            faEnabled: gCfg.faEnabled
        });

        if (!desSolved.valid) {
            return { valid: false, reason: 'Design state: ' + desSolved.reason, dpPct, dpNorm, flowPct: 0, isBiDir };
        }

        const basis = calc$('flowBasis') ? calc$('flowBasis').value : 'mass';
        const actQ = basis === 'vol' ? actSolved.qa_m3h : actSolved.qm_kgh;
        const desQ = basis === 'vol' ? desSolved.qa_m3h : desSolved.qm_kgh;
        const ratio = desQ > 0 ? (actQ / desQ) : 0;
        let flowPct = dpSign * ratio;

        const lfcRes = calcApplyLfc(flowPct, dpNorm, lfcRaw, hasLfc, lfcMode);
        flowPct = lfcRes.flowPct;

        const span = urv - lrv;
        let baseFlow;
        if (!isBiDir) {
            baseFlow = lrv + flowPct * span;
        } else if (lrv < 0 && urv > 0) {
            baseFlow = flowPct >= 0 ? flowPct * urv : flowPct * Math.abs(lrv);
        } else {
            baseFlow = (lrv + urv) / 2 + flowPct * (span / 2);
        }

        const compRatio = (desSolved.Cd * desSolved.Y * desSolved.Fa) > 0
            ? (actSolved.Cd * actSolved.Y * actSolved.Fa) / (desSolved.Cd * desSolved.Y * desSolved.Fa)
            : 1;
        const rhoRatio = desSolved.rhoF > 0 ? (actSolved.rhoF / desSolved.rhoF) : 1;
        const totalCf = (basis === 'vol' ? Math.sqrt(1 / rhoRatio) : Math.sqrt(rhoRatio)) * compRatio * ffFactor;

        return {
            result: baseFlow * ffFactor,
            dpPct,
            dpNorm,
            flowPct,
            isBiDir,
            cf: totalCf,
            lfcActive: lfcRes.lfcActive,
            lfcMode,
            valid: true,
            reason: '',
            iso: { ...actSolved, dpActual, dpUnit: dpRng.unit, mode: 'ratio', desCd: desSolved.Cd, desY: desSolved.Y, desRho: desSolved.rhoF }
        };
    }

    function calcComputePV(mA, lrv, urv, fmMode) {
        const actionMode = (calc$('sm').value === 'ma-rev') ? 'reverse' : 'direct';
        const dpPct = actionMode === 'reverse' ? (CALC_MA_MAX - mA) / CALC_MA_SPAN : (mA - CALC_MA_MIN) / CALC_MA_SPAN;
        const span = urv - lrv;

        if (fmMode === 'ln') {
            return { result: lrv + dpPct * span, dpPct, dpNorm: dpPct, flowPct: dpPct, isBiDir: false, cf: 1, lfcActive: false, valid: true, reason: '' };
        }

        const isBiDir = calc$('dpDir')?.value === 'bi';
        const lfcRaw = calc$('lfcPct') ? calcToNum(calc$('lfcPct').value) : NaN;
        const hasLfc = !isNaN(lfcRaw) && lfcRaw > 0 && lfcRaw < 100;
        const lfcMode = calc$('gDpLfcMode')?.value || 'zero';

        // 1. Mode Yokogawa EJX910A Multivariable Fixed Constant
        if (fmMode === 'gs' && isEjxMvActive()) {
            const dpRng = calcGetDpRange(isBiDir);
            const dpActual = dpRng.lrv + dpPct * (dpRng.urv - dpRng.lrv);
            const ejx = calcGetEjxGasParams(isBiDir, dpActual);

            let dpNorm;
            let flowPct;
            if (!isBiDir) {
                dpNorm = (dpRng.hasValid && dpRng.urv > 0 && dpRng.lrv !== 0)
                    ? (Math.max(0, dpActual) / dpRng.urv)
                    : dpPct;
                flowPct = Math.sqrt(Math.max(0, dpNorm));
            } else {
                if (dpRng.hasValid && dpRng.lrv < 0 && dpRng.urv > 0) {
                    dpNorm = dpActual >= 0 ? (dpActual / dpRng.urv) : -(Math.abs(dpActual) / Math.abs(dpRng.lrv));
                } else {
                    dpNorm = 2 * dpPct - 1;
                }
                flowPct = (dpNorm >= 0 ? 1 : -1) * Math.sqrt(Math.abs(dpNorm));
            }

            const lfcRes = calcApplyLfc(flowPct, dpNorm, lfcRaw, hasLfc, lfcMode);
            flowPct = lfcRes.flowPct;

            if (!ejx.valid) {
                return {
                    result: NaN,
                    dpPct,
                    dpNorm,
                    flowPct,
                    isBiDir,
                    cf: 1,
                    lfcActive: lfcRes.lfcActive,
                    valid: false,
                    reason: ejx.reason,
                    ejx: null
                };
            }

            let qResult = 0;
            if (!lfcRes.lfcActive || lfcMode === 'linear') {
                const dpEff = isBiDir ? Math.abs(dpActual) : Math.max(0, dpActual);
                const qSign = (isBiDir && dpActual < 0) ? -1 : 1;
                const rawQ = qSign * ejx.cFixed * ejx.yFactor * ejx.faFactor * Math.sqrt(
                    dpEff * (ejx.tBaseK / ejx.tActK) * (ejx.pAbsBar / ejx.pBaseBar) * (ejx.zBase / ejx.zAct)
                ) * ejx.ffFactor;

                if (lfcRes.lfcActive && lfcMode === 'linear' && Math.abs(dpNorm) > 1e-12) {
                    const sqrtIdeal = Math.sqrt(Math.abs(dpNorm));
                    qResult = rawQ * (Math.abs(flowPct) / sqrtIdeal);
                } else if (!lfcRes.lfcActive) {
                    qResult = rawQ;
                }
            }

            return {
                result: qResult,
                dpPct,
                dpNorm,
                flowPct,
                isBiDir,
                cf: ejx.ffFactor * ejx.yFactor * ejx.faFactor,
                lfcActive: lfcRes.lfcActive,
                lfcMode,
                valid: true,
                reason: '',
                ejx: {
                    cFixed: ejx.cFixed,
                    dpActual,
                    dpUnit: dpRng.unit,
                    tBaseC: ejx.tBaseC,
                    tBaseK: ejx.tBaseK,
                    tActC: ejx.tActC,
                    tActK: ejx.tActK,
                    pBaseKpa: ejx.pBaseKpa,
                    pBaseBar: ejx.pBaseBar,
                    paGauge: ejx.paGauge,
                    spOffset: ejx.spOffset,
                    dpInBar: ejx.dpInBar,
                    patmBar: ejx.patmBar,
                    pAbsBar: ejx.pAbsBar,
                    pressType: ejx.pressType,
                    zAct: ejx.zAct,
                    zBase: ejx.zBase,
                    yFactor: ejx.yFactor,
                    faFactor: ejx.faFactor,
                    ffFactor: ejx.ffFactor,
                    bench: ejx.bench
                }
            };
        }

        // 2. Mode Global ISO 5167 / ASME MFC-3M / Rosemount 3051SMV / Yokogawa Multivariable
        if (isGlobalDpActive()) {
            return calcComputeGlobalIsoFlow(dpPct, lrv, urv, fmMode, isBiDir);
        }

        // 3. Mode Kompensasi Ratio Standar (DP / Oil / Gas-Steam / Density)
        const comp = calcGetFlowCompensation(fmMode);
        const dpRng = calcGetDpRange(isBiDir);

        if (!isBiDir) {
            const dpActual = dpRng.lrv + dpPct * (dpRng.urv - dpRng.lrv);
            const dpNorm = (dpRng.hasValid && dpRng.urv > 0 && dpRng.lrv !== 0)
                ? (Math.max(0, dpActual) / dpRng.urv)
                : dpPct;
            let flowPct = Math.sqrt(Math.max(0, dpNorm));
            const lfcRes = calcApplyLfc(flowPct, dpNorm, lfcRaw, hasLfc, lfcMode);
            flowPct = lfcRes.flowPct;
            const baseFlow = lrv + flowPct * span;
            return {
                result: comp.valid ? baseFlow * comp.cf : NaN,
                dpPct,
                dpNorm,
                flowPct,
                isBiDir: false,
                cf: comp.cf,
                lfcActive: lfcRes.lfcActive,
                lfcMode,
                valid: comp.valid,
                reason: comp.reason
            };
        }

        let dpNorm;
        if (dpRng.hasValid && dpRng.lrv < 0 && dpRng.urv > 0) {
            const dpVal = dpRng.lrv + dpPct * (dpRng.urv - dpRng.lrv);
            dpNorm = dpVal >= 0 ? (dpVal / dpRng.urv) : -(Math.abs(dpVal) / Math.abs(dpRng.lrv));
        } else {
            dpNorm = 2 * dpPct - 1;
        }

        let flowPct = (dpNorm >= 0 ? 1 : -1) * Math.sqrt(Math.abs(dpNorm));
        const lfcRes = calcApplyLfc(flowPct, dpNorm, lfcRaw, hasLfc, lfcMode);
        flowPct = lfcRes.flowPct;

        let baseFlow;
        if (lrv < 0 && urv > 0) {
            baseFlow = flowPct >= 0 ? flowPct * urv : flowPct * Math.abs(lrv);
        } else {
            const mid = (lrv + urv) / 2;
            const halfSpan = span / 2;
            baseFlow = mid + flowPct * halfSpan;
        }

        return {
            result: comp.valid ? baseFlow * comp.cf : NaN,
            dpPct,
            dpNorm,
            flowPct,
            isBiDir: true,
            cf: comp.cf,
            lfcActive: lfcRes.lfcActive,
            lfcMode,
            valid: comp.valid,
            reason: comp.reason
        };
    }

    // Solver numerik terjaga (Bisection + Secant) untuk inversi exact PV -> mA pada model non-linear
    function calcInvertByRootFind(targetPv, lrv, urv, fmMode) {
        const evalErr = mA => {
            const d = calcComputePV(mA, lrv, urv, fmMode);
            return d && d.valid && isFinite(d.result) ? (d.result - targetPv) : NaN;
        };

        let lo = 2.5, hi = 22.5;
        let fLo = evalErr(lo), fHi = evalErr(hi);
        if (isNaN(fLo) || isNaN(fHi)) return NaN;

        // Untuk mode reverse, fungsi monoton turun; balik tanda agar seragam
        const dirSign = fHi >= fLo ? 1 : -1;
        fLo *= dirSign;
        fHi *= dirSign;

        if (fLo >= 0) return lo;
        if (fHi <= 0) return hi;

        // Pastikan titik batas LFC (di sekitar 4 mA / 12 mA) tetap terdeteksi akurat
        for (let iter = 0; iter < 54; iter++) {
            const mid = 0.5 * (lo + hi);
            const fMidRaw = evalErr(mid);
            if (isNaN(fMidRaw)) return mid;
            const fMid = fMidRaw * dirSign;
            if (Math.abs(fMid) < 1e-9 || (hi - lo) < 1e-8) return mid;
            if (fMid < 0) lo = mid; else hi = mid;
        }
        return 0.5 * (lo + hi);
    }

    function calcInvertPVtoMA(pv, lrv, urv, fmMode) {
        if (isNaN(pv)) return NaN;
        const actionMode = (calc$('sm').value === 'ma-rev') ? 'reverse' : 'direct';
        const isBiDir = isFlowMode(fmMode) && calc$('dpDir')?.value === 'bi';
        const lfcRaw = calc$('lfcPct') ? calcToNum(calc$('lfcPct').value) : NaN;
        const hasLfc = !isNaN(lfcRaw) && lfcRaw > 0 && lfcRaw < 100;
        const lfcLinear = hasLfc && (calc$('gDpLfcMode')?.value || 'zero') === 'linear';

        // Gunakan solver numerik terhadap model penuh bila fitur non-linear (ISO 5167 / Y / Fa / Linear LFC) aktif
        if (fmMode !== 'ln' && (isGlobalDpActive() || (isEjxMvActive() && calc$('ejxAdvComp')?.value === 'on') || lfcLinear)) {
            return calcInvertByRootFind(pv, lrv, urv, fmMode);
        }

        if (fmMode === 'gs' && isEjxMvActive()) {
            const ejx = calcGetEjxGasParams(isBiDir);
            if (!ejx.valid) return NaN;
            const dpSpan = ejx.dpRng.urv - ejx.dpRng.lrv;
            if (!(dpSpan > 0)) return NaN;

            // Q^2 = G * ΔP * P_abs, dengan G = C^2 * (T_base/T_act) * (Z_base/Z_act) / P_base
            const qBase = pv / (ejx.ffFactor * ejx.yFactor * ejx.faFactor);
            const sign = qBase >= 0 ? 1 : -1;
            const q2 = qBase * qBase;
            const G = ejx.cFixed * ejx.cFixed * (ejx.tBaseK / ejx.tActK) * (ejx.zBase / ejx.zAct) / ejx.pBaseBar;
            let dpVal;
            if (!ejx.bench) {
                dpVal = sign * q2 / (G * ejx.pAbsBar);
            } else if (sign > 0) {
                const a = G * ejx.dpBarFactor, b = G * (ejx.patmBar + ejx.spOffset);
                const den = b + Math.sqrt(b * b + 4 * a * q2);
                if (!(den > 0)) return NaN;
                dpVal = 2 * q2 / den;
            } else {
                const pBench = ejx.patmBar + ejx.spOffset;
                if (!(pBench > 0)) return NaN;
                dpVal = -q2 / (G * pBench);
            }
            if (!isFinite(dpVal)) return NaN;

            let rawPct = (dpVal - ejx.dpRng.lrv) / dpSpan;
            if (actionMode === 'reverse') rawPct = 1 - rawPct;
            return calcClamp(CALC_MA_MIN + rawPct * CALC_MA_SPAN, 2.5, 22.5);
        }

        const span = urv - lrv;
        if (isNaN(span) || span <= 0) return NaN;
        let rawPct;
        const dpRng = calcGetDpRange(isBiDir);

        if (fmMode === 'ln') {
            rawPct = (pv - lrv) / span;
        } else if (!isBiDir) {
            const comp = calcGetFlowCompensation(fmMode);
            if (!comp.valid || comp.cf === 0) return NaN;
            const baseFlow = pv / comp.cf;
            const flowRatio = (baseFlow - lrv) / span;
            const sign = flowRatio >= 0 ? 1 : -1;
            const dpNorm = sign * flowRatio * flowRatio;
            if (dpRng.hasValid && dpRng.urv > 0 && dpRng.lrv !== 0) {
                const dpVal = dpNorm * dpRng.urv;
                rawPct = (dpVal - dpRng.lrv) / (dpRng.urv - dpRng.lrv);
            } else {
                rawPct = dpNorm;
            }
        } else {
            const comp = calcGetFlowCompensation(fmMode);
            if (!comp.valid || comp.cf === 0) return NaN;
            const baseFlow = pv / comp.cf;
            let flowNorm;
            if (lrv < 0 && urv > 0) {
                flowNorm = baseFlow >= 0 ? (baseFlow / urv) : (baseFlow / Math.abs(lrv));
            } else {
                const mid = (lrv + urv) / 2;
                const halfSpan = span / 2;
                flowNorm = (baseFlow - mid) / halfSpan;
            }
            const dpNorm = (flowNorm >= 0 ? 1 : -1) * flowNorm * flowNorm;
            if (dpRng.hasValid && dpRng.lrv < 0 && dpRng.urv > 0) {
                const dpVal = dpNorm >= 0 ? dpNorm * dpRng.urv : dpNorm * Math.abs(dpRng.lrv);
                rawPct = (dpVal - dpRng.lrv) / (dpRng.urv - dpRng.lrv);
            } else {
                rawPct = (dpNorm + 1) / 2;
            }
        }

        if (actionMode === 'reverse') rawPct = 1 - rawPct;
        return calcClamp(CALC_MA_MIN + rawPct * CALC_MA_SPAN, 2.5, 22.5);
    }


    /* ====================================================================
       9. KALKULATOR - DAMPING (satu-satunya tempat, berlaku di semua mode sensor)
       ==================================================================== */
    // Filter low-pass orde satu:  output += (1 - e^(-dt/tau)) * (input - output)
    // Semua logika damping ada di sini. Variabelnya tertutup, bagian lain
    // cukup memanggil calcDamping.<fungsi>.
    const calcDamping = (() => {
        const SETTLED_MA = 0.0005;  // selisih sekecil ini dianggap sudah sampai
        const MAX_STEP_SEC = 0.1;   // batas dt, mis. setelah tab lama tidak aktif

        let value = CALC_MA_MIN;    // keluaran filter (mA)
        let frame = null;           // requestAnimationFrame yang sedang berjalan
        let lastTime = 0;

        const readInput = () => calcToNum(calcEl.mi.value);
        const readTau = () => calcToNum(calc$('damping').value);
        const isEnabled = () => calc$('dampingMode').value === 'on';

        function stop() {
            if (frame !== null) cancelAnimationFrame(frame);
            frame = null;
        }

        function settle(target) {
            stop();
            if (!isNaN(target)) value = target;
            calcEl.dampedDisplay.textContent = '';
            calcScheduleUpdate();
        }

        function isDone(target, tau) {
            return isNaN(target) || !(tau > 0) || Math.abs(target - value) < SETTLED_MA;
        }

        function step(now) {
            const target = readInput();
            const tau = readTau();
            if (isNaN(target) || !(tau > 0)) return settle(target);

            const dt = Math.min((now - lastTime) / 1000, MAX_STEP_SEC);
            lastTime = now;
            value += (1 - Math.exp(-dt / tau)) * (target - value);
            if (isDone(target, tau)) return settle(target);

            calcEl.dampedDisplay.textContent = `Damped: ${value.toFixed(3)} → ${target.toFixed(3)} mA`;
            calcScheduleUpdate();
            frame = requestAnimationFrame(step);
        }

        function start() {
            stop();
            const target = readInput();
            if (isDone(target, readTau())) return settle(target);
            lastTime = performance.now();
            frame = requestAnimationFrame(step);
        }

        function refresh() {
            if (isEnabled()) start();
            else calcScheduleUpdate();
        }

        function syncPanel() {
            setPanelOpen('dampingContent', 'dampingToggle', 'dampingToggleLabel', isEnabled());
        }

        function applyMode() {
            syncPanel();
            if (isEnabled()) start();
            else settle(readInput());
        }

        function current() {
            const input = readInput();
            if (isNaN(input)) return NaN;
            if (!isEnabled() || !(readTau() > 0)) value = input;
            return value;
        }

        function seed(mA) {
            if (!isNaN(mA)) value = mA;
        }

        function reset() {
            stop();
            value = CALC_MA_MIN;
            calc$('damping').value = '0';
            calc$('dampingMode').value = 'off';
            calcEl.dampedDisplay.textContent = '';
            syncPanel();
        }

        return Object.freeze({ start, stop, refresh, applyMode, current, seed, reset });
    })();

    // Nama yang dipakai index.html / script lain
    function calcStartDampingLoop() { calcDamping.start(); }
    function calcStopDampingLoop() { calcDamping.stop(); }
    function calcResetDamping() { calcDamping.applyMode(); }

    function toggleDampingPanel() {
        vibrate(15);
        const mode = calc$('dampingMode');
        mode.value = mode.value === 'on' ? 'off' : 'on';
        calcDamping.applyMode();
        calcSaveStateDebounced();
    }
/* ====================================================================
       10. KALKULATOR - TAMPILAN HASIL
       ==================================================================== */
    function isAbsPhysicsFlowActive() {
        const fm = calc$('fm')?.value;
        if (!isFlowMode(fm)) return false;
        if (isEjxMvActive()) return true;
        return isGlobalDpActive() && (calc$('gDpOutType')?.value || 'ratio') !== 'ratio';
    }

    function calcActiveFlowUnit() {
        if (isFlowMode(calc$('fm')?.value) && isGlobalDpActive()) {
            const ot = calc$('gDpOutType')?.value || 'ratio';
            const map = {
                kgh: 'kg/h', th: 't/h', lbh: 'lb/h',
                nm3h: 'Nm³/h', sm3h: 'Sm³/h', scfm: 'SCFM',
                m3h: 'm³/h', gpm: 'GPM'
            };
            if (ot !== 'ratio' && map[ot]) return map[ot];
        }
        return calc$('unit')?.value || 'Unit';
    }

    function calcResetDisplayColors() {
        calcEl.mi.style.borderColor = '';
        calcEl.mi.style.color = '';
        calcEl.pvVal.style.color = 'var(--green)';
    }

    function calcResetNamurState() {
        calcResetDisplayColors();
        calcEl.mi.placeholder = '4.000';
        calcSetLED('normal');
    }

    function calcScheduleUpdate() {
        if (calcUpdatePending) return;
        calcUpdatePending = true;
        requestAnimationFrame(() => {
            calcUpdatePending = false;
            calcUpd();
        });
    }

    function calcNamurStatus(mA) {
        if (isNaN(mA)) return { status: 'fault', color: 'var(--red)' };
        if (mA <= CALC_NAMUR.faultLow) return { status: 'fault', color: 'var(--red)' };
        if (mA > CALC_NAMUR.faultLow && mA < CALC_NAMUR.low) return { status: 'low', color: 'var(--yellow)' };
        if (mA >= CALC_NAMUR.low && mA <= CALC_NAMUR.high) return { status: 'normal', color: 'var(--green)' };
        if (mA > CALC_NAMUR.high && mA < CALC_NAMUR.faultHigh) return { status: 'high', color: 'var(--orange)' };
        return { status: 'fault', color: 'var(--red)' };
    }

    function calcSetLED(status) {
        calcEl.namurLed.className = 'calc-sim-led ' + status;
    }

    function calcClearPctButtons() {
        document.querySelectorAll('#tab-calc .calc-btn-pct').forEach(b => b.classList.remove('active'));
    }

    function calcRawUnit(mode) {
        return mode === 'pt' ? 'Ω' : isTcMode(mode) ? 'mV' : '';
    }

    function calcSetBarSpan(barEl, signedRatio, isBiDir) {
        if (!barEl) return;
        if (!isBiDir) {
            barEl.style.marginLeft = '0%';
            barEl.style.width = (calcClamp(signedRatio, 0, 1) * 100) + '%';
            return;
        }
        const r = calcClamp(signedRatio, -1, 1);
        if (r >= 0) {
            barEl.style.marginLeft = '50%';
            barEl.style.width = (r * 50) + '%';
        } else {
            barEl.style.marginLeft = (50 + r * 50) + '%';
            barEl.style.width = (Math.abs(r) * 50) + '%';
        }
    }

    function calcResetProgressBars() {
        ['progressBar', 'dpProgressBar', 'flowProgressBar'].forEach(id => {
            const bar = calc$(id);
            if (bar) {
                bar.style.marginLeft = '0%';
                bar.style.width = '0%';
            }
        });
        ['dpPctDisplay', 'flowPctDisplay'].forEach(id => {
            const el = calc$(id);
            if (el) el.textContent = '0%';
        });
    }

    function calcHideDpInfo() {
        if (calc$('dpInfoLine')) calc$('dpInfoLine').style.display = 'none';
        calcHideAoFlow();
    }

    function calcHideAoFlow() {
        if (calc$('aoFlowLine')) calc$('aoFlowLine').style.display = 'none';
    }

    // AO Flow (mA): arus output analog linear terhadap PV akhir (untuk dicocokkan dengan multimeter)
    function calcUpdateAoFlow(finalPV, lrv, urv, fmMode) {
        const line = calc$('aoFlowLine');
        if (!line) return;
        const showAo = fmMode === 'gs' || (isFlowMode(fmMode) && isGlobalDpActive());
        if (!showAo || !isFinite(finalPV) || isNaN(lrv) || isNaN(urv) || !(urv > lrv)) {
            line.style.display = 'none';
            return;
        }
        const aoFlowMa = CALC_MA_MIN + ((finalPV - lrv) / (urv - lrv)) * CALC_MA_SPAN;
        if (calc$('aoFlowVal')) calc$('aoFlowVal').textContent = aoFlowMa.toFixed(3);
        line.style.display = 'block';
    }

    function calcClearPlcRange() {
        if (calc$('plcRangeDisplay')) calc$('plcRangeDisplay').innerText = '';
    }

    function calcUpdateGlobalDiagnostics(pvData) {
        const box = calc$('gDpDiagBox');
        if (!box) return;
        if (!pvData || !pvData.valid || !pvData.iso) {
            box.style.display = 'none';
            box.innerHTML = '';
            return;
        }
        const iso = pvData.iso;
        const dpLossTxt = iso.dpLossBar > 0
            ? (iso.dpLossBar >= 0.1 ? iso.dpLossBar.toFixed(4) + ' bar' : (iso.dpLossBar * 1000).toFixed(2) + ' mbar')
            : '0.00 mbar';
        const warnHtml = iso.warnings && iso.warnings.length
            ? `<div class="gdp-warn">${iso.warnings.map(w => '⚠ ' + escapeHtml(w)).join('<br>')}</div>`
            : '';

        box.style.display = 'block';
        box.innerHTML =
            `<div class="gdp-diag-grid">` +
                `<div><span>β Ratio</span><b>${iso.beta.toFixed(4)}</b></div>` +
                `<div><span>Vel. App E</span><b>${iso.E.toFixed(4)}</b></div>` +
                `<div><span>Cd (ISO)</span><b>${iso.Cd.toFixed(5)}</b></div>` +
                `<div><span>Exp. Y</span><b>${iso.Y.toFixed(5)}</b></div>` +
                `<div><span>Fa (Therm)</span><b>${iso.Fa.toFixed(5)}</b></div>` +
                `<div><span>ReD</span><b>${iso.ReD >= 1e5 ? iso.ReD.toExponential(2) : Math.round(iso.ReD).toLocaleString()}</b></div>` +
                `<div><span>Zf / Zb</span><b>${iso.zF.toFixed(4)} / ${iso.zB.toFixed(4)}</b></div>` +
                `<div><span>ρf (kg/m³)</span><b>${iso.rhoF.toFixed(3)}</b></div>` +
                `<div><span>Loss Δϖ</span><b>${dpLossTxt}</b></div>` +
            `</div>${warnHtml}`;
    }

    function calcUpdateNamurUI(mA, namurResult) {
        calcResetDisplayColors();
        calcSetLED(namurResult.status);
        if (namurResult.status === 'fault') {
            calcEl.mi.style.borderColor = 'var(--red)';
            calcEl.mi.style.color = 'var(--red)';
            calcEl.pvVal.innerText = mA <= CALC_NAMUR.faultLow ? 'UNDER RANGE' : 'OVER RANGE';
            calcEl.pvVal.style.color = 'var(--red)';
            calcEl.pvUnit.innerText = '';
            calcEl.pr.innerText = '---';
            calcEl.tb.innerHTML = '';
            calcEl.pctDisplay.innerText = 'Signal outside NAMUR NE43';
            calcClearPlcRange();
            calcHideDpInfo();
            calcUpdateGlobalDiagnostics(null);
            calcResetProgressBars();
            updateStickyPvHud();
            return true;
        }
        if (namurResult.status === 'low') {
            calcEl.mi.style.borderColor = 'var(--yellow)';
            calcEl.mi.style.color = 'var(--yellow)';
            calcEl.pvVal.style.color = 'var(--yellow)';
        } else if (namurResult.status === 'high') {
            calcEl.mi.style.borderColor = 'var(--orange)';
            calcEl.mi.style.color = 'var(--orange)';
            calcEl.pvVal.style.color = 'var(--orange)';
        } else {
            calcEl.pvVal.style.color = 'var(--green)';
        }
        return false;
    }

    /* ============ FINAL PV ============ */
    function calcUpdateFinalPV(mA, lrv, urv, unit, fmMode) {
        const pvData = calcComputePV(mA, lrv, urv, fmMode);
        if (!pvData.valid) {
            calcEl.pvVal.innerText = 'COMP ERR';
            calcEl.pvVal.style.color = 'var(--red)';
            calcEl.pvUnit.innerText = '';
            calcEl.pctDisplay.textContent = pvData.reason;
            calcHideDpInfo();
            calcUpdateGlobalDiagnostics(null);
            calcResetProgressBars();
            return pvData.dpPct;
        }

        const dispUnit = (pvData.iso && pvData.iso.mode === 'abs') ? pvData.iso.outLabel : unit;
        calcEl.pvVal.innerText = pvData.result.toFixed(2);
        calcEl.pvUnit.innerText = dispUnit;

        const progressLinear = document.getElementById('progressLinear');
        const progressFlow = document.getElementById('progressFlow');
        const clampedPct = Math.max(0, Math.min(1, pvData.dpPct));
        const rawPct = pvData.dpPct;

        if (isFlowMode(fmMode)) {
            if (progressLinear) progressLinear.style.display = 'none';
            if (progressFlow) progressFlow.style.display = 'block';

            const dpBar = document.getElementById('dpProgressBar');
            const flowBar = document.getElementById('flowProgressBar');
            const dpPctEl = document.getElementById('dpPctDisplay');
            const flowPctEl = document.getElementById('flowPctDisplay');
            const lfcTag = pvData.lfcActive ? (pvData.lfcMode === 'linear' ? ' (LFC-Lin)' : ' (LFC)') : '';

            if (pvData.isBiDir) {
                const dpShown = calcClamp(pvData.dpNorm, -1, 1) * 100;
                const flwShown = calcClamp(pvData.flowPct, -1, 1) * 100;
                calcSetBarSpan(dpBar, pvData.dpNorm, true);
                calcSetBarSpan(flowBar, pvData.flowPct, true);
                if (dpPctEl) dpPctEl.textContent = (dpShown > 0 ? '+' : '') + dpShown.toFixed(0) + '%';
                if (flowPctEl) flowPctEl.textContent = (flwShown > 0 ? '+' : '') + flwShown.toFixed(0) + '%';
                calcEl.pctDisplay.textContent =
                    'DP: ' + (pvData.dpNorm > 0 ? '+' : '') + (pvData.dpNorm * 100).toFixed(1) + '% | ' +
                    'Flow: ' + (pvData.flowPct > 0 ? '+' : '') + (pvData.flowPct * 100).toFixed(1) + '%' + lfcTag;
            } else {
                const flowPctVal = Math.max(0, Math.min(1, pvData.flowPct));
                calcSetBarSpan(dpBar, clampedPct, false);
                calcSetBarSpan(flowBar, flowPctVal, false);
                if (dpPctEl) dpPctEl.textContent = (clampedPct * 100).toFixed(0) + '%';
                if (flowPctEl) flowPctEl.textContent = (flowPctVal * 100).toFixed(0) + '%';
                calcEl.pctDisplay.textContent =
                    'DP: ' + (rawPct * 100).toFixed(1) + '% | Flow: ' + (pvData.flowPct * 100).toFixed(1) + '%' + lfcTag;
            }
        } else {
            if (progressLinear) progressLinear.style.display = 'block';
            if (progressFlow) progressFlow.style.display = 'none';

            const bar = document.getElementById('progressBar');
            calcSetBarSpan(bar, clampedPct, false);
            calcEl.pctDisplay.textContent = (rawPct * 100).toFixed(1) + '%';
        }

        calcUpdateAoFlow(pvData.result, lrv, urv, fmMode);
        calcUpdateGlobalDiagnostics(pvData);

        const dpShowMode = calc$('dpShowMode') ? calc$('dpShowMode').value : 'off';
        if (fmMode !== 'ln' && dpShowMode === 'on') {
            const dpRng = calcGetDpRange(pvData.isBiDir);
            const dpActualInfo = dpRng.lrv + pvData.dpPct * (dpRng.urv - dpRng.lrv);
            if (calc$('dpInfoLine')) calc$('dpInfoLine').style.display = 'block';
            if (calc$('dpVal')) calc$('dpVal').innerText = dpActualInfo.toFixed(2);
            if (calc$('dpUnitDisplay')) calc$('dpUnitDisplay').innerText = dpRng.unit;
            if (calc$('cfInfoText')) {
                if (pvData.ejx) {
                    const e = pvData.ejx;
                    const yNote = Math.abs(e.yFactor - 1) > 1e-5 ? ' · Y:' + e.yFactor.toFixed(4) : '';
                    const zNote = Math.abs(e.zAct - 1) > 1e-4 ? ' · Zf:' + e.zAct.toFixed(4) : '';
                    const ffNote = Math.abs(e.ffFactor - 1) > 1e-4 ? ' · FF:×' + e.ffFactor.toFixed(4) : '';
                    calc$('cfInfoText').innerText = '(EJX-MV C:' + e.cFixed + yNote + zNote + ffNote + (pvData.lfcActive ? ' · LFC' : '') + ')';
                } else if (pvData.iso) {
                    const iso = pvData.iso;
                    calc$('cfInfoText').innerText = `(ISO 5167 Cd:${iso.Cd.toFixed(4)} · Y:${iso.Y.toFixed(4)} · ρ:${iso.rhoF.toFixed(3)} · Re:${Math.round(iso.ReD).toLocaleString()}${pvData.lfcActive ? ' · LFC' : ''})`;
                } else {
                    calc$('cfInfoText').innerText = '(CF: ×' + pvData.cf.toFixed(4) + (pvData.lfcActive ? ' · LFC' : '') + ')';
                }
            }
        } else {
            if (calc$('dpInfoLine')) calc$('dpInfoLine').style.display = 'none';
        }

        return pvData.dpPct;
    }

    function calcUpdatePLCRegister(pctElecUncapped) {
        const pbVal = calc$('pb').value;
        const plcRangeEl = document.getElementById('plcRangeDisplay');

        if (pbVal !== 'hi') {
            let reg;
            let rangeText = '';
            let step1 = '';
            const isSiemens = pbVal === '27648';
            const usedPct = isSiemens
                ? calcClamp(pctElecUncapped, CALC_SIEMENS_UNDER / CALC_SIEMENS_MAX, CALC_SIEMENS_OVER / CALC_SIEMENS_MAX)
                : calcClamp(pctElecUncapped, 0, 1);
            const pctText = (usedPct * 100).toFixed(2) + '%';
            const elecPctText = (pctElecUncapped * 100).toFixed(2) + '%';
            const mAVal = CALC_MA_MIN + pctElecUncapped * CALC_MA_SPAN;
            let clampTag = usedPct !== pctElecUncapped ? ' (clamp)' : '';
            if (isSiemens && usedPct < 0) clampTag += ' (under-range)';
            if (isSiemens && usedPct > 1) clampTag += ' (over-range)';

            if (pbVal === 'abraw') {
                const spanRaw = CALC_AB_RAW_HIGH - CALC_AB_RAW_LOW;
                reg = Math.round(CALC_AB_RAW_LOW + usedPct * spanRaw);
                rangeText = 'Range: ' + CALC_AB_RAW_LOW.toLocaleString() + ' - ' + CALC_AB_RAW_HIGH.toLocaleString() + ' (AB Raw)';
                step1 = `CNT: (${reg.toLocaleString()} - ${CALC_AB_RAW_LOW.toLocaleString()}) ÷ ${spanRaw.toLocaleString()} = ${pctText}${clampTag}`;
            } else {
                const maxReg = pbVal === '27648' ? CALC_SIEMENS_MAX : pbVal === '32767' ? CALC_AB_MAX : CALC_MITSUBISHI_MAX;
                const plcName = pbVal === '27648' ? 'Siemens S7' : pbVal === '32767' ? 'Allen Bradley' : 'Mitsubishi FX';
                reg = Math.round(usedPct * maxReg);
                rangeText = 'Range: 0 - ' + maxReg.toLocaleString() + ' (' + plcName + ')';
                step1 = `CNT: ${reg.toLocaleString()} ÷ ${maxReg.toLocaleString()} = ${pctText}${clampTag}`;
            }

            const maSpanExpr = fmtSignedTerm(mAVal - CALC_MA_MIN, 3);
            const step2 = `mA: 4 + (${elecPctText} × ${CALC_MA_SPAN}) = 4 ${maSpanExpr} = ${mAVal.toFixed(3)} mA`;

            let step3 = '';
            const lrv = calcToNum(calc$('lrv').value);
            const urv = calcToNum(calc$('urv').value);
            const unit = calcActiveFlowUnit();
            const fmMode = calc$('fm').value;
            const absPhysics = isAbsPhysicsFlowActive();
            if (absPhysics || (!isNaN(lrv) && !isNaN(urv) && urv > lrv)) {
                const pvData = calcComputePV(mAVal, lrv, urv, fmMode);
                if (pvData.valid && !isNaN(pvData.result)) {
                    const span = fmtNum(urv - lrv);
                    const unitSafe = escapeHtml(unit);
                    const pvPrefix = calc$('sm').value === 'ma-rev' ? 'PV (Rev):' : 'PV:';
                    const lfcTag = pvData.lfcActive ? (pvData.lfcMode === 'linear' ? ' (LFC-Lin)' : ' (LFC)') : '';
                    if (pvData.ejx) {
                        step3 = `${pvPrefix} ${ejxFormulaText(pvData.ejx, pvData.isBiDir)} = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
                    } else if (pvData.iso) {
                        const iso = pvData.iso;
                        const dpEff = Math.abs(iso.dpActual);
                        step3 = `${pvPrefix} ISO 5167 (Cd=${iso.Cd.toFixed(4)}, E=${iso.E.toFixed(3)}, Y=${iso.Y.toFixed(4)}, ρ=${iso.rhoF.toFixed(3)}, ΔP=${dpEff.toFixed(2)} ${escapeHtml(iso.dpUnit)}) = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
                    } else if (fmMode === 'ln') {
                        const dpPctStr = (pvData.dpPct * 100).toFixed(2) + '%';
                        const pvDelta = pvData.dpPct * span;
                        if (lrv === 0) {
                            step3 = `${pvPrefix} 0 + (${dpPctStr} × ${span}) = ${pvData.result.toFixed(2)} ${unitSafe}`;
                        } else {
                            const pvDeltaExpr = fmtSignedTerm(pvDelta, 2);
                            step3 = `${pvPrefix} ${lrv} + (${dpPctStr} × ${span}) = ${lrv} ${pvDeltaExpr} = ${pvData.result.toFixed(2)} ${unitSafe}`;
                        }
                    } else if (pvData.isBiDir) {
                        const dpSignedStr = (pvData.dpNorm < 0 ? '-' : '') + '√' + (Math.abs(pvData.dpNorm) * 100).toFixed(2) + '%';
                        const cfTxt = Math.abs(pvData.cf - 1) > 1e-4 ? ` × ${pvData.cf.toFixed(4)}` : '';
                        if (lrv < 0 && urv > 0) {
                            const refLim = pvData.flowPct >= 0 ? urv : Math.abs(lrv);
                            step3 = `${pvPrefix} ${dpSignedStr} × ${refLim}${cfTxt} = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
                        } else {
                            const mid = fmtNum((lrv + urv) / 2);
                            const halfSpan = fmtNum(span / 2);
                            step3 = `${pvPrefix} (${mid} + ${dpSignedStr}×${halfSpan})${cfTxt} = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
                        }
                    } else {
                        const dpPctStr = (Math.max(0, pvData.dpNorm) * 100).toFixed(2) + '%';
                        const pvDelta = pvData.flowPct * span;
                        const hasCf = Math.abs(pvData.cf - 1) > 1e-4;
                        if (hasCf) {
                            step3 = `${pvPrefix} (${lrv} + √${dpPctStr}×${span}) × ${pvData.cf.toFixed(4)} = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
                        } else if (lrv === 0) {
                            step3 = `${pvPrefix} 0 + (√${dpPctStr} × ${span}) = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
                        } else {
                            const pvDeltaExpr = fmtSignedTerm(pvDelta, 2);
                            step3 = `${pvPrefix} ${lrv} + (√${dpPctStr} × ${span}) = ${lrv} ${pvDeltaExpr} = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
                        }
                    }
                }
            }

            const steps = step3 ? `${step1}<br>${step2}<br>${step3}` : `${step1}<br>${step2}`;
            calcEl.pr.innerHTML = `${reg.toLocaleString()} <span style="display:block;font-size:0.4em;opacity:0.8;">${pctText}</span>`;
            if (plcRangeEl) {
                plcRangeEl.innerHTML = `${rangeText}<div class="plc-flow-steps">${steps}</div>`;
            }
        }
    }

    function calcUpdateTable(lrv, urv, unit, fmMode) {
        const absPhysics = isAbsPhysicsFlowActive();
        if (!absPhysics && (isNaN(lrv) || isNaN(urv))) {
            calcEl.tb.innerHTML = '';
            calcEl.thRaw.style.display = 'none';
            return;
        }
        const smR = calc$('sm').value;
        const comp = calcReadSensorComp();
        const rawLabel = calcRawUnit(smR);
        calcEl.thRaw.style.display = rawLabel ? '' : 'none';
        calcEl.thRaw.textContent = rawLabel;

        const isFlow = isFlowMode(fmMode);
        const isBiDir = isFlow && calc$('dpDir')?.value === 'bi';
        const tablePts = isBiDir ? [-100, -50, 0, 50, 100] : CALC_TABLE_POINTS;
        const dispUnit = calcActiveFlowUnit();
        let html = '';
        tablePts.forEach(p => {
            const cm = calcFlowTargetToMA(p, fmMode);
            const pvData = calcComputePV(cm, lrv, urv, fmMode);
            const cr = pvData.result;

            let rawCell = '';
            if (rawLabel) {
                const rawVal = calcSensorTempToRaw(smR, cr, comp.cjc, comp.lead);
                rawCell = '<td class="calc-td">' + (isNaN(rawVal) ? '--' : rawVal.toFixed(3)) + '</td>';
            }
            const pctLabel = isFlow ? ('F' + (isBiDir && p > 0 ? '+' : '') + p + '%') : (p + '%');
            html += '<tr class="calc-tr"><td class="calc-td">' + pctLabel + '</td><td class="calc-td">' + cm.toFixed(2) + '</td><td class="calc-td">' + (isNaN(cr) ? 'ERR' : cr.toFixed(2) + ' ' + escapeHtml(dispUnit)) + '</td>' + rawCell + '</tr>';
        });
        calcEl.tb.innerHTML = html;
    }

    function calcUpd() {
        calcUpdMain();
        if (flowPopupOpen) flowPopRender();
    }

    function calcUpdMain() {
        const mA = calcDamping.current(),
              lrv = calcToNum(calc$('lrv').value),
              urv = calcToNum(calc$('urv').value),
              unit = calcActiveFlowUnit(),
              fmMode = calc$('fm').value,
              absPhysics = isAbsPhysicsFlowActive();
        calcEl.actualUnitLbl.textContent = unit;
        calcSyncEjxBenchPa(mA);
        calcSyncUndoState();
        calcEl.rangeError.style.display = (!absPhysics && !isNaN(lrv) && !isNaN(urv) && urv <= lrv) ? 'block' : 'none';

        if (isNaN(mA)) {
            calcResetProgressBars();
            calcHideDpInfo();
            calcUpdateGlobalDiagnostics(null);
            calcEl.pvVal.innerText = '---';
            calcEl.pvUnit.innerText = '';
            calcEl.pctDisplay.innerText = '0.0%';
            calcEl.tb.innerHTML = '';
            calcEl.pr.innerHTML = '0 <span style="font-size:0.4em;opacity:0.8;">0.0%</span>';
            calcClearPlcRange();
            calcSetLED('fault');
            updateStickyPvHud();
            return;
        }
        const namurResult = calcNamurStatus(mA);
        if (calcUpdateNamurUI(mA, namurResult)) return;

        const elecPct = (mA - CALC_MA_MIN) / CALC_MA_SPAN;
        if (!absPhysics && (isNaN(lrv) || isNaN(urv) || urv <= lrv)) {
            calcResetProgressBars();
            calcHideDpInfo();
            calcUpdateGlobalDiagnostics(null);
            calcEl.pvVal.innerText = '0.00';
            calcEl.pvUnit.innerText = unit;
            calcEl.pctDisplay.innerText = '0.0%';
            calcEl.tb.innerHTML = '';
            calcUpdatePLCRegister(elecPct);
            updateStickyPvHud();
            return;
        }
        calcUpdateFinalPV(mA, lrv, urv, unit, fmMode);
        calcUpdatePLCRegister(elecPct);
        if (calcRefMode === 'standard') calcUpdateTable(lrv, urv, unit, fmMode);
        updateStickyPvHud();
        calcSaveStateDebounced();
    }


    /* ====================================================================
       11. KALKULATOR - MODE & INPUT
       ==================================================================== */
    function calcClearActualPV() {
        calcEl.actualPV.value = '';
    }

    function calcClearActualDP() {
        if (calcEl.actualDP) calcEl.actualDP.value = '';
    }

    function calcSyncActualDpBox() {
        const show = isMaMode(calc$('sm').value) && isFlowMode(calc$('fm').value);
        if (calcEl.actualDPbox) calcEl.actualDPbox.style.display = show ? 'flex' : 'none';
        if (calcEl.actualDpUnitLbl) {
            const dpRng = calcGetDpRange(calc$('dpDir')?.value === 'bi');
            calcEl.actualDpUnitLbl.textContent = dpRng.unit;
        }
    }

    function calcSyncEjxUi() {
        const isGas = calc$('fm')?.value === 'gs';
        const isOn = isGas && calc$('ejxFixedMode')?.value === 'on';
        if (calc$('ejxFixedBox')) calc$('ejxFixedBox').style.display = isGas ? 'block' : 'none';
        setPanelOpen('ejxFixedContent', 'ejxFixedToggle', 'ejxFixedToggleLabel', isOn);

        if (calc$('flowBasisRow')) {
            const m = calc$('fm')?.value;
            const isoAbs = isGlobalDpActive() && (calc$('gDpOutType')?.value || 'ratio') !== 'ratio';
            calc$('flowBasisRow').style.display = ((m === 'ol' || m === 'dn' || (isGas && !isOn)) && !isoAbs) ? 'flex' : 'none';
        }
        const hideZ = isOn && (calc$('ejxAdvComp')?.value !== 'on');
        if (calc$('td')?.parentElement) calc$('td').parentElement.style.display = isOn ? 'none' : '';
        if (calc$('pd')?.parentElement) calc$('pd').parentElement.style.display = isOn ? 'none' : '';
        if (calc$('zd')?.parentElement) calc$('zd').parentElement.style.display = isOn ? 'none' : '';
        if (calc$('za')?.parentElement) calc$('za').parentElement.style.display = hideZ ? 'none' : '';
        if (calc$('ejxZBase')?.parentElement) calc$('ejxZBase').parentElement.style.display = hideZ ? 'none' : '';

        // Bench Test Mode (SP = DP): hanya berlaku saat EJX-MV ON
        const benchOn = isOn && calc$('ejxBenchMode')?.value === 'on';
        calc$('ejxBenchToggle')?.classList.toggle('calc-toggle-off', !benchOn);
        if (calc$('ejxBenchToggleLabel')) calc$('ejxBenchToggleLabel').textContent = benchOn ? 'ON' : 'OFF';
        calcTrackEjxBench(benchOn);
        if (calc$('ejxSpOffsetRow')) calc$('ejxSpOffsetRow').style.display = benchOn ? 'flex' : 'none';
    }

    function calcSyncGlobalDpUi() {
        const fm = calc$('fm')?.value;
        const isFlow = isFlowMode(fm);
        const box = calc$('gDpStdBox');
        if (box) box.style.display = isFlow ? 'block' : 'none';

        const isOn = isFlow && calc$('gDpStdMode')?.value === 'on';
        setPanelOpen('gDpStdContent', 'gDpStdToggle', 'gDpStdToggleLabel', isOn);

        const eosOn = calc$('gDpEosMode')?.value === 'pr_eos';
        if (calc$('gDpEosRow')) calc$('gDpEosRow').style.display = (isOn && eosOn) ? 'grid' : 'none';

        const outType = calc$('gDpOutType')?.value || 'ratio';
        if (calc$('gDpBaseRow')) {
            const needBase = isOn && (outType === 'nm3h' || outType === 'sm3h' || outType === 'scfm' || outType === 'ratio');
            calc$('gDpBaseRow').style.display = needBase ? 'grid' : 'none';
        }
        const elemKey = calc$('gDpElement')?.value || 'orifice_flange';
        const elem = DP_ELEMENTS[elemKey] || DP_ELEMENTS.orifice_flange;
        if (calc$('gDpBoreWrap')) {
            calc$('gDpBoreWrap').style.display = elem.type === 'pitot' ? 'none' : '';
        }
        if (calc$('gDpBoreLbl')) {
            calc$('gDpBoreLbl').textContent = elem.type === 'vcone' ? 'Cone dc (mm)' : 'Bore d (mm)';
        }

        // Update flowBasisRow visibility when Global DP mode changes
        if (calc$('flowBasisRow')) {
            const isComp = fm === 'ol' || fm === 'dn' || (fm === 'gs' && !isEjxMvActive());
            const isoAbs = isOn && outType !== 'ratio';
            calc$('flowBasisRow').style.display = (isComp && !isoAbs) ? 'flex' : 'none';
        }
    }

    function toggleGlobalDpStd() {
        vibrate(15);
        const modeEl = calc$('gDpStdMode');
        if (!modeEl) return;
        modeEl.value = modeEl.value === 'on' ? 'off' : 'on';
        // Saat Global ISO 5167 dinyalakan, matikan EJX Fixed agar tidak tumpang tindih
        if (modeEl.value === 'on' && calc$('ejxFixedMode')?.value === 'on') {
            calc$('ejxFixedMode').value = 'off';
            calcSyncEjxUi();
        }
        calcSyncGlobalDpUi();
        calcOnParamChange();
        calcSaveStateDebounced();
    }

    function onGlobalDpFluidChange(silent) {
        const key = calc$('gDpFluid')?.value;
        const lib = FLUID_LIBRARY[key];
        if (lib && key !== 'custom') {
            if (calc$('gDpMw') && lib.mw) calc$('gDpMw').value = String(lib.mw);
            if (calc$('gDpTc') && lib.tc) calc$('gDpTc').value = String(lib.tc);
            if (calc$('gDpPc') && lib.pc) calc$('gDpPc').value = String(lib.pc);
            if (calc$('gDpOmega') && lib.omega !== undefined) calc$('gDpOmega').value = String(lib.omega);
            if (calc$('gDpKappa') && lib.kappa) calc$('gDpKappa').value = String(lib.kappa);
            if (calc$('gDpMu') && lib.muCp) calc$('gDpMu').value = String(lib.muCp);
            if (calc$('oilBeta') && lib.betaOil) calc$('oilBeta').value = String(lib.betaOil);
            if (lib.phase === 'gas' || lib.phase === 'steam') {
                if (calc$('gDpEosMode')) calc$('gDpEosMode').value = 'pr_eos';
            }
        }
        calcSyncGlobalDpUi();
        if (!silent) {
            calcOnParamChange();
            calcSaveStateDebounced();
        }
    }

    function onGlobalDpParamChange() {
        calcSyncGlobalDpUi();
        calcOnParamChange();
        calcSaveStateDebounced();
    }

    // Catat status bench. Kolom Actual P TIDAK dikunci; nilai manual hanya disimpan
    // dan dikembalikan saat bench OFF (supaya tidak hilang oleh isian otomatis).
    function calcTrackEjxBench(benchOn) {
        const paEl = calc$('pa');
        if (!paEl) return;
        if (benchOn && !ejxBenchActive) {
            ejxPaBackup = paEl.value;
            ejxBenchActive = true;
            ejxBenchAutoKey = '';
        } else if (!benchOn && ejxBenchActive) {
            paEl.value = ejxPaBackup;
            ejxPaBackup = '';
            ejxBenchActive = false;
            ejxBenchAutoKey = '';
        }
    }

    // Mode bench: Actual P (bar·g) = SP offset + ΔP aktual (bar)
    function calcSyncEjxBenchPa(mA) {
        const paEl = calc$('pa');
        if (!paEl || !ejxBenchActive) return;
        const dpRng = calcGetDpRange(calc$('dpDir')?.value === 'bi');
        const key = [mA, dpRng.lrv, dpRng.urv, dpRng.unit, calcEjxSpOffset(), calc$('sm').value].join('|');
        if (key === ejxBenchAutoKey) return;
        ejxBenchAutoKey = key;
        if (isNaN(mA)) {
            paEl.value = '';
            return;
        }
        const factor = calcDpUnitToBarFactor(dpRng.unit);
        if (isNaN(factor)) {
            paEl.value = '';
            return;
        }
        const dpPct = calc$('sm').value === 'ma-rev'
            ? (CALC_MA_MAX - mA) / CALC_MA_SPAN
            : (mA - CALC_MA_MIN) / CALC_MA_SPAN;
        const dpVal = dpRng.lrv + dpPct * (dpRng.urv - dpRng.lrv);
        const spOffset = calcEjxSpOffset();
        const dpInBar = Math.max(0, dpVal) * factor;
        const actualPBarG = spOffset + dpInBar;
        paEl.value = String(Number(actualPBarG.toFixed(6)));
    }

    function initEjxBenchAutoOff() {
        document.addEventListener('input', e => {
            const paEl = calc$('pa');
            if (!paEl || e.target !== paEl || !ejxBenchActive) return;
            calcSanitizeInput(paEl);
            ejxPaBackup = paEl.value;
            calc$('ejxBenchMode').value = 'off';
            calcSyncEjxUi();
            calcSaveStateDebounced();
            showToast('Bench Test OFF: manual Actual P used');
        }, true);
    }

    function toggleEjxFlowFixed() {
        vibrate(15);
        const modeEl = calc$('ejxFixedMode');
        if (!modeEl) return;
        modeEl.value = modeEl.value === 'on' ? 'off' : 'on';
        if (modeEl.value === 'on' && calc$('gDpStdMode')?.value === 'on') {
            calc$('gDpStdMode').value = 'off';
        }
        calcSyncEjxUi();
        calcSyncGlobalDpUi();
        calcOnParamChange();
        calcSaveStateDebounced();
    }

    function toggleEjxBenchMode() {
        vibrate(15);
        const modeEl = calc$('ejxBenchMode');
        if (!modeEl) return;
        modeEl.value = modeEl.value === 'on' ? 'off' : 'on';
        calcSyncEjxUi();
        calcOnParamChange();
        calcSaveStateDebounced();
    }

    function calcTglS() {
        vibrate(15);
        const mode = calc$('sm').value;
        const adcDacBox = document.getElementById('adcDacInfoBox');
        const calibModeSensorBtn = document.getElementById('calibModeSensor');
        const calibSensorLbl = document.getElementById('calibSensorInputLabel');
        const calibSensorInp = calc$('calibSensorMv');

        if (isMaMode(mode)) {
            calc$('cjcBox').style.display = 'none';
            if (calc$('leadOhmBox')) calc$('leadOhmBox').style.display = 'none';
            calcEl.actualPVbox.style.display = 'flex';
            calcEl.mi.disabled = false;
            calcEl.actualPV.disabled = false;
            if (calcEl.actualDP) calcEl.actualDP.disabled = false;
            calc$('calibBox').style.display = 'none';
            if (adcDacBox) adcDacBox.style.display = 'none';
            updateADCDisplay(NaN, NaN);
            updateSensorRangeDisplay('');
        } else {
            calc$('cjcBox').style.display = isTcMode(mode) ? 'block' : 'none';
            if (calc$('leadOhmBox')) calc$('leadOhmBox').style.display = (mode === 'pt') ? 'block' : 'none';
            calcEl.actualPVbox.style.display = 'none';
            calcClearActualPV();
            calcClearActualDP();
            calcEl.mi.disabled = true;
            calc$('calibBox').style.display = 'block';
            if (adcDacBox) adcDacBox.style.display = 'block';
            calcUpdateCalibUnitLabel();

            if (calibModeSensorBtn) {
                calibModeSensorBtn.style.display = 'block';
                calibModeSensorBtn.textContent = (mode === 'pt') ? 'SENSOR Ω' : 'SENSOR mV';
            }
            if (calibSensorLbl) {
                calibSensorLbl.textContent = (mode === 'pt') ? 'Sensor (Ω)' : 'Sensor (mV)';
            }
            if (calibSensorInp) {
                calibSensorInp.placeholder = (mode === 'pt') ? 'Ω...' : 'mV...';
            }

            if (calibMode === 'target') { calcCalibToRaw(); } else { calcMvToTarget(); }
        }
        calcSyncActualDpBox();
        calcBuildRegularButtons();
        calcSyncStepperState();
        calcResetNamurState();
        calcResetDamping();
        calcRefreshCustomTable();
        calcScheduleUpdate();
    }

    function calcBuildRegularButtons() {
        const fmMode = calc$('fm').value;
        const isFlow = isFlowMode(fmMode);
        const isBiDir = isFlow && calc$('dpDir')?.value === 'bi';
        const set = !isFlow ? CALC_PCT_BUTTONS.linear : (isBiDir ? CALC_PCT_BUTTONS.flowBi : CALC_PCT_BUTTONS.flow);
        const disabled = !isMaMode(calc$('sm').value);
        calcEl.btnGrid.textContent = '';
        set.forEach(([pct, label]) => {
            const btn = document.createElement('button');
            btn.className = 'calc-btn-pct';
            btn.textContent = label;
            btn.disabled = disabled;
            btn.addEventListener('click', () => calcSp(pct, btn));
            calcEl.btnGrid.appendChild(btn);
        });
    }

    function calcUpdateCalibUnitLabel() {
        const mode = calc$('sm').value;
        const lbl = calc$('calibUnitLabel');
        const rawLabel = document.querySelector('#calibTargetMode .calc-row .calc-col:nth-child(2) .calc-label');

        if (mode === 'pt') {
            if (lbl) lbl.textContent = 'PT100 (°C ↔ Ω)';
            if (rawLabel) rawLabel.textContent = 'Resistance (Ω)';
        } else if (isTcMode(mode)) {
            if (lbl) lbl.textContent = mode.toUpperCase() + ' (°C ↔ mV)';
            if (rawLabel) rawLabel.textContent = 'Voltage (mV)';
        } else {
            if (lbl) lbl.textContent = calc$('unit').value || 'Unit';
            if (rawLabel) rawLabel.textContent = 'Raw Output';
        }
    }

    function calcSp(pct, btn) {
        vibrate(15);
        const smVal = calc$('sm').value;
        if (!isMaMode(smVal)) return;
        calcClearPctButtons();
        if (btn) btn.classList.add('active');
        const ma = calcFlowTargetToMA(pct, calc$('fm').value);
        calcWriteMa(ma);
        calcClearActualPV();
        calcClearActualDP();
        calcDamping.refresh();
    }

    function calcOnMiInput() {
        const v = calcToNum(calcEl.mi.value);
        if (isNaN(v)) {
            calcScheduleUpdate();
            return;
        }
        calcClearPctButtons();
        calcClearActualPV();
        calcClearActualDP();
        calcDamping.refresh();
    }

    /* ---- Undo mA: kembali ke mA sebelum perubahan terakhir ---- */
    function calcCloseUndoSession() {
        clearTimeout(calcPrevMaTimer);
        calcPrevMaOpen = false;
    }

    function calcUndoFieldFocused() {
        const a = document.activeElement;
        return a === calcEl.mi || a === calcEl.actualPV || a === calcEl.actualDP;
    }

    function calcMarkMaChange(before, after) {
        if (!calcPrevMaOpen) {
            if (isNaN(before) || (!isNaN(after) && Math.abs(before - after) < CALC_UNDO_EPS)) return;
            calcPrevMa = before;
            calcPrevMaOpen = true;
        }
        clearTimeout(calcPrevMaTimer);
        calcPrevMaTimer = setTimeout(() => {
            if (!calcUndoFieldFocused()) calcCloseUndoSession();
        }, CALC_UNDO_WINDOW_MS);
    }

    function calcWriteMa(val) {
        const text = val.toFixed(3);
        const after = Number(text);
        calcMarkMaChange(calcToNum(calcEl.mi.value), after);
        calcEl.mi.value = text;
        calcMaSnap = after;
    }

    function calcSyncUndoState() {
        const btn = calc$('undoMaBtn');
        if (!btn) return;
        const cur = calcToNum(calcEl.mi.value);
        const usable = isMaMode(calc$('sm').value) && calcPrevMa !== null &&
            (isNaN(cur) || Math.abs(calcPrevMa - cur) >= CALC_UNDO_EPS);
        const tip = calcPrevMa !== null ? 'Undo mA (' + calcPrevMa.toFixed(3) + ')' : 'Undo mA';
        btn.disabled = !usable;
        btn.title = tip;
        btn.setAttribute('aria-label', tip);
    }

    function calcUndoMa() {
        vibrate(15);
        if (!isMaMode(calc$('sm').value) || calcPrevMa === null) return;
        const cur = calcToNum(calcEl.mi.value);
        const target = calcPrevMa;
        calcPrevMa = isNaN(cur) ? null : cur;
        calcCloseUndoSession();
        calcEl.mi.value = target.toFixed(3);
        calcMaSnap = target;
        calcClearPctButtons();
        calcClearActualPV();
        calcClearActualDP();
        calcDamping.refresh();
        showToast('mA back to ' + target.toFixed(3));
    }

    function calcResetUndo() {
        calcCloseUndoSession();
        calcPrevMa = null;
        calcMaSnap = NaN;
        calcSyncUndoState();
    }

    function calcActualToMA() {
        const pv = calcToNum(calcEl.actualPV.value.trim());
        if (isNaN(pv)) return;
        const lrv = calcToNum(calc$('lrv').value), urv = calcToNum(calc$('urv').value);
        const fmMode = calc$('fm').value;
        if (!isAbsPhysicsFlowActive() && (isNaN(lrv) || isNaN(urv) || urv <= lrv)) {
            calcScheduleUpdate();
            return;
        }
        const maTarget = calcInvertPVtoMA(pv, lrv, urv, fmMode);
        if (isNaN(maTarget)) return;

        calcWriteMa(maTarget);
        calcClearActualDP();
        calcClearPctButtons();
        calcDamping.refresh();
    }

    function calcActualDPToMA() {
        const dpVal = calcToNum(calcEl.actualDP?.value.trim());
        if (isNaN(dpVal)) return;

        const fmMode = calc$('fm').value;
        if (!isFlowMode(fmMode)) return;
        const isBiDir = calc$('dpDir')?.value === 'bi';
        const dpRng = calcGetDpRange(isBiDir);
        const dpSpan = dpRng.urv - dpRng.lrv;
        if (!(dpSpan > 0)) return;

        let u = (dpVal - dpRng.lrv) / dpSpan;
        if (calc$('sm').value === 'ma-rev') u = 1 - u;

        const maTarget = calcClamp(CALC_MA_MIN + u * CALC_MA_SPAN, 2.5, 22.5);
        calcWriteMa(maTarget);
        calcClearActualPV();
        calcClearPctButtons();
        calcDamping.refresh();
    }

    function calcOnDpDirChange() {
        vibrate(15);
        calcBuildRegularButtons();
        calcRefreshCustomTable();
        calcOnParamChange();
    }

    function calcTglF() {
        vibrate(15);
        const m = calc$('fm').value;
        const isFlow = isFlowMode(m);
        const isComp = (m === 'ol' || m === 'gs' || m === 'dn');
        calc$('ca').style.display = isFlow ? 'block' : 'none';
        calc$('dpRangeBlock').style.display = isFlow ? 'block' : 'none';
        if (calc$('flowBasisRow')) calc$('flowBasisRow').style.display = isComp ? 'flex' : 'none';
        if (calc$('tempCompRow')) calc$('tempCompRow').style.display = (m === 'ol' || m === 'gs') ? 'flex' : 'none';
        if (calc$('oilBetaRow')) calc$('oilBetaRow').style.display = (m === 'ol') ? 'flex' : 'none';
        calc$('go').style.display = (m === 'gs') ? 'flex' : 'none';
        if (calc$('gasZRow')) calc$('gasZRow').style.display = (m === 'gs') ? 'flex' : 'none';
        if (calc$('densityCompRow')) calc$('densityCompRow').style.display = (m === 'dn') ? 'flex' : 'none';
        calc$('ff').style.display = isFlow ? 'flex' : 'none';
        calcSyncEjxUi();
        calcSyncGlobalDpUi();
        calcSyncActualDpBox();
        calcBuildRegularButtons();
        calcRefreshCustomTable();
        calcScheduleUpdate();
    }

    function calcTglP() {
        vibrate(15);
        calc$('pp').style.display = calc$('pb').value === 'hi' ? 'none' : 'block';
        calcScheduleUpdate();
    }

    function calcOnParamChange() {
        const unit = calcActiveFlowUnit();
        document.querySelectorAll('#customInputsContainer .custom-entry-unit').forEach(sp => {
            sp.textContent = unit;
        });
        calcSyncEjxUi();
        calcSyncActualDpBox();
        calcRefreshCustomTable();
        const smVal = calc$('sm').value;
        if (!isMaMode(smVal)) {
            if (calibMode === 'target') calcCalibToRaw();
            else calcMvToTarget();
        } else {
            calcUpdateCalibUnitLabel();
        }
        calcDamping.refresh();
    }

    function calcToggleRefTable() {
        vibrate(15);
        const c = document.getElementById('refTableContent'),
              l = calc$('refTableLabel'),
              t = calc$('refTableToggle');
        if (c.style.display === 'none') {
            c.style.display = '';
            l.textContent = 'ON';
            t.classList.remove('calc-toggle-off');
        } else {
            c.style.display = 'none';
            l.textContent = 'OFF';
            t.classList.add('calc-toggle-off');
        }
        calcSaveStateDebounced();
    }


    /* ====================================================================
       12. KALKULATOR - KALIBRASI SENSOR
       ==================================================================== */
    function ensureAdcFlowDisplay(adcBox) {
        let flowEl = document.getElementById('adcDacFlowDisplay');
        if (!flowEl && adcBox) {
            flowEl = document.createElement('div');
            flowEl.id = 'adcDacFlowDisplay';
            flowEl.className = 'plc-flow-steps';
            flowEl.style.textAlign = 'center';
            adcBox.appendChild(flowEl);
        }
        return flowEl;
    }

    function calcSetCalibMode(mode) {
        vibrate(15);
        calibMode = mode;
        document.getElementById('calibModeTarget').classList.toggle('active', mode === 'target');
        document.getElementById('calibModeSensor').classList.toggle('active', mode === 'sensor');
        document.getElementById('calibTargetMode').style.display = mode === 'target' ? 'block' : 'none';
        document.getElementById('calibSensorMode').style.display = mode === 'sensor' ? 'block' : 'none';
        if (mode === 'target') {
            calcCalibToRaw();
        } else {
            calcMvToTarget();
        }
        calcSaveStateDebounced();
    }

    function updateSensorRangeDisplay(mode) {
        const el1 = document.getElementById('sensorRangeDisplay');
        const el2 = document.getElementById('sensorRangeDisplay2');
        const ranges = {
            pt: 'Range: 18.52 – 390.48 Ω (-200 to +850 °C)',
            tk: 'Range: -6.458 – 54.886 mV (-270 to +1372 °C)',
            ts: 'Range: -0.236 – 18.693 mV (-50 to +1768 °C)'
        };
        const text = ranges[mode] || '';
        if (el1) el1.innerText = text;
        if (el2) el2.innerText = text;
    }

    function updateADCDisplay(rawValue, targetValue) {
        const ADC_MAX = 16777215; // 2^24 - 1
        const DAC_MAX = 65535;    // 2^16 - 1

        const adcEl = document.getElementById('adcValueDisplay');
        const mcuEl = document.getElementById('mcuValueDisplay');
        const mcuSubEl = document.getElementById('mcuSubDisplay');
        const dacEl = document.getElementById('dacValueDisplay');
        const dacMaEl = document.getElementById('dacMaDisplay');
        const adcBox = document.getElementById('adcDacInfoBox');

        if (!adcEl || !dacEl || !dacMaEl) return;

        const flowEl = ensureAdcFlowDisplay(adcBox);
        const mode = calc$('sm').value;

        if (isNaN(rawValue) || !mode || isMaMode(mode) || isNaN(targetValue)) {
            adcEl.innerText = '---';
            if (mcuEl) mcuEl.innerText = '---';
            if (mcuSubEl) mcuSubEl.innerText = 'Linear+Scale';
            dacEl.innerText = '---';
            dacMaEl.innerText = '---';
            if (flowEl) flowEl.innerText = '';
            return;
        }

        const lim = CALC_SENSOR_LIMITS[mode];
        const { cjc: cjcVal, lead: leadVal } = calcReadSensorComp();

        let effRaw = rawValue;
        if (mode === 'pt') {
            effRaw = rawValue - leadVal;
        } else if (mode === 'tk') {
            effRaw = rawValue + calcTcK_TtoV(cjcVal);
        } else if (mode === 'ts') {
            effRaw = rawValue + calcTcS_TtoV(cjcVal);
        }

        const minExact = calcSensorTempToRaw(mode, lim.minT, 0, 0);
        const maxExact = calcSensorTempToRaw(mode, lim.maxT, 0, 0);
        const adcRatioRaw = (effRaw - minExact) / (maxExact - minExact);
        const adcPctClamped = calcClamp(adcRatioRaw, 0, 1);
        const adcValue = Math.round(adcPctClamped * ADC_MAX);
        const adcPctText = (adcPctClamped * 100).toFixed(2) + '%';
        const adcClampTag = (adcRatioRaw < 0 || adcRatioRaw > 1) ? ' (clamp)' : '';

        adcEl.innerHTML = `${adcValue.toLocaleString()}<span style="display:block;font-size:10px;opacity:0.8;font-weight:700;margin-top:2px;">${adcPctText}</span>`;
        if (mcuSubEl) mcuSubEl.innerText = targetValue.toFixed(2) + ' °C';

        const adcFlowLine = `ADC: ${adcValue.toLocaleString()} ÷ ${ADC_MAX.toLocaleString()} = ${adcPctText}${adcClampTag} (${effRaw.toFixed(3)} ${lim.unit})`;

        const lrv = calcToNum(calc$('lrv').value);
        const urv = calcToNum(calc$('urv').value);
        if (!isNaN(lrv) && !isNaN(urv) && urv > lrv) {
            const fmMode = calc$('fm').value;
            const dacMa = calcInvertPVtoMA(targetValue, lrv, urv, fmMode);
            const spanRatio = isNaN(dacMa) ? NaN : (dacMa - CALC_MA_MIN) / CALC_MA_SPAN;
            const spanPct = isNaN(spanRatio) ? NaN : spanRatio * 100;
            const dacPctClamped = isNaN(spanRatio) ? NaN : calcClamp(spanRatio, 0, 1);
            const dacValue = isNaN(dacPctClamped) ? NaN : Math.round(dacPctClamped * DAC_MAX);
            const dacPctText = isNaN(dacPctClamped) ? '---' : (dacPctClamped * 100).toFixed(2) + '%';
            const dacClampTag = (!isNaN(spanRatio) && (spanRatio < 0 || spanRatio > 1)) ? ' (clamp)' : '';

            if (mcuEl) mcuEl.innerText = isNaN(spanPct) ? '---' : spanPct.toFixed(2) + '%';
            dacEl.innerHTML = isNaN(dacValue)
                ? '---'
                : `${dacValue.toLocaleString()}<span style="display:block;font-size:10px;opacity:0.8;font-weight:700;margin-top:2px;">${dacPctText}</span>`;
            dacMaEl.innerText = isNaN(dacMa) ? '---' : dacMa.toFixed(3) + ' mA';

            if (flowEl) {
                let mcuFlowLine = 'MCU: ---';
                let dacFlowLine = 'DAC: ---';
                if (!isNaN(dacValue) && !isNaN(dacMa)) {
                    const span = urv - lrv;
                    const lrvStr = lrv < 0 ? `(${lrv})` : `${lrv}`;
                    const maPctText = spanPct.toFixed(2) + '%';
                    const isBiDir = isFlowMode(fmMode) && calc$('dpDir')?.value === 'bi';

                    if (fmMode === 'ln') {
                        const rawSpanPct = ((targetValue - lrv) / span) * 100;
                        const mcuClampNote = Math.abs(rawSpanPct - spanPct) > 0.01 ? ` (clamp ${maPctText})` : '';
                        mcuFlowLine = `MCU: (${targetValue.toFixed(2)} - ${lrvStr}) ÷ (${urv} - ${lrvStr}) = ${rawSpanPct.toFixed(2)}%${mcuClampNote}`;
                    } else if (fmMode === 'gs' && isEjxMvActive()) {
                        mcuFlowLine = `MCU (EJX-MV): ${targetValue.toFixed(2)} ${escapeHtml(calcActiveFlowUnit())} → ${maPctText}`;
                    } else if (isGlobalDpActive()) {
                        mcuFlowLine = `MCU (ISO 5167): ${targetValue.toFixed(2)} ${escapeHtml(calcActiveFlowUnit())} → ${maPctText}`;
                    } else if (isBiDir) {
                        const comp = calcGetFlowCompensation(fmMode);
                        const baseFlow = comp.valid && comp.cf !== 0 ? targetValue / comp.cf : targetValue;
                        mcuFlowLine = `MCU (Bi-Dir): ${baseFlow.toFixed(2)} ${escapeHtml(calcActiveFlowUnit())} → ${maPctText}`;
                    } else {
                        const comp = calcGetFlowCompensation(fmMode);
                        const baseFlow = comp.valid && comp.cf !== 0 ? targetValue / comp.cf : targetValue;
                        const flowRatio = (baseFlow - lrv) / span;
                        const rawSpanPct = (flowRatio >= 0 ? 1 : -1) * flowRatio * flowRatio * 100;
                        const signStr = flowRatio < 0 ? '-' : '';
                        const mcuClampNote = Math.abs(rawSpanPct - spanPct) > 0.01 ? ` (clamp ${maPctText})` : '';
                        mcuFlowLine = `MCU: ${signStr}((${baseFlow.toFixed(2)} - ${lrvStr}) ÷ (${urv} - ${lrvStr}))² = ${rawSpanPct.toFixed(2)}%${mcuClampNote}`;
                    }

                    const maSpanExpr = fmtSignedTerm(dacMa - CALC_MA_MIN, 3);
                    dacFlowLine =
                        `DAC: ${dacValue.toLocaleString()} ÷ ${DAC_MAX.toLocaleString()} = ${dacPctText}${dacClampTag}` +
                        `<br>LOOP: 4 + (${maPctText} × ${CALC_MA_SPAN}) = 4 ${maSpanExpr} = ${dacMa.toFixed(3)} mA`;
                }
                flowEl.innerHTML = `${adcFlowLine}<br>${mcuFlowLine}<br>${dacFlowLine}`;
            }
        } else {
            if (mcuEl) mcuEl.innerText = '---';
            dacEl.innerText = '---';
            dacMaEl.innerText = 'Set range';
            if (flowEl) flowEl.innerHTML = `${adcFlowLine}<br>DAC: Set LRV & URV`;
        }
    }

    function calcCalibToRaw() {
        const mode = calc$('sm').value, outEl = calc$('calibRawOut');
        calcUpdateCalibUnitLabel();

        if (isMaMode(mode)) {
            outEl.value = '';
            updateADCDisplay(NaN, NaN);
            updateSensorRangeDisplay('');
            return;
        }
        updateSensorRangeDisplay(mode);
        const rawTarget = calcToNum(calc$('calibTarget').value);
        if (isNaN(rawTarget)) {
            outEl.value = '';
            updateADCDisplay(NaN, NaN);
            return;
        }

        const clampedTarget = calcClampSensorTemp(mode, rawTarget);
        const lim = CALC_SENSOR_LIMITS[mode];
        const isClamped = lim && (rawTarget < lim.minT || rawTarget > lim.maxT);

        const { cjc, lead } = calcReadSensorComp();
        const raw = calcSensorTempToRaw(mode, clampedTarget, cjc, lead);
        const unitLabel = (mode === 'pt') ? 'Ω' : 'mV';

        outEl.value = isNaN(raw) ? '--' : raw.toFixed(3) + ' ' + unitLabel + (isClamped ? ' (LIMIT)' : '');
        outEl.style.color = isClamped ? 'var(--orange)' : 'var(--blue)';
        if (isClamped) {
            const el1 = document.getElementById('sensorRangeDisplay');
            if (el1) el1.innerText = `Out of range (${rawTarget}°C) → clamped to ${clampedTarget}°C`;
        }
        updateADCDisplay(raw, clampedTarget);
        calcSaveStateDebounced();
    }

    function calcMvToTarget() {
        const mode = calc$('sm').value;
        const outEl = calc$('calibTempOut');
        const mvEl = calc$('calibSensorMv');

        if (isMaMode(mode)) {
            if (outEl) outEl.value = '';
            updateADCDisplay(NaN, NaN);
            updateSensorRangeDisplay('');
            return;
        }
        updateSensorRangeDisplay(mode);
        const raw = calcToNum(mvEl.value);
        if (isNaN(raw)) {
            if (outEl) outEl.value = '';
            updateADCDisplay(NaN, NaN);
            return;
        }

        const { cjc: cjcVal, lead: leadVal } = calcReadSensorComp();
        const temp = calcSensorRawToTemp(mode, raw, cjcVal, leadVal);
        const isClamped = calcIsOutOfSensorRange(mode, raw, cjcVal, leadVal);

        if (outEl) {
            outEl.value = isNaN(temp) ? '--' : temp.toFixed(3) + ' °C' + (isClamped ? ' (LIMIT)' : '');
            outEl.style.color = isClamped ? 'var(--orange)' : 'var(--green)';
        }
        if (isClamped) {
            const el2 = document.getElementById('sensorRangeDisplay2');
            if (el2) el2.innerText = 'Input outside physical limit' + (isNaN(temp) ? '' : ` → clamped to ${temp.toFixed(1)}°C`);
        }
        updateADCDisplay(raw, temp);
        calcSaveStateDebounced();
    }

    function calcOnCjcChange() {
        if (calibMode === 'target') {
            calcCalibToRaw();
        } else {
            calcMvToTarget();
        }
        calcScheduleUpdate();
    }

    function calcApplyCalib() {
        vibrate(20);
        calcWriteCalibToInput();
        calcDamping.refresh();
    }

    function calcWriteCalibToInput() {
        const mode = calc$('sm').value;
        if (isMaMode(mode)) return;

        const { cjc: cjcVal, lead: leadVal } = calcReadSensorComp();

        let target = NaN;
        let raw = NaN;

        if (calibMode === 'target') {
            const rawTarget = calcToNum(calc$('calibTarget').value);
            if (isNaN(rawTarget)) return;
            target = calcClampSensorTemp(mode, rawTarget);
            raw = calcSensorTempToRaw(mode, target, cjcVal, leadVal);
        } else {
            raw = calcToNum(calc$('calibSensorMv').value);
            if (isNaN(raw)) return;
            target = calcSensorRawToTemp(mode, raw, cjcVal, leadVal);
        }

        if (isNaN(raw) || isNaN(target)) return;

        const lrv = calcToNum(calc$('lrv').value), urv = calcToNum(calc$('urv').value);
        if (isNaN(lrv) || isNaN(urv)) return;
        if (urv <= lrv) {
            calcEl.rangeError.style.display = 'block';
            calcScheduleUpdate();
            return;
        }
        calcEl.rangeError.style.display = 'none';

        const fmMode = calc$('fm').value;
        const displayMA = calcInvertPVtoMA(target, lrv, urv, fmMode);
        if (isNaN(displayMA)) return;
        calcWriteMa(displayMA);

        updateADCDisplay(raw, target);
        calcScheduleUpdate();
    }


    /* ====================================================================
       13. KALKULATOR - TABEL REFERENSI
       ==================================================================== */
    function calcRefreshCustomTable() {
        const rt = calc$('customResultTable');
        if (rt && rt.style.display !== 'none' && calcRefMode === 'custom') calcApplyCustomPoints(true);
    }

    function calcSetRefMode(mode) {
        vibrate(15);
        calcRefMode = mode;
        document.getElementById('refModeStandard').classList.toggle('active', mode === 'standard');
        document.getElementById('refModeCustom').classList.toggle('active', mode === 'custom');
        document.getElementById('customRefPanel').style.display = mode === 'custom' ? 'block' : 'none';
        document.getElementById('standardRefTable').style.display = mode === 'standard' ? 'block' : 'none';
        if (mode === 'custom') {
            calcBuildCustomInputs();
        } else {
            calcScheduleUpdate();
        }
        calcSaveStateDebounced();
    }

    function calcBuildCustomInputs() {
        const count = parseInt(document.getElementById('customPointCount').value, 10) || 0;
        const container = document.getElementById('customInputsContainer');
        if (count === 0) {
            container.innerHTML = '<div style="text-align:center;color:var(--text3);font-size:10px;padding:10px;">Select total points</div>';
            const rt = document.getElementById('customResultTable');
            if (rt) rt.style.display = 'none';
            return;
        }
        const unit = calcActiveFlowUnit();
        let html = '';
        for (let i = 1; i <= count; i++) {
            const val = document.getElementById('customVal' + i)?.value || '';
            html += `<div class="custom-entry-row"><span style="font-size:10px;color:var(--text3);min-width:48px;">Point ${i}</span><input type="text" id="customVal${i}" class="custom-entry-input" placeholder="0.00" value="${escapeHtml(val)}" lang="en" inputmode="decimal"><span class="custom-entry-unit" style="font-size:10px;color:var(--text3);min-width:24px;">${escapeHtml(unit)}</span></div>`;
        }
        container.innerHTML = html;
        container.querySelectorAll('.custom-entry-input').forEach(input => {
            input.addEventListener('input', () => {
                calcSanitizeInput(input);
                calcSaveStateDebounced();
            });
        });
    }

    function calcApplyCustomPoints(silent) {
        if (!silent) vibrate(20);
        const count = parseInt(document.getElementById('customPointCount').value, 10) || 0;
        if (count === 0) {
            const rt = document.getElementById('customResultTable');
            if (rt) rt.style.display = 'none';
            return;
        }
        const lrv = calcToNum(calc$('lrv').value),
              urv = calcToNum(calc$('urv').value),
              unit = calcActiveFlowUnit(),
              fmMode = calc$('fm').value,
              smR = calc$('sm').value,
              absPhysics = isAbsPhysicsFlowActive();
        if (!absPhysics && (isNaN(lrv) || isNaN(urv) || urv <= lrv)) {
            const rt = document.getElementById('customResultTable');
            if (rt) rt.style.display = 'none';
            return;
        }
        const hasValidRange = !isNaN(lrv) && !isNaN(urv) && urv > lrv;
        const span = hasValidRange ? (urv - lrv) : NaN;
        const rawLabel = calcRawUnit(smR);
        const comp = calcReadSensorComp();
        const rawTh = rawLabel ? `<th class="calc-th">${rawLabel}</th>` : '';
        let html = `<table class="calc-table"><thead><tr><th class="calc-th">INPUT</th><th class="calc-th">mA</th><th class="calc-th">% SPAN</th>${rawTh}</tr></thead><tbody>`;
        let hasData = false;
        for (let i = 1; i <= count; i++) {
            const el = document.getElementById('customVal' + i);
            if (!el) continue;
            const val = calcToNum(el.value);
            if (isNaN(val)) continue;
            hasData = true;
            const mA = calcInvertPVtoMA(val, lrv, urv, fmMode);
            const pctSpan = hasValidRange ? ((val - lrv) / span) * 100 : NaN;
            let rawTd = '';
            if (rawLabel) {
                const rawVal = calcSensorTempToRaw(smR, val, comp.cjc, comp.lead);
                rawTd = `<td class="calc-td">${isNaN(rawVal) ? '--' : rawVal.toFixed(3)}</td>`;
            }
            html += `<tr class="calc-tr"><td class="calc-td">${val.toFixed(2)} ${escapeHtml(unit)}</td><td class="calc-td">${isNaN(mA) ? '--' : mA.toFixed(3)}</td><td class="calc-td">${isNaN(pctSpan) ? '--' : pctSpan.toFixed(1) + '%'}</td>${rawTd}</tr>`;
        }
        html += '</tbody></table>';
        let rt = document.getElementById('customResultTable');
        if (!rt) {
            rt = document.createElement('div');
            rt.id = 'customResultTable';
            rt.style.marginTop = '10px';
            document.getElementById('customRefPanel').appendChild(rt);
        }
        if (hasData) {
            rt.innerHTML = html;
            rt.style.display = 'block';
        } else {
            rt.style.display = 'none';
        }
        calcSaveStateDebounced();
    }

    function calcGetRefTablePoints() {
        const fmMode = calc$('fm').value;

        if (calcRefMode === 'custom') {
            const count = parseInt(document.getElementById('customPointCount')?.value, 10) || 0;
            const points = [];
            for (let i = 1; i <= count; i++) {
                const el = document.getElementById('customVal' + i);
                if (!el) continue;
                const v = calcToNum(el.value);
                if (!isNaN(v)) {
                    points.push({ value: Number(v.toFixed(4)) });
                }
            }
            if (points.length === 0) {
                return {
                    ok: false,
                    reason: 'Ref Table (Custom) is empty. Fill points or switch to Standard in Converter.'
                };
            }
            return { ok: true, mode: 'custom', modeLabel: 'CUSTOM', fmMode, cf: 1, points };
        }

        const lrv = calcToNum(calc$('lrv').value);
        const urv = calcToNum(calc$('urv').value);
        const absPhysics = isAbsPhysicsFlowActive();
        if (!absPhysics && (isNaN(lrv) || isNaN(urv) || urv <= lrv)) {
            return {
                ok: false,
                reason: 'Set valid LRV & URV in Signal Converter first.'
            };
        }

        const isFlow = isFlowMode(fmMode);
        const isBiDir = isFlow && calc$('dpDir')?.value === 'bi';
        const comp = isFlow
            ? (isEjxMvActive() ? calcGetEjxGasParams(isBiDir) : (isGlobalDpActive() ? { cf: 1, valid: true } : calcGetFlowCompensation(fmMode)))
            : { cf: 1, valid: true, reason: '' };
        if (!comp.valid) {
            return { ok: false, reason: comp.reason || 'Invalid Flow Compensation in Converter.' };
        }

        const stdPts = isBiDir ? [-100, -50, 0, 50, 100] : CALC_TABLE_POINTS;
        const points = stdPts.map(p => {
            const cm = calcFlowTargetToMA(p, fmMode);
            const pvData = calcComputePV(cm, lrv, urv, fmMode);
            if (!pvData.valid || isNaN(pvData.result)) return null;
            return { value: Number(pvData.result.toFixed(4)) };
        }).filter(Boolean);

        if (points.length === 0) {
            return { ok: false, reason: 'Unable to compute Standard Reference Table points.' };
        }
        return { ok: true, mode: 'standard', modeLabel: 'STANDARD', fmMode, cf: comp.cf || 1, points };
    }


    /* ====================================================================
       14. KALKULATOR - RESET (tap dua kali)
       ==================================================================== */
    function calcClr() {
        const span = document.querySelector('#tab-calc .calc-reset span');
        const disarm = () => {
            calcClrArmed = false;
            if (span) span.textContent = 'RESET ALL DATA';
        };
        clearTimeout(calcClrTimer);
        if (!calcClrArmed) {
            vibrate(25);
            calcClrArmed = true;
            if (span) span.textContent = 'TAP AGAIN TO RESET ALL DATA';
            calcClrTimer = setTimeout(disarm, 3500);
            return;
        }
        disarm();
        calcResetAllData();
        // file lain (mis. oleo-density.js) ikut reset setelah dikonfirmasi
        document.dispatchEvent(new CustomEvent('app:reset'));
    }

    function calcResetAllData() {
        vibrate(50);
        ['lrv', 'urv', 'mi', 'cjcTemp', 'leadOhm', 'td', 'ta', 'pd', 'pa', 'zd', 'za', 'rhoD', 'rhoA', 'lfcPct', 'actualPV', 'actualDP', 'ffc', 'flowCalcFixed', 'calibTarget', 'calibSensorMv', 'dpLrv', 'dpUrv', 'dpUnit', 'gDpCdOverride'].forEach(id => {
            const e = calc$(id);
            if (e) e.value = '';
        });
        calcResetUndo();
        if (calc$('oilBeta')) calc$('oilBeta').value = '0.00085';
        if (calc$('pAtm')) calc$('pAtm').value = '1.01325';
        if (calc$('flowBasis')) calc$('flowBasis').value = 'mass';
        if (calc$('dpDir')) calc$('dpDir').value = 'uni';
        if (calc$('leadOhm')) calc$('leadOhm').value = '0';
        if (calc$('ejxFixedMode')) calc$('ejxFixedMode').value = 'off';
        if (calc$('ejxBenchMode')) calc$('ejxBenchMode').value = 'off';
        if (calc$('ejxSpOffset')) calc$('ejxSpOffset').value = '0';
        if (calc$('ejxBaseTemp')) calc$('ejxBaseTemp').value = '0';
        if (calc$('ejxPBase')) calc$('ejxPBase').value = '1.01325';
        if (calc$('ejxZBase')) calc$('ejxZBase').value = '1';
        if (calc$('ejxPressType')) calc$('ejxPressType').value = 'gauge';
        if (calc$('ejxAdvComp')) calc$('ejxAdvComp').value = 'off';

        if (calc$('gDpStdMode')) calc$('gDpStdMode').value = 'off';
        if (calc$('gDpOutType')) calc$('gDpOutType').value = 'ratio';
        if (calc$('gDpElement')) calc$('gDpElement').value = 'orifice_flange';
        if (calc$('gDpPipeD')) calc$('gDpPipeD').value = '102.26';
        if (calc$('gDpBoreD')) calc$('gDpBoreD').value = '50';
        if (calc$('gDpPipeMat')) calc$('gDpPipeMat').value = 'cs';
        if (calc$('gDpPlateMat')) calc$('gDpPlateMat').value = 'ss316';
        if (calc$('gDpRefTemp')) calc$('gDpRefTemp').value = '20';
        if (calc$('gDpFluid')) calc$('gDpFluid').value = 'custom';
        if (calc$('gDpEosMode')) calc$('gDpEosMode').value = 'manual';
        if (calc$('gDpMw')) calc$('gDpMw').value = '28.9647';
        if (calc$('gDpTc')) calc$('gDpTc').value = '132.53';
        if (calc$('gDpPc')) calc$('gDpPc').value = '37.86';
        if (calc$('gDpOmega')) calc$('gDpOmega').value = '0.0335';
        if (calc$('gDpKappa')) calc$('gDpKappa').value = '1.40';
        if (calc$('gDpMu')) calc$('gDpMu').value = '0.0185';
        if (calc$('gDpPressType')) calc$('gDpPressType').value = 'gauge';
        if (calc$('gDpPBase')) calc$('gDpPBase').value = '1.01325';
        if (calc$('gDpTBase')) calc$('gDpTBase').value = '0';
        if (calc$('gDpZBase')) calc$('gDpZBase').value = '1';
        if (calc$('gDpExpOn')) calc$('gDpExpOn').value = 'on';
        if (calc$('gDpFaOn')) calc$('gDpFaOn').value = 'on';
        if (calc$('gDpLfcMode')) calc$('gDpLfcMode').value = 'zero';
        if (calc$('gDpVcfMode')) calc$('gDpVcfMode').value = 'api';

        ejxPaBackup = '';
        ejxBenchAutoKey = '';
        calc$('cjcTemp').value = '25';
        calc$('unit').value = '';
        calc$('ffm').value = 'off';
        calc$('dpShowMode').value = 'off';
        if (calc$('dpInfoLine')) calc$('dpInfoLine').style.display = 'none';
        calcUpdateGlobalDiagnostics(null);
        calcDamping.reset();
        calcClearPctButtons();
        calc$('pp').style.display = 'none';
        calc$('pb').value = 'hi';
        calc$('fm').value = 'ln';
        calcTglF();
        calc$('sm').value = 'ma';
        calcTglS();
        calcEl.mi.disabled = false;
        calcEl.actualPV.disabled = false;
        if (calcEl.actualDP) calcEl.actualDP.disabled = false;
        calcEl.pvVal.innerText = '0.00';
        calcEl.pvUnit.innerText = '';
        calcEl.pr.innerText = '0';
        calcEl.pctDisplay.innerText = '0.0%';
        calcEl.tb.innerHTML = '';
        calcEl.rangeError.style.display = 'none';
        calc$('cjcBox').style.display = 'none';
        document.querySelectorAll('#tab-calc .calc-btn-pct').forEach(b => b.disabled = false);
        calcEl.actualPVbox.style.display = 'flex';
        calcSyncActualDpBox();
        calcBuildRegularButtons();
        calcResetNamurState();
        calcResetDamping();
        calcSyncStepperState();

        if (document.getElementById('customPointCount')) {
            document.getElementById('customPointCount').value = '0';
        }
        calcBuildCustomInputs();
        const rt = document.getElementById('customResultTable');
        if (rt) { rt.innerHTML = ''; rt.style.display = 'none'; }

        calcResetProgressBars();

        updateADCDisplay(NaN, NaN);
        updateSensorRangeDisplay('');
        calcClearPlcRange();
        calcSetCalibMode('target');
        const ci = document.getElementById('convInput'),
              cr = document.getElementById('convResult'),
              cu = document.getElementById('convToUnit'),
              cb = document.getElementById('convResultBox');
        if (ci) ci.value = '';
        if (cr) cr.innerText = '0.00';
        if (cu) cu.innerText = calc$('convTo')?.value || 'kPa';
        if (cb) cb.classList.remove('active');
        try { localStorage.removeItem('calc_state'); } catch (e) {}
        calcScheduleUpdate();
        showToast('Calculator data cleared');
    }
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
        // Di luar rentang sensor PV dijepit ke batas, jadi error bisa tampak 0 -> harus FAIL
        if (log$('log-vMode').value !== 'ma' && logIsOutOfLimit(calcToNum(meas))) return false;
        return Math.abs(errPct) <= tolPct + 1e-9; // 1e-9: tepat di batas tetap PASS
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
        logTolMode = mode;
        log$('log-tolModeNone').classList.toggle('active', mode === 'none');
        log$('log-tolModeActive').classList.toggle('active', mode === 'active');
        log$('log-tolInputRow').style.display = mode === 'active' ? 'flex' : 'none';
        log$('log-tolValue').disabled = mode === 'none';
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
            cj: log$('log-coldJunction')?.value || '',
            leadOhm: log$('log-leadOhm')?.value || '0',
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
        log$('log-lrv').value = s.lrv !== undefined ? s.lrv : '';
        log$('log-urv').value = s.urv !== undefined ? s.urv : '';
        log$('log-unit').value = s.unit || '';
        const validMode = s.mode && Array.from(log$('log-vMode').options).some(o => o.value === s.mode);
        log$('log-vMode').value = validMode ? s.mode : 'ma';
        if (log$('log-coldJunction')) log$('log-coldJunction').value = s.cj || '';
        if (log$('log-leadOhm')) log$('log-leadOhm').value = s.leadOhm || '0';
        if (s.date) log$('log-date').value = s.date;
        if (s.tolValue !== undefined) log$('log-tolValue').value = s.tolValue;
        logTolMode = s.tolMode || 'none';
        logSetTolMode(logTolMode);
        logUpdateTolUnit();
    }

    function logSaveLogs() { logLsSet('logs', logData); }
    function logLoadLogs() {
        const saved = logLsGet('logs', []);
        logData = Array.isArray(saved) ? saved : [];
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
        logSetTolMode('none');
        logData = [];
        logRebuildTable();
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
        }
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
            return;
        }
        if (isNaN(act)) {
            log$('log-maIdeal').innerText = '---';
            log$('log-unitIdeal').innerText = uOut;
            return;
        }
        const ideal = logGetTarget(act);
        if (isNaN(ideal)) {
            log$('log-maIdeal').innerText = 'ERR';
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
        log$('log-convOut').innerText = !isNaN(pv) ? '≈ ' + pv.toFixed(3) + ' ' + unit : '';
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
        const act = parseFloat(rowData.act);
        const s = logGetSpan();
        const ideal = logGetTarget(act);
        if (!isNaN(ideal)) rowData.target = ideal.toFixed(4);
        const tolPct = logTolToPct();

        const pvCell = tr?.querySelector('.log-cell-pv');
        const targetCell = tr?.querySelector('.log-cell-target');
        const errCell = tr?.querySelector('.log-cell-err');
        const statusCell = tr?.querySelector('.log-cell-status');
        const printSpan = tr?.querySelector('.log-cell-meas-print');

        if (targetCell) targetCell.textContent = (rowData.target !== '' && !isNaN(parseFloat(rowData.target))) ? parseFloat(rowData.target).toFixed(3) : '-';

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
            const pv = logGetPV(meas);
            const validSpan = !isNaN(pv) && !isNaN(s) && s > 0;
            // Status dinilai dari nilai yang disimpan (3 desimal), sama dengan tabel & PDF
            const errNum = validSpan ? Number((((pv - act) / s) * 100).toFixed(3)) : NaN;
            rowData.pv = validSpan ? pv.toFixed(3) : '';
            rowData.err = validSpan ? errNum.toFixed(3) : '';

            inputEl.classList.toggle('warn', logIsOutOfLimit(meas));
            if (printSpan) printSpan.textContent = meas.toFixed(3);
            if (pvCell) pvCell.textContent = validSpan ? rowData.pv : 'ERR';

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
                    errCell.style.color = 'var(--text3)';
                }
                if (statusCell) {
                    statusCell.textContent = '-';
                    statusCell.className = 'log-td log-cell-status';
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
            const act = parseFloat(l.act);
            const ideal = logGetTarget(act);
            if (!isNaN(ideal)) l.target = ideal.toFixed(4);
            const meas = (l.meas !== '' && l.meas !== undefined) ? calcToNum(l.meas) : NaN;
            if (!isNaN(meas)) {
                const pv = logGetPV(meas);
                l.pv = isNaN(pv) ? '' : pv.toFixed(3);
                l.err = isNaN(pv) ? '' : (((pv - act) / s) * 100).toFixed(3);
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
        const hasMeas = l.meas !== '' && l.meas !== undefined && !isNaN(calcToNum(l.meas));
        const hasErr = l.err !== '' && l.err !== undefined && !isNaN(parseFloat(l.err));
        const errNum = hasErr ? parseFloat(l.err) : NaN;
        let status = '-', statusClass = '';
        if (hasMeas && hasErr && tolPct !== null) {
            const passed = logIsPass(errNum, l.meas, tolPct);
            status = passed ? 'PASS' : 'FAIL';
            statusClass = passed ? 'pass' : 'fail';
        }
        const stateCode = (l.state === 'AL') ? 'AL' : 'AF';
        const stateClass = (stateCode === 'AL') ? 'al' : 'af';
        const measDisplay = hasMeas ? calcToNum(l.meas).toFixed(3) : '';
        const measPrint = hasMeas ? measDisplay : '-';
        const pvDisplay = (hasMeas && l.pv !== '' && !isNaN(parseFloat(l.pv))) ? parseFloat(l.pv).toFixed(3) : '-';
        const targetDisplay = (l.target !== '' && !isNaN(parseFloat(l.target))) ? parseFloat(l.target).toFixed(3) : '-';
        const errDisplay = (hasMeas && hasErr) ? (l.err + '%') : '-';
        const errColor = (hasMeas && hasErr)
            ? (tolPct !== null ? (logIsPass(errNum, l.meas, tolPct) ? 'var(--green)' : 'var(--red)') : 'var(--text3)')
            : 'var(--text3)';
        const isWarn = hasMeas && logIsOutOfLimit(calcToNum(l.meas));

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
        const filled = logData.filter(d => d.meas !== '' && d.meas !== undefined && d.err !== '' && d.err !== undefined && !isNaN(parseFloat(d.err)));
        const afRows = filled.filter(d => (d.state || 'AF') === 'AF');
        const alRows = filled.filter(d => d.state === 'AL');
        const tolPct = logTolToPct();
        const maxAbsErr = filled.reduce((m, d) => Math.max(m, Math.abs(parseFloat(d.err) || 0)), 0);

        let maxHyst = 0, hasHyst = false;
        const ups = filled.filter(d => d.dir === '▲');
        const downs = filled.filter(d => d.dir === '▼');
        ups.forEach(u => {
            downs.forEach(dw => {
                if ((u.state || 'AF') === (dw.state || 'AF') && Math.abs(parseFloat(u.act) - parseFloat(dw.act)) < 1e-3) {
                    hasHyst = true;
                    maxHyst = Math.max(maxHyst, Math.abs(parseFloat(u.err) - parseFloat(dw.err)));
                }
            });
        });

        const evalSet = rows => {
            if (rows.length === 0 || tolPct === null) return null;
            const pass = rows.filter(r => logIsPass(parseFloat(r.err), r.meas, tolPct)).length;
            return { pass, total: rows.length, allPass: pass === rows.length };
        };

        return {
            total: filled.length, rowCount: logData.length, tolPct, maxAbsErr, maxHyst, hasHyst,
            afEval: evalSet(afRows), alEval: evalSet(alRows), allEval: evalSet(filled)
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
            `<div><div style="font-size:8.5px;color:var(--text3);">MAX ERR</div><div style="font-weight:bold;">${m.total > 0 ? m.maxAbsErr.toFixed(3) + '%' : '—'}</div></div>` +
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
        if (targetMode === 'ma') {
            log$('log-unit').value = calc$('unit').value;
        }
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
        if (dir === 'down') {
            if (isDesc && !isAsc) return pts.slice();
            return pts.slice().reverse();
        }
        if (isDesc && !isAsc) return pts.slice().reverse();
        return pts.slice();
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
        const ideal = logGetTarget(act),
              pv = logGetPV(meas);
        if (isNaN(ideal) || isNaN(pv)) return;
        const s = logGetSpan();
        if (isNaN(s) || s <= 0) {
            showToast('Span must be > 0');
            return;
        }
        const err = ((pv - act) / s) * 100;
        logData.push({
            state: logCurrentState === 'found' ? 'AF' : 'AL',
            dir: logCurrentDir === 'up' ? '▲' : '▼',
            act: act,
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
            !isNaN(parseFloat(d.err))
        );

        const midY = mrg.top + ph / 2;
        const tolPct = logTolToPct();
        const maxDataErr = validData.reduce((m, d) => Math.max(m, Math.abs(parseFloat(d.err) || 0)), 0);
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
                logData.length > 0 ? 'Fill MEAS values in table to plot' : 'No data points recorded',
                mrg.left + pw / 2,
                midY - 10
            );
            return;
        }

        const lrv = calcToNum(log$('log-lrv').value), urv = calcToNum(log$('log-urv').value);
        const hasRange = !isNaN(lrv) && !isNaN(urv) && urv > lrv;
        const minData = Math.min(...validData.map(d => parseFloat(d.act)));
        const maxData = Math.max(...validData.map(d => parseFloat(d.act)));
        const xMin = hasRange ? Math.min(lrv, minData) : minData;
        const xMax = hasRange ? Math.max(urv, maxData) : maxData;
        const xSpan = xMax - xMin;
        const xToPx = actVal => xSpan > 0 ? mrg.left + ((actVal - xMin) / xSpan) * pw : mrg.left + pw / 2;

        ctx.fillStyle = colText;
        ctx.font = '600 8.5px JetBrains Mono, monospace';
        ctx.textAlign = 'center';
        [0, 0.25, 0.5, 0.75, 1].forEach(frac => {
            const ref = xMin + xSpan * frac;
            ctx.fillText(ref.toFixed(1), mrg.left + pw * frac, h - 7);
        });

        const showLabels = validData.length <= 10;
        const hasAsLeft = validData.some(d => d.state === 'AL');
        const drawSeries = (dirChar, color, labelOffset) => {
            const pts = validData.filter(d => d.dir === dirChar).slice().sort((a, b) => a.act - b.act);
            if (pts.length === 0) return;
            ['AF', 'AL'].forEach(state => {
                const line = pts.filter(d => (d.state === 'AL' ? 'AL' : 'AF') === state);
                if (line.length < 2) return;
                ctx.strokeStyle = color;
                ctx.lineWidth = 1.6;
                ctx.setLineDash(state === 'AF' && hasAsLeft ? [5, 3] : []);
                ctx.beginPath();
                line.forEach((d, i) => {
                    const x = xToPx(parseFloat(d.act));
                    const y = Math.max(mrg.top, Math.min(h - mrg.bottom, yToPx(parseFloat(d.err))));
                    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                });
                ctx.stroke();
                ctx.setLineDash([]);
            });
            pts.forEach(d => {
                const x = xToPx(parseFloat(d.act));
                const errVal = parseFloat(d.err);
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
            const [y, m, day] = d.split('-');
            formattedDate = `${day}-${m}-${y}`;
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
        const extraStats = `Max Err: ${sum.maxAbsErr.toFixed(3)}%` + (sum.hasHyst ? ` | Hysteresis: ${sum.maxHyst.toFixed(3)}%` : '') +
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
                const rows = logData.map(l => {
                    const hasMeas = l.meas !== '' && l.meas !== undefined && !isNaN(calcToNum(l.meas));
                    const hasErr = l.err !== '' && l.err !== undefined && !isNaN(parseFloat(l.err));
                    const errNum = hasErr ? parseFloat(l.err) : NaN;
                    const status = (hasMeas && hasErr && tolPct !== null) ? (logIsPass(errNum, l.meas, tolPct) ? 'PASS' : 'FAIL') : '-';
                    return {
                        state: (l.state === 'AL') ? 'AL' : 'AF',
                        dir: l.dir,
                        act: String(l.act),
                        meas: hasMeas ? calcToNum(l.meas).toFixed(3) : '-',
                        pv: (hasMeas && l.pv !== '' && !isNaN(parseFloat(l.pv))) ? parseFloat(l.pv).toFixed(3) : '-',
                        target: (l.target !== '' && !isNaN(parseFloat(l.target))) ? parseFloat(l.target).toFixed(3) : '-',
                        err: (hasMeas && hasErr) ? l.err : '-',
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
       20b. POPUP ALUR KONVERSI FLOW (mA -> DP% -> Flow% -> ISO 5167 / EJX -> PV)
       ==================================================================== */
    function flowPopStage(title, val, sub, cls) {
        return `<div class="flow-pop-stage">
            <div class="flow-pop-stage-t ${cls}">${title}</div>
            <div class="flow-pop-stage-v ${cls}">${val}</div>
            <div class="flow-pop-stage-s">${sub}</div>
        </div>`;
    }

    function flowPopStep(tag, cls, html, isResult) {
        return `<div class="flow-pop-step">
            <span class="flow-pop-tag ${cls}">${tag}</span>
            <span class="flow-pop-txt${isResult ? ' flow-pop-res ' + cls : ''}">${html}</span>
        </div>`;
    }

    function flowPopEmpty(msg) {
        return `<div class="flow-pop-empty">${msg}</div>`;
    }

    function flowPopRender() {
        const body = document.getElementById('flowPopupBody');
        if (!body) return;

        const fmMode = calc$('fm').value;
        if (!isFlowMode(fmMode)) {
            closeFlowPopup();
            return;
        }

        const mA = calcDamping.current();
        const lrv = calcToNum(calc$('lrv').value);
        const urv = calcToNum(calc$('urv').value);
        const unit = escapeHtml(calcActiveFlowUnit());
        const absPhysics = isAbsPhysicsFlowActive();

        if (isNaN(mA)) {
            body.innerHTML = flowPopEmpty('Masukkan sinyal mA (4–20 mA) untuk melihat alur konversi.');
            return;
        }
        if (calcNamurStatus(mA).status === 'fault') {
            body.innerHTML = flowPopEmpty('Sinyal di luar NAMUR NE43 — alur konversi tidak dihitung.');
            return;
        }
        if (!absPhysics && (isNaN(lrv) || isNaN(urv) || urv <= lrv)) {
            body.innerHTML = flowPopEmpty('Isi LRV &amp; URV dengan benar (URV harus lebih besar dari LRV).');
            return;
        }

        const pv = calcComputePV(mA, lrv, urv, fmMode);
        if (!pv.valid || isNaN(pv.result)) {
            body.innerHTML = flowPopEmpty('Kompensasi tidak valid: ' + escapeHtml(pv.reason || 'cek parameter'));
            return;
        }

        const reverse = calc$('sm').value === 'ma-rev';
        const pct = v => (v * 100).toFixed(2) + '%';
        const neg = v => (v < 0 ? `(${v})` : `${v}`);
        const lfcRaw = calc$('lfcPct') ? calcToNum(calc$('lfcPct').value) : NaN;
        const lfcTxt = pv.lfcActive
            ? (pv.lfcMode === 'linear' ? ` → LFC Linear (&lt; ${lfcRaw}%) = ${pct(pv.flowPct)}` : ` → LFC (&lt; ${lfcRaw}%) = 0%`)
            : '';

        // --- Pipeline ringkas ---
        const grid = `<div class="flow-pop-grid">
            ${flowPopStage('LOOP IN', mA.toFixed(3) + ' mA', reverse ? '20–4 mA (rev)' : '4–20 mA', 'c-blue')}
            <span class="flow-pop-arrow">→</span>
            ${flowPopStage('DP', pct(pv.dpNorm), pv.isBiDir ? '±ΔP' : 'ΔP', 'c-orange')}
            <span class="flow-pop-arrow">→</span>
            ${flowPopStage('FLOW', pct(pv.flowPct), pv.isBiDir ? '±√ΔP' : '√ΔP', 'c-green')}
            <span class="flow-pop-arrow">→</span>
            ${flowPopStage('PV', pv.result.toFixed(2), unit, 'c-gold')}
        </div>`;

        // --- Langkah rinci ---
        const steps = [];

        steps.push(flowPopStep('mA→DP', 'c-blue',
            reverse
                ? `DP%: (${CALC_MA_MAX} − ${mA.toFixed(3)}) ÷ ${CALC_MA_SPAN} = ${pct(pv.dpPct)}`
                : `DP%: (${mA.toFixed(3)} − ${CALC_MA_MIN}) ÷ ${CALC_MA_SPAN} = ${pct(pv.dpPct)}`));

        const dpRng = calcGetDpRange(pv.isBiDir);
        {
            const dpSpan = fmtNum(dpRng.urv - dpRng.lrv);
            const dpActual = dpRng.lrv + pv.dpPct * (dpRng.urv - dpRng.lrv);
            steps.push(flowPopStep('ΔP', 'c-orange',
                `ΔP: ${neg(dpRng.lrv)} + (${pct(pv.dpPct)} × ${dpSpan}) = ${dpActual.toFixed(2)} ${escapeHtml(dpRng.unit)}`));
        }

        if (pv.isBiDir) {
            steps.push(flowPopStep('√', 'c-green',
                `Flow%: ${pv.dpNorm < 0 ? '−' : '+'}√|${pct(pv.dpNorm)}| = ${pv.flowPct < 0 ? '−' : ''}${pct(Math.abs(pv.flowPct))}${lfcTxt}`));
        } else {
            steps.push(flowPopStep('√', 'c-green',
                `Flow%: √${pct(Math.max(0, pv.dpNorm))} = ${pct(pv.flowPct)}${lfcTxt}`));
        }

        if (pv.ejx) {
            const e = pv.ejx;
            const dpUnitTxt = escapeHtml(e.dpUnit);
            steps.push(flowPopStep('RUMUS', 'c-blue',
                `Yokogawa EJX910A: Q = C × Y × Fa × √(ΔP × (T_base ÷ T_act) × (P_act ÷ P_base) × (Z_base ÷ Z_act)) · ΔP dalam ${dpUnitTxt}`));
            steps.push(flowPopStep('T', 'c-blue',
                `T_base: ${neg(e.tBaseC)} + 273.15 = ${e.tBaseK.toFixed(2)} K · T_act: ${neg(e.tActC)} + 273.15 = ${e.tActK.toFixed(2)} K`));
            steps.push(flowPopStep('P BASE', 'c-blue',
                `P_base = ${e.pBaseBar.toFixed(5)} bar abs (${fmtNum(e.pBaseKpa)} kPa abs) · Z_base = ${e.zBase.toFixed(4)}`));
            const benchPaTxt = e.spOffset !== 0
                ? `Bench SP=DP: Offset ${e.spOffset.toFixed(5)} + ΔP ${e.dpInBar.toFixed(5)} = ${e.paGauge.toFixed(5)} bar·g + Patm ${e.patmBar} = ${e.pAbsBar.toFixed(5)} bar abs`
                : `Bench SP=DP: ΔP ${e.dpActual.toFixed(2)} ${dpUnitTxt} → ${e.paGauge.toFixed(5)} bar·g + Patm ${e.patmBar} = ${e.pAbsBar.toFixed(5)} bar abs`;
            const normalPaTxt = e.pressType === 'abs'
                ? `P_act (Abs): ${e.pAbsBar.toFixed(5)} bar abs · Z_act = ${e.zAct.toFixed(4)}`
                : `P_act: ${neg(fmtNum(e.paGauge))} bar·g + Patm ${e.patmBar} = ${e.pAbsBar.toFixed(5)} bar abs · Z_act = ${e.zAct.toFixed(4)}`;
            steps.push(flowPopStep('P ACT', 'c-orange', e.bench ? benchPaTxt : normalPaTxt));
            steps.push(flowPopStep('EJX-MV', 'c-gold',
                `Q = ${ejxFormulaText(e, pv.isBiDir)}${pv.lfcActive && pv.lfcMode === 'zero' ? ' → LFC = 0' : ''}`));
        } else if (pv.iso) {
            const iso = pv.iso;
            steps.push(flowPopStep('ISO 5167', 'c-blue',
                `Master: qm = Cd · E · Y · (π/4)·d²_eff · √(2 · ρf · ΔP) · Elem: ${escapeHtml(iso.geom.elem.label)}`));
            steps.push(flowPopStep('GEOM', 'c-green',
                `β = ${iso.beta.toFixed(4)} · E = ${iso.E.toFixed(4)} · Fa = ${iso.Fa.toFixed(5)} · Cd = ${iso.Cd.toFixed(5)} (ReD = ${Math.round(iso.ReD).toLocaleString()})`));
            steps.push(flowPopStep('TERMO', 'c-orange',
                `ρf = ${iso.rhoF.toFixed(4)} kg/m³ · Zf = ${iso.zF.toFixed(4)} · Y = ${iso.Y.toFixed(5)} · Loss Δϖ = ${(iso.dpLossBar * 1000).toFixed(2)} mbar`));
            steps.push(flowPopStep('DEBIT', 'c-gold',
                `Massa: ${iso.qm_kgh.toFixed(2)} kg/h · Base: ${iso.qb_m3h.toFixed(2)} m³/h · Aktual: ${iso.qa_m3h.toFixed(2)} m³/h`));
        } else {
            const cfOk = pv.cf !== 0 && isFinite(pv.cf);
            const baseFlow = cfOk ? pv.result / pv.cf : pv.result;
            const span = fmtNum(urv - lrv);
            let baseTxt;
            if (pv.isBiDir && lrv < 0 && urv > 0) {
                const ref = pv.flowPct >= 0 ? urv : Math.abs(lrv);
                baseTxt = `Base: ${pct(pv.flowPct)} × ${ref} = ${baseFlow.toFixed(2)} ${unit}`;
            } else if (pv.isBiDir) {
                baseTxt = `Base: ${fmtNum((lrv + urv) / 2)} + (${pct(pv.flowPct)} × ${fmtNum(span / 2)}) = ${baseFlow.toFixed(2)} ${unit}`;
            } else {
                baseTxt = `Base: ${neg(lrv)} + (${pct(pv.flowPct)} × ${span}) = ${baseFlow.toFixed(2)} ${unit}`;
            }
            steps.push(flowPopStep('BASE', 'c-gold', baseTxt));

            if (Math.abs(pv.cf - 1) > 1e-4) {
                steps.push(flowPopStep('CF', 'c-orange',
                    `Kompensasi: ${baseFlow.toFixed(2)} × ${pv.cf.toFixed(4)} = ${pv.result.toFixed(2)} ${unit}`));
            }
        }

        steps.push(flowPopStep('PV', 'c-gold', `PV = ${pv.result.toFixed(2)} ${unit}`, true));

        body.innerHTML = `${grid}<div class="flow-pop-steps">${steps.join('')}</div>`;
    }

    function flowPopSyncButton() {
        const btn = document.getElementById('flowPopOpenBtn');
        const lbl = document.getElementById('flowPopOpenLabel');
        if (btn) btn.classList.toggle('open', flowPopupOpen);
        if (lbl) lbl.textContent = flowPopupOpen ? 'TUTUP ALUR KONVERSI' : 'ALUR KONVERSI FLOW';
    }

    function openFlowPopup() {
        const pop = document.getElementById('flowPopup');
        if (!pop) return;
        flowPopupOpen = true;
        pop.classList.add('show');
        flowPopSyncButton();
        flowPopRender();
    }

    function closeFlowPopup() {
        const pop = document.getElementById('flowPopup');
        flowPopupOpen = false;
        if (pop) pop.classList.remove('show');
        flowPopSyncButton();
    }

    function toggleFlowPopup() {
        vibrate(15);
        if (flowPopupOpen) closeFlowPopup(); else openFlowPopup();
    }

    function initFlowPopup() {
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && flowPopupOpen) closeFlowPopup();
        });
    }


    /* ====================================================================
       21. UI TAMBAHAN (HUD, stepper mA, Global DP ISO 5167, tombol copy/sync)
       ==================================================================== */
    function injectStyles() {
        const addStyle = css => {
            const st = document.createElement('style');
            st.textContent = css;
            document.head.appendChild(st);
        };
        addStyle(`
            .sticky-pv-hud{position:fixed;top:10px;left:50%;transform:translate(-50%,-150%);z-index:9990;background:var(--card);border:1.5px solid var(--gold);border-radius:999px;padding:7px 14px;display:flex;align-items:center;gap:10px;box-shadow:0 10px 28px rgba(0,0,0,0.45);cursor:pointer;transition:transform .25s ease,opacity .25s ease;opacity:0;pointer-events:none;max-width:92vw;font-family:var(--font-mono);font-variant-numeric:tabular-nums;}
            .sticky-pv-hud.visible{transform:translate(-50%,0);opacity:1;pointer-events:auto;}
            .sticky-pv-val{font-size:13px;font-weight:800;color:var(--green);white-space:nowrap;}
            .sticky-pv-sep{width:1px;height:14px;background:var(--border2);}
            .sticky-pv-ma{font-size:11.5px;font-weight:700;color:var(--blue);white-space:nowrap;}
            .sticky-pv-pct{font-size:10.5px;font-weight:700;color:var(--gold);white-space:nowrap;}
            .ma-stepper-row{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-top:8px;}
            .ma-step-btn,.ma-undo-btn{padding:8px 0;background:var(--surface-alt);border:1px solid var(--border2);border-radius:8px;color:var(--blue);font-family:var(--font-mono);font-size:10.5px;font-weight:700;cursor:pointer;transition:all .15s;}
            .ma-step-btn:hover:not(:disabled){border-color:var(--blue);background:rgba(0,212,255,0.1);}
            .ma-undo-btn{color:var(--gold);display:inline-flex;align-items:center;justify-content:center;}
            .ma-undo-btn:hover:not(:disabled){border-color:var(--gold);background:var(--gold-tint);}
            .ma-step-btn:active:not(:disabled),.ma-undo-btn:active:not(:disabled){transform:scale(0.95);}
            .ma-step-btn:disabled,.ma-undo-btn:disabled{opacity:0.35;cursor:not-allowed;}
            .copy-host{position:relative;}
            .copy-mini-btn{position:absolute;top:7px;right:7px;width:26px;height:26px;border-radius:7px;background:var(--surface-alt);border:1px solid var(--border2);color:var(--text3);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:all .18s;z-index:2;}
            .copy-mini-btn:hover{border-color:var(--gold);color:var(--gold);background:var(--gold-tint);}
            .sync-conv-btn{width:100%;padding:9px 10px;margin-bottom:10px;background:var(--gold-tint);border:1px dashed var(--gold);border-radius:10px;color:var(--gold);font-family:var(--font-sans);font-size:10px;font-weight:700;letter-spacing:.9px;text-transform:uppercase;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:all .2s;}
            .sync-conv-btn:hover{background:var(--gold);color:var(--active-text);}
            .gdp-box{margin-top:10px;padding:10px;background:var(--surface-alt);border:1px solid var(--border2);border-radius:10px;}
            .gdp-hdr{display:flex;align-items:center;justify-content:space-between;gap:8px;}
            .gdp-title{font-size:9.5px;font-weight:800;letter-spacing:0.8px;color:var(--gold);text-transform:uppercase;}
            .gdp-sub{font-size:8.5px;color:var(--text3);margin-top:2px;}
            .gdp-grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;}
            .gdp-grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:8px;}
            .gdp-fld{display:flex;flex-direction:column;gap:3px;}
            .gdp-lbl{font-size:8.5px;font-weight:700;letter-spacing:0.5px;color:var(--text3);text-transform:uppercase;}
            .gdp-inp,.gdp-sel{width:100%;box-sizing:border-box;background:var(--input);border:1px solid var(--border2);border-radius:7px;color:var(--text);font-family:var(--font-mono);font-size:11px;padding:6px 7px;outline:none;}
            .gdp-sel{font-family:var(--font-sans);font-size:10.5px;}
            .gdp-inp:focus,.gdp-sel:focus{border-color:var(--gold);}
            .gdp-diag{margin-top:10px;padding:8px;background:var(--card);border:1px solid var(--border2);border-radius:8px;display:none;}
            .gdp-diag-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;font-family:var(--font-mono);}
            .gdp-diag-grid > div{display:flex;flex-direction:column;gap:1px;}
            .gdp-diag-grid span{font-size:8px;color:var(--text3);text-transform:uppercase;}
            .gdp-diag-grid b{font-size:10.5px;color:var(--blue);font-weight:700;}
            .gdp-warn{margin-top:7px;padding-top:6px;border-top:1px dashed var(--border2);font-size:9.5px;color:var(--orange);font-weight:700;line-height:1.35;}
            @media print{.sticky-pv-hud,.copy-mini-btn,.sync-conv-btn{display:none !important;}}
        `);
        addStyle(`
            body.hide-flow-steps .plc-flow-steps { display: none !important; }
            .plc-flow-steps:empty { display: none !important; }
            .flow-switch-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                margin-top: 8px;
                padding-top: 7px;
                border-top: 1px solid var(--border2);
            }
            .flow-switch-lbl {
                font-size: 9.5px;
                font-weight: 700;
                letter-spacing: 0.8px;
                color: var(--text3);
                text-transform: uppercase;
            }
            .flow-switch-btn {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                background: none;
                border: none;
                padding: 0;
                cursor: pointer;
                color: var(--text3);
                font-size: 10px;
                font-weight: 700;
            }
            .flow-switch-track {
                position: relative;
                width: 34px;
                height: 18px;
                border-radius: 999px;
                background: var(--border2);
                transition: background 0.2s ease;
                display: inline-block;
            }
            .flow-switch-knob {
                position: absolute;
                top: 2px;
                left: 2px;
                width: 14px;
                height: 14px;
                border-radius: 50%;
                background: #ffffff;
                transition: transform 0.2s ease;
                box-shadow: 0 1px 3px rgba(0,0,0,0.4);
            }
            .flow-switch-btn.on { color: var(--green); }
            .flow-switch-btn.on .flow-switch-track { background: var(--green); }
            .flow-switch-btn.on .flow-switch-knob { transform: translateX(16px); }
        `);
    }

    // Menyuntikkan parameter tambahan EJX910A (P_base, Z_base, Gauge/Abs, Y/Fa) & Panel Global ISO 5167 / Rosemount
    function initGlobalDpUi() {
        // 1. Tambahan parameter profesional di dalam panel Yokogawa EJX-MV (#ejxFixedContent)
        const ejxContent = calc$('ejxFixedContent');
        if (ejxContent && !calc$('ejxPBase')) {
            const ext = document.createElement('div');
            ext.className = 'gdp-grid2';
            ext.style.marginTop = '8px';
            ext.innerHTML =
                `<div class="gdp-fld">` +
                    `<label class="gdp-lbl" for="ejxPBase">Base P (bar·a)</label>` +
                    `<input type="text" id="ejxPBase" class="gdp-inp" value="1.01325" lang="en" inputmode="decimal">` +
                `</div>` +
                `<div class="gdp-fld">` +
                    `<label class="gdp-lbl" for="ejxZBase">Base Z (Zb)</label>` +
                    `<input type="text" id="ejxZBase" class="gdp-inp" value="1" lang="en" inputmode="decimal">` +
                `</div>` +
                `<div class="gdp-fld">` +
                    `<label class="gdp-lbl" for="ejxPressType">Static P Type</label>` +
                    `<select id="ejxPressType" class="gdp-sel">` +
                        `<option value="gauge">Gauge (+Patm)</option>` +
                        `<option value="abs">Absolute (bar·a)</option>` +
                    `</select>` +
                `</div>` +
                `<div class="gdp-fld">` +
                    `<label class="gdp-lbl" for="ejxAdvComp">Y &amp; Fa / PR-EOS</label>` +
                    `<select id="ejxAdvComp" class="gdp-sel">` +
                        `<option value="off">OFF (Basic EJX)</option>` +
                        `<option value="on">ON (ISO Y·Fa + EOS)</option>` +
                    `</select>` +
                `</div>`;
            ejxContent.appendChild(ext);
            ['ejxPBase', 'ejxZBase'].forEach(id => {
                const el = calc$(id);
                if (!el) return;
                el.addEventListener('input', () => {
                    calcSanitizeInput(el);
                    calcOnParamChange();
                    calcSaveStateDebounced();
                });
            });
            ['ejxPressType', 'ejxAdvComp'].forEach(id => {
                const el = calc$(id);
                if (!el) return;
                el.addEventListener('change', () => {
                    calcOnParamChange();
                    calcSaveStateDebounced();
                });
            });
        }

        // 2. Panel Global DP Standard (ISO 5167 / ASME MFC-3M / Rosemount 3051SMV / Yokogawa EJX910A) di dalam #ca
        const ca = calc$('ca');
        if (ca && !calc$('gDpStdBox')) {
            const elemOpts = Object.entries(DP_ELEMENTS)
                .map(([k, v]) => `<option value="${k}">${escapeHtml(v.label)}</option>`).join('');
            const matOpts = Object.entries(PIPE_MATERIALS)
                .map(([k, v]) => `<option value="${k}">${escapeHtml(v.label)}</option>`).join('');
            const fluidOpts = Object.entries(FLUID_LIBRARY)
                .map(([k, v]) => `<option value="${k}">${escapeHtml(v.label)}</option>`).join('');

            const box = document.createElement('div');
            box.id = 'gDpStdBox';
            box.className = 'gdp-box';
            box.style.display = 'none';
            box.innerHTML =
                `<div class="gdp-hdr">` +
                    `<div>` +
                        `<div class="gdp-title">Global DP Standard (ISO 5167 / 3051SMV / EJX)</div>` +
                        `<div class="gdp-sub">Cd(ReD) · Gas Exp Y · Thermal Fa · Real-Gas EOS</div>` +
                    `</div>` +
                    `<input type="hidden" id="gDpStdMode" value="off">` +
                    `<button type="button" id="gDpStdToggle" class="calc-toggle calc-toggle-off" onclick="toggleGlobalDpStd()">` +
                        `<span id="gDpStdToggleLabel">OFF</span>` +
                    `</button>` +
                `</div>` +
                `<div id="gDpStdContent" style="display:none;margin-top:8px;">` +
                    `<div class="gdp-grid2">` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpOutType">Calc Output Mode</label>` +
                            `<select id="gDpOutType" class="gdp-sel">` +
                                `<option value="ratio">Ratio Comp (LRV–URV)</option>` +
                                `<option value="kgh">Mass Flow (kg/h)</option>` +
                                `<option value="th">Mass Flow (t/h)</option>` +
                                `<option value="lbh">Mass Flow (lb/h)</option>` +
                                `<option value="nm3h">Normal Vol (Nm³/h)</option>` +
                                `<option value="sm3h">Standard Vol (Sm³/h)</option>` +
                                `<option value="scfm">Standard Vol (SCFM)</option>` +
                                `<option value="m3h">Actual Vol (m³/h)</option>` +
                                `<option value="gpm">Actual Vol (GPM)</option>` +
                            `</select>` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpPressType">Static P Type</label>` +
                            `<select id="gDpPressType" class="gdp-sel">` +
                                `<option value="gauge">Gauge (+Patm)</option>` +
                                `<option value="abs">Absolute (bar·a)</option>` +
                            `</select>` +
                        `</div>` +
                    `</div>` +

                    `<div class="gdp-fld" style="margin-top:8px;">` +
                        `<label class="gdp-lbl" for="gDpElement">Primary Element (ISO 5167 / ASME)</label>` +
                        `<select id="gDpElement" class="gdp-sel">${elemOpts}</select>` +
                    `</div>` +

                    `<div class="gdp-grid3">` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpPipeD">Pipe D (mm)</label>` +
                            `<input type="text" id="gDpPipeD" class="gdp-inp" value="102.26" lang="en" inputmode="decimal">` +
                        `</div>` +
                        `<div class="gdp-fld" id="gDpBoreWrap">` +
                            `<label class="gdp-lbl" id="gDpBoreLbl" for="gDpBoreD">Bore d (mm)</label>` +
                            `<input type="text" id="gDpBoreD" class="gdp-inp" value="50" lang="en" inputmode="decimal">` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpCdOverride">Cd / K (Auto)</label>` +
                            `<input type="text" id="gDpCdOverride" class="gdp-inp" placeholder="Auto ISO" lang="en" inputmode="decimal">` +
                        `</div>` +
                    `</div>` +

                    `<div class="gdp-grid3">` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpPipeMat">Pipe Material</label>` +
                            `<select id="gDpPipeMat" class="gdp-sel">${matOpts}</select>` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpPlateMat">Element Mat.</label>` +
                            `<select id="gDpPlateMat" class="gdp-sel">${matOpts}</select>` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpRefTemp">Ref T (°C)</label>` +
                            `<input type="text" id="gDpRefTemp" class="gdp-inp" value="20" lang="en" inputmode="decimal">` +
                        `</div>` +
                    `</div>` +

                    `<div class="gdp-grid2">` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpFluid">Fluid Library</label>` +
                            `<select id="gDpFluid" class="gdp-sel">${fluidOpts}</select>` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpEosMode">Z &amp; Density Model</label>` +
                            `<select id="gDpEosMode" class="gdp-sel">` +
                                `<option value="manual">Manual Z / Design</option>` +
                                `<option value="pr_eos">Peng-Robinson EOS</option>` +
                            `</select>` +
                        `</div>` +
                    `</div>` +

                    `<div class="gdp-grid3">` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpMw">Mw (g/mol)</label>` +
                            `<input type="text" id="gDpMw" class="gdp-inp" value="28.9647" lang="en" inputmode="decimal">` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpKappa">κ (Cp/Cv)</label>` +
                            `<input type="text" id="gDpKappa" class="gdp-inp" value="1.40" lang="en" inputmode="decimal">` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpMu">Visc. μ (cP)</label>` +
                            `<input type="text" id="gDpMu" class="gdp-inp" value="0.0185" lang="en" inputmode="decimal">` +
                        `</div>` +
                    `</div>` +

                    `<div class="gdp-grid3" id="gDpEosRow" style="display:none;">` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpTc">Tc (K)</label>` +
                            `<input type="text" id="gDpTc" class="gdp-inp" value="132.53" lang="en" inputmode="decimal">` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpPc">Pc (bar a)</label>` +
                            `<input type="text" id="gDpPc" class="gdp-inp" value="37.86" lang="en" inputmode="decimal">` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpOmega">Acentric ω</label>` +
                            `<input type="text" id="gDpOmega" class="gdp-inp" value="0.0335" lang="en" inputmode="decimal">` +
                        `</div>` +
                    `</div>` +

                    `<div class="gdp-grid3" id="gDpBaseRow">` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpPBase">Base P (bar a)</label>` +
                            `<input type="text" id="gDpPBase" class="gdp-inp" value="1.01325" lang="en" inputmode="decimal">` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpTBase">Base T (°C)</label>` +
                            `<input type="text" id="gDpTBase" class="gdp-inp" value="0" lang="en" inputmode="decimal">` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpZBase">Base Zb</label>` +
                            `<input type="text" id="gDpZBase" class="gdp-inp" value="1" lang="en" inputmode="decimal">` +
                        `</div>` +
                    `</div>` +

                    `<div class="gdp-grid2">` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpExpOn">Gas Exp. Factor Y</label>` +
                            `<select id="gDpExpOn" class="gdp-sel">` +
                                `<option value="on">ON (ISO 5167)</option>` +
                                `<option value="off">OFF (Y = 1)</option>` +
                            `</select>` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpFaOn">Thermal Exp. Fa</label>` +
                            `<select id="gDpFaOn" class="gdp-sel">` +
                                `<option value="on">ON (ASME/ISO)</option>` +
                                `<option value="off">OFF (Fa = 1)</option>` +
                            `</select>` +
                        `</div>` +
                    `</div>` +

                    `<div class="gdp-grid2">` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpLfcMode">Low Flow Cutoff Mode</label>` +
                            `<select id="gDpLfcMode" class="gdp-sel">` +
                                `<option value="zero">Zero Drop (Rosemount/EJX)</option>` +
                                `<option value="linear">Linear Ramp (Yokogawa)</option>` +
                            `</select>` +
                        `</div>` +
                        `<div class="gdp-fld">` +
                            `<label class="gdp-lbl" for="gDpVcfMode">Liquid Thermal VCF</label>` +
                            `<select id="gDpVcfMode" class="gdp-sel">` +
                                `<option value="api">API MPMS 11.1 (Exp)</option>` +
                                `<option value="linear">Linear 1/(1+βΔT)</option>` +
                            `</select>` +
                        `</div>` +
                    `</div>` +

                    `<div id="gDpDiagBox" class="gdp-diag"></div>` +
                `</div>`;

            ca.appendChild(box);
            if (calc$('gDpPlateMat')) calc$('gDpPlateMat').value = 'ss316';

            const numIds = ['gDpPipeD', 'gDpBoreD', 'gDpCdOverride', 'gDpRefTemp', 'gDpMw', 'gDpKappa', 'gDpMu', 'gDpTc', 'gDpPc', 'gDpOmega', 'gDpPBase', 'gDpTBase', 'gDpZBase'];
            numIds.forEach(id => {
                const el = calc$(id);
                if (!el) return;
                el.addEventListener('input', () => {
                    calcSanitizeInput(el);
                    onGlobalDpParamChange();
                });
            });

            const selIds = ['gDpOutType', 'gDpPressType', 'gDpElement', 'gDpPipeMat', 'gDpPlateMat', 'gDpEosMode', 'gDpExpOn', 'gDpFaOn', 'gDpLfcMode', 'gDpVcfMode'];
            selIds.forEach(id => {
                const el = calc$(id);
                if (!el) return;
                el.addEventListener('change', onGlobalDpParamChange);
            });

            const flSel = calc$('gDpFluid');
            if (flSel) flSel.addEventListener('change', () => onGlobalDpFluidChange(false));
        }
    }

    function copyValueText(text) {
        vibrate(15);
        const clean = String(text || '').trim();
        if (!clean || clean === '---' || clean === 'ERR') {
            showToast('Nothing to copy');
            return;
        }
        const done = () => showToast('Copied: ' + clean);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(clean).then(done).catch(() => fallbackCopy(clean, done));
        } else {
            fallbackCopy(clean, done);
        }
    }

    function fallbackCopy(text, cb) {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            document.execCommand('copy');
            ta.remove();
            if (cb) cb();
        } catch (e) {
            showToast('Copy not supported');
        }
    }

    function attachCopyBtn(boxId, getTextFn) {
        const box = document.getElementById(boxId);
        if (!box) return;
        box.classList.add('copy-host');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'copy-mini-btn';
        btn.title = 'Copy Result';
        btn.setAttribute('aria-label', 'Copy Result');
        btn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
        btn.onclick = e => { e.stopPropagation(); copyValueText(getTextFn()); };
        box.appendChild(btn);
    }

    function initStickyHud() {
        const hud = document.createElement('div');
        hud.className = 'sticky-pv-hud';
        hud.id = 'stickyPvHud';
        hud.innerHTML = '<span class="calc-sim-led normal" id="hudLed"></span><span class="sticky-pv-val" id="hudPv">0.00</span><span class="sticky-pv-sep"></span><span class="sticky-pv-ma" id="hudMa">4.000 mA</span><span class="sticky-pv-pct" id="hudPct">0.0%</span>';
        hud.onclick = () => {
            vibrate(10);
            const rb = document.getElementById('resBox');
            if (rb) rb.scrollIntoView({ behavior: 'smooth', block: 'center' });
        };
        document.body.appendChild(hud);
        hudElement = hud;

        const resBox = document.getElementById('resBox');
        if (resBox && 'IntersectionObserver' in window) {
            const obs = new IntersectionObserver(entries => {
                hudResultOutOfView = !entries[0].isIntersecting;
                updateStickyPvHud();
            }, { threshold: 0.1 });
            obs.observe(resBox);
        }
    }

    function updateStickyPvHud() {
        if (!hudElement) return;
        const calcTab = document.getElementById('tab-calc');
        const isCalcActive = calcTab && calcTab.classList.contains('active');
        if (!isCalcActive || !hudResultOutOfView) {
            hudElement.classList.remove('visible');
            return;
        }
        const pvTxt = (calcEl.pvVal?.innerText || '0.00') + (calcEl.pvUnit?.innerText ? ' ' + calcEl.pvUnit.innerText : '');
        const mA = calcDamping.current();
        const maTxt = isNaN(mA) ? '--- mA' : mA.toFixed(3) + ' mA';
        const pctTxt = calcEl.pctDisplay?.innerText || '0.0%';
        document.getElementById('hudPv').textContent = pvTxt;
        document.getElementById('hudMa').textContent = maTxt;
        document.getElementById('hudPct').textContent = pctTxt.includes('|') ? pctTxt.split('|')[1].trim() : pctTxt;
        const hudLed = document.getElementById('hudLed');
        if (hudLed && calcEl.namurLed) hudLed.className = calcEl.namurLed.className;
        hudElement.classList.add('visible');
    }

    function initMaStepper() {
        const btnGrid = document.getElementById('btnGrid');
        if (btnGrid && btnGrid.parentElement) {
            const row = document.createElement('div');
            row.className = 'ma-stepper-row';
            row.id = 'maStepperRow';

            const undoBtn = document.createElement('button');
            undoBtn.type = 'button';
            undoBtn.className = 'ma-undo-btn';
            undoBtn.id = 'undoMaBtn';
            undoBtn.disabled = true;
            undoBtn.title = 'Undo mA';
            undoBtn.setAttribute('aria-label', 'Undo mA');
            undoBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
            undoBtn.onclick = calcUndoMa;
            row.appendChild(undoBtn);

            [-1, -0.1, 0.1, 1].forEach(delta => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'ma-step-btn';
                b.textContent = (delta > 0 ? '+' : '') + delta + ' mA';
                b.onclick = () => {
                    vibrate(12);
                    const smVal = calc$('sm').value;
                    if (!isMaMode(smVal)) return;
                    const cur = calcToNum(calcEl.mi.value);
                    const base = isNaN(cur) ? CALC_MA_MIN : cur;
                    const next = calcClamp(base + delta, 3.5, 21.5);
                    calcWriteMa(next);
                    calcOnMiInput();
                };
                row.appendChild(b);
            });
            btnGrid.parentElement.insertBefore(row, btnGrid);
        }
    }

    function calcSyncStepperState() {
        const disabled = !isMaMode(calc$('sm').value);
        document.querySelectorAll('#maStepperRow .ma-step-btn').forEach(b => b.disabled = disabled);
        calcSyncUndoState();
    }

    function initMaUndo() {
        [calcEl.mi, calcEl.actualPV, calcEl.actualDP].filter(Boolean)
            .forEach(el => el.addEventListener('blur', calcCloseUndoSession));
        calcEl.mi.addEventListener('focus', () => { calcMaSnap = calcToNum(calcEl.mi.value); });
        calcEl.mi.addEventListener('input', () => {
            const v = calcToNum(calcEl.mi.value);
            calcMarkMaChange(calcMaSnap, v);
            calcMaSnap = v;
        });
    }

    function initCopyButtons() {
        attachCopyBtn('resBox', () => (calcEl.pvVal?.innerText || '') + (calcEl.pvUnit?.innerText ? ' ' + calcEl.pvUnit.innerText : ''));
        attachCopyBtn('convResultBox', () => (document.getElementById('convResult')?.innerText || '') + ' ' + (document.getElementById('convToUnit')?.innerText || ''));
        attachCopyBtn('oleoResultBox', () => (document.getElementById('oleoResult')?.innerText || '') + ' kg/m³');
    }

    function initLogSyncButton() {
        const logModeSel = document.getElementById('log-vMode');
        if (logModeSel && logModeSel.parentElement) {
            const syncBtn = document.createElement('button');
            syncBtn.type = 'button';
            syncBtn.className = 'sync-conv-btn';
            syncBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg><span>Import Range from Converter</span>';
            syncBtn.onclick = () => {
                vibrate(20);
                logSyncConfigFromConverter(false);
            };
            logModeSel.parentElement.insertBefore(syncBtn, logModeSel);
        }
    }

    function initFlowStepsSwitch() {
        const STORAGE_KEY = 'show_flow_steps';
        let isOn = true;
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved !== null) isOn = (saved === '1');
        } catch (e) {}

        const buttons = [];
        function applyState() {
            document.body.classList.toggle('hide-flow-steps', !isOn);
            buttons.forEach(btn => {
                btn.classList.toggle('on', isOn);
                const txt = btn.querySelector('.flow-switch-txt');
                if (txt) txt.textContent = isOn ? 'ON' : 'OFF';
            });
        }

        function createSwitchRow() {
            const row = document.createElement('div');
            row.className = 'flow-switch-row';
            row.innerHTML = `
                <span class="flow-switch-lbl">ALUR KONVERSI</span>
                <button type="button" class="flow-switch-btn">
                    <span class="flow-switch-track"><span class="flow-switch-knob"></span></span>
                    <span class="flow-switch-txt">ON</span>
                </button>
            `;
            const btn = row.querySelector('.flow-switch-btn');
            btn.addEventListener('click', () => {
                vibrate(15);
                isOn = !isOn;
                try { localStorage.setItem(STORAGE_KEY, isOn ? '1' : '0'); } catch (e) {}
                applyState();
            });
            buttons.push(btn);
            return row;
        }

        const ppBox = document.getElementById('pp');
        if (ppBox && !ppBox.querySelector('.flow-switch-row')) {
            ppBox.appendChild(createSwitchRow());
        }

        const adcBox = document.getElementById('adcDacInfoBox');
        if (adcBox) {
            ensureAdcFlowDisplay(adcBox);
            if (!adcBox.querySelector('.flow-switch-row')) {
                adcBox.appendChild(createSwitchRow());
            }
        }

        applyState();
    }


    /* ====================================================================
       22. PWA: SERVICE WORKER & BUBBLE INSTALL
       ==================================================================== */
    function initPWA() {
        if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('./sw.js').then(reg => {
                    reg.addEventListener('updatefound', () => {
                        const nw = reg.installing;
                        if (!nw) return;
                        nw.addEventListener('statechange', () => {
                            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                                showToast('App updated! Reload for latest version');
                            }
                        });
                    });
                }).catch(() => {});
            });
        }

        const bubble = document.getElementById('installPWA');
        const installBtn = document.getElementById('installPwaBtn');
        const closeBtn = document.getElementById('installPwaClose');
        const subText = document.getElementById('installPwaSub');
        if (!bubble || !installBtn || !closeBtn) return;

        const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
        if (isStandalone) return;

        const DISMISS_KEY = 'pwa_install_dismissed_at';
        try {
            const lastDismiss = parseInt(localStorage.getItem(DISMISS_KEY) || '0', 10);
            if (Date.now() - lastDismiss < 24 * 60 * 60 * 1000) return;
        } catch (e) {}

        let deferredPrompt = null;

        function showBubble() {
            bubble.classList.add('show');
        }
        function hideBubble(saveDismiss) {
            bubble.classList.remove('show');
            if (saveDismiss) {
                try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
            }
        }

        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            deferredPrompt = e;
            if (subText) subText.textContent = 'Akses cepat & mode offline di perangkat';
            installBtn.style.display = '';
            setTimeout(showBubble, 800);
        });

        installBtn.addEventListener('click', async () => {
            vibrate(15);
            if (!deferredPrompt) return;
            deferredPrompt.prompt();
            const choice = await deferredPrompt.userChoice;
            deferredPrompt = null;
            if (choice && choice.outcome === 'accepted') {
                hideBubble(false);
                showToast('Installing app...');
            } else {
                hideBubble(true);
            }
        });

        closeBtn.addEventListener('click', () => {
            vibrate(10);
            hideBubble(true);
        });

        window.addEventListener('appinstalled', () => {
            deferredPrompt = null;
            hideBubble(false);
            showToast('App installed!');
        });

        const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
        const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
        if (isIOS && isSafari) {
            installBtn.style.display = 'none';
            if (subText) subText.textContent = 'Tap Share (↑) lalu "Add to Home Screen"';
            setTimeout(showBubble, 1200);
        }
    }


    /* ====================================================================
       23. API PUBLIK - satu-satunya yang keluar ke global
       ==================================================================== */
    const PUBLIC_API = {
        // tema, tab, modal
        setTheme, toggleThemeMenu, switchTab, openSpecModal, closeSpecModal,
        // utilitas
        vibrate, showToast, escapeHtml, calcToNum, calcSanitizeInput,
        // konverter tekanan
        convertUnit, swapConvUnit,
        // kalkulator
        calcSp, calcOnMiInput, calcActualToMA, calcActualDPToMA, calcOnDpDirChange,
        calcOnParamChange, calcOnCjcChange,
        calcTglS, calcTglF, calcTglP, calcClr,
        toggleEjxFlowFixed, toggleEjxBenchMode,
        toggleGlobalDpStd, onGlobalDpFluidChange, onGlobalDpParamChange,
        toggleFlowPopup, openFlowPopup, closeFlowPopup,
        toggleDampingPanel, calcResetDamping, calcStartDampingLoop, calcStopDampingLoop,
        calcScheduleUpdate, calcUpd, calcSaveState, calcSaveStateDebounced,
        calcSetCalibMode, calcCalibToRaw, calcMvToTarget, calcApplyCalib,
        calcToggleRefTable, calcSetRefMode, calcBuildCustomInputs, calcApplyCustomPoints,
        // log verifikasi
        logSetDir, logSetState, logSetTolMode, logChgMode, logUpd, logConvLive,
        logAddLog, logAutoStep, logImportRefTable, logSyncConfigFromConverter,
        logClearLogs, logResetAll, logDeleteRow, logSavePdf, logSaveSettings,
        logValidateRange, logRecalcAllRows, logRebuildTable, logDrawChart,
        logUpdateTolUnit, logUpdateTableWarn, logUpdateLiveMetrics,
        logOnRowMeasInput, logOnRowMeasBlur, logOnRowMeasKey
    };

    function exposePublicApi() {
        window.InstrumentApp = Object.freeze({
            version: APP_VERSION,
            ...PUBLIC_API,
            math: Object.freeze({
                calcSensorTempToRaw, calcSensorRawToTemp,
                calcPT100_TtoR, calcPT100_RtoT,
                calcTcK_TtoV, calcTcK_mVToTemp,
                calcTcS_TtoV, calcTcS_VtoT,
                calcPengRobinsonZ, calcRealGasDensityKgM3,
                calcSteamSatPressureBar, calcSteamSatTempC,
                calcIsoGeometry, calcIsoDischargeCoeff, calcIsoExpansionFactor,
                calcSolveIso5167Point
            })
        });
        Object.keys(PUBLIC_API).forEach(name => {
            if (name in window) console.warn(`[InstrumentApp] nama global bentrok: ${name}`);
            window[name] = PUBLIC_API[name];
        });
    }


    /* ====================================================================
       24. INIT (urutan penting)
       ==================================================================== */
    function initCalculator() {
        const hasSavedCalc = calcLoadState();
        if (!hasSavedCalc) {
            calcRefMode = 'custom';
            document.getElementById('refModeStandard').classList.remove('active');
            document.getElementById('refModeCustom').classList.add('active');
            document.getElementById('customRefPanel').style.display = 'block';
            document.getElementById('standardRefTable').style.display = 'none';
            document.getElementById('customPointCount').value = '0';
            calcBuildCustomInputs();
        } else if (calcRefMode === 'custom') {
            const hasAnyCustom = [1, 2, 3, 4, 5].some(i => {
                const el = document.getElementById('customVal' + i);
                return el && el.value.trim() !== '';
            });
            if (hasAnyCustom) calcApplyCustomPoints(true);
        }
        calcTglS();
        calcTglF();
        calcTglP();
        calcSetCalibMode(calibMode || 'target');
        calcScheduleUpdate();
    }

    function initLog() {
        log$('log-date').value = todayISO();
        logLoadSettings();
        logLoadLogs();
        logUpdateTolUnit();
        log$('log-clampMsg').innerText = logGetClampMsg();
        logChgMode();
        logDrawChart();
    }

    function persistAll() {
        calcSaveState();
        logSaveSettings();
        logSaveLogs();
    }

    exposePublicApi();
    bindGlobalEvents();
    injectStyles();
    initGlobalDpUi(); // harus sebelum initCalculator() agar elemen tersuntik dimuat dari localStorage
    initStickyHud();
    initMaStepper();
    initMaUndo();
    initCopyButtons();
    initLogSyncButton();
    loadTheme();
    initCalculator();
    initLog();
    window.addEventListener('beforeunload', persistAll);
    initPWA();
    initFlowStepsSwitch();
    initFlowPopup();
    initEjxBenchAutoOff();
})();