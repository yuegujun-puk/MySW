/* 完整数据备份与自动备份（独立模块，随主站必载）
 *
 * 为什么重做：
 *  · 旧导出只打包了十几个手写设置键 + 只含 id/name/messages 的聊天记录：
 *      - 多站点库 apiEndpoints 漏在「导出完整数据」之外（只有配置导出带它）；
 *      - 围棋/五子棋/冰火人/狼人杀/谁是卧底/自由对话/插件参数等各自存的键都不在清单里；
 *      - 聊天导入还会跳过「本机 threadManager 里暂时没有」的角色，并丢掉线程扩展字段。
 *  · 旧的自动备份在 beforeunload 里触发浏览器下载，常被拦截或堆满下载目录，也难以找回。
 *
 * 现在的方案：
 *  1) 手动「导出完整数据」打包 v3 快照：
 *      - lsSnapshot：localStorage 全键（过滤纯缓存/时间戳），并对齐 IndexedDB 主镜像中更新的值；
 *        threadManager_v2 始终导出内存中的完整聊天记录；apiEndpoints 导出全部站点。
 *      - idbSnapshot：除 localStorage 镜像库 MySW_Storage 和备份库自身外的所有 IndexedDB 库，
 *        完整记录对象仓库 keyPath / autoIncrement / 索引与全部记录，Blob / ArrayBuffer / TypedArray 转 base64。
 *      - 同时保留 v2 顶层字段，方便旧版本或其它工具读取。
 *  2) 自动备份写入本机 IndexedDB 库 MySW_AutoBackup：保留最近 3 份常规快照 + 最近 2 份导入前安全快照，
 *     可在「设置 → 导入导出」里直接恢复、下载或删除。下载时才决定是否带 API Key。
 *  3) 导入前自动留一份安全快照；导入完成后强制刷新，避免旧内存状态把刚恢复的数据盖回去。
 */
