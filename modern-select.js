// modern-select.js - dropdown modern pengganti <select> bawaan browser (Signal Converter)
// Cara kerja: <select> asli TETAP ada (disembunyikan) sebagai sumber nilai, sehingga script.js,
// onchange="..." dan penyimpanan state tidak perlu diubah. Yang tampil: tombol + daftar kustom.
// Pasang dengan menambah atribut data-modern-select pada bagian (section) mana pun.
(function () {
    'use strict';
    if (window.__modernSelect) return;
    window.__modernSelect = true;

    const ROOT = '[data-modern-select]';
    const CSS = `
    select.ms-native { display:none !important; }
    button.ms-trigger { position:relative; display:block; width:100%; text-align:center; cursor:pointer; line-height:normal; }
    button.ms-trigger { background-image:none; }
    button.ms-trigger:disabled { opacity:.5; cursor:not-allowed; }
    .ms-label { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .ms-chev { position:absolute; right:10px; top:50%; margin-top:-6px; width:12px; height:12px; color:var(--text3,#969da8); pointer-events:none; transition:transform .2s ease, color .2s ease; }
    button.ms-trigger:hover .ms-chev, button.ms-trigger.ms-open .ms-chev { color:var(--gold,#c9a830); }
    button.ms-trigger.ms-open { border-color:var(--gold,#c9a830); box-shadow:0 0 0 3px var(--gold-tint,rgba(201,168,48,.12)); }
    button.ms-trigger.ms-open .ms-chev { transform:rotate(180deg); }

    .ms-list { position:fixed; z-index:10005; display:none; box-sizing:border-box; padding:5px; overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch;
        background:var(--card,#15171c); border:1px solid var(--border2,#2e333d); border-radius:14px;
        box-shadow:0 18px 44px rgba(0,0,0,.5), 0 0 0 1px var(--gold-tint,rgba(201,168,48,.12));
        font-family:var(--font-sans,system-ui,-apple-system,'Segoe UI',sans-serif);
        opacity:0; transform:translateY(-6px) scale(.98); transform-origin:top center;
        transition:opacity .14s ease, transform .18s cubic-bezier(.22,1,.36,1); }
    .ms-list.up { transform:translateY(6px) scale(.98); transform-origin:bottom center; }
    .ms-list.open { display:block; }
    .ms-list.show { opacity:1; transform:none; }
    .ms-list::-webkit-scrollbar { width:5px; }
    .ms-list::-webkit-scrollbar-thumb { background:var(--border2,#2e333d); border-radius:3px; }
    .ms-item { position:relative; display:flex; align-items:center; justify-content:center; min-height:38px; padding:8px 30px; border-radius:9px;
        font-size:12.5px; font-weight:600; letter-spacing:.2px; line-height:1.25; text-align:center; color:var(--text1,#f0f2f5);
        cursor:pointer; user-select:none; -webkit-user-select:none; transition:background .12s ease, color .12s ease; }
    .ms-item + .ms-item { margin-top:2px; }
    .ms-item.act { background:var(--surface-alt,#21252e); }
    .ms-item.sel { background:var(--gold-tint,rgba(201,168,48,.12)); color:var(--gold,#c9a830); font-weight:800; }
    .ms-item.dis { opacity:.4; cursor:not-allowed; }
    .ms-item svg { position:absolute; right:10px; width:14px; height:14px; opacity:0; }
    .ms-item.sel svg { opacity:1; }
    .ms-group { padding:8px 10px 4px; font-size:9px; font-weight:800; letter-spacing:1.2px; text-transform:uppercase; color:var(--text3,#969da8); }
    body.lvl-open .ms-list { display:none !important; }
    @media (prefers-reduced-motion:reduce) { .ms-list, .ms-chev { transition:none; } }
    @media print { .ms-list { display:none !important; } }
    `;
    const CHEV = '<svg class="ms-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

    let list = null, cur = null, actIdx = -1, typed = '', typedTimer = 0;
    const insts = new WeakMap();

    function sync(inst) {
        const { sel, btn, label } = inst;
        const o = sel.options[sel.selectedIndex];
        label.textContent = o ? o.textContent.trim() : '';
        btn.disabled = sel.disabled;
        btn.style.display = (sel.hidden || sel.style.display === 'none') ? 'none' : '';
        if (cur === inst) { renderList(); position(); }
    }

    function enhance(sel) {
        if (insts.has(sel) || sel.multiple || sel.size > 1) return;
        if (sel.hidden || sel.style.display === 'none') return;      // select penyimpan state (tidak tampil) dibiarkan
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = sel.className + ' ms-trigger';
        const keep = sel.style.cssText.replace(/display\s*:[^;]*;?/gi, '');
        if (keep) btn.style.cssText = keep;
        btn.setAttribute('aria-haspopup', 'listbox');
        btn.setAttribute('aria-expanded', 'false');
        const lab = sel.id && document.querySelector('label[for="' + sel.id + '"]');
        const name = (lab && lab.textContent.trim()) || sel.getAttribute('aria-label') || sel.title;
        if (name) btn.setAttribute('aria-label', name);
        if (sel.title) btn.title = sel.title;
        btn.innerHTML = '<span class="ms-label"></span>' + CHEV;
        const inst = { sel, btn, label: btn.firstChild };
        insts.set(sel, inst);

        sel.parentNode.insertBefore(btn, sel);
        sel.classList.add('ms-native');
        sel.tabIndex = -1;
        sel.setAttribute('aria-hidden', 'true');

        // script.js mengubah select lewat .value / .selectedIndex -> tombol ikut diperbarui
        ['value', 'selectedIndex'].forEach(k => {
            const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, k);
            Object.defineProperty(sel, k, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); sync(inst); } });
        });
        new MutationObserver(() => sync(inst)).observe(sel, { childList: true, subtree: true, characterData: true,
            attributes: true, attributeFilter: ['disabled', 'hidden', 'style', 'label', 'selected'] });
        sel.addEventListener('change', () => sync(inst));

        btn.addEventListener('click', () => (cur === inst ? close() : open(inst)));
        btn.addEventListener('keydown', e => {
            if (cur) return;                                          // saat terbuka ditangani handler global
            if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); open(inst); }
        });
        if (sel.id) document.querySelectorAll('label[for="' + sel.id + '"]').forEach(l =>
            l.addEventListener('click', e => { e.preventDefault(); btn.focus(); open(inst); }));
        sync(inst);
    }

    function ensureList() {
        if (list) return;
        list = document.createElement('div');
        list.className = 'ms-list';
        list.setAttribute('role', 'listbox');
        document.body.appendChild(list);
        list.addEventListener('mousemove', e => { const it = e.target.closest('.ms-item'); if (it && !it.classList.contains('dis')) setAct(+it.dataset.i, false); });
        list.addEventListener('click', e => { const it = e.target.closest('.ms-item'); if (it) choose(+it.dataset.i); });
    }

    function renderList() {
        const sel = cur.sel;
        list.innerHTML = '';
        let group = null;
        Array.from(sel.options).forEach((o, i) => {
            if (o.hidden) return;
            const g = o.parentNode.tagName === 'OPTGROUP' ? o.parentNode.label : null;
            if (g && g !== group) { const h = document.createElement('div'); h.className = 'ms-group'; h.textContent = g; list.appendChild(h); }
            group = g;
            const it = document.createElement('div');
            it.className = 'ms-item' + (i === sel.selectedIndex ? ' sel' : '') + (o.disabled ? ' dis' : '') + (i === actIdx ? ' act' : '');
            it.setAttribute('role', 'option');
            it.setAttribute('aria-selected', String(i === sel.selectedIndex));
            it.dataset.i = i;
            it.innerHTML = '<span></span>' + TICK;
            it.firstChild.textContent = o.textContent.trim();
            list.appendChild(it);
        });
    }

    function position() {
        const r = cur.btn.getBoundingClientRect(), vw = innerWidth, vh = innerHeight, gap = 6, edge = 8;
        const w = Math.min(Math.max(r.width, 132), vw - edge * 2);        // dropdown sempit tetap punya daftar yang lega
        list.style.width = w + 'px';
        list.style.maxHeight = 'none';
        const natural = list.offsetHeight;
        const below = vh - r.bottom - gap - edge, above = r.top - gap - edge;
        const down = natural <= below || below >= above;
        const maxH = Math.max(110, Math.min(natural, down ? below : above, 340));
        list.style.maxHeight = maxH + 'px';
        const h = Math.min(natural, maxH);
        list.style.top = (down ? r.bottom + gap : r.top - gap - h) + 'px';
        list.style.left = Math.max(edge, Math.min(r.left + (r.width - w) / 2, vw - w - edge)) + 'px';
        list.classList.toggle('up', !down);
    }

    function setAct(i, scroll) {
        actIdx = i;
        list.querySelectorAll('.ms-item').forEach(it => {
            const on = +it.dataset.i === i;
            it.classList.toggle('act', on);
            if (on && scroll) it.scrollIntoView({ block: 'nearest' });
        });
    }

    function open(inst) {
        if (inst.sel.disabled) return;
        if (cur) close();
        ensureList();
        cur = inst;
        actIdx = inst.sel.selectedIndex;
        renderList();
        list.classList.add('open');
        position();
        inst.btn.classList.add('ms-open');
        inst.btn.setAttribute('aria-expanded', 'true');
        requestAnimationFrame(() => list && cur === inst && list.classList.add('show'));
        const s = list.querySelector('.ms-item.sel');
        if (s) list.scrollTop = Math.max(0, s.offsetTop - list.clientHeight / 2 + s.offsetHeight / 2);
    }

    function close() {
        if (!cur) return;
        cur.btn.classList.remove('ms-open');
        cur.btn.setAttribute('aria-expanded', 'false');
        list.classList.remove('show', 'open');
        cur = null;
    }

    function choose(i) {
        const inst = cur, o = inst && inst.sel.options[i];
        if (!o || o.disabled) return;
        const changed = inst.sel.selectedIndex !== i;
        inst.sel.selectedIndex = i;                                    // sync() lewat setter
        close();
        inst.btn.focus({ preventScroll: true });
        if (changed) {                                                 // memicu onchange="..." yang sudah ada
            inst.sel.dispatchEvent(new Event('input', { bubbles: true }));
            inst.sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
    }

    function step(dir) {
        const opts = cur.sel.options;
        let i = actIdx;
        for (let n = 0; n < opts.length; n++) {
            i = (i + dir + opts.length) % opts.length;
            if (!opts[i].disabled && !opts[i].hidden) return setAct(i, true);
        }
    }

    document.addEventListener('pointerdown', e => {
        if (cur && !list.contains(e.target) && !cur.btn.contains(e.target)) close();
    }, true);
    window.addEventListener('keydown', e => {
        if (!cur) return;
        const k = e.key;
        if (k === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); const b = cur.btn; close(); b.focus(); }
        else if (k === 'ArrowDown') { e.preventDefault(); step(1); }
        else if (k === 'ArrowUp') { e.preventDefault(); step(-1); }
        else if (k === 'Home' || k === 'End') {
            e.preventDefault();
            const opts = Array.from(cur.sel.options).map((o, i) => i).filter(i => !cur.sel.options[i].disabled && !cur.sel.options[i].hidden);
            setAct(k === 'Home' ? opts[0] : opts[opts.length - 1], true);
        }
        else if (k === 'Enter' || k === ' ') { e.preventDefault(); choose(actIdx); }
        else if (k === 'Tab') close();
        else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {          // ketik huruf = lompat ke pilihan
            typed += k.toLowerCase();
            clearTimeout(typedTimer); typedTimer = setTimeout(() => (typed = ''), 700);
            const opts = Array.from(cur.sel.options);
            const hit = opts.findIndex(o => !o.disabled && !o.hidden && o.textContent.trim().toLowerCase().startsWith(typed));
            if (hit >= 0) setAct(hit, true);
        }
    }, true);
    window.addEventListener('scroll', e => {
        if (!cur || (list && list.contains(e.target))) return;
        const r = cur.btn.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) close(); else position();
    }, true);
    ['resize', 'orientationchange', 'blur', 'popstate'].forEach(ev => window.addEventListener(ev, close));

    function init() {
        const st = document.createElement('style');
        st.textContent = CSS;
        document.head.appendChild(st);
        const scan = root => root.querySelectorAll('select').forEach(enhance);
        document.querySelectorAll(ROOT).forEach(root => {
            scan(root);
            let queued = false;                                       // gabungkan banyak perubahan DOM jadi satu pemindaian
            new MutationObserver(() => {
                if (queued) return;
                queued = true;
                requestAnimationFrame(() => { queued = false; scan(root); });
            }).observe(root, { childList: true, subtree: true });
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
