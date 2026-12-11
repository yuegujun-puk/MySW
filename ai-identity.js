/**
 * ai-identity.js —— 客户端标识（UA / 会话 ID），给「独立页面」共用
 *
 * 背景：/code（Code 工作台）、/production（角色卡工坊）、gal.html、forum.html 这些页面
 * 都不加载 mysw-core.js，各自有一份很小的请求层。用户在主站「AI 配置」里选好的
 * 客户端标识，要跟着这些页面一起发出去，否则「主站能用、工作台被拦」。
 *
 * 这里只做两件事：
 *   1. 预设表（与主站共用同一份，别再复制第二份）；
 *   2. 把设定拼成请求头：X-User-Agent + 各家特征头 + 可选 session_id。
 * 真正的 User-Agent 浏览器改不了（Fetch 规范禁止），这一点在主站设置页里写明了。
 */
(function () {
    'use strict';

/* 每个预设都照真实客户端的抓包 / 源码来，字符串后面标了出处，别再凭格式脑补：
   · Codex CLI：UA `codex_cli_rs/<ver> (<OS> <ver>; <arch>) <终端>`，
     originator / version / session_id 见 codex-tools 与 Codex-Manager 的请求头对照表。
   · Codex 桌面端：`codex_app/1.2026.0628`，出自 dsh-custom-header 的 codex_desktop 预设。
   · Claude Code：UA `claude-cli/<ver> (external, cli)` + x-app / x-stainless-* /
     x-claude-code-session-id，出自真实抓包（claude-cli/2.1.71）与 oxide-code 的文档。
   · Gemini CLI：UA `GeminiCLI/<ver>/<model> (<os>; <arch>)`，x-goog-api-client 见
     CLIProxyAPI 的 header_utils.go（google-genai-sdk/1.41.0 gl-node/v22.19.0）。
   · ZCode：UA `ZCode/<ver>`，配 X-ZCode-App-Version / X-ZCode-Agent / X-Title，
     出自 zcode-hub 的版本头说明与 dsh-zcode-persona 的头清单；
     messages 通道钉 3.16.3（自报 3.17.x 会被 WAF 判 3012/405）。
   · Cursor：UA `Cursor/<ver> (<os> <arch>)` + x-cursor-client-version / -type，
     出自 Cursor IDE 逆向文档与 MCP 抓包。
   · DeepSeek Harness（dsh）：默认 UA `DeepSeek-Harness/0.1 (+https://github.com/deepseek-ai/dsh)`，
     出自 dsh-user-agent 插件 README 的默认值。 */
var PROFILES = {
    codex: {
        label: 'Codex CLI',
        ua: 'codex_cli_rs/0.118.0 (Mac OS 26.3.1; arm64) iTerm.app/3.6.9',
        headers: { originator: 'codex_cli_rs', version: '0.118.0' },
        sessionHeaders: ['x-codex-session-id']
    },
    'codex-desktop': {
        label: 'Codex 桌面端',
        ua: 'codex_app/1.2026.0628',
        headers: { originator: 'codex_app' },
        sessionHeaders: ['x-codex-session-id']
    },
    'claude-code': {
        label: 'Claude Code',
        ua: 'claude-cli/2.1.71 (external, cli)',
        headers: {
            'x-app': 'cli',
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
            'x-stainless-lang': 'js',
            'x-stainless-runtime': 'node',
            'x-stainless-runtime-version': 'v22.19.0',
            'x-stainless-os': 'Mac OS',
            'x-stainless-arch': 'arm64',
            'x-stainless-package-version': '0.74.0',
            'x-stainless-retry-count': '0',
            'x-stainless-timeout': '600'
        },
        sessionHeaders: ['x-claude-code-session-id']
    },
    'gemini-cli': {
        label: 'Gemini CLI',
        // {{model}} 会替换成当前请求的模型名：Gemini CLI 的 UA 第三段就是模型
        ua: 'GeminiCLI/0.31.0/{{model}} (linux; x64)',
        headers: { 'x-goog-api-client': 'google-genai-sdk/1.41.0 gl-node/v22.19.0' }
    },
    zcode: {
        label: 'ZCode',
        ua: 'ZCode/3.16.3',
        headers: { 'X-ZCode-App-Version': '3.16.3', 'X-ZCode-Agent': 'glm', 'X-Title': 'Z Code@cli' }
    },
    cursor: {
        label: 'Cursor',
        ua: 'Cursor/1.1.6 (darwin arm64)',
        headers: { 'x-cursor-client-version': '2.6.20', 'x-cursor-client-type': 'ide' }
    },
    dsh: {
        label: 'DeepSeek Harness (dsh)',
        ua: 'deepseek-harness/0.0.1 (+https://github.com/deepseek-ai)',
        headers: {}
    }
};

function newSessionId() {
    try {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
        const bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) {
        return 'mysw-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    }
}

/* 把「客户端标识」合进请求头。放在自定义请求头之前，用户自己写的同名头仍然优先 */

    function newSessionId() {
        try {
            if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
            var bytes = new Uint8Array(16);
            crypto.getRandomValues(bytes);
            return Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        } catch (e) {
            return 'mysw-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
        }
    }

    function readSettings() {
        try { return JSON.parse(localStorage.getItem('aiChatSettings') || '{}') || {}; } catch (e) { return {}; }
    }

    /** 把一个配置对象拼成要加的头；没开「客户端标识」时返回空对象 */
    function headersFor(api, model) {
        api = api || readSettings();
        var out = {};
        var id = String(api.uaProfile || 'none');
        if (!id || id === 'none') return out;
        var profile = PROFILES[id] || null;
        var ua = String(api.uaValue || (profile && profile.ua) || '')
            .replace(/\{\{model\}\}/g, String(model || api.modelName || api.model || 'unknown'))
            .trim();
        if (ua) out['X-User-Agent'] = ua.slice(0, 220);
        if (profile && profile.headers) {
            Object.keys(profile.headers).forEach(function (key) {
                if (key.toLowerCase() === 'authorization') return;
                out[key] = profile.headers[key];
            });
        }
        if (api.sessionIdEnabled === true) {
            var sid = String(api.sessionId || '').trim();
            if (api.sessionIdMode === 'request' || !sid) sid = newSessionId();
            out.session_id = sid.slice(0, 80);
            (profile && profile.sessionHeaders || []).forEach(function (name) {
                out[name] = sid.slice(0, 80);
            });
        }
        return out;
    }

    /** 就地补头；同名（大小写不敏感）先删再加 */
    function apply(headers, api, model) {
        var target = headers || {};
        var extra = headersFor(api, model);
        Object.keys(extra).forEach(function (key) {
            Object.keys(target).forEach(function (existing) {
                if (existing.toLowerCase() === key.toLowerCase()) delete target[existing];
            });
            target[key] = extra[key];
        });
        return target;
    }

    window.AIIdentity = {
        PROFILES: PROFILES,
        headersFor: headersFor,
        apply: apply,
        newSessionId: newSessionId,
        settings: readSettings
    };
})();
