/* My SW 官方站 —— 交互脚本（无依赖）
   1. 滚动后给导航加底色
   2. 移动端折叠菜单
   3. 元素进入视口时淡入
   4. 点截图放大查看                                        */
(function () {
    'use strict';

    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* ---------- 1. 导航吸顶状态 ---------- */
    var nav = document.getElementById('nav');
    if (nav) {
        var onScroll = function () {
            nav.classList.toggle('is-stuck', window.scrollY > 8);
        };
        onScroll();
        window.addEventListener('scroll', onScroll, { passive: true });
    }

    /* ---------- 2. 移动端菜单 ---------- */
    var toggle = document.getElementById('navToggle');
    var links = document.getElementById('navLinks');
    if (toggle && links) {
        nav.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && links.classList.contains('is-open')) {
                links.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false');
                toggle.focus(); e.preventDefault();
            }
        });
        toggle.addEventListener('click', function () {
            var open = links.classList.toggle('is-open');
            toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
        links.addEventListener('click', function (e) {
            if (e.target.closest('a')) {
                links.classList.remove('is-open');
                toggle.setAttribute('aria-expanded', 'false');
            }
        });
    }

    /* ---------- 3. 进入视口淡入 ---------- */
    var items = Array.prototype.slice.call(document.querySelectorAll('.reveal'));
    document.documentElement.classList.add('site-ready');
    if (reduceMotion || !('IntersectionObserver' in window)) {
        items.forEach(function (el) { el.classList.add('in'); });
    } else {
        var io = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                var el = entry.target;
                var delay = Number(el.dataset.delay || 0);
                setTimeout(function () { el.classList.add('in'); }, delay);
                io.unobserve(el);
            });
        }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
        items.forEach(function (el, i) {
            // 功能卡片按列错开，避免整片同时冒出
            if (el.classList.contains('card')) el.dataset.delay = String((i % 4) * 55);
            io.observe(el);
        });
    }

    /* ---------- 4. 截图放大 ---------- */
    document.addEventListener('click', function (e) {
        var link = e.target.closest('.shot-link');
        if (!link || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.button !== 0) return;
        var dialog = document.createElement('dialog');
        if (!dialog.showModal) return; // 旧浏览器和无 JS 都可以直接打开原图。
        e.preventDefault();
        dialog.className = 'shot-overlay';
        dialog.setAttribute('aria-label', link.getAttribute('aria-label'));
        dialog.innerHTML = '<button type="button" class="shot-close" autofocus>关闭预览</button><img alt="">';
        var img = dialog.querySelector('img');
        img.src = link.href; img.alt = link.querySelector('img').alt;
        var overflow = document.body.style.overflow;
        dialog.addEventListener('click', function () { dialog.close(); });
        dialog.addEventListener('close', function () {
            dialog.remove(); document.body.style.overflow = overflow; link.focus({preventScroll:true});
        }, {once:true});
        document.body.appendChild(dialog); dialog.showModal();
        dialog.classList.add('show'); document.body.style.overflow = 'hidden';
    });
})();
