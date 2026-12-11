/* 自由对话：只共用 API 配置/协议，不使用角色聊天的联系人、线程或 promptAssembly。 */
(function initFreeChat() {
    'use strict';
    // 角色聊天先完成初始化，不复用其控件或快捷键。
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initFreeChat, { once: true });
        return;
    }
    const $ = id => document.getElementById(id);
    const template = $('free-chat-template');
    if (!template) return;
    template.replaceWith(template.content.cloneNode(true));
    const root = $('free-chat'), picker = $('chat-mode-picker');
    if (!root || !picker) return;
    const modal = $('ai-settings-modal'), log = $('fc-log'), input = $('fc-input'), history = $('fc-history');
    const modeKey = 'mysw.chatMode', storeKey = 'mysw.freeChat.v1';
    const lang = (zh, en) => window.SiteI18n?.getLang() === 'en' ? en : zh;
    const blank = value => typeof value !== 'string' || !value.trim();
    const isMessage = m => m && (m.role === 'user' || m.role === 'assistant') && !blank(m.content);
    const titleOf = thread => Array.from(thread.messages[0].content.trim().split(/\r?\n/, 1)[0]).slice(0, 40).join('');
    let threads = [], activeId = null, draftPrompt = '', loaded = false, running = null;
    let notice = '', needsApi = false;
    const current = () => threads.find(t => t.id === activeId);
    const prompt = () => current()?.prompt ?? draftPrompt;

    function restore() {
        loaded = true;
        try {
            const saved = JSON.parse(localStorage.getItem(storeKey) || 'null');
            if (!Array.isArray(saved?.threads)) return;
            for (const t of saved.threads) {
                if (!t || blank(t.id) || !Array.isArray(t.messages)) continue;
                const messages = t.messages.filter(isMessage).map(({ role, content }) => ({ role, content }));
                if (messages[0]?.role === 'user') threads.push({ id: t.id, prompt: typeof t.prompt === 'string' ? t.prompt : '', messages });
            }
            activeId = threads.some(t => t.id === saved.activeId) ? saved.activeId : null;
        } catch { $('fc-storage-warning').hidden = false; }
    }
    function save() {
        try {
            localStorage.setItem(storeKey, JSON.stringify({ activeId, threads }));
            $('fc-storage-warning').hidden = true;
        } catch { $('fc-storage-warning').hidden = false; }
    }
    // 唯一的请求内容入口。首条 user 前不垫开场白；空设定连空的 system 消息也不发。
    function messagesFor(thread) {
        const messages = thread.messages.filter(isMessage).map(({ role, content }) => ({ role, content }));
        if (!blank(thread.prompt)) messages.unshift({ role: 'system', content: thread.prompt });
        return messages;
    }
    function controls() {
        const busy = !!running, thread = current();
        $('fc-send').hidden = busy;
        $('fc-send').disabled = busy || blank(input.value);
        $('fc-stop').hidden = !busy;
        $('fc-persona').disabled = busy;
        $('fc-delete').hidden = !thread;
        $('fc-retry').hidden = busy || thread?.messages.at(-1)?.role !== 'user';
        $('fc-config').hidden = !needsApi;
        $('fc-status').textContent = busy ? lang('正在等待回复…', 'Waiting for a reply…') : notice;
        $('fc-prompt-label').textContent = prompt() ? lang('已设定角色', 'Instructions set') : lang('对话设定', 'Instructions');
    }
    function appendMessage(message) {
        const article = document.createElement('article'), label = document.createElement('b'), body = document.createElement('div');
        article.className = `fc-message fc-${message.role}`;
        label.textContent = message.role === 'user' ? lang('你', 'You') : 'AI';
        body.setAttribute('data-no-i18n', '');
        body.textContent = message.content;
        article.append(label, body);
        log.append(article);
    }
    function render() {
        const thread = current();
        history.replaceChildren(new Option(lang('对话历史', 'Chat history'), ''));
        for (const t of threads) {
            const option = new Option(titleOf(t), t.id);
            option.setAttribute('data-no-i18n', '');
            history.add(option);
        }
        history.value = activeId || '';
        history.disabled = !threads.length;
        root.classList.toggle('fc-empty', !thread);
        $('fc-welcome').hidden = !!thread;
        log.hidden = !thread;
        log.replaceChildren();
        thread?.messages.forEach(appendMessage);
        log.scrollTop = log.scrollHeight;
        controls();
    }
    function stop(message = '') {
        const job = running;
        if (job) {
            running = null;
            clearTimeout(job.timer);
            job.controller.abort();
        }
        notice = message;
        needsApi = false;
        controls();
    }
    function selectThread(id) {
        stop(); // 回复绑定到发起时的 thread；切走后即使网关迟到也不会落到别的对话。
        activeId = id || null;
        draftPrompt = '';
        input.value = '';
        save();
        render();
        input.focus();
    }
    function applyMode(mode, remember) {
        const free = mode === 'free';
        if (remember) {
            try { localStorage.setItem(modeKey, free ? 'free' : 'role'); }
            catch { $('fc-storage-warning').hidden = false; }
        }
        if (!free && running) stop();
        picker.querySelectorAll('input[name="mysw-chat-mode"]').forEach(r => { r.checked = r.value === (free ? 'free' : 'role'); });
        $('app-container').classList.toggle('fc-away', free);
        root.hidden = !free;
        if (free) {
            if (!loaded) restore();
            render();
        }
    }
    function openSettings(tab) {
        // 复用真正的设置入口（包括懒挂载/填表），不复制主站的 API 配置面板。
        $('open-settings-btn').click();
        modal.querySelector(`.tab-button[data-tab="${tab}"]`)?.click();
    }

    function fetchReply(api, messages, signal) {
        // 只复用底层序列化/请求头（模型、采样参数、缓存策略），不走 fetchChat 的角色钩子。
        const p = window.ApiProtocol, protocol = p.detect(api.apiUrl, api.apiProtocol);
        const url = p.buildUrl(api.apiUrl, { protocol, model: api.modelName, stream: false });
        const options = window.ApiModule?.createChatFetchOptions?.(api, messages, { stream: false });
        if (options) return fetch(url, { method: 'POST', headers: options.headers, body: options.body, signal });
        const body = p.buildBody(api, messages, { stream: false }, protocol) || { model: api.modelName, messages, stream: false };
        return fetch(url, { method: 'POST', headers: p.buildHeaders(protocol, api.apiKey), body: JSON.stringify(body), signal });
    }

    async function submit(retry = false) {
        const text = input.value.trim();
        if (root.hidden || running || (!retry && !text)) return;
        let thread = current();
        if (retry && thread?.messages.at(-1)?.role !== 'user') return;
        needsApi = false;
        notice = '';
        let api;
        try {
            if (!window.ApiProtocol) throw new Error(lang('请求模块未加载，请刷新页面。', 'The request module did not load. Please reload.'));
            api = window.EndpointStore?.getEffectiveApiSettings?.() || JSON.parse(localStorage.getItem('aiChatSettings') || '{}');
            if (!api || blank(api.apiUrl) || blank(api.modelName)) {
                needsApi = true;
                throw new Error(lang('请先在 AI 配置里填写地址和模型，再发送或重试。', 'Set an API URL and model, then send or retry.'));
            }
            if (!/^https?:$/.test(new URL(api.apiUrl).protocol)) throw new Error(lang('API 地址需要以 http:// 或 https:// 开头。', 'Use an HTTP or HTTPS API URL.'));
        } catch (e) {
            notice = e.message;
            controls();
            return;
        }
        if (!thread) {
            thread = { id: window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`, prompt: draftPrompt, messages: [] };
            threads.unshift(thread);
            activeId = thread.id;
            draftPrompt = '';
        }
        if (!retry) {
            thread.messages.push({ role: 'user', content: text });
            input.value = '';
        }
        // 先保存提问。断网、停止或刷新后可重试最后一条，不重复追加提问或错误消息。
        save();
        const job = { controller: new AbortController() };
        running = job;
        job.timer = setTimeout(() => {
            if (running === job) stop(lang('等待超时，可重新请求。', 'The request timed out. You can retry.'));
        }, Math.max(1, Number(api.timeoutSeconds) || 60) * 1000);
        render();
        try {
            const response = await fetchReply(api, messagesFor(thread), job.controller.signal);
            if (running !== job) return;
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const raw = await response.json();
            if (running !== job) return;
            const data = window.ApiProtocol.normalizeResponse(window.ApiProtocol.detect(api.apiUrl, api.apiProtocol), raw);
            const answer = data?.choices?.[0]?.message?.content;
            if (blank(answer)) throw new Error(lang('模型没有返回正文。', 'The model returned no text.'));
            const reply = { role: 'assistant', content: answer };
            thread.messages.push(reply);
            save();
            appendMessage(reply);
            log.scrollTop = log.scrollHeight;
            window.CacheOptimizer?.recordUsage?.(api, data.usage);
        } catch (e) {
            if (running === job) notice = lang('未收到回复：', 'No reply: ') + (e.name === 'AbortError' ? lang('请求超时', 'request timed out') : e.message);
        } finally {
            clearTimeout(job.timer);
            if (running === job) { running = null; controls(); }
        }
    }

    picker.addEventListener('change', e => {
        if (e.target.name === 'mysw-chat-mode') applyMode(e.target.value, true);
    });
    history.addEventListener('change', () => selectThread(history.value));
    $('fc-new').addEventListener('click', () => selectThread(null));
    $('fc-settings').addEventListener('click', () => openSettings('more'));
    $('fc-config').addEventListener('click', () => openSettings('api'));
    $('fc-form').addEventListener('submit', e => { e.preventDefault(); submit(); });
    $('fc-stop').addEventListener('click', () => stop(lang('已停止回复。', 'Reply stopped.')));
    $('fc-retry').addEventListener('click', () => submit(true));
    input.addEventListener('input', () => { $('fc-send').disabled = !!running || blank(input.value); });
    root.addEventListener('keydown', e => {
        // 不让角色模式的键盘快捷键消费这里的 Enter、/ 等按键。中文选词不算发送。
        e.stopPropagation();
        if (e.target !== input || e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        if (!e.repeat) submit();
    });
    $('fc-persona').addEventListener('click', async () => {
        const id = activeId;
        const value = await window.Dlg.prompt({ title: lang('对话设定', 'Instructions'), multiline: true, value: prompt(),
            message: lang('只对本次对话生效，留空则不发送系统提示词。', 'Applies only to this chat. Leave blank to send no system prompt.'),
            placeholder: lang('例如：你是一位耐心的法语老师。', 'For example: You are a patient French tutor.') });
        if (value === null || id !== activeId || root.hidden || running) return;
        if (current()) { current().prompt = value.trim(); save(); }
        else draftPrompt = value.trim();
        controls();
    });
    $('fc-delete').addEventListener('click', async () => {
        const thread = current();
        if (!thread || !await window.Dlg.confirm({ title: lang('删除本次对话', 'Delete this chat'), danger: true,
            message: lang('这段自由对话将从本机删除，无法撤销。', 'This chat will be removed from this device. This cannot be undone.') })) return;
        if (current() !== thread) return;
        threads = threads.filter(t => t !== thread);
        selectThread(null);
    });
    window.addEventListener('sitelangchange', () => { if (!root.hidden) render(); });
    let initialMode = 'role';
    try { if (!new URLSearchParams(location.search).has('friend')) initialMode = localStorage.getItem(modeKey); } catch { /* 默认角色聊天 */ }
    applyMode(initialMode, false);
})();
