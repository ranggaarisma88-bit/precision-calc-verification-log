/*    ====================================================================
script.js - Signal Converter, Global DP Flow & Verification Log
PETA ISI
 1 Konstanta          9  Damping             15-20 Log verifikasi
 2 State              10 Tampilan hasil            (adapter saja ->
 3 Utilitas           11 Mode & input               verification-log.js)
 4 Tema & modal       12 Kalibrasi sensor    20b Popup alur flow
 5 Konverter tekanan  13 Tabel referensi     21 UI tambahan & Global DP
 6 Matematika sensor  14 Reset               22 PWA
 7 Simpan & muat      8  Flow engine         23 API publik
(adapter saja)       24 Init

ATURAN SAAT UPGRADE
- Semua kode ada di dalam satu fungsi pembungkus (tidak bocor ke global).
- Ubah fungsi di tempat aslinya. JANGAN menimpa ulang di akhir file.
- RUMUS FLOW (Peng-Robinson, IF97, ISO 5167, EJX-MV, kompensasi, LFC, invers
  PV -> mA) ada di flow-engine.js, BUKAN di sini. Bagian 8 hanya
  menyambungkan engine ke field HTML. Ubah rumus di flow-engine.js lalu
  jalankan: node flow-engine.test.js
- FITUR LOG VERIFIKASI (pengaturan, range & PV, tabel, import, auto step,
  grafik, cetak / PDF, state log, kunci localStorage log_*) ada di
  verification-log.js, BUKAN di sini. Bagian 15-20 hanya menyuntikkan
  helper bersama (VerificationLog.create) dan menerima fungsi log yang
  dipakai bagian lain. State log privat di modul itu.
- Urutan <script> di index.html:
  flow-engine.js -> verification-log.js -> script.js -> oleo-density.js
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
  const APP_VERSION = '2.6.0';
  const DEFAULT_THEME = 'industrial';
  
  const THEME_COLORS = {
    industrial: '#0c0d10',
    oled:       '#000000',
    light:      '#eef1f6',
    blue:       '#070b14',
    carbon:     '#000000',
    premium:    '#06060a'
  };

  // Mesin flow dipisah ke flow-engine.js (harus dimuat SEBELUM script.js).
  // Naikkan EXPECTED_FLOW_API bersama API_VERSION di flow-engine.js bila bentuk io / ekspor berubah.
  const EXPECTED_FLOW_API = 4;
  const FE = window.FlowEngine;
  if (!FE || FE.API_VERSION !== EXPECTED_FLOW_API) {
    throw new Error('flow-engine.js belum dimuat atau versinya tidak cocok (butuh API ' + EXPECTED_FLOW_API + '). ' +
      'Pastikan <script src="./flow-engine.js"> ada SEBELUM script.js dan ikut di-cache sw.js.');
  }

  // Modul Log Verifikasi dipisah ke verification-log.js (dimuat SEBELUM script.js, setelah flow-engine.js).
  // Naikkan EXPECTED_LOG_API bersama API_VERSION di verification-log.js bila bentuk deps / ekspor berubah.
  const EXPECTED_LOG_API = 1;
  const VL = window.VerificationLog;
  if (!VL || VL.API_VERSION !== EXPECTED_LOG_API) {
    throw new Error('verification-log.js belum dimuat atau versinya tidak cocok (butuh API ' + EXPECTED_LOG_API + '). ' +
      'Pastikan <script src="./verification-log.js"> ada SEBELUM script.js dan ikut di-cache sw.js.');
  }

  const { calcToNum, calcClamp, isFlowMode, isLinearMode } = FE;
  const { pressureToBar, FLOW_OUT_UNITS, STD_PATM_BAR, PIPE_MATERIALS, DP_ELEMENTS, FLUID_LIBRARY } = FE.constants;

  // Fungsi murni engine yang ikut diekspos di InstrumentApp.math (bagian 23) dan dipakai UI
  const {
    calcPengRobinsonZ, calcRealGasDensityKgM3, calcIf97Region2V, calcIf97Steam,
    calcSteamSatPressureBar, calcSteamSatTempC,
    calcIsoGeometry, calcIsoDischargeCoeff, calcIsoExpansionFactor, calcSolveIso5167Point,
    calcDpUnitToBarFactor, ejxFormulaText,
    calcLinearDensityKgM3, calcCoriolisConvert, calcTotalizerFromRate
  } = FE.math;

  const GLOBAL_DP_FIELD_IDS = [
    'ejxPBase', 'ejxZBase', 'ejxPressType', 'ejxAdvComp',
    'gDpStdMode', 'gDpOutType', 'gDpElement', 'gDpPipeD', 'gDpBoreD',
    'gDpCdOverride', 'gDpPipeMat', 'gDpPlateMat', 'gDpRefTemp',
    'gDpFluid', 'gDpEosMode', 'gDpMw', 'gDpTc', 'gDpPc', 'gDpOmega',
    'gDpKappa', 'gDpMu', 'gDpPressType', 'gDpPBase', 'gDpTBase',
    'gDpZBase', 'gDpExpOn', 'gDpFaOn', 'gDpLfcMode', 'gDpVcfMode'
  ];

  // Coriolis (fm = 'co'): PV <-> mA linear murni; field di bawah hanya untuk konversi massa/volume (tampilan)
  const CORIOLIS_DEFAULTS = Object.freeze({
    coBasis: 'mass', coRhoMode: 'live', coRhoAct: '', coTempAct: '',
    coSlope: '0.65', coRhoRef: '', coTref: '50', coCutoff: '', coDurationMin: '',
    coLfcMode: 'clamp',    // 'clamp' (default) = PV & mA dipotong ke 0 (Promass LFC) | 'display' = PV & mA linear murni
    coTotEnable: false     // checkbox: tampilkan Totalizer Sim (disimpan sebagai boolean)
  });
  const CORIOLIS_FIELD_IDS = Object.keys(CORIOLIS_DEFAULTS);
  // Satuan PV per basis Coriolis (dipakai kolom UNIT, label, tabel, dan popup alur konversi)
  const CO_BASIS_UNIT = Object.freeze({ mass: 'kg/h', mass_th: 't/h', vol: 'm³/h' });

  const CALC_MA_MIN = 4, CALC_MA_MAX = 20, CALC_MA_SPAN = 16;
  const CALC_TABLE_POINTS = [0, 25, 50, 75, 100];
  const CALC_SIEMENS_MAX = 27648, CALC_AB_MAX = 32767, CALC_MITSUBISHI_MAX = 4000, CALC_AB_RAW_LOW = 3277, CALC_AB_RAW_HIGH = 16384;
  
  // Siemens S7 4-20 mA: modul tetap membaca di luar 0..27648 (under-range / over-range)
  const CALC_SIEMENS_UNDER = -4864, CALC_SIEMENS_OVER = 32511;
  const CALC_NAMUR = { faultLow: 3.6, low: 3.8, high: 20.5, faultHigh: 21.0 };
  
  // Undo mA: jendela satu rangkaian perubahan (ms) & toleransi "nilai sama" (mA)
  const CALC_UNDO_WINDOW_MS = 700, CALC_UNDO_EPS = 0.0005;

  // Konstanta sensor temperatur (IEC 60751 & NIST ITS-90)
  const CALC_PT100_A = 3.9083e-3, CALC_PT100_B = -5.775e-7, CALC_PT100_C = -4.183e-12, CALC_PT100_R0 = 100;

  const CALC_TC_S_LOW = [
    0, 5.40313308631e-3, 1.25934289740e-5, -2.32477968689e-8,
    3.22028823036e-11, -3.31465196389e-14, 2.55744251786e-17,
    -1.25068871393e-20, 2.71443176145e-24
  ];
  // NIST ITS-90 Type S: semua rentang memakai pangkat T (bukan T - 1064.18)
  const CALC_TC_S_MID = [
    1.32900444085, 3.34509311344e-3, 6.54805192818e-6,
    -1.64856259209e-9, 1.29989605174e-14
  ];
  const CALC_TC_S_HIGH = [
    1.46628232636e2, -2.58430516752e-1, 1.63693574641e-4,
    -3.30439046987e-8, -9.43223690612e-15
  ];

  const CALC_TC_K_LOW = [
    0.0, 3.94501280250e-2, 2.36223735980e-5, -3.28589067840e-7,
    -4.99048287770e-9, -6.75090591730e-11, -5.74103274280e-13,
    -3.10888728940e-15, -1.04516093650e-17, -1.98892668780e-20,
    -1.63226974860e-23
  ];
  const CALC_TC_K_HIGH = [
    -1.76004136860e-2, 3.89212049750e-2, 1.85587700320e-5,
    -9.94575928740e-8, 3.18409457190e-10, -5.60728448890e-13,
    5.60750590590e-16, -3.20207200030e-19, 9.71511471520e-23,
    -1.21047212750e-26
  ];
  const CALC_TC_K_HIGH_A = [1.18597600000e-1, -1.18343200000e-4, 1.26968600000e2];

  const CALC_TC_K_INV_LOW = [
    0.0, 2.5173462e1, -1.1662878, -1.0833638, -8.9773540e-1,
    -3.7342377e-1, -8.6632643e-2, -1.0450598e-2, -5.1920577e-4
  ];
  const CALC_TC_K_INV_MID = [
    0.0, 2.508355e1, 7.860106e-2, -2.503131e-1, 8.315270e-2,
    -1.228034e-2, 9.804036e-4, -4.413030e-5, 1.057734e-6, -1.052755e-8
  ];
  const CALC_TC_K_INV_HIGH = [
    -1.318058e2, 4.830222e1, -1.646031, 5.464731e-2,
    -9.650715e-4, 8.802193e-6, -3.110810e-8
  ];

  const CALC_SENSOR_LIMITS = {
    pt: { minT: -200, maxT: 850,  unit: 'Ω'  },
    tk: { minT: -270, maxT: 1372, unit: 'mV' },
    ts: { minT: -50,  maxT: 1768, unit: 'mV' }
  };

  // Konstanta & state log pindah ke verification-log.js
  const CALC_PCT_BUTTONS = {
    linear: [
      [0, '0%'], [25, '25%'], [50, '50%'], [75, '75%'], [100, '100%']
    ],
    // Nilai = % FLOW. Pengkuadratan ke % DP dilakukan di calcFlowTargetToMA
    flow: [
      [0, 'F0%'], [25, 'F25%'], [50, 'F50%'], [75, 'F75%'], [100, 'F100%']
    ],
    flowBi: [
      [-100, 'F-100%'], [-50, 'F-50%'], [0, 'F0%'],
      [50, 'F+50%'], [100, 'F+100%']
    ]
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
  let flowPopupOpen = false; // status popup alur konversi flow

  // Undo mA: satu langkah, tidak disimpan ke localStorage
  let calcPrevMa = null;       // mA sebelum satu rangkaian perubahan terakhir
  let calcPrevMaOpen = false;  // true selama rangkaian perubahan itu masih berjalan
  let calcPrevMaTimer = null;
  let calcSrcMode = 'ma';      // SOURCE aktif: 'ma' | 'dp' | 'pv' (Flow/PV). Kolom lain = hasil hitungan
  let calcMaSnap = NaN;        // mA terakhir yang diketahui = nilai "sebelum" untuk ketikan berikutnya

  // EJX-MV Bench Test (SP = DP)
  let ejxBenchActive = false; // true selama mode bench ON
  let ejxBenchAutoKey = '';   // kunci input terakhir yang mengisi Actual P otomatis
  let ejxPaBackup = '';       // nilai Actual P manual sebelum mode bench dinyalakan

  // State log (logData, dst.) ada di verification-log.js (privat modul)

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
  const isReverseMa = () => calc$('sm')?.value === 'ma-rev';
  
  const calcMaToDpPct = mA => isReverseMa()
    ? (CALC_MA_MAX - mA) / CALC_MA_SPAN
    : (mA - CALC_MA_MIN) / CALC_MA_SPAN;
    
  const calcDpPctToMa = dpPct =>
    CALC_MA_MIN + (isReverseMa() ? 1 - dpPct : dpPct) * CALC_MA_SPAN;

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
    
    const v = calcToNum(i.value);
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
    const eff = mode === 'pt'
      ? raw - (isFinite(leadOhm) ? leadOhm : 0)
      : raw + (mode === 'tk' ? calcTcK_TtoV(cj) : calcTcS_TtoV(cj));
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
        srcMode: calcSrcMode,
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
      
      [...GLOBAL_DP_FIELD_IDS, ...CORIOLIS_FIELD_IDS].forEach(id => {
        const el = calc$(id);
        if (el) data[id] = el.type === 'checkbox' ? el.checked : el.value;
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
      
      const setSelect = (id, fallback) => {
        const el = calc$(id);
        if (!el) return;
        const val = data[id];
        if (val && Array.from(el.options).some(o => o.value === val)) el.value = val;
        else if (fallback !== undefined) el.value = fallback;
      };
      
      const setVal = (id, key = id) => {
        const el = calc$(id);
        if (el && data[key] !== undefined) el.value = data[key];
      };

      setSelect('sm', 'ma');
      setVal('cjcTemp');
      setVal('leadOhm');
      setVal('lrv');
      setVal('urv');
      setVal('unit');
      
      if (data.mi !== undefined) {
        calc$('mi').value = data.mi;
        calcDamping.seed(calcToNum(data.mi));
      }
      
      setVal('actualPV');
      setVal('actualDP');
      
      if (['ma', 'dp', 'pv'].includes(data.srcMode)) calcSrcMode = data.srcMode;
      setVal('damping');
      if (data.dampingMode) calc$('dampingMode').value = data.dampingMode;
      setSelect('fm');
      
      if (calc$('ejxFixedMode')) calc$('ejxFixedMode').value = data.ejxFixedMode === 'on' ? 'on' : 'off';
      setVal('flowCalcFixed');
      if (calc$('ejxBenchMode')) calc$('ejxBenchMode').value = data.ejxBenchMode === 'on' ? 'on' : 'off';
      setVal('ejxSpOffset');
      setVal('ejxBaseTemp');
      
      if (data.dpDir && calc$('dpDir')) calc$('dpDir').value = data.dpDir;
      if (data.flowBasis && calc$('flowBasis')) calc$('flowBasis').value = data.flowBasis;
      setVal('lfcPct');
      setVal('td');
      setVal('ta');
      setVal('pd');
      setVal('pa');
      setVal('zd');
      setVal('za');
      setVal('pAtm');
      setVal('rhoD');
      setVal('rhoA');
      setVal('oilBeta');
      setVal('ffc');
      
      if (data.ffm) calc$('ffm').value = data.ffm;
      if (data.pb) calc$('pb').value = data.pb;
      setVal('dpLrv');
      setVal('dpUrv');
      setVal('dpUnit');
      if (data.dpShowMode) calc$('dpShowMode').value = data.dpShowMode;
      if (data.calibMode) calibMode = data.calibMode;
      setVal('calibTarget');
      setVal('calibSensorMv');
      
      [...GLOBAL_DP_FIELD_IDS, ...CORIOLIS_FIELD_IDS].forEach(id => {
        const el = calc$(id);
        if (!el || data[id] === undefined) return;
        if (el.type === 'checkbox') {
          el.checked = data[id] === true;
        } else if (el.tagName === 'SELECT') {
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
      
      setVal('convInput');
      if (data.convFrom && calc$('convFrom')) calc$('convFrom').value = data.convFrom;
      if (data.convTo && calc$('convTo')) calc$('convTo').value = data.convTo;
      convertUnit();
      
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ====================================================================
  8. FLOW ENGINE - adapter ke flow-engine.js
  Rumus & logika flow ada di flow-engine.js. Di sini hanya menyambungkan:
  - io.str      : membaca isi field HTML berdasarkan id
  - io.maToDpPct / io.dpPctToMa : skala sinyal (sadar mode mA terbalik)
  Nama fungsi di bawah sama dengan sebelum dipisah, sehingga bagian 9-24
  memanggilnya seperti biasa.
  ==================================================================== */
  const flowEngine = FE.create({
    str: id => calc$(id)?.value ?? '',
    maToDpPct: mA => calcMaToDpPct(mA),
    dpPctToMa: dpPct => calcDpPctToMa(dpPct)
  });

  const {
    calcReadNum, isEjxMvActive, isGlobalDpActive,
    calcGetDpRange, calcEjxSpOffset, calcGetEjxGasParams, calcGetFlowCompensation,
    calcFlowTargetToMA, calcComputePV, calcInvertPVtoMA
  } = flowEngine;

  // Bukan flow (sensor suhu), tetap di sini: koreksi CJC & tahanan kabel
  function calcReadSensorComp() {
    return { cjc: calcReadNum('cjcTemp', 0), lead: calcReadNum('leadOhm', 0) };
  }

  /* ====================================================================
  9. KALKULATOR - DAMPING (satu-satunya tempat, berlaku di semua mode sensor)
  ==================================================================== */
  // Filter low-pass orde satu: output += (1 - e^(-dt/tau)) * (input - output)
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

  // Alias untuk index.html / script eksternal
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
    if (calc$('fm')?.value === 'co') {
      // Coriolis: satuan mengikuti kolom UNIT; bila kosong, pakai satuan PV Basis
      return (calc$('unit')?.value || '').trim() || CO_BASIS_UNIT[calcCoriolisPvBasis()];
    }
    if (isFlowMode(calc$('fm')?.value) && isGlobalDpActive()) {
      const ot = calc$('gDpOutType')?.value || 'ratio';
      if (ot !== 'ratio' && FLOW_OUT_UNITS[ot]) return FLOW_OUT_UNITS[ot];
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

  function calcHideAoFlow() {
    if (calc$('aoFlowLine')) calc$('aoFlowLine').style.display = 'none';
  }

  function calcHideDpInfo() {
    if (calc$('dpInfoLine')) calc$('dpInfoLine').style.display = 'none';
    calcHideAoFlow();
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
    const statusColors = { low: 'var(--yellow)', high: 'var(--orange)' };
    const col = statusColors[namurResult.status];
    if (col) {
      calcEl.mi.style.borderColor = col;
      calcEl.mi.style.color = col;
      calcEl.pvVal.style.color = col;
    } else {
      calcEl.pvVal.style.color = 'var(--green)';
    }
    return false;
  }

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
    calcRenderCoriolis(pvData);
    
    const progressLinear = document.getElementById('progressLinear');
    const progressFlow = document.getElementById('progressFlow');
    const clampedPct = calcClamp(pvData.dpPct, 0, 1);
    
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
          `DP: ${pvData.dpNorm > 0 ? '+' : ''}${(pvData.dpNorm * 100).toFixed(1)}% | ` +
          `Flow: ${pvData.flowPct > 0 ? '+' : ''}${(pvData.flowPct * 100).toFixed(1)}%${lfcTag}`;
      } else {
        const flowPctVal = calcClamp(pvData.flowPct, 0, 1);
        calcSetBarSpan(dpBar, clampedPct, false);
        calcSetBarSpan(flowBar, flowPctVal, false);
        if (dpPctEl) dpPctEl.textContent = (clampedPct * 100).toFixed(0) + '%';
        if (flowPctEl) flowPctEl.textContent = (flowPctVal * 100).toFixed(0) + '%';
        calcEl.pctDisplay.textContent =
          `DP: ${(pvData.dpPct * 100).toFixed(1)}% | Flow: ${(pvData.flowPct * 100).toFixed(1)}%${lfcTag}`;
      }
    } else {
      if (progressLinear) progressLinear.style.display = 'block';
      if (progressFlow) progressFlow.style.display = 'none';
      calcSetBarSpan(document.getElementById('progressBar'), clampedPct, false);
      calcEl.pctDisplay.textContent = (pvData.dpPct * 100).toFixed(1) + '%';
    }
    
    calcUpdateAoFlow(pvData.result, lrv, urv, fmMode);
    calcUpdateGlobalDiagnostics(pvData);
    
    const dpShowMode = calc$('dpShowMode')?.value || 'off';
    if (!isLinearMode(fmMode) && dpShowMode === 'on') {
      const dpRng = calcGetDpRange(pvData.isBiDir);
      const dpActualInfo = dpRng.lrv + pvData.dpPct * (dpRng.urv - dpRng.lrv);
      if (calc$('dpInfoLine')) calc$('dpInfoLine').style.display = 'block';
      
      // ACTUAL DP sudah tampil di kolom simulasi -> jangan ulang nilai DP mentah, sisakan ringkasan faktor
      const hideRawDp = !!calcEl.actualDPbox && calcEl.actualDPbox.style.display !== 'none';
      if (calc$('dpRawPart')) calc$('dpRawPart').style.display = hideRawDp ? 'none' : '';
      if (calc$('cfInfoText')) calc$('cfInfoText').style.marginLeft = hideRawDp ? '0' : '';
      if (calc$('dpVal')) calc$('dpVal').innerText = dpActualInfo.toFixed(2);
      if (calc$('dpUnitDisplay')) calc$('dpUnitDisplay').innerText = dpRng.unit;
      
      if (calc$('cfInfoText')) {
        const lfcNote = pvData.lfcActive ? ' · LFC' : '';
        if (pvData.ejx) {
          const e = pvData.ejx;
          const yNote = Math.abs(e.yFactor - 1) > 1e-5 ? ' · Y:' + e.yFactor.toFixed(4) : '';
          const zNote = Math.abs(e.zAct - 1) > 1e-4 ? ' · Zf:' + e.zAct.toFixed(4) : '';
          const ffNote = Math.abs(e.ffFactor - 1) > 1e-4 ? ' · FF:×' + e.ffFactor.toFixed(4) : '';
          calc$('cfInfoText').innerText = `(EJX-MV C:${e.cFixed}${yNote}${zNote}${ffNote}${lfcNote})`;
        } else if (pvData.iso) {
          const iso = pvData.iso;
          calc$('cfInfoText').innerText = `(ISO 5167 Cd:${iso.Cd.toFixed(4)} · Y:${iso.Y.toFixed(4)} · ρ:${iso.rhoF.toFixed(3)} · Re:${Math.round(iso.ReD).toLocaleString()}${lfcNote})`;
        } else {
          calc$('cfInfoText').innerText = `(CF: ×${pvData.cf.toFixed(4)}${lfcNote})`;
        }
      }
    } else if (calc$('dpInfoLine')) {
      calc$('dpInfoLine').style.display = 'none';
    }
    return pvData.dpPct;
  }

  function calcFormatPlcPvStep(pvData, lrv, urv, unit, fmMode) {
    if (!pvData || !pvData.valid || isNaN(pvData.result)) return '';
    const span = fmtNum(urv - lrv);
    const unitSafe = escapeHtml(unit);
    const pvPrefix = isReverseMa() ? 'PV (Rev):' : 'PV:';
    const lfcTag = pvData.lfcActive ? (pvData.lfcMode === 'linear' ? ' (LFC-Lin)' : ' (LFC)') : '';
    
    if (pvData.ejx) {
      return `${pvPrefix} ${ejxFormulaText(pvData.ejx, pvData.isBiDir)} = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
    }
    if (pvData.iso) {
      const iso = pvData.iso;
      return `${pvPrefix} ISO 5167 (Cd=${iso.Cd.toFixed(4)}, E=${iso.E.toFixed(3)}, Y=${iso.Y.toFixed(4)}, ρ=${iso.rhoF.toFixed(3)}, ΔP=${iso.dpActual.toFixed(2)} ${escapeHtml(iso.dpUnit)}) = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
    }
    if (isLinearMode(fmMode)) {
      const dpPctStr = (pvData.dpPct * 100).toFixed(2) + '%';
      if (lrv === 0) return `${pvPrefix} 0 + (${dpPctStr} × ${span}) = ${pvData.result.toFixed(2)} ${unitSafe}`;
      return `${pvPrefix} ${lrv} + (${dpPctStr} × ${span}) = ${lrv} ${fmtSignedTerm(pvData.dpPct * span, 2)} = ${pvData.result.toFixed(2)} ${unitSafe}`;
    }
    if (pvData.isBiDir) {
      const dpSignedStr = `${pvData.dpNorm < 0 ? '-' : ''}√${(Math.abs(pvData.dpNorm) * 100).toFixed(2)}%`;
      const cfTxt = Math.abs(pvData.cf - 1) > 1e-4 ? ` × ${pvData.cf.toFixed(4)}` : '';
      if (lrv < 0 && urv > 0) {
        const refLim = pvData.flowPct >= 0 ? urv : Math.abs(lrv);
        return `${pvPrefix} ${dpSignedStr} × ${refLim}${cfTxt} = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
      }
      return `${pvPrefix} (${fmtNum((lrv + urv) / 2)} + ${dpSignedStr}×${fmtNum(span / 2)})${cfTxt} = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
    }
    const dpPctStr = (Math.max(0, pvData.dpNorm) * 100).toFixed(2) + '%';
    if (Math.abs(pvData.cf - 1) > 1e-4) {
      return `${pvPrefix} (${lrv} + √${dpPctStr}×${span}) × ${pvData.cf.toFixed(4)} = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
    }
    if (lrv === 0) {
      return `${pvPrefix} 0 + (√${dpPctStr} × ${span}) = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
    }
    return `${pvPrefix} ${lrv} + (√${dpPctStr} × ${span}) = ${lrv} ${fmtSignedTerm(pvData.flowPct * span, 2)} = ${pvData.result.toFixed(2)} ${unitSafe}${lfcTag}`;
  }

  function calcUpdatePLCRegister(pctElecUncapped) {
    const pbVal = calc$('pb').value;
    const plcRangeEl = document.getElementById('plcRangeDisplay');
    if (pbVal === 'hi') return;
    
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
    
    let reg, rangeText, step1;
    if (pbVal === 'abraw') {
      const spanRaw = CALC_AB_RAW_HIGH - CALC_AB_RAW_LOW;
      reg = Math.round(CALC_AB_RAW_LOW + usedPct * spanRaw);
      rangeText = `Range: ${CALC_AB_RAW_LOW.toLocaleString()} - ${CALC_AB_RAW_HIGH.toLocaleString()} (AB Raw)`;
      step1 = `CNT: (${reg.toLocaleString()} - ${CALC_AB_RAW_LOW.toLocaleString()}) ÷ ${spanRaw.toLocaleString()} = ${pctText}${clampTag}`;
    } else {
      const maxReg = pbVal === '27648' ? CALC_SIEMENS_MAX : pbVal === '32767' ? CALC_AB_MAX : CALC_MITSUBISHI_MAX;
      const plcName = pbVal === '27648' ? 'Siemens S7' : pbVal === '32767' ? 'Allen Bradley' : 'Mitsubishi FX';
      reg = Math.round(usedPct * maxReg);
      rangeText = `Range: 0 - ${maxReg.toLocaleString()} (${plcName})`;
      step1 = `CNT: ${reg.toLocaleString()} ÷ ${maxReg.toLocaleString()} = ${pctText}${clampTag}`;
    }
    
    const step2 = `mA: 4 + (${elecPctText} × ${CALC_MA_SPAN}) = 4 ${fmtSignedTerm(mAVal - CALC_MA_MIN, 3)} = ${mAVal.toFixed(3)} mA`;
    let step3 = '';
    const lrv = calcToNum(calc$('lrv').value);
    const urv = calcToNum(calc$('urv').value);
    const unit = calcActiveFlowUnit();
    const fmMode = calc$('fm').value;
    
    if (isAbsPhysicsFlowActive() || (!isNaN(lrv) && !isNaN(urv) && urv > lrv)) {
      step3 = calcFormatPlcPvStep(calcComputePV(mAVal, lrv, urv, fmMode), lrv, urv, unit, fmMode);
    }
    
    const steps = step3 ? `${step1}<br>${step2}<br>${step3}` : `${step1}<br>${step2}`;
    calcEl.pr.innerHTML = `${reg.toLocaleString()} <span style="display:block;font-size:0.4em;opacity:0.8;">${pctText}</span>`;
    if (plcRangeEl) plcRangeEl.innerHTML = `${rangeText}<div class="plc-flow-steps">${steps}</div>`;
  }

  function calcUpdateTable(lrv, urv, unit, fmMode) {
    const absPhysics = isAbsPhysicsFlowActive();
    if (!absPhysics && (isNaN(lrv) || isNaN(urv) || urv <= lrv)) {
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
      const cr = calcComputePV(cm, lrv, urv, fmMode).result;
      let rawCell = '';
      if (rawLabel) {
        const rawVal = calcSensorTempToRaw(smR, cr, comp.cjc, comp.lead);
        rawCell = `<td class="calc-td">${isNaN(rawVal) ? '--' : rawVal.toFixed(3)}</td>`;
      }
      const pctLabel = isFlow ? `F${isBiDir && p > 0 ? '+' : ''}${p}%` : `${p}%`;
      html += `<tr class="calc-tr"><td class="calc-td">${pctLabel}</td><td class="calc-td">${cm.toFixed(2)}</td><td class="calc-td">${isNaN(cr) ? 'ERR' : cr.toFixed(2) + ' ' + escapeHtml(dispUnit)}</td>${rawCell}</tr>`;
    });
    calcEl.tb.innerHTML = html;
  }

  function calcUpd() {
    calcUpdMain();
    calcSyncMaFlowHint();
    if (flowPopupOpen) flowPopRender();
  }

  /* ---- SOURCE: mA | DP | FLOW(PV) ----
  Semua kolom bisa diketik (fokus = jadi SOURCE); kolom lain diisi
  otomatis dari mA (bukan disabled, jadi tetap bisa dibaca & di-copy).
  Tombol F% / ±mA / Undo memindahkan SOURCE otomatis. */
  function calcSrcField(mode) {
    return mode === 'dp' ? calcEl.actualDP : mode === 'pv' ? calcEl.actualPV : calcEl.mi;
  }

  function calcSrcAvailable(mode) {
    if (mode === 'dp') return isMaMode(calc$('sm').value) && isFlowMode(calc$('fm').value);
    return true;
  }

  function calcSetSrc(mode, fromUser) {
    if (!calcSrcAvailable(mode)) mode = 'ma';
    const changed = mode !== calcSrcMode;
    calcSrcMode = mode;
    calcApplySrcUi();
    if (fromUser) vibrate(12);
    if (changed) calcSaveStateDebounced();
  }

  function calcApplySrcUi() {
    const isMa = isMaMode(calc$('sm').value);
    const isFlow = isFlowMode(calc$('fm').value);
    if (!calcSrcAvailable(calcSrcMode)) calcSrcMode = 'ma';
    
    const row = calc$('srcModeRow');
    if (row) row.style.display = isMa ? 'flex' : 'none';
    
    // Mode Flow: mA input = sinyal DP -> beri label "mA · DP" agar tidak tertukar dgn AO mA
    const maLbl = (isMa && isFlow) ? 'mA · DP' : 'mA';
    const miUnit = calc$('miUnitLbl');
    if (miUnit && miUnit.textContent !== maLbl) miUnit.textContent = maLbl;
    calcEl.mi.setAttribute('aria-label', maLbl);
    calcEl.mi.parentElement.classList.toggle('has-dp-label', isMa && isFlow);
    
    const btnDp = calc$('srcBtnDp'), btnPv = calc$('srcBtnPv');
    if (btnDp) btnDp.style.display = isFlow ? '' : 'none';
    if (btnPv) btnPv.textContent = isFlow ? 'FLOW' : 'PV';
    
    document.querySelectorAll('#srcModeRow .calc-src-btn').forEach(b => {
      const on = b.dataset.src === calcSrcMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    
    [['ma', calcEl.mi], ['pv', calcEl.actualPV], ['dp', calcEl.actualDP]].forEach(([m, el]) => {
      if (!el) return;
      const derived = isMa && m !== calcSrcMode;
      const rowEl = el.closest('.calc-sim-row');
      if (rowEl) {
        rowEl.classList.toggle('is-derived', derived);
        rowEl.classList.toggle('is-src', isMa && m === calcSrcMode);
      }
    });
  }

  // Isi kolom turunan dengan hasil hitungan dari mA (target, bukan nilai damped)
  function calcSyncMaFlowHint() {
    calcApplySrcUi();
    if (!isMaMode(calc$('sm').value)) return;
    
    const fmMode = calc$('fm').value;
    const lrv = calcToNum(calc$('lrv').value), urv = calcToNum(calc$('urv').value);
    const rangeOk = isAbsPhysicsFlowActive() || (!isNaN(lrv) && !isNaN(urv) && urv > lrv);
    
    // SOURCE = DP/FLOW: kalau range/mode berubah, mA ikut dihitung ulang dari nilai sumber
    if (calcSrcMode !== 'ma') {
      const srcEl = calcSrcField(calcSrcMode);
      const srcVal = srcEl ? calcToNum(srcEl.value.trim()) : NaN;
      let target = NaN;
      if (!isNaN(srcVal) && document.activeElement !== srcEl) {
        if (calcSrcMode === 'dp') {
          // DP hanya butuh range DP, tidak bergantung LRV/URV PV
          if (isFlowMode(fmMode)) {
            const dpRng = calcGetDpRange(calc$('dpDir')?.value === 'bi');
            const span = dpRng.urv - dpRng.lrv;
            if (span > 0) target = calcClamp(calcDpPctToMa((srcVal - dpRng.lrv) / span), 2.5, 22.5);
          }
        } else if (calcSrcMode === 'pv' && rangeOk) {
          target = calcInvertPVtoMA(srcVal, lrv, urv, fmMode);
        }
      }
      const cur = calcToNum(calcEl.mi.value);
      if (isFinite(target) && (isNaN(cur) || Math.abs(target - cur) > 0.0006)) {
        calcWriteMa(target);
        calcDamping.refresh();
      }
    }
    
    const mA = calcToNum(calcEl.mi.value);
    const pvData = (!isNaN(mA) && rangeOk) ? calcComputePV(mA, lrv, urv, fmMode) : null;
    const ok = !!pvData && pvData.valid !== false && isFinite(pvData.result);
    
    const put = (mode, text) => {
      const el = calcSrcField(mode);
      if (!el || document.activeElement === el) return;
      // kolom SOURCE tidak ditimpa, kecuali kosong (mis. setelah tombol F%)
      if (mode === calcSrcMode && el.value.trim() !== '') return;
      if (el.value !== text) el.value = text;
    };
    
    put('pv', ok ? pvData.result.toFixed(2) : '');
    if (isFlowMode(fmMode)) {
      let dpText = '';
      if (!isNaN(mA)) {
        const dpRng = calcGetDpRange(calc$('dpDir')?.value === 'bi');
        const dpVal = dpRng.lrv + calcMaToDpPct(mA) * (dpRng.urv - dpRng.lrv);
        if (isFinite(dpVal)) dpText = dpVal.toFixed(2);
      }
      put('dp', dpText);
    }
  }

  function initSrcMode() {
    // Fokus pada kolom = jadikan SOURCE
    [['ma', calcEl.mi], ['pv', calcEl.actualPV], ['dp', calcEl.actualDP]].forEach(([m, el]) => {
      if (!el) return;
      let maAtFocus = '';
      el.addEventListener('focus', () => {
        maAtFocus = calcEl.mi.value;
        if (el.disabled) return;
        // Kolom turunan: simpan nilai lalu kosongkan, supaya tidak ada teks yang memicu menu Copy/Paste
        const row = el.closest('.calc-sim-row');
        const wasDerived = !!row && row.classList.contains('is-derived');
        if (wasDerived) el.dataset.prevVal = el.value;
        if (calcSrcMode !== m) calcSetSrc(m);
        if (wasDerived) el.value = '';
      });
      el.addEventListener('blur', () => {
        // Ditinggal kosong: pulihkan nilai sebelum fokus
        if ('prevVal' in el.dataset) {
          if (el.value.trim() === '') el.value = el.dataset.prevVal;
          delete el.dataset.prevVal;
        }
        // SOURCE dikosongkan lalu ditinggal -> pulihkan mA saat fokus (pv/dp terisi ulang dari mA)
        if (!el.disabled && calcSrcMode === m && el.value.trim() === '' && maAtFocus !== '') {
          calcEl.mi.value = maAtFocus;
          calcDamping.refresh();
        }
        // setelah keluar dari kolom, segarkan nilai turunan / mA
        calcScheduleUpdate();
      });
    });
    calcApplySrcUi();
  }

  function calcUpdMain() {
    const mA = calcDamping.current(),
          lrv = calcToNum(calc$('lrv').value),
          urv = calcToNum(calc$('urv').value),
          unit = calcActiveFlowUnit(),
          fmMode = calc$('fm').value,
          absPhysics = isAbsPhysicsFlowActive();
          
    calcEl.actualUnitLbl.textContent = unit;
    calcClearCoriolisResult(); // diisi ulang oleh calcUpdateFinalPV bila Coriolis aktif & valid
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
  function calcClearActualPV() { calcEl.actualPV.value = ''; }
  function calcClearActualDP() { if (calcEl.actualDP) calcEl.actualDP.value = ''; }
  
  function calcSyncActualDpBox() {
    const show = isMaMode(calc$('sm').value) && isFlowMode(calc$('fm').value);
    if (calcEl.actualDPbox) calcEl.actualDPbox.style.display = show ? 'flex' : 'none';
    if (calcEl.actualDpUnitLbl) {
      calcEl.actualDpUnitLbl.textContent = calcGetDpRange(calc$('dpDir')?.value === 'bi').unit;
    }
  }

  function calcSyncFlowBasisRow() {
    const row = calc$('flowBasisRow');
    if (!row) return;
    const fm = calc$('fm')?.value;
    const isEjxOn = fm === 'gs' && isEjxMvActive();
    const isIsoAbs = isGlobalDpActive() && (calc$('gDpOutType')?.value || 'ratio') !== 'ratio';
    const show = (fm === 'ol' || fm === 'dn' || (fm === 'gs' && !isEjxOn)) && !isIsoAbs;
    row.style.display = show ? 'flex' : 'none';
  }

  // Label Design/Actual P menampilkan tipe tekanan yang benar-benar dipakai perhitungan.
  // Mode dasar & Global DP memakai gDpPressType; EJX-MV memakai ejxPressType.
  function calcSyncPressLabels() {
    const pType = isEjxMvActive()
      ? (calc$('ejxPressType')?.value || 'gauge')
      : (calc$('gDpPressType')?.value || 'gauge');
    const unit = pType === 'abs' ? 'bar a' : 'bar g';
    [['pd', 'Design P'], ['pa', 'Actual P']].forEach(([id, txt]) => {
      const lbl = document.querySelector(`label[for="${id}"]`);
      if (lbl) lbl.textContent = `${txt} (${unit})`;
      const inp = calc$(id);
      if (inp && !inp.readOnly) inp.placeholder = unit;
    });
  }

  function calcSyncEjxUi() {
    calcSyncPressLabels();
    const isGas = calc$('fm')?.value === 'gs';
    const isOn = isGas && calc$('ejxFixedMode')?.value === 'on';
    if (calc$('ejxFixedBox')) calc$('ejxFixedBox').style.display = isGas ? 'block' : 'none';
    setPanelOpen('ejxFixedContent', 'ejxFixedToggle', 'ejxFixedToggleLabel', isOn);
    
    // Flow Fix disembunyikan (dan tidak dipakai) selama EJX-MV ON; Kfactor EJX sudah final
    if (calc$('ff')) calc$('ff').style.display = (isFlowMode(calc$('fm')?.value) && !isOn) ? 'flex' : 'none';
    
    const hideZ = isOn && (calc$('ejxAdvComp')?.value !== 'on');
    if (calc$('td')?.parentElement) calc$('td').parentElement.style.display = isOn ? 'none' : '';
    if (calc$('pd')?.parentElement) calc$('pd').parentElement.style.display = isOn ? 'none' : '';
    if (calc$('zd')?.parentElement) calc$('zd').parentElement.style.display = isOn ? 'none' : '';
    if (calc$('za')?.parentElement) calc$('za').parentElement.style.display = isOn ? 'none' : '';
    if (calc$('ejxZBase')?.parentElement) calc$('ejxZBase').parentElement.style.display = hideZ ? 'none' : '';
    
    const benchOn = isOn && calc$('ejxBenchMode')?.value === 'on';
    calc$('ejxBenchToggle')?.classList.toggle('calc-toggle-off', !benchOn);
    if (calc$('ejxBenchToggleLabel')) calc$('ejxBenchToggleLabel').textContent = benchOn ? 'ON' : 'OFF';
    calcTrackEjxBench(benchOn);
    if (calc$('ejxSpOffsetRow')) calc$('ejxSpOffsetRow').style.display = benchOn ? 'flex' : 'none';
    calcSyncFlowBasisRow();
  }

  function calcSyncGlobalDpUi() {
    const fm = calc$('fm')?.value;
    const isFlow = isFlowMode(fm);
    const box = calc$('gDpStdBox');
    // Coriolis bukan meter DP: Global DP Standard disembunyikan (pengaturannya tetap tersimpan, muncul lagi di mode DP)
    if (box) box.style.display = (isFlow && fm !== 'co') ? 'block' : 'none';
    const isOn = isFlow && calc$('gDpStdMode')?.value === 'on';
    setPanelOpen('gDpStdContent', 'gDpStdToggle', 'gDpStdToggleLabel', isOn);
    
    // IF97 hanya berlaku untuk Fluid Library = Steam
    const eosEl = calc$('gDpEosMode');
    const isSteam = calc$('gDpFluid')?.value === 'steam';
    const if97Opt = eosEl?.querySelector('option[value="if97"]');
    if (if97Opt) if97Opt.disabled = !isSteam;
    if (eosEl && !isSteam && eosEl.value === 'if97') eosEl.value = 'manual';
    
    const eosOn = eosEl?.value === 'pr_eos';
    if (calc$('gDpEosRow')) calc$('gDpEosRow').style.display = (isOn && eosOn) ? 'grid' : 'none';
    
    const outType = calc$('gDpOutType')?.value || 'ratio';
    if (calc$('gDpBaseRow')) {
      const needBase = isOn && (outType === 'nm3h' || outType === 'sm3h' || outType === 'scfm' || outType === 'ratio');
      calc$('gDpBaseRow').style.display = needBase ? 'grid' : 'none';
    }
    
    const elemKey = calc$('gDpElement')?.value || 'orifice_flange';
    const elem = DP_ELEMENTS[elemKey] || DP_ELEMENTS.orifice_flange;
    if (calc$('gDpBoreWrap')) calc$('gDpBoreWrap').style.display = elem.type === 'pitot' ? 'none' : '';
    if (calc$('gDpBoreLbl')) calc$('gDpBoreLbl').textContent = elem.type === 'vcone' ? 'Cone dc (mm)' : 'Bore d (mm)';
    calcSyncFlowBasisRow();
  }

  function toggleGlobalDpStd() {
    vibrate(15);
    const modeEl = calc$('gDpStdMode');
    if (!modeEl) return;
    modeEl.value = modeEl.value === 'on' ? 'off' : 'on';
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
      if ((lib.phase === 'gas' || lib.phase === 'steam') && calc$('gDpEosMode')) {
        calc$('gDpEosMode').value = lib.phase === 'steam' ? 'if97' : 'pr_eos';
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

  // Base T standar per satuan: Nm³ = 0 °C, Sm³ = 15 °C (ISO 13443), SCF = 60 °F
  const STD_BASE_TEMP_C = Object.freeze({ nm3h: 0, sm3h: 15, scfm: 15.5556 });
  
  function onGlobalDpOutTypeChange() {
    const preset = STD_BASE_TEMP_C[calc$('gDpOutType')?.value];
    const el = calc$('gDpTBase');
    if (preset !== undefined && el) {
      const cur = calcToNum(el.value);
      // Base T kustom (kontrak) tidak ditimpa
      if (isNaN(cur) || Object.values(STD_BASE_TEMP_C).some(t => Math.abs(cur - t) < 0.01)) {
        el.value = String(preset);
      }
    }
    onGlobalDpParamChange();
  }

  // Tampilan kolom terkunci: transparan, tidak bisa difokus/diketik
  const EJX_LOCK_TITLE = 'Dikunci: dihitung otomatis selama Bench Test Mode ON';
  const EJX_LOCK_STYLE = Object.freeze({
    'background': 'transparent',
    'box-shadow': 'none',
    'border-style': 'dashed',
    'border-color': 'var(--gold)',
    'color': 'inherit',
    '-webkit-text-fill-color': 'currentColor', // iOS: teks disabled tetap terbaca
    'opacity': '0.75',
    'cursor': 'not-allowed'
  });

  function calcSetFieldLocked(el, locked) {
    if (!el) return;
    el.disabled = locked;
    el.readOnly = locked;
    if (locked) el.tabIndex = -1;
    else el.removeAttribute('tabindex');
    el.setAttribute('aria-readonly', locked ? 'true' : 'false');
    el.classList.toggle('calc-input-locked', locked);
    if (locked) {
      if (el.dataset.lockTitle === undefined) el.dataset.lockTitle = el.title || '';
      el.title = EJX_LOCK_TITLE;
    } else if (el.dataset.lockTitle !== undefined) {
      el.title = el.dataset.lockTitle;
      delete el.dataset.lockTitle;
    }
    Object.entries(EJX_LOCK_STYLE).forEach(([prop, val]) => {
      if (locked) el.style.setProperty(prop, val, 'important');
      else el.style.removeProperty(prop);
    });
  }

  // Kunci Actual P & Patm saat Bench Test Mode ON agar tidak teredit tidak sengaja
  function calcTrackEjxBench(benchOn) {
    const paEl = calc$('pa');
    const pAtmEl = calc$('pAtm');
    if (!paEl) return;
    benchOn = !!benchOn;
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
    if (benchOn && pAtmEl) {
      const pAtmVal = calcToNum(pAtmEl.value);
      if (isNaN(pAtmVal) || pAtmVal <= 0) pAtmEl.value = String(STD_PATM_BAR);
    }
    calcSetFieldLocked(paEl, benchOn);
    calcSetFieldLocked(pAtmEl, benchOn);
  }

  // Mode bench: Actual P (bar·g) = SP offset + ΔP aktual (bar).
  // Jika Static P Type = Absolute, kolom ditampilkan dalam bar·a (+ Patm).
  function calcSyncEjxBenchPa(mA) {
    const paEl = calc$('pa');
    if (!paEl || !ejxBenchActive) return;
    const dpRng = calcGetDpRange(calc$('dpDir')?.value === 'bi');
    const isAbs = calc$('ejxPressType')?.value === 'abs';
    const patmBar = calcReadNum('pAtm', STD_PATM_BAR);
    const key = [mA, dpRng.lrv, dpRng.urv, dpRng.unit, calcEjxSpOffset(), calc$('sm').value, isAbs, patmBar].join('|');
    if (key === ejxBenchAutoKey) return;
    ejxBenchAutoKey = key;
    const factor = calcDpUnitToBarFactor(dpRng.unit);
    if (isNaN(mA) || isNaN(factor)) {
      paEl.value = '';
      return;
    }
    const dpPct = calcMaToDpPct(mA);
    const dpVal = dpRng.lrv + dpPct * (dpRng.urv - dpRng.lrv);
    const pGauge = calcEjxSpOffset() + Math.max(0, dpVal) * factor;
    const pShown = isAbs ? pGauge + (patmBar > 0 ? patmBar : STD_PATM_BAR) : pGauge;
    paEl.value = String(Number(pShown.toFixed(6)));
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
      if (calibSensorLbl) calibSensorLbl.textContent = (mode === 'pt') ? 'Sensor (Ω)' : 'Sensor (mV)';
      if (calibSensorInp) calibSensorInp.placeholder = (mode === 'pt') ? 'Ω...' : 'mV...';
      if (calibMode === 'target') calcCalibToRaw();
      else calcMvToTarget();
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
    if (!isMaMode(calc$('sm').value)) return;
    calcClearPctButtons();
    if (btn) btn.classList.add('active');
    calcSetSrc('ma');
    calcWriteMa(calcFlowTargetToMA(pct, calc$('fm').value));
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
    calcSetSrc('ma');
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
    calcSetSrc('ma');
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
    calcSetSrc('pv');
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
    const dpRng = calcGetDpRange(calc$('dpDir')?.value === 'bi');
    const dpSpan = dpRng.urv - dpRng.lrv;
    if (!(dpSpan > 0)) return;
    const maTarget = calcClamp(calcDpPctToMa((dpVal - dpRng.lrv) / dpSpan), 2.5, 22.5);
    calcSetSrc('dp');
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

  /* ====================================================================
  Coriolis (fm = 'co')
  PV <-> mA tetap linear murni (engine). Di sini hanya input densitas dan tampilan
  turunan: Mass, Actual Vol, dan Ref Vol ditampilkan terpisah (tidak digabung "Volume").
  Tanpa VCF API/BBM; M&I dan meter factor tidak dipotong.
  ==================================================================== */
  const coFmt = (x, d) => (Number.isFinite(x) ? x.toFixed(d) : '---');

  // Basis PV Coriolis: 'mass' (kg/h) | 'mass_th' (t/h) | 'vol' (m³/h aktual)
  function calcCoriolisPvBasis() {
    const v = calc$('coBasis')?.value;
    return v === 'vol' || v === 'mass_th' ? v : 'mass';
  }

  // ρ actual: input live (default) atau diturunkan dari ρ ref @ T ref + suhu aktual
  function calcCoriolisRhoActual() {
    if (calc$('coRhoMode')?.value === 'calc') {
      const rhoRef = calcToNum(calc$('coRhoRef')?.value);
      const tAct = calcToNum(calc$('coTempAct')?.value);
      const tRef = calcToNum(calc$('coTref')?.value);
      const slope = calcToNum(calc$('coSlope')?.value);
      const rho = calcLinearDensityKgM3({
        rhoRefKgM3: rhoRef,
        tempC: tAct,
        tRefC: Number.isNaN(tRef) ? undefined : tRef,          // kosong -> default 50 °C
        slopeKgM3PerC: Number.isNaN(slope) ? undefined : slope  // kosong -> default 0.65
      });
      return Number.isFinite(rho) ? { rho, reason: '' } : { rho: NaN, reason: 'Enter Density Ref & Actual T (density must be > 0)' };
    }
    const rho = calcToNum(calc$('coRhoAct')?.value);
    return rho > 0 ? { rho, reason: '' } : { rho: NaN, reason: 'Enter Density Actual (> 0)' };
  }

  // ---- Sinkronisasi satuan PV Basis <-> kolom UNIT ----
  const coNormUnit = u => String(u || '').trim().toLowerCase().replace(/\s+/g, '').replace(/m3\/h/g, 'm³/h');
  function calcCoriolisUnitState() {
    const typedRaw = (calc$('unit')?.value || '').trim();
    const typed = coNormUnit(typedRaw);
    const want = CO_BASIS_UNIT[calcCoriolisPvBasis()];
    return {
      typedRaw, want,
      isDefault: typed === '' || Object.values(CO_BASIS_UNIT).includes(typed),  // kosong / satuan bawaan Coriolis
      mismatch: typed !== '' && typed !== want
    };
  }
  // Isi otomatis #unit sesuai PV Basis bila kosong / masih satuan bawaan Coriolis (satuan kustom dibiarkan)
  function calcSyncCoriolisUnit() {
    const el = calc$('unit');
    if (!el) return;
    const st = calcCoriolisUnitState();
    if (st.isDefault && st.typedRaw !== st.want) el.value = st.want;
  }
  function calcUpdateCoriolisUnitWarn() {
    const w = calc$('coUnitWarn');
    if (!w) return;
    const st = calcCoriolisUnitState();
    const show = calc$('fm')?.value === 'co' && st.mismatch;
    w.textContent = show ? `UNIT "${st.typedRaw}" ≠ PV Basis (${st.want}). Konversi memakai ${st.want}.` : '';
    w.style.display = show ? 'block' : 'none';
  }

  function calcClearCoriolisResult() {
    ['coOutMass', 'coRhoUsed', 'coOutVolAct', 'coOutVolRef',
     'coTotMassKg', 'coTotMassTon', 'coTotVolAct', 'coTotVolRef'].forEach(id => {
      const el = calc$(id);
      if (el) el.textContent = '---';
    });
    ['coNote', 'coTotErr'].forEach(id => {
      const n = calc$(id);
      if (n) { n.textContent = ''; n.style.display = 'none'; }
    });
    calcUpdateCoriolisUnitWarn();
  }

  const calcIsCoTotEnabled = () => calc$('coTotEnable')?.checked === true;

  function calcSetCoTotInfo(open) {
    const tip = calc$('coTotInfo');
    if (tip) tip.hidden = !open;
    calc$('coTotInfoBtn')?.setAttribute('aria-expanded', String(open));
  }
  function calcToggleCoTotInfo() {
    vibrate(10);
    calcSetCoTotInfo(calc$('coTotInfo')?.hidden === true);
  }

  function calcSyncCoriolisUi() {
    const isCo = calc$('fm')?.value === 'co';
    if (calc$('coBox')) calc$('coBox').style.display = isCo ? 'block' : 'none';
    const calcRho = calc$('coRhoMode')?.value === 'calc';
    if (calc$('coRhoLiveRow')) calc$('coRhoLiveRow').style.display = calcRho ? 'none' : 'flex';
    if (calc$('coRhoCalcRow')) calc$('coRhoCalcRow').style.display = calcRho ? 'flex' : 'none';
    if (calc$('coCutoffLbl')) {
      calc$('coCutoffLbl').textContent = `Low-Flow Cutoff (${CO_BASIS_UNIT[calcCoriolisPvBasis()]})`;
    }
    if (calc$('coTotSection')) calc$('coTotSection').hidden = !calcIsCoTotEnabled();
    if (isCo) calcSyncCoriolisUnit();
    if (!isCo) calcClearCoriolisResult(); else calcUpdateCoriolisUnitWarn();
  }

  function calcOnCoriolisChange() {
    calcSyncCoriolisUi();
    calcOnParamChange();
    calcSaveStateDebounced();
  }

  // Satu sumber hitungan turunan Coriolis: dipakai kotak hasil dan popup alur konversi
  // Konversi satuan HANYA di tepi (t/h -> kg/h); calcCoriolisConvert tetap bekerja di kg/h & m³/h.
  function calcCoriolisDerive(pvResult) {
    const basis = calcCoriolisPvBasis();
    const isMass = basis !== 'vol';                    // 'mass' atau 'mass_th'
    const scale = basis === 'mass_th' ? 1000 : 1;      // t/h -> kg/h
    const dens = calcCoriolisRhoActual();
    const rhoRef = calcToNum(calc$('coRhoRef')?.value);
    const cutoffRaw = calcToNum(calc$('coCutoff')?.value);      // dalam satuan basis PV
    const conv = calcCoriolisConvert({
      value: pvResult * scale,
      mode: isMass ? 'mass_to_vol' : 'vol_to_mass',
      rhoActKgM3: dens.rho,
      rhoRefKgM3: rhoRef,
      cutoff: cutoffRaw * scale
    });
    return { basis, isMass, scale, pvUnit: CO_BASIS_UNIT[basis], dens, rhoRef, cutoffRaw, cutoff: cutoffRaw * scale, conv };
  }

  function calcRenderCoriolis(pvData) {
    if (calc$('fm')?.value !== 'co') return;
    calcClearCoriolisResult();
    const tRefTxt = calc$('coTref')?.value.trim() || String(CORIOLIS_DEFAULTS.coTref);
    if (calc$('coVolRefLbl')) calc$('coVolRefLbl').textContent = `Ref Vol @ ${tRefTxt} °C (m³/h)`;
    if (calc$('coTotVolRefLbl')) calc$('coTotVolRefLbl').textContent = `Total Ref Vol @ ${tRefTxt} °C (m³)`;
    const note = calc$('coNote');
    const setNote = txt => { if (note) { note.textContent = txt; note.style.display = txt ? 'block' : 'none'; } };

    const { dens, conv } = calcCoriolisDerive(pvData.result);
    if (calc$('coRhoUsed')) calc$('coRhoUsed').textContent = coFmt(dens.rho, 2);
    if (!conv.ok) { setNote(dens.reason || conv.reason); return; }

    // Dua bagian terpisah: angka kg/h di baris atas, padanan t/h di baris bawah (tanpa wrap acak)
    calc$('coOutMass').innerHTML =
      `<span class="co-val-main">${coFmt(conv.massKgH, 2)}</span>` +
      `<span class="co-val-sub">${coFmt(conv.massKgH / 1000, 2)} t/h</span>`;
    calc$('coOutVolAct').textContent = coFmt(conv.volActM3H, 4);
    calc$('coOutVolRef').textContent = coFmt(conv.volStdM3H, 4);
    const lfc = pvData.coLfc || {};
    if (pvData.lfcActive) {
      setNote('LFC Clamp aktif: PV & mA dipotong ke 0 (nilai turunan = 0)');
    } else if (lfc.mode === 'clamp' && !lfc.zeroInRange) {
      setNote('LFC Clamp tidak aktif: titik nol di luar LRV–URV (perilaku Display' +
        (conv.clampedByCutoff ? '; nilai turunan = 0, PV & mA tidak berubah)' : ')'));
    } else if (conv.clampedByCutoff) {
      setNote('Low-flow cutoff aktif: nilai turunan = 0 (PV & mA tidak berubah)');
    } else if (!Number.isFinite(conv.volStdM3H)) {
      setNote('Isi Density Ref untuk Ref Vol');
    }

    // Estimasi totalizer (laju x durasi, asumsi flow konstan). Durasi kosong -> '---' tanpa pesan.
    if (!calcIsCoTotEnabled()) return;
    // Memakai hasil conv apa adanya (0 bila cutoff aktif); PV & mA tidak berubah.
    const durRaw = (calc$('coDurationMin')?.value || '').trim();
    if (durRaw === '') return;
    const tot = calcTotalizerFromRate({
      massKgH: conv.massKgH, volActM3H: conv.volActM3H, volStdM3H: conv.volStdM3H,
      durationMin: calcToNum(durRaw)
    });
    if (!tot.ok) {
      const e = calc$('coTotErr');
      if (e) { e.textContent = tot.reason; e.style.display = 'block'; }
      return;
    }
    calc$('coTotMassKg').textContent = coFmt(tot.totalMassKg, 2);
    calc$('coTotMassTon').textContent = coFmt(tot.totalMassTon, 4);
    calc$('coTotVolAct').textContent = coFmt(tot.totalVolActM3, 4);
    calc$('coTotVolRef').textContent = coFmt(tot.totalVolRefM3, 4);
  }

  function calcTglF() {
    vibrate(15);
    const m = calc$('fm').value;
    const isFlow = isFlowMode(m);
    calc$('ca').style.display = isFlow ? 'block' : 'none';
    calc$('dpRangeBlock').style.display = isFlow ? 'block' : 'none';
    if (calc$('tempCompRow')) calc$('tempCompRow').style.display = (m === 'ol' || m === 'gs') ? 'flex' : 'none';
    if (calc$('oilBetaRow')) calc$('oilBetaRow').style.display = (m === 'ol') ? 'flex' : 'none';
    calc$('go').style.display = (m === 'gs') ? 'flex' : 'none';
    if (calc$('gasZRow')) calc$('gasZRow').style.display = (m === 'gs') ? 'flex' : 'none';
    if (calc$('densityCompRow')) calc$('densityCompRow').style.display = (m === 'dn') ? 'flex' : 'none';
    calc$('ff').style.display = isFlow ? 'flex' : 'none';
    if (!isFlow) {
      calcClearActualDP();
      if (calcSrcMode === 'dp') calcSetSrc('ma');
    }
    calcSyncEjxUi();
    calcSyncGlobalDpUi();
    calcSyncCoriolisUi();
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
    calcApplySrcUi();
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
    if (mode === 'target') calcCalibToRaw();
    else calcMvToTarget();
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
    if (mode === 'pt') effRaw = rawValue - leadVal;
    else if (mode === 'tk') effRaw = rawValue + calcTcK_TtoV(cjcVal);
    else if (mode === 'ts') effRaw = rawValue + calcTcS_TtoV(cjcVal);
    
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
          if (isLinearMode(fmMode)) {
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
          dacFlowLine =
            `DAC: ${dacValue.toLocaleString()} ÷ ${DAC_MAX.toLocaleString()} = ${dacPctText}${dacClampTag}` +
            `<br>LOOP: 4 + (${maPctText} × ${CALC_MA_SPAN}) = 4 ${fmtSignedTerm(dacMa - CALC_MA_MIN, 3)} = ${dacMa.toFixed(3)} mA`;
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
    outEl.value = isNaN(raw) ? '--' : `${raw.toFixed(3)} ${unitLabel}${isClamped ? ' (LIMIT)' : ''}`;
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
      outEl.value = isNaN(temp) ? '--' : `${temp.toFixed(3)} °C${isClamped ? ' (LIMIT)' : ''}`;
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
    if (calibMode === 'target') calcCalibToRaw();
    else calcMvToTarget();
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
    let target = NaN, raw = NaN;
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
    const displayMA = calcInvertPVtoMA(target, lrv, urv, calc$('fm').value);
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
    if (mode === 'custom') calcBuildCustomInputs();
    else calcScheduleUpdate();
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
        if (!isNaN(v)) points.push({ value: Number(v.toFixed(4)) });
      }
      if (points.length === 0) {
        return { ok: false, reason: 'Ref Table (Custom) is empty. Fill points or switch to Standard in Converter.' };
      }
      return { ok: true, mode: 'custom', modeLabel: 'CUSTOM', fmMode, cf: 1, points };
    }
    const lrv = calcToNum(calc$('lrv').value);
    const urv = calcToNum(calc$('urv').value);
    if (!isAbsPhysicsFlowActive() && (isNaN(lrv) || isNaN(urv) || urv <= lrv)) {
      return { ok: false, reason: 'Set valid LRV & URV in Signal Converter first.' };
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
      return (pvData.valid && !isNaN(pvData.result)) ? { value: Number(pvData.result.toFixed(4)) } : null;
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
    document.dispatchEvent(new CustomEvent('app:reset'));
  }

  function calcResetAllData() {
    vibrate(50);
    // Pastikan mode Bench benar-benar dimatikan sebelum nilai di-reset.
    // Tanpa ini, ejxBenchActive tetap true dan Actual P / Patm masih terkunci
    // meskipun dropdown ejxBenchMode sudah dikembalikan ke 'off'.
    calcTrackEjxBench(false);
    
    ['lrv', 'urv', 'mi', 'cjcTemp', 'leadOhm', 'td', 'ta', 'pd', 'pa', 'zd', 'za', 'rhoD', 'rhoA', 'lfcPct', 'actualPV', 'actualDP', 'ffc', 'flowCalcFixed', 'calibTarget', 'calibSensorMv', 'dpLrv', 'dpUrv', 'dpUnit', 'gDpCdOverride'].forEach(id => {
      const e = calc$(id);
      if (e) e.value = '';
    });
    
    calcResetUndo();
    calcSrcMode = 'ma';
    
    const defaults = {
      oilBeta: '0.00085', pAtm: '1.01325', flowBasis: 'mass', dpDir: 'uni', leadOhm: '0',
      ejxFixedMode: 'off', ejxBenchMode: 'off', ejxSpOffset: '0', ejxBaseTemp: '0',
      ejxPBase: '1.01325', ejxZBase: '1', ejxPressType: 'gauge', ejxAdvComp: 'off',
      gDpStdMode: 'off', gDpOutType: 'ratio', gDpElement: 'orifice_flange',
      gDpPipeD: '102.26', gDpBoreD: '50', gDpPipeMat: 'cs', gDpPlateMat: 'ss316',
      gDpRefTemp: '20', gDpFluid: 'custom', gDpEosMode: 'manual',
      gDpMw: '28.9647', gDpTc: '132.53', gDpPc: '37.86', gDpOmega: '0.0335',
      gDpKappa: '1.40', gDpMu: '0.0185', gDpPressType: 'gauge',
      gDpPBase: '1.01325', gDpTBase: '0', gDpZBase: '1',
      gDpExpOn: 'on', gDpFaOn: 'on', gDpLfcMode: 'zero', gDpVcfMode: 'api',
      ...CORIOLIS_DEFAULTS
    };
    Object.entries(defaults).forEach(([id, val]) => {
      const el = calc$(id);
      if (!el) return;
      if (el.type === 'checkbox') el.checked = val === true;
      else el.value = val;
    });
    calcSetCoTotInfo(false);
    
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
  15-20. LOG VERIFIKASI - adapter ke verification-log.js
  Seluruh kode log (pengaturan, range & PV, tabel, import, auto step, grafik,
  cetak / PDF) ada di verification-log.js. Di sini hanya menyuntikkan helper
  bersama dan menerima fungsi yang dipakai bagian lain atau PUBLIC_API.
  ==================================================================== */
  const logModule = VL.create({
    calc$, log$, calcToNum, escapeHtml,
    showToast, vibrate, isTcMode, isFlowMode,
    todayISO, calcSanitizeInput, calcGetRefTablePoints, calcSensorTempToRaw,
    calcSensorRawToTemp, calcPT100_TtoR, calcPT100_RtoT, calcIsOutOfSensorRange
  });

  const {
    logAddLog, logAutoStep, logChgMode, logClearLogs,
    logConvLive, logDeleteRow, logDrawChart, logGetClampMsg,
    logImportRefTable, logLoadLogs, logLoadSettings, logOnRowMeasBlur,
    logOnRowMeasInput, logOnRowMeasKey, logRebuildTable, logRecalcAllRows,
    logResetAll, logSaveLogs, logSavePdf, logSaveSettings,
    logSetDir, logSetState, logSetTolMode, logSyncConfigFromConverter,
    logUpd, logUpdateLiveMetrics, logUpdateTableWarn, logUpdateTolUnit,
    logValidateRange
  } = logModule;

  /* ====================================================================
  20b. POPUP ALUR KONVERSI FLOW (mA -> DP% -> Flow% -> ISO 5167 / EJX -> PV)
  ==================================================================== */
  function flowPopStage(title, val, sub, cls) {
    return `<div class="flow-pop-stage">` +
           `<div class="flow-pop-stage-t ${cls}">${title}</div>` +
           `<div class="flow-pop-stage-v ${cls}">${val}</div>` +
           `<div class="flow-pop-stage-s">${sub}</div>` +
           `</div>`;
  }

  function flowPopStep(tag, cls, html, isResult) {
    return `<div class="flow-pop-step">` +
           `<span class="flow-pop-tag ${cls}">${tag}</span>` +
           `<span class="flow-pop-txt${isResult ? ' flow-pop-res ' + cls : ''}">${html}</span>` +
           `</div>`;
  }

  function flowPopEmpty(msg) {
    return `<div class="flow-pop-empty">${msg}</div>`;
  }

  function flowPopBuildSteps(pv, lrv, urv, unit, lfcTxt) {
    const pct = v => (v * 100).toFixed(2) + '%';
    const neg = v => (v < 0 ? `(${v})` : `${v}`);
    const reverse = isReverseMa();
    const mA = calcDamping.current();
    const steps = [];
    
    steps.push(flowPopStep('mA→DP', 'c-blue',
      reverse
        ? `DP%: (${CALC_MA_MAX} − ${mA.toFixed(3)}) ÷ ${CALC_MA_SPAN} = ${pct(pv.dpPct)}`
        : `DP%: (${mA.toFixed(3)} − ${CALC_MA_MIN}) ÷ ${CALC_MA_SPAN} = ${pct(pv.dpPct)}`));
        
    const dpRng = calcGetDpRange(pv.isBiDir);
    const dpSpan = fmtNum(dpRng.urv - dpRng.lrv);
    const dpActual = dpRng.lrv + pv.dpPct * (dpRng.urv - dpRng.lrv);
    steps.push(flowPopStep('ΔP', 'c-orange',
      `ΔP: ${neg(dpRng.lrv)} + (${pct(pv.dpPct)} × ${dpSpan}) = ${dpActual.toFixed(2)} ${escapeHtml(dpRng.unit)}`));
      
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
      let baseTxt;
      if (pv.isBiDir && lrv < 0 && urv > 0) {
        const ref = pv.flowPct >= 0 ? urv : Math.abs(lrv);
        baseTxt = `Base: ${pct(pv.flowPct)} × ${ref} = ${baseFlow.toFixed(2)} ${unit}`;
      } else if (pv.isBiDir) {
        baseTxt = `Base: ${fmtNum((lrv + urv) / 2)} + (${pct(pv.flowPct)} × ${fmtNum(fmtNum(urv - lrv) / 2)}) = ${baseFlow.toFixed(2)} ${unit}`;
      } else {
        baseTxt = `Base: ${neg(lrv)} + (${pct(pv.flowPct)} × ${fmtNum(urv - lrv)}) = ${baseFlow.toFixed(2)} ${unit}`;
      }
      steps.push(flowPopStep('BASE', 'c-gold', baseTxt));
      if (Math.abs(pv.cf - 1) > 1e-4) {
        steps.push(flowPopStep('CF', 'c-orange',
          `Kompensasi: ${baseFlow.toFixed(2)} × ${pv.cf.toFixed(4)} = ${pv.result.toFixed(2)} ${unit}`));
      }
    }
    steps.push(flowPopStep('PV', 'c-gold', `PV = ${pv.result.toFixed(2)} ${unit}`, true));
    return steps.join('');
  }

  // Alur Coriolis: mA -> PV linear -> densitas -> massa -> Actual Vol & Ref Vol (tanpa VCF API/BBM)
  function flowPopRenderCoriolis(body) {
    const mA = calcDamping.current();
    const lrv = calcToNum(calc$('lrv').value);
    const urv = calcToNum(calc$('urv').value);
    if (isNaN(mA)) { body.innerHTML = flowPopEmpty('Masukkan sinyal mA (4–20 mA) untuk melihat alur konversi.'); return; }
    if (calcNamurStatus(mA).status === 'fault') { body.innerHTML = flowPopEmpty('Sinyal di luar NAMUR NE43 — alur konversi tidak dihitung.'); return; }
    if (isNaN(lrv) || isNaN(urv) || urv <= lrv) { body.innerHTML = flowPopEmpty('Isi LRV &amp; URV dengan benar (URV harus lebih besar dari LRV).'); return; }
    const pv = calcComputePV(mA, lrv, urv, 'co');
    if (!pv.valid || isNaN(pv.result)) { body.innerHTML = flowPopEmpty('Parameter tidak valid: ' + escapeHtml(pv.reason || 'cek parameter')); return; }

    const pct = v => (v * 100).toFixed(2) + '%';
    const neg = v => (v < 0 ? `(${v})` : `${v}`);
    const reverse = isReverseMa();
    const { basis, isMass, scale, pvUnit, dens, rhoRef, cutoffRaw, cutoff, conv } = calcCoriolisDerive(pv.result);
    const isTh = basis === 'mass_th';
    const pvRaw = Number.isFinite(pv.pvRaw) ? pv.pvRaw : pv.result;   // sebelum LFC Clamp
    const unitSt = calcCoriolisUnitState();
    const tRefTxt = escapeHtml(calc$('coTref')?.value.trim() || String(CORIOLIS_DEFAULTS.coTref));

    const grid = `<div class="flow-pop-grid">` +
      flowPopStage('LOOP IN', `${mA.toFixed(3)} mA`, reverse ? '20–4 mA (rev)' : '4–20 mA', 'c-blue') +
      `<span class="flow-pop-arrow">→</span>` +
      flowPopStage('SPAN', pct(pv.dpPct), 'linear', 'c-orange') +
      `<span class="flow-pop-arrow">→</span>` +
      flowPopStage(isMass ? 'MASS' : 'VOL ACT', pv.result.toFixed(2), pvUnit, 'c-green') +
      `<span class="flow-pop-arrow">→</span>` +
      flowPopStage('ACT VOL', conv.ok ? coFmt(conv.volActM3H, 4) : '---', 'm³/h', 'c-gold') +
      `</div>`;

    const steps = [];
    steps.push(flowPopStep('mA→%', 'c-blue',
      reverse
        ? `Span%: (${CALC_MA_MAX} − ${mA.toFixed(3)}) ÷ ${CALC_MA_SPAN} = ${pct(pv.dpPct)}`
        : `Span%: (${mA.toFixed(3)} − ${CALC_MA_MIN}) ÷ ${CALC_MA_SPAN} = ${pct(pv.dpPct)}`));
    steps.push(flowPopStep('PV', 'c-orange',
      `PV: ${neg(lrv)} + (${pct(pv.dpPct)} × ${fmtNum(urv - lrv)}) = ${pvRaw.toFixed(2)} ${pvUnit} · linear murni, tanpa kompensasi`));
    if (unitSt.mismatch) {
      steps.push(flowPopStep('UNIT', 'c-red',
        `Kolom UNIT = "${escapeHtml(unitSt.typedRaw)}" ≠ PV Basis (${pvUnit}) — alur konversi ini memakai ${pvUnit}`));
    }

    // densitas aktual
    if (!Number.isFinite(dens.rho)) {
      steps.push(flowPopStep('ρ ACT', 'c-red', escapeHtml(dens.reason)));
      body.innerHTML = `${grid}<div class="flow-pop-steps">${steps.join('')}</div>`;
      return;
    }
    if (calc$('coRhoMode')?.value === 'calc') {
      const tAct = calcToNum(calc$('coTempAct')?.value);
      const tRefN = calcToNum(calc$('coTref')?.value);
      const tRef = Number.isNaN(tRefN) ? CORIOLIS_DEFAULTS.coTref : tRefN;
      const slopeN = calcToNum(calc$('coSlope')?.value);
      const slope = Number.isNaN(slopeN) ? CORIOLIS_DEFAULTS.coSlope : slopeN;
      steps.push(flowPopStep('ρ ACT', 'c-blue',
        `ρ act = ρ ref − slope × (T − T ref) = ${fmtNum(rhoRef)} − ${slope} × (${neg(tAct)} − ${neg(tRef)}) = ${dens.rho.toFixed(2)} kg/m³`));
    } else {
      steps.push(flowPopStep('ρ ACT', 'c-blue', `ρ act (live) = ${dens.rho.toFixed(2)} kg/m³`));
    }

    if (!conv.ok) {
      steps.push(flowPopStep('ERR', 'c-red', escapeHtml(conv.reason)));
      body.innerHTML = `${grid}<div class="flow-pop-steps">${steps.join('')}</div>`;
      return;
    }

    // cutoff: 'display' = hanya nilai turunan; 'clamp' = PV & mA dipotong ke 0 (Promass LFC)
    if (Number.isFinite(cutoff) && cutoff > 0) {
      const cutTxt = isTh
        ? `${fmtNum(cutoffRaw)} t/h × ${scale} = ${fmtNum(cutoff)} kg/h`
        : `${fmtNum(cutoff)} ${pvUnit}`;
      const valTxt = isTh
        ? `|${pvRaw.toFixed(2)} × ${scale}| = ${Math.abs(pvRaw * scale).toFixed(2)} kg/h`
        : `|${pvRaw.toFixed(2)}|`;
      const lfcMode = pv.coLfc?.mode || 'clamp';
      let cutMsg;
      if (pv.lfcActive) {
        const mA0 = calcInvertPVtoMA(0, lrv, urv, 'co');
        cutMsg = `${valTxt} &lt; ${cutTxt} → LFC Clamp: PV &amp; mA dipotong ke 0 (titik nol = ${Number.isFinite(mA0) ? mA0.toFixed(3) : '---'} mA), nilai turunan = 0`;
      } else if (lfcMode === 'clamp' && !pv.coLfc?.zeroInRange) {
        cutMsg = `LFC Clamp tidak aktif: titik nol di luar LRV–URV → perilaku Display · ` +
          (conv.clampedByCutoff ? `${valTxt} &lt; ${cutTxt} → nilai turunan = 0 (PV &amp; mA tidak berubah)` : `${valTxt} ≥ ${cutTxt} → lolos`);
      } else if (conv.clampedByCutoff) {
        cutMsg = `${valTxt} &lt; ${cutTxt} → nilai turunan = 0 (PV &amp; mA tidak berubah)`;
      } else {
        cutMsg = `${valTxt} ≥ ${cutTxt} → lolos`;
      }
      steps.push(flowPopStep('CUTOFF', 'c-orange', cutMsg));
    }

    // massa
    if (isTh) {
      steps.push(flowPopStep('t/h→kg/h', 'c-orange',
        `Faktor × ${scale}: ${neg(pv.result.toFixed(2))} t/h × ${scale} = ${(pv.result * scale).toFixed(2)} kg/h`));
      steps.push(flowPopStep('MASS', 'c-green',
        `Mass = ${conv.massKgH.toFixed(2)} kg/h (${(conv.massKgH / 1000).toFixed(2)} t/h)`));
    } else if (isMass) {
      steps.push(flowPopStep('MASS', 'c-green', `Mass = PV = ${conv.massKgH.toFixed(2)} kg/h`));
    } else {
      steps.push(flowPopStep('MASS', 'c-green',
        `Mass = Vol act × ρ act = ${conv.volActM3H.toFixed(4)} × ${dens.rho.toFixed(2)} = ${conv.massKgH.toFixed(2)} kg/h`));
    }

    // actual volume & ref volume (terpisah)
    steps.push(flowPopStep('ACT VOL', 'c-gold', isMass
      ? `Actual Vol = Mass ÷ ρ act = ${conv.massKgH.toFixed(2)} ÷ ${dens.rho.toFixed(2)} = ${conv.volActM3H.toFixed(4)} m³/h`
      : `Actual Vol = PV = ${conv.volActM3H.toFixed(4)} m³/h`, true));
    steps.push(flowPopStep('REF VOL', 'c-gold', Number.isFinite(conv.volStdM3H)
      ? `Ref Vol @ ${tRefTxt} °C = Mass ÷ ρ ref = ${conv.massKgH.toFixed(2)} ÷ ${fmtNum(rhoRef)} = ${conv.volStdM3H.toFixed(4)} m³/h`
      : 'Ref Vol: isi Density Ref (kg/m³) untuk menghitung volume referensi', Number.isFinite(conv.volStdM3H)));

    // totalizer: hanya bila Totalizer Sim ON (selaras dengan tampilan utama)
    if (calcIsCoTotEnabled()) {
      const durRaw = (calc$('coDurationMin')?.value || '').trim();
      const durationMin = calcToNum(durRaw);
      const tot = durRaw === '' ? null : calcTotalizerFromRate({
        massKgH: conv.massKgH, volActM3H: conv.volActM3H, volStdM3H: conv.volStdM3H, durationMin
      });
      if (!tot) {
        steps.push(flowPopStep('TOTALIZER', 'c-green', 'Isi Duration (min) untuk menghitung total'));
      } else if (!tot.ok) {
        steps.push(flowPopStep('TOTALIZER', 'c-red', escapeHtml(tot.reason)));
      } else {
        const h = fmtNum(tot.hours);
        const lines = [
          `Waktu = ${fmtNum(durationMin)} min ÷ 60 = ${h} h (laju dianggap konstan)`,
          `Total Mass = ${conv.massKgH.toFixed(2)} kg/h × ${h} h = ${tot.totalMassKg.toFixed(2)} kg (${tot.totalMassTon.toFixed(4)} t)`,
          `Total Actual Vol = ${conv.volActM3H.toFixed(4)} m³/h × ${h} h = ${tot.totalVolActM3.toFixed(4)} m³`
        ];
        if (Number.isFinite(tot.totalVolRefM3)) {
          lines.push(`Total Ref Vol @ ${tRefTxt} °C = ${conv.volStdM3H.toFixed(4)} m³/h × ${h} h = ${tot.totalVolRefM3.toFixed(4)} m³`);
        }
        steps.push(flowPopStep('TOTALIZER', 'c-green', lines.join('<br>')));
      }
    }

    body.innerHTML = `${grid}<div class="flow-pop-steps">${steps.join('')}</div>`;
  }

  function flowPopRender() {
    const body = document.getElementById('flowPopupBody');
    if (!body) return;
    const fmMode = calc$('fm').value;
    if (!isFlowMode(fmMode) && fmMode !== 'co') {
      closeFlowPopup();
      return;
    }
    if (fmMode === 'co') {
      flowPopRenderCoriolis(body);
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
    const pct = v => (v * 100).toFixed(2) + '%';
    const lfcRaw = calc$('lfcPct') ? calcToNum(calc$('lfcPct').value) : NaN;
    const lfcTxt = pv.lfcActive
      ? (pv.lfcMode === 'linear' ? ` → LFC Linear (&lt; ${lfcRaw}%) = ${pct(pv.flowPct)}` : ` → LFC (&lt; ${lfcRaw}%) = 0%`)
      : '';
    const grid = `<div class="flow-pop-grid">` +
                 flowPopStage('LOOP IN', `${mA.toFixed(3)} mA`, isReverseMa() ? '20–4 mA (rev)' : '4–20 mA', 'c-blue') +
                 `<span class="flow-pop-arrow">→</span>` +
                 flowPopStage('DP', pct(pv.dpNorm), pv.isBiDir ? '±ΔP' : 'ΔP', 'c-orange') +
                 `<span class="flow-pop-arrow">→</span>` +
                 flowPopStage('FLOW', pct(pv.flowPct), pv.isBiDir ? '±√ΔP' : '√ΔP', 'c-green') +
                 `<span class="flow-pop-arrow">→</span>` +
                 flowPopStage('PV', pv.result.toFixed(2), unit, 'c-gold') +
                 `</div>`;
    body.innerHTML = `${grid}<div class="flow-pop-steps">${flowPopBuildSteps(pv, lrv, urv, unit, lfcTxt)}</div>`;
  }

  function flowPopSyncButton() {
    ['', 'co'].forEach(prefix => {
      const btn = document.getElementById(prefix ? 'coFlowPopOpenBtn' : 'flowPopOpenBtn');
      const lbl = document.getElementById(prefix ? 'coFlowPopOpenLabel' : 'flowPopOpenLabel');
      if (btn) btn.classList.toggle('open', flowPopupOpen);
      if (lbl) lbl.textContent = flowPopupOpen ? 'TUTUP ALUR KONVERSI' : 'ALUR KONVERSI FLOW';
    });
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
  21a. UI TAMBAHAN: STYLE & PANEL GLOBAL DP (ISO 5167 / EJX-MV)
  ==================================================================== */
  function injectStyles() {
    const st = document.createElement('style');
    st.textContent = `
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
      body.hide-flow-steps .plc-flow-steps{display:none !important;}
      .plc-flow-steps:empty{display:none !important;}
      .flow-switch-row{display:flex;align-items:center;justify-content:space-between;margin-top:8px;padding-top:7px;border-top:1px solid var(--border2);}
      .flow-switch-lbl{font-size:9.5px;font-weight:700;letter-spacing:0.8px;color:var(--text3);text-transform:uppercase;}
      .flow-switch-btn{display:inline-flex;align-items:center;gap:6px;background:none;border:none;padding:0;cursor:pointer;color:var(--text3);font-size:10px;font-weight:700;}
      .flow-switch-track{position:relative;width:34px;height:18px;border-radius:999px;background:var(--border2);transition:background 0.2s ease;display:inline-block;}
      .flow-switch-knob{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#ffffff;transition:transform 0.2s ease;box-shadow:0 1px 3px rgba(0,0,0,0.4);}
      .flow-switch-btn.on{color:var(--green);}
      .flow-switch-btn.on .flow-switch-track{background:var(--green);}
      .flow-switch-btn.on .flow-switch-knob{transform:translateX(16px);}
      @media print{.sticky-pv-hud,.copy-mini-btn,.sync-conv-btn{display:none !important;}}
    `;
    document.head.appendChild(st);
  }

  function gdpInputField(id, label, value, placeholder, wrapId, lblId) {
    const valAttr = value !== undefined && value !== null ? ` value="${escapeHtml(value)}"` : '';
    const phAttr = placeholder ? ` placeholder="${escapeHtml(placeholder)}"` : '';
    const wrapAttr = wrapId ? ` id="${wrapId}"` : '';
    const lblAttr = lblId ? ` id="${lblId}"` : '';
    return `<div class="gdp-fld"${wrapAttr}>` +
           `<label class="gdp-lbl"${lblAttr} for="${id}">${label}</label>` +
           `<input type="text" id="${id}" class="gdp-inp"${valAttr}${phAttr} lang="en" inputmode="decimal">` +
           `</div>`;
  }

  function gdpSelectField(id, label, optionsHtml, extraStyle) {
    const styleAttr = extraStyle ? ` style="${extraStyle}"` : '';
    return `<div class="gdp-fld"${styleAttr}>` +
           `<label class="gdp-lbl" for="${id}">${label}</label>` +
           `<select id="${id}" class="gdp-sel">${optionsHtml}</select>` +
           `</div>`;
  }

  function gdpOptions(pairs) {
    return pairs.map(([val, lbl]) => `<option value="${escapeHtml(val)}">${escapeHtml(lbl)}</option>`).join('');
  }

  // Menyuntikkan parameter tambahan EJX910A & Panel Global ISO 5167 / Rosemount
  function initGlobalDpUi() {
    const ejxContent = calc$('ejxFixedContent');
    if (ejxContent && !calc$('ejxPBase')) {
      const ext = document.createElement('div');
      ext.className = 'gdp-grid2';
      ext.style.marginTop = '8px';
      ext.innerHTML =
        gdpInputField('ejxPBase', 'Base P (bar·a)', '1.01325') +
        gdpInputField('ejxZBase', 'Base Z (Zb)', '1') +
        gdpSelectField('ejxPressType', 'Static P Type', gdpOptions([['gauge', 'Gauge (+Patm)'], ['abs', 'Absolute (bar·a)']])) +
        gdpSelectField('ejxAdvComp', 'Y &amp; Fa / PR-EOS', gdpOptions([['off', 'OFF (Basic EJX)'], ['on', 'ON (ISO Y·Fa + EOS)']]));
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
    
    const ca = calc$('ca');
    if (ca && !calc$('gDpStdBox')) {
      const elemOpts = gdpOptions(Object.entries(DP_ELEMENTS).map(([k, v]) => [k, v.label]));
      const matOpts = gdpOptions(Object.entries(PIPE_MATERIALS).map(([k, v]) => [k, v.label]));
      const fluidOpts = gdpOptions(Object.entries(FLUID_LIBRARY).map(([k, v]) => [k, v.label]));
      const box = document.createElement('div');
      box.id = 'gDpStdBox';
      box.className = 'gdp-box';
      box.style.display = 'none';
      box.innerHTML =
        `<div class="gdp-head">` +
          `<div class="gdp-head-text">` +
            `<div class="gdp-head-title">Global DP Standard</div>` +
            `<div class="gdp-head-std">ISO 5167 / 3051SMV / EJX</div>` +
            `<div class="gdp-head-tags">` +
              `<span class="gdp-tag">Cd(ReD)</span>` +
              `<span class="gdp-tag">Gas Exp Y</span>` +
              `<span class="gdp-tag">Thermal Fa</span>` +
              `<span class="gdp-tag">Real-Gas EOS</span>` +
            `</div>` +
          `</div>` +
          `<div class="gdp-head-switch">` +
            `<input type="hidden" id="gDpStdMode" value="off">` +
            `<button type="button" id="gDpStdToggle" class="calc-toggle-mini calc-toggle-off" onclick="toggleGlobalDpStd()">` +
              `<span class="calc-toggle-track-mini"></span>` +
              `<span id="gDpStdToggleLabel" class="toggle-status-txt">OFF</span>` +
            `</button>` +
          `</div>` +
        `</div>` +
        `<div id="gDpStdContent" style="display:none;">` +
          `<div class="gdp-grid2">` +
            gdpSelectField('gDpOutType', 'Calc Output Mode', gdpOptions([
              ['ratio', 'Ratio Comp (LRV–URV)'], ['kgh', 'Mass Flow (kg/h)'], ['th', 'Mass Flow (t/h)'],
              ['lbh', 'Mass Flow (lb/h)'], ['nm3h', 'Normal Vol (Nm³/h)'], ['sm3h', 'Standard Vol (Sm³/h)'],
              ['scfm', 'Standard Vol (SCFM)'], ['m3h', 'Actual Vol (m³/h)'], ['gpm', 'Actual Vol (GPM)']
            ])) +
            gdpSelectField('gDpPressType', 'Static P Type', gdpOptions([['gauge', 'Gauge (+Patm)'], ['abs', 'Absolute (bar·a)']])) +
          `</div>` +
          gdpSelectField('gDpElement', 'Primary Element (ISO 5167 / ASME)', elemOpts, 'margin-top:8px;') +
          `<div class="gdp-grid3">` +
            gdpInputField('gDpPipeD', 'Pipe D (mm)', '102.26') +
            gdpInputField('gDpBoreD', 'Bore d (mm)', '50', null, 'gDpBoreWrap', 'gDpBoreLbl') +
            gdpInputField('gDpCdOverride', 'Cd / K (Auto)', null, 'Auto ISO') +
          `</div>` +
          `<div class="gdp-grid3">` +
            gdpSelectField('gDpPipeMat', 'Pipe Material', matOpts) +
            gdpSelectField('gDpPlateMat', 'Element Mat.', matOpts) +
            gdpInputField('gDpRefTemp', 'Ref T (°C)', '20') +
          `</div>` +
          `<div class="gdp-grid2">` +
            gdpSelectField('gDpFluid', 'Fluid Library', fluidOpts) +
            gdpSelectField('gDpEosMode', 'Z &amp; Density Model', gdpOptions([['manual', 'Manual Z / Design'], ['pr_eos', 'Peng-Robinson EOS'], ['if97', 'IAPWS-IF97 (Steam)']])) +
          `</div>` +
          `<div class="gdp-grid3">` +
            gdpInputField('gDpMw', 'Mw (g/mol)', '28.9647') +
            gdpInputField('gDpKappa', 'κ (Cp/Cv)', '1.40') +
            gdpInputField('gDpMu', 'Visc. μ (cP)', '0.0185') +
          `</div>` +
          `<div class="gdp-grid3" id="gDpEosRow" style="display:none;">` +
            gdpInputField('gDpTc', 'Tc (K)', '132.53') +
            gdpInputField('gDpPc', 'Pc (bar a)', '37.86') +
            gdpInputField('gDpOmega', 'Acentric ω', '0.0335') +
          `</div>` +
          `<div class="gdp-grid3" id="gDpBaseRow">` +
            gdpInputField('gDpPBase', 'Base P (bar a)', '1.01325') +
            gdpInputField('gDpTBase', 'Base T (°C)', '0') +
            gdpInputField('gDpZBase', 'Base Zb', '1') +
          `</div>` +
          `<div class="gdp-grid2">` +
            gdpSelectField('gDpExpOn', 'Gas Exp. Factor Y', gdpOptions([['on', 'ON (ISO 5167)'], ['off', 'OFF (Y = 1)']])) +
            gdpSelectField('gDpFaOn', 'Thermal Exp. Fa', gdpOptions([['on', 'ON (ASME/ISO)'], ['off', 'OFF (Fa = 1)']])) +
          `</div>` +
          `<div class="gdp-grid2">` +
            gdpSelectField('gDpLfcMode', 'Low Flow Cutoff Mode', gdpOptions([['zero', 'Zero Drop (Rosemount/EJX)'], ['linear', 'Linear Ramp (Yokogawa)']])) +
            gdpSelectField('gDpVcfMode', 'Liquid Thermal VCF', gdpOptions([['api', 'API MPMS 11.1 (Exp)'], ['linear', 'Linear 1/(1+βΔT)']])) +
          `</div>` +
          `<div id="gDpDiagBox" class="gdp-diag"></div>` +
        `</div>`;
      ca.appendChild(box);
      
      if (calc$('gDpPipeMat')) calc$('gDpPipeMat').value = 'cs';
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
      
      calc$('gDpOutType')?.addEventListener('change', onGlobalDpOutTypeChange);
      
      const selIds = ['gDpPressType', 'gDpElement', 'gDpPipeMat', 'gDpPlateMat', 'gDpEosMode', 'gDpExpOn', 'gDpFaOn', 'gDpLfcMode', 'gDpVcfMode'];
      selIds.forEach(id => {
        const el = calc$(id);
        if (!el) return;
        el.addEventListener('change', onGlobalDpParamChange);
      });
      
      const flSel = calc$('gDpFluid');
      if (flSel) flSel.addEventListener('change', () => onGlobalDpFluidChange(false));
    }
  }

  /* ====================================================================
  21b. UI TAMBAHAN LANJUTAN (HUD, stepper mA, tombol copy/sync, switch flow)
  ==================================================================== */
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
    if (!btnGrid || !btnGrid.parentElement) return;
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
        if (!isMaMode(calc$('sm').value)) return;
        const cur = calcToNum(calcEl.mi.value);
        const base = isNaN(cur) ? CALC_MA_MIN : cur;
        calcWriteMa(calcClamp(base + delta, 3.5, 21.5));
        calcOnMiInput();
      };
      row.appendChild(b);
    });
    btnGrid.parentElement.insertBefore(row, btnGrid);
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
    if (!logModeSel || !logModeSel.parentElement) return;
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
      row.innerHTML =
        `<span class="flow-switch-lbl">ALUR KONVERSI</span>` +
        `<button type="button" class="flow-switch-btn">` +
          `<span class="flow-switch-track"><span class="flow-switch-knob"></span></span>` +
          `<span class="flow-switch-txt">ON</span>` +
        `</button>`;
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
    const showBubble = () => bubble.classList.add('show');
    const hideBubble = saveDismiss => {
      bubble.classList.remove('show');
      if (saveDismiss) {
        try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
      }
    };
    
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      deferredPrompt = e;
      if (subText) subText.textContent = 'Akses cepat & mode offline di perangkat';
      installBtn.style.display = '';
      setTimeout(showBubble, 800);
    });
    
    installBtn.addEventListener('click', async () => {
      vibrate(15);
      if (!deferredPrompt) return;
      try {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        deferredPrompt = null;
        if (choice && choice.outcome === 'accepted') {
          hideBubble(false);
          showToast('Installing app...');
        } else {
          hideBubble(true);
        }
      } catch (e) {
        deferredPrompt = null;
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
    calcSp, calcOnMiInput, calcSetSrc, calcActualToMA, calcActualDPToMA, calcOnDpDirChange,
    calcOnParamChange, calcOnCjcChange, calcOnCoriolisChange, calcToggleCoTotInfo,
    calcTglS, calcTglF, calcTglP, calcClr,
    toggleEjxFlowFixed, toggleEjxBenchMode,
    toggleGlobalDpStd, onGlobalDpFluidChange, onGlobalDpParamChange, onGlobalDpOutTypeChange,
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
        calcPengRobinsonZ, calcRealGasDensityKgM3, calcIf97Region2V, calcIf97Steam,
        calcSteamSatPressureBar, calcSteamSatTempC,
        calcIsoGeometry, calcIsoDischargeCoeff, calcIsoExpansionFactor,
        calcSolveIso5167Point,
        calcLinearDensityKgM3, calcCoriolisConvert, calcTotalizerFromRate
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
    logChgMode(true);
    logLoadLogs();
    logUpdateTolUnit();
    log$('log-clampMsg').innerText = logGetClampMsg();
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
  initSrcMode();
  initCopyButtons();
  initLogSyncButton();
  loadTheme();
  initCalculator();
  initLog();
  window.addEventListener('beforeunload', persistAll);
  initPWA();
  initFlowStepsSwitch();
  initFlowPopup();
})();