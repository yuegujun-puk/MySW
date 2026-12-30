/**
 * ppt-lab.js —— 实验室 ·「PPT 工坊」
 * · 自包含、无依赖：给一个主题，AI 先出大纲再逐页写要点；也能把现成的大纲、
 *   笔记、Markdown 直接排版。改字、换配色、调顺序都在界面里完成。
 * · 导出的是真正的 .pptx（Office Open XML），PowerPoint / WPS / 金山文档都能打开；
 *   打包器就在本文件里（store-only ZIP + OOXML），不依赖 JSZip 或任何在线服务，
 *   断网也能导出。演讲者备注会一起写进备注栏。
 * · 草稿与文稿库只存本机（localStorage）。AI 只收到你填的主题、受众与素材。
 * · 关掉「加载 JS 文件设置 → PPT 工坊」后，本文件不会被下载，实验室入口也不会出现。
 */
(function () {
    'use strict';

    /* 功能开关：被关掉时连初始化都不做。论坛 / 文档 / 市场页没引 script-loader，
       所以这里直接读同一份 localStorage，语义和主站保持一致。 */
    function moduleEnabled() {
        try {
            if (window.ScriptLoader && typeof ScriptLoader.isEnabled === 'function') {
                return ScriptLoader.isEnabled('ppt-lab.js');
            }
            var raw = localStorage.getItem('scriptLoadSettings');
            var s = raw ? JSON.parse(raw) : {};
            return !(s && s['ppt-lab.js'] === false);
        } catch (e) { return true; }
    }
    if (!moduleEnabled()) return;

    var DRAFT_KEY = 'mySWPptDraft';
    var LIB_KEY = 'mySWPptLibrary';
    var PREFS_KEY = 'mySWPptPrefs';
    var CUSTOM_KEY = 'mySWPptLayouts';
    var CUSTOM_PREFIX = 'c_';
    var MAX_SLIDES = 30;
    var DECK_VERSION = 1;
    var CANVAS_W = 1280;
    var CANVAS_H = 720;

    var THEMES = [
        {
            id: 'gold', name: '金曜', en: 'Gold',
            bg: '#14161D', surface: '#1E222C', text: '#F4F1E8', muted: '#A9A395',
            accent: '#E6C78A', accent2: '#C9A45C', line: '#333845', dark: true
        },
        {
            id: 'business', name: '商务蓝', en: 'Business',
            bg: '#FFFFFF', surface: '#F2F5FA', text: '#16233A', muted: '#5B6B82',
            accent: '#1F5AA6', accent2: '#2F7DD1', line: '#D8E0EC', dark: false
        },
        {
            id: 'academic', name: '学术绿', en: 'Academic',
            bg: '#FAF7F0', surface: '#F1ECE0', text: '#2B2A26', muted: '#6E6A5E',
            accent: '#2F6B4F', accent2: '#4A8B6B', line: '#DCD4C3', dark: false
        },
        {
            id: 'tech', name: '科技青', en: 'Tech',
            bg: '#0B1220', surface: '#121B2E', text: '#E8F1FF', muted: '#8FA3C0',
            accent: '#35D0BA', accent2: '#4EA8FF', line: '#22314A', dark: true
        },
        {
            id: 'coral', name: '珊瑚橙', en: 'Coral',
            bg: '#FFFDFB', surface: '#FFF1EC', text: '#33231F', muted: '#7A625B',
            accent: '#E8613C', accent2: '#F08A5D', line: '#F0D8CF', dark: false
        },
        {
            id: 'mono', name: '极简黑白', en: 'Mono',
            bg: '#F7F7F7', surface: '#ECECEC', text: '#111111', muted: '#666666',
            accent: '#111111', accent2: '#444444', line: '#D5D5D5', dark: false
        }
    ];

    var LAYOUTS = [
        { id: 'cover', name: '封面', en: 'Cover' },
        { id: 'bullets', name: '要点', en: 'Bullets' },
        { id: 'section', name: '章节', en: 'Section' },
        { id: 'two', name: '双栏', en: 'Two columns' },
        /* 下面三种只在「AI 自排版式」里由模型挑用，手动下拉里也能选 */
        { id: 'cards', name: '卡片', en: 'Cards' },
        { id: 'stats', name: '数据', en: 'Stats' },
        { id: 'timeline', name: '流程', en: 'Timeline' },
        { id: 'quote', name: '引言', en: 'Quote' },
        { id: 'end', name: '结尾', en: 'End' }
    ];

    /* ================= 小工具 ================= */

    function $(sel, root) { return (root || document).querySelector(sel); }
    function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
    function el(tag, cls, html) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (html != null) e.innerHTML = html;
        return e;
    }
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function uid() {
        return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }
    function clamp(n, min, max) { return Math.max(min, Math.min(max, Number(n) || 0)); }
    function pad2(n) { return String(n).padStart(2, '0'); }
    function todayLabel() {
        var d = new Date();
        return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
    }
    function dateStamp() {
        var d = new Date();
        return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
    }
    function nowLabel() {
        var d = new Date();
        return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    }
    function lang() {
        try { return window.SiteI18n && SiteI18n.getLang() === 'en' ? 'en' : 'zh'; } catch (e) { return 'zh'; }
    }
    function t(zh, en) { return lang() === 'en' ? en : zh; }
    function toast(msg, icon) {
        try {
            if (typeof window.showToast === 'function') { window.showToast(msg, icon || 'ri-slideshow-2-line'); return; }
        } catch (e) { /* 忽略 */ }
        console.log('[PPT 工坊]', msg);
    }
    function themeOf(id) {
        for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
        return THEMES[0];
    }

    /* ================= 配色：预设 / AI 生成 / 自定义，统一成同一组 token =================
       THEMES 里的每一项都是 {bg, surface, text, muted, accent, accent2, line, dark}，
       AI 配色与用户自定义配色也归一到这个形状，存进 deck.palette。
       取色一律走 paletteOf(deck)：有 deck.palette 就用它，否则回落到 deck.theme 的预设。 */

    function hexToRgb(hex) {
        var s = String(hex || '').replace('#', '');
        if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
        if (!/^[0-9a-f]{6}$/i.test(s)) return null;
        return { r: parseInt(s.slice(0, 2), 16), g: parseInt(s.slice(2, 4), 16), b: parseInt(s.slice(4, 6), 16) };
    }
    function rgbToHex(r, g, b) {
        function h(n) { return ('0' + Math.max(0, Math.min(255, Math.round(n))).toString(16)).slice(-2); }
        return '#' + (h(r) + h(g) + h(b)).toUpperCase();
    }
    /* 接受 #abc / #aabbcc / aabbcc / rgb(1,2,3)，统一成 #RRGGBB；不认识就返回空串 */
    function normHex(v) {
        var s = String(v == null ? '' : v).trim();
        if (!s) return '';
        var m = s.match(/^rgba?\(([^)]+)\)$/i);
        if (m) {
            var parts = m[1].split(',').slice(0, 3).map(function (x) { return parseFloat(x); });
            if (parts.length < 3 || parts.some(function (n) { return isNaN(n); })) return '';
            return rgbToHex(parts[0], parts[1], parts[2]);
        }
        s = s.replace(/^#/, '');
        if (!/^[0-9a-f]{3}$/i.test(s) && !/^[0-9a-f]{6}$/i.test(s)) return '';
        return normHexRgb(s);
    }
    function normHexRgb(s) {
        if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
        return '#' + s.toUpperCase();
    }
    function mixHex(a, b, ratio) {
        var x = hexToRgb(a), y = hexToRgb(b);
        if (!x || !y) return normHex(a) || normHex(b) || '#000000';
        var t = Math.max(0, Math.min(1, Number(ratio) || 0));
        return rgbToHex(x.r + (y.r - x.r) * t, x.g + (y.g - x.g) * t, x.b + (y.b - x.b) * t);
    }
    function relLum(hex) {
        var c = hexToRgb(hex);
        if (!c) return 0;
        function f(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
        return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    }
    function contrast(a, b) {
        var l1 = relLum(a), l2 = relLum(b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
    function readableOn(bg) { return relLum(bg) < 0.45 ? '#FFFFFF' : '#111111'; }
    /* 文字压不住底色时，往白 / 黑方向逐档抬，直到达标；仍不行就退回纯黑白 */
    function ensureContrast(color, bg, min) {
        var c = normHex(color);
        if (!c) return readableOn(bg);
        if (contrast(c, bg) >= min) return c;
        var toward = relLum(bg) < 0.45 ? '#FFFFFF' : '#000000';
        for (var t = 0.1; t <= 1.0001; t += 0.1) {
            var mixed = mixHex(c, toward, t);
            if (contrast(mixed, bg) >= min) return mixed;
        }
        return readableOn(bg);
    }

    /* AI 配色常见毛病是「灰蒙蒙、字和底分不开」，这里统一兜底：
       缺的 token 用底色派生，底色和文字至少要有一对；对比度不够就自动抬。 */
    function normalizePalette(raw, fallbackId) {
        if (!raw || typeof raw !== 'object') return null;
        var fb = themeOf(fallbackId);
        var bg = normHex(raw.bg || raw.background);
        var text = normHex(raw.text || raw.foreground || raw.fg);
        if (!bg || !text) return null;
        var p = {
            name: cleanInline(raw.name || '').slice(0, 24) || t('AI 配色', 'AI palette'),
            bg: bg,
            text: text,
            surface: normHex(raw.surface || raw.card || ''),
            muted: normHex(raw.muted || raw.secondary || ''),
            accent: normHex(raw.accent || raw.primary || ''),
            accent2: normHex(raw.accent2 || raw.accentSecondary || ''),
            line: normHex(raw.line || raw.border || '')
        };
        p.dark = relLum(p.bg) < 0.45;
        p.surface = p.surface || mixHex(p.bg, p.text, p.dark ? 0.07 : 0.05);
        p.muted = p.muted || mixHex(p.text, p.bg, 0.4);
        p.line = p.line || mixHex(p.text, p.bg, 0.8);
        p.accent = p.accent || fb.accent;
        p.accent2 = p.accent2 || mixHex(p.accent, p.dark ? '#FFFFFF' : '#000000', 0.25);
        p.text = ensureContrast(p.text, p.bg, 6);
        p.muted = ensureContrast(p.muted, p.bg, 3);
        p.accent = ensureContrast(p.accent, p.bg, 2.6);
        p.accent2 = ensureContrast(p.accent2, p.bg, 2.2);
        p.line = ensureContrast(p.line, p.bg, 1.2);
        return p;
    }

    /* 没拿到 AI 配色时的兜底（也用于「AI 决定」但模型没给 palette 的情况）：
       按风格挑一套现成预设，再把主色稍微挪一点，避免和用户上次的完全一样。 */
    function paletteForStyle(style) {
        var map = { business: 'business', academic: 'academic', story: 'gold', lively: 'coral', clean: 'mono' };
        var base = themeOf(map[style] || 'gold');
        return normalizePalette({
            name: t('按风格配色', 'Style palette'),
            bg: base.bg, text: base.text, surface: base.surface,
            muted: base.muted, accent: base.accent, accent2: base.accent2, line: base.line
        }, base.id);
    }

    function paletteOf(deck) {
        var p = deck && deck.palette;
        if (p && p.bg && p.text) return p;
        return themeOf(deck && deck.theme);
    }
    function paletteVars(th) {
        return '--p-bg:' + th.bg + ';--p-surface:' + th.surface + ';--p-text:' + th.text + ';--p-muted:' + th.muted + ';--p-accent:' + th.accent + ';--p-accent2:' + th.accent2 + ';--p-line:' + th.line;
    }
    function sanitizeFilename(name) {
        return String(name || '演示文稿').replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || '演示文稿';
    }
    function downloadBlob(blob, filename) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }
    function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
        return Promise.reject(new Error('no clipboard'));
    }
    /** 中英混排的“视觉长度”：一个汉字算 2，一个西文字符算 1 */
    function textUnits(text) {
        var n = 0;
        Array.from(String(text || '')).forEach(function (ch) {
            n += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? 2 : 1;
        });
        return n;
    }
    function fitPx(text, base, min, maxUnits) {
        var size = base, u = textUnits(text);
        while (u > maxUnits && size > min) { size -= 2; u *= 0.94; }
        return size;
    }
    function cleanInline(s) {
        return String(s == null ? '' : s)
            .replace(/\r/g, '')
            .replace(/\*\*(.+?)\*\*/g, '$1')
            .replace(/__(.+?)__/g, '$1')
            .replace(/`([^`]+)`/g, '$1')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/^\s*[-*+•]\s+/, '')
            .replace(/^\s*\d+[.、)]\s+/, '')
            .replace(/\s+/g, ' ')
            .trim();
    }
    function cleanBlock(s) {
        return String(s == null ? '' : s).replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').trim();
    }
    function splitLines(text) {
        return String(text || '').replace(/\r/g, '').split('\n').map(cleanInline).filter(Boolean);
    }
    function splitSentences(text) {
        return String(text || '')
            .split(/(?<=[。！？!?；;])|\n+/)
            .map(cleanInline).filter(Boolean);
    }

    /* ================= 数据模型 ================= */

    function emptySlide(layout) {
        return {
            id: uid(),
            layout: layout || 'bullets',
            title: '',
            subtitle: '',
            bullets: [],
            left: { heading: '', bullets: [] },
            right: { heading: '', bullets: [] },
            cards: [],
            stats: [],
            steps: [],
            quote: '',
            source: '',
            notes: '',
            /* 自由元素：文本框 / 图片 / 视频 / 形状，任意叠在版式之上 */
            elements: [],
            /* 自定义排版里的「自由文本组件」在本页的改写（extraId -> 文字） */
            customText: {}
        };
    }

    function emptyDeck(title) {
        return {
            v: DECK_VERSION,
            id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            title: title || t('未命名演示文稿', 'Untitled presentation'),
            subtitle: '',
            author: '',
            dateLabel: todayLabel(),
            theme: 'gold',
            palette: null,
            customLayouts: {},
            slides: [],
            createdAt: Date.now(),
            updatedAt: Date.now()
        };
    }

    function starterDeck() {
        var d = emptyDeck(t('未命名演示文稿', 'Untitled presentation'));
        var cover = emptySlide('cover');
        cover.title = t('在这里写下你的主题', 'Write your topic here');
        cover.subtitle = t('点一下文字就能直接改；左侧可以说一个主题让 AI 帮你排', 'Click any text to edit, or describe a topic on the left and let AI draft it');
        cover.kicker = 'PRESENTATION';
        d.slides.push(cover);
        var s = emptySlide('bullets');
        s.title = t('第一页', 'First slide');
        s.bullets = [t('一页只讲一件事', 'One idea per slide'), t('要点短一点，讲的时候再展开', 'Keep bullets short and expand when speaking')];
        d.slides.push(s);
        var end = emptySlide('end');
        end.title = t('谢谢观看', 'Thank you');
        end.subtitle = '';
        d.slides.push(end);
        return d;
    }

    function demoDeck() {
        var d = emptyDeck(t('把想法变成一场好演示', 'Turn an idea into a good presentation'));
        d.author = t('My SW · PPT 工坊', 'My SW · PPT Studio');
        d.theme = 'gold';
        function s(layout, data) {
            var x = emptySlide(layout);
            Object.keys(data || {}).forEach(function (k) { x[k] = data[k]; });
            return x;
        }
        d.slides = [
            s('cover', {
                title: t('把想法变成一场好演示', 'Turn an idea into a good presentation'),
                subtitle: t('从一句主题到一套能直接放映的幻灯片', 'From one topic to a deck you can present'),
                kicker: 'MY SW · PPT STUDIO'
            }),
            s('bullets', {
                title: t('先想清楚三件事', 'Decide three things first'),
                bullets: [
                    t('听众是谁：他们关心什么、已经知道什么', 'Who is listening: what they care about and already know'),
                    t('只讲一件事：一句话说清你要他们记住什么', 'One takeaway: say in one sentence what they should remember'),
                    t('用证据说话：数字、例子、前后对比', 'Show evidence: numbers, examples, before and after')
                ],
                notes: t('先问听众，再定内容；不要一上来就套模板。', 'Ask about the audience before writing content; do not start from a template.')
            }),
            s('section', {
                title: t('结构比模板重要', 'Structure matters more than a template'),
                subtitle: t('封面 · 章节 · 要点 · 引言 · 结尾', 'Cover · Section · Points · Quote · End')
            }),
            s('two', {
                title: t('两种常见结构', 'Two common structures'),
                left: {
                    heading: t('问题 — 方案', 'Problem — Solution'),
                    bullets: [t('现状与痛点', 'Current state and pain'), t('为什么会这样', 'Why it happens'), t('你的方案', 'Your solution'), t('收益与代价', 'Benefits and costs')]
                },
                right: {
                    heading: t('过去 — 现在 — 未来', 'Past — Present — Future'),
                    bullets: [t('起点', 'Starting point'), t('转折', 'Turning point'), t('今天', 'Today'), t('下一步', 'Next step')]
                }
            }),
            s('quote', {
                quote: t('一页只讲一件事，一页只留一句话。', 'One idea per slide, one sentence per slide.'),
                source: t('演示设计的第一原则', 'The first rule of presentation design')
            }),
            s('bullets', {
                title: t('导出之后还能改', 'Still editable after export'),
                bullets: [
                    t('导出的 .pptx 是真正的 PowerPoint 文件，文字、配色、备注都在', 'The .pptx is a real PowerPoint file with text, colours and notes'),
                    t('WPS、金山文档、Office 365 都能直接打开', 'Opens in WPS, Kingsoft Docs and Office 365'),
                    t('想换配色，回这里点一下就能重新导出', 'Change the theme here and export again')
                ]
            }),
            s('end', {
                title: t('谢谢观看', 'Thank you'),
                subtitle: t('现在，去讲你的故事', 'Now go tell your story')
            })
        ];
        return normalizeDeck(d);
    }

    /* ================= 自定义排版样式 =================
       结构：{ v, id: 'c_xxx', name, bg: 'bg'|'surface', comps: { kicker|title|subtitle|rule|bullets|quote|source|foot|num: {...} } }
       每个组件记录自己的位置 / 宽度 / 字号 / 对齐 / 颜色 / 是否显示。
       样式存在 localStorage（mySWPptLayouts），可导出成 JSON 分享给别人的 PPT 工坊导入。 */

    var CUSTOM_COMPS = [
        { key: 'kicker', name: '眉标', en: 'Kicker' },
        { key: 'title', name: '标题', en: 'Title' },
        { key: 'subtitle', name: '副标题', en: 'Subtitle' },
        { key: 'rule', name: '装饰线', en: 'Rule' },
        { key: 'bullets', name: '要点', en: 'Bullets' },
        { key: 'quote', name: '引言', en: 'Quote' },
        { key: 'source', name: '出处', en: 'Source' },
        { key: 'foot', name: '页脚', en: 'Footer' },
        { key: 'num', name: '页码', en: 'Page no.' }
    ];

    function customCompDefaults(base) {
        var c = {
            kicker: { show: true, x: 64, y: 58, w: 1100, size: 13, align: 'left', color: 'muted' },
            subtitle: { show: false, x: 64, y: 540, w: 1140, size: 20, align: 'left', color: 'muted' },
            title: { show: true, x: 64, y: 96, w: 1120, size: 44, align: 'left', color: 'text' },
            rule: { show: true, x: 64, y: 178, w: 80, h: 5, size: 0, align: 'left', color: 'accent' },
            bullets: { show: true, x: 64, y: 225, w: 1140, size: 27, align: 'left', color: 'text' },
            quote: { show: false, x: 120, y: 180, w: 1040, size: 44, align: 'center', color: 'text' },
            source: { show: false, x: 120, y: 515, w: 1040, size: 18, align: 'center', color: 'muted' },
            foot: { show: true, x: 64, y: 660, w: 900, size: 13, align: 'left', color: 'muted' },
            num: { show: true, x: 1136, y: 660, w: 80, size: 13, align: 'right', color: 'muted' }
        };
        if (base === 'cover') {
            c.kicker = { show: true, x: 66, y: 58, w: 1100, size: 13, align: 'left', color: 'muted' };
            c.title = { show: true, x: 66, y: 190, w: 900, size: 62, align: 'left', color: 'text' };
            c.rule = { show: true, x: 66, y: 420, w: 90, h: 5, align: 'left', color: 'accent' };
            c.subtitle = { show: true, x: 66, y: 443, w: 900, size: 24, align: 'left', color: 'muted' };
            c.bullets = { show: false, x: 64, y: 225, w: 1140, size: 27, align: 'left', color: 'text' };
            c.foot = { show: true, x: 66, y: 646, w: 900, size: 14, align: 'left', color: 'muted' };
            c.num = { show: false, x: 1136, y: 660, w: 80, size: 13, align: 'right', color: 'muted' };
        } else if (base === 'quote') {
            c.kicker = { show: false, x: 64, y: 58, w: 1100, size: 13, align: 'left', color: 'muted' };
            c.title = { show: false, x: 64, y: 96, w: 1120, size: 44, align: 'left', color: 'text' };
            c.rule = { show: true, x: 600, y: 490, w: 80, h: 5, align: 'left', color: 'accent' };
            c.bullets = { show: false, x: 64, y: 225, w: 1140, size: 27, align: 'left', color: 'text' };
            c.quote = { show: true, x: 120, y: 180, w: 1040, size: 44, align: 'center', color: 'text' };
            c.source = { show: true, x: 120, y: 515, w: 1040, size: 18, align: 'center', color: 'muted' };
        }
        return c;
    }

    function clampNum(v, min, max, fallback) {
        var n = Number(v);
        if (!isFinite(n)) n = fallback;
        return Math.max(min, Math.min(max, Math.round(n * 10) / 10));
    }

    function normalizeCustomComps(raw) {
        raw = raw && typeof raw === 'object' ? raw : {};
        var out = {};
        CUSTOM_COMPS.forEach(function (def) {
            var d = customCompDefaults('bullets')[def.key];
            var c = raw[def.key] && typeof raw[def.key] === 'object' ? raw[def.key] : {};
            var item = {
                show: c.show !== false,
                x: clampNum(c.x, 0, CANVAS_W, d.x),
                y: clampNum(c.y, 0, CANVAS_H, d.y),
                w: clampNum(c.w, 20, CANVAS_W, d.w),
                size: clampNum(c.size != null ? c.size : d.size, 8, 140, d.size),
                align: (c.align === 'center' || c.align === 'right') ? c.align : 'left',
                color: (c.color === 'accent' || c.color === 'muted' || c.color === 'text') ? c.color : d.color
            };
            if (def.key === 'rule') item.h = clampNum(c.h != null ? c.h : d.h, 1, 60, d.h || 5);
            if (item.x + item.w > CANVAS_W) item.w = Math.max(20, CANVAS_W - item.x);
            out[def.key] = item;
        });
        return out;
    }

    function normalizeCustomLayout(raw) {
        if (!raw || typeof raw !== 'object') return null;
        var name = cleanInline(raw.name || raw.title || '').slice(0, 40);
        if (!name) name = t('自定义排版', 'Custom layout');
        var id = String(raw.id || '').replace(/[^\w-]/g, '').toLowerCase();
        if (!id || id.indexOf(CUSTOM_PREFIX) !== 0) id = CUSTOM_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        return {
            v: 2,
            id: id,
            name: name,
            bg: raw.bg === 'surface' ? 'surface' : 'bg',
            bgImage: typeof raw.bgImage === 'string' && /^data:image\//i.test(raw.bgImage) ? raw.bgImage : '',
            comps: normalizeCustomComps(raw.comps || raw.components || {}),
            /* 样式里自由添加的组件：文本 / 图片 / 视频 / 形状 / 线条 */
            extras: normalizeElements(raw.extras || raw.elements || [])
        };
    }

    function loadCustomLayouts() {
        try {
            var raw = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]');
            if (!Array.isArray(raw)) return [];
            return raw.map(normalizeCustomLayout).filter(Boolean);
        } catch (e) { return []; }
    }

    function saveCustomLayouts(list) {
        try {
            localStorage.setItem(CUSTOM_KEY, JSON.stringify(list));
            return true;
        } catch (e) {
            toast(t('自定义排版保存失败：本机存储不可用或已满', 'Could not save custom layouts: local storage is unavailable or full'), 'ri-error-warning-line');
            return false;
        }
    }

    function customLayoutById(id) {
        var list = loadCustomLayouts();
        for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
        return null;
    }

    /* 先看文稿自带的（导入 JSON 时随文稿一起带进来），再看本机样式库 */
    function customLayoutSpec(id, deck) {
        if (!id || String(id).indexOf(CUSTOM_PREFIX) !== 0) return null;
        if (deck && deck.customLayouts && deck.customLayouts[id]) {
            var own = normalizeCustomLayout(Object.assign({ id: id }, deck.customLayouts[id]));
            if (own) return own;
        }
        return customLayoutById(id);
    }

    function isCustomLayoutId(id) {
        return typeof id === 'string' && id.indexOf(CUSTOM_PREFIX) === 0;
    }

    function customColorVar(role) {
        return role === 'accent' ? 'var(--p-accent)' : role === 'muted' ? 'var(--p-muted)' : 'var(--p-text)';
    }

    function customCompBoxStyle(c, extra) {
        var st = 'position:absolute;left:' + c.x + 'px;top:' + c.y + 'px;width:' + c.w + 'px;';
        if (extra) st += extra;
        st += 'text-align:' + (c.align || 'left') + ';color:' + customColorVar(c.color) + ';';
        return st;
    }

    function customSlideBody(spec, slide, deck, editable, idx, total, opts) {
        opts = opts || {};
        var comps = spec.comps || {};
        var xml = [];
        function ed(path, cls, tag, text, style) {
            var attrs = editable ? ' contenteditable="true" data-edit="' + path + '"' : '';
            var ph = editable ? ' data-ph="' + xesc(t('点这里输入', 'Click to type')) + '"' : '';
            return '<' + tag + ' class="' + cls + '"' + attrs + ph + ' style="' + style + '">' + xesc(text || '') + '</' + tag + '>';
        }
        function showOf(key) { return comps[key] && comps[key].show; }

        if (showOf('kicker')) {
            var ck = comps.kicker;
            xml.push(ed('kicker', 'ppt-c-kicker', 'div', slide.kicker || (deck.title || '').toUpperCase(),
                customCompBoxStyle(ck, 'font-size:' + ck.size + 'px;font-weight:600;letter-spacing:2px;line-height:1.25;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;')));
        }
        if (showOf('title')) {
            var ct = comps.title;
            xml.push(ed('title', 'ppt-c-title', 'h1', slide.title,
                customCompBoxStyle(ct, 'font-size:' + ct.size + 'px;font-weight:800;line-height:1.16;letter-spacing:-.5px;white-space:pre-wrap;overflow-wrap:anywhere;outline:none;')));
        }
        if (showOf('rule')) {
            var cr = comps.rule;
            xml.push('<div class="ppt-c-rule" style="position:absolute;left:' + cr.x + 'px;top:' + cr.y + 'px;width:' + cr.w + 'px;height:' + (cr.h || 5) + 'px;background:' + customColorVar(cr.color) + ';border-radius:2px"></div>');
        }
        if (showOf('subtitle')) {
            var cs = comps.subtitle;
            xml.push(ed('subtitle', 'ppt-c-sub', 'p', slide.subtitle,
                customCompBoxStyle(cs, 'font-size:' + cs.size + 'px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;outline:none;')));
        }
        if (showOf('bullets')) {
            var cb = comps.bullets;
            var list = (slide.bullets && slide.bullets.length) ? slide.bullets.slice(0, 8) : (editable ? [''] : []);
            var itemsHtml = list.map(function (b) {
                return '<div' + (editable ? ' data-ph="' + xesc(t('写一条要点，回车换行', 'Write a point, Enter for a new line')) + '"' : '') + '>' + xesc(b || '') + '</div>';
            }).join('');
            xml.push('<div class="ppt-bullets ppt-c-bullets"' + (editable ? ' contenteditable="true" data-edit="bullets"' : '') +
                ' style="position:absolute;left:' + cb.x + 'px;top:' + cb.y + 'px;width:' + cb.w + 'px;font-size:' + cb.size + 'px;gap:' + Math.max(6, Math.round(cb.size * 0.62)) + 'px;color:' + customColorVar(cb.color) + ';text-align:' + (cb.align || 'left') + '">' + itemsHtml + '</div>');
        }
        if (showOf('quote')) {
            var cq = comps.quote;
            xml.push(ed('quote', 'ppt-c-quote', 'blockquote', slide.quote || slide.title,
                customCompBoxStyle(cq, 'font-size:' + cq.size + 'px;line-height:1.38;font-weight:700;white-space:pre-wrap;overflow-wrap:anywhere;outline:none;')));
        }
        if (showOf('source')) {
            var csrc = comps.source;
            xml.push(ed('source', 'ppt-c-source', 'div', slide.source,
                customCompBoxStyle(csrc, 'font-size:' + csrc.size + 'px;line-height:1.5;white-space:pre-wrap;outline:none;')));
        }
        if (showOf('foot')) {
            var cf = comps.foot;
            xml.push('<div class="ppt-c-foot" style="' + customCompBoxStyle(cf, 'font-size:' + cf.size + 'px;opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;') + '">' + xesc(deck.title || '') + '</div>');
        }
        if (showOf('num')) {
            var cn = comps.num;
            xml.push('<div class="ppt-c-num" style="' + customCompBoxStyle(cn, 'font-size:' + cn.size + 'px;opacity:.8;letter-spacing:1px;') + '">' + pad2(idx + 1) + ' / ' + pad2(total) + '</div>');
        }
        /* 样式里自由添加的组件：文本可逐页改写，图片 / 视频 / 形状原样叠上去 */
        (spec.extras || []).forEach(function (ex) {
            var override = null;
            if (ex.type === 'text' && slide.customText && typeof slide.customText[ex.id] === 'string') override = slide.customText[ex.id];
            xml.push(elementHtml(ex, deck, {
                editable: editable,
                customEl: true,
                customTextEditable: ex.type === 'text',
                editing: opts.editingCustom === ex.id,
                textOverride: override
            }));
        });
        return xml.join('');
    }

    function customSampleSlide(spec) {
        var s = emptySlide(spec.id);
        s.kicker = 'SAMPLE';
        s.title = t('示例标题，拖动组件调整位置', 'Sample title, drag a component to move it');
        s.subtitle = t('这是一行副标题，点开右侧可以改字号与颜色', 'A subtitle line: change its size and colour on the right');
        s.bullets = [
            t('把标题、要点、装饰线拖到喜欢的位置', 'Drag title, bullets and the rule where you like'),
            t('每项都能单独设置字号、对齐和颜色', 'Each item has its own size, alignment and colour'),
            t('保存后新建页面时就能选到这套样式', 'Save it and pick it when adding a new slide')
        ];
        s.quote = t('一页只讲一件事，一页只留一句话。', 'One idea per slide, one sentence per slide.');
        s.source = t('你的署名', 'Your name');
        return s;
    }

    function customSampleDeck(spec) {
        var d = emptyDeck(t('演示文稿', 'Presentation'));
        var sl = customSampleSlide(spec);
        d.slides = [sl, sl];
        d.customLayouts[spec.id] = spec;
        return d;
    }

    /* 让当前文稿的「自定义排版」跟随幻灯片引用：导出 JSON 时能一起带走 */
    function collectDeckLayouts(deck) {
        var map = {};
        (deck && deck.slides || []).forEach(function (s) {
            var spec = customLayoutSpec(s.layout, deck);
            if (spec) map[s.layout] = spec;
        });
        return map;
    }

    function adoptDeckLayouts(deck) {
        if (!deck || !deck.customLayouts) return;
        var store = loadCustomLayouts();
        var changed = false;
        Object.keys(deck.customLayouts).forEach(function (id) {
            var spec = normalizeCustomLayout(Object.assign({ id: id }, deck.customLayouts[id]));
            if (!spec) return;
            var i = store.findIndex(function (x) { return x.id === spec.id; });
            if (i < 0) { store.push(spec); changed = true; }
        });
        if (changed) saveCustomLayouts(store);
    }

    /* 把要点按「标题：说明」拆成卡片；没有冒号就整条当说明 */
    function cardsFromBullets(bullets) {
        return (bullets || []).slice(0, 4).map(function (b) {
            var m = String(b).match(/^([^：:]{2,14})[：:]\s*(.+)$/);
            return m ? { heading: m[1], text: m[2].slice(0, 110) } : { heading: '', text: String(b).slice(0, 110) };
        });
    }

    /* ================= 自由元素：文本 / 图片 / 视频 / 形状 =================
       每一页都可以在版式之上自由叠元素（slide.elements），自定义排版里也能
       随意添加同类组件（layout.extras）。坐标统一用 1280×720 画布像素。 */

    var EL_TYPES = ['text', 'image', 'video', 'shape'];
    var EL_SHAPES = ['rect', 'round', 'ellipse', 'triangle', 'diamond', 'arrow', 'line'];
    var EL_FONTS = {
        '': '',
        sans: '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif',
        serif: '"Songti SC","SimSun","Noto Serif CJK SC",serif',
        kai: '"Kaiti SC","KaiTi","STKaiti",serif',
        mono: '"Consolas","Menlo","Courier New",monospace',
        enserif: 'Georgia,"Times New Roman",serif'
    };
    var EL_FONT_LABELS = [
        ['', '默认字体', 'Default'],
        ['sans', '黑体 / 无衬线', 'Sans-serif'],
        ['serif', '宋体 / 衬线', 'Serif (CJK)'],
        ['kai', '楷体', 'Kai'],
        ['mono', '等宽', 'Monospace'],
        ['enserif', '英文衬线', 'Georgia']
    ];
    var COLOR_TOKENS = ['text', 'muted', 'accent', 'accent2', 'surface', 'bg', 'line'];

    function isColorToken(v) { return COLOR_TOKENS.indexOf(String(v || '')) >= 0; }
    function resolveColor(v, th, fallback) {
        var s = String(v == null ? '' : v).trim();
        if (!s) return fallback || '';
        if (isColorToken(s)) return th[s] || fallback || '';
        return normHex(s) || fallback || '';
    }
    function normColorValue(v, fallback) {
        var s = String(v == null ? '' : v).trim();
        if (!s) return fallback == null ? '' : fallback;
        if (isColorToken(s)) return s;
        var h = normHex(s);
        return h || (fallback == null ? '' : fallback);
    }
    function fontCss(key) { return EL_FONTS[key] || ''; }

    function emptyElement(type, extra) {
        var base = {
            id: 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            type: EL_TYPES.indexOf(type) >= 0 ? type : 'text',
            x: 160, y: 200, w: 460, h: 140,
            rot: 0, opacity: 1, locked: false
        };
        if (base.type === 'text') {
            base.text = t('双击编辑文字', 'Double-click to edit');
            base.size = 32; base.color = 'text'; base.bold = false; base.italic = false;
            base.align = 'left'; base.valign = 'top'; base.lineHeight = 1.35;
            base.letterSpacing = 0; base.font = ''; base.bg = ''; base.radius = 0;
            base.border = ''; base.borderWidth = 0; base.padding = 0;
        } else if (base.type === 'shape') {
            base.shape = 'rect'; base.fill = 'accent'; base.fill2 = '';
            base.stroke = ''; base.strokeWidth = 0; base.radius = 0;
        } else if (base.type === 'image') {
            base.src = ''; base.fit = 'cover'; base.radius = 0;
            base.border = ''; base.borderWidth = 0; base.alt = '';
        } else if (base.type === 'video') {
            base.src = ''; base.poster = ''; base.controls = true;
            base.autoplay = false; base.loop = false; base.muted = true; base.radius = 0;
        }
        if (extra) Object.keys(extra).forEach(function (k) { base[k] = extra[k]; });
        return normalizeElement(base);
    }

    function normalizeElement(raw) {
        raw = raw && typeof raw === 'object' ? raw : {};
        var type = EL_TYPES.indexOf(raw.type) >= 0 ? raw.type : 'text';
        var out = {
            id: String(raw.id || '').replace(/[^\w-]/g, '').slice(0, 40) || ('e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
            type: type,
            x: clampNum(raw.x, -800, CANVAS_W + 800, 160),
            y: clampNum(raw.y, -800, CANVAS_H + 800, 160),
            w: clampNum(raw.w, 8, 3200, 460),
            h: clampNum(raw.h, 8, 3200, 140),
            rot: clampNum(raw.rot, -360, 360, 0),
            opacity: clampNum(raw.opacity != null ? raw.opacity : 1, 0, 1, 1),
            locked: !!raw.locked
        };
        if (type === 'text') {
            out.text = raw.text == null ? '' : String(raw.text).slice(0, 4000);
            out.size = clampNum(raw.size, 6, 260, 32);
            out.color = normColorValue(raw.color, 'text');
            out.bold = !!raw.bold;
            out.italic = !!raw.italic;
            out.align = (raw.align === 'center' || raw.align === 'right') ? raw.align : 'left';
            out.valign = (raw.valign === 'middle' || raw.valign === 'bottom') ? raw.valign : 'top';
            out.lineHeight = clampNum(raw.lineHeight != null ? raw.lineHeight : 1.35, 0.8, 3, 1.35);
            out.letterSpacing = clampNum(raw.letterSpacing, -3, 30, 0);
            out.font = EL_FONTS[raw.font] != null ? raw.font : '';
            out.bg = normColorValue(raw.bg, '');
            out.radius = clampNum(raw.radius, 0, 400, 0);
            out.border = normColorValue(raw.border, '');
            out.borderWidth = clampNum(raw.borderWidth, 0, 30, 0);
            out.padding = clampNum(raw.padding, 0, 120, 0);
        } else if (type === 'shape') {
            out.shape = EL_SHAPES.indexOf(raw.shape) >= 0 ? raw.shape : 'rect';
            out.fill = normColorValue(raw.fill, 'accent');
            out.fill2 = normColorValue(raw.fill2, '');
            out.stroke = normColorValue(raw.stroke, '');
            out.strokeWidth = clampNum(raw.strokeWidth, 0, 40, 0);
            out.radius = clampNum(raw.radius, 0, 600, 0);
        } else if (type === 'image') {
            out.src = typeof raw.src === 'string' ? raw.src.slice(0, 12000000) : '';
            out.fit = raw.fit === 'contain' ? 'contain' : 'cover';
            out.radius = clampNum(raw.radius, 0, 600, 0);
            out.border = normColorValue(raw.border, '');
            out.borderWidth = clampNum(raw.borderWidth, 0, 30, 0);
            out.alt = String(raw.alt || '').slice(0, 120);
        } else if (type === 'video') {
            out.src = typeof raw.src === 'string' ? raw.src.slice(0, 2000) : '';
            out.poster = typeof raw.poster === 'string' ? raw.poster.slice(0, 4000000) : '';
            out.controls = raw.controls !== false;
            out.autoplay = !!raw.autoplay;
            out.loop = !!raw.loop;
            out.muted = raw.muted !== false;
            out.radius = clampNum(raw.radius, 0, 600, 0);
        }
        return out;
    }

    function normalizeElements(list) {
        if (!Array.isArray(list)) return [];
        return list.slice(0, 80).map(normalizeElement).filter(function (x) { return x && x.id; });
    }

    /* ---------- 媒体：上传的视频存 IndexedDB，图片压成 data URL ---------- */

    var MEDIA_DB = 'my-sw-ppt-media';
    var MEDIA_STORE = 'media';
    var videoUrlCache = {};
    var videoPending = {};
    var mediaDbPromise = null;

    function openMediaDb() {
        if (mediaDbPromise) return mediaDbPromise;
        mediaDbPromise = new Promise(function (resolve, reject) {
            if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
            var req = indexedDB.open(MEDIA_DB, 1);
            req.onupgradeneeded = function () {
                var db = req.result;
                if (!db.objectStoreNames.contains(MEDIA_STORE)) db.createObjectStore(MEDIA_STORE, { keyPath: 'id' });
            };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { reject(req.error || new Error('indexedDB open failed')); };
        });
        return mediaDbPromise;
    }
    function mediaSaveBlob(blob, name) {
        return openMediaDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var id = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
                var tx = db.transaction(MEDIA_STORE, 'readwrite');
                tx.objectStore(MEDIA_STORE).put({ id: id, blob: blob, name: name || 'video.mp4', type: blob.type || 'video/mp4', createdAt: Date.now() });
                tx.oncomplete = function () { resolve(id); };
                tx.onerror = function () { reject(tx.error || new Error('save failed')); };
            });
        });
    }
    function mediaLoadBlob(id) {
        return openMediaDb().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(MEDIA_STORE, 'readonly');
                var req = tx.objectStore(MEDIA_STORE).get(id);
                req.onsuccess = function () { resolve(req.result || null); };
                req.onerror = function () { reject(req.error || new Error('load failed')); };
            });
        });
    }
    function videoSrcOf(el) {
        if (!el || !el.src) return '';
        var s = String(el.src);
        if (s.indexOf('idbvideo:') === 0) {
            var id = s.slice(9);
            if (videoUrlCache[id]) return videoUrlCache[id];
            if (!videoPending[id]) {
                videoPending[id] = true;
                mediaLoadBlob(id).then(function (rec) {
                    if (rec && rec.blob) {
                        videoUrlCache[id] = URL.createObjectURL(rec.blob);
                        if (stage && state.deck) { renderCanvas(); renderList(); }
                    }
                }).catch(function () { /* 忽略 */ }).finally(function () { videoPending[id] = false; });
            }
            return '';
        }
        return s;
    }
    function preloadDeckMedia(deck) {
        if (!deck) return Promise.resolve();
        var ids = {};
        function scanEl(el) {
            if (el && el.type === 'video' && typeof el.src === 'string' && el.src.indexOf('idbvideo:') === 0) ids[el.src.slice(9)] = 1;
        }
        (deck.slides || []).forEach(function (sl) {
            (sl.elements || []).forEach(scanEl);
        });
        Object.keys(deck.customLayouts || {}).forEach(function (k) {
            ((deck.customLayouts[k] && deck.customLayouts[k].extras) || []).forEach(scanEl);
        });
        try {
            loadCustomLayouts().forEach(function (spec) { (spec.extras || []).forEach(scanEl); });
        } catch (e) { /* 忽略 */ }
        var list = Object.keys(ids).filter(function (id) { return !videoUrlCache[id]; });
        if (!list.length) return Promise.resolve();
        return Promise.all(list.map(function (id) {
            return mediaLoadBlob(id).then(function (rec) {
                if (rec && rec.blob) videoUrlCache[id] = URL.createObjectURL(rec.blob);
            }).catch(function () { /* 忽略 */ });
        }));
    }

    function blobToDataUrl(blob) {
        return new Promise(function (resolve, reject) {
            var r = new FileReader();
            r.onload = function () { resolve(String(r.result || '')); };
            r.onerror = function () { reject(r.error || new Error('read failed')); };
            r.readAsDataURL(blob);
        });
    }
    function readFileAsDataUrl(file) {
        return new Promise(function (resolve, reject) {
            var r = new FileReader();
            r.onload = function () { resolve(String(r.result || '')); };
            r.onerror = function () { reject(r.error || new Error('read failed')); };
            r.readAsDataURL(file);
        });
    }
    function loadImg(src) {
        return new Promise(function (resolve, reject) {
            var img = new Image();
            img.onload = function () { resolve(img); };
            img.onerror = function () { reject(new Error('image load failed')); };
            img.src = src;
        });
    }
    /* 统一压到 maxEdge 内：PNG 小图保留 PNG，其余转 JPEG，避免撑爆 localStorage */
    function compressImageDataUrl(src, maxEdge) {
        return loadImg(src).then(function (img) {
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            if (!w || !h) return src;
            var edge = maxEdge || 1600;
            var scale = Math.min(1, edge / Math.max(w, h));
            var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
            var cv = document.createElement('canvas');
            cv.width = cw; cv.height = ch;
            var cx = cv.getContext('2d');
            cx.fillStyle = '#FFFFFF';
            cx.fillRect(0, 0, cw, ch);
            cx.drawImage(img, 0, 0, cw, ch);
            var isPng = /^data:image\/png/i.test(src);
            var out = isPng ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.84);
            if (isPng && out.length > 1200000) out = cv.toDataURL('image/jpeg', 0.86);
            return out;
        }).catch(function () { return src; });
    }
    function compressImageFile(file, maxEdge) {
        return readFileAsDataUrl(file).then(function (url) {
            return compressImageDataUrl(url, maxEdge || 1600);
        });
    }
    function dataUrlToBytes(dataUrl) {
        try {
            var m = /^data:([^;,]+)?(;base64)?,(.*)$/i.exec(String(dataUrl || ''));
            if (!m) return null;
            var mime = m[1] || 'application/octet-stream';
            var bytes;
            if (m[2]) {
                var bin = atob(m[3]);
                bytes = new Uint8Array(bin.length);
                for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            } else {
                bytes = new TextEncoder().encode(decodeURIComponent(m[3]));
            }
            return { bytes: bytes, mime: mime };
        } catch (e) { return null; }
    }
    function extForMime(mime) {
        var m = String(mime || '').toLowerCase();
        if (m.indexOf('png') >= 0) return 'png';
        if (m.indexOf('jpeg') >= 0 || m.indexOf('jpg') >= 0) return 'jpeg';
        if (m.indexOf('gif') >= 0) return 'gif';
        if (m.indexOf('webp') >= 0) return 'webp';
        if (m.indexOf('mp4') >= 0) return 'mp4';
        if (m.indexOf('webm') >= 0) return 'webm';
        if (m.indexOf('quicktime') >= 0) return 'mov';
        return 'png';
    }
    function directVideoUrl(src) {
        return /^data:video\//i.test(src) || /\.(mp4|webm|ogv|ogg|mov|m4v)([?#]|$)/i.test(src) || /^blob:/i.test(src);
    }
    function videoEmbedUrl(src) {
        var s = String(src || '').trim();
        var m = s.match(/(?:youtube\.com\/watch\?[^#]*v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{6,})/i);
        if (m) return 'https://www.youtube.com/embed/' + m[1];
        m = s.match(/youtube\.com\/embed\/([\w-]{6,})/i);
        if (m) return 'https://www.youtube.com/embed/' + m[1];
        m = s.match(/bilibili\.com\/video\/(BV[\w]+|av\d+)/i);
        if (m) return 'https://player.bilibili.com/player.html?bvid=' + m[1] + '&autoplay=0';
        if (/player\.bilibili\.com\//i.test(s) || /youtube\.com\/embed\//i.test(s)) return s;
        return '';
    }
    function makeDefaultPoster() {
        try {
            var cv = document.createElement('canvas');
            cv.width = 640; cv.height = 360;
            var cx = cv.getContext('2d');
            var g = cx.createLinearGradient(0, 0, 640, 360);
            g.addColorStop(0, '#1b2030'); g.addColorStop(1, '#0b0d14');
            cx.fillStyle = g; cx.fillRect(0, 0, 640, 360);
            cx.fillStyle = 'rgba(230,199,138,.92)';
            cx.beginPath();
            cx.moveTo(292, 136); cx.lineTo(292, 224); cx.lineTo(368, 180); cx.closePath(); cx.fill();
            cx.font = '600 18px sans-serif'; cx.fillStyle = 'rgba(255,255,255,.55)';
            cx.textAlign = 'center'; cx.fillText('VIDEO', 320, 262);
            return cv.toDataURL('image/jpeg', 0.72);
        } catch (e) { return ''; }
    }
    function captureVideoPoster(url) {
        return new Promise(function (resolve) {
            var done = false;
            var timer = setTimeout(function () { finish(''); }, 2600);
            var v = document.createElement('video');
            function finish(p) {
                if (done) return; done = true;
                clearTimeout(timer);
                try { v.removeAttribute('src'); v.load(); } catch (e) { /* 忽略 */ }
                resolve(p || '');
            }
            v.muted = true; v.playsInline = true; v.preload = 'metadata';
            v.addEventListener('loadeddata', function () {
                try {
                    v.currentTime = Math.min(0.3, (v.duration || 1) / 3);
                } catch (e) { draw(); }
            });
            v.addEventListener('seeked', draw);
            v.addEventListener('error', function () { finish(''); });
            function draw() {
                try {
                    var cv = document.createElement('canvas');
                    cv.width = 640; cv.height = 360;
                    var cx = cv.getContext('2d');
                    var vr = v.videoWidth / Math.max(1, v.videoHeight) || 16 / 9;
                    var sw = vr > 16 / 9 ? v.videoHeight * 16 / 9 : v.videoWidth;
                    var sh = vr > 16 / 9 ? v.videoHeight : v.videoWidth * 9 / 16;
                    var sx = (v.videoWidth - sw) / 2, sy = (v.videoHeight - sh) / 2;
                    cx.drawImage(v, sx, sy, sw, sh, 0, 0, 640, 360);
                    finish(cv.toDataURL('image/jpeg', 0.72));
                } catch (e) { finish(''); }
            }
            v.src = url;
        });
    }

    /* ---------- 元素 DOM ---------- */

    function elementBoxStyle(el, extra) {
        var st = 'left:' + el.x + 'px;top:' + el.y + 'px;width:' + el.w + 'px;height:' + el.h + 'px;opacity:' + el.opacity + ';';
        if (el.rot) st += 'transform:rotate(' + el.rot + 'deg);';
        if (extra) st += extra;
        return st;
    }
    function shapeClipClass(shape) {
        if (shape === 'triangle') return ' ppt-shape-triangle';
        if (shape === 'diamond') return ' ppt-shape-diamond';
        if (shape === 'arrow') return ' ppt-shape-arrow';
        return '';
    }
    function videoInnerHtml(el, editable, present) {
        var url = videoSrcOf(el);
        var poster = el.poster ? ' poster="' + xesc(el.poster) + '"' : '';
        if (!el.src) {
            return '<div class="ppt-el-ph"><i class="ri-video-line"></i>' + t('视频：点右侧「换视频」', 'Video: use Replace on the right') + '</div>';
        }
        var embed = videoEmbedUrl(el.src);
        if (embed) {
            return '<iframe src="' + xesc(embed) + '" allowfullscreen loading="lazy" referrerpolicy="no-referrer" title="video" style="width:100%;height:100%;border:0;display:block' + (editable ? ';pointer-events:none' : '') + '"></iframe>';
        }
        if (directVideoUrl(el.src) || el.src.indexOf('idbvideo:') === 0) {
            if (!url) return '<div class="ppt-el-ph"><i class="ri-loader-4-line ppt-spin"></i>' + t('正在加载视频…', 'Loading video…') + '</div>';
            var attrs = 'src="' + xesc(url) + '"' + poster + ' preload="metadata" playsinline';
            if (el.controls && (present || !editable)) attrs += ' controls';
            if (el.loop) attrs += ' loop';
            if (el.muted) attrs += ' muted';
            if (el.autoplay && (present || !editable)) attrs += ' autoplay';
            if (editable) attrs += ' style="pointer-events:none"';
            return '<video ' + attrs + '></video>';
        }
        return '<div class="ppt-el-ph"><i class="ri-link"></i>' + t('无法嵌入这个视频地址，换一个 MP4 直链或 YouTube / Bilibili 链接', 'Cannot embed this URL; use an MP4 link or YouTube / Bilibili') + '</div>';
    }

    function elementHtml(el, deck, opts) {
        opts = opts || {};
        var th = paletteOf(deck);
        var editable = !!opts.editable;
        var selected = !!opts.selected;
        var editing = !!opts.editing;
        var cls = 'ppt-el ppt-el-' + el.type + (selected ? ' is-sel' : '') + (editable ? ' is-edit' : '');
        var attrs = '';
        if (opts.slideEl) attrs += ' data-el-id="' + xesc(el.id) + '"';
        if (opts.customEl) attrs += ' data-custom-el="' + xesc(el.id) + '"';
        if (opts.customTextEditable) attrs += ' data-custom-edit="' + xesc(el.id) + '"';
        var inner = '';
        var style = elementBoxStyle(el, '');
        if (el.type === 'text') {
            var color = resolveColor(el.color, th, th.text);
            var bg = el.bg ? resolveColor(el.bg, th, 'transparent') : 'transparent';
            var border = (el.borderWidth > 0 && el.border) ? (el.borderWidth + 'px solid ' + resolveColor(el.border, th, th.line)) : 'none';
            var just = el.valign === 'middle' ? 'center' : el.valign === 'bottom' ? 'flex-end' : 'flex-start';
            var align = el.align === 'center' ? 'center' : el.align === 'right' ? 'flex-end' : 'flex-start';
            style += 'display:flex;flex-direction:column;justify-content:' + just + ';align-items:' + align + ';text-align:' + (el.align || 'left') + ';' +
                'color:' + color + ';font-size:' + el.size + 'px;font-weight:' + (el.bold ? '800' : '400') + ';font-style:' + (el.italic ? 'italic' : 'normal') + ';' +
                'line-height:' + el.lineHeight + ';letter-spacing:' + el.letterSpacing + 'px;font-family:' + (fontCss(el.font) || 'inherit') + ';' +
                'background:' + bg + ';border:' + border + ';border-radius:' + el.radius + 'px;padding:' + el.padding + 'px;' +
                'white-space:pre-wrap;overflow-wrap:anywhere;outline:none;';
            var text = opts.textOverride != null ? opts.textOverride : el.text;
            var ce = (editable && editing) ? ' contenteditable="true"' : '';
            var ph = editable ? ' data-ph="' + xesc(t('双击编辑文字', 'Double-click to edit')) + '"' : '';
            inner = '<div class="ppt-el-text-inner" style="width:100%;white-space:pre-wrap;overflow-wrap:anywhere;outline:none"' + ce + ph + '>' + xesc(text || '') + '</div>';
            cls += ' ppt-el-text';
            return '<div class="' + cls + '"' + attrs + ' style="' + style + '">' + inner + '</div>';
        }
        if (el.type === 'image') {
            if (!el.src) {
                inner = '<div class="ppt-el-ph"><i class="ri-image-line"></i>' + t('图片：点右侧「换图」或双击', 'Image: use Replace on the right or double-click') + '</div>';
            } else {
                var imgStyle = 'width:100%;height:100%;display:block;object-fit:' + (el.fit === 'contain' ? 'contain' : 'cover') + ';border-radius:' + el.radius + 'px;pointer-events:none;user-select:none;' +
                    ((el.borderWidth > 0 && el.border) ? ('border:' + el.borderWidth + 'px solid ' + resolveColor(el.border, th, th.line) + ';box-sizing:border-box;') : '');
                inner = '<img class="ppt-el-img" src="' + xesc(el.src) + '" alt="' + xesc(el.alt || '') + '" draggable="false" style="' + imgStyle + '">';
            }
            return '<div class="' + cls + '"' + attrs + ' style="' + style + '">' + inner + '</div>';
        }
        if (el.type === 'video') {
            var vs = 'width:100%;height:100%;overflow:hidden;border-radius:' + el.radius + 'px;background:#000;';
            return '<div class="' + cls + '"' + attrs + ' style="' + style + '">' +
                '<div class="ppt-el-video" style="' + vs + '">' + videoInnerHtml(el, editable, !!opts.present) + '</div></div>';
        }
        /* shape */
        var shape = el.shape || 'rect';
        var fill = resolveColor(el.fill, th, '');
        var fill2 = el.fill2 ? resolveColor(el.fill2, th, '') : '';
        var background = fill2 ? ('linear-gradient(135deg,' + (fill || th.accent) + ',' + fill2 + ')') : (fill || 'transparent');
        var border2 = (el.strokeWidth > 0 && el.stroke) ? (el.strokeWidth + 'px solid ' + resolveColor(el.stroke, th, th.line)) : 'none';
        var radius = shape === 'ellipse' ? '50%' : shape === 'line' ? '999px' : (shape === 'round' ? (el.radius || 24) : el.radius) + 'px';
        var shapeStyle = 'width:100%;height:100%;background:' + background + ';border:' + border2 + ';border-radius:' + radius + ';box-sizing:border-box;';
        inner = '<div class="ppt-el-shape-inner' + shapeClipClass(shape) + '" style="' + shapeStyle + '"></div>';
        return '<div class="' + cls + ' ppt-el-shape" data-shape="' + xesc(shape) + '"' + attrs + ' style="' + style + '">' + inner + '</div>';
    }

    function elementsHtml(list, deck, opts) {
        if (!list || !list.length) return '';
        var out = '';
        list.forEach(function (el) {
            if (!el) return;
            out += elementHtml(el, deck, opts);
        });
        return out;
    }

    function elementHandlesHtml() {
        return '<span class="ppt-el-handle" data-handle="nw"></span><span class="ppt-el-handle" data-handle="ne"></span>' +
            '<span class="ppt-el-handle" data-handle="sw"></span><span class="ppt-el-handle" data-handle="se"></span>' +
            '<span class="ppt-el-handle" data-handle="rot"></span>';
    }

    function normalizeSlide(raw, index) {
        var x = emptySlide(raw && raw.layout);
        if (raw && typeof raw === 'object') {
            x.id = String(raw.id || x.id);
            var layoutRaw = String(raw.layout || raw.type || 'bullets');
            var layout = layoutRaw.toLowerCase();
            var map = {
                cover: 'cover', title: 'cover', opening: 'cover',
                section: 'section', chapter: 'section', divider: 'section',
                two: 'two', 'two-column': 'two', twocol: 'two', columns: 'two', compare: 'two',
                cards: 'cards', card: 'cards', grid: 'cards', boxes: 'cards', tiles: 'cards', matrix: 'cards',
                stats: 'stats', stat: 'stats', data: 'stats', metrics: 'stats', numbers: 'stats', kpi: 'stats',
                timeline: 'timeline', steps: 'timeline', process: 'timeline', flow: 'timeline', roadmap: 'timeline',
                quote: 'quote', statement: 'quote', testimonial: 'quote',
                end: 'end', ending: 'end', thanks: 'end', closing: 'end',
                bullets: 'bullets', content: 'bullets', list: 'bullets', points: 'bullets', default: 'bullets'
            };
            /* 自定义排版 id（c_xxx）原样保留（统一小写）；其余按内置版式别名归一 */
            if (isCustomLayoutId(layout)) x.layout = layout;
            else x.layout = map[layout] || 'bullets';
            x.title = cleanInline(raw.title || raw.heading || raw.name || '').slice(0, 120);
            x.subtitle = cleanInline(raw.subtitle || raw.subtitleText || raw.sub || raw.description || '').slice(0, 180);
            x.quote = cleanBlock(raw.quote || raw.text || raw.statement || '').slice(0, 320);
            x.source = cleanInline(raw.source || raw.author || raw.cite || '').slice(0, 90);
            x.notes = cleanBlock(raw.notes || raw.note || raw.speakerNotes || raw.speaker_notes || '').slice(0, 1500);
            x.kicker = cleanInline(raw.kicker || '').slice(0, 60);
            var bullets = raw.bullets || raw.points || raw.items || raw.lines;
            if (typeof bullets === 'string') bullets = splitLines(bullets);
            if (!Array.isArray(bullets) && typeof raw.content === 'string') bullets = splitLines(raw.content);
            x.bullets = Array.isArray(bullets) ? bullets.map(function (b) { return cleanInline(b).slice(0, 180); }).filter(Boolean).slice(0, 8) : [];
            var left = raw.left || (Array.isArray(raw.columns) ? raw.columns[0] : null);
            var right = raw.right || (Array.isArray(raw.columns) ? raw.columns[1] : null);
            if (left && typeof left === 'object') {
                x.left = {
                    heading: cleanInline(left.heading || left.title || ''),
                    bullets: (Array.isArray(left.bullets) ? left.bullets : splitLines(left.content || left.text || '')).map(function (b) { return cleanInline(b).slice(0, 180); }).filter(Boolean).slice(0, 8)
                };
            }
            if (right && typeof right === 'object') {
                x.right = {
                    heading: cleanInline(right.heading || right.title || ''),
                    bullets: (Array.isArray(right.bullets) ? right.bullets : splitLines(right.content || right.text || '')).map(function (b) { return cleanInline(b).slice(0, 180); }).filter(Boolean).slice(0, 8)
                };
            }
            /* 三张结构页（卡片 / 数据 / 流程）的字段。模型给得零散也能接住：
               cards 也认 tiles / columns，stats 认 metrics / kpis，steps 认 timeline / process。 */
            var cardsRaw = raw.cards || raw.tiles || raw.boxes;
            if (Array.isArray(cardsRaw)) {
                x.cards = cardsRaw.slice(0, 4).map(function (c) {
                    if (typeof c === 'string') return { heading: '', text: cleanInline(c).slice(0, 90) };
                    c = c || {};
                    return {
                        heading: cleanInline(c.heading || c.title || c.label || '').slice(0, 24),
                        text: cleanInline(c.text || c.body || c.desc || c.content || '').slice(0, 110)
                    };
                }).filter(function (c) { return c.heading || c.text; });
            }
            var statsRaw = raw.stats || raw.metrics || raw.kpis || raw.numbers;
            if (Array.isArray(statsRaw)) {
                x.stats = statsRaw.slice(0, 4).map(function (s) {
                    s = s || {};
                    return {
                        value: cleanInline(s.value || s.number || s.figure || s.metric || '').slice(0, 14),
                        label: cleanInline(s.label || s.caption || s.text || s.desc || '').slice(0, 30)
                    };
                }).filter(function (s) { return s.value || s.label; });
            }
            var stepsRaw = raw.steps || raw.timeline || raw.process || raw.flow;
            if (Array.isArray(stepsRaw)) {
                x.steps = stepsRaw.slice(0, 5).map(function (s) {
                    if (typeof s === 'string') return { label: cleanInline(s).slice(0, 20), text: '' };
                    s = s || {};
                    return {
                        label: cleanInline(s.label || s.heading || s.title || s.name || '').slice(0, 20),
                        text: cleanInline(s.text || s.desc || s.body || s.content || '').slice(0, 80)
                    };
                }).filter(function (s) { return s.label || s.text; });
            }
            /* 兜底：模型说要卡片却只给了 bullets —— 按条拆成卡片，总比整页空白强 */
            if (x.layout === 'cards' && !x.cards.length && x.bullets.length) {
                x.cards = cardsFromBullets(x.bullets);
            }
            /* 数据页 / 流程页没有对应字段时退回要点页，避免渲染出一张空幻灯片 */
            if ((x.layout === 'stats' && !x.stats.length) || (x.layout === 'timeline' && !x.steps.length)) {
                if (x.bullets.length) x.layout = 'bullets';
            }
            /* 双栏页如果没有左右栏，把 bullets 对半拆开，避免整页空白 */
            if (x.layout === 'two' && !x.left.bullets.length && !x.right.bullets.length && x.bullets.length) {
                var half = Math.ceil(x.bullets.length / 2);
                x.left.bullets = x.bullets.slice(0, half);
                x.right.bullets = x.bullets.slice(half);
                x.bullets = [];
            }
            x.elements = normalizeElements(raw.elements || raw.freeElements || []);
            if (raw.customText && typeof raw.customText === 'object' && !Array.isArray(raw.customText)) {
                Object.keys(raw.customText).forEach(function (k) {
                    var v = raw.customText[k];
                    if (typeof v === 'string') x.customText[String(k).slice(0, 40)] = v.slice(0, 1200);
                });
            }
        }
        return x;
    }

    function normalizeDeck(raw) {
        var base = emptyDeck();
        if (!raw || typeof raw !== 'object') return base;
        var d = {
            v: DECK_VERSION,
            id: String(raw.id || base.id),
            title: cleanInline(raw.title || raw.name || base.title).slice(0, 100) || base.title,
            subtitle: cleanInline(raw.subtitle || ''),
            author: cleanInline(raw.author || raw.presenter || ''),
            dateLabel: cleanInline(raw.dateLabel || todayLabel()),
            theme: themeOf(raw.theme).id,
            /* 预设之外的配色（AI 决定 / 用户自定义）存在这里；非法或缺失就退回预设 */
            palette: normalizePalette(raw.palette, raw.theme),
            /* 随文稿 JSON 一起导入的自定义排版定义（样式 id -> 定义） */
            customLayouts: {},
            slides: [],
            createdAt: Number(raw.createdAt) || Date.now(),
            updatedAt: Number(raw.updatedAt) || Date.now()
        };
        if (raw.customLayouts && typeof raw.customLayouts === 'object' && !Array.isArray(raw.customLayouts)) {
            Object.keys(raw.customLayouts).forEach(function (id) {
                if (!isCustomLayoutId(id)) return;
                var spec = normalizeCustomLayout(Object.assign({ id: id }, raw.customLayouts[id]));
                if (spec) d.customLayouts[id] = spec;
            });
        }
        var list = Array.isArray(raw.slides) ? raw.slides : [];
        d.slides = list.slice(0, MAX_SLIDES).map(normalizeSlide);
        if (!d.slides.length) d.slides = starterDeck().slides;
        return d;
    }

    function setByPath(obj, path, value) {
        var parts = String(path || '').split('.');
        var cur = obj;
        for (var i = 0; i < parts.length - 1; i++) {
            if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
            cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = value;
    }
    function getByPath(obj, path) {
        return String(path || '').split('.').reduce(function (o, k) { return o && typeof o === 'object' ? o[k] : ''; }, obj);
    }

    /* ================= 本地存储 ================= */

    var saveTimer = null;
    var lastSavedAt = 0;

    function readJson(key, fallback) {
        try {
            var raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) { return fallback; }
    }
    function writeJson(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (e) {
            toast(t('本机存储空间不足，这次没能保存。可以先导出 JSON 备份。', 'Local storage is full. Export a JSON backup first.'), 'ri-error-warning-line');
            return false;
        }
    }
    function loadDraft() {
        var raw = readJson(DRAFT_KEY, null);
        if (!raw || !raw.slides) return null;
        return normalizeDeck(raw);
    }
    function saveDraft(deck, immediate) {
        if (!deck) return;
        deck.updatedAt = Date.now();
        clearTimeout(saveTimer);
        var run = function () {
            if (writeJson(DRAFT_KEY, deck)) {
                lastSavedAt = Date.now();
                updateSaveState();
            }
        };
        if (immediate) run();
        else saveTimer = setTimeout(run, 450);
    }
    function loadLibrary() {
        var list = readJson(LIB_KEY, []);
        if (!Array.isArray(list)) return [];
        return list.filter(function (x) { return x && x.slides; }).map(normalizeDeck);
    }
    function saveLibrary(list) {
        return writeJson(LIB_KEY, (list || []).slice(0, 24));
    }
    function upsertLibrary(deck) {
        var list = loadLibrary();
        deck.updatedAt = Date.now();
        var idx = list.findIndex(function (x) { return x.id === deck.id; });
        if (idx >= 0) list[idx] = normalizeDeck(JSON.parse(JSON.stringify(deck)));
        else list.unshift(normalizeDeck(JSON.parse(JSON.stringify(deck))));
        saveLibrary(list);
    }
    function loadPrefs() {
        var p = readJson(PREFS_KEY, {});
        return {
            count: clamp(p.count || 10, 4, MAX_SLIDES),
            style: String(p.style || 'clean'),
            audience: String(p.audience || ''),
            outputLang: ['auto', 'zh', 'en'].indexOf(p.outputLang) >= 0 ? p.outputLang : 'auto',
            layoutMode: p.layoutMode === 'auto' ? 'auto' : 'fixed',
            paletteMode: p.paletteMode === 'ai' ? 'ai' : 'manual'
        };
    }
    function savePrefs(p) { writeJson(PREFS_KEY, p); }

    /* ================= AI ================= */

    function resolveApi() {
        var base = null;
        try {
            if (window.EndpointStore && typeof EndpointStore.getEffectiveApiSettings === 'function') {
                var eff = EndpointStore.getEffectiveApiSettings();
                if (eff && eff.apiUrl) base = eff;
            }
        } catch (e) { /* 回退 */ }
        if (!base) {
            try { base = JSON.parse(localStorage.getItem('aiChatSettings') || '{}') || {}; } catch (e) { base = {}; }
        }
        try {
            if (window.FeatureModels && typeof FeatureModels.resolve === 'function') {
                return FeatureModels.resolve('ppt', base);
            }
        } catch (e) { /* 解析失败按主配置走 */ }
        return base;
    }

    function hasApi(api) {
        if (!api || !api.apiUrl) return false;
        if (window.ApiModule && typeof ApiModule.hasUsableApiCredential === 'function') {
            return ApiModule.hasUsableApiCredential(api.apiUrl, api.apiKey);
        }
        return !!api.apiKey;
    }

    function outputLanguage() {
        var sel = $('#ppt-lang') ? $('#ppt-lang').value : 'auto';
        if (sel === 'zh') return 'zh';
        if (sel === 'en') return 'en';
        return lang() === 'en' ? 'en' : 'zh';
    }

    function styleLabel() {
        var v = $('#ppt-style') ? $('#ppt-style').value : 'clean';
        var map = {
            clean: t('清爽简洁，要点清楚', 'Clean and clear'),
            business: t('商务汇报，稳重专业', 'Business, professional'),
            academic: t('课堂 / 学术，逻辑严密', 'Academic, rigorous'),
            story: t('故事感，像演讲一样推进', 'Storytelling, like a talk'),
            lively: t('轻松活泼，适合分享', 'Lively and friendly')
        };
        return map[v] || map.clean;
    }

    function buildPrompt(opts) {
        var outLang = opts.lang === 'en' ? 'English' : '简体中文';
        var system = opts.lang === 'en'
            ? 'You are a senior presentation designer. You turn any topic into a clear, well-structured slide deck where each slide carries one idea. Output only one JSON object, no Markdown fences, no explanation.'
            : '你是一位资深演示文稿设计师，擅长把任何主题拆成结构清晰、每页只讲一件事的幻灯片。只输出一个 JSON 对象，不要 Markdown 代码围栏，不要任何解释。';
        system += opts.lang === 'en'
            ? '\n\nHard requirements:\n1. The JSON shape is {"title":"","subtitle":"","slides":[...]}.\n2. Slide layouts: "cover" (first), "bullets", "section", "two", "quote", "end" (last).\n3. bullets: 3-5 per slide, each 8-22 words, a concrete point/number/action, never a paragraph.\n4. notes: 1-3 sentences on how to present this slide, do not repeat the slide text.\n5. The first slide must be cover and the last must be end; use section slides only when the deck really has chapters.\n6. Be specific: examples, numbers, steps. Never invent uncertain data.\n7. Output language: ' + outLang + '. JSON keys stay in English.'
            : '\n\n硬性要求：\n1. JSON 结构为 {"title":"","subtitle":"","slides":[...]}。\n2. 页面 layout 只能是："cover"（第一页）、"bullets"、"section"、"two"、"quote"、"end"（最后一页）。\n3. bullets 每页 3–5 条，每条 12–28 个汉字，写结论 / 动作 / 数字，不要整段抄写。\n4. notes 是演讲者备注，1–3 句，写这一页怎么讲，不要重复页面上的字。\n5. 第一页必须是 cover，最后一页必须是 end；只有确实分章时才用 section。\n6. 内容要具体：给例子、数字、步骤；不确定的数据不要编造。\n7. 输出语言：' + outLang + '。JSON 的键名保持英文。';
        system += opts.lang === 'en'
            ? '\n8. "two" slides use {"layout":"two","title":"","left":{"heading":"","bullets":[]},"right":{"heading":"","bullets":[]}}.\n9. "quote" slides use {"layout":"quote","quote":"","source":""}.\n10. Do not use images or external links.'
            : '\n8. "two" 双栏页使用 {"layout":"two","title":"","left":{"heading":"","bullets":[]},"right":{"heading":"","bullets":[]}}。\n9. "quote" 引言页使用 {"layout":"quote","quote":"","source":""}。\n10. 不要使用图片或外链。';
        /* 版式交给模型 / 保持固定节奏，是两套不同的硬约束，不能只是「建议」 */
        var autoLayout = opts.layoutMode === 'auto';
        var aiPalette = opts.paletteMode === 'ai';
        if (autoLayout) {
            system += opts.lang === 'en'
                ? '\n11. You own the layout: pick the structure that fits each slide. Besides the six above you may use "cards" (2-4 cards), "stats" (2-4 key figures) and "timeline" (3-5 steps). Exactly one structure per slide.\n12. cards: {"layout":"cards","title":"","cards":[{"heading":"","text":""}]} - heading <= 12 words, text <= 22 words, parallel wording across cards.\n13. stats: {"layout":"stats","title":"","stats":[{"value":"","label":""}]} - value is a number or short metric ("3.2x", "87%", "12 weeks"), label <= 10 words.\n14. timeline: {"layout":"timeline","title":"","steps":[{"label":"","text":""}]} - 3-5 steps in chronological order, label <= 5 words, text <= 18 words.'
                : '\n11. 版式由你自排：每页挑最合适的结构。除了上面 6 种，还可以用 "cards"（2–4 张卡片）、"stats"（2–4 个关键数字）、"timeline"（3–5 步流程）。一页只用一种。\n12. cards 页：{"layout":"cards","title":"","cards":[{"heading":"","text":""}]}；heading ≤ 12 字，text ≤ 32 字，几张卡片措辞要对齐。\n13. stats 页：{"layout":"stats","title":"","stats":[{"value":"","label":""}]}；value 写数字或短指标（"3.2×"、"87%"、"12 周"），label ≤ 16 字。\n14. timeline 页：{"layout":"timeline","title":"","steps":[{"label":"","text":""}]}；3–5 步，按时间 / 步骤先后排，label ≤ 8 字，text ≤ 26 字。';
        } else {
            system += opts.lang === 'en'
                ? '\n11. Keep the layout conservative: only the six layouts above, never use cards / stats / timeline.'
                : '\n11. 版式保守：只用前面 6 种版式，不要用 cards / stats / timeline。';
        }
        if (aiPalette) {
            system += opts.lang === 'en'
                ? '\n15. You also pick the colours: add a top-level "palette":{"name":"","bg":"#RRGGBB","surface":"#RRGGBB","text":"#RRGGBB","muted":"#RRGGBB","accent":"#RRGGBB","accent2":"#RRGGBB","line":"#RRGGBB","dark":true}. Rules: contrast(bg,text) >= 7:1; surface only one step away from bg; accent is the hero colour with contrast >= 3:1 against bg; line barely visible against bg; dark says whether it is a dark scheme; never use pure #000000 or #FFFFFF as bg. It must fit the topic and audience, not a generic blue.'
                : '\n15. 配色也由你决定：JSON 顶层加 "palette":{"name":"","bg":"#RRGGBB","surface":"#RRGGBB","text":"#RRGGBB","muted":"#RRGGBB","accent":"#RRGGBB","accent2":"#RRGGBB","line":"#RRGGBB","dark":true}。要求：bg 与 text 对比度 ≥ 7:1（深底浅字或浅底深字，别灰蒙蒙）；surface 只比 bg 深 / 浅一档；accent 是本套主色、与 bg 对比 ≥ 3:1；line 只比 bg 明显一点；dark 表示是否深色方案；不要用纯黑 #000000 或纯白 #FFFFFF 当 bg。配色要贴合主题和听众，不要默认蓝。';
        }
        var user = opts.lang === 'en'
            ? 'Topic: ' + opts.topic + '\nAudience: ' + (opts.audience || 'general audience') + '\nStyle: ' + opts.style + '\nTotal slides: about ' + opts.count + ' (including cover and end)'
            : '主题：' + opts.topic + '\n听众：' + (opts.audience || '普通听众') + '\n风格：' + opts.style + '\n总页数：约 ' + opts.count + ' 页（含封面和结尾）';
        user += opts.lang === 'en'
            ? '\nLayout: ' + (autoLayout ? 'you decide (cards / stats / timeline allowed)' : 'fixed rhythm, six basic layouts only')
            : '\n版式：' + (autoLayout ? '你自排（可用卡片 / 数据 / 流程页）' : '固定节奏，只用 6 种基础版式');
        if (aiPalette) {
            user += opts.lang === 'en'
                ? '\nPalette: you decide (include the palette object).'
                : '\n配色：你决定（记得给 palette）。';
        }
        if (opts.material) {
            user += opts.lang === 'en'
                ? '\n\nUse the following material/outline as the factual basis. Do not contradict it:\n' + opts.material.slice(0, 6000)
                : '\n\n以下素材 / 大纲是事实依据，不要与它冲突：\n' + opts.material.slice(0, 6000);
        }
        return [
            { role: 'system', content: system },
            { role: 'user', content: user }
        ];
    }

    function explainAiError(err) {
        var msg = String((err && err.message) || err || '');
        if (err && err.name === 'AbortError') return t('已停止生成。', 'Generation stopped.');
        if (!msg || msg === 'noApi') return t('还没配置 API。去「设置 → AI 配置」填地址和 Key；也可以把大纲粘进「素材 / 大纲」，点「只排版」。', 'No API configured yet. Fill in the URL and key under Settings → AI, or paste an outline into Material and use Typeset only.');
        if (/Failed to fetch|NetworkError|ERR_NAME|Network request failed/i.test(msg)) return t('请求没发出去：检查网络，以及「设置 → AI 配置」里的地址是否可达（有的中转站不允许浏览器直连）。', 'The request did not go out. Check your network and the API URL under Settings → AI (some proxies block direct browser calls).');
        if (/API Error: 401|API Error: 403|Unauthorized|invalid.*key/i.test(msg)) return t('API Key 无效或没有权限。到「设置 → AI 配置」检查 Key。', 'The API key is invalid or lacks permission. Check it under Settings → AI.');
        if (/API Error: 429/.test(msg)) return t('触发了接口限流（429），等几秒再试。', 'Rate limited (429). Wait a few seconds and try again.');
        if (/API Error: 400|API Error: 422/.test(msg)) return t('接口拒绝了请求（400/422）：多半是模型名不对，或该模型不支持这么长的输出。', 'The API rejected the request (400/422): usually a wrong model name or an output limit that is too low.');
        if (/timeout|超时/i.test(msg)) return t('接口长时间没响应。可以到「设置 → AI 配置」调大超时秒数。', 'The API timed out. Increase the timeout under Settings → AI.');
        return t('生成失败：', 'Generation failed: ') + msg.slice(0, 220);
    }

    function askAI(opts) {
        var api = resolveApi();
        if (!hasApi(api)) return Promise.reject(Object.assign(new Error('noApi'), { code: 'noApi' }));
        if (!window.ApiModule || typeof ApiModule.chatCompletion !== 'function') {
            return Promise.reject(new Error(t('AI 接口模块没有加载。', 'The AI module is not loaded.')));
        }
        var messages = buildPrompt(opts);
        return ApiModule.chatCompletion(api, messages, {
            temperature: 0.55,
            max_tokens: 8192,
            stream: false,
            _noReasoning: true
        }).then(function (text) {
            return String(text || '').trim();
        });
    }

    /* ---------- 从模型输出里取 JSON ---------- */

    function stripFences(text) {
        var s = String(text || '').trim();
        s = s.replace(/^```(?:json|JSON)?\s*/i, '').replace(/```\s*$/i, '').trim();
        return s;
    }
    function closeJson(text) {
        var s = String(text || '');
        var inStr = false, escape = false, stack = [];
        for (var i = 0; i < s.length; i++) {
            var c = s[i];
            if (inStr) {
                if (escape) escape = false;
                else if (c === '\\') escape = true;
                else if (c === '"') inStr = false;
                continue;
            }
            if (c === '"') inStr = true;
            else if (c === '{' || c === '[') stack.push(c);
            else if (c === '}' || c === ']') stack.pop();
        }
        var out = s;
        if (inStr) out += '"';
        while (stack.length) out += stack.pop() === '{' ? '}' : ']';
        return out;
    }
    function tryParseJson(text) {
        var s = stripFences(text);
        var candidates = [s];
        var first = s.indexOf('{'), last = s.lastIndexOf('}');
        if (first >= 0 && last > first) candidates.push(s.slice(first, last + 1));
        for (var i = 0; i < candidates.length; i++) {
            var c = candidates[i]
                .replace(/^\uFEFF/, '')
                .replace(/,\s*([}\]])/g, '$1')
                .replace(/[\u201c\u201d]/g, '"');
            try { return JSON.parse(c); } catch (e) { /* 继续 */ }
            try { return JSON.parse(closeJson(c)); } catch (e2) { /* 继续 */ }
        }
        return null;
    }

    function deckFromJson(raw, opts) {
        if (!raw || typeof raw !== 'object') throw new Error('not json');
        var d = emptyDeck(opts.topic || '');
        d.title = cleanInline(raw.title || raw.name || raw.topic || opts.topic || d.title);
        d.subtitle = cleanInline(raw.subtitle || raw.sub || '');
        d.author = cleanInline(raw.author || raw.presenter || '');
        /* 模型给的颜色先接住，是否采用由「配色方式」决定（见 doGenerate） */
        d.palette = normalizePalette(raw.palette, d.theme);
        var list = raw.slides || raw.pages || raw.outline || raw.items;
        if (!Array.isArray(list) || !list.length) throw new Error('no slides');
        d.slides = list.slice(0, MAX_SLIDES).map(normalizeSlide);
        if (d.slides[0].layout !== 'cover') {
            var cover = emptySlide('cover');
            cover.title = d.title;
            cover.subtitle = d.subtitle || (opts.audience ? t('面向：', 'For: ') + opts.audience : '');
            cover.kicker = 'PRESENTATION';
            d.slides.unshift(cover);
        } else if (!d.slides[0].title) {
            d.slides[0].title = d.title;
        }
        if (d.slides.length > 1 && d.slides[d.slides.length - 1].layout !== 'end') {
            var end = emptySlide('end');
            end.title = t('谢谢观看', 'Thank you');
            end.subtitle = '';
            d.slides.push(end);
        }
        return normalizeDeck(d);
    }

    /* ---------- 不调用 AI：把大纲 / Markdown 排版 ---------- */

    function outlineToDeck(text, opts) {
        opts = opts || {};
        var src = String(text || '').replace(/\r/g, '').trim();
        var d = emptyDeck(opts.topic || '');
        if (!src) return starterDeck();
        var lines = src.split('\n');
        var slides = [];
        var cur = null;
        var pre = [];
        var deckTitle = '';
        var sawHeading = false;
        var sawSeparator = false;

        function pushCur() {
            if (!cur) return;
            if (!cur.title) cur.title = opts.topic || t('要点', 'Points');
            if (cur.layout === 'bullets' && !cur.bullets.length && cur._body) {
                cur.bullets = splitSentences(cur._body).slice(0, 5);
                delete cur._body;
            }
            slides.push(normalizeSlide(cur));
            cur = null;
        }

        lines.forEach(function (rawLine) {
            var line = rawLine.trim();
            if (!line) return;
            if (/^```/.test(line)) return;
            var m;
            if (!sawHeading && (m = line.match(/^#\s+(.+)$/))) { deckTitle = cleanInline(m[1]); return; }
            if ((m = line.match(/^#{2,6}\s+(.+)$/))) {
                pushCur();
                cur = { layout: 'bullets', title: cleanInline(m[1]), bullets: [] };
                sawHeading = true;
                return;
            }
            if (/^([-*_])\1{2,}$/.test(line)) { pushCur(); sawSeparator = true; return; }
            if ((m = line.match(/^>\s*(.+)$/))) {
                pushCur();
                slides.push(normalizeSlide({ layout: 'quote', quote: cleanInline(m[1]), source: '' }));
                return;
            }
            if ((m = line.match(/^(?:[-*+•]|\d+[.、)])\s+(.+)$/))) {
                if (!cur) cur = { layout: 'bullets', title: opts.topic || t('要点', 'Points'), bullets: [] };
                cur.bullets.push(cleanInline(m[1]));
                return;
            }
            /* 普通段落：有标题就进要点；没标题先攒着当封面信息 */
            if (!cur) { pre.push(line); return; }
            if (!cur.bullets.length && !cur._body) cur._body = line;
            else cur._body = (cur._body ? cur._body + ' ' : '') + line;
        });
        pushCur();

        if (slides.length) {
            d.title = deckTitle || opts.topic || (slides[0] && slides[0].title) || d.title;
            d.subtitle = pre.length ? cleanInline(pre[0]).slice(0, 80) : '';
            /* 第一个有内容的页当封面？不：保留用户给的标题层级，前面补一张封面 */
            var cover = emptySlide('cover');
            cover.title = d.title;
            cover.subtitle = d.subtitle;
            cover.kicker = 'PRESENTATION';
            slides.unshift(cover);
            if (slides[slides.length - 1].layout !== 'end') {
                var end = emptySlide('end');
                end.title = t('谢谢观看', 'Thank you');
                slides.push(end);
            }
            d.slides = slides.slice(0, MAX_SLIDES);
            return normalizeDeck(d);
        }

        /* 没有 Markdown 标题：按空行分段 */
        var paragraphs = src.split(/\n\s*\n+/).map(function (p) { return p.trim(); }).filter(Boolean);
        if (paragraphs.length === 1) {
            var sents = splitSentences(paragraphs[0]);
            if (sents.length >= 3) {
                d.title = (opts.topic || sents[0]).replace(/[。！？!?；;]$/, '').slice(0, 60);
                var bs = sents.slice(1, 6);
                var cover2 = emptySlide('cover');
                cover2.title = d.title;
                cover2.subtitle = t('根据你粘贴的文字自动排版', 'Typeset from your pasted text');
                cover2.kicker = 'PRESENTATION';
                var body = emptySlide('bullets');
                body.title = t('核心内容', 'Key points');
                body.bullets = bs;
                var end2 = emptySlide('end');
                end2.title = t('谢谢观看', 'Thank you');
                d.slides = [cover2, body, end2];
                return normalizeDeck(d);
            }
            /* 只有一句主题：给一个可编辑的骨架，不编造内容 */
            d.title = (opts.topic || paragraphs[0]).replace(/[。！？!?；;]$/, '').slice(0, 60);
            var c3 = emptySlide('cover');
            c3.title = d.title;
            c3.subtitle = t('一份待填充的演示文稿', 'A presentation ready to fill in');
            c3.kicker = 'PRESENTATION';
            var p1 = emptySlide('bullets');
            p1.title = t('为什么值得讲', 'Why it matters');
            p1.bullets = [t('点一下这行字就能改', 'Click this line to edit'), t('也可以回左侧让 AI 接着写', 'Or ask AI on the left to continue')];
            var p2 = emptySlide('bullets');
            p2.title = t('核心内容', 'Key content');
            var end3 = emptySlide('end');
            end3.title = t('谢谢观看', 'Thank you');
            d.slides = [c3, p1, p2, end3];
            return normalizeDeck(d);
        }
        d.title = (opts.topic || paragraphs[0]).replace(/[。！？!?；;]$/, '').slice(0, 60);
        var cov = emptySlide('cover');
        cov.title = d.title;
        cov.subtitle = t('根据你粘贴的文字自动排版', 'Typeset from your pasted text');
        cov.kicker = 'PRESENTATION';
        var out = [cov];
        paragraphs.slice(0, MAX_SLIDES - 2).forEach(function (p, i) {
            var sents = splitSentences(p);
            var title = (sents[0] || (t('第 ', 'Part ') + (i + 1) + t(' 部分', ''))).replace(/[。！？!?；;]$/, '').slice(0, 40);
            var slide = emptySlide('bullets');
            slide.title = title;
            slide.bullets = sents.slice(1, 6);
            if (!slide.bullets.length) slide.bullets = [cleanInline(p).slice(0, 60)];
            out.push(slide);
        });
        var end4 = emptySlide('end');
        end4.title = t('谢谢观看', 'Thank you');
        out.push(end4);
        d.slides = out;
        return normalizeDeck(d);
    }

    /* ================= 导出：真正的 .pptx =================
       不依赖 PptxGenJS / JSZip：下面这套 store-only ZIP + OOXML 就是打包器。
       只写了 PowerPoint 必需的最小部件（presentation / master / layout / theme /
       slides / notes），Word、WPS、金山文档、Office 365、LibreOffice 都能打开。 */

    var PPTX_FONT = 'Microsoft YaHei';

    function xesc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    }
    function xhex(v) { return String(v || '000000').replace(/^#/, '').toUpperCase(); }
    function xpx(v) { return Math.round(Number(v) || 0); }

    function xPara(o) {
        var p = o || {};
        var attrs = ' algn="' + (p.align || 'l') + '"';
        var pr = '';
        if (p.bullet) {
            pr += '<a:buClr><a:srgbClr val="' + xhex(p.bulletColor || p.color) + '"/></a:buClr>';
            pr += '<a:buFont typeface="Arial"/><a:buChar char="•"/>';
            attrs += ' marL="' + (p.marL == null ? 285750 : p.marL) + '" indent="' + (p.indent == null ? -285750 : p.indent) + '"';
        } else {
            pr += '<a:buNone/>';
        }
        if (p.spaceBefore) pr += '<a:spcBef><a:spcPts val="' + xpx(p.spaceBefore) + '"/></a:spcBef>';
        if (p.spaceAfter) pr += '<a:spcAft><a:spcPts val="' + xpx(p.spaceAfter) + '"/></a:spcAft>';
        if (p.lineSpacing) pr += '<a:lnSpc><a:spcPct val="' + xpx(p.lineSpacing * 1000) + '"/></a:lnSpc>';
        var rPr = ' lang="zh-CN" altLang="en-US" sz="' + xpx((p.size || 18) * 100) + '"' +
            (p.bold ? ' b="1"' : '') + (p.italic ? ' i="1"' : '') + (p.spc ? ' spc="' + xpx(p.spc) + '"' : '') + ' dirty="0"';
        var fill = p.color ? '<a:solidFill><a:srgbClr val="' + xhex(p.color) + '"/>' +
            (p.alpha != null ? '<a:alpha val="' + xpx(p.alpha) + '"/>' : '') + '</a:solidFill>' : '';
        var face = p.font || PPTX_FONT;
        var fonts = '<a:latin typeface="' + xesc(face) + '"/><a:ea typeface="' + xesc(face) + '"/><a:cs typeface="' + xesc(face) + '"/>';
        var lines = String(p.text == null ? '' : p.text).split(/\r?\n/);
        return lines.map(function (line) {
            return '<a:p><a:pPr' + attrs + '>' + pr + '</a:pPr>' +
                '<a:r><a:rPr' + rPr + '>' + fill + fonts + '</a:rPr><a:t>' + xesc(line) + '</a:t></a:r>' +
                '<a:endParaRPr' + rPr + '/></a:p>';
        }).join('');
    }

    function xRotAttr(rot) {
        return rot ? ' rot="' + Math.round(rot * 60000) + '"' : '';
    }
    function xTextBox(id, name, x, y, w, h, paras, opts) {
        var o = opts || {};
        var pad = o.padEmu != null ? xpx(o.padEmu) : 0;
        var body = ' wrap="' + (o.wrap || 'square') + '" lIns="' + pad + '" tIns="' + pad + '" rIns="' + pad + '" bIns="' + pad + '" anchor="' + (o.anchor || 't') + '"';
        body += o.autofit === false ? '/>' : '><a:normAutofit/></a:bodyPr>';
        var fill = o.fill ? '<a:solidFill><a:srgbClr val="' + xhex(o.fill) + '"/>' +
            (o.alpha != null ? '<a:alpha val="' + xpx(o.alpha) + '"/>' : '') + '</a:solidFill>' : '<a:noFill/>';
        var line = o.line ? '<a:ln w="' + xpx(o.lineWidth || 12700) + '"><a:solidFill><a:srgbClr val="' + xhex(o.line) + '"/>' +
            (o.lineAlpha != null ? '<a:alpha val="' + xpx(o.lineAlpha) + '"/>' : '') + '</a:solidFill></a:ln>' : '<a:ln><a:noFill/></a:ln>';
        var geom = o.prst && o.prst !== 'rect'
            ? '<a:prstGeom prst="' + o.prst + '"><a:avLst>' + (o.adj != null ? '<a:gd name="adj" fmla="val ' + xpx(o.adj) + '"/>' : '') + '</a:avLst></a:prstGeom>'
            : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
        return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + xesc(name) + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
            '<p:spPr><a:xfrm' + xRotAttr(o.rot) + '><a:off x="' + xpx(x) + '" y="' + xpx(y) + '"/><a:ext cx="' + xpx(w) + '" cy="' + xpx(h) + '"/></a:xfrm>' +
            geom + fill + line + '</p:spPr>' +
            '<p:txBody><a:bodyPr' + body + '<a:lstStyle/>' + paras + '</p:txBody></p:sp>';
    }

    function xShape(id, name, x, y, w, h, fill, opts) {
        var o = opts || {};
        var geom = '<a:prstGeom prst="' + (o.prst || 'rect') + '"><a:avLst>' +
            (o.adj != null ? '<a:gd name="adj" fmla="val ' + xpx(o.adj) + '"/>' : '') + '</a:avLst></a:prstGeom>';
        var fillXml = fill ? '<a:solidFill><a:srgbClr val="' + xhex(fill) + '"/>' +
            (o.alpha != null ? '<a:alpha val="' + xpx(o.alpha) + '"/>' : '') + '</a:solidFill>' : '<a:noFill/>';
        var lineXml = '<a:ln w="' + xpx(o.lineWidth || 12700) + '">' +
            (o.line ? '<a:solidFill><a:srgbClr val="' + xhex(o.line) + '"/>' + (o.lineAlpha != null ? '<a:alpha val="' + xpx(o.lineAlpha) + '"/>' : '') + '</a:solidFill>' : '<a:noFill/>') +
            '</a:ln>';
        return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + xesc(name) + '"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
            '<p:spPr><a:xfrm' + xRotAttr(o.rot) + '><a:off x="' + xpx(x) + '" y="' + xpx(y) + '"/><a:ext cx="' + xpx(w) + '" cy="' + xpx(h) + '"/></a:xfrm>' +
            geom + fillXml + lineXml + '</p:spPr></p:sp>';
    }

    function xPicXml(id, name, x, y, w, h, rot, rid) {
        return '<p:pic><p:nvPicPr><p:cNvPr id="' + id + '" name="' + xesc(name) + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
            '<p:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
            '<p:spPr><a:xfrm' + xRotAttr(rot) + '><a:off x="' + xpx(x) + '" y="' + xpx(y) + '"/><a:ext cx="' + xpx(w) + '" cy="' + xpx(h) + '"/></a:xfrm>' +
            '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
    }
    function xVideoXml(id, name, x, y, w, h, el, ctx, th) {
        var vid = el.src && el.src.indexOf('idbvideo:') === 0 ? el.src.slice(9) : '';
        var v = vid && ctx && ctx.videos ? ctx.videos[vid] : null;
        if (v && v.bytes && ctx.addRel && ctx.shared) {
            var ext = extForMime(v.mime || 'video/mp4');
            if (ext === 'png' || ext === 'jpeg') ext = 'mp4';
            var mediaTarget = ctx.shared.addMediaBytes(v.bytes, ext);
            var videoRel = ctx.addRel('video', '../' + mediaTarget);
            var mediaRel = ctx.addRel('media', '../' + mediaTarget);
            var poster = el.poster || makeDefaultPoster();
            var pinfo = poster && ctx.addImage ? ctx.addImage(poster) : null;
            if (pinfo) {
                return '<p:pic><p:nvPicPr><p:cNvPr id="' + id + '" name="' + xesc(name) + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>' +
                    '<p:nvPr><a:videoFile r:link="' + videoRel + '"/><p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}">' +
                    '<p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="' + mediaRel + '"/></p:ext></p:extLst></p:nvPr></p:nvPicPr>' +
                    '<p:blipFill><a:blip r:embed="' + pinfo.rid + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
                    '<p:spPr><a:xfrm' + xRotAttr(el.rot) + '><a:off x="' + xpx(x) + '" y="' + xpx(y) + '"/><a:ext cx="' + xpx(w) + '" cy="' + xpx(h) + '"/></a:xfrm>' +
                    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
            }
        }
        if (el.poster && ctx && ctx.addImage) {
            var p2 = ctx.addImage(el.poster);
            if (p2) return xPicXml(id, 'Video poster', x, y, w, h, el.rot, p2.rid);
        }
        var label = t('▶ 视频', '▶ Video') + (el.src ? (' · ' + String(el.src).slice(0, 90)) : '');
        return xTextBox(id, 'Video', x, y, w, h, [xPara({ text: label, size: 13, color: th.muted, align: 'ctr' })],
            { anchor: 'ctr', rot: el.rot, fill: th.surface, line: th.line, lineWidth: 9525 });
    }
    function xElementXml(el, deck, th, next, ctx, opts) {
        if (!el) return '';
        var EMU = 9525;
        var x = el.x * EMU, y = el.y * EMU, w = el.w * EMU, h = el.h * EMU;
        var id = next();
        var op = Math.round((el.opacity == null ? 1 : el.opacity) * 100000);
        if (el.type === 'shape') {
            var shape = el.shape || 'rect';
            if (shape === 'line') {
                return xShape(id, 'Line', x, y, w, h, resolveColor(el.fill || el.stroke, th, th.accent), { rot: el.rot, alpha: op });
            }
            var prstMap = { rect: 'rect', round: 'roundRect', ellipse: 'ellipse', triangle: 'triangle', diamond: 'diamond', arrow: 'rightArrow' };
            var fill = resolveColor(el.fill, th, '');
            var stroke = (el.strokeWidth > 0 && el.stroke) ? resolveColor(el.stroke, th, th.line) : '';
            var minSide = Math.max(1, Math.min(el.w, el.h));
            return xShape(id, 'Shape', x, y, w, h, fill || null, {
                prst: prstMap[shape] || 'rect',
                adj: shape === 'round' ? Math.round(Math.min(50000, (el.radius || 24) / minSide * 100000)) : null,
                alpha: op, rot: el.rot,
                line: stroke || null, lineWidth: Math.max(1, el.strokeWidth) * EMU, lineAlpha: op
            });
        }
        if (el.type === 'text') {
            var color = resolveColor(el.color, th, th.text);
            var align = el.align === 'center' ? 'ctr' : el.align === 'right' ? 'r' : 'l';
            var text = opts && opts.text != null ? opts.text : el.text;
            var fontMap = { serif: 'SimSun', kai: 'KaiTi', mono: 'Consolas', enserif: 'Georgia', sans: 'Microsoft YaHei' };
            var face = fontMap[el.font] || PPTX_FONT;
            var paras = String(text || '').split(/\r?\n/).map(function (line) {
                return xPara({
                    text: line, size: el.size, color: color, bold: el.bold, italic: el.italic, align: align,
                    alpha: op, lineSpacing: Math.round((el.lineHeight || 1.35) * 100),
                    spc: Math.round((el.letterSpacing || 0) * 100), font: face
                });
            }).join('');
            var bg = el.bg ? resolveColor(el.bg, th, '') : '';
            var border = (el.borderWidth > 0 && el.border) ? resolveColor(el.border, th, th.line) : '';
            var anchor = el.valign === 'middle' ? 'ctr' : el.valign === 'bottom' ? 'b' : 't';
            var minSide2 = Math.max(1, Math.min(el.w, el.h));
            return xTextBox(id, 'Text', x, y, w, h, paras, {
                rot: el.rot, anchor: anchor,
                fill: bg || null, alpha: op,
                line: border || null, lineWidth: Math.max(1, el.borderWidth) * EMU, lineAlpha: op,
                padEmu: (el.padding || 0) * EMU,
                prst: el.radius ? 'roundRect' : 'rect',
                adj: el.radius ? Math.round(Math.min(50000, el.radius / minSide2 * 100000)) : null
            });
        }
        if (el.type === 'image') {
            if (!el.src) return '';
            var info = ctx && ctx.addImage ? ctx.addImage(el.src) : null;
            if (!info) return '';
            return xPicXml(id, 'Image', x, y, w, h, el.rot, info.rid);
        }
        if (el.type === 'video') {
            return xVideoXml(id, 'Video', x, y, w, h, el, ctx, th);
        }
        return '';
    }

    function xSlideXml(deck, slide, index, total, th, ctx) {
        var shapes = [];
        var id = 2;
        function next() { return id++; }
        function bg(color) {
            return '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="' + xhex(color) + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>';
        }
        function footer(showNum) {
            shapes.push(xTextBox(next(), 'Footer', 820000, 6320000, 7600000, 300000, [xPara({ text: deck.title || '', size: 9.5, color: th.muted, alpha: 80000 })]));
            if (showNum) shapes.push(xTextBox(next(), 'Page', 10500000, 6320000, 1000000, 300000, [xPara({ text: pad2(index + 1) + ' / ' + pad2(total), size: 9.5, color: th.muted, align: 'r' })]));
        }
        var layout = slide.layout || 'bullets';
        var customSpec = isCustomLayoutId(layout) ? customLayoutSpec(layout, deck) : null;
        if (customSpec) layout = '__custom';
        var kicker = (deck.title || '').toUpperCase();

        if (layout === 'cover') {
            shapes.push(bg(th.bg));
            shapes.push(xShape(next(), 'AccentBar', 0, 0, 120000, 6858000, th.accent));
            shapes.push(xShape(next(), 'Ring', 9300000, 700000, 3000000, 3000000, null, { prst: 'ellipse', line: th.accent, lineWidth: 19050, lineAlpha: 22000 }));
            shapes.push(xShape(next(), 'Ring2', 10800000, 4300000, 1700000, 1700000, null, { prst: 'ellipse', line: th.accent2, lineWidth: 12700, lineAlpha: 16000 }));
            shapes.push(xTextBox(next(), 'Kicker', 820000, 800000, 9000000, 350000, [xPara({ text: slide.kicker || 'PRESENTATION', size: 12, color: th.accent, bold: true, spc: 240 })]));
            var ts = fitPx(slide.title, 44, 28, 26);
            shapes.push(xTextBox(next(), 'Title', 800000, 2050000, 10400000, 1900000, [xPara({ text: slide.title || '', size: ts, bold: true, color: th.text, lineSpacing: 108 })]));
            shapes.push(xShape(next(), 'Rule', 820000, 4180000, 1100000, 55000, th.accent));
            if (slide.subtitle) shapes.push(xTextBox(next(), 'Subtitle', 820000, 4380000, 9800000, 900000, [xPara({ text: slide.subtitle, size: 19, color: th.muted, lineSpacing: 120 })]));
            var foot = [deck.author, deck.dateLabel].filter(Boolean).join('  ·  ');
            if (foot) shapes.push(xTextBox(next(), 'CoverFoot', 820000, 6000000, 9000000, 350000, [xPara({ text: foot, size: 11, color: th.muted, alpha: 85000 })]));
        } else if (layout === 'section') {
            shapes.push(bg(th.surface));
            shapes.push(xTextBox(next(), 'Kicker', 820000, 700000, 8000000, 350000, [xPara({ text: 'SECTION ' + pad2(index), size: 12, color: th.accent, bold: true, spc: 240 })]));
            shapes.push(xTextBox(next(), 'BigNum', 780000, 1150000, 4000000, 1700000, [xPara({ text: pad2(index), size: 88, bold: true, color: th.accent, alpha: 24000 })]));
            shapes.push(xShape(next(), 'Rule', 820000, 3000000, 1000000, 55000, th.accent));
            var ss = fitPx(slide.title, 38, 26, 30);
            shapes.push(xTextBox(next(), 'Title', 820000, 3180000, 10400000, 1200000, [xPara({ text: slide.title || '', size: ss, bold: true, color: th.text, lineSpacing: 108 })]));
            if (slide.subtitle) shapes.push(xTextBox(next(), 'Subtitle', 820000, 4450000, 9800000, 800000, [xPara({ text: slide.subtitle, size: 16, color: th.muted, lineSpacing: 120 })]));
            footer(true);
        } else if (layout === 'quote') {
            shapes.push(bg(th.bg));
            shapes.push(xTextBox(next(), 'QuoteMark', 760000, 420000, 2600000, 2200000, [xPara({ text: '“', size: 130, bold: true, color: th.accent, alpha: 22000 })]));
            var qs = fitPx(slide.quote || slide.title, 30, 20, 40);
            shapes.push(xTextBox(next(), 'Quote', 1200000, 1850000, 9800000, 2800000, [xPara({ text: slide.quote || slide.title || '', size: qs, color: th.text, align: 'ctr', lineSpacing: 135 })], { anchor: 'ctr' }));
            if (slide.source) {
                shapes.push(xShape(next(), 'QuoteRule', 5750000, 4950000, 700000, 45000, th.accent));
                shapes.push(xTextBox(next(), 'Source', 1200000, 5080000, 9800000, 500000, [xPara({ text: '— ' + slide.source, size: 14, color: th.muted, align: 'ctr' })]));
            }
            footer(true);
        } else if (layout === 'end') {
            shapes.push(bg(th.bg));
            shapes.push(xShape(next(), 'Ring', 4600000, 300000, 4200000, 4200000, null, { prst: 'ellipse', line: th.accent, lineWidth: 12700, lineAlpha: 16000 }));
            shapes.push(xTextBox(next(), 'Title', 900000, 2500000, 10400000, 1000000, [xPara({ text: slide.title || t('谢谢观看', 'Thank you'), size: 46, bold: true, color: th.text, align: 'ctr' })]));
            shapes.push(xShape(next(), 'Rule', 6060000, 3620000, 1000000, 50000, th.accent));
            if (slide.subtitle) shapes.push(xTextBox(next(), 'Subtitle', 1200000, 3780000, 9800000, 700000, [xPara({ text: slide.subtitle, size: 18, color: th.muted, align: 'ctr' })]));
            shapes.push(xTextBox(next(), 'EndFoot', 1200000, 6150000, 9800000, 350000, [xPara({ text: 'Made with My SW · PPT 工坊', size: 10, color: th.muted, align: 'ctr', alpha: 80000 })]));
        } else if (layout === 'two') {
            shapes.push(bg(th.bg));
            shapes.push(xTextBox(next(), 'Kicker', 820000, 520000, 8000000, 300000, [xPara({ text: kicker, size: 10, color: th.muted, alpha: 75000 })]));
            var t2 = fitPx(slide.title, 30, 22, 30);
            shapes.push(xTextBox(next(), 'Title', 820000, 800000, 10400000, 850000, [xPara({ text: slide.title || '', size: t2, bold: true, color: th.text })]));
            shapes.push(xShape(next(), 'Rule', 820000, 1680000, 920000, 50000, th.accent));
            var cols = [
                { x: 820000, w: 5200000, data: slide.left || {} },
                { x: 6670000, w: 5200000, data: slide.right || {} }
            ];
            var maxItems = Math.max((slide.left && slide.left.bullets || []).length, (slide.right && slide.right.bullets || []).length, 1);
            shapes.push(xShape(next(), 'Divider', 6520000, 1950000, 9000, Math.min(3600000, 900000 + maxItems * 520000), th.line));
            cols.forEach(function (col, ci) {
                var items = (col.data.bullets || []).slice(0, 6);
                shapes.push(xTextBox(next(), 'Col' + (ci + 1), col.x, 1900000, col.w, 3800000, [xPara({ text: col.data.heading || (ci === 0 ? t('左栏', 'Left') : t('右栏', 'Right')), size: 17, bold: true, color: th.accent, spaceAfter: 1000 })].concat(items.map(function (b) {
                    return xPara({ text: b, size: items.length > 4 ? 13 : 14.5, color: th.text, bullet: true, bulletColor: th.accent, spaceAfter: 700, lineSpacing: 115 });
                })), { anchor: 'ctr' }));
            });
            footer(true);
        } else if (layout === 'cards') {
            /* 卡片页：与预览同一套留白，圆角矩形 + 顶部色条 */
            shapes.push(bg(th.bg));
            shapes.push(xTextBox(next(), 'Kicker', 820000, 520000, 8000000, 300000, [xPara({ text: kicker, size: 10, color: th.muted, alpha: 75000 })]));
            shapes.push(xTextBox(next(), 'Title', 820000, 800000, 10400000, 850000, [xPara({ text: slide.title || '', size: fitPx(slide.title, 30, 22, 30), bold: true, color: th.text })]));
            shapes.push(xShape(next(), 'Rule', 820000, 1680000, 920000, 50000, th.accent));
            var cardList = (slide.cards || []).slice(0, 4);
            if (!cardList.length) cardList = [{ heading: '', text: '' }];
            var cn = cardList.length, cGap = 240000, cW = Math.floor((10400000 - cGap * (cn - 1)) / cn), cY = 2270000, cH = 3143250;
            cardList.forEach(function (c, i) {
                var cx = 820000 + i * (cW + cGap);
                shapes.push(xShape(next(), 'Card' + (i + 1), cx, cY, cW, cH, th.surface, { prst: 'roundRect', adj: 8000, line: th.line, lineWidth: 9525 }));
                shapes.push(xShape(next(), 'CardBar' + (i + 1), cx, cY, cW, 55000, i % 2 ? th.accent2 : th.accent));
                if (c.heading) shapes.push(xTextBox(next(), 'CardH' + (i + 1), cx + 260000, cY + 420000, cW - 520000, 780000, [xPara({ text: c.heading, size: 15, bold: true, color: th.accent, lineSpacing: 115 })]));
                if (c.text) shapes.push(xTextBox(next(), 'CardP' + (i + 1), cx + 260000, cY + (c.heading ? 1320000 : 460000), cW - 520000, cH - (c.heading ? 1700000 : 800000), [xPara({ text: c.text, size: 12, color: th.text, lineSpacing: 130 })]));
            });
            footer(true);
        } else if (layout === 'stats') {
            shapes.push(bg(th.bg));
            shapes.push(xTextBox(next(), 'Kicker', 820000, 520000, 8000000, 300000, [xPara({ text: kicker, size: 10, color: th.muted, alpha: 75000 })]));
            shapes.push(xTextBox(next(), 'Title', 820000, 800000, 10400000, 850000, [xPara({ text: slide.title || '', size: fitPx(slide.title, 30, 22, 30), bold: true, color: th.text })]));
            shapes.push(xShape(next(), 'Rule', 820000, 1680000, 920000, 50000, th.accent));
            var statList = (slide.stats || []).slice(0, 4);
            if (!statList.length) statList = [{ value: '', label: '' }];
            var sn = statList.length, sGap = 220000, sW = Math.floor((10400000 - sGap * (sn - 1)) / sn), sY = 2350000;
            statList.forEach(function (st, i) {
                var sx = 820000 + i * (sW + sGap);
                shapes.push(xShape(next(), 'StatBar' + (i + 1), sx, sY, sW, 45000, i % 2 ? th.accent2 : th.accent));
                shapes.push(xTextBox(next(), 'StatV' + (i + 1), sx, sY + 300000, sW, 1000000, [xPara({ text: st.value || '—', size: 36, bold: true, color: th.accent, lineSpacing: 105 })]));
                if (st.label) shapes.push(xTextBox(next(), 'StatL' + (i + 1), sx, sY + 1400000, sW, 900000, [xPara({ text: st.label, size: 12, color: th.muted, lineSpacing: 125 })]));
            });
            footer(true);
        } else if (layout === 'timeline') {
            shapes.push(bg(th.bg));
            shapes.push(xTextBox(next(), 'Kicker', 820000, 520000, 8000000, 300000, [xPara({ text: kicker, size: 10, color: th.muted, alpha: 75000 })]));
            shapes.push(xTextBox(next(), 'Title', 820000, 800000, 10400000, 850000, [xPara({ text: slide.title || '', size: fitPx(slide.title, 30, 22, 30), bold: true, color: th.text })]));
            shapes.push(xShape(next(), 'Rule', 820000, 1680000, 920000, 50000, th.accent));
            var stepList = (slide.steps || []).slice(0, 5);
            if (!stepList.length) stepList = [{ label: '', text: '' }];
            var tn = stepList.length, tGap = 200000, tW = Math.floor((10400000 - tGap * (tn - 1)) / tn), tY = 2250000;
            shapes.push(xShape(next(), 'StepLine', 820000 + 170000, tY + 170000, 10400000 - 340000, 12000, th.line));
            stepList.forEach(function (s, i) {
                var sx = 820000 + i * (tW + tGap);
                shapes.push(xShape(next(), 'StepDot' + (i + 1), sx, tY, 340000, 340000, th.surface, { prst: 'ellipse', line: th.accent, lineWidth: 19050 }));
                shapes.push(xTextBox(next(), 'StepNum' + (i + 1), sx, tY + 55000, 340000, 240000, [xPara({ text: pad2(i + 1), size: 11, bold: true, color: th.accent, align: 'ctr' })]));
                if (s.label) shapes.push(xTextBox(next(), 'StepH' + (i + 1), sx, tY + 470000, tW, 600000, [xPara({ text: s.label, size: 14, bold: true, color: th.text, lineSpacing: 115 })]));
                if (s.text) shapes.push(xTextBox(next(), 'StepP' + (i + 1), sx, tY + 1100000, tW, 1200000, [xPara({ text: s.text, size: 10.5, color: th.muted, lineSpacing: 125 })]));
            });
            footer(true);
        } else if (layout === '__custom' && customSpec) {
            /* 自定义排版：按样式里的坐标 / 字号 / 颜色逐个放文本框，导出的 PPTX 也保持这套版式 */
            shapes.push(bg(customSpec.bg === 'surface' ? th.surface : th.bg));
            if (customSpec.bgImage && ctx && ctx.addImage) {
                var bgi = ctx.addImage(customSpec.bgImage);
                if (bgi) shapes.push(xPicXml(next(), 'BgImage', 0, 0, 12192000, 6858000, 0, bgi.rid));
            }
            var ccomps = customSpec.comps || {};
            var alMap = { left: 'l', center: 'ctr', right: 'r' };
            var EMU = 9525;
            CUSTOM_COMPS.forEach(function (def) {
                var c = ccomps[def.key];
                if (!c || !c.show) return;
                var col = c.color === 'accent' ? th.accent : c.color === 'muted' ? th.muted : th.text;
                var align = alMap[c.align] || 'l';
                var X = xpx(c.x * EMU), Y = xpx(c.y * EMU), W = xpx(c.w * EMU);
                if (def.key === 'rule') {
                    shapes.push(xShape(next(), 'Rule', X, Y, W, xpx((c.h || 5) * EMU), col));
                    return;
                }
                var text = '', paras = null, H = 0;
                if (def.key === 'kicker') {
                    text = slide.kicker || (deck.title || '').toUpperCase();
                    paras = [xPara({ text: text, size: c.size, bold: true, color: col, spc: 120, align: align })];
                    H = Math.max(22, c.size * 2);
                } else if (def.key === 'title') {
                    text = slide.title || '';
                    paras = [xPara({ text: text, size: c.size, bold: true, color: col, align: align, lineSpacing: 115 })];
                    H = Math.max(c.size * 1.4, Math.ceil(text.length / Math.max(4, Math.floor(c.w / (c.size * 0.95)))) * c.size * 1.3 + 12);
                } else if (def.key === 'subtitle') {
                    text = slide.subtitle || '';
                    paras = [xPara({ text: text, size: c.size, color: col, align: align, lineSpacing: 125 })];
                    H = Math.max(c.size * 1.6, Math.ceil(text.length / Math.max(4, Math.floor(c.w / (c.size * 0.95)))) * c.size * 1.5 + 8);
                } else if (def.key === 'bullets') {
                    var items = (slide.bullets || []).slice(0, 8);
                    if (items.length) {
                        paras = items.map(function (b) { return xPara({ text: b, size: c.size, color: col, bullet: true, bulletColor: th.accent, spaceAfter: 900, lineSpacing: 120 }); });
                        H = Math.max(60, items.length * c.size * 1.95 + 20);
                    }
                } else if (def.key === 'quote') {
                    text = slide.quote || slide.title || '';
                    paras = [xPara({ text: text, size: c.size, bold: true, color: col, align: align, lineSpacing: 135 })];
                    H = Math.max(c.size * 1.5, Math.ceil(text.length / Math.max(4, Math.floor(c.w / (c.size * 0.95)))) * c.size * 1.4 + 14);
                } else if (def.key === 'source') {
                    text = slide.source || '';
                    paras = [xPara({ text: text ? '— ' + text : '', size: c.size, color: col, align: align })];
                    H = Math.max(20, c.size * 1.8);
                } else if (def.key === 'foot') {
                    text = deck.title || '';
                    paras = [xPara({ text: text, size: c.size, color: col, align: align, alpha: 80000 })];
                    H = Math.max(18, c.size * 1.8);
                } else if (def.key === 'num') {
                    text = pad2(index + 1) + ' / ' + pad2(total);
                    paras = [xPara({ text: text, size: c.size, color: col, align: align })];
                    H = Math.max(18, c.size * 1.8);
                }
                if (!paras || !text) return;
                shapes.push(xTextBox(next(), def.key, X, Y, W, xpx(H * EMU), paras));
            });
            /* 样式里自由添加的组件（文本 / 图片 / 视频 / 形状） */
            (customSpec.extras || []).forEach(function (ex) {
                var ov = null;
                if (ex.type === 'text' && slide.customText && typeof slide.customText[ex.id] === 'string') ov = slide.customText[ex.id];
                var sx = xElementXml(ex, deck, th, next, ctx, { text: ov });
                if (sx) shapes.push(sx);
            });
        } else {
            shapes.push(bg(th.bg));
            shapes.push(xTextBox(next(), 'Kicker', 820000, 520000, 8000000, 300000, [xPara({ text: kicker, size: 10, color: th.muted, alpha: 75000 })]));
            var bt = fitPx(slide.title, 32, 22, 30);
            shapes.push(xTextBox(next(), 'Title', 820000, 800000, 10400000, 850000, [xPara({ text: slide.title || '', size: bt, bold: true, color: th.text })]));
            shapes.push(xShape(next(), 'Rule', 820000, 1680000, 920000, 50000, th.accent));
            var bullets = (slide.bullets || []).slice(0, 8);
            var bs = bullets.length >= 6 ? 15 : bullets.length === 5 ? 17 : bullets.length === 4 ? 19 : 21;
            var paras = bullets.map(function (b) { return xPara({ text: b, size: bs, color: th.text, bullet: true, bulletColor: th.accent, spaceAfter: 900, lineSpacing: 120 }); });
            if (!paras.length) paras = [xPara({ text: t('（这一页还没有内容）', '(This slide is empty)'), size: 16, color: th.muted, italic: true })];
            shapes.push(xTextBox(next(), 'Bullets', 820000, 1850000, 10600000, 4200000, paras, { anchor: 'ctr' }));
            footer(true);
        }

        /* 每页自由元素（文本 / 图片 / 视频 / 形状） */
        (slide.elements || []).forEach(function (el) {
            var sx = xElementXml(el, deck, th, next, ctx, null);
            if (sx) shapes.push(sx);
        });

        var all = shapes.join('');
        var bgMatch = all.match(/<p:bg>[\s\S]*?<\/p:bg>/);
        var bgXml = bgMatch ? bgMatch[0] : '';
        var body = all.replace(bgXml, '');
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">' +
            '<p:cSld>' + bgXml + '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
            '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
            body + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
    }

    function xThemeXml(th) {
        function clr(tag, v) { return '<a:' + tag + '><a:srgbClr val="' + xhex(v) + '"/></a:' + tag + '>'; }
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="MySW PPT">' +
            '<a:themeElements><a:clrScheme name="MySW">' +
            clr('dk1', '111111') + clr('lt1', 'FFFFFF') + clr('dk2', th.text) + clr('lt2', th.surface) +
            clr('accent1', th.accent) + clr('accent2', th.accent2) + clr('accent3', th.muted) +
            clr('accent4', th.line) + clr('accent5', th.text) + clr('accent6', th.bg) +
            clr('hlink', '0563C1') + clr('folHlink', '954F72') +
            '</a:clrScheme>' +
            '<a:fontScheme name="MySW"><a:majorFont><a:latin typeface="' + PPTX_FONT + '"/><a:ea typeface="' + PPTX_FONT + '"/><a:cs typeface=""/></a:majorFont>' +
            '<a:minorFont><a:latin typeface="' + PPTX_FONT + '"/><a:ea typeface="' + PPTX_FONT + '"/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
            '<a:fmtScheme name="MySW">' +
            '<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="50000"/></a:schemeClr></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:shade val="50000"/></a:schemeClr></a:solidFill></a:fillStyleLst>' +
            '<a:lnStyleLst><a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln></a:lnStyleLst>' +
            '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
            '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/></a:schemeClr></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:shade val="90000"/></a:schemeClr></a:solidFill></a:bgFillStyleLst>' +
            '</a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';
    }

    function xLevels(kind) {
        var out = '';
        for (var i = 1; i <= 9; i++) {
            var mar = i === 1 ? 0 : (i - 1) * 457200;
            var sz = kind === 'title' ? 4000 : 2000;
            out += '<a:lvl' + i + 'pPr marL="' + mar + '" algn="l" defTabSz="914400"><a:defRPr sz="' + sz + '" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl' + i + 'pPr>';
        }
        return out;
    }
    function xMasterXml() {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
            '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' +
            '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>' +
            '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
            '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
            '<p:txStyles><p:titleStyle>' + xLevels('title') + '</p:titleStyle><p:bodyStyle>' + xLevels('body') + '</p:bodyStyle><p:otherStyle><a:defPPr><a:defRPr lang="zh-CN"/></a:defPPr>' + xLevels('body') + '</p:otherStyle></p:txStyles>' +
            '</p:sldMaster>';
    }
    function xLayoutXml() {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" preserve="1">' +
            '<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>' +
            '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
    }

    function xNotesMasterXml() {
        var tree = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
            '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="zh-CN"/></a:p></p:txBody></p:sp>' +
            '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="zh-CN"/></a:p></p:txBody></p:sp>' +
            '<p:sp><p:nvSpPr><p:cNvPr id="4" name="Slide Number Placeholder 3"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="5"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="3884613" y="8685213"/><a:ext cx="2971800" cy="458787"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr anchor="b"/><a:lstStyle/><a:p><a:fld id="{CE5E9CC1-C706-0F49-92D6-E571CC5EEA8F}" type="slidenum"><a:rPr lang="zh-CN"/><a:t>‹#›</a:t></a:fld><a:endParaRPr lang="zh-CN"/></a:p></p:txBody></p:sp>' +
            '</p:spTree>';
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<p:notesMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
            '<p:cSld>' + tree + '</p:cSld>' +
            '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
            '<p:notesStyle><a:lvl1pPr marL="0" algn="l"><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:defRPr></a:lvl1pPr></p:notesStyle>' +
            '</p:notesMaster>';
    }
    function xNotesSlideXml(text, num) {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
            '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
            '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>' +
            '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="zh-CN" dirty="0"/><a:t>' + xesc(text) + '</a:t></a:r><a:endParaRPr lang="zh-CN" dirty="0"/></a:p></p:txBody></p:sp>' +
            '<p:sp><p:nvSpPr><p:cNvPr id="4" name="Slide Number Placeholder 3"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="10"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:fld id="{F7021451-1387-4CA6-816F-3879F97B5CBC}" type="slidenum"><a:rPr lang="zh-CN"/><a:t>' + num + '</a:t></a:fld><a:endParaRPr lang="zh-CN"/></a:p></p:txBody></p:sp>' +
            '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>';
    }

    function xCoreXml(deck) {
        var now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
            '<dc:title>' + xesc(deck.title || t('未命名演示文稿', 'Untitled presentation')) + '</dc:title><dc:creator>My SW · PPT 工坊</dc:creator><cp:lastModifiedBy>My SW · PPT 工坊</cp:lastModifiedBy>' +
            '<dcterms:created xsi:type="dcterms:W3CDTF">' + now + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + now + '</dcterms:modified></cp:coreProperties>';
    }

    function xPresentationXml(n) {
        var slides = '';
        for (var i = 0; i < n; i++) slides += '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 3) + '"/>';
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1" autoCompressPictures="0">' +
            '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
            '<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>' +
            '<p:sldIdLst>' + slides + '</p:sldIdLst>' +
            '<p:sldSz cx="12192000" cy="6858000" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/>' +
            '<p:defaultTextStyle><a:defPPr><a:defRPr lang="zh-CN"/></a:defPPr>' + xLevels('body') + '</p:defaultTextStyle>' +
            '</p:presentation>';
    }
    function xPresRelsXml(n) {
        var r = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' +
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="notesMasters/notesMaster1.xml"/>';
        for (var i = 0; i < n; i++) r += '<Relationship Id="rId' + (i + 3) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + (i + 1) + '.xml"/>';
        return r + '</Relationships>';
    }
    function xContentTypesXml(n, hasNotes, exts) {
        var mimeMap = { png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };
        var extraDefaults = '';
        Object.keys(exts || {}).forEach(function (ext) {
            if (mimeMap[ext]) extraDefaults += '<Default Extension="' + ext + '" ContentType="' + mimeMap[ext] + '"/>';
        });
        var s = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' + extraDefaults +
            '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
            '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
            '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
            '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
            '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>';
        if (hasNotes) s += '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>';
        for (var i = 0; i < n; i++) {
            s += '<Override PartName="/ppt/slides/slide' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>';
            if (hasNotes) s += '<Override PartName="/ppt/notesSlides/notesSlide' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>';
        }
        return s + '</Types>';
    }

    /* ---------- store-only ZIP（不压缩，但完全是合法 ZIP） ---------- */

    var crcTable = null;
    function crc32(bytes) {
        if (!crcTable) {
            crcTable = new Uint32Array(256);
            for (var i = 0; i < 256; i++) {
                var c = i;
                for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
                crcTable[i] = c >>> 0;
            }
        }
        var crc = 0xFFFFFFFF;
        for (var j = 0; j < bytes.length; j++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[j]) & 0xFF];
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    function zipStore(files) {
        var enc = new TextEncoder();
        var chunks = [], central = [], offset = 0;
        files.forEach(function (f) {
            var name = enc.encode(f.name);
            var data = f.data instanceof Uint8Array ? f.data : enc.encode(String(f.data));
            var crc = crc32(data);
            var local = new Uint8Array(30 + name.length);
            var dv = new DataView(local.buffer);
            dv.setUint32(0, 0x04034b50, true);
            dv.setUint16(4, 20, true);
            dv.setUint16(6, 0x0800, true);
            dv.setUint16(8, 0, true);
            dv.setUint16(10, 0, true);
            dv.setUint16(12, 0x21, true);
            dv.setUint32(14, crc, true);
            dv.setUint32(18, data.length, true);
            dv.setUint32(22, data.length, true);
            dv.setUint16(26, name.length, true);
            dv.setUint16(28, 0, true);
            local.set(name, 30);
            chunks.push(local, data);

            var cd = new Uint8Array(46 + name.length);
            var cv = new DataView(cd.buffer);
            cv.setUint32(0, 0x02014b50, true);
            cv.setUint16(4, 20, true);
            cv.setUint16(6, 20, true);
            cv.setUint16(8, 0x0800, true);
            cv.setUint16(10, 0, true);
            cv.setUint16(12, 0, true);
            cv.setUint16(14, 0x21, true);
            cv.setUint32(16, crc, true);
            cv.setUint32(20, data.length, true);
            cv.setUint32(24, data.length, true);
            cv.setUint16(28, name.length, true);
            cv.setUint16(30, 0, true);
            cv.setUint16(32, 0, true);
            cv.setUint16(34, 0, true);
            cv.setUint16(36, 0, true);
            cv.setUint32(38, 0, true);
            cv.setUint32(42, offset, true);
            cd.set(name, 46);
            central.push(cd);
            offset += local.length + data.length;
        });
        var centralSize = central.reduce(function (a, b) { return a + b.length; }, 0);
        var end = new Uint8Array(22);
        var ev = new DataView(end.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
        ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
        ev.setUint32(12, centralSize, true);
        ev.setUint32(16, offset, true);
        ev.setUint16(20, 0, true);
        var all = chunks.concat(central, [end]);
        var out = new Uint8Array(all.reduce(function (a, b) { return a + b.length; }, 0));
        var at = 0;
        all.forEach(function (part) { out.set(part, at); at += part.length; });
        return out;
    }

    function buildPptx(deck, mediaCtx) {
        var slides = deck.slides || [];
        var th = paletteOf(deck);
        var hasNotes = slides.some(function (s) { return s.notes && String(s.notes).trim(); });
        var shared = {
            media: [], exts: {}, imageMap: {}, mediaSeq: 0,
            addMediaBytes: function (bytes, ext) {
                this.mediaSeq++;
                var file = 'media/media' + this.mediaSeq + '.' + ext;
                this.media.push({ name: 'ppt/' + file, data: bytes });
                this.exts[ext] = 1;
                return file;
            }
        };
        var slideEntries = [];
        slides.forEach(function (slide, i) {
            var notes = !!(slide.notes && String(slide.notes).trim());
            var sctx = {
                shared: shared,
                videos: (mediaCtx && mediaCtx.videos) || {},
                relSeq: 3,
                rels: [],
                addRel: function (kind, target) {
                    var rid = 'rId' + (this.relSeq++);
                    var typeMap = {
                        image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
                        video: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/video',
                        media: 'http://schemas.microsoft.com/office/2007/relationships/media'
                    };
                    this.rels.push({ id: rid, type: typeMap[kind] || typeMap.image, target: target });
                    return rid;
                },
                addImage: function (dataUrl) {
                    if (!dataUrl) return null;
                    if (shared.imageMap[dataUrl]) {
                        var info = shared.imageMap[dataUrl];
                        var rid0 = this.addRel('image', '../' + info.file);
                        return { rid: rid0, target: info.file };
                    }
                    var d = dataUrlToBytes(dataUrl);
                    if (!d || !d.bytes.length) return null;
                    var ext = extForMime(d.mime);
                    var file = shared.addMediaBytes(d.bytes, ext);
                    shared.imageMap[dataUrl] = { file: file };
                    var rid = this.addRel('image', '../' + file);
                    return { rid: rid, target: file };
                }
            };
            var xml = xSlideXml(deck, slide, i, slides.length, th, sctx);
            slideEntries.push({ xml: xml, rels: sctx.rels, notes: notes });
        });

        var files = [];
        files.push({ name: '[Content_Types].xml', data: xContentTypesXml(slides.length, hasNotes, shared.exts) });
        files.push({
            name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>'
        });
        files.push({ name: 'docProps/core.xml', data: xCoreXml(deck) });
        files.push({ name: 'ppt/presentation.xml', data: xPresentationXml(slides.length) });
        files.push({ name: 'ppt/_rels/presentation.xml.rels', data: xPresRelsXml(slides.length) });
        files.push({ name: 'ppt/theme/theme1.xml', data: xThemeXml(th) });
        files.push({ name: 'ppt/slideMasters/slideMaster1.xml', data: xMasterXml() });
        files.push({
            name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>'
        });
        files.push({ name: 'ppt/slideLayouts/slideLayout1.xml', data: xLayoutXml() });
        files.push({
            name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>'
        });
        if (hasNotes) {
            files.push({ name: 'ppt/notesMasters/notesMaster1.xml', data: xNotesMasterXml() });
            files.push({
                name: 'ppt/notesMasters/_rels/notesMaster1.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>'
            });
        }
        slideEntries.forEach(function (entry, i) {
            files.push({ name: 'ppt/slides/slide' + (i + 1) + '.xml', data: entry.xml });
            var relsXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
                (entry.notes ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide' + (i + 1) + '.xml"/>' : '');
            entry.rels.forEach(function (r) {
                relsXml += '<Relationship Id="' + r.id + '" Type="' + r.type + '" Target="' + xesc(r.target) + '"/>';
            });
            relsXml += '</Relationships>';
            files.push({ name: 'ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', data: relsXml });
            if (entry.notes) {
                var slideObj = slides[i];
                files.push({ name: 'ppt/notesSlides/notesSlide' + (i + 1) + '.xml', data: xNotesSlideXml(slideObj.notes, i + 1) });
                files.push({
                    name: 'ppt/notesSlides/_rels/notesSlide' + (i + 1) + '.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide' + (i + 1) + '.xml"/></Relationships>'
                });
            }
        });
        shared.media.forEach(function (f) { files.push(f); });
        return zipStore(files);
    }

    /* ================= 幻灯片外观（预览 / 缩略图 / 导出 HTML 共用） ================= */

    var SLIDE_CSS = [
        '.ppt-slide{position:relative;width:1280px;height:720px;overflow:hidden;background:var(--p-bg);color:var(--p-text);',
        'font-family:"Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Source Han Sans SC",system-ui,-apple-system,sans-serif;',
        'font-size:16px;line-height:1.5;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}',
        '.ppt-slide *{box-sizing:border-box;margin:0;padding:0}',
        '.ppt-slide .ppt-kicker{position:absolute;left:64px;top:58px;font-size:13px;letter-spacing:2.5px;color:var(--p-muted);font-weight:600;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:1100px}',
        '.ppt-slide .ppt-title{position:absolute;left:64px;top:96px;width:1120px;font-weight:800;line-height:1.16;letter-spacing:-.5px;white-space:pre-wrap;overflow-wrap:anywhere;outline:none}',
        '.ppt-slide .ppt-rule{position:absolute;left:64px;top:178px;width:80px;height:5px;background:var(--p-accent);border-radius:2px}',
        '.ppt-slide .ppt-bullets{position:absolute;left:64px;top:225px;width:1140px;display:flex;flex-direction:column;gap:18px;outline:none}',
        '.ppt-slide .ppt-bullets>div{position:relative;padding-left:30px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;outline:none}',
        '.ppt-slide .ppt-bullets>div::before{content:"";position:absolute;left:2px;top:.62em;width:10px;height:10px;border-radius:50%;background:var(--p-accent)}',
        '.ppt-slide .ppt-foot{position:absolute;left:64px;bottom:42px;font-size:13px;color:var(--p-muted);opacity:.8;max-width:900px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
        '.ppt-slide .ppt-num{position:absolute;right:64px;bottom:42px;font-size:13px;color:var(--p-muted);opacity:.8;letter-spacing:1px}',
        /* 封面 */
        '.ppt-layout-cover .ppt-title{top:190px;width:900px;font-size:62px;letter-spacing:-1px}',
        '.ppt-layout-cover .ppt-rule{top:420px;left:66px;width:90px}',
        '.ppt-layout-cover .ppt-rule{background:var(--p-accent)}',
        '.ppt-layout-cover .ppt-sub{position:absolute;left:66px;top:443px;width:900px;font-size:24px;line-height:1.5;color:var(--p-muted);white-space:pre-wrap;outline:none}',
        '.ppt-cover-foot{position:absolute;left:66px;bottom:56px;font-size:14px;color:var(--p-muted);opacity:.85}',
        '.ppt-cover-bar{position:absolute;left:0;top:0;width:10px;height:100%;background:var(--p-accent)}',
        '.ppt-ring{position:absolute;border-radius:50%;border:2px solid var(--p-accent);opacity:.22;pointer-events:none}',
        '.ppt-ring.r1{right:-120px;top:40px;width:330px;height:330px}',
        '.ppt-ring.r2{right:60px;bottom:40px;width:200px;height:200px;border-color:var(--p-accent2);opacity:.18}',
        /* 章节 */
        '.ppt-layout-section{background:var(--p-surface)}',
        '.ppt-layout-section .ppt-kicker{color:var(--p-accent)}',
        '.ppt-bignum{position:absolute;left:56px;top:112px;font-size:130px;font-weight:800;color:var(--p-accent);opacity:.22;line-height:1;letter-spacing:-4px}',
        '.ppt-layout-section .ppt-rule{top:330px;left:66px}',
        '.ppt-layout-section .ppt-title{top:352px;width:1080px;font-size:52px}',
        '.ppt-layout-section .ppt-sub{position:absolute;left:66px;top:455px;width:1080px;font-size:22px;line-height:1.5;color:var(--p-muted);white-space:pre-wrap;outline:none}',
        /* 双栏 */
        '.ppt-layout-two .ppt-title{font-size:44px}',
        '.ppt-cols{position:absolute;left:64px;top:220px;width:1152px;height:390px;display:flex;gap:62px;align-items:flex-start}',
        '.ppt-col{width:515px}',
        '.ppt-col h3{font-size:26px;font-weight:700;color:var(--p-accent);margin-bottom:16px;line-height:1.35;outline:none}',
        '.ppt-col .ppt-bullets{position:static;width:auto;gap:12px;font-size:21px}',
        '.ppt-col .ppt-bullets>div{padding-left:26px}',
        '.ppt-col .ppt-bullets>div::before{width:8px;height:8px;top:.66em}',
        '.ppt-divider{position:absolute;left:638px;top:228px;width:1px;height:320px;background:var(--p-line)}',
        /* 引言 */
        '.ppt-quotemark{position:absolute;left:58px;top:0;font-size:230px;line-height:1;font-weight:800;color:var(--p-accent);opacity:.16;font-family:Georgia,"Times New Roman",serif}',
        '.ppt-layout-quote .ppt-quote{position:absolute;left:120px;top:180px;width:1040px;font-size:44px;line-height:1.38;text-align:center;font-weight:700;white-space:pre-wrap;overflow-wrap:anywhere;outline:none}',
        '.ppt-layout-quote .ppt-rule{top:490px;left:600px;width:80px}',
        '.ppt-source{position:absolute;left:120px;top:515px;width:1040px;text-align:center;font-size:18px;color:var(--p-muted);white-space:pre-wrap;outline:none}',
        '.ppt-source:not(:empty)::before{content:"— "}',
        /* 结尾 */
        '.ppt-layout-end .ppt-ring{left:420px;top:110px;width:440px;height:440px;border-width:1px;opacity:.16;right:auto;bottom:auto}',
        '.ppt-end-title{position:absolute;left:140px;top:298px;width:1000px;text-align:center;font-size:64px;font-weight:800;line-height:1.25;letter-spacing:-1px;white-space:pre-wrap;outline:none}',
        '.ppt-layout-end .ppt-rule{top:415px;left:600px;width:80px}',
        '.ppt-end-sub{position:absolute;left:140px;top:448px;width:1000px;text-align:center;font-size:22px;line-height:1.45;color:var(--p-muted);white-space:pre-wrap;outline:none}',
        '.ppt-end-foot{position:absolute;left:140px;bottom:36px;width:1000px;text-align:center;font-size:13px;color:var(--p-muted);opacity:.8}',
        /* 卡片（AI 自排版式之一） */
        '.ppt-layout-cards .ppt-title{font-size:42px}',
        '.ppt-slide .ppt-cards{position:absolute;left:64px;top:238px;width:1152px;display:flex;gap:22px;align-items:stretch}',
        '.ppt-slide .ppt-card-item{flex:1;min-width:0;min-height:330px;position:relative;background:var(--p-surface);border:1px solid var(--p-line);border-radius:16px;padding:40px 24px 24px;overflow:hidden}',
        '.ppt-slide .ppt-card-item::before{content:"";position:absolute;left:0;top:0;width:100%;height:5px;background:var(--p-accent)}',
        '.ppt-slide .ppt-card-item:nth-child(even)::before{background:var(--p-accent2)}',
        '.ppt-slide .ppt-card-item h3{font-size:23px;font-weight:700;color:var(--p-accent);line-height:1.3;margin-bottom:12px;white-space:pre-wrap;overflow-wrap:anywhere;outline:none}',
        '.ppt-slide .ppt-card-item p{font-size:17px;line-height:1.6;color:var(--p-text);white-space:pre-wrap;overflow-wrap:anywhere;outline:none}',
        /* 数据（大数字） */
        '.ppt-layout-stats .ppt-title{font-size:42px}',
        '.ppt-slide .ppt-stats{position:absolute;left:64px;top:252px;width:1152px;display:flex;gap:22px}',
        '.ppt-slide .ppt-stat{flex:1;min-width:0;padding:28px 6px 0;border-top:3px solid var(--p-accent)}',
        '.ppt-slide .ppt-stat:nth-child(even){border-top-color:var(--p-accent2)}',
        '.ppt-slide .ppt-stat b{display:block;font-size:62px;line-height:1.05;font-weight:800;color:var(--p-accent);letter-spacing:-1.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;outline:none}',
        '.ppt-slide .ppt-stat span{display:block;margin-top:12px;font-size:17px;line-height:1.5;color:var(--p-muted);white-space:pre-wrap;outline:none}',
        /* 流程 / 时间线 */
        '.ppt-layout-timeline .ppt-title{font-size:42px}',
        '.ppt-slide .ppt-timeline{position:absolute;left:64px;top:262px;width:1152px;display:flex;gap:18px}',
        '.ppt-slide .ppt-timeline::before{content:"";position:absolute;left:30px;right:30px;top:25px;height:2px;background:var(--p-line)}',
        '.ppt-slide .ppt-tstep{position:relative;flex:1;min-width:0;padding:0 4px}',
        '.ppt-slide .ppt-tstep i{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;width:52px;height:52px;border-radius:50%;background:var(--p-surface);border:2px solid var(--p-accent);color:var(--p-accent);font-style:normal;font-weight:800;font-size:19px;margin-bottom:20px}',
        '.ppt-slide .ppt-tstep h4{font-size:21px;font-weight:700;line-height:1.3;color:var(--p-text);margin-bottom:8px;white-space:pre-wrap;overflow-wrap:anywhere;outline:none}',
        '.ppt-slide .ppt-tstep p{font-size:15px;line-height:1.55;color:var(--p-muted);white-space:pre-wrap;overflow-wrap:anywhere;outline:none}',
        /* 编辑态 */
        '.ppt-slide.is-editable [contenteditable="true"]{cursor:text;border-radius:3px;transition:outline-color .15s}',
        '.ppt-slide.is-editable [contenteditable="true"]:hover{outline:1px dashed rgba(128,128,128,.45);outline-offset:6px}',
        '.ppt-slide.is-editable [contenteditable="true"]:focus{outline:2px dashed var(--p-accent);outline-offset:6px}',
        '.ppt-slide.is-editable .ppt-bullets>div:empty::after{content:attr(data-ph);color:var(--p-muted);opacity:.45;font-weight:400}',
        '.ppt-slide.is-editable [data-edit="title"]:empty::before{content:attr(data-ph);opacity:.35;font-weight:400}',
        /* 自由元素 */
        '.ppt-slide.ppt-custom-surface{background:var(--p-surface)}',
        '.ppt-slide .ppt-el{position:absolute;box-sizing:border-box;line-height:1.35}',
        '.ppt-slide .ppt-el-text-inner{min-height:1em}',
        '.ppt-slide .ppt-el-img{display:block}',
        '.ppt-slide .ppt-el-video video{width:100%;height:100%;display:block;object-fit:contain;background:#000}',
        '.ppt-slide .ppt-el-video iframe{width:100%;height:100%;border:0;display:block}',
        '.ppt-slide .ppt-el-shape-inner{width:100%;height:100%;box-sizing:border-box}',
        '.ppt-shape-triangle{clip-path:polygon(50% 0,100% 100%,0 100%)}',
        '.ppt-shape-diamond{clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%)}',
        '.ppt-shape-arrow{clip-path:polygon(0 25%,60% 25%,60% 0,100% 50%,60% 100%,60% 75%,0 75%)}',
        '.ppt-slide .ppt-el-ph{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;height:100%;min-height:40px;background:rgba(127,127,127,.12);border:1px dashed rgba(127,127,127,.5);border-radius:6px;color:#9aa0b0;font-size:13px;text-align:center;padding:6px}',
        '.ppt-bgimg{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;pointer-events:none;user-select:none}',
        '.ppt-slide.is-editable .ppt-el-text-inner:empty::before{content:attr(data-ph);opacity:.4;font-weight:400}',
        '.ppt-slide.is-editable .ppt-el{cursor:move;touch-action:none}',
        '.ppt-slide.is-editable .ppt-el.is-locked{cursor:default}',
        '.ppt-slide.is-editable .ppt-el-text-inner[contenteditable="true"]{cursor:text;user-select:text}'
    ].join('');

    var EXPORT_CSS = [
        'html,body{margin:0;height:100%;background:#15171d;color:#e9e9ef;font-family:"Microsoft YaHei","PingFang SC",system-ui,sans-serif;overflow:hidden}',
        '#stage{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px 24px 78px}',
        '.slide{position:absolute;width:1280px;height:720px;transform-origin:center center;opacity:0;pointer-events:none;transition:opacity .22s;box-shadow:0 24px 80px rgba(0,0,0,.55);border-radius:10px;overflow:hidden}',
        '.slide.active{opacity:1;pointer-events:auto}',
        '.bar{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:999px;background:rgba(20,22,30,.92);border:1px solid #323644;backdrop-filter:blur(10px);z-index:10}',
        '.bar button{width:34px;height:34px;border-radius:50%;border:1px solid #3c4150;background:#20232d;color:#d8dbe4;font-size:16px;cursor:pointer}',
        '.bar button:hover{border-color:#e6c78a;color:#e6c78a}',
        '.bar .count{min-width:58px;text-align:center;font-size:13px;color:#b9bdc9;font-variant-numeric:tabular-nums}',
        '.bar .hint{font-size:12px;color:#7f8494;margin-left:4px}',
        '@media (max-width:700px){.bar .hint{display:none}}',
        '@media print{@page{size:1280px 720px;margin:0}html,body{background:#fff;overflow:visible}#stage{position:static;display:block;padding:0}.bar{display:none}.slide{position:relative;opacity:1!important;transform:none!important;box-shadow:none;border-radius:0;page-break-after:always;break-after:page}}'
    ].join('');

    /* ================= 导出 HTML（可离线放映 / 打印 PDF） ================= */

    function buildHtmlDocument(deck) {
        var th = paletteOf(deck);
        var slides = deck.slides.map(function (s, i) {
            return '<section class="slide' + (i === 0 ? ' active' : '') + '" data-i="' + i + '">' +
                slideFrame(s, deck, { editable: false, preview: true, present: true }) + '</section>';
        }).join('');
        var title = esc(deck.title || t('演示文稿', 'Presentation'));
        var hint = t('← → 翻页 · F 全屏 · P 打印 / 存 PDF', '← → navigate · F fullscreen · P print / PDF');
        return '<!DOCTYPE html>\n<html lang="' + (lang() === 'en' ? 'en' : 'zh-CN') + '">\n<head><meta charset="UTF-8">' +
            '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">' +
            '<title>' + title + '</title><style>' + SLIDE_CSS + EXPORT_CSS +
            '.slide{' + paletteVars(th) + '}</style></head>\n<body>\n' +
            '<div id="stage">' + slides + '</div>' +
            '<div class="bar"><button id="prev" aria-label="上一页">‹</button><span class="count"><b id="cur">1</b> / ' + deck.slides.length + '</span>' +
            '<button id="next" aria-label="下一页">›</button><span class="hint">' + hint + '</span></div>\n' +
            '<script>(function(){var slides=[].slice.call(document.querySelectorAll(".slide")),i=0;' +
            'function fit(){var s=Math.min((innerWidth-48)/1280,(innerHeight-110)/720);slides.forEach(function(el){el.style.transform="scale("+s+")"})}' +
            'function show(n){i=Math.max(0,Math.min(slides.length-1,n));slides.forEach(function(el,k){el.classList.toggle("active",k===i)});document.getElementById("cur").textContent=i+1;if(history.replaceState)history.replaceState(null,"","#"+(i+1))}' +
            'document.getElementById("prev").onclick=function(){show(i-1)};document.getElementById("next").onclick=function(){show(i+1)};' +
            'addEventListener("resize",fit);addEventListener("keydown",function(e){if(e.key==="ArrowLeft"||e.key==="ArrowUp"||e.key==="PageUp"){e.preventDefault();show(i-1)}else if(e.key==="ArrowRight"||e.key==="ArrowDown"||e.key==="PageDown"||e.key===" "){e.preventDefault();show(i+1)}else if(e.key==="Home"){show(0)}else if(e.key==="End"){show(slides.length-1)}else if(e.key==="f"||e.key==="F"){if(!document.fullscreenElement)document.documentElement.requestFullscreen&&document.documentElement.requestFullscreen();else document.exitFullscreen&&document.exitFullscreen()}else if(e.key==="p"||e.key==="P"){e.preventDefault();print()}});' +
            'var h=parseInt((location.hash||"").replace("#",""),10);if(h>0)show(h-1);fit()})();<\/script>\n</body>\n</html>';
    }

    /* ================= 幻灯片 DOM ================= */

    function slideFrame(slide, deck, opts) {
        opts = opts || {};
        var th = paletteOf(deck);
        var editable = !!opts.editable;
        var idx = opts.index == null ? 0 : opts.index;
        var total = opts.total == null ? (deck.slides || []).length : opts.total;
        var layout = slide.layout || 'bullets';

        function ed(path, cls, tag, text, style) {
            var attrs = editable ? ' contenteditable="true" data-edit="' + path + '"' : '';
            var ph = editable ? ' data-ph="' + xesc(t('点这里输入', 'Click to type')) + '"' : '';
            return '<' + tag + ' class="' + cls + '"' + attrs + ph + (style ? ' style="' + style + '"' : '') + '>' + xesc(text || '') + '</' + tag + '>';
        }
        function bullets(path, items, cls, style) {
            var attrs = editable ? ' contenteditable="true" data-edit="' + path + '"' : '';
            var list = (items && items.length) ? items.slice(0, 8) : (editable ? [''] : []);
            var html = list.map(function (b) {
                return '<div' + (editable ? ' data-ph="' + xesc(t('写一条要点，回车换行', 'Write a point, Enter for a new line')) + '"' : '') + '>' + xesc(b || '') + '</div>';
            }).join('');
            return '<div class="ppt-bullets ' + (cls || '') + '"' + attrs + (style ? ' style="' + style + '"' : '') + '>' + html + '</div>';
        }
        function foot(showNum) {
            return '<div class="ppt-foot">' + xesc(deck.title || '') + '</div>' + (showNum ? '<div class="ppt-num">' + pad2(idx + 1) + ' / ' + pad2(total) + '</div>' : '');
        }
        var vars = paletteVars(th);
        var body = '';
        var extraCls = '';

        if (layout === 'cover') {
            body = '<div class="ppt-cover-bar"></div><div class="ppt-ring r1"></div><div class="ppt-ring r2"></div>' +
                '<div class="ppt-kicker">' + xesc(slide.kicker || 'PRESENTATION') + '</div>' +
                '<h1 class="ppt-title" style="font-size:' + fitPx(slide.title, 62, 38, 28) + 'px"' + (editable ? ' contenteditable="true" data-edit="title" data-ph="' + xesc(t('演示标题', 'Deck title')) + '"' : '') + '>' + xesc(slide.title) + '</h1>' +
                '<div class="ppt-rule"></div>' +
                (editable || slide.subtitle ? ed('subtitle', 'ppt-sub', 'p', slide.subtitle) : '') +
                '<div class="ppt-cover-foot">' + xesc([deck.author, deck.dateLabel].filter(Boolean).join('  ·  ')) + '</div>';
        } else if (layout === 'section') {
            body = '<div class="ppt-kicker" style="color:var(--p-accent)">SECTION ' + pad2(idx) + '</div>' +
                '<div class="ppt-bignum">' + pad2(idx) + '</div><div class="ppt-rule"></div>' +
                '<h1 class="ppt-title" style="font-size:' + fitPx(slide.title, 52, 34, 26) + 'px"' + (editable ? ' contenteditable="true" data-edit="title"' : '') + '>' + xesc(slide.title) + '</h1>' +
                (editable || slide.subtitle ? ed('subtitle', 'ppt-sub', 'p', slide.subtitle) : '') + foot(true);
        } else if (layout === 'quote') {
            body = '<div class="ppt-quotemark">“</div>' +
                ed('quote', 'ppt-quote', 'blockquote', slide.quote || slide.title, 'font-size:' + fitPx(slide.quote || slide.title, 44, 28, 34) + 'px') +
                '<div class="ppt-rule"></div>' +
                (editable || slide.source ? ed('source', 'ppt-source', 'div', slide.source || '') : '') + foot(true);
        } else if (layout === 'end') {
            body = '<div class="ppt-ring"></div>' + ed('title', 'ppt-end-title', 'h1', slide.title || t('谢谢观看', 'Thank you')) +
                '<div class="ppt-rule"></div>' + (editable || slide.subtitle ? ed('subtitle', 'ppt-end-sub', 'p', slide.subtitle) : '') +
                '<div class="ppt-end-foot">Made with My SW · PPT 工坊</div>';
        } else if (layout === 'two') {
            body = '<div class="ppt-kicker">' + xesc(deck.title || '') + '</div>' +
                '<h1 class="ppt-title" style="font-size:' + fitPx(slide.title, 44, 30, 28) + 'px"' + (editable ? ' contenteditable="true" data-edit="title"' : '') + '>' + xesc(slide.title) + '</h1>' +
                '<div class="ppt-rule"></div><div class="ppt-cols">' +
                '<div class="ppt-col">' + ed('left.heading', '', 'h3', slide.left && slide.left.heading) + bullets('left.bullets', slide.left && slide.left.bullets, '', 'font-size:' + ((slide.left && slide.left.bullets || []).length > 4 ? 19 : 21) + 'px') + '</div>' +
                '<div class="ppt-col">' + ed('right.heading', '', 'h3', slide.right && slide.right.heading) + bullets('right.bullets', slide.right && slide.right.bullets, '', 'font-size:' + ((slide.right && slide.right.bullets || []).length > 4 ? 19 : 21) + 'px') + '</div></div>' +
                '<div class="ppt-divider"></div>' + foot(true);
        } else if (layout === 'cards') {
            var cards = (slide.cards && slide.cards.length) ? slide.cards.slice(0, 4)
                : (editable ? [{ heading: '', text: '' }, { heading: '', text: '' }, { heading: '', text: '' }] : []);
            body = '<div class="ppt-kicker">' + xesc(deck.title || '') + '</div>' +
                '<h1 class="ppt-title" style="font-size:' + fitPx(slide.title, 42, 28, 28) + 'px"' + (editable ? ' contenteditable="true" data-edit="title"' : '') + '>' + xesc(slide.title) + '</h1>' +
                '<div class="ppt-rule"></div><div class="ppt-cards">' +
                cards.map(function (c, i) {
                    return '<div class="ppt-card-item">' +
                        ed('cards.' + i + '.heading', '', 'h3', c.heading) +
                        ed('cards.' + i + '.text', '', 'p', c.text) +
                        '</div>';
                }).join('') + '</div>' + foot(true);
        } else if (layout === 'stats') {
            var stats = (slide.stats && slide.stats.length) ? slide.stats.slice(0, 4)
                : (editable ? [{ value: '', label: '' }, { value: '', label: '' }, { value: '', label: '' }] : []);
            body = '<div class="ppt-kicker">' + xesc(deck.title || '') + '</div>' +
                '<h1 class="ppt-title" style="font-size:' + fitPx(slide.title, 42, 28, 28) + 'px"' + (editable ? ' contenteditable="true" data-edit="title"' : '') + '>' + xesc(slide.title) + '</h1>' +
                '<div class="ppt-rule"></div><div class="ppt-stats">' +
                stats.map(function (st, i) {
                    return '<div class="ppt-stat">' +
                        ed('stats.' + i + '.value', '', 'b', st.value) +
                        ed('stats.' + i + '.label', '', 'span', st.label) +
                        '</div>';
                }).join('') + '</div>' + foot(true);
        } else if (layout === 'timeline') {
            var steps = (slide.steps && slide.steps.length) ? slide.steps.slice(0, 5)
                : (editable ? [{ label: '', text: '' }, { label: '', text: '' }, { label: '', text: '' }] : []);
            body = '<div class="ppt-kicker">' + xesc(deck.title || '') + '</div>' +
                '<h1 class="ppt-title" style="font-size:' + fitPx(slide.title, 42, 28, 28) + 'px"' + (editable ? ' contenteditable="true" data-edit="title"' : '') + '>' + xesc(slide.title) + '</h1>' +
                '<div class="ppt-rule"></div><div class="ppt-timeline">' +
                steps.map(function (st, i) {
                    return '<div class="ppt-tstep"><i>' + pad2(i + 1) + '</i>' +
                        ed('steps.' + i + '.label', '', 'h4', st.label) +
                        ed('steps.' + i + '.text', '', 'p', st.text) +
                        '</div>';
                }).join('') + '</div>' + foot(true);
        } else if (isCustomLayoutId(layout) && customLayoutSpec(layout, deck)) {
            var customSpec = customLayoutSpec(layout, deck);
            body = (customSpec.bgImage ? '<img class="ppt-bgimg" src="' + xesc(customSpec.bgImage) + '" alt="" draggable="false">' : '') +
                customSlideBody(customSpec, slide, deck, editable, idx, total, opts);
            if (customSpec.bg === 'surface') extraCls += ' ppt-custom-surface';
        } else {
            var items = slide.bullets || [];
            var bs = items.length >= 6 ? 20 : items.length === 5 ? 22 : items.length === 4 ? 25 : 27;
            var maxU = items.reduce(function (m, b) { return Math.max(m, textUnits(b)); }, 0);
            if (maxU > 34) bs -= 2;
            if (maxU > 44) bs -= 2;
            body = '<div class="ppt-kicker">' + xesc(deck.title || '') + '</div>' +
                '<h1 class="ppt-title" style="font-size:' + fitPx(slide.title, 44, 30, 28) + 'px"' + (editable ? ' contenteditable="true" data-edit="title"' : '') + '>' + xesc(slide.title) + '</h1>' +
                '<div class="ppt-rule"></div>' + bullets('bullets', items, '', 'font-size:' + Math.max(18, bs) + 'px') + foot(true);
        }

        /* 自由元素叠在版式最上层；选中时带缩放手柄（编辑态） */
        var slideEls = slide.elements || [];
        var elsHtml = '';
        if (slideEls.length) {
            elsHtml = slideEls.map(function (el) {
                var selected = !!opts.selectedEl && opts.selectedEl === el.id;
                var html = elementHtml(el, deck, {
                    editable: editable,
                    slideEl: true,
                    selected: selected,
                    editing: !!opts.editingEl && opts.editingEl === el.id,
                    present: !!opts.present
                });
                if (selected && editable) {
                    html = html.replace(/<\/div>$/, elementHandlesHtml() + '</div>');
                }
                return html;
            }).join('');
        }
        return '<div class="ppt-slide ppt-layout-' + layout + extraCls + (editable ? ' is-editable' : '') + (opts.className ? ' ' + opts.className : '') + '" data-layout="' + layout + '" style="' + vars + '">' + body + elsHtml + '</div>';
    }

    /* ================= 界面样式 ================= */

    var CHROME_CSS = [
        /* 实验室入口 */
        '#ppt-lab-panel .ppt-panel-lead{font-size:13px;line-height:1.75;color:var(--text-secondary,#9aa0b0);margin:6px 0 10px}',
        '#ppt-lab-panel .ppt-panel-points{list-style:none;margin:0 0 14px;padding:0;display:grid;gap:7px}',
        '#ppt-lab-panel .ppt-panel-points li{position:relative;padding-left:22px;font-size:12.5px;line-height:1.65;color:var(--text-secondary,#9aa0b0)}',
        '#ppt-lab-panel .ppt-panel-points li i{position:absolute;left:0;top:2px;color:var(--accent-gold,#e6c78a);font-size:14px}',
        '#ppt-lab-panel .ppt-panel-actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center}',
        '#ppt-lab-panel .ppt-panel-note{font-size:11.5px;line-height:1.6;color:var(--text-muted,#7d8393);margin-top:10px}',
        '#ppt-lab-panel .ppt-panel-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:rgba(230,199,138,.12);color:#e6c78a;font-size:11px;margin-left:6px;vertical-align:1px}',
        /* 全屏工作台 */
        '.ppt-stage{position:fixed;inset:0;z-index:8850;display:flex;flex-direction:column;background:#0e1016;color:#e8e9ef;',
        'font-family:"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",system-ui,-apple-system,sans-serif;font-size:14px}',
        'body.ppt-open{overflow:hidden}',
        'body.ppt-open .toast-container{bottom:84px}',
        '.ppt-stage *{box-sizing:border-box}',
        '.ppt-stage button,.ppt-stage input,.ppt-stage select,.ppt-stage textarea{font-family:inherit}',
        '.ppt-top{height:58px;flex:none;display:flex;align-items:center;gap:9px;padding:0 12px;background:#14161e;border-bottom:1px solid #262a36;z-index:5}',
        '.ppt-brand{display:flex;align-items:center;gap:7px;font-weight:800;font-size:14px;color:#e6c78a;white-space:nowrap;letter-spacing:.2px}',
        '.ppt-brand i{font-size:18px}',
        '.ppt-hide-sm{display:inline}',
        '.ppt-icon{width:34px;height:34px;flex:none;border-radius:8px;border:1px solid transparent;background:transparent;color:#b9bec9;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font-size:18px;line-height:1;transition:.15s}',
        '.ppt-icon:hover{background:#232735;color:#fff}',
        '.ppt-icon:disabled{opacity:.3;cursor:default;background:transparent}',
        '.ppt-title-input{flex:1;min-width:60px;max-width:520px;background:transparent;border:1px solid transparent;border-radius:7px;color:#f2f2f6;font-size:14px;font-weight:600;padding:7px 9px;outline:none}',
        '.ppt-title-input:hover{border-color:#2c3140}',
        '.ppt-title-input:focus{border-color:#e6c78a;background:#0f1219}',
        '.ppt-save-state{font-size:11px;color:#757b8b;white-space:nowrap}',
        '.ppt-btn{height:34px;padding:0 12px;border-radius:8px;border:1px solid #363c4c;background:#20242f;color:#d9dce6;font-size:13px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap;transition:.15s;line-height:1}',
        '.ppt-btn:hover{border-color:#4a5163;color:#fff}',
        '.ppt-btn:disabled{opacity:.5;cursor:wait}',
        '.ppt-btn.primary{background:linear-gradient(135deg,#efd49a,#d9b46a);border-color:#e6c78a;color:#1a1c22;font-weight:700}',
        '.ppt-btn.primary:hover{filter:brightness(1.05);color:#1a1c22}',
        '.ppt-btn.ghost{background:transparent}',
        '.ppt-btn.block{width:100%;margin-top:8px}',
        '.ppt-spin{display:inline-block;animation:ppt-spin 1s linear infinite}',
        '@keyframes ppt-spin{to{transform:rotate(360deg)}}',
        '.ppt-body{flex:1;display:flex;min-height:0;position:relative}',
        /* 左栏 */
        '.ppt-left{width:312px;flex:none;background:#14161e;border-right:1px solid #262a36;overflow-y:auto;padding:12px 12px 24px;scrollbar-width:thin;display:flex;flex-direction:column}',
        '.ppt-left-mask{display:none;position:absolute;inset:0;z-index:15;background:rgba(0,0,0,.45)}',
        '.ppt-left::-webkit-scrollbar{width:6px}.ppt-left::-webkit-scrollbar-thumb{background:#333947;border-radius:3px}',
        '.ppt-card{background:#181b24;border:1px solid #282d3a;border-radius:12px;padding:12px;margin-bottom:11px}',
        '.ppt-card h4{font-size:13px;font-weight:700;color:#e8e9ef;display:flex;align-items:center;gap:7px;margin:0 0 9px;line-height:1.3}',
        '.ppt-step{width:20px;height:20px;flex:none;border-radius:50%;background:#e6c78a;color:#16181f;font-size:11px;display:inline-flex;align-items:center;justify-content:center;font-weight:800}',
        '.ppt-badge{margin-left:auto;font-size:11px;color:#9aa0b0;font-weight:500;background:#20242f;padding:2px 7px;border-radius:999px}',
        '.ppt-card label{display:block;font-size:11.5px;color:#9aa0b0;margin:8px 0 4px}',
        '.ppt-input,.ppt-textarea{width:100%;background:#0f1219;border:1px solid #333949;border-radius:8px;color:#e8e9ef;font-size:13px;padding:8px 9px;outline:none;transition:border-color .15s,box-shadow .15s}',
        '.ppt-input:focus,.ppt-textarea:focus{border-color:#e6c78a;box-shadow:0 0 0 3px rgba(230,199,138,.12)}',
        '.ppt-textarea{resize:vertical;min-height:74px;line-height:1.55}',
        '.ppt-grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
        '.ppt-more{margin:9px 0 2px;border-top:1px dashed #2b3040;padding-top:8px}',
        '.ppt-more summary{font-size:11.5px;color:#8f95a6;cursor:pointer;list-style:none;user-select:none;padding:2px 0}',
        '.ppt-more summary::-webkit-details-marker{display:none}',
        '.ppt-more summary::before{content:"▸";display:inline-block;margin-right:5px;transition:.15s}',
        '.ppt-more[open] summary::before{transform:rotate(90deg)}',
        '.ppt-status{font-size:11.5px;line-height:1.55;margin:8px 0 0;color:#8f95a6;min-height:17px;white-space:pre-wrap}',
        '.ppt-status.ok{color:#8fd6a8}.ppt-status.err{color:#ff9b9b}.ppt-status.warn{color:#e6c78a}.ppt-status.loading{color:#e6c78a}',
        '.ppt-themes{display:grid;grid-template-columns:1fr 1fr;gap:6px}',
        '.ppt-theme{display:flex;align-items:center;gap:6px;padding:7px 6px;border:1px solid #2b3040;background:#141720;border-radius:8px;cursor:pointer;color:#c8ccd6;font-size:11.5px;text-align:left}',
        '.ppt-theme:hover{border-color:#3e4558}',
        '.ppt-theme.active{border-color:#e6c78a;background:#221f18;color:#f2e6c9}',
        '.ppt-theme-dots{display:flex;gap:2px;flex:none}',
        '.ppt-theme-dots i{width:8px;height:8px;border-radius:50%;display:block}',
        /* 配色方式切换（我来选 / AI 决定）与自定义色板 */
        '.ppt-seg{display:flex;gap:3px;padding:3px;margin-bottom:8px;background:#141720;border:1px solid #2b3040;border-radius:9px}',
        '.ppt-seg button{flex:1;padding:6px 8px;border:none;border-radius:7px;background:transparent;color:#a9aebc;font-size:11.5px;font-family:inherit;cursor:pointer;transition:background .15s,color .15s}',
        '.ppt-seg button:hover{color:#e9e4d6}',
        '.ppt-seg button.active{background:#2a2519;color:#f2e6c9;box-shadow:inset 0 0 0 1px #6b5a2e}',
        '.ppt-hint{font-size:11.5px;line-height:1.6;color:#8f95a6;margin:0 0 8px}',
        '.ppt-colors{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin:8px 0 10px}',
        '.ppt-colors label{display:flex;flex-direction:column;gap:4px;font-size:11px;color:#8f95a6}',
        '.ppt-colors input[type=color]{width:100%;height:28px;padding:0;border:1px solid #2b3040;border-radius:6px;background:#141720;cursor:pointer}',
        '.ppt-slide-list{display:flex;flex-direction:column;gap:6px;max-height:330px;overflow-y:auto;padding-right:2px;scrollbar-width:thin}',
        '#ppt-page-card{display:flex;flex-direction:column;flex:1;min-height:200px}',
        '#ppt-page-card .ppt-slide-list{flex:1;max-height:none;min-height:84px}',
        '.ppt-slide-list::-webkit-scrollbar{width:5px}.ppt-slide-list::-webkit-scrollbar-thumb{background:#333947;border-radius:3px}',
        '.ppt-thumb{display:flex;gap:8px;align-items:center;background:transparent;border:1px solid transparent;border-radius:8px;padding:4px;cursor:pointer;text-align:left;width:100%;color:inherit}',
        '.ppt-thumb:hover{background:#1d212c}',
        '.ppt-thumb.active{border-color:#e6c78a;background:#23201a}',
        '.ppt-thumb-frame{width:92px;flex:none;aspect-ratio:16/9;border-radius:4px;overflow:hidden;position:relative;background:#000;pointer-events:none}',
        '.ppt-thumb-scale{position:absolute;left:0;top:0;width:1280px;height:720px;transform-origin:top left;transform:scale(.071875);pointer-events:none}',
        '.ppt-thumb-meta{min-width:0;flex:1;pointer-events:none}',
        '.ppt-thumb-meta b{display:block;font-size:10.5px;color:#e6c78a;font-weight:700}',
        '.ppt-thumb-meta em{display:block;font-style:normal;font-size:11.5px;color:#c6cad4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}',
        '.ppt-left-note{font-size:10.5px;line-height:1.6;color:#666c7c;padding:2px 4px 0;margin:0}',
        /* 中间画布 */
        '.ppt-main{flex:1;min-width:0;display:flex;flex-direction:column;background:radial-gradient(circle at 50% 0%,#1a1d27 0,#0b0d12 55%)}',
        '.ppt-canvas-wrap{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:22px;overflow:auto;transition:padding .18s ease}',
        '.ppt-main.has-inspector .ppt-canvas-wrap{padding-right:294px}',
        '.ppt-canvas{position:relative;flex:none;background:#000;border-radius:10px;box-shadow:0 18px 60px rgba(0,0,0,.55)}',
        '.ppt-canvas>.ppt-slide{position:absolute;left:0;top:0;transform-origin:top left;border-radius:10px}',
        '.ppt-toolbar{flex:none;min-height:52px;display:flex;align-items:center;gap:10px;padding:6px 14px;background:#12141b;border-top:1px solid #242835;flex-wrap:wrap}',
        '.ppt-nav{display:flex;align-items:center;gap:4px}',
        '.ppt-pos{font-size:12px;color:#9aa0b0;min-width:56px;text-align:center;font-variant-numeric:tabular-nums}',
        '.ppt-tools{display:flex;align-items:center;gap:4px}',
        '.ppt-select{width:auto;min-width:96px;height:32px;padding:0 8px;font-size:12px}',
        '.ppt-notes-bar{flex:none;border-top:1px solid #242835;background:#12141b;padding:9px 14px 11px;max-height:160px;overflow:auto}',
        '.ppt-notes-bar label{display:block;font-size:11px;color:#8f95a6;margin-bottom:5px}',
        '.ppt-notes-bar textarea{width:100%;height:64px;min-height:50px}',
        /* 弹层 */
        '.ppt-mask{position:absolute;inset:0;background:rgba(5,6,9,.72);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;z-index:30;padding:18px}',
        '.ppt-modal{width:min(680px,100%);max-height:82%;background:#171a23;border:1px solid #303544;border-radius:14px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 30px 90px rgba(0,0,0,.6)}',
        '.ppt-modal header{display:flex;align-items:center;gap:10px;padding:13px 16px;border-bottom:1px solid #282d3a;font-weight:700;font-size:14px}',
        '.ppt-modal header .ppt-icon{margin-left:auto}',
        '.ppt-modal .body{padding:12px 16px;overflow:auto;flex:1;min-height:80px}',
        '.ppt-modal footer{display:flex;gap:8px;flex-wrap:wrap;padding:11px 16px;border-top:1px solid #282d3a;background:#141720}',
        '.ppt-lib-item{display:flex;align-items:center;gap:10px;padding:9px 10px;border:1px solid #2a2f3d;border-radius:9px;margin-bottom:7px;background:#141720}',
        '.ppt-lib-item:hover{border-color:#3d4457}',
        '.ppt-lib-item .info{flex:1;min-width:0;cursor:pointer}',
        '.ppt-lib-item b{display:block;font-size:13px;color:#e8e9ef;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
        '.ppt-lib-item span{display:block;font-size:11px;color:#848a9b;margin-top:2px}',
        '.ppt-empty{text-align:center;color:#7d8393;font-size:12.5px;padding:28px 10px;line-height:1.8}',
        /* 放映 */
        '.ppt-present{position:fixed;inset:0;z-index:9500;background:#000;overflow:hidden}',
        '.ppt-present-stage{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}',
        '.ppt-present-holder{position:relative;background:#000}',
        '.ppt-present-holder .ppt-slide{position:absolute;left:0;top:0;transform-origin:top left}',
        '.ppt-present-bar{position:absolute;top:12px;right:14px;z-index:3;display:flex;align-items:center;gap:9px;color:#8b8f9a;font-size:12px;opacity:.5;transition:opacity .2s}',
        '.ppt-present-bar:hover{opacity:1}',
        '.ppt-present-zone{position:absolute;top:0;bottom:0;width:24%;border:0;background:transparent;cursor:pointer;z-index:2;padding:0}',
        '.ppt-present-zone.left{left:0}.ppt-present-zone.right{right:0}',
        '.ppt-present-hint{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);z-index:3;color:#666c7c;font-size:11px;opacity:.55;white-space:nowrap}',
        /* 移动端 */
        '.ppt-only-mobile{display:none}',
        '@media(max-width:900px){',
        '.ppt-only-mobile{display:inline-flex}',
        '.ppt-left{position:absolute;left:0;top:0;bottom:0;z-index:20;transform:translateX(-103%);transition:transform .24s ease;box-shadow:18px 0 50px rgba(0,0,0,.5);width:min(330px,88vw)}',
        '.ppt-left.open{transform:none}',
        '.ppt-left-mask.show{display:block}',
        '.ppt-brand span{display:none}',
        '.ppt-save-state{display:none}',
        '.ppt-title-input{max-width:none}',
        '.ppt-top{gap:6px;padding:0 8px}',
        '.ppt-toolbar{min-height:48px;padding:6px 8px;gap:6px}',
        '.ppt-select{min-width:82px}',
        '.ppt-canvas-wrap{padding:10px}',
        '.ppt-present-hint{display:none}',
        '.ppt-main.has-inspector .ppt-canvas-wrap{padding-right:10px}',
        '.ppt-inspector{right:8px;top:52px;bottom:60px;width:min(260px,72vw)}',
        '}',
        /* 浅色主题 */
        'body.light-theme .ppt-stage{background:#f2f0ea;color:#24262d}',
        'body.light-theme .ppt-top,body.light-theme .ppt-left,body.light-theme .ppt-toolbar,body.light-theme .ppt-notes-bar,body.light-theme .ppt-modal footer{background:#fbfaf7;border-color:#ddd8cb}',
        'body.light-theme .ppt-card{background:#fff;border-color:#e2ddd1}',
        'body.light-theme .ppt-card h4,body.light-theme .ppt-title-input,body.light-theme .ppt-lib-item b{color:#24262d}',
        'body.light-theme .ppt-title-input:focus{background:#fff}',
        'body.light-theme .ppt-input,body.light-theme .ppt-textarea{background:#fff;border-color:#d8d2c5;color:#24262d}',
        'body.light-theme .ppt-btn{background:#fff;border-color:#d5cfc2;color:#3a3d46}',
        'body.light-theme .ppt-btn.primary{background:linear-gradient(135deg,#efd49a,#d9b46a);border-color:#c9a45c;color:#1a1c22}',
        'body.light-theme .ppt-btn.ghost{background:transparent}',
        'body.light-theme .ppt-icon:hover{background:#eee9de;color:#111}',
        'body.light-theme .ppt-main{background:radial-gradient(circle at 50% 0%,#faf8f3 0,#e9e5dc 60%)}',
        'body.light-theme .ppt-thumb:hover{background:#f1ede4}',
        'body.light-theme .ppt-thumb.active{background:#f7efdd;border-color:#c9a45c}',
        'body.light-theme .ppt-thumb-meta em{color:#3a3d46}',
        'body.light-theme .ppt-theme{background:#fff;border-color:#e2ddd1;color:#3a3d46}',
        'body.light-theme .ppt-theme.active{border-color:#c9a45c;background:#fbf3e2;color:#6b5220}',
        'body.light-theme .ppt-seg{background:#fff;border-color:#e2ddd1}',
        'body.light-theme .ppt-seg button{color:#6f7464}',
        'body.light-theme .ppt-seg button.active{background:#fbf3e2;color:#6b5220;box-shadow:inset 0 0 0 1px #d9b46a}',
        'body.light-theme .ppt-hint{color:#6f7464}',
        'body.light-theme .ppt-colors label{color:#6f7464}',
        'body.light-theme .ppt-colors input[type=color]{background:#fff;border-color:#d8d2c5}',
        'body.light-theme .ppt-modal{background:#fff;border-color:#ded8ca}',
        'body.light-theme .ppt-modal header{border-color:#eee8dc}',
        'body.light-theme .ppt-lib-item{background:#fbfaf7;border-color:#e6e0d4}',
        'body.light-theme .ppt-status{color:#6f7464}',
        'body.light-theme .ppt-left{box-shadow:none}',
        /* 选择样式弹窗 / 自定义排版编辑器 */
        '.ppt-style-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:9px}',
        '.ppt-style-opt{position:relative;display:flex;flex-direction:column;gap:3px;align-items:flex-start;text-align:left;padding:10px 11px;border:1px solid #2d3342;border-radius:10px;background:#141720;color:#d9dce6;cursor:pointer;font-family:inherit}',
        '.ppt-style-opt:hover{border-color:#4a5163;background:#1c202b}',
        '.ppt-style-opt.active{border-color:#e6c78a;background:#221f18;color:#f2e6c9}',
        '.ppt-style-opt>i{font-size:18px;color:#e6c78a}',
        '.ppt-style-opt b{font-size:12.5px;font-weight:700}',
        '.ppt-style-opt small{font-size:10.5px;color:#8f95a6;line-height:1.45}',
        '.ppt-style-opt em{position:absolute;right:8px;top:8px;font-style:normal;font-size:10px;color:#e6c78a;background:rgba(230,199,138,.12);padding:1px 6px;border-radius:999px}',
        '.ppt-style-sec{font-size:11px;color:#8f95a6;margin:12px 0 7px;font-weight:600;letter-spacing:.3px}',
        '.ppt-style-sec:first-child{margin-top:0}',
        '.ppt-lm-modal .ppt-modal{width:min(1120px,100%);height:88%;max-height:88%}',
        '.ppt-lm-body{display:flex;gap:0;min-height:0;flex:1;padding:0!important;overflow:hidden!important}',
        '.ppt-lm-side{width:196px;flex:none;border-right:1px solid #282d3a;padding:12px;display:flex;flex-direction:column;gap:6px;overflow:auto}',
        '.ppt-lm-item{display:flex;align-items:center;gap:6px;width:100%;padding:8px 9px;border:1px solid #2b3040;border-radius:8px;background:#141720;color:#d9dce6;font-size:12px;text-align:left;cursor:pointer;font-family:inherit;line-height:1.35}',
        '.ppt-lm-item:hover{border-color:#4a5163}',
        '.ppt-lm-item.active{border-color:#e6c78a;background:#221f18;color:#f2e6c9}',
        '.ppt-lm-item span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.ppt-lm-item i{font-size:14px;color:#e6c78a}',
        '.ppt-lm-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:10px;padding:12px 14px;overflow:auto}',
        '.ppt-lm-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
        '.ppt-lm-top input.ppt-input{flex:1;min-width:120px}',
        '.ppt-lm-top select.ppt-input{width:auto;flex:none}',
        '.ppt-lm-stage{position:relative;width:100%;flex:none;background:#000;border-radius:8px;overflow:hidden;border:1px solid #2b3040}',
        '.ppt-lm-stage-inner{position:absolute;left:0;top:0;width:1280px;height:720px;transform-origin:top left}',
        '.ppt-lm-stage-inner>.ppt-slide{position:absolute;left:0;top:0}',
        '.ppt-lm-hot{position:absolute;border:1px dashed rgba(230,199,138,.75);border-radius:3px;cursor:move;background:rgba(230,199,138,.035);touch-action:none}',
        '.ppt-lm-hot:hover{background:rgba(230,199,138,.09)}',
        '.ppt-lm-hot.active{border:2px solid #e6c78a;background:rgba(230,199,138,.14);z-index:3}',
        '.ppt-lm-hot b{position:absolute;left:0;top:-19px;font-size:10px;line-height:16px;padding:0 5px;border-radius:3px;background:#e6c78a;color:#16181f;font-weight:700;white-space:nowrap;font-family:system-ui,sans-serif;display:none}',
        '.ppt-lm-hot.active b{display:block}',
        '.ppt-lm-handle{position:absolute;right:-6px;bottom:-6px;width:12px;height:12px;border-radius:3px;background:#e6c78a;border:2px solid #14161e;cursor:nwse-resize;display:none}',
        '.ppt-lm-hot.active .ppt-lm-handle{display:block}',
        '.ppt-lm-rot{position:absolute;left:50%;top:-22px;margin-left:-6px;width:12px;height:12px;border-radius:50%;background:#e6c78a;border:2px solid #14161e;cursor:grab;display:none}',
        '.ppt-lm-hot.active .ppt-lm-rot{display:block}',
        '.ppt-lm-props{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end}',
        '.ppt-lm-props label{display:flex;flex-direction:column;gap:3px;font-size:10.5px;color:#8f95a6}',
        '.ppt-lm-props input,.ppt-lm-props select{width:78px;height:30px;padding:4px 6px;border:1px solid #333949;border-radius:7px;background:#0f1219;color:#e8e9ef;font-size:12px;outline:none;font-family:inherit}',
        '.ppt-lm-props label.chk{flex-direction:row;align-items:center;gap:5px;color:#d9dce6;font-size:12px;height:30px}',
        '.ppt-lm-props input[type=checkbox]{width:16px;height:16px;padding:0}',
        '.ppt-lm-comp{display:flex;flex-wrap:wrap;gap:6px;align-items:center}',
        '.ppt-lm-comp button{padding:4px 9px;border:1px solid #2d3342;border-radius:999px;background:#141720;color:#a9aebc;font-size:11px;cursor:pointer;font-family:inherit}',
        '.ppt-lm-comp button.on{border-color:#e6c78a;background:#221f18;color:#f2e6c9}',
        '.ppt-lm-comp button:hover{border-color:#4a5163}',
        '.ppt-lm-actions{display:flex;gap:8px;flex-wrap:wrap;padding-top:2px}',
        '.ppt-lm-empty{font-size:11.5px;color:#8f95a6;line-height:1.7}',
        'body.light-theme .ppt-style-opt,body.light-theme .ppt-lm-item{background:#fff;border-color:#e2ddd1;color:#3a3d46}',
        'body.light-theme .ppt-style-opt.active,body.light-theme .ppt-lm-item.active{border-color:#c9a45c;background:#fbf3e2;color:#6b5220}',
        'body.light-theme .ppt-lm-side{border-color:#e2ddd1}',
        'body.light-theme .ppt-lm-props input,body.light-theme .ppt-lm-props select{background:#fff;border-color:#d8d2c5;color:#24262d}',
        'body.light-theme .ppt-lm-comp button{background:#fff;border-color:#e2ddd1;color:#6f7464}',
        'body.light-theme .ppt-lm-comp button.on{border-color:#d9b46a;background:#fbf3e2;color:#6b5220}',
        /* 自由元素工具条 / 检查器 / 对话框 */
        '.ppt-insertbar{flex:none;display:flex;align-items:center;gap:6px;padding:7px 14px;background:#12141b;border-bottom:1px solid #242835;flex-wrap:wrap;z-index:4}',
        '.ppt-ins-btn{height:30px;padding:0 10px;border-radius:7px;border:1px solid #363c4c;background:#1d212c;color:#d9dce6;font-size:12px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;font-family:inherit;white-space:nowrap;transition:.15s}',
        '.ppt-ins-btn:hover{border-color:#e6c78a;color:#fff}',
        '.ppt-ins-btn i{font-size:14px;color:#e6c78a}',
        '.ppt-ins-btn.ai{background:linear-gradient(135deg,#2a2519,#1d212c);border-color:#6b5a2e;color:#f2e6c9}',
        '.ppt-ins-hint{font-size:11px;color:#7f8494;margin-left:4px}',
        '.ppt-main{position:relative}',
        '.ppt-canvas .ppt-el.is-sel{outline:calc(2px * var(--ppt-inv,1)) solid #e6c78a;outline-offset:0;z-index:4}',
        '.ppt-el-handle{position:absolute;width:calc(10px * var(--ppt-inv,1));height:calc(10px * var(--ppt-inv,1));background:#e6c78a;border:1px solid #14161e;border-radius:2px;z-index:6;display:block}',
        '.ppt-el-handle[data-handle="nw"]{left:calc(-5px * var(--ppt-inv,1));top:calc(-5px * var(--ppt-inv,1));cursor:nwse-resize}',
        '.ppt-el-handle[data-handle="ne"]{right:calc(-5px * var(--ppt-inv,1));top:calc(-5px * var(--ppt-inv,1));cursor:nesw-resize}',
        '.ppt-el-handle[data-handle="sw"]{left:calc(-5px * var(--ppt-inv,1));bottom:calc(-5px * var(--ppt-inv,1));cursor:nesw-resize}',
        '.ppt-el-handle[data-handle="se"]{right:calc(-5px * var(--ppt-inv,1));bottom:calc(-5px * var(--ppt-inv,1));cursor:nwse-resize}',
        '.ppt-el-handle[data-handle="rot"]{left:50%;top:calc(-26px * var(--ppt-inv,1));margin-left:calc(-5px * var(--ppt-inv,1));border-radius:50%;cursor:grab}',
        '.ppt-lm-stage .ppt-el{pointer-events:none}',
        '.ppt-inspector{position:absolute;right:12px;top:56px;bottom:66px;width:274px;z-index:7;background:rgba(23,26,35,.97);border:1px solid #303544;border-radius:12px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.55)}',
        '.ppt-inspector[hidden]{display:none}',
        '.ppt-insp-head{display:flex;align-items:center;gap:6px;padding:9px 11px;border-bottom:1px solid #282d3a;font-size:12.5px;font-weight:700;color:#e8e9ef}',
        '.ppt-insp-head i{color:#e6c78a}',
        '.ppt-insp-head button{margin-left:auto;width:24px;height:24px;border:0;border-radius:6px;background:transparent;color:#9aa0b0;cursor:pointer;font-size:16px;line-height:1}',
        '.ppt-insp-head button:hover{background:#232735;color:#fff}',
        '.ppt-insp-body{padding:10px 11px 14px;overflow:auto;display:flex;flex-direction:column;gap:8px}',
        '.ppt-insp-sec{font-size:10.5px;color:#7f8494;font-weight:600;letter-spacing:.3px;margin-top:4px}',
        '.ppt-insp-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}',
        '.ppt-insp-grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}',
        '.ppt-insp-field{display:flex;flex-direction:column;gap:3px;font-size:10.5px;color:#8f95a6;min-width:0}',
        '.ppt-insp-field input[type=number],.ppt-insp-field input[type=text],.ppt-insp-field select,.ppt-insp-field textarea{width:100%;height:29px;padding:4px 6px;border:1px solid #333949;border-radius:7px;background:#0f1219;color:#e8e9ef;font-size:12px;outline:none;font-family:inherit}',
        '.ppt-insp-field textarea{height:64px;resize:vertical;line-height:1.45}',
        '.ppt-insp-field input[type=color]{width:100%;height:29px;padding:0;border:1px solid #333949;border-radius:7px;background:#0f1219;cursor:pointer}',
        '.ppt-insp-color{display:flex;gap:4px;align-items:center}',
        '.ppt-insp-color select{flex:1;min-width:0}',
        '.ppt-insp-color input[type=color]{width:34px;flex:none}',
        '.ppt-insp-checks{display:flex;flex-wrap:wrap;gap:8px;align-items:center}',
        '.ppt-insp-checks label{display:flex;align-items:center;gap:4px;font-size:11.5px;color:#c8ccd6}',
        '.ppt-insp-acts{display:flex;flex-wrap:wrap;gap:5px}',
        '.ppt-insp-acts button{height:27px;padding:0 8px;border:1px solid #363c4c;border-radius:7px;background:#1d212c;color:#cfd3dd;font-size:11px;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:4px}',
        '.ppt-insp-acts button:hover{border-color:#e6c78a;color:#fff}',
        '.ppt-insp-acts button.danger{color:#ff9b9b}',
        '.ppt-insp-empty{font-size:11.5px;line-height:1.7;color:#8f95a6}',
        '.ppt-lm-addrow{display:flex;flex-wrap:wrap;gap:5px;align-items:center}',
        '.ppt-lm-addrow span{font-size:10.5px;color:#8f95a6;margin-right:2px}',
        '.ppt-lm-addrow button{height:26px;padding:0 8px;border:1px dashed #4a5163;border-radius:7px;background:transparent;color:#cfd3dd;font-size:11px;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:4px}',
        '.ppt-lm-addrow button:hover{border-color:#e6c78a;color:#fff}',
        '.ppt-lm-extra{display:inline-flex;align-items:center;gap:4px}',
        '.ppt-dialog-row{display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:#9aa0b0;margin-bottom:9px}',
        '.ppt-dialog-row input[type=text],.ppt-dialog-row input[type=password],.ppt-dialog-row input[type=url],.ppt-dialog-row select,.ppt-dialog-row textarea{width:100%;background:#0f1219;border:1px solid #333949;border-radius:8px;color:#e8e9ef;font-size:13px;padding:8px 9px;outline:none;font-family:inherit}',
        '.ppt-dialog-row textarea{min-height:70px;resize:vertical;line-height:1.5}',
        '.ppt-dialog-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}',
        '.ppt-dialog-note{font-size:11.5px;line-height:1.65;color:#8f95a6;margin:4px 0 0}',
        '.ppt-dialog-note a{color:#e6c78a}',
        '.ppt-file-drop{border:1px dashed #4a5163;border-radius:9px;padding:14px;text-align:center;color:#9aa0b0;font-size:12px;cursor:pointer;background:#12141b}',
        '.ppt-file-drop:hover{border-color:#e6c78a;color:#e8e9ef}',
        'body.light-theme .ppt-insertbar{background:#fbfaf7;border-color:#ddd8cb}',
        'body.light-theme .ppt-ins-btn,body.light-theme .ppt-insp-acts button{background:#fff;border-color:#d5cfc2;color:#3a3d46}',
        'body.light-theme .ppt-ins-hint{color:#7a7f6f}',
        'body.light-theme .ppt-inspector{background:#fff;border-color:#ded8ca}',
        'body.light-theme .ppt-insp-head{color:#24262d;border-color:#eee8dc}',
        'body.light-theme .ppt-insp-field input,body.light-theme .ppt-insp-field select,body.light-theme .ppt-insp-field textarea,body.light-theme .ppt-dialog-row input,body.light-theme .ppt-dialog-row select,body.light-theme .ppt-dialog-row textarea{background:#fff;border-color:#d8d2c5;color:#24262d}',
        'body.light-theme .ppt-insp-field,body.light-theme .ppt-insp-sec,body.light-theme .ppt-dialog-row{color:#6f7464}'
    ].join('');

    /* ================= 实验室入口 ================= */

    function panelInner() {
        return '<h3><i class="ri-slideshow-2-line" style="color:#e6c78a;margin-right:6px"></i>' + t('PPT 工坊', 'PPT Studio') + '</h3>' +
            '<p class="ppt-panel-lead">' + t(
                '把一句主题变成整套幻灯片：AI 先搭结构，再逐页写要点；还能在任意一页自由加文本、图片、视频、形状，自己拖位置、调样式，最后一键导出真正的 .pptx。',
                'Turn one topic into a full deck: AI drafts the structure and fills each slide; add text, images, videos and shapes anywhere, style them freely, then export a real .pptx.'
            ) + '</p>' +
            '<ul class="ppt-panel-points">' +
            '<li><i class="ri-checkbox-circle-line"></i>' + t('导出真正的 PPTX：PowerPoint / WPS / 金山文档都能打开，图片与上传的视频一起打包，演讲备注也带走', 'Real PPTX that opens in PowerPoint, WPS and Kingsoft Docs, with images and uploaded videos embedded and speaker notes included') + '</li>' +
            '<li><i class="ri-checkbox-circle-line"></i>' + t('自由画布：文本、标题、图片、视频、形状、线条随便加，拖动、缩放、旋转、改层级，双击就能改字', 'Free canvas: add text, headings, images, videos, shapes and lines; drag, resize, rotate, reorder, and double-click to edit') + '</li>' +
            '<li><i class="ri-checkbox-circle-line"></i>' + t('封面、章节、要点、双栏、引言、结尾六种版式，改字像改文档一样直接', 'Six layouts: cover, section, bullets, two columns, quote and end; click any text to edit') + '</li>' +
            '<li><i class="ri-checkbox-circle-line"></i>' + t('不调用 AI 也能排：把笔记、提纲或 Markdown 粘进来，直接分页', 'No AI needed: paste notes, an outline or Markdown and typeset it instantly') + '</li>' +
            '<li><i class="ri-checkbox-circle-line"></i>' + t('自定义排版样式：除了标题要点，还能往样式里加自由文本、图片、视频、形状和背景图，还能导出 JSON 分享', 'Custom layouts: beyond title and bullets, add free text, images, videos, shapes and a background image, and share it as JSON') + '</li>' +
            '<li><i class="ri-checkbox-circle-line"></i>' + t('AI 配图：填自己的 API Key，在页面里直接生成并插入插图', 'AI images: use your own API key to generate and insert illustrations right on the slide') + '</li>' +
            '<li><i class="ri-checkbox-circle-line"></i>' + t('纯本机：草稿、文稿库和导出都在浏览器里完成，不上传文件', 'All local: drafts, library and export stay in your browser') + '</li>' +
            '</ul>' +
            '<div class="ppt-panel-actions">' +
            '<button type="button" id="ppt-open-btn" class="btn btn-primary"><i class="ri-sparkling-line"></i> ' + t('打开 PPT 工坊', 'Open PPT Studio') + '</button>' +
            '<button type="button" id="ppt-demo-btn" class="btn btn-ghost"><i class="ri-play-circle-line"></i> ' + t('看一个示例', 'See a demo') + '</button>' +
            '</div>' +
            '<p class="ppt-panel-note">' + t(
                'AI 只会收到你写的主题、受众与素材；导出的文件完全在本机生成，断网也能用。',
                'AI only receives the topic, audience and material you type. Export happens entirely on your device, even offline.'
            ) + '</p>';
    }

    function mountPanel() {
        var tab = document.getElementById('tab-laboratory');
        if (!tab) return false;
        var panel = document.getElementById('ppt-lab-panel');
        if (!panel) {
            panel = document.createElement('div');
            panel.className = 'form-group laboratory-panel';
            panel.id = 'ppt-lab-panel';
            tab.appendChild(panel);
            panel.addEventListener('click', function (e) {
                if (e.target.closest('#ppt-open-btn')) { e.preventDefault(); open(); }
                else if (e.target.closest('#ppt-demo-btn')) { e.preventDefault(); openDemo(); }
            });
        }
        if (panel.dataset.lang !== lang()) {
            panel.innerHTML = panelInner();
            panel.dataset.lang = lang();
        }
        return true;
    }

    var panelTries = 0;
    function tryMountPanel() {
        if (mountPanel()) return;
        if (++panelTries < 60) setTimeout(tryMountPanel, 350);
    }
    tryMountPanel();

    if (window.SiteI18n && typeof window.addEventListener === 'function') {
        window.addEventListener('sitelangchange', function () {
            var p = document.getElementById('ppt-lab-panel');
            if (p) p.dataset.lang = '';
            mountPanel();
        });
    }

    /* ================= 工作台 ================= */

    var stage = null;
    var state = { deck: null, index: 0, busy: false, notesOpen: false, libOpen: false, paletteMode: 'manual', paletteBusy: false, selectedEl: null, editingEl: null, editingCustom: null, canvasScale: 1 };
    var listTimer = null;
    var resizeTimer = null;

    function ensureStyle() {
        if (document.getElementById('ppt-lab-style')) return;
        var st = document.createElement('style');
        st.id = 'ppt-lab-style';
        st.textContent = SLIDE_CSS + CHROME_CSS;
        document.head.appendChild(st);
    }

    function studioHtml() {
        var themeButtons = THEMES.map(function (th) {
            return '<button type="button" class="ppt-theme" data-theme="' + th.id + '">' +
                '<span class="ppt-theme-dots"><i style="background:' + th.accent + '"></i><i style="background:' + th.accent2 + '"></i><i style="background:' + th.text + '"></i></span>' +
                '<span>' + (lang() === 'en' ? th.en : th.name) + '</span></button>';
        }).join('');
        var layoutOptions = LAYOUTS.map(function (l) {
            return '<option value="' + l.id + '">' + (lang() === 'en' ? l.en : l.name) + '</option>';
        }).join('');
        return '' +
            '<header class="ppt-top">' +
            '<button type="button" class="ppt-icon" id="ppt-close" title="' + t('返回实验室', 'Back to lab') + '"><i class="ri-arrow-left-line"></i></button>' +
            '<div class="ppt-brand"><i class="ri-slideshow-2-line"></i><span>PPT ' + t('工坊', 'Studio') + '</span></div>' +
            '<input id="ppt-title-input" class="ppt-title-input" maxlength="90" aria-label="' + t('演示文稿标题', 'Deck title') + '">' +
            '<span class="ppt-save-state" id="ppt-save-state"></span>' +
            '<button type="button" class="ppt-btn ghost" id="ppt-file-btn"><i class="ri-folder-3-line"></i><span class="ppt-hide-sm">' + t('文件', 'File') + '</span></button>' +
            '<button type="button" class="ppt-btn primary" id="ppt-export-btn"><i class="ri-download-2-line"></i><span>' + t('导出 PPTX', 'Export PPTX') + '</span></button>' +
            '<button type="button" class="ppt-icon ppt-only-mobile" id="ppt-menu" title="' + t('展开设置', 'Show settings') + '"><i class="ri-menu-2-line"></i></button>' +
            '</header>' +
            '<div class="ppt-body">' +
            '<div class="ppt-left-mask" id="ppt-left-mask"></div>' +
            '<aside class="ppt-left" id="ppt-left">' +
            '<section class="ppt-card">' +
            '<h4><span class="ppt-step">1</span>' + t('说一个主题', 'Describe a topic') + '</h4>' +
            '<textarea id="ppt-topic" class="ppt-textarea" rows="3" placeholder="' + t('例如：给初一同学讲清楚「光合作用」，10 页左右', 'e.g. Explain photosynthesis to Year 7 students, about 10 slides') + '"></textarea>' +
            '<div class="ppt-grid2">' +
            '<label>' + t('页数', 'Slides') + '<input id="ppt-count" class="ppt-input" type="number" min="4" max="30" step="1" value="10"></label>' +
            '<label>' + t('风格', 'Style') + '<select id="ppt-style" class="ppt-input">' +
            '<option value="clean">' + t('清爽简洁', 'Clean') + '</option>' +
            '<option value="business">' + t('商务汇报', 'Business') + '</option>' +
            '<option value="academic">' + t('课堂 / 学术', 'Academic') + '</option>' +
            '<option value="story">' + t('故事感', 'Storytelling') + '</option>' +
            '<option value="lively">' + t('轻松活泼', 'Lively') + '</option>' +
            '</select></label>' +
            '</div>' +
            '<label>' + t('排版方式', 'Layout') + '<select id="ppt-layout-mode" class="ppt-input">' +
            '<option value="fixed">' + t('固定节奏（AI 只写内容）', 'Fixed rhythm (AI writes copy only)') + '</option>' +
            '<option value="auto">' + t('AI 自排（可加卡片 / 数据 / 流程页）', 'AI decides (cards / stats / timeline)') + '</option>' +
            '</select></label>' +
            '<label>' + t('给谁看', 'Audience') + '<input id="ppt-audience" class="ppt-input" maxlength="60" placeholder="' + t('例如：同班同学、老师、客户', 'e.g. classmates, teacher, client') + '"></label>' +
            '<details class="ppt-more"><summary>' + t('更多设置与素材', 'More settings & material') + '</summary>' +
            '<label>' + t('输出语言', 'Output language') + '<select id="ppt-lang" class="ppt-input">' +
            '<option value="auto">' + t('跟随站点', 'Follow site') + '</option>' +
            '<option value="zh">' + t('中文', 'Chinese') + '</option>' +
            '<option value="en">English</option>' +
            '</select></label>' +
            '<label>' + t('素材 / 大纲（可选）', 'Material / outline (optional)') + '<textarea id="ppt-material" class="ppt-textarea" rows="4" placeholder="' + t('支持 Markdown：# 总标题、## 每页标题、- 要点；也可以直接粘笔记。', 'Markdown works: # deck title, ## slide title, - bullet; notes are fine too.') + '"></textarea></label>' +
            '</details>' +
            '<button type="button" class="ppt-btn primary block" id="ppt-generate"><i class="ri-sparkling-line"></i>' + t('AI 生成整套', 'Generate with AI') + '</button>' +
            '<button type="button" class="ppt-btn ghost block" id="ppt-typeset"><i class="ri-layout-masonry-line"></i>' + t('只排版（不调用 AI）', 'Typeset only (no AI)') + '</button>' +
            '<p class="ppt-status" id="ppt-gen-status"></p>' +
            '</section>' +
            '<section class="ppt-card"><h4><span class="ppt-step">2</span>' + t('配色', 'Colours') + '</h4>' +
            '<div class="ppt-seg" id="ppt-palette-mode" role="group" aria-label="' + t('配色方式', 'Palette mode') + '">' +
            '<button type="button" data-pmode="manual">' + t('我来选', 'I pick') + '</button>' +
            '<button type="button" data-pmode="ai">' + t('AI 决定', 'Let AI pick') + '</button>' +
            '</div>' +
            '<div id="ppt-palette-manual">' +
            '<p class="ppt-hint" id="ppt-palette-note-manual"></p>' +
            '<div class="ppt-themes" id="ppt-themes">' + themeButtons + '</div>' +
            '<details class="ppt-more"><summary>' + t('自定义颜色', 'Custom colours') + '</summary>' +
            '<div class="ppt-colors">' +
            '<label>' + t('背景', 'Background') + '<input type="color" id="ppt-c-bg" value="#14161D"></label>' +
            '<label>' + t('主色', 'Accent') + '<input type="color" id="ppt-c-accent" value="#E6C78A"></label>' +
            '<label>' + t('文字', 'Text') + '<input type="color" id="ppt-c-text" value="#F4F1E8"></label>' +
            '</div>' +
            '<button type="button" class="ppt-btn ghost block" id="ppt-c-apply"><i class="ri-palette-line"></i>' + t('套用这套颜色', 'Apply these colours') + '</button>' +
            '</details>' +
            '</div>' +
            '<div id="ppt-palette-ai" hidden>' +
            '<p class="ppt-hint" id="ppt-palette-note"></p>' +
            '<button type="button" class="ppt-btn ghost block" id="ppt-palette-ai-btn"><i class="ri-magic-line"></i>' + t('让 AI 重新配一套', 'Ask AI for a new palette') + '</button>' +
            '</div></section>' +
            '<section class="ppt-card" id="ppt-page-card"><h4><span class="ppt-step">3</span>' + t('排页面', 'Arrange slides') + '<span class="ppt-badge" id="ppt-count-badge">0</span></h4>' +
            '<div class="ppt-slide-list" id="ppt-slide-list"></div>' +
            '<button type="button" class="ppt-btn ghost block" id="ppt-add-slide"><i class="ri-add-line"></i>' + t('新建一页', 'New slide') + '</button>' +
            '<button type="button" class="ppt-btn ghost block" id="ppt-layouts-btn" style="margin-top:4px"><i class="ri-shape-2-line"></i>' + t('自定义排版样式', 'Custom layout styles') + '</button>' +
            '</section>' +
            '<p class="ppt-left-note">' + t('草稿自动保存在本机；换设备请先在「文件」里导出 JSON。', 'Drafts autosave on this device. Export JSON before switching devices.') + '</p>' +
            '</aside>' +
            '<main class="ppt-main">' +
            '<div class="ppt-insertbar" id="ppt-insertbar">' +
            '<button type="button" class="ppt-ins-btn" data-insert="text"><i class="ri-text"></i>' + t('文本', 'Text') + '</button>' +
            '<button type="button" class="ppt-ins-btn" data-insert="title"><i class="ri-heading"></i>' + t('标题', 'Heading') + '</button>' +
            '<button type="button" class="ppt-ins-btn" data-insert="image"><i class="ri-image-add-line"></i>' + t('图片', 'Image') + '</button>' +
            '<button type="button" class="ppt-ins-btn" data-insert="video"><i class="ri-video-add-line"></i>' + t('视频', 'Video') + '</button>' +
            '<button type="button" class="ppt-ins-btn" data-insert="shape"><i class="ri-shape-line"></i>' + t('形状', 'Shape') + '</button>' +
            '<button type="button" class="ppt-ins-btn" data-insert="line"><i class="ri-subtract-line"></i>' + t('线条', 'Line') + '</button>' +
            '<button type="button" class="ppt-ins-btn ai" data-insert="ai"><i class="ri-magic-line"></i>' + t('AI 配图', 'AI image') + '</button>' +
            '<span class="ppt-ins-hint">' + t('元素可拖动、缩放、旋转；双击文字直接改', 'Drag, resize, rotate; double-click text to edit') + '</span>' +
            '</div>' +
            '<div class="ppt-canvas-wrap" id="ppt-canvas-wrap"><div class="ppt-canvas" id="ppt-canvas"></div></div>' +
            '<div class="ppt-toolbar">' +
            '<div class="ppt-nav"><button type="button" class="ppt-icon" id="ppt-prev" title="' + t('上一页', 'Previous') + '"><i class="ri-arrow-left-s-line"></i></button>' +
            '<span class="ppt-pos" id="ppt-pos">1 / 1</span>' +
            '<button type="button" class="ppt-icon" id="ppt-next" title="' + t('下一页', 'Next') + '"><i class="ri-arrow-right-s-line"></i></button></div>' +
            '<div class="ppt-tools"><select id="ppt-layout" class="ppt-input ppt-select">' + layoutOptions + '</select>' +
            '<button type="button" class="ppt-icon" id="ppt-up" title="' + t('上移', 'Move up') + '"><i class="ri-arrow-up-line"></i></button>' +
            '<button type="button" class="ppt-icon" id="ppt-down" title="' + t('下移', 'Move down') + '"><i class="ri-arrow-down-line"></i></button>' +
            '<button type="button" class="ppt-icon" id="ppt-dup" title="' + t('复制这一页', 'Duplicate') + '"><i class="ri-file-copy-line"></i></button>' +
            '<button type="button" class="ppt-icon" id="ppt-del" title="' + t('删除这一页', 'Delete') + '"><i class="ri-delete-bin-6-line"></i></button></div>' +
            '<div class="ppt-tools" style="margin-left:auto">' +
            '<button type="button" class="ppt-btn ghost" id="ppt-notes-toggle"><i class="ri-sticky-note-line"></i>' + t('备注', 'Notes') + '</button>' +
            '<button type="button" class="ppt-btn ghost" id="ppt-present-btn"><i class="ri-play-circle-line"></i>' + t('放映', 'Present') + '</button></div>' +
            '</div>' +
            '<div class="ppt-notes-bar" id="ppt-notes-bar" hidden><label>' + t('演讲者备注 · 会写进 PPTX 的备注栏', 'Speaker notes · written into the PPTX notes pane') + '</label><textarea id="ppt-notes" class="ppt-textarea"></textarea></div>' +
            '<aside class="ppt-inspector" id="ppt-inspector" hidden></aside>' +
            '</main></div>';
    }

    function buildStudio() {
        ensureStyle();
        stage = document.createElement('div');
        stage.className = 'ppt-stage';
        stage.id = 'ppt-stage';
        stage.innerHTML = studioHtml();
        document.body.appendChild(stage);
        bindStudio();
    }

    function open(opts) {
        opts = opts || {};
        if (stage) {
            if (opts.deck) setDeck(normalizeDeck(opts.deck));
            return;
        }
        var deck = opts.deck ? normalizeDeck(opts.deck) : (loadDraft() || starterDeck());
        state.deck = deck;
        state.index = 0;
        buildStudio();
        document.body.classList.add('ppt-open');
        var prefs = loadPrefs();
        state.paletteMode = prefs.paletteMode;
        renderAll();
        preloadDeckMedia(deck).then(function () { if (stage && state.deck === deck) { renderCanvas(); renderList(); } });
        var countEl = $('#ppt-count'), audEl = $('#ppt-audience'), styleEl = $('#ppt-style'), langEl = $('#ppt-lang');
        var layoutModeEl = $('#ppt-layout-mode');
        if (countEl) countEl.value = prefs.count;
        if (audEl) audEl.value = prefs.audience;
        if (styleEl) styleEl.value = prefs.style;
        if (langEl) langEl.value = prefs.outputLang;
        if (layoutModeEl) layoutModeEl.value = prefs.layoutMode;
        syncPaletteUI();
    }

    function openDemo() {
        var existing = loadDraft();
        var go = function () { open({ deck: demoDeck() }); };
        if (existing && existing.slides && existing.slides.length && stage === null) {
            confirmAction(t('用示例替换当前草稿？', 'Replace the current draft with the demo?'),
                t('当前草稿已经自动保存在本机。载入示例后如果继续编辑，草稿会被示例覆盖；需要保留的话先导出 JSON。',
                    'Your draft is autosaved on this device. Loading the demo and editing will overwrite it; export a JSON backup first if you need it.'),
                t('载入示例', 'Load demo')).then(function (ok) { if (ok) go(); });
        } else {
            go();
        }
    }

    function close() {
        if (!stage) return;
        saveDraft(state.deck, true);
        stage.remove();
        stage = null;
        document.body.classList.remove('ppt-open');
        if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (e) { /* 忽略 */ } }
    }

    function closeDrawer() {
        var left = $('#ppt-left');
        if (left) left.classList.remove('open');
        var mask = $('#ppt-left-mask');
        if (mask) mask.classList.remove('show');
    }

    function confirmAction(title, message, okText) {
        if (window.Dlg && typeof window.Dlg.confirm === 'function') {
            try {
                return window.Dlg.confirm({
                    title: title,
                    message: message,
                    okText: okText || t('确定', 'OK'),
                    cancelText: t('取消', 'Cancel')
                }).then(function (v) { return !!v; });
            } catch (e) { /* 回退 */ }
        }
        return Promise.resolve(window.confirm(message));
    }

    /* ================= 渲染 ================= */

    function updateSaveState() {
        var e = $('#ppt-save-state');
        if (!e) return;
        var ts = lastSavedAt || (state.deck && state.deck.updatedAt) || 0;
        if (!ts) { e.textContent = t('尚未保存', 'Not saved'); return; }
        var d = new Date(ts);
        e.textContent = t('已保存', 'Saved') + ' · ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    }

    function renderAll() {
        if (!stage || !state.deck) return;
        var deck = state.deck;
        var titleInput = $('#ppt-title-input');
        if (titleInput && document.activeElement !== titleInput) titleInput.value = deck.title;
        renderThemes();
        renderList();
        renderCanvas();
        var badge = $('#ppt-count-badge');
        if (badge) badge.textContent = deck.slides.length;
        updateSaveState();
        requestAnimationFrame(fitCanvas);
    }

    function renderThemes() {
        if (!stage) return;
        var custom = state.deck.palette;
        $all('.ppt-theme', stage).forEach(function (b) {
            /* 有自定义 / AI 配色时，预设一个都不点亮，否则会误导成「现在用的是它」 */
            b.classList.toggle('active', !custom && b.getAttribute('data-theme') === state.deck.theme);
        });
        syncPaletteUI();
    }

    /* 配色方式的两个面板 + 当前配色提示 + 自定义色板回填 */
    function syncPaletteUI() {
        if (!stage || !state.deck) return;
        var mode = state.paletteMode === 'ai' ? 'ai' : 'manual';
        $all('#ppt-palette-mode button', stage).forEach(function (b) {
            var on = b.getAttribute('data-pmode') === mode;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        var manual = $('#ppt-palette-manual'), ai = $('#ppt-palette-ai');
        if (manual) manual.hidden = mode !== 'manual';
        if (ai) ai.hidden = mode !== 'ai';
        var p = state.deck.palette;
        var note = $('#ppt-palette-note');
        if (note) {
            note.textContent = p
                ? t('当前：', 'Current: ') + (p.name || t('自定义配色', 'Custom')) + ' · ' + p.bg + ' / ' + p.accent
                : t('生成时会连配色一起给；已有文稿的话，点下面按钮重新配一套。', 'The palette arrives with the deck; use the button below to re-roll it for an existing one.');
        }
        var mNote = $('#ppt-palette-note-manual');
        if (mNote) {
            mNote.textContent = p
                ? t('当前用的是自定义配色（' + p.bg + ' / ' + p.accent + '），点上面的预设可以换回去。',
                    'A custom palette is in use (' + p.bg + ' / ' + p.accent + '); click a preset to switch back.')
                : t('点一下预设就能换色，也可以展开「自定义颜色」自己配。',
                    'Click a preset, or open Custom colours to mix your own.');
        }
        var th = paletteOf(state.deck);
        setColorInput('#ppt-c-bg', th.bg);
        setColorInput('#ppt-c-accent', th.accent);
        setColorInput('#ppt-c-text', th.text);
    }
    function setColorInput(sel, hex) {
        var n = $(sel);
        if (n && /^#[0-9a-f]{6}$/i.test(hex || '')) n.value = hex;
    }

    function applyPalette(p) {
        if (!state.deck || !p) return;
        state.deck.palette = p;
        renderAll();
        touch();
    }

    function renderList() {
        var list = $('#ppt-slide-list');
        if (!list || !state.deck) return;
        var keep = list.scrollTop;
        list.innerHTML = state.deck.slides.map(function (s, i) {
            var label = s.title || (s.layout === 'quote' ? s.quote : '') || layoutLabel(s.layout, state.deck) || t('未命名', 'Untitled');
            return '<div class="ppt-thumb' + (i === state.index ? ' active' : '') + '" data-i="' + i + '" role="button" tabindex="0">' +
                '<div class="ppt-thumb-frame"><div class="ppt-thumb-scale">' + slideFrame(s, state.deck, { editable: false, preview: true, index: i, total: state.deck.slides.length }) + '</div></div>' +
                '<div class="ppt-thumb-meta"><b>' + pad2(i + 1) + ' · ' + esc(layoutLabel(s.layout, state.deck)) + '</b><em>' + esc(String(label).replace(/\n+/g, ' ').slice(0, 40)) + '</em></div></div>';
        }).join('');
        list.scrollTop = keep;
        var active = list.querySelector('.ppt-thumb.active');
        if (active) {
            /* 只滚缩略图列表，不要把整个左栏一起卷走（否则「说主题」会被顶出屏幕） */
            var lr = list.getBoundingClientRect(), ar = active.getBoundingClientRect();
            var top = ar.top - lr.top + list.scrollTop, bottom = top + ar.height;
            if (top < list.scrollTop + 4) list.scrollTop = Math.max(0, top - 8);
            else if (bottom > list.scrollTop + list.clientHeight - 4) list.scrollTop = bottom - list.clientHeight + 8;
        }
    }

    function renderCanvas() {
        var wrap = $('#ppt-canvas');
        if (!wrap || !state.deck) return;
        var deck = state.deck;
        state.index = clamp(state.index, 0, deck.slides.length - 1);
        var s = deck.slides[state.index];
        if (state.selectedEl && !(s.elements || []).some(function (e) { return e.id === state.selectedEl; })) state.selectedEl = null;
        wrap.innerHTML = slideFrame(s, deck, {
            editable: true, index: state.index, total: deck.slides.length,
            selectedEl: state.selectedEl, editingEl: state.editingEl, editingCustom: state.editingCustom
        });
        fitCanvas();
        bindCanvasEditing();
        syncInspector();
        var pos = $('#ppt-pos');
        if (pos) pos.textContent = (state.index + 1) + ' / ' + deck.slides.length;
        var layoutSel = $('#ppt-layout');
        if (layoutSel) {
            layoutSel.innerHTML = layoutOptionsHtml(s.layout, deck);
            layoutSel.value = s.layout;
            if (layoutSel.value !== s.layout) { layoutSel.selectedIndex = -1; }
        }
        var notes = $('#ppt-notes');
        if (notes && document.activeElement !== notes) notes.value = s.notes || '';
        var del = $('#ppt-del'), up = $('#ppt-up'), down = $('#ppt-down');
        if (del) del.disabled = deck.slides.length <= 1;
        if (up) up.disabled = state.index === 0;
        if (down) down.disabled = state.index === deck.slides.length - 1;
    }

    function layoutLabel(id, deck) {
        for (var i = 0; i < LAYOUTS.length; i++) if (LAYOUTS[i].id === id) return lang() === 'en' ? LAYOUTS[i].en : LAYOUTS[i].name;
        var spec = customLayoutSpec(id, deck);
        if (spec) return spec.name;
        return id || '';
    }

    function layoutOptionsHtml(selected, deck) {
        var builtin = LAYOUTS.map(function (l) {
            return '<option value="' + l.id + '">' + (lang() === 'en' ? l.en : l.name) + '</option>';
        }).join('');
        var customs = loadCustomLayouts();
        var extra = '';
        if (customs.length) {
            extra = '<optgroup label="' + t('自定义排版', 'Custom layouts') + '">' + customs.map(function (c) {
                return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>';
            }).join('') + '</optgroup>';
        }
        /* 当前页用的是随文稿导入、但还没存进本机样式库的排版：也要能显示出来 */
        if (isCustomLayoutId(selected) && !customs.some(function (c) { return c.id === selected; })) {
            var spec = customLayoutSpec(selected, deck);
            if (spec) extra = '<optgroup label="' + t('自定义排版', 'Custom layouts') + '"><option value="' + esc(spec.id) + '">' + esc(spec.name) + '</option></optgroup>';
        }
        return builtin + extra;
    }

    /* ================= 自由元素：编辑、检查器、插入 ================= */

    function selectedSlide() {
        if (!state.deck) return null;
        return state.deck.slides[state.index] || null;
    }
    function selectedElement() {
        var s = selectedSlide();
        if (!s || !state.selectedEl) return null;
        var list = s.elements || [];
        for (var i = 0; i < list.length; i++) if (list[i].id === state.selectedEl) return list[i];
        return null;
    }
    function applyElNodeStyle(node, el) {
        if (!node) return;
        node.style.left = el.x + 'px';
        node.style.top = el.y + 'px';
        node.style.width = el.w + 'px';
        node.style.height = el.h + 'px';
        node.style.opacity = el.opacity;
        node.style.transform = el.rot ? ('rotate(' + el.rot + 'deg)') : '';
        node.classList.toggle('is-locked', !!el.locked);
    }

    var COLOR_TOKEN_LABELS = {
        text: ['正文', 'Text'], muted: ['次要', 'Muted'], accent: ['强调', 'Accent'],
        accent2: ['强调 2', 'Accent 2'], surface: ['卡片底', 'Surface'], bg: ['页面底', 'Background'], line: ['线条', 'Line']
    };
    function tokenLabel(k) {
        var x = COLOR_TOKEN_LABELS[k];
        return x ? t(x[0], x[1]) : k;
    }
    function elColorFieldHtml(label, prop, val, th, allowEmpty) {
        var custom = !!val && !isColorToken(val);
        var html = '<label class="ppt-insp-field">' + esc(label) + '<div class="ppt-insp-color"><select data-eprop="' + prop + '">';
        if (allowEmpty) html += '<option value=""' + (!val ? ' selected' : '') + '>' + t('无', 'None') + '</option>';
        COLOR_TOKENS.forEach(function (k) {
            html += '<option value="' + k + '"' + (val === k ? ' selected' : '') + '>' + esc(tokenLabel(k)) + '</option>';
        });
        html += '<option value="custom"' + (custom ? ' selected' : '') + '>' + t('自定义', 'Custom') + '</option></select>';
        html += '<input type="color" data-eprop="' + prop + 'Pick" value="' + esc(resolveColor(val, th, '#888888') || '#888888') + '" title="' + esc(t('自选颜色', 'Pick a colour')) + '"></div></label>';
        return html;
    }
    function elNumFieldHtml(label, prop, val, min, max, step) {
        return '<label class="ppt-insp-field">' + esc(label) + '<input type="number" data-eprop="' + prop + '" data-min="' + min + '" data-max="' + max + '" step="' + (step || 1) + '" value="' + val + '"></label>';
    }
    function elSelectFieldHtml(label, prop, val, options) {
        return '<label class="ppt-insp-field">' + esc(label) + '<select data-eprop="' + prop + '">' + options.map(function (o) {
            return '<option value="' + esc(o[0]) + '"' + (String(val) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
        }).join('') + '</select></label>';
    }
    function elCheckHtml(label, prop, checked) {
        return '<label><input type="checkbox" data-eprop="' + prop + '"' + (checked ? ' checked' : '') + '> ' + esc(label) + '</label>';
    }

    function elementPropFieldsHtml(el, deck) {
        var th = paletteOf(deck);
        var h = '';
        h += '<div class="ppt-insp-sec">' + t('位置与大小', 'Position & size') + '</div>';
        h += '<div class="ppt-insp-grid">' +
            elNumFieldHtml('X', 'x', Math.round(el.x), -800, 2080, 2) +
            elNumFieldHtml('Y', 'y', Math.round(el.y), -800, 1520, 2) +
            elNumFieldHtml(t('宽', 'Width'), 'w', Math.round(el.w), 8, 3200, 2) +
            elNumFieldHtml(t('高', 'Height'), 'h', Math.round(el.h), 8, 3200, 2) +
            elNumFieldHtml(t('旋转 °', 'Rotation °'), 'rot', Math.round(el.rot), -360, 360, 1) +
            elNumFieldHtml(t('不透明度', 'Opacity'), 'opacity', Math.round(el.opacity * 100) / 100, 0, 1, 0.05) +
            '</div>';
        if (el.type === 'text') {
            h += '<div class="ppt-insp-sec">' + t('文字', 'Text') + '</div>';
            h += '<label class="ppt-insp-field">' + t('内容', 'Content') + '<textarea data-eprop="text">' + esc(el.text || '') + '</textarea></label>';
            h += '<div class="ppt-insp-grid">' +
                elNumFieldHtml(t('字号', 'Font size'), 'size', el.size, 6, 260, 1) +
                elSelectFieldHtml(t('字体', 'Font'), 'font', el.font, EL_FONT_LABELS.map(function (f) { return [f[0], lang() === 'en' ? f[2] : f[1]]; })) +
                elNumFieldHtml(t('行高', 'Line height'), 'lineHeight', el.lineHeight, 0.8, 3, 0.05) +
                elNumFieldHtml(t('字距', 'Letter spacing'), 'letterSpacing', el.letterSpacing, -3, 30, 0.5) +
                elSelectFieldHtml(t('水平对齐', 'Align'), 'align', el.align, [['left', t('左对齐', 'Left')], ['center', t('居中', 'Center')], ['right', t('右对齐', 'Right')]]) +
                elSelectFieldHtml(t('垂直对齐', 'Vertical'), 'valign', el.valign, [['top', t('顶部', 'Top')], ['middle', t('居中', 'Middle')], ['bottom', t('底部', 'Bottom')]]) +
                '</div>';
            h += '<div class="ppt-insp-checks">' + elCheckHtml(t('加粗', 'Bold'), 'bold', el.bold) + elCheckHtml(t('斜体', 'Italic'), 'italic', el.italic) + '</div>';
            h += '<div class="ppt-insp-grid">' +
                elColorFieldHtml(t('文字颜色', 'Text colour'), 'color', el.color, th, false) +
                elColorFieldHtml(t('文字底色', 'Text background'), 'bg', el.bg, th, true) +
                elNumFieldHtml(t('圆角', 'Corner radius'), 'radius', el.radius, 0, 400, 1) +
                elNumFieldHtml(t('内边距', 'Padding'), 'padding', el.padding, 0, 120, 1) +
                '</div>';
            h += '<div class="ppt-insp-grid">' +
                elColorFieldHtml(t('边框颜色', 'Border colour'), 'border', el.border, th, true) +
                elNumFieldHtml(t('边框粗细', 'Border width'), 'borderWidth', el.borderWidth, 0, 30, 1) +
                '</div>';
        } else if (el.type === 'shape') {
            h += '<div class="ppt-insp-sec">' + t('形状', 'Shape') + '</div>';
            h += elSelectFieldHtml(t('类型', 'Type'), 'shape', el.shape, [
                ['rect', t('矩形', 'Rectangle')], ['round', t('圆角矩形', 'Rounded')], ['ellipse', t('椭圆 / 圆', 'Ellipse')],
                ['triangle', t('三角形', 'Triangle')], ['diamond', t('菱形', 'Diamond')], ['arrow', t('箭头', 'Arrow')], ['line', t('线条', 'Line')]
            ]);
            h += '<div class="ppt-insp-grid">' +
                elColorFieldHtml(t('填充', 'Fill'), 'fill', el.fill, th, true) +
                elColorFieldHtml(t('渐变第二色', 'Gradient end'), 'fill2', el.fill2, th, true) +
                elColorFieldHtml(t('描边', 'Stroke'), 'stroke', el.stroke, th, true) +
                elNumFieldHtml(t('描边粗细', 'Stroke width'), 'strokeWidth', el.strokeWidth, 0, 40, 1) +
                elNumFieldHtml(t('圆角', 'Corner radius'), 'radius', el.radius, 0, 600, 1) +
                '</div>';
        } else if (el.type === 'image') {
            h += '<div class="ppt-insp-sec">' + t('图片', 'Image') + '</div>';
            h += '<div class="ppt-insp-grid">' +
                elSelectFieldHtml(t('适应方式', 'Fit'), 'fit', el.fit, [['cover', t('裁切铺满', 'Cover')], ['contain', t('完整显示', 'Contain')]]) +
                elNumFieldHtml(t('圆角', 'Corner radius'), 'radius', el.radius, 0, 600, 1) +
                elColorFieldHtml(t('边框颜色', 'Border colour'), 'border', el.border, th, true) +
                elNumFieldHtml(t('边框粗细', 'Border width'), 'borderWidth', el.borderWidth, 0, 30, 1) +
                '</div>';
            h += '<div class="ppt-insp-acts"><button type="button" data-act="replace-image"><i class="ri-image-edit-line"></i>' + t('换一张图片', 'Replace image') + '</button></div>';
        } else if (el.type === 'video') {
            h += '<div class="ppt-insp-sec">' + t('视频', 'Video') + '</div>';
            h += '<div class="ppt-insp-grid">' + elNumFieldHtml(t('圆角', 'Corner radius'), 'radius', el.radius, 0, 600, 1) + '</div>';
            h += '<div class="ppt-insp-checks">' +
                elCheckHtml(t('显示控件', 'Controls'), 'controls', el.controls) +
                elCheckHtml(t('自动播放', 'Autoplay'), 'autoplay', el.autoplay) +
                elCheckHtml(t('循环', 'Loop'), 'loop', el.loop) +
                elCheckHtml(t('静音', 'Muted'), 'muted', el.muted) +
                '</div>';
            h += '<div class="ppt-insp-acts"><button type="button" data-act="replace-video"><i class="ri-video-change-line"></i>' + t('换一个视频', 'Replace video') + '</button></div>';
        }
        return h;
    }

    function renderInspector() {
        var box = $('#ppt-inspector');
        if (!box) return;
        var mainEl = stage && stage.querySelector('.ppt-main');
        var el = selectedElement();
        if (!el || !state.deck) {
            box.hidden = true;
            box.innerHTML = '';
            if (mainEl) mainEl.classList.remove('has-inspector');
            requestAnimationFrame(fitCanvas);
            return;
        }
        box.hidden = false;
        if (mainEl) mainEl.classList.add('has-inspector');
        requestAnimationFrame(fitCanvas);
        var typeNames = { text: t('文本', 'Text'), image: t('图片', 'Image'), video: t('视频', 'Video'), shape: t('形状', 'Shape') };
        box.innerHTML =
            '<div class="ppt-insp-head"><i class="ri-cursor-line"></i><span>' + esc(typeNames[el.type] || '') + '</span>' +
            '<button type="button" data-act="deselect" title="' + t('取消选择', 'Deselect') + '"><i class="ri-close-line"></i></button></div>' +
            '<div class="ppt-insp-body">' +
            elementPropFieldsHtml(el, state.deck) +
            '<div class="ppt-insp-sec">' + t('排列与层级', 'Arrange') + '</div>' +
            '<div class="ppt-insp-acts">' +
            '<button type="button" data-act="up" title="' + t('上移一层', 'Bring forward') + '"><i class="ri-arrow-up-line"></i>' + t('上移', 'Up') + '</button>' +
            '<button type="button" data-act="down" title="' + t('下移一层', 'Send backward') + '"><i class="ri-arrow-down-line"></i>' + t('下移', 'Down') + '</button>' +
            '<button type="button" data-act="front">' + t('置顶', 'Front') + '</button>' +
            '<button type="button" data-act="back">' + t('置底', 'Back') + '</button>' +
            '<button type="button" data-act="dup"><i class="ri-file-copy-line"></i>' + t('复制', 'Duplicate') + '</button>' +
            '<button type="button" data-act="lock"><i class="ri-' + (el.locked ? 'lock-unlock-line' : 'lock-line') + '"></i>' + (el.locked ? t('解锁', 'Unlock') : t('锁定', 'Lock')) + '</button>' +
            '<button type="button" data-act="del" class="danger"><i class="ri-delete-bin-6-line"></i>' + t('删除', 'Delete') + '</button>' +
            '</div></div>';
    }
    function syncInspector() {
        var box = $('#ppt-inspector');
        if (!box) return;
        var mainEl = stage && stage.querySelector('.ppt-main');
        var el = selectedElement();
        if (!el) {
            box.hidden = true;
            box.innerHTML = '';
            if (mainEl) mainEl.classList.remove('has-inspector');
            requestAnimationFrame(fitCanvas);
            return;
        }
        box.hidden = false;
        if (mainEl) mainEl.classList.add('has-inspector');
        if (box.contains(document.activeElement)) return;
        renderInspector();
    }

    function applyElementProp(el, prop, value) {
        if (!el) return;
        if (prop === 'opacity') value = clamp(parseFloat(value) || 0, 0, 1);
        el[prop] = value;
        var norm = normalizeElement(el);
        Object.keys(norm).forEach(function (k) { el[k] = norm[k]; });
    }

    function bindElementPropInput(root, getEl, onChange) {
        if (!root || root.__pptPropBound) return;
        root.__pptPropBound = true;
        function handler(e) {
            var inp = e.target && e.target.closest ? e.target.closest('[data-eprop]') : null;
            if (!inp) return;
            var el = getEl();
            if (!el) return;
            var prop = inp.getAttribute('data-eprop');
            if (/Pick$/.test(prop)) {
                var base = prop.slice(0, -4);
                el[base] = String(inp.value || '').toUpperCase();
                var sel = root.querySelector('[data-eprop="' + base + '"]');
                if (sel && sel.tagName === 'SELECT') sel.value = 'custom';
                onChange(el, false);
                return;
            }
            if (inp.type === 'checkbox') applyElementProp(el, prop, inp.checked);
            else if (inp.type === 'number') {
                var n = Number(inp.value);
                if (!isFinite(n)) return;
                applyElementProp(el, prop, n);
            } else {
                var v = inp.value;
                if (inp.tagName === 'SELECT' && v === 'custom') return;
                applyElementProp(el, prop, v);
                if (inp.tagName === 'SELECT' && /^(color|fill|fill2|stroke|bg|border)$/.test(prop)) {
                    var pick = root.querySelector('[data-eprop="' + prop + 'Pick"]');
                    if (pick) {
                        var th = state.deck ? paletteOf(state.deck) : themeOf('gold');
                        pick.value = resolveColor(el[prop], th, '#888888') || '#888888';
                    }
                }
            }
            onChange(el, false);
        }
        root.addEventListener('input', handler);
        root.addEventListener('change', handler);
    }

    function elementArrangement(el, act) {
        var s = selectedSlide();
        if (!s || !el) return;
        var list = s.elements || [];
        var i = list.indexOf(el);
        if (i < 0) return;
        if (act === 'up' && i < list.length - 1) { list.splice(i, 1); list.splice(i + 1, 0, el); }
        else if (act === 'down' && i > 0) { list.splice(i, 1); list.splice(i - 1, 0, el); }
        else if (act === 'front') { list.splice(i, 1); list.push(el); }
        else if (act === 'back') { list.splice(i, 1); list.unshift(el); }
        else if (act === 'dup') {
            var copy = JSON.parse(JSON.stringify(el));
            copy.id = 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            copy.x = clamp(copy.x + 24, -800, CANVAS_W);
            copy.y = clamp(copy.y + 24, -800, CANVAS_H);
            list.push(copy);
            state.selectedEl = copy.id;
        } else if (act === 'del') {
            list.splice(i, 1);
            state.selectedEl = null;
            state.editingEl = null;
        } else if (act === 'lock') {
            el.locked = !el.locked;
        }
    }

    function elementDefaultBox(type) {
        var n = ((selectedSlide() && selectedSlide().elements) || []).length;
        var off = (n % 6) * 26;
        if (type === 'text') return { w: 520, h: 120 };
        if (type === 'title') return { w: 760, h: 110 };
        if (type === 'shape') return { w: 320, h: 180 };
        if (type === 'line') return { w: 380, h: 6 };
        if (type === 'video') return { w: 720, h: 405 };
        return { w: 640, h: 400 };
    }
    function addSlideElement(type, extra) {
        var s = selectedSlide();
        if (!s || !state.deck) return null;
        var box = elementDefaultBox(type);
        var realType = type === 'line' ? 'shape' : (type === 'title' ? 'text' : type);
        var opts = {
            x: Math.round((CANVAS_W - box.w) / 2 + (box.w < 600 ? 0 : 0)),
            y: Math.round((CANVAS_H - box.h) / 2),
            w: box.w, h: box.h
        };
        if (type === 'title') { opts.text = t('标题文字', 'Heading'); opts.size = 54; opts.bold = true; }
        if (type === 'line') { opts.shape = 'line'; opts.fill = 'accent'; opts.radius = 3; }
        if (extra) Object.keys(extra).forEach(function (k) { opts[k] = extra[k]; });
        var el = emptyElement(realType, opts);
        s.elements = s.elements || [];
        s.elements.push(el);
        state.selectedEl = el.id;
        state.editingEl = null;
        renderCanvas();
        refreshListSoon();
        touch();
        renderInspector();
        return el;
    }

    function addImageDataUrl(dataUrl, replaceEl, onDone) {
        return loadImg(dataUrl).then(function (img) {
            var nw = img.naturalWidth || 640, nh = img.naturalHeight || 400;
            if (replaceEl) {
                replaceEl.src = dataUrl;
                var ratio = nw / Math.max(1, nh);
                if (replaceEl.w / replaceEl.h > ratio) replaceEl.h = Math.round(replaceEl.w / ratio);
                else replaceEl.w = Math.round(replaceEl.h * ratio);
                var norm = normalizeElement(replaceEl);
                Object.keys(norm).forEach(function (k) { replaceEl[k] = norm[k]; });
                if (typeof onDone === 'function') onDone();
                else { renderCanvas(); refreshListSoon(); touch(); renderInspector(); }
                return;
            }
            var maxW = 720, maxH = 460;
            var scale = Math.min(1, maxW / nw, maxH / nh);
            var w = Math.max(80, Math.round(nw * scale)), h = Math.max(60, Math.round(nh * scale));
            var el = addSlideElement('image', {
                src: dataUrl, w: w, h: h,
                x: Math.round((CANVAS_W - w) / 2), y: Math.round((CANVAS_H - h) / 2)
            });
            toast(t('图片已加到这一页', 'Image added to this slide'), 'ri-image-line');
            return el;
        });
    }

    function insertImageFile(file, replaceEl, onDone) {
        if (!file) return;
        if (!/^image\//.test(file.type || '')) {
            toast(t('请选择图片文件', 'Please choose an image file'), 'ri-error-warning-line');
            return;
        }
        compressImageFile(file, 1600).then(function (url) {
            return addImageDataUrl(url, replaceEl, onDone);
        }).catch(function (err) {
            toast(t('图片处理失败：', 'Could not process image: ') + (err && err.message ? err.message : err), 'ri-error-warning-line');
        });
    }

    function fetchImageUrlToDataUrl(url) {
        return fetch(url, { mode: 'cors', credentials: 'omit', cache: 'no-store' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.blob();
        }).then(function (blob) {
            return compressImageFile(new File([blob], 'image', { type: blob.type || 'image/png' }), 1600);
        });
    }

    /* ---------- 媒体对话框（图片 / 视频） ---------- */

    function closeMediaDialog() {
        var m = $('#ppt-media-mask');
        if (m) m.remove();
    }
    function openImageDialog(replaceEl, onDone) {
        if (!stage || $('#ppt-media-mask')) return;
        stage.insertAdjacentHTML('beforeend',
            '<div class="ppt-mask" id="ppt-media-mask"><div class="ppt-modal" role="dialog" aria-modal="true" style="width:min(520px,100%)">' +
            '<header><i class="ri-image-add-line" style="color:#e6c78a"></i><span>' + t(replaceEl ? '替换图片' : '添加图片', replaceEl ? 'Replace image' : 'Add image') + '</span>' +
            '<button type="button" class="ppt-icon" data-close-media><i class="ri-close-line"></i></button></header>' +
            '<div class="body">' +
            '<label class="ppt-file-drop" for="ppt-media-file"><i class="ri-upload-2-line"></i> ' + t('点这里选择图片（自动压缩到 1600px 内）', 'Choose an image (auto-compressed to 1600px)') + '</label>' +
            '<input type="file" id="ppt-media-file" accept="image/*" style="display:none">' +
            '<div class="ppt-dialog-row" style="margin-top:10px">' + t('或者粘贴图片链接（需要对方允许跨域）', 'Or paste an image URL (must allow CORS)') +
            '<input type="text" id="ppt-media-url" placeholder="https://example.com/photo.png"></div>' +
            '<p class="ppt-dialog-note" id="ppt-media-status"></p>' +
            '</div><footer><button type="button" class="ppt-btn ghost" data-close-media>' + t('取消', 'Cancel') + '</button>' +
            '<button type="button" class="ppt-btn primary" id="ppt-media-ok"><i class="ri-check-line"></i>' + t('添加', 'Add') + '</button></footer></div></div>');
        var mask = $('#ppt-media-mask');
        if (!mask) return;
        var status = $('#ppt-media-status');
        function done() { closeMediaDialog(); }
        mask.addEventListener('click', function (e) {
            if (e.target === mask || e.target.closest('[data-close-media]')) done();
        });
        var fileInput = $('#ppt-media-file');
        if (fileInput) fileInput.addEventListener('change', function () {
            var f = fileInput.files && fileInput.files[0];
            if (!f) return;
            status.textContent = t('正在处理图片…', 'Processing image…');
            compressImageFile(f, 1600).then(function (url) {
                return addImageDataUrl(url, replaceEl, onDone);
            }).then(done).catch(function (err) {
                status.textContent = t('处理失败：', 'Failed: ') + (err && err.message ? err.message : err);
            });
        });
        var ok = $('#ppt-media-ok');
        if (ok) ok.addEventListener('click', function () {
            var url = ($('#ppt-media-url') && $('#ppt-media-url').value || '').trim();
            if (!url) { status.textContent = t('先选一张图片，或粘贴图片链接。', 'Choose an image or paste a URL first.'); return; }
            if (!/^https?:\/\//i.test(url) && !/^data:image\//i.test(url)) { status.textContent = t('链接需要以 http(s):// 开头。', 'The URL must start with http(s)://.'); return; }
            status.textContent = t('正在下载图片…', 'Downloading image…');
            fetchImageUrlToDataUrl(url).then(function (dataUrl) {
                return addImageDataUrl(dataUrl, replaceEl, onDone);
            }).then(done).catch(function (err) {
                status.innerHTML = t('下载失败：', 'Download failed: ') + esc(err && err.message ? err.message : err) +
                    ' · ' + t('可能是对方不允许跨域，可以下载到本地再上传。', 'The site may block CORS; download it and upload instead.');
            });
        });
    }

    function addVideoElement(src, poster, name, replaceEl, onDone) {
        if (replaceEl) {
            replaceEl.src = src;
            replaceEl.poster = poster || '';
            if (typeof onDone === 'function') onDone();
            else { renderCanvas(); refreshListSoon(); touch(); renderInspector(); }
            return;
        }
        var el = addSlideElement('video', { src: src, poster: poster || '' });
        if (el) toast(t('视频已加到这一页', 'Video added to this slide'), 'ri-video-line');
    }
    function openVideoDialog(replaceEl, onDone) {
        if (!stage || $('#ppt-media-mask')) return;
        stage.insertAdjacentHTML('beforeend',
            '<div class="ppt-mask" id="ppt-media-mask"><div class="ppt-modal" role="dialog" aria-modal="true" style="width:min(540px,100%)">' +
            '<header><i class="ri-video-add-line" style="color:#e6c78a"></i><span>' + t(replaceEl ? '替换视频' : '添加视频', replaceEl ? 'Replace video' : 'Add video') + '</span>' +
            '<button type="button" class="ppt-icon" data-close-media><i class="ri-close-line"></i></button></header>' +
            '<div class="body">' +
            '<label class="ppt-file-drop" for="ppt-media-file"><i class="ri-upload-2-line"></i> ' + t('上传本地视频（建议 60MB 以内，存在本机浏览器里）', 'Upload a local video (under 60MB, stored in this browser)') + '</label>' +
            '<input type="file" id="ppt-media-file" accept="video/*" style="display:none">' +
            '<div class="ppt-dialog-row" style="margin-top:10px">' + t('或者粘贴视频链接（MP4 / WebM 直链、YouTube、Bilibili）', 'Or paste a video URL (MP4 / WebM, YouTube, Bilibili)') +
            '<input type="text" id="ppt-media-url" placeholder="https://www.youtube.com/watch?v=... 或 https://.../demo.mp4"></div>' +
            '<p class="ppt-dialog-note" id="ppt-media-status">' + t('上传的视频会随 PPTX 一起打包（MP4 / WebM / MOV）；链接视频在网页版与放映里直接播放，PPTX 里保留封面与说明。', 'Uploaded videos are embedded in the PPTX (MP4 / WebM / MOV); linked videos play in HTML and Present mode, and keep a poster in PPTX.') + '</p>' +
            '</div><footer><button type="button" class="ppt-btn ghost" data-close-media>' + t('取消', 'Cancel') + '</button>' +
            '<button type="button" class="ppt-btn primary" id="ppt-media-ok"><i class="ri-check-line"></i>' + t('添加', 'Add') + '</button></footer></div></div>');
        var mask = $('#ppt-media-mask');
        if (!mask) return;
        var status = $('#ppt-media-status');
        function done() { closeMediaDialog(); }
        mask.addEventListener('click', function (e) {
            if (e.target === mask || e.target.closest('[data-close-media]')) done();
        });
        var fileInput = $('#ppt-media-file');
        if (fileInput) fileInput.addEventListener('change', function () {
            var f = fileInput.files && fileInput.files[0];
            if (!f) return;
            if (!/^video\//.test(f.type || '') && !/\.(mp4|webm|mov|m4v)$/i.test(f.name || '')) {
                status.textContent = t('请选择视频文件（MP4 / WebM / MOV）。', 'Choose a video file (MP4 / WebM / MOV).');
                return;
            }
            if (f.size > 80 * 1024 * 1024) {
                status.textContent = t('视频超过 80MB，太大了；请压缩后再上传，或改用视频链接。', 'Video is over 80MB; compress it or use a URL instead.');
                return;
            }
            status.textContent = t('正在保存视频并截取封面…', 'Saving video and capturing a poster…');
            var objUrl = URL.createObjectURL(f);
            captureVideoPoster(objUrl).then(function (poster) {
                return mediaSaveBlob(f, f.name || 'video.mp4').then(function (id) {
                    videoUrlCache[id] = objUrl;
                    return { id: id, poster: poster || makeDefaultPoster() };
                });
            }).then(function (res) {
                addVideoElement('idbvideo:' + res.id, res.poster, f.name, replaceEl, onDone);
                done();
            }).catch(function (err) {
                try { URL.revokeObjectURL(objUrl); } catch (e) { /* 忽略 */ }
                status.textContent = t('保存失败：', 'Save failed: ') + (err && err.message ? err.message : err);
            });
        });
        var ok = $('#ppt-media-ok');
        if (ok) ok.addEventListener('click', function () {
            var url = ($('#ppt-media-url') && $('#ppt-media-url').value || '').trim();
            if (!url) { status.textContent = t('先选一个视频文件，或粘贴视频链接。', 'Choose a video file or paste a URL first.'); return; }
            if (!/^https?:\/\//i.test(url)) { status.textContent = t('链接需要以 http(s):// 开头。', 'The URL must start with http(s)://.'); return; }
            addVideoElement(url, '', '', replaceEl, onDone);
            done();
        });
    }

    /* ---------- AI 配图：填自己的 Key 生成插图 ---------- */

    var PPT_IMG_KEY = 'mySWPptImage';
    function loadPptImgSettings() {
        var s = readJson(PPT_IMG_KEY, null);
        if (!s || typeof s !== 'object') {
            /* 没单独配过就借用「AI 生图工作室」的配置，省得再填一次 */
            try {
                var is = JSON.parse(localStorage.getItem('mySwImageStudio.settings.v1') || 'null');
                if (is && typeof is === 'object' && (is.format === 'images' || is.format === 'gemini')) {
                    s = { format: is.format, base: is.base || '', model: is.model || '', key: is.rememberKey === false ? '' : (is.key || ''), remember: is.rememberKey !== false, size: 'auto', ratio: 'auto' };
                }
            } catch (e) { s = null; }
        }
        s = s || {};
        return {
            format: s.format === 'gemini' ? 'gemini' : 'images',
            base: s.base || (s.format === 'gemini' ? 'https://generativelanguage.googleapis.com/v1beta' : 'https://api.openai.com/v1'),
            model: s.model || (s.format === 'gemini' ? 'gemini-2.5-flash-image' : 'gpt-image-1'),
            key: s.key || '',
            remember: s.remember !== false,
            size: s.size || 'auto',
            ratio: s.ratio || 'auto'
        };
    }
    function savePptImgSettings(s) {
        writeJson(PPT_IMG_KEY, {
            format: s.format, base: s.base, model: s.model,
            key: s.remember ? s.key : '', remember: !!s.remember,
            size: s.size, ratio: s.ratio, updatedAt: Date.now()
        });
    }
    function extractAiImages(data, format) {
        var out = [];
        function push(x) { if (x && out.indexOf(x) < 0) out.push(x); }
        if (format === 'gemini') {
            var cands = (data && data.candidates) || [];
            cands.forEach(function (c) {
                ((c && c.content && c.content.parts) || []).forEach(function (p) {
                    var inl = p && (p.inlineData || p.inline_data);
                    if (inl && inl.data) push('data:' + (inl.mimeType || inl.mime_type || 'image/png') + ';base64,' + inl.data);
                    if (p && p.fileData && p.fileData.fileUri) push(p.fileData.fileUri);
                });
            });
        } else {
            ((data && data.data) || []).forEach(function (d) {
                if (d.b64_json) push('data:image/png;base64,' + d.b64_json);
                else if (d.url) push(d.url);
                else if (d.image) push(d.image);
            });
            if (!out.length && data && data.image) push(data.image);
        }
        return out;
    }
    function openAiImageDialog() {
        if (!stage || $('#ppt-aiimg-mask')) return;
        var s = loadPptImgSettings();
        var slide = selectedSlide();
        var title = (slide && slide.title) || (state.deck && state.deck.title) || '';
        stage.insertAdjacentHTML('beforeend',
            '<div class="ppt-mask" id="ppt-aiimg-mask"><div class="ppt-modal" role="dialog" aria-modal="true" style="width:min(600px,100%)">' +
            '<header><i class="ri-magic-line" style="color:#e6c78a"></i><span>' + t('AI 配图（用你自己的 Key）', 'AI image (your own key)') + '</span>' +
            '<button type="button" class="ppt-icon" data-close-aiimg><i class="ri-close-line"></i></button></header>' +
            '<div class="body">' +
            '<div class="ppt-dialog-grid">' +
            '<label class="ppt-dialog-row">' + t('接口格式', 'API format') + '<select id="ppt-ai-format">' +
            '<option value="images"' + (s.format === 'images' ? ' selected' : '') + '>OpenAI 兼容（/images/generations）</option>' +
            '<option value="gemini"' + (s.format === 'gemini' ? ' selected' : '') + '>Gemini 原生（generateContent）</option></select></label>' +
            '<label class="ppt-dialog-row">' + t('模型', 'Model') + '<input type="text" id="ppt-ai-model" value="' + esc(s.model) + '" placeholder="gpt-image-1"></label>' +
            '</div>' +
            '<label class="ppt-dialog-row">' + t('API 根地址（HTTPS）', 'API base URL (HTTPS)') + '<input type="text" id="ppt-ai-base" value="' + esc(s.base) + '" placeholder="https://api.openai.com/v1"></label>' +
            '<label class="ppt-dialog-row">' + t('API Key', 'API key') + '<input type="password" id="ppt-ai-key" value="' + esc(s.key) + '" placeholder="sk-..." autocomplete="off"></label>' +
            '<label class="ppt-dialog-row" style="flex-direction:row;align-items:center;gap:6px;font-size:12px"><input type="checkbox" id="ppt-ai-remember"' + (s.remember ? ' checked' : '') + '> ' + t('在本机记住 Key（只存这个浏览器）', 'Remember the key on this device (this browser only)') + '</label>' +
            '<label class="ppt-dialog-row">' + t('画面描述', 'Prompt') + '<textarea id="ppt-ai-prompt">' + esc(title ? t('为幻灯片「' + title + '」配一张简洁的示意图，无文字', 'A clean illustration for the slide "' + title + '", no text') : t('一张简洁的幻灯片配图，无文字', 'A clean slide illustration, no text')) + '</textarea></label>' +
            '<div class="ppt-dialog-grid">' +
            '<label class="ppt-dialog-row" id="ppt-ai-size-row">' + t('尺寸', 'Size') + '<select id="ppt-ai-size">' +
            '<option value="auto"' + (s.size === 'auto' ? ' selected' : '') + '>' + t('自动', 'Auto') + '</option>' +
            '<option value="1024x1024"' + (s.size === '1024x1024' ? ' selected' : '') + '>1024×1024</option>' +
            '<option value="1536x1024"' + (s.size === '1536x1024' ? ' selected' : '') + '>1536×1024</option>' +
            '<option value="1024x1536"' + (s.size === '1024x1536' ? ' selected' : '') + '>1024×1536</option></select></label>' +
            '<label class="ppt-dialog-row" id="ppt-ai-ratio-row">' + t('画幅比例', 'Aspect ratio') + '<select id="ppt-ai-ratio">' +
            ['auto', '1:1', '16:9', '9:16', '4:3', '3:4'].map(function (r) {
                return '<option value="' + r + '"' + (s.ratio === r ? ' selected' : '') + '>' + (r === 'auto' ? t('自动', 'Auto') : r) + '</option>';
            }).join('') + '</select></label>' +
            '</div>' +
            '<p class="ppt-dialog-note" id="ppt-ai-status">' + t('请求由浏览器直接发给你填的服务；有些生图站不允许网页直连，会报跨域错误。', 'Requests go straight from your browser to the service; some sites block browser calls with a CORS error.') +
            ' <a href="docs.html#image-cors" target="_blank" rel="noopener">' + t('跨域解决办法', 'CORS workarounds') + '</a></p>' +
            '</div><footer><button type="button" class="ppt-btn ghost" data-close-aiimg>' + t('取消', 'Cancel') + '</button>' +
            '<button type="button" class="ppt-btn primary" id="ppt-ai-go"><i class="ri-sparkling-line"></i>' + t('生成并插入', 'Generate & insert') + '</button></footer></div></div>');
        var mask = $('#ppt-aiimg-mask');
        if (!mask) return;
        var status = $('#ppt-ai-status');
        function syncRows() {
            var f = $('#ppt-ai-format').value;
            var sr = $('#ppt-ai-size-row'), rr = $('#ppt-ai-ratio-row');
            if (sr) sr.style.display = f === 'images' ? '' : 'none';
            if (rr) rr.style.display = f === 'gemini' ? '' : 'none';
        }
        syncRows();
        var fmt = $('#ppt-ai-format');
        if (fmt) fmt.addEventListener('change', function () {
            var f = this.value;
            var baseEl = $('#ppt-ai-base'), modelEl = $('#ppt-ai-model');
            if (f === 'gemini') {
                if (baseEl && !baseEl.value.trim()) baseEl.value = 'https://generativelanguage.googleapis.com/v1beta';
                if (modelEl && (!modelEl.value.trim() || modelEl.value === 'gpt-image-1')) modelEl.value = 'gemini-2.5-flash-image';
            } else {
                if (baseEl && !baseEl.value.trim()) baseEl.value = 'https://api.openai.com/v1';
                if (modelEl && (!modelEl.value.trim() || modelEl.value === 'gemini-2.5-flash-image')) modelEl.value = 'gpt-image-1';
            }
            syncRows();
        });
        mask.addEventListener('click', function (e) {
            if (e.target === mask || e.target.closest('[data-close-aiimg]')) mask.remove();
        });
        var go = $('#ppt-ai-go');
        if (go) go.addEventListener('click', function () {
            var format = $('#ppt-ai-format').value === 'gemini' ? 'gemini' : 'images';
            var base = ($('#ppt-ai-base').value || '').trim().replace(/\/+$/, '');
            var model = ($('#ppt-ai-model').value || '').trim();
            var key = ($('#ppt-ai-key').value || '').trim();
            var prompt = ($('#ppt-ai-prompt').value || '').trim();
            var remember = !!$('#ppt-ai-remember').checked;
            var size = $('#ppt-ai-size').value;
            var ratio = $('#ppt-ai-ratio').value;
            var settings = { format: format, base: base, model: model, key: key, remember: remember, size: size, ratio: ratio };
            if (!/^https:\/\//i.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(base)) {
                status.textContent = t('根地址需要是 https:// 开头（本机调试可用 http://localhost）。', 'Base URL must start with https:// (http://localhost is allowed for local testing).');
                return;
            }
            if (!model || !prompt) { status.textContent = t('模型和画面描述都要填。', 'Model and prompt are required.'); return; }
            savePptImgSettings(settings);
            go.disabled = true;
            go.innerHTML = '<i class="ri-loader-4-line ppt-spin"></i>' + t('正在生成…', 'Generating…');
            status.textContent = t('正在等 ' + base.replace(/^https?:\/\//, '').split('/')[0] + ' 返回图片…', 'Waiting for ' + base.replace(/^https?:\/\//, '').split('/')[0] + ' to return an image…');
            var endpoint, headers, body;
            if (format === 'images') {
                endpoint = /\/images\/generations$/i.test(base) ? base : (base + '/images/generations');
                headers = { 'Content-Type': 'application/json' };
                if (key) headers.Authorization = 'Bearer ' + key;
                var payload = { model: model, prompt: prompt, n: 1 };
                if (size && size !== 'auto') payload.size = size;
                body = JSON.stringify(payload);
            } else {
                endpoint = /:generateContent$/i.test(base) ? base : (base + '/models/' + encodeURIComponent(model) + ':generateContent');
                headers = { 'Content-Type': 'application/json' };
                if (key) headers['x-goog-api-key'] = key;
                var genCfg = { responseModalities: ['TEXT', 'IMAGE'] };
                if (ratio && ratio !== 'auto') genCfg.imageConfig = { aspectRatio: ratio };
                body = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: genCfg });
            }
            var ctrl = new AbortController();
            var timer = setTimeout(function () { ctrl.abort(); }, 180000);
            fetch(endpoint, { method: 'POST', headers: headers, body: body, signal: ctrl.signal, credentials: 'omit', cache: 'no-store' })
                .then(function (r) {
                    return r.text().then(function (txt) {
                        var data = null;
                        try { data = JSON.parse(txt); } catch (e) { data = null; }
                        if (!r.ok) {
                            var detail = data && data.error && (data.error.message || data.error) || txt.slice(0, 160);
                            throw new Error('HTTP ' + r.status + (detail ? ' · ' + detail : ''));
                        }
                        if (!data) throw new Error(t('接口没有返回 JSON，请确认填的是 API 地址而不是网站首页。', 'The endpoint did not return JSON; make sure this is the API URL.'));
                        return data;
                    });
                })
                .then(function (data) {
                    var imgs = extractAiImages(data, format);
                    if (!imgs.length) throw new Error(t('请求成功但没有拿到图片，请确认模型支持生图。', 'The request succeeded but returned no image; check that the model supports image output.'));
                    var src = imgs[0];
                    if (/^https?:\/\//i.test(src)) return fetchImageUrlToDataUrl(src);
                    return compressImageDataUrl(src, 1600);
                })
                .then(function (dataUrl) {
                    return addImageDataUrl(dataUrl);
                })
                .then(function () {
                    mask.remove();
                    toast(t('配图已插入到这一页', 'Image inserted'), 'ri-magic-line');
                })
                .catch(function (err) {
                    clearTimeout(timer);
                    go.disabled = false;
                    go.innerHTML = '<i class="ri-sparkling-line"></i>' + t('生成并插入', 'Generate & insert');
                    var msg = err && err.name === 'AbortError' ? t('等待超时，请稍后再试。', 'Timed out; try again later.') : (err && err.message ? err.message : String(err));
                    var hint = /Failed to fetch|NetworkError|Load failed/i.test(msg)
                        ? t('（请求没发出去：检查网络，或对方不允许浏览器跨域——点上面的「跨域解决办法」。）', ' (Request did not go out: check the network, or the site blocks browser CORS — see the CORS workarounds link above.)')
                        : '';
                    status.textContent = t('生成失败：', 'Generation failed: ') + msg.slice(0, 220) + hint;
                });
        });
    }

    /* ---------- 画布上的元素拖动 / 缩放 / 旋转 ---------- */

    function beginElementDrag(e, el, node, scale, onMove, onDone) {
        if (!el) return;
        var handleEl = e.target.closest ? e.target.closest('[data-handle],[data-lm-el-handle]') : null;
        var handle = handleEl ? (handleEl.getAttribute('data-handle') || handleEl.getAttribute('data-lm-el-handle')) : 'move';
        if (handle === 'move' && el.locked) return;
        e.preventDefault();
        var sx = e.clientX, sy = e.clientY;
        var ox = el.x, oy = el.y, ow = el.w, oh = el.h, orot = el.rot || 0;
        var rect = node ? node.getBoundingClientRect() : null;
        var cx = rect ? rect.left + rect.width / 2 : 0, cy = rect ? rect.top + rect.height / 2 : 0;
        function move(ev) {
            var dx = (ev.clientX - sx) / scale, dy = (ev.clientY - sy) / scale;
            if (handle === 'rot') {
                var ang = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90;
                if (ev.shiftKey) ang = Math.round(ang / 15) * 15;
                el.rot = Math.round(((ang + 540) % 360) - 180);
            } else if (handle === 'move') {
                el.x = Math.round(clampNum(ox + dx, -800, CANVAS_W + 800, ox) / 2) * 2;
                el.y = Math.round(clampNum(oy + dy, -800, CANVAS_H + 800, oy) / 2) * 2;
            } else {
                var rad = -orot * Math.PI / 180;
                var ldx = dx * Math.cos(rad) - dy * Math.sin(rad);
                var ldy = dx * Math.sin(rad) + dy * Math.cos(rad);
                var minS = 12;
                if (handle === 'se') {
                    el.w = Math.max(minS, ow + ldx); el.h = Math.max(minS, oh + ldy);
                } else if (handle === 'sw') {
                    var nw1 = Math.max(minS, ow - ldx); el.x = ox + (ow - nw1); el.w = nw1;
                    el.h = Math.max(minS, oh + ldy);
                } else if (handle === 'ne') {
                    el.w = Math.max(minS, ow + ldx);
                    var nh1 = Math.max(minS, oh - ldy); el.y = oy + (oh - nh1); el.h = nh1;
                } else if (handle === 'nw') {
                    var nw2 = Math.max(minS, ow - ldx); el.x = ox + (ow - nw2); el.w = nw2;
                    var nh2 = Math.max(minS, oh - ldy); el.y = oy + (oh - nh2); el.h = nh2;
                }
            }
            onMove(el);
        }
        function up() {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            onDone(el);
        }
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
    }

    function fitCanvas() {
        var wrap = $('#ppt-canvas');
        var outer = $('#ppt-canvas-wrap');
        if (!wrap || !outer) return;
        var availW = Math.max(120, outer.clientWidth - 44);
        var availH = Math.max(80, outer.clientHeight - 44);
        var scale = Math.min(availW / CANVAS_W, availH / CANVAS_H);
        state.canvasScale = scale;
        wrap.style.width = Math.round(CANVAS_W * scale) + 'px';
        wrap.style.height = Math.round(CANVAS_H * scale) + 'px';
        var slide = wrap.querySelector('.ppt-slide');
        if (slide) {
            slide.style.transform = 'scale(' + scale + ')';
            slide.style.setProperty('--ppt-inv', String(1 / Math.max(0.05, scale)));
        }
    }

    function refreshListSoon() {
        clearTimeout(listTimer);
        listTimer = setTimeout(renderList, 420);
    }

    /* ================= 画布直接改字 ================= */

    function readLines(node) {
        var out = [];
        Array.prototype.forEach.call(node.childNodes, function (n) {
            if (n.nodeType === 3) {
                String(n.textContent || '').split('\n').forEach(function (x) { out.push(x); });
            } else if (n.nodeType === 1) {
                if (n.tagName === 'BR') out.push('');
                else String(n.innerText || n.textContent || '').split('\n').forEach(function (x) { out.push(x); });
            }
        });
        return out.map(function (x) {
            return String(x).replace(/\u00a0/g, ' ').replace(/\s+$/g, '').trim();
        }).filter(Boolean);
    }

    function onPastePlain(e) {
        e.preventDefault();
        var text = '';
        try { text = (e.clipboardData || window.clipboardData).getData('text/plain') || ''; } catch (err) { text = ''; }
        try { document.execCommand('insertText', false, text); } catch (err) {
            var sel = window.getSelection();
            if (!sel || !sel.rangeCount) return;
            var range = sel.getRangeAt(0);
            range.deleteContents();
            range.insertNode(document.createTextNode(text));
            range.collapse(false);
        }
    }

    function bindCanvasEditing() {
        var wrap = $('#ppt-canvas');
        if (!wrap) return;
        $all('[data-edit]', wrap).forEach(function (node) {
            node.addEventListener('input', function () {
                var s = state.deck.slides[state.index];
                if (!s) return;
                var path = node.getAttribute('data-edit');
                if (path === 'bullets' || /\.bullets$/.test(path)) {
                    setByPath(s, path, readLines(node));
                } else {
                    setByPath(s, path, String(node.innerText || '').replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n'));
                }
                touch();
                refreshListSoon();
            });
            node.addEventListener('paste', onPastePlain);
            node.addEventListener('keydown', function (e) {
                if (e.key === 'Escape') { e.preventDefault(); node.blur(); }
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); node.blur(); }
            });
        });
        /* 自由元素文字（slide.elements）与自定义排版自由文本（slide.customText） */
        $all('.ppt-el-text-inner[contenteditable="true"]', wrap).forEach(function (node) {
            node.addEventListener('input', function () {
                var s = state.deck.slides[state.index];
                if (!s) return;
                var wrapEl = node.closest('[data-el-id],[data-custom-el]');
                if (!wrapEl) return;
                var text = String(node.innerText || '').replace(/\u00a0/g, ' ');
                if (wrapEl.hasAttribute('data-el-id')) {
                    var el = (s.elements || []).filter(function (x) { return x.id === wrapEl.getAttribute('data-el-id'); })[0];
                    if (el) el.text = text.slice(0, 4000);
                } else {
                    s.customText = s.customText || {};
                    s.customText[wrapEl.getAttribute('data-custom-el')] = text.slice(0, 1200);
                }
                touch();
                refreshListSoon();
            });
            node.addEventListener('paste', onPastePlain);
            node.addEventListener('keydown', function (e) {
                if (e.key === 'Escape') { e.preventDefault(); node.blur(); }
            });
        });
    }

    function touch() {
        if (!state.deck) return;
        state.deck.updatedAt = Date.now();
        var e = $('#ppt-save-state');
        if (e) e.textContent = t('正在保存…', 'Saving…');
        saveDraft(state.deck);
    }

    function setDeck(deck) {
        state.deck = normalizeDeck(deck);
        state.index = 0;
        state.selectedEl = null;
        state.editingEl = null;
        state.editingCustom = null;
        closeDrawer();
        if (!stage) return;
        renderAll();
        saveDraft(state.deck);
        var d = state.deck;
        preloadDeckMedia(d).then(function () { if (stage && state.deck === d) { renderCanvas(); renderList(); } });
    }

    function go(n) {
        if (!state.deck) return;
        var next = clamp(n, 0, state.deck.slides.length - 1);
        if (next === state.index) return;
        state.index = next;
        state.selectedEl = null;
        state.editingEl = null;
        state.editingCustom = null;
        renderCanvas();
        renderList();
        if (window.innerWidth <= 900) closeDrawer();
    }

    /* ================= 增删改排 ================= */

    var LAYOUT_ICONS = {
        cover: 'ri-image-line', bullets: 'ri-list-unordered', section: 'ri-hashtag', two: 'ri-layout-column-line',
        cards: 'ri-layout-grid-line', stats: 'ri-bar-chart-2-line', timeline: 'ri-flow-chart', quote: 'ri-double-quotes-l', end: 'ri-flag-line'
    };

    function addSlideWithLayout(layoutId) {
        var deck = state.deck;
        var layout = layoutId || 'bullets';
        if (isCustomLayoutId(layout) && !customLayoutSpec(layout, deck)) layout = 'bullets';
        if (isCustomLayoutId(layout)) {
            deck.customLayouts = deck.customLayouts || {};
            deck.customLayouts[layout] = JSON.parse(JSON.stringify(customLayoutSpec(layout, deck)));
        }
        var s = emptySlide(layout);
        deck.slides.splice(state.index + 1, 0, s);
        state.index++;
        renderAll();
        touch();
        var tEl = $('#ppt-canvas [data-edit="title"]');
        if (tEl) { try { tEl.focus(); } catch (e) { /* 忽略 */ } }
    }

    /* 新建一页：先选样式（内置版式 + 自己做的自定义排版） */
    function openSlidePicker() {
        if (!stage || $('#ppt-add-mask')) return;
        var builtin = LAYOUTS.map(function (l) {
            var name = lang() === 'en' ? l.en : l.name;
            return '<button type="button" class="ppt-style-opt" data-pick-layout="' + l.id + '">' +
                '<i class="' + (LAYOUT_ICONS[l.id] || 'ri-layout-row') + '"></i><b>' + esc(name) + '</b></button>';
        }).join('');
        var customs = loadCustomLayouts();
        var customHtml = customs.map(function (c) {
            return '<button type="button" class="ppt-style-opt" data-pick-layout="' + esc(c.id) + '">' +
                '<em>' + t('自定义', 'Custom') + '</em><i class="ri-shape-2-line"></i><b>' + esc(c.name) + '</b></button>';
        }).join('');
        if (!customs.length) {
            customHtml = '<div class="ppt-lm-empty">' + t('还没有自定义排版。到「管理自定义排版」里新建一套：拖动标题、要点、装饰线的位置，保存后就会出现在这里。',
                'No custom layouts yet. Open Manage custom layouts, drag the title, bullets and rule into place, then save — it will show up here.') + '</div>';
        }
        stage.insertAdjacentHTML('beforeend',
            '<div class="ppt-mask" id="ppt-add-mask"><div class="ppt-modal" role="dialog" aria-modal="true" aria-label="' + t('选择样式', 'Choose a layout') + '">' +
            '<header><i class="ri-layout-masonry-line" style="color:#e6c78a"></i><span>' + t('新建页面 · 选择样式', 'New slide · choose a layout') + '</span>' +
            '<button type="button" class="ppt-icon" data-close-picker title="' + t('关闭', 'Close') + '"><i class="ri-close-line"></i></button></header>' +
            '<div class="body">' +
            '<div class="ppt-style-sec">' + t('内置版式', 'Built-in layouts') + '</div>' +
            '<div class="ppt-style-grid">' + builtin + '</div>' +
            '<div class="ppt-style-sec">' + t('我的自定义排版', 'My custom layouts') + '</div>' +
            '<div class="ppt-style-grid">' + customHtml + '</div>' +
            '</div>' +
            '<footer>' +
            '<button type="button" class="ppt-btn ghost" id="ppt-add-manage"><i class="ri-shape-2-line"></i>' + t('管理自定义排版', 'Manage custom layouts') + '</button>' +
            '<button type="button" class="ppt-btn" id="ppt-add-cancel">' + t('取消', 'Cancel') + '</button>' +
            '</footer></div></div>');
        var mask = $('#ppt-add-mask');
        if (!mask) return;
        mask.addEventListener('click', function (e) {
            if (e.target === mask || e.target.closest('[data-close-picker]') || e.target.closest('#ppt-add-cancel')) { mask.remove(); return; }
            var opt = e.target.closest('[data-pick-layout]');
            if (opt) {
                var id = opt.getAttribute('data-pick-layout');
                mask.remove();
                addSlideWithLayout(id);
            }
        });
        var manage = $('#ppt-add-manage');
        if (manage) manage.addEventListener('click', function () { mask.remove(); openLayoutManager(); });
    }

    /* ================= 自定义排版管理器 ================= */

    var lmState = { editingId: null, draft: null, selected: 'title', newBase: 'bullets' };

    function lmNewDraft(base) {
        return { v: 2, id: CUSTOM_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: t('我的排版', 'My layout'), bg: 'bg', bgImage: '', comps: customCompDefaults(base || 'bullets'), extras: [] };
    }

    function lmLoadSpec(spec) {
        lmState.editingId = spec ? spec.id : null;
        lmState.draft = JSON.parse(JSON.stringify(spec || lmNewDraft('bullets')));
        lmState.draft.comps = normalizeCustomComps(lmState.draft.comps);
        lmState.draft.extras = normalizeElements(lmState.draft.extras || []);
        lmState.draft.bgImage = typeof lmState.draft.bgImage === 'string' ? lmState.draft.bgImage : '';
        lmState.selected = 'title';
    }
    function lmSelectedExtra() {
        var d = lmState.draft;
        if (!d || !lmState.selected || lmState.selected.indexOf('x:') !== 0) return null;
        var id = lmState.selected.slice(2);
        var list = d.extras || [];
        for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
        return null;
    }
    function lmAddExtra(kind) {
        var d = lmState.draft;
        if (!d) return;
        d.extras = d.extras || [];
        var type = kind === 'line' ? 'shape' : kind;
        var opts = { x: 180 + (d.extras.length % 6) * 28, y: 200 + (d.extras.length % 6) * 28, w: 380, h: 120 };
        if (kind === 'text') { opts.text = t('自由文字，可在每页单独改写', 'Free text, editable per slide'); opts.size = 28; opts.w = 420; opts.h = 100; }
        if (kind === 'line') { opts.shape = 'line'; opts.w = 360; opts.h = 6; opts.fill = 'accent'; }
        if (kind === 'image') { opts.w = 320; opts.h = 200; opts.fit = 'cover'; }
        if (kind === 'video') { opts.w = 480; opts.h = 270; }
        if (kind === 'shape') { opts.w = 260; opts.h = 160; }
        var ex = emptyElement(type, opts);
        d.extras.push(ex);
        lmState.selected = 'x:' + ex.id;
        renderLmEditor();
    }

    function openLayoutManager(editId) {
        if (!stage) return;
        var old = $('#ppt-lm-mask');
        if (old) old.remove();
        var list = loadCustomLayouts();
        var spec = editId ? customLayoutById(editId) : (list[0] || null);
        lmLoadSpec(spec ? JSON.parse(JSON.stringify(spec)) : null);
        if (spec) lmState.draft.id = spec.id;
        stage.insertAdjacentHTML('beforeend',
            '<div class="ppt-mask ppt-lm-modal" id="ppt-lm-mask"><div class="ppt-modal" role="dialog" aria-modal="true" aria-label="' + t('自定义排版样式', 'Custom layout styles') + '">' +
            '<header><i class="ri-shape-2-line" style="color:#e6c78a"></i><span>' + t('自定义排版样式', 'Custom layout styles') + '</span>' +
            '<button type="button" class="ppt-icon" data-close-lm title="' + t('关闭', 'Close') + '"><i class="ri-close-line"></i></button></header>' +
            '<div class="body ppt-lm-body">' +
            '<aside class="ppt-lm-side" id="ppt-lm-side"></aside>' +
            '<div class="ppt-lm-main" id="ppt-lm-main"></div>' +
            '</div></div></div>');
        var mask = $('#ppt-lm-mask');
        if (!mask) return;
        mask.addEventListener('click', function (e) {
            if (e.target === mask || e.target.closest('[data-close-lm]')) { closeLayoutManager(); }
        });
        renderLmSide();
        renderLmEditor();
    }

    function closeLayoutManager() {
        var m = $('#ppt-lm-mask');
        if (m) m.remove();
        renderAll();
    }

    function renderLmSide() {
        var side = $('#ppt-lm-side');
        if (!side) return;
        var list = loadCustomLayouts();
        side.innerHTML = list.map(function (c) {
            return '<button type="button" class="ppt-lm-item' + (c.id === lmState.editingId ? ' active' : '') + '" data-lm-id="' + esc(c.id) + '"><i class="ri-shape-2-line"></i><span>' + esc(c.name) + '</span></button>';
        }).join('') +
            '<button type="button" class="ppt-btn ghost" id="ppt-lm-new" style="height:30px;font-size:12px;margin-top:4px"><i class="ri-add-line"></i>' + t('新建样式', 'New style') + '</button>' +
            '<button type="button" class="ppt-btn ghost" id="ppt-lm-import" style="height:30px;font-size:12px"><i class="ri-upload-2-line"></i>' + t('导入 JSON', 'Import JSON') + '</button>' +
            '<p class="ppt-lm-empty" style="margin-top:6px">' + t('样式只保存在本机；点右侧「导出 JSON」可以发给别人，对方在这里导入就能用。', 'Layouts stay on this device. Use Export JSON on the right to share one; others import it here.') + '</p>';
        side.querySelectorAll('[data-lm-id]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var spec = customLayoutById(btn.getAttribute('data-lm-id'));
                if (!spec) return;
                lmLoadSpec(JSON.parse(JSON.stringify(spec)));
                lmState.draft.id = spec.id;
                renderLmSide();
                renderLmEditor();
            });
        });
        var nb = $('#ppt-lm-new');
        if (nb) nb.addEventListener('click', function () {
            lmLoadSpec(lmNewDraft('bullets'));
            renderLmSide();
            renderLmEditor();
        });
        var ib = $('#ppt-lm-import');
        if (ib) ib.addEventListener('click', lmImportJson);
    }

    function renderLmEditor() {
        var main = $('#ppt-lm-main');
        if (!main || !lmState.draft) return;
        var d = lmState.draft;
        main.innerHTML =
            '<div class="ppt-lm-top">' +
            '<label style="font-size:11px;color:#8f95a6;flex:none">' + t('样式名称', 'Style name') + '</label>' +
            '<input class="ppt-input" id="ppt-lm-name" maxlength="40" value="' + esc(d.name) + '" placeholder="' + t('例如：左图右文', 'e.g. Image left, text right') + '">' +
            '<select class="ppt-input" id="ppt-lm-bg" title="' + t('页面底色', 'Slide background') + '">' +
            '<option value="bg"' + (d.bg === 'bg' ? ' selected' : '') + '>' + t('默认底色', 'Default background') + '</option>' +
            '<option value="surface"' + (d.bg === 'surface' ? ' selected' : '') + '>' + t('次级底色', 'Surface background') + '</option>' +
            '</select>' +
            '</div>' +
            '<div class="ppt-lm-stage" id="ppt-lm-stage"><div class="ppt-lm-stage-inner" id="ppt-lm-inner">' +
            '<div id="ppt-lm-preview"></div><div id="ppt-lm-hot"></div></div></div>' +
            '<div class="ppt-lm-comp" id="ppt-lm-comps">' + CUSTOM_COMPS.map(function (c) {
                var on = d.comps[c.key] && d.comps[c.key].show;
                return '<button type="button" data-lm-comp="' + c.key + '" class="' + (lmState.selected === c.key ? 'on' : '') + (on ? '' : ' off') + '" title="' + (on ? t('已显示，点一下选中并调整', 'Visible — click to select and adjust') : t('已隐藏，点一下选中后勾选「显示」', 'Hidden — select it, then tick Show')) + '">' +
                    '<span style="opacity:' + (on ? '1' : '.5') + '">' + (lang() === 'en' ? c.en : c.name) + '</span></button>';
            }).join('') +
            (d.extras || []).map(function (ex) {
                var icon = ex.type === 'image' ? 'ri-image-line' : ex.type === 'video' ? 'ri-video-line' : ex.type === 'shape' ? 'ri-shape-line' : 'ri-text';
                var label = ex.type === 'text' ? ((ex.text || '').trim().slice(0, 8) || t('文本', 'Text')) : ex.type === 'image' ? t('图片', 'Image') : ex.type === 'video' ? t('视频', 'Video') : (ex.shape === 'line' ? t('线条', 'Line') : t('形状', 'Shape'));
                return '<button type="button" data-lm-comp="x:' + esc(ex.id) + '" class="ppt-lm-extra' + (lmState.selected === 'x:' + ex.id ? ' on' : '') + '"><i class="' + icon + '" style="font-size:12px"></i><span>' + esc(label) + '</span></button>';
            }).join('') +
            '<div class="ppt-lm-addrow" style="width:100%;margin-top:2px"><span>' + t('添加组件', 'Add component') + '</span>' +
            '<button type="button" data-lm-add="text"><i class="ri-text"></i>' + t('文本', 'Text') + '</button>' +
            '<button type="button" data-lm-add="image"><i class="ri-image-add-line"></i>' + t('图片', 'Image') + '</button>' +
            '<button type="button" data-lm-add="video"><i class="ri-video-add-line"></i>' + t('视频', 'Video') + '</button>' +
            '<button type="button" data-lm-add="shape"><i class="ri-shape-line"></i>' + t('形状', 'Shape') + '</button>' +
            '<button type="button" data-lm-add="line"><i class="ri-subtract-line"></i>' + t('线条', 'Line') + '</button>' +
            '<button type="button" data-lm-add="bgimage"><i class="ri-image-line"></i>' + t('背景图', 'Background') + '</button>' +
            (d.bgImage ? '<button type="button" data-lm-add="clearbg"><i class="ri-close-line"></i>' + t('清除背景图', 'Clear background') + '</button>' : '') +
            '</div></div>' +
            '<div class="ppt-lm-props" id="ppt-lm-props"></div>' +
            '<div class="ppt-lm-actions">' +
            '<button type="button" class="ppt-btn primary" id="ppt-lm-save"><i class="ri-save-line"></i>' + t('保存样式', 'Save style') + '</button>' +
            '<button type="button" class="ppt-btn" id="ppt-lm-copy"><i class="ri-file-copy-line"></i>' + t('另存为副本', 'Save as copy') + '</button>' +
            '<button type="button" class="ppt-btn ghost" id="ppt-lm-export"><i class="ri-file-code-line"></i>' + t('导出 JSON', 'Export JSON') + '</button>' +
            (lmState.editingId ? '<button type="button" class="ppt-btn ghost" id="ppt-lm-del" style="color:#ff9b9b"><i class="ri-delete-bin-6-line"></i>' + t('删除样式', 'Delete style') + '</button>' : '') +
            '</div>' +
            '<p class="ppt-lm-empty">' + t('在预览里直接拖动组件就能改位置；右下角小方块调宽度。点上面的组件名也能选中它。', 'Drag a component in the preview to move it; drag the small square at its corner to resize. You can also pick one by its name above.') + '</p>';

        var nameEl = $('#ppt-lm-name');
        if (nameEl) nameEl.addEventListener('input', function () { d.name = this.value.slice(0, 40); });
        var bgEl = $('#ppt-lm-bg');
        if (bgEl) bgEl.addEventListener('change', function () { d.bg = this.value === 'surface' ? 'surface' : 'bg'; renderLmPreview(); });
        var compsEl = $('#ppt-lm-comps');
        if (compsEl) compsEl.addEventListener('click', function (e) {
            var addBtn = e.target.closest('[data-lm-add]');
            if (addBtn) {
                var kind = addBtn.getAttribute('data-lm-add');
                if (kind === 'bgimage') {
                    var inp = document.createElement('input');
                    inp.type = 'file'; inp.accept = 'image/*'; inp.style.display = 'none';
                    document.body.appendChild(inp);
                    inp.addEventListener('change', function () {
                        var f = inp.files && inp.files[0];
                        if (f) {
                            compressImageFile(f, 1600).then(function (url) {
                                lmState.draft.bgImage = url;
                                renderLmEditor();
                            }).catch(function (err) {
                                toast(t('背景图处理失败：', 'Could not process background: ') + (err && err.message ? err.message : err), 'ri-error-warning-line');
                            });
                        }
                        inp.remove();
                    });
                    inp.click();
                } else if (kind === 'clearbg') {
                    lmState.draft.bgImage = '';
                    renderLmEditor();
                } else {
                    lmAddExtra(kind);
                }
                return;
            }
            var b = e.target.closest('[data-lm-comp]');
            if (!b) return;
            lmState.selected = b.getAttribute('data-lm-comp');
            renderLmEditor();
        });
        var saveBtn = $('#ppt-lm-save');
        if (saveBtn) saveBtn.addEventListener('click', function () { lmSave(false); });
        var copyBtn = $('#ppt-lm-copy');
        if (copyBtn) copyBtn.addEventListener('click', function () { lmSave(true); });
        var expBtn = $('#ppt-lm-export');
        if (expBtn) expBtn.addEventListener('click', lmExportJson);
        var delBtn = $('#ppt-lm-del');
        if (delBtn) delBtn.addEventListener('click', lmDelete);
        renderLmPreview();
        renderLmProps();
    }

    function lmStageScale() {
        var st = $('#ppt-lm-stage');
        if (!st) return 1;
        return Math.max(0.15, (st.clientWidth || 640) / CANVAS_W);
    }

    function lmFitStage() {
        var st = $('#ppt-lm-stage');
        if (!st) return;
        st.style.height = Math.round((st.clientWidth || 640) * CANVAS_H / CANVAS_W) + 'px';
        var inner = $('#ppt-lm-inner');
        var sc = lmStageScale();
        if (inner) inner.style.transform = 'scale(' + sc + ')';
        var slide = $('#ppt-lm-preview .ppt-slide');
        if (slide) slide.style.setProperty('--ppt-inv', String(1 / Math.max(0.05, sc)));
    }

    function renderLmPreview() {
        var d = lmState.draft;
        if (!d) return;
        lmFitStage();
        var host = $('#ppt-lm-preview');
        if (host) {
            var deck = customSampleDeck(d);
            host.innerHTML = slideFrame(deck.slides[0], deck, { editable: false, preview: true, index: 1, total: 5 });
        }
        var hot = $('#ppt-lm-hot');
        if (!hot) return;
        hot.innerHTML = CUSTOM_COMPS.filter(function (def) { return d.comps[def.key] && d.comps[def.key].show; }).map(function (def) {
            var c = d.comps[def.key];
            var h = def.key === 'rule' ? (c.h || 5) : Math.max(28, Math.round(c.size * 1.5));
            return '<div class="ppt-lm-hot' + (lmState.selected === def.key ? ' active' : '') + '" data-lm-box="' + def.key + '" style="left:' + c.x + 'px;top:' + c.y + 'px;width:' + c.w + 'px;height:' + h + 'px">' +
                '<b>' + (lang() === 'en' ? def.en : def.name) + '</b>' + (def.key === 'rule' || def.key === 'bullets' || def.key === 'title' || def.key === 'quote' ? '<span class="ppt-lm-handle" data-lm-handle="' + def.key + '"></span>' : '') + '</div>';
        }).join('') +
        (d.extras || []).map(function (ex) {
            var label = ex.type === 'text' ? t('文本', 'Text') : ex.type === 'image' ? t('图片', 'Image') : ex.type === 'video' ? t('视频', 'Video') : (ex.shape === 'line' ? t('线条', 'Line') : t('形状', 'Shape'));
            var rotStyle = ex.rot ? ';transform:rotate(' + ex.rot + 'deg)' : '';
            return '<div class="ppt-lm-hot ppt-lm-hot-el' + (lmState.selected === 'x:' + ex.id ? ' active' : '') + '" data-lm-el="' + esc(ex.id) + '" style="left:' + ex.x + 'px;top:' + ex.y + 'px;width:' + ex.w + 'px;height:' + ex.h + 'px' + rotStyle + '">' +
                '<b>' + label + '</b><span class="ppt-lm-handle" data-lm-el-handle="se"></span><span class="ppt-lm-rot" data-lm-el-handle="rot"></span></div>';
        }).join('');
        bindLmHot(hot);
    }

    function syncLmSelection() {
        $all('#ppt-lm-hot .ppt-lm-hot').forEach(function (el) {
            el.classList.toggle('active', el.getAttribute('data-lm-box') === lmState.selected);
        });
        $all('#ppt-lm-comps [data-lm-comp]').forEach(function (btn) {
            btn.classList.toggle('on', btn.getAttribute('data-lm-comp') === lmState.selected);
        });
        renderLmProps();
    }

    function syncLmPropsValues() {
        var extra = lmSelectedExtra();
        if (extra) {
            ['x', 'y', 'w', 'h', 'rot', 'opacity'].forEach(function (k) {
                var inp = document.querySelector('#ppt-lm-props [data-eprop="' + k + '"]');
                if (inp && document.activeElement !== inp) inp.value = k === 'opacity' ? (Math.round(extra.opacity * 100) / 100) : Math.round(extra[k]);
            });
            return;
        }
        var c = lmState.draft && lmState.draft.comps[lmState.selected];
        if (!c) return;
        var map = { x: c.x, y: c.y, w: c.w, h: c.h || 5, size: c.size };
        Object.keys(map).forEach(function (k) {
            var el = $('#ppt-lm-prop-' + k);
            if (el && document.activeElement !== el) el.value = Math.round(map[k]);
        });
    }

    function bindLmHot(hot) {
        if (!hot) return;
        hot.onpointerdown = function (e) {
            var elBox = e.target.closest('[data-lm-el]');
            if (elBox && lmState.draft) {
                var eid = elBox.getAttribute('data-lm-el');
                var extra = (lmState.draft.extras || []).filter(function (x) { return x.id === eid; })[0];
                if (!extra) return;
                lmState.selected = 'x:' + eid;
                syncLmSelection();
                beginElementDrag(e, extra, elBox, lmStageScale(), function () {
                    renderLmPreview();
                    syncLmPropsValues();
                }, function () {
                    renderLmPreview();
                    renderLmProps();
                });
                return;
            }
            var box = e.target.closest('[data-lm-box]');
            if (!box || !lmState.draft) return;
            var key = box.getAttribute('data-lm-box');
            if (lmState.selected !== key) { lmState.selected = key; syncLmSelection(); }
            var c = lmState.draft.comps[key];
            if (!c) return;
            var isRule = key === 'rule';
            var resize = !!e.target.closest('[data-lm-handle]');
            var scale = lmStageScale();
            var sx = e.clientX, sy = e.clientY, ox = c.x, oy = c.y, ow = c.w, oh = c.h;
            e.preventDefault();
            function move(ev) {
                var dx = (ev.clientX - sx) / scale, dy = (ev.clientY - sy) / scale;
                if (resize) {
                    c.w = clampNum(ow + dx, 20, CANVAS_W - c.x, c.w);
                    if (isRule) c.h = clampNum((oh || 5) + dy, 1, 60, c.h || 5);
                } else {
                    c.x = Math.round(clampNum(ox + dx, 0, Math.max(0, CANVAS_W - c.w), c.x) / 2) * 2;
                    c.y = Math.round(clampNum(oy + dy, 0, Math.max(0, CANVAS_H - 24), c.y) / 2) * 2;
                }
                renderLmPreview();
                syncLmPropsValues();
            }
            function up() {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                window.removeEventListener('pointercancel', up);
            }
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', up);
        };
    }

    function renderLmProps() {
        var box = $('#ppt-lm-props');
        if (!box || !lmState.draft) return;
        var extra = lmSelectedExtra();
        if (extra) {
            box.innerHTML = '<div class="ppt-insp-body" style="padding:0;width:100%;gap:8px">' +
                elementPropFieldsHtml(extra, customSampleDeck(lmState.draft)) +
                '<div class="ppt-insp-acts">' +
                '<button type="button" data-lm-extra-act="dup"><i class="ri-file-copy-line"></i>' + t('复制组件', 'Duplicate') + '</button>' +
                '<button type="button" data-lm-extra-act="del" class="danger"><i class="ri-delete-bin-6-line"></i>' + t('删除组件', 'Delete component') + '</button>' +
                '</div></div>';
            var host = box.firstElementChild;
            if (!host) return;
            bindElementPropInput(host, lmSelectedExtra, function () { renderLmPreview(); });
            host.addEventListener('click', function (e) {
                var actBtn = e.target.closest('[data-act]');
                if (actBtn) {
                    var act0 = actBtn.getAttribute('data-act');
                    if (act0 === 'replace-image') openImageDialog(extra, function () { renderLmPreview(); renderLmProps(); });
                    if (act0 === 'replace-video') openVideoDialog(extra, function () { renderLmPreview(); renderLmProps(); });
                    return;
                }
                var b = e.target.closest('[data-lm-extra-act]');
                if (!b) return;
                var act = b.getAttribute('data-lm-extra-act');
                var list = lmState.draft.extras || [];
                var i = list.indexOf(extra);
                if (act === 'del' && i >= 0) {
                    list.splice(i, 1);
                    lmState.selected = 'title';
                    renderLmEditor();
                } else if (act === 'dup') {
                    var copy = JSON.parse(JSON.stringify(extra));
                    copy.id = 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
                    copy.x = clamp(copy.x + 24, -800, CANVAS_W);
                    copy.y = clamp(copy.y + 24, -800, CANVAS_H);
                    list.push(copy);
                    lmState.selected = 'x:' + copy.id;
                    renderLmEditor();
                }
            });
            return;
        }
        var key = lmState.selected || 'title';
        var def = CUSTOM_COMPS.filter(function (c) { return c.key === key; })[0] || CUSTOM_COMPS[0];
        var c = lmState.draft.comps[key];
        if (!c) return;
        var isRule = key === 'rule';
        var showSize = !isRule;
        box.innerHTML =
            '<label class="chk"><input type="checkbox" id="ppt-lm-prop-show"' + (c.show ? ' checked' : '') + '> ' + t('显示', 'Show') + '</label>' +
            '<label>' + t('X', 'X') + '<input type="number" id="ppt-lm-prop-x" value="' + c.x + '" min="0" max="1280" step="2"></label>' +
            '<label>' + t('Y', 'Y') + '<input type="number" id="ppt-lm-prop-y" value="' + c.y + '" min="0" max="720" step="2"></label>' +
            '<label>' + t('宽', 'Width') + '<input type="number" id="ppt-lm-prop-w" value="' + c.w + '" min="20" max="1280" step="2"></label>' +
            (isRule ? '<label>' + t('高', 'Height') + '<input type="number" id="ppt-lm-prop-h" value="' + (c.h || 5) + '" min="1" max="60" step="1"></label>' : '') +
            (showSize ? '<label>' + t('字号', 'Font size') + '<input type="number" id="ppt-lm-prop-size" value="' + c.size + '" min="8" max="140" step="1"></label>' : '') +
            '<label>' + t('对齐', 'Align') + '<select id="ppt-lm-prop-align">' +
            '<option value="left"' + (c.align === 'left' ? ' selected' : '') + '>' + t('左对齐', 'Left') + '</option>' +
            '<option value="center"' + (c.align === 'center' ? ' selected' : '') + '>' + t('居中', 'Center') + '</option>' +
            '<option value="right"' + (c.align === 'right' ? ' selected' : '') + '>' + t('右对齐', 'Right') + '</option>' +
            '</select></label>' +
            '<label>' + t('颜色', 'Colour') + '<select id="ppt-lm-prop-color">' +
            '<option value="text"' + (c.color === 'text' ? ' selected' : '') + '>' + t('正文', 'Text') + '</option>' +
            '<option value="muted"' + (c.color === 'muted' ? ' selected' : '') + '>' + t('次要', 'Muted') + '</option>' +
            '<option value="accent"' + (c.color === 'accent' ? ' selected' : '') + '>' + t('强调色', 'Accent') + '</option>' +
            '</select></label>';
        var self = box;
        function readNum(id, min, max) {
            var el = self.querySelector('#' + id);
            return el ? clampNum(el.value, min, max, 0) : null;
        }
        function apply() {
            c.show = self.querySelector('#ppt-lm-prop-show').checked;
            c.x = readNum('ppt-lm-prop-x', 0, CANVAS_W);
            c.y = readNum('ppt-lm-prop-y', 0, CANVAS_H);
            c.w = readNum('ppt-lm-prop-w', 20, CANVAS_W);
            if (c.x + c.w > CANVAS_W) c.w = Math.max(20, CANVAS_W - c.x);
            if (isRule) c.h = readNum('ppt-lm-prop-h', 1, 60);
            else c.size = readNum('ppt-lm-prop-size', 8, 140);
            c.align = self.querySelector('#ppt-lm-prop-align').value;
            c.color = self.querySelector('#ppt-lm-prop-color').value;
            renderLmPreview();
            var compBtn = $('#ppt-lm-comps');
            if (compBtn) {
                var onBtn = compBtn.querySelector('[data-lm-comp="' + key + '"] span');
                if (onBtn) onBtn.style.opacity = c.show ? '1' : '.5';
            }
        }
        box.querySelectorAll('input,select').forEach(function (el) {
            el.addEventListener('input', apply);
            el.addEventListener('change', apply);
        });
        /* 隐藏组件时提示：取消勾选后它会从预览里消失，但还能在组件名里选回来 */
    }

    function lmSave(asCopy) {
        var d = lmState.draft;
        if (!d) return;
        var name = ($('#ppt-lm-name') && $('#ppt-lm-name').value || '').trim().slice(0, 40);
        if (!name) {
            toast(t('先给这套排版起个名字', 'Give the layout a name first'), 'ri-error-warning-line');
            return;
        }
        d.name = name;
        var spec = normalizeCustomLayout(d);
        if (!spec) return;
        var store = loadCustomLayouts();
        if (asCopy || !lmState.editingId) {
            if (!asCopy) lmState.editingId = spec.id;
            if (asCopy) {
                spec.id = CUSTOM_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
                spec.name = (spec.name + t(' 副本', ' copy')).slice(0, 40);
            }
            store.push(spec);
        } else {
            spec.id = lmState.editingId;
            var idx = store.findIndex(function (x) { return x.id === lmState.editingId; });
            if (idx >= 0) store[idx] = spec; else store.push(spec);
        }
        if (!saveCustomLayouts(store)) return;
        lmState.editingId = spec.id;
        lmState.draft = JSON.parse(JSON.stringify(spec));
        /* 当前文稿里如果已经用了这套样式，把新定义同步进去（覆盖旧的随稿定义） */
        if (state.deck) {
            state.deck.customLayouts = state.deck.customLayouts || {};
            var usedHere = (state.deck.slides || []).some(function (sl) { return sl.layout === spec.id; });
            if (usedHere || state.deck.customLayouts[spec.id]) state.deck.customLayouts[spec.id] = JSON.parse(JSON.stringify(spec));
        }
        renderLmSide();
        renderLmEditor();
        if (state.deck) { renderAll(); touch(); }
        toast(asCopy ? t('已另存为副本', 'Saved as a copy') : t('排版样式已保存，新建页面时就能选到', 'Layout saved — pick it when adding a slide'), 'ri-shape-2-line');
    }

    function lmExportJson() {
        var d = lmState.draft;
        if (!d) return;
        d.name = ($('#ppt-lm-name') && $('#ppt-lm-name').value || d.name || '').trim().slice(0, 40) || d.name;
        var spec = normalizeCustomLayout(d);
        var payload = { type: 'mysw-ppt-layout', v: 1, app: 'MySW PPT Studio', layout: spec };
        downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }),
            'ppt-layout-' + sanitizeFilename(spec.name) + '.json');
        toast(t('排版样式 JSON 已导出', 'Layout JSON exported'), 'ri-file-code-line');
    }

    function lmDelete() {
        if (!lmState.editingId) return;
        var id = lmState.editingId;
        confirmAction(t('删除这套排版样式？', 'Delete this layout style?'),
            t('使用这套样式的页面会退回「要点」版式，文字内容不会丢。', 'Slides using it fall back to the Bullets layout; their text is kept.'),
            t('删除', 'Delete')).then(function (ok) {
            if (!ok) return;
            var store = loadCustomLayouts().filter(function (x) { return x.id !== id; });
            saveCustomLayouts(store);
            if (state.deck && state.deck.customLayouts) delete state.deck.customLayouts[id];
            if (state.deck && state.deck.slides) {
                state.deck.slides.forEach(function (s) { if (s.layout === id) s.layout = 'bullets'; });
            }
            var next = store[0] || null;
            lmLoadSpec(next ? JSON.parse(JSON.stringify(next)) : null);
            if (next) lmState.draft.id = next.id;
            renderLmSide();
            renderLmEditor();
            if (state.deck) { renderAll(); touch(); }
            toast(t('排版样式已删除', 'Layout deleted'));
        });
    }

    function lmImportJson() {
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.style.display = 'none';
        document.body.appendChild(input);
        input.addEventListener('change', function () {
            var file = input.files && input.files[0];
            if (!file) { input.remove(); return; }
            readFileText(file).then(function (text) {
                var raw = null;
                try { raw = JSON.parse(text); } catch (e) { raw = null; }
                if (!raw) throw new Error(t('这个文件不是有效的 JSON。', 'This file is not valid JSON.'));
                var items = [];
                if (Array.isArray(raw)) items = raw;
                else if (Array.isArray(raw.layouts)) items = raw.layouts;
                else if (raw.layout && typeof raw.layout === 'object') items = [raw.layout];
                else items = [raw];
                var specs = items.map(function (x) { return normalizeCustomLayout(x); }).filter(function (x) {
                    return x && x.comps && (x.comps.title || x.comps.bullets || x.comps.quote);
                });
                if (!specs.length) throw new Error(t('这不是 PPT 工坊导出的排版样式 JSON。', 'This is not a layout JSON exported by PPT Studio.'));
                var store = loadCustomLayouts();
                var lastSpec = null;
                specs.forEach(function (spec) {
                    if (store.some(function (x) { return x.id === spec.id; })) {
                        spec.id = CUSTOM_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
                        if (store.some(function (x) { return x.name === spec.name; })) spec.name = (spec.name + t(' 2', ' 2')).slice(0, 40);
                    }
                    store.push(spec);
                    lastSpec = spec;
                });
                if (!saveCustomLayouts(store)) return;
                toast(t('已导入排版样式：', 'Layout imported: ') + (lastSpec && lastSpec.name || ''), 'ri-upload-2-line');
                lmLoadSpec(JSON.parse(JSON.stringify(lastSpec)));
                lmState.editingId = lastSpec.id;
                renderLmSide();
                renderLmEditor();
                if (state.deck) { renderAll(); touch(); }
            }).catch(function (err) {
                toast(t('导入失败：', 'Import failed: ') + (err && err.message ? err.message : err), 'ri-error-warning-line');
            }).finally(function () { input.remove(); });
        });
        input.click();
    }

    function duplicateSlide() {
        var deck = state.deck;
        var copy = JSON.parse(JSON.stringify(deck.slides[state.index]));
        copy.id = uid();
        deck.slides.splice(state.index + 1, 0, normalizeSlide(copy));
        state.index++;
        renderAll();
        touch();
        toast(t('已复制这一页', 'Slide duplicated'));
    }

    function moveSlide(dir) {
        var deck = state.deck;
        var to = state.index + dir;
        if (to < 0 || to >= deck.slides.length) return;
        var tmp = deck.slides[state.index];
        deck.slides[state.index] = deck.slides[to];
        deck.slides[to] = tmp;
        state.index = to;
        renderAll();
        touch();
    }

    function deleteSlide() {
        var deck = state.deck;
        if (deck.slides.length <= 1) {
            toast(t('至少保留一页', 'Keep at least one slide'), 'ri-error-warning-line');
            return;
        }
        var s = deck.slides[state.index];
        confirmAction(t('删除这一页？', 'Delete this slide?'),
            (s.title || layoutLabel(s.layout, deck) || t('这一页', 'This slide')) + t(' 会被删除。需要留底的话，先在「文件」里导出 JSON。', ' will be removed. Export a JSON backup first if you need it.'),
            t('删除', 'Delete')).then(function (ok) {
            if (!ok) return;
            deck.slides.splice(state.index, 1);
            state.index = clamp(state.index, 0, deck.slides.length - 1);
            renderAll();
            touch();
            toast(t('已删除', 'Deleted'));
        });
    }

    function setTheme(id) {
        if (!state.deck) return;
        state.deck.theme = themeOf(id).id;
        /* 点预设 = 明确放弃 AI / 自定义配色，否则预设点了不变色会像坏掉 */
        state.deck.palette = null;
        state.paletteMode = 'manual';
        renderAll();
        touch();
        if (window.innerWidth <= 900) closeDrawer();
    }

    /* ================= AI 生成 / 只排版 ================= */

    function setGenStatus(msg, cls) {
        var e = $('#ppt-gen-status');
        if (!e) return;
        e.textContent = msg || '';
        e.className = 'ppt-status' + (cls ? ' ' + cls : '');
    }

    function setBusy(b) {
        state.busy = !!b;
        var btn = $('#ppt-generate');
        if (!btn) return;
        btn.disabled = !!b;
        btn.innerHTML = b
            ? '<i class="ri-loader-4-line ppt-spin"></i>' + t('正在生成…', 'Generating…')
            : '<i class="ri-sparkling-line"></i>' + t('AI 生成整套', 'Generate with AI');
    }

    function readGenerateOpts() {
        var topic = ($('#ppt-topic') && $('#ppt-topic').value || '').trim();
        var material = ($('#ppt-material') && $('#ppt-material').value || '').trim();
        var count = clamp(parseInt(($('#ppt-count') && $('#ppt-count').value) || '10', 10), 4, MAX_SLIDES);
        return {
            topic: topic,
            material: material,
            count: count,
            audience: ($('#ppt-audience') && $('#ppt-audience').value || '').trim().slice(0, 60),
            style: styleLabel(),
            styleKey: ($('#ppt-style') && $('#ppt-style').value) || 'clean',
            lang: outputLanguage(),
            layoutMode: ($('#ppt-layout-mode') && $('#ppt-layout-mode').value) === 'auto' ? 'auto' : 'fixed',
            paletteMode: state.paletteMode === 'ai' ? 'ai' : 'manual'
        };
    }

    function rememberPrefs(opts) {
        savePrefs({
            count: opts.count,
            style: opts.styleKey || 'clean',
            audience: opts.audience,
            outputLang: ($('#ppt-lang') && $('#ppt-lang').value) || 'auto',
            layoutMode: opts.layoutMode,
            paletteMode: opts.paletteMode
        });
    }

    function deckHasWork() {
        var d = state.deck;
        if (!d || !d.slides) return false;
        if (d.slides.length > 3) return true;
        return d.slides.some(function (s) {
            if (!s) return false;
            if (s.notes && s.notes.trim()) return true;
            if (s.quote && s.quote.trim()) return true;
            if (s.layout === 'section' || s.layout === 'two') return true;
            if (s.layout === 'cover') return !!(s.title && s.title !== t('在这里写下你的主题', 'Write your topic here'));
            if (s.layout === 'bullets') {
                var b = (s.bullets || []).filter(Boolean);
                if (!b.length) return false;
                var starter = [t('一页只讲一件事', 'One idea per slide'), t('要点短一点，讲的时候再展开', 'Keep bullets short and expand when speaking')];
                return !(b.length === 2 && starter.indexOf(b[0]) >= 0 && starter.indexOf(b[1]) >= 0);
            }
            return false;
        });
    }

    function confirmReplace() {
        if (!deckHasWork()) return Promise.resolve(true);
        return confirmAction(t('替换当前文稿？', 'Replace the current deck?'),
            t('AI 生成或只排版会用新文稿替换现在这份。它虽然会自动保存为草稿，但会被新文稿覆盖；需要留底就先到「文件」保存到文稿库或导出 JSON。',
                'Generating or typesetting will replace the current deck. It is autosaved as a draft but will be overwritten; save it to the library or export JSON first if you need it.'),
            t('继续', 'Continue'));
    }

    function doGenerate() {
        if (state.busy || !state.deck) return;
        var opts = readGenerateOpts();
        if (!opts.topic && !opts.material) {
            setGenStatus(t('先写一句主题，或者在「素材 / 大纲」里粘一段文字。', 'Write a topic first, or paste some material under Material.'), 'err');
            var topicEl = $('#ppt-topic');
            if (topicEl) topicEl.focus();
            return;
        }
        if (!opts.topic) opts.topic = opts.material.split('\n').filter(Boolean)[0].slice(0, 80);
        confirmReplace().then(function (ok) {
            if (!ok) { setGenStatus(t('已取消，当前文稿没有变。', 'Cancelled; the current deck is unchanged.')); return; }
            rememberPrefs(opts);
            setBusy(true);
            setGenStatus(t('正在搭结构、写每一页…大约 10–30 秒。', 'Drafting the structure and each slide… about 10–30 seconds.'), 'loading');
            askAI(opts).then(function (text) {
            var raw = tryParseJson(text);
            var deck = null;
            if (raw) {
                try { deck = deckFromJson(raw, opts); } catch (e) { deck = null; }
            }
            var note = '';
            if (!deck) {
                deck = outlineToDeck(text, opts);
                note = t('（模型没有按 JSON 返回，已把它的文字按大纲排版）', ' (The model did not return JSON; its text was typeset as an outline.)');
            }
            deck.theme = state.deck.theme || 'gold';
            deck.id = state.deck.id || deck.id;
            /* 配色归谁定：AI 模式用模型给的 palette（没给就按风格兜底），
               我来选模式保留用户当前这套，不被模型顺手改掉 */
            if (opts.paletteMode === 'ai') {
                if (!deck.palette) {
                    deck.palette = paletteForStyle(opts.styleKey);
                    note += t('（模型没给配色，已按风格配了一套）', ' (no palette from the model; applied a style palette)');
                } else {
                    note += t('（配色：', ' (palette: ') + (deck.palette.name || t('AI 配色', 'AI palette')) + '）';
                }
            } else {
                deck.palette = state.deck.palette || null;
            }
            setDeck(deck);
            setGenStatus(t('已生成 ', 'Generated ') + deck.slides.length + t(' 页，直接点画布上的字就能改。', ' slides. Click any text on the canvas to edit.') + note, note ? 'warn' : 'ok');
            toast(t('演示文稿已生成', 'Deck generated'), 'ri-sparkling-line');
            }).catch(function (err) {
                setGenStatus(explainAiError(err), 'err');
            }).finally(function () {
                setBusy(false);
            });
        });
    }

    function doTypeset() {
        if (state.busy || !state.deck) return;
        var opts = readGenerateOpts();
        var src = opts.material || opts.topic;
        if (!src.trim()) {
            setGenStatus(t('把笔记、提纲或 Markdown 粘到「素材 / 大纲」，再点一次。', 'Paste notes, an outline or Markdown into Material, then try again.'), 'err');
            var m = $('#ppt-material');
            if (m) { m.focus(); var d = m.closest('details'); if (d) d.open = true; }
            return;
        }
        confirmReplace().then(function (ok) {
            if (!ok) { setGenStatus(t('已取消，当前文稿没有变。', 'Cancelled; the current deck is unchanged.')); return; }
            rememberPrefs(opts);
            var deck = outlineToDeck(src, opts);
            deck.theme = state.deck.theme || 'gold';
            deck.palette = state.deck.palette || null;
            deck.id = state.deck.id || deck.id;
            setDeck(deck);
            setGenStatus(t('已按你的文字排出 ', 'Typeset into ') + deck.slides.length + t(' 页；不满意的页可以直接改，或删掉重加。', ' slides. Edit or delete any page you do not like.'), 'ok');
            toast(t('排版完成', 'Typeset done'), 'ri-layout-masonry-line');
        });
    }

    /* ---------- 只重新配色：单独问模型一次，不动正文 ---------- */

    function askAiPalette(opts) {
        var api = resolveApi();
        if (!hasApi(api)) return Promise.reject(Object.assign(new Error('noApi'), { code: 'noApi' }));
        if (!window.ApiModule || typeof ApiModule.chatCompletion !== 'function') {
            return Promise.reject(new Error(t('AI 接口模块没有加载。', 'The AI module is not loaded.')));
        }
        var system = opts.lang === 'en'
            ? 'You are a colour director for slide decks. Given a topic, audience and style, output exactly one JSON object and nothing else: {"name":"","bg":"#RRGGBB","surface":"#RRGGBB","text":"#RRGGBB","muted":"#RRGGBB","accent":"#RRGGBB","accent2":"#RRGGBB","line":"#RRGGBB","dark":true}. Rules: contrast(bg,text) >= 7:1; surface one step away from bg; accent contrast against bg >= 3:1; line barely visible; no pure #000000 or #FFFFFF as bg; the palette must fit the topic, not a generic corporate blue.'
            : '你是演示文稿的配色指导。根据主题、听众与风格，只输出一个 JSON 对象，不要任何解释：{"name":"","bg":"#RRGGBB","surface":"#RRGGBB","text":"#RRGGBB","muted":"#RRGGBB","accent":"#RRGGBB","accent2":"#RRGGBB","line":"#RRGGBB","dark":true}。要求：bg 与 text 对比 ≥ 7:1；surface 与 bg 只差一档；accent 与 bg 对比 ≥ 3:1；line 只比 bg 略明显；bg 不用纯黑 / 纯白；配色要贴合主题，不要默认商务蓝。';
        var topic = opts.topic || (state.deck && state.deck.title) || '';
        var user = opts.lang === 'en'
            ? 'Topic: ' + topic + '\nAudience: ' + (opts.audience || 'general audience') + '\nStyle: ' + opts.style
            : '主题：' + topic + '\n听众：' + (opts.audience || '普通听众') + '\n风格：' + opts.style;
        return ApiModule.chatCompletion(api, [
            { role: 'system', content: system },
            { role: 'user', content: user }
        ], { temperature: 0.85, max_tokens: 600, stream: false, _noReasoning: true }).then(function (text) {
            return tryParseJson(text);
        });
    }

    function doPalette() {
        if (!state.deck || state.paletteBusy) return;
        var opts = readGenerateOpts();
        var btn = $('#ppt-palette-ai-btn');
        function busy(b) {
            state.paletteBusy = !!b;
            if (!btn) return;
            btn.disabled = !!b;
            btn.innerHTML = b
                ? '<i class="ri-loader-4-line ppt-spin"></i>' + t('正在配色…', 'Choosing colours…')
                : '<i class="ri-magic-line"></i>' + t('让 AI 重新配一套', 'Ask AI for a new palette');
        }
        state.paletteMode = 'ai';
        syncPaletteUI();
        savePrefs(Object.assign(loadPrefs(), { paletteMode: 'ai' }));
        if (!hasApi(resolveApi())) {
            applyPalette(paletteForStyle(opts.styleKey));
            toast(t('还没配置 API，已按风格配了一套', 'No API configured; applied a style palette'), 'ri-palette-line');
            return;
        }
        busy(true);
        askAiPalette(opts).then(function (raw) {
            var p = normalizePalette(raw, state.deck.theme);
            if (!p) throw new Error(t('模型没有返回可用的颜色', 'the model returned no usable colours'));
            applyPalette(p);
            toast(t('配色已换成「' + p.name + '」', 'Palette switched to "' + p.name + '"'), 'ri-palette-line');
        }).catch(function (err) {
            applyPalette(paletteForStyle(opts.styleKey));
            toast(explainAiError(err) + t('（已退回按风格配色）', ' (fell back to a style palette)'), 'ri-error-warning-line');
        }).finally(function () { busy(false); });
    }

    /* ================= 导出 ================= */

    function collectVideoIds(deck) {
        var ids = {};
        function scan(el) {
            if (el && el.type === 'video' && typeof el.src === 'string' && el.src.indexOf('idbvideo:') === 0) ids[el.src.slice(9)] = 1;
        }
        (deck.slides || []).forEach(function (sl) { (sl.elements || []).forEach(scan); });
        Object.keys(deck.customLayouts || {}).forEach(function (k) {
            var spec = deck.customLayouts[k];
            if (spec && spec.extras) spec.extras.forEach(scan);
        });
        try { loadCustomLayouts().forEach(function (spec) { (spec.extras || []).forEach(scan); }); } catch (e) { /* 忽略 */ }
        return Object.keys(ids);
    }
    function prepareExportMedia(deck) {
        var ids = collectVideoIds(deck);
        var videos = {};
        return Promise.all(ids.map(function (id) {
            return mediaLoadBlob(id).then(function (rec) {
                if (!rec || !rec.blob) return;
                return rec.blob.arrayBuffer().then(function (buf) {
                    videos[id] = { bytes: new Uint8Array(buf), mime: rec.type || rec.blob.type || 'video/mp4' };
                });
            }).catch(function () { /* 视频读取失败就退回占位图 */ });
        })).then(function () { return { videos: videos }; });
    }

    function exportPptx() {
        if (!state.deck) return;
        var btn = $('#ppt-export-btn');
        if (btn) btn.disabled = true;
        setGenStatus(t('正在打包 .pptx…', 'Packaging .pptx…'), 'loading');
        var deck = state.deck;
        prepareExportMedia(deck).then(function (ctx) {
            setTimeout(function () {
                try {
                    var bytes = buildPptx(deck, ctx);
                    var name = sanitizeFilename(deck.title) + '-' + dateStamp() + '.pptx';
                    downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), name);
                    setGenStatus(t('已导出 ', 'Exported ') + Math.max(1, Math.round(bytes.length / 1024)) + ' KB · ' + name, 'ok');
                    toast(t('PPTX 已开始下载', 'PPTX download started'), 'ri-download-2-line');
                } catch (e) {
                    console.error('[PPT 工坊] 导出失败', e);
                    setGenStatus(t('导出失败：', 'Export failed: ') + (e && e.message ? e.message : e), 'err');
                } finally {
                    if (btn) btn.disabled = false;
                }
            }, 30);
        }).catch(function (e) {
            if (btn) btn.disabled = false;
            setGenStatus(t('导出失败：', 'Export failed: ') + (e && e.message ? e.message : e), 'err');
        });
    }

    function exportJson() {
        if (!state.deck) return;
        /* 把当前文稿用到的自定义排版定义一起带上：别人导入这份 JSON 也能原样还原版式 */
        var out = JSON.parse(JSON.stringify(state.deck));
        var used = collectDeckLayouts(state.deck);
        if (Object.keys(used).length) {
            out.customLayouts = Object.assign({}, out.customLayouts || {}, used);
        } else {
            delete out.customLayouts;
        }
        var text = JSON.stringify(out, null, 2);
        downloadBlob(new Blob([text], { type: 'application/json;charset=utf-8' }), sanitizeFilename(state.deck.title) + '-' + dateStamp() + '.json');
        toast(t('JSON 已导出', 'JSON exported'), 'ri-file-code-line');
    }

    function exportHtml() {
        if (!state.deck) return;
        var deck = state.deck;
        var clone = JSON.parse(JSON.stringify(deck));
        var ids = collectVideoIds(clone);
        var skipped = false;
        var tasks = ids.map(function (id) {
            return mediaLoadBlob(id).then(function (rec) {
                if (!rec || !rec.blob) return;
                if (rec.blob.size > 30 * 1024 * 1024) { skipped = true; return; }
                return blobToDataUrl(rec.blob).then(function (url) {
                    function replaceIn(el) { if (el && el.src === 'idbvideo:' + id) el.src = url; }
                    (clone.slides || []).forEach(function (sl) { (sl.elements || []).forEach(replaceIn); });
                    Object.keys(clone.customLayouts || {}).forEach(function (k) {
                        var spec = clone.customLayouts[k];
                        if (spec && spec.extras) spec.extras.forEach(replaceIn);
                    });
                });
            }).catch(function () { skipped = true; });
        });
        Promise.all(tasks).then(function () {
            var html = buildHtmlDocument(clone);
            downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), sanitizeFilename(deck.title) + '-' + dateStamp() + '.html');
            toast(t('网页版已导出，可离线放映或打印成 PDF', 'HTML exported: present offline or print to PDF') +
                (skipped ? t('（有视频超过 30MB 未内嵌，请改用视频链接或导出 PPTX）', ' (a video over 30MB was not inlined; use a video URL or export PPTX)') : ''), 'ri-html5-line');
        }).catch(function (err) {
            toast(t('网页版导出失败：', 'HTML export failed: ') + (err && err.message ? err.message : err), 'ri-error-warning-line');
        });
    }

    /* ================= 文稿库 / 导入导出 ================= */

    function libraryRowsHtml() {
        var list = loadLibrary();
        if (!list.length) {
            return '<div class="ppt-empty">' + t(
                '文稿库还是空的。<br>把当前这份「保存到文稿库」，以后就能一键找回来；换设备前记得导出 JSON。',
                'Your library is empty.<br>Save the current deck here to find it again later; export JSON before switching devices.'
            ) + '</div>';
        }
        return list.map(function (d) {
            var when = '';
            try {
                when = new Date(d.updatedAt).toLocaleString(lang() === 'en' ? 'en-US' : 'zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
            } catch (e) { when = ''; }
            return '<div class="ppt-lib-item" data-id="' + esc(d.id) + '">' +
                '<div class="info" data-open="' + esc(d.id) + '" role="button" tabindex="0">' +
                '<b>' + esc(d.title || t('未命名演示文稿', 'Untitled presentation')) + '</b>' +
                '<span>' + d.slides.length + t(' 页', ' slides') + (when ? ' · ' + esc(when) : '') + '</span></div>' +
                '<button type="button" class="ppt-icon" data-del="' + esc(d.id) + '" title="' + t('删除', 'Delete') + '"><i class="ri-delete-bin-6-line"></i></button>' +
                '</div>';
        }).join('');
    }

    function refreshLibraryBody() {
        var body = $('#ppt-lib-body');
        if (body) body.innerHTML = libraryRowsHtml();
    }

    function openLibrary() {
        if (!stage || $('#ppt-mask')) return;
        stage.insertAdjacentHTML('beforeend',
            '<div class="ppt-mask" id="ppt-mask"><div class="ppt-modal" role="dialog" aria-modal="true" aria-label="' + t('文稿库', 'Library') + '">' +
            '<header><i class="ri-folder-3-line" style="color:#e6c78a"></i><span>' + t('文稿库与文件', 'Library & files') + '</span>' +
            '<button type="button" class="ppt-icon" data-close title="' + t('关闭', 'Close') + '"><i class="ri-close-line"></i></button></header>' +
            '<div class="body" id="ppt-lib-body">' + libraryRowsHtml() + '</div>' +
            '<footer>' +
            '<button type="button" class="ppt-btn" id="ppt-lib-new"><i class="ri-add-line"></i>' + t('新建一份', 'New deck') + '</button>' +
            '<button type="button" class="ppt-btn primary" id="ppt-lib-save"><i class="ri-save-line"></i>' + t('保存当前到文稿库', 'Save current') + '</button>' +
            '<button type="button" class="ppt-btn" id="ppt-lib-import"><i class="ri-upload-2-line"></i>' + t('导入 JSON', 'Import JSON') + '</button>' +
            '<button type="button" class="ppt-btn ghost" id="ppt-lib-json"><i class="ri-file-code-line"></i>' + t('导出 JSON', 'Export JSON') + '</button>' +
            '<button type="button" class="ppt-btn ghost" id="ppt-lib-html"><i class="ri-html5-line"></i>' + t('导出网页版', 'Export HTML') + '</button>' +
            '</footer></div></div>');
        state.libOpen = true;
        var mask = $('#ppt-mask');
        if (!mask) return;
        mask.addEventListener('click', function (e) {
            if (e.target === mask || e.target.closest('[data-close]')) { closeLibrary(); return; }
            var openBtn = e.target.closest('[data-open]');
            if (openBtn) {
                var id = openBtn.getAttribute('data-open');
                var item = loadLibrary().filter(function (d) { return d.id === id; })[0];
                if (item) {
                    setDeck(item);
                    closeLibrary();
                    toast(t('已打开：', 'Opened: ') + (item.title || ''), 'ri-folder-open-line');
                }
                return;
            }
            var delBtn = e.target.closest('[data-del]');
            if (delBtn) {
                var did = delBtn.getAttribute('data-del');
                var target = loadLibrary().filter(function (d) { return d.id === did; })[0];
                if (!target) return;
                confirmAction(t('从文稿库删除？', 'Remove from library?'),
                    (target.title || t('这份文稿', 'This deck')) + t(' 会从文稿库里移除；当前编辑区不受影响。', ' will be removed from the library. The current deck is not affected.'),
                    t('删除', 'Delete')).then(function (ok) {
                    if (!ok) return;
                    saveLibrary(loadLibrary().filter(function (d) { return d.id !== did; }));
                    refreshLibraryBody();
                    toast(t('已从文稿库移除', 'Removed from library'));
                });
            }
        });
        mask.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && e.target && e.target.getAttribute && e.target.getAttribute('data-open')) {
                e.preventDefault();
                e.target.click();
            }
        });
        var closeBtn = $('#ppt-lib-new');
        if (closeBtn) closeBtn.addEventListener('click', function () {
            closeLibrary();
            confirmAction(t('新建一份演示文稿？', 'Start a new deck?'),
                t('当前这份会被新的空白稿替换；它已经自动保存为草稿，但会被覆盖。需要留底就先「保存当前到文稿库」。',
                    'The current deck will be replaced by a blank one. It is autosaved as a draft but will be overwritten. Save it to the library first if you need it.'),
                t('新建', 'New')).then(function (ok) { if (ok) setDeck(starterDeck()); });
        });
        var saveBtn = $('#ppt-lib-save');
        if (saveBtn) saveBtn.addEventListener('click', function () {
            upsertLibrary(state.deck);
            refreshLibraryBody();
            toast(t('已保存到文稿库', 'Saved to library'), 'ri-save-line');
        });
        var importBtn = $('#ppt-lib-import');
        if (importBtn) importBtn.addEventListener('click', importJson);
        var jsonBtn = $('#ppt-lib-json');
        if (jsonBtn) jsonBtn.addEventListener('click', exportJson);
        var htmlBtn = $('#ppt-lib-html');
        if (htmlBtn) htmlBtn.addEventListener('click', exportHtml);
    }

    function closeLibrary() {
        var mask = $('#ppt-mask');
        if (mask) mask.remove();
        state.libOpen = false;
    }

    function readFileText(file) {
        if (file && typeof file.text === 'function') return file.text();
        return new Promise(function (resolve, reject) {
            var r = new FileReader();
            r.onload = function () { resolve(String(r.result || '')); };
            r.onerror = function () { reject(r.error || new Error('read failed')); };
            r.readAsText(file);
        });
    }

    function importJson() {
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.style.display = 'none';
        document.body.appendChild(input);
        input.addEventListener('change', function () {
            var file = input.files && input.files[0];
            if (!file) { input.remove(); return; }
            readFileText(file).then(function (text) {
                var raw = null;
                try { raw = JSON.parse(text); } catch (e) { raw = null; }
                /* 单独导出的「自定义排版样式 JSON」也能从这里导入 */
                if (raw && !raw.slides && (raw.type === 'mysw-ppt-layout' || raw.comps || raw.components)) {
                    var incoming = Array.isArray(raw.layouts) ? raw.layouts : [raw.layout || raw];
                    var store = loadCustomLayouts();
                    var added = 0;
                    incoming.forEach(function (item) {
                        if (!item || typeof item !== 'object' || (!item.comps && !item.components)) return;
                        var spec = normalizeCustomLayout(item);
                        if (store.some(function (x) { return x.id === spec.id; })) spec.id = CUSTOM_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
                        store.push(spec);
                        added++;
                    });
                    if (!added) throw new Error(t('这不是 PPT 工坊导出的 JSON。', 'This is not a JSON exported by PPT Studio.'));
                    saveCustomLayouts(store);
                    renderAll();
                    toast(t('已导入 ', 'Imported ') + added + t(' 套自定义排版样式', ' custom layout(s)'), 'ri-shape-2-line');
                    return;
                }
                if (!raw || !raw.slides) throw new Error(t('这不是 PPT 工坊导出的 JSON。', 'This is not a JSON exported by PPT Studio.'));
                adoptDeckLayouts(raw);
                return confirmReplace().then(function (ok) {
                    if (!ok) return;
                    setDeck(raw);
                    renderAll();
                    closeLibrary();
                    toast(t('已导入：', 'Imported: ') + (raw.title || file.name), 'ri-upload-2-line');
                });
            }).catch(function (err) {
                toast(t('导入失败：', 'Import failed: ') + (err && err.message ? err.message : err), 'ri-error-warning-line');
            }).finally(function () { input.remove(); });
        });
        input.click();
    }

    /* ================= 放映 ================= */

    function fitPresent() {
        var ov = $('#ppt-present');
        if (!ov) return;
        var holder = $('#ppt-present-holder');
        if (!holder) return;
        var scale = Math.min(window.innerWidth / CANVAS_W, window.innerHeight / CANVAS_H);
        holder.style.width = Math.round(CANVAS_W * scale) + 'px';
        holder.style.height = Math.round(CANVAS_H * scale) + 'px';
        var slide = holder.querySelector('.ppt-slide');
        if (slide) slide.style.transform = 'scale(' + scale + ')';
    }

    function startPresent() {
        if (!stage || !state.deck || $('#ppt-present')) return;
        var ov = document.createElement('div');
        ov.className = 'ppt-present';
        ov.id = 'ppt-present';
        ov.innerHTML = '<div class="ppt-present-stage"><div class="ppt-present-holder" id="ppt-present-holder"></div></div>' +
            '<button type="button" class="ppt-present-zone left" id="ppt-present-prev" aria-label="' + t('上一页', 'Previous') + '"></button>' +
            '<button type="button" class="ppt-present-zone right" id="ppt-present-next" aria-label="' + t('下一页', 'Next') + '"></button>' +
            '<div class="ppt-present-bar"><span id="ppt-present-pos">1 / 1</span>' +
            '<button type="button" class="ppt-icon" id="ppt-present-full" title="' + t('全屏', 'Fullscreen') + '"><i class="ri-fullscreen-line"></i></button>' +
            '<button type="button" class="ppt-icon" id="ppt-present-exit" title="' + t('退出', 'Exit') + '"><i class="ri-close-line"></i></button></div>' +
            '<div class="ppt-present-hint">' + t('← → 翻页 · F 全屏 · Esc 退出', '← → navigate · F fullscreen · Esc exit') + '</div>';
        stage.appendChild(ov);
        var pi = state.index;

        function draw() {
            var holder = $('#ppt-present-holder');
            if (!holder) return;
            holder.innerHTML = slideFrame(state.deck.slides[pi], state.deck, { editable: false, preview: true, present: true, index: pi, total: state.deck.slides.length });
            var pos = $('#ppt-present-pos');
            if (pos) pos.textContent = (pi + 1) + ' / ' + state.deck.slides.length;
            ov._index = pi;
            fitPresent();
        }
        function show(n) {
            pi = clamp(n, 0, state.deck.slides.length - 1);
            draw();
        }
        function onKey(e) {
            if (e.key === 'Escape') { e.preventDefault(); exitPresent(); }
            else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); show(pi + 1); }
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); show(pi - 1); }
            else if (e.key === 'Home') { e.preventDefault(); show(0); }
            else if (e.key === 'End') { e.preventDefault(); show(state.deck.slides.length - 1); }
            else if (e.key === 'f' || e.key === 'F') {
                e.preventDefault();
                if (!document.fullscreenElement) { try { ov.requestFullscreen && ov.requestFullscreen(); } catch (err) { /* 忽略 */ } }
                else { try { document.exitFullscreen(); } catch (err) { /* 忽略 */ } }
            }
        }
        ov._key = onKey;
        ov._fit = fitPresent;
        document.addEventListener('keydown', onKey, true);
        window.addEventListener('resize', fitPresent);
        var prev = $('#ppt-present-prev'), next = $('#ppt-present-next');
        if (prev) prev.addEventListener('click', function () { show(pi - 1); });
        if (next) next.addEventListener('click', function () { show(pi + 1); });
        var exit = $('#ppt-present-exit');
        if (exit) exit.addEventListener('click', function () { exitPresent(); });
        var full = $('#ppt-present-full');
        if (full) full.addEventListener('click', function () {
            if (!document.fullscreenElement) { try { ov.requestFullscreen && ov.requestFullscreen(); } catch (err) { /* 忽略 */ } }
            else { try { document.exitFullscreen(); } catch (err) { /* 忽略 */ } }
        });
        draw();
    }

    function exitPresent() {
        var ov = $('#ppt-present');
        if (!ov) return;
        if (ov._key) document.removeEventListener('keydown', ov._key, true);
        if (ov._fit) window.removeEventListener('resize', ov._fit);
        if (typeof ov._index === 'number') state.index = clamp(ov._index, 0, state.deck.slides.length - 1);
        ov.remove();
        if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (e) { /* 忽略 */ } }
        if (stage) { renderCanvas(); renderList(); }
    }

    /* ================= 事件绑定 ================= */

    function bindStudio() {
        if (!stage) return;
        function on(sel, ev, fn) {
            var n = $(sel);
            if (n) n.addEventListener(ev, fn);
        }
        on('#ppt-close', 'click', close);
        on('#ppt-menu', 'click', function () {
            var left = $('#ppt-left');
            if (!left) return;
            var open = left.classList.toggle('open');
            var mask = $('#ppt-left-mask');
            if (mask) mask.classList.toggle('show', open);
        });
        on('#ppt-left-mask', 'click', closeDrawer);
        var canvasWrap = $('#ppt-canvas-wrap');
        if (canvasWrap) canvasWrap.addEventListener('pointerdown', closeDrawer);
        on('#ppt-file-btn', 'click', openLibrary);
        on('#ppt-export-btn', 'click', exportPptx);
        on('#ppt-prev', 'click', function () { go(state.index - 1); });
        on('#ppt-next', 'click', function () { go(state.index + 1); });
        on('#ppt-up', 'click', function () { moveSlide(-1); });
        on('#ppt-down', 'click', function () { moveSlide(1); });
        on('#ppt-dup', 'click', duplicateSlide);
        on('#ppt-del', 'click', deleteSlide);
        on('#ppt-add-slide', 'click', openSlidePicker);
        on('#ppt-layouts-btn', 'click', function () { openLayoutManager(); });
        on('#ppt-present-btn', 'click', startPresent);
        /* 插入工具条：文本 / 标题 / 图片 / 视频 / 形状 / 线条 / AI 配图 */
        var insBar = $('#ppt-insertbar');
        if (insBar) insBar.addEventListener('click', function (e) {
            var b = e.target.closest('[data-insert]');
            if (!b || !state.deck) return;
            var kind = b.getAttribute('data-insert');
            if (kind === 'image') openImageDialog(null);
            else if (kind === 'video') openVideoDialog(null);
            else if (kind === 'ai') openAiImageDialog();
            else addSlideElement(kind);
        });
        /* 检查器：属性输入与排列按钮 */
        var insp = $('#ppt-inspector');
        if (insp) {
            bindElementPropInput(insp, selectedElement, function () {
                renderCanvas();
                refreshListSoon();
                touch();
            });
            insp.addEventListener('click', function (e) {
                var b = e.target.closest('[data-act]');
                if (!b) return;
                var act = b.getAttribute('data-act');
                if (act === 'deselect') { state.selectedEl = null; state.editingEl = null; renderCanvas(); return; }
                if (act === 'replace-image') { openImageDialog(selectedElement()); return; }
                if (act === 'replace-video') { openVideoDialog(selectedElement()); return; }
                var el = selectedElement();
                if (!el) return;
                elementArrangement(el, act);
                renderCanvas();
                refreshListSoon();
                touch();
                renderInspector();
            });
        }
        /* 画布：自由元素的选中、拖动、缩放、旋转、双击改字 */
        var canvasEl = $('#ppt-canvas');
        if (canvasEl) {
            canvasEl.addEventListener('pointerdown', function (e) {
                if (!state.deck) return;
                var s = selectedSlide();
                if (!s) return;
                var node = e.target.closest ? e.target.closest('[data-el-id]') : null;
                if (!node) {
                    if (state.selectedEl) {
                        state.selectedEl = null;
                        state.editingEl = null;
                        renderCanvas();
                    }
                    return;
                }
                var id = node.getAttribute('data-el-id');
                var el = (s.elements || []).filter(function (x) { return x.id === id; })[0];
                if (!el) return;
                if (state.editingEl === id && e.target.closest('.ppt-el-text-inner[contenteditable="true"]')) return;
                if (state.editingEl) state.editingEl = null;
                if (state.selectedEl !== id) {
                    state.selectedEl = id;
                    renderCanvas();
                    node = canvasEl.querySelector('[data-el-id="' + id + '"]');
                    el = (s.elements || []).filter(function (x) { return x.id === id; })[0];
                    if (!node || !el) return;
                }
                var scale = state.canvasScale || 1;
                var moved = false;
                beginElementDrag(e, el, node, scale, function (cur) {
                    moved = true;
                    applyElNodeStyle(node, cur);
                }, function () {
                    /* 只是点一下没拖动：不重绘画布，否则会吞掉双击改字 */
                    if (!moved) return;
                    state.editingEl = null;
                    renderCanvas();
                    refreshListSoon();
                    touch();
                    renderInspector();
                });
            });
            canvasEl.addEventListener('dblclick', function (e) {
                if (!state.deck) return;
                var inner = e.target.closest ? e.target.closest('.ppt-el-text-inner') : null;
                /* 选中时画布可能已重绘，e.target 会退化成画布本身，按坐标再命中一次 */
                if (!inner && typeof document.elementFromPoint === 'function') {
                    var hit = document.elementFromPoint(e.clientX, e.clientY);
                    inner = hit && hit.closest ? hit.closest('.ppt-el-text-inner') : null;
                }
                if (inner) {
                    var host = inner.closest('[data-el-id],[data-custom-el]');
                    if (!host) return;
                    if (host.hasAttribute('data-el-id')) {
                        state.selectedEl = host.getAttribute('data-el-id');
                        state.editingEl = state.selectedEl;
                        state.editingCustom = null;
                    } else {
                        state.editingCustom = host.getAttribute('data-custom-el');
                        state.editingEl = null;
                    }
                    renderCanvas();
                    var focusNode = canvasEl.querySelector('.ppt-el-text-inner[contenteditable="true"]');
                    if (focusNode) {
                        focusNode.focus();
                        try {
                            var r = document.createRange();
                            r.selectNodeContents(focusNode);
                            r.collapse(false);
                            var sel = window.getSelection();
                            sel.removeAllRanges();
                            sel.addRange(r);
                        } catch (err) { /* 忽略 */ }
                    }
                    return;
                }
                var node2 = e.target.closest ? e.target.closest('[data-el-id]') : null;
                if (!node2 && typeof document.elementFromPoint === 'function') {
                    var hit2 = document.elementFromPoint(e.clientX, e.clientY);
                    node2 = hit2 && hit2.closest ? hit2.closest('[data-el-id]') : null;
                }
                if (!node2) return;
                var s2 = selectedSlide();
                var el2 = s2 && (s2.elements || []).filter(function (x) { return x.id === node2.getAttribute('data-el-id'); })[0];
                if (!el2) return;
                if (el2.type === 'image') openImageDialog(el2);
                else if (el2.type === 'video') openVideoDialog(el2);
            });
            canvasEl.addEventListener('focusout', function (e) {
                if (!e.target || !e.target.classList || !e.target.classList.contains('ppt-el-text-inner')) return;
                if (!state.editingEl && !state.editingCustom) return;
                state.editingEl = null;
                state.editingCustom = null;
                touch();
                setTimeout(function () { var ib = $('#ppt-inspector'); if (stage && !(ib && ib.contains(document.activeElement))) renderCanvas(); }, 0);
            });
        }
        on('#ppt-generate', 'click', doGenerate);
        on('#ppt-typeset', 'click', doTypeset);
        on('#ppt-notes-toggle', 'click', function () {
            state.notesOpen = !state.notesOpen;
            var bar = $('#ppt-notes-bar');
            if (bar) bar.hidden = !state.notesOpen;
            this.classList.toggle('active', state.notesOpen);
            requestAnimationFrame(function () { fitCanvas(); fitPresent(); });
        });
        on('#ppt-layout', 'change', function () {
            if (!state.deck) return;
            var slide = state.deck.slides[state.index];
            slide.layout = this.value;
            if (isCustomLayoutId(slide.layout)) {
                var pickedSpec = customLayoutSpec(slide.layout, state.deck);
                if (pickedSpec) {
                    state.deck.customLayouts = state.deck.customLayouts || {};
                    state.deck.customLayouts[slide.layout] = JSON.parse(JSON.stringify(pickedSpec));
                }
            }
            /* 手动切到卡片页时，把已有要点搬进去 —— 否则原来的字看起来像被吞了 */
            if (slide.layout === 'cards' && !(slide.cards || []).length && (slide.bullets || []).length) {
                slide.cards = cardsFromBullets(slide.bullets);
            }
            renderAll();
            touch();
        });
        on('#ppt-title-input', 'input', function () {
            if (!state.deck) return;
            state.deck.title = this.value.slice(0, 90);
            touch();
            renderCanvas();
            refreshListSoon();
        });
        on('#ppt-notes', 'input', function () {
            if (!state.deck) return;
            state.deck.slides[state.index].notes = this.value;
            touch();
        });
        on('#ppt-count', 'change', function () {
            this.value = clamp(parseInt(this.value || '10', 10), 4, MAX_SLIDES);
        });
        var themes = $('#ppt-themes');
        if (themes) themes.addEventListener('click', function (e) {
            var b = e.target.closest('.ppt-theme');
            if (b) setTheme(b.getAttribute('data-theme'));
        });
        /* 配色方式：我来选 ↔ AI 决定 */
        var pmode = $('#ppt-palette-mode');
        if (pmode) pmode.addEventListener('click', function (e) {
            var b = e.target.closest('button[data-pmode]');
            if (!b) return;
            state.paletteMode = b.getAttribute('data-pmode') === 'ai' ? 'ai' : 'manual';
            syncPaletteUI();
            savePrefs(Object.assign(loadPrefs(), { paletteMode: state.paletteMode }));
        });
        on('#ppt-palette-ai-btn', 'click', doPalette);
        on('#ppt-c-apply', 'click', function () {
            if (!state.deck) return;
            var bg = $('#ppt-c-bg') && $('#ppt-c-bg').value;
            var accent = $('#ppt-c-accent') && $('#ppt-c-accent').value;
            var textc = $('#ppt-c-text') && $('#ppt-c-text').value;
            var p = normalizePalette({ name: t('自定义配色', 'Custom'), bg: bg, accent: accent, text: textc }, state.deck.theme);
            if (!p) {
                toast(t('颜色没取到，请重新选一次', 'Could not read those colours; pick again'), 'ri-error-warning-line');
                return;
            }
            state.paletteMode = 'manual';
            applyPalette(p);
            syncPaletteUI();
            savePrefs(Object.assign(loadPrefs(), { paletteMode: 'manual' }));
            toast(t('已套用自定义配色', 'Custom palette applied'), 'ri-palette-line');
        });
        on('#ppt-layout-mode', 'change', function () {
            savePrefs(Object.assign(loadPrefs(), { layoutMode: this.value === 'auto' ? 'auto' : 'fixed' }));
        });
        var list = $('#ppt-slide-list');
        if (list) {
            list.addEventListener('click', function (e) {
                var item = e.target.closest('[data-i]');
                if (item) go(parseInt(item.getAttribute('data-i'), 10));
            });
            list.addEventListener('keydown', function (e) {
                var item = e.target.closest('[data-i]');
                if (item && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    go(parseInt(item.getAttribute('data-i'), 10));
                }
            });
        }
        ['#ppt-topic', '#ppt-material'].forEach(function (sel) {
            var n = $(sel);
            if (n) n.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doGenerate(); }
            });
        });
        if (!window.__pptLabKeys) {
            window.__pptLabKeys = true;
            document.addEventListener('keydown', function (e) {
                if (!stage) return;
                if ($('#ppt-present')) return;
                if ($('#ppt-lm-mask')) {
                    if (e.key === 'Escape') { e.preventDefault(); closeLayoutManager(); }
                    return;
                }
                if ($('#ppt-add-mask')) {
                    if (e.key === 'Escape') { e.preventDefault(); $('#ppt-add-mask').remove(); }
                    return;
                }
                if ($('#ppt-mask')) {
                    if (e.key === 'Escape') { e.preventDefault(); closeLibrary(); }
                    return;
                }
                if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
                    e.preventDefault();
                    saveDraft(state.deck, true);
                    toast(t('草稿已保存', 'Draft saved'), 'ri-save-line');
                    return;
                }
                var el = e.target;
                var tag = (el && el.tagName || '').toLowerCase();
                if (tag === 'input' || tag === 'textarea' || tag === 'select' || (el && el.isContentEditable)) return;
                /* 选中自由元素时：方向键微调、Delete 删除、Ctrl+D 复制、Esc 取消选择 */
                if (state.selectedEl && !state.editingEl) {
                    var selEl = selectedElement();
                    if (selEl) {
                        if (e.key === 'Delete' || e.key === 'Backspace') {
                            e.preventDefault();
                            elementArrangement(selEl, 'del');
                            renderCanvas(); refreshListSoon(); touch(); renderInspector();
                            return;
                        }
                        if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) {
                            e.preventDefault();
                            elementArrangement(selEl, 'dup');
                            renderCanvas(); refreshListSoon(); touch(); renderInspector();
                            return;
                        }
                        var step = e.shiftKey ? 10 : 2;
                        var nudged = false;
                        if (e.key === 'ArrowLeft') { selEl.x -= step; nudged = true; }
                        else if (e.key === 'ArrowRight') { selEl.x += step; nudged = true; }
                        else if (e.key === 'ArrowUp') { selEl.y -= step; nudged = true; }
                        else if (e.key === 'ArrowDown') { selEl.y += step; nudged = true; }
                        if (nudged) {
                            e.preventDefault();
                            renderCanvas(); refreshListSoon(); touch(); renderInspector();
                            return;
                        }
                        if (e.key === 'Escape') {
                            e.preventDefault();
                            state.selectedEl = null;
                            renderCanvas();
                            return;
                        }
                    }
                }
                if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(state.index - 1); }
                else if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(state.index + 1); }
                else if (e.key === 'Escape') {
                    var left = $('#ppt-left');
                    if (left) left.classList.remove('open');
                }
            });
            window.addEventListener('beforeunload', function () {
                if (state.deck) saveDraft(state.deck, true);
            });
            window.addEventListener('resize', function () {
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(function () { fitCanvas(); fitPresent(); lmFitStage(); }, 160);
            });
        }
    }

    /* ================= 对外接口 ================= */

    window.PptLab = {
        version: '1.1',
        open: open,
        demo: openDemo,
        close: close,
        mountPanel: mountPanel,
        __test: {
            buildPptx: buildPptx,
            buildHtmlDocument: buildHtmlDocument,
            outlineToDeck: outlineToDeck,
            deckFromJson: deckFromJson,
            tryParseJson: tryParseJson,
            normalizeDeck: normalizeDeck,
            demoDeck: demoDeck,
            /* 配色相关：给控制台 / 自动测试用，方便核对 AI 色是否被兜住 */
            normalizePalette: normalizePalette,
            paletteForStyle: paletteForStyle,
            paletteOf: paletteOf
        }
    };

    /* 如果站点是动态插入实验室标签页的，面板会自己重试；这里再兜一次。 */
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { panelTries = 0; tryMountPanel(); });
    }
})();
