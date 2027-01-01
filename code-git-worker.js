/* ============================================================
   code-git-worker.js —— Code 工作台「推送 GitHub」的 Web Worker
   ------------------------------------------------------------
   用 isomorphic-git 在内存 FS 里完成完整 Git 流程：
     写入项目文件 → add → fetch 远程 → 检出远程最新 → 叠加项目文件
     → commit（父提交 = 远程 head）→ 冲突检查 → push
   全程不占用主线程；进度 / 日志 / 结果通过 postMessage 回传。

   安全：Worker 内存里只短暂持有主线程传来的访问令牌（PAT），
   任务结束 / 被终止（terminate）即随线程一起销毁，绝不写入任何
   本地存储；主线程的令牌管理见 code-lab.js 的 GIT_TOKEN 部分。

   依赖（本地 vendor 优先，缺失回退 CDN；均为 MIT 协议）：
     - @isomorphic-git/lightning-fs@4.10.5   → vendor/lightning-fs.umd.min.js
     - isomorphic-git@1.47.3                 → vendor/isomorphic-git.umd.min.js
     - isomorphic-git@1.47.3/http/web        → vendor/isomorphic-git-http-web.umd.js
   ============================================================ */
(function () {
    'use strict';

    /* 逐个尝试加载：本地 vendor 在前（离线可用），CDN 在后兜底 */
    function load(scripts) {
        var lastErr = null;
        for (var i = 0; i < scripts.length; i++) {
            try { importScripts(scripts[i]); return true; } catch (e) { lastErr = e; }
        }
        throw new Error('依赖加载失败：' + scripts[0] + (lastErr ? '（' + (lastErr.message || lastErr) + '）' : ''));
    }

    try {
        /* Buffer 垫片：isomorphic-git 的 UMD 依赖全局 Buffer（Node 惯例）。
           buffer@6.0.3 没有官方 UMD，vendor 里这份是用 esbuild 把 npm 包
           打成的独立 IIFE（顶层 var 在 Worker 里自动挂到 self）。
           没有可靠的 CDN UMD 来源，所以这份只走本地 vendor，缺了就直接报错。 */
        load(['vendor/buffer.umd.min.js']);
        /* esbuild 的 IIFE 包装可能导出函数本体或 {Buffer} 对象，两种形态都兼容 */
        self.Buffer = typeof self.MySWBufferShim === 'function'
            ? self.MySWBufferShim
            : (self.MySWBufferShim && typeof self.MySWBufferShim.Buffer === 'function' ? self.MySWBufferShim.Buffer : self.Buffer);
        if (typeof self.Buffer !== 'function') throw new Error('Buffer 垫片加载失败（vendor/buffer.umd.min.js 缺失或损坏）');
        load(['vendor/lightning-fs.umd.min.js',
              'https://unpkg.com/@isomorphic-git/lightning-fs@4.10.5/dist/lightning-fs.min.js']);
        load(['vendor/isomorphic-git.umd.min.js',
              'https://unpkg.com/isomorphic-git@1.47.3/index.umd.min.js']);
        load(['vendor/isomorphic-git-http-web.umd.js',
              'https://unpkg.com/isomorphic-git@1.47.3/http/web/index.umd.js']);
    } catch (e) {
        self.postMessage({ type: 'error', message: e && e.message ? e.message : String(e) });
        return;
    }

    var git = self.git;
    var FS = self.LightningFS;
    /* http-web 的 UMD 挂在 GitHttp 上（含 request）；isomorphic-git 只要求 http 参数带 request */
    var HTTP = self.GitHttp && typeof self.GitHttp.request === 'function'
        ? self.GitHttp
        : (self.GitHttp && self.GitHttp.default && typeof self.GitHttp.default.request === 'function' ? self.GitHttp.default : null);

    function dataUrlBytes(url) {
        var s = String(url);
        var comma = s.indexOf(',');
        if (comma < 0) return null;
        var meta = s.slice(5, comma);
        var payload = s.slice(comma + 1);
        if (/;base64/i.test(meta)) {
            var bin = atob(payload);
            var bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return bytes;
        }
        try { return new TextEncoder().encode(decodeURIComponent(payload)); } catch (e) { return null; }
    }

    function safePath(p) {
        var s = String(p == null ? '' : p).trim().replace(/\\/g, '/');
        if (!s || s.startsWith('/') || /(^|\/)\.\.(\/|$)/.test(s) || s.length > 200) return '';
        return s.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    }

    async function doPush(p) {
        var post = function (m) { self.postMessage(m); };
        var log = function (t) { post({ type: 'log', text: t }); };
        var stage = function (t) { post({ type: 'stage', text: t }); };

        if (!git || !FS || !HTTP) throw new Error('isomorphic-git 依赖加载不完整（git=' + !!git + ' fs=' + !!FS + ' http=' + !!HTTP + '）');
        var url = String(p.url || '').trim();
        if (!/^https?:\/\//i.test(url)) throw new Error('远程地址必须是 http(s):// 开头的 Git 仓库地址（例如 https://github.com/owner/repo.git）');
        if (!p.token) throw new Error('缺少访问令牌（PAT）');
        var branch = String(p.branch || 'main').replace(/^\/+|\/+$/g, '') || 'main';
        var files = Array.isArray(p.files) ? p.files : [];
        var seen = {};
        var clean = [];
        files.forEach(function (f) {
            var path = safePath(f && f.path);
            if (!path || seen[path]) return;
            seen[path] = 1;
            clean.push({ path: path, content: f.content == null ? '' : f.content });
        });
        if (!clean.length) throw new Error('项目里没有可推送的文件');

        /* 每次推送都用全新的内存仓库：状态在任务里自洽，线程可随时 terminate */
        var fs = new FS('mysw-git-push', { inmem: true });
        var dir = '/repo';
        var onAuth = function () { return { username: 'x-access-token', password: p.token }; };

        stage('初始化内存仓库…');
        await git.init({ fs: fs, dir: dir, defaultBranch: branch });

        /* 1. 先 fetch：远程分支存在时，项目文件会叠加在远程最新提交之上，
              这样 commit 的父提交就是远程 head，push 才是快进；
              远程不存在时按新建分支处理。 */
        stage('获取远程状态（fetch ' + branch + '）…');
        var remoteHead = null;
        try {
            var fr = await git.fetch({
                fs: fs, dir: dir, http: HTTP, url: url,
                corsProxy: p.proxy || undefined,
                ref: branch, onAuth: onAuth, tags: false, depth: 1
            });
            remoteHead = fr && fr.fetchHead ? String(fr.fetchHead) : null;
        } catch (e) {
            var msg = String((e && e.message) || e) + ' ' + String((e && e.data && e.data.message) || '');
            if (!/not.?found|does.?not.?exist|couldn.?t find|empty/i.test(msg)) throw e;
            log('→ 远程还没有 ' + branch + ' 分支，将作为新分支推送');
        }
        if (remoteHead) log('→ 远程最新提交 ' + remoteHead.slice(0, 10));

        /* 2. 远程有历史：把本地分支直接写到远程 head 上再检出。
              等价于 git reset --hard origin/<branch>。不能用裸 SHA
              去 branch()/checkout()——isomorphic-git 会把它当引用名
              解析（refs/heads/<sha>），找不到直接报错。 */
        if (remoteHead) {
            stage('检出远程最新提交…');
            await git.writeRef({ fs: fs, dir: dir, ref: 'refs/heads/' + branch, value: remoteHead, force: true });
            await git.checkout({ fs: fs, dir: dir, ref: branch, force: true });
        }

        /* 3. 写入项目文件（覆盖远程同名文件）并 add */
        stage('写入文件（' + clean.length + ' 个）…');
        for (var i = 0; i < clean.length; i++) {
            var f = clean[i];
            var full = dir + '/' + f.path;
            var parent = full.slice(0, full.lastIndexOf('/'));
            if (parent && parent !== dir) {
                try { await fs.promises.mkdir(parent, { recursive: true }); } catch (e) { /* 已存在 */ }
            }
            var val = f.content;
            if (typeof val === 'string' && /^data:[^,]+,/.test(val.slice(0, 64))) {
                var bytes = dataUrlBytes(val);
                if (bytes) val = bytes;
            }
            await fs.promises.writeFile(full, val);
            await git.add({ fs: fs, dir: dir, filepath: f.path });
            post({ type: 'progress', stage: 'prepare', loaded: i + 1, total: clean.length, text: '写入并暂存文件' });
        }

        /* 4. 远程有而项目没有的文件 = 删除（项目是唯一事实来源） */
        if (remoteHead) {
            var tracked = await git.listFiles({ fs: fs, dir: dir });
            var removed = 0;
            for (var k = 0; k < tracked.length; k++) {
                if (!seen[tracked[k]]) {
                    await git.remove({ fs: fs, dir: dir, filepath: tracked[k] });
                    removed++;
                }
            }
            if (removed) log('→ 将删除远程有、项目里没有的文件 ' + removed + ' 个');
        }

        /* 5. 提交（父提交 = 远程 head） */
        stage('提交（commit）…');
        var commitSha = await git.commit({
            fs: fs, dir: dir,
            message: String(p.message || 'Update from MySW Code 工作台').slice(0, 2000),
            author: {
                name: String((p.author && p.author.name) || 'MySW User').slice(0, 100),
                email: String((p.author && p.author.email) || 'user@mysw.local').slice(0, 120)
            }
        });
        log('→ 本地提交 ' + String(commitSha).slice(0, 10));

        /* 6. 冲突检查：新提交的父提交必须是刚 fetch 到的远程 head。
              fetch depth=1 时只有一层历史，isDescendent 在浅仓库上
              走不全，所以直接核对父子关系（由我们的构建方式保证）；
              fetch 之后远程又前进的竞态由 push 的非快进拒绝兜底。 */
        if (remoteHead) {
            var nowLocal = await git.resolveRef({ fs: fs, dir: dir, ref: 'HEAD' });
            var nowCommit = await git.readCommit({ fs: fs, dir: dir, oid: nowLocal });
            var parents = (nowCommit && nowCommit.commit && nowCommit.commit.parent) || [];
            if (parents.indexOf(remoteHead) < 0) {
                throw Object.assign(
                    new Error('版本冲突：本地提交不是远程 ' + remoteHead.slice(0, 10) + ' 的后继。请直接重试（会重新 fetch 最新远程并在其上重做提交）。'),
                    { code: 'conflict' });
            }
        }

        /* 7. push（force=false：远程在 fetch 之后又前进的话，由远程拒绝并给出重试提示） */
        stage('推送到远程（push ' + branch + '）…');
        var pr = await git.push({
            fs: fs, dir: dir, http: HTTP, url: url,
            corsProxy: p.proxy || undefined,
            ref: branch, onAuth: onAuth, force: false,
            onAuthFailure: function (u) {
                throw Object.assign(new Error('鉴权失败：令牌无效、已过期，或没有这个仓库的写权限'), { code: 'auth' });
            },
            onProgress: function (ev) {
                post({ type: 'progress', stage: 'push', loaded: ev && ev.loaded || 0, total: ev && ev.total || 0, text: (ev && ev.phase) || '推送' });
            },
            onMessage: function (m) { log('  ' + m); }
        });
        var prOk = pr && pr.ok !== false && (!pr.result || pr.result.ok !== false);
        if (!prOk) {
            throw new Error('远程拒绝推送（' + ((pr && pr.result && pr.result.error && pr.result.error.data && pr.result.error.data.message) || '非快进或权限不足') + '）');
        }
        post({
            type: 'done',
            result: {
                commit: String(commitSha),
                remoteHead: remoteHead || '',
                branch: branch,
                files: clean.length
            }
        });
    }

    self.onmessage = async function (ev) {
        var d = ev.data || {};
        if (d.cmd === 'push') {
            try {
                await doPush(d.payload || {});
            } catch (e) {
                var raw = String((e && e.message) || e);
                var code = (e && e.code) || (e && e.data && e.data.code) || '';
                /* 非快进被远程拒绝：翻译成人话，并给出明确的下一步 */
                if (/non.?fast|fetch.?first|PushRejected/i.test(raw + ' ' + code)) {
                    raw = '版本冲突：远程在本次 fetch 之后又收到了新提交（推送竞态）。不用改任何东西，直接再点一次「开始推送」——会重新 fetch 最新远程并在此基础上重做提交。';
                    code = 'conflict';
                }
                if (/401|403|Bad credentials|Unauthorized/i.test(raw)) {
                    raw = '鉴权失败（' + raw + '）：令牌无效、已过期或没有写权限；检查 PAT 是否勾了「Contents: Read and write」。';
                    code = 'auth';
                }
                self.postMessage({ type: 'error', message: raw, code: code });
            }
        }
    };
})();
