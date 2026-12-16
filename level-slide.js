// level-slide.js - Panel geser kanan: Level Compensation & Displacer
// Versi Smooth TANPA transform posisi (aman dari asimetri)
(function () {
    'use strict';

    const TOOLS = {
        level:     { label: 'Level',     src: './level.html',     title: 'Level Compensation' },
        displacer: { label: 'Displacer', src: './displacer.html', title: 'Displacer Correction' }
    };
    const STORE = 'slide_tool';

    // ✨ CSS Smooth - TANPA transform yang menggeser posisi
    const css = `
    /* Handle - Smooth tapi TIDAK mengubah ukuran */
    .lvl-handle { 
        position: fixed; right: 0; top: 50%; transform: translateY(-50%); z-index: 9960; 
        width: 16px; height: 72px; padding: 0; display: flex; align-items: center; justify-content: center; 
        cursor: pointer; touch-action: pan-y;
        background: var(--surface-alt, #21252e); color: var(--gold, #c9a830); 
        border: 1px solid var(--gold, #c9a830); border-right: none;
        border-radius: 12px 0 0 12px; 
        box-shadow: -2px 2px 10px rgba(0,0,0,.3); 
        opacity: .9; 
        transition: opacity .25s, box-shadow .3s ease, background-color .3s ease;
    }
    .lvl-handle::before { content: ""; position: absolute; top: -6px; bottom: -6px; left: -8px; right: 0; }
    .lvl-handle:hover, .lvl-handle:focus-visible { 
        opacity: 1; 
        box-shadow: -4px 4px 15px rgba(201, 168, 48, 0.3);
        background: var(--gold-tint, rgba(201,168,48,.15));
    }
    .lvl-handle.dim { opacity: .25; }
    .lvl-handle.typing { opacity: 0; pointer-events: none; }
    .lvl-handle svg { flex: none; animation: lvlNudge 1.3s ease-in-out 3; }
    @keyframes lvlNudge { 0%,100% { transform: translateX(0); } 50% { transform: translateX(-3px); } }
    
    body.lvl-open .pwa-install-bubble, body.lvl-open .theme-popup, body.lvl-open .flow-popup { visibility:hidden !important; pointer-events:none !important; }
    
    /* Panel - Smooth slide */
    .lvl-panel { 
        position: fixed; top: 0; right: 0; bottom: 0; width: 100%; max-width: 960px; z-index: 10010; 
        overscroll-behavior: contain; display: flex; flex-direction: column;
        background: var(--bg, #0c0d10); box-shadow: -12px 0 40px rgba(0,0,0,.55); 
        transform: translateX(105%); visibility: hidden;
        transition: transform .32s cubic-bezier(.22,1,.36,1), visibility 0s linear .32s; 
    }
    .lvl-panel.show { 
        transform: translateX(0); visibility: visible; 
        transition: transform .32s cubic-bezier(.22,1,.36,1); 
    }
    
    /* Bar - Layout tetap stabil */
    .lvl-bar { 
        display: flex; align-items: center; gap: 10px; padding: calc(8px + env(safe-area-inset-top)) 12px 8px;
        background: var(--card, #15171c); border-bottom: 1px solid var(--border2, #2e333d); touch-action: pan-y; 
    }
    
    /* Back button - Smooth TANPA scale */
    .lvl-back { 
        flex: none; width: 34px; height: 34px; display: flex; align-items: center; justify-content: center; 
        cursor: pointer; border-radius: 50%; 
        background: var(--gold-tint, rgba(201,168,48,.12)); color: var(--gold, #c9a830); 
        border: 1px solid var(--gold, #c9a830);
        transition: background-color .2s ease, color .2s ease, box-shadow .2s ease;
    }
    .lvl-back:hover { 
        background: var(--gold, #c9a830); 
        color: var(--active-text, #0b0c0e); 
        box-shadow: 0 0 10px rgba(201, 168, 48, 0.4);
    }
    .lvl-back:active { opacity: 0.8; }
    
    /* Segment - Smooth TANPA translateY */
    .lvl-seg { 
        flex: 1; max-width: 360px; display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; 
        border-radius: 999px; background: var(--input, #22252d); border: 1px solid var(--border2, #2e333d); 
    }
    .lvl-seg button { 
        padding: 7px 8px; border: 0; border-radius: 999px; background: transparent; color: var(--text3, #969da8);
        display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap;
        font: 800 10.5px/1 system-ui, sans-serif; letter-spacing: .8px; text-transform: uppercase; 
        cursor: pointer; 
        transition: background-color .25s ease, color .25s ease, box-shadow .25s ease;
    }
    .lvl-seg button:hover:not([aria-pressed="true"]) { 
        background: rgba(255, 255, 255, 0.05); 
        color: var(--text1, #e4e6eb); 
    }
    .lvl-seg button[aria-pressed="true"] { 
        background: var(--gold, #c9a830); 
        color: var(--active-text, #0b0c0e); 
        box-shadow: 0 2px 8px rgba(201, 168, 48, 0.3);
    }
    .lvl-seg button:active { opacity: 0.85; }
    
    /* State indicator - Smooth color transition */
    .lvl-state { 
        display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 999px;
        font: 800 8.5px/1 system-ui, sans-serif; letter-spacing: .5px;
        background: rgba(255,255,255,.06); color: var(--text3, #969da8); 
        transition: background-color .3s ease, color .3s ease, box-shadow .3s ease;
    }
    .lvl-state::before { 
        content: ""; width: 5px; height: 5px; border-radius: 50%; 
        background: currentColor; opacity: .6; 
        transition: opacity .3s ease, box-shadow .3s ease;
    }
    .lvl-seg button[aria-pressed="true"] .lvl-state { 
        background: rgba(11,12,14,.85); color: #10e878; 
    }
    .lvl-seg button[aria-pressed="true"] .lvl-state::before { 
        opacity: 1; box-shadow: 0 0 6px #10e878; 
    }
    
    /* Iframe - Smooth fade */
    .lvl-frame { 
        flex: 1; width: 100%; border: 0; background: var(--bg, #0c0d10); 
        opacity: 0; transition: opacity 0.3s ease 0.1s;
    }
    .lvl-panel.show .lvl-frame { opacity: 1; }
    .lvl-frame[hidden] { display: none; opacity: 0; transition: none; }
    
    @media (prefers-reduced-motion: reduce) { 
        .lvl-handle svg { animation: none; } 
        .lvl-panel, .lvl-panel.show, .lvl-frame { transition: none; } 
    }
    @media print { .lvl-handle, .lvl-panel { display: none !important; } }
    `;

    const LEFT = 'M15 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7';
    const chevron = d => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);

    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'lvl-handle';
    handle.setAttribute('aria-label', 'Buka alat Level dan Displacer');
    handle.title = 'Level / Displacer';
    handle.innerHTML = chevron(LEFT);

    const panel = document.createElement('aside');
    panel.className = 'lvl-panel';
    panel.setAttribute('aria-label', 'Level dan Displacer');
    panel.innerHTML =
        '<div class="lvl-bar"><button type="button" class="lvl-back" aria-label="Kembali">' + chevron(RIGHT) +
        '</button><div class="lvl-seg">' +
        Object.keys(TOOLS).map(k => `<button type="button" data-tool="${k}" aria-pressed="false"><span>${TOOLS[k].label}</span><span class="lvl-state">OFF</span></button>`).join('') +
        '</div></div>';

    document.body.append(handle, panel);

    const bar = panel.querySelector('.lvl-bar');
    const back = panel.querySelector('.lvl-back');
    const tabs = panel.querySelectorAll('.lvl-seg button');
    const frames = {};
    let current = 'level';
    try { if (TOOLS[localStorage.getItem(STORE)]) current = localStorage.getItem(STORE); } catch (e) {}

    function select(key) {
        current = key;
        if (!frames[key]) {
            const f = document.createElement('iframe');
            f.className = 'lvl-frame';
            f.dataset.tool = key;
            f.title = TOOLS[key].title;
            f.src = TOOLS[key].src;
            panel.appendChild(f);
            frames[key] = f;
        }
        Object.keys(frames).forEach(k => { frames[k].hidden = k !== key; });
        tabs.forEach(t => {
            const on = t.dataset.tool === key;
            t.setAttribute('aria-pressed', String(on));
            const st = t.querySelector('.lvl-state');
            if (st) st.textContent = on ? 'ON' : 'OFF';
        });
        const atEnd = key !== Object.keys(TOOLS)[0];
        back.innerHTML = chevron(atEnd ? LEFT : RIGHT);
        back.setAttribute('aria-label', atEnd ? 'Kembali ke Level' : 'Kembali ke halaman utama');
        try { localStorage.setItem(STORE, key); } catch (e) {}
    }
    tabs.forEach(t => t.addEventListener('click', () => select(t.dataset.tool)));
    let prevOverflow = '';

    const isOpen = () => panel.classList.contains('show');

    function show() {
        if (isOpen()) return;
        select(current);
        panel.classList.add('show');
        prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        document.body.classList.add('lvl-open');
        handle.style.display = 'none';
    }

    function hide() {
        if (!isOpen()) return;
        panel.classList.remove('show');
        document.body.style.overflow = prevOverflow;
        document.body.classList.remove('lvl-open');
        handle.style.display = '';
        handle.focus({ preventScroll: true });
    }

    function open() {
        if (isOpen()) return;
        if (!(history.state && history.state.lvlSlide)) history.pushState({ lvlSlide: true }, '');
        show();
    }
    function close() {
        if (!isOpen()) return;
        if (history.state && history.state.lvlSlide) history.back();
        else hide();
    }
    window.addEventListener('popstate', e => (e.state && e.state.lvlSlide ? show() : hide()));
    if (history.state && history.state.lvlSlide) history.replaceState(null, '');

    handle.addEventListener('click', open);
    
    function goBack() {
        const keys = Object.keys(TOOLS), i = keys.indexOf(current);
        if (i > 0) select(keys[i - 1]); else close();
    }
    back.addEventListener('click', goBack);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') goBack(); });
    window.addEventListener('message', e => {
        const fromTool = Object.values(frames).some(f => e.source === f.contentWindow);
        if (fromTool && e.data === 'lvl-close') goBack();
    });

    function swipe(el, dir, action) {
        let x = 0, y = 0;
        el.addEventListener('touchstart', e => { x = e.touches[0].clientX; y = e.touches[0].clientY; }, { passive: true });
        el.addEventListener('touchend', e => {
            const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y;
            if (dx * dir > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) action();
        }, { passive: true });
    }
    swipe(handle, -1, open);
    swipe(bar, 1, goBack);

    let dimTimer;
    window.addEventListener('scroll', () => {
        handle.classList.add('dim');
        clearTimeout(dimTimer);
        dimTimer = setTimeout(() => handle.classList.remove('dim'), 700);
    }, { passive: true });
    
    const isField = el => !!el && el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select');
    document.addEventListener('focusin', e => handle.classList.toggle('typing', isField(e.target)));
    document.addEventListener('focusout', () => handle.classList.remove('typing'));
})();