/**
 * plugin-host.js —— 子页面插件宿主（论坛 / 使用文档 / 角色市场 / 插件市场 / Code 工作台）
 *
 * 主站的完整插件系统在 mysw-extensions.js 里；子页面没有主站那套聊天界面，
 * 但同一份插件配置（localStorage: mySWPlugins）可以在这里读取并按「生效场景」激活：
 *   · 勾了论坛 / 文档 / 角色市场 / 插件市场 / Code 工作台 的插件会在对应页面运行；
 *   · 导入的插件（带 code 的 JS）与可在任意页面运行的内置插件（猫娘MySW？、雷霆小窗口）都支持；
 *   · 受控通道与主站同名：ctx.ui / ctx.dom / ctx.storage / ctx.net / ctx.download / ctx.assets；
 *     ctx.chat 在子页面不可用（canRead / canWrite 恒为 false），请先判断再调用。
 *   · 依赖页面 CSP 允许 'unsafe-eval'（导入的插件代码用 new Function 执行）。
 */
(function () {
    'use strict';
    if (window.__MYSW_PLUGIN_HOST__) return;
    window.__MYSW_PLUGIN_HOST__ = true;

    const STORAGE_KEY = 'mySWPlugins';
    const PERM_STORAGE_KEY = 'mySWPluginPermissions';
    const PERMISSION_KEYS = ['ui', 'dom', 'chatRead', 'chatWrite', 'storage', 'api', 'network', 'download'];
    const LEGACY_ALIASES = { useDom: 'dom', useApi: 'api' };
    const PERMISSION_LABELS = {
        ui: '添加按钮 / 面板', dom: '直接修改页面', chatRead: '读取当前对话', chatWrite: '写入当前对话',
        storage: '插件自己的存储', api: '借用 AI 配置调用模型', network: '访问任意网址', download: '下载 / 导出文件'
    };
    const SCENE_IDS = ['chat', 'freechat', 'forum', 'docs', 'market', 'plugin-market', 'code'];
    const SCENE_LABELS = {
        chat: '主站聊天', freechat: '自由对话', forum: '论坛', docs: '使用文档',
        market: '角色市场', 'plugin-market': '插件市场', code: 'Code 工作台'
    };

    function detectScene() {
        const path = String(location.pathname || '').toLowerCase();
        if (/plugin-marketplace\.html$/.test(path)) return 'plugin-market';
        if (/forum\.html$/.test(path)) return 'forum';
        if (/docs\.html$/.test(path)) return 'docs';
        if (/character\.html$/.test(path)) return 'market';
        if (/\/code\/(index\.html)?$/.test(path) || /code\/index\.html$/.test(path)) return 'code';
        return 'chat';
    }
    const scene = detectScene();
    window.__MYSW_SCENE__ = scene;

    /* ---------------- 读写插件配置 / 权限（与主站同一份 localStorage） ---------------- */

    function readSavedPlugins() {
        try {
            const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
            return Array.isArray(raw) ? raw : [];
        } catch (e) { return []; }
    }
    function savePlugins(list) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
    }
    function readPermissions() {
        const out = {};
        PERMISSION_KEYS.forEach(k => { out[k] = false; });
        try {
            const saved = JSON.parse(localStorage.getItem(PERM_STORAGE_KEY) || '{}');
            PERMISSION_KEYS.forEach(k => { out[k] = saved[k] === true; });
            if (saved.dom === undefined && saved.useDom === true) out.dom = true;
            if (saved.api === undefined && saved.useApi === true) out.api = true;
        } catch (e) { /* 按全关处理 */ }
        out.useDom = out.dom;
        out.useApi = out.api;
        return out;
    }
    function getPluginGrants(plugin) {
        const grants = plugin && plugin.grants ? plugin.grants : {};
        const out = {};
        PERMISSION_KEYS.forEach(k => { out[k] = grants[k] !== false; });
        out.useDom = out.dom;
        out.useApi = out.api;
        return out;
    }
    function isPermissionEffective(plugin, key) {
        const k = LEGACY_ALIASES[key] || key;
        return readPermissions()[k] === true && getPluginGrants(plugin)[k] === true;
    }
    function getRequiredPermissions(plugin) {
        const declared = plugin && plugin.permissions;
        if (Array.isArray(declared)) {
            const out = [];
            declared.forEach(key => {
                const mapped = LEGACY_ALIASES[key] || key;
                if (PERMISSION_KEYS.includes(mapped) && !out.includes(mapped)) out.push(mapped);
            });
            return out;
        }
        return ['dom'];
    }
    function getMissingPermissions(plugin) {
        const globalPerms = readPermissions();
        const grants = getPluginGrants(plugin);
        return getRequiredPermissions(plugin).filter(key => !(globalPerms[key] && grants[key]));
    }
    function normalizeScenes(list) {
        if (!Array.isArray(list)) return ['chat'];
        const out = [];
        list.forEach(item => {
            const key = String(item || '').trim();
            if (key === '*' || key === 'all') { SCENE_IDS.forEach(id => { if (!out.includes(id)) out.push(id); }); return; }
            if (SCENE_IDS.includes(key) && !out.includes(key)) out.push(key);
        });
        return out.length ? out : ['chat'];
    }
    function getPluginScenes(plugin) {
        const runtime = runtimePlugins.get(plugin && plugin.id);
        const declared = plugin && plugin.scenes !== undefined ? plugin.scenes : runtime && runtime.scenes;
        return normalizeScenes(declared);
    }

    /* ---------------- 审计（内存） ---------------- */

    const auditLog = new Map();
    function auditPlugin(plugin, action, detail) {
        try {
            const id = (plugin && plugin.id) || 'unknown';
            const list = auditLog.get(id) || [];
            list.push({ t: Date.now(), action: String(action || ''), detail: String(detail == null ? '' : detail).slice(0, 140) });
            while (list.length > 60) list.shift();
            auditLog.set(id, list);
        } catch (e) { /* 忽略 */ }
    }

    /* ---------------- 轻量提示 / 对话框 ---------------- */

    function injectHostStyle() {
        if (document.getElementById('plugin-host-style')) return;
        const st = document.createElement('style');
        st.id = 'plugin-host-style';
        st.textContent = `
.plugin-ui-dock{position:fixed;right:18px;bottom:18px;z-index:9200;display:flex;flex-direction:column;gap:8px;align-items:flex-end}
.plugin-ui-btn{display:inline-flex;align-items:center;gap:7px;padding:9px 14px;border-radius:999px;border:1px solid rgba(230,199,138,.5);background:rgba(21,23,29,.92);color:#f0e6c8;font-size:.85rem;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.35);font-family:inherit}
.plugin-ui-btn:hover{border-color:#e6c78a;background:#1f2230}
.plugin-ui-panel{position:fixed;right:18px;bottom:18px;z-index:9210;display:flex;flex-direction:column;max-height:min(70vh,520px);background:#171a23;color:#e8e9ef;border:1px solid #303544;border-radius:12px;box-shadow:0 18px 50px rgba(0,0,0,.5);overflow:hidden}
.plugin-ui-panel-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;border-bottom:1px solid #282d3a;color:#f0e6c8;font-size:.85rem;font-weight:600}
.plugin-ui-panel-close{background:transparent;border:0;color:#b9bec9;cursor:pointer;font-size:1rem;padding:2px 5px}
.plugin-ui-panel-body{padding:10px 12px;overflow:auto;font-size:.85rem;line-height:1.6}
.plugin-host-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:9300;padding:10px 16px;border-radius:10px;background:rgba(21,23,29,.96);color:#f0e6c8;border:1px solid rgba(230,199,138,.4);font-size:.85rem;box-shadow:0 10px 30px rgba(0,0,0,.4);max-width:min(90vw,420px);font-family:inherit}
.plugin-host-toast i{margin-right:6px;color:#e6c78a}
.chat-plugin-window{position:fixed;right:18px;bottom:96px;z-index:9190;min-width:120px;min-height:120px;max-width:calc(100vw - 36px);max-height:calc(100vh - 128px);background:#15171d;border:1px solid rgba(230,199,138,.55);border-radius:12px;overflow:hidden;box-shadow:0 14px 40px rgba(0,0,0,.45)}
.chat-plugin-window.dragging{user-select:none}
.chat-plugin-window-header{height:36px;cursor:move;display:flex;align-items:center;justify-content:space-between;padding:0 10px;color:#f0e6c8;background:rgba(230,199,138,.12);border-bottom:1px solid rgba(230,199,138,.25);font-size:.85rem}
.chat-plugin-window-close{background:transparent;border:none;color:#ddd;cursor:pointer;font-size:1.1em}
.chat-plugin-window iframe{width:100%;height:calc(100% - 36px);border:0;background:#fff}
`;
        document.head.appendChild(st);
    }
    let hostToastTimer = null;
    function hostToast(message) {
        injectHostStyle();
        let el = document.getElementById('plugin-host-toast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'plugin-host-toast';
            el.className = 'plugin-host-toast';
            document.body.appendChild(el);
        }
        el.innerHTML = '<i class="ri-plug-line"></i>';
        el.appendChild(document.createTextNode(String(message == null ? '' : message)));
        el.hidden = false;
        clearTimeout(hostToastTimer);
        hostToastTimer = setTimeout(() => { el.hidden = true; }, 2800);
    }
    function hostConfirm(opts) {
        try {
            if (window.Dlg && typeof window.Dlg.confirm === 'function') return window.Dlg.confirm(opts);
        } catch (e) { /* 回退 */ }
        return Promise.resolve(window.confirm((opts && opts.message) || ''));
    }

    function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>'"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch]));
    }

    /* ---------------- 场景挂载点 ---------------- */

    function sceneRoot() {
        return document.querySelector('.forum-main') || document.querySelector('.docs-main') || document.querySelector('main') || document.body;
    }

    /* ---------------- 受控通道（与主站 ctx 保持同名） ---------------- */

    const mountedNodes = new Map();
    function trackNode(pluginId, node) {
        if (!mountedNodes.has(pluginId)) mountedNodes.set(pluginId, new Set());
        mountedNodes.get(pluginId).add(node);
    }
    function cleanupPluginNodes(pluginId) {
        const set = mountedNodes.get(pluginId);
        if (!set) return;
        set.forEach(node => { try { node.remove(); } catch (e) { /* 忽略 */ } });
        mountedNodes.delete(pluginId);
    }
    function ensureDock() {
        injectHostStyle();
        let dock = document.getElementById('plugin-ui-dock');
        if (!dock) {
            dock = document.createElement('div');
            dock.id = 'plugin-ui-dock';
            dock.className = 'plugin-ui-dock';
            document.body.appendChild(dock);
        }
        return dock;
    }

    function createPluginUi(plugin) {
        const guard = (action) => {
            if (!isPermissionEffective(plugin, 'ui')) throw new Error('插件没有「添加按钮 / 面板」权限：请在 主站 → 设置 → 插件 → 插件权限 中开启');
            if (action) auditPlugin(plugin, action, '');
        };
        return {
            get available() { return isPermissionEffective(plugin, 'ui'); },
            button(opts = {}) {
                guard('ui.button');
                const dock = ensureDock();
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'plugin-ui-btn';
                btn.title = String(opts.title || opts.label || plugin.name || '插件按钮');
                const icon = document.createElement('i');
                icon.className = String(opts.icon || 'ri-plug-line');
                btn.appendChild(icon);
                const labelEl = document.createElement('span');
                labelEl.textContent = String(opts.label || '');
                if (!opts.label) labelEl.hidden = true;
                btn.appendChild(labelEl);
                btn.addEventListener('click', () => {
                    try { opts.onClick && opts.onClick(); }
                    catch (e) { hostToast('插件「' + (plugin.name || plugin.id) + '」按钮出错：' + e.message); }
                });
                dock.appendChild(btn);
                trackNode(plugin.id, btn);
                return {
                    el: btn,
                    remove() { btn.remove(); },
                    setLabel(text) { labelEl.textContent = String(text == null ? '' : text); labelEl.hidden = !labelEl.textContent; },
                    setIcon(cls) { icon.className = String(cls || 'ri-plug-line'); }
                };
            },
            panel(opts = {}) {
                guard('ui.panel');
                injectHostStyle();
                const card = document.createElement('div');
                card.className = 'plugin-ui-panel';
                card.style.width = Math.max(220, Math.min(720, Number(opts.width) || 320)) + 'px';
                const head = document.createElement('div');
                head.className = 'plugin-ui-panel-head';
                const titleEl = document.createElement('span');
                titleEl.textContent = String(opts.title || plugin.name || '插件面板');
                const closeBtn = document.createElement('button');
                closeBtn.type = 'button';
                closeBtn.className = 'plugin-ui-panel-close';
                closeBtn.innerHTML = '<i class="ri-close-line"></i>';
                head.append(titleEl, closeBtn);
                const bodyEl = document.createElement('div');
                bodyEl.className = 'plugin-ui-panel-body';
                card.append(head, bodyEl);
                document.body.appendChild(card);
                trackNode(plugin.id, card);
                const api = {
                    el: bodyEl,
                    setContent(html) {
                        bodyEl.textContent = '';
                        if (html == null) return;
                        if (typeof html === 'string') {
                            const clean = window.DOMPurify ? window.DOMPurify.sanitize(html, { FORBID_TAGS: ['script', 'style', 'iframe'], FORBID_ATTR: ['onerror', 'onload', 'onclick'] }) : '';
                            if (clean) bodyEl.innerHTML = clean; else bodyEl.textContent = html;
                        } else if (html instanceof Element || html instanceof DocumentFragment) {
                            bodyEl.appendChild(html);
                        }
                    },
                    setTitle(text) { titleEl.textContent = String(text == null ? '' : text); },
                    close() { try { card.remove(); } catch (e) { } try { opts.onClose && opts.onClose(); } catch (e) { } }
                };
                closeBtn.addEventListener('click', () => api.close());
                if (opts.html) api.setContent(opts.html);
                return api;
            },
            async confirm(opts = {}) {
                guard('ui.confirm');
                return hostConfirm({
                    title: String(opts.title || plugin.name || '确认'),
                    message: String(opts.message || ''),
                    okText: String(opts.okText || '确定'),
                    cancelText: String(opts.cancelText || '取消')
                });
            },
            toast(message) { if (isPermissionEffective(plugin, 'ui')) hostToast(message); },
            mount(node, container) {
                guard('ui.mount');
                if (!(node instanceof Element)) throw new Error('mount 的第一个参数必须是 Element');
                (container || sceneRoot()).appendChild(node);
                trackNode(plugin.id, node);
                return node;
            }
        };
    }

    function createPluginDom(plugin) {
        const guard = () => {
            if (!isPermissionEffective(plugin, 'dom')) throw new Error('插件没有「直接修改页面」权限：请在 主站 → 设置 → 插件 → 插件权限 中开启');
            auditPlugin(plugin, 'dom.mount', '');
        };
        return {
            get available() { return isPermissionEffective(plugin, 'dom'); },
            mount(node, container) {
                guard();
                if (!(node instanceof Element)) throw new Error('mount 的第一个参数必须是 Element');
                (container || sceneRoot()).appendChild(node);
                trackNode(plugin.id, node);
                return node;
            },
            unmountAll() { cleanupPluginNodes(plugin.id); }
        };
    }

    const PLUGIN_STORE_PREFIX = 'pluginData:';
    const PLUGIN_STORE_LIMIT = 64 * 1024;
    function createPluginStorage(plugin) {
        const prefix = `${PLUGIN_STORE_PREFIX}${plugin.id}:`;
        const guard = () => {
            if (!isPermissionEffective(plugin, 'storage')) throw new Error('插件没有「存储」权限：请在 主站 → 设置 → 插件 → 插件权限 中开启');
        };
        const usedBytes = () => {
            let used = 0;
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith(prefix)) used += (localStorage.getItem(k) || '').length + k.length;
            }
            return used;
        };
        return {
            get available() { return isPermissionEffective(plugin, 'storage'); },
            get(key, fallback = null) {
                guard();
                try { const raw = localStorage.getItem(prefix + String(key)); return raw == null ? fallback : JSON.parse(raw); }
                catch (e) { return fallback; }
            },
            set(key, value) {
                guard();
                let raw;
                try { raw = JSON.stringify(value); } catch (e) { throw new Error('存储内容无法序列化'); }
                if (raw == null) throw new Error('存储内容无法序列化');
                if (usedBytes() + raw.length > PLUGIN_STORE_LIMIT) throw new Error('插件存储已超出 64KB 上限');
                try { localStorage.setItem(prefix + String(key), raw); } catch (e) { throw new Error('存储写入失败：' + e.message); }
                auditPlugin(plugin, 'storage.set', String(key));
            },
            remove(key) { guard(); localStorage.removeItem(prefix + String(key)); },
            keys() {
                guard();
                const out = [];
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith(prefix)) out.push(k.slice(prefix.length));
                }
                return out;
            },
            clear() { this.keys().forEach(k => localStorage.removeItem(prefix + k)); }
        };
    }

    function createPluginChat() {
        return {
            canRead: false,
            canWrite: false,
            get available() { return false; },
            read() { throw new Error('当前场景没有聊天记录可读（仅在主站聊天 / 自由对话中可用）'); },
            append() { throw new Error('当前场景不能写入对话（仅在主站聊天中可用）'); }
        };
    }

    function createPluginNet(plugin) {
        return {
            get available() { return isPermissionEffective(plugin, 'network'); },
            async request(url, options = {}) {
                if (!isPermissionEffective(plugin, 'network')) throw new Error('插件没有「访问任意网址」权限：请在 主站 → 设置 → 插件 → 插件权限 中开启');
                let parsed;
                try { parsed = new URL(String(url), location.href); } catch (e) { throw new Error('网址格式不正确'); }
                if (!/^https?:$/.test(parsed.protocol)) throw new Error('只允许 http / https 请求');
                auditPlugin(plugin, 'net.request', parsed.origin + parsed.pathname);
                const controller = new AbortController();
                const timeout = Math.min(30000, Math.max(1000, Number(options.timeout) || 15000));
                const timer = setTimeout(() => controller.abort(), timeout);
                try {
                    const res = await fetch(parsed.href, {
                        method: String(options.method || 'GET').toUpperCase(),
                        headers: options.headers && typeof options.headers === 'object' ? options.headers : {},
                        body: options.body,
                        signal: controller.signal,
                        credentials: 'omit',
                        mode: 'cors'
                    });
                    const text = await res.text();
                    return { ok: res.ok, status: res.status, text: text.slice(0, 200000) };
                } finally { clearTimeout(timer); }
            }
        };
    }

    function createPluginDownload(plugin) {
        return {
            get available() { return isPermissionEffective(plugin, 'download'); },
            save(filename, content, mime) {
                if (!isPermissionEffective(plugin, 'download')) throw new Error('插件没有「下载文件」权限：请在 主站 → 设置 → 插件 → 插件权限 中开启');
                const name = String(filename || 'plugin-export.txt').replace(/[\\/:*?"<>|]+/g, '-');
                auditPlugin(plugin, 'download.save', name);
                const blob = new Blob([content == null ? '' : content], { type: mime || 'text/plain;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = name;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
        };
    }

    function createPluginApi(plugin) {
        return {
            available: false,
            getInfo() { throw new Error('当前场景不能使用 AI 接口（仅在主站可用）'); },
            async chat() { throw new Error('当前场景不能调用 AI 接口（仅在主站可用）；如需联网请声明 network 权限并用 ctx.net.request'); },
            async fetchChat() { throw new Error('当前场景不能调用 AI 接口（仅在主站可用）'); }
        };
    }

    /* ---------------- ctx.assets（与主站同一个 IndexedDB 库） ---------------- */

    const ASSET_DB_NAME = 'myswPluginAssets';
    const ASSET_STORE = 'assets';
    function assetDb() {
        return new Promise((resolve, reject) => {
            if (typeof indexedDB === 'undefined') { reject(new Error('no indexedDB')); return; }
            const req = indexedDB.open(ASSET_DB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(ASSET_STORE)) db.createObjectStore(ASSET_STORE);
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('open failed'));
        });
    }
    function assetGet(key) {
        return assetDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(ASSET_STORE, 'readonly');
            const req = tx.objectStore(ASSET_STORE).get(key);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error || new Error('get failed'));
        })).catch(() => null);
    }
    function assetGetAllKeys() {
        return assetDb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(ASSET_STORE, 'readonly');
            const req = tx.objectStore(ASSET_STORE).getAllKeys();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error || new Error('keys failed'));
        })).catch(() => []);
    }
    function normalizeAssetPath(path) {
        const parts = [];
        String(path || '').replace(/\\/g, '/').split('/').forEach(seg => {
            if (!seg || seg === '.') return;
            if (seg === '..') { parts.pop(); return; }
            parts.push(seg);
        });
        return parts.join('/');
    }
    function dataUrlToBlob(dataUrl) {
        const m = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/.exec(String(dataUrl || ''));
        if (!m) return null;
        if (m[2]) {
            const bin = atob(m[3]);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return new Blob([bytes], { type: m[1] || 'application/octet-stream' });
        }
        return new Blob([decodeURIComponent(m[3])], { type: m[1] || 'application/octet-stream' });
    }
    function createPluginAssets(plugin) {
        const prefix = `${plugin.id}/`;
        return {
            available: true,
            list() {
                return assetGetAllKeys().then(keys => keys.filter(key => String(key).startsWith(prefix)).map(key => String(key).slice(prefix.length)));
            },
            getText(path) {
                return assetGet(`${prefix}${normalizeAssetPath(path)}`).then(record => (record && record.kind === 'text') ? String(record.data) : null);
            },
            async getUrl(path) {
                const record = await assetGet(`${prefix}${normalizeAssetPath(path)}`);
                if (!record || record.kind !== 'dataurl') return null;
                try { return URL.createObjectURL(dataUrlToBlob(String(record.data))); } catch (e) { return null; }
            }
        };
    }

    function injectPluginStyle(plugin) {
        const key = `plugin-style-${plugin.id}`;
        if (document.getElementById(key)) return;
        if (!isPermissionEffective(plugin, 'ui')) return;
        assetGet(`${plugin.id}/style.css`).then(record => {
            const text = (record && record.kind === 'text') ? String(record.data) : '';
            if (!text.trim() || !isPermissionEffective(plugin, 'ui')) return;
            if (document.getElementById(key)) return;
            const el = document.createElement('style');
            el.id = key;
            el.dataset.pluginStyle = plugin.id;
            el.textContent = text;
            document.head.appendChild(el);
        }).catch(() => { });
    }
    function removePluginStyle(pluginId) {
        const el = document.getElementById(`plugin-style-${pluginId}`);
        if (el) el.remove();
    }

    function buildPluginContext(plugin) {
        return {
            pluginId: plugin.id,
            scene,
            isScene: id => id === scene,
            permissions: readPermissions(),
            api: createPluginApi(plugin),
            dom: createPluginDom(plugin),
            ui: createPluginUi(plugin),
            storage: createPluginStorage(plugin),
            chat: createPluginChat(plugin),
            net: createPluginNet(plugin),
            download: createPluginDownload(plugin),
            assets: createPluginAssets(plugin),
            toast: message => { if (isPermissionEffective(plugin, 'ui')) hostToast(message); }
        };
    }

    /* ---------------- 子页面可用的内置插件（与主站同 id、同参数） ---------------- */

    function makeDraggable(panel, handle) {
        if (!panel || !handle) return;
        let dragging = false, startX = 0, startY = 0, startLeft = 0, startTop = 0;
        const onMove = event => {
            if (!dragging) return;
            panel.style.left = Math.max(0, Math.min(window.innerWidth - panel.offsetWidth, startLeft + event.clientX - startX)) + 'px';
            panel.style.top = Math.max(0, Math.min(window.innerHeight - panel.offsetHeight, startTop + event.clientY - startY)) + 'px';
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
        };
        const stop = () => {
            if (!dragging) return;
            dragging = false;
            panel.classList.remove('dragging');
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', stop);
            window.removeEventListener('pointercancel', stop);
        };
        handle.addEventListener('pointerdown', event => {
            if (event.target.closest('button')) return;
            const rect = panel.getBoundingClientRect();
            dragging = true;
            startX = event.clientX; startY = event.clientY; startLeft = rect.left; startTop = rect.top;
            panel.style.left = rect.left + 'px'; panel.style.top = rect.top + 'px';
            panel.style.right = 'auto'; panel.style.bottom = 'auto';
            panel.classList.add('dragging');
            event.preventDefault();
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', stop);
            window.addEventListener('pointercancel', stop);
        });
    }

    const CAT_COPY_SELECTOR = [
        '.form-group > p', '.plugin-card-header p', '.plugin-permissions-desc', '.plugin-permissions-hint',
        '.plugin-permission-body small', '.plugin-blocked-tip', '.laboratory-hint', 'details li',
        '.docs-main p', '.docs-main li', '.forum-main p', '.forum-main li', '.feature-intro p', '.feature-intro li',
        '.market-desc', '.card-desc'
    ].join(', ');
    function isCatCopySkippable(node) {
        if (!node || node.closest('script, style, textarea, input, button, code, pre, a.btn, label.btn')) return true;
        if (node.closest('.chat-messages, .message, .vn-dialogue, #message-input, .post-content, .forum-post-body')) return true;
        return node.textContent.replace(/\s+/g, '').length < 8;
    }
    function applyCatgirlCopy(suffix) {
        document.querySelectorAll(CAT_COPY_SELECTOR).forEach(node => {
            if (isCatCopySkippable(node)) return;
            if (node.dataset.catMeow === suffix) return;
            if (!node.dataset.catOriginal) node.dataset.catOriginal = node.innerHTML;
            const source = node.dataset.catOriginal;
            const trimmed = source.replace(/\s+$/g, '');
            const tail = source.slice(trimmed.length);
            node.innerHTML = trimmed.endsWith(suffix) ? source : trimmed + suffix + tail;
            node.dataset.catMeow = suffix;
        });
    }
    function restoreCatgirlCopy() {
        document.querySelectorAll('[data-cat-original]').forEach(node => {
            node.innerHTML = node.dataset.catOriginal;
            delete node.dataset.catOriginal;
            delete node.dataset.catMeow;
        });
    }

    const portableBuiltins = [{
        id: 'mysw-is-catgirl',
        name: '猫娘MySW？',
        description: '在网站各处的功能介绍、说明文字后面加一个「喵」。只改介绍，不改聊天内容、输入框和按钮。',
        enabled: false,
        builtIn: true,
        permissions: ['useDom'],
        params: [{ key: 'suffix', label: '加在介绍后面的语气词', type: 'text', value: '喵' }],
        activate(params, plugin, ctx) {
            if (ctx && !ctx.dom.available) return;
            applyCatgirlCopy(String(params.suffix == null ? '喵' : params.suffix).trim() || '喵');
        },
        deactivate() { restoreCatgirlCopy(); }
    }, {
        id: 'thunder-chat-window',
        name: '聊天有个雷霆小窗口',
        description: '在页面上显示一个悬浮网页窗口（论坛 / 文档 / 市场等页面也能用）。',
        enabled: false,
        builtIn: true,
        permissions: ['useDom'],
        params: [
            { key: 'width', label: '宽', type: 'number', value: 320, min: 120, max: 1200, unit: 'px' },
            { key: 'height', label: '长', type: 'number', value: 420, min: 120, max: 1200, unit: 'px' },
            { key: 'url', label: '网址', type: 'url', value: 'https://example.com' }
        ],
        activate(params, plugin, ctx) {
            injectHostStyle();
            if (document.getElementById('thunder-chat-plugin-window')) return;
            if (ctx && !ctx.dom.available) return;
            const width = Math.max(120, Number(params.width) || 320);
            const height = Math.max(120, Number(params.height) || 420);
            const url = String(params.url || 'https://example.com').trim();
            const panel = document.createElement('div');
            panel.id = 'thunder-chat-plugin-window';
            panel.className = 'chat-plugin-window';
            panel.style.width = `${width}px`;
            panel.style.height = `${height}px`;
            panel.innerHTML = `
                <div class="chat-plugin-window-header">
                    <span><i class="ri-flashlight-line"></i> 雷霆小窗口</span>
                    <button type="button" class="chat-plugin-window-close" aria-label="关闭雷霆小窗口"><i class="ri-close-line"></i></button>
                </div>
                <iframe title="雷霆小窗口网页" src="${escapeHtml(url)}" loading="lazy" referrerpolicy="no-referrer"></iframe>
            `;
            makeDraggable(panel, panel.querySelector('.chat-plugin-window-header'));
            panel.querySelector('.chat-plugin-window-close').addEventListener('click', () => {
                updatePlugin('thunder-chat-window', { enabled: false });
                applyPlugins();
            });
            document.body.appendChild(panel);
            trackNode(plugin.id, panel);
        },
        deactivate() {
            document.getElementById('thunder-chat-plugin-window')?.remove();
        }
    }];

    const runtimePlugins = new Map(portableBuiltins.map(plugin => [plugin.id, plugin]));

    function serializePlugin(plugin) {
        const { activate, deactivate, ...rest } = plugin;
        return rest;
    }
    function mergePlugin(base, saved) {
        const savedParams = saved.params || [];
        return {
            ...base, ...saved,
            params: (base.params || []).map(param => ({ ...param, ...(savedParams.find(item => item.key === param.key) || {}) }))
        };
    }
    function getPlugins() {
        const saved = readSavedPlugins();
        const merged = portableBuiltins.map(base => {
            const found = saved.find(p => p.id === base.id) || {};
            return mergePlugin(base, found);
        });
        saved.filter(p => !portableBuiltins.some(base => base.id === p.id)).forEach(p => merged.push(p));
        return merged;
    }
    function updatePlugin(id, patch) {
        const list = getPlugins().map(plugin => plugin.id === id ? { ...plugin, ...patch } : plugin);
        savePlugins(list.map(serializePlugin));
    }

    function applyPlugins() {
        getPlugins().forEach(plugin => {
            const runtime = runtimePlugins.get(plugin.id);
            if (!runtime) return;
            const params = Object.fromEntries((plugin.params || []).map(param => [param.key, param.value]));
            const missing = getMissingPermissions(plugin);
            const inScene = getPluginScenes(plugin).includes(scene);
            if (plugin.enabled && missing.length === 0 && inScene) {
                injectPluginStyle(plugin);
                try { runtime.activate && runtime.activate(params, plugin, buildPluginContext(plugin)); }
                catch (error) { console.warn(`插件 ${plugin.name || plugin.id} 激活失败:`, error); }
            } else {
                removePluginStyle(plugin.id);
                try { runtime.deactivate && runtime.deactivate(params, plugin); }
                catch (error) { console.warn(`插件 ${plugin.name || plugin.id} 停用失败:`, error); }
            }
        });
    }

    function register(plugin) {
        if (!plugin || !plugin.id || !plugin.name) throw new Error('插件必须包含 id 和 name');
        const permissions = Array.isArray(plugin.permissions)
            ? plugin.permissions.map(k => LEGACY_ALIASES[k] || k).filter(k => PERMISSION_KEYS.includes(k))
            : ['dom'];
        const normalized = { ...plugin, permissions, scenes: normalizeScenes(plugin.scenes) };
        runtimePlugins.set(plugin.id, normalized);
        const exists = getPlugins().some(item => item.id === plugin.id);
        if (!exists) {
            savePlugins([...getPlugins(), serializePlugin({ enabled: false, params: [], ...normalized })].map(serializePlugin));
        }
    }

    function runPluginSource(source) {
        const code = String(source || '');
        if (!code.trim()) return;
        try {
            new Function('MySWPlugins', code)(window.MySWPlugins);
        } catch (error) {
            console.warn('[插件宿主] 插件代码执行失败:', error);
        }
    }

    function loadSavedPluginCode() {
        readSavedPlugins().filter(plugin => !plugin.builtIn && plugin.code).forEach(plugin => {
            if (typeof plugin.code !== 'string' || !plugin.code.trim()) return;
            // 只加载在当前场景生效的插件代码，避免没勾的插件也在页面里执行
            if (!getPluginScenes(plugin).includes(scene)) return;
            runPluginSource(plugin.code);
        });
    }

    window.MySWPlugins = {
        __host: 'subpage',
        scene,
        register,
        applyPlugins,
        renderPluginSettings() { /* 子页面不渲染设置面板，设置统一在主站 */ },
        currentScene: () => scene,
        SCENES: SCENE_IDS.map(id => ({ id, label: SCENE_LABELS[id] })),
        getPluginScenes(pluginId) {
            const plugin = getPlugins().find(item => item.id === pluginId);
            return plugin ? getPluginScenes(plugin) : [];
        },
        isPluginActiveInScene(pluginId, s) {
            const plugin = getPlugins().find(item => item.id === pluginId);
            if (!plugin || !plugin.enabled) return false;
            if (getMissingPermissions(plugin).length) return false;
            return getPluginScenes(plugin).includes(s || scene);
        },
        transformUserMessage(text) {
            let result = String(text == null ? '' : text);
            if (!result.trim()) return result;
            getPlugins().forEach(plugin => {
                if (!plugin.enabled) return;
                if (!getPluginScenes(plugin).includes(scene)) return;
                const runtime = runtimePlugins.get(plugin.id);
                if (typeof runtime?.transformText !== 'function') return;
                try {
                    const params = Object.fromEntries((plugin.params || []).map(param => [param.key, param.value]));
                    result = runtime.transformText(result, params) ?? result;
                } catch (error) { console.warn(`插件 ${plugin.name || plugin.id} 文本变换失败:`, error); }
            });
            return result;
        },
        transformSystemPrompt(text) { return text; /* 子页面没有系统提示词 */ },
        notifyReplyDone() { /* 子页面没有对话 */ },
        hasPermission(key) { return readPermissions()[LEGACY_ALIASES[key] || key] === true; },
        getPermissions: readPermissions,
        canPluginUse(pluginId, key) {
            const plugin = getPlugins().find(item => item.id === pluginId);
            return plugin ? isPermissionEffective(plugin, key) : false;
        },
        PERMISSION_LABELS,
        getPluginAudit(id) { return auditLog.get(id) || []; }
    };

    function init() {
        injectHostStyle();
        loadSavedPluginCode();
        applyPlugins();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
})();
