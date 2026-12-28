/* space-route-guard.js —— 用户代码空间与站点页面重名时的分流
 *
 * 访问 /gal 这类地址时，如果本机正好有一个同名的用户代码空间，
 * 不直接让空间抢占页面，而是跳到 space-chooser.html 让用户选：
 * 打开自己的代码空间，还是打开原来的站点页面（例如 GAL 工作室）。
 *
 * 这个脚本要放在各页面 <head> 里尽早加载，不依赖其它模块，
 * 只读 localStorage['userSpaces_v1']，不改任何数据。
 * 同时把路由表挂到 window.MySWSpaceRoute，给 user-space.js / 工作台复用。
 */
(function () {
    'use strict';

    /* 已有的独立页面：空间 ID 和它们重名时走选择页，而不是直接屏蔽。 */
    var ROUTES = {
        docs: { label: '使用文档', href: 'docs.html' },
        character: { label: '角色卡市场', href: 'character.html' },
        forum: { label: '论坛', href: 'forum.html' },
        gal: { label: 'GAL 工作室', href: 'gal.html' },
        'image-studio': { label: 'AI 生图工作室', href: 'image-studio.html' },
        'icefire-market': { label: '冰火人关卡市场', href: 'icefire-market.html' },
        'plugin-marketplace': { label: '插件市场', href: 'plugin-marketplace.html' },
        legal: { label: '法律与隐私', href: 'legal.html' },
        author: { label: '关于作者', href: 'author.html' },
        code: { label: 'Code 工作台', href: 'code/' },
        production: { label: '角色卡工坊', href: 'production/' },
        'official-site': { label: '官方网站', href: 'official-site/' }
    };

    /* 真正不能当空间 ID 的基础设施路径（不是页面，也不该被当成空间）。 */
    var HARD_RESERVED = ['index', 'index.html', '404.html', 'favicon.ico', 'robots.txt',
        'sw.js', 'manifest.json', 'sitemap.xml', 'assets', 'static', 'settings'];

    var SPACE_ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;

    function scriptBase() {
        var cs = document.currentScript;
        var src = cs && cs.src ? cs.src : '';
        try { return new URL('.', src || location.href).href; }
        catch (e) { return './'; }
    }
    var BASE = scriptBase();

    function readSpaces() {
        try {
            var d = JSON.parse(localStorage.getItem('userSpaces_v1') || 'null');
            return (d && Array.isArray(d.spaces)) ? d.spaces : [];
        } catch (e) { return []; }
    }

    function findSpace(id) {
        if (!id) return null;
        var low = String(id).toLowerCase();
        var list = readSpaces();
        for (var i = 0; i < list.length; i++) {
            if (String(list[i].id || '').toLowerCase() === low) return list[i];
        }
        return null;
    }

    function routeOf(seg) {
        var k = String(seg || '').toLowerCase();
        return Object.prototype.hasOwnProperty.call(ROUTES, k)
            ? { id: k, label: ROUTES[k].label, href: ROUTES[k].href }
            : null;
    }

    function isHardReserved(id) {
        return HARD_RESERVED.indexOf(String(id || '').toLowerCase()) >= 0;
    }

    /* 空间直开地址：走 index.html 的 ?space= 入口，避开同名页面。 */
    function spaceUrl(id) {
        return 'index.html?space=' + encodeURIComponent(id);
    }

    function chooserUrl(id, route) {
        var q = '?id=' + encodeURIComponent(id) + '&site=' + encodeURIComponent((route && route.id) || '');
        try { return new URL('space-chooser.html' + q, BASE).href; }
        catch (e) { return 'space-chooser.html' + q; }
    }

    /* 当前路径是不是「和站点页面重名、且本机确实有这个名字的空间」。 */
    function conflictAt(pathname) {
        var m = /^\/([a-zA-Z0-9_-]{1,32})\/?$/.exec(pathname || '');
        if (!m) return null;
        var route = routeOf(m[1]);
        if (!route) return null;
        var sp = findSpace(m[1]);
        if (!sp) return null;
        return { space: sp, route: route };
    }

    window.MySWSpaceRoute = {
        ROUTES: ROUTES,
        HARD_RESERVED: HARD_RESERVED,
        SPACE_ID_RE: SPACE_ID_RE,
        base: BASE,
        findSpace: findSpace,
        routeOf: routeOf,
        isHardReserved: isHardReserved,
        spaceUrl: spaceUrl,
        chooserUrl: chooserUrl,
        conflictAt: conflictAt
    };

    /* 自动分流：只在顶层页面做，iframe 里的沙箱页面不参与。 */
    if (window.top !== window.self) return;
    try {
        var c = conflictAt(location.pathname);
        if (c) location.replace(chooserUrl(c.space.id, c.route));
    } catch (e) { /* 读不到本地存储就当作没有重名 */ }
})();
