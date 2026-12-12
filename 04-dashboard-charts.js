/* ==========================================================
   SESI 4/6 : Charts, Dropdown Option Builders,
              Form Calculation (Expiry & Multi-Point Result) & CRUD
   ========================================================== */

/* ==========================================================
   CHARTS (THEME-AWARE, INTERACTIVE & FILTER-SYNCED)
   ========================================================== */
var _chartThemeKey = null;
var _chartIsMobile = null;
var _chartOutsideTapBound = false;

function bindChartOutsideTap() {
    if (_chartOutsideTapBound) return;
    _chartOutsideTapBound = true;
    document.addEventListener('click', function (e) {
        var c1 = document.getElementById('chartBulan');
        var c2 = document.getElementById('chartWO');
        if (e.target === c1 || e.target === c2) return;
        [chartBulanInstance, chartWOInstance].forEach(function (ch) {
            if (!ch) return;
            var hasActive = ch.getActiveElements && ch.getActiveElements().length > 0;
            var hasTip = ch.tooltip && ch.tooltip.getActiveElements && ch.tooltip.getActiveElements().length > 0;
            if (hasActive || hasTip) {
                try {
                    if (ch.tooltip && ch.tooltip.setActiveElements) ch.tooltip.setActiveElements([], { x: 0, y: 0 });
                    if (ch.setActiveElements) ch.setActiveElements([]);
                    ch.update('none');
                } catch { /* abaikan */ }
            }
        });
    });
}

/* ---------- Helper warna & font untuk chart ---------- */
var CHART_FONT_UI   = '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
var CHART_FONT_MONO = '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace';
var _chartFontApplied = false;

function chartParseColor(color) {
    var c = String(color || '').trim();
    if (c.charAt(0) === '#') {
        var h = c.slice(1);
        if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
        if (/^[0-9a-fA-F]{6}/.test(h)) {
            return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
        }
    }
    var m = c.match(/^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)/i);
    if (m) return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])];
    return [229, 184, 75];
}

function chartMix(color, target, t) {
    var a = chartParseColor(color);
    var k = Math.max(0, Math.min(1, t));
    return 'rgb(' + Math.round(a[0] + (target[0] - a[0]) * k) + ', ' +
        Math.round(a[1] + (target[1] - a[1]) * k) + ', ' +
        Math.round(a[2] + (target[2] - a[2]) * k) + ')';
}
function chartLighten(color, t) { return chartMix(color, [255, 255, 255], t); }
function chartDarken(color, t) { return chartMix(color, [0, 0, 0], t); }

/* Font chart disamakan dengan font aplikasi; digambar ulang sekali setelah font selesai dimuat */
function applyChartFont() {
    if (_chartFontApplied || typeof Chart === 'undefined') return;
    _chartFontApplied = true;
    try { Chart.defaults.font.family = CHART_FONT_UI; } catch { /* abaikan */ }
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () {
            [chartBulanInstance, chartWOInstance].forEach(function (ch) {
                if (ch) { try { ch.update('none'); } catch { /* abaikan */ } }
            });
        });
    }
}

function getChartColors() {
    var cs = getComputedStyle(document.body);
    return {
        surface1: cs.getPropertyValue('--surface-1').trim() || '#181a1f',
        surface3: cs.getPropertyValue('--surface-3').trim() || '#282c34',
        text: cs.getPropertyValue('--text').trim() || '#eef0f4',
        muted: cs.getPropertyValue('--text-muted').trim() || '#8b92a1',
        gold: cs.getPropertyValue('--gold').trim() || '#e5b84b',
        green: cs.getPropertyValue('--green').trim() || '#22c55e',
        border: cs.getPropertyValue('--border').trim() || 'rgba(255,255,255,0.08)'
    };
}

function buildLineAreaGradient(chart, baseColor, topAlpha, midAlpha, lowAlpha) {
    var area = chart.chartArea;
    var top = area ? area.top : 0;
    var bottom = area ? area.bottom : (chart.height || 220);
    var g = chart.ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, colorWithAlpha(baseColor, topAlpha));
    g.addColorStop(0.45, colorWithAlpha(baseColor, midAlpha));
    g.addColorStop(0.85, colorWithAlpha(baseColor, lowAlpha));
    g.addColorStop(1, colorWithAlpha(baseColor, 0));
    return g;
}

/* Garis logam: emas tua di kiri, kilau champagne di tengah, emas penuh di kanan */
function chartMetalStroke(chart, color) {
    var area = chart.chartArea;
    if (!area || !(area.right > area.left)) return color;
    var g = chart.ctx.createLinearGradient(area.left, 0, area.right, 0);
    g.addColorStop(0, chartDarken(color, 0.10));
    g.addColorStop(0.5, chartLighten(color, 0.32));
    g.addColorStop(1, color);
    return g;
}

