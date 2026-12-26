/* ============================================================
 * 平板 / 触屏体验增强（只在大屏触屏或粗指针设备启用，不影响鼠标桌面端）
 * 1. 顶栏整合：视图切换收进顶栏工具组，搜索栏可折叠；竖屏不再压标题。
 * 2. 掌触 / 手肘误触抑制：多触点重叠期间的按钮点击与次触点点击拦截。
 * 3. 长按保护：长按松手后的合成 click 不关掉刚弹出的菜单、不触发底下按钮。
 * ============================================================ */
(function () {
    'use strict';

    const coarseMq = window.matchMedia ? window.matchMedia('(pointer: coarse)') : { matches: false };
    const ua = navigator.userAgent || '';
    const isTouchTabletUa = navigator.maxTouchPoints > 0 && /iPad|Android|HarmonyOS|Tablet/i.test(ua);

    function shouldEnableTouchMode() {
        return coarseMq.matches || isTouchTabletUa;
    }

    if (shouldEnableTouchMode()) {
        document.documentElement.classList.add('touch-mode');
    }
    // 浏览器窗口跨接外接显示器导致指针能力变化时同步一次（仅 coarse 切换）
    if (coarseMq.addEventListener) {
        coarseMq.addEventListener('change', () => {
            if (coarseMq.matches || isTouchTabletUa) document.documentElement.classList.add('touch-mode');
        });
    }

    function isTouchMode() {
        return document.documentElement.classList.contains('touch-mode');
    }

    function makeIconBtn(id, iconClass, label) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = id;
        btn.className = 'icon-btn';
        btn.title = label;
        btn.setAttribute('aria-label', label);
        const icon = document.createElement('i');
        icon.className = iconClass;
        btn.appendChild(icon);
        return btn;
    }

    function initTouchLayout() {
        if (!isTouchMode()) return;
        const header = document.querySelector('.chat-header');
        const headerGroup = header?.querySelector(':scope > div');
        const clearBtn = document.getElementById('clear-chat-btn');
        const viewBtn = document.getElementById('view-toggle-btn');

        const tabletWidthMq = window.matchMedia ? window.matchMedia('(min-width: 601px)') : { matches: true };

        // 视图切换按钮：平板宽度（>600px）收进顶栏工具组，不再悬浮遮挡也不被隐藏；
        // 手机窄屏保持原来的右上角悬浮位置与原顶栏高度。
        const placeViewToggle = () => {
            if (!viewBtn || !headerGroup) return;
            if (tabletWidthMq.matches) {
                if (viewBtn.parentElement !== headerGroup) headerGroup.appendChild(viewBtn);
            } else {
                const menuBtn = document.getElementById('mobile-menu-btn');
                const app = document.getElementById('app-container');
                if (app && viewBtn.parentElement !== app) {
                    if (menuBtn?.parentElement === app) menuBtn.after(viewBtn);
                    else app.prepend(viewBtn);
                }
            }
        };
        viewBtn?.classList.add('icon-btn');
        if (viewBtn) {
            viewBtn.title = '切换手机 / 宽屏布局';
            viewBtn.setAttribute('aria-label', '切换手机 / 宽屏布局');
            placeViewToggle();
            if (tabletWidthMq.addEventListener) tabletWidthMq.addEventListener('change', placeViewToggle);
        }

        // 触屏设备没有 Enter/Shift+Enter 键，缩短桌面提示避免输入框窄时占位文字折行被裁
        const msgInput = document.getElementById('message-input');
        if (msgInput && msgInput.placeholder && msgInput.placeholder.startsWith('输入消息')) {
            msgInput.dataset.desktopPlaceholder = msgInput.placeholder;
            msgInput.placeholder = '输入消息…（/help 查看指令）';
        }

        // 聊天搜索栏：平板默认收起空搜索栏腾出纵向空间，顶栏放放大镜随时打开（手机沿用原功能开关）
        const searchBar = document.getElementById('chat-search-bar');
        const searchInput = document.getElementById('chat-search-input');
        const featureToggle = document.getElementById('show-chat-search');

        const setSearchVisible = (visible, focus = false) => {
            if (!searchBar) return;
            searchBar.hidden = !visible;
            searchBar.style.display = visible ? '' : 'none';
            const toggle = document.getElementById('chat-search-toggle-btn');
            if (toggle) {
                toggle.classList.toggle('active', visible);
                toggle.setAttribute('aria-expanded', visible ? 'true' : 'false');
            }
            if (visible && focus) setTimeout(() => searchInput?.focus(), 60);
        };

        if (searchBar && headerGroup && tabletWidthMq.matches) {
            const searchToggle = makeIconBtn('chat-search-toggle-btn', 'ri-search-line', '搜索当前对话');
            searchToggle.setAttribute('aria-expanded', 'false');
            if (clearBtn && clearBtn.parentElement === headerGroup) {
                headerGroup.insertBefore(searchToggle, clearBtn);
            } else {
                headerGroup.prepend(searchToggle);
            }
            const closeBtn = makeIconBtn('chat-search-close-btn', 'ri-close-line', '收起搜索栏');
            searchBar.appendChild(closeBtn);

            const syncWithFeatureToggle = () => {
                const enabled = featureToggle ? featureToggle.checked !== false : true;
                searchToggle.hidden = !enabled;
                if (!enabled) setSearchVisible(false);
            };
            syncWithFeatureToggle();
            featureToggle?.addEventListener('change', syncWithFeatureToggle);

            searchToggle.addEventListener('click', (e) => {
                e.stopPropagation();
                const isOpen = !searchBar.hidden && searchBar.style.display !== 'none';
                setSearchVisible(!isOpen, !isOpen);
            });
            closeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                setSearchVisible(false);
            });

            // 默认把空搜索栏收起，省出约 50px 高度给聊天记录
            if (!searchInput || !searchInput.value.trim()) setSearchVisible(false);
            else setSearchVisible(true);

            // 若核心逻辑因为功能开关重新展开搜索栏，保持 hidden 与 style 同步
            const mo = new MutationObserver(() => {
                if (searchBar.hidden && searchBar.style.display !== 'none') searchBar.style.display = 'none';
            });
            mo.observe(searchBar, { attributes: true, attributeFilter: ['hidden', 'style'] });
        }

        // 旋转屏幕后核心布局函数已监听 resize；这里在软键盘收起后再补查一次视口，避免键盘期间的误判残留
        window.visualViewport?.addEventListener('resize', () => {
            setTimeout(() => window.dispatchEvent(new Event('resize')), 120);
        }, { passive: true });
    }

    /* ---------------- 掌触 / 手肘误触抑制 ---------------- */
    const activeTouches = new Set();
    let multiInCurrentSeq = false;
    let multiGraceUntil = 0;

    const GUARD_SELECTOR = [
        'button', '[role="button"]', '.icon-btn', '.input-icons i', '#send-btn', '#command-panel-btn',
        '#input-avatar', '.avatar-menu-item', '.friend-menu-item', 'summary'
    ].join(',');

    function isGuardTarget(node) {
        if (!(node instanceof Element)) return false;
        // 图片查看器 / 画布 / 棋盘 / 游戏画布内需要双指捏合或多点操作，不拦截
        if (node.closest('canvas, .image-preview-stage, [data-no-palm-guard]')) return false;
        return Boolean(node.closest(GUARD_SELECTOR));
    }

    window.addEventListener('touchstart', (e) => {
        for (const t of e.changedTouches) activeTouches.add(t.identifier);
        if (e.touches.length > 1) multiInCurrentSeq = true;
        if (!isTouchMode()) return;
        // 次触点（手肘/手掌）直接落在按钮上：阻止合成鼠标与 click 事件
        if (e.touches.length > 1 && isGuardTarget(e.target) && e.cancelable) {
            e.preventDefault();
        }
    }, { capture: true, passive: false });

    window.addEventListener('touchend', (e) => {
        for (const t of e.changedTouches) activeTouches.delete(t.identifier);
        if (multiInCurrentSeq) multiGraceUntil = performance.now() + 200;
        if (e.touches.length === 0) multiInCurrentSeq = false;
    }, { capture: true, passive: true });

    window.addEventListener('touchcancel', (e) => {
        for (const t of e.changedTouches) activeTouches.delete(t.identifier);
        if (activeTouches.size === 0) multiInCurrentSeq = false;
        if (multiInCurrentSeq) multiGraceUntil = performance.now() + 200;
    }, { capture: true, passive: true });

    window.addEventListener('pointerdown', (e) => {
        if (!isTouchMode()) return;
        if (e.pointerType === 'touch' && !e.isPrimary && isGuardTarget(e.target) && e.cancelable) {
            e.preventDefault();
        }
    }, { capture: true, passive: false });

    window.addEventListener('click', (e) => {
        if (!isTouchMode()) return;
        // 只拦截真实物理点击，绝不影响代码里的 element.click() 调用
        if (!e.isTrusted) return;
        if (!isGuardTarget(e.target)) return;
        const now = performance.now();
        if (activeTouches.size > 0 || now < multiGraceUntil) {
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    }, { capture: true, passive: false });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => setTimeout(initTouchLayout, 0));
    } else {
        setTimeout(initTouchLayout, 0);
    }
})();
