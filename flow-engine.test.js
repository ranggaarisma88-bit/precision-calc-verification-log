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

// ---- 6. Coriolis (CPO / minyak nabati): helper murni ----
{   // Densitas linear: rho_ref 890 @ 50 C, slope 0.65 -> 60 C = 883.5
    const rhoAct = M.calcLinearDensityKgM3({ rhoRefKgM3: 890, tempC: 60, tRefC: 50, slopeKgM3PerC: 0.65 });
    near('CPO rhoAct 60C', rhoAct, 883.5, 1e-12);
    near('CPO rhoAct default tRef & slope', M.calcLinearDensityKgM3({ rhoRefKgM3: 890, tempC: 60 }), 883.5, 1e-12);
    near('CPO rho di T_ref = rho_ref', M.calcLinearDensityKgM3({ rhoRefKgM3: 890, tempC: 50 }), 890, 1e-12);
    near('CPO rho T < T_ref naik', M.calcLinearDensityKgM3({ rhoRefKgM3: 890, tempC: 40 }), 896.5, 1e-12);

    // Hasil <= 0 atau input non-finite -> NaN
    assert.ok(Number.isNaN(M.calcLinearDensityKgM3({ rhoRefKgM3: 890, tempC: 2000 })), 'rho hasil < 0 -> NaN'); ok++;
    assert.ok(Number.isNaN(M.calcLinearDensityKgM3({ rhoRefKgM3: 65, tempC: 150 })), 'rho hasil = 0 -> NaN'); ok++;
    assert.ok(Number.isNaN(M.calcLinearDensityKgM3({ rhoRefKgM3: NaN, tempC: 60 })), 'rhoRef NaN -> NaN'); ok++;
    assert.ok(Number.isNaN(M.calcLinearDensityKgM3({ rhoRefKgM3: 890, tempC: Infinity })), 'tempC Infinity -> NaN'); ok++;
    assert.ok(Number.isNaN(M.calcLinearDensityKgM3({ rhoRefKgM3: 890, tempC: 60, slopeKgM3PerC: NaN })), 'slope NaN -> NaN'); ok++;
    assert.ok(Number.isNaN(M.calcLinearDensityKgM3({ rhoRefKgM3: 890, tempC: 60, tRefC: -Infinity })), 'tRef -Infinity -> NaN'); ok++;
    assert.ok(Number.isNaN(M.calcLinearDensityKgM3({ rhoRefKgM3: 890 })), 'tempC hilang -> NaN'); ok++;
    assert.ok(Number.isNaN(M.calcLinearDensityKgM3()), 'tanpa argumen -> NaN'); ok++;
}
{   // Kasus CPO: 25000 kg/h, rho_ref 890 @ 50 C, T = 60 C
    const rhoAct = M.calcLinearDensityKgM3({ rhoRefKgM3: 890, tempC: 60, tRefC: 50, slopeKgM3PerC: 0.65 });
    const r = M.calcCoriolisConvert({ value: 25000, mode: 'mass_to_vol', rhoActKgM3: rhoAct, rhoRefKgM3: 890 });
    assert.strictEqual(r.ok, true, 'CPO ok'); ok++;
    assert.strictEqual(r.clampedByCutoff, false, 'CPO tanpa cutoff'); ok++;
    near('CPO massKgH', r.massKgH, 25000, 1e-12);
    near('CPO volActM3H ~28.2965', r.volActM3H, 28.2965, 1e-5);
    near('CPO volStdM3H ~28.0899', r.volStdM3H, 28.0899, 1e-5);
    near('CPO volAct = 25000 / 883.5', r.volActM3H, 25000 / 883.5, 1e-12);
    near('CPO volStd = 25000 / 890', r.volStdM3H, 25000 / 890, 1e-12);
    assert.ok(r.volActM3H > r.volStdM3H, 'CPO panas: vol aktual > vol ref (rho aktual < rho ref)'); ok++;
}
{   // vol_to_mass (m3/h aktual -> kg/h): kebalikan dari CPO di atas
    const r = M.calcCoriolisConvert({ value: 28.2965, mode: 'vol_to_mass', rhoActKgM3: 883.5, rhoRefKgM3: 890 });
    assert.strictEqual(r.ok, true, 'vol_to_mass ok'); ok++;
    near('vol_to_mass massKgH', r.massKgH, 28.2965 * 883.5, 1e-12);
    near('vol_to_mass massKgH ~25000', r.massKgH, 25000, 1e-5);
    near('vol_to_mass volActM3H = input', r.volActM3H, 28.2965, 1e-12);
    near('vol_to_mass volStdM3H ~28.0899', r.volStdM3H, 28.0899, 1e-5);

    // Round-trip mass -> vol -> mass
    const a = M.calcCoriolisConvert({ value: 12345.678, mode: 'mass_to_vol', rhoActKgM3: 883.5, rhoRefKgM3: 890 });
    const b = M.calcCoriolisConvert({ value: a.volActM3H, mode: 'vol_to_mass', rhoActKgM3: 883.5, rhoRefKgM3: 890 });
    near('round-trip massa -> vol -> massa', b.massKgH, 12345.678, 1e-12);
}
{   // rho_ref tidak valid -> volStd NaN, sisanya tetap dihitung
    for (const bad of [undefined, NaN, 0, -890, Infinity, null]) {
        const r = M.calcCoriolisConvert({ value: 25000, mode: 'mass_to_vol', rhoActKgM3: 883.5, rhoRefKgM3: bad });
        assert.strictEqual(r.ok, true, `rhoRef ${bad}: ok`); ok++;
        assert.ok(Number.isNaN(r.volStdM3H), `rhoRef ${bad}: volStd NaN`); ok++;
        near(`rhoRef ${bad}: volAct tetap`, r.volActM3H, 25000 / 883.5, 1e-12);
    }
}
{   // Low-flow cutoff (satuan sama dengan value)
    const base = { mode: 'mass_to_vol', rhoActKgM3: 883.5, rhoRefKgM3: 890, cutoff: 500 };
    const lo = M.calcCoriolisConvert({ ...base, value: 499.9 });
    assert.strictEqual(lo.clampedByCutoff, true, 'di bawah cutoff -> clamp'); ok++;
    assert.strictEqual(lo.massKgH, 0, 'mass = 0'); ok++;
    assert.strictEqual(lo.volActM3H, 0, 'volAct = 0'); ok++;
    assert.strictEqual(lo.volStdM3H, 0, 'volStd = 0'); ok++;

    const eq = M.calcCoriolisConvert({ ...base, value: 500 });
    assert.strictEqual(eq.clampedByCutoff, false, 'tepat di cutoff -> lolos (< bukan <=)'); ok++;
    near('tepat di cutoff massKgH', eq.massKgH, 500);

    const hi = M.calcCoriolisConvert({ ...base, value: 2500 });
    assert.strictEqual(hi.clampedByCutoff, false, 'di atas cutoff'); ok++;
    near('di atas cutoff volAct', hi.volActM3H, 2500 / 883.5, 1e-12);

    // cutoff negatif / NaN / 0 dianggap tidak ada cutoff
    for (const c of [0, -100, NaN, undefined]) {
        const r = M.calcCoriolisConvert({ ...base, cutoff: c, value: 0.001 });
        assert.strictEqual(r.clampedByCutoff, false, `cutoff ${c}: tidak clamp`); ok++;
        near(`cutoff ${c}: massKgH`, r.massKgH, 0.001, 1e-12);
    }
    // value = 0 dengan cutoff aktif: nol tetap nol
    assert.strictEqual(M.calcCoriolisConvert({ ...base, value: 0 }).massKgH, 0, 'value 0 -> 0'); ok++;

    // vol_to_mass: cutoff dalam m3/h
    const v = M.calcCoriolisConvert({ mode: 'vol_to_mass', value: 0.4, rhoActKgM3: 883.5, rhoRefKgM3: 890, cutoff: 0.5 });
    assert.strictEqual(v.clampedByCutoff, true, 'vol_to_mass cutoff'); ok++;
    assert.strictEqual(v.massKgH, 0, 'vol_to_mass cutoff -> massa 0'); ok++;
    assert.strictEqual(v.volActM3H, 0, 'vol_to_mass cutoff -> vol 0'); ok++;
}
{   // Bi-directional: -25000 kg/h (aliran balik); tanda dipertahankan, cutoff memakai |value|
    const rev = M.calcCoriolisConvert({ value: -25000, mode: 'mass_to_vol', rhoActKgM3: 883.5, rhoRefKgM3: 890, cutoff: 500 });
    assert.strictEqual(rev.ok, true, 'bi-dir ok'); ok++;
    assert.strictEqual(rev.clampedByCutoff, false, 'bi-dir -25000 melewati cutoff'); ok++;
    near('bi-dir massKgH', rev.massKgH, -25000);
    near('bi-dir volActM3H ~-28.2965', rev.volActM3H, -28.2965, 1e-5);
    near('bi-dir volStdM3H ~-28.0899', rev.volStdM3H, -28.0899, 1e-5);

    const fwd = M.calcCoriolisConvert({ value: 25000, mode: 'mass_to_vol', rhoActKgM3: 883.5, rhoRefKgM3: 890, cutoff: 500 });
    near('bi-dir simetris (volAct)', rev.volActM3H, -fwd.volActM3H, 1e-12);

    const revSmall = M.calcCoriolisConvert({ value: -100, mode: 'mass_to_vol', rhoActKgM3: 883.5, rhoRefKgM3: 890, cutoff: 500 });
    assert.strictEqual(revSmall.clampedByCutoff, true, 'bi-dir -100 di dalam cutoff'); ok++;
    near('bi-dir clamp massKgH = 0', revSmall.massKgH, 0);
    near('bi-dir clamp volActM3H = 0', revSmall.volActM3H, 0);

    const revVol = M.calcCoriolisConvert({ value: -28.2965, mode: 'vol_to_mass', rhoActKgM3: 883.5, rhoRefKgM3: 890 });
    near('bi-dir vol_to_mass ~-25000', revVol.massKgH, -25000, 1e-5);
}
{   // Guard: rhoActKgM3 <= 0 / non-finite, value non-finite, mode salah
    for (const bad of [0, -883.5, NaN, undefined, null, Infinity, '883.5']) {
        const r = M.calcCoriolisConvert({ value: 25000, mode: 'mass_to_vol', rhoActKgM3: bad, rhoRefKgM3: 890 });
        assert.strictEqual(r.ok, false, `rhoAct ${String(bad)}: ok=false`); ok++;
        assert.ok(typeof r.reason === 'string' && r.reason.length > 0, `rhoAct ${String(bad)}: ada reason`); ok++;
        assert.ok(!('massKgH' in r) && !('volActM3H' in r), `rhoAct ${String(bad)}: tanpa angka hasil`); ok++;
    }
    for (const bad of [NaN, Infinity, -Infinity, undefined, null, '25000']) {
        const r = M.calcCoriolisConvert({ value: bad, mode: 'mass_to_vol', rhoActKgM3: 883.5, rhoRefKgM3: 890 });
        assert.strictEqual(r.ok, false, `value ${String(bad)}: ok=false`); ok++;
    }
    assert.strictEqual(M.calcCoriolisConvert({ value: 1, mode: 'ngawur', rhoActKgM3: 883.5 }).ok, false, 'mode ngawur'); ok++;
    assert.strictEqual(M.calcCoriolisConvert().ok, false, 'tanpa argumen -> ok=false (tidak melempar)'); ok++;

    // Hasil densitas <= 0 dari calcLinearDensityKgM3 (NaN) harus ditolak oleh convert
    const rhoBad = M.calcLinearDensityKgM3({ rhoRefKgM3: 890, tempC: 2000 });
    assert.ok(Number.isNaN(rhoBad), 'densitas hasil <= 0 -> NaN'); ok++;
    const rBad = M.calcCoriolisConvert({ value: 25000, mode: 'mass_to_vol', rhoActKgM3: rhoBad, rhoRefKgM3: 890 });
    assert.strictEqual(rBad.ok, false, 'densitas NaN ditolak convert'); ok++;
}

