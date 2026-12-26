/* ====================================================================
   flow-demo.js - DEMO ON/OFF untuk Flow Compensation & Coriolis

   ON  : data pengguna disimpan dulu, lalu field diisi contoh skenario.
   OFF : data pengguna dikembalikan seperti sebelum demo.
   Cadangan juga ditulis ke localStorage, jadi bila halaman dimuat ulang
   saat demo masih ON, data asli otomatis dipulihkan.

   Dimuat SETELAH script.js. Tidak menghitung rumus apa pun; hanya mengisi
   field lalu memanggil fungsi publik window.InstrumentApp.
   ==================================================================== */
(function () {
  'use strict';
  const App = window.InstrumentApp;
  if (!App || window.__flowDemo) return;
  window.__flowDemo = true;

  const BACKUP_KEY = 'flow_demo_backup';
  const $ = id => document.getElementById(id);

  // Nilai netral semua field yang disentuh demo, supaya sisa data tidak ikut terhitung.
  // Daftar ini juga menjadi daftar field yang dicadangkan.
  const BASE = {
    sm: 'ma', fm: 'ln', lrv: '', urv: '', unit: '', mi: '12.000', actualPV: '', actualDP: '',
    damping: '0', dampingMode: 'off',
    dpLrv: '', dpUrv: '', dpUnit: '', dpDir: 'uni', dpShowMode: 'off', lfcPct: '',
    td: '', ta: '', pd: '', pa: '', zd: '', za: '', pAtm: '1.01325', rhoD: '', rhoA: '',
    oilBeta: '0.00085', flowBasis: 'mass', ffc: '', ffm: 'off',
    ejxFixedMode: 'off', ejxBenchMode: 'off', flowCalcFixed: '', ejxSpOffset: '0',
    ejxBaseTemp: '0', ejxPBase: '1.01325', ejxZBase: '1', ejxPressType: 'gauge', ejxAdvComp: 'off',
    gDpStdMode: 'off', gDpOutType: 'ratio', gDpElement: 'orifice_flange', gDpPipeD: '102.26',
    gDpBoreD: '50', gDpCdOverride: '', gDpPipeMat: 'cs', gDpPlateMat: 'ss316', gDpRefTemp: '20',
    gDpFluid: 'custom', gDpEosMode: 'manual', gDpMw: '28.9647', gDpTc: '132.53', gDpPc: '37.86',
    gDpOmega: '0.0335', gDpKappa: '1.40', gDpMu: '0.0185', gDpPressType: 'gauge',
    gDpPBase: '1.01325', gDpTBase: '0', gDpZBase: '1', gDpExpOn: 'on', gDpFaOn: 'on',
    gDpLfcMode: 'zero', gDpVcfMode: 'api',
    coBasis: 'mass', coRhoMode: 'live', coRhoAct: '', coTempAct: '', coSlope: '0.65',
    coRhoRef: '', coTref: '50', coCutoff: '', coDurationMin: '', coLfcMode: 'clamp',
    coTotEnable: false
  };

  const DP = { dpLrv: '0', dpUrv: '250', dpUnit: 'mbar', dpShowMode: 'on', lfcPct: '5', ffc: '100', ffm: 'on' };

  const SCENARIOS = [
    { key: 'dp', label: 'DP', info: 'DP tanpa kompensasi: 50% DP menghasilkan 70,7% flow.',
      data: { ...DP, fm: 'dp', lrv: '0', urv: '100', unit: 'm³/h' } },
    { key: 'ol', label: 'OIL', info: 'Kompensasi suhu minyak: desain 50 °C, aktual 80 °C.',
      data: { ...DP, fm: 'ol', lrv: '0', urv: '100', unit: 'm³/h', td: '50', ta: '80' } },
    { key: 'gs', label: 'GAS', info: 'Kompensasi P, T, Z: desain 7 bar g / 40 °C, aktual 6,2 bar g / 55 °C.',
      data: { ...DP, fm: 'gs', lrv: '0', urv: '5000', unit: 'Nm³/h',
              td: '40', ta: '55', pd: '7', pa: '6.2', zd: '1', za: '1' } },
    { key: 'dn', label: 'DENSITY', info: 'Kompensasi densitas: desain 850, aktual 820 kg/m³.',
      data: { ...DP, fm: 'dn', lrv: '0', urv: '10000', unit: 'kg/h', rhoD: '850', rhoA: '820' } },
    { key: 'co', label: 'CORIOLIS', info: 'CPO 60 °C pada 12 mA: 25.000 kg/h, total 90 menit.',
      data: { fm: 'co', lrv: '0', urv: '50000', unit: 'kg/h', coRhoMode: 'calc', coRhoRef: '890',
              coTref: '50', coTempAct: '60', coCutoff: '500', coDurationMin: '90', coTotEnable: true } }
  ];

  let backup = null;           // data asli selama demo ON
  let active = SCENARIOS[0];
  let toggle, toggleTxt, panel, info;

  /* ---- Baca & tulis field ---- */
  function read() {
    const data = {};
    Object.keys(BASE).forEach(id => {
      const el = $(id);
      if (el) data[id] = el.type === 'checkbox' ? el.checked : el.value;
    });
    data.srcMode = document.querySelector('#srcModeRow .calc-src-btn.active')?.dataset.src || 'ma';
    return data;
  }

  function write(data) {
    Object.keys(BASE).forEach(id => {
      const el = $(id);
      if (!el || data[id] === undefined) return;
      if (el.type === 'checkbox') el.checked = data[id] === true;
      else el.value = data[id];
    });
  }

  // Segarkan tampilan lewat fungsi publik, urutannya penting
  function refresh(src) {
    const mi = $('mi').value, pv = $('actualPV').value, dp = $('actualDP').value;
    App.calcSetSrc('ma');
    App.calcTglS();
    App.calcTglF();
    App.onGlobalDpParamChange();
    App.calcOnCoriolisChange();
    App.calcResetDamping();
    $('mi').value = mi;
    App.calcOnMiInput();
    if (src !== 'ma') {
      $('actualPV').value = pv;
      $('actualDP').value = dp;
      App.calcSetSrc(src);
    }
    App.calcUpd();
    App.calcSaveState();
  }

  // Bench EJX mengunci Actual P; lepas dulu agar nilai manual tidak tertimpa
  function releaseBench() {
    const el = $('ejxBenchMode');
    if (!el || el.value !== 'on') return false;
    el.value = 'off';
    App.calcTglF();
    return true;
  }

  /* ---- ON / OFF ---- */
  function apply(scenario) {
    active = scenario;
    write({ ...BASE, ...scenario.data });
    refresh('ma');
    syncUi();
  }

  function start() {
    const benchWasOn = releaseBench();
    backup = read();
    if (benchWasOn) backup.ejxBenchMode = 'on';
    try { localStorage.setItem(BACKUP_KEY, JSON.stringify(backup)); } catch (e) {}
    const current = $('fm').value;
    apply(SCENARIOS.find(s => s.key === current) || active);
    App.showToast('Demo ON: data contoh dimuat');
  }

  function discard() {
    backup = null;
    try { localStorage.removeItem(BACKUP_KEY); } catch (e) {}
    syncUi();
  }

  function stop(silent) {
    if (!backup) return;
    releaseBench();
    write(backup);
    refresh(backup.srcMode || 'ma');
    discard();
    if (!silent) App.showToast('Demo OFF: data Anda dikembalikan');
  }

  /* ---- Tampilan ---- */
  function syncUi() {
    const on = !!backup;
    toggle.classList.toggle('calc-toggle-off', !on);
    toggle.setAttribute('aria-pressed', String(on));
    toggleTxt.textContent = on ? 'ON' : 'OFF';
    panel.hidden = !on;
    info.textContent = active.info;
    panel.querySelectorAll('[data-demo]').forEach(b => {
      const sel = b.dataset.demo === active.key;
      b.classList.toggle('active', sel);
      b.setAttribute('aria-pressed', String(sel));
    });
  }

  function build() {
    const section = $('fm')?.closest('.ui-card');
    const title = section?.querySelector('.calc-section-title');
    if (!title) return false;

    const style = document.createElement('style');
    style.textContent = `
      .demo-panel{margin-bottom:10px;padding:9px;border:1px dashed var(--gold);border-radius:10px;background:var(--gold-tint);}
      .demo-panel[hidden]{display:none;}
      .demo-chips{display:flex;flex-wrap:wrap;gap:6px;}
      .demo-chip{flex:1 1 auto;padding:7px 8px;border:1px solid var(--border2);border-radius:8px;background:var(--surface-alt);color:var(--text3);font-size:9.5px;font-weight:800;letter-spacing:.7px;cursor:pointer;}
      .demo-chip.active{border-color:var(--gold);background:var(--gold);color:var(--active-text,#000);}
      .demo-info{margin-top:7px;font-size:10.5px;line-height:1.4;text-align:center;}
      .demo-note{margin-top:3px;font-size:9px;color:var(--text3);text-align:center;}
      @media print{.demo-panel{display:none;}}
    `;
    document.head.appendChild(style);

    toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'calc-toggle-mini calc-toggle-off';
    toggle.title = 'Demo ON/OFF';
    toggle.innerHTML = '<span class="toggle-tag-txt">DEMO</span><span class="calc-toggle-track-mini"></span><span class="toggle-status-txt">OFF</span>';
    toggleTxt = toggle.querySelector('.toggle-status-txt');
    toggle.addEventListener('click', () => {
      App.vibrate(15);
      if (backup) stop(); else start();
    });
    title.appendChild(toggle);

    panel = document.createElement('div');
    panel.className = 'demo-panel';
    panel.innerHTML =
      '<div class="demo-chips" role="group" aria-label="Skenario demo">' +
        SCENARIOS.map(s => `<button type="button" class="demo-chip" data-demo="${s.key}">${s.label}</button>`).join('') +
      '</div><div class="demo-info"></div>' +
      '<div class="demo-note">Perubahan selama demo tidak disimpan. Matikan DEMO untuk kembali ke data Anda.</div>';
    info = panel.querySelector('.demo-info');
    panel.addEventListener('click', e => {
      const chip = e.target.closest('[data-demo]');
      if (!chip || !backup) return;
      App.vibrate(12);
      apply(SCENARIOS.find(s => s.key === chip.dataset.demo));
    });
    title.insertAdjacentElement('afterend', panel);
    return true;
  }

  if (!build()) return;

  // RESET ALL DATA: cadangan ikut dibuang
  document.addEventListener('app:reset', discard);

  // Halaman dimuat ulang saat demo ON: pulihkan data asli
  try { backup = JSON.parse(localStorage.getItem(BACKUP_KEY)); } catch (e) { backup = null; }
  if (backup) stop(true);
  else syncUi();
})();
