/*    ====================================================================
flow-popup.js - Popup Alur Konversi Flow
(mA -> DP% -> Flow% -> ISO 5167 / EJX-MV -> PV, serta alur Coriolis)

PETA ISI
 1 Kontrak deps        4 Render alur flow (DP / ISO 5167 / EJX-MV)
 2 State popup         5 Render alur Coriolis
 3 Helper HTML         6 Buka / tutup / toggle / ESC

ATURAN
- Bentuk ekspor:  window.FlowPopup = { API_VERSION, create(deps) }
  create(deps) mengembalikan:
    { flowPopRender, openFlowPopup, closeFlowPopup, toggleFlowPopup,
      initFlowPopup, isFlowPopupOpen }
- Modul ini TIDAK membaca variabel script.js. Semua helper, state kalkulator
  dan konstanta masuk lewat deps (daftar di REQUIRED_DEPS). Bila ada yang
  kurang, create() langsung melempar error yang menyebut nama dep-nya.
- State popup (terbuka / tutup) privat di sini. script.js bertanya lewat
  isFlowPopupOpen() dan memanggil flowPopRender() dari calcUpd().
- Hanya menyentuh DOM milik popup: #flowPopup, #flowPopupBody, tombol
  #flowPopOpenBtn / #coFlowPopOpenBtn beserta label-nya, dan keydown ESC.
- Rumus TIDAK dihitung di sini; semua angka berasal dari calcComputePV,
  calcCoriolisDerive, dst. (deps). Modul ini hanya merangkai teks langkah.
- Dimuat SEBELUM script.js. Urutan <script> di index.html:
  flow-engine.js -> verification-log.js -> sensor-math.js -> flow-popup.js
  -> script.js -> oleo-density.js
- Naikkan API_VERSION di sini bersama EXPECTED_POPUP_API di script.js bila
  bentuk deps atau hasil create() berubah.
- Naikkan versi cache di sw.js setiap file ini berubah.
==================================================================== */

(function () {
  'use strict';
  if (window.FlowPopup) return; // cegah script termuat dua kali

  const API_VERSION = 1;

  // Nama dep yang wajib ada (fungsi / objek / angka). Diperiksa di create().
  const REQUIRED_DEPS = [
    // helper umum
    'calc$', 'calcToNum', 'escapeHtml', 'fmtNum', 'vibrate',
    // mode & kondisi kalkulator
    'isFlowMode', 'isReverseMa', 'calcDamping', 'calcNamurStatus',
    'calcActiveFlowUnit', 'isAbsPhysicsFlowActive', 'calcIsCoTotEnabled',
    // hitung PV & rentang
    'calcComputePV', 'calcInvertPVtoMA', 'calcGetDpRange',
    // Coriolis
    'calcCoriolisDerive', 'calcCoriolisUnitState', 'coFmt', 'calcTotalizerFromRate',
    // teks rumus EJX
    'ejxFormulaText',
    // konstanta
    'CALC_MA_MIN', 'CALC_MA_MAX', 'CALC_MA_SPAN', 'CORIOLIS_DEFAULTS'
  ];

  function create(deps) {
    const missing = REQUIRED_DEPS.filter(k => !deps || deps[k] === undefined || deps[k] === null);
    if (missing.length) {
      throw new Error('FlowPopup.create: dependensi belum disuntikkan: ' + missing.join(', '));
    }
    const {
      calc$, calcToNum, escapeHtml, fmtNum, vibrate,
      isFlowMode, isReverseMa, calcDamping, calcNamurStatus,
      calcActiveFlowUnit, isAbsPhysicsFlowActive, calcIsCoTotEnabled,
      calcComputePV, calcInvertPVtoMA, calcGetDpRange,
      calcCoriolisDerive, calcCoriolisUnitState, coFmt, calcTotalizerFromRate,
      ejxFormulaText,
      CALC_MA_MIN, CALC_MA_MAX, CALC_MA_SPAN, CORIOLIS_DEFAULTS
    } = deps;

    // State popup (dulu `let flowPopupOpen` di bagian 2 script.js)
    let flowPopupOpen = false;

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

    function isFlowPopupOpen() { return flowPopupOpen; }

    return Object.freeze({
      flowPopRender, openFlowPopup, closeFlowPopup, toggleFlowPopup,
      initFlowPopup, isFlowPopupOpen
    });
  }

  window.FlowPopup = Object.freeze({ API_VERSION, create });
})();