// ---- 7. Coriolis: PV <-> mA linear murni (fm = "co"), termasuk bi-directional ----
{
    assert.strictEqual(FE.isLinearMode('ln'), true, 'ln linear'); ok++;
    assert.strictEqual(FE.isLinearMode('co'), true, 'co linear'); ok++;
    assert.strictEqual(FE.isFlowMode('co'), false, 'co bukan mode flow DP'); ok++;
    assert.strictEqual(FE.isLinearMode('dp'), false, 'dp bukan linear'); ok++;

    const RANGES = [
        { name: 'uni 0..50000 kg/h', lrv: 0, urv: 50000 },
        { name: 'uni 1000..30000 kg/h', lrv: 1000, urv: 30000 },
        { name: 'bi -25000..+25000 kg/h', lrv: -25000, urv: 25000 },
        { name: 'bi asimetris -10000..+40000 kg/h', lrv: -10000, urv: 40000 }
    ];
    for (const rg of RANGES) {
        // Field flow DP/kompensasi sengaja diisi: jalur Coriolis harus mengabaikannya
        const E = mkEngine({
            fm: 'co', sm: 'ma', dpDir: 'bi', lfcPct: '10', gDpStdMode: 'on', ffm: 'on', ffc: '50',
            coRhoAct: '883.5', coRhoRef: '890', coCutoff: '500',
            coLfcMode: 'display'   // bagian ini menguji jalur linear murni; default LFC kini 'clamp'
        });
        const span = rg.urv - rg.lrv;
        near(`${rg.name}: 4 mA = LRV`, E.calcComputePV(4, rg.lrv, rg.urv, 'co').result, rg.lrv, 1e-12);
        near(`${rg.name}: 20 mA = URV`, E.calcComputePV(20, rg.lrv, rg.urv, 'co').result, rg.urv, 1e-12);
        near(`${rg.name}: 12 mA = tengah`, E.calcComputePV(12, rg.lrv, rg.urv, 'co').result, rg.lrv + span / 2, 1e-12);
        const r12 = E.calcComputePV(12, rg.lrv, rg.urv, 'co');
        assert.strictEqual(r12.valid, true, `${rg.name}: valid`); ok++;
        assert.strictEqual(r12.lfcActive, false, `${rg.name}: LFC DP tidak ikut campur`); ok++;
        assert.strictEqual(r12.cf, 1, `${rg.name}: tanpa faktor koreksi (meter factor / M&I tidak dipotong)`); ok++;

        // identik dengan mode 'ln' (jalur linear yang sama)
        const EL = mkEngine({ fm: 'ln', sm: 'ma' });
        for (const mA of [4, 4.4, 8, 12.345, 16, 20]) {
            near(`${rg.name}: co == ln @ ${mA} mA`, E.calcComputePV(mA, rg.lrv, rg.urv, 'co').result,
                EL.calcComputePV(mA, rg.lrv, rg.urv, 'ln').result, 1e-12);
        }
        // round-trip mA -> PV -> mA (termasuk sedikit di luar 4..20 mA)
        for (const mA of [3.8, 4, 5, 9.5, 12, 14.25, 18, 20, 20.5]) {
            const pv = E.calcComputePV(mA, rg.lrv, rg.urv, 'co').result;
            near(`${rg.name}: round-trip mA ${mA}`, E.calcInvertPVtoMA(pv, rg.lrv, rg.urv, 'co'), mA, 1e-9);
        }
        // round-trip PV -> mA -> PV
        for (const frac of [0, 0.1, 0.5, 0.9, 1]) {
            const pv = rg.lrv + frac * span;
            const mA = E.calcInvertPVtoMA(pv, rg.lrv, rg.urv, 'co');
            near(`${rg.name}: round-trip PV ${pv}`, E.calcComputePV(mA, rg.lrv, rg.urv, 'co').result, pv, 1e-9);
        }
    }
    // Bi-directional: PV = 0 jatuh di tengah rentang simetris (12 mA); aliran balik di bawah 12 mA
    const EBi = mkEngine({ fm: 'co', sm: 'ma' });
    near('Coriolis bi-dir 0 kg/h = 12 mA', EBi.calcInvertPVtoMA(0, -25000, 25000, 'co'), 12, 1e-9);
    near('Coriolis bi-dir -25000 kg/h = 4 mA', EBi.calcInvertPVtoMA(-25000, -25000, 25000, 'co'), 4, 1e-9);
    assert.ok(EBi.calcComputePV(6, -25000, 25000, 'co').result < 0, 'Coriolis bi-dir < 12 mA -> aliran balik'); ok++;

    // Mode mA terbalik (20..4) tetap linear & round-trip
    const ERev = mkEngine({ fm: 'co', sm: 'ma-rev' });
    near('Coriolis ma-rev 20 mA = LRV', ERev.calcComputePV(20, 0, 50000, 'co').result, 0, 1e-12);
    near('Coriolis ma-rev 4 mA = URV', ERev.calcComputePV(4, 0, 50000, 'co').result, 50000, 1e-12);
    near('Coriolis ma-rev round-trip 7 mA', ERev.calcInvertPVtoMA(ERev.calcComputePV(7, 0, 50000, 'co').result, 0, 50000, 'co'), 7, 1e-9);

    // Span nol / terbalik -> NaN
    assert.ok(Number.isNaN(EBi.calcInvertPVtoMA(10, 100, 100, 'co')), 'Coriolis span nol -> NaN'); ok++;

    // PV (dari mA) -> konversi: alur lengkap CPO
    const ECpo = mkEngine({ fm: 'co', sm: 'ma' });
    const pvKgh = ECpo.calcComputePV(4 + 16 * 0.5, 0, 50000, 'co').result;      // 50% span = 25000 kg/h
    near('Coriolis PV 12 mA = 25000 kg/h', pvKgh, 25000, 1e-12);
    const conv = M.calcCoriolisConvert({
        value: pvKgh, mode: 'mass_to_vol', rhoRefKgM3: 890,
        rhoActKgM3: M.calcLinearDensityKgM3({ rhoRefKgM3: 890, tempC: 60 })
    });
    near('Alur CPO: volAct', conv.volActM3H, 28.2965, 1e-5);
    near('Alur CPO: volStd', conv.volStdM3H, 28.0899, 1e-5);
}

