/*    ====================================================================
global-dp-ui.js - Pembuat UI Panel Global DP Standard & ekstensi EJX-MV
(ISO 5167 / ASME / Rosemount 3051SMV / Yokogawa EJX910A)

PETA ISI
 1 Kontrak deps
 2 Helper HTML field   (gdpInputField, gdpSelectField, gdpOptions)
 3 Pembangun panel     (ekstensi EJX di #ejxFixedContent + kotak #gDpStdBox di #ca)
 4 Ekspor

ATURAN
- Bentuk ekspor:  window.GlobalDpUi = { API_VERSION, init(deps) }
- Modul ini HANYA membuat elemen HTML (field, select, kotak) dan memasang
  listener input / change-nya. Logika hitung & baca nilai field tetap di
  script.js (onGlobalDpParamChange, onGlobalDpOutTypeChange,
  onGlobalDpFluidChange, calcOnParamChange), yang disuntikkan lewat deps.
- Semua helper & konstanta masuk lewat deps (daftar di REQUIRED_DEPS).
  Bila ada yang kurang, init() langsung melempar error yang menyebut namanya.
- init() idempoten: elemen yang sudah ada (#ejxPBase, #gDpStdBox) tidak
  dibuat dua kali.
- WAJIB dipanggil di INIT script.js SEBELUM initCalculator(). Alasannya:
  calcLoadState() (di dalam initCalculator) membaca localStorage lalu
  mengisi field berdasarkan id; field harus sudah ada di DOM saat itu.
- id field yang dibuat di sini harus tetap sama dengan GLOBAL_DP_FIELD_IDS
  di script.js (dipakai simpan / muat state). Menambah field = ubah di
  kedua tempat.
- Handler inline di HTML hasil (toggleGlobalDpStd()) memakai fungsi global
  dari PUBLIC_API script.js.
- CSS .gdp-* ada di injectStyles() script.js (atau style.css), bukan di sini.
- Dimuat SEBELUM script.js. Urutan <script> di index.html:
  flow-engine.js -> verification-log.js -> sensor-math.js -> flow-popup.js
  -> global-dp-ui.js -> script.js -> oleo-density.js
- Naikkan API_VERSION di sini bersama EXPECTED_GDPUI_API di script.js bila
  bentuk deps atau hasil init() berubah.
- Naikkan versi cache di sw.js setiap file ini berubah.
==================================================================== */

(function () {
  'use strict';
  if (window.GlobalDpUi) return; // cegah script termuat dua kali

  const API_VERSION = 1;

  // Nama dep yang wajib ada. Diperiksa di init().
  const REQUIRED_DEPS = [
    // helper
    'calc$', 'escapeHtml', 'calcSanitizeInput',
    // handler yang dipasang ke field
    'calcOnParamChange', 'calcSaveStateDebounced',
    'onGlobalDpParamChange', 'onGlobalDpOutTypeChange', 'onGlobalDpFluidChange',
    // pustaka untuk isi dropdown (objek { key: { label, ... } })
    'DP_ELEMENTS', 'PIPE_MATERIALS', 'FLUID_LIBRARY'
  ];

  function init(deps) {
    const missing = REQUIRED_DEPS.filter(k => !deps || deps[k] === undefined || deps[k] === null);
    if (missing.length) {
      throw new Error('GlobalDpUi.init: dependensi belum disuntikkan: ' + missing.join(', '));
    }
    const {
      calc$, escapeHtml, calcSanitizeInput,
      calcOnParamChange, calcSaveStateDebounced,
      onGlobalDpParamChange, onGlobalDpOutTypeChange, onGlobalDpFluidChange,
      DP_ELEMENTS, PIPE_MATERIALS, FLUID_LIBRARY
    } = deps;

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

    initGlobalDpUi();

    // Laporan singkat: apakah elemen kunci ada setelah init (untuk debug / tes)
    return Object.freeze({
      ejxExtension: !!calc$('ejxPBase'),
      stdPanel: !!calc$('gDpStdBox')
    });
  }

  window.GlobalDpUi = Object.freeze({ API_VERSION, init });
})();
