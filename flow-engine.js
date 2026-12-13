/* ====================================================================
   flow-engine.js - Mesin hitung flow (tanpa DOM, tanpa tampilan)

   ISI
     1 Konstanta        3 Termodinamika & ISO 5167 (fungsi murni)
     2 Utilitas         4 Skala DP / LFC / pilih output / Coriolis (fungsi murni)
                        5 Pembaca input + orkestrasi (createFlowEngine)

   TANGGUNG JAWAB
   - Semua rumus flow: Peng-Robinson, IAPWS-IF97, ISO 5167-2/3/4/5, EJX910A-MV,
     kompensasi dasar (suhu/tekanan/Z/densitas), low-flow cutoff, dan
     invers PV -> mA.
   - Coriolis (fm = 'co'): jalur PV <-> mA LINEAR murni (sama seperti 'ln').
     Konversi massa <-> volume (calcCoriolisConvert) hanya turunan untuk
     tampilan; tidak mengubah PV, tidak memakai VCF API/BBM, dan tidak
     memotong M&I maupun meter factor.
   - Estimasi totalizer Coriolis (calcTotalizerFromRate): laju x durasi dengan
     asumsi flow konstan. Bukan totalizer kumulatif HART, tanpa timer/real-time.
   - LFC Coriolis (field coLfcMode): 'clamp' (DEFAULT, berlaku bila coLfcMode !== 'display')
     = |PV| < cutoff dipotong ke 0 pada PV dan titik mA-nya (bila 0 berada di dalam
     LRV..URV), seperti transmitter lapangan (Promass, Micro Motion, Rotamass);
     'display' = PV <-> mA linear murni, cutoff hanya mengenolkan nilai turunan.
     Cutoff kosong / <= 0 selalu linear murni. Cutoff selalu dalam satuan PV
     (kg/h, t/h atau m3/h) dan dibandingkan langsung dengan PV.
   - TIDAK menyentuh document / window / localStorage. Tidak ada tampilan.
   - Bisa dijalankan & diuji di Node:  node flow-engine.test.js

   KONTRAK DENGAN script.js
   - Dimuat SEBELUM script.js. Mengekspor window.FlowEngine.
   - script.js memanggil FlowEngine.create(io). io berisi tiga hal saja:
       io.str(id)         isi field dengan id tsb sebagai string ('' bila tidak ada)
       io.maToDpPct(mA)   mA -> fraksi span DP (0..1), sudah memperhitungkan mA terbalik
       io.dpPctToMa(pct)  kebalikannya
   - Nama fungsi dipertahankan persis seperti saat masih di script.js,
     jadi call site di script.js tidak berubah.

   ATURAN SAAT UPGRADE
   - Rumus berubah  -> ubah di sini saja, lalu jalankan flow-engine.test.js.
   - Field baru di HTML yang mempengaruhi flow -> baca lewat S('idField') di
     bagian 5. JANGAN memanggil document.getElementById di file ini.
   - Perubahan bentuk io / nama fungsi yang diekspor -> naikkan API_VERSION
     di sini DAN di pemeriksaan script.js (EXPECTED_FLOW_API).
   - Tambah ./flow-engine.js ke PRECACHE di sw.js, dan naikkan VERSION sw.js.
   ==================================================================== */