// ---- 8. Coriolis: MASS (t/h) di tepi & estimasi Totalizer (asumsi flow konstan) ----
{
    const conv = (kgh, rAct, rRef) => M.calcCoriolisConvert({ value: kgh, mode: 'mass_to_vol', rhoActKgM3: rAct, rhoRefKgM3: rRef });
    const tot = (c, durationMin) => M.calcTotalizerFromRate({ massKgH: c.massKgH, volActM3H: c.volActM3H, volStdM3H: c.volStdM3H, durationMin });

    // CPO 90 menit: 25000 kg/h, rhoAct 883.5, rhoRef 890
    const c = { massKgH: 25000, volActM3H: 25000 / 883.5, volStdM3H: 25000 / 890 };
    const r = M.calcTotalizerFromRate({ ...c, durationMin: 90 });
    assert.strictEqual(r.ok, true, 'totalizer CPO ok'); ok++;
    near('totalizer hours', r.hours, 1.5, 1e-12);
    near('totalizer totalMassKg = 37500', r.totalMassKg, 37500, 1e-12);
    near('totalizer totalMassTon = 37.5', r.totalMassTon, 37.5, 1e-12);
    near('totalizer totalVolActM3 ~42.4448', r.totalVolActM3, 42.4448, 1e-5);
    near('totalizer totalVolRefM3 ~42.1348', r.totalVolRefM3, 42.1348, 1e-5);
    near('totalizer totalVolAct = 25000/883.5 x 1.5', r.totalVolActM3, 25000 / 883.5 * 1.5, 1e-12);

    // Dari hasil calcCoriolisConvert (tidak ada rumus konversi kedua)
    const rc = tot(conv(25000, 883.5, 890), 90);
    near('totalizer dari convert: massa', rc.totalMassKg, 37500, 1e-12);
    near('totalizer dari convert: vol act', rc.totalVolActM3, 42.4448, 1e-5);

    // Kasus t/h dikonversi di tepi: PV = 37.5 t/h -> 37500 kg/h, rhoAct 884.3, rhoRef 891
    const th = conv(37.5 * 1000, 884.3, 891);
    near('t/h: massKgH = 37500', th.massKgH, 37500, 1e-12);
    near('t/h: volActM3H ~42.4064', th.volActM3H, 42.4064, 1e-5);
    near('t/h: volStdM3H ~42.0875', th.volStdM3H, 42.0875, 1e-5);
    // cutoff di t/h diskalakan x1000 di tepi: 30 t/h -> 30000 kg/h
    const thCut = M.calcCoriolisConvert({ value: 37.5 * 1000, mode: 'mass_to_vol', rhoActKgM3: 884.3, rhoRefKgM3: 891, cutoff: 40 * 1000 });
    assert.strictEqual(thCut.clampedByCutoff, true, 't/h: 37.5 t/h < cutoff 40 t/h'); ok++;
    assert.strictEqual(thCut.massKgH, 0, 't/h cutoff -> massa 0'); ok++;
    const thTot = tot(thCut, 60);
    near('t/h cutoff: total massa = 0', thTot.totalMassKg, 0);
    near('t/h cutoff: total vol act = 0', thTot.totalVolActM3, 0);

    // durasi 0 -> semua total 0
    const z = tot(conv(25000, 883.5, 890), 0);
    assert.strictEqual(z.ok, true, 'durasi 0 ok'); ok++;
    for (const k of ['hours', 'totalMassKg', 'totalMassTon', 'totalVolActM3', 'totalVolRefM3']) near(`durasi 0: ${k} = 0`, z[k], 0);

    // aliran balik (bi-directional): tanda negatif dipertahankan
    const rev = tot(conv(-25000, 883.5, 890), 90);
    near('bi-dir total massa = -37500', rev.totalMassKg, -37500, 1e-12);
    near('bi-dir total ton = -37.5', rev.totalMassTon, -37.5, 1e-12);
    near('bi-dir total vol act ~ -42.4448', rev.totalVolActM3, -42.4448, 1e-5);
    near('bi-dir total vol ref ~ -42.1348', rev.totalVolRefM3, -42.1348, 1e-5);
    near('bi-dir simetris', rev.totalVolActM3, -r.totalVolActM3, 1e-12);

    // volStdM3H = NaN -> hanya totalVolRefM3 NaN
    const noRef = tot(conv(25000, 883.5, undefined), 90);
    assert.strictEqual(noRef.ok, true, 'rhoRef hilang: ok'); ok++;
    assert.ok(Number.isNaN(noRef.totalVolRefM3), 'rhoRef hilang: totalVolRefM3 NaN'); ok++;
    near('rhoRef hilang: total massa tetap', noRef.totalMassKg, 37500, 1e-12);
    near('rhoRef hilang: total ton tetap', noRef.totalMassTon, 37.5, 1e-12);
    near('rhoRef hilang: total vol act tetap', noRef.totalVolActM3, 42.4448, 1e-5);

    // massKgH / volActM3H non-finite -> total terkait NaN (totalMassTon ikut NaN)
    const noMass = M.calcTotalizerFromRate({ volActM3H: 10, durationMin: 60 });
    assert.strictEqual(noMass.ok, true, 'massa hilang: ok'); ok++;
    assert.ok(Number.isNaN(noMass.totalMassKg) && Number.isNaN(noMass.totalMassTon), 'massa hilang: kg & ton NaN'); ok++;
    near('massa hilang: vol act tetap', noMass.totalVolActM3, 10);

    // guard durasi
    for (const bad of [-1, -0.001, NaN, Infinity, -Infinity, undefined, null, '90']) {
        const g = tot(conv(25000, 883.5, 890), bad);
        assert.strictEqual(g.ok, false, `durationMin ${String(bad)}: ok=false`); ok++;
        assert.ok(typeof g.reason === 'string' && g.reason.length > 0, `durationMin ${String(bad)}: ada reason`); ok++;
        assert.ok(!('totalMassKg' in g), `durationMin ${String(bad)}: tanpa angka total`); ok++;
    }
    assert.strictEqual(M.calcTotalizerFromRate().ok, false, 'tanpa argumen -> ok=false (tidak melempar)'); ok++;

    // linear: total proporsional durasi
    const a = tot(conv(12000, 883.5, 890), 10), b = tot(conv(12000, 883.5, 890), 30);
    near('total proporsional durasi', b.totalMassKg, a.totalMassKg * 3, 1e-12);
}

