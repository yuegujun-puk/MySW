/* 自由对话：只共用 API 配置/协议，不使用角色聊天的联系人、线程或 promptAssembly。
   支持主站表情包（我的表情 + 崩铁表情）与上传图片 / 文本文件。 */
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
    const ATT_TYPES = ['image', 'file'];
    const isAttachment = a => a && ATT_TYPES.includes(a.type) && typeof a.content === 'string' && a.content;
    const cleanAttachments = list => Array.isArray(list)
        ? list.filter(isAttachment).slice(0, 6).map(a => ({
            type: a.type,
            content: a.content,
            name: typeof a.name === 'string' ? a.name.slice(0, 140) : '',
            size: Number(a.size) || 0
        }))
        : [];
    const isMessage = m => m && (m.role === 'user' || m.role === 'assistant') && (!blank(m.content) || (Array.isArray(m.att) && m.att.length));
    const titleOf = thread => {
        const m = thread.messages[0];
        let first = blank(m.content) ? '' : m.content.trim().split(/\r?\n/, 1)[0];
        if (!first && m.att?.length) {
            const a = m.att[0];
            first = a.type === 'image' ? lang('图片', 'Image') : (a.name || lang('附件', 'Attachment'));
        }
        return Array.from(first).slice(0, 40).join('');
    };
    let threads = [], activeId = null, draftPrompt = '', loaded = false, running = null;
    let notice = '', needsApi = false;

    /* 待发送附件：{ type:'image'|'file', content, name, size } */
    let pending = [];

    const current = () => threads.find(t => t.id === activeId);
    const prompt = () => current()?.prompt ?? draftPrompt;

    function restore() {
        loaded = true;
        try {
            const saved = JSON.parse(localStorage.getItem(storeKey) || 'null');
            if (!Array.isArray(saved?.threads)) return;
            for (const t of saved.threads) {
                if (!t || blank(t.id) || !Array.isArray(t.messages)) continue;
                const messages = t.messages.filter(isMessage).map(m => {
                    const out = { role: m.role, content: typeof m.content === 'string' ? m.content : '' };
                    const att = cleanAttachments(m.att);
                    if (att.length) out.att = att;
                    return out;
                });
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

    /* 把一条带附件的用户消息转成接口认识的 content：
       图片走 image_url（需要支持视觉的模型），文本文件拼进上下文。 */
    function contentForMessage(m) {
        if (m.role !== 'user' || !Array.isArray(m.att) || !m.att.length) return m.content;
        const parts = [];
        if (!blank(m.content)) parts.push({ type: 'text', text: m.content });
        for (const a of m.att) {
            if (a.type === 'image') {
                if (!parts.some(p => p.type === 'text')) parts.push({ type: 'text', text: lang('请查看这张图片并结合上下文回复。', 'Please look at this image and reply in context.') });
                parts.push({ type: 'image_url', image_url: { url: a.content } });
            } else {
                parts.push({ type: 'text', text: lang('【用户发来的文件：', '[File from user: ') + (a.name || 'file') + '】\n' + a.content });
            }
        }
        if (parts.length === 1 && parts[0].type === 'text') return parts[0].text;
        return parts;
    }

    // 唯一的请求内容入口。首条 user 前不垫开场白；空设定连空的 system 消息也不发。
    function messagesFor(thread) {
        const messages = thread.messages.filter(isMessage).map(m => ({ role: m.role, content: contentForMessage(m) }));
        if (!blank(thread.prompt)) {
            // 勾了「自由对话」场景的插件也可以改写这里的系统提示词
            let system = thread.prompt;
            try { if (window.MySWPlugins?.transformSystemPrompt) system = window.MySWPlugins.transformSystemPrompt(system) ?? system; } catch { /* 忽略 */ }
            messages.unshift({ role: 'system', content: system });
        }
        return messages;
    }
    function syncSend() {
        const busy = !!running;
        $('fc-send').disabled = busy || (blank(input.value) && !pending.length);
    }
    function controls() {
        const busy = !!running, thread = current();
        $('fc-send').hidden = busy;
        syncSend();
        $('fc-stop').hidden = !busy;
        $('fc-persona').disabled = busy;
        $('fc-upload').disabled = busy;
        $('fc-emoji').disabled = busy;
        $('fc-delete').hidden = !thread;
        $('fc-retry').hidden = busy || thread?.messages.at(-1)?.role !== 'user';
        $('fc-config').hidden = !needsApi;
        $('fc-status').textContent = busy ? lang('正在等待回复…', 'Waiting for a reply…') : notice;
        $('fc-prompt-label').textContent = prompt() ? lang('已设定角色', 'Instructions set') : lang('对话设定', 'Instructions');
    }
    function formatSize(bytes) {
        const n = Number(bytes) || 0;
        if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
        if (n >= 1024) return Math.round(n / 1024) + ' KB';
        return n + ' B';
    }
    function appendMessage(message) {
        const article = document.createElement('article'), label = document.createElement('b'), body = document.createElement('div');
        article.className = `fc-message fc-${message.role}`;
        label.textContent = message.role === 'user' ? lang('你', 'You') : 'AI';
        body.setAttribute('data-no-i18n', '');
        if (message.content && window.ChatMath) ChatMath.setText(body, message.content);
        else if (message.content) body.textContent = message.content;
        article.append(label);
        if (message.content) article.append(body);
        if (Array.isArray(message.att) && message.att.length) {
            const wrap = document.createElement('div');
            wrap.className = 'fc-atts';
            wrap.setAttribute('data-no-i18n', '');
            message.att.forEach(a => {
                if (a.type === 'image') {
                    const img = document.createElement('img');
                    img.className = 'fc-att-img';
                    img.src = a.content;
                    img.alt = a.name || lang('图片', 'Image');
                    img.loading = 'lazy';
                    img.addEventListener('click', () => { try { window.open(a.content, '_blank', 'noopener'); } catch { /* 忽略 */ } });
                    wrap.append(img);
                } else {
                    const det = document.createElement('details');
                    det.className = 'fc-att-file';
                    const sum = document.createElement('summary');
                    sum.innerHTML = '<i class="ri-file-text-line" aria-hidden="true"></i><span></span><em></em>';
                    sum.querySelector('span').textContent = a.name || lang('文本文件', 'Text file');
                    sum.querySelector('em').textContent = formatSize(a.size || (a.content || '').length);
                    const pre = document.createElement('pre');
                    pre.textContent = a.content;
                    det.append(sum, pre);
                    wrap.append(det);
                }
            });
            article.append(wrap);
        }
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
        pending = [];
        renderPending();
        closeStickerPanel();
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
        if (!free) closeStickerPanel();
        picker.querySelectorAll('input[name="mysw-chat-mode"]').forEach(r => { r.checked = r.value === (free ? 'free' : 'role'); });
        $('app-container').classList.toggle('fc-away', free);
        root.hidden = !free;
        if (free) {
            if (!loaded) restore();
            render();
        }
        // 插件系统按场景切换激活状态（主站聊天 ↔ 自由对话）
        try { window.dispatchEvent(new CustomEvent('mysw-scene-change', { detail: { scene: free ? 'freechat' : 'chat' } })); } catch { /* 忽略 */ }
    }
    function openSettings(tab) {
        // 复用真正的设置入口（包括懒挂载/填表），不复制主站的 API 配置面板。
        $('open-settings-btn').click();
        modal.querySelector(`.tab-button[data-tab="${tab}"]`)?.click();
    }

    /* ================= 待发送附件（图片 / 文本文件） ================= */

    function renderPending() {
        const box = $('fc-pending');
        if (!box) return;
        box.hidden = pending.length === 0;
        box.innerHTML = pending.map((a, i) => a.type === 'image'
            ? `<div class="fc-pending-item" title="${escapeAttr(a.name || lang('图片', 'Image'))}"><img src="${escapeAttr(a.content)}" alt=""><button type="button" data-fc-remove="${i}" aria-label="${escapeAttr(lang('移除', 'Remove'))}"><i class="ri-close-line" aria-hidden="true"></i></button></div>`
            : `<div class="fc-pending-item" title="${escapeAttr(a.name || '')}"><i class="ri-file-text-line" aria-hidden="true"></i><span>${escapeHtml(a.name || lang('文本文件', 'Text file'))}</span><button type="button" data-fc-remove="${i}" aria-label="${escapeAttr(lang('移除', 'Remove'))}"><i class="ri-close-line" aria-hidden="true"></i></button></div>`
        ).join('');
        syncSend();
    }
    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>'"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch]));
    }
    function escapeAttr(value) { return escapeHtml(value).replace(/`/g, '&#96;'); }

    function addPending(item) {
        if (pending.length >= 6) {
            notice = lang('一次最多附带 6 个附件。', 'Up to 6 attachments at a time.');
            controls();
            return false;
        }
        pending.push(item);
        notice = '';
        renderPending();
        controls();
        return true;
    }

    function compressImage(file, maxEdge = 1024, quality = 0.8) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('read'));
            reader.onload = () => {
                const img = new Image();
                img.onerror = () => resolve(reader.result);
                img.onload = () => {
                    const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(img.width * scale));
                    canvas.height = Math.max(1, Math.round(img.height * scale));
                    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
                    try { resolve(canvas.toDataURL('image/jpeg', quality)); }
                    catch { resolve(reader.result); }
                };
                img.src = reader.result;
            };
            reader.readAsDataURL(file);
        });
    }
    const TEXT_EXT = /\.(txt|md|markdown|json|csv|log|js|ts|jsx|tsx|py|html?|css|xml|ya?ml|ini|conf)$/i;
    const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico)$/i;
    const PDF_EXT = /\.pdf$/i;
    const ZIP_MAX_ENTRIES = 30;                    // 单个压缩包最多展开的文件数
    const ZIP_MAX_TOTAL_BYTES = 30 * 1024 * 1024;  // 解压后累计大小上限（约 30MB，防 zip 炸弹）
    const ZIP_ENTRY_MIME = {
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
        webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif',
        ico: 'image/x-icon', pdf: 'application/pdf',
        txt: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', json: 'application/json',
        csv: 'text/csv', log: 'text/plain', js: 'text/javascript', ts: 'text/plain',
        jsx: 'text/plain', tsx: 'text/plain', py: 'text/x-python', html: 'text/html',
        htm: 'text/html', css: 'text/css', xml: 'application/xml', yaml: 'text/plain',
        yml: 'text/plain', ini: 'text/plain', conf: 'text/plain'
    };
    function isZipFile(file) {
        if (!file) return false;
        if (/\.zip$/i.test(file.name || '')) return true;
        return file.type === 'application/zip' || file.type === 'application/x-zip-compressed';
    }
    // 过滤目录、隐藏文件与系统垃圾：__MACOSX/、.DS_Store、Thumbs.db、desktop.ini
    function isUsefulZipEntry(name) {
        if (!name) return false;
        if (name.startsWith('__MACOSX/') || name.includes('/__MACOSX/')) return false;
        const base = (name.split('/').pop() || '').toLowerCase();
        if (!base || base.startsWith('.')) return false;
        return base !== 'thumbs.db' && base !== 'desktop.ini';
    }
    function guessZipMime(name) {
        const ext = (String(name).split('.').pop() || '').toLowerCase();
        return ZIP_ENTRY_MIME[ext] || '';
    }
    function readTextFile(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('read'));
            reader.readAsText(file);
        });
    }
    async function readPdfText(file) {
        const extract = window.MySWPdf?.extractText;
        if (typeof extract !== 'function') {
            throw new Error(lang('PDF 解析组件未就绪，请刷新页面或到「加载 JS 文件设置」开启「PDF 解析」', 'PDF reader is not ready. Refresh the page or enable PDF parsing in script settings.'));
        }
        const text = await extract(await file.arrayBuffer());
        if (!text || !text.trim()) {
            throw new Error(lang('PDF 里没有可提取的文字（可能是扫描件）', 'No extractable text in this PDF (it may be a scan)'));
        }
        return text;
    }
    /* ZIP：包内文件逐个解压后按图片 / 文本进入待发送区，复用单文件通道。
       解压依赖主站暴露的 MySWZipReader（JSZip 被关掉时会自动退回内置解压）。 */
    async function addZipFile(file) {
        if (typeof window.MySWZipReader?.open !== 'function') {
            notice = lang('ZIP 解压组件未就绪，请刷新页面后重试。', 'ZIP reader is not ready. Please refresh and try again.');
            controls();
            return;
        }
        notice = lang('正在解压：', 'Unzipping: ') + (file.name || '');
        controls();
        let zip;
        try {
            zip = await window.MySWZipReader.open(file);
        } catch {
            notice = lang('压缩包读取失败：', 'Could not read the archive: ') + (file.name || '');
            controls();
            return;
        }
        const entries = (zip.entries || []).filter(e => !e.dir && isUsefulZipEntry(e.path));
        if (!entries.length) {
            notice = lang('压缩包里没有可解压的文件：', 'No usable files in the archive: ') + (file.name || '');
            controls();
            return;
        }
        const queue = entries.slice(0, ZIP_MAX_ENTRIES);
        let truncated = entries.length > queue.length;
        let added = 0, skipped = 0, pdfFailed = 0, trimmedText = false, totalBytes = 0;
        for (const entry of queue) {
            if (pending.length >= 6) { truncated = true; break; }
            const name = String(entry.path || '').replace(/^\.\//, '');
            const lower = name.toLowerCase();
            const isImage = IMAGE_EXT.test(lower);
            const isPdf = PDF_EXT.test(lower);
            const isText = TEXT_EXT.test(lower);
            if (!isImage && !isPdf && !isText) { skipped += 1; continue; }
            let bytes;
            try { bytes = await entry.bytes(); } catch { skipped += 1; continue; }
            totalBytes += bytes.length;
            if (totalBytes > ZIP_MAX_TOTAL_BYTES) { truncated = true; break; }
            if (isImage) {
                try {
                    const content = await compressImage(new Blob([bytes], { type: guessZipMime(name) }));
                    if (addPending({ type: 'image', content, name, size: bytes.length })) added += 1;
                    else { truncated = true; break; }
                } catch { skipped += 1; }
                continue;
            }
            if (isPdf) {
                try {
                    let text = await readPdfText(new Blob([bytes], { type: 'application/pdf' }));
                    if (text.length > 20000) { text = text.slice(0, 20000); trimmedText = true; }
                    if (addPending({ type: 'file', content: text, name, size: bytes.length })) added += 1;
                    else { truncated = true; break; }
                } catch { pdfFailed += 1; }
                continue;
            }
            let text = new TextDecoder('utf-8').decode(bytes);
            if (text.length > 20000) { text = text.slice(0, 20000); trimmedText = true; }
            if (addPending({ type: 'file', content: text, name, size: bytes.length })) added += 1;
            else { truncated = true; break; }
        }
        const parts = [added
            ? lang(`已从「${file.name}」解压 ${added} 个文件`, `Added ${added} file(s) from "${file.name}"`)
            : lang(`「${file.name}」里没有可加入的文件`, `No usable files in "${file.name}"`)];
        if (skipped) parts.push(lang(`跳过 ${skipped} 个不支持的文件`, `skipped ${skipped} unsupported file(s)`));
        if (pdfFailed) parts.push(lang(`${pdfFailed} 个 PDF 无法解析（可能是扫描件或 PDF 组件未开启）`, `${pdfFailed} PDF(s) could not be parsed (scanned or PDF support disabled)`));
        if (truncated) parts.push(lang('超出数量或体积上限的部分未展开', 'some files were skipped due to limits'));
        if (trimmedText) parts.push(lang('部分文本只保留了前 20000 个字符', 'long text was trimmed to 20,000 characters'));
        notice = parts.join('；');
        controls();
    }
    async function addFiles(files) {
        for (const file of Array.from(files || [])) {
            if (!file) continue;
            if (isZipFile(file)) { await addZipFile(file); continue; }
            if ((file.type || '').startsWith('image/')) {
                try {
                    const content = await compressImage(file);
                    addPending({ type: 'image', content, name: file.name || lang('图片', 'Image'), size: file.size });
                } catch { notice = lang('图片读取失败：', 'Could not read the image: ') + file.name; }
                continue;
            }
            if (PDF_EXT.test(file.name || '') || file.type === 'application/pdf') {
                try {
                    let text = await readPdfText(file);
                    const MAX = 20000;
                    let truncated = false;
                    if (text.length > MAX) { text = text.slice(0, MAX); truncated = true; }
                    addPending({ type: 'file', content: text, name: file.name || 'PDF 文件', size: file.size });
                    if (truncated) notice = lang('PDF 较长，只保留了前 20000 个字符。', 'The PDF was long; only the first 20,000 characters were kept.');
                } catch (error) { notice = lang('PDF 解析失败：', 'Could not read the PDF: ') + (file.name || '') + '（' + (error?.message || '') + '）'; }
                continue;
            }
            const isText = (file.type || '').startsWith('text/') || TEXT_EXT.test(file.name || '');
            if (!isText) {
                notice = lang('只支持图片、PDF 和文本文件（txt / md / json / csv / 代码等）：', 'Only images, PDFs and text files (txt / md / json / csv / code, etc.) are supported: ') + file.name;
                continue;
            }
            try {
                let text = await readTextFile(file);
                const MAX = 20000;
                let truncated = false;
                if (text.length > MAX) { text = text.slice(0, MAX); truncated = true; }
                addPending({ type: 'file', content: text, name: file.name || 'file.txt', size: file.size });
                if (truncated) notice = lang('文件较长，只保留了前 20000 个字符。', 'The file was long; only the first 20,000 characters were kept.');
            } catch { notice = lang('文件读取失败：', 'Could not read the file: ') + file.name; }
        }
        controls();
    }

    /* ================= 表情包面板（复用主站的表情数据） ================= */

    const BUILTIN_THUMB = '?x-oss-process=image/resize,w_180/format,webp/quality,q_85';
    const BUILTIN_SEND = '?x-oss-process=image/resize,w_640/format,webp/quality,q_90';
    const st = { tab: 'mine', mineGroup: 'all', srGroup: 'all', q: '', srLimit: 120 };

    function loadMineStickers() {
        try {
            if (typeof window.loadMyStickers === 'function') return window.loadMyStickers() || [];
        } catch { /* 忽略 */ }
        try {
            const raw = JSON.parse(localStorage.getItem('myStickers') || '[]');
            return (Array.isArray(raw) ? raw : []).map(x => typeof x === 'string'
                ? { url: x, remark: '', group: '' }
                : { url: String(x?.url || ''), remark: String(x?.remark || ''), group: String(x?.group || '') }
            ).filter(x => x.url);
        } catch { return []; }
    }
    function loadStickerGroupList() {
        try {
            const raw = JSON.parse(localStorage.getItem('myStickerGroups') || '[]');
            return Array.isArray(raw) ? raw.filter(g => g && g.id && g.name).map(g => ({ id: String(g.id), name: String(g.name) })) : [];
        } catch { return []; }
    }
    function builtinPack() {
        const packs = window.__MY_SW_STICKER_PACKS;
        return packs && packs.sr ? packs.sr : null;
    }
    function builtinRows() {
        const pack = builtinPack();
        if (!pack || !Array.isArray(pack.groups)) return { pack: null, groups: [], rows: [] };
        const groups = pack.groups.map(g => ({ id: g.id, name: g.name }));
        const rows = [];
        pack.groups.forEach(g => (g.items || []).forEach(it => {
            if (!Array.isArray(it) || !it[0]) return;
            rows.push({ group: g.id, path: it[0], remark: it[1] || '',
                thumb: pack.base + it[0] + BUILTIN_THUMB,
                send: pack.base + it[0] + BUILTIN_SEND });
        }));
        return { pack, groups, rows };
    }

    function stickerEntries() {
        const q = st.q.trim().toLowerCase();
        if (st.tab === 'sr') {
            const { pack, groups, rows } = builtinRows();
            const list = rows.filter(r => (st.srGroup === 'all' || r.group === st.srGroup) && (!q || r.remark.toLowerCase().includes(q)));
            return { pack, groups, rows: list.slice(0, st.srLimit), total: list.length, allRows: rows };
        }
        const mine = loadMineStickers();
        const groups = loadStickerGroupList();
        const effectiveGroup = s => (s.group && groups.some(g => g.id === s.group)) ? s.group : '';
        const ungrouped = mine.filter(s => !effectiveGroup(s)).length;
        const chips = [
            { id: 'all', name: lang('全部', 'All'), n: mine.length },
            { id: 'ungrouped', name: lang('未分组', 'Ungrouped'), n: ungrouped }
        ].concat(groups.map(g => ({ id: g.id, name: g.name, n: mine.filter(s => effectiveGroup(s) === g.id).length })));
        const rows = [];
        mine.forEach(s => {
            const g = effectiveGroup(s);
            if (st.mineGroup === 'ungrouped' && g) return;
            if (st.mineGroup !== 'all' && st.mineGroup !== 'ungrouped' && g !== st.mineGroup) return;
            if (q && !String(s.remark || '').toLowerCase().includes(q)) return;
            rows.push({ url: s.url, remark: s.remark || '' });
        });
        return { chips, rows, total: rows.length, groups: [] };
    }

    function buildStickerShell() {
        const box = $('fc-stickers');
        if (!box) return;
        box.innerHTML =
            '<div class="fc-st-head">' +
            '<div class="fc-st-tabs">' +
            '<button type="button" class="fc-st-tab" data-fc-sttab="mine">' + lang('我的表情', 'My stickers') + '</button>' +
            '<button type="button" class="fc-st-tab" data-fc-sttab="sr">' + lang('崩铁表情', 'Star Rail') + '</button>' +
            '</div>' +
            '<label class="fc-st-search"><input type="search" id="fc-st-q" placeholder="' + escapeAttr(lang('搜索表情', 'Search stickers')) + '" aria-label="' + escapeAttr(lang('搜索表情', 'Search stickers')) + '"></label>' +
            '<button type="button" class="fc-st-close" id="fc-st-close" aria-label="' + escapeAttr(lang('关闭', 'Close')) + '"><i class="ri-close-line" aria-hidden="true"></i></button>' +
            '</div>' +
            '<div class="fc-st-chips" id="fc-st-chips"></div>' +
            '<div class="fc-st-grid" id="fc-st-grid"></div>' +
            '<div class="fc-st-foot" id="fc-st-foot"></div>';
    }

    function renderStickerBody() {
        const box = $('fc-stickers');
        if (!box || box.hidden) return;
        const data = stickerEntries();
        box.querySelectorAll('[data-fc-sttab]').forEach(b => b.classList.toggle('active', b.dataset.fcSttab === st.tab));
        const chipsEl = $('fc-st-chips'), grid = $('fc-st-grid'), foot = $('fc-st-foot');
        if (!chipsEl || !grid || !foot) return;

        const chips = st.tab === 'sr'
            ? [{ id: 'all', name: lang('全部', 'All') }].concat(data.groups.map(g => ({ id: g.id, name: g.name, n: (data.allRows || data.rows).filter(r => r.group === g.id).length })))
            : (data.chips || []);
        const activeGroup = st.tab === 'sr' ? st.srGroup : st.mineGroup;
        chipsEl.innerHTML = chips.map(c =>
            `<button type="button" class="fc-st-chip${c.id === activeGroup ? ' active' : ''}" data-fc-stchip="${escapeAttr(c.id)}">${escapeHtml(c.name)}${c.n ? ' ' + c.n : ''}</button>`
        ).join('');
        chipsEl.hidden = !chips.length;

        if (!data.rows.length) {
            grid.innerHTML = '<div class="fc-st-empty">' + (st.q.trim()
                ? lang('没有匹配的表情。', 'No matching stickers.')
                : (st.tab === 'sr' ? lang('这个分组里没有表情。', 'This group is empty.') : lang('还没有表情。在「设置 → 界面外观 → 自定义表情包」里添加后，这里就能用。', 'No stickers yet. Add some under Settings → Appearance → Custom stickers and they will show up here.'))) + '</div>';
        } else {
            grid.innerHTML = data.rows.map((r, i) => st.tab === 'sr'
                ? `<button type="button" class="fc-st-tile" data-fc-sticker="${i}" title="${escapeAttr(r.remark || '')}"><img src="${escapeAttr(r.thumb)}" alt="${escapeAttr(r.remark || '')}" loading="lazy" decoding="async"></button>`
                : `<button type="button" class="fc-st-tile" data-fc-sticker="${i}" title="${escapeAttr(r.remark || lang('我的表情', 'My sticker'))}"><img src="${escapeAttr(r.url)}" alt="${escapeAttr(r.remark || '')}" loading="lazy" decoding="async"></button>`
            ).join('');
        }
        foot.innerHTML = st.tab === 'sr'
            ? `<span>${lang('共 ', '')}${data.total}${lang(' 张 · 点一下放进待发送区，再点「发送」', ' stickers - click to attach, then Send')}</span>` +
              (data.pack && data.pack.source ? `<a class="fc-st-source" href="${escapeAttr(data.pack.source)}" target="_blank" rel="noopener noreferrer">${lang('原词条', 'Source')}</a>` : '')
            : `<span>${lang('共 ', '')}${data.total}${lang(' 个 · 点一下放进待发送区，再点「发送」', ' stickers - click to attach, then Send')}</span>`;
        grid.dataset.rendered = String(data.rows.length);
        grid.dataset.total = String(data.total || 0);
        grid._rows = data.rows;
    }

    function closeStickerPanel() {
        const box = $('fc-stickers');
        if (box) box.hidden = true;
        root.classList.remove('fc-st-open');
        $('fc-emoji')?.classList.remove('active');
    }
    /* 表情面板从输入框上沿向上展开：窗口矮的时候要收住高度，
       否则面板会顶到标题栏上面、被容器裁掉，看着像「错位」。 */
    function fitStickerPanel() {
        const box = $('fc-stickers');
        if (!box || box.hidden) return;
        const topBar = root.querySelector('.fc-top');
        const limit = topBar ? topBar.getBoundingClientRect().bottom + 8 : 8;
        const bottom = box.getBoundingClientRect().bottom;
        box.style.maxHeight = Math.max(180, Math.floor(bottom - limit)) + 'px';
    }
    function openStickerPanel() {
        const box = $('fc-stickers');
        if (!box) return;
        box.hidden = false;
        root.classList.add('fc-st-open');
        $('fc-emoji')?.classList.add('active');
        buildStickerShell();
        const q = $('fc-st-q');
        if (q) {
            q.value = st.q;
            q.addEventListener('input', () => { st.q = q.value; renderStickerBody(); });
        }
        renderStickerBody();
        fitStickerPanel();
    }

    /* ================= 请求 ================= */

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
        let text = input.value.trim();
        if (root.hidden || running) return;
        /* 勾了「自由对话」场景的插件可以改写你发出的这句话（如加口癖、替换词语） */
        if (!retry && text) {
            try { if (window.MySWPlugins?.transformUserMessage) text = window.MySWPlugins.transformUserMessage(text) ?? text; } catch { /* 忽略 */ }
        }
        if (!retry && !text && !pending.length) return;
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
            const message = { role: 'user', content: text };
            const att = pending.slice();
            if (att.length) message.att = att;
            thread.messages.push(message);
            input.value = '';
            pending = [];
            renderPending();
            closeStickerPanel();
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
    input.addEventListener('input', () => syncSend());
    root.addEventListener('keydown', e => {
        // 不让角色模式的键盘快捷键消费这里的 Enter、/ 等按键。中文选词不算发送。
        e.stopPropagation();
        if (e.key === 'Escape') { closeStickerPanel(); return; }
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

    /* 表情包按钮 / 面板交互 */
    $('fc-emoji')?.addEventListener('click', () => {
        const box = $('fc-stickers');
        if (box && !box.hidden) closeStickerPanel();
        else openStickerPanel();
    });
    const stBox = $('fc-stickers');
    if (stBox) {
        stBox.addEventListener('click', e => {
            if (e.target.closest('#fc-st-close')) { closeStickerPanel(); return; }
            const tab = e.target.closest('[data-fc-sttab]');
            if (tab) { st.tab = tab.dataset.fcSttab === 'sr' ? 'sr' : 'mine'; st.srLimit = 120; renderStickerBody(); return; }
            const chip = e.target.closest('[data-fc-stchip]');
            if (chip) {
                if (st.tab === 'sr') st.srGroup = chip.dataset.fcStchip; else st.mineGroup = chip.dataset.fcStchip;
                renderStickerBody();
                return;
            }
            const tile = e.target.closest('[data-fc-sticker]');
            if (tile) {
                const rows = ($('fc-st-grid')?._rows) || [];
                const row = rows[Number(tile.dataset.fcSticker)];
                if (!row) return;
                const item = st.tab === 'sr'
                    ? { type: 'image', content: row.send, name: row.remark || lang('表情', 'Sticker'), size: 0 }
                    : { type: 'image', content: row.url, name: row.remark || lang('表情', 'Sticker'), size: 0 };
                if (addPending(item)) { closeStickerPanel(); input.focus(); }
            }
        });
        stBox.addEventListener('scroll', e => {
            const grid = $('fc-st-grid');
            if (!grid || e.target !== grid || st.tab !== 'sr') return;
            if (grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 40 && grid.dataset.rendered && Number(grid.dataset.rendered) < Number(grid.dataset.total || 0)) {
                st.srLimit += 120;
                renderStickerBody();
            }
        }, true);
    }
    document.addEventListener('pointerdown', e => {
        const box = $('fc-stickers');
        if (!box || box.hidden) return;
        if (box.contains(e.target) || e.target.closest('#fc-emoji')) return;
        closeStickerPanel();
    });

    /* 上传按钮 / 待发送附件的移除 */
    $('fc-upload')?.addEventListener('click', () => $('fc-file')?.click());
    $('fc-file')?.addEventListener('change', async e => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        await addFiles(files);
    });
    $('fc-pending')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-fc-remove]');
        if (!btn) return;
        const i = Number(btn.dataset.fcRemove);
        if (i >= 0 && i < pending.length) { pending.splice(i, 1); renderPending(); controls(); }
    });
    input.addEventListener('paste', e => {
        const files = Array.from(e.clipboardData?.files || []);
        if (!files.length) return;
        e.preventDefault();
        addFiles(files);
    });
    $('fc-form')?.addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
    $('fc-form')?.addEventListener('drop', e => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault();
        addFiles(e.dataTransfer.files);
    });

    window.addEventListener('sitelangchange', () => { if (!root.hidden) { render(); if (!$('fc-stickers')?.hidden) openStickerPanel(); } });
    window.addEventListener('resize', () => { if ($('fc-stickers')?.hidden === false) fitStickerPanel(); });
    let initialMode = 'role';
    try { if (!new URLSearchParams(location.search).has('friend')) initialMode = localStorage.getItem(modeKey); } catch { /* 默认角色聊天 */ }
    applyMode(initialMode, false);
})();
