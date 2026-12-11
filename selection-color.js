/* ============================================================
   选中文本配色（::selection）
   ------------------------------------------------------------
   各主题自带一套选区颜色：深色是金、星铁是橙、绝区零是荧光绿、
   DeepSeek 是蓝。这个脚本让用户在「设置 → 界面外观 → 选中文本配色」
   里自己指定底色与文字色，并覆写所有主题的规则。

   · 只接受纯十六进制颜色，值会被拼进 <style> 里，必须防注入；
   · 不开启时一行 CSS 都不写，完全跟随主题；
   · 主站 / 论坛 / 文档 / 角色市场 / 插件市场都加载这个脚本，
     所以同一个配色在这些页面里是一致的；
   · 脚本要在首屏渲染前跑（放在 <head> 末尾或主题引导之后），
     否则换页时会先闪一下主题自带的选区色。
   ============================================================ */
(function () {
    'use strict';

    var KEY_ON = 'myswSelectionOn';
    var KEY_BG = 'myswSelectionBg';
    var KEY_TX = 'myswSelectionText';
    var STYLE_ID = 'mysw-selection-color-style';
    var DEFAULT_BG = '#e6c78a';
    var DEFAULT_TX = '#1a1c23';

    function hex(v, fallback) {
        v = String(v == null ? '' : v).trim();
        return /^#[0-9a-f]{3,8}$/i.test(v) ? v : fallback;
    }

    function read() {
        try {
            return {
                on: localStorage.getItem(KEY_ON) === '1',
                bg: hex(localStorage.getItem(KEY_BG), DEFAULT_BG),
                text: hex(localStorage.getItem(KEY_TX), DEFAULT_TX)
            };
        } catch (e) {
            return { on: false, bg: DEFAULT_BG, text: DEFAULT_TX };
        }
    }

    function apply(cfg) {
        cfg = cfg || read();
        var old = document.getElementById(STYLE_ID);
        if (old) old.remove();
        if (!cfg.on) return false;
        var bg = hex(cfg.bg, DEFAULT_BG);
        var tx = hex(cfg.text, DEFAULT_TX);
        var st = document.createElement('style');
        st.id = STYLE_ID;
        /* !important 是必需的：主题里的 body.xxx-theme ::selection 特异性更高，
           而且星铁 / 绝区零的规则不带 !important，谁后加载谁赢不靠谱。 */
        st.textContent =
            '::selection{background:' + bg + ' !important;color:' + tx + ' !important;}\n' +
            '::-moz-selection{background:' + bg + ' !important;color:' + tx + ' !important;}\n' +
            'body ::selection{background:' + bg + ' !important;color:' + tx + ' !important;}\n' +
            'body ::-moz-selection{background:' + bg + ' !important;color:' + tx + ' !important;}';
        (document.head || document.documentElement).appendChild(st);
        return true;
    }

    function save(patch) {
        var cur = read();
        var next = {
            on: patch && patch.on !== undefined ? !!patch.on : cur.on,
            bg: hex(patch && patch.bg, cur.bg),
            text: hex(patch && patch.text, cur.text)
        };
        try {
            localStorage.setItem(KEY_ON, next.on ? '1' : '0');
            localStorage.setItem(KEY_BG, next.bg);
            localStorage.setItem(KEY_TX, next.text);
        } catch (e) { /* 隐私模式写不进去：至少本次会话内生效 */ }
        apply(next);
        return next;
    }

    function reset() {
        try {
            localStorage.removeItem(KEY_ON);
            localStorage.removeItem(KEY_BG);
            localStorage.removeItem(KEY_TX);
        } catch (e) { }
        var old = document.getElementById(STYLE_ID);
        if (old) old.remove();
    }

    window.MySWSelection = {
        read: read,
        apply: apply,
        save: save,
        reset: reset,
        defaults: { bg: DEFAULT_BG, text: DEFAULT_TX }
    };

    /* 立即生效一次：这是首屏防闪的关键 */
    apply();

    /* 另一个标签页改了配色，这边跟着变 */
    window.addEventListener('storage', function (ev) {
        if (!ev || ev.key === KEY_ON || ev.key === KEY_BG || ev.key === KEY_TX) apply();
    });
})();
