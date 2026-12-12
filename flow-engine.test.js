// flow-engine.test.js - uji regresi mesin flow, tanpa browser.
//   Jalankan:  node flow-engine.test.js
//
// Nilai acuan dihitung dari kode asli sebelum mesin flow dipisah dari script.js
// (dan dicocokkan dengan tabel uap IAPWS untuk bagian termodinamika).
// Bila Anda SENGAJA mengubah rumus, perbarui nilai di bawah dan catat alasannya.
'use strict';
const assert = require('assert');
const FE = require('./flow-engine.js');
const M = FE.math;

let ok = 0;
const near = (name, got, want, rel = 1e-9) => {
    const bothNaN = Number.isNaN(got) && Number.isNaN(want);
    const tol = Math.max(Math.abs(want) * rel, 1e-12);
    assert.ok(bothNaN || Math.abs(got - want) <= tol, `${name}: dapat ${got}, seharusnya ${want}`);
    ok++;
};

// ---- 1. Termodinamika (fungsi murni) ----
near('Peng-Robinson Z metana 50 bar 30C', M.calcPengRobinsonZ(50, 30, 190.564, 45.992, 0.0114, true), 0.9055109163547561);
const st = M.calcIf97Steam(10, 200);
near('IF97 rho steam 10 bar 200C', st.rho, 4.8542829267758885);      // tabel uap: v = 0.2060 m3/kg
near('IF97 z steam 10 bar 200C', st.z, 0.9433653022034763);
near('Psat air 100C (bar)', M.calcSteamSatPressureBar(100), 1.0141799381792782); // IAPWS: 1.01418 bar
near('Tsat 10 bar (C)', M.calcSteamSatTempC(10), 179.87793251395226);           // tabel uap: 179.89 C
const tSatNearCrit = M.calcSteamSatTempC(220.63);
assert.ok(Number.isFinite(tSatNearCrit) && tSatNearCrit > 373.94 && tSatNearCrit < 373.946, 'Tsat dekat Pc'); ok++;

