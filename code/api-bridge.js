/* 独立 /code 页面用的最小 API 适配层：直连用户配置的服务商，不经过站点代理。 */
(function () {
    'use strict';
    function currentApi() {
        var main = {}, store = null;
        try { main = JSON.parse(localStorage.getItem('aiChatSettings') || '{}') || {}; } catch (e) {}
        try { store = JSON.parse(localStorage.getItem('apiEndpoints') || 'null'); } catch (e) {}
        var sites = store && Array.isArray(store.sites)
            ? store.sites.filter(function (s) { return s && s.enabled !== false && s.url; }) : [];
        var site = sites.filter(function (s) { return s.id === store.activeSiteId; })[0] || sites[0];
        if (site) {
            var sameSite = String(site.url || '').replace(/\/+$/, '') === String(main.apiUrl || '').replace(/\/+$/, '');
            return Object.assign({}, main, {
                apiUrl: site.url, apiKey: site.key || (sameSite ? main.apiKey : '') || '',
                modelName: site.model || (sameSite ? main.modelName : '') || '',
                apiProtocol: site.apiProtocol || (sameSite ? main.apiProtocol : '') || '',
                backupModels: site.backupModels || [], siteName: site.name || '当前配置'
            });
        }
        return main;
    }
    function customHeaders(raw) {
        var out = {};
        String(raw || '').split(/\r?\n/).forEach(function (line) {
            var i = line.indexOf(':');
            if (i < 1) return;
            var k = line.slice(0, i).trim(), v = line.slice(i + 1).trim();
            if (/^[A-Za-z0-9-]+$/.test(k) && v && !/^(host|content-length|origin|referer|cookie|connection)$/i.test(k)) out[k] = v;
        });
        return out;
    }
    function fetchChat(api, messages, overrides) {
        api = api || currentApi(); overrides = overrides || {};
        var protocol = window.ApiProtocol.detect(api.apiUrl, api.apiProtocol);
        var stream = protocol === 'openai' && overrides.stream === true;
        var url = window.ApiProtocol.buildUrl(api.apiUrl, { protocol: protocol, model: api.modelName, stream: stream });
        var cache = window.CacheOptimizer?.buildCacheParams(api, messages);
        if (cache) messages = cache.messages;
        var body = protocol === 'openai' ? null : window.ApiProtocol.buildBody(api, messages, overrides, protocol);
        if (!body) {
            body = Object.assign({ model: api.modelName, messages: messages }, cache && cache.bodyOverrides);
            Object.keys(overrides).forEach(function (k) {
                if (k.charAt(0) !== '_' && k !== 'reasoning_budget') body[k] = overrides[k];
            });
        }
        var headers = window.ApiProtocol.buildHeaders(protocol, api.apiKey);
        // 主站「AI 配置 → 客户端标识」对工作台同样生效（api 是从 aiChatSettings 里摊开的）
        if (window.AIIdentity) headers = window.AIIdentity.apply(headers, api, api.modelName);
        var extras = customHeaders(api.customHeaders);
        Object.keys(extras).forEach(function (k) { headers[k] = extras[k]; });
        var options = { method: 'POST', headers: headers, body: JSON.stringify(body) };
        var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = controller ? setTimeout(function () { controller.abort(); }, Math.max(1, Number(api.timeoutSeconds) || 60) * 1000) : null;
        // 外部取消信号（Code Lab 的「停止」按钮）挂在 api.__codeLabSignal 上。
        // 注意：下面的 finally 必须用同一个变量名，否则会抛 ReferenceError，
        // 让每一次请求都以「请求失败：externalSignal is not defined」收场。
        var signal = api.__codeLabSignal;
        var abort = function () { if (controller) controller.abort(); };
        if (signal && controller) {
            if (signal.aborted) controller.abort();
            else signal.addEventListener('abort', abort, { once: true });
        }
        if (controller) options.signal = controller.signal;
        var requestUsage = cache && stream && body.stream_options === undefined;
        if (requestUsage) options.body = JSON.stringify(Object.assign({}, body, { stream_options: { include_usage: true } }));
        return fetch(url, options).then(async function (response) {
            // Retry only when this gateway explicitly rejects the optional usage field.
            if (requestUsage && (response.status === 400 || response.status === 422) && /stream_options|include_usage/i.test(await response.clone().text())) {
                options.body = JSON.stringify(body);
                response = await fetch(url, options);
            }
            response.__protocol = protocol;
            /* headers 到手之后 body 还在流：外部取消（用户点停止、Code Lab 的单次超时）
               必须继续能掐断，所以这里的 abort 监听不能提前摘掉。以前在 finally 里摘了，
               于是「非流式等整块 JSON」阶段一旦卡住就再也没有任何东西能中止它。 */
            if (signal && controller && signal.aborted) controller.abort();
            return response;
        }).finally(function () {
            if (timer) clearTimeout(timer);
        });
    }
    /* __bridgeVer：Code Lab 用它判断页面里跑的是不是旧缓存那份桥。
       历史上这份文件在 finally 里写错过变量名（externalSignal），
       缓存未刷新时每一次请求都会抛 ReferenceError —— 见 code-lab.js 的自动修复。 */
    window.ApiModule = { fetchChat: fetchChat, currentApi: currentApi, __bridgeVer: 4 };
})();