(function (root) {
    'use strict';

    // 2: FlowEngine.isLinearMode, math.calcLinearDensityKgM3 & math.calcCoriolisConvert
    // 3: math.calcTotalizerFromRate (estimasi totalizer Coriolis)
    // 4: io membaca field 'coLfcMode' & 'coCutoff'; calcComputePV (fm 'co') mengembalikan pvRaw/coLfc
    //    (script.js memakainya; engine lama dari cache tidak boleh dipasangkan)
    const API_VERSION = 4;

    /* ====================================================================
       1. KONSTANTA
       ==================================================================== */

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

    const DP_UNIT_ALIASES = Object.freeze({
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
    });

    const FLOW_OUT_UNITS = Object.freeze({
        kgh: 'kg/h',
        th: 't/h',
        lbh: 'lb/h',
        nm3h: 'Nm³/h',
        sm3h: 'Sm³/h',
        scfm: 'SCFM',
        m3h: 'm³/h',
        gpm: 'GPM'
    });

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
        ss316:     { label: '316 / 316L SS',  alpha: 16.0e-6 },
        ss304:     { label: '304 / 304L SS',  alpha: 17.3e-6 },
        cs:        { label: 'Carbon Steel',   alpha: 11.5e-6 },
        crmo:      { label: 'Cr-Mo Alloy',    alpha: 12.1e-6 },
        monel:     { label: 'Monel 400',      alpha: 13.9e-6 },
        hastelloy: { label: 'Hastelloy C276', alpha: 11.2e-6 },
        none:      { label: 'None (Fa = 1)',  alpha: 0 }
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

    // Batas pemakaian persamaan Cd (D dalam mm). Di luar batas: hasil tetap dihitung + peringatan
    const ISO_ORIFICE_LIMIT = { std: 'ISO 5167-2', D: [50, 1000], beta: [0.10, 0.75], reMin: b => (b <= 0.56 ? 5000 : 16000 * b * b), reMax: 1e8 };
    const ISO_LIMITS = {
        orifice_flange:   ISO_ORIFICE_LIMIT,
        orifice_corner:   ISO_ORIFICE_LIMIT,
        orifice_dd2:      ISO_ORIFICE_LIMIT,
        nozzle_isa:       { std: 'ISO 5167-3', D: [50, 500],  beta: [0.30, 0.80], reMin: b => (b < 0.44 ? 7e4 : 2e4), reMax: 1e7 },
        nozzle_lr:        { std: 'ISO 5167-3', D: [50, 630],  beta: [0.20, 0.80], reMin: 1e4, reMax: 1e7 },
        venturi_machined: { std: 'ISO 5167-4', D: [50, 250],  beta: [0.40, 0.75], reMin: 2e5, reMax: 1e6 },
        venturi_cast:     { std: 'ISO 5167-4', D: [100, 800], beta: [0.30, 0.75], reMin: 2e5, reMax: 2e6 },
        venturi_welded:   { std: 'ISO 5167-4', D: [200, 1200],beta: [0.40, 0.70], reMin: 2e5, reMax: 2e6 },
        vcone:            { std: 'ISO 5167-5', D: [50, 500],  beta: [0.45, 0.75], reMin: 8e4, reMax: 1.2e7 }
    };

    // Pustaka sifat fisik fluida (Reid/Poling/NIST + Peng-Robinson critical constants)
    const FLUID_LIBRARY = {
        custom:  { label: 'Custom Fluid (Manual / Design)', phase: 'auto',   mw: 28.9647, tc: 132.53,  pc: 37.86,   omega: 0.0335, kappa: 1.40,  muCp: 0.0185, rhoRef: 840,    tRef: 15, betaOil: 0.00085 },
        air:     { label: 'Air (Dry)',                      phase: 'gas',    mw: 28.9647, tc: 132.53,  pc: 37.860,  omega: 0.0335, kappa: 1.400, muCp: 0.0185 },
        methane: { label: 'Methane (CH4)',                  phase: 'gas',    mw: 16.0425, tc: 190.564, pc: 45.992,  omega: 0.0114, kappa: 1.304, muCp: 0.0112 },
        natgas:  { label: 'Natural Gas (Typ.)',             phase: 'gas',    mw: 17.8000, tc: 201.000, pc: 46.200,  omega: 0.0250, kappa: 1.290, muCp: 0.0115 },
        n2:      { label: 'Nitrogen (N2)',                  phase: 'gas',    mw: 28.0134, tc: 126.192, pc: 33.958,  omega: 0.0372, kappa: 1.400, muCp: 0.0178 },
        o2:      { label: 'Oxygen (O2)',                    phase: 'gas',    mw: 31.9988, tc: 154.581, pc: 50.430,  omega: 0.0222, kappa: 1.395, muCp: 0.0206 },
        co2:     { label: 'Carbon Dioxide (CO2)',           phase: 'gas',    mw: 44.0095, tc: 304.128, pc: 73.773,  omega: 0.2239, kappa: 1.289, muCp: 0.0150 },
        h2:      { label: 'Hydrogen (H2)',                  phase: 'gas',    mw: 2.01588, tc: 33.145,  pc: 12.964,  omega: -0.219, kappa: 1.405, muCp: 0.0089 },
        steam:   { label: 'Steam (H2O Vapor)',              phase: 'steam',  mw: 18.0153, tc: 647.096, pc: 220.640, omega: 0.3443, kappa: 1.310, muCp: 0.0135 },
        water:   { label: 'Water (Liquid)',                 phase: 'liquid', mw: 18.0153, rhoRef: 999.10, tRef: 15, betaOil: 0.00021, muCp: 1.002 },
        diesel:  { label: 'Diesel / Gas Oil',               phase: 'liquid', mw: 200.0,   rhoRef: 840.00, tRef: 15, betaOil: 0.00085, muCp: 3.000 },
        crude:   { label: 'Light Crude Oil',                phase: 'liquid', mw: 180.0,   rhoRef: 860.00, tRef: 15, betaOil: 0.00080, muCp: 8.000 }
    };

    // IAPWS-IF97 (R7-97) Region 2: koefisien [I, J, n] bagian residual (Tabel 11)
    const IF97_R = 461.526; // J/(kg·K)
    const IF97_R2 = [
        [1, 0, -0.17731742473213e-2], [1, 1, -0.17834862292358e-1], [1, 2, -0.45996013696365e-1],
        [1, 3, -0.57581259083432e-1], [1, 6, -0.50325278727930e-1], [2, 1, -0.33032641670203e-4],
        [2, 2, -0.18948987516315e-3], [2, 4, -0.39392777243355e-2], [2, 7, -0.43797295650573e-1],
        [2, 36, -0.26674547914087e-4], [3, 0, 0.20481737692309e-7], [3, 1, 0.43870667284435e-6],
        [3, 3, -0.32277677238570e-4], [3, 6, -0.15033924542148e-2], [3, 35, -0.40668253562649e-1],
        [4, 1, -0.78847309559367e-9], [4, 2, 0.12790717852285e-7], [4, 3, 0.48225372718507e-6],
        [5, 7, 0.22922076337661e-5], [6, 3, -0.16714766451061e-10], [6, 16, -0.21171472321355e-2],
        [6, 35, -0.23895741934104e2], [7, 0, -0.59059564324270e-17], [7, 11, -0.12621808899101e-5],
        [7, 25, -0.38946842435739e-1], [8, 8, 0.11256211360459e-10], [8, 36, -0.82311340897998e1],
        [9, 13, 0.19809712802088e-7], [10, 4, 0.10406965210174e-18], [10, 10, -0.10234747095929e-12],
        [10, 14, -0.10018179379511e-8], [16, 29, -0.80882908646985e-10], [16, 50, 0.10693031879409],
        [18, 57, -0.33662250574171], [20, 20, 0.89185845355421e-24], [20, 35, 0.30629316876232e-12],
        [20, 48, -0.42002467698208e-5], [21, 21, -0.59056029685639e-25], [22, 53, 0.37826947613457e-5],
        [23, 39, -0.12768608934681e-14], [24, 26, 0.73087610595061e-28], [24, 40, 0.55414715350778e-16],
        [24, 58, -0.94369707241210e-6]
    ];

    /* ====================================================================
       2. UTILITAS
       ==================================================================== */
    const isFlowMode = fm => fm === 'dp' || fm === 'ol' || fm === 'gs' || fm === 'dn';
    // Jalur PV <-> mA linear murni: 'ln' (Linear) dan 'co' (Coriolis)
    const isLinearMode = fm => fm === 'ln' || fm === 'co';

    function calcClamp(val, min, max) { return Math.max(min, Math.min(max, val)); }

    // Parser angka toleran: koma desimal, string kosong -> NaN
    function calcToNum(s) {
        if (typeof s !== 'string') s = String(s ?? '');
        s = s.trim();
        if (s === '' || s === '-' || s === '.' || s === '-.') return NaN;
        s = s.replace(/,/g, '.');
        const v = parseFloat(s);
        return isFinite(v) ? v : NaN;
    }


    /* ====================================================================
       3. TERMODINAMIKA FLUIDA & PERSAMAAN ISO 5167 (fungsi murni)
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
        let lo = 0.0099, hi = STEAM_WAGNER.tc - 273.15 - 1e-6;
        for (let i = 0; i < 45; i++) {
            const mid = 0.5 * (lo + hi);
            const pMid = calcSteamSatPressureBar(mid);
            if (!isFinite(pMid)) break;
            if (pMid < pBarAbs) lo = mid; else hi = mid;
            if (hi - lo < 1e-4) break;
        }
        return 0.5 * (lo + hi);
    }

    // Peng-Robinson (1976) Cubic EOS untuk faktor kompresibilitas Z(P, T)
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

        const roots = [];
        if (disc > 0) {
            const sd = Math.sqrt(disc);
            roots.push(Math.cbrt(-q / 2 + sd) + Math.cbrt(-q / 2 - sd) - c2 / 3);
        } else {
            const m = 2 * Math.sqrt(Math.max(0, -p / 3));
            const den = Math.sqrt(Math.max(1e-30, Math.pow(-p / 3, 3)));
            const phi = Math.acos(calcClamp(-q / (2 * den), -1, 1)) / 3;
            for (let k = 0; k < 3; k++) {
                roots.push(m * Math.cos(phi - (2 * Math.PI * k) / 3) - c2 / 3);
            }
        }

        const validRoots = roots.filter(z => isFinite(z) && z > B + 1e-9).sort((a, b) => a - b);
        if (validRoots.length === 0) {
            const finiteRoots = roots.filter(isFinite).sort((a, b) => a - b);
            const fallback = finiteRoots.length ? finiteRoots[finiteRoots.length - 1] : 1;
            return Math.max(0.05, B + 1e-6, fallback);
        }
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



    // Volume spesifik uap (m³/kg) Region 2, tanpa pengecekan batas
    function calcIf97Region2V(pBarAbs, tempC) {
        const T = tempC + 273.15;
        const p = pBarAbs / 10; // MPa
        const x = 540 / T - 0.5;
        let dg = 0;
        for (const [I, J, n] of IF97_R2) dg += n * I * Math.pow(p, I - 1) * Math.pow(x, J);
        return (IF97_R * T / (p * 1e6)) * (1 + p * dg);
    }

    // Densitas steam IF97. Di bawah titik jenuh memakai uap jenuh kering pada tekanan tsb.
    // z = Z efektif terhadap suhu input, sehingga P/(z·R·T) = rho. null bila di luar Region 2.
    function calcIf97Steam(pBarAbs, tempC) {
        if (!isFinite(pBarAbs) || pBarAbs <= 0 || pBarAbs > 1000 || !isFinite(tempC) || tempC < 0) return null;
        const tSat = calcSteamSatTempC(pBarAbs);
        const tUse = isFinite(tSat) ? Math.max(tempC, tSat) : tempC;
        const T = tUse + 273.15;
        if (T > 1073.15) return null;
        if (T <= 623.15) {
            if (!isFinite(tSat) && pBarAbs > 1) return null; // cair / superkritis
        } else if (T <= 863.15) {
            // Batas B23: di atasnya adalah Region 3
            const pB23 = 348.05185628969 - 1.1671859879975 * T + 0.0010192970039326 * T * T;
            if (pBarAbs / 10 > pB23) return null;
        }
        const v = calcIf97Region2V(pBarAbs, tUse);
        if (!(v > 0)) return null;
        return { rho: 1 / v, z: (pBarAbs * 1e5 * v) / (IF97_R * (tempC + 273.15)), tUse };
    }

    // Z untuk perhitungan rasio (jalur dasar & EJX): IF97 bila dipilih, selain itu Peng-Robinson
    function calcAutoZ(eosMode, pBarAbs, tempC, tcK, pcBar, omega) {
        if (eosMode === 'if97') {
            const st = calcIf97Steam(pBarAbs, tempC);
            if (st) return st.z;
        }
        return calcPengRobinsonZ(pBarAbs, tempC, tcK, pcBar, omega, true);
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
                valid: true, elemKey, elem,
                D0_mm, d0_mm: D0_mm, Df_mm, df_mm: Df_mm,
                dEff_m: Df_mm / 1000, beta0: 1, beta: 1, E: 1,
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

        return {
            valid: true, elemKey, elem,
            D0_mm, d0_mm, Df_mm, df_mm,
            dEff_m: dEff_mm / 1000,
            beta0, beta,
            E: 1 / Math.sqrt(1 - b4),
            Fa: Math.pow(dEff_mm / dEff0_mm, 2)
        };
    }

    // Koefisien debit Cd(Re_D) sesuai ISO 5167-2/3/4/5
    function calcIsoDischargeCoeff(elemKey, beta, Df_mm, reD, cdOverride) {
        if (isFinite(cdOverride) && cdOverride > 0) return cdOverride;
        const elem = DP_ELEMENTS[elemKey] || DP_ELEMENTS.orifice_flange;
        if (elem.cdFixed !== undefined) return elem.cdFixed;

        const re = Math.max(500, isFinite(reD) ? reD : 1e6);
        const b = calcClamp(beta, 0.01, 0.95);

        if (elem.type === 'nozzle') {
            if (elem.tap === 'isa') {
                return 0.9900 - 0.2262 * Math.pow(b, 4.1) -
                    (0.00175 * b * b - 0.0033 * Math.pow(b, 4.15)) * Math.pow(1e6 / re, 1.15);
            }
            return 0.9965 - 0.00653 * Math.sqrt(b) * Math.sqrt(1e6 / re);
        }

        // ISO 5167-2:2003 Reader-Harris/Gallagher Orifice Equation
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

        if (Df_mm < 71.12) {
            cd += 0.011 * (0.75 - b) * (2.8 - Df_mm / 25.4);
        }
        return calcClamp(cd, 0.45, 0.90);
    }

    // Faktor ekspansi gas Y (ε) per ISO 5167-2/3/4/5
    function calcIsoExpansionFactor(elemKey, beta, kappa, dpBar, p1BarAbs, enabled) {
        if (!enabled || !isFinite(dpBar) || dpBar <= 0 || !isFinite(p1BarAbs) || p1BarAbs <= 0 ||
            !isFinite(kappa) || kappa <= 1) {
            return { Y: 1, dpOverP1: 0, warn: false };
        }
        const elem = DP_ELEMENTS[elemKey] || DP_ELEMENTS.orifice_flange;
        const dpRatioRaw = dpBar / p1BarAbs;
        const dpRatio = calcClamp(dpRatioRaw, 0, 0.99);
        const tau = 1 - dpRatio;
        const b = calcClamp(beta, 0.01, 0.95);
        const warn = dpRatioRaw > 0.25;

        if (dpRatio < 1e-8) return { Y: 1, dpOverP1: dpRatioRaw, warn: false };

        let Y = 1;
        if (elem.type === 'orifice') {
            const b4 = Math.pow(b, 4);
            Y = 1 - (0.351 + 0.256 * b4 + 0.93 * b4 * b4) * (1 - Math.pow(tau, 1 / kappa));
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
            Y = 1 - 0.314 * (dpRatio / kappa);
        }
        return { Y: calcClamp(Y, 0.5, 1.05), dpOverP1: dpRatioRaw, warn };
    }

    // Rugi tekanan permanen Δϖ (ISO 5167) dalam bar
    function calcIsoPermanentLossBar(elemKey, beta, cd, dpBar) {
        if (!isFinite(dpBar) || dpBar <= 0) return 0;
        const elem = DP_ELEMENTS[elemKey] || DP_ELEMENTS.orifice_flange;
        if (elem.type === 'venturi') return 0.12 * dpBar;
        if (elem.type === 'pitot') return 0.05 * dpBar;
        const b = calcClamp(beta, 0.01, 0.95);
        const b2 = b * b;
        const rad = Math.sqrt(Math.max(0, 1 - b2 * b2 * (1 - cd * cd)));
        const den = rad + cd * b2;
        return den > 0 ? dpBar * ((rad - cd * b2) / den) : dpBar;
    }

    // Solver penuh satu titik aliran berbasis ISO 5167 / ASME MFC-3M (iterasi Re_D <-> Cd)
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
        const hasManualZ = isFinite(zManual) && zManual > 0;
        const hasManualRho = isFinite(rhoManual) && rhoManual > 0;
        let rhoF = hasManualRho ? rhoManual : NaN;
        let rhoB = rhoF;
        let zF = hasManualZ ? zManual : 1;
        let zB = isFinite(zBaseIn) && zBaseIn > 0 ? zBaseIn : 1;
        let wetSteam = false;
        let if97Fallback = false;
        let tSatC = NaN;

        if (isLiquid) {
            if (!hasManualRho) {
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

            const if97 = (!hasManualZ && eosMode === 'if97' && fluidPhase === 'steam')
                ? calcIf97Steam(p1BarAbs, tempC)
                : null;
            if (if97) {
                zF = if97.z;
                if (!hasManualRho) rhoF = if97.rho;
            } else if (eosMode === 'pr_eos' || eosMode === 'if97') {
                if97Fallback = !hasManualZ && eosMode === 'if97';
                if (!hasManualZ) {
                    // Steam basah/jenuh: evaluasi di Tsat (akar uap), bukan densitas air cair
                    const tPr = (wetSteam && isFinite(tSatC)) ? Math.max(tempC, tSatC) : tempC;
                    const zCalcF = calcPengRobinsonZ(p1BarAbs, tPr, tcK, pcBar, omega, true);
                    if (isFinite(zCalcF) && zCalcF > 0) zF = zCalcF * (tPr + 273.15) / (tempC + 273.15);
                }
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

        let cd = calcIsoDischargeCoeff(elemKey, geom.beta, geom.Df_mm, 1e6, cdOverride);
        let qm_kgs = 0;
        let reD = 0;
        if (dpPa > 0) {
            const kSqrt = geom.E * expRes.Y * area_m2 * Math.sqrt(2 * rhoF * dpPa);
            for (let iter = 0; iter < 15; iter++) {
                qm_kgs = cd * kSqrt;
                reD = (4 * qm_kgs) / (Math.PI * D_m * mu_Pas);
                const cdNew = calcIsoDischargeCoeff(elemKey, geom.beta, geom.Df_mm, reD, cdOverride);
                const diff = Math.abs(cdNew - cd);
                cd = diff < 1e-8 ? cdNew : (0.7 * cdNew + 0.3 * cd);
                if (diff < 1e-8) break;
            }
            qm_kgs = cd * kSqrt;
            reD = (4 * qm_kgs) / (Math.PI * D_m * mu_Pas);
        }

        const qm_kgh = qm_kgs * 3600;
        const qa_m3h = rhoF > 0 ? qm_kgh / rhoF : 0;
        const qb_m3h = rhoB > 0 ? qm_kgh / rhoB : qa_m3h;

        const warnings = [];
        if (wetSteam) warnings.push(`Wet/Saturated Steam (T < Tsat ${tSatC.toFixed(1)}°C): densitas uap jenuh kering`);
        if (if97Fallback) warnings.push('Di luar Region 2 IF97: memakai Peng-Robinson');
        if (expRes.warn) warnings.push(`ΔP/P1 ${(expRes.dpOverP1 * 100).toFixed(1)}% > 25% ISO limit`);
        // Batas validitas persamaan Cd sesuai standar (ISO 5167-2/3/4/5)
        const lim = ISO_LIMITS[elemKey];
        if (lim) {
            const Dm = geom.D0_mm;
            if (Dm < lim.D[0] || Dm > lim.D[1]) {
                warnings.push(`D=${Dm.toFixed(1)} mm outside ${lim.std} (${lim.D[0]}–${lim.D[1]} mm)`);
            }
            if (geom.beta < lim.beta[0] || geom.beta > lim.beta[1]) {
                warnings.push(`β=${geom.beta.toFixed(3)} outside ${lim.std} (${lim.beta[0].toFixed(2)}–${lim.beta[1].toFixed(2)})`);
            }
            if (geom.elem.type === 'orifice' && geom.d0_mm < 12.5) {
                warnings.push(`d=${geom.d0_mm.toFixed(2)} mm < 12.5 mm (${lim.std})`);
            }
            if (dpPa > 0 && !(isFinite(cdOverride) && cdOverride > 0)) {
                const reMin = typeof lim.reMin === 'function' ? lim.reMin(geom.beta) : lim.reMin;
                if (reD < reMin) {
                    warnings.push(`Low ReD (${Math.round(reD).toLocaleString()}) < ${Math.round(reMin).toLocaleString()} (${lim.std})`);
                } else if (reD > lim.reMax) {
                    warnings.push(`High ReD (${reD.toExponential(2)}) > ${lim.reMax.toExponential(1)} (${lim.std})`);
                }
            }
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
            dpLossBar: calcIsoPermanentLossBar(elemKey, geom.beta, cd, dpAbsBar),
            qm_kgs,
            qm_kgh,
            qm_th: qm_kgs * 3.6,
            qm_lbh: qm_kgh / 0.45359237,
            qa_m3h,
            qa_gpm: qa_m3h * 4.402867539,
            qb_m3h,
            qb_scfm: qb_m3h * 0.58857777,
            warnings
        };
    }

    /* ====================================================================
       4. SKALA DP, LOW-FLOW CUTOFF, PILIH OUTPUT (fungsi murni)
       ==================================================================== */
    function calcDpUnitToBarFactor(unitStr) {
        const raw = String(unitStr || '').trim();
        if (!raw) return pressureToBar.mbar;
        if (Object.prototype.hasOwnProperty.call(pressureToBar, raw)) return pressureToBar[raw];
        const norm = raw.replace(/[₂²]/g, '2').replace(/[\/\s·\-]/g, '').toLowerCase();
        return DP_UNIT_ALIASES[norm] || NaN;
    }

    // Normalisasi %ΔP (0..1 span transmitter) -> { dpActual, dpNorm, flowPctRaw }
    function calcNormalizeDp(dpPct, dpRng, isBiDir) {
        const dpActual = dpRng.lrv + dpPct * (dpRng.urv - dpRng.lrv);
        let dpNorm;
        if (!isBiDir) {
            dpNorm = (dpRng.hasValid && dpRng.urv > 0 && dpRng.lrv !== 0)
                ? (Math.max(0, dpActual) / dpRng.urv)
                : dpPct;
        } else if (dpRng.hasValid && dpRng.lrv < 0 && dpRng.urv > 0) {
            dpNorm = dpActual >= 0
                ? (dpActual / dpRng.urv)
                : -(Math.abs(dpActual) / Math.abs(dpRng.lrv));
        } else {
            dpNorm = 2 * dpPct - 1;
        }
        const flowPctRaw = isBiDir
            ? (dpNorm >= 0 ? 1 : -1) * Math.sqrt(Math.abs(dpNorm))
            : Math.sqrt(Math.max(0, dpNorm));
        return { dpActual, dpNorm, flowPctRaw };
    }

    // Konversi balik dpNorm (-1..1 / 0..1) -> fraksi span transmitter ΔP (0..1)
    function calcDpNormToDpPct(dpNorm, dpRng, isBiDir) {
        if (!isBiDir) {
            if (dpRng.hasValid && dpRng.urv > 0 && dpRng.lrv !== 0) {
                return (dpNorm * dpRng.urv - dpRng.lrv) / (dpRng.urv - dpRng.lrv);
            }
            return dpNorm;
        }
        if (dpRng.hasValid && dpRng.lrv < 0 && dpRng.urv > 0) {
            const dpVal = dpNorm >= 0 ? dpNorm * dpRng.urv : dpNorm * Math.abs(dpRng.lrv);
            return (dpVal - dpRng.lrv) / (dpRng.urv - dpRng.lrv);
        }
        return (dpNorm + 1) / 2;
    }

    function calcScaleFlowToRange(flowPct, lrv, urv, isBiDir) {
        const span = urv - lrv;
        if (!isBiDir) return lrv + flowPct * span;
        if (lrv < 0 && urv > 0) return flowPct >= 0 ? flowPct * urv : flowPct * Math.abs(lrv);
        return (lrv + urv) / 2 + flowPct * (span / 2);
    }

    function calcUnscaleFlowFromRange(baseFlow, lrv, urv, isBiDir) {
        const span = urv - lrv;
        if (!isBiDir) return (baseFlow - lrv) / span;
        if (lrv < 0 && urv > 0) return baseFlow >= 0 ? (baseFlow / urv) : (baseFlow / Math.abs(lrv));
        return (baseFlow - (lrv + urv) / 2) / (span / 2);
    }

    // Low-Flow Cutoff (LFC): Zero Drop (Rosemount/Yokogawa default) atau Linear Ramp (EJX)
    function calcApplyLfc(flowPct, lfc) {
        if (!lfc || !lfc.active) {
            return { flowPct, lfcActive: false, lfcMode: lfc?.mode || 'zero' };
        }
        if (Math.abs(flowPct) * 100 >= lfc.raw) {
            return { flowPct, lfcActive: false, lfcMode: lfc.mode };
        }
        if (lfc.mode === 'linear') {
            // flow·|flow| = DP ternormalisasi (sudah termasuk kompensasi); tersambung di titik cutoff
            return { flowPct: (flowPct * Math.abs(flowPct)) / (lfc.raw / 100), lfcActive: true, lfcMode: lfc.mode };
        }
        return { flowPct: 0, lfcActive: true, lfcMode: lfc.mode };
    }

    function calcPickIsoFlowOutput(solved, outType) {
        const valMap = {
            kgh: solved.qm_kgh,
            th: solved.qm_th,
            lbh: solved.qm_lbh,
            nm3h: solved.qb_m3h,
            sm3h: solved.qb_m3h,
            scfm: solved.qb_scfm,
            m3h: solved.qa_m3h,
            gpm: solved.qa_gpm
        };
        const key = FLOW_OUT_UNITS[outType] ? outType : 'kgh';
        return { val: valMap[key], lbl: FLOW_OUT_UNITS[key] };
    }

    function calcMakeIsoPointCfg(gCfg, dpBar, p1BarAbs, tempC, zManual, rhoManual) {
        return {
            dpBar,
            p1BarAbs,
            tempC,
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
            zManual,
            rhoManual,
            expEnabled: gCfg.expEnabled,
            faEnabled: gCfg.faEnabled
        };
    }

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

    /* ---- Coriolis (fungsi murni) -------------------------------------
       Densitas linear terhadap suhu, mis. CPO/minyak nabati: rho_ref pada
       T_ref (default 50 C), turun ~0.65 kg/m3 per kenaikan 1 C.
       Bukan VCF API/BBM. Input non-finite atau hasil <= 0 -> NaN. */
    function calcLinearDensityKgM3({ rhoRefKgM3, tempC, tRefC = 50, slopeKgM3PerC = 0.65 } = {}) {
        if (![rhoRefKgM3, tempC, tRefC, slopeKgM3PerC].every(Number.isFinite)) return NaN;
        const rho = rhoRefKgM3 - slopeKgM3PerC * (tempC - tRefC);
        return rho > 0 ? rho : NaN;
    }

    /* Konversi massa <-> volume Coriolis (hanya turunan tampilan; PV <-> mA tetap linear).
       mode 'mass_to_vol': value = kg/h ; 'vol_to_mass': value = m3/h (volume aktual).
       Low-flow cutoff dibandingkan terhadap |value| (satuan sama dengan value):
       di bawah cutoff -> 0, di atas cutoff tanda negatif (bi-directional) dipertahankan.
       Tidak ada VCF, tidak ada pemotongan M&I / meter factor. */
    function calcCoriolisConvert({ value, mode, rhoActKgM3, rhoRefKgM3, cutoff = 0 } = {}) {
        if (mode !== 'mass_to_vol' && mode !== 'vol_to_mass') {
            return { ok: false, reason: 'Invalid Coriolis mode' };
        }
        if (!Number.isFinite(value)) return { ok: false, reason: 'Flow value must be a finite number' };
        if (!(Number.isFinite(rhoActKgM3) && rhoActKgM3 > 0)) {
            return { ok: false, reason: 'Actual density must be > 0' };
        }
        const cut = Number.isFinite(cutoff) ? Math.max(0, cutoff) : 0;
        const clampedByCutoff = Math.abs(value) < cut;
        const q = clampedByCutoff ? 0 : value;
        const refOk = Number.isFinite(rhoRefKgM3) && rhoRefKgM3 > 0;

        const massKgH = mode === 'mass_to_vol' ? q : q * rhoActKgM3;
        const volActM3H = mode === 'mass_to_vol' ? q / rhoActKgM3 : q;
        const volStdM3H = refOk ? massKgH / rhoRefKgM3 : NaN;
        return { ok: true, clampedByCutoff, massKgH, volActM3H, volStdM3H };
    }

    /* Estimasi totalizer dari laju (asumsi flow konstan selama durationMin menit).
       Masukan = keluaran calcCoriolisConvert (kg/h, m3/h). Tanpa timer / real-time,
       bukan totalizer kumulatif HART. Laju negatif (aliran balik) -> total negatif.
       Laju non-finite -> total terkait NaN, total lain tetap dihitung. */
    function calcTotalizerFromRate({ massKgH, volActM3H, volStdM3H, durationMin } = {}) {
        if (!Number.isFinite(durationMin) || durationMin < 0) {
            return { ok: false, reason: 'Duration must be a finite number >= 0 (min)' };
        }
        const hours = durationMin / 60;
        const totalMassKg = Number.isFinite(massKgH) ? massKgH * hours : NaN;
        const totalMassTon = Number.isFinite(totalMassKg) ? totalMassKg / 1000 : NaN;
        const totalVolActM3 = Number.isFinite(volActM3H) ? volActM3H * hours : NaN;
        const totalVolRefM3 = Number.isFinite(volStdM3H) ? volStdM3H * hours : NaN;
        return { ok: true, hours, totalMassKg, totalMassTon, totalVolActM3, totalVolRefM3 };
    }

    /* ====================================================================
       5. PEMBACA INPUT + ORKESTRASI
       Semua yang perlu membaca field ada di dalam fungsi ini. Selain io,
       tidak ada akses ke luar. Dipanggil sekali oleh script.js.
       ==================================================================== */
    function createFlowEngine(io) {
        if (!io || typeof io.str !== 'function' || typeof io.maToDpPct !== 'function' || typeof io.dpPctToMa !== 'function') {
            throw new Error('FlowEngine.create(io): io.str, io.maToDpPct, io.dpPctToMa wajib ada');
        }
        const S = id => {
            const v = io.str(id);
            return v == null ? '' : String(v);
        };
        const calcMaToDpPct = io.maToDpPct;
        const calcDpPctToMa = io.dpPctToMa;

        function calcReadNum(id, fallback) {
            const v = calcToNum(S(id));
            return isNaN(v) ? fallback : v;
        }

        function isEjxMvActive() {
            return S('fm') === 'gs' && S('ejxFixedMode') === 'on';
        }

        function isEjxBenchActive() {
            return isEjxMvActive() && S('ejxBenchMode') === 'on';
        }

        function isGlobalDpActive() {
            return isFlowMode(S('fm')) && S('gDpStdMode') === 'on';
        }

        function calcGetDpRange(isBiDir) {
            const dpLrvRaw = calcToNum(S('dpLrv'));
            const dpUrvRaw = calcToNum(S('dpUrv'));
            const defLrv = isBiDir ? -100 : 0;
            const lrv = !isNaN(dpLrvRaw)
                ? dpLrvRaw
                : (isBiDir && !isNaN(dpUrvRaw) && dpUrvRaw > 0 ? -dpUrvRaw : defLrv);
            const urv = !isNaN(dpUrvRaw) ? dpUrvRaw : 100;
            const hasValid = (!isNaN(dpLrvRaw) || !isNaN(dpUrvRaw)) && urv > lrv;
            const dpUnitVal = S('dpUnit').trim();
            return {
                hasValid,
                lrv: hasValid ? lrv : defLrv,
                urv: hasValid ? urv : 100,
                unit: dpUnitVal !== '' ? dpUnitVal : 'mbar'
            };
        }

        function calcReadFFFactor() {
            if (S('ffm') !== 'on') return 1;
            const ffcVal = calcToNum(S('ffc'));
            return (!isNaN(ffcVal) && ffcVal > 0) ? (ffcVal / 100) : 1;
        }

        function calcReadLfcConfig() {
            const raw = calcToNum(S('lfcPct'));
            return {
                raw,
                active: !isNaN(raw) && raw > 0 && raw < 100,
                mode: S('gDpLfcMode') || 'zero'
            };
        }

        function calcReadGlobalDpConfig(fmMode) {
            const fluidKey = S('gDpFluid') || (fmMode === 'ol' ? 'diesel' : fmMode === 'gs' ? 'air' : 'custom');
            const lib = FLUID_LIBRARY[fluidKey] || FLUID_LIBRARY.custom;
            let fluidPhase = lib.phase;
            if (fluidPhase === 'auto') fluidPhase = fmMode === 'ol' ? 'liquid' : 'gas';

            const pipeMat = PIPE_MATERIALS[S('gDpPipeMat') || 'cs'] || PIPE_MATERIALS.cs;
            const plateMat = PIPE_MATERIALS[S('gDpPlateMat') || 'ss316'] || PIPE_MATERIALS.ss316;
            const cdRaw = calcToNum(S('gDpCdOverride'));
            const pBaseBar = calcReadNum('gDpPBase', STD_PATM_BAR);
            const zBaseIn = calcReadNum('gDpZBase', 1.0);
            const betaOilRaw = calcToNum(S('oilBeta'));

            return {
                fluidKey,
                fluidPhase,
                elemKey: S('gDpElement') || 'orifice_flange',
                D0_mm: calcReadNum('gDpPipeD', 102.26),
                d0_mm: calcReadNum('gDpBoreD', 50.0),
                cdOverride: (!isNaN(cdRaw) && cdRaw > 0) ? cdRaw : NaN,
                alphaPipe: pipeMat.alpha,
                alphaPlate: plateMat.alpha,
                refTempC: calcReadNum('gDpRefTemp', 20),
                eosMode: S('gDpEosMode') || 'manual',
                pressType: S('gDpPressType') || 'gauge',
                outType: S('gDpOutType') || 'ratio',
                expEnabled: (S('gDpExpOn') || 'on') === 'on',
                faEnabled: (S('gDpFaOn') || 'on') === 'on',
                vcfMode: S('gDpVcfMode') || 'api',
                mw: calcReadNum('gDpMw', lib.mw || 28.9647),
                tcK: calcReadNum('gDpTc', lib.tc || 132.53),
                pcBar: calcReadNum('gDpPc', lib.pc || 37.86),
                omega: calcReadNum('gDpOmega', lib.omega ?? 0.0335),
                kappa: calcReadNum('gDpKappa', lib.kappa || 1.40),
                muCp: calcReadNum('gDpMu', lib.muCp || (fluidPhase === 'liquid' ? 1.0 : 0.015)),
                patmBar: Math.max(0.01, calcReadNum('pAtm', STD_PATM_BAR)),
                pBaseBar: pBaseBar > 0 ? pBaseBar : STD_PATM_BAR,
                tBaseC: calcReadNum('gDpTBase', 0),
                zBaseIn: zBaseIn > 0 ? zBaseIn : 1.0,
                rhoRef: lib.rhoRef || 840,
                tRefC: lib.tRef ?? 15,
                betaOil: (!isNaN(betaOilRaw) && betaOilRaw > 0) ? betaOilRaw : (lib.betaOil || 0.00085)
            };
        }

        function calcEjxSpOffset() {
            return calcReadNum('ejxSpOffset', 0);
        }

        // Parameter Yokogawa EJX910A Flow Calculation (IM 01C25T01-01EN)
        function calcGetEjxGasParams(isBiDir, dpActual) {
            const cFixed = calcToNum(S('flowCalcFixed'));
            if (isNaN(cFixed) || cFixed <= 0) return { valid: false, reason: 'Enter Flow Calc Fixed > 0' };

            const taR = calcToNum(S('ta'));
            if (isNaN(taR)) return { valid: false, reason: 'Enter Actual T (°C)' };
            const tActK = taR + 273.15;
            if (tActK <= 0) return { valid: false, reason: 'Temp must be > -273.15°C' };

            const tBaseR = calcToNum(S('ejxBaseTemp'));
            const tBaseC = isNaN(tBaseR) ? 0 : tBaseR;
            const tBaseK = tBaseC + 273.15;
            if (tBaseK <= 0) return { valid: false, reason: 'Base T must be > -273.15°C' };

            const dpRng = calcGetDpRange(isBiDir);
            const dpBarFactor = calcDpUnitToBarFactor(dpRng.unit);
            const bench = isEjxBenchActive();
            const pAtmR = calcToNum(S('pAtm'));
            const patmBar = (!isNaN(pAtmR) && pAtmR > 0) ? pAtmR : STD_PATM_BAR;
            const pBaseR = calcToNum(S('ejxPBase'));
            const pBaseBar = !isNaN(pBaseR) ? pBaseR : STD_PATM_BAR;
            if (pBaseBar <= 0) return { valid: false, reason: 'Base P must be > 0 bar abs' };

            const ejxPressType = S('ejxPressType') || 'gauge';
            let paGauge, pAbsBar, spOffset = 0, dpInBar = 0;

            if (bench) {
                if (isNaN(dpBarFactor) || dpBarFactor <= 0) return { valid: false, reason: 'Invalid DP Unit for Bench P' };
                spOffset = calcEjxSpOffset();
                dpInBar = (typeof dpActual === 'number' && isFinite(dpActual)) ? Math.max(0, dpActual) * dpBarFactor : 0;
                paGauge = spOffset + dpInBar;
                pAbsBar = paGauge + patmBar;
            } else {
                const paIn = calcToNum(S('pa'));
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
            if (pAbsBar <= 0) return { valid: false, reason: 'Abs pressure must be > 0' };

            const advComp = S('ejxAdvComp') === 'on';
            const zaR = calcToNum(S('za'));
            const zbR = calcToNum(S('ejxZBase'));
            let zAct = (advComp && !isNaN(zaR)) ? zaR : 1;
            let zBase = (advComp && !isNaN(zbR)) ? zbR : 1;
            let yFactor = 1, faFactor = 1, beta = NaN;

            if (advComp) {
                const gCfg = calcReadGlobalDpConfig('gs');
                if (gCfg.eosMode === 'pr_eos' || gCfg.eosMode === 'if97') {
                    const effEos = (gCfg.eosMode === 'if97' && gCfg.fluidPhase === 'steam') ? 'if97' : 'pr_eos';
                    const zAutoF = calcAutoZ(effEos, pAbsBar, taR, gCfg.tcK, gCfg.pcBar, gCfg.omega);
                    const zAutoB = calcPengRobinsonZ(pBaseBar, tBaseC, gCfg.tcK, gCfg.pcBar, gCfg.omega, true);
                    if (isFinite(zAutoF) && zAutoF > 0 && isNaN(zaR)) zAct = zAutoF;
                    if (gCfg.eosMode === 'pr_eos' && isFinite(zAutoB) && zAutoB > 0 && isNaN(zbR)) zBase = zAutoB;
                }
                const geom = calcIsoGeometry(gCfg.elemKey, gCfg.d0_mm, gCfg.D0_mm, gCfg.alphaPlate, gCfg.alphaPipe, taR, gCfg.refTempC, gCfg.faEnabled);
                if (geom.valid) {
                    beta = geom.beta;
                    faFactor = geom.Fa;
                    if (typeof dpActual === 'number' && isFinite(dpActual) && !isNaN(dpBarFactor)) {
                        yFactor = calcIsoExpansionFactor(gCfg.elemKey, geom.beta, gCfg.kappa, Math.abs(dpActual) * dpBarFactor, pAbsBar, gCfg.expEnabled).Y;
                    }
                }
            }
            if (zAct <= 0 || zBase <= 0) return { valid: false, reason: 'Z factor must be > 0' };

            return {
                valid: true, reason: '', cFixed,
                tBaseC, tBaseK, tActC: taR, tActK,
                pBaseKpa: pBaseBar * 100, pBaseBar, paGauge, spOffset, dpInBar, patmBar, pAbsBar,
                pressType: ejxPressType, zAct, zBase, yFactor, faFactor, beta, advComp,
                dpRng, dpBarFactor, bench, ffFactor: 1 // Flow Fix tersembunyi saat EJX-MV ON → tidak dipakai
            };
        }

        // Kompensasi Ratio Dasar (ketika Global ISO 5167 & EJX Fixed tidak aktif)
        function calcGetFlowCompensation(fmMode) {
            let cf = 1, rhoRatio = 1;
            const basis = S('flowBasis') || 'mass';
            const vcfMode = S('gDpVcfMode') || 'api';
            const pressType = S('gDpPressType') || 'gauge';
            const eosMode = S('gDpEosMode') || 'manual';

            if (fmMode === 'ol') {
                const tdR = calcToNum(S('td')), taR = calcToNum(S('ta'));
                if (!isNaN(tdR) && !isNaN(taR)) {
                    const betaRaw = calcToNum(S('oilBeta'));
                    const beta = (!isNaN(betaRaw) && betaRaw > 0) ? betaRaw : 0.00085;
                    const rhoScaled = calcLiquidDensityKgM3(1, taR, tdR, beta, vcfMode);
                    if (isNaN(rhoScaled)) return { cf: 1, valid: false, reason: 'Invalid Oil β·ΔT' };
                    rhoRatio *= rhoScaled;
                }
            } else if (fmMode === 'gs') {
                const tdR = calcToNum(S('td')), taR = calcToNum(S('ta'));
                const pdR = calcToNum(S('pd')), paR = calcToNum(S('pa'));
                const zdR = calcToNum(S('zd'));
                const zaR = calcToNum(S('za'));
                const pAtmR = calcToNum(S('pAtm'));
                const patm = (!isNaN(pAtmR) && pAtmR > 0) ? pAtmR : STD_PATM_BAR;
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
                if ((eosMode === 'pr_eos' || eosMode === 'if97') && !isNaN(Td) && !isNaN(Ta) && !isNaN(Pd) && !isNaN(Pa)) {
                    const gCfg = calcReadGlobalDpConfig('gs');
                    const effEos = (eosMode === 'if97' && gCfg.fluidPhase === 'steam') ? 'if97' : 'pr_eos';
                    const zAutoD = isNaN(zdR) ? calcAutoZ(effEos, Pd, tdR, gCfg.tcK, gCfg.pcBar, gCfg.omega) : zdR;
                    const zAutoA = isNaN(zaR) ? calcAutoZ(effEos, Pa, taR, gCfg.tcK, gCfg.pcBar, gCfg.omega) : zaR;
                    if (zAutoD > 0 && zAutoA > 0) rhoRatio *= (zAutoD / zAutoA);
                } else if (!isNaN(zdR) || !isNaN(zaR)) {
                    const Zd = isNaN(zdR) ? 1 : zdR;
                    const Za = isNaN(zaR) ? 1 : zaR;
                    if (Zd <= 0 || Za <= 0) return { cf: 1, valid: false, reason: 'Z factor must be > 0' };
                    rhoRatio *= (Zd / Za);
                }
            } else if (fmMode === 'dn') {
                const rhoDR = calcToNum(S('rhoD'));
                const rhoAR = calcToNum(S('rhoA'));
                if (!isNaN(rhoDR) && !isNaN(rhoAR)) {
                    if (rhoDR <= 0 || rhoAR <= 0) return { cf: 1, valid: false, reason: 'Density must be > 0' };
                    rhoRatio *= (rhoAR / rhoDR);
                }
            }

            if (fmMode === 'ol' || fmMode === 'gs' || fmMode === 'dn') {
                cf *= (basis === 'vol') ? Math.sqrt(1 / rhoRatio) : Math.sqrt(rhoRatio);
            }
            return { cf: cf * calcReadFFFactor(), valid: true, reason: '' };
        }

        function calcFlowTargetToMA(flowPctSigned, fmMode) {
            if (!isFlowMode(fmMode)) return calcDpPctToMa(flowPctSigned / 100);
            const isBiDir = S('dpDir') === 'bi';
            const r = flowPctSigned / 100;
            const dpNorm = (r >= 0 ? 1 : -1) * r * r;
            const dpPct = calcDpNormToDpPct(dpNorm, calcGetDpRange(isBiDir), isBiDir);
            return calcDpPctToMa(dpPct);
        }

        // Evaluasi Aliran Global ISO 5167 / Rosemount 3051SMV / Yokogawa EJX910A
        function calcComputeGlobalIsoFlow(dpPct, lrv, urv, fmMode, isBiDir) {
            const gCfg = calcReadGlobalDpConfig(fmMode);
            const dpRng = calcGetDpRange(isBiDir);
            const dpBarFactor = calcDpUnitToBarFactor(dpRng.unit);
            if (isNaN(dpBarFactor) || dpBarFactor <= 0) {
                return { result: NaN, dpPct, dpNorm: dpPct, flowPct: 0, isBiDir, cf: 1, lfcActive: false, valid: false, reason: 'Invalid DP Unit for ISO 5167' };
            }

            const { dpActual, dpNorm } = calcNormalizeDp(dpPct, dpRng, isBiDir);
            // Uni-directional: DP negatif (mis. sinyal < 4 mA) = tidak ada flow
            const dpBar = (isBiDir ? Math.abs(dpActual) : Math.max(0, dpActual)) * dpBarFactor;
            const dpSign = (isBiDir && dpActual < 0) ? -1 : 1;

            const taIn = calcToNum(S('ta'));
            const taC = !isNaN(taIn) ? taIn : 20;
            const paIn = calcToNum(S('pa'));
            const p1Bar = !isNaN(paIn) ? (gCfg.pressType === 'abs' ? paIn : paIn + gCfg.patmBar) : STD_PATM_BAR;
            const zaIn = calcToNum(S('za'));
            const rhoAIn = calcToNum(S('rhoA'));
            const zActMan = (fmMode === 'gs' && !isNaN(zaIn)) ? zaIn : NaN;
            const rhoActMan = (fmMode === 'dn' && !isNaN(rhoAIn)) ? rhoAIn : NaN;

            const actSolved = calcSolveIso5167Point(calcMakeIsoPointCfg(gCfg, dpBar, p1Bar, taC, zActMan, rhoActMan));
            if (!actSolved.valid) {
                return { result: NaN, dpPct, dpNorm, flowPct: 0, isBiDir, cf: 1, lfcActive: false, valid: false, reason: actSolved.reason };
            }

            const ffFactor = calcReadFFFactor();
            const lfc = calcReadLfcConfig();

            // DP acuan 100% per sisi: bi-dir asimetris (mis. −50..+100) sisi negatif mengacu |LRV|,
            // sama seperti jalur dasar (calcNormalizeDp) dan calcScaleFlowToRange
            const splitBiDir = isBiDir && dpRng.hasValid && dpRng.lrv < 0 && dpRng.urv > 0;
            const dpSideRef = splitBiDir
                ? (dpSign < 0 ? Math.abs(dpRng.lrv) : dpRng.urv)
                : (isBiDir ? Math.max(Math.abs(dpRng.urv), Math.abs(dpRng.lrv)) : Math.max(1e-9, dpRng.urv));

            if (gCfg.outType !== 'ratio') {
                const sel = calcPickIsoFlowOutput(actSolved, gCfg.outType);
                const maxDpBar = dpSideRef * dpBarFactor;
                const maxSolved = calcSolveIso5167Point(calcMakeIsoPointCfg(gCfg, maxDpBar, p1Bar, taC, zActMan, rhoActMan));
                const maxSelVal = maxSolved.valid ? calcPickIsoFlowOutput(maxSolved, gCfg.outType).val : 0;

                const rawFlowPct = maxSelVal > 0 ? dpSign * (sel.val / maxSelVal) : (dpSign * Math.sqrt(Math.abs(dpNorm)));
                const lfcRes = calcApplyLfc(rawFlowPct, lfc);
                let finalQ = dpSign * sel.val * ffFactor;
                if (lfcRes.lfcActive) {
                    finalQ = (lfc.mode === 'linear' && maxSelVal > 0) ? (lfcRes.flowPct * maxSelVal * ffFactor) : 0;
                }

                return {
                    result: finalQ, dpPct, dpNorm, flowPct: lfcRes.flowPct, isBiDir,
                    cf: ffFactor, lfcActive: lfcRes.lfcActive, lfcMode: lfc.mode,
                    valid: true, reason: '',
                    iso: { ...actSolved, dpActual, dpUnit: dpRng.unit, outLabel: sel.lbl, outType: gCfg.outType, mode: 'abs' }
                };
            }

            // Mode Ratio ISO 5167 (terkompensasi terhadap kondisi desain pada LRV..URV)
            const tdIn = calcToNum(S('td'));
            const tdC = !isNaN(tdIn) ? tdIn : taC;
            const pdIn = calcToNum(S('pd'));
            const pdBar = !isNaN(pdIn) ? (gCfg.pressType === 'abs' ? pdIn : pdIn + gCfg.patmBar) : p1Bar;
            const zdIn = calcToNum(S('zd'));
            const rhoDIn = calcToNum(S('rhoD'));
            const dpRefBar = dpSideRef * dpBarFactor;

            const desSolved = calcSolveIso5167Point(calcMakeIsoPointCfg(
                gCfg, dpRefBar, pdBar, tdC,
                (fmMode === 'gs' && !isNaN(zdIn)) ? zdIn : NaN,
                (fmMode === 'dn' && !isNaN(rhoDIn)) ? rhoDIn : NaN
            ));
            if (!desSolved.valid) {
                return { result: NaN, dpPct, dpNorm, flowPct: 0, isBiDir, cf: 1, lfcActive: false, valid: false, reason: 'Design state: ' + desSolved.reason };
            }

            const basis = S('flowBasis') || 'mass';
            const actQ = basis === 'vol' ? actSolved.qa_m3h : actSolved.qm_kgh;
            const desQ = basis === 'vol' ? desSolved.qa_m3h : desSolved.qm_kgh;
            const compFlowPct = desQ > 0 ? dpSign * (actQ / desQ) : 0;
            const lfcRes = calcApplyLfc(compFlowPct, lfc);
            const baseFlow = calcScaleFlowToRange(lfcRes.flowPct, lrv, urv, isBiDir);

            const desGeomTerm = desSolved.Cd * desSolved.E * desSolved.Y * desSolved.Fa;
            const compRatio = desGeomTerm > 0
                ? (actSolved.Cd * actSolved.E * actSolved.Y * actSolved.Fa) / desGeomTerm
                : 1;
            const rhoRatio = desSolved.rhoF > 0 ? (actSolved.rhoF / desSolved.rhoF) : 1;
            const totalCf = (basis === 'vol' ? Math.sqrt(1 / rhoRatio) : Math.sqrt(rhoRatio)) * compRatio * ffFactor;

            return {
                result: baseFlow * ffFactor,
                dpPct, dpNorm, flowPct: lfcRes.flowPct, isBiDir,
                cf: totalCf, lfcActive: lfcRes.lfcActive, lfcMode: lfc.mode,
                valid: true, reason: '',
                iso: { ...actSolved, dpActual, dpUnit: dpRng.unit, mode: 'ratio', desCd: desSolved.Cd, desY: desSolved.Y, desRho: desSolved.rhoF }
            };
        }

        function calcComputeEjxFlow(dpPct, isBiDir) {
            const dpRng = calcGetDpRange(isBiDir);
            const { dpActual, dpNorm, flowPctRaw } = calcNormalizeDp(dpPct, dpRng, isBiDir);
            const ejx = calcGetEjxGasParams(isBiDir, dpActual);
            const lfc = calcReadLfcConfig();
            const lfcRes = calcApplyLfc(flowPctRaw, lfc);

            if (!ejx.valid) {
                return {
                    result: NaN, dpPct, dpNorm, flowPct: lfcRes.flowPct, isBiDir,
                    cf: 1, lfcActive: lfcRes.lfcActive, valid: false, reason: ejx.reason, ejx: null
                };
            }

            let qResult = 0;
            if (!lfcRes.lfcActive || lfc.mode === 'linear') {
                const dpEff = isBiDir ? Math.abs(dpActual) : Math.max(0, dpActual);
                const qSign = (isBiDir && dpActual < 0) ? -1 : 1;
                const rawQ = qSign * ejx.cFixed * ejx.yFactor * ejx.faFactor * Math.sqrt(
                    dpEff * (ejx.tBaseK / ejx.tActK) * (ejx.pAbsBar / ejx.pBaseBar) * (ejx.zBase / ejx.zAct)
                ) * ejx.ffFactor;

                if (lfcRes.lfcActive && lfc.mode === 'linear' && Math.abs(dpNorm) > 1e-12) {
                    qResult = rawQ * (Math.abs(lfcRes.flowPct) / Math.sqrt(Math.abs(dpNorm)));
                } else if (!lfcRes.lfcActive) {
                    qResult = rawQ;
                }
            }

            return {
                result: qResult, dpPct, dpNorm, flowPct: lfcRes.flowPct, isBiDir,
                cf: ejx.ffFactor * ejx.yFactor * ejx.faFactor,
                lfcActive: lfcRes.lfcActive, lfcMode: lfc.mode,
                valid: true, reason: '',
                ejx: {
                    cFixed: ejx.cFixed, dpActual, dpUnit: dpRng.unit,
                    tBaseC: ejx.tBaseC, tBaseK: ejx.tBaseK, tActC: ejx.tActC, tActK: ejx.tActK,
                    pBaseKpa: ejx.pBaseKpa, pBaseBar: ejx.pBaseBar, paGauge: ejx.paGauge,
                    spOffset: ejx.spOffset, dpInBar: ejx.dpInBar, patmBar: ejx.patmBar,
                    pAbsBar: ejx.pAbsBar, pressType: ejx.pressType,
                    zAct: ejx.zAct, zBase: ejx.zBase, yFactor: ejx.yFactor, faFactor: ejx.faFactor,
                    ffFactor: ejx.ffFactor, bench: ejx.bench
                }
            };
        }

        // LFC Coriolis (hanya fm 'co'). 'clamp' = default (coLfcMode !== 'display'), aktif bila cutoff > 0; zona clamp hanya
        // bermakna bila titik nol PV berada di dalam LRV..URV (selain itu: perilaku 'display').
        function calcReadCoriolisLfc(lrv, urv) {
            const cutoff = calcToNum(S('coCutoff'));
            const wantClamp = S('coLfcMode') !== 'display' && Number.isFinite(cutoff) && cutoff > 0;
            const zeroInRange = lrv <= 0 && urv >= 0;
            return { wantClamp, cutoff, zeroInRange, clamp: wantClamp && zeroInRange };
        }

        function calcComputePV(mA, lrv, urv, fmMode) {
            const dpPct = calcMaToDpPct(mA);
            if (fmMode === 'co') {
                const pvRaw = lrv + dpPct * (urv - lrv);
                const c = calcReadCoriolisLfc(lrv, urv);
                const lfcActive = c.clamp && Math.abs(pvRaw) < c.cutoff;
                return {
                    result: lfcActive ? 0 : pvRaw, pvRaw,
                    dpPct, dpNorm: dpPct, flowPct: dpPct, isBiDir: false,
                    cf: 1, lfcActive, lfcMode: 'zero', valid: true, reason: '',
                    coLfc: { mode: c.wantClamp ? 'clamp' : 'display', cutoff: c.cutoff, zeroInRange: c.zeroInRange }
                };
            }
            if (isLinearMode(fmMode)) {
                return {
                    result: lrv + dpPct * (urv - lrv),
                    dpPct, dpNorm: dpPct, flowPct: dpPct, isBiDir: false,
                    cf: 1, lfcActive: false, valid: true, reason: ''
                };
            }

            const isBiDir = S('dpDir') === 'bi';
            if (fmMode === 'gs' && isEjxMvActive()) return calcComputeEjxFlow(dpPct, isBiDir);
            if (isGlobalDpActive()) return calcComputeGlobalIsoFlow(dpPct, lrv, urv, fmMode, isBiDir);

            const comp = calcGetFlowCompensation(fmMode);
            const dpRng = calcGetDpRange(isBiDir);
            const { dpNorm, flowPctRaw } = calcNormalizeDp(dpPct, dpRng, isBiDir);
            const lfc = calcReadLfcConfig();
            const lfcRes = calcApplyLfc(flowPctRaw, lfc);
            const baseFlow = calcScaleFlowToRange(lfcRes.flowPct, lrv, urv, isBiDir);

            return {
                result: comp.valid ? baseFlow * comp.cf : NaN,
                dpPct, dpNorm, flowPct: lfcRes.flowPct, isBiDir,
                cf: comp.cf, lfcActive: lfcRes.lfcActive, lfcMode: lfc.mode,
                valid: comp.valid, reason: comp.reason
            };
        }

        // Solver numerik terjaga (prioritaskan bracket [4..20 mA], lalu perluas bila di luar rentang)
        function calcInvertByRootFind(targetPv, lrv, urv, fmMode) {
            const evalErr = mA => {
                const d = calcComputePV(mA, lrv, urv, fmMode);
                return d && d.valid && isFinite(d.result) ? (d.result - targetPv) : NaN;
            };

            const f4 = evalErr(4.0);
            const f20 = evalErr(20.0);
            if (isNaN(f4) || isNaN(f20)) return NaN;

            const dirSign = f20 >= f4 ? 1 : -1;
            if (Math.abs(f4) < 1e-9) return 4.0;
            if (Math.abs(f20) < 1e-9) return 20.0;

            let lo, hi;
            if (f4 * dirSign < 0 && f20 * dirSign > 0) {
                lo = 4.0;
                hi = 20.0;
            } else if (f4 * dirSign >= 0) {
                const fLow = evalErr(2.5);
                if (isNaN(fLow) || fLow * dirSign >= 0) {
                    if (Math.abs(f20 - f4) < 1e-12 && Math.abs(fLow - f4) < 1e-12) {
                        const fHigh = evalErr(22.5);
                        if (!isNaN(fHigh) && Math.abs(fHigh - f20) < 1e-12) return NaN;
                    }
                    return f4 === fLow ? 4.0 : 2.5;
                }
                lo = 2.5;
                hi = 4.0;
            } else {
                const fHigh = evalErr(22.5);
                if (isNaN(fHigh) || fHigh * dirSign <= 0) {
                    if (Math.abs(f20 - f4) < 1e-12 && Math.abs(fHigh - f20) < 1e-12) {
                        const fLow = evalErr(2.5);
                        if (!isNaN(fLow) && Math.abs(fLow - f4) < 1e-12) return NaN;
                    }
                    return f20 === fHigh ? 20.0 : 22.5;
                }
                lo = 20.0;
                hi = 22.5;
            }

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
            const isBiDir = isFlowMode(fmMode) && S('dpDir') === 'bi';
            const lfc = calcReadLfcConfig();
            const lfcLinear = lfc.active && lfc.mode === 'linear';

            if (!isLinearMode(fmMode) && (isGlobalDpActive() || (isEjxMvActive() && S('ejxAdvComp') === 'on') || lfcLinear)) {
                return calcInvertByRootFind(pv, lrv, urv, fmMode);
            }

            if (fmMode === 'gs' && isEjxMvActive()) {
                const ejx = calcGetEjxGasParams(isBiDir);
                if (!ejx.valid) return NaN;
                const dpSpan = ejx.dpRng.urv - ejx.dpRng.lrv;
                if (!(dpSpan > 0)) return NaN;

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
                return calcClamp(calcDpPctToMa((dpVal - ejx.dpRng.lrv) / dpSpan), 2.5, 22.5);
            }

            const span = urv - lrv;
            if (isNaN(span) || span <= 0) return NaN;
            let dpPct;

            if (isLinearMode(fmMode)) {
                let pvEff = pv;
                if (fmMode === 'co') {
                    // clamp: |PV| di dalam zona cutoff dipetakan ke titik PV = 0 (mA zero-point)
                    const c = calcReadCoriolisLfc(lrv, urv);
                    if (c.clamp && Math.abs(pv) < c.cutoff) pvEff = 0;
                }
                dpPct = (pvEff - lrv) / span;
            } else {
                const comp = calcGetFlowCompensation(fmMode);
                if (!comp.valid || comp.cf === 0) return NaN;
                const flowNorm = calcUnscaleFlowFromRange(pv / comp.cf, lrv, urv, isBiDir);
                const dpNorm = (flowNorm >= 0 ? 1 : -1) * flowNorm * flowNorm;
                dpPct = calcDpNormToDpPct(dpNorm, calcGetDpRange(isBiDir), isBiDir);
            }

            return calcClamp(calcDpPctToMa(dpPct), 2.5, 22.5);
        }

        return {
            calcReadNum,
            isEjxMvActive, isEjxBenchActive, isGlobalDpActive,
            calcGetDpRange, calcReadFFFactor, calcReadLfcConfig, calcReadGlobalDpConfig,
            calcEjxSpOffset, calcGetEjxGasParams, calcGetFlowCompensation,
            calcFlowTargetToMA, calcComputeGlobalIsoFlow, calcComputeEjxFlow,
            calcComputePV, calcInvertByRootFind, calcInvertPVtoMA
        };
    }

    /* ====================================================================
       6. EKSPOR
       ==================================================================== */
    const FlowEngine = Object.freeze({
        API_VERSION,
        create: createFlowEngine,
        isFlowMode, isLinearMode, calcToNum, calcClamp,
        // dipakai UI untuk mengisi dropdown & label
        constants: Object.freeze({
            pressureToBar, DP_UNIT_ALIASES, FLOW_OUT_UNITS, STD_PATM_BAR,
            PIPE_MATERIALS, DP_ELEMENTS, ISO_LIMITS, FLUID_LIBRARY
        }),
        // fungsi murni (tanpa io): untuk InstrumentApp.math dan pengujian
        math: Object.freeze({
            calcPengRobinsonZ, calcRealGasDensityKgM3, calcIf97Region2V, calcIf97Steam,
            calcSteamSatPressureBar, calcSteamSatTempC, calcAutoZ, calcLiquidDensityKgM3,
            calcIsoGeometry, calcIsoDischargeCoeff, calcIsoExpansionFactor, calcIsoPermanentLossBar,
            calcSolveIso5167Point,
            calcDpUnitToBarFactor, calcNormalizeDp, calcDpNormToDpPct,
            calcScaleFlowToRange, calcUnscaleFlowFromRange, calcApplyLfc,
            calcPickIsoFlowOutput, calcMakeIsoPointCfg, ejxFormulaText,
            calcLinearDensityKgM3, calcCoriolisConvert, calcTotalizerFromRate
        })
    });

    if (typeof module === 'object' && module.exports) module.exports = FlowEngine; // Node (pengujian)
    else root.FlowEngine = FlowEngine;                                              // browser
})(typeof window !== 'undefined' ? window : globalThis);