(function () {
    'use strict';

    const VERSION = '3.0';
    const MIRROR_DB = 'MySW_Storage';
    const AUTO_DB = 'MySW_AutoBackup';
    const AUTO_STORE = 'snapshots';
    const AUTO_KEEP_NORMAL = 3;
    const AUTO_KEEP_PREIMPORT = 2;
    const CHAT_KEY = 'threadManager_v2';
    const CHAT_LS_FULL_LIMIT = 1200000; // 与主程序 THREAD_MIRROR_LIMIT 一致

    // 不打包的 localStorage 键：只是时间戳、体积很大的可再生缓存或本机刷新记录
    const LS_SKIP_EXACT = new Set([
        'lastAutoBackupTime', 'chatTranslateCache', 'promptChunkCache', 'debugLog'
    ]);
    function shouldSkipLsKey(key) {
        if (!key || LS_SKIP_EXACT.has(key)) return true;
        if (/__(savedAt|migratedAt)$/.test(key)) return true;
        if (/^(cache|__cache|imgCache|thumbnailCache)[:_]/i.test(key)) return true;
        if (/^myswLastRefresh/.test(key)) return true;
        return false;
    }

    // 可能带 API 凭据的设置键：不导出 Key 时只对这些做脱敏，绝不碰插件参数里的 { key: 'rounds' } 之类字段
    const SETTINGS_WITH_CREDENTIALS = new Set([
        'aiChatSettings', 'featureApiSettings', 'longTermMemorySettings', 'knowledgeSettings',
        'visionSettings', 'ttsSettings', 'sttSettings', 'imageGenSettings', 'voiceLabSettings',
        'comfyuiSettings', 'codeModeSettings', 'laboratory3DSettings', 'chatTranslateSettings',
        'bootSplashSettings', 'learnTutorSettings_v1'
    ]);
    const SENSITIVE_FIELD_RE = /^(apikey|api_key|secret|secretkey|password|accesstoken|authtoken|refreshtoken|refresh_token|bearer)$/i;

    // 设置类键用主程序的 mergeImportedSettings 合并（备份未导 Key 时自动保留本机原 Key）
    const SETTINGS_MERGE_KEYS = [
        'aiChatSettings', 'longTermMemorySettings', 'knowledgeSettings', 'visionSettings',
        'ttsSettings', 'sttSettings', 'shortcutSettings', 'chatSettings', 'friendSettings',
        'featureApiSettings', 'mySWPlugins', 'mySWPluginPermissions', 'bootSplashSettings',
        'charExportSettings', 'myswAiAttrsV1'
    ];

    // 备份信息卡上用于点名常见玩法数据的键/前缀（仅用于展示「已覆盖」，实际是全量打包）
    const FEATURE_PROBES = [
        { label: 'AI 多站点配置', keys: ['apiEndpoints'] },
        { label: '围棋 / 五子棋等棋类', keys: ['boardGameSave_v1', 'boardGameSizes'] },
        { label: '森林冰火人关卡 / 工坊 / 市场', prefixes: ['icefire', 'iceFire', 'icefireMarket', 'icefireWorkshop', 'forestIcefire', 'gameFocusState'], idb: ['mySWIcefireChars'] },
        { label: '狼人杀', prefixes: ['werewolf'] },
        { label: '谁是卧底', prefixes: ['undercover'] },
        { label: '猫娘卡牌', prefixes: ['catgirl', 'catCard', 'catGirl'] },
        { label: '世界书 / 人设', keys: ['worldBooks', 'myPersonas'] },
        { label: '自定义表情', keys: ['myStickers', 'myStickerGroups'] },
        { label: '插件与权限', keys: ['mySWPlugins', 'mySWPluginPermissions'], prefixes: ['pluginData:'] },
        { label: '论坛数据', keys: ['myswForumData'], prefixes: ['forum'] },
        { label: '自由对话', keys: ['mysw.freeChat.v1'] },
        { label: '好感度 / 变量', keys: ['affinityData_v1', 'affinitySettings', 'chatVars_v1'] },
        { label: 'GAL 工坊', prefixes: ['galStudio:'], idb: ['MySW_GalLib'] },
        { label: '代码工作台 / 用户空间', keys: ['userSpaces_v1'], idb: ['MySWCodeLab', 'MySWCodeLabSnap', 'myswUserSpace'] }
    ];

    let inFlightAuto = false;
    let manualBusy = false;
    let overlayEl = null;

    function B() { return window.MySWBackupBridge || {}; }
    function toast(msg, icon) {
        try {
            const fn = B().toast;
            if (typeof fn === 'function') { fn(msg, icon); return; }
        } catch (e) { /* ignore */ }
        try { if (typeof window.showToast === 'function') window.showToast(msg, icon); } catch (e) { }
    }
    function dlg() { return window.Dlg || window.AppDialogs || null; }

    function fmtBytes(n) {
        n = Number(n) || 0;
        if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
        if (n >= 1024) return Math.round(n / 1024) + ' KB';
        return n + ' B';
    }
    function byteSize(str) {
        try { return new Blob([str]).size; } catch (e) { return String(str || '').length * 2; }
    }
    function pad2(n) { return String(n).padStart(2, '0'); }
    function fileStamp(d) {
        d = d || new Date();
        return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}_${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`;
    }
    function fmtTime(ts) {
        try { return new Date(Number(ts)).toLocaleString(); } catch (e) { return String(ts || ''); }
    }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    /* ---------------- 进度遮罩 ---------------- */

    function showProgress(title, detail) {
        if (!overlayEl) {
            overlayEl = document.createElement('div');
            overlayEl.id = 'mysw-backup-progress';
            overlayEl.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:20px;';
            overlayEl.innerHTML = '<div style="max-width:460px;width:100%;background:var(--bg-secondary,#22252e);color:var(--text-primary,#eee);border:1px solid var(--border-color,#444);border-radius:14px;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.45);text-align:center;">'
                + '<div style="font-size:2rem;margin-bottom:8px;"><i class="ri-loader-4-line" style="display:inline-block;animation:spin 1s linear infinite;"></i></div>'
                + '<div class="bkp-title" style="font-weight:700;font-size:1.05rem;"></div>'
                + '<div class="bkp-detail" style="margin-top:8px;color:#aaa;font-size:.86rem;line-height:1.6;"></div></div>';
            document.body.appendChild(overlayEl);
        }
        overlayEl.style.display = 'flex';
        const t = overlayEl.querySelector('.bkp-title');
        const d = overlayEl.querySelector('.bkp-detail');
        if (t) t.textContent = title || '正在处理备份…';
        if (d) d.textContent = detail || '';
    }
    function hideProgress() {
        if (overlayEl) overlayEl.style.display = 'none';
    }

    /* ---------------- 二进制 / Blob <-> base64（用于 IndexedDB 序列化） ---------------- */

    function u8ToB64(u8) {
        let binary = '';
        const CHUNK = 0x8000;
        for (let i = 0; i < u8.length; i += CHUNK) {
            binary += String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK));
        }
        return btoa(binary);
    }
    function b64ToU8(b64) {
        const binary = atob(b64 || '');
        const out = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
        return out;
    }

    async function encodeValue(value, excludeMedia, ancestors) {
        if (value === undefined) return { __t: 'undef' };
        if (value === null) return null;
        const type = typeof value;
        if (type === 'string') {
            if (excludeMedia && value.length > 128 && value.indexOf('data:') === 0) return '[已在导出时排除内嵌图片/媒体]';
            return value;
        }
        if (type === 'number') return Number.isFinite(value) ? value : { __t: 'num', v: String(value) };
        if (type === 'boolean') return value;
        if (type === 'bigint') return { __t: 'bigint', v: String(value) };
        if (type !== 'object') return String(value); // 函数等异常类型兜底为文本

        if (value instanceof Date) return { __t: 'date', v: value.toISOString() };
        if (ancestors.has(value)) return null; // 循环引用保护
        ancestors.add(value);
        try {
            if (typeof Blob !== 'undefined' && value instanceof Blob) {
                if (excludeMedia && value.size > 65536 && /^(image|video|audio)\//.test(value.type || '')) {
                    return { __t: 'excludedBlob', type: value.type || '', name: value.name || '' };
                }
                const buf = new Uint8Array(await value.arrayBuffer());
                return { __t: 'blob', type: value.type || '', name: value.name || '', data: u8ToB64(buf) };
            }
            if (value instanceof ArrayBuffer) {
                return { __t: 'ab', data: u8ToB64(new Uint8Array(value)) };
            }
            if (ArrayBuffer.isView(value)) {
                const u8 = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
                if (value instanceof DataView) return { __t: 'dv', data: u8ToB64(u8) };
                return { __t: 'ta', ctor: (value.constructor && value.constructor.name) || 'Uint8Array', data: u8ToB64(u8) };
            }
            if (value instanceof Map) {
                const entries = [];
                for (const [k, v] of value.entries()) entries.push([await encodeValue(k, excludeMedia, ancestors), await encodeValue(v, excludeMedia, ancestors)]);
                return { __t: 'map', v: entries };
            }
            if (value instanceof Set) {
                const items = [];
                for (const item of value.values()) items.push(await encodeValue(item, excludeMedia, ancestors));
                return { __t: 'set', v: items };
            }
            if (Array.isArray(value)) {
                const out = [];
                for (let i = 0; i < value.length; i++) out.push(await encodeValue(value[i], excludeMedia, ancestors));
                return out;
            }
            const out = {};
            for (const k of Object.keys(value)) {
                const enc = await encodeValue(value[k], excludeMedia, ancestors);
                if (enc !== undefined) out[k] = enc;
            }
            return out;
        } finally {
            ancestors.delete(value);
        }
    }

    function decodeValue(value) {
        if (value === null || value === undefined) return value;
        if (typeof value !== 'object') return value;
        if (Array.isArray(value)) return value.map(decodeValue);
        const t = value.__t;
        if (!t) {
            const out = {};
            for (const k of Object.keys(value)) out[k] = decodeValue(value[k]);
            return out;
        }
        switch (t) {
            case 'undef': return undefined;
            case 'num': return value.v === 'NaN' ? NaN : Number(value.v);
            case 'bigint': return BigInt(value.v);
            case 'date': return new Date(value.v);
            case 'blob': {
                const u8 = b64ToU8(value.data || '');
                return new Blob([u8], { type: value.type || '' });
            }
            case 'excludedBlob': return new Blob([], { type: value.type || '' });
            case 'ab': return b64ToU8(value.data || '').buffer;
            case 'dv': {
                const u8 = b64ToU8(value.data || '');
                return new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
            }
            case 'ta': {
                const u8 = b64ToU8(value.data || '');
                const Ctor = globalThis[value.ctor];
                if (typeof Ctor === 'function') {
                    try { return new Ctor(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)); } catch (e) { return u8; }
                }
                return u8;
            }
            case 'map': return new Map((value.v || []).map(pair => [decodeValue(pair[0]), decodeValue(pair[1])]));
            case 'set': return new Set((value.v || []).map(decodeValue));
            default: return value;
        }
    }

    /* ---------------- 脱敏与内嵌图片排除（localStorage 字符串值） ---------------- */

    function redactCredentials(value) {
        if (Array.isArray(value)) return value.map(redactCredentials);
        if (value && typeof value === 'object') {
            const out = {};
            for (const [k, v] of Object.entries(value)) {
                if (SENSITIVE_FIELD_RE.test(k)) continue;
                out[k] = redactCredentials(v);
            }
            return out;
        }
        return value;
    }
    function sanitizeStringsInValue(value, excludeMedia) {
        if (typeof value === 'string') {
            return (excludeMedia && value.length > 128 && value.indexOf('data:') === 0) ? '[已在导出时排除内嵌图片/媒体]' : value;
        }
        if (Array.isArray(value)) return value.map(v => sanitizeStringsInValue(v, excludeMedia));
        if (value && typeof value === 'object') {
            const out = {};
            for (const [k, v] of Object.entries(value)) out[k] = sanitizeStringsInValue(v, excludeMedia);
            return out;
        }
        return value;
    }
    function prepareLsRawForExport(key, raw, includeKeys, excludeMedia) {
        if (!raw) return raw;
        // 站点库只脱敏站点自己的 key 字段，避免误伤别的 key
        const isSiteStore = key === 'apiEndpoints';
        const isCredSettings = SETTINGS_WITH_CREDENTIALS.has(key);
        if (!includeKeys || excludeMedia || isSiteStore) {
            if (raw[0] !== '{' && raw[0] !== '[') {
                // 纯字符串里带 data:image 的兼容处理
                if (excludeMedia && raw.indexOf('data:image/') === 0) return '[已在导出时排除内嵌图片/媒体]';
                return raw;
            }
            try {
                let obj = JSON.parse(raw);
                if (!includeKeys && (isSiteStore || isCredSettings)) {
                    if (isSiteStore && obj && Array.isArray(obj.sites)) {
                        obj = { ...obj, sites: obj.sites.map(s => { const c = { ...s }; delete c.key; return c; }) };
                    } else {
                        obj = redactCredentials(obj);
                    }
                }
                obj = sanitizeStringsInValue(obj, excludeMedia);
                return JSON.stringify(obj);
            } catch (e) {
                if (excludeMedia && raw.indexOf('data:image/') !== -1) {
                    return raw.replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, '[已在导出时排除内嵌图片/媒体]');
                }
                return raw;
            }
        }
        if (excludeMedia && raw.indexOf('data:image/') !== -1) {
            return raw.replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, '[已在导出时排除内嵌图片/媒体]');
        }
        return raw;
    }

    /* ---------------- IndexedDB 遍历与回写 ---------------- */

    function listDatabaseNames() {
        return new Promise(resolve => {
            const fallback = [
                'pure_frontend_knowledge_base', 'MySW_Laboratory3D', 'MySW_ComfyUI', 'mySWBootSplash',
                'MySW_VectorMemory', 'mySWLiveRoom', 'myswUserSpace', 'mySWAvatarFrame', 'MySW_LearnTutor',
                'MySWCodeLab', 'MySWCodeLabSnap', 'MySW_GalLib', 'mySWIcefireChars', 'MySW_VoiceLab', 'myswPluginAssets', 'myswLabAds'
            ];
            try {
                if (typeof indexedDB === 'undefined') { resolve([]); return; }
                if (typeof indexedDB.databases !== 'function') { resolve(fallback); return; }
                indexedDB.databases().then(list => {
                    const names = (list || []).map(d => d && d.name).filter(Boolean);
                    // indexedDB.databases() 在部分浏览器返回不全时补上已知库（只挑存在的，openDb 会甄别新建空壳）
                    fallback.forEach(n => { if (!names.includes(n)) names.push(n); });
                    resolve(names);
                }).catch(() => resolve(fallback));
            } catch (e) { resolve(fallback); }
        });
    }

    function deleteDbQuietly(name) {
        return new Promise(resolve => {
            try {
                const req = indexedDB.deleteDatabase(name);
                req.onsuccess = () => resolve(true);
                req.onerror = () => resolve(false);
                req.onblocked = () => resolve(false);
            } catch (e) { resolve(false); }
            setTimeout(() => resolve(false), 5000);
        });
    }

    function dumpDatabase(name, excludeMedia) {
        return new Promise((resolve, reject) => {
            let db = null, created = false, finished = false;
            const finish = (err, data) => {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                try { if (db) db.close(); } catch (e) { }
                if (err) reject(err); else resolve(data);
            };
            const timer = setTimeout(() => finish(new Error('读取超时')), 90000);
            try {
                const req = indexedDB.open(name); // 不传版本，避免触发已有库的升级
                req.onupgradeneeded = () => { created = true; }; // 不建任何仓库：说明是刚被探测出来的空库
                req.onerror = () => finish(req.error || new Error('打开数据库失败'));
                req.onblocked = () => { /* 等超时兜底 */ };
                req.onsuccess = async () => {
                    db = req.result;
                    try {
                        if (created) {
                            const storeNames = Array.from(db.objectStoreNames || []);
                            try { db.close(); } catch (e) { }
                            db = null;
                            await deleteDbQuietly(name);
                            finish(null, { version: 1, stores: {}, empty: true });
                            return;
                        }
                        const storesOut = {};
                        const names = Array.from(db.objectStoreNames || []);
                        for (const storeName of names) {
                            if (finished) return;
                            const schema = { keyPath: null, autoIncrement: false, indexes: [] };
                            const rawRows = [];
                            const rows = [];
                            await new Promise((resolveStore, rejectStore) => {
                                try {
                                    const tx = db.transaction(storeName, 'readonly');
                                    const store = tx.objectStore(storeName);
                                    schema.keyPath = store.keyPath ? JSON.parse(JSON.stringify(store.keyPath)) : null;
                                    schema.autoIncrement = store.autoIncrement === true;
                                    for (const idxName of Array.from(store.indexNames || [])) {
                                        try {
                                            const idx = store.index(idxName);
                                            schema.indexes.push({
                                                name: idxName,
                                                keyPath: idx.keyPath ? JSON.parse(JSON.stringify(idx.keyPath)) : '',
                                                unique: idx.unique === true,
                                                multiEntry: idx.multiEntry === true
                                            });
                                        } catch (e) { }
                                    }
                                    // 同步收集游标数据并立刻 continue，避免事务失活
                                    const curReq = store.openCursor();
                                    curReq.onsuccess = () => {
                                        const cur = curReq.result;
                                        if (!cur) { resolveStore(); return; }
                                        rawRows.push({ k: cur.key, v: cur.value });
                                        try { cur.continue(); } catch (e) { resolveStore(); }
                                    };
                                    curReq.onerror = () => rejectStore(curReq.error || new Error('读取失败'));
                                    tx.onerror = () => rejectStore(tx.error || new Error('事务失败'));
                                    tx.onabort = () => rejectStore(new Error('事务中止'));
                                } catch (e) { rejectStore(e); }
                            });
                            for (let i = 0; i < rawRows.length; i++) {
                                rows.push({ k: rawRows[i].k, v: await encodeValue(rawRows[i].v, excludeMedia, new WeakSet()) });
                                if (i % 200 === 199) await new Promise(r => setTimeout(r, 0));
                            }
                            schema.rows = rows;
                            storesOut[storeName] = schema;
                        }
                        finish(null, { version: db.version || 1, stores: storesOut });
                    } catch (e) {
                        finish(e);
                    }
                };
            } catch (e) { finish(e); }
        });
    }

    function restoreDatabase(name, dump) {
        return new Promise(resolve => {
            const result = { name, written: 0, skipped: 0, error: '' };
            const storesData = (dump && dump.stores) || {};
            const storeNames = Object.keys(storesData);
            if (!storeNames.length) { result.skipped = 0; resolve(result); return; }
            const writeInto = (db) => {
                try {
                    const writable = storeNames.filter(sn => db.objectStoreNames.contains(sn));
                    result.skipped = storeNames.filter(sn => !db.objectStoreNames.contains(sn)).reduce((s, sn) => s + (storesData[sn].rows || []).length, 0);
                    let chain = Promise.resolve();
                    writable.forEach(sn => {
                        chain = chain.then(() => new Promise(res => {
                            try {
                                const schema = storesData[sn];
                                const rows = Array.isArray(schema.rows) ? schema.rows : [];
                                const tx = db.transaction(sn, 'readwrite');
                                const store = tx.objectStore(sn);
                                rows.forEach(row => {
                                    try {
                                        const val = decodeValue(row.v);
                                        if (schema.keyPath === null || schema.keyPath === undefined) store.put(val, row.k);
                                        else store.put(val);
                                    } catch (e) { result.skipped++; }
                                });
                                tx.oncomplete = () => { result.written += rows.length; res(); };
                                tx.onerror = () => { res(); };
                                tx.onabort = () => { res(); };
                            } catch (e) { res(); }
                        }));
                    });
                    chain.then(() => {
                        try { db.close(); } catch (e) { }
                        resolve(result);
                    });
                } catch (e) {
                    try { db.close(); } catch (e2) { }
                    result.error = e.message || String(e);
                    resolve(result);
                }
            };

            const version = Math.max(1, Number(dump.version) || 1);
            const openAttempt = (withVersion) => {
                let settled = false;
                let req = null;
                const timer = setTimeout(() => {
                    if (settled) return;
                    settled = true;
                    result.error = '打开数据库超时（可能被其它标签页占用）';
                    resolve(result);
                }, 10000);
                try { req = withVersion ? indexedDB.open(name, version) : indexedDB.open(name); }
                catch (e) { clearTimeout(timer); settled = true; result.error = e.message || String(e); resolve(result); return; }
                req.onupgradeneeded = () => {
                    const db = req.result;
                    storeNames.forEach(sn => {
                        const schema = storesData[sn];
                        try {
                            let store;
                            if (!db.objectStoreNames.contains(sn)) {
                                const opts = {};
                                if (schema.keyPath !== null && schema.keyPath !== undefined) opts.keyPath = schema.keyPath;
                                if (schema.autoIncrement) opts.autoIncrement = true;
                                store = db.createObjectStore(sn, opts);
                            } else {
                                store = req.transaction.objectStore(sn);
                            }
                            (schema.indexes || []).forEach(ix => {
                                if (!store.indexNames.contains(ix.name)) {
                                    try { store.createIndex(ix.name, ix.keyPath, { unique: !!ix.unique, multiEntry: !!ix.multiEntry }); } catch (e) { }
                                }
                            });
                        } catch (e) { }
                    });
                };
                req.onerror = () => {
                    if (settled) return;
                    clearTimeout(timer);
                    settled = true;
                    if (withVersion && req.error && req.error.name === 'VersionError') {
                        // 目标设备上已有更高版本的同名库：不降级，直接按现有结构写入
                        openAttempt(false);
                        return;
                    }
                    result.error = (req.error && req.error.message) || '打开失败';
                    resolve(result);
                };
                req.onsuccess = () => {
                    if (settled) { try { req.result.close(); } catch (e) { } return; }
                    clearTimeout(timer);
                    settled = true;
                    writeInto(req.result);
                };
            };
            openAttempt(true);
        });
    }

    /* ---------------- localStorage 快照收集 ---------------- */

    async function readMirrorRecords() {
        const bridge = B();
        if (!bridge.indexedDbGetRecord) return new Map();
        // 用游标一次性读出主镜像库，而不是逐个 getRecord（几百次异步 get 太慢）
        const out = new Map();
        await new Promise(resolve => {
            let db = null;
            try {
                const req = indexedDB.open(MIRROR_DB);
                let created = false;
                req.onupgradeneeded = () => { created = true; };
                req.onsuccess = () => {
                    db = req.result;
                    try {
                        if (created || !db.objectStoreNames.contains('keyvalue')) {
                            try { db.close(); } catch (e) { }
                            if (created) deleteDbQuietly(MIRROR_DB);
                            resolve(); return;
                        }
                        const cur = db.transaction('keyvalue', 'readonly').objectStore('keyvalue').openCursor();
                        cur.onsuccess = () => {
                            const c = cur.result;
                            if (!c) { try { db.close(); } catch (e) { } resolve(); return; }
                            const row = c.value;
                            if (row && typeof row.key === 'string') out.set(row.key, { value: String(row.value || ''), timestamp: Number(row.timestamp) || 0 });
                            try { c.continue(); } catch (e) { try { db.close(); } catch (e2) { } resolve(); }
                        };
                        cur.onerror = () => { try { db.close(); } catch (e) { } resolve(); };
                    } catch (e) { try { db.close(); } catch (e2) { } resolve(); }
                };
                req.onerror = () => resolve();
                setTimeout(resolve, 8000);
            } catch (e) { resolve(); }
        });
        return out;
    }

    function isSlimMirror(raw) {
        if (!raw || raw.indexOf('__mirrorSlim') === -1) return false;
        try { return JSON.parse(raw).__mirrorSlim === true; } catch (e) { return false; }
    }

    function readLocalStorageRaw() {
        const map = new Map();
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key === null || shouldSkipLsKey(key)) continue;
                map.set(key, localStorage.getItem(key) || '');
            }
        } catch (e) { }
        return map;
    }

    /* 收集「权威值」localStorage 快照（含 IDB 主镜像里更新的键 + 完整聊天记录 + 全部站点） */
    async function collectAuthoritativeLs(opts) {
        const includeKeys = opts.includeKeys !== false;
        const excludeMedia = !!opts.excludeMedia;
        const lsMap = readLocalStorageRaw();
        const mirror = await readMirrorRecords();
        for (const [key, rec] of mirror.entries()) {
            if (shouldSkipLsKey(key)) continue;
            if (!lsMap.has(key)) { lsMap.set(key, rec.value); continue; }
            if (key === CHAT_KEY) continue; // 聊天记录后面单独用内存完整版
            if (rec.timestamp > (Number(localStorage.getItem(key + '__savedAt')) || 0)) lsMap.set(key, rec.value);
        }

        // 聊天记录：内存 threadManager 是用户此刻看到的全部消息，最权威
        const tmGetter = B().getThreadManager;
        if (typeof tmGetter === 'function') {
            try { lsMap.set(CHAT_KEY, JSON.stringify(tmGetter() || {})); } catch (e) { }
        }
        // 多站点：从 EndpointStore 读规范化后的完整站点库，保证多站点一个不丢
        if (window.EndpointStore && typeof window.EndpointStore.read === 'function') {
            try { lsMap.set('apiEndpoints', JSON.stringify(window.EndpointStore.read())); } catch (e) { }
        }

        const lsSnapshot = {};
        for (const [key, raw] of lsMap.entries()) {
            lsSnapshot[key] = prepareLsRawForExport(key, raw, includeKeys, excludeMedia);
        }
        return lsSnapshot;
    }

    function parseJsonSafe(raw, fallback) {
        if (raw === undefined || raw === null || raw === '') return fallback;
        try { return JSON.parse(raw); } catch (e) { return fallback; }
    }

    /* 构建完整 v3 备份对象 */
    async function buildFullSnapshot(opts, onProgress) {
        opts = opts || {};
        const includeKeys = opts.includeKeys === true;
        const excludeMedia = opts.excludeMedia === true;
        if (onProgress) onProgress('正在打包本地存储（设置、多站点、聊天、角色、游戏存档…）');
        const lsSnapshot = await collectAuthoritativeLs({ includeKeys, excludeMedia });

        let idbSnapshot = {};
        const idbWarnings = [];
        const skippedDbs = [];
        if (opts.includeIdb !== false) {
            const allNames = await listDatabaseNames();
            const names = allNames.filter(n => n !== MIRROR_DB && n !== AUTO_DB);
            let idx = 0;
            for (const name of names) {
                idx++;
                if (opts.skipVectors && (name === 'pure_frontend_knowledge_base' || name === 'MySW_VectorMemory')) {
                    skippedDbs.push(name);
                    continue;
                }
                if (onProgress) onProgress(`正在打包 IndexedDB（${idx}/${names.length}：${name}）`);
                try {
                    const dumped = await dumpDatabase(name, excludeMedia);
                    if (!dumped.empty && Object.keys(dumped.stores || {}).length) idbSnapshot[name] = dumped;
                } catch (e) {
                    idbWarnings.push(`${name}：${(e && e.message) || e}`);
                }
            }
        }

        // 兼容字段（v2 结构）：老版本导入或只看字段的工具也能读到核心数据
        const ls = (key, fallback) => parseJsonSafe(lsSnapshot[key], fallback);
        const allChatRecords = {};
        const tmObj = ls(CHAT_KEY, {}) || {};
        Object.keys(tmObj).forEach(fid => {
            if (!tmObj[fid] || typeof tmObj[fid] !== 'object') return;
            const bag = tmObj[fid];
            allChatRecords[fid] = {
                threads: (Array.isArray(bag.threads) ? bag.threads : []).map(t => ({ ...t, messages: t.messages || [] })),
                currentThreadId: bag.currentThreadId,
                longTermMemory: bag.longTermMemory || []
            };
        });
        let sitesCount = 0;
        try { sitesCount = (ls('apiEndpoints', {}).sites || []).length; } catch (e) { }

        const fullData = {
            version: VERSION,
            exportType: 'full',
            exportKind: opts.kind || 'manual',
            exportDate: new Date().toISOString(),
            securityNote: `${includeKeys ? '用户已选择导出 API Key，请妥善保管此备份文件。' : 'API 密钥及其他敏感凭据已从导出文件中省略。'}${excludeMedia ? ' 本次导出已排除内嵌图片 DataURL 媒体。' : ''}`,
            includeApiKeys: includeKeys,
            excludeMedia,
            skippedDbs,
            idbWarnings,

            // 兼容 v2 顶层字段
            aiChatSettings: ls('aiChatSettings', null),
            apiEndpoints: ls('apiEndpoints', null),
            longTermMemorySettings: ls('longTermMemorySettings', null),
            knowledgeSettings: ls('knowledgeSettings', null),
            visionSettings: ls('visionSettings', null),
            ttsSettings: ls('ttsSettings', null),
            sttSettings: ls('sttSettings', null),
            shortcutSettings: ls('shortcutSettings', null),
            chatSettings: ls('chatSettings', null),
            friendSettings: ls('friendSettings', null),
            featureApiSettings: ls('featureApiSettings', null),
            mySWPlugins: Array.isArray(ls('mySWPlugins', null)) ? ls('mySWPlugins', []) : null,
            mySWPluginPermissions: ls('mySWPluginPermissions', null),
            bootSplashSettings: ls('bootSplashSettings', null),
            charExportSettings: ls('charExportSettings', null),
            aiAttributes: ls('myswAiAttrsV1', null),
            customFriendsData: ls('customFriendsData', null),
            groupManager: ls('groupManager_v1', null),
            myUserName: typeof lsSnapshot.myUserName === 'string' ? lsSnapshot.myUserName : (localStorage.getItem('myUserName') || ''),
            isMobileView: lsSnapshot.isMobileView || localStorage.getItem('isMobileView') || 'false',
            userAvatar: lsSnapshot.userAvatar || null,
            allChatRecords,
            currentFriendId: (window.getCurrentFriendId?.() || null),
            currentThreadId: (() => { try { return tmObj[window.getCurrentFriendId?.() || '']?.currentThreadId || null; } catch (e) { return null; } })(),

            // v3 全量快照
            lsSnapshot,
            idbSnapshot,
            stats: {
                lsKeys: Object.keys(lsSnapshot).length,
                idbDatabases: Object.keys(idbSnapshot).length,
                sitesCount
            }
        };
        return fullData;
    }

    /* 用于本机自动备份的轻量快照（只存全量 localStorage，含完整聊天记录与站点 Key，不下载） */
    async function buildAutoSnapshotData() {
        const lsSnapshot = await collectAuthoritativeLs({ includeKeys: true, excludeMedia: false });
        return {
            version: VERSION,
            exportType: 'full',
            exportKind: 'auto',
            exportDate: new Date().toISOString(),
            includeApiKeys: true,
            autoSnapshot: true,
            lsSnapshot,
            stats: { lsKeys: Object.keys(lsSnapshot).length }
        };
    }

    /* ---------------- 触发下载 ---------------- */

    function downloadJsonObject(obj, filename) {
        const text = JSON.stringify(obj);
        const blob = new Blob([text], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        return text.length;
    }

    /* ---------------- 本机自动备份存储（MySW_AutoBackup） ---------------- */

    function openAutoDb() {
        return new Promise((resolve, reject) => {
            let req;
            try { req = indexedDB.open(AUTO_DB, 1); } catch (e) { reject(e); return; }
            const timer = setTimeout(() => reject(new Error('自动备份库打开超时')), 10000);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(AUTO_STORE)) {
                    const s = db.createObjectStore(AUTO_STORE, { keyPath: 'id' });
                    s.createIndex('createdAt', 'createdAt', { unique: false });
                }
            };
            req.onsuccess = () => { clearTimeout(timer); resolve(req.result); };
            req.onerror = () => { clearTimeout(timer); reject(req.error || new Error('打开自动备份库失败')); };
            req.onblocked = () => { clearTimeout(timer); reject(new Error('自动备份库被其它页面占用')); };
        });
    }

    async function listAutoSnapshots() {
        let db;
        try { db = await openAutoDb(); } catch (e) { return []; }
        return new Promise(resolve => {
            try {
                const req = db.transaction(AUTO_STORE, 'readonly').objectStore(AUTO_STORE).getAll();
                req.onsuccess = () => {
                    try { db.close(); } catch (e) { }
                    const list = (req.result || []).filter(Boolean);
                    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
                    resolve(list);
                };
                req.onerror = () => { try { db.close(); } catch (e) { } resolve([]); };
            } catch (e) { try { db.close(); } catch (e2) { } resolve([]); }
        });
    }

    async function deleteAutoSnapshot(id) {
        let db;
        try { db = await openAutoDb(); } catch (e) { return false; }
        return new Promise(resolve => {
            try {
                const tx = db.transaction(AUTO_STORE, 'readwrite');
                tx.objectStore(AUTO_STORE).delete(id);
                tx.oncomplete = () => { try { db.close(); } catch (e) { } resolve(true); };
                tx.onerror = () => { try { db.close(); } catch (e) { } resolve(false); };
            } catch (e) { try { db.close(); } catch (e2) { } resolve(false); }
        });
    }

    async function pruneAutoSnapshots() {
        const list = await listAutoSnapshots();
        const normal = list.filter(x => x.kind !== 'preImport');
        const pre = list.filter(x => x.kind === 'preImport');
        const toDelete = [...normal.slice(AUTO_KEEP_NORMAL), ...pre.slice(AUTO_KEEP_PREIMPORT)];
        for (const item of toDelete) await deleteAutoSnapshot(item.id);
    }

    async function putAutoSnapshotRecord(record) {
        const writeOnce = () => new Promise(async (resolve, reject) => {
            let db;
            try { db = await openAutoDb(); } catch (e) { reject(e); return; }
            try {
                const tx = db.transaction(AUTO_STORE, 'readwrite');
                tx.objectStore(AUTO_STORE).put(record);
                tx.oncomplete = () => { try { db.close(); } catch (e) { } resolve(true); };
                tx.onerror = () => { const err = tx.error; try { db.close(); } catch (e) { } reject(err || new Error('写入失败')); };
                tx.onabort = () => { try { db.close(); } catch (e) { } reject(new Error('写入中止')); };
            } catch (e) { try { db.close(); } catch (e2) { } reject(e); }
        });
        try {
            await writeOnce();
        } catch (e) {
            // 配额不足：先删掉最旧的一份再试一次
            const list = await listAutoSnapshots();
            const victim = list[list.length - 1];
            if (victim) { await deleteAutoSnapshot(victim.id); await writeOnce(); }
            else throw e;
        }
        await pruneAutoSnapshots();
    }

    function isAutoEnabled() {
        if (typeof B().isAutoBackupEnabled === 'function') return B().isAutoBackupEnabled();
        return localStorage.getItem('autoBackupEnabled') !== 'false';
    }
    function getAutoIntervalMs() {
        const min = typeof B().getAutoBackupIntervalMinutes === 'function' ? B().getAutoBackupIntervalMinutes() : (Number(localStorage.getItem('autoBackupIntervalMinutes')) || 30);
        return Math.max(1, Number(min) || 30) * 60 * 1000;
    }

    /* 执行一次自动备份：写本机备份槽，不弹窗不下载 */
    async function runAutoBackup(reason, opts) {
        opts = opts || {};
        const forced = opts.force === true;
        if (!forced && !isAutoEnabled()) return false;
        if (window.__myswImportingBackup) return false;
        if (inFlightAuto) return false;
        inFlightAuto = true;
        try {
            const data = await buildAutoSnapshotData();
            const raw = JSON.stringify(data);
            const record = {
                id: 'abk_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                createdAt: Date.now(),
                kind: opts.kind || 'normal',
                reason: reason || '自动备份',
                size: byteSize(raw),
                raw
            };
            await putAutoSnapshotRecord(record);
            try { B().setLocalStorageSafely('lastAutoBackupTime', String(Date.now()), '自动备份时间', { silent: true }); } catch (e) { }
            refreshAutoBackupUi();
            if (opts.toastOnDone) toast('自动备份已保存到本机备份库', 'ri-shield-check-line');
            return true;
        } catch (e) {
            console.warn('[自动备份] 失败:', e);
            if (opts.toastOnDone) toast('自动备份失败：' + ((e && e.message) || '存储空间不足'), 'ri-error-warning-line');
            return false;
        } finally {
            inFlightAuto = false;
        }
    }

    function startAutoBackupScheduler() {
        // 页面打开期间按间隔定时检查（不靠关闭页面触发下载，浏览器也不会拦）
        setInterval(() => {
            if (document.hidden || window.__myswImportingBackup) return;
            if (!isAutoEnabled()) return;
            const last = Number(localStorage.getItem('lastAutoBackupTime')) || 0;
            if (Date.now() - last >= getAutoIntervalMs()) runAutoBackup('定时自动备份');
        }, 60 * 1000);

        // 切到后台 / 关闭前补存一次：页面隐藏时 IDB 事务仍能正常落盘，且不触发下载
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'hidden') return;
            if (!isAutoEnabled()) return;
            const last = Number(localStorage.getItem('lastAutoBackupTime')) || 0;
            if (Date.now() - last >= getAutoIntervalMs()) runAutoBackup('页面切到后台');
        });
        window.addEventListener('beforeunload', () => {
            if (window.__myswSkipAutoBackup || window.__myswImportingBackup) return;
            if (!isAutoEnabled()) return;
            const last = Number(localStorage.getItem('lastAutoBackupTime')) || 0;
            if (Date.now() - last >= getAutoIntervalMs()) runAutoBackup('页面关闭前');
        });

        // 启动后：若从未成功自动备份过，20 秒后先存一份兜底
        setTimeout(() => {
            if (!isAutoEnabled() || document.hidden) return;
            const last = Number(localStorage.getItem('lastAutoBackupTime')) || 0;
            if (!last) runAutoBackup('初始自动备份');
        }, 20000);
    }

    /* ---------------- 手动导出 / 导入 ---------------- */

    async function exportFullData(options) {
        options = options || {};
        const silent = options.silent === true;
        if (manualBusy) return;
        manualBusy = true;
        try {
            if (!silent) {
                const lsNow = readLocalStorageRaw();
                let lsBytes = 0;
                lsNow.forEach(v => { lsBytes += v.length; });
                const sites = parseJsonSafe(lsNow.get('apiEndpoints'), {}) || {};
                const sitesCount = Array.isArray(sites.sites) ? sites.sites.length : 0;
                const includeKeys = B().shouldExportApiKeys ? !!B().shouldExportApiKeys() : (document.getElementById('export-api-keys-enabled')?.checked === true);

                let pick = 'full';
                const D = dlg();
                if (D && D.choice) {
                    pick = await D.choice({
                        title: '导出完整数据备份',
                        message: `将全量打包：${lsNow.size} 个本地存储项（约 ${fmtBytes(lsBytes)}，含 ${sitesCount} 个 AI 站点、全部聊天记录、角色、群聊、世界书、表情、插件、各类游戏存档、论坛、自由对话等）`
                            + `\n以及全部独立 IndexedDB 数据库（GAL 作品、知识库、代码工作台、模型/图片素材等）。`
                            + `\nAPI Key：${includeKeys ? '包含（请妥善保管文件）' : '不包含（可在上方勾选后重新导出）'}`,
                        icon: 'ri-database-2-line',
                        buttons: [
                            { label: '完整导出（全部数据）', value: 'full', icon: 'ri-download-line', primary: true },
                            { label: '排除内嵌图片，体积小', value: 'excludeMedia', icon: 'ri-file-line' },
                            { label: '不含向量库（可重建）', value: 'noVectors', icon: 'ri-file-zip-line' }
                        ],
                        cancelText: '暂不导出'
                    });
                    if (!pick) { manualBusy = false; return; }
                }

                showProgress('正在导出完整数据…', '正在收集本地存储与 IndexedDB，数据量大时请稍候');
                await new Promise(r => setTimeout(r, 60));
                const excludeMedia = pick === 'excludeMedia';
                const skipVectors = pick === 'noVectors';
                const fullData = await buildFullSnapshot({ includeKeys, excludeMedia, skipVectors, kind: 'manual' }, (text) => showProgress('正在导出完整数据…', text));
                const stamp = fileStamp();
                const bytes = downloadJsonObject(fullData, `MySW_完整备份_${stamp}.json`);
                hideProgress();
                const st = fullData.stats || {};
                toast(`完整数据已导出（${st.lsKeys || 0} 项存储 + ${st.idbDatabases || 0} 个数据库，约 ${fmtBytes(bytes)}）`, 'ri-download-line');
            } else {
                // 兼容 silent 参数：只走本机自动备份，不再偷偷触发浏览器下载
                await runAutoBackup('自动备份', { force: false });
            }
        } catch (e) {
            console.error('[导出完整数据] 失败:', e);
            hideProgress();
            toast('导出失败：' + ((e && e.message) || e), 'ri-error-warning-line');
        } finally {
            manualBusy = false;
            hideProgress();
        }
    }

    /* 合并多站点：按 id / 地址匹配；备份没带 Key 时保留本机已有 Key；本机额外站点保留 */
    function mergeApiEndpoints(importedData) {
        if (!importedData || !Array.isArray(importedData.sites)) return;
        const store = window.EndpointStore;
        if (!store || typeof store.save !== 'function') return;
        const local = store.read();
        const matchedLocalIds = new Set();
        const merged = [];
        for (const rawSite of importedData.sites) {
            if (!rawSite || typeof rawSite !== 'object') continue;
            let match = local.sites.find(s => !matchedLocalIds.has(s.id) && s.id === rawSite.id);
            if (!match) {
                match = local.sites.find(s => !matchedLocalIds.has(s.id) && s.url && rawSite.url && s.url === rawSite.url);
            }
            if (match) {
                matchedLocalIds.add(match.id);
                merged.push({
                    ...match,
                    ...rawSite,
                    id: match.id,
                    key: rawSite.key ? rawSite.key : (match.key || '')
                });
            } else {
                merged.push({ ...rawSite });
            }
        }
        for (const s of local.sites) if (!matchedLocalIds.has(s.id)) merged.push(s);
        const activeSiteId = importedData.activeSiteId || local.activeSiteId || '';
        store.save({ sites: merged, activeSiteId, rotation: importedData.rotation === true });
    }

    async function writeMirror(key, value) {
        const bridge = B();
        try {
            if (bridge.indexedDbSetItem) await bridge.indexedDbSetItem(key, value);
        } catch (e) { }
    }

    function writeLsSafe(key, value) {
        const bridge = B();
        if (bridge.setLocalStorageSafely) return bridge.setLocalStorageSafely(key, value, '备份恢复', { silent: true, skipIdb: true });
        try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
    }

    async function writeFullChatPayload(obj) {
        const raw = typeof obj === 'string' ? obj : JSON.stringify(obj || {});
        // 完整版必须先落 IndexedDB（启动首选来源），localStorage 只放全量或瘦身镜像
        await writeMirror(CHAT_KEY, raw);
        let lsValue = raw;
        if (raw.length > CHAT_LS_FULL_LIMIT && typeof window.__myswSlimThreadPayload === 'function') {
            lsValue = window.__myswSlimThreadPayload(raw, 10);
        }
        const ok = writeLsSafe(CHAT_KEY, lsValue);
        // 抬高 messageSeq，避免恢复后新消息撞上旧消息 id
        try {
            const curSeq = Number(localStorage.getItem('messageSeq')) || 0;
            const parsed = JSON.parse(raw);
            let maxId = curSeq;
            Object.values(parsed || {}).forEach(bag => (bag?.threads || []).forEach(t => (t?.messages || []).forEach(m => {
                const id = Number(m?.id);
                if (Number.isFinite(id) && id > maxId) maxId = id;
            })));
            if (maxId > curSeq) writeLsSafe('messageSeq', String(maxId));
        } catch (e) { }
        return ok;
    }

    function threadMsgIds(t) {
        const set = new Set();
        (t?.messages || []).forEach(m => { if (m && m.id !== undefined && m.id !== null) set.add(String(m.id)); });
        return set;
    }

    function mergeThreadsBag(localBag, backupBag, mode) {
        localBag = localBag && typeof localBag === 'object' ? localBag : {};
        backupBag = backupBag && typeof backupBag === 'object' ? backupBag : {};
        if (mode === 'replace') {
            // 覆盖：备份里的这个角色的线程完整替换本机该角色的线程（保留全部线程字段），其它角色不动
            return {
                ...localBag,
                ...backupBag,
                threads: Array.isArray(backupBag.threads) ? backupBag.threads.map(t => ({ ...t, messages: t.messages || [] })) : [],
                currentThreadId: backupBag.currentThreadId || (backupBag.threads?.[0]?.id ?? localBag.currentThreadId),
                longTermMemory: backupBag.longTermMemory || localBag.longTermMemory || []
            };
        }
        // 合并：同 id 且消息高度重合视为同一段对话，取消息多的一份；id 撞了但内容无关则两边都保留
        const threads = (Array.isArray(localBag.threads) ? localBag.threads : []).map(t => ({ ...t }));
        let maxNumericId = 0;
        threads.forEach(t => { const n = Number(t.id); if (Number.isFinite(n) && n > maxNumericId) maxNumericId = n; });
        for (const bt of (Array.isArray(backupBag.threads) ? backupBag.threads : [])) {
            if (!bt || typeof bt !== 'object') continue;
            let idx = threads.findIndex(t => String(t.id) === String(bt.id));
            if (idx === -1) {
                // 同 id 不存在但撞了已有非数字 id 的情况忽略；直接放
                threads.push({ ...bt, messages: bt.messages || [] });
                continue;
            }
            const lt = threads[idx];
            const aIds = threadMsgIds(lt), bIds = threadMsgIds(bt);
            let overlap = 0;
            bIds.forEach(id => { if (aIds.has(id)) overlap++; });
            const smaller = Math.min(aIds.size, bIds.size);
            const sameConversation = (smaller === 0 && (lt.messages || []).length === 0 && (bt.messages || []).length === 0)
                || (smaller > 0 && overlap / smaller >= 0.5);
            if (sameConversation) {
                if ((bt.messages || []).length > (lt.messages || []).length) threads[idx] = { ...bt, messages: bt.messages || [] };
            } else {
                maxNumericId += 1;
                threads.push({ ...bt, id: maxNumericId, name: (bt.name || '对话') + '（导入）', messages: bt.messages || [] });
            }
        }
        // 长期记忆按 id / 内容去重合并
        const memMap = new Map();
        for (const m of (localBag.longTermMemory || [])) memMap.set(m && typeof m === 'object' && m.id ? 'id:' + m.id : JSON.stringify(m), m);
        for (const m of (backupBag.longTermMemory || [])) memMap.set(m && typeof m === 'object' && m.id ? 'id:' + m.id : JSON.stringify(m), m);
        return {
            ...localBag,
            threads,
            currentThreadId: localBag.currentThreadId || backupBag.currentThreadId,
            longTermMemory: [...memMap.values()]
        };
    }

    async function restoreFullData(fullData, opts) {
        opts = opts || {};
        const mode = opts.mode === 'replace' ? 'replace' : 'merge';
        window.__myswImportingBackup = true;
        window.__myswSkipAutoBackup = true;
        const failedLs = [];
        const lsSnap = fullData.lsSnapshot && typeof fullData.lsSnapshot === 'object' ? fullData.lsSnapshot : null;

        try {
            if (lsSnap) {
                // 1) 设置类：走 mergeImportedSettings（保留本机 Key 等敏感项），随后对齐 IDB 镜像
                showProgress('正在导入备份…', '正在恢复设置与凭据');
                const skipDirect = new Set([CHAT_KEY, 'apiEndpoints', ...SETTINGS_MERGE_KEYS]);
                for (const key of SETTINGS_MERGE_KEYS) {
                    if (!Object.prototype.hasOwnProperty.call(lsSnap, key)) continue;
                    const parsed = parseJsonSafe(lsSnap[key], undefined);
                    if (parsed === undefined) continue;
                    try {
                        B().mergeImportedSettings?.(key, parsed);
                        const cur = localStorage.getItem(key);
                        if (cur !== null) await writeMirror(key, cur);
                    } catch (e) { failedLs.push(key); }
                }

                // 2) 多站点库：合并站点，保留本机已有 Key
                if (Object.prototype.hasOwnProperty.call(lsSnap, 'apiEndpoints')) {
                    const importedSites = parseJsonSafe(lsSnap.apiEndpoints, null);
                    if (importedSites) mergeApiEndpoints(importedSites);
                    await writeMirror('apiEndpoints', localStorage.getItem('apiEndpoints') || '');
                    if (window.EndpointStore) {
                        const mainCur = localStorage.getItem('aiChatSettings');
                        if (mainCur) await writeMirror('aiChatSettings', mainCur);
                    }
                    try { window.EndpointUI?.refresh?.(); } catch (e) { }
                }

                // 3) 其余全部 localStorage 键：原样写入（含游戏存档、世界书、表情、插件参数、论坛等）
                const entries = Object.entries(lsSnap).filter(([key]) => !skipDirect.has(key));
                showProgress('正在导入备份…', `正在写入 ${entries.length} 个本地存储项`);
                for (let i = 0; i < entries.length; i++) {
                    const [key, value] = entries[i];
                    const ok = writeLsSafe(key, String(value ?? ''));
                    if (!ok) failedLs.push(key);
                    await writeMirror(key, String(value ?? ''));
                    if (i % 25 === 24) showProgress('正在导入备份…', `正在写入本地存储（${i + 1}/${entries.length}）`);
                }

                // 4) 聊天记录：除非用户选保留本机对话，否则按模式合并或覆盖
                if (Object.prototype.hasOwnProperty.call(lsSnap, CHAT_KEY) && !opts.keepLocalChats) {
                    showProgress('正在导入备份…', '正在恢复全部聊天记录与长期记忆');
                    const backupTm = parseJsonSafe(lsSnap[CHAT_KEY], {});
                    const currentTm = typeof B().getThreadManager === 'function' ? (B().getThreadManager() || {}) : (parseJsonSafe(localStorage.getItem(CHAT_KEY), {}) || {});
                    const out = { ...currentTm };
                    Object.keys(backupTm || {}).forEach(fid => {
                        // 不再跳过「本机暂时没有的 friendId」，一个都不丢
                        out[fid] = mergeThreadsBag(currentTm[fid], backupTm[fid], mode === 'replace' ? 'replace' : 'merge');
                    });
                    await writeFullChatPayload(out);
                }

                // 5) 独立 IndexedDB 数据库
                const idb = fullData.idbSnapshot && typeof fullData.idbSnapshot === 'object' ? fullData.idbSnapshot : {};
                const dbNames = Object.keys(idb);
                let writtenRows = 0;
                const idbErrors = [];
                for (let i = 0; i < dbNames.length; i++) {
                    showProgress('正在导入备份…', `正在恢复附加数据库（${i + 1}/${dbNames.length}：${dbNames[i]}）`);
                    const r = await restoreDatabase(dbNames[i], idb[dbNames[i]]);
                    writtenRows += r.written;
                    if (r.error) idbErrors.push(`${dbNames[i]}：${r.error}`);
                }

                // 安全校验用的摘要数据
                fullData.__importSummary = { failedLs, writtenRows, idbErrors, lsCount: entries.length, dbCount: dbNames.length };
            } else {
                // 旧版 v2 备份兼容导入
                await importLegacyBackup(fullData, { mode, keepLocalChats: !!opts.keepLocalChats });
            }
            return fullData.__importSummary || { ok: true };
        } finally {
            hideProgress();
        }
    }

    async function importLegacyBackup(fullData, opts) {
        const mode = opts.mode || 'merge';
        const failedLs = [];
        const safeSet = (k, v) => { if (!writeLsSafe(k, v)) failedLs.push(k); };

        for (const key of SETTINGS_MERGE_KEYS) {
            if (fullData[key]) { try { B().mergeImportedSettings?.(key, fullData[key]); await writeMirror(key, localStorage.getItem(key) || ''); } catch (e) { failedLs.push(key); } }
        }
        if (fullData.apiEndpoints) mergeApiEndpoints(fullData.apiEndpoints);
        if (fullData.groupManager) safeSet('groupManager_v1', JSON.stringify(fullData.groupManager));
        if (fullData.customFriendsData) safeSet('customFriendsData', JSON.stringify(fullData.customFriendsData));
        if (fullData.myUserName) safeSet('myUserName', fullData.myUserName);
        if (fullData.isMobileView) safeSet('isMobileView', fullData.isMobileView);
        if (fullData.userAvatar) safeSet('userAvatar', fullData.userAvatar);
        if (fullData.aiAttributes) { B().mergeImportedSettings?.('myswAiAttrsV1', fullData.aiAttributes); }

        // 旧 allChatRecords：保留完整线程字段，且不再跳过未知 friendId
        if (fullData.allChatRecords && !opts.keepLocalChats) {
            showProgress('正在导入备份…', '正在恢复聊天记录');
            const currentTm = typeof B().getThreadManager === 'function' ? (B().getThreadManager() || {}) : {};
            const out = { ...currentTm };
            Object.keys(fullData.allChatRecords).forEach(fid => {
                const fr = fullData.allChatRecords[fid];
                if (!fr || !Array.isArray(fr.threads)) return;
                const backupBag = {
                    threads: fr.threads.map(t => ({ ...t, id: t.id, name: t.name, messages: t.messages || [] })),
                    currentThreadId: fr.currentThreadId,
                    longTermMemory: fr.longTermMemory || []
                };
                out[fid] = mergeThreadsBag(currentTm[fid], backupBag, mode);
            });
            await writeFullChatPayload(out);
        }
        for (const key of ['aiChatSettings', 'apiEndpoints', ...SETTINGS_MERGE_KEYS]) {
            const v = localStorage.getItem(key);
            if (v !== null) await writeMirror(key, v);
        }
        try { window.EndpointStore?.adoptMainSettings?.(); window.EndpointUI?.refresh?.(); } catch (e) { }
        await writeMirror('aiChatSettings', localStorage.getItem('aiChatSettings') || '');
        fullData.__importSummary = { failedLs, legacy: true };
    }

    async function importObjectInteractive(fullData, sourceLabel, uiOpts) {
        uiOpts = uiOpts || {};
        const D = dlg();
        const isV3 = !!(fullData && fullData.lsSnapshot && typeof fullData.lsSnapshot === 'object');
        const lsCount = isV3 ? Object.keys(fullData.lsSnapshot).length : Object.keys(fullData).length - 2;
        const dbCount = fullData.idbSnapshot ? Object.keys(fullData.idbSnapshot).length : 0;
        let sitesCount = 0;
        try {
            const ep = fullData.apiEndpoints || parseJsonSafe(fullData.lsSnapshot?.apiEndpoints, {});
            sitesCount = Array.isArray(ep?.sites) ? ep.sites.length : 0;
        } catch (e) { }
        const hasKey = fullData.includeApiKeys === true || (!isV3 && /已选择导出 API Key/.test(fullData.securityNote || ''));

        let modePick = 'merge';
        if (D && D.choice) {
            modePick = await D.choice({
                title: uiOpts.title || '确认导入完整备份',
                message: `来源：${sourceLabel || '备份文件'}（格式 v${fullData.version || '旧'}）\n`
                    + `包含：${lsCount} 项本地存储${isV3 ? `、${dbCount} 个附加 IndexedDB 库` : ''}、${sitesCount} 个 AI 站点${hasKey ? '，含 API Key' : '（未含 API Key，本机已有 Key 会保留）'}。\n`
                    + '导入前会自动在本机备份库里留一份当前数据的安全快照。导入完成后页面会立即刷新生效。',
                icon: 'ri-upload-2-line',
                buttons: [
                    { label: '合并导入（推荐）', value: 'merge', icon: 'ri-merge-cells-horizontal', primary: true },
                    { label: '覆盖恢复备份对话', value: 'replace', icon: 'ri-refresh-2-line' },
                    { label: '仅恢复其它数据（不动聊天）', value: 'keepChats', icon: 'ri-shield-check-line' }
                ],
                cancelText: '取消导入'
            });
            if (!modePick) { toast('已取消导入', 'ri-close-line'); return; }
        }

        try {
            // 导入前留一份本机安全快照（不勾选自动备份也执行，这是导入保护）
            showProgress('正在做导入前安全快照…', '若结果不满意，可在自动备份列表里一键退回');
            await runAutoBackup('导入前自动留存', { force: true, kind: 'preImport' });
        } catch (e) { }

        try {
            await restoreFullData(fullData, {
                mode: modePick === 'replace' ? 'replace' : 'merge',
                keepLocalChats: modePick === 'keepChats'
            });
        } catch (err) {
            window.__myswImportingBackup = false;
            window.__myswSkipAutoBackup = false;
            hideProgress();
            console.error('[备份导入] 失败:', err);
            toast('导入失败：' + ((err && err.message) || err), 'ri-error-warning-line');
            return;
        }

        refreshAutoBackupUi();
        const summary = fullData.__importSummary || {};
        const failedCount = (summary.failedLs || []).length;
        const errCount = (summary.idbErrors || []).length;
        const msg = failedCount || errCount
            ? `备份已恢复，但有 ${failedCount} 项本地存储写入失败（可能是浏览器 localStorage 配额已满），${errCount} 个数据库报错。正在刷新…`
            : `数据已恢复完成，正在刷新页面以应用全部更改…`;

        // 强制刷新：避免旧内存状态（groupManager / threadManager 等）把刚恢复的存储覆盖回去
        showProgress('导入完成，正在刷新…', msg);
        setTimeout(() => {
            window.__myswSkipAutoBackup = true;
            location.reload();
        }, 1200);
    }

    function importFile(file) {
        if (!file) return;
        if (manualBusy) { toast('正在处理上一次导入/导出，请稍候', 'ri-time-line'); return; }
        manualBusy = true;
        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                showProgress('正在读取备份文件…', file.name);
                const fullData = JSON.parse(event.target.result);
                hideProgress();
                if (!fullData || !fullData.version || fullData.exportType !== 'full') {
                    throw new Error('文件格式不正确，这不是一个完整数据备份文件。');
                }
                manualBusy = false;
                await importObjectInteractive(fullData, file.name);
            } catch (err) {
                hideProgress();
                manualBusy = false;
                toast('导入失败：' + (err.message || err), 'ri-error-warning-line');
                console.error('导入错误:', err);
            }
        };
        reader.onerror = () => { manualBusy = false; hideProgress(); toast('读取文件失败', 'ri-error-warning-line'); };
        reader.readAsText(file);
    }

    /* ---------------- 设置面板：自动备份列表与覆盖范围展示 ---------------- */

    async function refreshAutoBackupUi() {
        const statusEl = document.getElementById('auto-backup-status');
        const listEl = document.getElementById('auto-backup-list');
        if (!statusEl && !listEl) return;
        const list = await listAutoSnapshots();
        if (statusEl) {
            const last = Number(localStorage.getItem('lastAutoBackupTime')) || 0;
            const totalBytes = list.reduce((s, x) => s + (x.size || 0), 0);
            const enabled = isAutoEnabled();
            statusEl.textContent = `${enabled ? '已开启' : '已关闭'} · 本机已存 ${list.length} 份快照（共 ${fmtBytes(totalBytes)}）`
                + (last ? ` · 上次成功自动备份：${fmtTime(last)}` : ' · 尚未生成第一份快照（开启后约 20 秒自动补存，或点下方按钮立即备份）');
        }
        if (!listEl) return;
        if (!list.length) {
            listEl.innerHTML = '<div style="padding:10px;color:#888;font-size:.85rem;">暂无自动备份快照。开启自动备份或点「立即备份一次」后，快照会保存在浏览器内部，不会丢进下载目录。</div>';
            return;
        }
        listEl.innerHTML = list.map(item => `<div class="bkp-snap-row" data-id="${esc(item.id)}">
            <div class="bkp-snap-meta"><strong>${esc(fmtTime(item.createdAt))}</strong><span>${esc(item.reason || '自动备份')}${item.kind === 'preImport' && String(item.reason || '').indexOf('导入前') === -1 ? ' · 导入前安全留存' : ''} · ${fmtBytes(item.size || 0)}</span></div>
            <div class="bkp-snap-actions">
                <button type="button" data-bkp-act="restore" class="btn btn-outline" title="把这份快照恢复到本机">恢复</button>
                <button type="button" data-bkp-act="download" class="btn btn-outline" title="下载为 JSON 备份文件（按上方密钥开关决定是否带 Key）">下载</button>
                <button type="button" data-bkp-act="delete" class="btn btn-outline" title="删除这份快照">删除</button>
            </div>
        </div>`).join('');
    }

    async function refreshCoverageUi() {
        const el = document.getElementById('full-backup-coverage');
        if (!el) return;
        const rawMap = readLocalStorageRaw();
        const sites = parseJsonSafe(rawMap.get('apiEndpoints'), {}) || {};
        const sitesCount = Array.isArray(sites.sites) ? sites.sites.length : 0;
        const tm = rawMap.get(CHAT_KEY);
        let msgCount = 0;
        try {
            const tmObj = JSON.parse(tm || '{}');
            Object.values(tmObj || {}).forEach(b => (b?.threads || []).forEach(t => { msgCount += (t?.messages || []).length; }));
        } catch (e) { }

        // 找出真实存在的玩法数据键，点名给用户看
        const foundNames = [];
        for (const probe of FEATURE_PROBES) {
            if (probe.label.startsWith('AI ') || probe.label.startsWith('世界书')) continue;
            let hit = false;
            for (const k of (probe.keys || [])) if (rawMap.has(k) && rawMap.get(k)) hit = true;
            if (!hit) {
                for (const key of rawMap.keys()) {
                    if ((probe.prefixes || []).some(p => key.startsWith(p))) { hit = true; break; }
                }
            }
            if (hit) foundNames.push(probe.label);
        }
        const dbNames = (await listDatabaseNames()).filter(n => n !== MIRROR_DB && n !== AUTO_DB);
        el.innerHTML = `已覆盖：全量 ${rawMap.size} 个本地存储项 + ${dbNames.length} 个独立 IndexedDB 库。当前含 <b>${sitesCount}</b> 个 AI 站点`
            + `${msgCount ? `、约 <b>${msgCount}</b> 条可见消息（含完整历史）` : ''}`
            + `${foundNames.length ? `<br>检测到你本机的玩法/模块数据：${foundNames.map(esc).join('、')} —— 均已纳入打包` : ''}`;
    }

    function bindBackupPanel() {
        const nowBtn = document.getElementById('auto-backup-now');
        if (nowBtn && !nowBtn.dataset.bkpBound) {
            nowBtn.dataset.bkpBound = '1';
            nowBtn.addEventListener('click', () => runAutoBackup('手动立即备份', { force: true, toastOnDone: true }));
        }
        const listEl = document.getElementById('auto-backup-list');
        if (listEl && !listEl.dataset.bkpBound) {
            listEl.dataset.bkpBound = '1';
            listEl.addEventListener('click', async e => {
                const btn = e.target.closest('button[data-bkp-act]');
                if (!btn) return;
                const row = btn.closest('.bkp-snap-row');
                const id = row?.dataset.id;
                if (!id) return;
                const act = btn.dataset.bkpAct;
                const D = dlg();
                if (act === 'delete') {
                    const ok = D?.confirm ? await D.confirm({ title: '删除这份自动备份？', message: '只删除这一份本机自动快照，不影响你当前的数据。', okText: '删除', danger: true }) : confirm('删除这份自动备份？');
                    if (!ok) return;
                    await deleteAutoSnapshot(id);
                    await refreshAutoBackupUi();
                    return;
                }
                const list = await listAutoSnapshots();
                const snap = list.find(x => x.id === id);
                if (!snap) { toast('这份快照已不存在', 'ri-error-warning-line'); return; }
                if (act === 'restore') {
                    const data = parseJsonSafe(snap.raw, null);
                    if (!data) { toast('快照内容损坏，无法恢复', 'ri-error-warning-line'); return; }
                    await importObjectInteractive(data, `本机快照 ${fmtTime(snap.createdAt)}（${snap.reason || '自动备份'}）`, { title: '恢复这份自动备份？' });
                    return;
                }
                if (act === 'download') {
                    const data = parseJsonSafe(snap.raw, null);
                    if (!data) { toast('快照内容损坏，无法下载', 'ri-error-warning-line'); return; }
                    const includeKeys = B().shouldExportApiKeys ? !!B().shouldExportApiKeys() : false;
                    if (!includeKeys && data.lsSnapshot) {
                        // 下载时不带 Key：把站点和设置里的凭据抹掉，防止用户随手分享时泄露
                        const cleaned = { ...data.lsSnapshot };
                        for (const k of Object.keys(cleaned)) {
                            if (k === 'apiEndpoints' || SETTINGS_WITH_CREDENTIALS.has(k)) cleaned[k] = prepareLsRawForExport(k, cleaned[k], false, false);
                        }
                        data.lsSnapshot = cleaned;
                        data.includeApiKeys = false;
                    }
                    downloadJsonObject(data, `MySW_自动备份_${fileStamp(new Date(snap.createdAt))}.json`);
                    toast('已下载该自动备份', 'ri-download-line');
                }
            });
        }
        const intervalInput = document.getElementById('auto-backup-interval');
        intervalInput?.addEventListener('change', () => setTimeout(refreshAutoBackupUi, 50));
        document.getElementById('auto-backup-enabled')?.addEventListener('change', () => setTimeout(refreshAutoBackupUi, 50));

        // 打开「导入导出」页签时刷新统计与快照列表
        document.querySelectorAll('.tab-button[data-tab="import"]').forEach(btn => {
            btn.addEventListener('click', () => { refreshAutoBackupUi(); refreshCoverageUi(); });
        });
        document.getElementById('open-settings-btn')?.addEventListener('click', () => {
            setTimeout(() => { refreshAutoBackupUi(); refreshCoverageUi(); }, 300);
        });
        refreshAutoBackupUi();
        refreshCoverageUi();
    }

    /* ---------------- 对外接口与启动 ---------------- */

    window.MySWBackup = {
        exportFullData,
        importFile,
        importObjectInteractive,
        runAutoBackup,
        listAutoSnapshots,
        refreshAutoBackupUi
    };

    function boot() {
        startAutoBackupScheduler();
        bindBackupPanel();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
    else setTimeout(boot, 0);
})();
