/* ========================================================================
   GAL 工作室 · 读主站聊天记录
   —— 把「某个角色 / 某条线程里的若干条消息」取出来，交给 gal.js 挑选用。
   —— 只读不写：这里绝不修改主站的任何数据。

   数据在哪：
     主站把聊天记录双写在两个地方 ——
       · IndexedDB「MySW_Storage / keyvalue」里的 threadManager_v2（权威、完整）
       · localStorage 里的 threadManager_v2（镜像，配额紧张时会被瘦身成最近几条）
     角色名、备注在 customFriendsData 里。
   gal.html 与 index.html 同源，所以能直接读到，不需要用户导出再导入。

   为什么不能只读 localStorage：
     镜像被瘦身过（__mirrorSlim / thread.__slim）时只剩最近 8~12 条，
     用户会以为「我的聊天记录怎么只剩下这么点」。所以优先读 IndexedDB，
     并且把「读到的是精简版」这件事如实告诉界面。
   ======================================================================== */
(function () {
    'use strict';

    var DB_NAME = 'MySW_Storage';
    var DB_VERSION = 1;
    var STORE = 'keyvalue';

    var MEDIA_LABEL = {
        image: '［图片］',
        video: '［视频］',
        audio: '［语音］',
        sticker: '［表情］',
        file: '［文件］'
    };

    // ---------------------------------------------------------------- 存储
    function openDB() {
        return new Promise(function (resolve, reject) {
            if (typeof indexedDB === 'undefined') { reject(new Error('这个浏览器没有 IndexedDB')); return; }
            var req;
            try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
            req.onerror = function () { reject(req.error || new Error('打不开 IndexedDB')); };
            req.onsuccess = function () { resolve(req.result); };
            /* 库还不存在（用户没在主站说过话、或者从没打开过主站）：
               按主站的结构建一个空 store，读出来自然是空。别在这里 reject，
               否则会盖掉「localStorage 里也许还有一份」这条后路。 */
            req.onupgradeneeded = function (ev) {
                var db = ev.target.result;
                if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
            };
        });
    }

    function idbGet(db, key) {
        return new Promise(function (resolve) {
            var value = null;
            try {
                var tx = db.transaction(STORE, 'readonly');
                var req = tx.objectStore(STORE).get(key);
                req.onsuccess = function () {
                    var row = req.result;
                    resolve(row && row.value != null ? row.value : null);
                };
                req.onerror = function () { resolve(null); };
            } catch (e) { resolve(null); }
        });
    }

    function lsGet(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }

    function countMessages(bag) {
        var n = 0;
        if (!bag || typeof bag !== 'object') return 0;
        Object.keys(bag).forEach(function (fid) {
            var b = bag[fid];
            if (!b || !Array.isArray(b.threads)) return;
            b.threads.forEach(function (th) {
                if (th && Array.isArray(th.messages)) n += th.messages.length;
            });
        });
        return n;
    }

    /* 挑「消息更多」的那份：IndexedDB 与 localStorage 都可能有记录，
       配额紧张时镜像会被瘦身，权威副本永远在 IndexedDB。 */
    function pickRicher(a, b) {
        var na = countMessages(a), nb = countMessages(b);
        if (!a) return { bag: b, slim: false };
        if (!b) return { bag: a, slim: !!a.__mirrorSlim };
        return nb > na ? { bag: b, slim: !!b.__mirrorSlim } : { bag: a, slim: !!a.__mirrorSlim };
    }

    // ---------------------------------------------------------------- 解析
    function parse(raw) {
        if (!raw) return null;
        if (typeof raw === 'object') return raw;
        try {
            var v = JSON.parse(raw);
            return v && typeof v === 'object' ? v : null;
        } catch (e) { return null; }
    }

    /* 名字优先级：备注（friendSettings 里）> 角色名 > id。
       备注存在单独的 friendSettings 键里，不在 customFriendsData 上。 */
    function nameOf(friends, remarks, id, fallback) {
        var f = (friends && friends[id]) || null;
        var rm = String((remarks && remarks[id] && remarks[id].remark) || '').trim();
        if (rm) return rm;
        var nm = String((f && f.name) || '').trim();
        return nm || fallback || String(id || '');
    }

    function msgText(m) {
        if (!m) return '';
        var t = m.type || 'text';
        if (t !== 'text' && MEDIA_LABEL[t]) return MEDIA_LABEL[t];
        var c = m.content;
        if (typeof c === 'string') return c;
        if (Array.isArray(c)) {
            return c.map(function (x) {
                if (typeof x === 'string') return x;
                if (x && typeof x.text === 'string') return x.text;
                if (x && x.type) return MEDIA_LABEL[x.type] || '';
                return '';
            }).join('');
        }
        return c == null ? '' : String(c);
    }

    /* 一条消息 → 展示用对象。
       role：me（我）/ other（对方）/ system（群内通报、上下文摘要）
       群聊里 `other` 还要看 msg.friendId 才知道是谁说的。 */
    function toItem(m, i, ctx) {
        var role = m.role === 'mine' ? 'me' : (m.role === 'system' ? 'system' : 'other');
        var speaker = '';
        if (role === 'me') speaker = ctx.myName;
        else if (role === 'system') speaker = '系统';
        else speaker = nameOf(ctx.friends, ctx.remarks, m.friendId || ctx.friendId, ctx.friendName);

        var type = m.type || 'text';
        var kind = role === 'system' ? 'system' : (type !== 'text' ? 'media' : 'text');
        return {
            i: i,
            role: role,
            kind: kind,
            type: type,
            name: speaker,
            text: String(msgText(m) || '').replace(/\r/g, ''),
            ts: Number(m.timestamp) || 0,
            proactive: !!m.isProactive
        };
    }

    /* threadManager_v2 → 角色列表。没有消息的角色/线程直接丢掉，
       用户要的是「能挑出东西来」的清单，不是一本通讯录。 */
    function build(threadBag, friends, remarks, myName) {
        var out = [];
        var slim = !!(threadBag && threadBag.__mirrorSlim);
        Object.keys(threadBag || {}).forEach(function (fid) {
            if (fid === '__mirrorSlim') return;
            var bag = threadBag[fid];
            if (!bag || !Array.isArray(bag.threads)) return;

            var friendName = nameOf(friends, remarks, fid, fid);
            var threads = [];
            var total = 0;
            var lastTs = 0;

            bag.threads.forEach(function (th) {
                if (!th || !Array.isArray(th.messages) || !th.messages.length) return;
                var ctx = { friends: friends, remarks: remarks, myName: myName, friendId: fid, friendName: friendName };
                var items = [];
                th.messages.forEach(function (m, i) {
                    if (!m || typeof m !== 'object') return;
                    var it = toItem(m, i, ctx);
                    if (!it.text) return;
                    items.push(it);
                    if (it.ts > lastTs) lastTs = it.ts;
                });
                if (!items.length) return;
                if (th.__slim) slim = true;
                total += items.length;
                threads.push({
                    id: th.id,
                    name: String(th.name || '未命名对话'),
                    lastActive: Number(th.lastActive) || (items[items.length - 1].ts || 0),
                    messages: items
                });
            });

            if (!threads.length) return;
            threads.sort(function (a, b) { return (b.lastActive || 0) - (a.lastActive || 0); });
            out.push({
                id: fid,
                name: friendName,
                avatar: (friends && friends[fid] && friends[fid].avatar) || '',
                persona: String((friends && friends[fid] && friends[fid].systemPrompt) || ''),
                total: total,
                lastActive: lastTs,
                threads: threads
            });
        });

        out.sort(function (a, b) { return (b.lastActive || 0) - (a.lastActive || 0); });
        return { chars: out, slim: slim };
    }

    // ---------------------------------------------------------------- 入口
    async function load() {
        var err = '';
        var threadRaw = null;
        var friendRaw = null;
        var remarkRaw = null;
        var fromIDB = false;

        try {
            var db = await openDB();
            threadRaw = await idbGet(db, 'threadManager_v2');
            friendRaw = await idbGet(db, 'customFriendsData');
            remarkRaw = await idbGet(db, 'friendSettings');
            fromIDB = !!threadRaw;
            try { db.close(); } catch (e) { /* 关不掉也无所谓 */ }
        } catch (e) {
            err = (e && e.message) || 'IndexedDB 读不出来';
        }

        var idbBag = parse(threadRaw);
        var lsBag = parse(lsGet('threadManager_v2'));
        var picked = pickRicher(idbBag, lsBag);
        var bag = picked.bag;

        var friends = parse(friendRaw) || parse(lsGet('customFriendsData')) || {};
        // customFriendsData 可能是 {id: {...}}，也可能被包了一层
        if (friends && friends.friends && typeof friends.friends === 'object') friends = friends.friends;
        var remarks = parse(remarkRaw) || parse(lsGet('friendSettings')) || {};

        // myUserName 存的是纯文本，不是 JSON
        var myName = String(lsGet('myUserName') || '').trim() || '我';

        var built = build(bag, friends, remarks, myName);
        return {
            ok: built.chars.length > 0,
            chars: built.chars,
            slim: built.slim,
            source: bag ? (fromIDB ? 'idb' : 'local') : 'none',
            myName: myName,
            err: err
        };
    }

    /* 把挑中的消息拼成给模型看的纯文本。
       lines: [{role,name,text,ts}]（已按时间排好）
       返回 { text, chars, count, total }
         chars  台词正文字数（不含说话人前缀）—— 界面和预算都按这个算
         total  整段文本长度（含表头与前缀） */
    function compose(lines, meta) {
        meta = meta || {};
        var head = [];
        if (meta.friendName) head.push('【聊天记录 · 与「' + meta.friendName + '」】');
        if (meta.threadName) head.push('线程：' + meta.threadName);
        var body = (lines || []).map(function (l) {
            var who = l.role === 'me' ? (meta.myName || '我') : l.name;
            return who + '：' + l.text;
        });
        var text = head.concat(body).join('\n');
        // chars 只算台词正文（不含「名字：」前缀），和用户对「字数」的直觉一致
        var chars = (lines || []).reduce(function (n, l) { return n + String(l.text || '').length; }, 0);
        return { text: text, chars: chars, count: body.length, total: text.length };
    }

    window.GalChat = {
        load: load,
        compose: compose,
        _internal: { build: build, toItem: toItem, nameOf: nameOf, msgText: msgText, compose: compose }
    };
})();