// ---- 2. Orkestrasi dengan io palsu (field berupa objek biasa) ----
const mkEngine = fields => FE.create({
    str: id => (id in fields ? fields[id] : ''),
    maToDpPct: mA => (fields.sm === 'ma-rev' ? (20 - mA) / 16 : (mA - 4) / 16),
    dpPctToMa: p => 4 + (fields.sm === 'ma-rev' ? 1 - p : p) * 16
});
const CASES = {
    dp: { urv: 100, fields: {"fm": "dp", "dpLrv": "0", "dpUrv": "100", "dpDir": "uni", "sm": "ma", "td": "", "ta": "", "pd": "", "pa": ""},
      pv: {"pv8": 50, "pv12": 70.71067811865476, "pv20": 100, "pv44": 15.811388300841903},
      valid: true, reason: "", lfc44: false, inv12: 12.000000000000002 },
    ol: { urv: 100, fields: {"fm": "ol", "dpLrv": "0", "dpUrv": "100", "dpDir": "uni", "sm": "ma", "td": "50", "ta": "80", "pd": "", "pa": "", "oilBeta": "0.00085", "gDpVcfMode": "api", "flowBasis": "mass"},
      pv: {"pv8": 49.3537082760435, "pv12": 69.79668359738598, "pv20": 98.707416552087, "pv44": 15.607012912779966},
      valid: true, reason: "", lfc44: false, inv12: 12.000000000000002 },
    gs: { urv: 100, fields: {"fm": "gs", "dpLrv": "0", "dpUrv": "100", "dpDir": "uni", "sm": "ma", "td": "20", "ta": "60", "pd": "5", "pa": "8", "gDpPressType": "gauge", "flowBasis": "mass", "pAtm": "1.01325"},
      pv: {"pv8": 57.42237135132036, "pv12": 81.20749634866152, "pv20": 114.84474270264072, "pv44": 18.15854821181732},
      valid: true, reason: "", lfc44: false, inv12: 12.000000000000002 },
    iso: { urv: 1000, fields: {"fm": "gs", "dpLrv": "0", "dpUrv": "250", "dpUnit": "mbar", "dpDir": "uni", "sm": "ma", "gDpStdMode": "on", "gDpFluid": "air", "gDpEosMode": "pr_eos", "gDpElement": "orifice_flange", "gDpOutType": "kgh", "gDpPipeD": "102.26", "gDpBoreD": "50", "ta": "40", "pa": "10", "gDpPressType": "gauge", "td": "", "pd": ""},
      pv: {"pv8": 1722.389895111325, "pv12": 2430.6727600328345, "pv20": 3425.347250455136, "pv44": 547.0618675136247},
      valid: true, reason: "", lfc44: false, inv12: 12 },
    ejx: { urv: 1000, fields: {"fm": "gs", "dpLrv": "0", "dpUrv": "250", "dpUnit": "mbar", "dpDir": "uni", "sm": "ma", "ejxFixedMode": "on", "flowCalcFixed": "7610.27", "ta": "30", "pa": "5", "ejxBaseTemp": "0", "ejxPBase": "1.01325", "ejxPressType": "gauge", "pAtm": "1.01325", "ejxAdvComp": "off"},
      pv: {"pv8": 139125.97268737908, "pv12": 196753.8374528403, "pv20": 278251.94537475816, "pv44": 43995.495537849514},
      valid: true, reason: "", lfc44: false, inv12: 12 },
    ejxBad: { urv: 1000, fields: {"fm": "gs", "dpLrv": "0", "dpUrv": "250", "dpUnit": "mbar", "dpDir": "uni", "sm": "ma", "ejxFixedMode": "on", "flowCalcFixed": "", "ta": "30", "pa": "5"},
      pv: {"pv8": NaN, "pv12": NaN, "pv20": NaN, "pv44": NaN},
      valid: false, reason: "Enter Flow Calc Fixed > 0", lfc44: false, inv12: NaN },
    lfc: { urv: 100, fields: {"fm": "dp", "dpLrv": "0", "dpUrv": "100", "dpDir": "uni", "sm": "ma", "lfcPct": "5", "gDpLfcMode": "zero"},
      pv: {"pv8": 50, "pv12": 70.71067811865476, "pv20": 100, "pv44": 15.811388300841903},
      valid: true, reason: "", lfc44: false, inv12: 12.000000000000002 },
    rev: { urv: 100, fields: {"fm": "dp", "dpLrv": "0", "dpUrv": "100", "dpDir": "uni", "sm": "ma-rev"},
      pv: {"pv8": 86.60254037844386, "pv12": 70.71067811865476, "pv20": 0, "pv44": 98.74208829065749},
      valid: true, reason: "", lfc44: false, inv12: 11.999999999999998 }
};
for (const [name, c] of Object.entries(CASES)) {
    const E = mkEngine(c.fields);
    const mAs = { pv8: 8, pv12: 12, pv20: 20, pv44: 4.4 };
    for (const [key, mA] of Object.entries(mAs)) {
        near(`${name} ${key}`, E.calcComputePV(mA, 0, c.urv, c.fields.fm).result, c.pv[key]);
    }
    const r12 = E.calcComputePV(12, 0, c.urv, c.fields.fm);
    assert.strictEqual(r12.valid, c.valid, `${name}: valid`); ok++;
    assert.strictEqual(r12.reason, c.reason, `${name}: reason`); ok++;
    assert.strictEqual(E.calcComputePV(4.4, 0, c.urv, c.fields.fm).lfcActive, c.lfc44, `${name}: lfcActive`); ok++;
    near(`${name} invers PV->mA`, E.calcInvertPVtoMA(r12.result, 0, c.urv, c.fields.fm), c.inv12, 1e-9);
}

// ---- 3. Sifat umum ----
{   // Bolak-balik PV -> mA -> PV harus kembali ke nilai awal untuk setiap mode
    for (const [name, c] of Object.entries(CASES)) {
        if (!c.valid) continue;
        const E = mkEngine(c.fields);
        for (const mA of [5, 9.5, 14, 18]) {
            const res = E.calcComputePV(mA, 0, c.urv, c.fields.fm);
            if (!Number.isFinite(res.result) || (res.lfcActive && res.lfcMode !== 'linear')) continue;
            near(`${name} round-trip ${mA} mA`, E.calcInvertPVtoMA(res.result, 0, c.urv, c.fields.fm), mA, 1e-6);
        }
    }
}

