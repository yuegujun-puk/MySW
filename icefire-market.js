/* ============================================================
   冰火人关卡市场
   - 用 canvas 把关卡画出来（跟游戏里的地块观感一致，但不是游戏引擎）
   - 一键导入：直接写 localStorage['icefireWorkshop']，和主站工坊同一个存储
   ============================================================ */
(function () {
    'use strict';

    var MARKET = Array.isArray(window.ICEFIRE_MARKET) ? window.ICEFIRE_MARKET.slice() : [];
    if (!MARKET.length) return;

    var STORE_KEY = 'icefireWorkshop';
    var MAX_LEVELS = 24;
    var HERO_ID = 'moon-bell';
    // 同一幅原创插画切成工坊可编辑的自绘墙格，底部留一条通路。
    function moonBell() {
        const cv = document.createElement('canvas'); cv.width = 640; cv.height = 352;
        const g = cv.getContext('2d'), ink = '#281e49', skin = '#ffdecf', hair = '#b5afff', rose = '#ff819c', gold = '#ffd481';
        const path = (d, fill, stroke = ink, width = 4) => {
            const p = new Path2D(d); if (fill) { g.fillStyle = fill; g.fill(p); }
            if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(p); }
        };
        const dot = (x,y,r,c) => { g.fillStyle=c; g.beginPath(); g.arc(x,y,r,0,Math.PI*2); g.fill(); };
        const mirror = fn => { for (const side of [1,-1]) { g.save(); g.translate(320,0); g.scale(side,1); fn(side); g.restore(); } };
        g.lineJoin='round'; g.lineCap='round';
        const sky=g.createLinearGradient(0,0,0,352); sky.addColorStop(0,'#131434'); sky.addColorStop(1,'#704682'); g.fillStyle=sky; g.fillRect(0,0,640,352);
        dot(320,190,180,'#ffc292'); dot(320,190,171,'#fff0c9');
        for(let i=0;i<66;i++) dot((i*193)%640,(i*i*31)%352,i%3===0?1.8:1,'#fff6cd');
        mirror(side=>{
            for(const [x,y,r] of [[244,74,12],[194,202,7],[276,254,15],[224,303,5]]) {
                g.save();g.translate(x,y+(side===1?24:0));g.scale(r,r);path('M0 -1 Q.1 -.1 .7 0 Q.1 .1 0 1 Q-.1 .1 -.7 0 Q-.1 -.1 0 -1',gold,null);g.restore();
            }
            path('M31 69 Q94 9 127 7 Q143 88 114 148Z',hair);
            path('M65 74 L117 24 Q123 78 110 105Z',rose,ink,3);
            path('M93 79 Q131 108 134 194 Q134 286 184 302 Q162 309 148 298 L172 352 H46 L62 140Z','#8174cd');
            path('M90 229 Q102 306 139 331',null,hair,6);
        });
        path('M192 352 Q207 288 297 281 L297 244 H343 V281 Q433 288 448 352', '#38335f');
        path('M284 258 L356 258 L344 305 L320 325 L296 305Z',skin);
        path('M213 165 Q207 58 320 57 Q433 58 427 165 Q432 245 320 274 Q208 245 213 165Z',skin);
        mirror(side=>{
            path('M17 300 L50 279 L92 294 L52 332Z','#fff4e9');
            path('M0 320 Q69 277 47 347 L0 333Z',rose);
            path('M31 169 Q59 147 87 166 Q79 210 55 209 Q34 208 31 169Z','#fff9f4',null);
            const iris = side===1?'#44d9df':'#ff9a52';
            dot(55,183,22,ink);dot(55,186,18,iris);dot(55,180,11,ink);dot(47,176,6,'white');dot(62,192,3,'white');
            path('M28 170 Q48 149 83 161 L95 155 L81 172 Q57 159 28 174Z',ink,ink,2);
            path('M34 144 Q52 136 71 144',null,'#8c5065',3);
            for(let x=64;x<85;x+=7)path(`M${x} 217 l4 -7`,null,rose,3);
            path('M11 315 L39 292',null,gold,2);
        });
        path('M299 227 Q311 238 320 225 Q329 238 341 227',null,ink,3);
        path('M196 178 Q181 57 290 44 Q337 27 389 55 Q463 81 444 211 L411 269 Q421 188 389 121 Q390 140 403 151 Q344 132 323 88 Q322 130 284 148 L291 118 Q267 144 236 153 L248 129 Q216 172 225 262 Q190 218 196 178Z',hair);
        path('M221 124 Q244 74 297 65 M340 60 Q380 62 401 89',null,'#e7dcff',8);
        path('M318 41 Q290 5 338 12 Q356 19 338 28',null,hair,5);
        path('M418 125 l-19 -19 q-8 17 1 33 l18 -8 21 15 q10 -12 4 -31Z',rose);dot(419,128,7,gold);
        dot(320,325,17,ink); dot(320,325,14,gold); dot(315,319,4,'white'); dot(320,330,4,ink);
        const tile=document.createElement('canvas');tile.width=tile.height=16;
        const t=tile.getContext('2d'), props={}, map=[];
        for(let y=0;y<22;y++) { map.push('#'.repeat(40)); for(let x=0;x<40;x++) {
            t.drawImage(cv,x*16,y*16,16,16,0,0,16,16);
            props[x+','+y]={hit:'none',art:tile.toDataURL('image/png')};
        }}
        map.push('.PQ' + '.'.repeat(34) + 'DE.', '#'.repeat(40));
        return {id:HERO_ID,name:'月铃 · 星夜猫娘',tag:'观赏',tip:'月光下的异瞳猫娘，耳边系着蔷薇结。画面由 880 格无碰撞自绘墙拼成，可导入工坊逐格修改。沿底部向右走即可抵达双门。',map,props,portrait:cv};
    }
    MARKET.unshift(moonBell());

    var PAL = {
        bg: '#0f1116',
        grid: 'rgba(255,255,255,.022)',
        wall: '#4a4335',
        wallTop: '#6a5f49',
        wallBot: '#332f28',
        lava: '#e2533c',
        lavaHot: '#ffb15e',
        water: '#3b8fd6',
        waterHot: '#8fd8ff',
        goo: '#77b83d',
        gooHot: '#b7e06a',
        rock: '#9b9ca4',
        rockBot: '#6d6e76',
        gemF: '#ffb347',
        gemW: '#63d8ff',
        door: '#c8a45e',
        exitF: '#ff8a4c',
        exitW: '#5ec2ff',
        fire: '#ff7a3c',
        waterc: '#4fb7ff',
        ink: '#0b0c10'
    };

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    var toastTimer = null;
    function toast(msg) {
        var el = $('market-toast');
        if (!el) return;
        el.textContent = String(msg || '');
        el.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
    }

    /* ---------------- 绘制 ---------------- */

    function roundRect(ctx, x, y, w, h, r) {
        r = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    function drawLevel(canvas, lv, cell, dpr) {
        if (!canvas || !lv || !lv.map || !lv.map.length) return;
        cell = cell || 12;
        dpr = dpr || 1;
        var rows = lv.map.length, cols = lv.map[0].length;
        var w = cols * cell, h = rows * cell;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        var ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = PAL.bg;
        ctx.fillRect(0, 0, w, h);

        if (lv.portrait) ctx.drawImage(lv.portrait,0,0,w,(rows-2)*cell);
        // 底格
        ctx.strokeStyle = PAL.grid;
        ctx.lineWidth = 1;
        for (var gx = 1; gx < cols; gx++) {
            ctx.beginPath(); ctx.moveTo(gx * cell + .5, 0); ctx.lineTo(gx * cell + .5, h); ctx.stroke();
        }
        for (var gy = 1; gy < rows; gy++) {
            ctx.beginPath(); ctx.moveTo(0, gy * cell + .5); ctx.lineTo(w, gy * cell + .5); ctx.stroke();
        }

        var inset = Math.max(0.6, cell * 0.05);
        for (var y = 0; y < rows; y++) {
            if (lv.portrait && y < rows-2) continue;
            var row = lv.map[y];
            for (var x = 0; x < cols; x++) {
                var ch = row[x];
                var px = x * cell, py = y * cell;
                if (ch === '.' || ch === undefined) continue;

                if (ch === '#') {
                    var inTop = y === 0 || lv.map[y - 1][x] !== '#';
                    var inBot = y === rows - 1 || lv.map[y + 1][x] !== '#';
                    ctx.fillStyle = PAL.wall;
                    ctx.fillRect(px - 0.3, py - 0.3, cell + 0.6, cell + 0.6);
                    if (inTop) {
                        ctx.fillStyle = PAL.wallTop;
                        ctx.fillRect(px - 0.3, py - 0.3, cell + 0.6, Math.max(1, cell * 0.14));
                    }
                    if (inBot) {
                        ctx.fillStyle = PAL.wallBot;
                        ctx.fillRect(px - 0.3, py + cell - Math.max(1, cell * 0.14) + 0.3, cell + 0.6, Math.max(1, cell * 0.14));
                    }
                } else if (ch === 'F' || ch === 'W') {
                    var hot = ch === 'F' ? PAL.lavaHot : PAL.waterHot;
                    var base = ch === 'F' ? PAL.lava : PAL.water;
                    ctx.fillStyle = base;
                    ctx.fillRect(px, py + cell * 0.18, cell, cell * 0.82);
                    ctx.fillStyle = hot;
                    ctx.globalAlpha = 0.75;
                    ctx.fillRect(px, py + cell * 0.18, cell, Math.max(1, cell * 0.12));
                    ctx.globalAlpha = 1;
                } else if (ch === 'G') {
                    ctx.fillStyle = PAL.goo;
                    ctx.fillRect(px, py + cell * 0.2, cell, cell * 0.8);
                    ctx.fillStyle = PAL.gooHot;
                    ctx.globalAlpha = 0.6;
                    ctx.fillRect(px, py + cell * 0.2, cell, Math.max(1, cell * 0.14));
                    ctx.globalAlpha = 1;
                } else if (ch === 'O') {
                    ctx.fillStyle = PAL.rock;
                    roundRect(ctx, px + inset, py + cell * 0.34, cell - inset * 2, cell * 0.56, cell * 0.16);
                    ctx.fill();
                    ctx.fillStyle = PAL.rockBot;
                    ctx.fillRect(px + inset, py + cell * 0.8, cell - inset * 2, Math.max(1, cell * 0.08));
                } else if (ch === 'f' || ch === 'w') {
                    var col = ch === 'f' ? PAL.gemF : PAL.gemW;
                    var cx = px + cell / 2, cy = py + cell / 2, r = cell * 0.24;
                    ctx.save();
                    ctx.shadowColor = col;
                    ctx.shadowBlur = cell * 0.5;
                    ctx.fillStyle = col;
                    ctx.beginPath();
                    ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy);
                    ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy);
                    ctx.closePath(); ctx.fill();
                    ctx.restore();
                } else if (ch === '!' || ch === '@') {
                    ctx.fillStyle = 'rgba(200,164,94,.22)';
                    ctx.fillRect(px, py, cell, cell);
                    ctx.strokeStyle = PAL.door;
                    ctx.lineWidth = Math.max(1, cell * 0.09);
                    ctx.strokeRect(px + inset + cell * 0.06, py + inset, cell - inset * 2 - cell * 0.12, cell - inset * 2);
                    ctx.beginPath();
                    for (var i = 1; i < 3; i++) {
                        ctx.moveTo(px + cell * (0.2 + i * 0.22), py + cell * 0.16);
                        ctx.lineTo(px + cell * (0.2 + i * 0.22), py + cell * 0.84);
                    }
                    ctx.stroke();
                } else if (ch === '3' || ch === '4') {
                    ctx.fillStyle = ch === '3' ? PAL.fire : PAL.waterc;
                    ctx.globalAlpha = 0.85;
                    roundRect(ctx, px + cell * 0.24, py + cell * 0.66, cell * 0.52, cell * 0.16, cell * 0.05);
                    ctx.fill();
                    ctx.globalAlpha = 1;
                } else if (ch === 'h' || ch === 'v') {
                    ctx.fillStyle = '#8d7fb8';
                    ctx.fillRect(px + inset, py + cell * 0.3, cell - inset * 2, cell * 0.4);
                } else if (ch === 'D' || ch === 'E') {
                    var ec = ch === 'D' ? PAL.exitF : PAL.exitW;
                    ctx.strokeStyle = ec;
                    ctx.lineWidth = Math.max(1, cell * 0.12);
                    roundRect(ctx, px + cell * 0.14, py + cell * 0.14, cell * 0.72, cell * 0.72, cell * 0.1);
                    ctx.stroke();
                    ctx.fillStyle = ec;
                    ctx.globalAlpha = 0.18;
                    ctx.fill();
                    ctx.globalAlpha = 1;
                } else if (ch === 'P' || ch === 'Q') {
                    var pc = ch === 'P' ? PAL.fire : PAL.waterc;
                    ctx.save();
                    ctx.shadowColor = pc;
                    ctx.shadowBlur = cell * 0.55;
                    ctx.fillStyle = pc;
                    ctx.beginPath();
                    ctx.arc(px + cell / 2, py + cell * 0.62, cell * 0.24, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                    ctx.fillStyle = 'rgba(255,255,255,.85)';
                    ctx.beginPath();
                    ctx.arc(px + cell / 2 - cell * 0.07, py + cell * 0.55, cell * 0.06, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }
    }

    /* ---------------- 存储 ---------------- */

    function readStore() {
        try {
            var raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
            if (raw && Array.isArray(raw.levels)) return raw;
        } catch (e) { /* 损坏当作空 */ }
        return { levels: [] };
    }
    function writeStore(store) {
        try {
            localStorage.setItem(STORE_KEY, JSON.stringify(store));
            return true;
        } catch (e) {
            toast('存不下了：浏览器存储空间已满，先回主站删几关');
            return false;
        }
    }
    function sigOf(lv) { return (lv.map || []).join('|'); }

    function importedSigs() {
        var set = {};
        readStore().levels.forEach(function (lv) { set[sigOf(lv)] = true; });
        return set;
    }

    function importLevel(lv, silent) {
        var store = readStore();
        var sig = sigOf(lv);
        var exists = store.levels.some(function (x) { return sigOf(x) === sig; });
        if (exists) {
            if (!silent) toast('这关已经在你的工坊里了');
            return 'exists';
        }
        if (store.levels.length >= MAX_LEVELS) {
            toast('工坊最多放 ' + MAX_LEVELS + ' 关，先回主站删几关');
            return 'full';
        }
        store.levels.push({
            id: 'mk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            name: String(lv.name || '市场关卡').slice(0, 24),
            tip: String(lv.tip || '').slice(0, 160),
            map: lv.map.slice(),
            props: lv.props || {},
            updatedAt: Date.now()
        });
        if (!writeStore(store)) return 'error';
        if (!silent) toast('已导入「' + lv.name + '」· 回主站打开冰火人就能玩');
        refreshImportedUI();
        return 'ok';
    }

    /* ---------------- 列表 ---------------- */

    var state = { q: '', tag: 'all', sort: 'default' };

    function metaOf(lv) {
        var rows = lv.map.length, cols = lv.map[0].length;
        var gems = 0, i, j;
        for (i = 0; i < rows; i++) {
            for (j = 0; j < cols; j++) {
                if (lv.map[i][j] === 'f' || lv.map[i][j] === 'w') gems++;
            }
        }
        return { rows: rows, cols: cols, gems: gems };
    }

    function tagsOf() {
        var set = {};
        MARKET.forEach(function (lv) { if (lv.tag) set[lv.tag] = (set[lv.tag] || 0) + 1; });
        return Object.keys(set);
    }

    function filtered() {
        var q = state.q.trim().toLowerCase();
        var list = MARKET.filter(function (lv) {
            if (state.tag !== 'all' && lv.tag !== state.tag) return false;
            if (!q) return true;
            return [lv.name, lv.tag, lv.tip].join(' ').toLowerCase().indexOf(q) >= 0;
        });
        if (state.sort === 'size') list.sort(function (a, b) {
            return b.map[0].length * b.map.length - a.map[0].length * a.map.length;
        });
        else if (state.sort === 'name') list.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh'); });
        return list;
    }

    function renderGrid() {
        var grid = $('ifm-grid');
        if (!grid) return;
        var list = filtered();
        var imported = importedSigs();
        $('ifm-count').textContent = list.length === MARKET.length ? '共 ' + MARKET.length + ' 关' : '显示 ' + list.length + ' / ' + MARKET.length + ' 关';
        if (!list.length) {
            grid.innerHTML = '<p class="ifm-hint">没搜到关卡，换个词试试。</p>';
            return;
        }
        grid.innerHTML = list.map(function (lv) {
            var m = metaOf(lv);
            var done = !!imported[sigOf(lv)];
            return '<article class="ifm-card" data-id="' + esc(lv.id) + '">'
                + '<button class="ifm-thumb" type="button" data-act="open" data-id="' + esc(lv.id) + '" aria-label="查看 ' + esc(lv.name) + '">'
                + '<canvas data-render="' + esc(lv.id) + '" aria-hidden="true"></canvas>'
                + '<span class="ifm-badge' + (done ? ' ok' : '') + '">' + (done ? '已导入' : esc(lv.tag || '关卡')) + '</span>'
                + '</button>'
                + '<div class="ifm-body">'
                + '<div class="ifm-name">' + esc(lv.name) + '</div>'
                + '<div class="ifm-meta"><span><i class="ri-aspect-ratio-line"></i> ' + m.cols + '×' + m.rows + ' 格</span>'
                + '<span><i class="ri-vip-diamond-line"></i> ' + m.gems + ' 颗宝石</span></div>'
                + '<p class="ifm-tip">' + esc(lv.tip || '') + '</p>'
                + '<div class="ifm-actions">'
                + '<button type="button" data-act="open" data-id="' + esc(lv.id) + '">预览</button>'
                + '<button type="button" class="' + (done ? 'done' : 'primary') + '" data-act="import" data-id="' + esc(lv.id) + '"' + (done ? ' disabled' : '') + '>'
                + (done ? '已在工坊' : '一键导入') + '</button>'
                + '</div></div></article>';
        }).join('');
        list.forEach(function (lv) {
            var cv = grid.querySelector('canvas[data-render="' + lv.id + '"]');
            if (cv) {
                var cell = Math.max(6, Math.round(420 / lv.map[0].length));
                drawLevel(cv, lv, cell, Math.min(2, window.devicePixelRatio || 1));
            }
        });
    }

    function refreshImportedUI() {
        renderGrid();
        var heroBtn = $('ifm-hero-import');
        if (heroBtn) {
            var hero = MARKET.filter(function (lv) { return lv.id === HERO_ID; })[0];
            if (hero && importedSigs()[sigOf(hero)]) {
                heroBtn.innerHTML = '<i class="ri-check-line"></i> 已经在你的工坊里';
                heroBtn.classList.add('done');
            }
        }
    }

    /* ---------------- 弹窗 ---------------- */

    function openLevel(id) {
        var lv = MARKET.filter(function (x) { return x.id === id; })[0];
        if (!lv) return;
        var modal = $('ifm-modal');
        var m = metaOf(lv);
        var done = !!importedSigs()[sigOf(lv)];
        $('ifm-modal-title').textContent = lv.name;
        $('ifm-modal-body').innerHTML =
            '<div class="ifm-modal-stage"><canvas id="ifm-modal-canvas"></canvas></div>'
            + '<div class="ifm-kv">'
            + '<b>标签</b><span>' + esc(lv.tag || '关卡') + '</span>'
            + '<b>尺寸</b><span>' + m.cols + ' × ' + m.rows + ' 格</span>'
            + '<b>宝石</b><span>' + m.gems + ' 颗</span>'
            + '</div>'
            + (lv.tip ? '<p class="ifm-modal-tip">' + esc(lv.tip) + '</p>' : '')
            + '<div class="ifm-modal-actions">'
            + '<button type="button" class="primary" id="ifm-modal-import"' + (done ? ' disabled' : '') + '>'
            + (done ? '已在工坊' : '一键导入到主站') + '</button>'
            + '<button type="button" id="ifm-modal-play">去主站开玩</button>'
            + '</div>'
            + '<p class="ifm-hint">导入写进的是主站的「冰火人工坊」。回主站后在实验室面板打开冰火人，选关列表里就有它。</p>';
        modal.hidden = false;
        document.body.classList.add('modal-open');
        var cv = $('ifm-modal-canvas');
        var cell = Math.max(10, Math.min(30, Math.round(880 / m.cols)));
        drawLevel(cv, lv, cell, Math.min(2, window.devicePixelRatio || 1));

        $('ifm-modal-import').addEventListener('click', function () {
            if (importLevel(lv) === 'ok') {
                this.disabled = true;
                this.textContent = '已在工坊';
                $('ifm-modal-import').classList.add('done');
            }
        });
        $('ifm-modal-play').addEventListener('click', function () {
            location.href = 'index.html';
        });
        setTimeout(function () { $('ifm-modal-close').focus(); }, 30);
    }

    function closeModal() {
        var modal = $('ifm-modal');
        if (!modal || modal.hidden) return;
        modal.hidden = true;
        document.body.classList.remove('modal-open');
    }

    /* ---------------- 主题 ---------------- */

    function bindTheme() {
        var btn = $('market-theme-btn');
        if (!btn) return;
        // 与主站同一套存储：themeMode = light | dark | sr | sr-dark | zzz | wuwa | ds | ds-dark | custom
        // 类名切换统一交给 theme-store.js 的 applyToBody，自定义主题与残留清理跟主站一致。
        function mode() { return localStorage.getItem('themeMode') || 'dark'; }
        function isLight() {
            var m = mode();
            if (m === 'custom') {
                try {
                    var t = window.MySWThemes && window.MySWThemes.active();
                    return !!(t && t.base === 'light');
                } catch (e) { return false; }
            }
            return m === 'light' || m === 'sr' || m === 'ds';
        }
        function apply() {
            var m = mode();
            try { if (window.MySWThemes) window.MySWThemes.applyToBody(m); } catch (e) {}
            var light = isLight();
            var icon = btn.querySelector('i');
            if (icon) icon.className = light ? 'ri-moon-line' : 'ri-sun-line';
            btn.title = light ? '当前：浅色（点击切深色）' : '当前：深色（点击切浅色）';
        }
        apply();
        btn.addEventListener('click', function () {
            var next = isLight() ? 'dark' : 'light';
            try { localStorage.setItem('themeMode', next); } catch (e) { toast('主题保存失败'); }
            apply();
        });
    }

    /* ---------------- 绑定 ---------------- */

    function init() {
        bindTheme();

        var hero = MARKET.filter(function (lv) { return lv.id === HERO_ID; })[0] || MARKET[0];
        var heroCv = $('ifm-hero-canvas');
        if (heroCv) {
            var hc = Math.max(10, Math.round(900 / hero.map[0].length));
            drawLevel(heroCv, hero, hc, Math.min(2, window.devicePixelRatio || 1));
        }
        $('ifm-hero-import').addEventListener('click', function () { importLevel(hero); refreshImportedUI(); });
        $('ifm-hero-open').addEventListener('click', function () { openLevel(hero.id); });
        if (heroCv) heroCv.addEventListener('click', function () { openLevel(hero.id); });

        var tagSel = $('ifm-tag');
        tagSel.innerHTML = '<option value="all">全部标签</option>' + tagsOf().map(function (t) {
            return '<option value="' + esc(t) + '">' + esc(t) + '</option>';
        }).join('');
        tagSel.addEventListener('change', function () { state.tag = this.value; renderGrid(); });

        var search = $('ifm-search');
        search.addEventListener('input', function () { state.q = this.value; renderGrid(); });
        $('ifm-sort').addEventListener('change', function () { state.sort = this.value; renderGrid(); });

        $('ifm-grid').addEventListener('click', function (e) {
            var btn = e.target.closest('[data-act]');
            if (!btn) return;
            var id = btn.getAttribute('data-id');
            if (btn.getAttribute('data-act') === 'import') {
                var lv = MARKET.filter(function (x) { return x.id === id; })[0];
                if (lv && importLevel(lv) === 'ok') {
                    btn.disabled = true;
                    btn.classList.remove('primary');
                    btn.classList.add('done');
                    btn.textContent = '已在工坊';
                }
                return;
            }
            openLevel(id);
        });

        $('ifm-modal-close').addEventListener('click', closeModal);
        $('ifm-modal').addEventListener('click', function (e) {
            if (e.target === this) closeModal();
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') closeModal();
        });

        renderGrid();
        refreshImportedUI();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