function updateCharts(prefiltered) {
    if (typeof Chart === 'undefined') return;
    bindChartOutsideTap();
    applyChartFont();

    var sourceData = prefiltered || getFilteredData();
    var themeNow = localStorage.getItem(THEME_KEY) || 'charcoal';
    var isMobile = window.innerWidth <= 900;
    var isTouchUI = isMobile || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var chartEvents = isTouchUI ? ['click'] : ['mousemove', 'mouseout', 'click'];
    var colors = getChartColors();
    var gridColor = colorWithAlpha(colors.muted, 0.11);
    var animDur = prefersReducedMotion() ? 0 : 850;
    var activeExpMonthIdx = getActiveExpMonthIndex();
    var nowMonthIdx = new Date().getMonth();
    /* Kunci rebuild ikut palet warna: Obsidian & Charcoal berbagi nilai tema yang sama
       tetapi warnanya berbeda, jadi nama tema saja tidak cukup. */
    var chartKey = [themeNow, colors.gold, colors.green, colors.surface1, colors.muted].join('|');
    var needsRebuild = (_chartThemeKey !== chartKey) || (_chartIsMobile !== isMobile);
    if (needsRebuild) {
        try { if (chartBulanInstance) { chartBulanInstance.destroy(); chartBulanInstance = null; } } catch { /* abaikan */ }
        try { if (chartWOInstance) { chartWOInstance.destroy(); chartWOInstance = null; } } catch { /* abaikan */ }
        _chartThemeKey = chartKey;
        _chartIsMobile = isMobile;
    }

    var bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var bulanFull = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var perBulanExp = Array(12).fill(0);
    var perBulanCal = Array(12).fill(0);
    sourceData.forEach(function (i) {
        if (i.tglExp) {
            var dExp = parseItemLocalDate(i.tglExp);
            if (dExp) perBulanExp[dExp.getMonth()]++;
        }
        if (i.tglCal) {
            var dCal = parseItemLocalDate(i.tglCal);
            if (dCal) perBulanCal[dCal.getMonth()]++;
        }
    });

    var hasAnyLineData = perBulanExp.some(function (v) { return v > 0; })
        || perBulanCal.some(function (v) { return v > 0; });

    var ctx1 = document.getElementById('chartBulan');
    if (ctx1) {
        try {
            if (chartBulanInstance) {
                chartBulanInstance.data.datasets[0].data = perBulanExp;
                if (chartBulanInstance.data.datasets[1]) {
                    chartBulanInstance.data.datasets[1].data = perBulanCal;
                }
                chartBulanInstance._calData = perBulanCal;
                chartBulanInstance._uiColors = colors;
                chartBulanInstance._activeExpMonthIdx = activeExpMonthIdx;
                chartBulanInstance._nowIdx = nowMonthIdx;
                if (!chartBulanInstance._hadData && hasAnyLineData && animDur > 0) {
                    chartBulanInstance._hadData = true;
                    chartBulanInstance._revealActive = true;
                    chartBulanInstance._reveal = 0;
                }
                chartBulanInstance.update(animDur ? undefined : 'none');
            } else {
                var lineEffectsPlugin = {
                    id: 'lineEffectsPlugin',
                    beforeInit: function (chart) {
                        chart._hadData = hasAnyLineData;
                        chart._revealActive = hasAnyLineData && animDur > 0;
                        chart._reveal = chart._revealActive ? 0 : 1;
                        /* Status awal untuk opsi scriptable (titik, label sumbu) agar benar sejak render pertama */
                        chart._uiColors = colors;
                        chart._activeExpMonthIdx = activeExpMonthIdx;
                        chart._nowIdx = nowMonthIdx;
                    },
                    beforeDatasetsDraw: function (chart) {
                        /* Pita tipis penanda bulan berjalan */
                        var bArea = chart.chartArea;
                        var bScale = chart.scales && chart.scales.x;
                        if (bArea && bScale && typeof chart._nowIdx === 'number') {
                            var bUi = chart._uiColors || colors;
                            var bx = bScale.getPixelForValue(chart._nowIdx);
                            var bHalf = bArea.width / 22;
                            var bl = Math.max(bArea.left, bx - bHalf);
                            var br = Math.min(bArea.right, bx + bHalf);
                            if (isFinite(bl) && isFinite(br) && br > bl) {
                                var bc = chart.ctx;
                                bc.save();
                                var bg = bc.createLinearGradient(0, bArea.top, 0, bArea.bottom);
                                bg.addColorStop(0, colorWithAlpha(bUi.gold, 0));
                                bg.addColorStop(0.4, colorWithAlpha(bUi.gold, 0.07));
                                bg.addColorStop(1, colorWithAlpha(bUi.gold, 0.015));
                                bc.fillStyle = bg;
                                bc.fillRect(bl, bArea.top, br - bl, bArea.height);
                                bc.restore();
                            }
                        }
                        if (chart._revealActive && chart._reveal < 1 && chart.chartArea) {
                            var rArea = chart.chartArea;
                            var rc = chart.ctx;
                            rc.save();
                            rc.beginPath();
                            rc.rect(rArea.left - 8, 0, (rArea.width + 16) * chart._reveal, chart.height);
                            rc.clip();
                            chart._didRevealClip = true;
                        }
                        var active = (chart.tooltip && chart.tooltip.getActiveElements)
                            ? chart.tooltip.getActiveElements()
                            : [];
                        if ((!active || !active.length) && chart.getActiveElements) {
                            active = chart.getActiveElements();
                        }
                        if (!active || !active.length) return;
                        var ptEl = active[0].element;
                        var area = chart.chartArea;
                        if (!ptEl || !area) return;
                        var ui = chart._uiColors || colors;
                        var c = chart.ctx;
                        c.save();
                        var vGrad = c.createLinearGradient(0, area.top, 0, area.bottom);
                        vGrad.addColorStop(0, colorWithAlpha(ui.gold, 0.05));
                        vGrad.addColorStop(0.5, colorWithAlpha(ui.gold, 0.42));
                        vGrad.addColorStop(1, colorWithAlpha(ui.gold, 0.05));
                        c.beginPath();
                        c.setLineDash([3, 3]);
                        c.lineWidth = 1;
                        c.strokeStyle = vGrad;
                        c.moveTo(ptEl.x, area.top);
                        c.lineTo(ptEl.x, area.bottom);
                        c.stroke();
                        c.restore();
                    },
                    beforeDatasetDraw: function (chart, args) {
                        if (args.index === 0) {
                            var ui = chart._uiColors || colors;
                            var c = chart.ctx;
                            c.save();
                            c.shadowColor = colorWithAlpha(ui.gold, 0.5);
                            c.shadowBlur = 12;
                            c.shadowOffsetY = 2;
                            chart._goldShadowActive = true;
                        }
                    },
                    afterDatasetDraw: function (chart, args) {
                        if (args.index === 0 && chart._goldShadowActive) {
                            chart.ctx.restore();
                            chart._goldShadowActive = false;
                        }
                    },
                    afterDatasetsDraw: function (chart) {
                        var ui = chart._uiColors || colors;
                        var activeArr = (chart.tooltip && chart.tooltip.getActiveElements)
                            ? chart.tooltip.getActiveElements()
                            : (chart.getActiveElements ? chart.getActiveElements() : []);
                        var activeMap = {};
                        if (activeArr) {
                            activeArr.forEach(function (item) {
                                activeMap[item.datasetIndex + ':' + item.index] = true;
                            });
                        }
                        var c = chart.ctx;
                        c.save();
                        [0, 1].forEach(function (dsIdx) {
                            if (typeof chart.isDatasetVisible === 'function' && !chart.isDatasetVisible(dsIdx)) return;
                            var meta = chart.getDatasetMeta(dsIdx);
                            var ds = chart.data.datasets[dsIdx];
                            if (!meta || !meta.data || !ds) return;
                            var baseCol = dsIdx === 0 ? ui.gold : ui.green;
                            meta.data.forEach(function (pt, idx) {
                                if (!pt || pt.skip) return;
                                var val = Number(ds.data[idx]) || 0;
                                var isHovered = !!activeMap[dsIdx + ':' + idx];
                                var isFilteredPt = dsIdx === 0 && chart._activeExpMonthIdx === idx;
                                /* Titik diam: cincin tipis hanya untuk seri Due; seri lain baru bersinar saat disorot */
                                var isRestingDue = dsIdx === 0 && val > 0;
                                if (!isHovered && !isFilteredPt && !isRestingDue) return;

                                var strong = isHovered || isFilteredPt;
                                var ptCol = isFilteredPt ? ui.green : baseCol;
                                var baseR = (pt.options && pt.options.radius) ? pt.options.radius : 3.4;
                                var haloR = baseR + (strong ? 6.5 : 3.6);
                                var haloAlpha = strong ? 0.28 : 0.09;

                                c.beginPath();
                                c.arc(pt.x, pt.y, haloR, 0, Math.PI * 2);
                                c.fillStyle = colorWithAlpha(ptCol, haloAlpha);
                                c.fill();

                                if (strong) {
                                    c.beginPath();
                                    c.arc(pt.x, pt.y, baseR + 2.5, 0, Math.PI * 2);
                                    c.strokeStyle = colorWithAlpha(ptCol, 0.55);
                                    c.lineWidth = 1.5;
                                    c.stroke();
                                }
                            });
                        });
                        c.restore();
                        if (chart._didRevealClip) {
                            chart.ctx.restore();
                            chart._didRevealClip = false;
                        }
                    }
                };

                chartBulanInstance = new Chart(ctx1, {
                    type: 'line',
                    data: {
                        labels: bulan,
                        datasets: [{
                            label: 'Due (Exp)',
                            order: 1,
                            data: perBulanExp,
                            borderColor: function (context) {
                                return chartMetalStroke(context.chart, colors.gold);
                            },
                            backgroundColor: function (context) {
                                return buildLineAreaGradient(context.chart, colors.gold, 0.26, 0.12, 0.04);
                            },
                            borderWidth: isMobile ? 2.6 : 3,
                            borderCapStyle: 'round',
                            borderJoinStyle: 'round',
                            /* Titik hollow: isi mengikuti permukaan kartu, tepi emas. Bulan nol tidak diberi titik. */
                            pointRadius: function (context) {
                                if (context.chart._activeExpMonthIdx === context.dataIndex) return isMobile ? 5 : 6;
                                return (Number(context.raw) || 0) > 0 ? (isMobile ? 2.6 : 3.2) : 0;
                            },
                            pointBackgroundColor: function (context) {
                                var ui = context.chart._uiColors || colors;
                                return context.chart._activeExpMonthIdx === context.dataIndex ? ui.green : ui.surface1;
                            },
                            pointBorderColor: function (context) {
                                var ui = context.chart._uiColors || colors;
                                return context.chart._activeExpMonthIdx === context.dataIndex ? ui.text : ui.gold;
                            },
                            pointBorderWidth: function (context) {
                                return context.chart._activeExpMonthIdx === context.dataIndex ? 2 : 1.7;
                            },
                            pointHoverRadius: isTouchUI ? 6 : 7,
                            pointHoverBackgroundColor: colors.gold,
                            pointHoverBorderColor: colors.text,
                            pointHoverBorderWidth: 2,
                            fill: 'origin',
                            tension: 0.4
                        }, {
                            label: 'Calibrated',
                            order: 2,
                            data: perBulanCal,
                            borderColor: colorWithAlpha(colors.green, 0.7),
                            backgroundColor: function (context) {
                                return buildLineAreaGradient(context.chart, colors.green, 0.13, 0.065, 0.025);
                            },
                            borderWidth: isMobile ? 1.3 : 1.6,
                            borderCapStyle: 'round',
                            borderJoinStyle: 'round',
                            pointBackgroundColor: colors.surface1,
                            pointBorderColor: colors.green,
                            pointBorderWidth: 1.4,
                            pointRadius: function (context) {
                                return (Number(context.raw) || 0) > 0 ? (isMobile ? 1.8 : 2.4) : 0;
                            },
                            pointHoverRadius: isTouchUI ? 5.5 : 6.2,
                            pointHoverBackgroundColor: colors.green,
                            pointHoverBorderColor: colors.text,
                            pointHoverBorderWidth: 2,
                            fill: 'origin',
                            tension: 0.4
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        layout: {
                            padding: { top: 8, right: 10, left: 4, bottom: 0 }
                        },
                        events: chartEvents,
                        animation: {
                            duration: animDur,
                            easing: 'easeOutQuart',
                            onProgress: function (anim) {
                                var ch = anim.chart;
                                if (ch && ch._revealActive) {
                                    ch._reveal = anim.numSteps > 1 ? Math.min(1, anim.currentStep / anim.numSteps) : 1;
                                }
                            },
                            onComplete: function (anim) {
                                var ch = anim.chart;
                                if (ch) {
                                    ch._revealActive = false;
                                    ch._reveal = 1;
                                }
                            }
                        },
                        interaction: { mode: 'index', intersect: false },
                        onClick: function (evt) {
                            if (!chartBulanInstance) return;
                            var pts = chartBulanInstance.getElementsAtEventForMode(evt, 'index', { intersect: false }, true);
                            if (pts && pts.length > 0) filterByExpMonthIndex(pts[0].index);
                        },
                        scales: {
                            y: {
                                beginAtZero: true,
                                grace: '10%',
                                border: { display: false },
                                ticks: {
                                    color: colors.muted,
                                    font: { family: CHART_FONT_MONO, size: isMobile ? 9 : 10 },
                                    precision: 0,
                                    maxTicksLimit: 5,
                                    padding: 8
                                },
                                grid: {
                                    color: gridColor,
                                    drawBorder: false,
                                    drawTicks: false,
                                    tickLength: 0,
                                    tickBorderDash: [2, 5]
                                }
                            },
                            x: {
                                border: { display: false },
                                ticks: {
                                    /* Bulan berjalan = emas tebal; bulan yang sedang difilter = hijau tebal */
                                    color: function (context) {
                                        var ch = context.chart;
                                        var ui = ch._uiColors || colors;
                                        var v = (context.tick && typeof context.tick.value === 'number') ? context.tick.value : context.index;
                                        if (v === ch._activeExpMonthIdx) return ui.green;
                                        return v === ch._nowIdx ? ui.gold : ui.muted;
                                    },
                                    font: function (context) {
                                        var ch = context.chart;
                                        var v = (context.tick && typeof context.tick.value === 'number') ? context.tick.value : context.index;
                                        var on = v === ch._nowIdx || v === ch._activeExpMonthIdx;
                                        return { family: CHART_FONT_UI, size: isMobile ? 9 : 10.5, weight: on ? '700' : '500' };
                                    },
                                    maxRotation: 0,
                                    autoSkip: true,
                                    maxTicksLimit: isMobile ? 6 : 12,
                                    padding: 6
                                },
                                grid: { display: false, drawBorder: false }
                            }
                        },
                        plugins: {
                            legend: {
                                display: true,
                                position: 'top',
                                align: 'end',
                                labels: {
                                    color: colors.muted,
                                    font: { size: isMobile ? 9.5 : 10.5, weight: '500' },
                                    padding: isMobile ? 8 : 12,
                                    usePointStyle: true,
                                    boxWidth: 7,
                                    boxHeight: 7,
                                    generateLabels: function (chart) {
                                        return (chart.data.datasets || []).map(function (ds, idx) {
                                            var sum = (ds.data || []).reduce(function (a, b) { return a + (Number(b) || 0); }, 0);
                                            var isHidden = typeof chart.isDatasetVisible === 'function' ? !chart.isDatasetVisible(idx) : false;
                                            return {
                                                text: ds.label + ' (' + sum + ')',
                                                color: colors.muted,
                                                fontColor: colors.muted,
                                                fillStyle: idx === 0 ? colors.gold : colors.green,
                                                strokeStyle: idx === 0 ? colors.gold : colors.green,
                                                lineWidth: 1.5,
                                                hidden: isHidden,
                                                datasetIndex: idx,
                                                pointStyle: 'circle'
                                            };
                                        });
                                    }
                                }
                            },
                            tooltip: {
                                events: chartEvents,
                                backgroundColor: colorWithAlpha(colors.surface1, 0.97),
                                titleColor: colors.gold,
                                titleFont: { size: 11.5, weight: '700' },
                                bodyColor: colors.text,
                                bodyFont: { size: 11.5, weight: '600' },
                                footerColor: colors.muted,
                                footerFont: { size: 10, weight: '500' },
                                borderColor: colorWithAlpha(colors.gold, 0.38),
                                borderWidth: 1,
                                cornerRadius: 10,
                                padding: { top: 9, right: 12, bottom: 9, left: 12 },
                                titleMarginBottom: 6,
                                bodySpacing: 5,
                                footerMarginTop: 8,
                                caretSize: 5,
                                caretPadding: 8,
                                boxPadding: 5,
                                usePointStyle: true,
                                displayColors: true,
                                callbacks: {
                                    title: function (items) {
                                        if (!items || !items.length) return '';
                                        var idx = items[0].dataIndex;
                                        return bulanFull[idx] || items[0].label;
                                    },
                                    label: function (context) {
                                        return ' ' + context.dataset.label + ': ' + context.parsed.y + ' Inst';
                                    },
                                    labelColor: function (context) {
                                        var col = context.datasetIndex === 0 ? colors.gold : colors.green;
                                        return { borderColor: col, backgroundColor: col, borderWidth: 0 };
                                    },
                                    footer: function () {
                                        return 'Tap/click point to filter Due (Exp) month';
                                    }
                                }
                            }
                        }
                    },
                    plugins: [lineEffectsPlugin]
                });
                chartBulanInstance._calData = perBulanCal;
                chartBulanInstance._uiColors = colors;
                chartBulanInstance._activeExpMonthIdx = activeExpMonthIdx;
                chartBulanInstance._nowIdx = nowMonthIdx;
            }
        } catch (e) { console.error('Line chart error:', e); }
    }

    var pr = 0, un = 0;
    sourceData.forEach(function (i) { if (hasCalWO(i)) pr++; else un++; });
    var totalWO = pr + un;
    var pctWO = totalWO > 0 ? Math.round((pr / totalWO) * 100) : 0;
    /* Ujung cincin dibulatkan hanya bila busur emas cukup panjang untuk dua ujung bulat (>= 5%)
       dan bukan lingkaran penuh; di luar itu ujung dibiarkan lurus agar bentuknya selalu bersih. */
    var ringFrac = totalWO > 0 ? pr / totalWO : 0;
    var ringRadius = (ringFrac >= 0.05 && ringFrac < 0.995) ? 7 : 0;

    var ctx2 = document.getElementById('chartWO');
    if (ctx2) {
        try {
            if (chartWOInstance) {
                chartWOInstance.data.datasets[0].data = [pr, un];
                chartWOInstance.data.datasets[0].borderRadius = ringRadius;
                chartWOInstance._pctWO = pctWO;
                chartWOInstance._uiColors = colors;
                if (chartWOInstance.config && chartWOInstance.config.options && chartWOInstance.config.options.plugins && chartWOInstance.config.options.plugins.centerText) {
                    chartWOInstance.config.options.plugins.centerText.pct = pctWO;
                }
                if (chartWOInstance.options && chartWOInstance.options.plugins && chartWOInstance.options.plugins.centerText) {
                    chartWOInstance.options.plugins.centerText.pct = pctWO;
                }
                chartWOInstance.update(animDur ? undefined : 'none');
            } else {
                /* Segmen "With WO": gradien kerucut (conic) logam sepanjang busur; sisanya transparan
                   karena jalur (track) digambar terpisah di bawahnya. */
                var arcFill = function (context) {
                    var chart = context.chart;
                    var ui = chart._uiColors || colors;
                    if (context.dataIndex !== 0) return 'rgba(0, 0, 0, 0)';
                    var area = chart.chartArea;
                    if (!area) return ui.gold;
                    var vals = chart.data.datasets[0].data;
                    var v0 = Number(vals[0]) || 0;
                    var tot = v0 + (Number(vals[1]) || 0);
                    var frac = tot > 0 ? Math.min(1, Math.max(0.02, v0 / tot)) : 1;
                    var cx = (area.left + area.right) / 2;
                    var cy = (area.top + area.bottom) / 2;
                    var cc = chart.ctx;
                    try {
                        if (typeof cc.createConicGradient === 'function' && isFinite(cx) && isFinite(cy)) {
                            var cg = cc.createConicGradient(-Math.PI / 2, cx, cy);
                            if (frac >= 0.985) {
                                /* Lingkaran hampir/tepat penuh: warna awal = warna akhir agar tidak ada sambungan di jam 12 */
                                cg.addColorStop(0, ui.gold);
                                cg.addColorStop(0.5, chartLighten(ui.gold, 0.30));
                                cg.addColorStop(1, ui.gold);
                            } else {
                                cg.addColorStop(0, chartDarken(ui.gold, 0.12));
                                cg.addColorStop(frac * 0.55, chartLighten(ui.gold, 0.30));
                                cg.addColorStop(frac, ui.gold);
                                cg.addColorStop(1, ui.gold);
                            }
                            return cg;
                        }
                    } catch { /* gunakan cadangan di bawah */ }
                    var lg = cc.createLinearGradient(area.left, area.top, area.right, area.bottom);
                    lg.addColorStop(0, chartLighten(ui.gold, 0.28));
                    lg.addColorStop(1, chartDarken(ui.gold, 0.12));
                    return lg;
                };

                var ringPlugin = {
                    id: 'ringPlugin',
                    beforeInit: function (chart) { chart._uiColors = colors; },
                    /* Jalur cincin penuh di bawah segmen emas */
                    beforeDatasetsDraw: function (chart) {
                        var ui = chart._uiColors || colors;
                        var meta = chart.getDatasetMeta(0);
                        var arc = meta && meta.data && meta.data[0];
                        if (!arc) return;
                        var g = arc.getProps(['x', 'y', 'innerRadius', 'outerRadius']);
                        if (!isFinite(g.x) || !isFinite(g.y) || !(g.outerRadius > 0) || !(g.innerRadius >= 0)) return;
                        var c = chart.ctx;
                        c.save();
                        c.beginPath();
                        c.arc(g.x, g.y, g.outerRadius, 0, Math.PI * 2, false);
                        c.arc(g.x, g.y, g.innerRadius, 0, Math.PI * 2, true);
                        c.closePath();
                        c.fillStyle = colorWithAlpha(ui.muted, 0.15);
                        c.fill();
                        c.restore();
                    },
                    /* Cahaya halus di sekeliling busur emas (segmen kedua transparan sehingga tidak ikut bersinar) */
                    beforeDatasetDraw: function (chart, args) {
                        if (args.index !== 0) return;
                        var ui = chart._uiColors || colors;
                        var c = chart.ctx;
                        c.save();
                        c.shadowColor = colorWithAlpha(ui.gold, 0.42);
                        c.shadowBlur = 14 * (chart.currentDevicePixelRatio || 1);
                        chart._ringGlowActive = true;
                    },
                    afterDatasetDraw: function (chart, args) {
                        if (args.index === 0 && chart._ringGlowActive) {
                            chart.ctx.restore();
                            chart._ringGlowActive = false;
                        }
                    }
                };

                var centerTextPlugin = {
                    id: 'centerTextPlugin',
                    afterDraw: function (chart) {
                        var ui = chart._uiColors || colors;
                        var c = chart.ctx;
                        var area = chart.chartArea;
                        var cx = area ? (area.left + area.right) / 2 : chart.width / 2;
                        var cy = area ? (area.top + area.bottom) / 2 : chart.height / 2;
                        var d = chart.data.datasets[0].data;
                        var a0 = Number(d[0]) || 0;
                        var a1 = Number(d[1]) || 0;
                        var tot = a0 + a1;
                        var pctCfg = chart.options && chart.options.plugins && chart.options.plugins.centerText;
                        var pctVal = typeof chart._pctWO === 'number'
                            ? chart._pctWO
                            : (pctCfg && typeof pctCfg.pct === 'number' ? pctCfg.pct : 0);
                        var act = chart.getActiveElements ? chart.getActiveElements() : [];
                        var hi = (act && act.length) ? act[0].index : -1;

                        /* Teks tengah: ringkasan persen; saat segmen disorot, tampilkan jumlah segmen itu */
                        var big, unit = '', label, sub, labelCol = ui.gold;
                        if (hi === 0 || hi === 1) {
                            var hv = hi === 0 ? a0 : a1;
                            big = String(hv);
                            label = hi === 0 ? 'WITH WO' : 'NO WO';
                            labelCol = hi === 0 ? ui.gold : ui.muted;
                            sub = (tot > 0 ? Math.round((hv / tot) * 100) : 0) + '% of ' + tot;
                        } else {
                            big = String(Math.round(pctVal));
                            unit = '%';
                            label = 'WITH WO';
                            sub = a0 + ' of ' + tot + ' Inst';
                        }

                        var bigPx = isMobile ? 24 : 28;
                        var unitPx = isMobile ? 12 : 14;
                        var holeR = area ? Math.min(area.right - area.left, area.bottom - area.top) / 2 * 0.8 : 60;
                        c.save();
                        c.textBaseline = 'middle';
                        c.textAlign = 'left';
                        c.font = '800 ' + bigPx + 'px ' + CHART_FONT_UI;
                        var wBig = c.measureText(big).width;
                        c.font = '700 ' + unitPx + 'px ' + CHART_FONT_UI;
                        var wUnit = unit ? c.measureText(unit).width + 1 : 0;
                        var x0 = cx - (wBig + wUnit) / 2;
                        var yBig = cy - (holeR < 46 ? 4 : 9);

                        c.font = '800 ' + bigPx + 'px ' + CHART_FONT_UI;
                        c.fillStyle = ui.text;
                        c.fillText(big, x0, yBig);
                        if (unit) {
                            c.font = '700 ' + unitPx + 'px ' + CHART_FONT_UI;
                            c.fillStyle = ui.muted;
                            c.fillText(unit, x0 + wBig + 1, yBig - bigPx * 0.17);
                        }

                        c.textAlign = 'center';
                        if ('letterSpacing' in c) c.letterSpacing = '1.4px';
                        c.font = '700 9.5px ' + CHART_FONT_UI;
                        c.fillStyle = labelCol;
                        c.fillText(label, cx, yBig + bigPx * 0.62 + 4);
                        if (holeR >= 46) {
                            if ('letterSpacing' in c) c.letterSpacing = '0.3px';
                            c.font = '600 10px ' + CHART_FONT_UI;
                            c.fillStyle = ui.muted;
                            c.fillText(sub, cx, yBig + bigPx * 0.62 + 19);
                        }
                        c.restore();
                    }
                };
                chartWOInstance = new Chart(ctx2, {
                    type: 'doughnut',
                    data: {
                        labels: ['With WO', 'Without WO'],
                        datasets: [{
                            data: [pr, un],
                            backgroundColor: arcFill,
                            hoverBackgroundColor: arcFill,
                            borderWidth: 0,
                            hoverBorderWidth: 0,
                            borderRadius: ringRadius,
                            hoverOffset: isTouchUI ? 0 : 4
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        events: chartEvents,
                        cutout: '80%',
                        animation: {
                            animateScale: !prefersReducedMotion(),
                            animateRotate: !prefersReducedMotion(),
                            duration: animDur
                        },
                        plugins: {
                            centerText: { pct: pctWO },
                            tooltip: { enabled: false },
                            legend: {
                                position: 'bottom',
                                labels: {
                                    color: colors.muted,
                                    font: { size: isMobile ? 10 : 11, weight: '500' },
                                    padding: 12,
                                    usePointStyle: true,
                                    boxWidth: 7,
                                    boxHeight: 7,
                                    generateLabels: function (chart) {
                                        var data = chart.data;
                                        if (data.labels.length && data.datasets.length) {
                                            return data.labels.map(function (label, idx) {
                                                var meta = chart.getDatasetMeta(0);
                                                var ds = data.datasets[0];
                                                var arc = meta.data[idx];
                                                var isHidden = typeof chart.getDataVisibility === 'function'
                                                    ? !chart.getDataVisibility(idx)
                                                    : !!(arc && arc.hidden);
                                                var swatch = idx === 0 ? colors.gold : colorWithAlpha(colors.muted, 0.4);
                                                return {
                                                    text: label + ' (' + ds.data[idx] + ')',
                                                    color: colors.muted,
                                                    fontColor: colors.muted,
                                                    fillStyle: swatch,
                                                    strokeStyle: swatch,
                                                    lineWidth: 1,
                                                    hidden: isNaN(ds.data[idx]) || isHidden,
                                                    index: idx,
                                                    pointStyle: 'circle'
                                                };
                                            });
                                        }
                                        return [];
                                    }
                                }
                            }
                        }
                    },
                    plugins: [ringPlugin, centerTextPlugin]
                });
                chartWOInstance._pctWO = pctWO;
                chartWOInstance._uiColors = colors;
            }
        } catch (e) { console.error('Donut chart error:', e); }
    }
}

/* ==========================================================
   FILTER & DROPDOWN OPTION BUILDERS
   ========================================================== */
function updateFilterOptions() {
    var blSet = new Set(), expSet = new Set(), thSet = new Set();
    allData.forEach(function (i) {
        if (i.tglCal) {
            var d = parseItemLocalDate(i.tglCal);
            if (d) {
                thSet.add(d.getFullYear().toString());
                blSet.add(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
            }
        }
        if (i.tglExp) {
            var de = parseItemLocalDate(i.tglExp);
            if (de) expSet.add(de.getFullYear() + '-' + String(de.getMonth() + 1).padStart(2, '0'));
        }
    });
    var bl = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    var s = document.getElementById('fBulanCal');
    if (s) {
        var currentBulan = s.value;
        s.innerHTML = '<option value="">Cal Month</option>';
        Array.from(blSet).sort().reverse().forEach(function (v) {
            var p = v.split('-');
            s.innerHTML += '<option value="' + v + '">' + bl[parseInt(p[1], 10) - 1] + ' ' + p[0] + '</option>';
        });
        s.value = currentBulan;
    }

    var expSel = document.getElementById('fBulanExp');
    if (expSel) {
        var currentExp = expSel.value;
        expSel.innerHTML = '<option value="">Exp Month</option>';
        Array.from(expSet).sort().forEach(function (v) {
            var p = v.split('-');
            expSel.innerHTML += '<option value="' + v + '">' + bl[parseInt(p[1], 10) - 1] + ' ' + p[0] + '</option>';
        });
        if (currentExp && currentExp.indexOf('m:') === 0) {
            var mIdx = parseInt(currentExp.slice(2), 10) - 1;
            if (mIdx >= 0 && mIdx <= 11) {
                var dyn = document.createElement('option');
                dyn.value = currentExp;
                dyn.textContent = bl[mIdx] + ' (All Years)';
                expSel.appendChild(dyn);
            }
        }
        expSel.value = currentExp;
    }

    var sTh = document.getElementById('fTahun');
    if (sTh) {
        var currentTahun = sTh.value;
        sTh.innerHTML = '<option value="">All Years</option>';
        Array.from(thSet).sort().reverse().forEach(function (v) {
            sTh.innerHTML += '<option value="' + v + '">' + v + '</option>';
        });
        sTh.value = currentTahun;
    }
}

function loadDropdownOptions() {
    var deptSet = new Set(), secSet = new Set();
    allData.forEach(function (i) {
        if (i.deptPlant) deptSet.add(i.deptPlant);
        if (i.section) secSet.add(i.section);
    });
    var deptSel = document.getElementById('mDeptPlantSelect');
    if (deptSel) {
        deptSel.innerHTML = '<option value="">-- Select or type below --</option>';
        Array.from(deptSet).sort().forEach(function (v) {
            deptSel.innerHTML += '<option value="' + escHTML(v) + '">' + escHTML(v) + '</option>';
        });
    }
    var secSel = document.getElementById('mSectionSelect');
    if (secSel) {
        secSel.innerHTML = '<option value="">-- Select or type below --</option>';
        Array.from(secSet).sort().forEach(function (v) {
            secSel.innerHTML += '<option value="' + escHTML(v) + '">' + escHTML(v) + '</option>';
        });
    }
}

function renderMobileList(listId, filterKey, dataArray, emptyMsg) {
    var list = document.getElementById(listId);
    if (!list) return;
    if (!dataArray || dataArray.length === 0) {
        list.innerHTML = '<div style="color:var(--text-muted);font-size:11.5px;padding:10px;text-align:center;font-style:italic">' + escHTML(emptyMsg) + '</div>';
        return;
    }
    var html = '';
    dataArray.forEach(function (v) {
        var isChecked = (filterCheckboxes[filterKey] && filterCheckboxes[filterKey][v]) ? 'checked' : '';
        html += '<label class="multi-cb">'
            + '<input type="checkbox" data-filter-mob="' + filterKey + '" data-val="' + escHTML(v) + '" ' + isChecked + '>'
            + '<span>' + escHTML(v) + '</span>'
            + '</label>';
    });
    list.innerHTML = html;
}

function loadMobileDeptOptions() {
    var deptSet = new Set();
    allData.forEach(function (i) { if (i.deptPlant) deptSet.add(i.deptPlant); });
    renderMobileList('mobileDeptList', 'fDeptPlant', Array.from(deptSet).sort(), 'No Dept/Plant data');
}

function loadMobileSectionOptions() {
    renderMobileList('mobileSectionList', 'fSection', getAvailableSections(), 'No sections for selected Dept');
}

function loadMobileSiteOptions() {
    var siteSet = new Set();
    allData.forEach(function (i) { if (i.site) siteSet.add(i.site); });
    renderMobileList('mobileSiteList', 'fSite', Array.from(siteSet).sort(), 'No Site data');
}

/* ==========================================================
   FORM & CRUD
   ========================================================== */
function isiDeptPlant() {
    var v = fVal('mDeptPlantSelect');
    if (v) setFVal('mDeptPlant', v);
}

function isiSection() {
    var v = fVal('mSectionSelect');
    if (v) setFVal('mSection', v);
}

function isiRemarks() {
    var quick = fVal('mKetQuick');
    var input = document.getElementById('mKet');
    if (!input) return;
    if (quick === 'Custom...') { input.value = ''; input.focus(); }
    else if (quick !== '') { input.value = quick; }
}

function validateCalDateField(showError) {
    var inp = document.getElementById('mTglCal');
    var err = document.getElementById('mTglCalErr');
    if (!inp) return true;
    var raw = inp.value.trim();
    if (!raw) { if (err) err.textContent = ''; return true; }
    var parsed = parseDate(raw);
    if (!parsed) {
        if (showError && err) err.textContent = 'Invalid date format. Use DD/MM/YYYY.';
        return false;
    }
    if (err) err.textContent = '';
    return true;
}

function computeExpiry(oldItem, tglCal, period) {
    if (oldItem && parseDate(oldItem.tglCal) === tglCal && (!tglCal || getPeriod(oldItem) === period)) {
        var stored = parseDate(oldItem.tglExp);
        if (stored) return stored;
    }
    var d = ymdToLocalDate(tglCal);
    return d ? localDateToYMD(addMonthsClamped(d, period)) : '';
}

function hitungExpired() {
    var raw = fVal('mTglCal').trim();
    var c = parseDate(raw);
    var p = parseInt(fVal('mPeriod'), 10);
    if ((raw && !c) || !p) { setFVal('mTglExp', ''); return; }
    var eid = fVal('editId');
    var oldItem = eid ? allData.find(function (x) { return x.id === eid; }) : null;
    setFVal('mTglExp', ymdToDMY(computeExpiry(oldItem, c, p)));
}

function readRangeFromForm() {
    var minEl = document.getElementById('mCalRangeMin');
    var maxEl = document.getElementById('mCalRangeMax');
    if (minEl || maxEl) {
        return formatCalRangeText(minEl ? minEl.value : '', maxEl ? maxEl.value : '');
    }
    return sanitizeInput(fVal('mCalRange'));
}

function getFormRangeBounds() {
    var minEl = document.getElementById('mCalRangeMin');
    var maxEl = document.getElementById('mCalRangeMax');
    var minRaw, maxRaw;
    if (minEl || maxEl) {
        minRaw = minEl ? minEl.value : '';
        maxRaw = maxEl ? maxEl.value : '';
    } else {
        var parsed = parseCalRangeText(fVal('mCalRange'));
        minRaw = parsed.min;
        maxRaw = parsed.max;
    }
    var min = parseNumInput(minRaw);
    var max = parseNumInput(maxRaw);
    var valid = !isNaN(min) && !isNaN(max) && max !== min;
    return { min: min, max: max, span: valid ? (max - min) : 0, valid: valid };
}

function setCalResultSwitch(isOn, focusInput) {
    var btn = document.getElementById('btnToggleCalResult');
    var panel = document.getElementById('calResPanel');
    var hdr = document.getElementById('calSwitchHdr');
    var badge = document.getElementById('calSwitchStatus');
    var on = !!isOn;
    if (btn) {
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    if (panel) panel.style.display = on ? 'block' : 'none';
    if (hdr) hdr.classList.toggle('is-collapsed', !on);
    if (badge && !on) {
        badge.textContent = 'OFF';
        badge.className = 'cal-switch-badge';
    } else if (on) {
        updateCalPointsCalc();
        if (focusInput) {
            var rEl = document.getElementById('mCalRangeMin') || document.getElementById('mCalRange');
            if (rEl) setTimeout(function () { try { rEl.focus(); } catch { /* abaikan */ } }, 40);
        }
    }
}

function addCalPointRowHTML(pt) {
    var p = pt || {};
    var inpAuto = p._inpAuto ? ' data-auto="1"' : '';
    var tgtAuto = p._tgtAuto ? ' data-auto="1"' : '';
    return '<tr>'
        + '<td><input type="text" data-cfield="inp"' + inpAuto + ' value="' + escHTML(strVal(p.inp)) + '" placeholder="%" autocomplete="off"></td>'
        + '<td><input type="text" data-cfield="target"' + tgtAuto + ' value="' + escHTML(strVal(p.target)) + '" placeholder="Target" inputmode="decimal" autocomplete="off"></td>'
        + '<td><input type="text" data-cfield="actual" value="' + escHTML(strVal(p.actual)) + '" placeholder="Actual" inputmode="decimal" autocomplete="off"></td>'
        + '<td class="v-err-cell">-</td>'
        + '<td class="v-st-cell">-</td>'
        + '<td><button type="button" class="btn-verif-del-row" title="Remove point">&times;</button></td>'
        + '</tr>';
}

function refreshCalPointPlaceholders() {
    var rows = document.querySelectorAll('#calPtsBody tr');
    var total = rows.length;
    var bounds = getFormRangeBounds();
    rows.forEach(function (tr, idx) {
        var inpEl = tr.querySelector('[data-cfield="inp"]');
        var tgtEl = tr.querySelector('[data-cfield="target"]');
        var ratio = total > 1 ? (idx / (total - 1)) : 0;
        if (inpEl) {
            inpEl.placeholder = total > 0 ? (fmtNum(parseFloat((ratio * 100).toFixed(2))) + '%') : '%';
        }
        if (tgtEl) {
            if (bounds.valid && total > 0) {
                tgtEl.placeholder = fmtNum(parseFloat((bounds.min + ratio * bounds.span).toFixed(4)));
            } else {
                tgtEl.placeholder = 'Target';
            }
        }
    });
}

function syncCalPointsLinear(source, targetTr) {
    var bounds = getFormRangeBounds();

    function applyRow(tr) {
        if (!tr) return;
        var inpEl = tr.querySelector('[data-cfield="inp"]');
        var tgtEl = tr.querySelector('[data-cfield="target"]');
        if (!inpEl || !tgtEl) return;

        if (source === 'target') {
            delete tgtEl.dataset.auto;
            var tRaw = tgtEl.value.trim();
            if (!tRaw) {
                if (inpEl.dataset.auto === '1') {
                    inpEl.value = '';
                    delete inpEl.dataset.auto;
                }
                return;
            }
            if (bounds.valid && (inpEl.value.trim() === '' || inpEl.dataset.auto === '1')) {
                var tNum = parseNumInput(tRaw);
                if (!isNaN(tNum)) {
                    var pct = ((tNum - bounds.min) / bounds.span) * 100;
                    inpEl.value = fmtNum(parseFloat(pct.toFixed(2))) + '%';
                    inpEl.dataset.auto = '1';
                }
            }
        } else if (source === 'inp') {
            delete inpEl.dataset.auto;
            var iRaw = inpEl.value.trim();
            if (!iRaw) {
                if (tgtEl.dataset.auto === '1') {
                    tgtEl.value = '';
                    delete tgtEl.dataset.auto;
                }
                return;
            }
            if (bounds.valid && (tgtEl.value.trim() === '' || tgtEl.dataset.auto === '1')) {
                var pctVal = parsePctInput(iRaw);
                if (!isNaN(pctVal)) {
                    var tVal = bounds.min + (pctVal / 100) * bounds.span;
                    tgtEl.value = fmtNum(parseFloat(tVal.toFixed(4)));
                    tgtEl.dataset.auto = '1';
                }
            }
        } else if (source === 'range') {
            if (!bounds.valid) return;
            var tCur = tgtEl.value.trim();
            var iCur = inpEl.value.trim();
            var tIsAuto = tgtEl.dataset.auto === '1';
            var iIsAuto = inpEl.dataset.auto === '1';

            if (tCur !== '' && !tIsAuto && (iCur === '' || iIsAuto)) {
                var tn = parseNumInput(tCur);
                if (!isNaN(tn)) {
                    var p2 = ((tn - bounds.min) / bounds.span) * 100;
                    inpEl.value = fmtNum(parseFloat(p2.toFixed(2))) + '%';
                    inpEl.dataset.auto = '1';
                }
            } else if (iCur !== '' && (tCur === '' || tIsAuto)) {
                var pv = parsePctInput(iCur);
                if (!isNaN(pv)) {
                    var tv = bounds.min + (pv / 100) * bounds.span;
                    tgtEl.value = fmtNum(parseFloat(tv.toFixed(4)));
                    tgtEl.dataset.auto = '1';
                }
            }
        }
    }

    if (source === 'range') {
        document.querySelectorAll('#calPtsBody tr').forEach(applyRow);
    } else if (targetTr) {
        applyRow(targetTr);
    }
}

function applyLinearPreset(count) {
    var bounds = getFormRangeBounds();
    var minEl = document.getElementById('mCalRangeMin');
    var maxEl = document.getElementById('mCalRangeMax');
    var hasPartialRange = !!(minEl && maxEl && (minEl.value.trim() || maxEl.value.trim()));

    if (!bounds.valid && !hasPartialRange && minEl && maxEl) {
        minEl.value = '4';
        maxEl.value = '20';
        if (!fVal('mCalUnit').trim()) setFVal('mCalUnit', 'mA');
        bounds = getFormRangeBounds();
    }

    var pts = [];
    for (var i = 0; i < count; i++) {
        var ratio = count > 1 ? (i / (count - 1)) : 0;
        var pctStr = fmtNum(parseFloat((ratio * 100).toFixed(2))) + '%';
        var tgtStr = bounds.valid ? fmtNum(parseFloat((bounds.min + ratio * bounds.span).toFixed(4))) : '';
        pts.push({ inp: pctStr, target: tgtStr, actual: '', _inpAuto: true, _tgtAuto: true });
    }
    var tb = document.getElementById('calPtsBody');
    if (tb) {
        tb.innerHTML = pts.map(addCalPointRowHTML).join('');
        updateCalPointsCalc();
    }
}

function readCalPointsFromForm() {
    var pts = [];
    document.querySelectorAll('#calPtsBody tr').forEach(function (tr) {
        var inp = tr.querySelector('[data-cfield="inp"]').value.trim();
        var target = tr.querySelector('[data-cfield="target"]').value.trim();
        var actual = tr.querySelector('[data-cfield="actual"]').value.trim();
        if (inp || target || actual) pts.push({ inp: inp, target: target, actual: actual });
    });
    return {
        calRange: readRangeFromForm(),
        calUnit: sanitizeInput(fVal('mCalUnit')),
        tolerance: sanitizeInput(fVal('mTolerance')),
        calPoints: pts
    };
}

function updateCalPointsCalc() {
    refreshCalPointPlaceholders();
    var formCal = readCalPointsFromForm();
    var allRows = document.querySelectorAll('#calPtsBody tr');
    var rowStates = [];
    allRows.forEach(function (tr) {
        var inp = tr.querySelector('[data-cfield="inp"]').value.trim();
        var target = tr.querySelector('[data-cfield="target"]').value.trim();
        var actual = tr.querySelector('[data-cfield="actual"]').value.trim();
        rowStates.push({ tr: tr, has: !!(inp || target || actual) });
    });

    var res = computeCalResult(formCal);
    var idx = 0;
    rowStates.forEach(function (r) {
        var errCell = r.tr.querySelector('.v-err-cell');
        var stCell = r.tr.querySelector('.v-st-cell');
        if (!r.has) {
            errCell.textContent = '-'; errCell.className = 'v-err-cell';
            stCell.textContent = '-'; stCell.className = 'v-st-cell';
            return;
        }
        var cp = res.points[idx++];
        errCell.textContent = cp ? cp.errText : '-';
        errCell.className = 'v-err-cell ' + (cp ? cp.stCls : '');
        stCell.textContent = cp ? cp.stText : '-';
        stCell.className = 'v-st-cell ' + (cp ? cp.stCls : '');
    });

    var maxEl = document.getElementById('vsMaxErr');
    var tolEl = document.getElementById('vsTol');
    var resEl = document.getElementById('vsResult');
    if (maxEl) maxEl.textContent = res.maxErrText;
    if (tolEl) tolEl.textContent = res.tolText;
    if (resEl) {
        resEl.textContent = res.resultText;
        resEl.className = 'vs-val ' + (res.cls === 'status-ok' ? 'ok' : (res.cls === 'status-exp' ? 'fail' : ''));
    }

    var btn = document.getElementById('btnToggleCalResult');
    var isOn = btn && btn.getAttribute('aria-checked') === 'true';
    var badge = document.getElementById('calSwitchStatus');
    if (badge && isOn) {
        if (res.hasPoints) {
            badge.textContent = res.resultText;
            badge.className = 'cal-switch-badge ' + (res.cls === 'status-ok' ? 'ok' : (res.cls === 'status-exp' ? 'fail' : 'on'));
        } else {
            badge.textContent = 'ON';
            badge.className = 'cal-switch-badge on';
        }
    }
}

function loadCalResultIntoForm(item) {
    var it = item || {};
    var parsedRange = parseCalRangeText(it.calRange);
    setFVal('mCalRangeMin', parsedRange.min);
    setFVal('mCalRangeMax', parsedRange.max);
    setFVal('mCalRange', it.calRange || '');
    setFVal('mCalUnit', it.calUnit || '');
    setFVal('mTolerance', strVal(it.tolerance));

    var rMin = parseNumInput(parsedRange.min);
    var rMax = parseNumInput(parsedRange.max);
    var hasSpan = !isNaN(rMin) && !isNaN(rMax) && rMax !== rMin;

    var tbody = document.getElementById('calPtsBody');
    var pts = getItemCalPoints(it).map(function (p) {
        var copy = { inp: strVal(p.inp), target: strVal(p.target), actual: strVal(p.actual) };
        var tNum = parseNumInput(copy.target);
        if (hasSpan && !isNaN(tNum)) {
            var expectedPct = fmtNum(parseFloat((((tNum - rMin) / (rMax - rMin)) * 100).toFixed(2))) + '%';
            if (!copy.inp.trim() || copy.inp.trim() === '-') {
                copy.inp = expectedPct;
                copy._inpAuto = true;
            } else if (copy.inp.trim() === expectedPct) {
                copy._inpAuto = true;
            }
        }
        return copy;
    });

    if (tbody) {
        var initPts = pts.length ? pts : [{}, {}, {}];
        tbody.innerHTML = initPts.map(addCalPointRowHTML).join('');
    }
    var hasData = computeCalResult(it).hasData;
    setCalResultSwitch(hasData, false);
}

function openVerifPreviewModal(id) {
    var item = allData.find(function (x) { return x.id === id; });
    if (!item) return;
    var res = computeCalResult(item);
    if (!res.hasPoints) return;

    var title = document.getElementById('verifViewTitle');
    if (title) title.textContent = 'CALIBRATION RESULT — ' + (item.tag || '');

    var meta = document.getElementById('verifViewMeta');
    if (meta) {
        meta.innerHTML = '<span>Range: <b>' + escHTML(item.calRange || '-') + '</b></span>'
            + '<span>Unit: <b>' + escHTML(item.calUnit || '-') + '</b></span>'
            + '<span>Cal Date: <b>' + fmtTgl(item.tglCal) + '</b></span>';
    }

    var wrap = document.getElementById('verifViewTableWrap');
    if (wrap) {
        var rowsHtml = res.points.map(function (p) {
            return '<tr>'
                + '<td>' + escHTML(p.inp || '-') + '</td>'
                + '<td>' + escHTML(p.target || '-') + '</td>'
                + '<td>' + escHTML(p.actual || '-') + '</td>'
                + '<td class="' + p.stCls + '">' + escHTML(p.errText) + '</td>'
                + '<td class="' + p.stCls + '" style="font-weight:800">' + escHTML(p.stText) + '</td>'
                + '</tr>';
        }).join('');
        wrap.innerHTML = '<table class="verif-view-table"><thead><tr>'
            + '<th>Input (%)</th><th>Target</th><th>Actual</th><th>Err</th><th>Status</th>'
            + '</tr></thead><tbody>' + rowsHtml + '</tbody></table>';
    }

    var sumEl = document.getElementById('verifViewSummary');
    if (sumEl) {
        var stCls = res.cls === 'status-ok' ? 'ok' : (res.cls === 'status-exp' ? 'fail' : '');
        sumEl.innerHTML = '<div class="vs-item"><span class="vs-lbl">MAX ERR</span><span class="vs-val">' + escHTML(res.maxErrText) + '</span></div>'
            + '<div class="vs-item"><span class="vs-lbl">TOLERANCE</span><span class="vs-val">' + escHTML(res.tolText) + '</span></div>'
            + '<div class="vs-item"><span class="vs-lbl">RESULT</span><span class="vs-val ' + stCls + '">' + escHTML(res.resultText) + '</span></div>';
    }

    var modal = document.getElementById('modalVerifView');
    if (modal) modal.classList.add('active');
}

function setPeriodValue(p) {
    var el = document.getElementById('mPeriod');
    if (!el) return;
    if (el.tagName === 'SELECT') {
        el.querySelectorAll('option[data-dyn]').forEach(function (o) { o.remove(); });
        var exists = Array.prototype.some.call(el.options, function (o) { return o.value === String(p); });
        if (!exists) {
            var opt = document.createElement('option');
            opt.value = String(p);
            opt.textContent = p + ' Months';
            opt.setAttribute('data-dyn', '1');
            el.appendChild(opt);
        }
    }
    el.value = p;
}

function toggleWOCheckbox() {
    var chkWO = document.getElementById('mWOPrinted');
    var inputWO = document.getElementById('mWO');
    if (!chkWO || !inputWO) return;
    var tglCal = fVal('mTglCal').trim();
    var isPending = (tglCal === '' || parseDate(tglCal) === '');
    if (isPending) {
        if (inputWO.dataset.savedWo === undefined && (inputWO.value || chkWO.checked)) {
            inputWO.dataset.savedWo = inputWO.value;
            inputWO.dataset.savedPrinted = chkWO.checked ? '1' : '0';
        }
        chkWO.checked = false;
        chkWO.disabled = true;
        if (chkWO.parentElement) {
            chkWO.parentElement.style.opacity = '0.45';
            chkWO.parentElement.style.cursor = 'not-allowed';
        }
        inputWO.disabled = true;
        inputWO.style.opacity = '0.45';
        inputWO.value = '';
        inputWO.placeholder = 'Enter calibration date first';
    } else {
        chkWO.disabled = false;
        if (chkWO.parentElement) {
            chkWO.parentElement.style.opacity = '1';
            chkWO.parentElement.style.cursor = 'pointer';
        }
        inputWO.disabled = false;
        inputWO.style.opacity = '1';
        inputWO.placeholder = '118775';
        if (inputWO.dataset.savedWo !== undefined) {
            inputWO.value = inputWO.dataset.savedWo;
            chkWO.checked = inputWO.dataset.savedPrinted === '1';
        }
        delete inputWO.dataset.savedWo;
        delete inputWO.dataset.savedPrinted;
    }
}

function bukaModalTambah() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    if (isSaving) { showToast('Still saving. Please wait a moment.', 'warn'); return; }
    _woCleared = false;
    setFVal('editId', '');
    var title = document.getElementById('modalTitle');
    if (title) title.textContent = 'Add Instrument';
    var expBanner = document.getElementById('expiredEditBanner');
    if (expBanner) expBanner.style.display = 'none';
    var err = document.getElementById('mTglCalErr');
    if (err) err.textContent = '';
    ['mWO', 'mTag', 'mDeptPlant', 'mSection', 'mSite', 'mKet', 'mTglCal', 'mTglExp',
     'mRepairCal', 'pickTglCal', 'pickRepairCal'].forEach(function (id) { setFVal(id, ''); });
    var inputWO = document.getElementById('mWO');
    if (inputWO) {
        delete inputWO.dataset.savedWo;
        delete inputWO.dataset.savedPrinted;
    }
    var chk = document.getElementById('mWOPrinted');
    if (chk) chk.checked = false;
    setPeriodValue(12);
    setFVal('mKetQuick', '');
    setFVal('mDeptPlantSelect', '');
    setFVal('mSectionSelect', '');
    loadDropdownOptions();
    toggleWOCheckbox();
    loadCalResultIntoForm(null);
    var modal = document.getElementById('modalForm');
    if (modal) modal.classList.add('active');
    setTimeout(function () {
        var tagEl = document.getElementById('mTag');
        if (tagEl) { try { tagEl.focus(); } catch { /* abaikan */ } }
    }, 60);
}

function editData(id) {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    if (isSaving) { showToast('Still saving. Please wait a moment.', 'warn'); return; }
    _woCleared = false;
    var i = allData.find(function (x) { return x.id === id; });
    if (!i) return;
    setFVal('editId', id);
    var title = document.getElementById('modalTitle');
    if (title) title.textContent = 'Edit Instrument';
    var err = document.getElementById('mTglCalErr');
    if (err) err.textContent = '';

    var isExpired = false;
    if (i.tglExp) {
        var expDate = parseItemLocalDate(i.tglExp);
        var today = new Date();
        today.setHours(0, 0, 0, 0);
        if (expDate && expDate < today) isExpired = true;
    }

    setFVal('mTag', i.tag || '');
    setFVal('mDeptPlant', i.deptPlant || '');
    setFVal('mSection', i.section || '');
    setFVal('mSite', i.site || '');
    setPeriodValue(getPeriod(i));
    setFVal('mKet', i.ket || '');
    setFVal('mRepairCal', i.repairCal ? ymdToDMY(parseDate(i.repairCal)) : '');
    setFVal('mTglCal', ymdToDMY(parseDate(i.tglCal)));
    setFVal('mTglExp', ymdToDMY(parseDate(i.tglExp)));
    setFVal('mWO', i.wo || '');
    var chk = document.getElementById('mWOPrinted');
    if (chk) chk.checked = isPrinted(i);
    setFVal('pickTglCal', parseDate(i.tglCal) || '');
    setFVal('pickRepairCal', parseDate(i.repairCal) || '');

    loadCalResultIntoForm(i);

    var inputWO = document.getElementById('mWO');
    if (inputWO) {
        delete inputWO.dataset.savedWo;
        delete inputWO.dataset.savedPrinted;
    }
    var expBanner = document.getElementById('expiredEditBanner');
    if (expBanner) {
        var hasOldWO = !!(i.wo && String(i.wo).trim()) || isPrinted(i);
        expBanner.style.display = (isExpired && hasOldWO) ? 'flex' : 'none';
    }
    setFVal('mKetQuick', '');
    setFVal('mDeptPlantSelect', '');
    setFVal('mSectionSelect', '');
    loadDropdownOptions();
    toggleWOCheckbox();
    var modal = document.getElementById('modalForm');
    if (modal) modal.classList.add('active');
}

function simpanData() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    if (isSaving) return;

    var rawCal = fVal('mTglCal').trim();
    if (rawCal && !validateCalDateField(true)) {
        showToast('Invalid calibration date. Use DD/MM/YYYY.', 'warn');
        var calEl = document.getElementById('mTglCal');
        if (calEl) calEl.focus();
        return;
    }
    var rawRepair = fVal('mRepairCal').trim();
    if (rawRepair && !parseDate(rawRepair)) {
        showToast('Invalid repair date. Use DD/MM/YYYY.', 'warn');
        var repEl = document.getElementById('mRepairCal');
        if (repEl) repEl.focus();
        return;
    }

    var btnCalSw = document.getElementById('btnToggleCalResult');
    var isCalOn = !!(btnCalSw && btnCalSw.getAttribute('aria-checked') === 'true');
    var calPayload = { calRange: '', calUnit: '', tolerance: '', calPoints: [] };

    if (isCalOn) {
        var formCal = readCalPointsFromForm();
        if (formCal.tolerance) {
            var tolSpec = parseToleranceSpec(formCal.tolerance);
            if (!tolSpec || tolSpec.invalid) {
                showToast('Invalid tolerance format (e.g. 0.05, 0.5%, 1% rdg, 0.5% + 0.02).', 'warn');
                var tolEl = document.getElementById('mTolerance');
                if (tolEl) tolEl.focus();
                return;
            }
            if (tolSpec.mode === 'span') {
                var rB = getFormRangeBounds();
                if (!rB.valid) {
                    showToast('Range Min & Max required for % Span tolerance.', 'warn');
                    var rMinEl = document.getElementById('mCalRangeMin') || document.getElementById('mCalRange');
                    if (rMinEl) rMinEl.focus();
                    return;
                }
            }
            formCal.tolerance = tolSpec.raw;
        }
        var cleanPts = [];
        var rowsDom = document.querySelectorAll('#calPtsBody tr');
        for (var rIdx = 0; rIdx < rowsDom.length; rIdx++) {
            var trEl = rowsDom[rIdx];
            var inpV = trEl.querySelector('[data-cfield="inp"]').value.trim();
            var tEl = trEl.querySelector('[data-cfield="target"]');
            var aEl = trEl.querySelector('[data-cfield="actual"]');
            var tV = tEl.value.trim();
            var aV = aEl.value.trim();
            if (!inpV && !tV && !aV) continue;

            var nT = tV ? parseNumInput(tV) : NaN;
            var nA = aV ? parseNumInput(aV) : NaN;
            if (tV && isNaN(nT)) { showToast('Target must be a valid number.', 'warn'); tEl.focus(); return; }
            if (aV && isNaN(nA)) { showToast('Actual must be a valid number.', 'warn'); aEl.focus(); return; }
            cleanPts.push({ inp: inpV, target: tV, actual: aV });
        }
        calPayload = {
            calRange: formCal.calRange,
            calUnit: formCal.calUnit,
            tolerance: formCal.tolerance,
            calPoints: cleanPts
        };
    }

    var eid = fVal('editId');
    var tglCal = parseDate(rawCal);
    var period = parseInt(fVal('mPeriod'), 10) || 12;
    var repairCal = parseDate(rawRepair);
    var oldItem = eid ? allData.find(function (x) { return x.id === eid; }) : null;
    if (eid && !oldItem) {
        showToast('This record no longer exists (deleted on another device).', 'warn');
        tutupModal('modalForm');
        return;
    }
    var tglExp = computeExpiry(oldItem, tglCal, period);
    var oldStatus = oldItem ? getStatus(oldItem.tglExp).cls : '';
    var newStatus = getStatus(tglExp).cls;
    var isRecalibration = false;
    if (oldItem && oldStatus === 'status-exp' && newStatus === 'status-ok') {
        var today = new Date();
        today.setHours(0, 0, 0, 0);
        var calDate = ymdToLocalDate(tglCal);
        if (calDate) {
            var diffDays = Math.abs(Math.round((today - calDate) / 86400000));
            if (diffDays <= 7) isRecalibration = true;
        }
    }

    var chkWO = document.getElementById('mWOPrinted');
    var data = {
        wo: sanitizeInput(fVal('mWO')),
        woPrinted: !!(chkWO && chkWO.checked),
        tag: sanitizeInput(fVal('mTag')),
        deptPlant: sanitizeInput(fVal('mDeptPlant')),
        section: sanitizeInput(fVal('mSection')),
        site: sanitizeInput(fVal('mSite')),
        period: period,
        tglCal: tglCal,
        tglExp: tglExp,
        calRange: calPayload.calRange,
        calUnit: calPayload.calUnit,
        tolerance: calPayload.tolerance,
        calPoints: calPayload.calPoints,
        targetOut: '',
        actualOut: '',
        ket: sanitizeInput(fVal('mKet')),
        repairCal: repairCal || '',
        updatedAt: safeTimestamp()
    };
    if (isRecalibration) data.lastCalibrated = safeTimestamp();
    if (oldItem && !tglCal && !parseDate(oldItem.tglCal) && !_woCleared) {
        data.wo = oldItem.wo || '';
        data.woPrinted = isPrinted(oldItem);
    }

    if (!data.tag) {
        showToast('Tag No is required!', 'warn');
        var mTag = document.getElementById('mTag');
        if (mTag) mTag.focus();
        return;
    }
    if (!eid) {
        var dups = findDuplicatesByTag(data.tag, data.deptPlant, data.section, data.site);
        if (dups.length > 0) {
            showDuplicateWarning(data.tag, dups,
                function () { doSaveData(eid, data); },
                function () { showToast('Save cancelled - duplicate tag.', 'warn'); }
            );
            return;
        }
    }
    doSaveData(eid, data);
}

function doSaveData(eid, data) {
    if (isSaving) return;
    isSaving = true;
    var btn = document.getElementById('btnSimpan');
    if (btn) { btn.disabled = true; btn.textContent = 'SAVING...'; }

    function finish() {
        isSaving = false;
        if (btn) { btn.disabled = false; btn.textContent = 'SAVE'; }
    }
    function toPayload(docId) {
        var copy = Object.assign({}, data);
        copy.id = docId;
        copy.updatedAt = new Date().toISOString();
        if (copy.lastCalibrated && typeof copy.lastCalibrated !== 'string'
            && typeof copy.lastCalibrated.seconds !== 'number') {
            copy.lastCalibrated = new Date().toISOString();
        }
        return copy;
    }
    function applyLocal(docId) {
        var idx = allData.findIndex(function (x) { return x.id === docId; });
        if (idx >= 0) allData[idx] = Object.assign({}, allData[idx], toPayload(docId));
        else allData.push(toPayload(docId));
        lastSavedId = docId;
        saveToCache(allData);
        tutupModal('modalForm');
        renderAll();
        scanAllDuplicates(true);
        finish();
    }

    if (!navigator.onLine || !db) {
        var offlineId = eid || generateOfflineId();
        addPending(eid ? 'update' : 'add', toPayload(offlineId), offlineId);
        applyLocal(offlineId);
        return;
    }

    var failLabel = eid ? 'Update failed: ' : 'Save failed: ';
    var settled = false;
    var timer = null;
    function onError(err) {
        clearTimeout(timer);
        var late = settled;
        settled = true;
        if (!late) finish();
        showToast(failLabel + (err.message || err), 'error');
        if (late) refreshFromServer(true);
    }
    try {
        var col = db.collection('instruments');
        var ref = eid ? col.doc(eid) : col.doc();
        var payload = cleanPayloadForFirestore(data);
        payload.updatedAt = safeTimestamp();
        var write = eid ? ref.set(payload, { merge: true }) : ref.set(payload);
        timer = setTimeout(function () {
            if (settled) return;
            settled = true;
            applyLocal(ref.id);
            showToast('Saved on this device. Waiting for server confirmation.', 'warn');
        }, SAVE_ACK_TIMEOUT);
        write.then(function () {
            clearTimeout(timer);
            if (settled) return;
            settled = true;
            applyLocal(ref.id);
            showToast(eid ? 'Instrument updated!' : 'Instrument added!', 'success');
        }).catch(onError);
    } catch (err) {
        onError(err);
    }
}

function hapusData(id) {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    var item = allData.find(function (x) { return x.id === id; });
    var tagLabel = item && item.tag ? item.tag : 'this instrument';
    credentialsReady.then(function () {
        showDialogModal({
            title: 'DELETE INSTRUMENT',
            variant: 'danger',
            html: 'You are about to delete <b>' + escHTML(tagLabel) + '</b>.<br>This action cannot be undone.',
            confirmText: 'DELETE RECORD',
            cancelText: 'CANCEL',
            input: {
                label: 'Confirm with Engineer Code',
                placeholder: '******',
                type: 'password',
                maxLength: 20,
                expectedHash: localStorage.getItem(ENGINEER_HASH_KEY),
                errorMessage: 'Wrong Engineer Code! Deletion cancelled.'
            },
            onConfirm: function () {
                var delPayload = { deleted: true, updatedAt: safeTimestamp() };
                if (!navigator.onLine || !db) {
                    addPending('update', delPayload, id);
                    allData = allData.filter(function (x) { return x.id !== id; });
                    saveToCache(allData);
                    renderAll();
                    scanAllDuplicates(true);
                    showToast('Delete queued offline!', 'warn');
                    return;
                }
                var settled = false;
                function removeLocal() {
                    allData = allData.filter(function (x) { return x.id !== id; });
                    saveToCache(allData);
                    renderAll();
                    scanAllDuplicates(true);
                }
                var timer = setTimeout(function () {
                    settled = true;
                    removeLocal();
                    showToast('Deleted on this device. Waiting for server confirmation.', 'warn');
                }, SAVE_ACK_TIMEOUT);
                db.collection('instruments').doc(id).set(delPayload, { merge: true }).then(function () {
                    clearTimeout(timer);
                    if (settled) return;
                    removeLocal();
                    showToast('Instrument deleted!', 'success');
                }).catch(function (err) {
                    clearTimeout(timer);
                    showToast('Delete failed: ' + (err.message || err), 'error');
                    if (settled) refreshFromServer(true);
                });
            }
        });
    });
}

function tutupModal(id) {
    var el = document.getElementById(id);
    if (el) el.classList.remove('active');
    if (typeof swPendingReload !== 'undefined' && swPendingReload
        && typeof isEditingModalOpen === 'function' && !isEditingModalOpen()
        && typeof applyPWAUpdateReload === 'function') {
        swPendingReload = false;
        applyPWAUpdateReload();
    }
}

function bukaModalImport() {
    if (localStorage.getItem(ROLE_KEY) !== 'admin') return;
    var modal = document.getElementById('modalImport');
    if (modal) modal.classList.add('active');
}

function bukaSettings() {
    var role = localStorage.getItem(ROLE_KEY);
    if (role !== 'admin' && role !== 'viewer') return;
    var isAdmin = (role === 'admin');
    /* Engineer melihat semua menu. Viewer hanya melihat baris Theme dan tombol Close;
       menu lain (kode/PIN, backup, import, reset) khusus Engineer. */
    var menu = document.querySelector('#modalSettings .settings-menu');
    if (menu) {
        Array.prototype.forEach.call(menu.children, function (el) {
            var keep = el.classList.contains('btn-close-settings') || !!el.querySelector('#themeSelect');
            el.style.display = (isAdmin || keep) ? '' : 'none';
        });
    }
    var modal = document.getElementById('modalSettings');
    if (modal) modal.classList.add('active');
}

/* ====== END OF SESI 4/6 — LANJUT SESI 5/6 ====== */