// ---- 4. LFC aktif (Zero Drop & Linear Ramp), Bi-directional, & EJX Bench ----
{   // LFC Zero Drop vs Linear Ramp di dalam zona cutoff (lfc = 10%, mA = 4.08 -> flowPctRaw = 7.071%)
    const EZero = mkEngine({ fm: 'dp', dpLrv: '0', dpUrv: '100', dpDir: 'uni', sm: 'ma', lfcPct: '10', gDpLfcMode: 'zero' });
    const rZero = EZero.calcComputePV(4.08, 0, 100, 'dp');
    assert.strictEqual(rZero.lfcActive, true, 'LFC zero aktif di 4.08 mA'); ok++;
    near('LFC zero output', rZero.result, 0);

    const ELin = mkEngine({ fm: 'dp', dpLrv: '0', dpUrv: '100', dpDir: 'uni', sm: 'ma', lfcPct: '10', gDpLfcMode: 'linear' });
    const rLin = ELin.calcComputePV(4.08, 0, 100, 'dp');
    assert.strictEqual(rLin.lfcActive, true, 'LFC linear aktif di 4.08 mA'); ok++;
    near('LFC linear output', rLin.result, 5);
    near('LFC linear kontinu di cutoff 4.16 mA', ELin.calcComputePV(4.16, 0, 100, 'dp').result, 10);
    near('LFC linear round-trip 4.08 mA', ELin.calcInvertPVtoMA(rLin.result, 0, 100, 'dp'), 4.08, 1e-6);
}
{   // Bi-directional asimetris (-50..+100)
    const EBi = mkEngine({ fm: 'dp', dpLrv: '-50', dpUrv: '100', dpDir: 'bi', sm: 'ma' });
    near('Bi-dir 4 mA = -50', EBi.calcComputePV(4, -50, 100, 'dp').result, -50);
    near('Bi-dir 0 DP = 0', EBi.calcComputePV(4 + 16 / 3, -50, 100, 'dp').result, 0);
    near('Bi-dir 12 mA = +50', EBi.calcComputePV(12, -50, 100, 'dp').result, 50);
    near('Bi-dir 20 mA = +100', EBi.calcComputePV(20, -50, 100, 'dp').result, 100);
    for (const mA of [5, 8, 12, 18]) {
        const pv = EBi.calcComputePV(mA, -50, 100, 'dp').result;
        near(`Bi-dir round-trip ${mA} mA`, EBi.calcInvertPVtoMA(pv, -50, 100, 'dp'), mA, 1e-6);
    }
}
{   // EJX Bench + AdvComp round-trip
    const EBench = mkEngine({
        fm: 'gs', dpLrv: '0', dpUrv: '250', dpUnit: 'mbar', dpDir: 'uni', sm: 'ma',
        ejxFixedMode: 'on', ejxBenchMode: 'on', ejxSpOffset: '5', flowCalcFixed: '7610.27',
        ta: '30', ejxBaseTemp: '0', ejxPBase: '1.01325', pAtm: '1.01325',
        ejxAdvComp: 'on', gDpFluid: 'natgas', gDpEosMode: 'pr_eos', gDpElement: 'orifice_flange',
        gDpPipeD: '102.26', gDpBoreD: '50'
    });
    for (const mA of [5, 9.5, 14, 18]) {
        const pv = EBench.calcComputePV(mA, 0, 1000, 'gs').result;
        near(`EJX bench+adv round-trip ${mA} mA`, EBench.calcInvertPVtoMA(pv, 0, 1000, 'gs'), mA, 1e-6);
    }
}

