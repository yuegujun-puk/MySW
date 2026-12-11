// Shared by the chat page and the standalone Code workspace.
(() => {
    let viewer;
    function createViewer() {
        let modal = document.getElementById('image-preview-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'image-preview-modal';
            modal.className = 'image-preview-modal';
            modal.hidden = true;
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.setAttribute('aria-label', '图片预览');
            modal.innerHTML = '<div class="image-preview-toolbar"></div><div class="image-preview-stage"><img id="image-preview-target" alt=""></div>';
            const toolbar = modal.firstElementChild;
            for (const [id, label, icon] of [['zoom-out','缩小','subtract'],['zoom-in','放大','add'],['rotate','顺时针旋转','refresh'],['reset','复位','aspect-ratio'],['download','下载图片','download-2'],['close','关闭','close']]) {
                const btn = document.createElement(id === 'download' ? 'a' : 'button');
                btn.id = 'image-preview-' + id;
                btn.title = label;
                btn.setAttribute('aria-label', label);
                btn.innerHTML = `<i class="ri-${icon}-line"></i>`;
                toolbar.appendChild(btn);
            }
            document.body.appendChild(modal);
        }
        const stage = modal.querySelector('.image-preview-stage'), img = stage.querySelector('img');
        const control = id => modal.querySelector('#image-preview-' + id);
        modal.setAttribute('aria-label', '图片预览，可用方向键平移，Escape 关闭');
        stage.title = '拖动或使用方向键平移，按住 Shift 加大步长';
        let scale, angle, x, y, drag, focus, overflow;
        const clamp = (v, limit) => Math.max(-limit, Math.min(limit, v));
        function draw() {
            const sideways = angle % 180 !== 0;
            const w = sideways ? img.offsetHeight : img.offsetWidth, h = sideways ? img.offsetWidth : img.offsetHeight;
            const style = getComputedStyle(stage);
            const available = (dimension, a, b) => dimension - parseFloat(style[a]) - parseFloat(style[b]);
            x = clamp(x, Math.max(0, (w * scale - available(stage.clientWidth,'paddingLeft','paddingRight')) / 2));
            y = clamp(y, Math.max(0, (h * scale - available(stage.clientHeight,'paddingTop','paddingBottom')) / 2));
            img.style.transform = `translate(${x}px, ${y}px) scale(${scale}) rotate(${angle}deg)`;
        }
        function reset() { scale = 1; angle = x = y = 0; draw(); }
        function zoom(delta) { scale = Math.max(.25, Math.min(5, scale + delta)); draw(); }
        function close() {
            modal.hidden = true; drag = null; img.removeAttribute('src');
            document.body.style.overflow = overflow;
            if (focus && typeof focus.focus === 'function') focus.focus({preventScroll:true});
        }
        control('close').onclick = close;
        control('zoom-in').onclick = () => zoom(.25);
        control('zoom-out').onclick = () => zoom(-.25);
        control('rotate').onclick = () => { angle = (angle + 90) % 360; draw(); };
        control('reset').onclick = reset;
        img.draggable = false;
        img.addEventListener('pointerdown', e => {
            if (!e.isPrimary || e.button !== 0) return;
            drag = {id:e.pointerId, x:e.clientX-x, y:e.clientY-y};
            img.setPointerCapture(e.pointerId);
        });
        img.addEventListener('pointermove', e => {
            if (!drag || drag.id !== e.pointerId) return;
            x = e.clientX-drag.x; y = e.clientY-drag.y; draw();
        });
        img.onlostpointercapture = () => { drag = null; };
        stage.onclick = e => { if (e.target === stage) close(); };
        stage.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY < 0 ? .15 : -.15); }, {passive:false});
        document.addEventListener('keydown', e => {
            if (modal.hidden || modal.closest('[inert]') || e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
            if (!e.ctrlKey && !e.metaKey && !e.altKey && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) {
                const step = e.shiftKey ? 96 : 32;
                x += (Number(e.key === 'ArrowLeft') - Number(e.key === 'ArrowRight')) * step;
                y += (Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown')) * step;
                e.preventDefault(); e.stopImmediatePropagation(); draw(); return;
            }
            if (e.key === 'Tab') {
                const first = control('zoom-out'), last = control('close');
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
            }
        }, true);
        window.addEventListener('resize', () => { if (!modal.hidden) draw(); });
        img.onload = draw;
        return (src, alt) => {
            if (modal.hidden) { focus = document.activeElement; overflow = document.body.style.overflow; }
            img.alt = alt || '聊天图片'; img.src = src;
            control('download').href = src; control('download').download = `聊天图片-${Date.now()}`;
            modal.hidden = false; document.body.style.overflow = 'hidden'; reset(); control('close').focus();
        };
    }
    window.MySWImagePreview = (src, alt) => {
        if (!src) return;
        (viewer || (viewer = createViewer()))(src, alt);
    };
})();
