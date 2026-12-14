/*    ====================================================================
sensor-math.js - Matematika Sensor Temperatur (PT100, Thermocouple K & S)
PETA ISI
 1 Konstanta (PT100 IEC 60751, TC K & S NIST ITS-90, batas sensor)
 2 Utilitas dasar (clamp, polinomial)
 3 Thermocouple Type K  (T <-> mV)
 4 Thermocouple Type S  (T <-> mV)
 5 PT100                (T <-> Ohm)
 6 Konversi generik     (mode 'pt' | 'tk' | 'ts')
 7 Ekspor

ATURAN
- Modul MURNI: tanpa akses DOM (document / window.calc$), tanpa localStorage,
  tanpa state. Semua fungsi hanya menerima angka dan mengembalikan angka / boolean.
- Satu-satunya yang keluar ke global adalah window.SensorMath.
- Dimuat SEBELUM script.js. Tidak bergantung pada flow-engine.js maupun
  verification-log.js, jadi urutan relatif terhadap keduanya bebas.
- Urutan <script> di index.html:
  flow-engine.js -> sensor-math.js -> verification-log.js -> script.js -> oleo-density.js
- Naikkan API_VERSION di sini bersama EXPECTED_SENSOR_API di script.js bila
  nama / bentuk ekspor (constants atau math) berubah.
- Naikkan versi cache di sw.js setiap file ini berubah.
- Bentuk ekspor:  SensorMath = { API_VERSION, constants, math }
==================================================================== */

(function () {
  'use strict';
  if (window.SensorMath) return; // cegah script termuat dua kali

  /* ====================================================================
  1. KONSTANTA
  ==================================================================== */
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

  // Batas fisik per mode sensor (°C) dan satuan nilai mentahnya
  const CALC_SENSOR_LIMITS = Object.freeze({
    pt: Object.freeze({ minT: -200, maxT: 850,  unit: 'Ω'  }),
    tk: Object.freeze({ minT: -270, maxT: 1372, unit: 'mV' }),
    ts: Object.freeze({ minT: -50,  maxT: 1768, unit: 'mV' })
  });

  /* ====================================================================
  2. UTILITAS DASAR
  ==================================================================== */
  function calcClamp(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }

  function calcPoly(coef, x) {
    return coef.reduce((sum, c, i) => sum + c * Math.pow(x, i), 0);
  }

  /* ====================================================================
  3. THERMOCOUPLE TYPE K
  ==================================================================== */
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

  /* ====================================================================
  4. THERMOCOUPLE TYPE S
  ==================================================================== */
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

  /* ====================================================================
  5. PT100 (IEC 60751)
  ==================================================================== */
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

  /* ====================================================================
  6. KONVERSI GENERIK (mode: 'pt' | 'tk' | 'ts')
  ==================================================================== */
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
  7. EKSPOR - satu-satunya yang keluar ke global
  ==================================================================== */
  window.SensorMath = Object.freeze({
    API_VERSION: 1,
    constants: Object.freeze({
      CALC_SENSOR_LIMITS
    }),
    math: Object.freeze({
      calcTcK_TtoV, calcTcK_mVToTemp,
      calcTcS_TtoV, calcTcS_VtoT,
      calcPT100_RtoT, calcPT100_TtoR,
      calcClampSensorTemp, calcIsOutOfSensorRange,
      calcSensorTempToRaw, calcSensorRawToTemp
    })
  });
})();