// ---- 5. Regresi perbaikan bug ISO / EOS / edge cases ----
{   // Manual za tidak boleh tertimpa oleh IF97/PR di ISO 5167
    const baseSteam = {
        fm: 'gs', dpLrv: '0', dpUrv: '250', dpUnit: 'mbar', dpDir: 'uni', sm: 'ma',
        gDpStdMode: 'on', gDpFluid: 'steam', gDpEosMode: 'if97', gDpElement: 'orifice_flange',
        gDpOutType: 'kgh', gDpPipeD: '102.26', gDpBoreD: '50', ta: '200', pa: '10', gDpPressType: 'abs'
    };
    const rAuto = mkEngine({ ...baseSteam, za: '' }).calcComputePV(12, 0, 1000, 'gs');
    near('Steam IF97 zF auto', rAuto.iso.zF, st.z, 1e-9);
    near('Steam IF97 rhoF auto', rAuto.iso.rhoF, st.rho, 1e-9);

    const rManZ = mkEngine({ ...baseSteam, za: '0.98' }).calcComputePV(12, 0, 1000, 'gs');
    near('Steam IF97 zF manual dihormati', rManZ.iso.zF, 0.98, 1e-12);
}
{   // Gas non-steam + eosMode='if97' tidak boleh memakai IF97 uap air di jalur rasio/EJX
    const gsAirIf97 = mkEngine({
        fm: 'gs', dpLrv: '0', dpUrv: '100', dpDir: 'uni', sm: 'ma',
        td: '20', ta: '60', pd: '5', pa: '8', gDpPressType: 'gauge', flowBasis: 'mass',
        pAtm: '1.01325', gDpFluid: 'air', gDpEosMode: 'if97'
    }).calcComputePV(12, 0, 100, 'gs').result;
    const gsAirPr = mkEngine({
        fm: 'gs', dpLrv: '0', dpUrv: '100', dpDir: 'uni', sm: 'ma',
        td: '20', ta: '60', pd: '5', pa: '8', gDpPressType: 'gauge', flowBasis: 'mass',
        pAtm: '1.01325', gDpFluid: 'air', gDpEosMode: 'pr_eos'
    }).calcComputePV(12, 0, 100, 'gs').result;
    near('Gas Air eos=if97 fallback ke PR', gsAirIf97, gsAirPr, 1e-12);
}
{   // ISO ratio mode dengan alphaPipe !== alphaPlate: totalCf harus konsisten dengan result
    const EIsoRatio = mkEngine({
        fm: 'gs', dpLrv: '0', dpUrv: '250', dpUnit: 'mbar', dpDir: 'uni', sm: 'ma',
        gDpStdMode: 'on', gDpFluid: 'air', gDpEosMode: 'pr_eos', gDpElement: 'orifice_flange',
        gDpOutType: 'ratio', gDpPipeD: '102.26', gDpBoreD: '50',
        gDpPipeMat: 'cs', gDpPlateMat: 'ss316',
        td: '20', pd: '10', ta: '150', pa: '10', gDpPressType: 'gauge'
    });
    const r12 = EIsoRatio.calcComputePV(12, 0, 1000, 'gs');
    near('ISO ratio totalCf menyertakan E', r12.result, 1000 * Math.SQRT1_2 * r12.cf, 1e-9);
    near('ISO ratio round-trip 12 mA', EIsoRatio.calcInvertPVtoMA(r12.result, 0, 1000, 'gs'), 12, 1e-6);

    // Span nol (lrv === urv) pada invers root-find harus menghasilkan NaN (kecuali tepat = lrv)
    assert.ok(Number.isNaN(EIsoRatio.calcInvertPVtoMA(50, 100, 100, 'gs')), 'Span nol -> NaN'); ok++;
}
{   // Error shape & parser utilitas
    const EBadUnit = mkEngine({
        fm: 'gs', dpLrv: '0', dpUrv: '250', dpUnit: 'unit_ngawur', dpDir: 'uni', sm: 'ma',
        gDpStdMode: 'on', gDpFluid: 'air'
    });
    const rBad = EBadUnit.calcComputePV(12, 0, 100, 'gs');
    assert.strictEqual(rBad.valid, false, 'Invalid DP unit -> valid=false'); ok++;
    assert.ok(Number.isNaN(rBad.result), 'Invalid DP unit -> result=NaN (bukan undefined)'); ok++;

    assert.ok(Number.isNaN(FE.calcToNum('Infinity')), 'Infinity ditolak'); ok++;
    assert.ok(Number.isNaN(FE.calcToNum('-Infinity')), '-Infinity ditolak'); ok++;
    near('Koma desimal', FE.calcToNum('12,5'), 12.5);
}

assert.throws(() => FE.create({}), /io\.str/); ok++;       // io wajib lengkap
assert.strictEqual(FE.API_VERSION, 1); ok++;                 // sinkron dengan EXPECTED_FLOW_API di script.js

console.log(`OK: ${ok} pemeriksaan lulus`);