// ---- 9. Coriolis: mode LFC (coLfcMode = display | clamp) ----
{
    const co = extra => mkEngine({ fm: 'co', sm: 'ma', ...extra });
    const fwd = (E, mA, lrv, urv) => E.calcComputePV(mA, lrv, urv, 'co');
    const inv = (E, pv, lrv, urv) => E.calcInvertPVtoMA(pv, lrv, urv, 'co');

    // -- DEFAULT = clamp: coLfcMode kosong / tidak dikirim / nilai tak dikenal (bukan 'display') memakai clamp
    for (const [label, extra] of [['default (coLfcMode kosong)', { coCutoff: '500' }], ['coLfcMode string kosong', { coLfcMode: '', coCutoff: '500' }], ['coLfcMode tak dikenal', { coLfcMode: 'xyz', coCutoff: '500' }]]) {
        const E = co(extra);
        const r = fwd(E, 4.1, 0, 50000);                     // PV mentah = 312.5 (< cutoff 500)
        assert.strictEqual(r.result, 0, `LFC ${label}: PV dipotong ke 0`); ok++;
        assert.strictEqual(r.lfcActive, true, `LFC ${label}: lfcActive=true`); ok++;
        near(`LFC ${label}: pvRaw tetap 312.5`, r.pvRaw, 312.5, 1e-12);
        assert.strictEqual(r.coLfc.mode, 'clamp', `LFC ${label}: mode = clamp`); ok++;
        near(`LFC ${label}: invers 312.5 -> 4 mA (zero-point)`, inv(E, 312.5, 0, 50000), 4, 1e-9);
        near(`LFC ${label}: invers 1000 -> 4.32 mA (di luar zona, linear)`, inv(E, 1000, 0, 50000), 4.32, 1e-9);
        near(`LFC ${label}: 12 mA = 25000 (di luar zona)`, fwd(E, 12, 0, 50000).result, 25000, 1e-12);
        // PV 0 -> convert & totalizer ikut 0 (PV, mA, dan totalizer dipotong bersamaan)
        const cv = M.calcCoriolisConvert({ value: r.result, mode: 'mass_to_vol', rhoActKgM3: 883.5, rhoRefKgM3: 890, cutoff: 500 });
        const tt = M.calcTotalizerFromRate({ massKgH: cv.massKgH, volActM3H: cv.volActM3H, volStdM3H: cv.volStdM3H, durationMin: 90 });
        assert.strictEqual(tt.totalMassKg, 0, `LFC ${label}: total massa 0`); ok++;
        assert.strictEqual(tt.totalVolActM3, 0, `LFC ${label}: total vol act 0`); ok++;
        assert.strictEqual(tt.totalVolRefM3, 0, `LFC ${label}: total vol ref 0`); ok++;
    }
    // default + cutoff kosong / 0 / negatif / bukan angka: tetap linear murni
    for (const c of [undefined, '', '0', '-100', 'abc']) {
        const E = co(c === undefined ? {} : { coCutoff: c });
        const r = fwd(E, 4.1, 0, 50000);
        near(`default cutoff ${JSON.stringify(c)}: PV linear 312.5`, r.result, 312.5, 1e-12);
        assert.strictEqual(r.lfcActive, false, `default cutoff ${JSON.stringify(c)}: lfcActive=false`); ok++;
        assert.strictEqual(r.coLfc.mode, 'display', `default cutoff ${JSON.stringify(c)}: tanpa cutoff = display`); ok++;
        near(`default cutoff ${JSON.stringify(c)}: invers linear`, inv(E, 312.5, 0, 50000), 4.1, 1e-9);
    }
    // default: bi-directional & ma-rev ikut clamp tanpa coLfcMode
    near('default bi-dir: invers 100 -> 12 mA', inv(co({ coCutoff: '500' }), 100, -25000, 25000), 12, 1e-9);
    assert.strictEqual(fwd(co({ coCutoff: '500' }), 12.1, -25000, 25000).result, 0, 'default bi-dir: 12.1 mA -> 0'); ok++;
    near('default ma-rev: invers 100 -> 20 mA', inv(co({ sm: 'ma-rev', coCutoff: '500' }), 100, 0, 50000), 20, 1e-9);
    // default: titik nol di luar rentang -> linear (clamp tidak bisa dipetakan)
    near('default nol di luar rentang: PV tetap 1000', fwd(co({ coCutoff: '2000' }), 4, 1000, 30000).result, 1000, 1e-12);

    // -- display eksplisit: PV <-> mA linear murni; cutoff hanya memotong nilai turunan
    for (const [label, extra] of [['display eksplisit', { coLfcMode: 'display', coCutoff: '500' }]]) {
        const E = co(extra);
        const r = fwd(E, 4.1, 0, 50000);                     // PV mentah = 312.5 (< cutoff 500)
        near(`LFC ${label}: PV tetap linear 312.5`, r.result, 312.5, 1e-12);
        assert.strictEqual(r.lfcActive, false, `LFC ${label}: lfcActive=false`); ok++;
        near(`LFC ${label}: invers 312.5 -> 4.1 mA`, inv(E, 312.5, 0, 50000), 4.1, 1e-9);
        near(`LFC ${label}: invers 100 -> linear`, inv(E, 100, 0, 50000), 4 + 100 / 50000 * 16, 1e-9);
        // nilai turunan di bawah cutoff menjadi 0 (calcCoriolisConvert & calcTotalizerFromRate)
        const cv = M.calcCoriolisConvert({ value: r.result, mode: 'mass_to_vol', rhoActKgM3: 883.5, rhoRefKgM3: 890, cutoff: 500 });
        assert.strictEqual(cv.clampedByCutoff, true, `LFC ${label}: convert clamp`); ok++;
        assert.strictEqual(cv.massKgH, 0, `LFC ${label}: massa turunan 0`); ok++;
        const tt = M.calcTotalizerFromRate({ massKgH: cv.massKgH, volActM3H: cv.volActM3H, volStdM3H: cv.volStdM3H, durationMin: 90 });
        assert.strictEqual(tt.totalMassKg, 0, `LFC ${label}: total massa 0`); ok++;
        assert.strictEqual(tt.totalVolActM3, 0, `LFC ${label}: total vol act 0`); ok++;
        assert.strictEqual(tt.totalVolRefM3, 0, `LFC ${label}: total vol ref 0`); ok++;
    }
    // cutoff kosong / 0 / negatif: clamp tidak aktif (sama dengan display)
    for (const c of ['', '0', '-100', 'abc']) {
        const E = co({ coLfcMode: 'clamp', coCutoff: c });
        const r = fwd(E, 4.1, 0, 50000);
        near(`clamp cutoff '${c}': PV linear`, r.result, 312.5, 1e-12);
        assert.strictEqual(r.lfcActive, false, `clamp cutoff '${c}': lfcActive=false`); ok++;
        near(`clamp cutoff '${c}': invers linear`, inv(E, 312.5, 0, 50000), 4.1, 1e-9);
    }

    // -- clamp, uni-directional 0..50000 kg/h, cutoff 500
    {
        const E = co({ coLfcMode: 'clamp', coCutoff: '500' });
        for (const mA of [4, 4.05, 4.1, 4.15]) {
            const r = fwd(E, mA, 0, 50000);
            assert.strictEqual(r.result, 0, `clamp uni ${mA} mA: PV = 0`); ok++;
            assert.strictEqual(r.lfcActive, true, `clamp uni ${mA} mA: lfcActive`); ok++;
        }
        near('clamp uni: pvRaw 4.1 mA tetap tersedia', fwd(E, 4.1, 0, 50000).pvRaw, 312.5, 1e-12);
        near('clamp uni: 4.2 mA (625) di luar zona', fwd(E, 4.2, 0, 50000).result, 625, 1e-9);
        assert.strictEqual(fwd(E, 4.2, 0, 50000).lfcActive, false, 'clamp uni: 4.2 mA lfc tidak aktif'); ok++;
        near('clamp uni: 12 mA = 25000', fwd(E, 12, 0, 50000).result, 25000, 1e-12);
        near('clamp uni: 20 mA = 50000', fwd(E, 20, 0, 50000).result, 50000, 1e-12);
        // invers: zona cutoff -> titik nol (4 mA)
        for (const pv of [0, 1, 100, 499.9]) near(`clamp uni invers PV ${pv} -> 4 mA`, inv(E, pv, 0, 50000), 4, 1e-9);
        near('clamp uni invers PV 500 (tepat cutoff, lolos) -> linear', inv(E, 500, 0, 50000), 4.16, 1e-9);
        near('clamp uni invers PV 1000 -> 4.32 mA', inv(E, 1000, 0, 50000), 4.32, 1e-9);
        // round-trip PV -> mA -> PV di luar zona cutoff; mA -> PV -> mA di luar zona
        for (const pv of [500, 1000, 12345.6, 25000, 49999, 50000]) {
            near(`clamp uni round-trip PV ${pv}`, fwd(E, inv(E, pv, 0, 50000), 0, 50000).result, pv, 1e-9);
        }
        for (const mA of [4.2, 5, 9.5, 14, 18.7, 20]) {
            near(`clamp uni round-trip mA ${mA}`, inv(E, fwd(E, mA, 0, 50000).result, 0, 50000), mA, 1e-9);
        }
    }
    // -- clamp, bi-directional -25000..+25000 kg/h, cutoff 500 (zona simetris di sekitar 12 mA)
    {
        const E = co({ coLfcMode: 'clamp', coCutoff: '500' });
        for (const mA of [12, 12.1, 11.9, 12.15, 11.85]) {     // 3125 kg/h per mA -> |PV| = 0..468.75
            const r = fwd(E, mA, -25000, 25000);
            assert.strictEqual(r.result, 0, `clamp bi ${mA} mA: PV = 0`); ok++;
            assert.strictEqual(r.lfcActive, true, `clamp bi ${mA} mA: lfcActive`); ok++;
        }
        near('clamp bi: 12.2 mA (625) di luar zona', fwd(E, 12.2, -25000, 25000).result, 625, 1e-9);
        near('clamp bi: 11.8 mA (-625) di luar zona', fwd(E, 11.8, -25000, 25000).result, -625, 1e-9);
        near('clamp bi: 4 mA = -25000', fwd(E, 4, -25000, 25000).result, -25000, 1e-12);
        near('clamp bi: 20 mA = +25000', fwd(E, 20, -25000, 25000).result, 25000, 1e-12);
        for (const pv of [0, 300, -300, 499.9, -499.9]) near(`clamp bi invers PV ${pv} -> 12 mA`, inv(E, pv, -25000, 25000), 12, 1e-9);
        for (const pv of [-25000, -12500, -625, 500, 625, 3000, 25000]) {
            near(`clamp bi round-trip PV ${pv}`, fwd(E, inv(E, pv, -25000, 25000), -25000, 25000).result, pv, 1e-9);
        }
        // bi-directional asimetris -10000..40000: titik nol di 4 + 16*0.2 = 7.2 mA
        near('clamp bi asimetris: invers 100 -> 7.2 mA', inv(E, 100, -10000, 40000), 7.2, 1e-9);
        assert.strictEqual(fwd(E, 7.2, -10000, 40000).result, 0, 'clamp bi asimetris: 7.2 mA -> 0'); ok++;
    }
    // -- clamp, ma-rev (20-4 mA)
    {
        const E = co({ sm: 'ma-rev', coLfcMode: 'clamp', coCutoff: '500' });
        for (const mA of [20, 19.9, 19.85]) {
            const r = fwd(E, mA, 0, 50000);
            assert.strictEqual(r.result, 0, `clamp ma-rev ${mA} mA: PV = 0`); ok++;
            assert.strictEqual(r.lfcActive, true, `clamp ma-rev ${mA} mA: lfcActive`); ok++;
        }
        near('clamp ma-rev: 12 mA = 25000', fwd(E, 12, 0, 50000).result, 25000, 1e-12);
        near('clamp ma-rev: 4 mA = 50000', fwd(E, 4, 0, 50000).result, 50000, 1e-12);
        near('clamp ma-rev invers PV 100 -> 20 mA', inv(E, 100, 0, 50000), 20, 1e-9);
        near('clamp ma-rev invers PV 25000 -> 12 mA', inv(E, 25000, 0, 50000), 12, 1e-9);
        for (const pv of [500, 5000, 25000, 50000]) near(`clamp ma-rev round-trip PV ${pv}`, fwd(E, inv(E, pv, 0, 50000), 0, 50000).result, pv, 1e-9);
        // bi-directional + ma-rev: nol di 12 mA
        const EB = co({ sm: 'ma-rev', coLfcMode: 'clamp', coCutoff: '500' });
        near('clamp ma-rev bi invers PV 100 -> 12 mA', inv(EB, 100, -25000, 25000), 12, 1e-9);
        near('clamp ma-rev bi invers PV -100 -> 12 mA', inv(EB, -100, -25000, 25000), 12, 1e-9);
        for (const pv of [-20000, -1000, 1000, 20000]) near(`clamp ma-rev bi round-trip PV ${pv}`, fwd(EB, inv(EB, pv, -25000, 25000), -25000, 25000).result, pv, 1e-9);
    }
    // -- basis mass_th: cutoff (t/h) dibandingkan LANGSUNG dengan PV (t/h), tanpa faktor 1000
    {
        const E = co({ coBasis: 'mass_th', coLfcMode: 'clamp', coCutoff: '30' });    // range 0..75 t/h
        near('mass_th: 8 mA = 18.75 t/h (< 30) -> 0', fwd(E, 8, 0, 75).result, 0);
        assert.strictEqual(fwd(E, 8, 0, 75).lfcActive, true, 'mass_th: lfcActive di 8 mA'); ok++;
        near('mass_th: pvRaw 8 mA = 18.75', fwd(E, 8, 0, 75).pvRaw, 18.75, 1e-12);
        near('mass_th: 12 mA = 37.5 t/h (> 30) tetap', fwd(E, 12, 0, 75).result, 37.5, 1e-12);
        assert.strictEqual(fwd(E, 12, 0, 75).lfcActive, false, 'mass_th: 12 mA lfc tidak aktif'); ok++;
        near('mass_th: invers 20 t/h -> 4 mA (zero)', inv(E, 20, 0, 75), 4, 1e-9);
        near('mass_th: invers 37.5 t/h -> 12 mA', inv(E, 37.5, 0, 75), 12, 1e-9);
        for (const pv of [30, 37.5, 60, 75]) near(`mass_th round-trip PV ${pv}`, fwd(E, inv(E, pv, 0, 75), 0, 75).result, pv, 1e-9);
        // coBasis tidak dibaca engine: hasil identik dengan basis 'mass' & cutoff numerik yang sama
        const EM = co({ coBasis: 'mass', coLfcMode: 'clamp', coCutoff: '30' });
        for (const mA of [4, 8, 9.9, 12, 20]) near(`mass_th == mass @ ${mA} mA (cutoff dibandingkan langsung)`, fwd(E, mA, 0, 75).result, fwd(EM, mA, 0, 75).result, 1e-12);
        // alur tepi: PV 37.5 t/h dikali 1000 untuk konversi; cutoff 30 t/h -> 30000 kg/h
        const cv = M.calcCoriolisConvert({ value: 37.5 * 1000, mode: 'mass_to_vol', rhoActKgM3: 884.3, rhoRefKgM3: 891, cutoff: 30 * 1000 });
        assert.strictEqual(cv.clampedByCutoff, false, 'mass_th: convert 37.5 t/h lolos cutoff 30 t/h'); ok++;
    }
    // -- titik nol di luar LRV..URV: clamp tidak bisa dipetakan -> perilaku display (linear)
    {
        const E = co({ coLfcMode: 'clamp', coCutoff: '2000' });
        const r = fwd(E, 4, 1000, 30000);                  // PV = 1000 (< cutoff, tapi 0 di luar rentang)
        near('nol di luar rentang: PV tetap 1000', r.result, 1000, 1e-12);
        assert.strictEqual(r.lfcActive, false, 'nol di luar rentang: lfcActive=false'); ok++;
        assert.strictEqual(r.coLfc.mode, 'clamp', 'nol di luar rentang: mode clamp tercatat'); ok++;
        assert.strictEqual(r.coLfc.zeroInRange, false, 'nol di luar rentang: zeroInRange=false'); ok++;
        near('nol di luar rentang: invers 1000 -> 4 mA', inv(E, 1000, 1000, 30000), 4, 1e-9);
        near('nol di luar rentang: round-trip 1500', fwd(E, inv(E, 1500, 1000, 30000), 1000, 30000).result, 1500, 1e-9);
        // batas: lrv = 0 atau urv = 0 masih dianggap di dalam rentang
        assert.strictEqual(fwd(co({ coLfcMode: 'clamp', coCutoff: '500' }), 4.1, 0, 50000).coLfc.zeroInRange, true, 'lrv = 0: nol di dalam'); ok++;
        assert.strictEqual(fwd(co({ coLfcMode: 'clamp', coCutoff: '500' }), 19.9, -50000, 0).coLfc.zeroInRange, true, 'urv = 0: nol di dalam'); ok++;
    }
    // -- Span nol / invalid tetap NaN pada jalur clamp
    assert.ok(Number.isNaN(co({ coLfcMode: 'clamp', coCutoff: '500' }).calcInvertPVtoMA(10, 100, 100, 'co')), 'clamp span nol -> NaN'); ok++;
    assert.ok(Number.isNaN(co({ coLfcMode: 'clamp', coCutoff: '500' }).calcInvertPVtoMA(NaN, 0, 100, 'co')), 'clamp PV NaN -> NaN'); ok++;
}
{   // Isolasi: field coLfcMode/coCutoff tidak memengaruhi mode ln dan mode flow DP (dp, ol, gs, dn)
    const LFC_EXTRA = { coLfcMode: 'clamp', coCutoff: '500', coBasis: 'mass_th' };
    for (const [name, c] of Object.entries(CASES)) {
        const E0 = mkEngine(c.fields), E1 = mkEngine({ ...c.fields, ...LFC_EXTRA });
        for (const mA of [4, 4.4, 8, 12, 20]) {
            const a = E0.calcComputePV(mA, 0, c.urv, c.fields.fm), b = E1.calcComputePV(mA, 0, c.urv, c.fields.fm);
            assert.ok(Object.is(a.result, b.result), `isolasi ${name} @ ${mA} mA: PV identik`); ok++;
            assert.strictEqual(a.lfcActive, b.lfcActive, `isolasi ${name} @ ${mA} mA: lfcActive identik`); ok++;
        }
        const r12 = E0.calcComputePV(12, 0, c.urv, c.fields.fm);
        assert.ok(Object.is(E0.calcInvertPVtoMA(r12.result, 0, c.urv, c.fields.fm), E1.calcInvertPVtoMA(r12.result, 0, c.urv, c.fields.fm)), `isolasi ${name}: invers identik`); ok++;
    }
    const EDn = mkEngine({ fm: 'dn', dpLrv: '0', dpUrv: '100', dpDir: 'uni', sm: 'ma', ...LFC_EXTRA });
    const EDn0 = mkEngine({ fm: 'dn', dpLrv: '0', dpUrv: '100', dpDir: 'uni', sm: 'ma' });
    assert.ok(Object.is(EDn.calcComputePV(6, 0, 100, 'dn').result, EDn0.calcComputePV(6, 0, 100, 'dn').result), 'isolasi dn: PV identik'); ok++;
    const ELn = mkEngine({ fm: 'ln', sm: 'ma', ...LFC_EXTRA });
    near('isolasi ln: 4.1 mA tetap linear (312.5)', ELn.calcComputePV(4.1, 0, 50000, 'ln').result, 312.5, 1e-12);
    assert.strictEqual(ELn.calcComputePV(4.1, 0, 50000, 'ln').lfcActive, false, 'isolasi ln: lfcActive=false'); ok++;
    near('isolasi ln: invers 312.5 -> 4.1', ELn.calcInvertPVtoMA(312.5, 0, 50000, 'ln'), 4.1, 1e-9);
}

assert.throws(() => FE.create({}), /io\.str/); ok++;       // io wajib lengkap
assert.strictEqual(FE.API_VERSION, 4); ok++;                 // sinkron dengan EXPECTED_FLOW_API di script.js

console.log(`OK: ${ok} pemeriksaan lulus`);