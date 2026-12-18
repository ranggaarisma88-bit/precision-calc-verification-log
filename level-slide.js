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
    
    /* Drag - panel mengikuti jari tanpa transisi, lalu dilepas dengan animasi */
    .lvl-handle, .lvl-bar { user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
    .lvl-handle.grabbing { opacity: 0; transition: none; }
    .lvl-panel.dragging { visibility: visible; transition: none; will-change: transform; }
    .lvl-panel.dragging .lvl-frame { opacity: 1; transition: none; pointer-events: none; }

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
        // Tutup langsung (tanpa menunggu popstate) supaya animasi mulai seketika
        hide();
        if (history.state && history.state.lvlSlide) history.back();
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

    // ===== Gestur geser: panel mengikuti jari secara real-time =====
    const EASE = 'cubic-bezier(.22,1,.36,1)';
    const CLOSED = 1.05;                         // posisi tertutup = 105% lebar panel
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const firstTool = Object.keys(TOOLS)[0];

    // Lepas panel dari posisi drag ke posisi akhir. Durasi menyesuaikan sisa jarak.
    function settle(x, w, toOpen) {
        const total = w * CLOSED;
        const remain = toOpen ? x : total - x;
        const ms = Math.round(180 + 180 * Math.min(1, Math.max(0, remain / total)));
        void panel.offsetWidth; // pastikan posisi drag terakhir sudah ter-render
        panel.style.transition = reduceMotion.matches ? 'none'
            : `transform ${ms}ms ${EASE}, visibility 0s linear ${toOpen ? 0 : ms}ms`;
        panel.classList.remove('dragging');
        panel.style.transform = '';
        setTimeout(() => { panel.style.transition = ''; }, ms + 60);
    }

    // Pembantu drag horizontal. dir: -1 = geser kiri, +1 = geser kanan.
    function makeDrag(el, dir, h) {
        let id = null, sx = 0, sy = 0, active = false, pts = [], raf = 0, lastDx = 0, suppress = false;

        el.addEventListener('pointerdown', e => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            if (id !== null || !h.canStart()) return;
            id = e.pointerId; sx = e.clientX; sy = e.clientY; active = false;
            pts = [{ x: e.clientX, t: e.timeStamp }];
            if (h.prepare) h.prepare();
        });

        el.addEventListener('pointermove', e => {
            if (e.pointerId !== id) return;
            const dx = e.clientX - sx, dy = e.clientY - sy;
            if (!active) {
                if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { id = null; return; }  // scroll vertikal
                if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
                if (dx * dir < 0) { id = null; return; }                                     // arah salah
                active = true;
                try { el.setPointerCapture(id); } catch (err) {}
                h.begin();
            }
            pts.push({ x: e.clientX, t: e.timeStamp });
            while (pts.length > 2 && e.timeStamp - pts[0].t > 100) pts.shift();
            lastDx = dx;
            if (!raf) raf = requestAnimationFrame(() => { raf = 0; h.move(lastDx); });
        });

        function finish(e) {
            if (e.pointerId !== id) return;
            const wasActive = active;
            id = null; active = false;
            if (raf) { cancelAnimationFrame(raf); raf = 0; }
            if (!wasActive) return;
            const a = pts[0], b = pts[pts.length - 1];
            const dt = Math.max(1, b.t - a.t);
            const vel = (b.x - a.x) / dt;            // px per ms
            suppress = true;
            setTimeout(() => { suppress = false; }, 80);
            // pointercancel kadang melaporkan clientX = 0, jadi pakai posisi terakhir yang valid
            h.end(e.type === 'pointerup' ? e.clientX - sx : lastDx, vel);
        }
        el.addEventListener('pointerup', finish);
        el.addEventListener('pointercancel', finish);
        el.addEventListener('lostpointercapture', finish);

        // Cegah klik tak sengaja setelah drag
        el.addEventListener('click', e => {
            if (suppress) { e.stopImmediatePropagation(); e.preventDefault(); suppress = false; }
        }, true);
    }

    // Buka: tarik handle ke kiri
    (function () {
        let w = 0;
        makeDrag(handle, -1, {
            canStart: () => !isOpen(),
            prepare: () => { select(current); },          // muat iframe lebih awal
            begin() {
                w = panel.offsetWidth;
                panel.style.transform = `translateX(${w * CLOSED}px)`;
                panel.classList.add('dragging');
                handle.classList.add('grabbing');
            },
            move(dx) {
                const x = Math.min(w * CLOSED, Math.max(0, w * CLOSED + dx));
                panel.style.transform = `translateX(${x}px)`;
            },
            end(dx, vel) {
                const x = Math.min(w * CLOSED, Math.max(0, w * CLOSED + dx));
                const toOpen = vel < -0.35 || (vel < 0.35 && -dx > Math.min(w * 0.3, 140));
                handle.classList.remove('grabbing');
                if (toOpen) open();
                settle(x, w, toOpen);
            }
        });
    })();

    // Tutup / kembali: tarik bar ke kanan
    (function () {
        let w = 0, simple = false;
        makeDrag(bar, 1, {
            canStart: () => isOpen(),
            begin() {
                w = panel.offsetWidth;
                simple = current !== firstTool;           // di tab kedua: cukup pindah tab
                if (simple) return;
                panel.classList.add('dragging');
            },
            move(dx) {
                if (simple) return;
                panel.style.transform = `translateX(${Math.min(w * CLOSED, Math.max(0, dx))}px)`;
            },
            end(dx, vel) {
                if (simple) { if (dx > 60 || vel > 0.5) goBack(); return; }
                const x = Math.min(w * CLOSED, Math.max(0, dx));
                const toClose = vel > 0.35 || (vel > -0.35 && dx > Math.min(w * 0.3, 140));
                if (toClose) close();
                settle(x, w, !toClose);
            }
        });
    })();

    // Pemanasan: mulai muat iframe saat handle disentuh/di-hover
    ['pointerenter', 'focus'].forEach(ev => handle.addEventListener(ev, () => { if (!isOpen()) select(current); }, { once: true }));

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