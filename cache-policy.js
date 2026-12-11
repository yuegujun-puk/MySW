/* Shared request policy for the main site and standalone AI clients. No UI or fetch hooks. */
(function () {
    'use strict';
    const SET_KEY = 'apiCacheSettings', STATS_KEY = 'apiCacheStats';
    const profiles = {
        deepseek: [/deepseek\.com/i, 3, 0.025], kimi: [/moonshot|kimi/i, 20, 2],
        openai: [/openai\.com/i, 30, 15], claude: [/anthropic|claude/i, 30, 3], generic: [null, 30, 15]
    };
    function read(key) {
        try { const v = JSON.parse(localStorage.getItem(key)); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; }
    }
    function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {} }
    function available() {
        return window.ScriptLoader?.isEnabled ? window.ScriptLoader.isEnabled('api-cache-optimizer.js') : read('scriptLoadSettings')['api-cache-optimizer.js'] !== false;
    }
    function siteKey(url) {
        // Exactly the canonical chat URL used by the original settings panel (not the model or API key).
        const full = url && window.ApiProtocol ? window.ApiProtocol.buildUrl(url) : String(url || '');
        return String(full || '').replace(/^https?:\/\//, '').replace(/\/+$/, '') || 'default';
    }
    function getSiteConfig(url) { return read(SET_KEY)[siteKey(url)] || {}; }
    function setSiteConfig(url, patch) {
        const all = read(SET_KEY), key = siteKey(url);
        all[key] = Object.assign({}, all[key], patch); write(SET_KEY, all); return all[key];
    }
    function detectPlatform(url) { return Object.keys(profiles).find(k => profiles[k][0]?.test(url)) || 'generic'; }
    function effectivePlatform(url, cfg = getSiteConfig(url)) { return Object.prototype.hasOwnProperty.call(profiles, cfg.platform) ? cfg.platform : detectPlatform(url); }
    function restructureEnabled(url) { const cfg = getSiteConfig(url); return available() && cfg.enabled === true && cfg.restructure !== false; }
    // Only move labelled runtime metadata, never arbitrary instructions/code that merely mention a date or UUID.
    const dynamic = /^\s*(?:\[时间参考\]\s*)?(?:当前(?:完整)?时间(?:信息)?|现在的时间|时间戳|current (?:date|time)|timestamp|(?:session|request|trace|correlation)[-_ ]?id|nonce)\s*[:：=]\s*\S/i;
    function restructureMessages(messages) {
        if (!Array.isArray(messages)) return messages;
        let user = -1;
        for (let i = messages.length - 1; i >= 0; i--) if (messages[i]?.role === 'user') { user = i; break; }
        if (user < 0) return messages;
        const content = messages[user].content;
        if (typeof content !== 'string' && !Array.isArray(content)) return messages;
        const moved = [], next = messages.map(m => {
            if (m?.role !== 'system' || typeof m.content !== 'string') return m;
            const lines = m.content.split('\n'), keep = lines.filter(line => !dynamic.test(line));
            if (keep.length === lines.length) return m;
            moved.push(...lines.filter(line => dynamic.test(line)));
            return { ...m, content: keep.join('\n').trim() };
        });
        if (!moved.length) return messages;
        const block = '[系统动态信息（每轮更新，请以本轮为准）]\n' + moved.join('\n');
        next[user] = { ...next[user], content: Array.isArray(content) ? [{ type: 'text', text: block }, ...content] : block + '\n\n' + content };
        return next;
    }
    function buildCacheParams(api, messages) {
        if (!api?.apiUrl || !Array.isArray(messages) || !available()) return null;
        const cfg = getSiteConfig(api.apiUrl);
        if (cfg.enabled !== true) return null;
        const platform = effectivePlatform(api.apiUrl, cfg), protocol = window.ApiProtocol?.detect(api.apiUrl, api.apiProtocol) || 'openai';
        const bodyOverrides = {};
        let next = cfg.restructure === false ? messages : restructureMessages(messages);
        if (protocol === 'openai' && platform === 'kimi') bodyOverrides.prompt_cache_options = { ttl: cfg.kimiTtl === '1h' ? '1h' : '5m' };
        if (protocol === 'openai' && platform === 'openai' && String(cfg.openaiCacheKey || '').trim()) bodyOverrides.prompt_cache_key = String(cfg.openaiCacheKey).trim();
        if (protocol !== 'gemini' && platform === 'claude' && cfg.claudeAuto !== false) {
            for (let i = next.length - 1; i >= 0; i--) {
                const m = next[i];
                if (m?.role !== 'system' || !m.content) continue;
                if (typeof m.content === 'string' && m.content.trim()) {
                    next = next.slice(); next[i] = { ...m, content: [{ type: 'text', text: m.content, cache_control: { type: 'ephemeral' } }] };
                }
                break;
            }
        }
        return { messages: next, bodyOverrides };
    }
    const num = v => Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0;
    function extractCacheUsage(u) {
        if (!u) return null;
        let hit, miss, write = 0;
        if (u.prompt_cache_hit_tokens != null || u.prompt_cache_miss_tokens != null) {
            hit = num(u.prompt_cache_hit_tokens); miss = num(u.prompt_cache_miss_tokens);
        } else if (u.cache_read_input_tokens != null || u.cache_creation_input_tokens != null) {
            hit = num(u.cache_read_input_tokens); miss = num(u.input_tokens); write = num(u.cache_creation_input_tokens);
        } else {
            const det = u.prompt_tokens_details || u.prompt_tokens_details_old;
            if (det?.cached_tokens == null) return null;
            hit = num(det.cached_tokens); miss = Math.max(0, num(u.prompt_tokens) - hit);
        }
        return hit || miss || write ? { hit, miss, write } : null;
    }
    function recordUsage(api, usage) {
        if (!usage || !api?.apiUrl || !available()) return;
        try { localStorage.removeItem('apiCacheNoUsage'); } catch (_) {}
        const ext = extractCacheUsage(usage);
        if (!ext) return;
        const all = read(STATS_KEY), key = siteKey(api.apiUrl), prev = all[key] || {};
        const [, missPrice, hitPrice] = profiles[effectivePlatform(api.apiUrl)];
        all[key] = { req: num(prev.req) + 1, hit: num(prev.hit) + ext.hit, miss: num(prev.miss) + ext.miss,
            write: num(prev.write) + ext.write, saved: num(prev.saved) + ext.hit * (missPrice - hitPrice) / 1e6, updatedAt: Date.now() };
        write(STATS_KEY, all);
        try { document.dispatchEvent(new CustomEvent('mysw-cache-stats')); } catch (_) {}
    }
    window.CacheOptimizer = { siteKey, detectPlatform, effectivePlatform, getSiteConfig, setSiteConfig, restructureEnabled,
        buildCacheParams, restructureMessages, extractCacheUsage, recordUsage };
})();
