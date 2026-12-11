/* 静态弹窗共用：沿用各页原来的打开/取消逻辑，只管理键盘和焦点。 */
(() => {
    'use strict';
    const selector = 'button, a[href], input, select, textarea, summary, [tabindex], [contenteditable="true"]';
    let last = document.activeElement, previous = null;
    document.addEventListener('focusin', e => { previous = last; last = e.target; }, true);
    function usable(el) {
        return el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden], [inert]') && el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
    }
    document.querySelectorAll('[data-focus-dialog]').forEach(box => {
        const isOpen = () => box.hasAttribute('hidden') ? false : box.matches('.modal-overlay, .povl') ? box.matches('.show, .on') : true;
        const closer = () => box.querySelector(box.dataset.focusDialog);
        let open = false, opener = null;
        function sync() {
            if (open === isOpen()) return;
            open = !open;
            const active = document.activeElement;
            if (open) {
                opener = box.contains(active) ? previous : active;
                if ((!opener || opener === document.body) && box.dataset.focusReturn) {
                    opener = document.querySelector(box.dataset.focusReturn);
                }
                if (!box.contains(active)) closer()?.focus({preventScroll:true});
            } else {
                if (opener?.isConnected && (box.contains(active) || active === document.body)) opener.focus?.({preventScroll:true});
                opener = null;
            }
        }
        new MutationObserver(sync).observe(box, {attributes:true, attributeFilter:['class', 'hidden']});
        sync();
        box.addEventListener('keydown', e => {
            if (!isOpen() || e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.target.closest('[data-focus-dialog]') !== box) return;
            if (e.key === 'Escape') {
                // 展开的自定义组合框先处理自己的 Esc。
                if (e.target.closest('[aria-expanded="true"][aria-haspopup]')) return;
                const cancel = closer();
                if (cancel && !cancel.disabled) { e.preventDefault(); e.stopPropagation(); cancel.click(); }
                return;
            }
            if (e.key !== 'Tab') return;
            const stops = Array.from(box.querySelectorAll(selector)).filter(usable);
            if (!stops.length) { e.preventDefault(); return; }
            if (document.activeElement === (e.shiftKey ? stops[0] : stops[stops.length - 1])) {
                e.preventDefault(); (e.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
            }
        });
    });
})();
