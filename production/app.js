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
            autosave: true,
            refSitesOn: false,
            refSites: []
        },
        busy: false,
        abort: null,
        liveRaw: '',
        view: 'card',
        savedId: '',
        lastAt: 0,
        siteNotes: []
    };
    var scrollEl = $('p-scroll');
    var msgsEl = $('p-msgs');
    var inputEl = $('p-input');

    var historyKey = DRAFT_KEY + ':threads', book = readJSON(historyKey, null);
    if (!book || !Array.isArray(book.rows)) {
        var oldDraft = readJSON(DRAFT_KEY, null);
        book = { active: 'first', rows: oldDraft ? [Object.assign({}, oldDraft, { id: 'first' })] : [] };
    }
    function persistBook(next) {
        if (!writeJSON(historyKey, next)) { toast('本机存储不足，未保存。请先导出或清理旧对话。', 'err'); return false; }
        book = next;
        try { localStorage.removeItem(DRAFT_KEY); } catch (_) {}
        return true;
    }
    function saveDraftNow() {
        if (!S.settings.autosave) return false;
        var slim = {
            mode: S.mode,
            card: S.card,
            research: S.research,
            form: S.form,
            settings: S.settings,
            savedId: S.savedId,
            at: Date.now(),
            id: book.active, input: inputEl.value, siteNotes: S.siteNotes,
            messages: S.messages.filter(function (m) { return m.kind !== 'status'; }).map(function (m) {
                return { role: m.role, kind: m.kind, text: String(m.text || ''), at: m.at };
            })
        };
        var rows = book.rows.filter(function (r) { return r.id !== book.active; });
        if (slim.card || slim.messages.length || slim.input.trim() || slim.research.length || Object.keys(slim.form).some(function (k) { return !!slim.form[k]; })) rows.unshift(slim);
        return persistBook({ active: book.active, rows: rows, settings: S.settings, mode: S.mode });
    }
    var draftTimer;
    function saveDraft() { clearTimeout(draftTimer); draftTimer = setTimeout(saveDraftNow, 500); }
    function newThreadId() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }
    function switchThread(id, discard) {
        if (S.busy) { toast('请先停止生成再切换对话', 'err'); return false; }
        clearTimeout(draftTimer);
        if (!discard && S.settings.autosave && !saveDraftNow()) return false;
        if (!discard && !S.settings.autosave && !window.confirm('自动保存已关闭，切换后未保存的改动会丢失。继续？')) return false;
        var next = { active: id || newThreadId(), rows: book.rows.filter(function (r) { return !discard || r.id !== book.active; }), settings: S.settings, mode: S.mode };
        if (!persistBook(next)) return false;
        Object.assign(S, { card:null, messages:[], research:[], form:{}, siteNotes:[], liveRaw:'', savedId:'', lastRaw:'', lastSearchUsed:'', lastAt:0, view:'card' });
        inputEl.value = '';
        loadDraft(); renderAll(); autoGrow(); scrollBottom(); updateSaveButtons();
        if (window.innerWidth <= 900) setMobileView('chat');
        return true;
    }
    function bindTrialChat() {
        var launch = document.createElement('button');
        launch.type = 'button'; launch.className = 'prod-mini'; launch.id = 'p-trial-btn';
        launch.textContent = '试聊'; launch.style.cssText = 'width:auto;white-space:nowrap;padding:0 7px;flex-shrink:0';
        $('p-reset-btn').before(launch);
        var dlg = document.createElement('dialog');
        dlg.id = 'p-trial'; dlg.setAttribute('aria-label','双模型试聊');
        dlg.style.cssText = 'box-sizing:border-box;width:min(480px,94vw);max-height:88vh;overflow:auto;background:var(--prod-panel,#20232b);color:var(--prod-tx,#eee);border:1px solid var(--prod-line,#777);border-radius:18px;padding:18px';
        dlg.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between"><b>双模型试聊</b><button type="button" class="pbtn" id="pt-close" aria-label="关闭">×</button></div><p style="font-size:13px">两位模型使用当前 API 站点。每轮各调用一次，角色模型接收当前卡片设定，陪练只看角色名、场景与试聊正文。不会改卡或写入创作历史。</p><div style="display:grid;gap:9px"><label>角色模型 ID<input id="pt-role" maxlength="160"></label><label>陪练模型 ID<input id="pt-user" maxlength="160"></label><label>试聊场景<textarea id="pt-scene" rows="2" maxlength="600">第一次见面，试探对方的性格和说话方式。</textarea></label><label>轮数 <select id="pt-count"><option>1</option><option>2</option><option selected>3</option><option>5</option></select></label></div><p id="pt-state" role="status"></p><div id="pt-log" style="max-height:32vh;overflow:auto;overscroll-behavior:contain;white-space:pre-wrap;overflow-wrap:anywhere"></div><div style="display:flex;gap:8px;margin-top:12px"><button type="button" class="pbtn primary" id="pt-go">开始试聊</button><button type="button" class="pbtn" id="pt-stop" disabled>停止</button></div>';
        document.body.appendChild(dlg);
        dlg.querySelectorAll('input,textarea').forEach(function(el){el.style.cssText='display:block;width:100%;box-sizing:border-box;padding:9px;font:16px system-ui;border-radius:8px;border:1px solid #8887;background:transparent;color:inherit';});
        var trialEnglish = window.SiteI18n?.getLang() === 'en';
        if (trialEnglish) $('pt-scene').value = 'First meeting: explore the character’s personality and speaking style.';
        var job = null, log = $('pt-log'), state = $('pt-state');
        function stop(){ if(job) job.abort(); job=null; $('pt-go').disabled=false; $('pt-stop').disabled=true; }
        $('pt-close').onclick=function(){stop();dlg.close();};
        dlg.oncancel=stop;
        $('pt-stop').onclick=function(){stop();state.textContent='已停止，保留本次试聊内容。';};
        launch.onclick=function(){
            if(S.busy) return toast('请等当前生成结束', 'err');
            var model=readApi().model || '';
            $('pt-role').value=model; $('pt-user').value=model;
            log.replaceChildren(); state.textContent=S.card && S.card.systemPrompt ? '当前角色：'+S.card.name : '请先生成或导入一张角色卡。';
            dlg.showModal();
        };
        $('pt-go').onclick=async function(){
            if(job || S.busy) return;
            var card=S.card, models=[$('pt-user').value.trim(),$('pt-role').value.trim()], scene=$('pt-scene').value.trim();
            if(!card || !card.systemPrompt) {state.textContent='请先生成或导入一张角色卡。';return;}
            if(!models[0] || !models[1] || !scene){state.textContent='请填写两个模型 ID 和试聊场景。';return;}
            var ctrl=job=new AbortController(), rounds=Number($('pt-count').value), history=[];
            var prompts=['扮演与「'+card.name+'」交谈的普通用户，按场景自然追问，每次只说自己的一两句话，不代写角色。',String(card.systemPrompt)];
            $('pt-go').disabled=true; $('pt-stop').disabled=false; log.replaceChildren();
            function line(side,text){
                history.push({side:side,text:text});
                var row=document.createElement('p');row.style.cssText='border-left:3px solid '+(side?'#55bca6':'#9b8ee5')+';padding:8px 12px;background:#8881;border-radius:6px';
                row.textContent=(side?card.name:(trialEnglish?'Partner':'陪练'))+(trialEnglish?': ':'：')+text;log.appendChild(row);log.scrollTop=log.scrollHeight;
            }
            try {
                var greeting=SK.normalizeWelcome(card.welcomeMessage || '');
                if(greeting)line(1,String(greeting));
                for(var i=0;i<rounds*2;i++){
                    var side=i%2;
                    state.textContent='第 '+(Math.floor(i/2)+1)+' / '+rounds+' 轮 · '+(side?'角色':'陪练')+'正在回复…';
                    var messages=[{role:'system',content:prompts[side]+'\n试聊场景：'+scene+'\n只输出你的下一句，不加角色名前缀。'+(trialEnglish?' Reply in English unless the scenario specifies another language.':'')}];
                    history.forEach(function(m){messages.push({role:m.side===side?'assistant':'user',content:m.text});});
                    if(!history.length)messages.push({role:'user',content:'请开始这段对话。'});
                    else if(messages[1].role==='assistant')messages.splice(1,0,{role:'user',content:'请按场景打个招呼。'});
                    var reply=await callChat(messages,{trialModel:models[side],trialSignal:ctrl.signal,maxTokens:600,stream:false,temperature:0.75});
                    if(job!==ctrl || ctrl.signal.aborted)return;
                    if(!String(reply||'').trim())throw new Error('模型没有返回正文');
                    line(side,String(reply).trim());
                }
                state.textContent='试聊完成 · '+rounds+' 轮';
            } catch(err){if(job===ctrl)state.textContent='试聊中断：'+String(err.message||err).slice(0,180);}
            finally {if(job===ctrl)stop();}
        };
    }
    function bindHistory() {
        var btn = document.createElement('button');
        btn.type = 'button'; btn.id = 'p-history-btn'; btn.className = 'prod-mini'; btn.title = '历史对话'; btn.setAttribute('aria-label', btn.title);
        btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v6l3 2"/></svg>';
        $('p-reset-btn').before(btn);
        bindTrialChat();
        var modal = document.createElement('div'); modal.id = 'p-history'; modal.className = 'povl'; modal.setAttribute('role','dialog'); modal.setAttribute('aria-label','历史对话'); modal.setAttribute('aria-modal','true');
        modal.innerHTML = '<section style="width:min(460px,92vw);max-height:80vh;display:flex;flex-direction:column;background:var(--prod-panel,#20232b);color:var(--prod-tx);border:1px solid var(--prod-line);border-radius:16px;overflow:hidden"><div class="pmhead"><h3>历史对话</h3><button type="button" class="x" data-close="p-history" aria-label="关闭">✕</button></div><div id="p-history-list" style="overflow:auto;padding:8px 14px;overscroll-behavior:contain"></div><div class="pmfoot"><button type="button" class="pbtn primary" id="p-history-new">＋ 新建对话</button></div></section>';
        document.body.appendChild(modal);
        function renderHistory() {
            var list = $('p-history-list'); list.replaceChildren();
            if (!book.rows.length) list.textContent = '暂无历史对话。开始创作后会自动保存在本机。';
            book.rows.forEach(function (r) {
                var row = document.createElement('div'), pick = document.createElement('button'), del = document.createElement('button');
                row.style.cssText = 'display:flex;gap:8px;align-items:center;border-bottom:1px solid var(--prod-line);padding:6px 0';
                var msgs = r.messages || [], first = msgs.find(function (m) { return m.role === 'user'; });
                var title = (r.card && r.card.name) || (r.form && r.form.character) || (first && first.text) || r.input || '未命名草稿';
                pick.type = del.type = 'button'; pick.style.cssText = 'min-width:0;flex:1;text-align:left;padding:10px;border:0;background:transparent;color:inherit;cursor:pointer;font:inherit';
                var label = document.createElement('strong'), detail = document.createElement('small');
                label.style.cssText = 'display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:14px';
                label.textContent = (r.id === book.active ? '● 当前 · ' : '') + title;
                detail.style.cssText = 'display:block;margin-top:5px;opacity:.7;font-size:11px'; detail.textContent = msgs.length + ' 条消息 · ' + new Date(r.at || Date.now()).toLocaleString();
                pick.append(label, detail); del.className = 'pbtn danger'; del.textContent = '删除';
                pick.onclick = function () { if (r.id === book.active || switchThread(r.id)) closeOverlay('p-history'); };
                del.onclick = function () {
                    if (S.busy || !window.confirm('删除这条对话及其卡片草稿？已保存到主站的角色不受影响。')) return;
                    if (r.id === book.active) { if (!switchThread(null, true)) return; }
                    else if (!persistBook(Object.assign({}, book, { rows: book.rows.filter(function (x) { return x.id !== r.id; }) }))) return;
                    renderHistory();
                };
                row.append(pick, del); list.appendChild(row);
            });
        }
        btn.onclick = function () { if (S.busy) return toast('请先停止生成', 'err'); if (S.settings.autosave) saveDraftNow(); renderHistory(); openOverlay('p-history'); };
        $('p-history-new').onclick = function () { if (switchThread()) closeOverlay('p-history'); };
        inputEl.addEventListener('input', saveDraft);
        window.addEventListener('pagehide', function () { clearTimeout(draftTimer); saveDraftNow(); });
    }

    function loadDraft() {
        var d = book.rows.find(function (r) { return r.id === book.active; }) || { mode: book.mode };
        d = Object.assign({}, d, { settings: book.settings || d.settings });
        inputEl.value = d.input || '';
        S.siteNotes = Array.isArray(d.siteNotes) ? d.siteNotes : [];
        if (!d || typeof d !== 'object') return false;
        if (d.mode === 'oc' || d.mode === 'ip') S.mode = d.mode;
        if (d.card && typeof d.card === 'object') S.card = d.card;
        if (Array.isArray(d.research)) S.research = d.research;
        if (d.form && typeof d.form === 'object') S.form = d.form;
        if (d.settings && typeof d.settings === 'object') {
            Object.keys(S.settings).forEach(function (k) {
                if (d.settings[k] !== undefined) S.settings[k] = d.settings[k];
            });
            S.settings.refSites = normalizeSiteList(S.settings.refSites);
        }
        S.savedId = d.savedId || '';
        S.messages = Array.isArray(d.messages) ? d.messages.map(function (m) {
            return { role: m.role === 'assistant' ? 'assistant' : 'user', kind: m.kind, text: String(m.text || ''), at: m.at || Date.now() };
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
        if (window.AIIdentity) headers = window.AIIdentity.apply(headers, window.AIIdentity.settings(), api.model);
        headers = mergeHeaders(headers, parseCustomHeaders(api.customHeaders));
        var overrides = {
            max_tokens: opts.maxTokens || 12000,
            temperature: opts.temperature == null ? 0.8 : opts.temperature,
            stream: stream
        };
        var cache = window.CacheOptimizer?.buildCacheParams({ apiUrl: api.url, apiProtocol: proto }, messages);
        if (cache) messages = cache.messages;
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
            if (cache) Object.assign(body, cache.bodyOverrides);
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
    async function readSSE(res, onDelta, signal, apiUrl) {
        var usage;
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
                if (data.usage) usage = data.usage;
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
        window.CacheOptimizer?.recordUsage({ apiUrl: apiUrl }, usage);
        return text;
    }
    async function callChat(messages, opts) {
        opts = opts || {};
        var api = readApi();
        if (opts.trialModel) api = Object.assign({}, api, {model: opts.trialModel});
        if (!apiReady(api)) throw new Error('还没有可用的 API。请到主站「设置 → AI 配置」填地址、Key 和模型名。');
        var variants = [
            { maxTokens: opts.maxTokens || 12000, temperature: opts.temperature == null ? 0.8 : opts.temperature },
            { maxTokens: 8192, temperature: opts.temperature == null ? 0.8 : opts.temperature },
            { maxTokens: 4096, temperature: opts.temperature == null ? 0.8 : opts.temperature }
        ];
        if (opts.trialModel) variants.length = 1;
        var lastErr = null;
        for (var i = 0; i < variants.length; i++) {
            var req = buildChatRequest(api, messages, {
                stream: opts.stream !== false && S.settings.stream && i === 0,
                maxTokens: variants[i].maxTokens,
                temperature: variants[i].temperature,
                dsSearch: opts.dsSearch === true && i === 0
            });
            try {
                var res = await fetch(req.url, {
                    method: 'POST',
                    headers: req.headers,
                    body: JSON.stringify(req.body),
                    signal: opts.trialSignal || (S.abort ? S.abort.signal : undefined)
                });
                if (!res.ok) throw await readError(res);
                var ct = String(res.headers.get('content-type') || '');
                if (req.stream && ct.indexOf('text/event-stream') >= 0) {
                    return await readSSE(res, opts.onDelta, S.abort && S.abort.signal, api.url);
                }
                var data = await res.json();
                window.CacheOptimizer?.recordUsage({ apiUrl: api.url }, data?.usage);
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
    async function runSearch(query, silent, opts) {
        opts = opts || {};
        var api = readApi();
        var mode = currentSearchMode(api);
        if (mode === 'off') return [];
        if (mode === 'model') return [];
        var endpoint = deriveSearchEndpoint(api);
        if (!endpoint) { if (!silent) toast('没有可用的搜索接口，已跳过查证', 'err'); return []; }
        if (!api.key && !isLocalUrl(endpoint)) { if (!silent) toast('搜索接口需要 API Key', 'err'); return []; }
        var q = String(query || '').trim().slice(0, 128);
        if (!q) return [];
        var status = opts.noStatus ? null : pushStatus('正在联网查证：' + q);
        try {
            var baseHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + api.key };
            var custom = parseCustomHeaders(api.customHeaders);
            var headers = mergeHeaders(baseHeaders, custom);
            var payload = JSON.stringify({ query: q, count: opts.count || 8, need_content: opts.needContent === true });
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
                if (!opts.noStatus) toast('搜索接口不接受自定义请求头，本次已临时去掉后重试', 'err');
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
                    summary: String(r.summary || r.content || ''),
                    content: String(r.content || '')
                };
            }).filter(function (r) { return r.title || r.summary; });
            if (!opts.noStore) {
                S.research = results;
                if (status) status.done('查证完成：' + results.length + ' 条资料');
                renderResearch();
                updateResearchBadge();
                saveDraft();
            }
            return results;
        } catch (e) {
            if (e && e.name === 'AbortError') { if (status) status.remove(); return []; }
            if (status) status.fail('查证失败：' + (e.message || e));
            if (!silent) toast('查证失败：' + (e.message || e) + '。可以继续用模型自身知识，或检查自定义请求头。', 'err');
            return [];
        }
    }

    /* ============================================================
       资料站：用户填角色故事站，生成时抓页面 / 搜索兜底
       - 填了路径：先读该页，再从页内找角色链接
       - 只填域名：先试 sitemap.xml，再读首页找角色链接
       - 跨域被拦：改用 site:域名 角色名 的搜索接口
       ============================================================ */
    function parseSiteList(raw) {
        var seen = {};
        return String(raw || '').split(/[\r\n,，]+/).map(function (x) {
            var v = x.trim();
            if (!v) return null;
            if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
            try {
                var u = new URL(v);
                if (!/^https?:$/.test(u.protocol)) return null;
                u.hash = '';
                if (seen[u.href]) return null;
                seen[u.href] = 1;
                return u;
            } catch (e) { return null; }
        }).filter(Boolean).slice(0, 8);
    }

    function normalizeSiteList(list) {
        var seen = {};
        return (Array.isArray(list) ? list : []).map(function (x) {
            var v = x && typeof x === 'object' && x.href ? x.href : String(x || '').trim();
            if (!v) return null;
            if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
            try {
                var u = new URL(v);
                if (!/^https?:$/.test(u.protocol)) return null;
                u.hash = '';
                if (seen[u.href]) return null;
                seen[u.href] = 1;
                return u;
            } catch (e) { return null; }
        }).filter(Boolean).slice(0, 8);
    }

    function fetchWithTimeout(url, ms) {
        var ctl = new AbortController();
        var timer = setTimeout(function () { ctl.abort(); }, ms || 8000);
        return fetch(url, {
            mode: 'cors',
            credentials: 'omit',
            redirect: 'follow',
            signal: ctl.signal,
            headers: { 'Accept': 'text/html,application/xhtml+xml,text/plain,application/xml;q=0.9,*/*;q=0.8' }
        }).then(function (res) {
            clearTimeout(timer);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res;
        }, function (e) {
            clearTimeout(timer);
            throw e;
        });
    }

    function htmlToText(html) {
        var doc;
        try { doc = new DOMParser().parseFromString(String(html || ''), 'text/html'); }
        catch (e) { return { title: '', text: String(html || '').replace(/<[^>]+>/g, ' ') }; }
        doc.querySelectorAll('script,style,noscript,svg,iframe,header,footer,nav,form,aside,.nav,.menu,.footer,.header,.sidebar,.comment,.comments').forEach(function (n) { n.remove(); });
        var main = doc.querySelector('article,main,.content,.entry-content,.post-content,#content') || doc.body;
        var text = String((main && main.textContent) || '').replace(/\s+/g, ' ').trim();
        return { title: String(doc.title || '').trim(), text: text };
    }

    function safeDecode(s) {
        try { return decodeURIComponent(s); } catch (e) { return String(s || ''); }
    }

    function absoluteLinks(html, base, name) {
        var out = [], seen = {};
        var doc;
        try { doc = new DOMParser().parseFromString(String(html || ''), 'text/html'); } catch (e) { return out; }
        doc.querySelectorAll('a[href]').forEach(function (a) {
            var href = a.getAttribute('href') || '';
            var text = String(a.textContent || '').replace(/\s+/g, ' ').trim();
            if (!/^https?:\/\//i.test(href)) {
                try { href = new URL(href, base).href; } catch (e) { return; }
            }
            var hit = (name && (text.indexOf(name) >= 0 || safeDecode(href).indexOf(name) >= 0));
            if (!hit) return;
            try {
                var u = new URL(href);
                if (!/^https?:$/.test(u.protocol)) return;
                if (u.host !== new URL(base).host) return;
                u.hash = '';
                if (seen[u.href]) return;
                seen[u.href] = 1;
                out.push(u.href);
            } catch (e) { }
        });
        return out.slice(0, 6);
    }

    function markdownLinks(md, base, name) {
        var out = [], seen = {};
        String(md || '').replace(/\[([^\]]{1,120})\]\((https?:\/\/[^)\s]+)\)/g, function (_, text, href) {
            try {
                var u = new URL(href);
                if (!/^https?:$/.test(u.protocol)) return '';
                if (u.host !== new URL(base).host) return '';
                u.hash = '';
                if (seen[u.href]) return '';
                if (name && (String(text).indexOf(name) < 0 && safeDecode(u.href).indexOf(name) < 0)) return '';
                seen[u.href] = 1;
                out.push(u.href);
            } catch (e) { }
            return '';
        });
        return out.slice(0, 8);
    }

    function sitemapLinks(xml, base, name) {
        var out = [], seen = {};
        String(xml || '').replace(/<loc>([^<]+)<\/loc>/gi, function (_, loc) {
            var href = String(loc || '').trim().replace(/&amp;/g, '&');
            try {
                var u = new URL(href, base);
                if (!/^https?:$/.test(u.protocol)) return;
                if (u.host !== new URL(base).host) return;
                u.hash = '';
                if (seen[u.href]) return;
                if (name && safeDecode(u.href).indexOf(name) < 0) return;
                seen[u.href] = 1;
                out.push(u.href);
            } catch (e) { }
            return '';
        });
        return out.slice(0, 8);
    }

    function deriveFetchEndpoint() {
        var s = deriveSearchEndpoint(readApi());
        if (!s) return '';
        if (/\/tools\/search$/i.test(s)) return s.replace(/\/tools\/search$/i, '/tools/fetch');
        if (/api\.deepseek\.com/i.test(s)) return 'https://api.deepseek.com/v1/tools/fetch';
        return '';
    }

    /* DeepSeek Fetch：服务端抓网页并返回 Markdown，不受浏览器跨域限制。
       只有配了搜索/Fetch 接口和 Key 时才走；失败再退回浏览器直连。 */
    async function deepseekFetchPage(url) {
        var api = readApi();
        var endpoint = deriveFetchEndpoint();
        if (!endpoint || (!api.key && !isLocalUrl(endpoint))) return null;
        var ctl = new AbortController();
        var timer = setTimeout(function () { ctl.abort(); }, 15000);
        var outer = S.abort;
        var onAbort = function () { ctl.abort(); };
        if (outer) outer.signal.addEventListener('abort', onAbort, { once: true });
        try {
            var fetchHeaders = mergeHeaders({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + api.key }, parseCustomHeaders(api.customHeaders));
            var res = await fetch(endpoint, {
                method: 'POST',
                headers: fetchHeaders,
                body: JSON.stringify({ url: url }),
                signal: ctl.signal
            });
            clearTimeout(timer);
            if (outer) outer.signal.removeEventListener('abort', onAbort);
            if (!res.ok) return null;
            var data = await res.json();
            if (!data || !data.content) return null;
            return { url: url, html: '', title: String(data.title || ''), text: String(data.content || '') };
        } catch (e) {
            clearTimeout(timer);
            if (outer) outer.signal.removeEventListener('abort', onAbort);
            return null;
        }
    }

    async function readSitePage(url, raw) {
        var directError = null;
        try {
            var res = await fetchWithTimeout(url, 6000);
            var ct = String(res.headers.get('content-type') || '');
            if (ct && !/text\/html|text\/plain|application\/xml|application\/xhtml/i.test(ct)) throw new Error('不是网页');
            var body = await res.text();
            if (body.length > 900000) body = body.slice(0, 900000);
            var parsed = htmlToText(body);
            return { url: url, html: body, title: parsed.title, text: parsed.text };
        } catch (e) {
            directError = e;
        }
        if (raw) throw directError || new Error('读取失败');
        /* 浏览器直连常被 CORS 挡；失败再让服务端 Fetch 抓成 Markdown。 */
        var md = await deepseekFetchPage(url);
        if (md && md.text) {
            if (md.text.length > 900000) md.text = md.text.slice(0, 900000);
            return md;
        }
        throw directError || new Error('读取失败');
    }

    async function collectSiteNotes(work, character, onState) {
        var sites = normalizeSiteList(S.settings.refSites).slice(0, 8);
        var name = String(character || '').trim();
        if (!name || !sites.length) return [];
        var notes = [], seen = {};
        var jobs = sites.map(async function (site, siteIndex) {
            var rootPath = site.pathname === '/' || site.pathname === '';
            var pages = [];
            var got = 0;
            try {
                if (rootPath) {
                    var sm = null;
                    try { sm = await readSitePage(site.origin + '/sitemap.xml', true); } catch (e) { }
                    if (!sm) {
                        try { sm = await deepseekFetchPage(site.origin + '/sitemap.xml'); } catch (e) { }
                    }
                    var links = sm ? sitemapLinks(sm.html || sm.text, site.origin + '/', name) : [];
                    if (!links.length) {
                        var home = null;
                        try { home = await readSitePage(site.origin + '/', true); } catch (e) { }
                        if (!home) home = await deepseekFetchPage(site.origin + '/');
                        if (home) {
                            links = home.html
                                ? absoluteLinks(home.html, home.url, name)
                                : markdownLinks(home.text, home.url, name);
                            if (!links.length && home.text.indexOf(name) >= 0) pages.push(home);
                        }
                    }
                    for (var i = 0; i < Math.min(links.length, 2); i++) {
                        try { pages.push(await readSitePage(links[i])); } catch (e) { }
                    }
                } else {
                    var page = await readSitePage(site.href);
                    var inner = page.html
                        ? absoluteLinks(page.html, page.url, name)
                        : markdownLinks(page.text, page.url, name);
                    inner = inner.filter(function (u) { return u !== page.url; });
                    if (page.text.indexOf(name) >= 0) pages.push(page);
                    for (var j = 0; j < Math.min(inner.length, 2); j++) {
                        try { pages.push(await readSitePage(inner[j])); } catch (e) { }
                    }
                }
            } catch (e) { /* 跨域 / 404 / 超时：走搜索兜底 */ }

            pages.forEach(function (p) {
                if (!p.text || p.text.length < 60 || seen[p.url]) return;
                seen[p.url] = 1;
                got++;
                notes.push({ url: p.url, title: p.title || site.hostname, text: p.text.slice(0, 5000), kind: 'site', order: siteIndex });
            });

            if (!got) {
                var q = 'site:' + site.hostname + ' ' + name + (work ? ' ' + work : '') + ' 角色 故事 设定';
                var hits = await runSearch(q, true, { noStatus: true, noStore: true, needContent: true, count: 5 });
                for (var hi = 0; hi < Math.min(hits.length, 2); hi++) {
                    var hit = hits[hi];
                    if (!hit.url || seen[hit.url]) continue;
                    seen[hit.url] = 1;
                    got++;
                    var hitText = hit.content || hit.summary || hit.snippet || '';
                    try {
                        var full = await deepseekFetchPage(hit.url);
                        if (full && full.text && full.text.length > hitText.length) {
                            hitText = full.text;
                            if (full.title) hit.title = full.title;
                        }
                    } catch (e) { }
                    notes.push({ url: hit.url, title: hit.title || site.hostname, text: String(hitText || '').slice(0, 5000), kind: 'site', order: siteIndex });
                }
            }
        });
        if (onState) onState('正在读取资料站…');
        await Promise.all(jobs);
        var total = 0;
        notes.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
        return notes.filter(function (n) {
            if (!n.text || total >= 4) return false;
            total++;
            return true;
        });
    }

    function resolveSubject() {
        if (S.mode === 'oc') return {};
        if (S.card && S.card.name) return { work: String(S.card.source || '').replace(/[《》]/g, ''), character: S.card.name };
        if (S.form.character) return { work: S.form.work || '', character: S.form.character };
        var last = S.messages.slice().reverse().filter(function (m) { return m.role === 'user'; })[0];
        if (last) {
            var t = String(last.text || '');
            var m = t.match(/《([^》]{1,40})》[^\n]{0,16}?[「『]([^」』\n]{1,24})[」』]/);
            if (m) return { work: m[1].trim(), character: m[2].trim() };
            m = t.match(/《([^》]{1,40})》\s*的\s*([^\s，。！？、；：「」『』《》的]{1,24})/);
            if (m) return { work: m[1].trim(), character: m[2].trim() };
            m = t.match(/[「『]([^」』\n]{1,24})[」』]/);
            if (m) return { work: '', character: m[1].trim() };
        }
        return {};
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
            /* 用户指定资料站：只在从零写 IP 卡时抓一次。改卡时设定已经在卡里，
               再抓一遍既慢又可能把新页面内容塞乱。 */
            var siteNotes = [];
            if (S.settings.refSitesOn && !opts.skipSites && !S.card && S.mode !== 'oc' && (S.settings.refSites || []).length) {
                var subject = resolveSubject();
                if (subject.character) {
                    siteNotes = await collectSiteNotes(subject.work, subject.character, function (t) {
                        var st = pushStatus(t);
                        setTimeout(function () { st.remove(); }, 4000);
                    });
                    S.siteNotes = siteNotes;
                    if (siteNotes.length) {
                        siteNotes.forEach(function (n) {
                            S.research.push({
                                title: n.title || '资料站页面', url: n.url, site: '资料站',
                                summary: String(n.text || '').slice(0, 500), kind: 'site'
                            });
                        });
                        renderResearch();
                        updateResearchBadge();
                    } else {
                        toast('资料站没读到可用页面（可能被跨域拦截，或没有可用的搜索接口），本次跳过', 'err');
                    }
                }
            }
            var sys = SK.systemPrompt({
                mode: S.mode,
                card: S.card,
                research: opts.skipSearch ? [] : S.research,
                siteNotes: siteNotes,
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
        if (S.siteNotes && S.siteNotes.length) meta.push({ text: '资料站 ' + S.siteNotes.length + ' 页', level: 'ok' });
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

    async function persistCard(card) {
        if (!card || !card.systemPrompt) return null;
        var entry = SK.toFriendEntry(card);
        card.friendId = entry.id;
        var all = readJSON('customFriendsData', {}) || {};
        if (!all || typeof all !== 'object') all = {};
        all[entry.id] = entry;
        try {
            localStorage.setItem('customFriendsData', JSON.stringify(all));
            localStorage.setItem('customFriendsData__savedAt', String(Date.now()));
        } catch (e) {
            toast('浏览器存储写不进去（可能满了）：' + e.message, 'err');
            return null;
        }
        await idbSet('customFriendsData', JSON.stringify(all));
        return entry;
    }

    async function saveToSite() {
        if (!S.card || !S.card.systemPrompt) { toast('还没有卡可以保存', 'err'); return; }
        var c = SK.check(S.card);
        if (c.stats.fail > 0) {
            var ok = window.confirm('自检还有 ' + c.stats.fail + ' 项没过（提示词长度/台词条数/开场白等）。仍然保存到本站吗？');
            if (!ok) return;
        }
        var entry = await persistCard(S.card);
        if (!entry) return;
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

    function openAgentTask() {
        if (!S.card) { toast('还没有卡', 'err'); return; }
        var text = SK.agentTask(S.card, S.research);
        $('p-wb-text').textContent = text;
        openOverlay('p-wb-ovl');
    }

    function downloadSkill() {
        download('mysw-roleplay-card-web.md', SK.SKILL_MD, 'text/markdown;charset=utf-8');
        toast('已下载浏览器版技能', 'ok');
    }
    function downloadSkillPack() {
        /* 原生 download 直链：无需生成 Blob，也不依赖任何特定 Agent 工具。 */
        var a = $('p-skill-full');
        if (!a) return;
        toast('已开始下载 Skill ZIP，可在支持 Skill 的 Agent 工具中导入', 'ok');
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
        $('p-cfg-sites-on').checked = !!S.settings.refSitesOn;
        $('p-cfg-sites').value = normalizeSiteList(S.settings.refSites).map(function (u) { return u.href; }).join('\n');
        openOverlay('p-cfg-ovl');
    }
    function saveSettings() {
        S.settings.search = $('p-cfg-search').value;
        S.settings.searchEndpoint = $('p-cfg-search-endpoint').value.trim();
        S.settings.style = $('p-cfg-style').value;
        S.settings.length = Number($('p-cfg-length').value) || 4500;
        S.settings.stream = $('p-cfg-stream').checked;
        S.settings.autosave = $('p-cfg-autosave').checked;
        S.settings.refSitesOn = $('p-cfg-sites-on').checked;
        S.settings.refSites = parseSiteList($('p-cfg-sites').value);
        saveDraftNow();
        updateSearchChip();
        closeOverlay('p-cfg-ovl');
        toast('设置已保存', 'ok');
    }

    function clearDraft() {
        if (S.busy) { toast('先停止正在写的那一轮', 'err'); return; }
        if (!window.confirm('清空当前草稿？对话、卡片和查证资料都会删掉，已保存到本站的角色不受影响。')) return;
        if (!switchThread(null, true)) return;
        closeOverlay('p-cfg-ovl');
        toast('已清空', 'ok');
    }

    function resetCard() {
        if (S.busy) { toast('先停止正在写的那一轮', 'err'); return; }
        switchThread();
    }

    /* ============================================================
       批量生成
       - 顺序写，单张失败不拖垮整批
       - 结果存本机，关掉弹窗还能回来保存 / 导出
       - 导出为一个 zip（store，不压缩），里面每张一个 JSON
    ============================================================ */
    var BATCH_KEY = 'myswCardBatchV1';
    var BATCH_MAX = 24;
    var B = { items: [], running: false, opts: null };

    function loadBatch() {
        var d = readJSON(BATCH_KEY, null);
        if (d && Array.isArray(d.items)) {
            B.items = d.items.filter(function (x) { return x && x.character; }).slice(0, BATCH_MAX).map(function (x) {
                if (x.status === 'running') x.status = 'stopped';
                return x;
            });
            B.work = d.work || '';
            B.list = d.list || '';
            B.extra = d.extra || '';
            B.opts = d.opts || null;
        }
        return B.items.length;
    }
    function saveBatch() {
        try {
            var slim = B.items.map(function (x) {
                return {
                    work: x.work, character: x.character, brief: x.brief || '', status: x.status,
                    error: x.error || '', saved: !!x.saved,
                    card: x.status === 'done' ? x.card : null
                };
            });
            localStorage.setItem(BATCH_KEY, JSON.stringify({
                at: Date.now(), items: slim,
                work: B.work || '', list: B.list || '', extra: B.extra || '', opts: B.opts || null
            }));
        } catch (e) { }
    }
    function parseBatchList() {
        var workDefault = String(($('p-batch-work') || {}).value || '').trim();
        var raw = String(($('p-batch-list') || {}).value || '');
        var out = [], seen = {};
        raw.split(/\r?\n/).forEach(function (line) {
            var t = line.trim();
            if (!t || t.charAt(0) === '#') return;
            var work = workDefault, character = t, brief = '';
            var parts = t.split(/\s*[|｜]\s*/);
            if (parts.length >= 3) {
                work = parts[0].trim();
                character = parts[1].trim();
                brief = parts.slice(2).join(' | ').trim();
            } else if (parts.length === 2) {
                work = parts[0].trim();
                character = parts[1].trim();
            }
            character = character.replace(/^[《「『]+|[》」』]+$/g, '').trim();
            if (!character) return;
            var key = (work + '|' + character).toLowerCase();
            if (seen[key]) return;
            seen[key] = 1;
            out.push({ work: work, character: character, brief: brief });
        });
        return out.slice(0, BATCH_MAX);
    }

    function renderBatch() {
        var wrap = $('p-batch-progress');
        var list = $('p-batch-items');
        if (!wrap || !list) return;
        var done = B.items.filter(function (x) { return x.status === 'done'; }).length;
        var total = B.items.length;
        wrap.hidden = !total;
        $('p-batch-summary').textContent = done + ' / ' + total + ' 张已完成';
        $('p-batch-state').textContent = B.running ? '正在生成…' : (total ? (done === total ? '全部完成' : '已暂停') : '');
        $('p-batch-start').disabled = B.running;
        $('p-batch-start').innerHTML = B.running ? '<i class="ri-loader-4-line"></i> 正在生成…' : '<i class="ri-sparkling-2-line"></i> 开始批量生成';
        $('p-batch-stop').hidden = !B.running;
        $('p-batch-export').disabled = !done;
        $('p-batch-save-all').disabled = !done || B.running;
        list.innerHTML = '';
        B.items.forEach(function (item, i) {
            var row = el('div', 'pbatch-item ' + item.status);
            var idx = el('span', 'idx', String(i + 1));
            var nm = el('div', 'nm');
            var b = el('b', '', item.character + (item.work ? ' · 《' + item.work + '》' : ''));
            var small = el('small', '');
            if (item.status === 'done') {
                var c = SK.check(item.card);
                small.textContent = '提示词 ' + c.stats.promptChars + ' 字 · 台词 ' + c.stats.promptQuotes + ' 条 · 开场白 ' + c.stats.welcomeChars + ' 字' + (c.stats.fail ? ' · ' + c.stats.fail + ' 项未过' : (c.stats.warn ? ' · ' + c.stats.warn + ' 项待改' : ' · 自检全过')) + (item.saved ? ' · 已保存' : '');
            } else if (item.status === 'error') {
                small.textContent = item.error || '失败';
            } else if (item.status === 'running') {
                small.textContent = item.note || '正在写…';
            } else if (item.status === 'stopped') {
                small.textContent = '已停止，未开始';
            } else {
                small.textContent = '排队中';
            }
            nm.appendChild(b); nm.appendChild(small);
            var st = el('span', 'st',
                item.status === 'done' ? (item.saved ? '已保存' : '已完成') :
                item.status === 'error' ? '失败' :
                item.status === 'running' ? '生成中' :
                item.status === 'stopped' ? '已停止' : '排队');
            var acts = el('div', 'acts');
            if (item.status === 'done') {
                var edit = el('button', '', '编辑');
                edit.type = 'button';
                edit.addEventListener('click', function () { editBatchItem(i); });
                var save = el('button', '', item.saved ? '再存一次' : '保存');
                save.type = 'button';
                save.addEventListener('click', function () { saveBatchItem(i); });
                acts.appendChild(edit); acts.appendChild(save);
            } else if (item.status === 'error' || item.status === 'stopped' || item.status === 'pending') {
                var retry = el('button', '', item.status === 'pending' ? '生成' : '重试');
                retry.type = 'button';
                retry.disabled = B.running;
                retry.addEventListener('click', function () { retryBatchItem(i); });
                acts.appendChild(retry);
            }
            row.appendChild(idx); row.appendChild(nm); row.appendChild(st); row.appendChild(acts);
            list.appendChild(row);
        });
    }

    function openBatch() {
        openOverlay('p-batch-ovl');
        if (!B.running && !B.items.length) loadBatch();
        $('p-batch-work').value = B.work || S.form.work || '';
        $('p-batch-list').value = B.list || '';
        $('p-batch-extra').value = B.extra || '';
        var op = B.opts || {};
        $('p-batch-search').checked = op.search !== false;
        $('p-batch-sites').checked = op.sites !== undefined ? !!op.sites : !!(S.settings.refSitesOn && (S.settings.refSites || []).length);
        $('p-batch-autosave').checked = !!op.autosave;
        renderBatch();
    }

    function batchQuery(item) {
        return ((item.work ? item.work + ' ' : '') + item.character + ' 官方设定 性格 台词 语音 剧情').trim();
    }

    async function generateOneCard(item, opts) {
        opts = opts || {};
        var research = [], siteNotes = [];
        if (opts.search !== false && currentSearchMode(readApi()) === 'deepseek') {
            item.note = '正在联网查证…'; renderBatch();
            research = await runSearch(batchQuery(item), true, { noStatus: true, noStore: true });
            if (S.abort && S.abort.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        }
        if (opts.sites && (S.settings.refSites || []).length) {
            item.note = '正在读取资料站…'; renderBatch();
            siteNotes = await collectSiteNotes(item.work, item.character, function (t) { item.note = t; renderBatch(); });
            if (S.abort && S.abort.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        }
        item.note = '正在写卡…'; renderBatch();
        var extra = String(($('p-batch-extra') || {}).value || '').trim();
        var sys = SK.systemPrompt({
            mode: 'ip', research: research, siteNotes: siteNotes, form: null,
            style: S.settings.style, targetLength: Number(S.settings.length) || 4500,
            batch: true, extra: extra
        });
        var today = new Date();
        var dateStr = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
        var userText = '请写' + (item.work ? '《' + item.work + '》的' : '') + '「' + item.character + '」的角色卡。' +
            (item.brief ? '\n这张的单独要求：' + item.brief : '') + (extra ? '\n' + extra : '');
        var messages = [
            { role: 'system', content: '【当前日期】' + dateStr + '\n\n' + sys },
            { role: 'user', content: userText }
        ];
        var full = await callChat(messages, { maxTokens: 12000, temperature: 0.75, stream: false });
        var parsed = SK.parse(full);
        if (!parsed.ok) {
            item.note = '格式不对，正在重排…'; renderBatch();
            var retry = messages.concat([
                { role: 'assistant', content: String(full || '').slice(0, 1200) },
                { role: 'user', content: '（系统提醒，不是用户在说话）你没有按协议输出。请立刻重做这一张：只输出 ===CARD_META=== / ===PROMPT=== / ===WELCOME=== / ===END===，不要提问、不要扮演、不要解释格式。' }
            ]);
            full = await callChat(retry, { maxTokens: 12000, temperature: 0.5, stream: false });
            parsed = SK.parse(full);
        }
        if (!parsed.ok) throw new Error(parsed.reason || '模型没有按协议输出');
        var card = parsed.card || {};
        card.friendId = 'custom_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        if (!card.name) card.name = item.character;
        if (!card.source) card.source = item.work ? '《' + item.work + '》' : '';
        if (!card.avatar) { card.avatar = avatarFor(card.name); card.avatarAuto = true; }
        return card;
    }

    async function runBatch(items) {
        if (B.running) return;
        var api = readApi();
        if (!apiReady(api)) { toast('还没有可用的 API：先去主站「设置 → AI 配置」填地址、Key、模型', 'err'); return; }
        B.items = items.map(function (x) {
            return { work: x.work, character: x.character, brief: x.brief || '', status: 'pending', error: '', card: null, saved: false, note: '' };
        });
        B.running = true;
        S.abort = new AbortController();
        setBusy(true);
        saveBatch();
        renderBatch();
        var opts = {
            search: !!($('p-batch-search') || {}).checked,
            sites: !!($('p-batch-sites') || {}).checked,
            autosave: !!($('p-batch-autosave') || {}).checked
        };
        try {
            for (var i = 0; i < B.items.length; i++) {
                if (S.abort.signal.aborted) break;
                var item = B.items[i];
                if (item.status === 'done') continue;
                item.status = 'running'; item.error = ''; item.note = '';
                renderBatch();
                try {
                    var card = await generateOneCard(item, opts);
                    item.card = card;
                    item.status = 'done';
                    item.note = '';
                    if (opts.autosave) {
                        var entry = await persistCard(card);
                        item.saved = !!entry;
                    }
                    saveBatch();
                    renderBatch();
                } catch (e) {
                    if (e && e.name === 'AbortError') {
                        item.status = 'stopped';
                        break;
                    }
                    item.status = 'error';
                    item.error = apiErrorMessage(e).slice(0, 180);
                    saveBatch();
                    renderBatch();
                    if (e && (e.status === 401 || e.status === 402 || e.status === 403)) break;
                }
            }
        } finally {
            if (S.abort && S.abort.signal.aborted) {
                B.items.forEach(function (x) {
                    if (x.status === 'running' || x.status === 'pending') x.status = 'stopped';
                });
            }
            B.running = false;
            S.abort = null;
            setBusy(false);
            saveBatch();
            renderBatch();
        }
        var done = B.items.filter(function (x) { return x.status === 'done'; }).length;
        var stopped = B.items.some(function (x) { return x.status === 'stopped'; });
        toast((stopped ? '已停止：完成 ' : '批量完成：') + done + ' / ' + B.items.length + ' 张', done ? 'ok' : 'err');
    }

    function startBatch() {
        if (B.running) return;
        var items = parseBatchList();
        if (!items.length) { toast('先在列表里写角色名，一行一个', 'err'); return; }
        B.work = String(($('p-batch-work') || {}).value || '').trim();
        B.list = String(($('p-batch-list') || {}).value || '').trim();
        B.extra = String(($('p-batch-extra') || {}).value || '').trim();
        B.opts = {
            search: !!($('p-batch-search') || {}).checked,
            sites: !!($('p-batch-sites') || {}).checked,
            autosave: !!($('p-batch-autosave') || {}).checked
        };
        if (($('p-batch-sites') || {}).checked && !(S.settings.refSites || []).length) {
            toast('还没填资料站：先到「工坊设置 → 资料站」加地址，或取消这个勾选', 'err');
            return;
        }
        if (B.items.some(function (x) { return x.status === 'done'; })) {
            if (!window.confirm('已经有一批结果。重新开始会覆盖它们（已保存到本站的角色不受影响），继续吗？')) return;
        }
        runBatch(items);
    }

    function editBatchItem(i) {
        var item = B.items[i];
        if (!item || !item.card || B.running) return;
        if (S.card && !window.confirm('把这张设为当前草稿？当前没保存的草稿会被替换（已保存到本站的角色不受影响）。')) return;
        S.card = item.card;
        S.mode = 'ip';
        S.form = { work: item.work, character: item.character, brief: item.brief || '' };
        S.messages = [{ role: 'assistant', text: '这是批量生成的第 ' + (i + 1) + ' 张「' + item.character + '」。可以直接改，也可以回批量面板继续处理其它卡。', at: Date.now() }];
        S.savedId = item.saved ? (item.card.friendId || '') : '';
        S.research = [];
        S.siteNotes = [];
        saveDraftNow();
        saveBatch();
        renderAll();
        updateSaveButtons();
        closeOverlay('p-batch-ovl');
        if (window.innerWidth <= 900) setMobileView('work');
        toast('已载入「' + item.character + '」', 'ok');
    }

    async function saveBatchItem(i) {
        var item = B.items[i];
        if (!item || !item.card) return;
        var entry = await persistCard(item.card);
        if (!entry) return;
        item.saved = true;
        saveBatch();
        renderBatch();
        toast('已保存「' + item.character + '」到本站', 'ok');
    }

    async function saveAllBatch() {
        var todo = B.items.filter(function (x) { return x.status === 'done' && !x.saved; });
        if (!todo.length) { toast('没有待保存的卡', 'err'); return; }
        var n = 0;
        for (var i = 0; i < todo.length; i++) {
            var entry = await persistCard(todo[i].card);
            if (entry) { todo[i].saved = true; n++; }
        }
        saveBatch();
        renderBatch();
        toast('已保存 ' + n + ' 张到本站', n ? 'ok' : 'err');
    }

    async function retryBatchItem(i) {
        if (B.running) return;
        var item = B.items[i];
        if (!item) return;
        B.running = true;
        S.abort = new AbortController();
        setBusy(true);
        item.status = 'running'; item.error = ''; item.note = '';
        renderBatch();
        try {
            var card = await generateOneCard(item, {
                search: !!($('p-batch-search') || {}).checked,
                sites: !!($('p-batch-sites') || {}).checked,
                autosave: !!($('p-batch-autosave') || {}).checked
            });
            item.card = card;
            item.status = 'done';
            if (($('p-batch-autosave') || {}).checked) {
                var entry = await persistCard(card);
                item.saved = !!entry;
            }
        } catch (e) {
            if (e && e.name === 'AbortError') item.status = 'stopped';
            else { item.status = 'error'; item.error = apiErrorMessage(e).slice(0, 180); }
        } finally {
            B.running = false;
            S.abort = null;
            setBusy(false);
            saveBatch();
            renderBatch();
        }
    }

    /* --- 极简 ZIP（store，不压缩）：批量导出每张一个 JSON --- */
    var CRC_TABLE = null;
    function crcTable() {
        if (CRC_TABLE) return CRC_TABLE;
        CRC_TABLE = new Uint32Array(256);
        for (var n = 0; n < 256; n++) {
            var c = n;
            for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            CRC_TABLE[n] = c >>> 0;
        }
        return CRC_TABLE;
    }
    function crc32(bytes) {
        var t = crcTable(), c = 0xFFFFFFFF;
        for (var i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
        return (c ^ 0xFFFFFFFF) >>> 0;
    }
    function zipStore(files) {
        var enc = new TextEncoder();
        var chunks = [], central = [], offset = 0;
        var now = new Date();
        var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
        var dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
        function u16(n) { return [n & 255, (n >>> 8) & 255]; }
        function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
        files.forEach(function (f) {
            var name = enc.encode(f.name);
            var data = enc.encode(f.content);
            var crc = crc32(data);
            var local = [].concat([0x50, 0x4b, 0x03, 0x04], u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0));
            var localBytes = new Uint8Array(local);
            chunks.push(localBytes, name, data);
            var cen = [].concat([0x50, 0x4b, 0x01, 0x02], u16(20), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset));
            central.push(new Uint8Array(cen), name);
            offset += localBytes.length + name.length + data.length;
        });
        var cenSize = central.reduce(function (n, a) { return n + a.length; }, 0);
        var end = new Uint8Array([].concat([0x50, 0x4b, 0x05, 0x06], u16(0), u16(0), u16(files.length), u16(files.length), u32(cenSize), u32(offset), u16(0)));
        var all = chunks.concat(central, [end]);
        var total = all.reduce(function (n, a) { return n + a.length; }, 0);
        var out = new Uint8Array(total), pos = 0;
        all.forEach(function (a) { out.set(a, pos); pos += a.length; });
        return out;
    }
    function exportBatch() {
        var done = B.items.filter(function (x) { return x.status === 'done' && x.card; });
        if (!done.length) { toast('还没有可导出的卡', 'err'); return; }
        var files = [], used = {};
        done.forEach(function (item, i) {
            var entry = SK.toFriendEntry(item.card);
            var base = '角色卡-' + String(i + 1).padStart(2, '0') + '-' + safeFileName(item.card.name || item.character || '未命名');
            var name = base + '.json', n = 2;
            while (used[name]) { name = base + '-' + n + '.json'; n++; }
            used[name] = 1;
            files.push({ name: name, content: JSON.stringify(entry, null, 2) });
        });
        var bytes = zipStore(files);
        var blob = new Blob([bytes], { type: 'application/zip' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'MySW-角色卡-批量-' + new Date().toISOString().slice(0, 10) + '.zip';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
        toast('已导出 ' + files.length + ' 张角色卡', 'ok');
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
        if (wb) wb.addEventListener('click', openAgentTask);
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
        bindHistory();
        var rn = $('p-reset-btn');
        if (rn) rn.addEventListener('click', resetCard);

        var bb = $('p-batch-btn');
        if (bb) bb.addEventListener('click', openBatch);
        var bstart = $('p-batch-start');
        if (bstart) bstart.addEventListener('click', startBatch);
        var bstop = $('p-batch-stop');
        if (bstop) bstop.addEventListener('click', function () {
            if (S.abort) S.abort.abort();
            toast('正在停下，当前这张不会保存', 'ok');
        });
        var bexport = $('p-batch-export');
        if (bexport) bexport.addEventListener('click', exportBatch);
        var bsaveall = $('p-batch-save-all');
        if (bsaveall) bsaveall.addEventListener('click', saveAllBatch);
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
            download('Agent-角色卡-' + safeFileName(S.card && S.card.name) + '.md', $('p-wb-text').textContent, 'text/markdown;charset=utf-8');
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
