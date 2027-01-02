/* 聊天公式：先让 marked 把公式当成完整 token，净化消息后才排版。
   只改视图，不改聊天记录、复制源文或发给模型的内容。 */
(function () {
    'use strict';
    try {
        const toggles = JSON.parse(localStorage.getItem('chatSettings') || '{}').featureToggles || {};
        if (toggles.enableLatexMermaid === false || toggles['enable-latex-mermaid'] === false) return;
        if (window.ScriptLoader ? !ScriptLoader.isEnabled('optimizations.js') :
            JSON.parse(localStorage.getItem('scriptLoadSettings') || '{}')['optimizations.js'] === false) return;
    } catch (_) { /* 禁用本地存储时使用默认开关 */ }

    const opener = /\$|\\[([]/;
    const delimiters = {
        '$$': /^\$\$((?:[^$\\`]|\\[\s\S])+)\$\$/,
        '$': /^\$(?!\$)((?:[^$\\`\n]|\\[^\n])+)\$(?!\d)/,
        '\\(': /^\\\(((?:[^\\`]|\\(?!\()[\s\S])+?)\\\)/,
        '\\[': /^\\\[((?:[^\\`]|\\(?!\[)[\s\S])+?)\\\]/
    };
    function formula(src) {
        if (src[0] !== '$' && src[0] !== '\\') return;
        const left = src[0] === '$' && src[1] !== '$' ? '$' : src.slice(0, 2);
        const match = delimiters[left]?.exec(src.slice(0, 16384));
        if (!match || !match[1].trim()) return;
        // $5 和 $10、$5 至 $x$ 等不应把下一个起始符当成结束符。
        if (left === "$") {
            const body = match[1];
            if (/^\s/.test(body) !== /\s$/.test(body)) return;
            if (/^\d[\d,.]*(?:[。！？，；：、]|\s+[a-zA-Z]{2,}\b|[\u4e00-\u9fff])/.test(body)) return;
        }
        return { type: 'swFormula', raw: match[0], tex: match[1].trim(), block: left === '$$' || left === '\\[' };
    }

    // 仅传给聊天这一次 marked.parse，不改变全局 renderer 或其他页面。
    const extensions = {
        startBlock: [src => src.search(/^ {0,3}(?:\$\$|\\\[)/m)],
        block: [function (src) {
            if (!/^ {0,3}(?:\$\$|\\\[)/.test(src)) return;
            const indent = src.match(/^ */)[0].length;
            const token = formula(src.slice(indent));
            if (!token) return;
            const end = indent + token.raw.length;
            const rest = /^[ \t]*(?:\n|$)/.exec(src.slice(end));
            if (rest) return { ...token, raw: src.slice(0, end + rest[0].length) };
        }],
        startInline: [src => src.search(opener)],
        inline: [function (src) {
            if (this.lexer.state.inRawBlock) return;
            const token = formula(src);
            if (token) return token;
            // 半截公式不能让 Markdown 吃掉反斜杠或把第二个 $ 当作行内起点。
            if (/^(?:\$\$|\\[()[\]])/.test(src)) return { type: 'text', raw: src.slice(0, 2), text: src.slice(0, 2) };
        }],
        renderers: { swFormula(token) {
            const text = token.raw.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            return '<span class="sw-tex">' + text + '</span>';
        } }
    };

    // 首条公式才下载，等样式和脚本都可用再替换本地排版，避免显示两份文字。
    const cdns = ['https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/', 'https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.22/'];
    let loading = false, ready = false;
    function asset(css, index = 0) {
        return new Promise((resolve, reject) => {
            const tag = document.createElement(css ? 'link' : 'script');
            const url = cdns[index] + (css ? 'katex.min.css' : 'katex.min.js');
            if (css) { tag.rel = 'stylesheet'; tag.href = url; } else { tag.src = url; }
            tag.onload = () => resolve();
            tag.onerror = () => {
                tag.remove();
                if (index + 1 < cdns.length) resolve(asset(css, index + 1));
                else reject(new Error('KaTeX unavailable'));
            };
            document.head.appendChild(tag);
        });
    }
    function loadKatex() {
        if (loading) return;
        loading = true;
        Promise.all([asset(true), window.katex?.render ? null : asset(false)]).then(() => {
            ready = typeof window.katex?.render === 'function';
            if (!ready) return;
            document.querySelectorAll('.sw-tex[data-sw-pending]').forEach(node => {
                const token = formula(node.dataset.swPending);
                if (token && !node.closest('code,pre')) draw(node, token);
            });
        }).catch(() => { /* 离线保留 MathML / 源文，不影响对话 */ });
    }

    // 无 CDN 时只转换能完整识别的 TeX 子集。仅创建固定 MathML 节点，绝不拼接用户 HTML。
    const symbols = {
        alpha:'α', beta:'β', gamma:'γ', delta:'δ', epsilon:'ϵ', varepsilon:'ε', zeta:'ζ', eta:'η', theta:'θ',
        iota:'ι', kappa:'κ', lambda:'λ', mu:'μ', nu:'ν', xi:'ξ', pi:'π', rho:'ρ', sigma:'σ', tau:'τ',
        upsilon:'υ', phi:'ϕ', varphi:'φ', chi:'χ', psi:'ψ', omega:'ω', Gamma:'Γ', Delta:'Δ', Theta:'Θ',
        Lambda:'Λ', Xi:'Ξ', Pi:'Π', Sigma:'Σ', Phi:'Φ', Psi:'Ψ', Omega:'Ω', partial:'∂', nabla:'∇', infty:'∞'
    };
    const operators = {
        sum:'∑', prod:'∏', int:'∫', iint:'∬', oint:'∮', pm:'±', mp:'∓', times:'×', cdot:'⋅', div:'÷',
        le:'≤', leq:'≤', ge:'≥', geq:'≥', ne:'≠', neq:'≠', approx:'≈', equiv:'≡', propto:'∝', lt:'<', gt:'>',
        to:'→', rightarrow:'→', leftarrow:'←', Rightarrow:'⇒', Leftrightarrow:'⇔', implies:'⇒', in:'∈', notin:'∉',
        cup:'∪', cap:'∩', subset:'⊂', subseteq:'⊆', forall:'∀', exists:'∃', emptyset:'∅', ldots:'…', cdots:'⋯',
        dots:'…', lvert:'|', rvert:'|', vert:'|', lbrace:'{', rbrace:'}', '%':'%', '$':'$', '{':'{', '}':'}'
    };
    function m(tag, ...children) {
        const el = document.createElementNS('http://www.w3.org/1998/Math/MathML', tag);
        el.append(...children);
        return el;
    }
    function nativeMath(tex, block) {
        if (!window.MathMLElement || tex.length > 4096) return null;
        const tokens = tex.match(/\\[a-zA-Z]+|\\.|[\s\S]/gu) || [];
        let i = 0, depth = 0;
        function fail() { throw new Error('Unsupported TeX'); }
        function spaces() { while (i < tokens.length && /\s/.test(tokens[i])) i++; }
        function atom() {
            if (++depth > 40) fail();
            spaces();
            const t = tokens[i++];
            const result = readAtom(t);
            depth--;
            return result;
        }
        function readAtom(t) {
            if (!t || /^[}\^_&%#$]$/.test(t)) fail();
            if (t === '{') return row('}');
            if (t[0] !== '\\') {
                if (/^\d$/.test(t)) return m('mn', t);
                if (/^\p{L}$/u.test(t)) return m('mi', t);
                return m('mo', t === '-' ? '−' : t);
            }
            const cmd = t.slice(1);
            if (Object.hasOwn(symbols, cmd)) return m('mi', symbols[cmd]);
            if (Object.hasOwn(operators, cmd)) return m('mo', operators[cmd]);
            if (/^(sin|cos|tan|arctan|log|ln|exp|lim|min|max|det|cot|sec|csc)$/.test(cmd)) return m('mi', cmd);
            if (/^[dt]?frac$/.test(cmd)) return m('mfrac', atom(), atom());
            if (cmd === 'sqrt') {
                const order = tokens[i] === '[' ? (i++, row(']')) : null;
                return order ? m('mroot', atom(), order) : m('msqrt', atom());
            }
            if (/^(text|mathrm|operatorname)$/.test(cmd) && tokens[i++] === '{') {
                const end = tokens.indexOf('}', i);
                if (end < 0) fail();
                const str = tokens.slice(i, end).join('');
                if (/[{\\]/.test(str)) fail();
                i = end + 1;
                return m('mtext', str);
            }
            if (/^(vec|hat|bar|overline|dot)$/.test(cmd)) return m('mover', atom(), m('mo', ({vec:'→',hat:'^',dot:'˙'})[cmd] || '¯'));
            if (/^(left|right|displaystyle)$/.test(cmd)) return atom();
            if (/^(quad|qquad|[,;:! ])$/.test(cmd)) return m('mtext', cmd === '!' ? '' : cmd === 'quad' ? ' ' : cmd === 'qquad' ? '  ' : ' ');
            fail();
        }
        function row(close) {
            const out = m('mrow');
            while (i < tokens.length) {
                spaces();
                if (i === tokens.length) break;
                if (tokens[i] === close) { i++; return out; }
                const base = atom();
                spaces();
                if (tokens[i] === '\\limits') { i++; spaces(); }
                let sub, sup;
                while (tokens[i] === '_' || tokens[i] === '^') {
                    if (tokens[i++] === '_') { if (sub) fail(); sub = atom(); }
                    else { if (sup) fail(); sup = atom(); }
                    spaces();
                }
                const under = block && /^(∑|∏|lim|max|min)$/.test(base.textContent);
                if (sub && sup) out.append(m(under ? 'munderover' : 'msubsup', base, sub, sup));
                else if (sub) out.append(m(under ? 'munder' : 'msub', base, sub));
                else if (sup) out.append(m(under ? 'mover' : 'msup', base, sup));
                else out.append(base);
            }
            if (close) fail();
            return out;
        }
        const math = m('math', row());
        math.setAttribute('display', block ? 'block' : 'inline');
        return math;
    }

    function draw(el, token) {
        const { tex, block, raw } = token;
        el.className = block ? 'sw-tex sw-tex-block' : 'sw-tex';
        el.setAttribute('data-no-i18n', '');
        if (ready) {
            delete el.dataset.swPending;
            try {
                window.katex.render(tex, el, { displayMode: block, throwOnError: true, trust: false, maxSize: 12, maxExpand: 500, strict: 'ignore' });
                return;
            } catch (_) { el.textContent = raw; return; }
        }
        el.dataset.swPending = raw;
        el.textContent = raw;
        try {
            const math = nativeMath(tex, block);
            if (math) el.replaceChildren(math);
        } catch (_) { /* 不支持或未写完的公式保留原文 */ }
        loadKatex();
    }

    function markdown(text, sanitize, options) {
        const source = String(text == null ? '' : text);
        if (!opener.test(source)) return sanitize(marked.parse(source, options));
        let parsed;
        try { parsed = marked.parse(source, { ...options, extensions }); }
        catch (_) { parsed = marked.parse(source, options); }
        const html = sanitize(parsed);
        if (!html.includes('class="sw-tex"')) return html;
        const template = document.createElement('template');
        template.innerHTML = html;
        for (const el of template.content.querySelectorAll('span.sw-tex')) {
            if (el.closest('code,pre') || el.childElementCount) continue;
            const token = formula(el.textContent);
            if (token && token.raw === el.textContent) draw(el, token);
        }
        return template.innerHTML;
    }

    // 自由对话和正在生成的消息仍是纯文本，跳过反引号和围栏，不把 HTML 当成标签。
    function setText(target, text) {
        if (!opener.test(text)) { target.textContent = text; return; }
        const fragment = document.createDocumentFragment();
        const markers = /^ {0,3}(`{3,}|~{3,})[^\n]*|`+|\\[\s\S]|\$\$?/gm;
        let last = 0, match;
        while ((match = markers.exec(text))) {
            if (match[1]) {
                const end = new RegExp('^ {0,3}' + match[1][0] + '{' + match[1].length + ',}[ \\t]*$', 'gm');
                end.lastIndex = markers.lastIndex;
                if (!end.exec(text)) break;
                markers.lastIndex = end.lastIndex;
                continue;
            }
            if (match[0][0] === '`') {
                const close = text.indexOf(match[0], markers.lastIndex);
                if (close === -1) break;
                markers.lastIndex = close + match[0].length;
                continue;
            }
            const token = formula(text.slice(match.index));
            if (!token) continue;
            const el = document.createElement('span');
            draw(el, token);
            fragment.append(text.slice(last, match.index), el);
            last = markers.lastIndex = match.index + token.raw.length;
        }
        fragment.append(text.slice(last));
        target.replaceChildren(fragment);
    }
    window.ChatMath = { markdown, setText, hasMath: text => /\$\$|\$[^$\n]+\$|\\[([]/.test(text) };
})();
