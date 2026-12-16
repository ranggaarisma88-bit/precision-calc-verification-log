// tool-theme.js - level.html & displacer.html mengikuti tema Signal Converter (localStorage 'app_theme')
(function () {
    'use strict';
    const THEMES = ['industrial', 'oled', 'light', 'blue', 'carbon', 'premium'];
    const CSS = `
html[data-theme="industrial"] {
    --bg:#0c0d10; --card:#15171c; --surface:#1b1e25; --surface-alt:#21252e; --input:#22252d;
    --gold:#c9a830; --gold-soft:#a88722; --gold-tint:rgba(201,168,48,0.12); --active-text:#0b0c0e;
    --green:#00ff41; --blue:#00d4ff; --red:#ff453a; --orange:#ff9f0a; --yellow:#ffd60a;
    --border1:rgba(255,255,255,0.06); --border2:#2e333d; --text1:#f0f2f5; --text3:#969da8;
    --res-bg:linear-gradient(135deg,#0b1e11 0%,#15191e 100%); --res-border:#00cc33; --res-shadow:0 8px 26px rgba(0,255,65,0.14);
    --blue-border:rgba(0,212,255,0.32); --orange-border:rgba(255,159,10,0.38); --green-border:rgba(0,255,65,0.28);
    --danger-bg:rgba(255,69,58,0.1); --danger-bg-hover:rgba(255,69,58,0.18); --danger-border:rgba(255,69,58,0.42);
    --success-bg:rgba(0,255,65,0.09); --success-bg-hover:rgba(0,255,65,0.16); --success-border:rgba(0,255,65,0.35); --success-text:#4ade80;
    --shadow-app:0 18px 50px rgba(0,0,0,0.55); --shadow-card:0 4px 16px rgba(0,0,0,0.22);
}
html[data-theme="oled"] {
    --bg:#000000; --card:#08090b; --surface:#0f1115; --surface-alt:#161920; --input:#14161b;
    --gold:#ffd700; --gold-soft:#d9b600; --gold-tint:rgba(255,215,0,0.12); --active-text:#000000;
    --green:#00ff41; --blue:#00d4ff; --red:#ff3b30; --orange:#ff8c00; --yellow:#ffe600;
    --border1:rgba(255,255,255,0.07); --border2:#23262e; --text1:#ffffff; --text3:#848b96;
    --res-bg:linear-gradient(135deg,#06180b 0%,#090c0e 100%); --res-border:#00e63b; --res-shadow:0 8px 28px rgba(0,255,65,0.16);
    --blue-border:rgba(0,212,255,0.35); --orange-border:rgba(255,140,0,0.4); --green-border:rgba(0,255,65,0.3);
    --danger-bg:rgba(255,59,48,0.11); --danger-bg-hover:rgba(255,59,48,0.2); --danger-border:rgba(255,59,48,0.45);
    --success-bg:rgba(0,255,65,0.1); --success-bg-hover:rgba(0,255,65,0.18); --success-border:rgba(0,255,65,0.35); --success-text:#4ade80;
    --shadow-app:0 0 0 1px #1d1f26; --shadow-card:none;
}
html[data-theme="light"] {
    --bg:#eef1f6; --card:#ffffff; --surface:#f7f9fc; --surface-alt:#eef2f7; --input:#ffffff;
    --gold:#b8860b; --gold-soft:#966c06; --gold-tint:rgba(184,134,11,0.12); --active-text:#ffffff;
    --green:#007a29; --blue:#0066cc; --red:#cc1f1a; --orange:#c96200; --yellow:#a87900;
    --border1:rgba(15,23,42,0.07); --border2:#cfd6e2; --text1:#141821; --text3:#5c6573;
    --res-bg:linear-gradient(135deg,#e9f9ee 0%,#ffffff 100%); --res-border:#0f9d45; --res-shadow:0 6px 22px rgba(15,157,69,0.12);
    --blue-border:rgba(0,102,204,0.35); --orange-border:rgba(201,98,0,0.4); --green-border:rgba(0,122,41,0.32);
    --danger-bg:#fff1f0; --danger-bg-hover:#ffe1df; --danger-border:#f3b5b2;
    --success-bg:#ecfbf1; --success-bg-hover:#d8f6e3; --success-border:#96dab0; --success-text:#007a29;
    --shadow-app:0 14px 40px rgba(15,23,42,0.08); --shadow-card:0 2px 10px rgba(15,23,42,0.04);
}
html[data-theme="blue"] {
    --bg:#070b14; --card:#0f1624; --surface:#151e30; --surface-alt:#1b263d; --input:#1b2538;
    --gold:#60a5fa; --gold-soft:#3b82f6; --gold-tint:rgba(96,165,250,0.14); --active-text:#06101e;
    --green:#34d399; --blue:#38bdf8; --red:#f87171; --orange:#fbbf24; --yellow:#fde047;
    --border1:rgba(148,163,184,0.1); --border2:#2b3a55; --text1:#f1f5f9; --text3:#94a3b8;
    --res-bg:linear-gradient(135deg,#0b2223 0%,#11192a 100%); --res-border:#10b981; --res-shadow:0 8px 26px rgba(52,211,153,0.14);
    --blue-border:rgba(56,189,248,0.35); --orange-border:rgba(251,191,36,0.38); --green-border:rgba(52,211,153,0.3);
    --danger-bg:rgba(248,113,113,0.11); --danger-bg-hover:rgba(248,113,113,0.2); --danger-border:rgba(248,113,113,0.42);
    --success-bg:rgba(52,211,153,0.1); --success-bg-hover:rgba(52,211,153,0.18); --success-border:rgba(52,211,153,0.35); --success-text:#34d399;
    --shadow-app:0 18px 50px rgba(0,0,0,0.55); --shadow-card:0 4px 16px rgba(0,0,0,0.22);
}
html[data-theme="carbon"] {
    color-scheme: dark;
    --bg: #000000;
    --card: #060709;
    --surface: #0C0D12;
    --surface-alt: #14161D;
    --input: #030406;
    --gold: #FF6B2B;
    --gold-soft: #EA580C;
    --gold-tint: rgba(255, 107, 43, 0.14);
    --active-text: #050507;
    --green: #2DD4BF;
    --blue: #38BDF8;
    --red: #FB7185;
    --orange: #FBBF24;
    --yellow: #FDE047;
    --border1: rgba(255, 255, 255, 0.06);
    --border2: #20232B;
    --text1: #F4F4F5;
    --text3: #8A8F9E;
    --res-bg: radial-gradient(circle at 20% 0%, rgba(255, 107, 43, 0.1) 0%, #000000 62%);
    --res-border: rgba(255, 107, 43, 0.55);
    --res-shadow: 0 8px 30px rgba(255, 107, 43, 0.12);
    --blue-border: rgba(56, 189, 248, 0.32);
    --orange-border: rgba(251, 191, 36, 0.35);
    --green-border: rgba(45, 212, 191, 0.3);
    --danger-bg: rgba(251, 113, 133, 0.1);
    --danger-bg-hover: rgba(251, 113, 133, 0.18);
    --danger-border: rgba(251, 113, 133, 0.38);
    --success-bg: rgba(45, 212, 191, 0.09);
    --success-bg-hover: rgba(45, 212, 191, 0.16);
    --success-border: rgba(45, 212, 191, 0.32);
    --success-text: #2DD4BF;
    --shadow-app: 0 0 0 1px #1B1D24;
    --shadow-card: none;
}
html[data-theme="premium"] {
    color-scheme:dark;
    --bg:#06060a; --card:#0e0f15; --surface:#14151d; --surface-alt:#1c1d27; --input:#0a0b10;
    --gold:#dcc08a; --gold-soft:#b3915a; --gold-tint:rgba(220,192,138,0.13); --active-text:#17120a;
    --green:#5fe0a8; --blue:#8cc4ff; --red:#ff7a7f; --orange:#f2a65a; --yellow:#f6dc7a;
    --border1:rgba(220,192,138,0.13); --border2:#2f2d33; --text1:#f6f1e6; --text3:#a29d93;
    --res-bg:radial-gradient(120% 140% at 50% 0%,#221d14 0%,#0e0e13 55%,#0a0a0e 100%);
    --res-border:rgba(220,192,138,0.7); --res-shadow:0 12px 34px rgba(0,0,0,0.5),0 0 28px rgba(220,192,138,0.1);
    --blue-border:rgba(140,196,255,0.3); --orange-border:rgba(242,166,90,0.36); --green-border:rgba(95,224,168,0.28);
    --danger-bg:rgba(255,122,127,0.09); --danger-bg-hover:rgba(255,122,127,0.17); --danger-border:rgba(255,122,127,0.36);
    --success-bg:rgba(95,224,168,0.08); --success-bg-hover:rgba(95,224,168,0.15); --success-border:rgba(95,224,168,0.32); --success-text:#5fe0a8;
    --shadow-app:0 30px 80px rgba(0,0,0,0.7),0 0 0 1px rgba(220,192,138,0.08);
    --shadow-card:0 10px 26px rgba(0,0,0,0.32),inset 0 1px 0 rgba(255,244,220,0.04);
    --foil:linear-gradient(135deg,#f6e7c1 0%,#dcc08a 42%,#b3915a 78%,#d8bd88 100%);
    --hairline:linear-gradient(90deg,transparent,#b3915a 18%,#f6e7c1 50%,#b3915a 82%,transparent);
}

/* Nama variabel milik halaman alat -> variabel tema */
html[data-theme] { color-scheme: dark; --text: var(--text1); --dim: var(--text3); --muted: var(--text3);
    --border: var(--border2); --border-strong: var(--border2); --bg-elevated: var(--surface);
    --card-solid: var(--surface); --panel: var(--surface); --gold-dim: var(--gold-tint); --gold-glow: var(--gold-tint); --violet: #b388ff; }
html[data-theme="light"] { color-scheme: light; --violet: #6d3fd1; }
html[data-theme] body { background: var(--bg); color: var(--text1); }
html[data-theme="premium"] body { background: radial-gradient(90% 55% at 50% 0%, rgba(220,192,138,0.11), transparent 70%) fixed, var(--bg); }

/* Header & tanda tangan */
html[data-theme] .top-bar { background: linear-gradient(180deg, var(--surface), var(--card)); border-bottom-color: var(--gold); box-shadow: var(--shadow-card); }
html[data-theme] .hd-icon { color: var(--gold); filter: drop-shadow(0 0 8px var(--gold-tint)); }
html[data-theme] .hd-brand { color: var(--text1); }
html[data-theme] .hd-dept { color: var(--gold); background: var(--gold-tint); border-color: var(--gold-soft); }
html[data-theme] .hd-tag { color: var(--gold); border-color: color-mix(in srgb, var(--gold) 45%, transparent); }
html[data-theme] .hd-tag.on { color: var(--active-text); background: var(--gold); border-color: var(--gold); }
html[data-theme="premium"] .hd-brand { font-family: 'Cinzel', Georgia, serif; font-weight: 700; background: var(--foil); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
html[data-theme] .sig { border-top-color: var(--border2); }

/* Tombol aktif */
html[data-theme] .mode-tab.active, html[data-theme] .tab.active, html[data-theme] .btn-pct.active { background: var(--gold); color: var(--active-text); border-color: var(--gold); box-shadow: 0 4px 14px color-mix(in srgb, var(--gold) 30%, transparent); }
html[data-theme="premium"] :is(.mode-tab, .tab, .btn-pct).active, html[data-theme="premium"] .hd-tag.on { background: var(--foil); border-color: transparent; }
html[data-theme] .btn-pct.active[data-pct="0"], html[data-theme] #boilerInputs .btn-pct.active[data-pct="100"] { background: var(--red); border-color: var(--red); color: var(--active-text); }
html[data-theme] .btn-pct { background: var(--input); border-color: var(--border2); }
html[data-theme] .btn-pct:not(.active) { color: var(--text3); }
html[data-theme] .sub-tab.active { color: var(--gold); background: var(--gold-tint); border-color: color-mix(in srgb, var(--gold) 45%, transparent); }
html[data-theme] .sub-tab.active.subcooled-btn { color: var(--blue); background: color-mix(in srgb, var(--blue) 12%, transparent); border-color: var(--blue-border); }

/* Isian */
html[data-theme] :is(input, select, button.ms-trigger) { color: var(--text1); }
html[data-theme] :is(input, select, button.ms-trigger):not([type="range"]) { background-color: var(--input); }
html[data-theme] input[readonly] { color: var(--gold); background-color: var(--surface-alt); }
html[data-theme] :is(input, select, button.ms-trigger):focus { border-color: var(--gold); box-shadow: 0 0 0 3px var(--gold-tint); }
html[data-theme] input::placeholder { color: var(--text3); opacity: 0.6; }
html[data-theme] select option { background: var(--surface); color: var(--text1); }
html[data-theme] input[type="range"] { background: var(--surface-alt); }
html[data-theme] input[type="range"]::-webkit-slider-thumb { background: var(--gold); border-color: var(--card); box-shadow: 0 0 12px color-mix(in srgb, var(--gold) 55%, transparent); }
html[data-theme] input:disabled, html[data-theme] input.auto-locked { color: var(--blue); background-color: var(--surface-alt); border-color: var(--blue-border) !important; }

/* Level */
html[data-theme] details.setup-group { background: var(--surface); }
html[data-theme] details.setup-group[open] { border-color: color-mix(in srgb, var(--gold) 30%, transparent); }
html[data-theme] details.setup-group[open] summary { background: var(--gold-tint); }
html[data-theme] .section-title::after { background: linear-gradient(90deg, color-mix(in srgb, var(--gold) 45%, transparent), transparent); }
html[data-theme] .sim-label { background: var(--surface); }
html[data-theme] .sim-input-wrap { border-color: var(--blue-border); }
html[data-theme] #boilerInputs .sim-input-wrap input { color: var(--text1); background: var(--input); border-color: var(--blue-border); }
html[data-theme] .sim-unit { color: var(--blue); background: color-mix(in srgb, var(--blue) 10%, transparent); }
html[data-theme] .hero-card { background: var(--surface); }
html[data-theme] .hero-card.critical { background: var(--danger-bg); border-color: var(--danger-border); }
html[data-theme] .hero-card.warning { background: color-mix(in srgb, var(--orange) 12%, transparent); border-color: var(--orange-border); }
html[data-theme] .level-bar { background: var(--surface-alt); }
html[data-theme] .level-fill.boiler { background: linear-gradient(90deg, var(--red), var(--blue) 45%, var(--green)); }
html[data-theme] .result-row { border-bottom-color: var(--border1); }
html[data-theme] .info-box { background: var(--surface); }
html[data-theme] .info-box.warning { color: var(--orange); background: color-mix(in srgb, var(--orange) 12%, transparent); border-color: var(--orange-border); }
html[data-theme] .info-box.critical { color: var(--red); background: var(--danger-bg); border-color: var(--danger-border); }
html[data-theme] .temp-display:not(.warn) { color: var(--text1); }

/* Displacer */
html[data-theme] .container { box-shadow: none; }
html[data-theme] body > .container:has(.content) { box-shadow: var(--shadow-app); border: 1px solid var(--border2); }
html[data-theme] .content .mode-tabs { background: var(--input); }
html[data-theme] .tab:not(.active) { color: var(--text3); }
html[data-theme] :is(.pt-box, .sim-box, .physics-strip, .formula-box, table) { background: var(--surface); border-color: var(--border2); }
html[data-theme] .content .sim-box { background: var(--surface); }
html[data-theme] .sim-box.is-locked { border-color: color-mix(in srgb, var(--gold) 55%, transparent); }
html[data-theme] :is(.pt-note, .quick-hint, .level-label, .physics-strip, .formula-box, label .tag, .namur-txt) { color: var(--text3); }
html[data-theme] .formula-box b { color: var(--text1); }
html[data-theme] .physics-strip b { color: var(--gold); }
html[data-theme] .content .sim-input-wrap { background: var(--input); }
html[data-theme] .content .sim-input-wrap input { color: var(--text1); }
html[data-theme] .content .sim-input-wrap input:disabled { color: var(--gold-soft); }
html[data-theme] :is(.namur-pill, .lock-btn, .btn-sync, .btn-action) { background: var(--input); border-color: var(--border2); }
html[data-theme] :is(.lock-btn, .btn-action) { color: var(--text3); }
html[data-theme] .lock-btn.locked { color: var(--gold); background: var(--gold-tint); border-color: var(--gold); }
html[data-theme] .btn-sync { color: var(--gold); }
html[data-theme] .btn-action.primary { color: var(--gold); background: var(--gold-tint); border-color: color-mix(in srgb, var(--gold) 45%, transparent); }
html[data-theme] .btn-action.danger { color: var(--red); background: var(--danger-bg); border-color: var(--danger-border); }
html[data-theme] .res-box { background: var(--res-bg); border-color: var(--res-border); box-shadow: var(--res-shadow); }
html[data-theme] .res-box.warn { background: color-mix(in srgb, var(--orange) 10%, transparent); border-color: var(--orange); }
html[data-theme] .res-box.fault { background: var(--danger-bg); border-color: var(--red); }
html[data-theme] .result-sub { color: var(--gold); }
html[data-theme] .content .level-bar { border-color: var(--border2); }
html[data-theme] th { background: var(--surface-alt); color: var(--text3); border-bottom-color: var(--border2); }
html[data-theme] td { border-bottom-color: var(--border1); }
html[data-theme] :is(.red, .verdict.under, .error-banner) { color: var(--red); }
html[data-theme] .toggle-off .toggle-track-mini { background: var(--border2); }
html[data-theme] :is(.fluid-lower, .fluid-upper) :is(input, select, button.ms-trigger) { border-color: var(--blue-border); }
html[data-theme] .fluid-upper :is(input, select, button.ms-trigger) { border-color: var(--orange-border); }
html[data-theme] .fluid-lower label { color: var(--blue); }
html[data-theme] .fluid-upper label { color: var(--orange); }

/* Diagram vessel & teks berwarna yang ditulis lewat JavaScript */
html[data-theme] #vesselGrad stop { stop-color: var(--surface-alt); }
html[data-theme] #vesselGrad stop[offset="50%"] { stop-color: var(--surface); }
html[data-theme] .vessel-svg :is(#svgSgU, #svgSgL) { fill: var(--text1); }
html[data-theme] .vessel-svg #ifLine { stroke: var(--text1); }
html[data-theme] .vessel-svg rect[fill="#252a34"] { fill: var(--surface-alt); }
html[data-theme] .vessel-svg [fill="#d4af37"] { fill: var(--gold); }
html[data-theme] .vessel-svg [stroke="#d4af37"] { stroke: var(--gold); }
html[data-theme] [style*="#cbd5e1"] { color: var(--text1) !important; }
html[data-theme] [style*="#8fd3ff"], html[data-theme] [style*="#64a5ff"] { color: var(--blue) !important; }
html[data-theme] [style*="#ffa726"] { color: var(--orange) !important; }
`;

    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    function apply() {
        let name = 'industrial';
        try { name = localStorage.getItem('app_theme') || name; } catch (e) {}
        if (!THEMES.includes(name)) name = 'industrial';
        document.documentElement.setAttribute('data-theme', name);
        const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', bg);
        if (name === 'premium' && !document.getElementById('cinzelFont')) {
            const link = document.createElement('link');
            link.id = 'cinzelFont';
            link.rel = 'stylesheet';
            link.href = 'https://fonts.googleapis.com/css2?family=Cinzel:wght@700&display=swap';
            document.head.appendChild(link);
        }
    }
    apply();
    // Tema diganti di aplikasi utama -> panel ikut berubah tanpa dimuat ulang.
    window.addEventListener('storage', e => { if (e.key === 'app_theme' || e.key === null) apply(); });
    window.addEventListener('pageshow', apply);
})();
