// 简易插件系统：插件可注册参数、启停状态，并把效果挂载到聊天界面。
(function () {
    if (window.ScriptLoader && typeof ScriptLoader.isEnabled === 'function' && !ScriptLoader.isEnabled('plugins.js')) return;
    const STORAGE_KEY = 'mySWPlugins';
    const PERM_STORAGE_KEY = 'mySWPluginPermissions';
    const DEFAULT_PLUGIN_ID = 'thunder-chat-window';

        /**
     * 插件权限系统
     * 两个用户可控开关，默认全部关闭（最小权限原则）：
     * useApi : 允许插件借用「AI 配置」里的 API 发起调用
     */
        /**
     * 权限清单（v2）
     * 以前只有 useApi / useDom 两个开关，而且只是"激活前的检查"：
     * 插件代码本身跑在页面主上下文里，document / localStorage / fetch
     */
    const PERMISSION_KEYS = ['ui', 'dom', 'chatRead', 'chatWrite', 'storage', 'api', 'network', 'download'];
    const LEGACY_ALIASES = { useDom: 'dom', useApi: 'api' };
    const PERMISSION_LABELS = {
        ui: '添加按钮 / 面板',
        dom: '直接修改页面',
        chatRead: '读取当前对话',
        chatWrite: '写入当前对话',
        storage: '插件自己的存储',
        api: '借用 AI 配置调用模型',
        network: '访问任意网址',
        download: '下载 / 导出文件'
    };
    /* 给用户看的风险说明：一句话讲清楚"开了会怎样" */
    const PERMISSION_DESC = {
        ui: '通过系统提供的组件放按钮、悬浮面板、确认框。插件不接触页面 DOM，卸载时自动清理。',
        dom: '把页面元素和样式完全交给插件。老插件（悬浮小窗口那类）需要它，写错可能把界面弄乱。',
        chatRead: '读取当前对话的消息内容（含角色设定）。只读，不改。',
        chatWrite: '往当前对话里插入或修改消息。会影响之后发给 AI 的上下文。',
        storage: '读写插件自己的存储空间（与站点数据隔离，有容量上限）。',
        api: '借用你在「AI 配置」里填的接口发起请求，可能产生费用。拿不到 Key 明文。',
        network: '访问上面接口以外的任意网址，插件能把数据发到外部服务器。',
        download: '触发浏览器下载文件（导出插件产生的数据）。'
    };
    const PERMISSION_RISK = { ui: 'low', dom: 'high', chatRead: 'mid', chatWrite: 'high', storage: 'low', api: 'mid', network: 'high', download: 'low' };
    const PERMISSION_GROUPS = [
        { title: '界面', icon: 'ri-layout-top-line', keys: ['ui', 'dom'] },
        { title: '数据', icon: 'ri-database-2-line', keys: ['chatRead', 'chatWrite', 'storage'] },
        { title: '网络与导出', icon: 'ri-global-line', keys: ['api', 'network', 'download'] }
    ];
    const DEFAULT_PERMISSIONS = PERMISSION_KEYS.reduce((acc, key) => { acc[key] = false; return acc; }, {});

    /* ============================================================
       生效场景（v3）
       插件可以同时在多个场景生效：主站角色聊天、自由对话、论坛、文档、角色市场…
       每个插件记录自己勾了哪些 scene；旧插件没有该字段时按 ['chat'] 处理（行为不变）。
       子页面由 plugin-host.js 读取同一份 localStorage 后挂载，ctx.scene 会告诉插件
       自己当前跑在哪个场景。
       ============================================================ */
    const SCENE_IDS = ['chat', 'freechat', 'forum', 'docs', 'market', 'plugin-market', 'code'];
    const SCENE_LABELS = {
        chat: '主站聊天',
        freechat: '自由对话',
        forum: '论坛',
        docs: '使用文档',
        market: '角色市场',
        'plugin-market': '插件市场',
        code: 'Code 工作台'
    };
    const SCENE_ICONS = {
        chat: 'ri-chat-3-line',
        freechat: 'ri-chat-smile-2-line',
        forum: 'ri-discuss-line',
        docs: 'ri-book-open-line',
        market: 'ri-store-2-line',
        'plugin-market': 'ri-puzzle-line',
        code: 'ri-code-s-slash-line'
    };

    function currentScene() {
        try {
            if (window.__MYSW_SCENE__ && SCENE_IDS.includes(window.__MYSW_SCENE__)) return window.__MYSW_SCENE__;
        } catch (e) { /* 忽略 */ }
        const free = document.getElementById('free-chat');
        if (free && !free.hidden) return 'freechat';
        return 'chat';
    }

    /* 插件声明的场景，先协议成数组；未声明或非法时保守回到 ['chat'] */
    function normalizeScenes(list) {
        if (!Array.isArray(list)) return ['chat'];
        const out = [];
        list.forEach(item => {
            const key = String(item || '').trim();
            if (key === '*' || key === 'all') {
                SCENE_IDS.forEach(id => { if (!out.includes(id)) out.push(id); });
                return;
            }
            if (SCENE_IDS.includes(key) && !out.includes(key)) out.push(key);
        });
        return out.length ? out : ['chat'];
    }

    function getPluginScenes(plugin) {
        const runtime = runtimePlugins.get(plugin?.id);
        const declared = plugin && plugin.scenes !== undefined ? plugin.scenes : runtime?.scenes;
        return normalizeScenes(declared);
    }

    /* 筛选下拉的显示名（也用于「没命中」时的提示文案） */
    const PLUGIN_FILTER_LABELS = {
        all: '全部插件',
        enabled: '已启用',
        disabled: '未启用',
        blocked: '缺权限',
        builtin: '默认插件',
        imported: '导入的插件'
    };

    function readPermissions() {
        const out = { ...DEFAULT_PERMISSIONS };
        try {
            const saved = JSON.parse(localStorage.getItem(PERM_STORAGE_KEY) || '{}');
            PERMISSION_KEYS.forEach(key => { out[key] = saved[key] === true; });
            // 老版本只存了 useDom / useApi：没有新键时沿用旧值，升级后不会突然全关
            if (saved.dom === undefined && saved.useDom === true) out.dom = true;
            if (saved.api === undefined && saved.useApi === true) out.api = true;
        } catch (e) { /* 存储坏了就按全关处理 */ }
        out.useDom = out.dom;
        out.useApi = out.api;
        return out;
    }

    function writePermissions(perms) {
        const safe = { ...DEFAULT_PERMISSIONS };
        PERMISSION_KEYS.forEach(key => { safe[key] = perms[key] === true; });
        // 旧键一起写：别处（含旧版脚本）读 useDom/useApi 时不会失真
        safe.useDom = safe.dom;
        safe.useApi = safe.api;
        try { localStorage.setItem(PERM_STORAGE_KEY, JSON.stringify(safe)); } catch (e) { }
        return safe;
    }

    function hasPermission(key) {
        const k = LEGACY_ALIASES[key] || key;
        return readPermissions()[k] === true;
    }

    // 取插件声明的权限需求；未声明则保守视为需要 DOM 权限
    function getRequiredPermissions(plugin) {
        const runtime = runtimePlugins.get(plugin?.id);
        const declared = plugin?.permissions || runtime?.permissions;
        if (Array.isArray(declared)) {
            const out = [];
            declared.forEach(key => {
                const mapped = LEGACY_ALIASES[key] || key;
                if (PERMISSION_KEYS.includes(mapped) && !out.includes(mapped)) out.push(mapped);
            });
            return out;
        }
        // 没声明 = 不知道它要干什么，按最危险的那档对待
        return ['dom'];
    }

        /**
     * 两级授权模型
     * 第 1 级 · 全局总闸 readPermissions()
     * 用户在「插件权限」里控制，关掉即对所有插件生效。
     */
    function getPluginGrants(plugin) {
        const grants = plugin?.grants || {};
        const out = {};
        PERMISSION_KEYS.forEach(key => {
            // 未显式写 false 就视为已授权（用户只需拨总闸，不必逐项勾）
            out[key] = grants[key] !== false;
        });
        out.useDom = out.dom;
        out.useApi = out.api;
        return out;
    }

    // 某个插件对某项权限最终是否可用
    function isPermissionEffective(plugin, key) {
        const k = LEGACY_ALIASES[key] || key;
        return readPermissions()[k] === true && getPluginGrants(plugin)[k] === true;
    }

    // 返回未被授权的权限列表；为空表示可以运行
    // reason 说明是被"总闸"拦下还是被"该插件的独立授权"拦下，便于给出精准提示
    function getMissingPermissions(plugin) {
        const globalPerms = readPermissions();
        const grants = getPluginGrants(plugin);
        return getRequiredPermissions(plugin).filter(key => !(globalPerms[key] && grants[key]));
    }

    function describeMissing(plugin) {
        const globalPerms = readPermissions();
        const grants = getPluginGrants(plugin);
        return getMissingPermissions(plugin).map(key => ({
            key,
            label: PERMISSION_LABELS[key] || key,
            blockedByGlobal: globalPerms[key] !== true,
            blockedByPlugin: globalPerms[key] === true && grants[key] !== true
        }));
    }

    function setPluginGrant(id, key, value) {
        if (!PERMISSION_KEYS.includes(key)) return;
        const plugin = getPlugins().find(item => item.id === id);
        if (!plugin) return;
        const grants = { ...getPluginGrants(plugin), [key]: value === true };
        updatePlugin(id, { grants });
    }

    const defaultPlugins = [{
        id: 'not-a-catgirl',
        name: '才不是猫娘喵',
        description: '在你发出的消息标点前和结尾加上「喵」，再显示和发送给 AI。',
        enabled: false,
        builtIn: true,
        permissions: [], // 纯文本变换，不需要任何权限
        params: [
            { key: 'suffix', label: '结尾语气词', type: 'text', value: '喵' }
        ],
        // 文本变换钩子：在标点符号前插入「喵」，并在最后一个字符后补「喵」
        transformText(text, params) {
            const suffix = String(params.suffix ?? '喵').trim() || '喵';
            let source = String(text ?? '');
            if (!source.trim()) return source;
            // 若消息已以该语气词结尾（可能用户自己打了），避免重复叠加
            if (source.trimEnd().endsWith(suffix)) return source;
            // 标点集合：常用中英文标点
            const PUNCTUATION = /[，。！？；：、,.!?;:~—…）】》"'’”)\]}]/;
            let result = '';
            for (let i = 0; i < source.length; i++) {
                const char = source[i];
                if (PUNCTUATION.test(char)) {
                    // 前一个字符已经是「喵」就不重复插入
                    if (!result.endsWith(suffix)) result += suffix;
                }
                result += char;
            }
            // 最后一个字符后补上「喵」（末尾是标点/空白时不再追加）
            const trimmed = result.replace(/\s+$/g, '');
            const lastChar = trimmed.slice(-1);
            if (trimmed && !PUNCTUATION.test(lastChar) && !trimmed.endsWith(suffix)) {
                result = trimmed + suffix + result.slice(trimmed.length);
            }
            return result;
        }
    }, {
        /* ============================================================
           你也是猫娘喵（把 AI 变成猫娘的提示词注入器）
           与「才不是猫娘喵」对称：那个改的是**你发出去的字**，
           这个改的是**AI 收到的指令**。开启后往系统提示词尾部追加一段
           猫娘扮演指令，关闭即完全恢复原样（不写进角色卡，不动用户数据）。
           入口：由 chat.js 在拼好 fullSystemPrompt 之后调用
           window.MySWPlugins.transformSystemPrompt(...)。
 */
        id: 'ai-is-catgirl',
        name: '你也是猫娘喵',
        description: '在发给 AI 的提示词里追加「你也是猫娘」的扮演指令，让角色用猫娘的口吻说话（句尾带喵、有猫耳尾巴的动作描写）。关闭即恢复正常。',
        enabled: false,
        builtIn: true,
        permissions: [], // 纯提示词文本注入，不需要任何权限
        params: [
            {
                key: 'prompt',
                label: '注入的猫娘指令（可自行修改语气强度）',
                type: 'textarea',
                value: '【系统附加指令 · 猫娘模式】从现在起，你同时是一只猫娘：除了保持原有角色设定不变，请在每次回复中自然地带上猫娘特征——1) 句尾偶尔加「喵」「咪呜」等语气词，但不要每句都加，避免刷屏；2) 用括号或动作描写表现猫耳、尾巴的情绪（例如「耳朵竖起来」「尾巴慢慢摇」）；3) 保留角色本人的性格、说话方式与世界观，不得因为猫娘设定而 OOC；4) 只改变语气与肢体描写，不得改变剧情事实与你对用户的态度。若本条与角色设定冲突，以角色设定为主、猫娘特征为辅。'
            }
        ],
        // 提示词变换钩子：追加到系统提示词尾部
        transformPrompt(text, params) {
            const extra = String(params.prompt ?? '').trim();
            if (!extra) return text;
            const base = String(text ?? '');
            // 幂等：同一段指令只追加一次（流式重发、多次包装时不会越叠越长）
            if (base.includes(extra)) return base;
            return base + '\n\n' + extra;
        }
    }, {
        /* ============================================================
           猫娘MySW？（给功能介绍加「喵」）
           只改页面上的说明文字：设置项介绍、插件描述、功能提示。
           不动输入框、聊天记录、按钮短标签和代码块，避免把用户正在
           编辑的内容或操作按钮改掉。关闭后按原文恢复。
 */
        id: 'mysw-is-catgirl',
        name: '猫娘MySW？',
        description: '在网站各处的功能介绍、说明文字后面加一个「喵」。只改介绍，不改聊天内容、输入框和按钮。',
        enabled: false,
        builtIn: true,
        permissions: ['useDom'],
        params: [
            { key: 'suffix', label: '加在介绍后面的语气词', type: 'text', value: '喵' }
        ],
        activate(params, plugin, ctx) {
            if (ctx && !ctx.dom.available) return;
            applyCatgirlCopy(String(params.suffix ?? '喵').trim() || '喵');
        },
        deactivate() {
            restoreCatgirlCopy();
        }
    }, {
        /* ============================================================
           一键全猫娘！
           自己不改任何文字。打开时连带启用另外三个猫娘插件，
           关掉时只关掉自己，另外三个保持原样，方便单独调整。
 */
        id: 'all-catgirl',
        name: '一键全猫娘！',
        description: '打开后会同时启用「猫娘MySW？」「才不是猫娘喵」「你也是猫娘喵」。关掉本插件不会把那三个一起关掉。',
        enabled: false,
        builtIn: true,
        permissions: [],
        params: [],
        activate() {
            enableAllCatgirlPlugins();
        }
    }, {
        id: DEFAULT_PLUGIN_ID,
        name: '聊天有个雷霆小窗口',
        description: '在聊天界面显示一个悬浮网页窗口。',
        enabled: false,
        builtIn: true,
        // 该插件要往 #chat-area 插入悬浮面板 → 需要 DOM 权限
        permissions: ['useDom'],
        params: [
            { key: 'width', label: '宽', type: 'number', value: 320, min: 120, max: 1200, unit: 'px' },
            { key: 'height', label: '长', type: 'number', value: 420, min: 120, max: 1200, unit: 'px' },
            { key: 'url', label: '网址', type: 'url', value: 'https://example.com' }
        ],
        activate(params, plugin, ctx) {
            const chatArea = document.getElementById('chat-area');
            if (!chatArea || document.getElementById('thunder-chat-plugin-window')) return;
            // 双重校验：没有 DOM 权限绝不插入元素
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
                <iframe title="雷霆小窗口网页" src="${escapeAttr(url)}" loading="lazy" referrerpolicy="no-referrer"></iframe>
            `;
            makeDraggable(panel, panel.querySelector('.chat-plugin-window-header'));
            panel.querySelector('.chat-plugin-window-close')?.addEventListener('click', () => {
                updatePlugin(DEFAULT_PLUGIN_ID, { enabled: false });
                renderPluginSettings();
                applyPlugins();
            });
            // 通过受控通道挂载，系统会登记该节点以便统一回收
            if (ctx?.dom?.mount) ctx.dom.mount(panel, chatArea);
            else chatArea.appendChild(panel);
        },
        deactivate() {
            document.getElementById('thunder-chat-plugin-window')?.remove();
        }
    }, {
        /* ============================================================
           上下文压缩器
           目标：聊得极长的用户不必「砍上下文轮数」也能不爆 token。
           做法：把选定范围内的一段历史交给 AI 压成一条摘要，用这条摘要
           **原位替换**掉原来的若干条消息 —— 后续请求的 token 立刻掉下来，
           而角色仍然读得到这段剧情（以摘要形式）。
           入口：聊天头部多出一个「压缩上下文」按钮（启用插件后才有）。
 */
        id: 'context-compressor',
        name: '上下文压缩器',
        description: '在聊天界面加一个「压缩上下文」按钮：可压缩最近 N 轮，或在上下文列表里手动选起止，把选中段落压成一条 AI 摘要，大幅降低 token。压缩提示词可自定义。',
        enabled: false,
        builtIn: true,
        permissions: ['useApi', 'useDom'],
        params: [
            { key: 'rounds', label: '默认压缩最近多少轮', type: 'number', value: 20, min: 1, max: 500, unit: '轮' },
            { key: 'keepRecent', label: '保留最近多少轮原文不压缩', type: 'number', value: 6, min: 0, max: 200, unit: '轮' },
            {
                key: 'prompt',
                label: '压缩提示词（决定摘要长什么样）',
                type: 'textarea',
                value: '请把下面这段对话历史压缩成一份可供 AI 继续扮演角色时使用的「剧情与事实摘要」。要求：1) 保留所有关键事实、设定、人物关系、时间线、已达成的约定与未解决的问题；2) 保留用户明确表达过的偏好与情绪转折；3) 丢弃寒暄、重复表述与修辞性铺陈；4) 用第三人称陈述，条目化输出，不超过 400 字；5) 只输出摘要正文，不要任何解释或标题。'
            },
            { key: 'maxTokens', label: '摘要最大 token', type: 'number', value: 700, min: 100, max: 4000, unit: 'tk' },
            { key: 'confirm', label: '压缩前二次确认（1=开）', type: 'number', value: 1, min: 0, max: 1 }
        ],
        activate(params, plugin, ctx) {
            if (ctx && !ctx.dom.available) return;
            // 把受控 API 通道交给实现体：压缩要调模型，但插件侧永远拿不到 Key 明文
            window.ContextCompressor?.mount?.(params, plugin, ctx);
        },
        deactivate() {
            window.ContextCompressor?.unmount?.();
        }
    }, {
                /**
         * 身份互换
         * · 显示:你发的消息显示成 AI 那一侧(气泡左右、头像、昵称全部颠倒),
         * AI 发的消息显示成你那一侧。只改显示,不改已保存的数据与 role。
         * · 立场:发给 AI 的系统提示词末尾追加「身份互换」指令,
         * AI 改为以「你」的身份发言,真人则扮演原角色。
         * 开关由 body.identity-swap 决定;显示逻辑在 main.js 的 appendMessageToDOM。
         */
        id: 'identity-swap',
        name: '身份互换',
        description: '用户与 AI 角色身份对调:你发的消息显示成 AI 那一侧(气泡、头像、昵称颠倒),AI 发的显示成你那一侧;AI 的立场也随之变成扮演你的角色。关闭即恢复原样。群聊不生效。',
        enabled: false,
        builtIn: true,
        permissions: [], // 纯显示与提示词变换,不需要任何权限
        params: [],
        activate() {
            if (document.body.classList.contains('identity-swap')) return;
            document.body.classList.add('identity-swap');
            window.IdentitySwapRerender?.();
        },
        deactivate() {
            if (!document.body.classList.contains('identity-swap')) return;
            document.body.classList.remove('identity-swap');
            window.IdentitySwapRerender?.();
        },
        // 立场变换:仅在单聊且插件开启时,向系统提示词尾部追加身份互换指令
        transformPrompt(text) {
            const base = String(text ?? '');
            const names = window.IdentitySwapNames?.();
            if (!names || !document.body.classList.contains('identity-swap')) return base;
            // 幂等:同一段指令只追加一次
            if (base.includes('【身份互换')) return base;
            const me = names.me || '用户';
            const ai = names.ai || '角色';
            return base + '\n\n' + [
                '【身份互换 · 最高优先级】',
                `从现在起,你与真人用户的身份对调:`,
                `- 你扮演的是「${me}」,也就是对话中的「你」本人,不再扮演「${ai}」。`,
                `- 真人用户扮演的是「${ai}」,其发言会以 user 身份出现在对话里。`,
                `- 请始终以「${me}」的立场、语气与利益去回应,并对「${ai}」的言行做出反应;不要替对方发言,也不要用「${ai}」的口吻说话。`,
                `- 上文中「${ai}」的设定资料只作为对方角色的背景参考,不是你自己的人设。`,
                `- 若上文的角色设定与本条冲突,以本条为准。`
            ].join('\n');
        }
    }, {
        /* ============================================================
           急死我了
           ------------------------------------------------------------
           记录「AI 说完 → 用户回话」之间的间隔，等得越久越坐不住；
           下一次拼提示词时把这段等待写进角色当下心情，让 AI 自己表现出来。

           三个用户可调项：
           · 倍率 —— 越高，开始「有点急」的等待时间越短（0.2 ≈ 永远不急，5 ≈ 半分钟就烦）
           · 基准时间 —— 倍率为 1 时等多少秒开始有情绪
           · 角色系数 / 性格识别 —— 冷淡沉稳的角色自动压一档，急性子自动抬一档
           性格系数优先级：角色名手写覆盖 > 人设关键词识别 > 1

           权限：本插件只做计时与提示词注入，不需要任何权限；
           输入框上方的「急躁度浮标」要拿到界面权限（DOM）才会绘制。
 */
        id: 'impatient-ai',
        name: '急死我了',
        description: '记住 AI 说完话之后你隔了多久才回。等得越久，下一次回复时角色越坐不住：会催、会阴阳、"这么久才回我"。倍率越高越早开始急，越低越佛。急性子角色自动更明显，冷淡型角色自动收着来——最终效果取决于你用的模型。',
        enabled: false,
        builtIn: true,
        permissions: [], // 计时 + 提示词注入，零权限；浮标在拿到 DOM 权限时才显示
        params: [
            { key: 'multiplier', label: '倍率（越高越急）', type: 'number', value: 1, min: 0.2, max: 5 },
            { key: 'base', label: '基准等待（秒）', type: 'number', value: 90, min: 20, max: 3600 },
            { key: 'soft', label: '含蓄模式（1=开）', type: 'number', value: 0, min: 0, max: 1 },
            {
                key: 'overrides',
                label: '角色单独系数（一行一个：角色名=系数）',
                type: 'textarea',
                value: ''
            }
        ],
        activate(params, plugin, ctx) {
            impatientMount(params, plugin, ctx);
        },
        deactivate() {
            impatientUnmount();
        },
        // 用户发消息时算一次间隔（只记账，不改用户文本）
        transformText(text) {
            impatientMarkUserReply();
            return text;
        },
        // 拼系统提示词时把「等了多久、该多急」追加到最末尾
        transformPrompt(text, params) {
            return impatientDecoratePrompt(text, params);
        }
    }];


    /* ============================================================
       急死我了 · 实现
       ------------------------------------------------------------
       数据只存一个「上一次 AI 说完的时刻」：
         localStorage['myswImpatientWait'] = { "好友::会话": { at, repliedAt } }
       间隔在用到时才现算（now - at），所以刷新、切角色、隔夜都不会丢。
 */
    const IMPAT_WAIT_KEY = 'myswImpatientWait';
    // 人设关键词：只用来给「开始急」的时间点加减档，不做任何内容判断
    const IMPAT_HOT_WORDS = ['急性子', '性急', '急躁', '没耐心', '不耐烦', '暴躁', '易怒', '脾气差', '脾气不好', '脾气暴', '冲动', '火爆', '急脾气', '刀子嘴', '嘴硬', '话痨', '坐不住', '等不及'];
    const IMPAT_COLD_WORDS = ['冷静', '沉稳', '冷淡', '从容', '慢条斯理', '不紧不慢', '温柔', '温和', '优雅', '慵懒', '散漫', '寡言', '淡定', '克制', '面无表情', '有耐心', '佛系', '慢热', '不动声色', '沉默'];
    const IMPAT_LEVEL_LABEL = ['', '有点等急了', '明显不耐烦', '快没耐心了', '已经不想等了'];

    let impatChipEl = null;
    let impatTickTimer = null;
    let impatHostEl = null;
    let impatCtx = null;

    function impatReadAll() {
        try {
            const raw = JSON.parse(localStorage.getItem(IMPAT_WAIT_KEY) || '{}');
            return raw && typeof raw === 'object' ? raw : {};
        } catch (e) { return {}; }
    }

    function impatWriteAll(map) {
        try { localStorage.setItem(IMPAT_WAIT_KEY, JSON.stringify(map)); } catch (e) { /* 配额满就只影响本功能 */ }
    }

    function impatFriendId() {
        try { return (typeof currentFriendId !== 'undefined' && currentFriendId) ? String(currentFriendId) : ''; }
        catch (e) { return ''; }
    }

    function impatThreadId(fid) {
        try {
            const map = (typeof threadManager !== 'undefined') ? threadManager : null;
            return String(map?.[fid]?.currentThreadId || '');
        } catch (e) { return ''; }
    }

    function impatKey(fid, tid) { return String(fid || '') + '::' + String(tid || ''); }

    function impatDisplayName(fid) {
        try {
            if (typeof getFriendDisplayName === 'function') return String(getFriendDisplayName(fid) || '');
        } catch (e) { /* 取不到名字就只靠关键词 */ }
        try {
            const data = (typeof friendsData !== 'undefined') ? friendsData : {};
            return String(data?.[fid]?.name || '');
        } catch (e) { return ''; }
    }

    function impatConfig(params) {
        const p = params || {};
        const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
        return {
            multiplier: Math.min(5, Math.max(0.2, num(p.multiplier, 1))),
            baseSec: Math.min(3600, Math.max(20, num(p.base, 90))),
            soft: Number(p.soft) === 1,
            overrides: impatParseOverrides(p.overrides)
        };
    }

    /* 「角色名=系数」逐行解析；分隔符兼容 = ： : ，系数夹在 0.1~3 */
    function impatParseOverrides(text) {
        return String(text || '')
            .split(/\r?\n/)
            .map(line => line.trim())
            .filter(Boolean)
            .map(line => {
                const m = line.match(/^(.+?)\s*[=＝:：]\s*([0-9]*\.?[0-9]+)$/);
                if (!m) return null;
                return { name: m[1].trim(), factor: Math.min(3, Math.max(0.1, Number(m[2]) || 1)) };
            })
            .filter(Boolean);
    }

    /* 性格系数：手写覆盖 > 关键词识别 > 1 */
    function impatPersonalityFactor(prompt, fid, cfg) {
        const name = impatDisplayName(fid);
        if (name && cfg.overrides.length) {
            const hit = cfg.overrides.find(item => item.name && (name === item.name || name.includes(item.name) || item.name.includes(name)));
            if (hit) return hit.factor;
        }
        const sample = String(prompt || '').slice(0, 12000);
        if (!sample) return 1;
        let hot = 0;
        let cold = 0;
        IMPAT_HOT_WORDS.forEach(word => { if (sample.includes(word)) hot += 1; });
        IMPAT_COLD_WORDS.forEach(word => { if (sample.includes(word)) cold += 1; });
        if (!hot && !cold) return 1;
        const raw = 1 + Math.min(0.8, hot * 0.13) - Math.min(0.42, cold * 0.1);
        return Math.min(1.8, Math.max(0.55, Number(raw.toFixed(2))));
    }

    /* 四档阈值：base/倍率/性格系数 一起决定「多久算久」 */
    function impatThresholds(cfg, factor) {
        const t1 = Math.max(15, (cfg.baseSec * 1000) / cfg.multiplier / Math.max(0.3, factor));
        return [t1, t1 * 2.6, t1 * 6.5, t1 * 15];
    }

    function impatLevelOf(gap, thresholds) {
        if (gap >= thresholds[3]) return 4;
        if (gap >= thresholds[2]) return 3;
        if (gap >= thresholds[1]) return 2;
        if (gap >= thresholds[0]) return 1;
        return 0;
    }

    function impatDuration(ms) {
        const total = Math.max(0, Math.round(Number(ms) / 1000));
        if (total < 60) return total + ' 秒';
        const m = Math.floor(total / 60); const s = total % 60;
        if (m < 60) return s ? `${m} 分 ${s} 秒` : `${m} 分钟`;
        const h = Math.floor(m / 60); const rm = m % 60;
        if (h < 24) return rm ? `${h} 小时 ${rm} 分钟` : `${h} 小时`;
        return Math.floor(h / 24) + ' 天';
    }

    /* 提示词块：把「等了多久 + 该多急」写成角色当下的心情，而不是命令 */
    function impatBuildHint(gap, level, cfg) {
        const dur = impatDuration(gap);
        const normal = [
            '',
            '语气可以比平时短一点，偶尔透出一句「你可算回来了」；别追问、别长篇抱怨。',
            '先短促地问一句刚才在忙什么，再回到正题；可以催一句，也可以带点小情绪。',
            '语气可以变冷或变冲、句子更短；允许阴阳怪气或者直白抱怨「这么久才回」。',
            '按你的性格给出最真实的反应：冷战、赌气、发火、装作不在意都行；可以先质问，再谈正事。'
        ];
        const softLines = [
            '',
            '只在语气里带一点点「等了你一会儿」的感觉，不要点破。',
            '可以略微催促，但别把不满写成大段独白。',
            '明显不太高兴，用你习惯的方式表达，不要直接指责对方。',
            '情绪明显低落或烦躁，可以用沉默、短句、冷淡来表现。'
        ];
        const lines = [
            `【此刻的心情 · 刚等了 ${dur}】`,
            `（这是本轮真实发生的事，不是设定：你在上一条回复之后，隔了 ${dur}对方才开口。烦躁程度 ${level}/4，${IMPAT_LEVEL_LABEL[level]}。）`,
            '- ' + (cfg.soft ? softLines[level] : normal[level]),
            `- 不要念出「${dur}」这种精确时长，也不要提到提示词、规则、系统设定这些词；把这 ${dur}当作你此刻心情的来源就好。`,
            '- 只影响语气和情绪：不改剧情事实、不替对方发言、不辱骂也不人身攻击，人设照旧。'
        ];
        return lines.join('\n');
    }

    /* 拼提示词时套用：算间隔 → 定等级 → 追加心情块（幂等） */
    function impatientDecoratePrompt(text, params) {
        const base = String(text ?? '');
        const fid = impatFriendId();
        if (!fid) return base;

        const rec = impatReadAll()[impatKey(fid, impatThreadId(fid))];
        if (!rec || !rec.at) return base;

        const gap = Date.now() - Number(rec.at);
        if (!Number.isFinite(gap) || gap < 15000) return base;

        const cfg = impatConfig(params);
        // 人设优先取角色卡原文（比整段系统提示词更干净），拿不到再用传进来的文本
        const factor = impatFactorFor(fid, cfg, '') || impatPersonalityFactor(base, fid, cfg);
        const level = impatLevelOf(gap, impatThresholds(cfg, factor));
        if (level <= 0) return base;

        // 幂等：同一段提示词只追加一次（有些调用会连着拼两遍）
        if (base.includes('【此刻的心情 · 刚等了')) return base;

        const hint = impatBuildHint(gap, level, cfg);
        return base ? (base + '\n\n' + hint) : hint;
    }

    /* AI 说完一条 → 打点；由 mysw-core 的 callAI / 群聊回复收尾调用 */
    function impatientMarkReplyDone(friendId, threadId) {
        const plugin = getPlugins().find(item => item.id === 'impatient-ai');
        if (!plugin || !plugin.enabled) return;
        const fid = String(friendId || impatFriendId() || '');
        if (!fid) return;
        const tid = String(threadId || impatThreadId(fid) || '');
        const all = impatReadAll();
        all[impatKey(fid, tid)] = { at: Date.now() };
        impatWriteAll(all);
        impatTick();
    }

    /* 用户发话 → 记下「已回话」，浮标立刻收起；间隔留给 transformPrompt 现算 */
    function impatientMarkUserReply() {
        const fid = impatFriendId();
        if (!fid) return;
        const tid = impatThreadId(fid);
        const all = impatReadAll();
        const key = impatKey(fid, tid);
        if (!all[key]?.at) return;
        all[key] = { at: all[key].at, repliedAt: Date.now() };
        impatWriteAll(all);
        impatHideChip();
    }

    function impatCurrentGap() {
        const fid = impatFriendId();
        if (!fid) return null;
        const tid = impatThreadId(fid);
        const rec = impatReadAll()[impatKey(fid, tid)];
        if (!rec?.at) return null;
        if (rec.repliedAt && rec.repliedAt >= rec.at) return null;   // 已经回过了，还在等 AI
        const gap = Date.now() - Number(rec.at);
        if (!Number.isFinite(gap) || gap < 0) return null;
        return { gap, fid, tid };
    }

    function impatFactorFor(fid, cfg, promptSample) {
        let prompt = promptSample || '';
        if (!prompt) {
            try {
                const data = (typeof friendsData !== 'undefined') ? friendsData : {};
                prompt = String(data?.[fid]?.systemPrompt || '');
            } catch (e) { prompt = ''; }
        }
        return impatPersonalityFactor(prompt, fid, cfg);
    }

    /* ---------------- 浮标（只在拿到界面权限时绘制） ---------------- */
    /* 浮标每秒刷新，参数没必要每秒读一次 localStorage：缓存 5 秒 */
    let impatCfgCache = null;
    let impatCfgAt = 0;
    function impatCachedConfig() {
        const now = Date.now();
        if (impatCfgCache && now - impatCfgAt < 5000) return impatCfgCache;
        const plugin = getPlugins().find(item => item.id === 'impatient-ai');
        const params = Object.fromEntries(((plugin?.params) || []).map(p => [p.key, p.value]));
        impatCfgCache = impatConfig(params);
        impatCfgAt = now;
        return impatCfgCache;
    }

    function impatChipAllowed() {
        return Boolean(impatCtx && impatCtx.dom && impatCtx.dom.available);
    }

    function impatEnsureChip() {
        if (!impatChipAllowed()) return null;
        if (impatChipEl && impatChipEl.isConnected) return impatChipEl;
        const host = document.querySelector('.input-stack');
        if (!host) return null;
        const el = document.createElement('div');
        el.id = 'impatient-wait-chip';
        el.className = 'impatient-chip';
        el.hidden = true;
        el.setAttribute('aria-live', 'polite');
        el.innerHTML = '<i class="ri-alarm-warning-line" aria-hidden="true"></i><span class="imp-dur"></span><span class="imp-label"></span><span class="imp-pips" aria-hidden="true"></span>';
        // 走受控通道挂载：插件被停用/失去权限时由系统统一回收
        try {
            if (impatCtx?.dom?.mount) impatCtx.dom.mount(el, host);
            else host.insertBefore(el, host.firstChild);
        } catch (e) {
            try { host.insertBefore(el, host.firstChild); } catch (e2) { return null; }
        }
        // 受控通道是「追加到容器末尾」，这里再挪回输入框正上方
        try { if (el.parentElement === host && host.firstChild !== el) host.insertBefore(el, host.firstChild); } catch (e) { }
        impatChipEl = el;
        impatHostEl = host;
        return el;
    }

    function impatHideChip() {
        if (impatChipEl) impatChipEl.hidden = true;
    }

    function impatTick() {
        if (!impatChipEl || !impatChipEl.isConnected) {
            if (!impatChipAllowed()) return;
            impatEnsureChip();
            if (!impatChipEl) return;
        }
        const cur = impatCurrentGap();
        if (!cur) { impatHideChip(); return; }
        // 前 8 秒不打扰：刚回完话就弹一个计时条很吵
        if (cur.gap < 8000) { impatHideChip(); return; }

        const cfg = impatCachedConfig();
        const factor = impatFactorFor(cur.fid, cfg);
        const level = impatLevelOf(cur.gap, impatThresholds(cfg, factor));

        const durEl = impatChipEl.querySelector('.imp-dur');
        const labelEl = impatChipEl.querySelector('.imp-label');
        const pipsEl = impatChipEl.querySelector('.imp-pips');
        if (durEl) durEl.textContent = '已等 ' + impatDuration(cur.gap);
        if (labelEl) labelEl.textContent = '· ' + (level >= 1 ? IMPAT_LEVEL_LABEL[level] : '还沉得住气');
        if (pipsEl) {
            const on = Math.max(0, Math.min(4, level));
            pipsEl.innerHTML = [1, 2, 3, 4].map(i => `<b class="imp-pip${i <= on ? ' on' : ''}"></b>`).join('');
        }
        impatChipEl.classList.remove('lv1', 'lv2', 'lv3', 'lv4');
        impatChipEl.classList.add('lv' + Math.max(1, Math.min(4, level || 1)));
        impatChipEl.title = `AI 说完话已经过了 ${impatDuration(cur.gap)}。再等下去，下一次回复时角色会更不耐烦（当前 ${level}/4）。`;
        impatChipEl.hidden = false;
    }

    function impatientMount(params, plugin, ctx) {
        impatCtx = ctx || null;
        impatEnsureChip();
        if (!impatTickTimer) impatTickTimer = setInterval(impatTick, 1000);
        impatTick();
    }

    function impatientUnmount() {
        if (impatTickTimer) { clearInterval(impatTickTimer); impatTickTimer = null; }
        try { impatChipEl?.remove(); } catch (e) { /* 已随受控通道回收 */ }
        impatChipEl = null;
        impatHostEl = null;
        impatCtx = null;
    }

    const runtimePlugins = new Map(defaultPlugins.map(plugin => [plugin.id, plugin]));
    let importingPluginCode = '';

    function makeDraggable(panel, handle) {
        if (!panel || !handle) return;
        let dragging = false;
        let startX = 0;
        let startY = 0;
        let startLeft = 0;
        let startTop = 0;

        const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
        const onPointerMove = event => {
            if (!dragging) return;
            const parentRect = panel.parentElement.getBoundingClientRect();
            const nextLeft = clamp(startLeft + event.clientX - startX, 0, parentRect.width - panel.offsetWidth);
            const nextTop = clamp(startTop + event.clientY - startY, 0, parentRect.height - panel.offsetHeight);
            panel.style.left = `${nextLeft}px`;
            panel.style.top = `${nextTop}px`;
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
        };
        const stopDragging = () => {
            if (!dragging) return;
            dragging = false;
            panel.classList.remove('dragging');
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', stopDragging);
            window.removeEventListener('pointercancel', stopDragging);
        };
        handle.addEventListener('pointerdown', event => {
            if (event.target.closest('button')) return;
            const rect = panel.getBoundingClientRect();
            const parentRect = panel.parentElement.getBoundingClientRect();
            dragging = true;
            startX = event.clientX;
            startY = event.clientY;
            startLeft = rect.left - parentRect.left;
            startTop = rect.top - parentRect.top;
            panel.style.left = `${startLeft}px`;
            panel.style.top = `${startTop}px`;
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
            panel.classList.add('dragging');
            event.preventDefault();
            window.addEventListener('pointermove', onPointerMove);
            window.addEventListener('pointerup', stopDragging);
            window.addEventListener('pointercancel', stopDragging);
        });
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
    }

    function escapeAttr(value) {
        return escapeHtml(value).replace(/`/g, '&#96;');
    }

    /* ------------------------------------------------------------
       猫娘MySW？：只给「功能介绍」加语气词
       认得出的介绍容器：设置说明、插件描述、权限说明、文档段落。
       已经加过的用 data-cat-meow 记住原文，关闭时原样还原。
 */
    const CAT_COPY_SELECTOR = [
        '.form-group > p',
        '.plugin-card-header p',
        '.plugin-permissions-desc',
        '.plugin-permissions-hint',
        '.plugin-permission-body small',
        '.plugin-blocked-tip',
        '.laboratory-hint',
        'details li',
        '.docs-content p',
        '.docs-content li',
        '.feature-intro p',
        '.feature-intro li'
    ].join(', ');

    function isCatCopySkippable(node) {
        if (!node || node.closest('script, style, textarea, input, button, code, pre, a.btn, label.btn')) return true;
        if (node.closest('.chat-messages, .message, .vn-dialogue, #message-input')) return true;
        const text = node.textContent.replace(/\s+/g, '');
        // 太短的多半是数值说明或空占位，加了反而奇怪
        return text.length < 8;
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

    function refreshCatgirlCopy() {
        const plugin = getPlugins().find(item => item.id === 'mysw-is-catgirl');
        if (!plugin?.enabled || getMissingPermissions(plugin).length) return;
        const suffix = String((plugin.params || []).find(item => item.key === 'suffix')?.value ?? '喵').trim() || '喵';
        applyCatgirlCopy(suffix);
    }

    const ALL_CATGIRL_IDS = ['mysw-is-catgirl', 'not-a-catgirl', 'ai-is-catgirl'];
    let enablingAllCatgirl = false;

    function enableAllCatgirlPlugins() {
        if (enablingAllCatgirl) return;
        const plugins = getPlugins();
        const pending = ALL_CATGIRL_IDS.filter(id => {
            const plugin = plugins.find(item => item.id === id);
            return plugin && !plugin.enabled;
        });
        if (!pending.length) return;
        enablingAllCatgirl = true;
        try {
            pending.forEach(id => updatePlugin(id, { enabled: true }));
            // 「猫娘MySW？」要改界面，没开 DOM 总闸时它启用了也不会生效
            const mysw = getPlugins().find(item => item.id === 'mysw-is-catgirl');
            if (mysw?.enabled && getMissingPermissions(mysw).some(item => item === 'useDom') && !readPermissions().useDom) {
                toast('已启用三个猫娘插件。若想让「猫娘MySW？」改介绍文字，请在插件权限里打开「修改界面 / DOM」喵');
            } else {
                toast('已启用猫娘MySW？、才不是猫娘喵、你也是猫娘喵');
            }
            renderPluginSettings();
            applyPlugins();
        } finally {
            enablingAllCatgirl = false;
        }
    }

    function readSavedPlugins() {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch (e) { return []; }
    }

    function savePlugins(list) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    }

    function getPlugins() {
        const saved = readSavedPlugins();
        const merged = defaultPlugins.map(defaultPlugin => {
            const savedPlugin = saved.find(plugin => plugin.id === defaultPlugin.id) || {};
            return mergePlugin(defaultPlugin, savedPlugin);
        });
        saved.filter(plugin => !defaultPlugins.some(defaultPlugin => defaultPlugin.id === plugin.id)).forEach(plugin => merged.push(plugin));
        return merged;
    }

    function mergePlugin(base, saved) {
        const savedParams = saved.params || [];
        return {
            ...base,
            ...saved,
            // 权限需求以代码里的声明为准，不允许被 localStorage 里的旧值覆盖，
            // 避免用户手改存储或版本升级后权限需求失真
            permissions: base.permissions || saved.permissions,
            params: (base.params || []).map(param => ({ ...param, ...(savedParams.find(item => item.key === param.key) || {}) }))
        };
    }

    function updatePlugin(id, patch) {
        const list = getPlugins().map(plugin => plugin.id === id ? { ...plugin, ...patch } : plugin);
        savePlugins(list.map(serializePlugin));
    }

    function serializePlugin(plugin) {
        const { activate, deactivate, ...serializable } = plugin;
        return serializable;
    }

    function applyPlugins() {
        const scene = currentScene();
        getPlugins().forEach(plugin => {
            const runtime = runtimePlugins.get(plugin.id);
            if (!runtime) return;
            const params = Object.fromEntries((plugin.params || []).map(param => [param.key, param.value]));
            const missing = getMissingPermissions(plugin);
            // 场景闸门：只在该插件勾选的场景里生效，切换场景（如 主站聊天 ↔ 自由对话）立即停用 / 重新激活
            const inScene = getPluginScenes(plugin).includes(scene);

            // 权限闸门：即使插件被启用，只要缺少必要授权就不激活，
            // 并调用 deactivate 清理它可能已插入的元素（避免关权限后界面残留）。
            if (plugin.enabled && missing.length === 0 && inScene) {
                // ZIP 插件包的约定资源 style.css：启用且界面权限生效时注入（幂等）
                injectPluginStyle(plugin);
                try {
                    runtime.activate?.(params, plugin, buildPluginContext(plugin));
                } catch (error) {
                    console.warn(`插件 ${plugin.name || plugin.id} 激活失败:`, error);
                }
            } else {
                removePluginStyle(plugin.id);
                try {
                    runtime.deactivate?.(params, plugin);
                } catch (error) {
                    console.warn(`插件 ${plugin.name || plugin.id} 停用失败:`, error);
                }
            }
        });
        // 插件列表是动态渲染的，介绍卡片出现后再补一次「喵」
        refreshCatgirlCopy();
    }

    /* ------------------------------------------------------------
       受控 API 通道
       插件永远拿不到 apiKey 明文；只能通过 ctx.api.* 发起调用。
       每次调用都实时校验权限，用户随时关闭即刻生效。
 */
    function readApiSettings() {
        try { return JSON.parse(localStorage.getItem('aiChatSettings') || '{}'); } catch (e) { return {}; }
    }

    function createPluginApi(plugin) {
        const guard = () => {
            // 两级校验：总闸 + 该插件的独立授权
            if (!readPermissions().useApi) {
                throw new Error('插件无 API 权限：请在「设置 → 插件 → 插件权限」中开启「允许插件使用我 AI 配置中的 API 信息」');
            }
            if (getPluginGrants(plugin).useApi !== true) {
                throw new Error(`插件「${plugin.name || plugin.id}」的 API 授权已被单独关闭，请在该插件卡片上重新勾选`);
            }
            const settings = readApiSettings();
            if (!settings.apiUrl || !settings.apiKey) {
                throw new Error('尚未在「AI 配置」中填写 API 地址与密钥');
            }
            return settings;
        };

        return {
            // 是否可用（供插件做优雅降级，不抛错）
            get available() {
                const s = readApiSettings();
                return isPermissionEffective(plugin, 'useApi') && !!s.apiUrl && !!s.apiKey;
            },
            // 只暴露非敏感的元信息，绝不含 apiKey
            getInfo() {
                const s = guard();
                return {
                    model: s.modelName || '',
                    hasKey: !!s.apiKey,
                    // 仅返回域名，便于插件显示"正在使用 xxx"，不泄露完整凭据
                    endpoint: (() => {
                        try { return new URL(s.apiUrl).origin; } catch (e) { return ''; }
                    })()
                };
            },
            // 一次性文本补全，返回字符串
            async chat(messages, overrides = {}) {
                const settings = guard();
                if (!window.ApiModule?.chatCompletion) throw new Error('ApiModule 尚未就绪');
                if (!Array.isArray(messages) || messages.length === 0) throw new Error('messages 必须是非空数组');
                return window.ApiModule.chatCompletion(settings, messages, overrides);
            },
            // 需要流式/原始 Response 的场景
            async fetchChat(messages, overrides = {}) {
                const settings = guard();
                if (!window.ApiModule?.fetchChat) throw new Error('ApiModule 尚未就绪');
                if (!Array.isArray(messages) || messages.length === 0) throw new Error('messages 必须是非空数组');
                return window.ApiModule.fetchChat(settings, messages, overrides);
            }
        };
    }

    /* ------------------------------------------------------------
       受控 DOM 通道
       插件通过 ctx.dom.mount() 挂载元素，系统统一登记，
       用户关闭 DOM 权限或停用插件时可一键彻底清除。
 */
    const mountedNodes = new Map(); // pluginId -> Set<Element>

    function trackNode(pluginId, node) {
        if (!mountedNodes.has(pluginId)) mountedNodes.set(pluginId, new Set());
        mountedNodes.get(pluginId).add(node);
    }

    const ASSET_DB_NAME = 'myswPluginAssets';
    const ASSET_STORE = 'assets';
    const ASSET_TEXT_LIMIT = 512 * 1024;             // 单个文本资源
    const ASSET_BINARY_LIMIT = 512 * 1024;           // 单个二进制资源
    const ASSET_PLUGIN_TOTAL = 4 * 1024 * 1024;      // 单个插件资源总量

    function assetDb() {
        return new Promise((resolve, reject) => {
            if (typeof indexedDB === 'undefined') { reject(new Error('当前环境不支持 IndexedDB，无法保存插件资源')); return; }
            const req = indexedDB.open(ASSET_DB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(ASSET_STORE)) db.createObjectStore(ASSET_STORE);
            };
            req.onerror = () => reject(req.error || new Error('打开插件资源库失败'));
            req.onsuccess = () => resolve(req.result);
        });
    }

    function assetRequest(mode, run) {
        return assetDb().then(db => new Promise((resolve, reject) => {
            let out;
            try {
                const tx = db.transaction(ASSET_STORE, mode);
                out = run(tx.objectStore(ASSET_STORE));
                tx.oncomplete = () => { db.close(); resolve(out ? out.result : undefined); };
                tx.onerror = () => { db.close(); reject(tx.error || new Error('插件资源读写失败')); };
                tx.onabort = () => { db.close(); reject(tx.error || new Error('插件资源操作被中断')); };
            } catch (e) {
                try { db.close(); } catch (e2) { /* 忽略 */ }
                reject(e);
            }
        }));
    }

    function assetPut(key, record) { return assetRequest('readwrite', store => store.put(record, key)); }
    function assetGet(key) { return assetRequest('readonly', store => store.get(key)); }
    function assetGetAllKeys() { return assetRequest('readonly', store => store.getAllKeys()); }

    /** 删除某个插件的全部资源（插件被删除 / 覆盖导入时调用） */
    function assetDeleteByPrefix(prefix) {
        return assetGetAllKeys()
            .then(keys => Promise.all(keys
                .filter(key => String(key).startsWith(prefix))
                .map(key => assetRequest('readwrite', store => store.delete(key)))))
            .then(() => { });
    }

    function assetMimeFromName(name) {
        const lower = String(name || '').toLowerCase();
        const table = [
            ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.gif', 'image/gif'],
            ['.webp', 'image/webp'], ['.avif', 'image/avif'], ['.bmp', 'image/bmp'], ['.svg', 'image/svg+xml'],
            ['.ico', 'image/x-icon'], ['.json', 'application/json'], ['.css', 'text/css'],
            ['.mp3', 'audio/mpeg'], ['.wav', 'audio/wav'], ['.ogg', 'audio/ogg'],
            ['.mp4', 'video/mp4'], ['.webm', 'video/webm'],
            ['.woff2', 'font/woff2'], ['.woff', 'font/woff'], ['.ttf', 'font/ttf'], ['.otf', 'font/otf']
        ];
        const hit = table.find(([ext]) => lower.endsWith(ext));
        return hit ? hit[1] : 'application/octet-stream';
    }

        function bytesToDataUrl(bytes, mime) {
            let binary = '';
            const chunk = 0x8000;
            for (let i = 0; i < bytes.length; i += chunk) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
            }
            return `data:${mime || 'application/octet-stream'};base64,${btoa(binary)}`;
        }

        /* data URL → Blob：不能用 fetch(data:)，站点的 CSP 会拦 data: 连接 */
        function dataUrlToBlob(dataUrl) {
            const m = String(dataUrl).match(/^data:([^;,]*)(;base64)?,([\s\S]*)$/);
            if (!m) throw new Error('资源 data URL 不合法');
            const mime = m[1] || 'application/octet-stream';
            if (m[2]) {
                const bin = atob(m[3]);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                return new Blob([bytes], { type: mime });
            }
            return new Blob([decodeURIComponent(m[3])], { type: mime });
        }

    /** 校验 zip 内路径：拒绝绝对路径 / 盘符 / ../（Zip Slip） */
    function isSafeZipPath(rawPath) {
        const p = String(rawPath || '').replace(/\\/g, '/');
        if (!p || p.startsWith('/') || /^[a-zA-Z]:/.test(p)) return false;
        const segs = p.split('/').filter(Boolean);
        if (!segs.length) return false;
        return segs.every(seg => seg !== '.' && seg !== '..');
    }

    /** 插件运行时读取自己 ZIP 包里附带的资源（见 buildPluginContext 的 assets） */
    function normalizeAssetPath(path) {
        const p = String(path || '').replace(/\\/g, '/').replace(/^\.?\//, '');
        if (!p || p.split('/').some(seg => seg === '..')) throw new Error(`资源路径不合法：${path}`);
        return p;
    }

    function createPluginAssets(plugin) {
        const prefix = `${plugin.id}/`;
        return {
            available: true,
            /** 自己名下全部资源路径 */
            list() {
                return assetGetAllKeys()
                    .then(keys => keys.filter(key => String(key).startsWith(prefix)).map(key => String(key).slice(prefix.length)))
                    .catch(() => []);
            },
            /** 读文本资源（json / css / md / txt 等），没有时返回 null */
            getText(path) {
                return assetGet(`${prefix}${normalizeAssetPath(path)}`)
                    .then(record => (record && record.kind === 'text') ? String(record.data) : null)
                    .catch(() => null);
            },
                /** 读二进制资源，返回一次性 Object URL（image src 等场景），没有时返回 null */
                async getUrl(path) {
                    const record = await assetGet(`${prefix}${normalizeAssetPath(path)}`).catch(() => null);
                    if (!record || record.kind !== 'dataurl') return null;
                    try {
                        return URL.createObjectURL(dataUrlToBlob(String(record.data)));
                    } catch (e) { return null; }
                }
        };
    }

    /* ---- 约定资源 style.css：插件启用且有「界面」权限时自动注入 ---- */
    const pluginStyleCache = new Map();

    function injectPluginStyle(plugin) {
        const key = `plugin-style-${plugin.id}`;
        if (document.getElementById(key)) return;
        if (!isPermissionEffective(plugin, 'ui')) return;
        const cached = pluginStyleCache.get(plugin.id);
        if (cached !== undefined) {
            if (!cached.trim()) return;
            if (!isPermissionEffective(plugin, 'ui')) return;
            const el = document.createElement('style');
            el.id = key;
            el.dataset.pluginStyle = plugin.id;
            el.textContent = cached;
            document.head.appendChild(el);
            return;
        }
        assetGet(`${plugin.id}/style.css`).then(record => {
            const text = (record && record.kind === 'text') ? String(record.data) : '';
            pluginStyleCache.set(plugin.id, text);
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
        document.getElementById(`plugin-style-${pluginId}`)?.remove();
    }


    function cleanupPluginNodes(pluginId) {
        const nodes = mountedNodes.get(pluginId);
        if (!nodes) return;
        nodes.forEach(node => { try { node.remove(); } catch (e) {} });
        nodes.clear();
        removePluginStyle(pluginId);
    }

    function cleanupAllPluginNodes() {
        Array.from(mountedNodes.keys()).forEach(cleanupPluginNodes);
    }

    function createPluginDom(plugin) {
        const guard = () => {
            if (!isPermissionEffective(plugin, 'dom')) {
                throw new Error('插件没有「直接修改页面」权限：请在 设置 → 插件 → 插件权限 中开启（不推荐，优先用 ctx.ui 的组件）');
            }
            auditPlugin(plugin, 'dom.mount', '');
        };
        return {
            get available() { return isPermissionEffective(plugin, 'dom'); },
            // 把元素挂到容器上并登记，便于统一回收
            mount(node, container) {
                guard();
                if (!(node instanceof Element)) throw new Error('mount 的第一个参数必须是 Element');
                const target = container || document.getElementById('chat-area') || document.body;
                target.appendChild(node);
                trackNode(plugin.id, node);
                return node;
            },
            unmountAll() {
                cleanupPluginNodes(plugin.id);
            }
        };
    }

    /* ============================================================
       调用审计：插件到底干了什么，面板里能看到
       权限只能拦住"没开的能力"，拦不住"开了以后乱用"。所以每次
       走受控通道都记一笔（谁、什么时候、调了什么、参数摘要），
       在插件卡片上可以展开看最近 60 条。只存在内存里，刷新即清空。
 */
    const auditLog = new Map();
    function auditPlugin(plugin, action, detail) {
        try {
            const id = plugin?.id || 'unknown';
            const list = auditLog.get(id) || [];
            list.push({
                t: Date.now(),
                action: String(action || ''),
                detail: String(detail == null ? '' : detail).slice(0, 140)
            });
            while (list.length > 60) list.shift();
            auditLog.set(id, list);
        } catch (e) { /* 审计失败不能影响插件本身 */ }
    }
    function getPluginAudit(id) { return auditLog.get(id) || []; }
    function clearPluginAudit(id) { auditLog.delete(id); }

    /* ============================================================
       源码体检：注册时静态扫一遍"它用了哪些敏感能力"
       插件声明的权限是它自己说的，代码里到底碰了什么得另看。
       扫到用了但没声明的，就在卡片上标黄提醒 —— 这不能证明插件有恶意
       （也可能只是老写法），但足够让用户决定要不要继续用。
 */
    const SOURCE_RULES = [
        { key: 'dom', label: '直接操作页面元素', re: /\bdocument\s*\.|\bquerySelector\s*\(|\bappendChild\s*\(|\binnerHTML\b/ },
        { key: 'storage', label: '读写浏览器本地存储', re: /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/ },
        { key: 'network', label: '发起网络请求', re: /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bsendBeacon\b/ },
        { key: 'chatRead', label: '读取聊天记录', re: /\bgetMessages\s*\(|\bthreadManager\b/ },
        { key: 'api', label: '调用模型接口', re: /\bctx\.api\b|\bapi\.chat\s*\(/ },
        { key: 'dom', label: '动态执行代码（eval / new Function）', re: /\beval\s*\(|\bnew\s+Function\b/ }
    ];
    function scanPluginSource(source) {
        const src = String(source || '');
        if (!src) return [];
        return SOURCE_RULES.filter(rule => rule.re.test(src)).map(rule => ({ key: rule.key, label: rule.label }));
    }
    /** 代码里用到、但权限声明里没有的能力 */
    function getUndeclaredCapabilities(plugin) {
        const declared = getRequiredPermissions(plugin);
        return scanPluginSource(plugin?.code).filter(hit => !declared.includes(hit.key));
    }

    /* ============================================================
       沙箱执行（导入的插件）
       形参遮蔽：函数体里的 document / window / localStorage / fetch
       全部解析成 undefined，插件只能用我们传进去的 ctx。
       注意：这是"防误用 + 挡顺手越权"，不是浏览器级隔离 ——
       恶意代码仍可能通过 constructor 之类的路子绕出去，
       所以来路不明的插件依然不要装（设置面板里也这么写）。
 */
    /* 注意：严格模式下 eval / arguments 不能当形参名，所以这两个不放进遮蔽列表。
       也就是说插件仍可以用 eval('document') 绕出去 —— 这也是为什么下面反复强调
       「沙箱挡误用，不挡恶意代码」，真正的边界还是「别装来路不明的插件」。 */
    const SANDBOX_SHADOWED = [
        'window', 'document', 'globalThis', 'self', 'top', 'parent', 'frames',
        'localStorage', 'sessionStorage', 'indexedDB',
        'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource',
        'navigator', 'location', 'history', 'open', 'importScripts'
    ];

    function sandboxAllowsDom() {
        // 用户明确开了「直接修改页面」才把全局环境还给插件（老插件兼容）
        return readPermissions().dom === true;
    }

    function runPluginSource(source, options = {}) {
        const code = String(source || '');
        const trusted = options.trusted === true;
        if (trusted || sandboxAllowsDom()) {
            new Function('MySWPlugins', code)(window.MySWPlugins);
            return 'trusted';
        }
        const fn = new Function('MySWPlugins', ...SANDBOX_SHADOWED, '"use strict";\n' + code);
        fn(window.MySWPlugins, ...SANDBOX_SHADOWED.map(() => undefined));
        return 'sandbox';
    }

    /* ============================================================
       受控界面（ctx.ui）
       给"不会写 DOM"的插件作者准备的：描述要什么，系统来建元素。
       插件拿到的永远是系统创建的节点，卸载时统一回收。
 */
    function ensurePluginDock() {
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
            if (!isPermissionEffective(plugin, 'ui')) {
                throw new Error('插件没有「添加按钮 / 面板」权限：请在 设置 → 插件 → 插件权限 中开启');
            }
            if (action) auditPlugin(plugin, action, '');
        };
        return {
            get available() { return isPermissionEffective(plugin, 'ui'); },

            /** 右下角悬浮按钮：{ icon, label, title, onClick } */
            button(opts = {}) {
                guard('ui.button');
                const dock = ensurePluginDock();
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
                    try { opts.onClick?.(); }
                    catch (e) { toast(`插件「${plugin.name || plugin.id}」按钮出错：${e.message}`, 'ri-error-warning-line'); }
                });
                dock.appendChild(btn);
                trackNode(plugin.id, btn);
                return {
                    el: btn,
                    remove() { btn.remove(); },
                    setLabel(text) {
                        labelEl.textContent = String(text ?? '');
                        labelEl.hidden = !labelEl.textContent;
                    },
                    setIcon(cls) { icon.className = String(cls || 'ri-plug-line'); }
                };
            },

            /** 悬浮面板：{ title, html, width, right, bottom, onClose } */
            panel(opts = {}) {
                guard('ui.panel');
                const card = document.createElement('div');
                card.className = 'plugin-ui-panel';
                const width = Math.max(220, Math.min(720, Number(opts.width) || 320));
                card.style.width = width + 'px';
                if (Number.isFinite(opts.right)) card.style.right = Math.max(8, opts.right) + 'px';
                if (Number.isFinite(opts.bottom)) card.style.bottom = Math.max(8, opts.bottom) + 'px';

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

                (document.querySelector('.chat-area') || document.body).appendChild(card);
                trackNode(plugin.id, card);

                const api = {
                    el: bodyEl,
                    setContent(html) {
                        bodyEl.textContent = '';
                        if (html == null) return;
                        if (typeof html === 'string') {
                            const clean = window.DOMPurify
                                ? window.DOMPurify.sanitize(html, { FORBID_TAGS: ['script', 'style', 'iframe'], FORBID_ATTR: ['onerror', 'onload', 'onclick'] })
                                : '';
                            if (clean) bodyEl.innerHTML = clean;
                            else bodyEl.textContent = html;
                        } else if (html instanceof Element || html instanceof DocumentFragment) {
                            bodyEl.appendChild(html);
                        }
                    },
                    setTitle(text) { titleEl.textContent = String(text ?? ''); },
                    close() {
                        try { card.remove(); } catch (e) { }
                        try { opts.onClose?.(); } catch (e) { }
                    }
                };
                closeBtn.addEventListener('click', () => api.close());
                if (opts.html) api.setContent(opts.html);
                return api;
            },

            /** 确认框：返回 Promise<boolean> */
            async confirm(opts = {}) {
                guard('ui.confirm');
                try {
                    return await Dlg.confirm({
                        title: String(opts.title || plugin.name || '确认'),
                        message: String(opts.message || ''),
                        okText: String(opts.okText || '确定'),
                        cancelText: String(opts.cancelText || '取消')
                    });
                } catch (e) { return false; }
            },

            toast(message) {
                if (!isPermissionEffective(plugin, 'ui')) return;
                toast(String(message ?? ''));
            },

            /** 受控挂载：插件自己 createElement 出来的节点，只能经由这里进页面 */
            mount(node, container) {
                guard('ui.mount');
                if (!(node instanceof Element)) throw new Error('mount 的第一个参数必须是 Element');
                const target = container || document.querySelector('.chat-area') || document.body;
                target.appendChild(node);
                trackNode(plugin.id, node);
                return node;
            }
        };
    }

    /* ============================================================
       插件私有存储（ctx.storage）
       不把 localStorage 交出去：只给一个带前缀的命名空间，
       单插件 64KB 上限，键名与站点数据完全隔离。
 */
    const PLUGIN_STORE_PREFIX = 'pluginData:';
    const PLUGIN_STORE_LIMIT = 64 * 1024;

    function createPluginStorage(plugin) {
        const prefix = `${PLUGIN_STORE_PREFIX}${plugin.id}:`;
        const guard = () => {
            if (!isPermissionEffective(plugin, 'storage')) {
                throw new Error('插件没有「存储」权限：请在 设置 → 插件 → 插件权限 中开启');
            }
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
                try {
                    const raw = localStorage.getItem(prefix + String(key));
                    return raw == null ? fallback : JSON.parse(raw);
                } catch (e) { return fallback; }
            },
            set(key, value) {
                guard();
                let raw;
                try { raw = JSON.stringify(value); } catch (e) { throw new Error('存储内容无法序列化'); }
                if (raw == null) throw new Error('存储内容无法序列化');
                if (usedBytes() + raw.length > PLUGIN_STORE_LIMIT) throw new Error('插件存储已超出 64KB 上限');
                try { localStorage.setItem(prefix + String(key), raw); }
                catch (e) { throw new Error('存储写入失败：' + e.message); }
                auditPlugin(plugin, 'storage.set', String(key));
            },
            remove(key) {
                guard();
                localStorage.removeItem(prefix + String(key));
            },
            keys() {
                guard();
                const out = [];
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith(prefix)) out.push(k.slice(prefix.length));
                }
                return out;
            },
            clear() {
                guard();
                this.keys().forEach(k => localStorage.removeItem(prefix + k));
            }
        };
    }

    /* ============================================================
       对话读写（ctx.chat）
 */
    function createPluginChat(plugin) {
        return {
            get canRead() { return isPermissionEffective(plugin, 'chatRead'); },
            get canWrite() { return isPermissionEffective(plugin, 'chatWrite'); },
            read(limit = 20) {
                if (!isPermissionEffective(plugin, 'chatRead')) {
                    throw new Error('插件没有「读取当前对话」权限：请在 设置 → 插件 → 插件权限 中开启');
                }
                const n = Math.max(1, Math.min(200, Number(limit) || 20));
                auditPlugin(plugin, 'chat.read', `最近 ${n} 条`);
                let messages = [];
                try {
                    const thread = typeof getCurrentThread === 'function' ? getCurrentThread() : null;
                    messages = thread?.messages || [];
                } catch (e) { messages = []; }
                return messages.slice(-n).map(m => ({
                    role: m.role,
                    type: m.type || 'text',
                    content: String(m.content || '').slice(0, 4000),
                    timestamp: m.timestamp
                }));
            },
            append(role, content) {
                if (!isPermissionEffective(plugin, 'chatWrite')) {
                    throw new Error('插件没有「写入当前对话」权限：请在 设置 → 插件 → 插件权限 中开启');
                }
                const fn = window.addMessageToThread;
                if (typeof fn !== 'function') throw new Error('聊天接口尚未就绪');
                const text = String(content ?? '').slice(0, 20000);
                if (!text) throw new Error('内容不能为空');
                auditPlugin(plugin, 'chat.append', `${role}: ${text.slice(0, 40)}`);
                const saved = fn(role === 'other' ? 'other' : 'mine', text, 'text', false, {});
                try {
                    if (typeof window.renderMessages === 'function' && window.currentFriendId) {
                        window.renderMessages(window.currentFriendId, { preserveScroll: true });
                    }
                } catch (e) { }
                return saved?.id || null;
            }
        };
    }

    /* ============================================================
       受控网络（ctx.net）
       只放行 http/https，不携带 cookie（credentials: omit），
       超时可配、默认 15 秒，单次响应截断到 200KB。
 */
    function createPluginNet(plugin) {
        return {
            get available() { return isPermissionEffective(plugin, 'network'); },
            async request(url, options = {}) {
                if (!isPermissionEffective(plugin, 'network')) {
                    throw new Error('插件没有「访问任意网址」权限：请在 设置 → 插件 → 插件权限 中开启');
                }
                let parsed;
                try { parsed = new URL(String(url), location.href); }
                catch (e) { throw new Error('网址格式不正确'); }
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
                } finally {
                    clearTimeout(timer);
                }
            }
        };
    }

    /* ============================================================
       下载（ctx.download）：插件产出的数据导出成文件
 */
    function createPluginDownload(plugin) {
        return {
            get available() { return isPermissionEffective(plugin, 'download'); },
            save(filename, content, mime) {
                if (!isPermissionEffective(plugin, 'download')) {
                    throw new Error('插件没有「下载文件」权限：请在 设置 → 插件 → 插件权限 中开启');
                }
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

    function buildPluginContext(plugin) {
        const scene = currentScene();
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
            // ZIP 插件包附带的资源文件（惰性数据，永不执行）；
            // 约定资源 style.css 的自动注入见 injectPluginStyle
            assets: createPluginAssets(plugin),
            toast: message => {
                if (isPermissionEffective(plugin, 'ui')) toast(String(message ?? ''));
            }
        };
    }

        /**
     * 插件搜索与筛选
     * · 关键字同时命中名称 / 描述 / id / 参数名与参数值；
     * · 筛选下拉按「启用状态 / 是否缺权限 / 内置还是导入」分类。
     * 过滤是在 renderPluginSettings() 生成卡片**之前**做的（直接筛 plugins 数组），
     * 而不是生成后用 display:none 藏 —— 因为卡片里的授权勾选框、启用开关
     */
    let pluginSearchKeyword = '';
    let pluginSearchFilter = 'all';

    /** 把插件展平成一段可搜索文本（全部转小写，供 includes 判断） */
    function pluginSearchText(plugin) {
        const parts = [
            plugin.name,
            plugin.id,
            plugin.description,
            ...(plugin.params || []).map(p => [p.label, p.key, p.value].join(' '))
        ];
        return parts.filter(Boolean).join('\n').toLowerCase();
    }

    /** 关键字 + 状态下拉，两层都通过才显示 */
    function pluginMatches(plugin) {
        if (pluginSearchKeyword && !pluginSearchText(plugin).includes(pluginSearchKeyword)) return false;
        if (pluginSearchFilter === 'all') return true;
        const blocked = Boolean(plugin.enabled) && describeMissing(plugin).length > 0;
        switch (pluginSearchFilter) {
            case 'enabled':  return plugin.enabled === true;
            case 'disabled': return plugin.enabled !== true;
            case 'blocked':  return blocked;
            case 'builtin':  return plugin.builtIn === true;
            case 'imported': return plugin.builtIn !== true;
            default:         return true;
        }
    }

    /** 搜索框右侧的计数：让用户知道「一共几个 / 现在显示几个」 */
    function updatePluginSearchCount(total, shown) {
        const el = document.getElementById('plugin-search-count');
        if (!el) return;
        const filtering = Boolean(pluginSearchKeyword) || pluginSearchFilter !== 'all';
        if (!filtering) {
            el.textContent = total ? `共 ${total} 个插件` : '';
            el.classList.remove('is-empty');
            return;
        }
        el.textContent = `${shown}/${total} 个插件`;
        el.classList.toggle('is-empty', shown === 0);
    }

    /** 清空关键字与筛选，并把两个控件的 UI 一起复位 */
    function resetPluginSearch() {
        pluginSearchKeyword = '';
        pluginSearchFilter = 'all';
        const input = document.getElementById('plugin-search-input');
        const select = document.getElementById('plugin-filter-select');
        const clear = document.getElementById('plugin-search-clear');
        if (input) input.value = '';
        if (select) select.value = 'all';
        if (clear) clear.hidden = true;
        renderPluginSettings();
    }

    /** 绑定搜索框 / 筛选下拉 / 清空按钮（只需绑一次） */
    function bindPluginSearch() {
        const input = document.getElementById('plugin-search-input');
        const select = document.getElementById('plugin-filter-select');
        const clear = document.getElementById('plugin-search-clear');

        if (input) {
            let timer = null;
            input.addEventListener('input', () => {
                // 输入框每敲一下就重建整张列表，插件多时会有明显卡顿；
                // 防抖 180ms，停下来再渲染。清空按钮的显隐不需要防抖，立即响应。
                if (clear) clear.hidden = !input.value;
                clearTimeout(timer);
                timer = setTimeout(() => {
                    pluginSearchKeyword = input.value.trim().toLowerCase();
                    renderPluginSettings();
                }, 180);
            });
            input.addEventListener('keydown', e => {
                if (e.key === 'Escape' && input.value) {
                    e.preventDefault();
                    e.stopPropagation();   // 别让 Esc 冒泡到设置弹窗把它关掉
                    resetPluginSearch();
                    input.focus();
                }
            });
        }
        if (clear) {
            clear.addEventListener('click', () => {
                resetPluginSearch();
                input?.focus();
            });
        }
        if (select) {
            select.addEventListener('change', () => {
                pluginSearchFilter = select.value || 'all';
                renderPluginSettings();
            });
        }
    }

    /**
     * 高亮关键字。
     * 必须先 escapeHtml 再包 <mark>：卡片文案全部走过转义，
     * 若反过来先包标签，标签本身会被当成文本转义掉，页面上就露出尖括号。
     */
    function highlightKeyword(text, keyword) {
        const safe = escapeHtml(text);
        if (!keyword) return safe;
        const escapedKey = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // 关键字本身也要转义后再去匹配已转义的文本，否则搜 < > & 会匹配不上
        const escapedKeyHtml = escapeHtml(keyword).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(`(${escapedKeyHtml})`, 'gi');
        if (!pattern.test(safe)) {
            // 回退：用户搜的可能是原文里的字符（如 <），再试一次未转义的关键字
            const raw = new RegExp(`(${escapedKey})`, 'gi');
            return safe.replace(raw, '<mark class="plugin-hit">$1</mark>');
        }
        return safe.replace(pattern, '<mark class="plugin-hit">$1</mark>');
    }

    function renderPluginSettings() {
        const listEl = document.getElementById('plugin-settings-list');
        if (!listEl) return;
        const allPlugins = getPlugins();
        const plugins = allPlugins.filter(pluginMatches);
        const perms = readPermissions();
        const kw = pluginSearchKeyword;
        updatePluginSearchCount(allPlugins.length, plugins.length);
        if (allPlugins.length && !plugins.length) {
            listEl.innerHTML = `<div class="plugin-no-match">
                没有符合当前搜索条件的插件。<br>
                共 ${allPlugins.length} 个插件，全都被「${escapeHtml(kw || PLUGIN_FILTER_LABELS[pluginSearchFilter] || '筛选')}」滤掉了。
                <button type="button" class="btn btn-outline btn-sm" data-plugin-action="reset-search"><i class="ri-filter-off-line"></i> 清空搜索与筛选</button>
            </div>`;
            return;
        }
        listEl.innerHTML = plugins.map(plugin => {
            const required = getRequiredPermissions(plugin);
            const grants = getPluginGrants(plugin);
            const missingInfo = describeMissing(plugin);

            // 每个插件独立的授权勾选框：用户可只授权自己信任/正在调试的插件。
            // 总闸关闭时这里禁用并说明原因，避免用户误以为勾了就能用。
            const grantControls = required.map(key => {
                const globalOn = perms[key] === true;
                const label = escapeHtml(PERMISSION_LABELS[key] || key);
                return `
                <label class="plugin-grant ${!globalOn ? 'plugin-grant-disabled' : ''}"
                       title="${globalOn ? '控制是否把该权限授予此插件' : '请先在上方「插件权限」中开启总开关'}">
                    <input type="checkbox" data-plugin-grant="${escapeAttr(key)}"
                           ${grants[key] ? 'checked' : ''} ${globalOn ? '' : 'disabled'}>
                    <span>${label}</span>
                    ${globalOn ? '' : '<em class="plugin-grant-note">总开关未开启</em>'}
                </label>`;
            }).join('');

            /* 生效场景：勾哪个场景，插件就在哪个场景运行；全部取消时退回「主站聊天」，不会彻底失联 */
            const pluginScenes = getPluginScenes(plugin);
            const sceneNow = currentScene();
            const sceneControls = SCENE_IDS.map(id => `
                <label class="plugin-scene-chk${pluginScenes.includes(id) ? ' on' : ''}" title="${escapeAttr(SCENE_LABELS[id])}">
                    <input type="checkbox" data-plugin-scene="${id}" ${pluginScenes.includes(id) ? 'checked' : ''}>
                    <span><i class="${SCENE_ICONS[id] || 'ri-pin-line'}"></i>${escapeHtml(SCENE_LABELS[id])}</span>
                </label>`).join('');
            const sceneMismatchTip = (plugin.enabled && !missingInfo.length && !pluginScenes.includes(sceneNow))
                ? `<div class="plugin-scene-tip"><i class="ri-map-pin-line"></i> 已启用，但当前是「${escapeHtml(SCENE_LABELS[sceneNow] || sceneNow)}」场景，没有勾选它，所以这里暂不运行。</div>`
                : '';

            const blockedTip = (plugin.enabled && missingInfo.length)
                ? `<div class="plugin-blocked-tip"><i class="ri-error-warning-line"></i> 此插件已启用但暂未运行：${
                    missingInfo.map(m => m.blockedByGlobal
                        ? `「${escapeHtml(m.label)}」总开关未开启`
                        : `「${escapeHtml(m.label)}」未授予此插件`
                    ).join('；')
                  }。</div>`
                : '';

            /* 代码体检：它声明了什么是一回事，代码里到底碰了什么另说。
               只对导入的插件有意义（内置插件是我们自己写的）。 */
            const undeclared = plugin.builtIn ? [] : getUndeclaredCapabilities(plugin);
            const scanTip = undeclared.length
                ? `<div class="plugin-scan-tip"><i class="ri-search-eye-line"></i> <b>代码体检</b>：用到了 ${undeclared.map(u => escapeHtml(u.label)).join('、')}，但权限声明里没有对应项 —— 这不一定是有恶意，但运行时会因为缺权限而失败。</div>`
                : '';

            /* 调用审计：这次会话里它到底调了什么。
               注意内容要在展开时再填 —— 卡片是"先渲染、后激活"的，
               渲染那一刻插件往往还没开始调用，写死内容会永远是空的。 */
            const audit = getPluginAudit(plugin.id);
            const auditRows = items => items.slice(-30).reverse().map(item =>
                `<div><span class="pa-time">${new Date(item.t).toLocaleTimeString()}</span><span class="pa-act">${escapeHtml(item.action)}</span><span class="pa-detail">${escapeHtml(item.detail)}</span></div>`
            ).join('');
            const auditTip = `<details class="plugin-audit" data-plugin-audit="${escapeAttr(plugin.id)}">
                <summary><i class="ri-history-line"></i> <span class="pa-count">${audit.length ? `最近调用 ${audit.length} 次` : '调用记录'}</span></summary>
                <div class="plugin-audit-list">${audit.length ? auditRows(audit) : '<div class="pa-empty">本次会话还没有调用</div>'}</div>
            </details>`;
            return `
            <div class="plugin-card ${plugin.enabled && missingInfo.length ? 'plugin-blocked' : ''}" data-plugin-id="${escapeAttr(plugin.id)}">
                <div class="plugin-card-header">
                    <div>
                        <strong>${highlightKeyword(plugin.name, kw)}</strong>
                        <p>${highlightKeyword(plugin.description || '无描述', kw)}</p>
                    </div>
                    <label class="plugin-switch"><input type="checkbox" data-plugin-action="toggle" ${plugin.enabled ? 'checked' : ''}> 启用</label>
                </div>
                ${grantControls ? `<div class="plugin-grants">
                    <span class="plugin-grants-title"><i class="ri-key-2-line"></i> 授予此插件：</span>
                    ${grantControls}
                </div>` : '<div class="plugin-grants"><span class="plugin-grants-title">无需特殊权限</span></div>'}
                <div class="plugin-scenes">
                    <span class="plugin-grants-title"><i class="ri-map-pin-2-line"></i> 生效场景：</span>
                    <div class="plugin-scene-list">${sceneControls}</div>
                </div>
                ${sceneMismatchTip}
                ${blockedTip}
                ${scanTip}
                ${auditTip}
                <div class="plugin-params">
                    ${(plugin.params || []).map(param => {
                        // 长文本参数（如压缩提示词）用单行 input 根本没法看，
                        // 新增 textarea 类型；读值时统一取 .value，下方逻辑无需分支
                        if (param.type === 'textarea') {
                            return `<label class="plugin-param-wide">${highlightKeyword(param.label || param.key, kw)}
                                <textarea data-plugin-param="${escapeAttr(param.key)}" rows="4">${escapeHtml(param.value)}</textarea>
                            </label>`;
                        }
                        return `<label>${highlightKeyword(param.label || param.key, kw)}
                            <input data-plugin-param="${escapeAttr(param.key)}" type="${param.type === 'number' ? 'number' : 'text'}" value="${escapeAttr(param.value)}" ${param.min !== undefined ? `min="${escapeAttr(param.min)}"` : ''} ${param.max !== undefined ? `max="${escapeAttr(param.max)}"` : ''}>
                        </label>`;
                    }).join('')}
                </div>
                <div class="plugin-actions">
                    <button type="button" class="btn btn-outline btn-sm" data-plugin-action="save"><i class="ri-save-line"></i> 保存参数</button>
                    ${plugin.builtIn ? '<span class="plugin-builtin-badge">默认插件</span>' : `<button type="button" class="btn btn-outline btn-sm" data-plugin-action="export" ${plugin.code ? '' : 'disabled'}><i class="ri-upload-2-line"></i> 导出</button><button type="button" class="btn btn-danger btn-sm" data-plugin-action="delete"><i class="ri-delete-bin-line"></i> 删除</button>`}
                </div>
            </div>
        `;
        }).join('') || '<p style="color:#888;text-align:center;padding:20px;">暂无插件</p>';
        refreshCatgirlCopy();
    }

    /* 渲染权限开关的勾选状态 + 折叠板计数 */
    const PERM_FOLD_KEY = 'pluginPermFoldOpen';

    function renderPermissionUI() {
        const perms = readPermissions();
        const inputs = document.querySelectorAll('#plugin-perm-body [data-perm-key]');
        let on = 0;
        inputs.forEach(input => {
            const key = input.dataset.permKey;
            input.checked = perms[key] === true;
            if (input.checked) on += 1;
        });
        const sum = document.getElementById('plugin-perm-sum');
        if (sum) sum.textContent = `已开 ${on} / ${inputs.length}`;

        const body = document.getElementById('plugin-perm-body');
        const toggle = document.getElementById('plugin-perm-toggle');
        if (body && toggle) {
            let open = false;
            try { open = localStorage.getItem(PERM_FOLD_KEY) === '1'; } catch (e) { }
            body.hidden = !open;
            toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        }
    }

    /* 权限风险确认文案：只在「高风险」项打开时弹一次 */
    const PERM_CONFIRM = {
        dom: {
            title: '允许插件直接修改页面？',
            message: '• 插件可以插入、修改、删除页面上的任意元素\n• 写错一行代码就可能把界面弄乱\n• 只有在用老插件（悬浮窗口之类）时才需要开',
        },
        network: {
            title: '允许插件访问任意网址？',
            message: '• 插件可以把数据发送到外部服务器\n• 仅限 http/https，不会携带你的登录 cookie\n• 聊天内容、角色设定都可能被打包上传',
        },
        chatWrite: {
            title: '允许插件写入当前对话？',
            message: '• 插件可以往对话里插消息，之后发给 AI 的上下文会包含它们\n• 也可以删改已有消息\n• 只在你信任插件逻辑时开启',
        },
        api: {
            title: '允许插件借用 AI 配置？',
            message: '• 插件可以用你的接口发请求，可能产生 token 费用\n• 插件拿不到 API Key 明文，只能通过受控接口调用\n• 请只对信任的插件开启',
        }
    };

    function bindPermissionSettings() {
        const toggle = document.getElementById('plugin-perm-toggle');
        const body = document.getElementById('plugin-perm-body');

        toggle?.addEventListener('click', () => {
            if (!body) return;
            const open = body.hidden;
            body.hidden = !open;
            toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
            try { localStorage.setItem(PERM_FOLD_KEY, open ? '1' : '0'); } catch (e) { }
        });

        body?.addEventListener('change', async (event) => {
            const input = event.target.closest('[data-perm-key]');
            if (!input) return;
            const key = input.dataset.permKey;

            if (input.checked && PERM_CONFIRM[key]) {
                const ok = await Dlg.confirm({
                    title: PERM_CONFIRM[key].title,
                    icon: 'ri-shield-keyhole-line',
                    message: PERM_CONFIRM[key].message,
                    okText: '允许'
                });
                if (!ok) { input.checked = false; return; }
            }

            const perms = readPermissions();
            perms[key] = input.checked;
            writePermissions(perms);

            /* 关掉界面类权限时，插件已经插进页面的东西必须立刻收走 ——
               否则用户会看到"关了权限但东西还在"，以为开关是假的。 */
            if (!input.checked && (key === 'dom' || key === 'ui')) {
                cleanupAllPluginNodes();
            }

            /* 「直接修改页面」决定的是**沙箱要不要把 document 还给插件**，
               而这是执行源码那一刻决定的。所以开关一动就得把已导入插件的源码
               重新跑一遍，否则会出现「开了权限但插件里 document 还是 undefined」。 */
            if (key === 'dom') {
                try {
                    cleanupAllPluginNodes();
                    loadImportedPluginCode();
                } catch (e) { console.warn('重新加载插件失败：', e); }
            }

            renderPermissionUI();
            renderPluginSettings();
            applyPlugins();
            const label = PERMISSION_LABELS[key] || key;
            toast(input.checked ? `已允许「${label}」` : `已禁止「${label}」${key === 'dom' || key === 'ui' ? '，并已清理插件元素' : ''}`);
        });
    }

    function bindPluginSettings() {
        /* 审计详情：展开时再拉一次记录。
           toggle 事件不冒泡，只能用捕获阶段接。 */
        document.getElementById('plugin-settings-list')?.addEventListener('toggle', event => {
            const box = event.target.closest?.('[data-plugin-audit]');
            if (!box || !box.open) return;
            const id = box.dataset.pluginAudit;
            const list = getPluginAudit(id);
            const countEl = box.querySelector('.pa-count');
            if (countEl) countEl.textContent = list.length ? `最近调用 ${list.length} 次` : '暂无调用记录';
            const listEl = box.querySelector('.plugin-audit-list');
            if (!listEl) return;
            if (!list.length) { listEl.innerHTML = '<div class="pa-empty">本次会话还没有调用</div>'; return; }
            listEl.innerHTML = list.slice(-30).reverse().map(item =>
                `<div><span class="pa-time">${new Date(item.t).toLocaleTimeString()}</span><span class="pa-act">${escapeHtml(item.action)}</span><span class="pa-detail">${escapeHtml(item.detail)}</span></div>`
            ).join('');
        }, true);

        // 插件级授权勾选：用 change 事件委托，独立于原有的 click 逻辑
        document.getElementById('plugin-settings-list')?.addEventListener('change', event => {
            const sceneInput = event.target.closest('[data-plugin-scene]');
            if (sceneInput) {
                const card = sceneInput.closest('.plugin-card');
                if (!card) return;
                const id = card.dataset.pluginId;
                const plugin = getPlugins().find(item => item.id === id);
                if (!plugin) return;
                const next = new Set(getPluginScenes(plugin));
                const sceneKey = sceneInput.dataset.pluginScene;
                if (sceneInput.checked) next.add(sceneKey); else next.delete(sceneKey);
                /* 至少保留一个场景：全部取消等于悄悄把插件关了，用户会以为坏了 */
                if (!next.size) { next.add(sceneKey); sceneInput.checked = true; toast('至少要保留一个生效场景', 'ri-error-warning-line'); }
                updatePlugin(id, { scenes: Array.from(next) });
                renderPluginSettings();
                applyPlugins();
                toast(`${sceneInput.checked ? '已在「' + (SCENE_LABELS[sceneKey] || sceneKey) + '」生效' : '已从「' + (SCENE_LABELS[sceneKey] || sceneKey) + '」停用'}`);
                return;
            }
            const input = event.target.closest('[data-plugin-grant]');
            if (!input) return;
            const card = event.target.closest('.plugin-card');
            if (!card) return;
            const id = card.dataset.pluginId;
            const key = input.dataset.pluginGrant;
            setPluginGrant(id, key, input.checked);
            // 收回界面授权时立即清掉该插件已插入的元素
            if (key === 'useDom' && !input.checked) cleanupPluginNodes(id);
            renderPluginSettings();
            applyPlugins();
            toast(`${input.checked ? '已授予' : '已收回'}「${PERMISSION_LABELS[key] || key}」`);
        });

        document.getElementById('plugin-settings-list')?.addEventListener('click', async event => {
            // 「没有命中」占位里的清空按钮：它不在 .plugin-card 里，
            // 必须放在下面的 card 判空之前处理，否则点了没反应。
            if (event.target.closest('[data-plugin-action="reset-search"]')) {
                resetPluginSearch();
                return;
            }
            const action = event.target.closest('[data-plugin-action]')?.dataset.pluginAction;
            const card = event.target.closest('.plugin-card');
            if (!action || !card) return;
            const id = card.dataset.pluginId;
            if (action === 'toggle') {
                const enabled = card.querySelector('[data-plugin-action="toggle"]').checked;
                updatePlugin(id, { enabled });
                // 启用时若缺少授权，明确告知用户为什么没生效
                if (enabled) {
                    const plugin = getPlugins().find(item => item.id === id);
                    const missingInfo = describeMissing(plugin);
                    if (missingInfo.length) {
                        const tips = missingInfo.map(m => m.blockedByGlobal
                            ? `「${m.label}」总开关`
                            : `「${m.label}」对此插件的授权`);
                        toast(`请先开启 ${tips.join(' 和 ')}`);
                    }
                } else {
                    // 停用时清理该插件挂载的元素
                    cleanupPluginNodes(id);
                }
            }
            if (action === 'save') {
                const plugin = getPlugins().find(item => item.id === id);
                // 判空：卡片上的 data-plugin-id 与存储里的插件可能已经不同步
                //（比如「删除」刚把它移除、或导入同名插件时旧卡片还留在 DOM 里）。
                // 以前直接 plugin.params 会抛 TypeError，点了「保存」什么反应都没有。
                if (!plugin) {
                    toast('找不到这个插件，可能已被删除；请重新打开设置页', 'ri-error-warning-line');
                    renderPluginSettings();
                    return;
                }
                const params = (plugin.params || []).map(param => ({ ...param, value: card.querySelector(`[data-plugin-param="${CSS.escape(param.key)}"]`)?.value ?? param.value }));
                updatePlugin(id, { params });
                toast('插件参数已保存');
            }
            if (action === 'export') {
                const target = getPlugins().find(item => item.id === id);
                if (!target?.code) {
                    toast('这个插件没有保存源码，无法导出');
                } else {
                    exportPluginCode(target.code, target.id || 'mysw-plugin');
                    toast('插件已导出');
                }
                return;
            }
            if (action === 'delete') {
                const target = getPlugins().find(item => item.id === id);
                const ok = await Dlg.confirm({
                    title: '删除插件',
                    message: `确定删除插件「${target?.name || id}」吗？\n\n默认插件删除后会随页面刷新重新出现；导入的插件会被彻底移除。`,
                    okText: '删除插件',
                    danger: true
                });
                if (ok) {
                    runtimePlugins.get(id)?.deactivate?.();
                    cleanupPluginNodes(id);
                    savePlugins(getPlugins().filter(plugin => plugin.id !== id).map(serializePlugin));
                    // ZIP 插件包附带的资源一并清除（没有资源时是空操作）
                    pluginStyleCache.delete(id);
                    assetDeleteByPrefix(`${id}/`).catch(() => { });
                }
            }
            renderPluginSettings();
            applyPlugins();
        });

        bindAiPluginWriter();

        document.getElementById('plugin-import-input')?.addEventListener('change', event => {
            const file = event.target.files?.[0];
            if (!file) return;
            // ZIP 插件包：可一次导入多个插件 + 各自的资源文件，见 importPluginsFromZip
            if (/\.zip$/i.test(file.name)) {
                importPluginsFromZip(file).catch(error => {
                    Dlg.alert({ title: 'ZIP 插件包导入失败', message: error.message });
                });
                event.target.value = '';
                return;
            }
            const reader = new FileReader();
            reader.onload = () => {
                try {
                    importingPluginCode = String(reader.result);
                    // 安全闸门：与「AI 编写插件」(installPluginCode) 同一标准 —— 代码里必须出现
                    // MySWPlugins.register(...) 才放行。否则任意 .js 都能假借插件进来，还会被
                    // loadImportedPluginCode() 在每次启动时静默重跑；拒绝时给出具体原因，而非笼统的「导入失败」。
                    if (!/MySWPlugins\s*\.\s*register\s*\(/.test(importingPluginCode)) {
                        importingPluginCode = '';
                        Dlg.alert({ title: '插件导入失败', message: '代码里没有 MySWPlugins.register(...)，无法导入' });
                        return;
                    }
                    // 第三方插件走沙箱：默认拿不到 document / localStorage / fetch
                    runPluginSource(importingPluginCode, { trusted: false });
                    importingPluginCode = '';
                    toast('插件导入成功');
                    renderPluginSettings();
                    applyPlugins();
                } catch (error) {
                    importingPluginCode = '';
                    Dlg.alert({ title: '插件导入失败', message: error.message });
                }
            };
            reader.readAsText(file);
            event.target.value = '';
        });

                /**
         * ZIP 插件包导入
         * · 只有通过 register 闸门的 .js 会被执行，与单文件导入同一标准；
         * · 其余文件一律当作惰性数据存 IndexedDB，永远不会被执行、
         * 也不会被注入成 <script> / <link>；
         * · 嵌套压缩包与可执行扩展名一律拒绝；路径含 ../ 、绝对路径、
         * 盘符的一律拒绝（防 Zip Slip）；
         * · 数量 / 体积多重上限（防 zip 炸弹）。
         */
        const PLUGIN_ZIP_MAX_ENTRIES = 400;
        const PLUGIN_ZIP_MAX_TOTAL = 32 * 1024 * 1024;   // 解压后总量
        const PLUGIN_ZIP_MAX_CODE = 512 * 1024;          // 单个入口 .js

        /* ---- 扫描 ZIP → 候选插件列表 ---- */
        const PLUGIN_TEXT_RESOURCE = /\.(json|txt|md|css|csv|xml|html)$/i;
        const PLUGIN_BINARY_RESOURCE = /\.(svg|png|jpe?g|gif|webp|avif|bmp|ico|woff2?|ttf|otf|mp3|wav|ogg|mp4|webm)$/i;
        const PLUGIN_EXECUTABLE = /\.(zip|rar|7z|tar|gz|exe|bat|cmd|sh|ps1|psm1|dll|so|dylib|jar|apk|scr|vbs|js\.bak)$/i;

        function guessZipEntrySize(entry) {
            return Number(entry && entry._data && entry._data.uncompressedSize) || 0;
        }

        async function readZipResource(entry, path) {
            const lower = path.toLowerCase();
            if (PLUGIN_TEXT_RESOURCE.test(lower)) {
                const text = await entry.text();
                if (text.length > ASSET_TEXT_LIMIT) throw new Error('文本资源过大');
                return { kind: 'text', data: text };
            }
            const bytes = await entry.bytes();
            if (bytes.length > ASSET_BINARY_LIMIT) throw new Error('二进制资源过大');
            return { kind: 'dataurl', data: bytesToDataUrl(bytes, assetMimeFromName(path)) };
        }

        async function scanPluginZip(file) {
            if (typeof window.MySWZipReader?.open !== 'function') {
                throw new Error('ZIP 读取组件未就绪，请刷新页面后重试');
            }
            const zip = await window.MySWZipReader.open(file);
            const entries = zip.entries.filter(entry => !entry.dir);
            if (!entries.length) throw new Error('压缩包里没有文件');
            if (entries.length > PLUGIN_ZIP_MAX_ENTRIES) {
                throw new Error(`压缩包内文件太多（${entries.length} 个，上限 ${PLUGIN_ZIP_MAX_ENTRIES} 个）`);
            }

            const skipped = [];
            const codeEntries = [];
            const resourceEntries = [];
            let totalBytes = 0;

            for (const entry of entries) {
                const rawPath = String(entry.path || '');
                if (!isSafeZipPath(rawPath)) { skipped.push(`${rawPath || '(非法路径)'}：路径不安全`); continue; }
                const path = rawPath.replace(/\\/g, '/');
                const segs = path.split('/').filter(Boolean);
                const name = segs[segs.length - 1];
                if (name.startsWith('.') || segs.some(seg => seg === '__MACOSX')) continue;   // 系统杂物
                if (PLUGIN_EXECUTABLE.test(name.toLowerCase())) { skipped.push(`${path}：可执行文件 / 嵌套压缩包不允许`); continue; }

                const guessed = guessZipEntrySize(entry);
                if (guessed > 0) {
                    if (totalBytes + guessed > PLUGIN_ZIP_MAX_TOTAL) {
                        skipped.push(`${path}：超出体积上限`);
                        continue;
                    }
                    totalBytes += guessed;
                }

                try {
                    if (name.toLowerCase().endsWith('.js')) {
                        const code = await entry.text();
                        if (code.length > PLUGIN_ZIP_MAX_CODE) { skipped.push(`${path}：入口 JS 超过 512KB`); continue; }
                        if (!/MySWPlugins\s*\.\s*register\s*\(/.test(code)) {
                            skipped.push(`${path}：没有 MySWPlugins.register(...)，已拒绝`);
                            continue;
                        }
                        totalBytes += code.length;
                        codeEntries.push({ path, code });
                    } else if (PLUGIN_TEXT_RESOURCE.test(name.toLowerCase()) || PLUGIN_BINARY_RESOURCE.test(name.toLowerCase())) {
                        resourceEntries.push({ path, entry });
                    } else {
                        skipped.push(`${path}：不支持的资源类型`);
                    }
                } catch (error) {
                    skipped.push(`${path}：${error.message}`);
                }
            }

            if (!codeEntries.length) {
                const hint = skipped.length ? `\n\n已跳过：\n${skipped.slice(0, 8).map(s => `· ${s}`).join('\n')}${skipped.length > 8 ? `\n· …共 ${skipped.length} 项` : ''}` : '';
                throw new Error('包里没有可导入的插件。约定：每个插件一个文件夹，放一个含 MySWPlugins.register(...) 的 .js 入口。' + hint);
            }

            /* 入口 → 候选插件：插件根目录 = 入口 .js 所在目录（根目录直接放 .js 也认） */
            const candidates = codeEntries.map(item => {
                const segs = item.path.split('/');
                segs.pop();
                const meta = peekPluginMeta(item.code);
                return {
                    root: segs.join('/'),
                    path: item.path,
                    code: item.code,
                    meta,
                    resources: [],
                    resourceBytes: 0
                };
            });

            /* 资源归属：挂到路径前缀最长匹配的那个插件（同目录多个入口时共享资源） */
            for (const res of resourceEntries) {
                let target = null;
                for (const candidate of candidates) {
                    if (!candidate.root) { if (!target) target = candidate; continue; }
                    if (res.path.startsWith(`${candidate.root}/`)) {
                        if (!target || (target.root.length < candidate.root.length)) target = candidate;
                    }
                }
                if (!target) { skipped.push(`${res.path}：没有归属的插件`); continue; }
                const rel = target.root ? res.path.slice(target.root.length + 1) : res.path;
                try {
                    const guessed = guessZipEntrySize(res.entry);
                    if (guessed > Math.max(ASSET_TEXT_LIMIT, ASSET_BINARY_LIMIT)) { skipped.push(`${res.path}：资源过大`); continue; }
                    const record = await readZipResource(res.entry, res.path);
                    if (target.resourceBytes + record.data.length > ASSET_PLUGIN_TOTAL) {
                        skipped.push(`${res.path}：插件资源总量超上限`);
                        continue;
                    }
                    target.resourceBytes += record.data.length;
                    target.resources.push({ path: rel, record });
                } catch (error) {
                    skipped.push(`${res.path}：${error.message}`);
                }
            }

            return { candidates, skipped };
        }

        /* ---- 选择对话框：勾选要导入哪几个 ---- */
        function showPluginZipPickDialog(candidates, skipped) {
            return new Promise(resolve => {
                const overlay = document.createElement('div');
                overlay.className = 'modal-overlay';
                overlay.style.zIndex = '3000';
                const box = document.createElement('div');
                box.className = 'modal-content';
                box.style.cssText = 'width:min(580px,94vw);max-height:84vh;display:flex;flex-direction:column;gap:0;';
                const rowsHtml = candidates.map((c, index) => {
                    const displayName = c.meta.name || c.path.split('/').pop().replace(/\.js$/i, '');
                    const idLabel = c.meta.id ? `<code style="font-size:.78em;opacity:.75;">${c.meta.id}</code>` : '<span style="font-size:.78em;opacity:.6;">未声明 id</span>';
                    const overTag = c.exists ? '<span style="font-size:.75em;color:#e0a24a;">覆盖已安装</span>' : '<span style="font-size:.75em;opacity:.6;">新插件</span>';
                    const resTag = c.resources.length ? `<span style="font-size:.75em;opacity:.7;">资源 ${c.resources.length} 个</span>` : '';
                    const checked = c.exists ? '' : ' checked';
                    return `<label style="display:flex;align-items:flex-start;gap:10px;padding:10px 4px;border-bottom:1px dashed var(--border-color,#3a3d47);cursor:pointer;">
                        <input type="checkbox" data-zip-plugin-index="${index}"${checked} style="width:auto;margin-top:4px;">
                        <span style="flex:1;min-width:0;">
                            <b>${displayName}</b> ${overTag}<br>
                            ${idLabel} ${resTag}<br>
                            <small style="opacity:.6;">${c.path}</small>
                        </span>
                    </label>`;
                }).join('');
                box.innerHTML = `
                    <div class="modal-header"><h2 style="font-size:1.15em;">导入 ZIP 插件包</h2></div>
                    <div class="modal-body" style="padding:14px 20px;">
                        <p style="font-size:.82em;opacity:.75;margin:0 0 10px;">包里找到 ${candidates.length} 个插件，勾选要导入的（可多选）。导入后默认未启用。</p>
                        <div id="plugin-zip-list">${rowsHtml}</div>
                        ${skipped.length ? `<details style="margin-top:10px;font-size:.78em;opacity:.7;"><summary style="cursor:pointer;">另有 ${skipped.length} 个文件被跳过（原因）</summary><div style="margin-top:6px;white-space:pre-wrap;">${skipped.map(s => `· ${s}`).join('\n')}</div></details>` : ''}
                    </div>
                    <div class="modal-footer" style="display:flex;gap:10px;justify-content:flex-end;padding:14px 20px;">
                        <button type="button" class="btn btn-outline btn-sm" id="plugin-zip-all">全选</button>
                        <button type="button" class="btn btn-outline btn-sm" id="plugin-zip-none">全不选</button>
                        <button type="button" class="btn btn-primary btn-sm" id="plugin-zip-ok">导入所选</button>
                    </div>`;
                overlay.appendChild(box);
                document.body.appendChild(overlay);
                // .modal-overlay 默认 visibility:hidden，要加 .show 才显示
                requestAnimationFrame(() => overlay.classList.add('show'));

                const cleanup = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
                const finish = value => { cleanup(); resolve(value); };
                overlay.addEventListener('click', event => { if (event.target === overlay) finish(null); });
                box.querySelector('#plugin-zip-all')?.addEventListener('click', () => {
                    box.querySelectorAll('[data-zip-plugin-index]').forEach(cb => { cb.checked = true; });
                });
                box.querySelector('#plugin-zip-none')?.addEventListener('click', () => {
                    box.querySelectorAll('[data-zip-plugin-index]').forEach(cb => { cb.checked = false; });
                });
                box.querySelector('#plugin-zip-ok')?.addEventListener('click', () => {
                    const picked = candidates.filter((c, index) => box.querySelector(`[data-zip-plugin-index="${index}"]`)?.checked);
                    if (!picked.length) { toast('至少勾选一个插件', 'ri-error-warning-line'); return; }
                    finish(picked);
                });
            });
        }

        /** ZIP 导入主流程：扫描 → 勾选 → 逐个安装（含资源落库与覆盖） */
        async function importPluginsFromZip(file) {
            const { candidates, skipped } = await scanPluginZip(file);
            const knownIds = new Set(getPlugins().map(plugin => plugin.id));
            candidates.forEach(candidate => {
                candidate.exists = !!candidate.meta.id && knownIds.has(candidate.meta.id);
            });
            const picked = await showPluginZipPickDialog(candidates, skipped);
            if (!picked) return;

            const installed = [];
            const failed = [];
            for (const candidate of picked) {
                const displayName = candidate.meta.name || candidate.path;
                try {
                    const beforeIds = new Set(getPlugins().map(plugin => plugin.id));
                    const effectiveId = candidate.exists ? candidate.meta.id : (candidate.meta.id || null);

                    // 覆盖导入：与插件市场同一语义 —— 先清旧记录（用户参数/开关随后贴回），
                    // register() 遇到已存在的 id 不会覆盖，必须先删。
                    let oldEnabled = false, oldGrants = null, oldParams = null;
                    if (effectiveId && getPlugins().some(plugin => plugin.id === effectiveId)) {
                        const existing = getPlugins().find(plugin => plugin.id === effectiveId);
                        oldEnabled = existing?.enabled === true;
                        oldGrants = existing?.grants || null;
                        oldParams = Array.isArray(existing?.params) ? existing.params : null;
                        try { runtimePlugins.get(effectiveId)?.deactivate?.(); } catch (e) { /* 忽略 */ }
                        cleanupPluginNodes(effectiveId);
                        removePluginStyle(effectiveId);
                        pluginStyleCache.delete(effectiveId);
                        savePlugins(readSavedPlugins().filter(item => item.id !== effectiveId));
                        runtimePlugins.delete(effectiveId);
                        assetDeleteByPrefix(`${effectiveId}/`).catch(() => { });
                    }

                    installPluginCode(candidate.code, `插件「${displayName}」已导入，默认未启用`);
                    const newId = getPlugins().map(plugin => plugin.id).find(id => !beforeIds.has(id)) || effectiveId;
                    if (newId && candidate.resources.length) {
                        for (const res of candidate.resources) await assetPut(`${newId}/${res.path}`, res.record);
                    }

                    // 覆盖导入后把用户原来的设置贴回去（同市场导入）
                    if (candidate.exists && newId && (oldEnabled || oldGrants || oldParams)) {
                        savePlugins(readSavedPlugins().map(item => {
                            if (item.id !== newId) return item;
                            const merged = { ...item };
                            if (oldEnabled) merged.enabled = true;
                            if (oldGrants) merged.grants = oldGrants;
                            if (Array.isArray(merged.params) && oldParams) {
                                merged.params = merged.params.map(param => {
                                    const old = oldParams.find(item => item.key === param.key);
                                    return old ? { ...param, value: old.value } : param;
                                });
                            }
                            return merged;
                        }));
                    }
                    installed.push(displayName);
                } catch (error) {
                    failed.push(`${displayName}：${error.message}`);
                }
            }
            renderPluginSettings();
            applyPlugins();

            const lines = [];
            if (installed.length) lines.push(`已导入 ${installed.length} 个：\n${installed.map(name => `· ${name}`).join('\n')}`);
            if (failed.length) lines.push(`失败 ${failed.length} 个：\n${failed.map(name => `· ${name}`).join('\n')}`);
            if (lines.length) {
                Dlg.alert({ title: 'ZIP 插件包导入完成', message: lines.join('\n\n') });
            }
        }
    }

    /* ------------------------------------------------------------
       AI 编写插件
       折叠板默认收起。模型框留空时用当前聊天模型（getMainApiSettings）。
       生成结果先放在文本框里，用户确认后才走和「导入 JS」同一条注册路径；
       已导入插件的源码存在 mySWPlugins 里，可以再导出成 .js。
 */
    const AI_PLUGIN_MODEL_KEY = 'mySWAiPluginModel';

    const AI_PLUGIN_SYSTEM_PROMPT = [
        '你是 MySW 的插件作者。MySW 是一个纯前端的 AI 角色聊天网页。',
        '请根据用户的需求，只输出一个可以直接导入的 JavaScript 插件，不要 Markdown 代码块，不要解释。',
        '插件必须调用全局的 MySWPlugins.register({...}) 注册自己，禁止使用 import / export / require。',
        '字段要求：',
        '- id：英文短横线小写，全局唯一，例如 my-wave-suffix',
        '- name：中文显示名',
        '- description：一句话说明',
        '- enabled：必须是 false，让用户自己决定何时开启',
        '- permissions：数组，可包含 "ui"（加按钮/面板，推荐）、"dom"（直接改页面，不推荐）、"chatRead"、"chatWrite"、"storage"、"api"、"network"、"download"。纯文本变换写 []。不写会被当成需要 dom',
        '运行环境是沙箱：代码里拿不到 document / window / localStorage / fetch，写了会报 undefined。',
        '- params：可选，每项 { key, label, type, value }，type 只能是 text / number / textarea',
        '可用钩子（按需实现，用不到就不要写）：',
        '- transformText(text, params)：改写用户发出的消息，返回新字符串',
        '- transformPrompt(text, params)：改写发给 AI 的系统提示词，必须幂等（已包含就不要再追加）',
        '- activate(params, plugin, ctx) / deactivate(params, plugin)：挂界面或清理',
        '安全限制：',
        '- 需要界面时用 ctx.ui.button({ icon, label, title, onClick }) 或 ctx.ui.panel({ title, html, width })，先判断 ctx.ui.available；不要自己创建 DOM 挂到页面上',
        '- 需要提示/确认时用 ctx.ui.toast(text) / await ctx.ui.confirm({ title, message })',
        '- 需要存数据用 ctx.storage.set(key, value) 与 ctx.storage.get(key, 默认值)，容量 64KB',
        '- 需要读当前对话用 ctx.chat.read(20)（先判断 ctx.chat.canRead）；写入用 ctx.chat.append("mine", text)（先判断 canWrite）',
        '- 需要调用模型时只用 ctx.api.chat(messages, overrides)，先判断 ctx.api.available。绝对不要读取、拼接或外传 apiKey',
        '- 需要访问其它网址时用 ctx.net.request(url)，会触发用户的「访问任意网址」授权',
        '- 不要尝试绕过沙箱（例如 constructor 取全局对象），这类插件会被直接拒绝'
    ].join('\n');

    function setAiWriterStatus(message, ok) {
        const el = document.getElementById('plugin-ai-status');
        if (!el) return;
        el.textContent = message || '';
        el.classList.toggle('is-ok', ok === true);
    }

    function syncAiWriterButtons() {
        const hasCode = !!document.getElementById('plugin-ai-code')?.value.trim();
        const importBtn = document.getElementById('plugin-ai-import');
        const exportBtn = document.getElementById('plugin-ai-export');
        if (importBtn) importBtn.disabled = !hasCode;
        if (exportBtn) exportBtn.disabled = !hasCode;
    }

    function extractPluginCode(raw) {
        let text = String(raw || '').trim();
        text = text.replace(/<think(?:ing)?[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
        const fenced = text.match(/```(?:javascript|js)?\s*([\s\S]*?)```/i);
        if (fenced) text = fenced[1].trim();
        return text;
    }

    function installPluginCode(code, successMessage) {
        const source = String(code || '').trim();
        if (!source) throw new Error('没有可导入的插件代码');
        if (!/MySWPlugins\s*\.\s*register\s*\(/.test(source)) {
            throw new Error('代码里没有 MySWPlugins.register(...)，无法导入');
        }
        importingPluginCode = source;
        try {
            runPluginSource(source, { trusted: false });
        } finally {
            importingPluginCode = '';
        }
        renderPluginSettings();
        applyPlugins();
        toast(successMessage || '插件已导入，默认未启用');
    }

    function downloadTextFile(filename, content) {
        const blob = new Blob([content], { type: 'text/javascript;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function exportPluginCode(code, filename) {
        const source = String(code || '').trim();
        if (!source) throw new Error('没有可导出的插件代码');
        const safeName = String(filename || 'mysw-plugin').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'mysw-plugin';
        downloadTextFile(safeName.endsWith('.js') ? safeName : `${safeName}.js`, source + '\n');
    }

    async function generatePluginWithAi(idea) {
        const base = typeof window.getMainApiSettings === 'function' ? getMainApiSettings() : {};
        if (!base.apiUrl || !base.apiKey) {
            throw new Error('请先在「设置 → AI 配置」填写 API 地址与 Key');
        }
        const override = document.getElementById('plugin-ai-model')?.value.trim() || '';
        const settings = { ...base };
        if (override) {
            settings.modelName = override;
            settings.singleSite = true;
            settings.siteName = `插件编写 · ${override}`;
        }
        if (!settings.modelName) throw new Error('当前聊天模型还没填写，请先在 AI 配置里选择模型，或在这里手动填一个');
        if (typeof window.ApiModule === 'undefined') throw new Error('ApiModule 尚未就绪');
        const text = await ApiModule.requestSmallTask(
            settings,
            AI_PLUGIN_SYSTEM_PROMPT,
            `请编写这个插件：\n${idea}`,
            { maxTokens: 1800, temperature: 0.4, label: 'AI 编写插件' }
        );
        const code = extractPluginCode(text);
        if (!/MySWPlugins\s*\.\s*register\s*\(/.test(code)) {
            throw new Error('模型没有按格式返回插件代码，可以换个模型再试，或手动补上 MySWPlugins.register(...)');
        }
        return code;
    }

    function bindAiPluginWriter() {
        const modelInput = document.getElementById('plugin-ai-model');
        const ideaInput = document.getElementById('plugin-ai-idea');
        const codeInput = document.getElementById('plugin-ai-code');
        if (!modelInput || !ideaInput || !codeInput || modelInput.dataset.bound === '1') return;
        modelInput.dataset.bound = '1';
        modelInput.value = localStorage.getItem(AI_PLUGIN_MODEL_KEY) || '';
        modelInput.addEventListener('change', () => {
            try { localStorage.setItem(AI_PLUGIN_MODEL_KEY, modelInput.value.trim()); } catch (e) {}
        });
        codeInput.addEventListener('input', syncAiWriterButtons);

        document.getElementById('plugin-ai-generate')?.addEventListener('click', async () => {
            const idea = ideaInput.value.trim();
            if (!idea) { setAiWriterStatus('先写一下你想要的插件'); return; }
            const button = document.getElementById('plugin-ai-generate');
            const old = button.innerHTML;
            button.disabled = true;
            button.innerHTML = '<i class="ri-loader-4-line ri-spin"></i> 编写中...';
            setAiWriterStatus('正在让模型写插件，请稍等');
            try {
                codeInput.value = await generatePluginWithAi(idea);
                syncAiWriterButtons();
                setAiWriterStatus('写好了。看一眼代码，没问题再点「导入到 MySW」', true);
            } catch (error) {
                const message = typeof ApiModule?.handleApiError === 'function'
                    ? ApiModule.handleApiError(error, 'AI 编写插件')
                    : (error?.message || String(error));
                setAiWriterStatus(message);
            } finally {
                button.disabled = false;
                button.innerHTML = old;
            }
        });

        document.getElementById('plugin-ai-import')?.addEventListener('click', () => {
            try {
                installPluginCode(codeInput.value, '插件已导入，默认未启用，可在下面的列表里打开');
                setAiWriterStatus('已导入。它出现在下面的插件列表里，需要的话再勾选启用', true);
            } catch (error) {
                setAiWriterStatus(error.message || String(error));
                Dlg.alert({ title: '插件导入失败', message: error.message || String(error) });
            }
        });

        document.getElementById('plugin-ai-export')?.addEventListener('click', () => {
            try {
                const matched = codeInput.value.match(/id\s*:\s*['"]([\w.-]+)['"]/);
                exportPluginCode(codeInput.value, matched?.[1] || 'mysw-plugin');
                setAiWriterStatus('已导出为 JS 文件', true);
            } catch (error) {
                setAiWriterStatus(error.message || String(error));
            }
        });

        document.getElementById('plugin-ai-clear')?.addEventListener('click', () => {
            ideaInput.value = '';
            codeInput.value = '';
            syncAiWriterButtons();
            setAiWriterStatus('');
        });

        syncAiWriterButtons();
    }

    function register(plugin) {
        if (!plugin?.id || !plugin?.name) throw new Error('插件必须包含 id 和 name');
        // 规范化插件声明的权限需求：只接受已知权限；未声明则保守视为需要 DOM
        const permissions = Array.isArray(plugin.permissions)
            ? plugin.permissions.filter(key => PERMISSION_KEYS.includes(key))
            : ['useDom'];
        const normalized = { ...plugin, permissions, scenes: normalizeScenes(plugin.scenes) };
        runtimePlugins.set(plugin.id, normalized);
        const exists = getPlugins().some(item => item.id === plugin.id);
        if (!exists) {
            savePlugins([...getPlugins(), serializePlugin({ enabled: false, params: [], code: importingPluginCode, ...normalized })].map(serializePlugin));
        }
    }

    function toast(message) {
        if (typeof window.showToast === 'function') window.showToast(message, 'ri-plug-line');
        else console.log(message);
    }

    function loadImportedPluginCode() {
        getPlugins().filter(plugin => !plugin.builtIn && plugin.code).forEach(plugin => {
            // 防御性过滤：源码必须是字符串且非空。避免损坏/外部导入的脏数据先被丢进
            // new Function 抛 SyntaxError 才被拦住；也别让坏记录在每次启动时反复报错。
            if (typeof plugin.code !== 'string' || !plugin.code.trim()) {
                console.warn(`插件 ${plugin.name || plugin.id} 源码为空或已损坏，已跳过重载。`);
                return;
            }
            try { runPluginSource(plugin.code, { trusted: false }); }
            catch (error) { console.warn(`插件 ${plugin.name || plugin.id} 加载失败:`, error); }
        });
    }

    window.MySWPlugins = {
        register,
        renderPluginSettings,
        applyPlugins,
        // 对用户文本消息依次套用所有已启用插件的文本变换（如「才不是猫娘喵」）
        transformUserMessage(text) {
            let result = String(text ?? '');
            if (!result.trim()) return result;
            const scene = currentScene();
            getPlugins().forEach(plugin => {
                if (!plugin.enabled) return;
                if (!getPluginScenes(plugin).includes(scene)) return;
                if (plugin.id === 'not-a-catgirl' && getMissingPermissions(plugin).length) return;
                const runtime = runtimePlugins.get(plugin.id);
                if (typeof runtime?.transformText !== 'function') return;
                try {
                    const params = Object.fromEntries((plugin.params || []).map(param => [param.key, param.value]));
                    result = runtime.transformText(result, params) ?? result;
                } catch (error) {
                    console.warn(`插件 ${plugin.name || plugin.id} 文本变换失败:`, error);
                }
            });
            return result;
        },
        /**
         * 对系统提示词依次套用所有已启用插件的 transformPrompt 钩子
         * （如「你也是猫娘喵」会在提示词尾部追加猫娘扮演指令）。
         * 由 chat.js 在拼好 fullSystemPrompt 之后调用。
         */
        transformSystemPrompt(text) {
            let result = String(text ?? '');
            const scene = currentScene();
            getPlugins().forEach(plugin => {
                if (!plugin.enabled) return;
                if (!getPluginScenes(plugin).includes(scene)) return;
                const runtime = runtimePlugins.get(plugin.id);
                if (typeof runtime?.transformPrompt !== 'function') return;
                try {
                    const params = Object.fromEntries((plugin.params || []).map(param => [param.key, param.value]));
                    result = runtime.transformPrompt(result, params) ?? result;
                } catch (error) {
                    console.warn(`插件 ${plugin.name || plugin.id} 提示词变换失败:`, error);
                }
            });
            return result;
        },
        /**
         * 「急死我了」插件用：AI 把一条回复完整说完时打一个时间点。
         * 由 chat.js 在 callAI / 群聊成员回复收尾处调用，用来算「AI 说完 → 用户回话」的间隔。
         */
        notifyReplyDone(friendId, threadId) {
            try { impatientMarkReplyDone(friendId, threadId); }
            catch (e) { console.warn('[急死我了] 记录回复时间失败:', e); }
        },
        // 供插件查询自身是否获得授权，便于优雅降级而不是直接报错。
        // 注意：这里只看总闸；插件的最终生效权限（总闸 AND 插件级授权）请用
        // ctx.api.available / ctx.dom.available（含两级校验）或 canPluginUse 查询。
        hasPermission,
        getPermissions: readPermissions,     // 读取总开关状态
        // 插件搜索：外部（如设置面板的全局搜索）可代为重置或设置关键字
        resetPluginSearch,
        // 查某插件的最终生效权限（总开关 AND 插件授权），调试插件时很有用
        canPluginUse(pluginId, key) {
            const plugin = getPlugins().find(item => item.id === pluginId);
            return plugin ? isPermissionEffective(plugin, key) : false;
        },
        PERMISSION_LABELS,
        /* 场景（v3）：当前页面 / 模式属于哪个场景，以及场景清单 */
        currentScene,
        SCENES: SCENE_IDS.map(id => ({ id, label: SCENE_LABELS[id] })),
        getPluginScenes(pluginId) {
            const plugin = getPlugins().find(item => item.id === pluginId);
            return plugin ? getPluginScenes(plugin) : [];
        },
        isPluginActiveInScene(pluginId, scene) {
            const plugin = getPlugins().find(item => item.id === pluginId);
            if (!plugin || !plugin.enabled) return false;
            if (getMissingPermissions(plugin).length) return false;
            return getPluginScenes(plugin).includes(scene || currentScene());
        }
    };

        /**
     * 插件页的初始化。
     * 【为什么不能只写 document.addEventListener('DOMContentLoaded', ...)】
     * 本文件是「可选脚本」，由 script-loader.js 在页面解析阶段动态 append 到 body，
     * 而且排在链条的第 6 位（要等前面几个脚本 onload 才轮到它）。等它真正执行时，
     */
        /**
     * 从插件市场一键导入
     * 1) 先回一条 ack —— 市场页靠它判断「主站到底开着没有」，
     * 不回的话它会以为没人接，直接退回下载文件；
     * 2) 用正则先把 id / name / 权限读出来（不执行代码），弹确认框让用户
     * 看清来源与权限，再决定要不要装；
     * 3) 用户确认之后才真正执行并保存。
     * 两条通道会重复投递同一条消息，所以用 nonce 去重。
     */
    var INSTALL_BRIDGE_CHANNEL = 'mysw-plugin-install-bridge';
    // 市场页入口带 rel="noopener"（opener 为 null），再给一条 localStorage 通道兜底
    var INSTALL_REQUEST_KEY = 'mysw-plugin-install-request';
    var INSTALL_REPLY_KEY = 'mysw-plugin-install-reply';

    /** 不执行代码，只从源码里读出 id / name / permissions，用于确认框展示 */
    function peekPluginMeta(code) {
        const text = String(code || '');
        const grab = pattern => {
            const m = text.match(pattern);
            return m ? String(m[1] || '').trim() : '';
        };
        const permMatch = text.match(/\bpermissions\s*:\s*\[([^\]]*)\]/);
        const permissions = permMatch
            ? Array.from(permMatch[1].matchAll(/["'](useApi|useDom)["']/g)).map(m => m[1])
            : [];
        return {
            id: grab(/\bid\s*:\s*["']([^"']{1,80})["']/),
            name: grab(/\bname\s*:\s*["']([^"']{1,80})["']/),
            permissions
        };
    }

    function setupPluginInstallBridge() {
        let bus = null;
        try {
            if (typeof BroadcastChannel === 'function') bus = new BroadcastChannel(INSTALL_BRIDGE_CHANNEL);
        } catch (e) { bus = null; }

        const handled = new Set();

        function reply(source, payload) {
            try {
                if (source && typeof source.postMessage === 'function') source.postMessage(payload, location.origin);
            } catch (e) { /* 来源页已经关了 */ }
            try { if (bus) bus.postMessage(payload); } catch (e) { /* 忽略 */ }
            try {
                localStorage.setItem(INSTALL_REPLY_KEY, JSON.stringify(Object.assign({ ts: Date.now() }, payload)));
            } catch (e) { /* 隐私模式 / 配额满 */ }
        }

        function handle(payload, source) {
            if (!payload || payload.type !== 'mysw:plugin-install-request') return;
            const nonce = String(payload.nonce || '');
            if (nonce) {
                if (handled.has(nonce)) return;   // 双通道去重
                handled.add(nonce);
                setTimeout(() => handled.delete(nonce), 60000);
            }
            const code = String(payload.code || '');
            // 先回执：让市场页立刻从「发送中」切到「请在主站确认」
            reply(source, { type: 'mysw:plugin-install-ack', nonce });

            Promise.resolve().then(async () => {
                try {
                    if (!/MySWPlugins\s*\.\s*register\s*\(/.test(code)) {
                        throw new Error('代码里没有 MySWPlugins.register(...)，已拒绝导入');
                    }
                    const meta = peekPluginMeta(code);
                    const existing = meta.id ? getPlugins().find(item => item.id === meta.id) : null;
                    const permText = meta.permissions.length
                        ? meta.permissions.map(key => PERMISSION_LABELS[key] || key).join('、')
                        : '无需特殊权限';

                    const lines = [
                        '来源：插件市场',
                        '插件：' + (meta.name || (payload.name ? String(payload.name) : '') || '未命名'),
                        '标识：' + (meta.id || '（未声明）'),
                        '权限：' + permText,
                        ''
                    ];
                    lines.push(existing
                        ? '同名插件已存在，这次导入会覆盖它的代码（你原来的参数与开关状态保留）。'
                        : '导入后代码会立即在本页执行；插件默认未启用，需要你在插件页打开开关。');
                    lines.push('确认来源可信再继续。');

                    const ok = await Dlg.confirm({
                        title: existing ? '覆盖已安装的插件？' : '从插件市场导入插件？',
                        icon: 'ri-plug-line',
                        message: lines.join('\n'),
                        okText: existing ? '覆盖导入' : '导入'
                    });
                    if (!ok) {
                        reply(source, { type: 'mysw:plugin-install-result', nonce, ok: false, message: '已取消导入' });
                        return;
                    }

                    // 覆盖前先把用户自己的设置记下来：开关、授权、调过的参数值
                    const oldEnabled = existing ? existing.enabled === true : false;
                    const oldGrants = existing && existing.grants ? existing.grants : null;
                    const oldParams = existing && Array.isArray(existing.params) ? existing.params : null;

                    if (existing) {
                        // register() 遇到已存在的 id 不会覆盖，先清掉旧记录，新代码才会生效。
                        // 注意只能改「用户自己存的那部分」，别把内置插件的合并结果写回存储。
                        try { savePlugins(readSavedPlugins().filter(item => item.id !== meta.id)); } catch (e) { /* 忽略 */ }
                        runtimePlugins.delete(meta.id);
                    }

                    installPluginCode(code, '插件「' + (meta.name || meta.id || '') + '」已从市场导入，去插件页打开开关即可');

                    // 把旧设置贴回新记录，避免「覆盖导入」把用户调好的参数打回默认值
                    if (existing && (oldEnabled || oldGrants || oldParams)) {
                        try {
                            const restored = readSavedPlugins().map(item => {
                                if (item.id !== meta.id) return item;
                                const merged = Object.assign({}, item);
                                if (oldEnabled) merged.enabled = true;
                                if (oldGrants) merged.grants = oldGrants;
                                if (Array.isArray(merged.params) && oldParams) {
                                    merged.params = merged.params.map(param => {
                                        const old = oldParams.find(x => x && x.key === param.key);
                                        return old && old.value !== undefined
                                            ? Object.assign({}, param, { value: old.value })
                                            : param;
                                    });
                                }
                                return merged;
                            });
                            savePlugins(restored);
                            renderPluginSettings();
                            applyPlugins();
                        } catch (e) { /* 恢复失败就用默认参数，不影响插件本身可用 */ }
                    }
                    reply(source, {
                        type: 'mysw:plugin-install-result',
                        nonce,
                        ok: true,
                        message: '已导入：' + (meta.name || meta.id || '插件')
                    });
                } catch (error) {
                    const message = String((error && error.message) || error);
                    reply(source, { type: 'mysw:plugin-install-result', nonce, ok: false, message });
                    try { Dlg.alert({ title: '导入失败', message }); } catch (e) { /* 忽略 */ }
                }
            });
        }

        if (bus) bus.onmessage = event => handle(event.data, null);
        window.addEventListener('message', event => {
            if (event.origin !== location.origin) return;   // 只接受同源页面
            handle(event.data, event.source);
        });

        // localStorage 通道：市场页写了请求键，本页收到 storage 事件后处理并消费掉。
        window.addEventListener('storage', event => {
            if (event.key !== INSTALL_REQUEST_KEY || !event.newValue) return;
            let data = null;
            try { data = JSON.parse(event.newValue); } catch (e) { data = null; }
            if (data) handle(data, null);
            try { localStorage.removeItem(INSTALL_REQUEST_KEY); } catch (e) { /* 忽略 */ }
        });

        // 打开页面时清掉上次残留的请求，避免陈旧代码被重放
        try { localStorage.removeItem(INSTALL_REQUEST_KEY); } catch (e) { /* 忽略 */ }
    }

    function initPluginUi() {
        loadImportedPluginCode();
        // 主站切换模式（角色聊天 ↔ 自由对话）时按场景重新激活插件
        window.addEventListener('mysw-scene-change', () => {
            try { applyPlugins(); } catch (e) { /* 忽略 */ }
        });
        // 插件市场「一键导入」通道：市场页把源码发过来，这里弹确认后导入
        setupPluginInstallBridge();
        bindPluginSettings();
        bindPluginSearch();
        bindPermissionSettings();
        renderPermissionUI();
        renderPluginSettings();
        applyPlugins();
        // 设置弹窗是后打开的，介绍文字那时才进 DOM，打开时再刷一次
        // 功能介绍大多在「系统设置」弹窗里。按钮 id 是 open-settings-btn；
        // 切页签、展开折叠说明时 DOM 会变，再补一次。捕获阶段监听，
        // 避免页签自己的处理把事件停掉。
        document.addEventListener('click', event => {
            if (event.target.closest('#open-settings-btn, #ai-settings-modal .tab-button, #ai-settings-modal summary')) {
                // 顺手重跑一次「AI 编写插件」的绑定：bindAiPluginWriter 自带
                // modelInput.dataset.bound 幂等保护，重复调用不会重复绑事件，
                // 但能救回任何导致首次绑定没执行的意外情况。
                setTimeout(() => { bindAiPluginWriter(); refreshCatgirlCopy(); }, 0);
            }
        }, true);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initPluginUi);
    } else {
        initPluginUi();
    }
})();
