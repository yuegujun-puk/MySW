/**
 * production/app.js —— 角色卡工坊前端
 * 依赖：../api-protocol.js、./skill-web.js
 */
(function () {
    'use strict';

    var SK = window.RoleplayCardSkill;
    if (!SK) {
        console.error('skill-web.js 未加载');
        return;
    }

    var DRAFT_KEY = 'production:draft:v1';
    var THEME_KEY = 'production:theme';

    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function el(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    }
    function uid(p) { return (p || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
    function clamp(n, a, b, d) {
        n = Number(n);
        if (!isFinite(n)) n = d;
        return Math.min(b, Math.max(a, n));
    }
    function readJSON(key, fallback) {
        try {
            var raw = localStorage.getItem(key);
            if (!raw) return fallback;
            var v = JSON.parse(raw);
            return v == null ? fallback : v;
        } catch (e) { return fallback; }
    }
    function writeJSON(key, val) {
        try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
    }
    function debounce(fn, ms) {
        var t = null;
        return function () {
            var self = this, args = arguments;
            clearTimeout(t);
            t = setTimeout(function () { fn.apply(self, args); }, ms);
        };
    }
    function toast(msg, type) {
        var box = $('p-toast');
        if (!box) return;
        var t = el('div', 't' + (type ? ' ' + type : ''), msg);
        box.appendChild(t);
        box.classList.add('on');
        setTimeout(function () {
            t.style.opacity = '0';
            t.style.transform = 'translateY(6px)';
            setTimeout(function () {
                t.remove();
                if (!box.children.length) box.classList.remove('on');
            }, 220);
        }, type === 'err' ? 4200 : 2400);
    }
    function copyText(text, okMsg) {
        try {
            navigator.clipboard.writeText(text).then(function () {
                toast(okMsg || '已复制', 'ok');
            }, function () { fallbackCopy(text, okMsg); });
        } catch (e) { fallbackCopy(text, okMsg); }
    }
    function fallbackCopy(text, okMsg) {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); toast(okMsg || '已复制', 'ok'); }
        catch (e) { toast('复制失败，请手动选择', 'err'); }
        ta.remove();
    }
    function download(name, content, mime) {
        var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    }
    function safeFileName(s) {
        return String(s || 'card').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60) || 'card';
    }

    /* ============================================================
       状态与草稿
    ============================================================ */
    var S = {
        mode: 'ip',
        card: null,
        messages: [],
        research: [],
        form: {},
        settings: {
            search: 'auto',
            searchEndpoint: '',
            style: 'auto',
            length: 4500,
            stream: true,
            autosave: true
        },
        busy: false,
        abort: null,
        liveRaw: '',
        view: 'card',
        savedId: '',
        lastAt: 0
    };
    var scrollEl = $('p-scroll');
    var msgsEl = $('p-msgs');
    var inputEl = $('p-input');

    function saveDraftNow() {
        if (!S.settings.autosave) return;
        var slim = {
            mode: S.mode,
            card: S.card,
            research: S.research,
            form: S.form,
            settings: S.settings,
            savedId: S.savedId,
            at: Date.now(),
            messages: S.messages.filter(function (m) { return m.kind !== 'status'; }).slice(-24).map(function (m) {
                return { role: m.role, text: String(m.text || '').slice(0, 6000), at: m.at };
            })
        };
        writeJSON(DRAFT_KEY, slim);
    }
    var saveDraft = debounce(saveDraftNow, 500);

    function loadDraft() {
        var d = readJSON(DRAFT_KEY, null);
        if (!d || typeof d !== 'object') return false;
        if (d.mode === 'oc' || d.mode === 'ip') S.mode = d.mode;
        if (d.card && typeof d.card === 'object') S.card = d.card;
        if (Array.isArray(d.research)) S.research = d.research;
        if (d.form && typeof d.form === 'object') S.form = d.form;
        if (d.settings && typeof d.settings === 'object') {
            Object.keys(S.settings).forEach(function (k) {
                if (d.settings[k] !== undefined) S.settings[k] = d.settings[k];
            });
        }
        S.savedId = d.savedId || '';
        S.messages = Array.isArray(d.messages) ? d.messages.map(function (m) {
            return { role: m.role === 'assistant' ? 'assistant' : 'user', text: String(m.text || ''), at: m.at || Date.now() };
        }) : [];
        return !!S.card || S.messages.length > 0;
    }

    /* ============================================================
       API 配置
    ============================================================ */
    function readApi() {
        var main = readJSON('aiChatSettings', {}) || {};
        var ep = readJSON('apiEndpoints', null);
        var site = null;
        if (ep && Array.isArray(ep.sites) && ep.sites.length) {
            site = ep.sites.filter(function (s) { return s && s.enabled !== false && s.url && s.id === ep.activeSiteId; })[0]
                || ep.sites.filter(function (s) { return s && s.enabled !== false && s.url; })[0];
        }
        var url = String((site && site.url) || main.apiUrl || '').trim();
        var key = String((site && site.key) || main.apiKey || '').trim();
        var model = String((site && site.model) || main.modelName || '').trim();
        return {
            url: url,
            key: key,
            model: model,
            protocol: String(main.apiProtocol || '').trim(),
            customHeaders: String(main.customHeaders || ''),
            siteName: String((site && site.name) || '当前配置')
        };
    }
    function isLocalUrl(u) { return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(String(u || '')); }
    function apiReady(api) { return !!(api && api.url && (api.key || isLocalUrl(api.url)) && api.model); }
    function maskKey(k) {
        k = String(k || '');
        if (!k) return '（未填）';
        if (k.length <= 8) return '••••';
        return k.slice(0, 4) + '••••' + k.slice(-4);
    }

    var HEADER_BLOCKLIST = ['host', 'content-length', 'connection', 'origin', 'referer', 'cookie', 'user-agent', 'accept-encoding', 'transfer-encoding', 'upgrade', 'expect', 'te', 'trailer', 'keep-alive'];
    function parseCustomHeaders(raw) {
        var out = {};
        if (!raw) return out;
        String(raw).split(/\r?\n/).slice(0, 40).forEach(function (line) {
            var text = String(line).trim();
            if (!text || text.charAt(0) === '#' || text.indexOf('//') === 0) return;
            var idx = text.indexOf(':');
            if (idx <= 0) return;
            var k = text.slice(0, idx).trim();
            var v = text.slice(idx + 1).trim();
            if (!k || !v) return;
            if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(k)) return;
            var lower = k.toLowerCase();
            if (HEADER_BLOCKLIST.indexOf(lower) >= 0 || lower.indexOf('sec-') === 0 || lower.indexOf('proxy-') === 0) return;
            out[k] = v.slice(0, 2048);
        });
        return out;
    }
    function mergeHeaders(base, custom) {
        var out = {};
        Object.keys(base || {}).forEach(function (k) { out[k] = base[k]; });
        Object.keys(custom || {}).forEach(function (k) {
            Object.keys(out).forEach(function (e) { if (e.toLowerCase() === k.toLowerCase()) delete out[e]; });
            out[k] = custom[k];
        });
        return out;
    }
    function detectProtocol(api) {
        try {
            if (window.ApiProtocol && ApiProtocol.detect) return ApiProtocol.detect(api.url, api.protocol);
        } catch (e) { }
        return 'openai';
    }
    function buildChatRequest(api, messages, opts) {
        opts = opts || {};
        var proto = detectProtocol(api);
        var stream = opts.stream === true && proto === 'openai';
        var url = (window.ApiProtocol && ApiProtocol.buildUrl)
            ? ApiProtocol.buildUrl(api.url, { protocol: proto, model: api.model, stream: stream })
            : String(api.url).replace(/\/+$/, '') + '/v1/chat/completions';
        var headers = (window.ApiProtocol && ApiProtocol.buildHeaders)
            ? ApiProtocol.buildHeaders(proto, api.key)
            : (function () {
                var h = { 'Content-Type': 'application/json' };
                if (api.key) h.Authorization = 'Bearer ' + api.key;
                return h;
            })();
        headers = mergeHeaders(headers, parseCustomHeaders(api.customHeaders));
        var overrides = {
            max_tokens: opts.maxTokens || 12000,
            temperature: opts.temperature == null ? 0.8 : opts.temperature,
            stream: stream
        };
        var body;
        if (proto !== 'openai' && window.ApiProtocol && ApiProtocol.buildBody) {
            body = ApiProtocol.buildBody({
                apiUrl: api.url, apiKey: api.key, modelName: api.model,
                apiProtocol: proto, maxTokens: overrides.max_tokens
            }, messages, overrides, proto);
        } else {
            body = {
                model: api.model,
                messages: messages,
                temperature: overrides.temperature,
                max_tokens: overrides.max_tokens
            };
            if (stream) body.stream = true;
        }
        /* DeepSeek 的服务端搜索工具：只有 OpenAI 兼容协议直接声明；Claude/Gemini 走各自协议时
           由工坊的独立 Search API 兜底，不在这里硬塞。 */
        if (opts.dsSearch && proto === 'openai' && body && !body.tools) {
            body.tools = [{ type: 'deepseek_web_search' }];
        }
        return { url: url, headers: headers, body: body, protocol: proto, stream: stream };
    }

    async function readError(res) {
        var text = '';
        try { text = await res.text(); } catch (e) { }
        var msg = text.slice(0, 500);
        try {
            var j = JSON.parse(text);
            msg = (j.error && (j.error.message || j.error)) || msg;
        } catch (e) { }
        var err = new Error('HTTP ' + res.status + (msg ? '：' + msg : ''));
        err.status = res.status;
        return err;
    }
    async function readSSE(res, onDelta, signal) {
        var reader = res.body.getReader();
        var decoder = new TextDecoder('utf-8');
        var buf = '', text = '';
        while (true) {
            if (signal && signal.aborted) { try { reader.cancel(); } catch (e) { } break; }
            var chunk;
            try { chunk = await reader.read(); } catch (e) { break; }
            if (chunk.done) break;
            buf += decoder.decode(chunk.value, { stream: true });
            var lines = buf.split('\n');
            buf = lines.pop();
            for (var i = 0; i < lines.length; i++) {
                var line = lines[i].trim();
                if (!line || line.indexOf('data:') !== 0) continue;
                var payload = line.slice(5).trim();
                if (!payload || payload === '[DONE]') continue;
                var data;
                try { data = JSON.parse(payload); } catch (e) { continue; }
                if (data.error) throw new Error(data.error.message || '接口返回错误');
                var choice = data.choices && data.choices[0];
                var d = choice && (choice.delta || choice.message);
                if (!d) continue;
                var piece = '';
                if (typeof d.content === 'string') piece = d.content;
                else if (Array.isArray(d.content)) {
                    piece = d.content.map(function (p) { return p && typeof p.text === 'string' ? p.text : ''; }).join('');
                }
                if (piece) {
                    text += piece;
                    onDelta && onDelta(piece, text);
                }
            }
        }
        return text;
    }
    async function callChat(messages, opts) {
        opts = opts || {};
        var api = readApi();
        if (!apiReady(api)) throw new Error('还没有可用的 API。请到主站「设置 → AI 配置」填地址、Key 和模型名。');
        var variants = [
            { maxTokens: opts.maxTokens || 12000, temperature: opts.temperature == null ? 0.8 : opts.temperature },
            { maxTokens: 8192, temperature: opts.temperature == null ? 0.8 : opts.temperature },
            { maxTokens: 4096, temperature: opts.temperature == null ? 0.8 : opts.temperature }
        ];
        var lastErr = null;
        for (var i = 0; i < variants.length; i++) {
            var req = buildChatRequest(api, messages, {
                stream: S.settings.stream && i === 0,
                maxTokens: variants[i].maxTokens,
                temperature: variants[i].temperature,
                dsSearch: opts.dsSearch === true && i === 0
            });
            try {
                var res = await fetch(req.url, {
                    method: 'POST',
                    headers: req.headers,
                    body: JSON.stringify(req.body),
                    signal: S.abort ? S.abort.signal : undefined
                });
                if (!res.ok) throw await readError(res);
                var ct = String(res.headers.get('content-type') || '');
                if (req.stream && ct.indexOf('text/event-stream') >= 0) {
                    return await readSSE(res, opts.onDelta, S.abort && S.abort.signal);
                }
                var data = await res.json();
                if (req.protocol !== 'openai' && window.ApiProtocol && ApiProtocol.normalizeResponse) {
                    try { data = ApiProtocol.normalizeResponse(req.protocol, data); } catch (e) { }
                }
                if (data && data.error) throw new Error(data.error.message || '接口返回错误');
                var msg = data && data.choices && data.choices[0] && (data.choices[0].message || data.choices[0].delta);
                var text = '';
                if (msg) {
                    if (typeof msg.content === 'string') text = msg.content;
                    else if (Array.isArray(msg.content)) text = msg.content.map(function (p) { return p && p.text ? p.text : ''; }).join('');
                }
                if (text && opts.onDelta) opts.onDelta(text, text);
                return text;
            } catch (e) {
                lastErr = e;
                if (e && e.name === 'AbortError') throw e;
                if (e && e.status === 400 && opts.dsSearch && i === 0) {
                    toast('这个模型不支持 deepseek_web_search，已自动关闭本轮对话内搜索', 'err');
                }
                if (e && e.status === 400 && i < variants.length - 1) continue;
                throw e;
            }
        }
        throw lastErr || new Error('请求失败');
    }

    /* ============================================================
       联网查证（DeepSeek Search API / 模型自带）
    ============================================================ */
    function deriveSearchEndpoint(api) {
        if (S.settings.searchEndpoint && S.settings.searchEndpoint.trim()) {
            return normalizeSearchEndpoint(S.settings.searchEndpoint.trim());
        }
        if (/api\.deepseek\.com/i.test(api.url)) return 'https://api.deepseek.com/v1/tools/search';
        if (S.settings.search === 'deepseek') {
            try {
                var u = new URL(api.url);
                return u.origin + '/v1/tools/search';
            } catch (e) { }
        }
        return '';
    }
    function normalizeSearchEndpoint(url) {
        var u = String(url || '').trim().replace(/\/+$/, '');
        if (!u) return '';
        if (/\/tools\/search$/i.test(u)) return u;
        if (/\/v1$/i.test(u)) return u + '/tools/search';
        return u + '/v1/tools/search';
    }
    function currentSearchMode(api) {
        api = api || readApi();
        var mode = S.settings.search || 'auto';
        if (mode === 'off') return 'off';
        if (mode === 'model') return 'model';
        if (mode === 'deepseek') return 'deepseek';
        if (mode === 'ds-chat') return 'ds-chat';
        /* auto：DeepSeek 或有自定义搜索地址时走官方搜索，其余靠模型 */
        if (deriveSearchEndpoint(api)) return 'deepseek';
        return 'model';
    }
    function updateSearchChip() {
        var api = readApi();
        var mode = currentSearchMode(api);
        var chip = $('p-search-chip');
        var state = $('p-search-state');
        if (!chip || !state) return;
        chip.classList.remove('warn', 'bad');
        if (mode === 'off') { state.textContent = '查证：关闭'; chip.classList.add('warn'); }
        else if (mode === 'model') { state.textContent = '查证：靠模型'; }
        else if (mode === 'ds-chat') { state.textContent = '查证：DS 对话内搜索'; }
        else { state.textContent = '查证：DeepSeek 搜索'; }
        var rmode = $('p-research-mode');
        if (rmode) {
            rmode.classList.remove('warn', 'bad');
            rmode.querySelector('b').textContent = ({ off: '关闭', model: '靠模型自身联网', deepseek: 'DeepSeek Search API', 'ds-chat': 'DeepSeek 对话内搜索' })[mode] || '自动';
            if (mode === 'off') rmode.classList.add('warn');
        }
    }
    async function runSearch(query, silent) {
        var api = readApi();
        var mode = currentSearchMode(api);
        if (mode === 'off') return [];
        if (mode === 'model') return [];
        var endpoint = deriveSearchEndpoint(api);
        if (!endpoint) { if (!silent) toast('没有可用的搜索接口，已跳过查证', 'err'); return []; }
        if (!api.key && !isLocalUrl(endpoint)) { if (!silent) toast('搜索接口需要 API Key', 'err'); return []; }
        var q = String(query || '').trim().slice(0, 128);
        if (!q) return [];
        var status = pushStatus('正在联网查证：' + q);
        try {
            var baseHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + api.key };
            var custom = parseCustomHeaders(api.customHeaders);
            var headers = mergeHeaders(baseHeaders, custom);
            var payload = JSON.stringify({ query: q, count: 8, need_content: false });
            var res;
            try {
                res = await fetch(endpoint, {
                    method: 'POST', headers: headers, body: payload,
                    signal: S.abort ? S.abort.signal : undefined
                });
            } catch (e) {
                if (!Object.keys(custom).length || (e && e.name === 'AbortError')) throw e;
                if (!/Failed to fetch|NetworkError|Load failed/i.test(String(e && e.message || e))) throw e;
                /* 官方搜索接口的 CORS 只放行 authorization/content-type：
                   自定义头会触发预检失败。去掉自定义头重试一次，并告诉用户。 */
                res = await fetch(endpoint, {
                    method: 'POST', headers: baseHeaders, body: payload,
                    signal: S.abort ? S.abort.signal : undefined
                });
                toast('搜索接口不接受自定义请求头，本次已临时去掉后重试', 'err');
            }
            if (!res.ok && (res.status === 400 || res.status === 403) && Object.keys(custom).length) {
                res = await fetch(endpoint, {
                    method: 'POST', headers: baseHeaders, body: payload,
                    signal: S.abort ? S.abort.signal : undefined
                });
            }
            if (!res.ok) throw await readError(res);
            var data = await res.json();
            var results = (data.results || []).map(function (r) {
                return {
                    title: String(r.title || ''),
                    url: String(r.url || ''),
                    site: String(r.site_name || ''),
                    date: String(r.date || '').slice(0, 10),
                    authority: r.authority,
                    score: r.rerank_score,
                    snippet: String(r.snippet || ''),
                    summary: String(r.summary || r.content || '')
                };
            }).filter(function (r) { return r.title || r.summary; });
            S.research = results;
            status.done('查证完成：' + results.length + ' 条资料');
            renderResearch();
            updateResearchBadge();
            saveDraft();
            return results;
        } catch (e) {
            if (e && e.name === 'AbortError') { status.remove(); return []; }
            status.fail('查证失败：' + (e.message || e));
            if (!silent) toast('查证失败：' + (e.message || e) + '。可以继续用模型自身知识，或检查自定义请求头。', 'err');
            return [];
        }
    }
    function updateResearchBadge() {
        var n = $('p-research-n');
        if (n) n.textContent = S.research.length || '0';
        var m = $('p-tip-stat');
        if (m && S.card) {
            var c = SK.check(S.card);
            m.textContent = '提示词 ' + c.stats.promptChars + ' 字 · 开场白 ' + c.stats.welcomeChars + ' 字 · 自检 ' + (c.stats.fail + c.stats.warn) + ' 项待改';
        }
    }

    /* ============================================================
       渲染：消息 / 引导
    ============================================================ */
    function scrollBottom() {
        if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
    }
    function mdLite(text) {
        var src = String(text || '');
        var blocks = src.split(/\n{2,}/);
        return blocks.map(function (b) {
            var s = esc(b).replace(/\n/g, '<br>');
            s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
            s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
            return '<p>' + s + '</p>';
        }).join('');
    }
    function renderMessages() {
        if (!msgsEl) return;
        msgsEl.innerHTML = '';
        if (!S.messages.length && !S.card) {
            renderIntro();
            return;
        }
        if (!S.messages.length && S.card) {
            var tip = el('div', 'prod-intro');
            tip.innerHTML = '<p class="lead">这张卡已经在右边了。想改哪里直接说：<b>「她说话太短」「开场白再短一点」「某个设定写错了」</b>。AI 只会动你指出的地方。</p>';
            var chips = el('div', 'prod-examples');
            ['她说话太短了，但别改性格', '开场白砍到 400 字以内', '把官方设定再核对一遍', '加两条备用开场白', '台词再像人一点，别那么客气'].forEach(function (t) {
                var b = el('button', '', t);
                b.type = 'button';
                b.addEventListener('click', function () { sendText(t); });
                chips.appendChild(b);
            });
            tip.appendChild(chips);
            msgsEl.appendChild(tip);
        }
        S.messages.forEach(function (m) {
            if (m.kind === 'status') return;
            msgsEl.appendChild(buildMsgNode(m));
        });
        scrollBottom();
    }
    function buildMsgNode(m) {
        var wrap = el('div', 'pmsg ' + (m.role === 'user' ? 'user' : 'ai'));
        var who = el('div', 'who');
        who.innerHTML = m.role === 'user'
            ? '<b>你</b><span>' + timeStr(m.at) + '</span>'
            : '<i class="ri-sparkling-2-line" style="color:var(--prod-gold)"></i><b>工坊</b><span>' + timeStr(m.at) + '</span>';
        wrap.appendChild(who);
        var bubble = el('div', 'bubble');
        if (m.role === 'user') {
            bubble.textContent = m.text || '';
        } else if (m.kind === 'error') {
            bubble.style.whiteSpace = 'pre-wrap';
            bubble.innerHTML = '<span style="color:var(--prod-err)">' + esc(m.text || '出错了') + '</span>';
        } else {
            bubble.innerHTML = mdLite(m.text || '');
        }
        wrap.appendChild(bubble);
        if (m.meta && m.meta.length) {
            var meta = el('div', 'meta');
            m.meta.forEach(function (x) {
                var s = el('span', x.level || '', x.text);
                meta.appendChild(s);
            });
            wrap.appendChild(meta);
        }
        if (m.details) {
            var d = document.createElement('details');
            d.className = 'pmsg-detail';
            d.style.cssText = 'margin-top:6px;font-size:10.5px;color:var(--prod-tx3)';
            d.innerHTML = '<summary style="cursor:pointer">查看原始输出</summary>';
            var pre = document.createElement('pre');
            pre.style.cssText = 'white-space:pre-wrap;max-height:260px;overflow:auto;margin:6px 0 0;padding:8px;border-radius:8px;background:rgba(0,0,0,.18);font-size:10px;line-height:1.6';
            pre.textContent = m.details;
            d.appendChild(pre);
            wrap.appendChild(d);
        }
        return wrap;
    }
    function timeStr(t) {
        var d = new Date(t || Date.now());
        var p = function (n) { return n < 10 ? '0' + n : '' + n; };
        return p(d.getHours()) + ':' + p(d.getMinutes());
    }

    function pushStatus(text) {
        var node = el('div', 'ptool');
        node.innerHTML = '<span class="spin"></span><span class="txt">' + esc(text) + '</span>';
        msgsEl.appendChild(node);
        scrollBottom();
        var state = { node: node };
        state.done = function (t) {
            node.classList.add('done');
            node.innerHTML = '<i class="ri-check-line" style="color:var(--prod-ok)"></i><span class="txt">' + esc(t || text) + '</span>';
        };
        state.fail = function (t) {
            node.classList.add('done');
            node.innerHTML = '<i class="ri-error-warning-line" style="color:var(--prod-err)"></i><span class="txt">' + esc(t || text) + '</span>';
        };
        state.remove = function () { node.remove(); };
        return state;
    }

    /* ---------------- 引导表单 ---------------- */
    function renderIntro() {
        var wrap = el('div', 'prod-intro');
        wrap.innerHTML = [
            '<p class="lead">不用懂提示词。告诉 AI <b>这是哪部作品的谁</b>，它会把卡写出来；不满意就继续说哪里不对。<br>原创角色（OC）切到右边，把设定填一下就行。</p>',
            '<div class="prod-modes"><button type="button" class="prod-mode' + (S.mode === 'ip' ? ' on' : '') + '" data-mode="ip">IP 角色</button><button type="button" class="prod-mode' + (S.mode === 'oc' ? ' on' : '') + '" data-mode="oc">原创角色 OC</button></div>',
            '<div class="prod-form" id="p-intro-form"></div>'
        ].join('');
        msgsEl.appendChild(wrap);
        wrap.querySelectorAll('[data-mode]').forEach(function (b) {
            b.addEventListener('click', function () {
                S.mode = b.getAttribute('data-mode');
                renderIntro();
                saveDraft();
            });
        });
        var form = $('p-intro-form');
        if (!form) return;
        if (S.mode === 'oc') form.innerHTML = OC_FORM_HTML;
        else form.innerHTML = IP_FORM_HTML;
        bindIntroForm(form);
    }

    var IP_FORM_HTML = [
        '<div class="row">',
        '  <div class="prod-field"><label for="pf-work">作品 / IP</label><input id="pf-work" maxlength="60" placeholder="例如：崩坏：星穹铁道"></div>',
        '  <div class="prod-field"><label for="pf-character">角色名</label><input id="pf-character" maxlength="40" placeholder="例如：花火"></div>',
        '</div>',
        '<div class="prod-field"><label for="pf-brief">想强调什么（可选）</label><textarea id="pf-brief" rows="2" maxlength="500" placeholder="例如：要还原，别写成热情女友；最近剧情到匹诺康尼；保留她的笑面感"></textarea></div>',
        '<p class="hint">建议用会联网搜索的模型：官方发色、制服、武器、剧情细节靠记忆容易编。工坊会尽量先查一次。</p>',
        '<div class="prod-startrow"><button type="button" class="pbtn primary" id="pf-start"><i class="ri-sparkling-2-line"></i> 开始写</button><span class="hint" style="margin:0">先把卡的骨架写出来，再慢慢改。</span></div>',
        '<div class="prod-examples">',
        '  <button type="button" data-fill=\'{"work":"崩坏：星穹铁道","character":"花火"}\'>《崩坏：星穹铁道》花火</button>',
        '  <button type="button" data-fill=\'{"work":"原神","character":"芙宁娜"}\'>《原神》芙宁娜</button>',
        '  <button type="button" data-fill=\'{"work":"明日方舟","character":"阿米娅"}\'>《明日方舟》阿米娅</button>',
        '</div>'
    ].join('');

    var OC_FORM_HTML = [
        '<div class="row">',
        '  <div class="prod-field"><label for="pf-name">名字</label><input id="pf-name" maxlength="40" placeholder="她叫什么"></div>',
        '  <div class="prod-field"><label for="pf-age">年龄 / 外观年龄</label><input id="pf-age" maxlength="30" placeholder="例如：19 / 看起来 17"></div>',
        '</div>',
        '<div class="prod-field"><label for="pf-identity">身份 / 职业</label><input id="pf-identity" maxlength="80" placeholder="例如：旧城区的修表匠，晚上替人改记忆"></div>',
        '<div class="prod-field"><label for="pf-personality">性格</label><textarea id="pf-personality" rows="2" maxlength="800" placeholder="别只写形容词：她遇到什么会做什么？嘴硬吗？会为什么事较真？"></textarea></div>',
        '<div class="prod-field"><label for="pf-appearance">外貌与标志物</label><textarea id="pf-appearance" rows="2" maxlength="600" placeholder="发色瞳色、常穿什么、随身带什么、小动作"></textarea></div>',
        '<div class="prod-field"><label for="pf-story">故事 / 经历</label><textarea id="pf-story" rows="3" maxlength="1200" placeholder="她经历过什么？现在在做什么？和谁有旧账？"></textarea></div>',
        '<div class="prod-field"><label for="pf-speech">说话方式</label><textarea id="pf-speech" rows="2" maxlength="600" placeholder="语速、句长、称呼、口癖、绝不会说的话"></textarea></div>',
        '<div class="prod-field"><label for="pf-relation">和用户的关系</label><textarea id="pf-relation" rows="2" maxlength="600" placeholder="你们怎么认识的？现在是什么关系？今天为什么会说话？"></textarea></div>',
        '<div class="prod-field"><label for="pf-extra">其他要求（可选）</label><input id="pf-extra" maxlength="300" placeholder="例如：不要写血腥；她是搞笑角色但别写成段子手"></div>',
        '<p class="hint">名字 + 性格是必填，其他能填就填。你填的每个字都会当成正典，AI 只补细节、不改设定。</p>',
        '<div class="prod-startrow"><button type="button" class="pbtn primary" id="pf-start"><i class="ri-sparkling-2-line"></i> 开始写</button><span class="hint" style="margin:0">AI 会先补全成一张卡，再和你一起改。</span></div>'
    ].join('');

    function bindIntroForm(form) {
        var fields = ['work', 'character', 'brief', 'name', 'age', 'identity', 'personality', 'appearance', 'story', 'speech', 'relation', 'extra'];
        fields.forEach(function (k) {
            var input = $('pf-' + k);
            if (!input) return;
            if (S.form[k]) input.value = S.form[k];
            input.addEventListener('input', function () {
                S.form[k] = input.value;
                saveDraft();
            });
        });
        form.querySelectorAll('[data-fill]').forEach(function (b) {
            b.addEventListener('click', function () {
                try {
                    var obj = JSON.parse(b.getAttribute('data-fill'));
                    Object.keys(obj).forEach(function (k) {
                        var input = $('pf-' + k);
                        if (input) { input.value = obj[k]; S.form[k] = obj[k]; }
                    });
                    saveDraft();
                } catch (e) { }
            });
        });
        var start = $('pf-start');
        if (start) start.addEventListener('click', startFromForm);
    }

    function startFromForm() {
        if (S.busy) { toast('等这一轮写完，或点停止', 'err'); return; }
        if (S.mode === 'oc') {
            var name = String(S.form.name || '').trim();
            var per = String(S.form.personality || '').trim();
            if (!name) { toast('先填名字', 'err'); $('pf-name') && $('pf-name').focus(); return; }
            if (!per) { toast('至少写两句性格，别只写「温柔」', 'err'); $('pf-personality') && $('pf-personality').focus(); return; }
            var lines = [
                '帮我写一张原创角色卡（OC）。以下设定都是正典，不许改，只能补细节：',
                '名字：' + name,
                S.form.age ? '年龄/外观年龄：' + S.form.age : '',
                S.form.identity ? '身份/职业：' + S.form.identity : '',
                '性格：' + per,
                S.form.appearance ? '外貌与标志物：' + S.form.appearance : '',
                S.form.story ? '故事/经历：' + S.form.story : '',
                S.form.speech ? '说话方式：' + S.form.speech : '',
                S.form.relation ? '和用户的关系：' + S.form.relation : '',
                S.form.extra ? '其他要求：' + S.form.extra : ''
            ].filter(Boolean).join('\n');
            sendText(lines, { skipSearch: true });
            return;
        }
        var work = String(S.form.work || '').trim();
        var character = String(S.form.character || '').trim();
        if (!work) { toast('先填作品名', 'err'); $('pf-work') && $('pf-work').focus(); return; }
        if (!character) { toast('先填角色名', 'err'); $('pf-character') && $('pf-character').focus(); return; }
        var text = '帮我写《' + work + '》的「' + character + '」的角色卡。' + (S.form.brief ? '\n' + S.form.brief : '');
        sendText(text, { searchQuery: work + ' ' + character + ' 官方设定 性格 台词 语音 剧情' });
    }

    /* ============================================================
       发送 / 生成
    ============================================================ */
    function setBusy(on) {
        S.busy = on;
        var send = $('p-send');
        var stop = $('p-stop');
        if (send) send.style.display = on ? 'none' : '';
        if (stop) stop.style.display = on ? '' : 'none';
        if (on) {
            var st = $('p-tip-stat');
            if (st) st.textContent = 'AI 正在写…';
        } else {
            updateResearchBadge();
        }
    }

    function apiErrorMessage(e) {
        var m = String(e && e.message ? e.message : e);
        if (/Failed to fetch|NetworkError|Load failed/i.test(m)) {
            return '请求没有发出去：地址不可达，或浏览器 CORS/请求头被拦。检查 API 地址，必要时在主站「AI 配置 → 自定义请求头」补服务商要求的字段。';
        }
        if (/HTTP 401|invalid.*key|unauthor/i.test(m)) return 'API Key 被拒绝（401）。去主站「设置 → AI 配置」检查 Key 与站点。\n' + m;
        if (/HTTP 402|balance|余额/i.test(m)) return '账户余额不足（402）。\n' + m;
        if (/HTTP 404/.test(m)) return '接口地址不对（404）。确认地址是根域名或完整的 /v1/chat/completions。\n' + m;
        return m;
    }

    function sendText(text, opts) {
        if (S.busy) { toast('还在写上一张，点停止可以中断', 'err'); return; }
        text = String(text || '').trim();
        if (!text) return;
        var api = readApi();
        if (!apiReady(api)) {
            toast('还没有配置 API：先到主站「设置 → AI 配置」填地址、Key、模型', 'err');
            return;
        }
        S.messages.push({ role: 'user', text: text, at: Date.now() });
        renderMessages();
        if (inputEl) { inputEl.value = ''; autoGrow(); }
        saveDraft();
        generate(opts || {});
    }

    function autoGrow() {
        if (!inputEl) return;
        inputEl.style.height = 'auto';
        inputEl.style.height = Math.min(window.innerWidth <= 600 ? 150 : 190, Math.max(46, inputEl.scrollHeight)) + 'px';
    }

    function liveCount(raw) {
        function seg(a, b) {
            var i = raw.indexOf(a);
            if (i < 0) return '';
            i += a.length;
            var j = b ? raw.indexOf(b, i) : -1;
            return raw.slice(i, j < 0 ? raw.length : j).trim();
        }
        var p = seg('===PROMPT===', '===WELCOME===');
        var w = seg('===WELCOME===', '===ALT===');
        return { prompt: SK.charCount(p), welcome: SK.charCount(w) };
    }

    function createLive() {
        var wrap = el('div', 'pmsg ai');
        var who = el('div', 'who');
        who.innerHTML = '<i class="ri-sparkling-2-line" style="color:var(--prod-gold)"></i><b>工坊</b><span>正在写</span>';
        wrap.appendChild(who);
        var status = el('div', 'ptool');
        status.innerHTML = '<span class="spin"></span><span class="txt">正在想这张卡…</span>';
        wrap.appendChild(status);
        var bubble = el('div', 'bubble');
        bubble.style.display = 'none';
        wrap.appendChild(bubble);
        msgsEl.appendChild(wrap);
        scrollBottom();
        var lastTick = 0;
        return {
            node: wrap,
            delta: function (piece, full) {
                var now = Date.now();
                if (now - lastTick < 120) return;
                lastTick = now;
                var metaIdx = full.indexOf('===CARD_META===');
                if (metaIdx >= 0) {
                    bubble.style.display = 'none';
                    var c = liveCount(full);
                    status.querySelector('.txt').textContent = '正在写：提示词 ' + c.prompt + ' 字 · 开场白 ' + c.welcome + ' 字';
                } else {
                    bubble.style.display = '';
                    bubble.textContent = full;
                    status.querySelector('.txt').textContent = '正在想这张卡…';
                }
                scrollBottom();
            },
            remove: function () { wrap.remove(); }
        };
    }

    async function generate(opts) {
        opts = opts || {};
        setBusy(true);
        S.abort = new AbortController();
        S.liveRaw = '';
        var live = null;
        try {
            /* 首次生成 IP 卡时自动查一次：有表单查询就用表单，用户直接说话就用最后一句 */
            var searchMode = currentSearchMode(readApi());
            /* 对话内搜索只在第一轮生成时开：改卡时再搜一遍既慢又重复计费，
               事实已经在上一轮的卡和对话里。想重新查就新建一张或换 Search API。 */
            var useDsSearch = !opts.skipSearch && searchMode === 'ds-chat'
                && S.messages.filter(function (m) { return m.role === 'user'; }).length <= 1;
            if (useDsSearch && detectProtocol(readApi()) !== 'openai') {
                useDsSearch = false;
                toast('DeepSeek 对话内搜索只支持 OpenAI 兼容协议，本轮未启用', 'err');
            }
            var autoQuery = opts.searchQuery || '';
            var userTurns = S.messages.filter(function (m) { return m.role === 'user'; }).length;
            if (!autoQuery && !S.card && S.mode === 'ip' && !opts.skipSearch && !useDsSearch && userTurns <= 1) {
                var lastUser = S.messages.slice().reverse().filter(function (m) { return m.role === 'user'; })[0];
                if (lastUser) autoQuery = String(lastUser.text || '').slice(0, 80) + ' 官方设定 性格 台词 语音 剧情';
            }
            if (autoQuery && !opts.skipSearch && searchMode === 'deepseek') {
                await runSearch(autoQuery, true);
            }
            var sys = SK.systemPrompt({
                mode: S.mode,
                card: S.card,
                research: opts.skipSearch ? [] : S.research,
                form: S.mode === 'oc' ? S.form : null,
                style: S.settings.style,
                targetLength: Number(S.settings.length) || 4500
            });
            var history = S.messages.filter(function (m) { return m.kind !== 'status'; }).slice(-8).map(function (m) {
                return { role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.text || '') };
            });
            var today = new Date();
            var dateStr = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
            S.lastSearchUsed = useDsSearch ? 'ds-chat' : (S.research.length ? 'external' : '');
            var messages = [{ role: 'system', content: '【当前日期】' + dateStr + '\n\n' + sys }].concat(history);
            /* 模型偶尔会跑偏：把「生张卡」听成调戏，回一大段扮演，一个协议标记都不给。
               这种时候静默判失败太粗暴，自动按更硬的格式要求重排一次（不重复查证、温度调低）。 */
            var lastFull = '';
            var lastParsed = null;
            for (var attempt = 0; attempt < 2; attempt++) {
                var turn = messages;
                if (attempt === 1) {
                    turn = messages.concat([{
                        role: 'user',
                        content: '（系统提醒，不是用户在说话）你上一条回复没有按协议输出，也没有在追问。请立刻重做：只输出 ===CARD_META=== / ===PROMPT=== / ===WELCOME=== / ===END=== 四块，正文里不要扮演、不要解释格式、不要提站外平台。'
                    }]);
                }
                live = createLive();
                var full = await callChat(turn, {
                    maxTokens: 12000,
                    temperature: attempt === 0 ? 0.8 : 0.5,
                    dsSearch: useDsSearch && attempt === 0,
                    onDelta: function (piece, all) {
                        S.liveRaw = all;
                        live.delta(piece, all);
                    }
                });
                live.remove();
                live = null;
                lastFull = full || '';
                S.liveRaw = lastFull;
                lastParsed = SK.parse(lastFull);
                if (lastParsed.ok) {
                    applyParsed(lastParsed);
                    return;
                }
                if (isClarifying(lastFull)) {
                    handleClarify(lastFull);
                    return;
                }
                if (attempt === 0) toast('模型没按格式给卡，正在让它按协议重排一次（这次不重新查证）', 'err');
            }
            handleParseFailure(lastParsed || { reason: '没有按协议输出' }, lastFull);
        } catch (e) {
            if (live) { live.remove(); live = null; }
            if (e && e.name === 'AbortError') {
                S.messages.push({ role: 'assistant', kind: 'error', text: '已停止。已经写出来的部分没有保存成卡；可以再发一次。', at: Date.now() });
            } else {
                S.messages.push({
                    role: 'assistant', kind: 'error', at: Date.now(),
                    text: apiErrorMessage(e),
                    meta: [{ text: '请求失败', level: 'bad' }]
                });
            }
            renderMessages();
            saveDraft();
        } finally {
            S.abort = null;
            setBusy(false);
        }
    }

    /**
     * 判断这段输出是「真的在追问设定」还是「跑偏了」。
     * 只靠「有问号 + 不长」会误判：模型扮演起来也常带问号（「不就是想要卡吗？」），
     * 结果被当成正常追问吞掉，用户看到的就是「它跟我聊起来了，卡没了」。
     */
    function isClarifying(text) {
        var t = String(text || '').trim();
        if (!t || t.length > 420) return false;
        if (t.indexOf('===') >= 0) return false;
        if (!/[？?]/.test(t)) return false;
        /* 扮演 / 卖萌 / 接梗的气味：出现就一律不当追问 */
        if (/[（(][^）)]{0,14}[∀ω≧≦・´｀╯╰ㅠㅜ°▽▼●◕‿][^）)]{0,14}[）)]/.test(t)) return false;
        if (/(喵|嘛嘛|本小姐|笨蛋|呜|嘤|诶嘿|哼[，,、！!])/.test(t)) return false;
        if (/(TavernAI|SillyTavern|酒馆|C\.A\.?I|Character\s*Card|世界书|正则|变量)/i.test(t)) return false;
        /* 正向：确实在问作品 / 角色 / 版本 / 设定 */
        if (/(哪部|哪个作品|作品名|角色名|是谁|哪位|版本|时间线|原创|设定|还原|更好聊|叫什么|怎么称呼)/.test(t)) return true;
        /* 已经有卡时，一句很短的问话（「你要改哪一段？」）也算正常交流，
           不必为它触发一次整卡重排。 */
        return !!S.card && t.length <= 200;
    }

    function handleClarify(text) {
        S.messages.push({
            role: 'assistant', text: String(text || '').trim(), at: Date.now(),
            meta: [{ text: '在确认设定', level: 'warn' }]
        });
        renderMessages();
        saveDraft();
    }

    function handleParseFailure(parsed, raw) {
        var text = String(raw || '').trim();
        S.messages.push({
            role: 'assistant', kind: 'error', at: Date.now(),
            text: '这次输出没有按协议给出完整的卡（' + (parsed.reason || '格式不对') + '）。可以点发送重试，或把下面这段发回给 AI：「请按 ===CARD_META=== / ===PROMPT=== / ===WELCOME=== / ===END=== 重新输出，不要解释」。',
            details: text.slice(0, 12000),
            meta: [{ text: '解析失败', level: 'bad' }]
        });
        /* 已经把重试指令备好：用户不用自己打字，按一次发送即可 */
        var inputEl = $('p-input');
        if (inputEl && !inputEl.value.trim()) {
            inputEl.value = '请按 ===CARD_META=== / ===PROMPT=== / ===WELCOME=== / ===END=== 重新输出这张卡，只给这四块，不要解释、不要扮演、不要提站外平台。';
            try { autoGrow(); } catch (e) { }
            inputEl.focus();
        }
        renderMessages();
        saveDraft();
    }

    function ensureCardName(card) {
        if (card.name) return card;
        if (S.mode === 'oc' && S.form.name) card.name = String(S.form.name).trim();
        else if (S.form.character) card.name = String(S.form.character).trim();
        else card.name = '未命名角色';
        return card;
    }
    function applyParsed(parsed) {
        var prev = S.card || {};
        var card = parsed.card || {};
        card.friendId = prev.friendId || ('custom_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
        if (!card.avatar && prev.avatar) card.avatar = prev.avatar;
        if (!card.name && prev.name) card.name = prev.name;
        if (!card.source && prev.source) card.source = prev.source;
        if (!card.subtitle && prev.subtitle) card.subtitle = prev.subtitle;
        if ((!card.tags || !card.tags.length) && prev.tags) card.tags = prev.tags;
        ensureCardName(card);
        /* 没有头像时生成一个首字渐变头像，否则存进本站后侧栏会是一个空圆 */
        if (!card.avatar) { card.avatar = avatarFor(card.name); card.avatarAuto = true; }
        S.card = card;
        S.savedId = '';
        var check = SK.check(card);
        var prose = parsed.prose || '';
        var meta = [];
        if (S.lastSearchUsed === 'ds-chat') meta.push({ text: 'DS 对话内搜索', level: 'ok' });
        if (S.research && S.research.length) meta.push({ text: '查证 ' + S.research.length + ' 条', level: 'ok' });
        meta = meta.concat([
            { text: '提示词 ' + check.stats.promptChars + ' 字', level: check.stats.promptChars >= 3000 ? 'ok' : 'bad' },
            { text: '台词 ' + check.stats.promptQuotes + ' 条', level: check.stats.promptQuotes >= 13 ? 'ok' : 'bad' },
            { text: '开场白 ' + check.stats.welcomeChars + ' 字 / ' + check.stats.welcomeScreens + ' 屏', level: check.stats.welcomeChars >= 350 && check.stats.welcomeChars <= 450 ? 'ok' : 'warn' },
            { text: '自检 ' + (check.stats.fail ? check.stats.fail + ' 项未过' : check.stats.warn ? check.stats.warn + ' 项待改' : '全过'), level: check.stats.fail ? 'bad' : check.stats.warn ? 'warn' : 'ok' }
        ]);
        S.messages.push({
            role: 'assistant',
            text: prose || ('已更新这张卡。提示词 ' + check.stats.promptChars + ' 字，开场白 ' + check.stats.welcomeChars + ' 字。'),
            at: Date.now(),
            meta: meta
        });
        renderAll();
        switchView('card');
        if (window.innerWidth <= 900) setMobileView('work');
        saveDraft();
        toast('卡已更新', 'ok');
    }

    /* ============================================================
       卡片 / 提示词 / 开场白 / 自检 / 查证 / JSON 渲染
    ============================================================ */
    function resizeImage(file, size) {
        return new Promise(function (resolve) {
            var fr = new FileReader();
            fr.onload = function () {
                var img = new Image();
                img.onload = function () {
                    try {
                        var c = document.createElement('canvas');
                        c.width = size; c.height = size;
                        var ctx = c.getContext('2d');
                        var side = Math.min(img.width, img.height);
                        var sx = (img.width - side) / 2;
                        var sy = (img.height - side) / 2;
                        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
                        resolve(c.toDataURL('image/jpeg', 0.86));
                    } catch (e) { resolve(''); }
                };
                img.onerror = function () { resolve(''); };
                img.src = String(fr.result || '');
            };
            fr.onerror = function () { resolve(''); };
            fr.readAsDataURL(file);
        });
    }
    function avatarFor(name) {
        var text = String(name || '?').trim().slice(0, 1) || '?';
        var hue = 0;
        for (var i = 0; i < String(name || '').length; i++) hue = (hue * 31 + String(name).charCodeAt(i)) % 360;
        try {
            var c = document.createElement('canvas');
            c.width = 128; c.height = 128;
            var ctx = c.getContext('2d');
            var g = ctx.createLinearGradient(0, 0, 128, 128);
            g.addColorStop(0, 'hsl(' + hue + ',62%,64%)');
            g.addColorStop(1, 'hsl(' + ((hue + 42) % 360) + ',58%,38%)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, 128, 128);
            ctx.fillStyle = 'rgba(20,16,8,.86)';
            ctx.font = '600 58px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(text, 64, 68);
            return c.toDataURL('image/png');
        } catch (e) { return ''; }
    }

    function renderCard() {
        var empty = $('p-card-empty');
        var wrap = $('p-card-wrap');
        if (!S.card || !S.card.systemPrompt) {
            if (empty) empty.hidden = false;
            if (wrap) wrap.hidden = true;
            return;
        }
        if (empty) empty.hidden = true;
        if (wrap) wrap.hidden = false;
        var c = S.card;
        var name = c.name || '未命名角色';
        $('p-name').textContent = name;
        $('p-source').textContent = c.source || (S.mode === 'oc' ? '原创角色' : '');
        $('p-subtitle').textContent = c.subtitle || '';
        var tags = $('p-tags');
        tags.innerHTML = '';
        (c.tags || []).slice(0, 6).forEach(function (t) {
            tags.appendChild(el('span', '', t));
        });
        var av = $('p-avatar');
        var src = c.avatar || avatarFor(name);
        if (src) av.innerHTML = '<img alt="' + esc(name) + '" src="' + esc(src) + '">';
        else av.textContent = name.slice(0, 1);

        var welcome = SK.normalizeWelcome(c.welcomeMessage || '');
        var wb = $('p-welcome-preview');
        if (welcome) {
            wb.classList.remove('empty');
            wb.textContent = welcome;
        } else {
            wb.classList.add('empty');
            wb.textContent = '还没有开场白。';
        }
        renderStats();
        renderPrompt();
        renderWelcome();
        renderCheck();
        renderJson();
        updateResearchBadge();
    }

    function renderStats() {
        var box = $('p-stats');
        if (!box || !S.card) return;
        var c = SK.check(S.card);
        box.innerHTML = '';
        var items = [
            { v: c.stats.promptChars, l: '提示词字数', s: c.stats.promptChars >= 3000 ? 'ok' : 'bad' },
            { v: c.stats.promptQuotes, l: '提示词台词', s: c.stats.promptQuotes >= 13 ? 'ok' : 'bad' },
            { v: c.stats.welcomeChars, l: '开场白字数', s: (c.stats.welcomeChars >= 350 && c.stats.welcomeChars <= 450) ? 'ok' : 'warn' },
            { v: c.stats.welcomeScreens, l: '开场白屏数', s: c.stats.welcomeScreens <= 1.6 ? 'ok' : 'warn' },
            { v: c.stats.welcomeQuotes, l: '开场白台词', s: c.stats.welcomeQuotes >= 6 ? 'ok' : 'bad' },
            { v: c.stats.fail + c.stats.warn, l: '自检待改', s: c.stats.fail ? 'bad' : c.stats.warn ? 'warn' : 'ok' }
        ];
        items.forEach(function (x) {
            var n = el('div', 'pstat ' + (x.s || ''));
            n.innerHTML = '<b>' + esc(String(x.v)) + '</b><small>' + esc(x.l) + '</small>';
            box.appendChild(n);
        });
    }

    function renderPrompt() {
        if (!S.card) return;
        var text = S.card.systemPrompt || '';
        var pre = $('p-prompt-pre');
        var area = $('p-prompt-area');
        if (pre) pre.textContent = text || '（空）';
        if (area && !area.hidden) area.value = text;
        var stat = $('p-prompt-stat');
        if (stat) stat.textContent = SK.charCount(text) + ' 字 · ' + SK.quoteCount(text) + ' 条台词';
        var edit = $('p-prompt-edit');
        if (edit && !area.hidden) edit.textContent = '完成';
        else if (edit) edit.textContent = '编辑';
    }

    function renderWelcome() {
        if (!S.card) return;
        var text = SK.normalizeWelcome(S.card.welcomeMessage || '');
        var pre = $('p-welcome-pre');
        var area = $('p-welcome-area');
        if (pre) pre.textContent = text || '（空）';
        if (area && !area.hidden) area.value = text;
        var stat = $('p-welcome-stat');
        if (stat) stat.textContent = SK.charCount(text) + ' 字 · 约 ' + (Math.round(SK.charCount(text) / 300 * 10) / 10) + ' 屏 · ' + SK.quoteCount(text) + ' 条台词';
        var edit = $('p-welcome-edit');
        if (edit && !area.hidden) edit.textContent = '完成';
        else if (edit) edit.textContent = '编辑';
        var alts = S.card.alternateGreetings || [];
        var block = $('p-alt-block');
        if (block) {
            block.hidden = !alts.length;
            $('p-alt-pre').textContent = alts.join('\n\n---\n\n');
            $('p-alt-stat').textContent = alts.length ? (alts.length + ' 条') : '';
        }
    }

    function renderCheck() {
        var box = $('p-check-body');
        var n = $('p-check-n');
        if (!box) return;
        if (!S.card || !S.card.systemPrompt) {
            box.innerHTML = '<div class="pempty"><div class="glyph">✓</div><h3>还没有可自检的卡</h3><p>先让 AI 写一版。</p></div>';
            if (n) { n.textContent = '–'; n.className = 'n'; }
            return;
        }
        var c = SK.check(S.card);
        if (n) {
            n.textContent = c.stats.fail + c.stats.warn;
            n.className = 'n' + (c.stats.fail ? ' bad' : '');
        }
        var level = c.stats.fail ? 'bad' : c.stats.warn ? 'warn' : 'ok';
        var summary = c.stats.fail ? (c.stats.fail + ' 项没过') : c.stats.warn ? (c.stats.warn + ' 项待改') : '全部通过';
        box.innerHTML = '';
        var head = el('div', 'pcheck-sum');
        head.innerHTML = '<div class="big ' + level + '">' + (c.stats.fail + c.stats.warn) + '</div>' +
            '<div class="txt"><b style="color:var(--prod-tx)">' + summary + '</b><br>通过 ' + c.stats.pass + ' 项 · 待改 ' + c.stats.warn + ' · 未过 ' + c.stats.fail + '</div>';
        var sp = el('span', 'sp');
        head.appendChild(sp);
        var fix = el('button', 'pbtn', '让 AI 按自检修');
        fix.type = 'button';
        fix.style.fontSize = '10.5px';
        fix.style.padding = '5px 9px';
        fix.addEventListener('click', function () {
            var issues = c.items.filter(function (x) { return x.level !== 'pass'; }).map(function (x) {
                return '· ' + x.label + '：' + x.detail;
            });
            if (!issues.length) { toast('自检已经全过了', 'ok'); return; }
            sendText('按自检结果修一下这张卡，其他已经认可的部分别动：\n' + issues.join('\n'));
        });
        head.appendChild(fix);
        box.appendChild(head);

        var list = el('div', 'pblock');
        c.items.forEach(function (x) {
            var row = el('div', 'pcheck-item ' + x.level);
            row.innerHTML = '<span class="st"></span><div><div class="lb">' + esc(x.label) + '</div><div class="dt">' + esc(x.detail) + '</div></div>';
            list.appendChild(row);
        });
        box.appendChild(list);
    }

    function renderResearch() {
        var box = $('p-research-list');
        if (!box) return;
        if (!S.research.length) {
            var dsMode = currentSearchMode(readApi()) === 'ds-chat';
            box.innerHTML = dsMode
                ? '<div class="pempty"><div class="glyph">✦</div><h3>对话内搜索</h3><p>当前用的是 DeepSeek 的 <code>deepseek_web_search</code>：搜索由服务端执行，结果直接进模型上下文，<br>不会在这里列出。想看到资料列表，把查证方式换成「DeepSeek Search API」。</p></div>'
                : '<div class="pempty"><div class="glyph">⌕</div><h3>还没有查证资料</h3><p>生成 IP 角色时会自动查；也可以点上面的按钮。</p></div>';
            return;
        }
        box.innerHTML = '';
        S.research.forEach(function (r) {
            var item = el('div', 'presearch-item');
            var title = el('div', 'ttl');
            if (r.url && /^https?:/i.test(r.url)) {
                var a = document.createElement('a');
                a.href = r.url;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                a.textContent = r.title || r.url;
                title.appendChild(a);
            } else {
                title.textContent = r.title || '（无标题）';
            }
            item.appendChild(title);
            var meta = el('div', 'meta');
            meta.textContent = [r.site, r.date, r.authority != null ? ('权威度 ' + r.authority) : ''].filter(Boolean).join(' · ');
            item.appendChild(meta);
            var sum = el('div', 'sum', String(r.summary || r.snippet || '').slice(0, 500));
            item.appendChild(sum);
            box.appendChild(item);
        });
        var n = $('p-research-n');
        if (n) n.textContent = S.research.length;
    }

    function renderJson() {
        var box = $('p-json');
        if (!box) return;
        if (!S.card) { box.textContent = '还没有卡。'; return; }
        var entry = SK.toFriendEntry(S.card);
        box.textContent = JSON.stringify(entry, null, 2);
    }

    function renderAll() {
        renderMessages();
        renderCard();
        renderCheck();
        renderResearch();
        updateModelChip();
        updateSearchChip();
        updateResearchBadge();
        updateSaveButtons();
        ensureOpenChatBtn();
    }

    function updateModelChip() {
        var api = readApi();
        var chip = $('p-model-chip');
        var name = $('p-model-name');
        if (!chip || !name) return;
        chip.classList.remove('bad', 'warn');
        if (!apiReady(api)) {
            chip.classList.add('bad');
            name.textContent = '未配置 API';
            chip.title = '去主站设置 → AI 配置';
        } else {
            name.textContent = api.model + (api.siteName ? ' · ' + api.siteName : '');
            chip.title = api.model + ' · ' + api.url + ' · Key ' + maskKey(api.key);
        }
    }

    function switchView(name) {
        S.view = name;
        document.querySelectorAll('.ptab').forEach(function (b) {
            var on = b.getAttribute('data-view') === name;
            b.classList.toggle('on', on);
            b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        document.querySelectorAll('.pview').forEach(function (v) {
            v.classList.toggle('on', v.id === 'p-view-' + name);
        });
        if (name === 'json') renderJson();
        if (name === 'check') renderCheck();
        if (name === 'research') renderResearch();
    }

    function setMobileView(v) {
        var wrap = $('p-wrap');
        if (wrap) wrap.setAttribute('data-view', v);
        document.querySelectorAll('[data-mview]').forEach(function (b) {
            var on = b.getAttribute('data-mview') === v;
            b.classList.toggle('on', on);
            b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
    }

    /* ============================================================
       保存 / 导出
    ============================================================ */
    function openOverlay(id) {
        var o = $(id);
        if (!o) return;
        o.classList.add('on');
    }
    function closeOverlay(id) {
        var o = $(id);
        if (o) o.classList.remove('on');
    }
    function closeAllOverlays() {
        document.querySelectorAll('.povl.on').forEach(function (o) { o.classList.remove('on'); });
    }

    function idbSet(key, value) {
        return new Promise(function (resolve) {
            if (!window.indexedDB) return resolve(false);
            var req;
            try { req = indexedDB.open('MySW_Storage', 1); } catch (e) { return resolve(false); }
            req.onupgradeneeded = function () {
                var db = req.result;
                if (!db.objectStoreNames.contains('keyvalue')) db.createObjectStore('keyvalue', { keyPath: 'key' });
            };
            req.onerror = function () { resolve(false); };
            req.onblocked = function () { resolve(false); };
            req.onsuccess = function () {
                var db = req.result;
                try {
                    var tx = db.transaction('keyvalue', 'readwrite');
                    tx.objectStore('keyvalue').put({ key: key, value: value, timestamp: Date.now() });
                    tx.oncomplete = function () { resolve(true); };
                    tx.onerror = function () { resolve(false); };
                } catch (e) { resolve(false); }
            };
            setTimeout(function () { resolve(false); }, 2500);
        });
    }

    async function saveToSite() {
        if (!S.card || !S.card.systemPrompt) { toast('还没有卡可以保存', 'err'); return; }
        var c = SK.check(S.card);
        if (c.stats.fail > 0) {
            var ok = window.confirm('自检还有 ' + c.stats.fail + ' 项没过（提示词长度/台词条数/开场白等）。仍然保存到本站吗？');
            if (!ok) return;
        }
        var entry = SK.toFriendEntry(S.card);
        S.card.friendId = entry.id;
        var all = readJSON('customFriendsData', {}) || {};
        if (!all || typeof all !== 'object') all = {};
        all[entry.id] = entry;
        try {
            localStorage.setItem('customFriendsData', JSON.stringify(all));
            localStorage.setItem('customFriendsData__savedAt', String(Date.now()));
        } catch (e) {
            toast('浏览器存储写不进去（可能满了）：' + e.message, 'err');
            return;
        }
        await idbSet('customFriendsData', JSON.stringify(all));
        S.savedId = entry.id;
        saveDraftNow();
        renderJson();
        ensureOpenChatBtn();
        updateSaveButtons();
        toast('已保存到本站，可以去聊天了', 'ok');
    }

    function updateSaveButtons() {
        var saved = !!S.savedId;
        ['p-save-btn', 'p-save-btn2'].forEach(function (id) {
            var b = $(id);
            if (!b) return;
            b.innerHTML = saved
                ? '<i class="ri-check-line"></i> 已保存 · 再存一次'
                : '<i class="ri-add-circle-line"></i> 保存到本站';
        });
    }

    function ensureOpenChatBtn() {
        var box = document.querySelector('#p-view-card .prod-actions');
        if (!box) return;
        var b = $('p-open-chat');
        if (!b) {
            b = el('button', 'pbtn primary', '');
            b.type = 'button';
            b.id = 'p-open-chat';
            b.innerHTML = '<i class="ri-chat-3-line"></i> 去聊天';
            b.addEventListener('click', function () {
                if (!S.card || !S.card.friendId) return;
                location.href = '../index.html?friend=' + encodeURIComponent(S.card.friendId);
            });
            box.appendChild(b);
        }
        b.style.display = S.savedId ? '' : 'none';
    }

    function exportJson() {
        if (!S.card) { toast('还没有卡', 'err'); return; }
        var entry = SK.toFriendEntry(S.card);
        download('角色卡-' + safeFileName(S.card.name) + '.json', JSON.stringify(entry, null, 2), 'application/json;charset=utf-8');
        toast('已导出 JSON，可直接在角色市场「导入角色卡」', 'ok');
    }

    function openWorkbuddy() {
        if (!S.card) { toast('还没有卡', 'err'); return; }
        var text = SK.workbuddy(S.card, S.research);
        $('p-wb-text').textContent = text;
        openOverlay('p-wb-ovl');
    }

    function downloadSkill() {
        download('mysw-roleplay-card-web.md', SK.SKILL_MD, 'text/markdown;charset=utf-8');
        toast('已下载浏览器版技能', 'ok');
    }
    function downloadSkillPack() {
        var a = document.createElement('a');
        a.href = './downloads/mysw-roleplay-card.zip';
        a.download = 'mysw-roleplay-card.zip';
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast('已开始下载完整技能包', 'ok');
    }

    /* ============================================================
       设置
    ============================================================ */
    function openMeta() {
        if (!S.card) { toast('还没有卡', 'err'); return; }
        $('p-meta-name').value = S.card.name || '';
        $('p-meta-source').value = S.card.source || '';
        $('p-meta-subtitle').value = S.card.subtitle || '';
        $('p-meta-tags').value = (S.card.tags || []).join(', ');
        $('p-meta-avatar').value = S.card.avatar && S.card.avatar.indexOf('data:') !== 0 ? S.card.avatar : '';
        openOverlay('p-meta-ovl');
    }
    function saveMeta() {
        if (!S.card) return;
        var name = $('p-meta-name').value.trim();
        if (!name) { toast('名字不能为空', 'err'); return; }
        var nameChanged = name !== S.card.name;
        S.card.name = name;
        if (nameChanged && S.card.avatarAuto) S.card.avatar = avatarFor(name);
        S.card.source = $('p-meta-source').value.trim();
        S.card.subtitle = $('p-meta-subtitle').value.trim();
        S.card.tags = $('p-meta-tags').value.split(/[,，、]/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 8);
        var av = $('p-meta-avatar').value.trim();
        if (av) S.card.avatar = av;
        renderAll();
        saveDraft();
        closeOverlay('p-meta-ovl');
        toast('信息已更新', 'ok');
    }

    function openSettings() {
        var api = readApi();
        var sum = $('p-api-summary');
        if (sum) {
            sum.textContent = apiReady(api)
                ? ('当前：' + api.siteName + ' · ' + api.model + ' · ' + api.url + ' · Key ' + maskKey(api.key) + (parseCustomHeaders(api.customHeaders) && Object.keys(parseCustomHeaders(api.customHeaders)).length ? (' · 自定义头 ' + Object.keys(parseCustomHeaders(api.customHeaders)).length + ' 个') : ''))
                : '还没有可用的 API。请先到主站「设置 → AI 配置」填写地址、Key 和模型。';
        }
        $('p-cfg-search').value = S.settings.search;
        $('p-cfg-search-endpoint').value = S.settings.searchEndpoint || '';
        $('p-cfg-style').value = S.settings.style;
        $('p-cfg-length').value = String(S.settings.length);
        $('p-cfg-stream').checked = !!S.settings.stream;
        $('p-cfg-autosave').checked = !!S.settings.autosave;
        openOverlay('p-cfg-ovl');
    }
    function saveSettings() {
        S.settings.search = $('p-cfg-search').value;
        S.settings.searchEndpoint = $('p-cfg-search-endpoint').value.trim();
        S.settings.style = $('p-cfg-style').value;
        S.settings.length = Number($('p-cfg-length').value) || 4500;
        S.settings.stream = $('p-cfg-stream').checked;
        S.settings.autosave = $('p-cfg-autosave').checked;
        saveDraftNow();
        updateSearchChip();
        closeOverlay('p-cfg-ovl');
        toast('设置已保存', 'ok');
    }

    function clearDraft() {
        if (S.busy) { toast('先停止正在写的那一轮', 'err'); return; }
        if (!window.confirm('清空当前草稿？对话、卡片和查证资料都会删掉，已保存到本站的角色不受影响。')) return;
        S.card = null;
        S.messages = [];
        S.research = [];
        S.form = {};
        S.savedId = '';
        S.lastRaw = '';
        S.lastSearchUsed = '';
        try { localStorage.removeItem(DRAFT_KEY); } catch (e) { }
        renderAll();
        closeOverlay('p-cfg-ovl');
        toast('已清空', 'ok');
    }

    function resetCard() {
        if (S.busy) { toast('先停止正在写的那一轮', 'err'); return; }
        if (S.card && !window.confirm('新建一张卡？当前草稿会被清掉（已保存到本站的角色不受影响）。')) return;
        S.card = null;
        S.messages = [];
        S.research = [];
        S.savedId = '';
        S.lastRaw = '';
        saveDraftNow();
        renderAll();
        scrollBottom();
    }

    /* ============================================================
       主题
    ============================================================ */
    function applyTheme() {
        var saved = localStorage.getItem(THEME_KEY);
        var light;
        if (saved === 'light' || saved === 'dark') light = saved === 'light';
        else light = document.body.classList.contains('light-theme');
        document.body.classList.toggle('light-theme', light);
        var icon = document.querySelector('#p-theme-btn i');
        if (icon) icon.className = light ? 'ri-moon-line' : 'ri-sun-line';
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', light ? '#f4f6fb' : '#16181f');
    }
    function toggleTheme() {
        var light = !document.body.classList.contains('light-theme');
        document.body.classList.toggle('light-theme', light);
        localStorage.setItem(THEME_KEY, light ? 'light' : 'dark');
        applyTheme();
    }

    /* ============================================================
       编辑提示词 / 开场白
     ============================================================ */
    function bindEditors() {
        function setup(textId, areaId, editId, field) {
            var edit = $(editId);
            var area = $(areaId);
            var pre = $(textId);
            if (!edit || !area || !pre) return;
            edit.addEventListener('click', function () {
                if (area.hidden) {
                    area.value = (S.card && S.card[field]) || '';
                    area.hidden = false;
                    pre.hidden = true;
                    edit.textContent = '完成';
                    area.focus();
                } else {
                    if (S.card) {
                        S.card[field] = area.value;
                        S.card.alreadyChecked = false;
                    }
                    area.hidden = true;
                    pre.hidden = false;
                    edit.textContent = '编辑';
                    renderAll();
                    saveDraft();
                    toast('已更新，记得看一眼自检', 'ok');
                }
            });
        }
        setup('p-prompt-pre', 'p-prompt-area', 'p-prompt-edit', 'systemPrompt');
        setup('p-welcome-pre', 'p-welcome-area', 'p-welcome-edit', 'welcomeMessage');
    }

    /* ============================================================
       事件绑定
     ============================================================ */
    function bind() {
        var send = $('p-send');
        var stop = $('p-stop');
        if (send) send.addEventListener('click', function () { sendText(inputEl.value); });
        if (stop) stop.addEventListener('click', function () {
            if (S.abort) S.abort.abort();
            toast('已停止', 'ok');
        });
        if (inputEl) {
            inputEl.addEventListener('keydown', function (ev) {
                if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
                    ev.preventDefault();
                    sendText(inputEl.value);
                }
            });
            inputEl.addEventListener('input', autoGrow);
        }

        document.querySelectorAll('.ptab').forEach(function (b) {
            b.addEventListener('click', function () { switchView(b.getAttribute('data-view')); });
        });
        document.querySelectorAll('[data-mview]').forEach(function (b) {
            b.addEventListener('click', function () { setMobileView(b.getAttribute('data-mview')); });
        });
        ['p-save-btn', 'p-save-btn2'].forEach(function (id) {
            var b = $(id);
            if (b) b.addEventListener('click', saveToSite);
        });
        var wb = $('p-wb-btn');
        if (wb) wb.addEventListener('click', openWorkbuddy);
        var jb = $('p-json-btn');
        if (jb) jb.addEventListener('click', function () { switchView('json'); });
        var ej = $('p-export-json');
        if (ej) ej.addEventListener('click', exportJson);
        var es = $('p-export-skill');
        if (es) es.addEventListener('click', downloadSkill);
        var rs = $('p-research-btn');
        if (rs) rs.addEventListener('click', function () {
            if (currentSearchMode(readApi()) === 'ds-chat') {
                toast('对话内搜索由模型在对话里自己执行，不能手动拉资料列表；要列表请把查证方式换成「DeepSeek Search API」', 'err');
                return;
            }
            var q = S.card ? ((S.card.source ? S.card.source + ' ' : '') + (S.card.name || '')) : ((S.form.work || '') + ' ' + (S.form.character || ''));
            q = (q + ' 官方设定 性格 台词 语音 剧情').trim();
            if (!q) { toast('先写点角色信息再查', 'err'); return; }
            runSearch(q, false);
        });
        var rn = $('p-reset-btn');
        if (rn) rn.addEventListener('click', resetCard);
        var mb = $('p-meta-btn');
        if (mb) mb.addEventListener('click', openMeta);
        var ms = $('p-meta-save');
        if (ms) ms.addEventListener('click', saveMeta);

        var av = $('p-avatar');
        var avFile = $('p-avatar-file');
        if (av && avFile) {
            av.addEventListener('click', function () {
                if (!S.card) { toast('先让 AI 写一张卡', 'err'); return; }
                avFile.click();
            });
            avFile.addEventListener('change', async function () {
                var f = avFile.files && avFile.files[0];
                avFile.value = '';
                if (!f) return;
                if (!/^image\//.test(f.type)) { toast('请选图片文件', 'err'); return; }
                if (f.size > 6 * 1024 * 1024) { toast('图片太大（>6MB）', 'err'); return; }
                var url = await resizeImage(f, 256);
                if (!url) { toast('这张图读不出来', 'err'); return; }
                S.card.avatar = url;
                S.card.avatarAuto = false;
                renderCard();
                saveDraft();
                toast('头像已更新', 'ok');
            });
        }

        var th = $('p-theme-btn');
        if (th) th.addEventListener('click', toggleTheme);
        var hb = $('p-help-btn');
        if (hb) hb.addEventListener('click', function () { openOverlay('p-help-ovl'); });
        var sb = $('p-skill-btn');
        if (sb) sb.addEventListener('click', function () { openOverlay('p-skill-ovl'); });
        var sd = $('p-skill-download');
        if (sd) sd.addEventListener('click', downloadSkill);
        var sf = $('p-skill-full');
        if (sf) sf.addEventListener('click', downloadSkillPack);
        var cb = $('p-cfg-btn');
        if (cb) cb.addEventListener('click', openSettings);
        var cs = $('p-cfg-save');
        if (cs) cs.addEventListener('click', saveSettings);
        var cc = $('p-cfg-clear');
        if (cc) cc.addEventListener('click', clearDraft);
        var ces = $('p-cfg-export-skill');
        if (ces) ces.addEventListener('click', downloadSkill);

        var wcopy = $('p-wb-copy');
        if (wcopy) wcopy.addEventListener('click', function () { copyText($('p-wb-text').textContent, '任务单已复制'); });
        var wdl = $('p-wb-dl');
        if (wdl) wdl.addEventListener('click', function () {
            download('WorkBuddy-角色卡-' + safeFileName(S.card && S.card.name) + '.md', $('p-wb-text').textContent, 'text/markdown;charset=utf-8');
        });

        var pcopy = $('p-prompt-copy');
        if (pcopy) pcopy.addEventListener('click', function () { copyText(S.card ? S.card.systemPrompt : '', '提示词已复制'); });
        var wcopy2 = $('p-welcome-copy');
        if (wcopy2) wcopy2.addEventListener('click', function () { copyText(S.card ? SK.normalizeWelcome(S.card.welcomeMessage) : '', '开场白已复制'); });
        var jcopy = $('p-json-copy');
        if (jcopy) jcopy.addEventListener('click', function () { copyText($('p-json').textContent, 'JSON 已复制'); });
        var jdl = $('p-json-dl');
        if (jdl) jdl.addEventListener('click', exportJson);

        document.querySelectorAll('[data-close]').forEach(function (b) {
            b.addEventListener('click', function () { closeOverlay(b.getAttribute('data-close')); });
        });
        document.querySelectorAll('.povl').forEach(function (o) {
            o.addEventListener('mousedown', function (ev) { if (ev.target === o) o.classList.remove('on'); });
        });
        document.addEventListener('keydown', function (ev) {
            if (ev.key === 'Escape') closeAllOverlays();
        });
        bindEditors();
    }

    /* ============================================================
       启动
    ============================================================ */
    function boot() {
        applyTheme();
        if (window.innerWidth <= 600 && inputEl) {
            inputEl.placeholder = '说「这是《原神》的芙宁娜」，或补充改动…';
        }
        var restored = loadDraft();
        bind();
        renderAll();
        ensureOpenChatBtn();
        updateSaveButtons();
        if (restored) {
            setTimeout(function () {
                toast('已恢复上次的草稿', 'ok');
                if (S.card && window.innerWidth <= 900) setMobileView('work');
            }, 350);
        }
        /* 首次进入且没有 API：提示一次，不打断 */
        if (!apiReady(readApi())) {
            setTimeout(function () {
                toast('还没配置 API：去主站「设置 → AI 配置」填地址和 Key 才能生成', 'err');
            }, 900);
        }
        autoGrow();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
    else boot();

})();
