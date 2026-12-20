/* ============================================================
   theme-store.js —— 自定义主题仓库（支持多套）+ 主题样式生成
   ------------------------------------------------------------
   · 存储：localStorage['myCustomThemes'] = { v: 2, activeId, list: [theme…] }
     每套主题：{ id, name, base, vars, bgImage, bgImageRef, bgId, stickers, updatedAt }
   · 旧版单主题 localStorage['myCustomTheme'] 首次读取时自动迁移成列表里的第一套；
     之后每次保存都会把「当前启用」的那套镜像回 myCustomTheme，
     还没升级的页面 / 旧缓存也能读到同一套配色。
   · 背景图太大塞不进 localStorage 时，主站会把它放进 IndexedDB，
     每套主题一个 key（bgKeyOf）；旧版迁移过来的那套继续沿用原来的 myCustomThemeBg。
   · 所有颜色写进 CSS 前都过 hex 白名单；主题名由调用方用 textContent 输出，不拼 HTML。
   · 主站、论坛、Code 工作台、图片工作室共用这一份，避免各页各写一套解析。
   ============================================================ */
(function (global) {
    'use strict';

    var STORE_KEY = 'myCustomThemes';
    var LEGACY_KEY = 'myCustomTheme';
    var LEGACY_BG_KEY = 'myCustomThemeBg';
    var MAX_THEMES = 20;
    var STICKER_MAX = 6;

    // 与主题工坊一一对应：key 是存储字段，cssVar 是真正生效的变量，dark/light 是缺省值
    var VAR_DEFS = [
        { key: 'bgPrimary',    label: '主背景',   cssVar: '--bg-primary',    dark: '#16181f', light: '#f4f6fb' },
        { key: 'bgSecondary',  label: '面板底',   cssVar: '--bg-secondary',  dark: '#20242e', light: '#ffffff' },
        { key: 'bgTertiary',   label: '输入/悬浮', cssVar: '--bg-tertiary',   dark: '#2a2f3a', light: '#eef1f7' },
        { key: 'bgSidebar',    label: '侧边栏',   cssVar: '--bg-sidebar',    dark: '#191c24', light: '#f9fafc' },
        { key: 'textPrimary',  label: '主文字',   cssVar: '--text-primary',  dark: '#e4e6ec', light: '#20242c' },
        { key: 'textSecondary', label: '次文字',  cssVar: '--text-secondary', dark: '#a4aab8', light: '#4f5b6b' },
        { key: 'textMuted',    label: '弱文字',   cssVar: '--text-muted',    dark: '#767d8c', light: '#6f7c8d' },
        { key: 'borderColor',  label: '边框',     cssVar: '--border-color',  dark: '#363b48', light: '#d9deea' },
        { key: 'accent',       label: '强调色',   cssVar: '--accent-gold',   dark: '#e6c78a', light: '#c9a24d' }
    ];

    // 一键预设：key 与 VAR_DEFS 对齐，作为「手搓起步模板」
    var PRESETS = [
        { name: '墨金', base: 'dark', vars: { bgPrimary: '#16181f', bgSecondary: '#20242e', bgTertiary: '#2a2f3a', bgSidebar: '#191c24', textPrimary: '#e4e6ec', textSecondary: '#a4aab8', textMuted: '#767d8c', borderColor: '#363b48', accent: '#e6c78a' } },
        { name: '纸墨', base: 'light', vars: { bgPrimary: '#f4f6fb', bgSecondary: '#ffffff', bgTertiary: '#eef1f7', bgSidebar: '#f9fafc', textPrimary: '#20242c', textSecondary: '#4f5b6b', textMuted: '#6f7c8d', borderColor: '#d9deea', accent: '#c9a24d' } },
        { name: '樱夜', base: 'dark', vars: { bgPrimary: '#1c1620', bgSecondary: '#271e2c', bgTertiary: '#332639', bgSidebar: '#1f1826', textPrimary: '#f2e6f0', textSecondary: '#c2a8c4', textMuted: '#8f7a95', borderColor: '#43354c', accent: '#ff9ecf' } },
        { name: '深海', base: 'dark', vars: { bgPrimary: '#0f1a22', bgSecondary: '#15242f', bgTertiary: '#1c303e', bgSidebar: '#101c25', textPrimary: '#dceaf2', textSecondary: '#93b3c4', textMuted: '#64849a', borderColor: '#274050', accent: '#4fd1c5' } },
        { name: '青柠', base: 'dark', vars: { bgPrimary: '#141414', bgSecondary: '#1e1e1e', bgTertiary: '#2a2a2a', bgSidebar: '#181818', textPrimary: '#f0f0f0', textSecondary: '#b0b0b0', textMuted: '#7e7e7e', borderColor: '#333333', accent: '#aed437' } }
    ];

    function safeHex(value) {
        return typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.trim()) ? value.trim() : '';
    }

    function hexToRgb(hex) {
        var clean = String(hex || '').replace('#', '');
        if (clean.length === 3 || clean.length === 4) clean = clean.slice(0, 3).split('').map(function (c) { return c + c; }).join('');
        if (clean.length < 6) return null;
        var num = parseInt(clean.slice(0, 6), 16);
        if (!isFinite(num)) return null;
        return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    }

    function rgbTriplet(hex) {
        var rgb = hexToRgb(hex);
        return rgb ? rgb.join(', ') : '';
    }

    function rgbToHex(rgb) {
        return '#' + rgb.map(function (n) {
            n = Math.max(0, Math.min(255, Math.round(n)));
            return (n < 16 ? '0' : '') + n.toString(16);
        }).join('');
    }

    /** 两个颜色按比例混合：t=0 取 a，t=1 取 b */
    function mix(a, b, t) {
        var ca = hexToRgb(a), cb = hexToRgb(b);
        if (!ca || !cb) return a;
        return rgbToHex([
            ca[0] + (cb[0] - ca[0]) * t,
            ca[1] + (cb[1] - ca[1]) * t,
            ca[2] + (cb[2] - ca[2]) * t
        ]);
    }

    function rgba(hex, alpha) {
        var rgb = hexToRgb(hex);
        return rgb ? 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + alpha + ')' : '';
    }

    /** 亮色底配深字、暗色底配白字：强调色当气泡底时用它保证可读 */
    function inkOn(hex) {
        var rgb = hexToRgb(hex);
        if (!rgb) return '#1c1c1e';
        var lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
        return lum > 0.62 ? '#1c1c1e' : '#ffffff';
    }

    function makeId() {
        return 'ct_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }

    function normalizeVars(rawVars, base) {
        var out = {};
        VAR_DEFS.forEach(function (def) {
            out[def.key] = safeHex(rawVars && rawVars[def.key]) || (base === 'light' ? def.light : def.dark);
        });
        return out;
    }

    function stickerNum(value, min, max, fallback) {
        var n = Number(value);
        if (!isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
    }

    function normalizeStickers(list) {
        if (!Array.isArray(list)) return [];
        var out = [];
        list.slice(0, STICKER_MAX).forEach(function (s, i) {
            if (!s || typeof s !== 'object') return;
            var src = typeof s.src === 'string' ? s.src : '';
            if (!/^(data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+|https?:\/\/\S+)$/i.test(src)) return;
            out.push({
                id: String(s.id || ('st' + i)).slice(0, 20),
                src: src,
                x: stickerNum(s.x, 0, 100, 50),
                y: stickerNum(s.y, 0, 100, 50),
                size: Math.round(stickerNum(s.size, 24, 480, 120)),
                opacity: Math.round(stickerNum(s.opacity, 10, 100, 100)),
                rotate: Math.round(stickerNum(s.rotate, -180, 180, 0))
            });
        });
        return out;
    }

    /** 把任意来源（localStorage / 导入 JSON / 草稿）收敛成标准主题对象；无效返回 null */
    function normalizeTheme(raw) {
        if (!raw || typeof raw !== 'object') return null;
        var base = raw.base === 'light' ? 'light' : 'dark';
        var theme = {
            id: typeof raw.id === 'string' && /^[a-z0-9_-]{1,40}$/i.test(raw.id) ? raw.id : '',
            name: String(raw.name == null ? '我的主题' : raw.name).replace(/\s+/g, ' ').trim().slice(0, 24) || '我的主题',
            base: base,
            vars: normalizeVars(raw.vars, base),
            bgImage: '',
            bgImageRef: !!raw.bgImageRef,
            bgId: typeof raw.bgId === 'string' && /^[a-z0-9_:.-]{1,80}$/i.test(raw.bgId) ? raw.bgId : '',
            stickers: normalizeStickers(raw.stickers),
            updatedAt: Number(raw.updatedAt) || 0
        };
        if (typeof raw.bgImage === 'string' && /^(data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+|https?:\/\/\S+)$/i.test(raw.bgImage)) {
            theme.bgImage = raw.bgImage;
        }
        return theme;
    }

    /** 主题背景图在 IndexedDB 里的 key（旧版迁移来的那套沿用 myCustomThemeBg） */
    function bgKeyOf(theme) {
        if (!theme) return LEGACY_BG_KEY;
        if (theme.bgId) return theme.bgId;
        if (theme.id === 'legacy') return LEGACY_BG_KEY;
        return 'myCustomThemeBg:' + (theme.id || 'default');
    }

    /* ---------------- 读写状态 ---------------- */
    var cacheRaw = null;
    var cacheState = null;

    function readLegacy() {
        var raw = null;
        try { raw = localStorage.getItem(LEGACY_KEY); } catch (e) { raw = null; }
        if (!raw) return null;
        var obj = null;
        try { obj = JSON.parse(raw); } catch (e) { obj = null; }
        var theme = normalizeTheme(obj);
        if (!theme) return null;
        theme.id = 'legacy';
        theme.bgId = LEGACY_BG_KEY;
        if (obj && obj.bgImageRef) theme.bgImageRef = true;
        return theme;
    }

    function readState() {
        var raw = null;
        try { raw = localStorage.getItem(STORE_KEY); } catch (e) { raw = null; }
        if (raw && raw === cacheRaw && cacheState) return cacheState;
        if (raw) {
            var parsed = null;
            try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
            if (parsed && typeof parsed === 'object' && Array.isArray(parsed.list)) {
                var list = [];
                var ids = {};
                parsed.list.forEach(function (item) {
                    var theme = normalizeTheme(item);
                    if (!theme) return;
                    if (!theme.id || ids[theme.id]) theme.id = makeId();
                    ids[theme.id] = true;
                    list.push(theme);
                });
                var activeId = typeof parsed.activeId === 'string' ? parsed.activeId : '';
                if (!list.some(function (t) { return t.id === activeId; })) activeId = list.length ? list[0].id : '';
                cacheRaw = raw;
                cacheState = { v: 2, activeId: activeId, list: list };
                return cacheState;
            }
        }
        // 旧版单主题：迁移成列表里的第一套
        var legacyTheme = readLegacy();
        if (legacyTheme) {
            var migrated = { v: 2, activeId: legacyTheme.id, list: [legacyTheme] };
            if (writeState(migrated)) return cacheState;
            cacheRaw = raw || '';
            cacheState = migrated;
            return cacheState;
        }
        cacheRaw = raw || '';
        cacheState = { v: 2, activeId: '', list: [] };
        return cacheState;
    }

    /** 把「当前启用」的那套镜像回旧键 myCustomTheme（字段与旧版一致） */
    function mirrorLegacy(state) {
        try {
            var active = null;
            for (var i = 0; i < state.list.length; i++) {
                if (state.list[i].id === state.activeId) { active = state.list[i]; break; }
            }
            if (!active) { localStorage.removeItem(LEGACY_KEY); return; }
            localStorage.setItem(LEGACY_KEY, JSON.stringify({
                name: active.name,
                base: active.base,
                vars: active.vars,
                bgImage: active.bgImage || '',
                bgImageRef: !!active.bgImageRef,
                stickers: active.stickers || []
            }));
        } catch (e) { /* 镜像写不进去不影响新存储 */ }
    }

    function writeState(state) {
        var raw = JSON.stringify(state);
        try { localStorage.setItem(STORE_KEY, raw); }
        catch (e) { return false; }
        cacheRaw = raw;
        cacheState = state;
        mirrorLegacy(state);
        return true;
    }

    /* ---------------- 对外 API ---------------- */
    function list() {
        return readState().list.slice();
    }

    function get(id) {
        if (!id) return null;
        var st = readState();
        for (var i = 0; i < st.list.length; i++) {
            if (st.list[i].id === id) return st.list[i];
        }
        return null;
    }

    function activeId() {
        return readState().activeId;
    }

    function active() {
        var st = readState();
        return get(st.activeId);
    }

    function setActive(id) {
        var st = readState();
        if (!get(id)) return false;
        if (st.activeId === id) return true;
        return writeState({ v: 2, activeId: id, list: st.list });
    }

    /** 新增或覆盖一套主题，并把它设为当前启用；localStorage 满了返回 false */
    function save(theme) {
        var st = readState();
        var t = normalizeTheme(theme);
        if (!t) return false;
        if (!t.id) t.id = makeId();
        t.updatedAt = Date.now();
        if (!t.bgId) t.bgId = bgKeyOf(t);
        var list = st.list.slice();
        var idx = -1;
        for (var i = 0; i < list.length; i++) {
            if (list[i].id === t.id) { idx = i; break; }
        }
        if (idx >= 0) list[idx] = t;
        else {
            if (list.length >= MAX_THEMES) return false;
            list.push(t);
        }
        return writeState({ v: 2, activeId: t.id, list: list });
    }

    function remove(id) {
        var st = readState();
        var list = st.list.filter(function (t) { return t.id !== id; });
        if (list.length === st.list.length) return false;
        var nextActive = st.activeId === id ? (list.length ? list[0].id : '') : st.activeId;
        return writeState({ v: 2, activeId: nextActive, list: list });
    }

    /**
     * 生成注入页面的 CSS：九套基础变量 + 一堆从它们推出来的派生变量。
     * 只输出经过校验的颜色；浅色/深色基调决定阴影、color-scheme 与半透明描边。
     */
    function buildStyle(theme) {
        if (!theme) return '';
        var base = theme.base === 'light' ? 'light' : 'dark';
        var light = base === 'light';
        var v = normalizeVars(theme.vars, base);
        var lines = [];
        var set = function (name, value) { if (value) lines.push(name + ':' + value + ';'); };

        lines.push('body.custom-theme{');
        VAR_DEFS.forEach(function (def) { set(def.cssVar, v[def.key]); });
        set('--accent-gold-rgb', rgbTriplet(v.accent));
        set('--on-accent', inkOn(v.accent));
        set('--border-light', light ? 'rgba(0,0,0,.10)' : 'rgba(255,255,255,.10)');
        // 表单控件（设置面板里的输入框/下拉/文本域共用这几个槽位）
        var fieldBg = mix(v.bgSecondary, v.bgTertiary, 0.55);
        set('--ui-field-bg', fieldBg);
        set('--ui-field-bg-hover', mix(fieldBg, v.textPrimary, 0.06));
        set('--ui-field-border', v.borderColor);
        set('--ui-field-text', v.textPrimary);
        set('--ui-field-placeholder', v.textMuted);
        // 悬浮按钮（左上汉堡 / 右上视图切换）
        set('--float-btn-bg', rgba(v.bgSecondary, 0.92));
        set('--float-btn-bg-hover', v.bgSecondary);
        set('--float-btn-border', v.borderColor);
        set('--float-btn-text', v.textSecondary);
        set('--float-btn-text-hover', v.textPrimary);
        // 阴影：浅底轻、深底重，跟各自基调的默认主题一个观感
        set('--shadow-lg', light ? '0 18px 45px rgba(20, 30, 50, .16)' : '0 10px 30px rgba(0, 0, 0, .5)');
        set('--shadow-md', light ? '0 8px 22px rgba(20, 30, 50, .12)' : '0 4px 12px rgba(0, 0, 0, .3)');
        set('color-scheme', light ? 'light' : 'dark');
        lines.push('}');

        // 聊天区遮罩：默认写死深灰、浅色主题写死奶油渐变，这里统一压回主题色
        lines.push('body.custom-theme .chat-area::before{background:' + v.bgTertiary + ';}');
        return lines.join('');
    }

    /**
     * 独立页面（论坛 / Code 工作台 / 图片工作室…）的统一入口：
     * 读 themeMode、挂好全部主题类名、注入当前自定义主题的样式，并清掉上一套的残留。
     * 返回当前生效的自定义主题对象；不是自定义主题（或没有可用主题）时返回 null。
     */
    function applyToBody(mode) {
        if (mode === undefined || mode === null || mode === '') {
            try { mode = localStorage.getItem('themeMode') || 'dark'; } catch (e) { mode = 'dark'; }
        }
        var b = document.body;
        if (!b) return null;
        var theme = mode === 'custom' ? active() : null;
        if (mode === 'custom' && !theme) mode = 'dark'; // 主题被删光 / 数据损坏 → 回退深色
        var isLightBase = mode === 'light' || mode === 'sr' || mode === 'ds' || (mode === 'custom' && theme && theme.base === 'light');
        // 每个类都要显式开/关，否则会残留上一套主题的规则
        b.classList.toggle('light-theme', !!isLightBase);
        b.classList.toggle('sr-theme', mode === 'sr' || mode === 'sr-dark');
        b.classList.toggle('sr-dark-theme', mode === 'sr-dark');
        b.classList.toggle('zzz-theme', mode === 'zzz');
        b.classList.toggle('zzz-old-theme', mode === 'zzz-old');
        b.classList.toggle('wuwa-theme', mode === 'wuwa');
        b.classList.toggle('ds-theme', mode === 'ds' || mode === 'ds-dark');
        b.classList.toggle('ds-dark-theme', mode === 'ds-dark');
        b.classList.toggle('custom-theme', mode === 'custom');

        var styleEl = document.getElementById('mysw-custom-theme-style');
        if (mode === 'custom') {
            var css = buildStyle(theme);
            if (!styleEl) {
                styleEl = document.createElement('style');
                styleEl.id = 'mysw-custom-theme-style';
                document.head.appendChild(styleEl);
            }
            styleEl.textContent = css;
        } else if (styleEl) {
            styleEl.remove();
        }
        document.documentElement.setAttribute('data-theme-mode', mode);
        return mode === 'custom' ? theme : null;
    }

    global.MySWThemes = {
        STORE_KEY: STORE_KEY,
        LEGACY_KEY: LEGACY_KEY,
        LEGACY_BG_KEY: LEGACY_BG_KEY,
        MAX_THEMES: MAX_THEMES,
        STICKER_MAX: STICKER_MAX,
        VAR_DEFS: VAR_DEFS,
        PRESETS: PRESETS,
        safeHex: safeHex,
        hexToRgb: hexToRgb,
        rgbTriplet: rgbTriplet,
        mix: mix,
        rgba: rgba,
        inkOn: inkOn,
        makeId: makeId,
        normalizeTheme: normalizeTheme,
        normalizeStickers: normalizeStickers,
        bgKeyOf: bgKeyOf,
        list: list,
        get: get,
        activeId: activeId,
        active: active,
        setActive: setActive,
        save: save,
        remove: remove,
        buildStyle: buildStyle,
        applyToBody: applyToBody
    };
})(window);
