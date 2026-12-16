// tool-spec.js - tombol ⓘ + modal "Technical Specifications" untuk level.html & displacer.html
// Tampilan sama dengan Signal Converter (class .modal-* / .spec-*), warna ikut tema (tool-theme.js).
// Pakai: <script src="./tool-spec.js" data-tool="level|displacer"></script> (setelah tool-theme.js)
(function () {
    'use strict';
    const tool = (document.currentScript && document.currentScript.dataset.tool) || 'level';

    // [jenis, teks]  S = judul bagian · I = butir · U = sub-butir · F = rumus
    const SPECS = {
        level: {
            title: 'Technical Specifications (v1.0.0)',
            rows: [
                ['S', 'Boiler Drum Level – Wet Leg (DP)'],
                ['I', 'Level dari DP transmitter dengan reference (wet) leg di Condensing Pot'],
                ['F', 'P_wet = (Tap + Pot Offset) × SG_wet'],
                ['F', 'H_proc = DP + P_wet − Tap × SG_steam'],
                ['F', 'h_water = H_proc / (SG_hot − SG_steam)'],
                ['F', 'Level WR = h_water − NWL · Level NR = WR + Swell'],
                ['U', 'NWL diukur dari tap bawah (tengah drum = ½ Tap Distance) · h_water = 0 bila (SG_hot − SG_steam) ≤ 0.01'],
                ['U', 'Pot Offset = 0 bila Condensing Pot sejajar tap atas'],

                ['S', 'Steam Table & Fasa Fluida'],
                ['I', 'IAPWS-IF97 saturated water & steam · interpolasi linear T ↔ P (0–370 °C)'],
                ['F', 'P_abs = P_gauge + 1.0133 bar'],
                ['F', 'Saturated (|T − Tsat| ≤ 0.5 °C): SG_water & SG_steam dari tabel'],
                ['F', 'Subcooled (T < Tsat − 0.5): SG = SG_w(T) × (1 + β·ΔP) · SG_steam = 0'],
                ['U', 'β = 4.5×10⁻⁵ + 2.5×10⁻⁷ × T · ΔP = P_abs − P_sat(T) · SG dibatasi 0.4–1.02'],
                ['F', 'Superheated (T > Tsat + 0.5): peringatan sensor PT/RTD tidak sinkron'],
                ['U', 'SG Override (manual, 0.3–1.1) menggantikan SG Auto'],

                ['S', 'Transmitter, DCS & NAMUR NE43'],
                ['F', '% = (DP − LRV) / (URV − LRV) × 100 · mA = 4 + 16 × %'],
                ['F', 'DCS Level = DCS_low + % × (DCS_high − DCS_low)'],
                ['F', 'Δ SG Error = (SG_wet − SG_hot) / SG_wet × 100'],
                ['I', 'NAMUR NE43: Fault ≤ 3.6 mA / ≥ 21.0 mA · Low 3.6–3.8 · OK 3.8–20.5 · High 20.5–21.0'],
                ['U', 'Basis DP dalam mmH₂O · 1 inH₂O = 25.4 · 1 mbar = 10.197 · 1 kPa = 101.97 · 1 psi = 703.1 · 1 bar = 10197 mmH₂O'],

                ['S', 'Status Level (berdasarkan Level NR %)'],
                ['I', '≤ 5% LLWL TRIP · < 15% LWL · > 85% HWL · ≥ 95% HHWL TRIP'],
                ['U', 'MA di luar batas NAMUR → TX FAULT (prioritas di atas status level)'],

                ['S', 'Swell / Shrink (Estimasi)'],
                ['F', 'Swell = (Q_steam − Q_feed) × (0.01 + P_abs × 0.0015)'],
                ['U', 'Bernilai 0 saat Subcooled · pendekatan empiris sederhana, bukan model dinamika drum (indikasi saja)'],

                ['S', 'Remote Seal / Capillary – Zero Shift Termal'],
                ['F', 'ρ_act = SG_cal / (1 + β × (T_act − T_cal))'],
                ['U', 'β Silicone Oil 1.07×10⁻³ · Glycerin 0.50×10⁻³ · Neobee M-20 1.01×10⁻³ per °C'],
                ['F', 'Imbalance = (HP − LP) × 1000 × SG   [mmH₂O]'],
                ['F', 'Zero Shift = Imbalance(T_act) − Imbalance(T_cal) · Error % = Shift / Span × 100'],
                ['U', 'Mounting "LP Below HP": tanda imbalance dibalik'],
                ['I', 'Drift: > 2% DRIFT · > 5% KRITIS'],
                ['I', 'T max fill fluid: Silicone 300 °C · Neobee 250 °C · Glycerin 200 °C (> 85% → WASPADA, > T max → BOILING)']
            ]
        },
        displacer: {
            title: 'Technical Specifications (v2.3)',
            rows: [
                ['S', 'Displacer Level – Single Fluid'],
                ['I', 'Gaya apung (Archimedes) pada displacer/torque tube: error sebanding rasio SG'],
                ['F', 'ratio = SG_act / SG_cal · Correction Factor = SG_cal / SG_act'],
                ['F', 'mA_out = 4 + ratio × fr_act × 16'],
                ['F', 'Level_read = LRV + ratio × fr_act × (URV − LRV)'],
                ['F', 'fr_act = fr_DCS × (SG_cal / SG_act)'],
                ['U', 'SG_act < SG_cal → DCS under-reads · SG_act > SG_cal → DCS over-reads'],

                ['S', 'Interface Level (Dua Fluida)'],
                ['I', 'Displacer terendam penuh di fluida atas dan bawah'],
                ['F', 'ΔSG_cal = SG_L,cal − SG_U,cal · ΔSG_act = SG_L,act − SG_U,act'],
                ['F', 'SG_app = SG_U,act + fr_act × ΔSG_act'],
                ['F', 'fr_read = (SG_app − SG_U,cal) / ΔSG_cal'],
                ['F', 'fr_act = (fr_DCS × ΔSG_cal + SG_U,cal − SG_U,act) / ΔSG_act'],

                ['S', 'P & T Compensation (Opsional)'],
                ['I', 'SG aktual dihitung dari T_cal → T_op dan tekanan operasi'],
                ['F', 'Water / Glycerine: SG = SG_cal × ρ(T_op)/ρ(T_cal) × (1 + κ·ΔP)'],
                ['U', 'Tabel densitas air & gliserin 0–220 °C, interpolasi linear · κ air 5.0×10⁻⁵ · gliserin 2.5×10⁻⁵ per bar'],
                ['F', 'Brine / Oil / Custom: SG = SG_cal / (1 + β·(T_op − T_cal)) × (1 + κ·ΔP)'],
                ['U', 'β brine 3.5×10⁻⁴ · oil 8.0×10⁻⁴ · custom (input, default 5×10⁻⁴) · κ brine 4.5×10⁻⁵ · oil 8.0×10⁻⁵ · custom 5.0×10⁻⁵'],
                ['U', 'ΔP = max(0, P_op − 1) bar · batas input: T −50…350 °C, P 0…500 bar'],

                ['S', 'Loop 4–20 mA & NAMUR NE43'],
                ['F', 'fr_DCS = (mA − 4) / 16 · DCS = LRV + fr_DCS × (URV − LRV)'],
                ['F', 'Actual Level = LRV + fr_act × (URV − LRV)'],
                ['I', 'NAMUR NE43: Fault ≤ 3.6 mA / ≥ 21.0 mA · Low 3.6–3.8 · OK 3.8–20.5 · High 20.5–21.0'],
                ['U', 'Sync→Range: LRV = 0, URV = panjang displacer · tinggi fisik = fr_act (0–1) × panjang']
            ]
        }
    };
    const spec = SPECS[tool] || SPECS.level;
    const CLS = { S: 'spec-section', I: 'spec-item', U: 'spec-item-sub', F: 'spec-formula' };

    const css = `
    .header-info-btn { position:absolute; top:50%; right:14px; transform:translateY(-50%); width:32px; height:32px; border-radius:50%;
        background:var(--surface-alt,#21252e); border:1px solid var(--border2,#2e333d); color:var(--text3,#969da8); cursor:pointer;
        display:flex; align-items:center; justify-content:center; transition:all .2s; z-index:10; padding:0; }
    .header-info-btn:hover, .header-info-btn:focus-visible { border-color:var(--gold,#c9a830); color:var(--gold,#c9a830); background:var(--gold-tint,rgba(201,168,48,.12)); }
    .modal-overlay { position:fixed; inset:0; background:rgba(0,0,0,.78); backdrop-filter:blur(4px); z-index:9999; display:none; align-items:center; justify-content:center; padding:12px; }
    .modal-overlay.active { display:flex; }
    .modal-content { background:var(--card,#15171c); border:1px solid var(--border2,#2e333d); border-radius:18px; width:100%; max-width:470px; max-height:84vh; overflow-y:auto; position:relative; box-shadow:0 20px 50px rgba(0,0,0,.5); animation:specUp .22s ease; }
    @keyframes specUp { from { transform:translateY(24px); opacity:0; } to { transform:translateY(0); opacity:1; } }
    .modal-header { background:var(--surface,#1b1e25); padding:14px 18px; border-bottom:2px solid var(--gold,#c9a830); border-radius:18px 18px 0 0; display:flex; align-items:center; justify-content:space-between; position:sticky; top:0; z-index:1; }
    .modal-title { font-size:11px; font-weight:800; color:var(--text1,#f0f2f5); letter-spacing:1.4px; text-transform:uppercase; }
    .modal-close { width:30px; height:30px; border-radius:50%; background:var(--surface-alt,#21252e); border:1px solid var(--border2,#2e333d); color:var(--text3,#969da8); cursor:pointer; display:flex; align-items:center; justify-content:center; transition:all .2s; padding:0; }
    .modal-close:hover { border-color:var(--red,#ff453a); color:var(--red,#ff453a); background:var(--danger-bg,rgba(255,69,58,.1)); }
    .modal-body { padding:16px 18px; font-size:11.5px; color:var(--text3,#969da8); line-height:1.6; text-align:left; }
    .modal-body .spec-section { color:var(--gold,#c9a830); font-weight:700; font-size:11px; letter-spacing:.8px; margin:14px 0 5px; text-transform:uppercase; }
    .modal-body .spec-section:first-child { margin-top:0; }
    .modal-body .spec-item { color:var(--text1,#f0f2f5); padding-left:9px; border-left:2px solid var(--border2,#2e333d); margin:4px 0; }
    .modal-body .spec-item-sub { color:var(--text3,#969da8); font-size:10.5px; padding-left:12px; }
    .modal-body .spec-formula { color:var(--green,#00ff41); font-family:'SF Mono','JetBrains Mono',Consolas,monospace; font-size:10.5px; padding-left:12px; margin:2px 0; }
    .modal-content::-webkit-scrollbar { width:5px; }
    .modal-content::-webkit-scrollbar-thumb { background:var(--border2,#2e333d); border-radius:3px; }
    @media print { .header-info-btn, .modal-overlay { display:none !important; } }
    `;
    function init() {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);

    const X = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    const INFO = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Technical Specifications');
    overlay.innerHTML = '<div class="modal-content"><div class="modal-header"><span class="modal-title"></span>' +
        '<button type="button" class="modal-close" aria-label="Close">' + X + '</button></div><div class="modal-body"></div></div>';
    overlay.querySelector('.modal-title').textContent = spec.title;
    const body = overlay.querySelector('.modal-body');
    spec.rows.forEach(([k, text]) => {            // textContent: aman, tidak perlu escape &lt; &gt;
        const d = document.createElement('div');
        d.className = CLS[k];
        d.textContent = text;
        body.appendChild(d);
    });
    document.body.appendChild(overlay);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'header-info-btn';
    btn.title = 'Technical Specifications';
    btn.setAttribute('aria-label', 'Technical Specifications');
    btn.innerHTML = INFO;
    const bar = document.querySelector('.top-bar');
    if (bar) { if (getComputedStyle(bar).position === 'static') bar.style.position = 'relative'; bar.appendChild(btn); }
    else { btn.style.position = 'fixed'; btn.style.top = '14px'; document.body.appendChild(btn); }

    const open = () => { overlay.classList.add('active'); overlay.querySelector('.modal-content').scrollTop = 0; };
    const close = () => overlay.classList.remove('active');
    btn.addEventListener('click', open);
    overlay.querySelector('.modal-close').addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    // Esc menutup modal saja (tidak ikut "kembali" di panel geser)
    window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && overlay.classList.contains('active')) { e.stopImmediatePropagation(); e.preventDefault(); close(); }
    }, true);
    // Geser di dalam modal tidak boleh memicu "kembali" milik panel geser
    ['touchstart', 'touchend'].forEach(t => overlay.addEventListener(t, e => e.stopPropagation(), { passive: true }));
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
