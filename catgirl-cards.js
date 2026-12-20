/**
 * catgirl-cards.js —— 实验室 ·「猫娘！牌の奥义！」
 * ------------------------------------------------------------------
 * 一款参考三国杀 / 七圣召唤思路的 1v1 卡牌对战小游戏，完全跑在浏览器本地：
 *   · 左聊天 / 中战场 / 右信息 的三栏对局界面；
 *   · 对手可以从主站角色列表里挑（内置角色、自定义角色、角色卡市场导入的角色都算），
 *     也可以「让 AI 滚蛋」进入自己和自己打的自战模式（双手明牌、无 AI 插手）；
 *   · 卡牌可自定义：卡面（Emoji / 图片直链 / 配色 / 稀有度）、费用、攻血、关键词、
 *     战吼 / 亡语 / 法术效果构建器、描述与风味文字；
 *   · 牌组可自由编辑（预设牌组可复制），支持单局、三局两胜、积分赛（比分先到 N 分）；
 *   · AI 对局逻辑全部走本地启发式（没配 API 也能完整打完），聊天区才用角色人设调模型；
 *   · 对局快照、自定义卡牌、牌组都存在 localStorage，刷新 / 退出后可以接着打。
 */
(function () {
    'use strict';

    if (window.CatgirlCards) return;

    /* 功能开关：被关掉时连样式都不注入 */
    function moduleEnabled() {
        try {
            if (window.ScriptLoader && typeof ScriptLoader.isEnabled === 'function') {
                return ScriptLoader.isEnabled('catgirl-cards.js');
            }
            var raw = localStorage.getItem('scriptLoadSettings');
            var s = raw ? JSON.parse(raw) : {};
            return !(s && s['catgirl-cards.js'] === false);
        } catch (e) { return true; }
    }
    if (!moduleEnabled()) return;

    /* ================= 存档键 ================= */
    var SAVE_MATCH = 'myswCatCards_match_v1';
    var SAVE_CARDS = 'myswCatCards_cards_v1';
    var SAVE_DECKS = 'myswCatCards_decks_v1';
    var SAVE_PREFS = 'myswCatCards_prefs_v1';

    var MAX_BOARD = 5;
    var MAX_HAND = 9;
    var MAX_DECK = 30;
    var MIN_DECK = 12;
    var MAX_COPIES = 2;
    var ULT_COST = 3;

    /* ================= 小工具 ================= */
    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
    function shuffle(arr) {
        var a = arr.slice();
        for (var i = a.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var t = a[i]; a[i] = a[j]; a[j] = t;
        }
        return a;
    }
    function clampInt(v, lo, hi, dft) {
        var n = parseInt(v, 10);
        if (!isFinite(n)) n = dft;
        return Math.max(lo, Math.min(hi, n));
    }
    function toast(msg, icon) {
        try { if (typeof window.showToast === 'function') window.showToast(tr(msg), icon || 'ri-information-line'); } catch (e) { }
    }
    function deepCopy(o) { try { return JSON.parse(JSON.stringify(o)); } catch (e) { return o; } }
    var uidSeq = 1;
    function genUid(prefix) {
        uidSeq += 1;
        return (prefix || 'u') + '_' + Date.now().toString(36) + '_' + uidSeq + '_' + Math.floor(Math.random() * 1e4).toString(36);
    }
    function readJson(key, dft) {
        try {
            var raw = localStorage.getItem(key);
            if (!raw) return dft;
            var v = JSON.parse(raw);
            return v == null ? dft : v;
        } catch (e) { return dft; }
    }
    function writeJson(key, v) {
        try { localStorage.setItem(key, JSON.stringify(v)); return true; }
        catch (e) { return false; }
    }

    /* ================= 双语：中文 / English（跟随主站语言） =================
       主站切到 English（SiteI18n）后，猫娘牌渲染出来的文案整体换成英文：
       · EN_DICT：静态文案，按 key 从长到短在 HTML 字符串里做子串替换；
       · EN_RULES：带数字 / 名字拼出来的句子（回合、日志、提示），先把整句换成英文，
         剩下的词条再交给 EN_DICT；
       · tr(s) 是唯一入口，中文模式下原样返回。 */
    var EN_DICT = {
        "樱花粉": "Sakura Pink",
        "星海蓝": "Star Sea Blue",
        "夜梦紫": "Night Dream Purple",
        "鎏金": "Gilded Gold",
        "猫薄荷": "Catnip",
        "烈焰红": "Flame Red",
        "薄荷青": "Mint Cyan",
        "敌方必须先攻击具有嘲讽的随从。": "Enemies must attack a minion with Taunt first.",
        "该随从造成伤害时，为你的英雄恢复等量生命。": "When this minion deals damage, restore that much health to your hero.",
        "抵挡第一次受到的伤害。": "Blocks the first damage it takes.",
        "随从入场当回合就能攻击。": "This minion can attack the turn it enters.",
        "每回合可以攻击两次。": "Can attack twice each turn.",
        "嘲讽": "Taunt",
        "冲锋": "Charge",
        "吸血": "Lifesteal",
        "圣盾": "Divine Shield",
        "连击": "Windfury",
        "普通": "Common",
        "稀有": "Rare",
        "史诗": "Epic",
        "传说": "Legendary",
        "随从入场时触发": "Triggers when the minion enters",
        "随从死亡时触发": "Triggers when the minion dies",
        "己方回合开始时触发": "Triggers at the start of your turn",
        "己方回合结束时触发": "Triggers at the end of your turn",
        "法术使用时触发": "Triggers when the spell is cast",
        "战吼：": "Battlecry: ",
        "亡语：": "Deathrattle: ",
        "回合开始：": "Turn start: ",
        "回合结束：": "Turn end: ",
        "战吼": "Battlecry",
        "亡语": "Deathrattle",
        "回合开始": "Turn start",
        "回合结束": "Turn end",
        "施放（法术）": "Cast (spell)",
        "施放": "Cast",
        "造成伤害": "Deal damage",
        "伤害值": "Damage",
        "恢复生命": "Restore health",
        "恢复量": "Heal amount",
        "抽牌": "Draw cards",
        "抽几张": "Cards drawn",
        "获得增益": "Gain buff",
        "攻击 +": "Attack +",
        "生命 +": "Health +",
        "召唤猫薄荷": "Summon catnip",
        "数量": "Count",
        "攻/血": "Atk/Hp",
        "奥义充能": "Ultimate charge",
        "充能点": "Charge points",
        "消灭": "Destroy",
        "无需目标": "No target needed",
        "无需数值": "No value needed",
        "一个敌方目标（随从或英雄）": "An enemy target (minion or hero)",
        "一个友方目标（随从或英雄）": "A friendly target (minion or hero)",
        "一个随机敌方随从": "a random enemy minion",
        "一个敌方目标": "an enemy target",
        "一个敌方随从": "an enemy minion",
        "一个友方目标": "a friendly target",
        "一个友方随从": "a friendly minion",
        "敌方英雄": "the enemy hero",
        "我方英雄": "your hero",
        "所有敌方随从": "all enemy minions",
        "所有友方随从": "all friendly minions",
        "场上所有随从": "all minions on the board",
        "随机敌方随从": "a random enemy minion",
        "随从自身": "itself",
        "自身": "itself",
        "猫爪乱击": "Claw Flurry",
        "对敌方英雄造成 2 点伤害，并对所有敌方随从造成 1 点伤害。": "Deal 2 damage to the enemy hero and 1 damage to all enemy minions.",
        "九命回春": "Nine Lives Renewal",
        "为我方英雄恢复 5 点生命，并抽 1 张牌。": "Restore 5 health to your hero and draw 1 card.",
        "猫薄荷风暴": "Catnip Storm",
        "对所有敌方随从造成 2 点伤害。": "Deal 2 damage to all enemy minions.",
        "猫瞳聚焦": "Cat-Eye Focus",
        "本回合获得 1 点额外能量，并抽 1 张牌。": "Gain 1 extra mana this turn and draw 1 card.",
        "猫猫咆哮": "Kitty Roar",
        "所有友方随从获得 +1/+1。": "Give all friendly minions +1/+1.",
        "奶猫斥候": "Kitten Scout",
        "跑得比谁都快，就是容易撞墙。": "Fastest of all — just bad at not hitting walls.",
        "罐头小偷": "Can Thief",
        "顺走一个罐头，顺便攒一点奥义。": "Swipes a can and charges a little Ultimate on the way.",
        "纸箱守卫": "Cardboard Guard",
        "只要箱子够大，猫就觉得自己很安全。": "If the box is big enough, the cat feels perfectly safe.",
        "毛线球狂魔": "Yarn Ball Maniac",
        "一滚过去，全场都乱了。": "One roll and the whole board is a mess.",
        "猫耳剑士": "Cat-Ear Swordsman",
        "剑术一般，耳朵很尖。": "Average swordplay, very sharp ears.",
        "午睡猫娘": "Napping Catgirl",
        "别吵，再睡五分钟喵……": "Don't wake me… five more minutes, nya…",
        "三花忍者": "Calico Ninja",
        "来无影，去有鱼干。": "No shadow in, dried fish out.",
        "猫爪护士": "Paw Nurse",
        "打针不疼，真的不疼喵。": "Shots don't hurt, they really don't, nya.",
        "招财猫": "Lucky Cat",
        "举起的手，放下时还带着一张牌。": "The raised paw comes down holding one more card.",
        "猫薄荷伯爵": "Catnip Count",
        "「你的血……闻起来像猫薄荷。」": "\"Your blood… smells like catnip.\"",
        "月光猫姬": "Moonlight Cat Princess",
        "月光所照之处，皆为猫的领地。": "Wherever moonlight falls is cat territory.",
        "猫神巫女": "Cat Shrine Maiden",
        "摇一摇铃铛，大家都会变强一点。": "Ring the bell and everyone gets a little stronger.",
        "黑猫暗杀者": "Black Cat Assassin",
        "你看见它的时候，已经晚了。": "By the time you see it, it's already too late.",
        "鲸鱼猫船长": "Whale-Cat Captain",
        "一声鲸鸣，甲板上的猫全都炸了毛。": "One whale call and every cat on deck puffs up.",
        "猫猫暴君": "Kitty Tyrant",
        "「朕的罐头呢？」": "\"Where are my cans?\"",
        "九命猫神": "Nine-Lives Cat God",
        "九条命，每一条都很贵。": "Nine lives, and every one is expensive.",
        "棉花糖猫": "Marshmallow Cat",
        "软乎乎的，捏一下会掉出猫薄荷。": "Soft and squishy; squeeze it and catnip falls out.",
        "双子猫又": "Twin Nekomata",
        "两只猫，四条尾巴，八只爪子。": "Two cats, four tails, eight paws.",
        "猫爪拍击": "Paw Swipe",
        "肉垫看起来软，拍上来可不软。": "The pads look soft; the slap does not.",
        "猫薄荷治愈": "Catnip Healing",
        "吸一口，伤口都忘了疼。": "One sniff and the wound forgets the pain.",
        "猫神祈祷": "Cat God's Prayer",
        "喵门。": "Meowmen.",
        "罐头加餐": "Can Snack",
        "吃饱了才有力气抽牌。": "You need a full stomach to draw cards.",
        "炸毛": "Puffed Up",
        "所有猫同时炸毛，场面一度失控。": "Every cat puffs up at once — the board briefly loses control.",
        "猫猫狂化": "Kitty Frenzy",
        "再来一勺猫薄荷！": "One more scoop of catnip!",
        "偷鱼": "Fish Heist",
        "鱼我拿了，牌我也要摸。": "I'll take the fish, and I'll draw a card too.",
        "心之壁": "Wall of Hearts",
        "只要心够厚，伤害就追不上我。": "With a thick enough heart, damage can't catch me.",
        "猫猫军团": "Kitty Legion",
        "一猫呼，百猫应。": "One cat calls, a hundred cats answer.",
        "终极奥义·猫神降临": "Ultimate Art: Cat God Descends",
        "「喵——！」世界安静了。": "\"NYAAA—!\" The world goes quiet.",
        "猫神裁决": "Cat God's Verdict",
        "判你……今晚没有小鱼干。": "I sentence you… to no dried fish tonight.",
        "猫猫突击": "Kitty Rush",
        "低费铺场 + 冲锋抢脸，简单粗暴。": "Cheap minions + Charge to the face. Simple and brutal.",
        "铁壁猫窝": "Iron Wall Cat Nest",
        "嘲讽、治疗、清场，把对局拖到后期。": "Taunt, healing and board clears — drag it to the late game.",
        "奥义爆发": "Ultimate Burst",
        "快速攒奥义，用猫神降临一波带走。": "Charge Ultimates fast and close it out with Cat God Descends.",
        "猫猫对手": "Kitty Rival",
        "猫猫": "Kitty",
        "无名猫猫": "Unnamed Kitty",
        "我的牌组": "My Deck",
        "对手（你操控）": "Opponent (your control)",
        "对手（你操控）的牌组": "Opponent's deck (you control)",
        "对手的牌组": "Opponent's deck",
        "AI 对手": "AI opponent",
        "P1 · 你操控": "P1 · You",
        "P2 · 你操控": "P2 · You",
        "自战笔记": "Self-play notes",
        "本地笔记": "Local notes",
        "角色口吻": "In character",
        "自战": "Self-play",
        "（AI）": " (AI)",
        "（你操控）": " (you control)",
        "·改": " (copy)",
        " 副本": " (copy)",
        "一只普通的猫猫。": "Just an ordinary kitty.",
        "一张普通的猫猫法术。": "Just an ordinary kitty spell.",
        "没有可保存的卡牌": "No card to save",
        "给卡牌起个名字吧": "Give the card a name",
        "卡牌名字最多 16 个字符": "Card name can be at most 16 characters",
        "卡牌类型不对": "Invalid card type",
        "费用需要在 0 ~ 10 之间": "Cost must be between 0 and 10",
        "攻击力需要在 0 ~ 20 之间": "Attack must be between 0 and 20",
        "生命值需要在 1 ~ 30 之间": "Health must be between 1 and 30",
        "一张牌最多带 4 条效果": "A card can have at most 4 effects",
        "一张牌最多 4 条效果": "A card can have at most 4 effects",
        "召唤出来的小猫薄荷。": "A little catnip token that was summoned.",
        "三局两胜": "Best of three",
        "单局决胜": "Single round",
        "积分赛": "Score match",
        "呜……这一局算你厉害，下一局我不会放水了！": "Ugh… you got me this time. I won't go easy next round!",
        "喵呜！只是运气好而已，再来！": "Meow! That was just luck — again!",
        "哼，别得意，比分还没结束呢。": "Hmph, don't get smug. The score isn't settled yet.",
        "喵哈哈，这局我拿下啦～": "Mwahaha, this round is mine～",
        "承让承让，下一局继续喵！": "Much obliged — next round, nya!",
        "看吧，猫猫的奥义可不是吃素的！": "See? A kitty's Ultimate is no joke!",
        "喵～来打牌吧！输了可不许哭哦。": "Nya～ let's play! No crying if you lose, okay?",
        "牌局开始，让我看看你的本事喵。": "Cards are dealt — show me what you've got, nya.",
        "哼哼，猫猫的牌技可是很强的！": "Heh, a kitty's card play is nothing to sneeze at!",
        "轮到你啦，别磨蹭喵～": "Your turn — don't dawdle, nya～",
        "猫猫的回合结束了，该你了！": "Kitty's turn is over — your move!",
        "哼哼，看你怎么接招。": "Heh, let's see how you answer this.",
        "哼，嘴上说得好听，牌桌上见真章喵！": "Hmph, sweet words won't help you at the table, nya!",
        "别想用聊天分散我的注意力，我可不会放水！": "Don't try to distract me with small talk — I won't go easy!",
        "喵？你这一手还差点意思，看我下一张牌。": "Nya? That play was close — watch my next card.",
        "猫猫我可是很记仇的，刚才那下我记住了。": "Kitties never forget — I'll remember that one.",
        "专心打牌啦，不然我要偷你的小鱼干了喵～": "Focus on the game or I'll steal your dried fish, nya～",
        "猫娘！牌の奥义！": "Catgirl! Secret Art of Cards!",
        "聊天": "Chat",
        "信息": "Info",
        "回到对局": "Back to match",
        "大厅": "Lobby",
        "卡牌工坊": "Card Workshop",
        "牌组": "Decks",
        "规则": "Rules",
        "退出": "Exit",
        "发送": "Send",
        "自动（按角色分配）": "Auto (assigned by character)",
        "主站里还没有角色。先去「添加好友」建一个，或在角色卡市场导入角色，再回来选对手。": "No characters on the main site yet. Create one in Add Friend or import one from the Character Market, then come back and pick an opponent.",
        "当前聊天": "Current chat",
        "角色市场": "Character Market",
        "无设定，按默认猫猫性格": "No persona — default kitty personality",
        "这只猫猫还没有人设提示词，聊天时会用默认的傲娇猫娘口吻。": "This kitty has no persona prompt yet; chat uses the default tsundere catgirl voice.",
        "搜索角色名…": "Search character name…",
        "随机一只": "Random one",
        "自战模式：让 AI 滚蛋！": "Self-play: kick the AI out!",
        "没有 AI 会出牌或抢回合，双方手牌全部明牌，轮流由你自己操控两边打完一整局。适合试卡组、测新卡和单纯自己爽。": "No AI plays cards or takes turns — both hands are face-up and you play both sides through the whole match. Great for testing decks, trying new cards, or just messing around.",
        "卡牌对战 · 可自定义": "Card battle · fully customizable",
        "挑一个主站里的角色当对手，或者让 AI 滚蛋自己和自己打。出牌靠费用，随从能攻击，攒满 <b>3 点奥义充能</b> 还能放角色奥义——把对手生命打到 0 就赢下这一局。": "Pick a main-site character as your opponent, or kick the AI out and play against yourself. Cards cost mana, minions attack, and at <b>3 Ultimate charge</b> you can unleash an Ultimate — reduce the opposing hero to 0 to take the round.",
        "🎨 卡面 / 技能 / 血量全可自定义": "🎨 Art / skills / HP all customizable",
        "🏆 单局 · 三局两胜 · 积分赛": "🏆 Single round · Best of three · Score match",
        "💬 左聊天 · 中战场 · 右信息": "💬 Left chat · Middle board · Right info",
        "🧩 内置 + 自定义 + 市场角色都能选": "🧩 Built-in + custom + market characters",
        "继续对局": "Continue match",
        "放弃存档": "Discard save",
        "选个对手": "Pick an opponent",
        "（来自主站角色列表：内置 / 自定义 / 角色市场）": "(from your main-site characters: built-in / custom / market)",
        "选 AI 角色": "Pick AI character",
        "自己和自己打（AI 滚蛋）": "Play against yourself (no AI)",
        "比赛模式与规则": "Match mode & rules",
        "（比分、生命、手牌都能调）": "(score, HP, hand size are adjustable)",
        "一局定胜负，干净利落。": "One game decides it — clean and quick.",
        "三局两胜（BO3）": "Best of three (BO3)",
        "先赢 2 局拿下比赛，先手每局轮换。": "First to 2 round wins takes the match; the first player alternates each round.",
        "每赢一局得 1 分，先到目标分数获胜。": "Each round win is 1 point; first to the target score wins.",
        "积分赛目标分数（先到几分为胜）": "Score-match target (points to win)",
        "起始生命": "Starting HP",
        "初始手牌": "Opening hand",
        "每回合抽牌": "Draw per turn",
        "牌组与奥义": "Decks & Ultimates",
        "编辑牌组": "Edit decks",
        "我的奥义": "My Ultimate",
        "对手的奥义": "Opponent's Ultimate",
        "开始对战": "Start battle",
        "卡牌工坊（自定义卡牌）": "Card Workshop (custom cards)",
        "牌组编辑": "Deck editor",
        "已检测到 AI 配置，对手会在左侧聊天区用角色口吻回话。": "AI settings detected — the opponent will answer in character in the left chat column.",
        "没配 API 也能玩：AI 出牌走本地策略，聊天用兜底台词。": "No API needed: AI card play uses local heuristics, chat falls back to canned lines.",
        "主站里还没有角色，去「添加好友」建一个，或者选「自己和自己打」": "No characters on the main site yet — create one in Add Friend, or pick Play against yourself.",
        "请选择目标：": "Choose a target: ",
        "（点击高亮目标）": " (click a highlighted target)",
        "⚔️ 选择攻击目标（再次点击随从取消）": "⚔️ Choose an attack target (click the minion again to cancel)",
        "🐱 对手思考中…": "🐱 Opponent is thinking…",
        "🐱 对手的回合": "🐱 Opponent's turn",
        "你的回合": "Your turn",
        "比赛结束": "Match over",
        "对手回合…": "Opponent's turn…",
        "结束回合": "End turn",
        "取消": "Cancel",
        "卡牌详情": "Card details",
        "把鼠标移到手牌或随从上，这里会显示卡牌详情。": "Hover a hand card or a minion to see its details here.",
        "对手：": "Opponent: ",
        "法术": "Spell",
        "随从": "Minion",
        "比赛胜利！": "Victory!",
        "惜败……": "So close…",
        "你赢下了这一局！": "You win this round!",
        "这一局被拿下了": "This round was lost",
        "下一局": "Next round",
        "再来一场": "Rematch",
        "返回大厅": "Back to lobby",
        "自战模式：这里是你自己的笔记区，随便记点什么都行。": "Self-play: this is your own notes area — write whatever you like.",
        "知道了": "Got it",
        "认输": "Surrender",
        "🏳 认输": "🏳 Surrender",
        "对局信息": "Match info",
        "对战日志": "Battle log",
        "喵？": "Nya?",
        "放马过来！": "Bring it on!",
        "这局我赢定了！": "I've got this round!",
        "手下留情喵～": "Go easy on me, nya～",
        "记点笔记或吐槽…（Enter 发送）": "Jot a note or a gripe… (Enter to send)",
        "和对手说点什么…（Enter 发送）": "Say something to your opponent… (Enter to send)",
        "认输 / 结束这一局？": "Surrender / end this round?",
        "这一局会直接判对手获胜，比分照常计入当前比赛。": "This round goes to your opponent, and the score still counts for the current match.",
        "确认认输": "Confirm surrender",
        "再打一会儿": "Keep playing",
        "请确认": "Please confirm",
        "确定": "OK",
        "已删除自定义卡牌，并清理了牌组里的引用": "Custom card deleted; deck references cleaned up",
        "牌组已删除": "Deck deleted",
        "没有可以继续的对局": "No match to continue",
        "放弃上一场对局？": "Discard the previous match?",
        "当前对局存档会被删除，无法恢复。": "The current match save will be deleted. This cannot be undone.",
        "放弃": "Discard",
        "留着": "Keep it",
        "未命名牌组": "Untitled deck",
        "读取文件失败": "Failed to read the file",
        "未命名卡牌": "Untitled card",
        "自定义": "Custom",
        "内置": "Built-in",
        "这个目标不合法": "That target is not valid",
        "必须先解决带有嘲讽的随从": "You must deal with the Taunt minion first",
        "现在不能出牌": "You cannot play cards right now",
        "没有合法目标": "No valid target",
        "这个随从刚入场，下回合才能攻击（除非有冲锋）": "This minion just arrived — it can attack next turn (unless it has Charge)",
        "这个随从本回合已经行动过了": "This minion has already acted this turn",
        "先点一下你这边可攻击的随从，再点敌方目标": "Click one of your minions that can attack first, then click an enemy target",
        "不能选择这个目标": "Cannot choose that target",
        "自定义卡牌保存失败（本机存储可能已满）": "Failed to save custom cards (local storage may be full)",
        "牌组保存失败（本机存储可能已满）": "Failed to save decks (local storage may be full)",
        "导出失败": "Export failed",
        "还没有自定义卡牌可以导出": "No custom cards to export yet",
        "已导出自定义卡牌 JSON": "Custom cards exported as JSON",
        "JSON 解析失败，请检查文件内容": "JSON parse failed — check the file contents",
        "没有识别到可导入的卡牌": "No importable cards found",
        "已把内置卡复制到编辑器，改完点「保存卡牌」就会存成你的自定义卡": "Built-in card copied into the editor — adjust it and click Save card to keep it as your own custom card",
        "删除这张自定义卡牌？": "Delete this custom card?",
        "删除后所有牌组里引用它的位置也会一并移除，无法恢复。": "All deck references to it will be removed too. This cannot be undone.",
        "删除": "Delete",
        "预设牌组只读，先点「复制当前牌组」再编辑": "Preset decks are read-only — click Copy current deck first",
        "没有牌组。": "No deck.",
        "预设": "Preset",
        "我的": "Mine",
        "我的卡": "My cards",
        "没有匹配的卡牌。": "No matching cards.",
        "牌组还是空的，从中间卡池点「+」加牌。": "The deck is empty — click + in the card pool to add cards.",
        "还没有卡牌，点「新建卡牌」做一张吧。": "No cards yet — click New card to make one.",
        "还没有效果。随从可以加战吼 / 亡语，法术加上施放效果。": "No effects yet. Minions can add Battlecry / Deathrattle; spells add a Cast effect.",
        "正在编辑自定义卡牌": "Editing a custom card",
        "新卡牌预览（尚未保存）": "New card preview (not saved yet)",
        "↑ 描述由效果自动生成；在左侧「自定义描述」里填写可覆盖它。": "↑ Description is generated from the effects; fill in Custom description on the left to override it.",
        "删除这条效果": "Remove this effect",
        "触发时机": "Trigger",
        "效果机制": "Effect",
        "效果目标": "Target",
        "全部": "All",
        "我的自定义": "My custom",
        "费用（0~10）": "Cost (0–10)",
        "攻击（0~20）": "Attack (0–20)",
        "生命（1~30）": "Health (1–30)",
        "稀有度": "Rarity",
        "🎨 卡牌工坊": "🎨 Card Workshop",
        "自定义卡面（Emoji / 图片直链 / 配色 / 稀有度）、费用、攻血、关键词与效果机制。改完保存，就能在牌组编辑里加进卡组。": "Custom art (emoji / image link / color / rarity), cost, attack & health, keywords and effect mechanics. Save your changes and add the card to a deck in the deck editor.",
        "新建卡牌": "New card",
        "导出我的卡牌": "Export my cards",
        "导入 JSON": "Import JSON",
        "搜索卡牌名…": "Search card name…",
        "编辑自定义卡牌": "Edit custom card",
        "制作新卡牌": "Create a new card",
        "左侧点内置卡可复制一份来改": "Click a built-in card on the left to copy it for editing",
        "卡牌名称（最多 16 字）": "Card name (max 16 chars)",
        "例如：猫猫大元帅": "e.g. Kitty General",
        "卡牌类型": "Card type",
        "随从（有攻击 / 生命，可带关键词）": "Minion (has attack / health, can carry keywords)",
        "法术（一次性效果）": "Spell (one-shot effect)",
        "卡面表情（Emoji）": "Card emoji",
        "输入一个表情，如 🐱": "Enter an emoji, e.g. 🐱",
        "卡面图片直链（可选，填了会盖过表情）": "Direct image URL (optional; overrides the emoji)",
        "卡面配色": "Card color",
        "关键词": "Keywords",
        "效果机制（最多 4 条）": "Effects (max 4)",
        "添加效果": "Add effect",
        "自定义描述（留空则按效果自动生成）": "Custom description (blank = generated from effects)",
        "留空自动生成": "Leave blank to auto-generate",
        "风味文字（可选）": "Flavor text (optional)",
        "一句吐槽或背景": "A quip or a bit of lore",
        "保存卡牌": "Save card",
        "另存为新卡": "Save as new card",
        "删除这张卡": "Delete this card",
        "自定义卡牌保存在本机浏览器（localStorage）。删除自定义卡后，牌组里引用它的位置会被自动清理。": "Custom cards are stored in this browser (localStorage). Deleting a custom card also cleans up deck references.",
        "👀 实时预览": "👀 Live preview",
        "🃏 牌组编辑": "🃏 Deck editor",
        "新建牌组": "New deck",
        "复制当前牌组": "Copy current deck",
        "删除当前牌组": "Delete current deck",
        "设为大厅默认牌组": "Set as default lobby deck",
        "📚 全部牌组": "📚 All decks",
        "当前是预设牌组（只读）。点上方「复制当前牌组」后就可以增删卡牌。": "This is a preset deck (read-only). Click Copy current deck above to add or remove cards.",
        "当前牌组": "Current deck",
        "牌组名": "Deck name",
        "简介": "Description",
        "一句话说明": "One-line description",
        "从牌组移除一张": "Remove one from the deck",
        "加入牌组": "Add to deck",
        "移除一张": "Remove one",
        "只会删除这套牌组，不会删除卡牌本身，也无法恢复。": "Only this deck is deleted — the cards themselves stay. This cannot be undone."
    };
    var EN_RULES = [
        [/—— 轮到 ([^<>]+?)（第 (\d+) 局 · 能量 (\d+)）——/g, "—— $1's turn (Round $2 · Mana $3) ——"],
        [/★ ([^<>]+?) 赢下第 (\d+) 局（比分 (\d+) : (\d+)）/g, "★ $1 wins round $2 (score $3 : $4)"],
        [/🏆 ([^<>]+?) 赢得整场比赛！/g, "🏆 $1 wins the match!"],
        [/══ 第 (\d+) 局开始 · ([^<>]+?) 先手 ══/g, "══ Round $1 begins · $2 goes first ══"],
        [/对局开始！对手：([^<>]+?) · /g, "Match start! Opponent: $1 · "],
        [/([^<>]+?) 的牌堆空了，受到 (\d+) 点疲劳伤害/g, "$1 ran out of cards and took $2 fatigue damage"],
        [/([^<>]+?) 手牌已满，([^<>]+?) 被烧掉了/g, "$1's hand is full — $2 was burned"],
        [/([^<>]+?) 的圣盾抵挡了伤害/g, "$1's Divine Shield blocks the damage"],
        [/([^<>]+?) 受到 (\d+) 点伤害，倒下了/g, "$1 takes $2 damage and falls"],
        [/([^<>]+?) 受到 (\d+) 点伤害（剩 (\d+)）/g, "$1 takes $2 damage ($3 left)"],
        [/([^<>]+?) 的吸血为 ([^<>]+?) 恢复了 (\d+) 点生命/g, "$1's Lifesteal restores $3 health to $2"],
        [/([^<>]+?) 恢复了 (\d+) 点生命（(\d+)\/(\d+)）/g, "$1 restores $2 health ($3/$4)"],
        [/([^<>]+?) 获得了 1 点额外能量并抽了 1 张牌/g, "$1 gains 1 extra mana and draws 1 card"],
        [/([^<>]+?) 恢复了 (\d+) 点生命/g, "$1 restores $2 health"],
        [/([^<>]+?) 获得 \+(\d+)\/\+(\d+)/g, "$1 gains +$2/+$3"],
        [/([^<>]+?) 的随从位已满，猫薄荷没能登场/g, "$1's board is full — Catnip couldn't enter"],
        [/([^<>]+?) 召唤了 (\d+) 个 (\d+)\/(\d+) 的猫薄荷/g, "$1 summons $2 $3/$4 Catnip"],
        [/([^<>]+?) 抽了 (\d+) 张牌/g, "$1 draws $2 card(s)"],
        [/([^<>]+?) 获得了 (\d+) 点奥义充能/g, "$1 gains $2 Ultimate charge"],
        [/([^<>]+?) 离开了战场/g, "$1 leaves the board"],
        [/([^<>]+?) 使用了「([^<>]+?)」（(\d+) 费）/g, "$1 plays \"$2\" ($3 cost)"],
        [/([^<>]+?) 召唤了「([^<>]+?)」\((\d+)\/(\d+)\)/g, "$1 summons \"$2\" ($3/$4)"],
        [/([^<>]+?)（(\d+)）攻击了 ([^<>]+?)（(\d+)）/g, "$1 ($2) attacks $3 ($4)"],
        [/([^<>]+?)（(\d+)）攻击了 ([^<>]+?)(?=<)/g, "$1 ($2) attacks $3"],
        [/✦ ([^<>]+?) 释放了奥义「([^<>]+?)」/g, "✦ $1 unleashes the Ultimate \"$2\""],
        [/「([^<>]+?)」歪了歪头，把注意力放回了牌桌。/g, "\"$1\" tilts their head and turns back to the table."],
        [/第 (\d+) 条效果的机制类型不支持/g, "Effect $1 uses an unsupported mechanic"],
        [/第 (\d+) 条效果的目标不适用于该机制/g, "Effect $1's target doesn't fit that mechanic"],
        [/第 (\d+) 条效果的数值过大/g, "Effect $1 has values that are too large"],
        [/第 (\d+) 条效果的数值至少为 1/g, "Effect $1 needs a value of at least 1"],
        [/积分赛 · 先到 (\d+) 分/g, "Score match · first to $1"],
        [/能量不足（需要 (\d+) 点）/g, "Not enough mana (need $1)"],
        [/随从位已满（最多 (\d+) 个）/g, "Board is full (max $1 minions)"],
        [/奥义充能还不够（需要 (\d+) 点）/g, "Not enough Ultimate charge (need $1)"],
        [/我的牌组「([^<>]+?)」有 (\d+) 张，需要 (\d+)~(\d+) 张。请先去「牌组」里调整，或换一个预设牌组。/g, "Your deck \"$1\" has $2 cards — $3–$4 required. Adjust it in Decks, or pick a preset deck."],
        [/对手的牌组「([^<>]+?)」有 (\d+) 张，需要 (\d+)~(\d+) 张。请先去「牌组」里调整。/g, "Opponent deck \"$1\" has $2 cards — $3–$4 required. Adjust it in Decks."],
        [/正在载入「([^<>]+?)」的角色设定…/g, "Loading $1's persona…"],
        [/已保存新卡牌「([^<>]+?)」/g, "Saved new card \"$1\""],
        [/已更新卡牌「([^<>]+?)」/g, "Updated card \"$1\""],
        [/成功导入 (\d+) 张自定义卡牌/g, "Imported $1 custom cards"],
        [/已复制为可编辑牌组「([^<>]+?)」/g, "Copied as editable deck \"$1\""],
        [/删除牌组「([^<>]+?)」？/g, "Delete deck \"$1\"?"],
        [/牌组最多 (\d+) 张/g, "A deck can hold at most $1 cards"],
        [/每张卡最多带 (\d+) 张/g, "At most $1 copies of each card"],
        [/已把「([^<>]+?)」设为大厅默认的我的牌组/g, "Set \"$1\" as your default lobby deck"],
        [/还需要至少 (\d+) 张才能开打（建议 (\d+)~(\d+) 张）/g, "Need $1 more cards to start (recommended $2–$3)"],
        [/超出上限 (\d+) 张，请删掉一些/g, "Over the limit by $1 — remove some cards"],
        [/牌组可用 · (\d+) \/ (\d+) 张/g, "Deck ready · $1 / $2 cards"],
        [/每张卡最多 (\d+) 张，牌组 (\d+)~(\d+) 张。预设牌组是只读的，点「复制当前牌组」就能改成自己的。/g, "Up to $1 copies per card; a deck needs $2–$3 cards. Preset decks are read-only — click Copy current deck to make your own."],
        [/我的牌组 (\d+)(?=<\/option>)/g, "My Deck $1"],
        [/上一场对局还没打完：第 (\d+) 局，比分 (\d+) : (\d+)/g, "An unfinished match is waiting: Round $1, score $2 : $3"],
        [/已打 (\d+) 场，胜 (\d+) 场，最近击败：([^<>]+)/g, "Played $1 · Won $2 · Last beat: $3"],
        [/已打 (\d+) 场，胜 (\d+) 场/g, "Played $1 · Won $2"],
        [/第 (\d+) 局结束 · 比分 (\d+) : (\d+)/g, "Round $1 over · Score $2 : $3"],
        [/第 (\d+) 局结束 · P(\d+) 获胜/g, "Round $1 over · P$2 wins"],
        [/比赛结束 · P(\d+) 获胜/g, "Match over · P$1 wins"],
        [/第 (\d+) 局结束/g, "Round $1 over"],
        [/第 (\d+) 局 · 先到 (\d+) 分/g, "Round $1 · first to $2"],
        [/第 (\d+) 局( · 先到 (\d+) 分)?/g, "Round $1"],
        [/ · 先到 (\d+) 分/g, " · first to $1"],
        [/第(\d+)局 ([^<>]+?) 胜/g, "Round $1: $2 wins"],
        [/比分 (\d+) : (\d+)/g, "Score $1 : $2"],
        [/当前比分 (\d+) : (\d+) · /g, "Score $1 : $2 · "],
        [/第 (\d+) 局/g, "Round $1"],
        [/P(\d+) 的回合/g, "P$1's turn"],
        [/ · 能量 (\d+)\/(\d+) · 点击手牌出牌，点击随从攻击/g, " · Mana $1/$2 · Click a hand card to play, click a minion to attack"],
        [/([^<>]+?) 以 (\d+) : (\d+) 拿下整场比赛/g, "$1 takes the match $2 : $3"],
        [/手牌 (\d+) · 牌堆 (\d+)/g, "Hand $1 · Library $2"],
        [/对手手牌 (\d+) 张 · 牌堆 (\d+) 张/g, "Opponent hand $1 · Library $2"],
        [/你的牌堆 (\d+) 张 · 已用 (\d+) 张/g, "Your library $1 · Used $2"],
        [/对手奥义「([^<>]+?)」：/g, "Opponent Ultimate \"$1\": "],
        [/你的奥义「([^<>]+?)」：/g, "Your Ultimate \"$1\": "],
        [/（充能满 (\d+) 点后每回合可免费放一次）/g, " (at $1 charge, cast it free once per turn)"],
        [/　对手（你操控）：「([^<>]+?)」/g, "  Opponent (your control): \"$1\""],
        [/　对手：「([^<>]+?)」/g, "  Opponent: \"$1\""],
        [/和 ([^<>]+?) 聊两句吧，TA 会用角色口吻回你。/g, "Say hi to $1 — they reply in character."],
        [/和 ([^<>]+?) 聊天/g, "Chat with $1"],
        [/（(\d+) 张 · 预设）<\/option>/g, "($1 cards · preset)</option>"],
        [/（(\d+) 张）<\/option>/g, "($1 cards)</option>"],
        [/(\d+)(\+?) 费 · (\d+) 张/g, "$1$2 cost · $3 cards"],
        [/(\d+)费/g, "$1 cost"],
        [/(\d+) 费/g, "$1 cost"],
        [/攻 (\d+)/g, "Atk $1"],
        [/血 (\d+)/g, "HP $1"],
        [/ · 需 (\d+)~(\d+) 张/g, " · needs $1–$2 cards"],
        [/(\d+) 张(?=[ ·<])/g, "$1 cards"]
    ];

    var EN_KEYS = null;
    function isEnLang() {
        try { if (window.SiteI18n && typeof SiteI18n.getLang === 'function') return SiteI18n.getLang() === 'en'; } catch (e) { }
        try { return /^en/i.test(document.documentElement.lang || ''); } catch (e) { }
        return false;
    }
    function tr(s) {
        if (s == null) return s;
        if (typeof s !== 'string') s = String(s);
        if (!isEnLang()) return s;
        if (!/[\u4e00-\u9fff]/.test(s)) return s;
        var i;
        for (i = 0; i < EN_RULES.length; i++) s = s.replace(EN_RULES[i][0], EN_RULES[i][1]);
        if (!EN_KEYS) EN_KEYS = Object.keys(EN_DICT).sort(function (a, b) { return b.length - a.length; });
        for (i = 0; i < EN_KEYS.length; i++) {
            var k = EN_KEYS[i];
            if (s.indexOf(k) >= 0) s = s.split(k).join(EN_DICT[k]);
        }
        // 拼接句子里剩下的全角标点，统一换成英文标点
        if (/[，。；：！？（）「」]/.test(s)) {
            s = s.replace(/，/g, ', ').replace(/。/g, '. ').replace(/；/g, '; ').replace(/：/g, ': ')
                .replace(/！/g, '! ').replace(/？/g, '? ')
                .replace(/（/g, ' (').replace(/）/g, ') ')
                .replace(/「/g, '"').replace(/」/g, '"')
                .replace(/ {2,}/g, ' ');
        }
        return s;
    }
    /* 规则弹窗的英文版（中文版还是原来那段，切语言时重新渲染） */
    var EN_HELP = [
        '<div class="cc-help-box">',
        '  <h2>🐾 Catgirl! Secret Art of Cards! · Rules</h2>',
        '  <h3>How to win</h3>',
        '  <p>Both heroes start at 30 HP by default. Reduce the opponent\'s hero to 0 with minion attacks, spells and Ultimates to win the round. In the lobby you can pick <b>Single round</b>, <b>Best of three</b> or <b>Score match</b> (each round win is 1 point; first to the target score takes the match).</p>',
        '  <h3>Turn flow</h3>',
        '  <ul>',
        '    <li>Turn start: max mana +1 (up to 10) and refilled, Ultimate charge +1, draw 1 card, and your minions become ready to attack again.</li>',
        '    <li>The number in the top-left of a hand card is its <b>cost</b>; you need enough mana to play it. Minions have summoning sickness — they can attack next turn; <b>Charge</b> minions can attack the turn they enter.</li>',
        '    <li>Click your own minion (a green frame appears), then click an enemy minion or hero to attack. If the enemy has a <b>Taunt</b> minion, you must deal with it first.</li>',
        '    <li>Click <b>End turn</b> to hand the turn over. Running out of deck deals ever-growing fatigue damage.</li>',
        '  </ul>',
        '  <h3>Keywords</h3>',
        '  <ul>',
        '    <li><b>🛡 Taunt</b>: enemies must attack it first.</li>',
        '    <li><b>⚡ Charge</b>: can attack the turn it enters.</li>',
        '    <li><b>🩸 Lifesteal</b>: when it deals damage, your hero heals for the same amount.</li>',
        '    <li><b>✨ Divine Shield</b>: blocks the first damage it would take.</li>',
        '    <li><b>🌀 Windfury</b>: can attack twice each turn.</li>',
        '  </ul>',
        '  <h3>Ultimates</h3>',
        '  <p>Each turn you gain 1 Ultimate charge (some cards charge it too). At <b>3 points</b>, click the Ultimate button on the hero bar to cast it for free — once per turn. Both your and the opponent\'s Ultimates are picked in the lobby.</p>',
        '  <h3>Card Workshop / Decks</h3>',
        '  <p><b>Card Workshop</b> creates or copies cards: custom <b>art</b> (emoji, image link, color, rarity), <b>cost / attack / health</b>, <b>keywords</b>, and the effect builder for <b>Battlecry / Deathrattle / spell</b> effects (damage, heal, draw, buff, summon, Ultimate charge, destroy). In <b>Decks</b> you build your deck from built-in and custom cards (max 2 copies each, 12–30 cards); preset decks can be copied and edited.</p>',
        '  <h3>Opponents and self-play</h3>',
        '  <p>The opponent list reads your main-site characters: built-in, your own custom characters, and characters imported from the character market are all there. AI card play uses local heuristics, so a full match works without an API; the left chat column calls your model with the character\'s persona (canned lines when no API is set). To kick the AI out, pick <b>Play against yourself</b>: both hands are face-up and you control both sides.</p>',
        '  <div class="cc-help-close"><button type="button" class="cc-btn primary" data-act="close-help">Got it</button></div>',
        '</div>'
    ];


    /* ================= 主题 / 关键词 / 稀有度 ================= */
    var COLORS = {
        pink:   { label: '樱花粉', c1: '#ff8fbd', c2: '#a8326a', glow: 'rgba(255,143,189,.55)', text: '#2b0d1c' },
        blue:   { label: '星海蓝', c1: '#6fd0ff', c2: '#1e4ea8', glow: 'rgba(111,208,255,.5)', text: '#081a33' },
        purple: { label: '夜梦紫', c1: '#c09bff', c2: '#4b2a96', glow: 'rgba(192,155,255,.5)', text: '#190d33' },
        gold:   { label: '鎏金',   c1: '#ffdd8a', c2: '#9a6418', glow: 'rgba(255,221,138,.5)', text: '#2c1c03' },
        green:  { label: '猫薄荷', c1: '#9af0b4', c2: '#1f7a52', glow: 'rgba(154,240,180,.5)', text: '#082417' },
        red:    { label: '烈焰红', c1: '#ff9a86', c2: '#a22828', glow: 'rgba(255,154,134,.5)', text: '#330909' },
        cyan:   { label: '薄荷青', c1: '#8bf5ec', c2: '#166b78', glow: 'rgba(139,245,236,.5)', text: '#062226' }
    };
    var COLOR_KEYS = Object.keys(COLORS);

    var KEYWORDS = {
        taunt:     { label: '嘲讽', icon: '🛡', desc: '敌方必须先攻击具有嘲讽的随从。' },
        charge:    { label: '冲锋', icon: '⚡', desc: '随从入场当回合就能攻击。' },
        lifesteal: { label: '吸血', icon: '🩸', desc: '该随从造成伤害时，为你的英雄恢复等量生命。' },
        shield:    { label: '圣盾', icon: '✨', desc: '抵挡第一次受到的伤害。' },
        windfury:  { label: '连击', icon: '🌀', desc: '每回合可以攻击两次。' }
    };
    var KEYWORD_KEYS = Object.keys(KEYWORDS);

    var RARITIES = {
        common: { label: '普通', c: '#9aa4b6' },
        rare:   { label: '稀有', c: '#66b8ff' },
        epic:   { label: '史诗', c: '#c79bff' },
        legend: { label: '传说', c: '#ffd76e' }
    };

    var TRIGGERS = {
        battlecry:    { label: '战吼', desc: '随从入场时触发' },
        deathrattle:  { label: '亡语', desc: '随从死亡时触发' },
        startTurn:    { label: '回合开始', desc: '己方回合开始时触发' },
        endTurn:      { label: '回合结束', desc: '己方回合结束时触发' },
        spell:        { label: '施放', desc: '法术使用时触发' }
    };

    var OPS = {
        damage:  { label: '造成伤害', unitA: '伤害值', unitB: '', targets: ['anyEnemy', 'enemyMinion', 'enemyHero', 'randomEnemyMinion', 'allEnemyMinions', 'allMinions'] },
        heal:    { label: '恢复生命', unitA: '恢复量', unitB: '', targets: ['anyAlly', 'allyMinion', 'allyHero', 'allAllyMinions', 'self'] },
        draw:    { label: '抽牌',     unitA: '抽几张', unitB: '', targets: ['none'] },
        buff:    { label: '获得增益', unitA: '攻击 +', unitB: '生命 +', targets: ['allyMinion', 'allAllyMinions', 'self'] },
        summon:  { label: '召唤猫薄荷', unitA: '数量', unitB: '攻/血', targets: ['none'] },
        gainUlt: { label: '奥义充能', unitA: '充能点', unitB: '', targets: ['none'] },
        destroy: { label: '消灭',     unitA: '', unitB: '', targets: ['enemyMinion', 'randomEnemyMinion'] }
    };
    var OP_KEYS = Object.keys(OPS);

    var TARGETS = {
        none:              { label: '无需目标', desc: '' },
        anyEnemy:          { label: '一个敌方目标（随从或英雄）', desc: '一个敌方目标' },
        enemyMinion:       { label: '一个敌方随从', desc: '一个敌方随从' },
        anyAlly:           { label: '一个友方目标（随从或英雄）', desc: '一个友方目标' },
        allyMinion:        { label: '一个友方随从', desc: '一个友方随从' },
        enemyHero:         { label: '敌方英雄', desc: '敌方英雄' },
        allyHero:          { label: '我方英雄', desc: '我方英雄' },
        allEnemyMinions:   { label: '所有敌方随从', desc: '所有敌方随从' },
        allAllyMinions:    { label: '所有友方随从', desc: '所有友方随从' },
        allMinions:        { label: '场上所有随从', desc: '场上所有随从' },
        randomEnemyMinion: { label: '随机敌方随从', desc: '一个随机敌方随从' },
        self:              { label: '随从自身', desc: '自身' }
    };

    /* 奥义：充能满 3 点后可主动释放（每回合限一次，不耗能量） */
    var ULTS = {
        claw:  { label: '猫爪乱击', icon: '🐾', desc: '对敌方英雄造成 2 点伤害，并对所有敌方随从造成 1 点伤害。' },
        heal:  { label: '九命回春', icon: '💗', desc: '为我方英雄恢复 5 点生命，并抽 1 张牌。' },
        storm: { label: '猫薄荷风暴', icon: '🌪', desc: '对所有敌方随从造成 2 点伤害。' },
        focus: { label: '猫瞳聚焦', icon: '👁', desc: '本回合获得 1 点额外能量，并抽 1 张牌。' },
        roar:  { label: '猫猫咆哮', icon: '📣', desc: '所有友方随从获得 +1/+1。' }
    };
    var ULT_KEYS = Object.keys(ULTS);

    /* ================= 角色来源（主站角色列表） ================= */
    function friendsMap() {
        try { return (typeof friendsData !== 'undefined' && friendsData) ? friendsData : {}; }
        catch (e) { return {}; }
    }
    function groupsMap() {
        try { return (typeof groupManager !== 'undefined' && groupManager) ? groupManager : {}; }
        catch (e) { return {}; }
    }
    function currentFriend() {
        try { return (typeof currentFriendId !== 'undefined' && currentFriendId) ? String(currentFriendId) : ''; }
        catch (e) { return ''; }
    }
    function myNameSafe() {
        try { return (typeof myUserName !== 'undefined' && myUserName) ? String(myUserName) : ''; }
        catch (e) { return ''; }
    }
    function displayNameOf(id, f) {
        try {
            if (typeof getFriendDisplayName === 'function') {
                var n = getFriendDisplayName(id);
                if (n) return n;
            }
        } catch (e) { }
        try {
            if (typeof window.getFriendDisplayName === 'function') {
                var n2 = window.getFriendDisplayName(id);
                if (n2) return n2;
            }
        } catch (e) { }
        return (f && f.name) || id;
    }
    /* 人设真正的来源是 CharacterPacks：内置角色索引里的 systemPrompt 是空串，提示词按需分片加载 */
    function personaOf(id, f) {
        try {
            if (window.CharacterPacks && typeof CharacterPacks.getPrompt === 'function') {
                var p = CharacterPacks.getPrompt(String(id));
                if (p && String(p).trim()) return String(p).trim();
            }
        } catch (e) { }
        return String((f && f.systemPrompt) || '').trim();
    }
    function warmPacks(ids) {
        try {
            if (!window.CharacterPacks || typeof CharacterPacks.ensure !== 'function') return Promise.resolve();
            return Promise.all(ids.map(function (id) {
                try { return Promise.resolve(CharacterPacks.ensure(String(id))).catch(function () { }); }
                catch (e) { return Promise.resolve(); }
            })).catch(function () { });
        } catch (e) { return Promise.resolve(); }
    }
    function allCharacters() {
        var out = [];
        try {
            var data = friendsMap();
            var cur = currentFriend();
            Object.keys(data).forEach(function (id) {
                var f = data[id];
                if (!f || f.isGroup) return;
                out.push({
                    id: String(id),
                    name: displayNameOf(id, f),
                    avatar: f.avatar || '',
                    persona: personaOf(id, f),
                    isCurrent: String(id) === cur,
                    fromMarket: Boolean(f.fromMarket)
                });
            });
            // 当前聊天角色排在前面，方便直接选
            out.sort(function (a, b) {
                if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
                return a.name.localeCompare(b.name, 'zh-Hans-CN');
            });
        } catch (e) { }
        return out;
    }
    function myProfile() {
        var name = isEnLang() ? 'You' : '你';
        var avatar = '';
        try {
            var n = myNameSafe().trim();
            if (n) name = n;
        } catch (e) { }
        try {
            var el = document.getElementById('input-avatar');
            if (el && el.src) avatar = el.src;
        } catch (e) { }
        return { id: '__me__', name: name, avatar: avatar };
    }

    /* ================= API ================= */
    function apiSettings() {
        try {
            if (typeof window.getMainApiSettings === 'function') return window.getMainApiSettings();
        } catch (e) { }
        try { return JSON.parse(localStorage.getItem('aiChatSettings') || '{}') || {}; }
        catch (e) { return {}; }
    }
    function hasApi() {
        var s = apiSettings();
        return Boolean(s && s.apiUrl && s.apiKey);
    }
    /* 聊天区专用：调角色人设回话；失败 / 超时返回空串，由调用方使用兜底台词 */
    function askAiChat(system, user, maxTokens) {
        var s = apiSettings();
        if (!s || !s.apiUrl || !window.ApiModule || typeof ApiModule.requestSmallTask !== 'function') {
            return Promise.resolve('');
        }
        var task = ApiModule.requestSmallTask(s, system, user, {
            maxTokens: maxTokens || 160,
            temperature: 0.9,
            label: '猫娘牌の奥义'
        }).catch(function () { return ''; });
        var timeout = new Promise(function (r) { setTimeout(function () { r(''); }, 15000); });
        return Promise.race([task, timeout]).then(function (v) {
            return String(v == null ? '' : v).trim();
        });
    }

    /* ================= 卡牌数据 ================= */
    function E(trigger, op, target, a, b) {
        return { trigger: trigger, op: op, target: target || 'none', a: a == null ? 0 : a, b: b == null ? 0 : b };
    }
    var BUILTIN_CARDS = [
        /* ---- 随从 ---- */
        { id: 'b_kitten', name: '奶猫斥候', type: 'minion', cost: 1, atk: 1, hp: 1, emoji: '🐱', color: 'pink', rarity: 'common',
          keywords: ['charge'], effects: [], flavor: '跑得比谁都快，就是容易撞墙。' },
        { id: 'b_thief', name: '罐头小偷', type: 'minion', cost: 1, atk: 1, hp: 2, emoji: '🥫', color: 'gold', rarity: 'common',
          keywords: [], effects: [E('battlecry', 'gainUlt', 'none', 1)], flavor: '顺走一个罐头，顺便攒一点奥义。' },
        { id: 'b_box', name: '纸箱守卫', type: 'minion', cost: 2, atk: 0, hp: 4, emoji: '📦', color: 'blue', rarity: 'common',
          keywords: ['taunt'], effects: [], flavor: '只要箱子够大，猫就觉得自己很安全。' },
        { id: 'b_yarn', name: '毛线球狂魔', type: 'minion', cost: 2, atk: 2, hp: 2, emoji: '🧶', color: 'pink', rarity: 'common',
          keywords: [], effects: [E('battlecry', 'damage', 'randomEnemyMinion', 1)], flavor: '一滚过去，全场都乱了。' },
        { id: 'b_sword', name: '猫耳剑士', type: 'minion', cost: 2, atk: 2, hp: 3, emoji: '⚔️', color: 'blue', rarity: 'common',
          keywords: [], effects: [], flavor: '剑术一般，耳朵很尖。' },
        { id: 'b_nap', name: '午睡猫娘', type: 'minion', cost: 2, atk: 1, hp: 4, emoji: '😴', color: 'green', rarity: 'common',
          keywords: ['taunt'], effects: [], flavor: '别吵，再睡五分钟喵……' },
        { id: 'b_ninja', name: '三花忍者', type: 'minion', cost: 3, atk: 3, hp: 3, emoji: '🥷', color: 'purple', rarity: 'rare',
          keywords: ['charge'], effects: [], flavor: '来无影，去有鱼干。' },
        { id: 'b_nurse', name: '猫爪护士', type: 'minion', cost: 3, atk: 2, hp: 2, emoji: '🩹', color: 'green', rarity: 'common',
          keywords: [], effects: [E('battlecry', 'heal', 'allyHero', 3)], flavor: '打针不疼，真的不疼喵。' },
        { id: 'b_lucky', name: '招财猫', type: 'minion', cost: 3, atk: 2, hp: 4, emoji: '🪙', color: 'gold', rarity: 'rare',
          keywords: [], effects: [E('deathrattle', 'draw', 'none', 1)], flavor: '举起的手，放下时还带着一张牌。' },
        { id: 'b_vamp', name: '猫薄荷伯爵', type: 'minion', cost: 3, atk: 3, hp: 3, emoji: '🍷', color: 'red', rarity: 'rare',
          keywords: ['lifesteal'], effects: [], flavor: '「你的血……闻起来像猫薄荷。」' },
        { id: 'b_moon', name: '月光猫姬', type: 'minion', cost: 4, atk: 4, hp: 4, emoji: '🌙', color: 'purple', rarity: 'rare',
          keywords: [], effects: [E('battlecry', 'damage', 'enemyMinion', 2)], flavor: '月光所照之处，皆为猫的领地。' },
        { id: 'b_miko', name: '猫神巫女', type: 'minion', cost: 4, atk: 3, hp: 5, emoji: '⛩️', color: 'gold', rarity: 'rare',
          keywords: [], effects: [E('battlecry', 'buff', 'allAllyMinions', 1, 1)], flavor: '摇一摇铃铛，大家都会变强一点。' },
        { id: 'b_dark', name: '黑猫暗杀者', type: 'minion', cost: 4, atk: 5, hp: 3, emoji: '🖤', color: 'purple', rarity: 'rare',
          keywords: ['charge'], effects: [], flavor: '你看见它的时候，已经晚了。' },
        { id: 'b_whale', name: '鲸鱼猫船长', type: 'minion', cost: 5, atk: 4, hp: 5, emoji: '🐳', color: 'blue', rarity: 'epic',
          keywords: [], effects: [E('battlecry', 'damage', 'allEnemyMinions', 1)], flavor: '一声鲸鸣，甲板上的猫全都炸了毛。' },
        { id: 'b_tyrant', name: '猫猫暴君', type: 'minion', cost: 5, atk: 6, hp: 4, emoji: '😾', color: 'red', rarity: 'rare',
          keywords: [], effects: [E('battlecry', 'damage', 'enemyHero', 2)], flavor: '「朕的罐头呢？」' },
        { id: 'b_god', name: '九命猫神', type: 'minion', cost: 6, atk: 6, hp: 6, emoji: '👑', color: 'gold', rarity: 'legend',
          keywords: ['taunt', 'shield'], effects: [], flavor: '九条命，每一条都很贵。' },
        { id: 'b_cotton', name: '棉花糖猫', type: 'minion', cost: 2, atk: 1, hp: 1, emoji: '☁️', color: 'pink', rarity: 'common',
          keywords: ['shield'], effects: [E('deathrattle', 'summon', 'none', 1, 1)], flavor: '软乎乎的，捏一下会掉出猫薄荷。' },
        { id: 'b_twin', name: '双子猫又', type: 'minion', cost: 4, atk: 3, hp: 3, emoji: '🐈‍⬛', color: 'purple', rarity: 'epic',
          keywords: ['windfury'], effects: [], flavor: '两只猫，四条尾巴，八只爪子。' },

        /* ---- 法术 ---- */
        { id: 'b_paw', name: '猫爪拍击', type: 'spell', cost: 1, emoji: '🐾', color: 'pink', rarity: 'common',
          keywords: [], effects: [E('spell', 'damage', 'anyEnemy', 2)], flavor: '肉垫看起来软，拍上来可不软。' },
        { id: 'b_heal', name: '猫薄荷治愈', type: 'spell', cost: 1, emoji: '🌿', color: 'green', rarity: 'common',
          keywords: [], effects: [E('spell', 'heal', 'anyAlly', 4)], flavor: '吸一口，伤口都忘了疼。' },
        { id: 'b_pray', name: '猫神祈祷', type: 'spell', cost: 1, emoji: '🙏', color: 'gold', rarity: 'common',
          keywords: [], effects: [E('spell', 'gainUlt', 'none', 2)], flavor: '喵门。' },
        { id: 'b_can', name: '罐头加餐', type: 'spell', cost: 2, emoji: '🥫', color: 'gold', rarity: 'common',
          keywords: [], effects: [E('spell', 'draw', 'none', 2)], flavor: '吃饱了才有力气抽牌。' },
        { id: 'b_puff', name: '炸毛', type: 'spell', cost: 2, emoji: '💢', color: 'red', rarity: 'common',
          keywords: [], effects: [E('spell', 'damage', 'allEnemyMinions', 1)], flavor: '所有猫同时炸毛，场面一度失控。' },
        { id: 'b_rage', name: '猫猫狂化', type: 'spell', cost: 2, emoji: '🔥', color: 'red', rarity: 'common',
          keywords: [], effects: [E('spell', 'buff', 'allyMinion', 2, 2)], flavor: '再来一勺猫薄荷！' },
        { id: 'b_fish', name: '偷鱼', type: 'spell', cost: 2, emoji: '🐟', color: 'blue', rarity: 'rare',
          keywords: [], effects: [E('spell', 'damage', 'anyEnemy', 1), E('spell', 'draw', 'none', 1)], flavor: '鱼我拿了，牌我也要摸。' },
        { id: 'b_wall', name: '心之壁', type: 'spell', cost: 2, emoji: '💗', color: 'pink', rarity: 'common',
          keywords: [], effects: [E('spell', 'heal', 'allyHero', 4), E('spell', 'draw', 'none', 1)], flavor: '只要心够厚，伤害就追不上我。' },
        { id: 'b_legion', name: '猫猫军团', type: 'spell', cost: 4, emoji: '🎏', color: 'green', rarity: 'rare',
          keywords: [], effects: [E('spell', 'summon', 'none', 3, 1)], flavor: '一猫呼，百猫应。' },
        { id: 'b_doom', name: '终极奥义·猫神降临', type: 'spell', cost: 5, emoji: '⚡', color: 'gold', rarity: 'legend',
          keywords: [], effects: [E('spell', 'damage', 'allEnemyMinions', 3), E('spell', 'damage', 'enemyHero', 3)], flavor: '「喵——！」世界安静了。' },
        { id: 'b_judge', name: '猫神裁决', type: 'spell', cost: 4, emoji: '⚖️', color: 'cyan', rarity: 'epic',
          keywords: [], effects: [E('spell', 'destroy', 'enemyMinion')], flavor: '判你……今晚没有小鱼干。' }
    ];
    BUILTIN_CARDS.forEach(function (c) { c.builtin = true; });

    /* 预设牌组：卡片 id 列表（重复即多张，最多 2 张） */
    function expandDeck(pairs) {
        var out = [];
        pairs.forEach(function (p) {
            for (var i = 0; i < p[1]; i++) out.push(p[0]);
        });
        return out;
    }
    var PRESET_DECKS = [
        { id: 'preset_aggro', name: '猫猫突击', desc: '低费铺场 + 冲锋抢脸，简单粗暴。', color: 'pink', preset: true,
          cards: expandDeck([
              ['b_kitten', 2], ['b_thief', 2], ['b_yarn', 2], ['b_sword', 2], ['b_box', 1], ['b_nap', 1],
              ['b_ninja', 2], ['b_dark', 1], ['b_tyrant', 1], ['b_paw', 2], ['b_rage', 2], ['b_fish', 2], ['b_can', 2], ['b_pray', 1], ['b_legion', 1]
          ]) },
        { id: 'preset_control', name: '铁壁猫窝', desc: '嘲讽、治疗、清场，把对局拖到后期。', color: 'blue', preset: true,
          cards: expandDeck([
              ['b_box', 2], ['b_nap', 2], ['b_nurse', 2], ['b_lucky', 2], ['b_whale', 2], ['b_god', 1], ['b_cotton', 2],
              ['b_sword', 2], ['b_miko', 1], ['b_heal', 2], ['b_puff', 2], ['b_wall', 2], ['b_doom', 1], ['b_judge', 1], ['b_can', 2], ['b_paw', 1]
          ]) },
        { id: 'preset_burst', name: '奥义爆发', desc: '快速攒奥义，用猫神降临一波带走。', color: 'purple', preset: true,
          cards: expandDeck([
              ['b_thief', 2], ['b_pray', 2], ['b_yarn', 2], ['b_sword', 2], ['b_ninja', 2], ['b_moon', 2], ['b_vamp', 2],
              ['b_twin', 1], ['b_tyrant', 2], ['b_paw', 2], ['b_rage', 1], ['b_fish', 2], ['b_puff', 2], ['b_doom', 1], ['b_can', 1], ['b_judge', 1], ['b_heal', 1]
          ]) }
    ];

    /* ================= 卡牌库 / 牌组存储 ================= */
    var customCards = [];       // 用户自定义卡
    var userDecks = [];         // 用户牌组
    var cardsById = {};         // 全部卡牌（内置 + 自定义）
    var decksById = {};         // 全部牌组（预设 + 用户）

    function sanitizeCard(raw) {
        if (!raw || typeof raw !== 'object') return null;
        var type = raw.type === 'spell' ? 'spell' : 'minion';
        var name = String(raw.name == null ? '' : raw.name).trim().slice(0, 16) || '无名猫猫';
        var card = {
            id: String(raw.id || '').trim() || genUid('c'),
            name: name,
            type: type,
            cost: clampInt(raw.cost, 0, 10, 1),
            emoji: String(raw.emoji == null ? '' : raw.emoji).trim().slice(0, 8) || (type === 'spell' ? '✨' : '🐱'),
            art: String(raw.art == null ? '' : raw.art).trim().slice(0, 500),
            color: COLORS[raw.color] ? raw.color : 'pink',
            rarity: RARITIES[raw.rarity] ? raw.rarity : 'common',
            keywords: [],
            effects: [],
            text: String(raw.text == null ? '' : raw.text).trim().slice(0, 140),
            flavor: String(raw.flavor == null ? '' : raw.flavor).trim().slice(0, 80),
            custom: true
        };
        if (type === 'minion') {
            card.atk = clampInt(raw.atk, 0, 20, 1);
            card.hp = clampInt(raw.hp, 1, 30, 1);
            (Array.isArray(raw.keywords) ? raw.keywords : []).forEach(function (k) {
                if (KEYWORDS[k] && card.keywords.indexOf(k) < 0) card.keywords.push(k);
            });
        }
        (Array.isArray(raw.effects) ? raw.effects : []).slice(0, 4).forEach(function (e) {
            if (!e || typeof e !== 'object') return;
            var op = OPS[e.op] ? e.op : null;
            if (!op) return;
            var allowedT = OPS[op].targets;
            var target = allowedT.indexOf(e.target) >= 0 ? e.target : allowedT[0];
            var trigger = e.trigger;
            if (type === 'spell') trigger = 'spell';
            else if (trigger !== 'deathrattle' && trigger !== 'startTurn' && trigger !== 'endTurn') trigger = 'battlecry';
            var a = clampInt(e.a, 0, 30, 1);
            var b = clampInt(e.b, 0, 30, 1);
            if (op === 'damage' || op === 'heal') a = clampInt(a, 1, 20, 2);
            else if (op === 'draw') a = clampInt(a, 1, 5, 1);
            else if (op === 'buff') { a = clampInt(a, 1, 10, 1); b = clampInt(b, 1, 10, 1); }
            else if (op === 'summon') { a = clampInt(a, 1, 5, 1); b = clampInt(b, 1, 10, 1); }
            else if (op === 'gainUlt') a = clampInt(a, 1, 5, 1);
            else if (op === 'destroy') { a = 0; b = 0; }
            card.effects.push({ trigger: trigger, op: op, target: target, a: a, b: b });
        });
        return card;
    }
    function rebuildCardIndex() {
        cardsById = {};
        BUILTIN_CARDS.forEach(function (c) { cardsById[c.id] = c; });
        customCards.forEach(function (c) { cardsById[c.id] = c; });
    }
    function rebuildDeckIndex() {
        decksById = {};
        PRESET_DECKS.forEach(function (d) { decksById[d.id] = d; });
        userDecks.forEach(function (d) { decksById[d.id] = d; });
    }
    function loadLibrary() {
        var rawCustom = readJson(SAVE_CARDS, []);
        customCards = [];
        if (Array.isArray(rawCustom)) {
            rawCustom.forEach(function (c) {
                var s = sanitizeCard(c);
                if (s && s.id.indexOf('b_') !== 0) customCards.push(s);
            });
        }
        var rawDecks = readJson(SAVE_DECKS, []);
        userDecks = [];
        if (Array.isArray(rawDecks)) {
            rawDecks.forEach(function (d) {
                if (!d || typeof d !== 'object') return;
                var id = String(d.id || '').trim() || genUid('deck');
                if (id.indexOf('preset_') === 0) return;
                var cards = [];
                (Array.isArray(d.cards) ? d.cards : []).forEach(function (cid) {
                    if (typeof cid === 'string') cards.push(cid);
                });
                userDecks.push({
                    id: id,
                    name: String(d.name || '我的牌组').trim().slice(0, 16) || '我的牌组',
                    desc: String(d.desc || '').trim().slice(0, 60),
                    color: COLORS[d.color] ? d.color : 'cyan',
                    cards: cards,
                    preset: false
                });
            });
        }
        rebuildCardIndex();
        rebuildDeckIndex();
    }
    function saveCustomCards() {
        if (!writeJson(SAVE_CARDS, customCards)) toast('自定义卡牌保存失败（本机存储可能已满）', 'ri-error-warning-line');
    }
    function saveDecks() {
        if (!writeJson(SAVE_DECKS, userDecks)) toast('牌组保存失败（本机存储可能已满）', 'ri-error-warning-line');
    }
    function loadPrefs() {
        var p = readJson(SAVE_PREFS, {});
        return (p && typeof p === 'object') ? p : {};
    }
    function savePrefs(p) { writeJson(SAVE_PREFS, p || {}); }
    function deckCardDefs(deckId) {
        var d = decksById[deckId] || PRESET_DECKS[0];
        var out = [];
        d.cards.forEach(function (cid) {
            var def = cardsById[cid];
            if (def) out.push(def);
        });
        return out;
    }

    /* ================= 卡牌文字与校验 ================= */
    function triggerPrefix(trigger, cardType) {
        if (cardType === 'spell') return '';
        if (isEnLang()) {
            if (trigger === 'battlecry') return 'Battlecry: ';
            if (trigger === 'deathrattle') return 'Deathrattle: ';
            if (trigger === 'startTurn') return 'Turn start: ';
            if (trigger === 'endTurn') return 'Turn end: ';
            return '';
        }
        if (trigger === 'battlecry') return '战吼：';
        if (trigger === 'deathrattle') return '亡语：';
        if (trigger === 'startTurn') return '回合开始：';
        if (trigger === 'endTurn') return '回合结束：';
        return '';
    }
    function effectSentence(e) {
        if (!e) return '';
        var t = TARGETS[e.target] ? TARGETS[e.target].desc : '';
        if (isEnLang()) {
            var te = tr(t);
            switch (e.op) {
                case 'damage': return 'Deal ' + e.a + ' damage to ' + te;
                case 'heal': return 'Restore ' + e.a + ' health to ' + te;
                case 'draw': return 'Draw ' + e.a + (e.a > 1 ? ' cards' : ' card');
                case 'buff': return 'Give ' + te + ' +' + e.a + '/+' + (e.b || 0);
                case 'summon': return 'Summon ' + e.a + ' ' + (e.b || 1) + '/' + (e.b || 1) + ' Catnip';
                case 'gainUlt': return 'Gain ' + e.a + ' Ultimate charge';
                case 'destroy': return 'Destroy ' + te;
                default: return '';
            }
        }
        switch (e.op) {
            case 'damage': return '对' + t + '造成 ' + e.a + ' 点伤害';
            case 'heal': return '为' + t + '恢复 ' + e.a + ' 点生命';
            case 'draw': return '抽 ' + e.a + ' 张牌';
            case 'buff': return '使' + t + '获得 +' + e.a + '/+' + (e.b || 0);
            case 'summon': return '召唤 ' + e.a + ' 个 ' + e.b + '/' + e.b + ' 的猫薄荷';
            case 'gainUlt': return '获得 ' + e.a + ' 点奥义充能';
            case 'destroy': return '消灭' + t;
            default: return '';
        }
    }
    function autoCardText(def) {
        if (!def) return '';
        if (Array.isArray(def.effects) && def.effects.length) {
            var groups = [];
            def.effects.forEach(function (e) {
                var prefix = triggerPrefix(e.trigger, def.type);
                var line = prefix + effectSentence(e);
                if (!line) return;
                var last = groups[groups.length - 1];
                if (last && last.prefix === prefix) last.parts.push(effectSentence(e));
                else groups.push({ prefix: prefix, parts: [effectSentence(e)] });
            });
            return groups.map(function (g) { return g.prefix + g.parts.join(isEnLang() ? ', ' : '，'); }).join(isEnLang() ? '; ' : '；');
        }
        return '';
    }
    function cardText(def) {
        if (!def) return '';
        var custom = String(def.text || '').trim();
        return custom || autoCardText(def) || (def.type === 'minion' ? '一只普通的猫猫。' : '一张普通的猫猫法术。');
    }
    function keywordText(def) {
        if (!def || !Array.isArray(def.keywords) || !def.keywords.length) return '';
        return def.keywords.map(function (k) { return KEYWORDS[k] ? '【' + KEYWORDS[k].label + '】' : ''; }).join('');
    }

    /* 自定义牌的数值校验提示：返回错误字符串或空 */
    function validateCardDraft(d) {
        if (!d) return '没有可保存的卡牌';
        if (!String(d.name || '').trim()) return '给卡牌起个名字吧';
        if (String(d.name).trim().length > 16) return '卡牌名字最多 16 个字符';
        if (!(d.type === 'minion' || d.type === 'spell')) return '卡牌类型不对';
        if (d.cost < 0 || d.cost > 10) return '费用需要在 0 ~ 10 之间';
        if (d.type === 'minion') {
            if (d.atk < 0 || d.atk > 20) return '攻击力需要在 0 ~ 20 之间';
            if (d.hp < 1 || d.hp > 30) return '生命值需要在 1 ~ 30 之间';
        }
        var effs = Array.isArray(d.effects) ? d.effects : [];
        if (effs.length > 4) return '一张牌最多带 4 条效果';
        for (var i = 0; i < effs.length; i++) {
            var e = effs[i];
            if (!e || !OPS[e.op]) return '第 ' + (i + 1) + ' 条效果的机制类型不支持';
            if (OPS[e.op].targets.indexOf(e.target) < 0) return '第 ' + (i + 1) + ' 条效果的目标不适用于该机制';
            if (e.a < 0 || e.a > 30 || e.b < 0 || e.b > 30) return '第 ' + (i + 1) + ' 条效果的数值过大';
        }
        return '';
    }
    function normalizeDraftToCard(draft) {
        var clean = sanitizeCard({
            id: draft.id || genUid('c'),
            name: draft.name,
            type: draft.type,
            cost: draft.cost,
            atk: draft.atk,
            hp: draft.hp,
            emoji: draft.emoji,
            art: draft.art,
            color: draft.color,
            rarity: draft.rarity,
            keywords: draft.keywords,
            effects: draft.effects,
            text: draft.text,
            flavor: draft.flavor
        });
        return clean;
    }

    /* ---------- 以下为对局状态声明（供后续函数共享） ---------- */
    var state = null;           // 当前对局（可存档）
    var activeView = 'lobby';   // lobby | game | workshop | decks
    var ui = {
        lobbyMode: 'ai',        // 'ai' | 'self'
        lobbyCharId: '',
        lobbySearch: '',
        lobbyShowHelp: false,
        selectedHandUid: null,  // 正在选中/待指定的手牌
        selectedAttackerUid: null,
        targeting: null,        // { handUid, side, allowed: [{kind:'hero'|'minion', side, uid}], label }
        hoverDef: null,         // 右侧详情当前展示的卡牌定义
        hoverMinionUid: null,
        helpOpen: false,
        mobilePanel: '',        // '' | 'chat' | 'info'
        workshop: { draft: null, filter: 'all', search: '', editingId: null, dirty: false },
        decks: { selectedDeckId: '', filter: 'all', search: '' },
        chatBusy: false,
        aiThinking: false,
        confirm: null,          // 游戏内确认框 { kind:'surrender'|'discard'|..., title, message, okText, cancelText }
        busy: false             // 结算/切换中的防连点锁
    };
    var runToken = 0;           // 换局 / 退出 / 回到大厅时自增，用来作废异步 AI 流程
    var root = null;
    var gameShellBuilt = false;
    var els = {};
    var aiRunId = 0;
    var chatSeq = 0;

    /* ================= 对局存档 ================= */
    function saveMatch() {
        if (!state) return;
        try {
            // 控制日志/聊天体积，避免长对局把 localStorage 撑爆
            if (state.log.length > 90) state.log = state.log.slice(-90);
            if (state.chat.length > 80) state.chat = state.chat.slice(-80);
            localStorage.setItem(SAVE_MATCH, JSON.stringify(state));
        } catch (e) { /* 存不下不影响本局 */ }
    }
    function loadSavedMatch() {
        try {
            var raw = localStorage.getItem(SAVE_MATCH);
            if (!raw) return null;
            var s = JSON.parse(raw);
            if (!s || !s.config || !Array.isArray(s.players) || s.players.length !== 2) return null;
            if (s.phase === 'matchOver') return null;
            return s;
        } catch (e) { return null; }
    }
    function clearSavedMatch() {
        try { localStorage.removeItem(SAVE_MATCH); } catch (e) { }
    }

    /* ================= 配置 / 数值 ================= */
    function targetWinsOf(config) {
        if (!config) return 1;
        if (config.mode === 'bo3') return 2;
        if (config.mode === 'score') return clampInt(config.targetScore, 1, 9, 3);
        return 1;
    }
    function modeLabelOf(config) {
        if (!config) return '';
        if (config.mode === 'bo3') return '三局两胜';
        if (config.mode === 'score') return '积分赛 · 先到 ' + targetWinsOf(config) + ' 分';
        return '单局决胜';
    }
    function makeMatch(config) {
        return {
            v: 1,
            config: deepCopy(config),
            round: 0,
            scores: [0, 0],
            history: [],
            phase: 'playing',       // playing | roundOver | matchOver
            winner: null,
            matchWinner: null,
            players: [],
            turnIdx: 0,
            turnNo: 0,
            pendingWin: null,
            log: [],
            chat: [],
            startedAt: Date.now()
        };
    }
    function snapshotCardDef(def) {
        return deepCopy({
            id: def.id, name: def.name, type: def.type, cost: def.cost, atk: def.atk, hp: def.hp,
            emoji: def.emoji, art: def.art || '', color: def.color, rarity: def.rarity,
            keywords: def.keywords || [], effects: def.effects || [], text: def.text || '', flavor: def.flavor || ''
        });
    }
    function buildPlayer(idx, config) {
        var deckId = idx === 0 ? config.playerDeckId : config.aiDeckId;
        var defs = deckCardDefs(deckId);
        if (!defs.length) defs = deckCardDefs(PRESET_DECKS[idx === 0 ? 0 : 1].id);
        var deck = shuffle(defs.map(snapshotCardDef));
        var isAI = idx === 1 && !config.selfPlay;
        var baseName = idx === 0
            ? ((!config.playerName || config.playerName === '你') ? (isEnLang() ? 'You' : '你') : config.playerName)
            : (config.selfPlay ? '对手（你操控）' : (config.aiName || '猫猫对手'));
        return {
            idx: idx,
            name: baseName,
            avatar: idx === 0 ? (config.playerAvatar || '') : (config.selfPlay ? '' : (config.aiAvatar || '')),
            isAI: isAI,
            persona: idx === 1 ? (config.aiPersona || '') : '',
            hp: clampInt(config.heroHp, 1, 60, 30),
            maxHp: clampInt(config.heroHp, 1, 60, 30),
            mana: 0,
            maxMana: 0,
            ult: idx === 0 ? (ULTS[config.playerUlt] ? config.playerUlt : 'claw') : (ULTS[config.aiUlt] ? config.aiUlt : 'heal'),
            ultCharge: 0,
            ultUsed: false,
            deck: deck,
            hand: [],
            board: [],
            graveyard: [],
            fatigue: 0
        };
    }

    /* ================= 引擎小工具 ================= */
    function P(idx) { return state.players[idx]; }
    function cur() { return state.players[state.turnIdx]; }
    function oppOf(idx) { return state.players[1 - idx]; }
    function isHumanTurn() {
        if (!state || state.phase !== 'playing') return false;
        var p = cur();
        return !p.isAI;
    }
    function pushLog(cls, text) {
        if (!state) return;
        state.log.push({ c: cls, t: String(text) });
        if (state.log.length > 120) state.log.shift();
    }
    function logFor(idx, text) { pushLog(idx === 0 ? 'me' : 'opp', text); }
    function pushChat(from, text) {
        if (!state) return;
        var t = String(text == null ? '' : text).trim();
        if (!t) return;
        state.chat.push({ from: from, text: t });
        if (state.chat.length > 90) state.chat.shift();
    }
    function findHand(p, handUid) {
        for (var i = 0; i < p.hand.length; i++) if (p.hand[i].uid === handUid) return { card: p.hand[i], index: i };
        return null;
    }
    function findMinionByUid(uid) {
        if (!state) return null;
        for (var s = 0; s < 2; s++) {
            var b = state.players[s].board;
            for (var i = 0; i < b.length; i++) if (b[i].uid === uid) return { minion: b[i], side: s };
        }
        return null;
    }
    function newMinion(def, ownerIdx, opt) {
        opt = opt || {};
        var kw = Array.isArray(def.keywords) ? def.keywords.slice() : [];
        var m = {
            uid: genUid('m'),
            cardId: def.id,
            def: snapshotCardDef(def),
            name: def.name,
            emoji: def.emoji || '🐱',
            art: def.art || '',
            color: def.color || 'pink',
            rarity: def.rarity || 'common',
            atk: opt.atk != null ? opt.atk : (def.atk || 0),
            hp: opt.hp != null ? opt.hp : (def.hp || 1),
            maxHp: opt.hp != null ? opt.hp : (def.hp || 1),
            baseAtk: opt.atk != null ? opt.atk : (def.atk || 0),
            baseHp: opt.hp != null ? opt.hp : (def.hp || 1),
            keywords: kw,
            hasTaunt: kw.indexOf('taunt') >= 0,
            shield: kw.indexOf('shield') >= 0 || opt.shield === true,
            maxAttacks: kw.indexOf('windfury') >= 0 ? 2 : 1,
            attacksLeft: 0,
            justPlayed: true,
            owner: ownerIdx
        };
        if (kw.indexOf('charge') >= 0) {
            m.justPlayed = false;
            m.attacksLeft = m.maxAttacks;
        }
        if (opt.ready) {
            m.justPlayed = false;
            m.attacksLeft = m.maxAttacks;
        }
        return m;
    }
    function tokenDef(stats) {
        return {
            id: 'token_mint', name: '猫薄荷', type: 'minion', cost: 0, atk: stats, hp: stats,
            emoji: '🌿', art: '', color: 'green', rarity: 'common', keywords: [], effects: [],
            text: '', flavor: '召唤出来的小猫薄荷。'
        };
    }

    /* ================= 回合流程 ================= */
    function startTurn(idx, isFirst) {
        if (!state || state.phase !== 'playing') return;
        var p = P(idx);
        var cfg = state.config;
        p.maxMana = Math.min(10, p.maxMana + 1);
        p.mana = p.maxMana;
        p.ultCharge = Math.min(ULT_COST, p.ultCharge + 1);
        p.ultUsed = false;
        p.board.forEach(function (m) {
            m.maxAttacks = m.keywords.indexOf('windfury') >= 0 ? 2 : 1;
            m.justPlayed = false;
            m.attacksLeft = m.maxAttacks;
        });
        pushLog('turn', '—— 轮到 ' + p.name + '（第 ' + state.round + ' 局 · 能量 ' + p.maxMana + '）——');
        // 回合抽牌
        drawCards(idx, clampInt(cfg.drawPerTurn, 1, 3, 1));
        if (checkRoundEnd()) return;
        // 回合开始效果
        var boardSnapshot = p.board.slice();
        boardSnapshot.forEach(function (m) {
            if (m.hp <= 0) return;
            var effs = (m.def.effects || []).filter(function (e) { return e.trigger === 'startTurn'; });
            if (effs.length) resolveEffects(effs, 'startTurn', { sourcePlayer: p, sourceMinion: m, targetRef: null });
        });
        processDeaths();
        checkRoundEnd();
    }
    function drawCards(idx, n) {
        if (!state || state.phase === 'over') return;
        var p = P(idx);
        for (var i = 0; i < n; i++) {
            if (!p.deck.length) {
                p.fatigue += 1;
                logFor(idx, p.name + ' 的牌堆空了，受到 ' + p.fatigue + ' 点疲劳伤害');
                damageRef({ kind: 'hero', side: idx }, p.fatigue, null, idx);
                if (state.pendingWin != null) return;
                continue;
            }
            var def = p.deck.pop();
            if (p.hand.length >= MAX_HAND) {
                logFor(idx, p.name + ' 手牌已满，' + def.name + ' 被烧掉了');
                continue;
            }
            p.hand.push({ uid: genUid('h'), def: def });
        }
    }
    function endTurn() {
        if (!state || state.phase !== 'playing') return;
        var idx = state.turnIdx;
        var p = cur();
        // 回合结束效果
        var boardSnapshot = p.board.slice();
        boardSnapshot.forEach(function (m) {
            if (m.hp <= 0) return;
            var effs = (m.def.effects || []).filter(function (e) { return e.trigger === 'endTurn'; });
            if (effs.length) resolveEffects(effs, 'endTurn', { sourcePlayer: p, sourceMinion: m, targetRef: null });
        });
        processDeaths();
        if (checkRoundEnd()) return;
        clearSelection();
        state.turnIdx = 1 - idx;
        state.turnNo += 1;
        saveMatch();
        startTurn(state.turnIdx, false);
        if (!state || state.phase !== 'playing') {
            if (state && state.phase !== 'matchOver') saveMatch();
            renderGameSoft();
            return;
        }
        saveMatch();
        renderGameSoft();
        maybeRunAi();
    }
    function checkRoundEnd() {
        if (!state || state.phase !== 'playing') return false;
        var p0 = P(0), p1 = P(1);
        if (p0.hp <= 0 || p1.hp <= 0) {
            var w;
            if (state.pendingWin != null) w = state.pendingWin;
            else if (p0.hp <= 0 && p1.hp > 0) w = 1;
            else if (p1.hp <= 0 && p0.hp > 0) w = 0;
            else w = 1 - state.turnIdx;
            finishRound(w);
            return true;
        }
        return false;
    }
    function finishRound(winnerIdx) {
        if (!state || state.phase !== 'playing') return;
        state.phase = 'roundOver';
        state.winner = winnerIdx;
        state.scores[winnerIdx] += 1;
        state.history.push({
            round: state.round,
            winner: winnerIdx,
            scores: [state.scores[0], state.scores[1]]
        });
        var target = targetWinsOf(state.config);
        var matchOver = state.scores[winnerIdx] >= target;
        pushLog('sys', '★ ' + P(winnerIdx).name + ' 赢下第 ' + state.round + ' 局（比分 ' +
            state.scores[0] + ' : ' + state.scores[1] + '）');
        if (matchOver) {
            state.phase = 'matchOver';
            state.matchWinner = winnerIdx;
            pushLog('sys', '🏆 ' + P(winnerIdx).name + ' 赢得整场比赛！');
            var prefs = loadPrefs();
            prefs.played = (prefs.played || 0) + 1;
            if (winnerIdx === 0 && !state.config.selfPlay) {
                prefs.wins = (prefs.wins || 0) + 1;
                // 记录最近一次击败的角色
                prefs.lastWinVs = state.config.aiName || '';
            }
            savePrefs(prefs);
            clearSavedMatch();
        } else {
            saveMatch();
        }
        // 聊天区来一句应景的话（本地模板，不额外耗 API）
        if (!state.config.selfPlay) {
            if (winnerIdx === 0) pushChat('ai', pick(['呜……这一局算你厉害，下一局我不会放水了！', '喵呜！只是运气好而已，再来！', '哼，别得意，比分还没结束呢。']));
            else pushChat('ai', pick(['喵哈哈，这局我拿下啦～', '承让承让，下一局继续喵！', '看吧，猫猫的奥义可不是吃素的！']));
        }
        clearSelection();
        renderGameSoft();
    }
    function nextRound() {
        if (!state || state.phase !== 'roundOver') return;
        runToken += 1;
        aiRunId += 1;
        ui.aiThinking = false;
        startRound();
    }
    function startRound() {
        if (!state) return;
        state.round += 1;
        state.phase = 'playing';
        state.pendingWin = null;
        state.winner = null;
        state.players = [buildPlayer(0, state.config), buildPlayer(1, state.config)];
        var first = (state.round - 1) % 2 === 0 ? 0 : 1;
        var hs = clampInt(state.config.handSize, 2, 8, 4);
        // 先手少摸一张，抵消先手优势
        drawCards(0, first === 0 ? Math.max(1, hs - 1) : hs);
        drawCards(1, first === 1 ? Math.max(1, hs - 1) : hs);
        state.turnIdx = first;
        state.turnNo = (state.turnNo || 0) + 1;
        pushLog('sys', '══ 第 ' + state.round + ' 局开始 · ' + P(first).name + ' 先手 ══');
        startTurn(first, true);
        saveMatch();
        renderGameSoft();
        maybeRunAi();
    }
    function startNewMatch(config) {
        runToken += 1;
        aiRunId += 1;
        ui.aiThinking = false;
        state = makeMatch(config);
        ui.hoverDef = null;
        ui.hoverMinionUid = null;
        clearSelection();
        // 对局开始问候
        if (!config.selfPlay) {
            pushChat('sys', '对局开始！对手：' + (config.aiName || '猫猫对手') + ' · ' + modeLabelOf(config));
            pushChat('ai', pick(['喵～来打牌吧！输了可不许哭哦。', '牌局开始，让我看看你的本事喵。', '哼哼，猫猫的牌技可是很强的！']));
        } else {
            pushChat('sys', '自战模式：双方都由你操控，没有 AI 插手。');
        }
        activeView = 'game';
        gameShellBuilt = false;
        startRound();
        renderApp();
        maybeRunAi();
    }
    /* ================= 效果结算 ================= */
    function needsSelection(target) {
        return target === 'anyEnemy' || target === 'enemyMinion' || target === 'anyAlly' || target === 'allyMinion';
    }
    function getSelectionTargets(p, targetType) {
        var me = p.idx;
        var opp = 1 - me;
        var out = [];
        if (targetType === 'anyEnemy') {
            oppOf(me).board.forEach(function (m) { out.push({ kind: 'minion', side: opp, uid: m.uid }); });
            out.push({ kind: 'hero', side: opp });
        } else if (targetType === 'enemyMinion') {
            oppOf(me).board.forEach(function (m) { out.push({ kind: 'minion', side: opp, uid: m.uid }); });
        } else if (targetType === 'anyAlly') {
            P(me).board.forEach(function (m) { out.push({ kind: 'minion', side: me, uid: m.uid }); });
            out.push({ kind: 'hero', side: me });
        } else if (targetType === 'allyMinion') {
            P(me).board.forEach(function (m) { out.push({ kind: 'minion', side: me, uid: m.uid }); });
        }
        return out;
    }
    function refMatchesTarget(ref, targetType, ownerIdx) {
        if (!ref) return false;
        var list = getSelectionTargets(P(ownerIdx), targetType);
        for (var i = 0; i < list.length; i++) {
            var r = list[i];
            if (r.kind !== ref.kind) continue;
            if (r.kind === 'hero' && r.side === ref.side) return true;
            if (r.kind === 'minion' && r.uid === ref.uid) return true;
        }
        return false;
    }
    function resolveRef(ref) {
        if (!ref) return null;
        if (ref.kind === 'hero') return { kind: 'hero', side: ref.side };
        if (ref.kind === 'minion') {
            var hit = findMinionByUid(ref.uid);
            if (hit) return { kind: 'minion', minion: hit.minion, side: hit.side };
        }
        return null;
    }
    /* 自动选目标：AI、随机效果、亡语等无人指定时使用 */
    function autoTargetFor(ownerIdx, eff, sourceMinion) {
        var me = ownerIdx, opp = 1 - me;
        var myBoard = P(me).board, opBoard = P(opp).board;
        var t = eff.target;
        function strongest(list) {
            var best = null;
            list.forEach(function (m) { if (!best || m.atk > best.atk || (m.atk === best.atk && m.hp > best.hp)) best = m; });
            return best;
        }
        function weakest(list) {
            var best = null;
            list.forEach(function (m) { if (!best || m.hp < best.hp || (m.hp === best.hp && m.atk < best.atk)) best = m; });
            return best;
        }
        function killable(list, dmg) {
            var best = null;
            list.forEach(function (m) {
                if (m.hp <= dmg && (!best || m.atk > best.atk)) best = m;
            });
            return best;
        }
        if (t === 'self') return sourceMinion ? { kind: 'minion', uid: sourceMinion.uid } : null;
        if (t === 'enemyHero') return { kind: 'hero', side: opp };
        if (t === 'allyHero') return { kind: 'hero', side: me };
        if (t === 'anyEnemy' || t === 'enemyMinion') {
            var pickM = killable(opBoard, eff.op === 'destroy' ? 999 : eff.a) || strongest(opBoard);
            if (pickM) return { kind: 'minion', uid: pickM.uid };
            if (t === 'anyEnemy') return { kind: 'hero', side: opp };
            return null;
        }
        if (t === 'anyAlly' || t === 'allyMinion') {
            if (eff.op === 'buff') {
                var bm = strongest(myBoard);
                if (bm) return { kind: 'minion', uid: bm.uid };
                return t === 'anyAlly' ? { kind: 'hero', side: me } : null;
            }
            if (eff.op === 'heal') {
                var hp = P(me);
                var damaged = myBoard.filter(function (m) { return m.hp < m.maxHp; });
                if (t === 'anyAlly' && hp.hp <= hp.maxHp - 4) return { kind: 'hero', side: me };
                var low = damaged.length ? weakest(damaged) : null;
                if (low) return { kind: 'minion', uid: low.uid };
                if (t === 'anyAlly') return { kind: 'hero', side: me };
                return null;
            }
            var am = strongest(myBoard);
            if (am) return { kind: 'minion', uid: am.uid };
            return t === 'anyAlly' ? { kind: 'hero', side: me } : null;
        }
        return null;
    }
    /* 对英雄 / 随从造成伤害（不触发死亡结算，由 processDeaths 统一处理） */
    function damageResolved(res, amount, sourceMinion, ownerIdx) {
        amount = Math.max(0, Math.floor(Number(amount) || 0));
        if (!res || amount <= 0) return 0;
        var actual = 0;
        if (res.kind === 'hero') {
            var hp = P(res.side);
            if (hp.hp <= 0) return 0;
            actual = Math.min(hp.hp, amount);
            hp.hp = Math.max(0, hp.hp - amount);
            logFor(res.side, (ownerIdx === res.side ? '' : '') + hp.name + ' 受到 ' + amount + ' 点伤害（剩 ' + hp.hp + '）');
            if (hp.hp <= 0 && state.pendingWin == null) state.pendingWin = 1 - res.side;
        } else if (res.kind === 'minion') {
            var m = res.minion;
            if (!m || m.hp <= 0) return 0;
            if (m.shield) {
                m.shield = false;
                logFor(ownerIdx, m.name + ' 的圣盾抵挡了伤害');
                return 0;
            }
            actual = Math.min(m.hp, amount);
            m.hp -= amount;
            logFor(ownerIdx, m.name + ' 受到 ' + amount + ' 点伤害' + (m.hp <= 0 ? '，倒下了' : '（剩 ' + m.hp + '）'));
        }
        // 吸血
        if (actual > 0 && sourceMinion && Array.isArray(sourceMinion.keywords) && sourceMinion.keywords.indexOf('lifesteal') >= 0) {
            var owner = P(ownerIdx);
            if (owner && owner.hp > 0) {
                var before = owner.hp;
                owner.hp = Math.min(owner.maxHp, owner.hp + actual);
                if (owner.hp > before) logFor(ownerIdx, sourceMinion.name + ' 的吸血为 ' + owner.name + ' 恢复了 ' + (owner.hp - before) + ' 点生命');
            }
        }
        return actual;
    }
    function damageRef(ref, amount, sourceMinion, ownerIdx) {
        var res = resolveRef(ref);
        if (!res) return 0;
        return damageResolved(res, amount, sourceMinion, ownerIdx);
    }
    function healRef(ref, amount) {
        var res = resolveRef(ref);
        amount = Math.max(0, Math.floor(Number(amount) || 0));
        if (!res || amount <= 0) return;
        if (res.kind === 'hero') {
            var p = P(res.side);
            var before = p.hp;
            p.hp = Math.min(p.maxHp, p.hp + amount);
            if (p.hp > before) logFor(res.side, p.name + ' 恢复了 ' + (p.hp - before) + ' 点生命（' + p.hp + '/' + p.maxHp + '）');
        } else if (res.kind === 'minion') {
            var m = res.minion;
            if (!m || m.hp <= 0) return;
            var b = m.hp;
            m.hp = Math.min(m.maxHp, m.hp + amount);
            if (m.hp > b) logFor(m.owner, m.name + ' 恢复了 ' + (m.hp - b) + ' 点生命');
        }
    }
    function buffMinion(m, a, b) {
        if (!m || m.hp <= 0) return;
        a = Math.max(0, Math.floor(Number(a) || 0));
        b = Math.max(0, Math.floor(Number(b) || 0));
        m.atk += a;
        m.maxHp += b;
        m.hp += b;
        if (a || b) logFor(m.owner, m.name + ' 获得 +' + a + '/+' + b);
    }
    function summonTokens(ownerIdx, count, stats) {
        var p = P(ownerIdx);
        count = clampInt(count, 1, 5, 1);
        stats = clampInt(stats, 1, 10, 1);
        var added = 0;
        for (var i = 0; i < count; i++) {
            if (p.board.length >= MAX_BOARD) {
                logFor(ownerIdx, p.name + ' 的随从位已满，猫薄荷没能登场');
                break;
            }
            var m = newMinion(tokenDef(stats), ownerIdx, { atk: stats, hp: stats });
            p.board.push(m);
            added += 1;
        }
        if (added) logFor(ownerIdx, p.name + ' 召唤了 ' + added + ' 个 ' + stats + '/' + stats + ' 的猫薄荷');
    }
    function applyEffect(eff, ctx) {
        if (!eff) return;
        var p = ctx.sourcePlayer;
        var idx = p.idx;
        var opp = oppOf(idx);
        var op = eff.op;
        if (op === 'draw') {
            drawCards(idx, eff.a);
            logFor(idx, p.name + ' 抽了 ' + eff.a + ' 张牌');
            return;
        }
        if (op === 'summon') {
            summonTokens(idx, eff.a, eff.b);
            return;
        }
        if (op === 'gainUlt') {
            p.ultCharge = Math.min(ULT_COST, p.ultCharge + eff.a);
            logFor(idx, p.name + ' 获得了 ' + eff.a + ' 点奥义充能');
            return;
        }
        var t = eff.target;
        if (t === 'enemyHero') {
            damageRef({ kind: 'hero', side: 1 - idx }, eff.a, ctx.sourceMinion, idx);
            if (op === 'heal') healRef({ kind: 'hero', side: 1 - idx }, eff.a);
            return;
        }
        if (t === 'allyHero') {
            if (op === 'damage') damageRef({ kind: 'hero', side: idx }, eff.a, ctx.sourceMinion, idx);
            else healRef({ kind: 'hero', side: idx }, eff.a);
            return;
        }
        if (t === 'allEnemyMinions' || t === 'allAllyMinions' || t === 'allMinions') {
            var list = [];
            if (t === 'allEnemyMinions') list = opp.board.slice();
            else if (t === 'allAllyMinions') list = p.board.slice();
            else list = p.board.concat(opp.board);
            list.forEach(function (m) {
                if (m.hp <= 0) return;
                if (op === 'damage') damageResolved({ kind: 'minion', minion: m }, eff.a, ctx.sourceMinion, idx);
                else if (op === 'heal') healRef({ kind: 'minion', uid: m.uid }, eff.a);
                else if (op === 'buff') buffMinion(m, eff.a, eff.b);
                else if (op === 'destroy') m.hp = 0;
            });
            return;
        }
        if (t === 'randomEnemyMinion') {
            var alive = opp.board.filter(function (m) { return m.hp > 0; });
            if (!alive.length) {
                logFor(idx, '没有可指定的敌方随从');
                return;
            }
            var rm = pick(alive);
            if (op === 'damage') damageResolved({ kind: 'minion', minion: rm }, eff.a, ctx.sourceMinion, idx);
            else if (op === 'destroy') rm.hp = 0;
            return;
        }
        if (t === 'self') {
            var sm = ctx.sourceMinion;
            if (!sm) return;
            if (op === 'buff') buffMinion(sm, eff.a, eff.b);
            else if (op === 'heal') healRef({ kind: 'minion', uid: sm.uid }, eff.a);
            else if (op === 'damage') damageResolved({ kind: 'minion', minion: sm }, eff.a, ctx.sourceMinion, idx);
            return;
        }
        // 需要选择的目标（anyEnemy / enemyMinion / anyAlly / allyMinion）
        var ref = ctx.targetRef;
        if (needsSelection(t)) {
            if (ref) {
                // 校验目标是否合法（仍然属于该方、仍然存活）
                var resolved = resolveRef(ref);
                if (resolved && refMatchesTarget(ref, t, idx)) {
                    if (op === 'damage') damageResolved(resolved, eff.a, ctx.sourceMinion, idx);
                    else if (op === 'heal') healRef(ref, eff.a);
                    else if (op === 'buff' && resolved.kind === 'minion') buffMinion(resolved.minion, eff.a, eff.b);
                    else if (op === 'destroy' && resolved.kind === 'minion') resolved.minion.hp = 0;
                    ctx.targetRef = null; // 同一张牌的多条效果只把指定目标用给第一条
                    return;
                }
            }
            // 没有有效目标：自动兜底（AI / 亡语 / 战吼没有目标时）
            var auto = autoTargetFor(idx, eff, ctx.sourceMinion);
            var autoResolved = resolveRef(auto);
            if (autoResolved) {
                if (op === 'damage') damageResolved(autoResolved, eff.a, ctx.sourceMinion, idx);
                else if (op === 'heal') healRef(auto, eff.a);
                else if (op === 'buff' && autoResolved.kind === 'minion') buffMinion(autoResolved.minion, eff.a, eff.b);
                else if (op === 'destroy' && autoResolved.kind === 'minion') autoResolved.minion.hp = 0;
            } else if (op === 'damage' && (t === 'anyEnemy')) {
                damageRef({ kind: 'hero', side: 1 - idx }, eff.a, ctx.sourceMinion, idx);
            }
        }
    }
    function resolveEffects(effects, trigger, ctx) {
        if (!Array.isArray(effects)) return;
        for (var i = 0; i < effects.length; i++) {
            var e = effects[i];
            if (!e || e.trigger !== trigger) continue;
            var before = state.pendingWin;
            applyEffect(e, ctx);
            if (state.pendingWin != null && before == null) {
                // 英雄已经倒了，后面的效果不必再结算
                break;
            }
        }
    }
    function processDeaths() {
        if (!state) return;
        var guard = 0;
        while (guard++ < 30) {
            var dead = [];
            for (var s = 0; s < 2; s++) {
                var b = P(s).board;
                for (var i = b.length - 1; i >= 0; i--) {
                    if (b[i].hp <= 0) {
                        dead.push({ m: b[i], side: s });
                        b.splice(i, 1);
                    }
                }
            }
            if (!dead.length) break;
            dead.forEach(function (d) {
                P(d.side).graveyard.push(d.m.cardId);
                logFor(d.side, d.m.name + ' 离开了战场');
            });
            // 亡语
            dead.forEach(function (d) {
                var effs = (d.m.def.effects || []).filter(function (e) { return e.trigger === 'deathrattle'; });
                if (!effs.length) return;
                var ctx = { sourcePlayer: P(d.side), sourceMinion: d.m, targetRef: null };
                resolveEffects(effs, 'deathrattle', ctx);
            });
        }
    }

    /* ================= 出牌 / 攻击 / 奥义 ================= */
    function cardTargetEffect(def, forPlay) {
        if (!def) return null;
        var effs = Array.isArray(def.effects) ? def.effects : [];
        for (var i = 0; i < effs.length; i++) {
            var e = effs[i];
            var trig = def.type === 'spell' ? 'spell' : 'battlecry';
            if (e.trigger === trig && needsSelection(e.target)) return e;
        }
        return null;
    }
    function canPlayCard(p, handCard) {
        if (!state || state.phase !== 'playing') return { ok: false, why: '现在不能出牌' };
        if (p.mana < handCard.def.cost) return { ok: false, why: '能量不足（需要 ' + handCard.def.cost + ' 点）' };
        if (handCard.def.type === 'minion' && p.board.length >= MAX_BOARD) return { ok: false, why: '随从位已满（最多 ' + MAX_BOARD + ' 个）' };
        if (handCard.def.type === 'spell') {
            var te = cardTargetEffect(handCard.def);
            if (te && getSelectionTargets(p, te.target).length === 0) return { ok: false, why: '没有合法目标' };
        }
        return { ok: true, why: '' };
    }
    function playCard(idx, handUid, targetRef) {
        if (!state || state.phase !== 'playing') return false;
        var p = P(idx);
        var found = findHand(p, handUid);
        if (!found) return false;
        var card = found.card;
        var def = card.def;
        var chk = canPlayCard(p, card);
        if (!chk.ok) { toast(chk.why, 'ri-error-warning-line'); return false; }
        var te = cardTargetEffect(def);
        if (te && needsSelection(te.target)) {
            if (targetRef) {
                if (!refMatchesTarget(targetRef, te.target, idx)) { toast('这个目标不合法', 'ri-error-warning-line'); return false; }
            } else {
                // 交由 UI 进入指定目标状态
                return false;
            }
        }
        // 扣费、移出手牌
        p.hand.splice(found.index, 1);
        p.mana -= def.cost;
        logFor(idx, p.name + ' 使用了「' + def.name + '」（' + def.cost + ' 费）');
        if (def.type === 'minion') {
            if (p.board.length >= MAX_BOARD) {
                // 理论上不会走到：canPlayCard 已拦截
                p.hand.splice(found.index, 0, card);
                p.mana += def.cost;
                return false;
            }
            var m = newMinion(def, idx);
            p.board.push(m);
            var bc = (def.effects || []).filter(function (e) { return e.trigger === 'battlecry'; });
            if (bc.length) {
                resolveEffects(bc, 'battlecry', { sourcePlayer: p, sourceMinion: m, targetRef: targetRef || null });
            }
            logFor(idx, p.name + ' 召唤了「' + def.name + '」(' + m.atk + '/' + m.hp + ')');
        } else {
            resolveEffects(def.effects, 'spell', { sourcePlayer: p, sourceMinion: null, targetRef: targetRef || null });
        }
        processDeaths();
        checkRoundEnd();
        clearSelection();
        if (state && state.phase === 'playing') {
            saveMatch();
            renderGameSoft();
        }
        return true;
    }
    function getAttackTargets(p, minion) {
        var opp = P(1 - p.idx);
        var taunts = opp.board.filter(function (m) { return m.hp > 0 && m.hasTaunt; });
        var out = [];
        if (taunts.length) {
            taunts.forEach(function (m) { out.push({ kind: 'minion', side: 1 - p.idx, uid: m.uid }); });
        } else {
            opp.board.forEach(function (m) { out.push({ kind: 'minion', side: 1 - p.idx, uid: m.uid }); });
            out.push({ kind: 'hero', side: 1 - p.idx });
        }
        return out;
    }
    function minionCanAttack(p, m) {
        return state && state.phase === 'playing' && m && m.hp > 0 && m.owner === p.idx && m.attacksLeft > 0 && !m.justPlayed;
    }
    function attackWith(idx, attackerUid, targetRef) {
        if (!state || state.phase !== 'playing') return false;
        var p = P(idx);
        if (state.turnIdx !== idx) return false;
        var hit = findMinionByUid(attackerUid);
        if (!hit || hit.side !== idx) return false;
        var a = hit.minion;
        if (!minionCanAttack(p, a)) return false;
        var allowed = getAttackTargets(p, a);
        var ok = false;
        for (var i = 0; i < allowed.length; i++) {
            var r = allowed[i];
            if (r.kind === targetRef.kind && (r.kind === 'hero' ? r.side === targetRef.side : r.uid === targetRef.uid)) { ok = true; break; }
        }
        if (!ok) { toast('必须先解决带有嘲讽的随从', 'ri-shield-line'); return false; }
        var res = resolveRef(targetRef);
        if (!res) return false;
        a.attacksLeft -= 1;
        if (res.kind === 'minion') {
            var d = res.minion;
            logFor(idx, a.name + '（' + a.atk + '）攻击了 ' + d.name + '（' + d.atk + '）');
            damageResolved(res, a.atk, a, idx);
            damageResolved({ kind: 'minion', minion: a }, d.atk, d, 1 - idx);
        } else {
            logFor(idx, a.name + '（' + a.atk + '）攻击了 ' + P(res.side).name);
            damageResolved(res, a.atk, a, idx);
        }
        processDeaths();
        checkRoundEnd();
        clearSelection();
        if (state && state.phase === 'playing') {
            saveMatch();
            renderGameSoft();
        }
        return true;
    }
    function ultReady(p) {
        return p && p.ultCharge >= ULT_COST && !p.ultUsed;
    }
    function useUlt(idx) {
        if (!state || state.phase !== 'playing' || state.turnIdx !== idx) return;
        var p = P(idx);
        if (!ultReady(p)) { toast('奥义充能还不够（需要 ' + ULT_COST + ' 点）', 'ri-sparkling-line'); return; }
        var opp = P(1 - idx);
        var ult = ULTS[p.ult] || ULTS.claw;
        p.ultCharge = 0;
        p.ultUsed = true;
        pushLog(idx === 0 ? 'me' : 'opp', '✦ ' + p.name + ' 释放了奥义「' + ult.label + '」');
        var ctx = { sourcePlayer: p, sourceMinion: null, targetRef: null };
        if (p.ult === 'claw') {
            damageResolved({ kind: 'hero', side: 1 - idx }, 2, null, idx);
            opp.board.slice().forEach(function (m) { if (m.hp > 0) damageResolved({ kind: 'minion', minion: m }, 1, null, idx); });
        } else if (p.ult === 'heal') {
            healRef({ kind: 'hero', side: idx }, 5);
            drawCards(idx, 1);
            logFor(idx, p.name + ' 抽了 1 张牌');
        } else if (p.ult === 'storm') {
            opp.board.slice().forEach(function (m) { if (m.hp > 0) damageResolved({ kind: 'minion', minion: m }, 2, null, idx); });
        } else if (p.ult === 'focus') {
            p.mana += 1;
            drawCards(idx, 1);
            logFor(idx, p.name + ' 获得了 1 点额外能量并抽了 1 张牌');
        } else if (p.ult === 'roar') {
            p.board.forEach(function (m) { buffMinion(m, 1, 1); });
        }
        processDeaths();
        checkRoundEnd();
        clearSelection();
        if (state && state.phase === 'playing') {
            saveMatch();
            renderGameSoft();
        }
    }
    function clearSelection() {
        ui.selectedHandUid = null;
        ui.selectedAttackerUid = null;
        ui.targeting = null;
    }

    /* ================= AI 对手（本地启发式，不依赖 API） ================= */
    function maybeRunAi() {
        if (!state || state.phase !== 'playing') return;
        if (state.turnIdx !== 1) return;
        var p = P(1);
        if (!p || !p.isAI) return;
        if (ui.aiThinking) return;
        var token = runToken;
        var myId = ++aiRunId;
        ui.aiThinking = true;
        renderGameSoft();
        runAiTurn(token, myId).catch(function (err) {
            console.warn('[CatgirlCards] AI 回合异常:', err);
        }).then(function () {
            if (aiRunId === myId && ui.aiThinking) {
                ui.aiThinking = false;
                renderGameSoft();
            }
        });
    }
    async function runAiTurn(token, myId) {
        function alive() {
            return Boolean(state && state.phase === 'playing' && state.turnIdx === 1 &&
                aiRunId === myId && token === runToken);
        }
        await sleep(650);
        if (!alive()) return;
        var guard = 0;
        while (alive() && guard++ < 26) {
            var acted = aiTakeAction();
            if (!acted) break;
            await sleep(560);
        }
        if (!alive()) return;
        await sleep(380);
        if (!alive()) return;
        if (ui.aiThinking) { ui.aiThinking = false; }
        if (state && state.phase === 'playing' && state.turnIdx === 1) {
            // 回合结束前偶尔来一句本地台词
            if (!state.config.selfPlay && Math.random() < 0.28) {
                pushChat('ai', pick(['轮到你啦，别磨蹭喵～', '猫猫的回合结束了，该你了！', '哼哼，看你怎么接招。']));
                saveMatch();
                updateChatPanel();
            }
            endTurn();
        }
    }
    function aiShouldUseUlt(p) {
        if (!ultReady(p)) return false;
        var opp = P(0);
        if (p.ult === 'claw') {
            if (opp.hp <= 2) return true;
            return opp.board.some(function (m) { return m.hp <= 1 && !m.shield; }) || opp.board.length >= 2;
        }
        if (p.ult === 'heal') return p.hp <= p.maxHp - 5 || p.hand.length <= 2;
        if (p.ult === 'storm') {
            var killable = opp.board.filter(function (m) { return m.hp <= 2 && !m.shield; }).length;
            return killable >= 1;
        }
        if (p.ult === 'focus') return p.hand.length >= 2;
        if (p.ult === 'roar') return p.board.length >= 2;
        return true;
    }
    function aiScoreCard(p, handCard) {
        var def = handCard.def;
        var opp = P(0);
        var chk = canPlayCard(p, handCard);
        if (!chk.ok) return -99;
        var score = 2;
        if (def.type === 'minion') {
            score = def.cost * 1.7 + (def.atk || 0) + (def.hp || 0) * 0.85;
            var kws = def.keywords || [];
            if (kws.indexOf('charge') >= 0) score += (def.atk || 0) * 0.8;
            if (kws.indexOf('taunt') >= 0 && p.hp < p.maxHp * 0.65) score += 1.5;
            if (kws.indexOf('lifesteal') >= 0 && p.hp < p.maxHp * 0.6) score += 1.5;
            if (kws.indexOf('shield') >= 0) score += 1;
            if (kws.indexOf('windfury') >= 0) score += 2;
            (def.effects || []).forEach(function (e) {
                if (e.trigger !== 'battlecry') return;
                if (e.op === 'damage') {
                    if (e.target === 'enemyHero') score += e.a * 1.0;
                    else if (e.target === 'allEnemyMinions') score += opp.board.length ? e.a * Math.min(opp.board.length, 3) : -2;
                    else if (e.target === 'randomEnemyMinion') score += opp.board.length ? 1.2 : -1;
                    else if (e.target === 'enemyMinion' || e.target === 'anyEnemy') {
                        var hasKill = opp.board.some(function (m) { return !m.shield && m.hp <= e.a; });
                        score += hasKill ? e.a * 1.2 + 1.5 : (e.target === 'anyEnemy' ? e.a * 0.7 : -2);
                    }
                } else if (e.op === 'heal') {
                    var need = p.maxHp - p.hp;
                    score += (e.target === 'allyHero' || e.target === 'anyAlly') ? Math.min(need, e.a) * 0.9 : (p.board.some(function (m) { return m.hp < m.maxHp; }) ? 2 : -1);
                } else if (e.op === 'buff') score += p.board.length ? (e.a + e.b) * 0.8 : -3;
                else if (e.op === 'summon') score += p.board.length <= 3 ? e.a * 1.2 : -2;
                else if (e.op === 'gainUlt') score += p.ultCharge < ULT_COST ? e.a * 1.1 : 0;
                else if (e.op === 'draw') score += e.a * 1.5;
            });
        } else {
            score = def.cost * 1.0;
            (def.effects || []).forEach(function (e) {
                if (e.op === 'damage') {
                    if (e.target === 'enemyHero') {
                        score += e.a * 1.1;
                        if (opp.hp <= e.a) score += 30;
                    } else if (e.target === 'allEnemyMinions') {
                        score += opp.board.length ? e.a * Math.min(opp.board.length, 3) : -5;
                        if (opp.board.some(function (m) { return !m.shield && m.hp <= e.a; })) score += 2;
                    } else if (e.target === 'allMinions') {
                        score += opp.board.length > p.board.length ? e.a * Math.min(opp.board.length - p.board.length, 3) : -4;
                    } else if (e.target === 'enemyMinion' || e.target === 'anyEnemy') {
                        var k = opp.board.some(function (m) { return !m.shield && m.hp <= e.a; });
                        score += k ? e.a * 1.4 + 2 : (e.target === 'anyEnemy' ? e.a * 0.8 : -5);
                        if (e.target === 'anyEnemy' && opp.hp <= e.a) score += 30;
                    } else if (e.target === 'randomEnemyMinion') {
                        score += opp.board.length ? 1.5 + e.a * 0.3 : -5;
                    }
                } else if (e.op === 'heal') {
                    if (e.target === 'allyHero' || e.target === 'anyAlly') {
                        var needH = p.maxHp - p.hp;
                        if (needH > 0) score += Math.min(needH, e.a) * 1.1; else score -= 3;
                    } else if (e.target === 'allAllyMinions') {
                        score += p.board.some(function (m) { return m.hp < m.maxHp; }) ? 2 : -3;
                    } else if (e.target === 'allyMinion' || e.target === 'self') {
                        score += p.board.some(function (m) { return m.hp < m.maxHp; }) ? 1.5 : -3;
                    }
                } else if (e.op === 'draw') score += e.a * 1.7;
                else if (e.op === 'buff') score += p.board.length ? (e.a + e.b) * 1.0 : -5;
                else if (e.op === 'summon') score += p.board.length <= 3 ? e.a * 1.6 : -2;
                else if (e.op === 'gainUlt') score += p.ultCharge < ULT_COST ? e.a * 1.3 : 0;
                else if (e.op === 'destroy') score += opp.board.length ? 6 : -8;
            });
        }
        return score;
    }
    function aiPickTarget(p, def) {
        var te = cardTargetEffect(def);
        if (!te) return null;
        var ref = autoTargetFor(p.idx, te, null);
        if (!ref) return null;
        if (!refMatchesTarget(ref, te.target, p.idx)) return null;
        return ref;
    }
    function aiTakeAction() {
        if (!state || state.phase !== 'playing') return false;
        var p = P(1);
        var opp = P(0);
        /* 1. 奥义 */
        if (aiShouldUseUlt(p)) {
            useUlt(1);
            return true;
        }
        /* 2. 出牌：按评分从高到低尝试 */
        var plays = [];
        for (var i = 0; i < p.hand.length; i++) {
            var hc = p.hand[i];
            var sc = aiScoreCard(p, hc);
            if (sc > 0.5) plays.push({ card: hc, score: sc });
        }
        plays.sort(function (a, b) { return b.score - a.score; });
        for (var pi = 0; pi < plays.length; pi++) {
            var hc2 = plays[pi].card;
            var def2 = hc2.def;
            var te = cardTargetEffect(def2);
            var tref = te ? aiPickTarget(p, def2) : null;
            if (te && needsSelection(te.target) && !tref) continue;
            if (playCard(1, hc2.uid, tref)) return true;
        }
        /* 3. 攻击 */
        var ready = p.board.filter(function (m) { return minionCanAttack(p, m); });
        if (!ready.length) return false;
        var bestPair = null;
        ready.forEach(function (a) {
            var targets = getAttackTargets(p, a);
            targets.forEach(function (ref) {
                var sc = 0;
                if (ref.kind === 'hero') {
                    sc = a.atk * 1.05;
                    if (opp.hp <= a.atk) sc += 50;
                } else {
                    var hit = findMinionByUid(ref.uid);
                    if (!hit) return;
                    var d = hit.minion;
                    var dHp = d.shield ? 999 : d.hp;
                    var aHp = a.shield ? 999 : a.hp;
                    if (dHp <= a.atk && aHp > d.atk) sc = d.atk * 2.2 + d.hp + (d.hasTaunt ? 2.5 : 0) + 3;
                    else if (dHp <= a.atk && aHp <= d.atk) sc = d.atk * 2 + d.hp - a.atk - a.hp;
                    else if (dHp > a.atk) sc = d.atk > a.atk ? 0.4 : -1;
                }
                if (!bestPair || sc > bestPair.score) bestPair = { a: a, ref: ref, score: sc };
            });
        });
        if (bestPair && bestPair.score > 0.3) {
            return attackWith(1, bestPair.a.uid, bestPair.ref);
        }
        return false;
    }

    /* ================= 聊天 ================= */
    function gameBriefText() {
        if (!state) return '';
        var p0 = P(0), p1 = P(1);
        return '你（' + p1.name + '）生命 ' + p1.hp + '/' + p1.maxHp + '，能量 ' + p1.mana + '/' + p1.maxMana +
            '，场上 ' + p1.board.length + ' 个随从，手牌 ' + p1.hand.length + ' 张；' +
            '对手（' + p0.name + '）生命 ' + p0.hp + '/' + p0.maxHp + '，能量 ' + p0.mana + '/' + p0.maxMana +
            '，场上 ' + p0.board.length + ' 个随从。当前比分 ' + state.scores[0] + ':' + state.scores[1] +
            '，第 ' + state.round + ' 局，' + modeLabelOf(state.config) + '。';
    }
    function buildChatSystemPrompt() {
        var persona = (state && state.config && state.config.aiPersona) || '';
        if (persona.length > 1200) persona = persona.slice(0, 1200) + '……';
        var name = (state && state.config && state.config.aiName) || '猫猫对手';
        return [
            persona ? '【你的人设】\n' + persona : '【你的人设】\n你是一只有点傲娇的猫娘牌手「' + name + '」。',
            '',
            '你正在和用户玩卡牌对战游戏「猫娘！牌の奥义！」。对手（用户）刚刚在左侧聊天区对你说话。',
            '请用你的身份、性格和口吻简短回应：一到两句，不超过 45 个字；可以顺带调侃当前牌局，但不要编造你手牌的假信息。',
            '只输出你要说给用户听的话，不要输出「回复：」前缀，不要输出括号里的长篇动作描写。'
        ].join('\n');
    }
    function fallbackChatReply(userText) {
        var name = (state && state.config && state.config.aiName) || '猫猫';
        var lines = [
            '哼，嘴上说得好听，牌桌上见真章喵！',
            '别想用聊天分散我的注意力，我可不会放水！',
            '喵？你这一手还差点意思，看我下一张牌。',
            '猫猫我可是很记仇的，刚才那下我记住了。',
            '专心打牌啦，不然我要偷你的小鱼干了喵～',
            '「' + name + '」歪了歪头，把注意力放回了牌桌。'
        ];
        return pick(lines);
    }
    function sendChatMessage() {
        var input = document.getElementById('cc-chat-input');
        if (!input || !state) return;
        var text = input.value.trim();
        if (!text) return;
        input.value = '';
        pushChat('me', text);
        saveMatch();
        updateChatPanel();
        if (state.config.selfPlay) return; // 自战模式下聊天区只是本地笔记，不叫 AI
        if (ui.chatBusy) return;
        ui.chatBusy = true;
        var seq = ++chatSeq;
        updateChatPanel();
        var sys = buildChatSystemPrompt();
        var userMsg = '当前局面：' + gameBriefText() + '\n对手（用户）说：' + text;
        askAiChat(sys, userMsg, 140).then(function (reply) {
            if (seq !== chatSeq) return;
            ui.chatBusy = false;
            if (!reply) reply = fallbackChatReply(text);
            if (!state) return;
            pushChat('ai', reply);
            saveMatch();
            updateChatPanel();
        });
    }

    /* ================= 样式 ================= */
    var STYLE_ID = 'mysw-catcards-style';
    function injectStyle() {
        if (document.getElementById(STYLE_ID)) return;
        var css = `
.cc-root{position:fixed;inset:0;z-index:9450;display:flex;flex-direction:column;background:#0c0a16;color:#e9eaf3;font-family:inherit;overflow:hidden;opacity:0;transition:opacity .22s ease;}
.cc-root.show{opacity:1;}
.cc-root *{box-sizing:border-box;}
.cc-root [hidden]{display:none !important;}
body.cc-open{overflow:hidden !important;}
.cc-bg{position:absolute;inset:0;pointer-events:none;background:
  radial-gradient(900px 560px at 12% 0%,rgba(255,143,189,.16),transparent 60%),
  radial-gradient(820px 540px at 88% 4%,rgba(155,120,255,.15),transparent 62%),
  radial-gradient(900px 600px at 50% 108%,rgba(111,208,255,.10),transparent 64%),
  linear-gradient(180deg,#100d1f,#0a0814);}
.cc-bg::after{content:"";position:absolute;inset:0;opacity:.5;background-image:radial-gradient(rgba(255,255,255,.05) 1px,transparent 1px);background-size:26px 26px;}
/* ---------- 顶栏 ---------- */
.cc-top{position:relative;z-index:6;display:flex;align-items:center;gap:10px;height:54px;padding:0 16px;border-bottom:1px solid rgba(255,255,255,.08);background:rgba(12,10,22,.72);backdrop-filter:blur(10px);flex:0 0 auto;}
.cc-brand{display:flex;align-items:center;gap:8px;font-weight:900;letter-spacing:.02em;font-size:1.02rem;white-space:nowrap;background:linear-gradient(95deg,#ffd0e6,#ff9ac4 35%,#ffd98a 70%,#c7a6ff);-webkit-background-clip:text;background-clip:text;color:transparent;}
.cc-brand .cc-logo{font-size:1.2rem;-webkit-text-fill-color:initial;color:#ffb0d0;filter:drop-shadow(0 0 8px rgba(255,150,200,.7));}
.cc-top-mid{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:8px;font-size:.8rem;color:#b9bfd0;overflow:hidden;white-space:nowrap;}
.cc-top-mid b{color:#ffe0a8;}
.cc-top-actions{display:flex;align-items:center;gap:6px;flex:0 0 auto;}
.cc-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:34px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#e4e7f0;font:inherit;font-size:.82rem;cursor:pointer;white-space:nowrap;transition:background .15s ease,border-color .15s ease,transform .12s ease,box-shadow .15s ease;text-decoration:none;}
.cc-btn:hover{background:rgba(255,255,255,.11);}
.cc-btn:active{transform:scale(.97);}
.cc-btn.primary{background:linear-gradient(150deg,#ffb3d4,#ff7fb0 55%,#e6a85c);border-color:transparent;color:#2a0d1c;font-weight:800;box-shadow:0 6px 18px rgba(255,127,176,.28);}
.cc-btn.primary:hover{filter:brightness(1.06);}
.cc-btn.ghost{background:transparent;}
.cc-btn.danger{border-color:rgba(255,120,120,.4);color:#ffb3b3;}
.cc-btn.sm{height:28px;padding:0 9px;font-size:.74rem;border-radius:8px;}
.cc-btn[disabled]{opacity:.42;cursor:not-allowed;pointer-events:none;}
.cc-btn.on{border-color:rgba(255,175,210,.7);background:rgba(255,143,189,.16);color:#ffe3f0;}
.cc-top .cc-btn{height:32px;padding:0 10px;font-size:.78rem;}
.cc-top .cc-btn.active{background:rgba(255,143,189,.16);border-color:rgba(255,143,189,.5);color:#ffe1ef;}
.cc-mobile-only{display:none !important;}
/* ---------- 视图 ---------- */
.cc-view{position:relative;z-index:3;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden;}
/* ---------- 通用表单 ---------- */
.cc-input,.cc-select,.cc-textarea{width:100%;height:38px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(14,12,26,.85);color:#eef0f7;padding:0 11px;font:inherit;font-size:.86rem;outline:none;transition:border-color .15s ease,box-shadow .15s ease;}
.cc-textarea{height:auto;min-height:64px;padding:8px 11px;resize:vertical;line-height:1.5;}
.cc-input:focus,.cc-select:focus,.cc-textarea:focus{border-color:rgba(255,143,189,.6);box-shadow:0 0 0 3px rgba(255,143,189,.12);}
.cc-select option{background:#17142a;color:#eef0f7;}
.cc-label{display:block;font-size:.76rem;color:#a9b0c4;margin-bottom:5px;}
.cc-field{margin-bottom:10px;}
.cc-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;}
.cc-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px;}
.cc-grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;}
.cc-muted{color:#8b92a8;font-size:.76rem;line-height:1.65;}
.cc-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:20px;font-size:.68rem;border:1px solid rgba(255,255,255,.14);color:#c9cfdf;background:rgba(255,255,255,.04);white-space:nowrap;}
.cc-pill.gold{color:#ffe3a0;border-color:rgba(255,215,110,.4);background:rgba(255,215,110,.08);}
.cc-pill.pink{color:#ffc7de;border-color:rgba(255,143,189,.45);background:rgba(255,143,189,.1);}
.cc-pill.blue{color:#bfe6ff;border-color:rgba(111,208,255,.4);background:rgba(111,208,255,.08);}
/* ---------- 大厅 ---------- */
.cc-lobby{flex:1 1 auto;min-height:0;overflow-y:auto;padding:18px 20px 48px;}
.cc-lobby-in{max-width:1120px;margin:0 auto;display:flex;flex-direction:column;gap:14px;}
.cc-hero-banner{position:relative;overflow:hidden;border-radius:20px;padding:20px 22px;border:1px solid rgba(255,175,210,.25);background:
  radial-gradient(560px 200px at 88% 0%,rgba(255,180,210,.22),transparent 70%),
  linear-gradient(150deg,rgba(255,143,189,.14),rgba(155,120,255,.08) 55%,rgba(255,255,255,.02));}
.cc-hero-banner h1{margin:0 0 6px;font-size:1.5rem;letter-spacing:.03em;display:flex;align-items:center;gap:10px;flex-wrap:wrap;}
.cc-hero-banner h1 em{font-style:normal;font-size:.72rem;font-weight:600;color:#ffd7e8;border:1px solid rgba(255,175,210,.4);border-radius:20px;padding:2px 10px;}
.cc-hero-banner p{margin:0;color:#b7bdd0;font-size:.86rem;line-height:1.8;}
.cc-hero-banner p+p{margin-top:6px;}
.cc-feat{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;}
.cc-resume{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 14px;border-radius:14px;border:1px solid rgba(255,215,110,.4);background:rgba(255,215,110,.08);}
.cc-card{background:linear-gradient(170deg,rgba(255,255,255,.055),rgba(255,255,255,.02));border:1px solid rgba(255,255,255,.1);border-radius:16px;padding:14px 16px;}
.cc-sec-title{display:flex;align-items:center;gap:8px;font-size:.9rem;font-weight:800;margin:0 0 10px;color:#f2e6f5;}
.cc-sec-title .cc-num{width:22px;height:22px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:.72rem;background:linear-gradient(150deg,#ff9ac4,#c08cff);color:#260f1c;font-weight:900;flex:0 0 auto;}
.cc-sec-title small{font-weight:400;color:#8b92a8;font-size:.74rem;}
.cc-lobby-cols{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:14px;align-items:start;}
.cc-tabs{display:inline-flex;padding:3px;border-radius:12px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);gap:3px;}
.cc-tab{height:32px;padding:0 12px;border-radius:9px;border:0;background:transparent;color:#b9bfd0;font:inherit;font-size:.8rem;cursor:pointer;display:inline-flex;align-items:center;gap:6px;}
.cc-tab.on{background:linear-gradient(150deg,rgba(255,143,189,.32),rgba(192,155,255,.26));color:#fff;font-weight:700;box-shadow:0 2px 10px rgba(0,0,0,.25);}
.cc-char-search{display:flex;gap:8px;margin:10px 0 8px;}
.cc-picker{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:7px;max-height:250px;overflow-y:auto;padding:3px;}
.cc-chip{display:flex;align-items:center;gap:8px;padding:6px 9px;border-radius:11px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03);cursor:pointer;text-align:left;color:#e4e7f0;font:inherit;font-size:.8rem;transition:all .15s ease;}
.cc-chip:hover{border-color:rgba(255,143,189,.45);background:rgba(255,143,189,.08);}
.cc-chip.on{border-color:rgba(255,143,189,.8);background:rgba(255,143,189,.16);box-shadow:0 0 0 2px rgba(255,143,189,.16);}
.cc-chip img,.cc-chip .cc-chip-ph{width:30px;height:30px;border-radius:50%;object-fit:cover;flex:0 0 auto;background:#242038;display:inline-flex;align-items:center;justify-content:center;font-size:.9rem;}
.cc-chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1 1 auto;min-width:0;}
.cc-chip .cc-chip-tick{opacity:0;color:#ffd0e4;font-size:.8rem;flex:0 0 auto;}
.cc-chip.on .cc-chip-tick{opacity:1;}
.cc-opp-preview{display:flex;gap:12px;align-items:flex-start;margin-top:10px;padding:12px;border-radius:14px;border:1px solid rgba(255,143,189,.25);background:rgba(255,143,189,.06);}
.cc-opp-av{width:64px;height:64px;border-radius:50%;object-fit:cover;flex:0 0 auto;border:2px solid rgba(255,175,210,.6);background:#242038;display:flex;align-items:center;justify-content:center;font-size:1.6rem;box-shadow:0 6px 18px rgba(0,0,0,.4);}
.cc-opp-info{min-width:0;flex:1 1 auto;}
.cc-opp-info h4{margin:0 0 4px;font-size:.95rem;display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
.cc-opp-persona{font-size:.76rem;color:#a6adc2;line-height:1.6;max-height:3.2em;overflow:hidden;}
.cc-selfplay-box{display:flex;gap:12px;align-items:center;padding:14px;border-radius:14px;border:1px dashed rgba(255,255,255,.2);background:rgba(255,255,255,.025);margin-top:10px;}
.cc-selfplay-box .cc-big-emoji{font-size:2rem;}
.cc-selfplay-box p{margin:0;font-size:.8rem;color:#b0b6ca;line-height:1.7;}
.cc-modes{display:flex;flex-direction:column;gap:8px;}
.cc-mode-card{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:13px;border:1px solid rgba(255,255,255,.11);background:rgba(255,255,255,.03);color:#e4e7f0;cursor:pointer;font:inherit;text-align:left;transition:all .15s ease;}
.cc-mode-card:hover{border-color:rgba(255,143,189,.4);}
.cc-mode-card.on{border-color:rgba(255,143,189,.75);background:linear-gradient(150deg,rgba(255,143,189,.16),rgba(192,155,255,.1));box-shadow:0 0 0 2px rgba(255,143,189,.12);}
.cc-mode-card .cc-mode-ico{width:36px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:1.1rem;background:rgba(255,255,255,.07);flex:0 0 auto;}
.cc-mode-card strong{display:block;font-size:.86rem;}
.cc-mode-card small{display:block;font-size:.72rem;color:#9aa1b8;margin-top:2px;line-height:1.5;}
.cc-mode-card .cc-radio{margin-left:auto;width:16px;height:16px;border-radius:50%;border:2px solid rgba(255,255,255,.25);flex:0 0 auto;position:relative;}
.cc-mode-card.on .cc-radio{border-color:#ffb0d0;}
.cc-mode-card.on .cc-radio::after{content:"";position:absolute;inset:3px;border-radius:50%;background:#ffb0d0;}
.cc-lobby-start{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:2px;}
.cc-btn.big{height:48px;padding:0 28px;font-size:1rem;border-radius:14px;}
.cc-deck-row{display:grid;grid-template-columns:1fr 1fr;gap:12px;}
.cc-link-btn{border:0;background:none;color:#ffb0d0;font:inherit;font-size:.76rem;cursor:pointer;padding:0;text-decoration:underline;text-underline-offset:2px;}
/* ---------- 游戏：三栏 ---------- */
.cc-game{flex:1 1 auto;min-height:0;display:grid;grid-template-columns:270px minmax(0,1fr) 300px;gap:10px;padding:10px 12px 12px;}
.cc-side{display:flex;flex-direction:column;min-height:0;border-radius:16px;border:1px solid rgba(255,255,255,.09);overflow:hidden;background:linear-gradient(180deg,rgba(24,21,40,.92),rgba(13,11,24,.96));box-shadow:0 12px 30px rgba(0,0,0,.35);}
.cc-side-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.08);font-weight:700;font-size:.84rem;flex:0 0 auto;min-width:0;}
.cc-side-head img,.cc-side-head .cc-chat-av-ph{width:26px;height:26px;border-radius:50%;object-fit:cover;flex:0 0 auto;background:#2a2542;display:inline-flex;align-items:center;justify-content:center;font-size:.85rem;}
.cc-side-head span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.cc-side-head small{font-weight:400;color:#8b92a8;font-size:.7rem;margin-left:auto;flex:0 0 auto;}
/* 左：聊天 */
.cc-chat-list{flex:1 1 auto;min-height:0;overflow-y:auto;padding:12px 10px 6px;display:flex;flex-direction:column;gap:9px;}
.cc-msg{display:flex;gap:7px;align-items:flex-start;max-width:100%;}
.cc-msg.me{flex-direction:row-reverse;}
.cc-msg .cc-msg-av{width:24px;height:24px;border-radius:50%;object-fit:cover;flex:0 0 auto;background:#2a2542;display:inline-flex;align-items:center;justify-content:center;font-size:.72rem;}
.cc-bubble{max-width:80%;padding:7px 10px;border-radius:12px;font-size:.82rem;line-height:1.55;white-space:pre-wrap;word-break:break-word;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.06);color:#e7e9f2;}
.cc-msg.me .cc-bubble{background:linear-gradient(150deg,#ff9ac4,#d86ba0);color:#260d1a;border-color:transparent;font-weight:600;}
.cc-msg.sys{justify-content:center;}
.cc-msg.sys .cc-bubble{max-width:96%;background:transparent;border:0;color:#8d94aa;font-size:.72rem;text-align:center;padding:2px 6px;}
.cc-typing{display:inline-flex;gap:3px;align-items:center;padding:2px 0;}
.cc-typing i{width:5px;height:5px;border-radius:50%;background:#c3a6ff;display:inline-block;animation:ccTyping 1s infinite;}
.cc-typing i:nth-child(2){animation-delay:.15s;}
.cc-typing i:nth-child(3){animation-delay:.3s;}
@keyframes ccTyping{0%,60%,100%{opacity:.25;transform:translateY(0)}30%{opacity:1;transform:translateY(-3px)}}
.cc-chat-quick{display:flex;gap:5px;flex-wrap:wrap;padding:0 10px 6px;flex:0 0 auto;}
.cc-quick-chip{height:24px;padding:0 8px;border-radius:20px;border:1px solid rgba(255,255,255,.13);background:rgba(255,255,255,.04);color:#b9bfd0;font:inherit;font-size:.68rem;cursor:pointer;}
.cc-quick-chip:hover{border-color:rgba(255,143,189,.5);color:#ffd6e8;}
.cc-chat-input{display:flex;gap:6px;padding:8px;border-top:1px solid rgba(255,255,255,.08);flex:0 0 auto;}
.cc-chat-input .cc-input{height:36px;font-size:.82rem;flex:1 1 auto;min-width:0;}
.cc-chat-input .cc-btn{height:36px;width:40px;padding:0;flex:0 0 auto;}
/* 中：战场 */
.cc-board-wrap{position:relative;min-width:0;min-height:0;border-radius:18px;overflow:hidden;border:1px solid rgba(255,255,255,.08);display:flex;flex-direction:column;background:
  radial-gradient(620px 320px at 50% 0%,rgba(255,143,189,.13),transparent 62%),
  radial-gradient(620px 360px at 50% 100%,rgba(111,208,255,.13),transparent 64%),
  linear-gradient(180deg,#171329,#0d0b18);}
.cc-board{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;justify-content:space-between;gap:4px;padding:10px 12px 8px;position:relative;}
.cc-zone{display:flex;flex-direction:column;gap:5px;flex:0 0 auto;}
.cc-hero{display:flex;align-items:center;gap:9px;padding:7px 10px;border-radius:14px;border:1px solid rgba(255,255,255,.09);background:rgba(255,255,255,.045);position:relative;transition:box-shadow .15s ease,outline-color .15s ease;}
.cc-hero.cc-me{border-color:rgba(111,208,255,.22);background:linear-gradient(100deg,rgba(111,208,255,.09),rgba(255,255,255,.03));}
.cc-hero.cc-opp{border-color:rgba(255,143,189,.22);background:linear-gradient(100deg,rgba(255,143,189,.09),rgba(255,255,255,.03));}
.cc-hero.cc-target{cursor:crosshair;box-shadow:0 0 0 2px #ff6b9d,0 0 20px rgba(255,107,157,.65);animation:ccPulse 1.1s infinite;}
.cc-hero-av{width:44px;height:44px;border-radius:50%;object-fit:cover;flex:0 0 auto;border:2px solid rgba(255,255,255,.22);background:#262138;display:flex;align-items:center;justify-content:center;font-size:1.25rem;overflow:hidden;}
.cc-hero-id{min-width:0;flex:0 1 auto;max-width:150px;}
.cc-hero-name{font-weight:800;font-size:.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:5px;}
.cc-hero-tag{font-size:.64rem;color:#9aa1b8;margin-top:2px;}
.cc-hp{flex:1 1 120px;min-width:76px;max-width:230px;}
.cc-hp-bar{position:relative;height:18px;border-radius:10px;overflow:hidden;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.12);}
.cc-hp-fill{position:absolute;top:0;bottom:0;left:0;border-radius:9px;background:linear-gradient(90deg,#ff6a86,#ffb56b);transition:width .32s ease;}
.cc-hero.cc-me .cc-hp-fill{background:linear-gradient(90deg,#4fd18b,#8fe3ff);}
.cc-hp-text{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:.68rem;font-weight:800;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.8);letter-spacing:.02em;}
.cc-mana{display:flex;align-items:center;gap:5px;font-size:.74rem;color:#9fa8bd;white-space:nowrap;flex:0 0 auto;}
.cc-pips{display:flex;gap:3px;}
.cc-pip{width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.14);}
.cc-pip.on{background:#6fd0ff;box-shadow:0 0 6px rgba(111,208,255,.8);}
.cc-pip.ult-on{background:#ffd76e;box-shadow:0 0 7px rgba(255,215,110,.85);}
.cc-ult{display:inline-flex;align-items:center;gap:5px;height:32px;padding:0 9px;border-radius:10px;border:1px solid rgba(255,255,255,.13);background:rgba(255,255,255,.04);color:#cfd4e3;font:inherit;font-size:.72rem;cursor:default;white-space:nowrap;flex:0 0 auto;}
.cc-ult.ready{cursor:pointer;border-color:#ffd76e;background:rgba(255,215,110,.16);color:#ffe9ae;animation:ccPulse 1.5s infinite;}
.cc-ult.used{opacity:.35;}
.cc-ult .cc-ult-ic{font-size:.88rem;}
.cc-deckcount{font-size:.68rem;color:#8b92a8;white-space:nowrap;flex:0 0 auto;}
.cc-minions{display:flex;align-items:center;justify-content:center;gap:8px;min-height:128px;flex-wrap:nowrap;overflow-x:auto;overflow-y:visible;padding:2px 2px 6px;}
.cc-slot{width:92px;height:118px;border-radius:13px;border:1px dashed rgba(255,255,255,.09);background:rgba(255,255,255,.015);flex:0 0 auto;}
.cc-minion{position:relative;width:94px;height:122px;flex:0 0 auto;border-radius:13px;border:2px solid rgba(255,255,255,.16);color:var(--ctext);background:linear-gradient(160deg,var(--c1),var(--c2));box-shadow:0 8px 18px rgba(0,0,0,.45);transition:transform .15s ease,box-shadow .15s ease,filter .15s ease,opacity .15s ease;user-select:none;}
.cc-minion .cc-m-name{position:absolute;top:4px;left:5px;right:5px;font-size:.66rem;font-weight:900;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 1px rgba(0,0,0,.3);}
.cc-minion .cc-m-art{position:absolute;left:6px;right:6px;top:22px;height:50px;border-radius:9px;background:rgba(0,0,0,.24);display:flex;align-items:center;justify-content:center;font-size:1.9rem;overflow:hidden;}
.cc-minion .cc-m-art img{width:100%;height:100%;object-fit:cover;}
.cc-minion .cc-m-kw{position:absolute;left:4px;right:4px;bottom:20px;display:flex;justify-content:center;gap:3px;flex-wrap:wrap;font-size:.56rem;line-height:1;pointer-events:none;}
.cc-m-kw span{padding:1px 4px;border-radius:6px;background:rgba(0,0,0,.34);color:#fff;font-weight:700;white-space:nowrap;}
.cc-badge{position:absolute;bottom:-7px;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:.82rem;color:#fff;border:2px solid rgba(0,0,0,.4);box-shadow:0 3px 8px rgba(0,0,0,.55);z-index:2;}
.cc-badge.atk{left:-6px;background:radial-gradient(circle at 35% 30%,#ff9a8a,#c22f2f 70%,#7d1010);}
.cc-badge.hp{right:-6px;background:radial-gradient(circle at 35% 30%,#9af0b4,#1f9d63 70%,#0c5a37);}
.cc-badge.hp.hurt{background:radial-gradient(circle at 35% 30%,#ff9a8a,#c22f2f 70%,#7d1010);}
.cc-badge.buffed{box-shadow:0 0 0 2px #ffe07a,0 3px 8px rgba(0,0,0,.55);}
.cc-minion.is-taunt{border-color:#ffd76e;box-shadow:0 0 0 2px rgba(255,215,110,.32),0 8px 18px rgba(0,0,0,.45);}
.cc-minion.is-shield::after{content:"✨";position:absolute;inset:0;border-radius:11px;box-shadow:inset 0 0 0 2px rgba(150,230,255,.85),inset 0 0 16px rgba(150,230,255,.35);pointer-events:none;display:flex;align-items:flex-start;justify-content:flex-end;padding:3px;font-size:.7rem;}
.cc-minion.ready{cursor:pointer;box-shadow:0 0 0 2px rgba(110,255,170,.65),0 8px 18px rgba(0,0,0,.45);}
.cc-minion.ready:hover{transform:translateY(-4px);}
.cc-minion.selected{transform:translateY(-6px) scale(1.05);box-shadow:0 0 0 3px #ffd76e,0 12px 26px rgba(0,0,0,.55);z-index:4;cursor:pointer;}
.cc-minion.exhausted{filter:grayscale(.45) brightness(.76);}
.cc-minion.can-target{cursor:crosshair;box-shadow:0 0 0 3px #ff6b9d,0 0 18px rgba(255,107,157,.75);animation:ccPulse 1.1s infinite;}
.cc-minion.can-target:hover{transform:translateY(-4px) scale(1.03);}
.cc-center-strip{position:relative;min-height:46px;display:flex;align-items:center;justify-content:center;gap:8px;flex:0 0 auto;padding:0 120px 0 8px;}
.cc-turn-pill{display:inline-flex;align-items:center;gap:7px;height:32px;padding:0 14px;border-radius:20px;border:1px solid rgba(255,255,255,.14);background:rgba(12,10,22,.72);font-size:.78rem;font-weight:700;color:#d8dcea;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;}
.cc-turn-pill.me{border-color:rgba(111,208,255,.5);color:#c9edff;}
.cc-turn-pill.opp{border-color:rgba(255,143,189,.45);color:#ffd2e6;}
.cc-turn-pill.warn{border-color:#ffd76e;color:#ffe9ae;animation:ccPulse 1.4s infinite;}
.cc-endturn{position:absolute;right:0;top:50%;transform:translateY(-50%);height:38px;padding:0 16px;border-radius:12px;border:1px solid transparent;font:inherit;font-size:.84rem;font-weight:800;cursor:pointer;background:linear-gradient(150deg,#ffd98a,#f0a24e);color:#2a1604;box-shadow:0 6px 18px rgba(240,162,78,.3);white-space:nowrap;transition:filter .15s ease,transform .12s ease;}
.cc-endturn:hover{filter:brightness(1.06);}
.cc-endturn:active{transform:translateY(-50%) scale(.97);}
.cc-endturn[disabled]{opacity:.45;cursor:not-allowed;pointer-events:none;filter:grayscale(.4);}
.cc-cancel-target{position:absolute;right:112px;top:50%;transform:translateY(-50%);}
.cc-hand{display:flex;justify-content:center;align-items:flex-end;min-height:176px;padding:16px 10px 10px;flex:0 0 auto;position:relative;}
.cc-hand .cc-hcard:not(:first-child){margin-left:-32px;}
.cc-opp-hand{display:flex;justify-content:center;gap:4px;overflow-x:auto;padding:2px 0 4px;min-height:8px;}
.cc-opp-hand .cc-hcard{width:76px;height:106px;cursor:pointer;opacity:.92;}
.cc-opp-hand .cc-hcard .cc-hdesc{display:none;}
.cc-opp-hand .cc-hcard.selected{transform:translateY(-6px) scale(1.04);}
.cc-hcard{position:relative;z-index:1;width:106px;height:148px;flex:0 0 auto;border-radius:14px;border:2px solid rgba(255,255,255,.18);background:linear-gradient(165deg,var(--c1),var(--c2));color:var(--ctext);box-shadow:0 8px 18px rgba(0,0,0,.48);cursor:pointer;transition:transform .15s ease,box-shadow .15s ease,filter .15s ease;user-select:none;}
.cc-hcard:hover{transform:translateY(-20px) scale(1.07);z-index:30;box-shadow:0 16px 30px rgba(0,0,0,.58),0 0 0 2px var(--cglow);}
.cc-hcard.unplayable{filter:grayscale(.42) brightness(.74);}
.cc-hcard.selected{transform:translateY(-24px) scale(1.08);z-index:31;box-shadow:0 0 0 3px #ffd76e,0 16px 30px rgba(0,0,0,.58);}
.cc-hcard.targeting{transform:translateY(-24px) scale(1.08);z-index:31;box-shadow:0 0 0 3px #ff6b9d,0 0 22px rgba(255,107,157,.6);}
.cc-cost{position:absolute;top:-6px;left:-6px;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:.88rem;font-weight:900;color:#fff;background:radial-gradient(circle at 35% 30%,#a6e9ff,#2f74dc 68%,#123c7c);border:2px solid rgba(255,255,255,.4);box-shadow:0 3px 8px rgba(0,0,0,.55);z-index:3;}
.cc-hname{position:absolute;top:4px;left:25px;right:5px;font-size:.72rem;font-weight:900;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 1px rgba(0,0,0,.28);}
.cc-hart{position:absolute;left:7px;right:7px;top:21px;height:60px;border-radius:10px;background:rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;font-size:2.45rem;overflow:hidden;}
.cc-hart img{width:100%;height:100%;object-fit:cover;}
.cc-hdesc{position:absolute;left:7px;right:7px;bottom:16px;top:85px;font-size:.57rem;line-height:1.3;font-weight:700;text-align:center;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;}
.cc-hdesc .cc-hkw{display:flex;gap:2px;flex-wrap:wrap;justify-content:center;}
.cc-hdesc .cc-hkw span{padding:0 4px;border-radius:5px;background:rgba(0,0,0,.32);color:#fff;font-size:.52rem;line-height:1.35;}
.cc-hdesc .cc-htext{-webkit-line-clamp:3;display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden;}
.cc-hcard.rar-rare{border-color:rgba(120,190,255,.65);}
.cc-hcard.rar-epic{border-color:rgba(199,155,255,.8);box-shadow:0 8px 18px rgba(0,0,0,.48),0 0 14px rgba(160,110,255,.28);}
.cc-hcard.rar-legend{border-color:#ffd76e;box-shadow:0 8px 18px rgba(0,0,0,.48),0 0 16px rgba(255,215,110,.35);}
.cc-hcard.rar-legend .cc-hname::after{content:" ✦";color:#ffe7a6;}
.cc-bigcard{width:146px;height:204px;cursor:default;font-size:1.36em;}
.cc-bigcard:hover{transform:none;z-index:auto;box-shadow:0 8px 18px rgba(0,0,0,.48),0 0 0 1px rgba(255,255,255,.15);}
.cc-bigcard .cc-cost{width:34px;height:34px;font-size:1.04rem;}
.cc-bigcard .cc-hname{font-size:.78rem;left:31px;}
.cc-bigcard .cc-hart{top:31px;height:82px;font-size:3.1rem;}
.cc-bigcard .cc-hdesc{top:118px;bottom:22px;font-size:.5rem;}
.cc-bigcard .cc-hdesc .cc-htext{-webkit-line-clamp:4;}
.cc-bigcard .cc-badge{width:32px;height:32px;font-size:1rem;bottom:-9px;}
.cc-hcard.mini{width:84px;height:118px;}
.cc-hcard.mini .cc-hart{height:44px;font-size:1.8rem;}
.cc-hcard.mini .cc-hdesc{top:66px;font-size:.5rem;}
.cc-hcard.mini .cc-hdesc .cc-htext{-webkit-line-clamp:2;}
/* 回合结算遮罩 */
.cc-round-overlay{position:absolute;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;padding:18px;background:radial-gradient(600px 380px at 50% 40%,rgba(36,24,58,.82),rgba(8,6,16,.9));backdrop-filter:blur(5px);}
.cc-round-box{width:min(440px,94%);border-radius:18px;border:1px solid rgba(255,215,110,.35);background:linear-gradient(175deg,rgba(34,27,54,.98),rgba(15,12,26,.99));padding:20px 20px 18px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.6);}
.cc-round-box .cc-ro-ic{font-size:2.2rem;line-height:1;margin-bottom:6px;}
.cc-round-box h2{margin:0 0 6px;font-size:1.2rem;}
.cc-round-box .cc-ro-sub{font-size:.84rem;color:#b3b9cc;margin-bottom:12px;line-height:1.7;}
.cc-round-box .cc-ro-score{font-size:1.5rem;font-weight:900;letter-spacing:.08em;margin-bottom:14px;color:#ffe3a0;}
.cc-round-box .cc-ro-btns{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;}
/* 右：信息 */
.cc-right-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:10px;}
.cc-score-card{border-radius:14px;border:1px solid rgba(255,255,255,.1);background:linear-gradient(165deg,rgba(255,143,189,.1),rgba(155,120,255,.07));padding:10px 12px;}
.cc-score-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:.7rem;color:#aab0c6;margin-bottom:8px;}
.cc-score-main{display:flex;align-items:center;justify-content:space-between;gap:6px;}
.cc-score-side{display:flex;flex-direction:column;align-items:center;gap:4px;width:74px;min-width:0;}
.cc-score-side img,.cc-score-side .cc-av-ph{width:36px;height:36px;border-radius:50%;object-fit:cover;background:#2a2542;display:flex;align-items:center;justify-content:center;font-size:1rem;border:1px solid rgba(255,255,255,.2);}
.cc-score-side span{font-size:.68rem;color:#c8cdde;max-width:74px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.cc-score-num{display:flex;align-items:center;gap:6px;font-size:1.5rem;font-weight:900;color:#fff;}
.cc-score-num b.win{color:#ffe3a0;}
.cc-score-num i{font-style:normal;color:#8b92a8;font-size:1rem;}
.cc-score-hist{margin-top:8px;padding-top:7px;border-top:1px dashed rgba(255,255,255,.1);display:flex;flex-wrap:wrap;gap:4px;font-size:.66rem;color:#9aa1b8;}
.cc-score-hist span{padding:1px 6px;border-radius:6px;background:rgba(255,255,255,.05);}
.cc-right-sec{border-radius:14px;border:1px solid rgba(255,255,255,.09);background:rgba(255,255,255,.028);padding:10px;}
.cc-sec-head{display:flex;align-items:center;gap:6px;font-size:.78rem;font-weight:800;color:#e7e2f2;margin-bottom:7px;}
.cc-sec-head small{margin-left:auto;font-weight:400;color:#8b92a8;font-size:.68rem;}
.cc-detail-empty{font-size:.76rem;color:#8b92a8;line-height:1.7;}
.cc-detail-top{display:flex;gap:10px;align-items:flex-start;}
.cc-detail-info{min-width:0;flex:1 1 auto;}
.cc-detail-name{font-size:.94rem;font-weight:900;margin:0 0 4px;word-break:break-word;}
.cc-detail-meta{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px;}
.cc-detail-text{font-size:.77rem;line-height:1.7;color:#d3d8e6;margin:6px 0 0;white-space:pre-wrap;}
.cc-detail-flavor{font-size:.72rem;color:#8b92a8;font-style:italic;margin-top:6px;}
.cc-kw-list{margin-top:6px;display:flex;flex-direction:column;gap:3px;}
.cc-kw-list div{font-size:.7rem;color:#aeb5ca;line-height:1.5;}
.cc-kw-list b{color:#ffd9a6;}
.cc-log-sec{display:flex;flex-direction:column;min-height:140px;flex:1 1 auto;}
.cc-log{overflow-y:auto;max-height:260px;min-height:100px;display:flex;flex-direction:column;gap:4px;font-size:.72rem;line-height:1.5;padding-right:2px;}
.cc-log-item{padding:3px 6px;border-radius:7px;color:#c3c9da;background:rgba(255,255,255,.025);word-break:break-word;}
.cc-log-item.me{color:#bfe6ff;border-left:2px solid rgba(111,208,255,.55);}
.cc-log-item.opp{color:#ffc9df;border-left:2px solid rgba(255,143,189,.55);}
.cc-log-item.turn{color:#ffe2a3;font-weight:700;background:rgba(255,215,110,.07);}
.cc-log-item.sys{color:#a9a4c7;font-weight:600;}
.cc-right-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:auto;}
.cc-right-actions .cc-btn{flex:1 1 auto;}
/* ---------- 滚动条 ---------- */
.cc-root ::-webkit-scrollbar{width:7px;height:7px;}
.cc-root ::-webkit-scrollbar-thumb{background:rgba(255,255,255,.16);border-radius:8px;}
.cc-root ::-webkit-scrollbar-track{background:transparent;}
/* ---------- 卡牌工坊 / 牌组 ---------- */
.cc-subview{flex:1 1 auto;min-height:0;overflow-y:auto;padding:14px 18px 44px;}
.cc-sub-in{max-width:1180px;margin:0 auto;display:flex;flex-direction:column;gap:12px;}
.cc-sub-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}
.cc-sub-head h2{margin:0;font-size:1.15rem;display:flex;align-items:center;gap:8px;}
.cc-sub-head .cc-sub-desc{font-size:.78rem;color:#9aa1b8;line-height:1.6;}
.cc-filter-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;}
.cc-filter-row .cc-input{width:180px;height:32px;font-size:.8rem;}
.cc-ws-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr) 258px;gap:14px;align-items:start;}
.cc-ws-preview-card{position:sticky;top:0;}
.cc-lib-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(126px,1fr));gap:10px;padding:4px 2px 6px;}
.cc-lib-tile{position:relative;display:flex;flex-direction:column;align-items:center;gap:4px;padding:14px 4px 6px;border-radius:12px;border:1px solid transparent;cursor:pointer;transition:transform .12s ease;}
.cc-lib-tile:hover{transform:translateY(-3px);}
.cc-lib-tile .cc-hcard{pointer-events:none;transform:scale(.9);transform-origin:top center;margin-bottom:-12px;}
.cc-lib-tile .cc-tile-flag{font-size:.62rem;padding:1px 7px;border-radius:20px;background:rgba(255,255,255,.08);color:#c4c9da;}
.cc-lib-tile.editing{outline:2px solid rgba(255,143,189,.7);outline-offset:2px;background:rgba(255,143,189,.07);}
.cc-ws-form .cc-field{margin-bottom:9px;}
.cc-ws-form .cc-form-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;}
.cc-emoji-row{display:flex;gap:4px;flex-wrap:wrap;margin-top:5px;}
.cc-emoji-btn{width:28px;height:28px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);font-size:.95rem;cursor:pointer;line-height:1;padding:0;}
.cc-emoji-btn:hover{border-color:rgba(255,143,189,.6);background:rgba(255,143,189,.12);}
.cc-color-row{display:flex;gap:6px;flex-wrap:wrap;}
.cc-color-dot{width:26px;height:26px;border-radius:50%;border:2px solid rgba(255,255,255,.2);cursor:pointer;padding:0;position:relative;}
.cc-color-dot.on{border-color:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.35);}
.cc-kw-checks{display:flex;gap:6px;flex-wrap:wrap;}
.cc-kw-check{display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border-radius:9px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.03);font-size:.74rem;cursor:pointer;color:#d5daea;}
.cc-kw-check input{accent-color:#ff8fbd;margin:0;}
.cc-kw-check.on{border-color:rgba(255,143,189,.6);background:rgba(255,143,189,.1);}
.cc-eff-row{display:grid;grid-template-columns:1.05fr 1fr 1.35fr .7fr .7fr 26px;gap:5px;align-items:center;margin-bottom:6px;}
.cc-eff-row .cc-select,.cc-eff-row .cc-input{height:32px;font-size:.74rem;padding:0 7px;}
.cc-eff-del{width:26px;height:26px;border-radius:8px;border:1px solid rgba(255,100,100,.35);background:rgba(255,100,100,.1);color:#ffb3b3;cursor:pointer;line-height:1;padding:0;font-size:.8rem;}
.cc-eff-empty{font-size:.74rem;color:#8b92a8;padding:6px 0;}
.cc-ws-preview{position:sticky;top:0;display:flex;flex-direction:column;align-items:center;gap:10px;padding:14px 10px 12px;border-radius:16px;border:1px dashed rgba(255,255,255,.14);background:rgba(255,255,255,.02);}
.cc-ws-preview .cc-preview-note{font-size:.72rem;color:#8b92a8;text-align:center;line-height:1.6;}
.cc-form-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;}
.cc-deck-layout{display:grid;grid-template-columns:210px minmax(0,1fr) 280px;gap:14px;align-items:start;}
.cc-deck-list{display:flex;flex-direction:column;gap:7px;}
.cc-deck-item{display:flex;flex-direction:column;gap:3px;padding:9px 10px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03);cursor:pointer;color:#e4e7f0;font:inherit;text-align:left;transition:all .15s ease;}
.cc-deck-item:hover{border-color:rgba(255,143,189,.4);}
.cc-deck-item.on{border-color:rgba(255,143,189,.75);background:rgba(255,143,189,.12);}
.cc-deck-item strong{font-size:.84rem;display:flex;align-items:center;gap:6px;}
.cc-deck-item small{font-size:.68rem;color:#9aa1b8;line-height:1.45;}
.cc-deck-panel{display:flex;flex-direction:column;gap:10px;}
.cc-lib-compact{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px;}
.cc-compact-card{display:flex;flex-direction:column;gap:5px;}
.cc-compact-card .cc-hcard{pointer-events:none;transform:scale(.86);transform-origin:top left;margin-bottom:-20px;}
.cc-count-ctl{display:flex;align-items:center;justify-content:space-between;gap:4px;margin-top:-2px;}
.cc-count-ctl button{width:24px;height:24px;border-radius:7px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.05);color:#e4e7f0;cursor:pointer;font-size:.85rem;line-height:1;padding:0;}
.cc-count-ctl button:hover{border-color:rgba(255,143,189,.6);}
.cc-count-ctl span{font-size:.72rem;color:#cfd4e3;font-weight:700;}
.cc-deck-summary{border-radius:14px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03);padding:12px;display:flex;flex-direction:column;gap:9px;}
.cc-deck-summary h4{margin:0;font-size:.88rem;}
.cc-curve{display:flex;align-items:flex-end;gap:3px;height:70px;padding:4px 2px 0;border-bottom:1px solid rgba(255,255,255,.12);}
.cc-curve div{flex:1 1 0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:2px;font-size:.56rem;color:#9aa1b8;}
.cc-curve div i{display:block;width:100%;border-radius:4px 4px 0 0;background:linear-gradient(180deg,#ff9ac4,#a86bff);min-height:2px;}
.cc-deck-cards{display:flex;flex-direction:column;gap:4px;max-height:220px;overflow-y:auto;}
.cc-deck-card-row{display:flex;align-items:center;gap:6px;font-size:.74rem;padding:4px 6px;border-radius:8px;background:rgba(255,255,255,.035);}
.cc-deck-card-row span{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.cc-deck-card-row em{font-style:normal;color:#ffd0a0;font-weight:700;}
.cc-deck-card-row button{border:0;background:transparent;color:#ff9c9c;cursor:pointer;font-size:.8rem;padding:0 2px;}
/* ---------- 规则弹窗 ---------- */
.cc-help{position:absolute;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(5,4,12,.72);backdrop-filter:blur(5px);}
/* ---------- 内嵌确认框 ---------- */
.cc-confirm{position:absolute;inset:0;z-index:70;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(5,4,12,.72);backdrop-filter:blur(5px);}
.cc-confirm-box{width:min(400px,94%);border-radius:18px;border:1px solid rgba(255,215,110,.35);background:linear-gradient(175deg,rgba(34,27,54,.98),rgba(15,12,26,.99));padding:20px 20px 18px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.6);}
.cc-confirm-ic{font-size:2rem;line-height:1;margin-bottom:6px;}
.cc-confirm-box h2{margin:0 0 8px;font-size:1.1rem;}
.cc-confirm-box p{margin:0 0 16px;font-size:.84rem;color:#b3b9cc;line-height:1.7;}
.cc-confirm-btns{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;}
.cc-help-box{width:min(680px,96%);max-height:86vh;overflow-y:auto;border-radius:18px;border:1px solid rgba(255,175,210,.3);background:linear-gradient(175deg,rgba(30,25,50,.99),rgba(14,11,25,.99));padding:18px 20px;box-shadow:0 24px 60px rgba(0,0,0,.65);}
.cc-help-box h2{margin:0 0 10px;font-size:1.12rem;display:flex;align-items:center;gap:8px;}
.cc-help-box h3{margin:14px 0 5px;font-size:.88rem;color:#ffd2e7;}
.cc-help-box p,.cc-help-box li{font-size:.8rem;line-height:1.8;color:#c4c9db;margin:0;}
.cc-help-box ul{margin:4px 0 0;padding-left:18px;}
.cc-help-box b{color:#ffe3a3;}
.cc-help-close{display:flex;justify-content:flex-end;margin-top:12px;}
/* ---------- 动画 ---------- */
@keyframes ccPulse{0%,100%{filter:brightness(1)}50%{filter:brightness(1.16)}}
@keyframes ccFloatIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.cc-lobby-in,.cc-sub-in{animation:ccFloatIn .25s ease;}
/* ---------- 响应式 ---------- */
@media (max-width:1180px){
  .cc-game{grid-template-columns:236px minmax(0,1fr) 264px;gap:8px;padding:8px;}
  .cc-hero-av{width:38px;height:38px;}
  .cc-deckcount{display:none;}
  .cc-top-mid{font-size:.74rem;}
  .cc-ws-layout{grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);}
  .cc-ws-preview-card{grid-column:1 / -1;position:static;}
  .cc-ws-preview{flex-direction:row;align-items:flex-start;flex-wrap:wrap;}
  .cc-ws-preview > div:last-child{flex:1 1 260px;min-width:0;}
}
@media (max-width:960px){
  .cc-lobby-cols{grid-template-columns:1fr;}
  .cc-ws-layout{grid-template-columns:1fr;}
  .cc-deck-layout{grid-template-columns:1fr;}
  .cc-deck-list{flex-direction:row;overflow-x:auto;padding-bottom:4px;}
  .cc-deck-item{min-width:150px;}
  .cc-game{grid-template-columns:minmax(0,1fr);}
  .cc-side{position:fixed;top:54px;bottom:0;z-index:50;width:min(86vw,340px);border-radius:0;transition:transform .22s ease;box-shadow:0 0 40px rgba(0,0,0,.6);}
  .cc-side.cc-left{left:0;transform:translateX(-105%);}
  .cc-side.cc-right{right:0;transform:translateX(105%);}
  .cc-side.open{transform:none;}
  .cc-mobile-only{display:inline-flex !important;}
  .cc-desktop-only{display:none !important;}
  .cc-top{padding:0 10px;gap:6px;height:50px;}
  .cc-brand{font-size:.88rem;}
  .cc-brand .cc-logo{font-size:1rem;}
  .cc-top .cc-btn{height:30px;padding:0 8px;font-size:.72rem;}
  .cc-top-hide-m{display:none !important;}
  .cc-board{padding:8px 8px 6px;}
  .cc-minions{min-height:106px;gap:4px;justify-content:center;}
  .cc-slot{width:64px;height:100px;}
  .cc-minion{width:64px;height:100px;border-radius:11px;}
  .cc-minion .cc-m-art{left:4px;right:4px;height:40px;top:18px;font-size:1.5rem;}
  .cc-minion .cc-m-name{font-size:.54rem;top:3px;left:3px;right:3px;}
  .cc-minion .cc-m-kw{font-size:.44rem;bottom:16px;gap:2px;}
  .cc-m-kw span{padding:0 3px;}
  .cc-badge{width:22px;height:22px;font-size:.72rem;bottom:-5px;}
  .cc-badge.atk{left:-4px;}
  .cc-badge.hp{right:-4px;}
  .cc-hero{gap:6px;padding:6px 8px;flex-wrap:wrap;}
  .cc-hero-id{max-width:110px;}
  .cc-hero-name{font-size:.76rem;}
  .cc-hp{order:5;flex:1 1 100%;max-width:none;}
  .cc-hp-bar{height:15px;}
  .cc-ult{height:28px;font-size:.66rem;padding:0 7px;}
  .cc-center-strip{padding-right:96px;min-height:40px;}
  .cc-endturn{height:32px;padding:0 11px;font-size:.76rem;}
  .cc-cancel-target{display:none;}
  .cc-hand{min-height:148px;padding:14px 8px 8px;justify-content:flex-start;overflow-x:auto;overflow-y:visible;gap:2px;}
  .cc-hand .cc-hcard:not(:first-child){margin-left:-18px;}
  .cc-hcard{width:84px;height:118px;border-radius:11px;}
  .cc-hcard .cc-hart{height:44px;top:18px;font-size:1.8rem;}
  .cc-hcard .cc-hdesc{top:66px;font-size:.5rem;}
  .cc-hcard .cc-hdesc .cc-htext{-webkit-line-clamp:2;}
  .cc-hcard .cc-hname{font-size:.62rem;left:22px;}
  .cc-cost{width:24px;height:24px;font-size:.76rem;}
  .cc-opp-hand .cc-hcard{width:66px;height:92px;}
  .cc-opp-hand .cc-hcard .cc-hdesc{display:none;}
  .cc-opp-hand .cc-hcard .cc-hart{height:40px;}
  .cc-lobby{padding:12px 12px 40px;}
  .cc-subview{padding:10px 12px 40px;}
  .cc-hero-banner{padding:14px 14px;}
  .cc-hero-banner h1{font-size:1.15rem;}
  .cc-deck-row{grid-template-columns:1fr;}
  .cc-form-grid{grid-template-columns:repeat(2,1fr) !important;}
  .cc-eff-row{grid-template-columns:1fr 1fr 1.2fr .6fr .6fr 26px;}
  .cc-round-box{padding:16px 14px 14px;}
}
@media (max-width:700px){
  .cc-top-mid{display:none;}
  .cc-top{padding:0 8px;}
  .cc-brand{font-size:.84rem;}
  .cc-top .cc-btn{padding:0 7px;font-size:.7rem;}
  .cc-badge{width:20px;height:20px;font-size:.66rem;}
}
@media (max-width:420px){
  .cc-eff-row{grid-template-columns:1fr 1fr;gap:4px;}
  .cc-eff-del{width:100%;}
  .cc-grid3{grid-template-columns:1fr 1fr;}
}
/* ================================================================
   主题统一层：跟随主站 深色/浅色/星铁/绝区零/鸣潮/DeepSeek/自定义 主题。
   cc-root 挂在 body 下，可以直接继承主站的主题变量（--bg-primary、--accent-gold…），
   这里把猫娘牌原本写死的紫粉配色换成由主题变量派生的 --cc-* 令牌，
   不改变对局逻辑，只换皮。毛玻璃开关 html.glass-off 也在这里真正生效。
   ================================================================ */
.cc-root{
  --cc-bg:var(--bg-primary,#1a1c23);
  --cc-bg-2:var(--bg-secondary,#262933);
  --cc-bg-3:var(--bg-tertiary,#2d303a);
  --cc-panel:color-mix(in srgb, var(--cc-bg-2) 78%, transparent);
  --cc-panel-2:color-mix(in srgb, var(--cc-bg-3) 60%, transparent);
  --cc-line:var(--border-color,#3a3d47);
  --cc-line-2:var(--border-light,rgba(255,255,255,.12));
  --cc-text:var(--text-primary,#e0e0e0);
  --cc-text-2:var(--text-secondary,#aaa);
  --cc-muted:var(--text-muted,#888);
  --cc-accent:var(--accent-gold,#e6c78a);
  --cc-accent-ink:#1b1c22;
  --cc-accent-soft:rgba(var(--accent-gold-rgb,230,199,138),.14);
  --cc-accent-line:rgba(var(--accent-gold-rgb,230,199,138),.45);
  --cc-board-1:var(--bg-secondary,#262933);
  --cc-board-2:var(--bg-primary,#1a1c23);
  --cc-side-1:var(--bg-sidebar,#1f222b);
  --cc-side-2:var(--bg-secondary,#262933);
  --cc-me:#6fd0ff;
  --cc-opp:#ff8fbd;
  background:var(--cc-bg) !important;
  color:var(--cc-text) !important;
}
/* 浅色主题补丁：主站浅色底偏亮，保证猫娘牌文字/描边可读 */
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root{--cc-accent-ink:#1b1c22;--cc-text:#20242c;--cc-text-2:#4f5b6b;--cc-muted:#6f7c8d;}
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-top,
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-side{background:var(--cc-bg-2);}
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-board-wrap{background:var(--cc-bg-3);}
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-round-overlay,
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-help,
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-confirm{background:rgba(30,34,44,.38);}
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-chip,.light-theme .cc-root .cc-mode-card,
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-card{background:rgba(0,0,0,.03);}
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-hero-banner{background:rgba(0,0,0,.03);}
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-hero-banner *{color:var(--cc-text-2);}
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-hero-banner h1{color:var(--cc-text) !important;}
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-hero-banner h1 em{color:var(--cc-accent) !important;}
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-hero-name{color:var(--cc-text);}
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-hero-name .cc-pill{color:var(--cc-text-2);}
body.light-theme:not(.sr-theme):not(.ds-theme):not(.zzz-theme):not(.wuwa-theme):not(.custom-theme) .cc-root .cc-hero.cc-target{box-shadow:0 0 0 2px var(--cc-accent),0 0 20px var(--cc-accent-line);}
/* 顶部栏 / 背景：跟随主站配色，去掉猫娘牌原先的紫粉星云底 */
.cc-root .cc-bg{background:
  radial-gradient(900px 560px at 12% 0%, color-mix(in srgb, var(--cc-accent) 14%, transparent), transparent 60%),
  radial-gradient(820px 540px at 88% 4%, color-mix(in srgb, var(--cc-me) 8%, transparent), transparent 62%),
  linear-gradient(180deg, var(--cc-bg-2), var(--cc-bg));}
.cc-root .cc-bg::after{opacity:.35;background-image:radial-gradient(rgba(128,128,128,.22) 1px,transparent 1px);}
.cc-root .cc-top{background:var(--cc-bg-2);border-bottom:1px solid var(--cc-line);}
.cc-root .cc-brand{background:none;-webkit-background-clip:border-box;background-clip:border-box;color:var(--cc-accent);font-weight:800;}
.cc-root .cc-brand .cc-logo{color:var(--cc-accent);filter:none;}
.cc-root .cc-top-mid{color:var(--cc-text-2);}
.cc-root .cc-top-mid b{color:var(--cc-accent);}
/* 按钮 / 输入框 / 标签：走主题令牌 */
.cc-root .cc-btn{background:var(--cc-bg-3);border-color:var(--cc-line);color:var(--cc-text);}
.cc-root .cc-btn:hover{background:color-mix(in srgb, var(--cc-bg-3) 82%, var(--cc-accent));border-color:var(--cc-accent-line);}
.cc-root .cc-btn.primary{background:var(--cc-accent);border-color:transparent;color:var(--cc-accent-ink);box-shadow:none;}
.cc-root .cc-btn.primary:hover{filter:brightness(1.06);}
.cc-root .cc-btn.danger{border-color:rgba(240,120,100,.45);color:#ef9a8c;background:transparent;}
.cc-root .cc-btn.ghost{background:transparent;}
.cc-root .cc-btn.on{background:var(--cc-accent-soft);border-color:var(--cc-accent-line);color:var(--cc-accent);}
.cc-root .cc-top .cc-btn.active{background:var(--cc-accent-soft);border-color:var(--cc-accent-line);color:var(--cc-accent);}
.cc-root .cc-input,.cc-root .cc-select,.cc-root .cc-textarea{background:var(--cc-bg-3);border-color:var(--cc-line);color:var(--cc-text);}
.cc-root .cc-input::placeholder,.cc-root .cc-textarea::placeholder{color:var(--cc-muted);}
.cc-root .cc-input:focus,.cc-root .cc-select:focus,.cc-root .cc-textarea:focus{border-color:var(--cc-accent);box-shadow:0 0 0 3px var(--cc-accent-soft);}
.cc-root .cc-select option{background:var(--cc-bg-2);color:var(--cc-text);}
.cc-root .cc-label{color:var(--cc-text-2);}
.cc-root .cc-muted{color:var(--cc-muted);}
.cc-root .cc-pill{border-color:var(--cc-line);color:var(--cc-text-2);background:var(--cc-panel-2);}
.cc-root .cc-pill.gold,.cc-root .cc-pill.pink{color:var(--cc-accent);border-color:var(--cc-accent-line);background:var(--cc-accent-soft);}
.cc-root .cc-pill.blue{color:var(--cc-me);border-color:color-mix(in srgb, var(--cc-me) 45%, transparent);background:color-mix(in srgb, var(--cc-me) 12%, transparent);}
.cc-root .cc-link-btn{color:var(--cc-accent);}
/* 卡片 / 大厅 */
.cc-root .cc-card{background:var(--cc-panel);border-color:var(--cc-line);}
.cc-root .cc-hero-banner,.cc-root .cc-selfplay-box{background:var(--cc-panel-2);border-color:var(--cc-line);}
.cc-root .cc-hero-banner h1{color:var(--cc-text);}
.cc-root .cc-hero-banner h1 em{color:var(--cc-accent);border-color:var(--cc-accent-line);}
.cc-root .cc-hero-banner p{color:var(--cc-text-2);}
.cc-root .cc-hero-banner *{color:var(--cc-text-2);}
.cc-root .cc-hero-banner h1{color:var(--cc-text) !important;}
.cc-root .cc-hero-banner h1 em{color:var(--cc-accent) !important;}
.cc-root .cc-sec-title{color:var(--cc-text);}
.cc-root .cc-sec-title .cc-num{background:var(--cc-accent);color:var(--cc-accent-ink);}
.cc-root .cc-sec-title small{color:var(--cc-muted);}
.cc-root .cc-tabs{background:var(--cc-panel);border-color:var(--cc-line);}
.cc-root .cc-tab{color:var(--cc-text-2);}
.cc-root .cc-tab.on{background:var(--cc-accent);color:var(--cc-accent-ink);box-shadow:none;font-weight:700;}
.cc-root .cc-chip,.cc-root .cc-mode-card{background:var(--cc-panel-2);border-color:var(--cc-line);color:var(--cc-text);}
.cc-root .cc-chip:hover,.cc-root .cc-mode-card:hover{border-color:var(--cc-accent-line);background:var(--cc-accent-soft);}
.cc-root .cc-chip.on,.cc-root .cc-mode-card.on{border-color:var(--cc-accent);background:var(--cc-accent-soft);box-shadow:0 0 0 1px var(--cc-accent-line);}
.cc-root .cc-chip .cc-chip-tick{color:var(--cc-accent);}
.cc-root .cc-chip img,.cc-root .cc-chip .cc-chip-ph{background:var(--cc-bg-3);}
.cc-root .cc-chip span{color:var(--cc-text);}
.cc-root .cc-mode-card .cc-mode-ico{background:var(--cc-panel);}
.cc-root .cc-mode-card small{color:var(--cc-muted);}
.cc-root .cc-mode-card .cc-radio{border-color:var(--cc-line-2);}
.cc-root .cc-mode-card.on .cc-radio{border-color:var(--cc-accent);}
.cc-root .cc-mode-card.on .cc-radio::after{background:var(--cc-accent);}
.cc-root .cc-opp-preview{border-color:var(--cc-accent-line);background:var(--cc-accent-soft);}
.cc-root .cc-opp-preview *{color:var(--cc-text);}
.cc-root .cc-opp-preview .cc-opp-persona{color:var(--cc-text-2);}
.cc-root .cc-opp-preview h4{color:var(--cc-text);}
.cc-root .cc-opp-av{background:var(--cc-bg-3);border-color:var(--cc-accent-line);}
.cc-root .cc-resume{background:var(--cc-accent-soft);border-color:var(--cc-accent-line);color:var(--cc-text);}
.cc-root .cc-opp-preview [style*="color:#c9b6ff"]{color:var(--cc-muted) !important;}
/* 对局：三栏 */
.cc-root .cc-side{background:var(--cc-side-1);border-color:var(--cc-line);box-shadow:0 10px 30px rgba(0,0,0,.35);}
.cc-root .cc-side-head{border-bottom-color:var(--cc-line);color:var(--cc-text);}
.cc-root .cc-side-head small{color:var(--cc-muted);}
.cc-root .cc-side-head img,.cc-root .cc-side-head .cc-chat-av-ph{background:var(--cc-bg-3);}
.cc-root .cc-board-wrap{background:linear-gradient(180deg, var(--cc-board-1), var(--cc-board-2));border-color:var(--cc-line);}
.cc-root .cc-hero,.cc-root .cc-hero.cc-me,.cc-root .cc-hero.cc-opp{background:var(--cc-panel);border-color:var(--cc-line);}
.cc-root .cc-hero.cc-me{border-color:color-mix(in srgb, var(--cc-me) 35%, var(--cc-line));}
.cc-root .cc-hero.cc-opp{border-color:color-mix(in srgb, var(--cc-opp) 35%, var(--cc-line));}
.cc-root .cc-hero-name,.cc-root .cc-hero-name .cc-pill{color:var(--cc-text);}
.cc-root .cc-hero-tag,.cc-root .cc-mana{color:var(--cc-muted);}
.cc-root .cc-hero-av{background:var(--cc-bg-3);border-color:var(--cc-line-2);}
.cc-root .cc-hp-bar{background:var(--cc-panel-2);border-color:var(--cc-line);}
.cc-root .cc-ult{background:var(--cc-panel-2);border-color:var(--cc-line);color:var(--cc-text-2);}
.cc-root .cc-ult.ready{background:var(--cc-accent-soft);border-color:var(--cc-accent);color:var(--cc-accent);}
.cc-root .cc-slot{border-color:var(--cc-line);background:transparent;}
.cc-root .cc-turn-pill{background:var(--cc-panel);border-color:var(--cc-line);color:var(--cc-text-2);}
.cc-root .cc-turn-pill.me{border-color:color-mix(in srgb, var(--cc-me) 45%, var(--cc-line));color:var(--cc-me);}
.cc-root .cc-turn-pill.opp{border-color:color-mix(in srgb, var(--cc-opp) 45%, var(--cc-line));color:var(--cc-opp);}
.cc-root .cc-turn-pill.warn{border-color:var(--cc-accent-line);color:var(--cc-accent);}
.cc-root .cc-endturn{background:var(--cc-accent);color:var(--cc-accent-ink);box-shadow:none;}
.cc-root .cc-quick-chip{background:var(--cc-panel-2);border-color:var(--cc-line);color:var(--cc-text-2);}
.cc-root .cc-quick-chip:hover{border-color:var(--cc-accent-line);color:var(--cc-accent);}
.cc-root .cc-chat-input{border-top-color:var(--cc-line);}
.cc-root .cc-bubble{background:var(--cc-panel);border-color:var(--cc-line);color:var(--cc-text);}
.cc-root .cc-msg.me .cc-bubble{background:var(--cc-accent);color:var(--cc-accent-ink);}
.cc-root .cc-msg.sys .cc-bubble{color:var(--cc-muted);}
.cc-root .cc-msg-av{background:var(--cc-bg-3);}
/* 右栏信息 */
.cc-root .cc-score-card{background:var(--cc-panel);border-color:var(--cc-line);}
.cc-root .cc-score-top,.cc-root .cc-score-side span,.cc-root .cc-score-hist{color:var(--cc-muted);}
.cc-root .cc-score-num{color:var(--cc-text);}
.cc-root .cc-score-num b.win{color:var(--cc-accent);}
.cc-root .cc-score-hist{border-top-color:var(--cc-line);}
.cc-root .cc-score-hist span{background:var(--cc-panel-2);}
.cc-root .cc-score-side img,.cc-root .cc-score-side .cc-av-ph{background:var(--cc-bg-3);border-color:var(--cc-line-2);}
.cc-root .cc-right-sec{background:var(--cc-panel-2);border-color:var(--cc-line);}
.cc-root .cc-sec-head{color:var(--cc-text);}
.cc-root .cc-sec-head small,.cc-root .cc-detail-empty,.cc-root .cc-detail-text,.cc-root .cc-detail-flavor{color:var(--cc-muted);}
.cc-root .cc-detail-name{color:var(--cc-text);}
.cc-root .cc-log-item{background:var(--cc-panel);color:var(--cc-text-2);}
.cc-root .cc-log-item.sys{color:var(--cc-muted);}
.cc-root .cc-log-item.me{color:var(--cc-me);border-left-color:color-mix(in srgb, var(--cc-me) 55%, transparent);}
.cc-root .cc-log-item.opp{color:var(--cc-opp);border-left-color:color-mix(in srgb, var(--cc-opp) 55%, transparent);}
.cc-root .cc-log-item.turn{color:var(--cc-accent);background:var(--cc-accent-soft);}
/* 工坊 / 牌组 */
.cc-root .cc-sub-head h2{color:var(--cc-text);}
.cc-root .cc-sub-head .cc-sub-desc{color:var(--cc-muted);}
.cc-root .cc-ws-preview{background:var(--cc-panel-2);border-color:var(--cc-line);}
.cc-root .cc-ws-preview .cc-preview-note{color:var(--cc-muted);}
.cc-root .cc-deck-item{background:var(--cc-panel-2);border-color:var(--cc-line);color:var(--cc-text);}
.cc-root .cc-deck-item:hover{border-color:var(--cc-accent-line);}
.cc-root .cc-deck-item.on{border-color:var(--cc-accent);background:var(--cc-accent-soft);}
.cc-root .cc-deck-item small{color:var(--cc-muted);}
.cc-root .cc-deck-summary{background:var(--cc-panel-2);border-color:var(--cc-line);}
.cc-root .cc-deck-summary h4{color:var(--cc-text);}
.cc-root .cc-deck-card-row{background:var(--cc-panel);color:var(--cc-text);}
.cc-root .cc-deck-card-row em{color:var(--cc-accent);}
.cc-root .cc-curve{border-bottom-color:var(--cc-line);}
.cc-root .cc-curve div{color:var(--cc-muted);}
.cc-root .cc-curve div i{background:var(--cc-accent);}
.cc-root .cc-lib-tile .cc-tile-flag{background:var(--cc-panel);color:var(--cc-text-2);}
.cc-root .cc-lib-tile.editing{outline-color:var(--cc-accent);background:var(--cc-accent-soft);}
.cc-root .cc-emoji-btn,.cc-root .cc-kw-check{background:var(--cc-panel-2);border-color:var(--cc-line);color:var(--cc-text);}
.cc-root .cc-emoji-btn:hover,.cc-root .cc-kw-check:hover{border-color:var(--cc-accent-line);background:var(--cc-accent-soft);}
.cc-root .cc-kw-check input{accent-color:var(--cc-accent);}
.cc-root .cc-kw-check.on{border-color:var(--cc-accent);background:var(--cc-accent-soft);}
.cc-root .cc-eff-empty{color:var(--cc-muted);}
.cc-root .cc-color-dot{border-color:var(--cc-line-2);}
.cc-root .cc-color-dot.on{border-color:var(--cc-accent);box-shadow:0 0 0 2px var(--cc-accent-line);}
/* 结算 / 规则 / 确认层：统一用主题底 */
.cc-root .cc-round-overlay,.cc-root .cc-help,.cc-root .cc-confirm{background:rgba(0,0,0,.62);}
.cc-root .cc-round-box,.cc-root .cc-help-box,.cc-root .cc-confirm-box{background:var(--cc-bg-2);border-color:var(--cc-accent-line);}
.cc-root .cc-round-box h2,.cc-root .cc-help-box h2,.cc-root .cc-confirm-box h2{color:var(--cc-text);}
.cc-root .cc-round-box .cc-ro-sub,.cc-root .cc-help-box p,.cc-root .cc-help-box li,.cc-root .cc-confirm-box p{color:var(--cc-text-2);}
.cc-root .cc-round-box .cc-ro-score{color:var(--cc-accent);}
.cc-root .cc-help-box h3{color:var(--cc-accent);}
.cc-root .cc-help-box b{color:var(--cc-accent);}
.cc-root ::-webkit-scrollbar-thumb{background:color-mix(in srgb, var(--cc-muted) 40%, transparent);}
/* 毛玻璃开关（设置 → 界面外观 → 毛玻璃效果）：html.glass-off 时一律去模糊，
   并把半透明面板换成实底，跟主站其它页面保持一致。开着的时候面板带磨砂。 */
html:not(.glass-off) .cc-root .cc-top,
html:not(.glass-off) .cc-root .cc-side,
html:not(.glass-off) .cc-root .cc-board-wrap{backdrop-filter:blur(10px) saturate(1.05);-webkit-backdrop-filter:blur(10px) saturate(1.05);}
html.glass-off .cc-root,
html.glass-off .cc-root *{backdrop-filter:none !important;-webkit-backdrop-filter:none !important;}
html.glass-off .cc-root .cc-bg{display:none;}
html.glass-off .cc-root .cc-top{background:var(--cc-bg-2);}
html.glass-off .cc-root .cc-side{background:var(--cc-bg-2);}
html.glass-off .cc-root .cc-board-wrap{background:var(--cc-bg-2);}
html.glass-off .cc-root .cc-round-box,
html.glass-off .cc-root .cc-help-box,
html.glass-off .cc-root .cc-confirm-box{background:var(--cc-bg-2);}
/* 星铁主题：闪金 + 墨蓝玻璃窗。浅色版是「星空上的白窗」，深色版是「暗夜玻璃窗」 */
body.sr-theme:not(.sr-dark-theme) .cc-root{
  --cc-bg:var(--sr-window,#f4f2f0);--cc-bg-2:#efedeb;--cc-bg-3:#ffffff;
  --cc-text:var(--sr-ink,#040406);--cc-text-2:var(--sr-ink-2,#3c3e44);--cc-muted:var(--sr-name,#6b6b6b);
  --cc-accent:var(--sr-gold,#d3bb8b);--cc-accent-ink:#17181c;
  --cc-accent-soft:rgba(211,187,139,.22);--cc-accent-line:rgba(160,130,70,.5);
  --cc-line:var(--sr-window-line,#d9d6d3);--cc-line-2:var(--sr-border,#595556);
  --cc-board-1:var(--sr-window,#f4f2f0);--cc-board-2:#e7e4e0;
  --cc-side-1:var(--sr-window,#f4f2f0);--cc-side-2:#efedeb;
  --cc-panel:rgba(0,0,0,.045);--cc-panel-2:rgba(0,0,0,.03);
  --cc-me:#2a6ea8;--cc-opp:#8c4a6a;
  background:var(--cc-bg) !important;color:var(--cc-text) !important;
}
body.sr-theme:not(.sr-dark-theme) .cc-root .cc-bg{display:none;}
body.sr-theme:not(.sr-dark-theme) .cc-root .cc-side-head,
body.sr-theme:not(.sr-dark-theme) .cc-root .cc-top{border-bottom-color:var(--cc-line);}
body.sr-theme:not(.sr-dark-theme) .cc-root .cc-round-overlay,
body.sr-theme:not(.sr-dark-theme) .cc-root .cc-help,
body.sr-theme:not(.sr-dark-theme) .cc-root .cc-confirm{background:rgba(20,24,34,.45);}
body.sr-theme.sr-dark-theme .cc-root{
  --cc-bg:#0c0f17;--cc-bg-2:#161a24;--cc-bg-3:#20242e;
  --cc-text:#f0f1f4;--cc-text-2:#c3c6cd;--cc-muted:#9ba0ab;
  --cc-accent:var(--sr-gold,#d3bb8b);--cc-accent-ink:#17181c;
  --cc-accent-soft:rgba(211,187,139,.14);--cc-accent-line:rgba(211,187,139,.5);
  --cc-line:rgba(255,255,255,.14);--cc-line-2:rgba(255,255,255,.2);
  --cc-board-1:#161a24;--cc-board-2:#0c0f17;--cc-side-1:#161a24;--cc-side-2:#10131b;
  --cc-panel:rgba(255,255,255,.05);--cc-panel-2:rgba(255,255,255,.035);
  --cc-me:#8fb8e8;--cc-opp:#d8a0b8;
}
body.sr-theme .cc-root .cc-btn.primary{color:var(--cc-accent-ink);}
body.sr-theme .cc-root .cc-top{background:var(--cc-bg-2);}
body.sr-theme .cc-root .cc-round-box,
body.sr-theme .cc-root .cc-help-box,
body.sr-theme .cc-root .cc-confirm-box{background:var(--cc-bg-2);}
body.sr-theme:not(.sr-dark-theme) .cc-root .cc-chip img,
body.sr-theme:not(.sr-dark-theme) .cc-root .cc-opp-av{background:#e3e1de;}
body.sr-theme:not(.sr-dark-theme) .cc-root .cc-board-wrap{background:var(--cc-board-2);}
/* 绝区零：黑底 + 荧光绿强调 */
body.zzz-theme .cc-root{--cc-bg:var(--zzz-black);--cc-bg-2:var(--zzz-shell);--cc-bg-3:var(--zzz-panel-2);--cc-text:var(--zzz-ink);--cc-text-2:var(--zzz-ink-2);--cc-muted:var(--zzz-muted);--cc-accent:var(--zzz-lime);--cc-accent-ink:#10120a;--cc-accent-soft:var(--zzz-lime-dim);--cc-accent-line:rgba(174,212,55,.45);--cc-line:var(--zzz-line);--cc-board-1:var(--zzz-panel);--cc-board-2:var(--zzz-shell);--cc-side-1:var(--zzz-shell);--cc-side-2:var(--zzz-panel);--cc-panel:var(--zzz-panel);--cc-panel-2:var(--zzz-panel);--cc-me:var(--zzz-blue);--cc-opp:var(--zzz-lime);}
body.zzz-theme .cc-root .cc-msg.me .cc-bubble{background:var(--zzz-blue);color:#fff;}
body.zzz-theme .cc-root .cc-hero.cc-target{box-shadow:0 0 0 2px var(--cc-accent),0 0 20px rgba(174,212,55,.45);}
body.zzz-theme .cc-root .cc-turn-pill.me{border-color:rgba(32,80,216,.6);color:#9fb9ff;}
body.zzz-theme .cc-root .cc-log-item.me{color:#9fb9ff;border-left-color:var(--zzz-blue);}
/* 绝区零·旧版：同样吃旧版令牌（荧光绿 / 深蓝气泡） */
body.zzz-old-theme .cc-root{--cc-bg:var(--zzz-black);--cc-bg-2:var(--zzz-shell);--cc-bg-3:var(--zzz-panel-2);--cc-text:var(--zzz-ink);--cc-text-2:var(--zzz-ink-2);--cc-muted:var(--zzz-muted);--cc-accent:var(--zzz-lime);--cc-accent-ink:#10120a;--cc-accent-soft:var(--zzz-lime-dim);--cc-accent-line:rgba(174,212,55,.45);--cc-line:var(--zzz-line);--cc-board-1:var(--zzz-panel);--cc-board-2:var(--zzz-shell);--cc-side-1:var(--zzz-shell);--cc-side-2:var(--zzz-panel);--cc-panel:var(--zzz-panel);--cc-panel-2:var(--zzz-panel);--cc-me:var(--zzz-blue);--cc-opp:var(--zzz-lime);}
body.zzz-old-theme .cc-root .cc-msg.me .cc-bubble{background:var(--zzz-blue);color:#fff;}
body.zzz-old-theme .cc-root .cc-hero.cc-target{box-shadow:0 0 0 2px var(--cc-accent),0 0 20px rgba(174,212,55,.45);}
body.zzz-old-theme .cc-root .cc-turn-pill.me{border-color:rgba(32,80,216,.6);color:#9fb9ff;}
body.zzz-old-theme .cc-root .cc-log-item.me{color:#9fb9ff;border-left-color:var(--zzz-blue);}
/* DeepSeek：白底/黑底极简 + 蓝强调 */
body.ds-theme .cc-root{--cc-bg:var(--ds-bg-base);--cc-bg-2:var(--ds-bg-layer-3);--cc-bg-3:var(--ds-bg-layer-2);--cc-text:var(--ds-ink);--cc-text-2:var(--ds-ink-2);--cc-muted:var(--ds-ink-3);--cc-accent:var(--ds-brand);--cc-accent-ink:#fff;--cc-accent-soft:var(--ds-brand-soft);--cc-accent-line:var(--ds-brand);--cc-line:var(--ds-line-l2);--cc-board-1:var(--ds-bg-base);--cc-board-2:var(--ds-bg-base);--cc-side-1:var(--ds-bg-layer-2);--cc-side-2:var(--ds-bg-layer-2);--cc-panel:var(--ds-brand-tint);--cc-panel-2:var(--ds-brand-tint);--cc-opp:var(--ds-brand-text);--cc-me:var(--ds-brand-text);}
body.ds-theme.ds-dark-theme .cc-root{--cc-accent-ink:#fff;}
body.ds-theme .cc-root .cc-msg.me .cc-bubble{background:var(--ds-brand);color:#fff;}
/* 鸣潮：深灰蓝面板 + 金 */
body.wuwa-theme .cc-root{--cc-bg:var(--bg-primary);--cc-bg-2:var(--wu-panel);--cc-bg-3:var(--wu-shell);--cc-text:var(--text-primary);--cc-text-2:var(--text-secondary);--cc-muted:var(--text-muted);--cc-accent:var(--wu-gold);--cc-accent-ink:#292c34;--cc-accent-soft:rgba(237,218,161,.14);--cc-accent-line:rgba(237,218,161,.45);--cc-line:var(--border-color);--cc-board-1:var(--wu-panel);--cc-board-2:var(--wu-shell);--cc-side-1:var(--wu-shell);--cc-side-2:var(--wu-panel);--cc-panel:rgba(255,255,255,.05);--cc-panel-2:rgba(255,255,255,.035);}
/* 自定义主题：直接吃主题的 9 个变量（--bg-primary 等已由 body.custom-theme 覆盖） */
body.custom-theme .cc-root{--cc-accent:var(--accent-gold);}
        `;
        var style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = css;
        document.head.appendChild(style);
    }

    /* ================= 根节点 / 顶栏 ================= */
    function ensureRoot() {
        if (root && root.isConnected) { els.root = root; return; }
        injectStyle();
        root = document.createElement('div');
        root.className = 'cc-root';
        root.id = 'cc-root';
        root.innerHTML = '<div class="cc-bg"></div><div class="cc-top" id="cc-top"></div><div class="cc-view" id="cc-view"></div><div class="cc-confirm" id="cc-confirm" hidden></div><div class="cc-help" id="cc-help" hidden></div>';
        document.body.appendChild(root);
        els.root = root;
        els.top = root.querySelector('#cc-top');
        els.view = root.querySelector('#cc-view');
        els.help = root.querySelector('#cc-help');
        root.addEventListener('click', onRootClick);
        root.addEventListener('input', onRootInput);
        root.addEventListener('change', onRootChange);
        root.addEventListener('keydown', onRootKeydown);
        root.addEventListener('mouseover', onRootMouseOver);
    }
    function avatarHTML(src, fallback, cls) {
        var f = fallback || '🐱';
        if (src) return '<img class="' + (cls || '') + '" src="' + esc(src) + '" alt="" onerror="this.style.display=\'none\';this.nextElementSibling&&(this.nextElementSibling.style.display=\'flex\')">';
        return '<span class="' + (cls || '') + ' cc-av-ph">' + f + '</span>';
    }
    function renderTopbar() {
        if (!els.top) return;
        var inGame = activeView === 'game' && state;
        var scoreTxt = '';
        if (state) {
            scoreTxt = '<span class="cc-pill pink">' + esc(modeLabelOf(state.config)) + '</span>' +
                '<span>第 ' + state.round + ' 局</span><b>比分 ' + state.scores[0] + ' : ' + state.scores[1] + '</b>';
            if (state.config.selfPlay) scoreTxt += '<span class="cc-pill">自战</span>';
        }
        els.top.innerHTML = tr([
            '<div class="cc-brand"><span class="cc-logo">🐾</span> 猫娘！牌の奥义！</div>',
            '<div class="cc-top-mid">' + scoreTxt + '</div>',
            '<div class="cc-top-actions">',
            activeView === 'game' ? '<button class="cc-btn cc-mobile-only" data-act="toggle-panel" data-panel="chat"><i class="ri-chat-3-line"></i> 聊天</button>' : '',
            activeView === 'game' ? '<button class="cc-btn cc-mobile-only" data-act="toggle-panel" data-panel="info"><i class="ri-information-line"></i> 信息</button>' : '',
            state && activeView !== 'game' ? '<button class="cc-btn primary cc-desktop-only" data-act="nav-game"><i class="ri-swords-line"></i> 回到对局</button>' : '',
            activeView !== 'lobby' ? '<button class="cc-btn cc-desktop-only" data-act="nav-lobby"><i class="ri-home-4-line"></i> 大厅</button>' : '',
            activeView !== 'workshop' ? '<button class="cc-btn cc-desktop-only" data-act="nav-workshop"><i class="ri-magic-line"></i> 卡牌工坊</button>' : '',
            activeView !== 'decks' ? '<button class="cc-btn cc-desktop-only" data-act="nav-decks"><i class="ri-stack-line"></i> 牌组</button>' : '',
            '<button class="cc-btn" data-act="open-help"><i class="ri-question-line"></i><span class="cc-top-hide-m">规则</span></button>',
            '<button class="cc-btn ghost" data-act="close" title="退出"><i class="ri-close-line"></i></button>',
            '</div>'
        ].join(''));
    }
    function renderApp() {
        ensureRoot();
        els.root.classList.add('show');
        document.body.classList.add('cc-open');
        renderTopbar();
        renderHelp();
        if (activeView === 'game' && state) renderGameView();
        else if (activeView === 'workshop') renderWorkshopView();
        else if (activeView === 'decks') renderDeckBuilderView();
        else renderLobbyView();
    }

    /* ================= 大厅 ================= */
    var lobbyDraft = null;
    function initLobbyDraft(force) {
        if (lobbyDraft && !force) return;
        var prefs = loadPrefs();
        var chars = allCharacters();
        var charId = '';
        if (prefs.lastCharId && chars.some(function (c) { return c.id === prefs.lastCharId; })) charId = prefs.lastCharId;
        else {
            var cur = chars.filter(function (c) { return c.isCurrent; })[0];
            charId = cur ? cur.id : (chars[0] ? chars[0].id : '');
        }
        lobbyDraft = {
            mode: prefs.lobbyMode === 'self' ? 'self' : 'ai',
            charId: charId,
            search: '',
            matchMode: (prefs.matchMode === 'bo3' || prefs.matchMode === 'score') ? prefs.matchMode : 'single',
            targetScore: clampInt(prefs.targetScore, 2, 9, 3),
            heroHp: clampInt(prefs.heroHp, 10, 60, 30),
            handSize: clampInt(prefs.handSize, 2, 8, 4),
            drawPerTurn: clampInt(prefs.drawPerTurn, 1, 3, 1),
            playerDeckId: (prefs.playerDeckId && decksById[prefs.playerDeckId]) ? prefs.playerDeckId : 'preset_aggro',
            aiDeckId: (prefs.aiDeckId && decksById[prefs.aiDeckId]) ? prefs.aiDeckId : 'preset_control',
            playerUlt: ULTS[prefs.playerUlt] ? prefs.playerUlt : 'claw',
            aiUlt: (prefs.aiUlt === 'auto' || ULTS[prefs.aiUlt]) ? (prefs.aiUlt || 'auto') : 'auto'
        };
    }
    function selectedLobbyChar() {
        if (!lobbyDraft) return null;
        var chars = allCharacters();
        for (var i = 0; i < chars.length; i++) if (chars[i].id === lobbyDraft.charId) return chars[i];
        return chars[0] || null;
    }
    function resolveAiUlt(charObj, aiUlt) {
        if (ULTS[aiUlt]) return aiUlt;
        var seed = 0;
        var s = (charObj ? (charObj.id + '|' + charObj.name) : 'cat');
        for (var i = 0; i < s.length; i++) seed = (seed * 31 + s.charCodeAt(i)) >>> 0;
        return ULT_KEYS[seed % ULT_KEYS.length];
    }
    function deckOptionsHTML(selectedId) {
        var ids = Object.keys(decksById);
        return ids.map(function (id) {
            var d = decksById[id];
            return '<option value="' + esc(id) + '"' + (id === selectedId ? ' selected' : '') + '>' +
                esc(d.name) + '（' + d.cards.length + ' 张' + (d.preset ? ' · 预设' : '') + '）</option>';
        }).join('');
    }
    function ultOptionsHTML(selectedId, includeAuto) {
        var h = includeAuto ? '<option value="auto"' + (selectedId === 'auto' ? ' selected' : '') + '>自动（按角色分配）</option>' : '';
        ULT_KEYS.forEach(function (k) {
            var u = ULTS[k];
            h += '<option value="' + k + '"' + (selectedId === k ? ' selected' : '') + '>' + u.icon + ' ' + esc(u.label) + '</option>';
        });
        return h;
    }
    function lobbyCharChipHTML(c, on) {
        var av = c.avatar
            ? '<img src="' + esc(c.avatar) + '" alt="" onerror="this.style.display=\'none\'">'
            : '<span class="cc-chip-ph">🐱</span>';
        return '<button type="button" class="cc-chip' + (on ? ' on' : '') + '" data-act="pick-char" data-id="' + esc(c.id) + '" data-name="' + esc(c.name.toLowerCase()) + '">' +
            av + '<span>' + esc(c.name) + '</span><i class="ri-check-line cc-chip-tick"></i></button>';
    }
    function renderLobbyView() {
        initLobbyDraft();
        var chars = allCharacters();
        if (lobbyDraft.mode === 'ai' && !chars.some(function (c) { return c.id === lobbyDraft.charId; })) {
            lobbyDraft.charId = chars[0] ? chars[0].id : '';
        }
        var selChar = selectedLobbyChar();
        var saved = loadSavedMatch();
        var prefs = loadPrefs();

        var chips = chars.map(function (c) { return lobbyCharChipHTML(c, c.id === lobbyDraft.charId); }).join('');
        if (!chips) chips = '<p class="cc-muted" style="grid-column:1/-1;">主站里还没有角色。先去「添加好友」建一个，或在角色卡市场导入角色，再回来选对手。</p>';

        var oppPreview = '';
        if (selChar) {
            var ultKey = resolveAiUlt(selChar, lobbyDraft.aiUlt);
            var ul = ULTS[ultKey];
            oppPreview = [
                '<div class="cc-opp-preview">',
                selChar.avatar ? '<img class="cc-opp-av" src="' + esc(selChar.avatar) + '" alt="">' : '<div class="cc-opp-av">🐱</div>',
                '<div class="cc-opp-info">',
                '  <h4>' + esc(selChar.name) +
                    (selChar.isCurrent ? ' <span class="cc-pill pink">当前聊天</span>' : '') +
                    (selChar.fromMarket ? ' <span class="cc-pill gold">角色市场</span>' : '') +
                    (selChar.persona ? '' : ' <span class="cc-pill">无设定，按默认猫猫性格</span>') + '</h4>',
                '  <div class="cc-opp-persona">' + esc((selChar.persona || '这只猫猫还没有人设提示词，聊天时会用默认的傲娇猫娘口吻。').replace(/\s+/g, ' ').slice(0, 110)) + '……</div>',
                '  <div class="cc-opp-ult" style="margin-top:6px;font-size:.74rem;color:#c9b6ff;">' + ul.icon + ' 对手奥义「' + esc(ul.label) + '」：' + esc(ul.desc) + '</div>',
                '</div>',
                '</div>'
            ].join('');
        }
        var aiModeBox = [
            '<div class="cc-char-search">',
            '  <input class="cc-input" id="cc-char-search" type="search" placeholder="搜索角色名…" value="' + esc(lobbyDraft.search) + '" autocomplete="off">',
            '  <button type="button" class="cc-btn" data-act="lobby-random"><i class="ri-shuffle-line"></i> 随机一只</button>',
            '</div>',
            '<div class="cc-picker" id="cc-char-picker">' + chips + '</div>',
            oppPreview
        ].join('');
        var selfModeBox = [
            '<div class="cc-selfplay-box">',
            '  <div class="cc-big-emoji">🐱⚔️🐱</div>',
            '  <p><strong>自战模式：让 AI 滚蛋！</strong><br>没有 AI 会出牌或抢回合，双方手牌全部明牌，轮流由你自己操控两边打完一整局。适合试卡组、测新卡和单纯自己爽。</p>',
            '</div>'
        ].join('');
        var statsTxt = '';
        if (prefs.played) statsTxt = '已打 ' + prefs.played + ' 场，胜 ' + (prefs.wins || 0) + ' 场' + (prefs.lastWinVs ? '，最近击败：' + prefs.lastWinVs : '');

        var html = [
            '<div class="cc-lobby"><div class="cc-lobby-in">',
            '  <div class="cc-hero-banner">',
            '    <h1><span style="white-space:nowrap;">🐾 猫娘！牌の奥义！</span> <em>卡牌对战 · 可自定义</em></h1>',
            '    <p>挑一个主站里的角色当对手，或者让 AI 滚蛋自己和自己打。出牌靠费用，随从能攻击，攒满 <b>3 点奥义充能</b> 还能放角色奥义——把对手生命打到 0 就赢下这一局。</p>',
            '    <div class="cc-feat">',
            '      <span class="cc-pill pink">🎨 卡面 / 技能 / 血量全可自定义</span>',
            '      <span class="cc-pill blue">🏆 单局 · 三局两胜 · 积分赛</span>',
            '      <span class="cc-pill gold">💬 左聊天 · 中战场 · 右信息</span>',
            '      <span class="cc-pill">🧩 内置 + 自定义 + 市场角色都能选</span>',
            '    </div>',
            '  </div>',
            saved ? '  <div class="cc-resume"><i class="ri-history-line" style="font-size:1.2rem;color:#ffe3a0;"></i>' +
                '<div style="flex:1 1 auto;min-width:180px;font-size:.84rem;">上一场对局还没打完：第 ' + saved.round + ' 局，比分 ' +
                saved.scores[0] + ' : ' + saved.scores[1] + '（' + esc(modeLabelOf(saved.config)) + '）</div>' +
                '<button type="button" class="cc-btn primary" data-act="lobby-resume"><i class="ri-play-fill"></i> 继续对局</button>' +
                '<button type="button" class="cc-btn danger" data-act="lobby-discard">放弃存档</button></div>' : '',
            '  <div class="cc-lobby-cols">',
            '    <div class="cc-card">',
            '      <div class="cc-sec-title"><span class="cc-num">1</span> 选个对手 <small>（来自主站角色列表：内置 / 自定义 / 角色市场）</small></div>',
            '      <div class="cc-row" style="margin-bottom:8px;">',
            '        <div class="cc-tabs">',
            '          <button type="button" class="cc-tab' + (lobbyDraft.mode === 'ai' ? ' on' : '') + '" data-act="lobby-mode" data-mode="ai"><i class="ri-robot-2-line"></i> 选 AI 角色</button>',
            '          <button type="button" class="cc-tab' + (lobbyDraft.mode === 'self' ? ' on' : '') + '" data-act="lobby-mode" data-mode="self"><i class="ri-user-line"></i> 自己和自己打（AI 滚蛋）</button>',
            '        </div>',
            '      </div>',
            lobbyDraft.mode === 'ai' ? aiModeBox : selfModeBox,
            '    </div>',
            '    <div class="cc-card">',
            '      <div class="cc-sec-title"><span class="cc-num">2</span> 比赛模式与规则 <small>（比分、生命、手牌都能调）</small></div>',
            '      <div class="cc-modes" id="cc-lobby-modes">',
            '        <button type="button" class="cc-mode-card' + (lobbyDraft.matchMode === 'single' ? ' on' : '') + '" data-act="lobby-matchmode" data-mode="single">',
            '          <span class="cc-mode-ico">⚔️</span><span style="flex:1 1 auto;"><strong>单局决胜</strong><small>一局定胜负，干净利落。</small></span><span class="cc-radio"></span></button>',
            '        <button type="button" class="cc-mode-card' + (lobbyDraft.matchMode === 'bo3' ? ' on' : '') + '" data-act="lobby-matchmode" data-mode="bo3">',
            '          <span class="cc-mode-ico">🏅</span><span style="flex:1 1 auto;"><strong>三局两胜（BO3）</strong><small>先赢 2 局拿下比赛，先手每局轮换。</small></span><span class="cc-radio"></span></button>',
            '        <button type="button" class="cc-mode-card' + (lobbyDraft.matchMode === 'score' ? ' on' : '') + '" data-act="lobby-matchmode" data-mode="score">',
            '          <span class="cc-mode-ico">🔢</span><span style="flex:1 1 auto;"><strong>积分赛</strong><small>每赢一局得 1 分，先到目标分数获胜。</small></span><span class="cc-radio"></span></button>',
            '      </div>',
            '      <div class="cc-field" id="cc-score-mode-row" style="margin-top:10px;"' + (lobbyDraft.matchMode === 'score' ? '' : ' hidden') + '>',
            '        <label class="cc-label" for="cc-target-score">积分赛目标分数（先到几分为胜）</label>',
            '        <input class="cc-input" id="cc-target-score" type="number" min="2" max="9" step="1" value="' + lobbyDraft.targetScore + '">',
            '      </div>',
            '      <div class="cc-grid3" style="margin-top:10px;">',
            '        <div><label class="cc-label" for="cc-hero-hp">起始生命</label><input class="cc-input" id="cc-hero-hp" type="number" min="10" max="60" step="1" value="' + lobbyDraft.heroHp + '"></div>',
            '        <div><label class="cc-label" for="cc-hand-size">初始手牌</label><input class="cc-input" id="cc-hand-size" type="number" min="2" max="8" step="1" value="' + lobbyDraft.handSize + '"></div>',
            '        <div><label class="cc-label" for="cc-draw-per-turn">每回合抽牌</label><input class="cc-input" id="cc-draw-per-turn" type="number" min="1" max="3" step="1" value="' + lobbyDraft.drawPerTurn + '"></div>',
            '      </div>',
            '    </div>',
            '  </div>',
            '  <div class="cc-card">',
            '    <div class="cc-sec-title"><span class="cc-num">3</span> 牌组与奥义</div>',
            '    <div class="cc-deck-row">',
            '      <div><label class="cc-label" for="cc-player-deck">我的牌组 <button type="button" class="cc-link-btn" data-act="nav-decks" style="margin-left:6px;">编辑牌组</button></label>',
            '        <select class="cc-select" id="cc-player-deck">' + deckOptionsHTML(lobbyDraft.playerDeckId) + '</select></div>',
            '      <div><label class="cc-label" for="cc-ai-deck">' + (lobbyDraft.mode === 'self' ? '对手（你操控）的牌组' : '对手的牌组') + ' <button type="button" class="cc-link-btn" data-act="nav-workshop" style="margin-left:6px;">卡牌工坊</button></label>',
            '        <select class="cc-select" id="cc-ai-deck">' + deckOptionsHTML(lobbyDraft.aiDeckId) + '</select></div>',
            '    </div>',
            '    <div class="cc-grid2" style="margin-top:10px;">',
            '      <div><label class="cc-label" for="cc-player-ult">我的奥义</label><select class="cc-select" id="cc-player-ult">' + ultOptionsHTML(lobbyDraft.playerUlt, false) + '</select></div>',
            '      <div><label class="cc-label" for="cc-ai-ult">对手的奥义</label><select class="cc-select" id="cc-ai-ult">' + ultOptionsHTML(lobbyDraft.aiUlt, true) + '</select></div>',
            '    </div>',
            '    <p class="cc-muted" id="cc-lobby-ult-hint" style="margin:8px 0 0;">' + ultHintHTML() + '</p>',
            '  </div>',
            '  <div class="cc-lobby-start">',
            '    <button type="button" class="cc-btn primary big" data-act="lobby-start"><i class="ri-swords-line"></i> 开始对战</button>',
            '    <button type="button" class="cc-btn" data-act="nav-workshop"><i class="ri-magic-line"></i> 卡牌工坊（自定义卡牌）</button>',
            '    <button type="button" class="cc-btn" data-act="nav-decks"><i class="ri-stack-line"></i> 牌组编辑</button>',
            '    <span class="cc-muted">' + esc(statsTxt || (hasApi() ? '已检测到 AI 配置，对手会在左侧聊天区用角色口吻回话。' : '没配 API 也能玩：AI 出牌走本地策略，聊天用兜底台词。')) + '</span>',
            '  </div>',
            '</div></div>'
        ].join('');
        els.view.innerHTML = tr(html);
        filterLobbyChips();
    }
    function ultHintHTML() {
        var k = lobbyDraft ? lobbyDraft.playerUlt : 'claw';
        var u = ULTS[k] || ULTS.claw;
        var aiTxt = '';
        if (lobbyDraft && lobbyDraft.mode === 'ai') {
            var c = selectedLobbyChar();
            if (c) aiTxt = '　对手：「' + ULTS[resolveAiUlt(c, lobbyDraft.aiUlt)].label + '」';
        } else if (lobbyDraft) {
            aiTxt = '　对手（你操控）：「' + ULTS[resolveAiUlt(null, lobbyDraft.aiUlt)].label + '」';
        }
        return '你的奥义「' + u.label + '」：' + u.desc + '（充能满 ' + ULT_COST + ' 点后每回合可免费放一次）' + aiTxt;
    }
    function filterLobbyChips() {
        var input = document.getElementById('cc-char-search');
        var q = (input ? input.value : (lobbyDraft ? lobbyDraft.search : '')).trim().toLowerCase();
        if (lobbyDraft) lobbyDraft.search = q;
        var picker = document.getElementById('cc-char-picker');
        if (!picker) return;
        var chips = picker.querySelectorAll('.cc-chip');
        for (var i = 0; i < chips.length; i++) {
            var nm = chips[i].getAttribute('data-name') || '';
            chips[i].style.display = (!q || nm.indexOf(q) >= 0) ? '' : 'none';
        }
    }
    async function lobbyStart() {
        initLobbyDraft();
        var chars = allCharacters();
        var cfg = {
            selfPlay: lobbyDraft.mode === 'self',
            mode: lobbyDraft.matchMode,
            targetScore: lobbyDraft.matchMode === 'score' ? clampInt(lobbyDraft.targetScore, 2, 9, 3) : (lobbyDraft.matchMode === 'bo3' ? 2 : 1),
            heroHp: clampInt(lobbyDraft.heroHp, 10, 60, 30),
            handSize: clampInt(lobbyDraft.handSize, 2, 8, 4),
            drawPerTurn: clampInt(lobbyDraft.drawPerTurn, 1, 3, 1),
            playerDeckId: decksById[lobbyDraft.playerDeckId] ? lobbyDraft.playerDeckId : PRESET_DECKS[0].id,
            aiDeckId: decksById[lobbyDraft.aiDeckId] ? lobbyDraft.aiDeckId : PRESET_DECKS[1].id,
            playerUlt: ULTS[lobbyDraft.playerUlt] ? lobbyDraft.playerUlt : 'claw',
            aiUlt: 'auto',
            aiId: '', aiName: '', aiAvatar: '', aiPersona: ''
        };
        var me = myProfile();
        cfg.playerName = me.name || '你';
        cfg.playerAvatar = me.avatar || '';
        // 牌组必须先满足张数要求，否则开局很快疲劳死，体验很差
        var pdCheck = decksById[cfg.playerDeckId];
        if (!pdCheck || pdCheck.cards.length < MIN_DECK || pdCheck.cards.length > MAX_DECK) {
            toast('我的牌组「' + (pdCheck ? pdCheck.name : '未知') + '」有 ' + (pdCheck ? pdCheck.cards.length : 0) +
                ' 张，需要 ' + MIN_DECK + '~' + MAX_DECK + ' 张。请先去「牌组」里调整，或换一个预设牌组。', 'ri-error-warning-line');
            return;
        }
        var adCheck = decksById[cfg.aiDeckId];
        if (!adCheck || adCheck.cards.length < MIN_DECK || adCheck.cards.length > MAX_DECK) {
            toast('对手的牌组「' + (adCheck ? adCheck.name : '未知') + '」有 ' + (adCheck ? adCheck.cards.length : 0) +
                ' 张，需要 ' + MIN_DECK + '~' + MAX_DECK + ' 张。请先去「牌组」里调整。', 'ri-error-warning-line');
            return;
        }
        if (!cfg.selfPlay) {
            var c = chars.filter(function (x) { return x.id === lobbyDraft.charId; })[0] || chars[0];
            if (!c) { toast('主站里还没有角色，去「添加好友」建一个，或者选「自己和自己打」', 'ri-error-warning-line'); return; }
            toast('正在载入「' + c.name + '」的角色设定…', 'ri-loader-4-line');
            await warmPacks([c.id]);
            var fresh = allCharacters().filter(function (x) { return x.id === c.id; })[0] || c;
            cfg.aiId = fresh.id;
            cfg.aiName = fresh.name;
            cfg.aiAvatar = fresh.avatar || '';
            cfg.aiPersona = fresh.persona || '';
            cfg.aiUlt = resolveAiUlt(fresh, lobbyDraft.aiUlt);
        } else {
            cfg.aiId = '__self__';
            cfg.aiName = '对手（你操控）';
            cfg.aiAvatar = '';
            cfg.aiUlt = resolveAiUlt(null, lobbyDraft.aiUlt);
        }
        // 记住上一次的选择
        var prefs = loadPrefs();
        prefs.lobbyMode = lobbyDraft.mode;
        prefs.lastCharId = lobbyDraft.charId;
        prefs.matchMode = lobbyDraft.matchMode;
        prefs.targetScore = lobbyDraft.targetScore;
        prefs.heroHp = lobbyDraft.heroHp;
        prefs.handSize = lobbyDraft.handSize;
        prefs.drawPerTurn = lobbyDraft.drawPerTurn;
        prefs.playerDeckId = cfg.playerDeckId;
        prefs.aiDeckId = cfg.aiDeckId;
        prefs.playerUlt = cfg.playerUlt;
        prefs.aiUlt = lobbyDraft.aiUlt;
        savePrefs(prefs);
        startNewMatch(cfg);
    }

    /* ================= 游戏界面：卡片/英雄渲染 ================= */
    function cardFaceInner(def) {
        if (!def) return '';
        var kw = (def.keywords || []).map(function (k) {
            return KEYWORDS[k] ? '<span>' + KEYWORDS[k].icon + KEYWORDS[k].label + '</span>' : '';
        }).join('');
        var txt = cardText(def);
        var art = def.art
            ? '<img src="' + esc(def.art) + '" alt="" onerror="this.remove()">'
            : '<span>' + esc(def.emoji || (def.type === 'spell' ? '✨' : '🐱')) + '</span>';
        var badges = '';
        if (def.type === 'minion') {
            badges = '<div class="cc-badge atk">' + (def.atk == null ? 0 : def.atk) + '</div>' +
                '<div class="cc-badge hp">' + (def.hp == null ? 1 : def.hp) + '</div>';
        }
        return '<div class="cc-cost">' + def.cost + '</div>' +
            '<div class="cc-hname">' + esc(def.name) + '</div>' +
            '<div class="cc-hart">' + art + '</div>' +
            '<div class="cc-hdesc">' + (kw ? '<div class="cc-hkw">' + kw + '</div>' : '') +
            '<div class="cc-htext">' + esc(txt) + '</div></div>' + badges;
    }
    function cardColorStyle(def) {
        var c = COLORS[def.color] || COLORS.pink;
        return '--c1:' + c.c1 + ';--c2:' + c.c2 + ';--cglow:' + c.glow + ';--ctext:' + c.text + ';';
    }
    function handCardHTML(card, side, opts) {
        opts = opts || {};
        var def = card.def;
        var p = P(side);
        var cls = ['cc-hcard', 'rar-' + (def.rarity || 'common')];
        if (opts.mini) cls.push('mini');
        var playable = state.phase === 'playing' && side === state.turnIdx && isHumanTurn() && canPlayCard(p, card).ok;
        if (!playable && !opts.preview) cls.push('unplayable');
        if (ui.targeting && ui.targeting.handUid === card.uid) cls.push('targeting');
        else if (ui.selectedHandUid === card.uid) cls.push('selected');
        return '<div class="' + cls.join(' ') + '" data-hand-uid="' + esc(card.uid) + '" data-hand-side="' + side + '" style="' + cardColorStyle(def) + '">' +
            cardFaceInner(def) + '</div>';
    }
    function refInList(ref, list) {
        if (!ref || !list) return false;
        for (var i = 0; i < list.length; i++) {
            var r = list[i];
            if (r.kind !== ref.kind) continue;
            if (r.kind === 'hero' && r.side === ref.side) return true;
            if (r.kind === 'minion' && r.uid === ref.uid) return true;
        }
        return false;
    }
    function currentAllowedRefs() {
        if (!state || state.phase !== 'playing' || !isHumanTurn()) return [];
        if (ui.targeting) return ui.targeting.allowed || [];
        if (ui.selectedAttackerUid) {
            var p = cur();
            var hit = findMinionByUid(ui.selectedAttackerUid);
            if (hit && hit.side === p.idx) return getAttackTargets(p, hit.minion);
        }
        return [];
    }
    function renderHeroBar(side) {
        var p = P(side);
        var isMeSide = side === 0;
        var cls = 'cc-hero ' + (isMeSide ? 'cc-me' : 'cc-opp');
        if (refInList({ kind: 'hero', side: side }, currentAllowedRefs())) cls += ' cc-target';
        var hpPct = Math.max(0, Math.min(100, Math.round((p.hp / Math.max(1, p.maxHp)) * 100)));
        var manaPips = '';
        for (var i = 0; i < 10; i++) manaPips += '<i class="cc-pip' + (i < p.mana ? ' on' : '') + '"></i>';
        var ult = ULTS[p.ult] || ULTS.claw;
        var ultPips = '';
        for (var j = 0; j < ULT_COST; j++) ultPips += '<i class="cc-pip' + (j < p.ultCharge ? ' ult-on' : '') + '"></i>';
        var ultCls = 'cc-ult';
        var canUlt = !p.isAI && state.phase === 'playing' && state.turnIdx === side && ultReady(p);
        if (ultReady(p)) ultCls += ' ready';
        if (p.ultUsed) ultCls += ' used';
        if (canUlt) ultCls += ' ready';
        var ultInner = '<span class="cc-ult-ic">' + ult.icon + '</span><span>' + esc(ult.label) + '</span><span class="cc-pips">' + ultPips + '</span>';
        var ultHTML = canUlt
            ? '<button type="button" class="' + ultCls + '" data-act="ult" data-side="' + side + '" title="' + esc(ult.desc) + '">' + ultInner + '</button>'
            : '<div class="' + ultCls + '" title="' + esc(ult.desc) + '">' + ultInner + '</div>';
        var tag = p.isAI ? 'AI 对手' : (state.config.selfPlay ? (side === 0 ? 'P1 · 你操控' : 'P2 · 你操控') : (isEnLang() ? 'You' : '你'));
        var av = p.avatar
            ? '<img class="cc-hero-av" src="' + esc(p.avatar) + '" alt="">'
            : '<span class="cc-hero-av">' + (isMeSide ? '😼' : (state.config.selfPlay ? '🐱' : '🐈')) + '</span>';
        var meta = '手牌 ' + p.hand.length + ' · 牌堆 ' + p.deck.length;
        return '<div class="' + cls + '" data-hero-side="' + side + '">' +
            av +
            '<div class="cc-hero-id"><div class="cc-hero-name">' + esc(p.name) + ' <span class="cc-pill">' + tag + '</span></div>' +
            '<div class="cc-hero-tag">' + meta + '</div></div>' +
            '<div class="cc-hp"><div class="cc-hp-bar"><div class="cc-hp-fill" style="width:' + hpPct + '%"></div>' +
            '<div class="cc-hp-text">❤ ' + p.hp + ' / ' + p.maxHp + '</div></div></div>' +
            '<div class="cc-mana"><span>⚡ ' + p.mana + '/' + p.maxMana + '</span><span class="cc-pips">' + manaPips + '</span></div>' +
            ultHTML +
            '</div>';
    }
    function minionHTML(m, side) {
        var cls = 'cc-minion';
        if (m.hasTaunt) cls += ' is-taunt';
        if (m.shield) cls += ' is-shield';
        var p = P(side);
        var canAct = state.phase === 'playing' && state.turnIdx === side && isHumanTurn() && minionCanAttack(p, m);
        if (canAct) cls += ' ready';
        else if (state.turnIdx === side && state.phase === 'playing') cls += ' exhausted';
        if (ui.selectedAttackerUid === m.uid) cls += ' selected';
        if (refInList({ kind: 'minion', uid: m.uid }, currentAllowedRefs())) cls += ' can-target';
        var kw = (m.keywords || []).map(function (k) {
            return KEYWORDS[k] ? '<span title="' + esc(KEYWORDS[k].desc) + '">' + KEYWORDS[k].icon + '</span>' : '';
        }).join('');
        var art = m.art
            ? '<img src="' + esc(m.art) + '" alt="" onerror="this.remove()">'
            : '<span>' + esc(m.emoji || '🐱') + '</span>';
        var c = COLORS[m.color] || COLORS.pink;
        var atkBuffed = m.atk > m.baseAtk;
        var hpBuffed = m.maxHp > m.baseHp;
        var style = '--c1:' + c.c1 + ';--c2:' + c.c2 + ';--cglow:' + c.glow + ';--ctext:' + c.text + ';';
        return '<div class="' + cls + '" data-minion-uid="' + esc(m.uid) + '" data-side="' + side + '" style="' + style + '">' +
            '<div class="cc-m-name">' + esc(m.name) + '</div>' +
            '<div class="cc-m-art">' + art + '</div>' +
            (kw ? '<div class="cc-m-kw">' + kw + '</div>' : '') +
            '<div class="cc-badge atk' + (atkBuffed ? ' buffed' : '') + '">' + m.atk + '</div>' +
            '<div class="cc-badge hp' + (m.hp < m.maxHp ? ' hurt' : '') + (hpBuffed ? ' buffed' : '') + '">' + m.hp + '</div>' +
            '</div>';
    }
    function boardHTML(side) {
        var b = P(side).board;
        var html = b.map(function (m) { return minionHTML(m, side); }).join('');
        var slots = Math.max(0, MAX_BOARD - b.length);
        // 场上随从不多时补几个空位，给玩家「还能放几个」的直观提示
        for (var i = 0; i < slots; i++) html += '<div class="cc-slot"></div>';
        return html;
    }

    /* ================= 游戏界面壳与刷新 ================= */
    function renderGameView() {
        if (!state) { activeView = 'lobby'; renderLobbyView(); return; }
        var self = state.config.selfPlay;
        var opp = P(1);
        els.view.innerHTML = tr([
            '<div class="cc-game">',
            '  <aside class="cc-side cc-left' + (ui.mobilePanel === 'chat' ? ' open' : '') + '" id="cc-left">',
            '    <div class="cc-side-head">',
            opp.avatar ? '<img src="' + esc(opp.avatar) + '" alt="">' : '<span class="cc-chat-av-ph">🐱</span>',
            '      <span>' + (self ? '自战笔记' : '和 ' + esc(opp.name) + ' 聊天') + '</span>',
            '      <small>' + (self ? '本地笔记' : '角色口吻') + '</small>',
            '    </div>',
            '    <div class="cc-chat-list" id="cc-chat-list"></div>',
            self ? '' : '    <div class="cc-chat-quick">' +
                '<button type="button" class="cc-quick-chip" data-act="quick-chat" data-text="喵？">喵？</button>' +
                '<button type="button" class="cc-quick-chip" data-act="quick-chat" data-text="放马过来！">放马过来！</button>' +
                '<button type="button" class="cc-quick-chip" data-act="quick-chat" data-text="这局我赢定了！">这局我赢定了！</button>' +
                '<button type="button" class="cc-quick-chip" data-act="quick-chat" data-text="手下留情喵～">手下留情喵～</button>' +
                '</div>',
            '    <div class="cc-chat-input">',
            '      <input class="cc-input" id="cc-chat-input" type="text" maxlength="200" autocomplete="off" placeholder="' +
                (self ? '记点笔记或吐槽…（Enter 发送）' : '和对手说点什么…（Enter 发送）') + '">',
            '      <button type="button" class="cc-btn primary" data-act="chat-send" title="发送"><i class="ri-send-plane-fill"></i></button>',
            '    </div>',
            '  </aside>',
            '  <main class="cc-board-wrap" id="cc-board-wrap">',
            '    <div class="cc-board" id="cc-board">',
            '      <div class="cc-zone cc-zone-opp">',
            self ? '        <div class="cc-opp-hand" id="cc-opp-hand"></div>' : '',
            '        <div id="cc-opp-hero-wrap"></div>',
            '        <div class="cc-minions" id="cc-opp-board"></div>',
            '      </div>',
            '      <div class="cc-center-strip" id="cc-center-strip"></div>',
            '      <div class="cc-zone cc-zone-me">',
            '        <div class="cc-minions" id="cc-my-board"></div>',
            '        <div id="cc-my-hero-wrap"></div>',
            '      </div>',
            '      <div class="cc-hand" id="cc-hand"></div>',
            '    </div>',
            '    <div class="cc-round-overlay" id="cc-round-overlay" hidden></div>',
            '  </main>',
            '  <aside class="cc-side cc-right' + (ui.mobilePanel === 'info' ? ' open' : '') + '" id="cc-right">',
            '    <div class="cc-side-head"><i class="ri-bar-chart-box-line"></i><span>对局信息</span><small id="cc-right-sub"></small></div>',
            '    <div class="cc-right-scroll" id="cc-right-scroll">',
            '      <div id="cc-score"></div>',
            '      <div class="cc-right-sec" id="cc-detail"></div>',
            '      <div class="cc-right-sec cc-log-sec">',
            '        <div class="cc-sec-head"><i class="ri-file-list-3-line"></i> 对战日志</div>',
            '        <div class="cc-log" id="cc-log"></div>',
            '      </div>',
            '      <div class="cc-right-actions">',
            '        <button type="button" class="cc-btn" data-act="open-help"><i class="ri-question-line"></i> 规则</button>',
            '        <button type="button" class="cc-btn danger" data-act="surrender">🏳 认输</button>',
            '      </div>',
            '    </div>',
            '  </aside>',
            '</div>'
        ].join(''));
        els.chatList = document.getElementById('cc-chat-list');
        els.oppHand = document.getElementById('cc-opp-hand');
        els.oppHeroWrap = document.getElementById('cc-opp-hero-wrap');
        els.myHeroWrap = document.getElementById('cc-my-hero-wrap');
        els.oppBoard = document.getElementById('cc-opp-board');
        els.myBoard = document.getElementById('cc-my-board');
        els.centerStrip = document.getElementById('cc-center-strip');
        els.hand = document.getElementById('cc-hand');
        els.roundOverlay = document.getElementById('cc-round-overlay');
        els.score = document.getElementById('cc-score');
        els.detail = document.getElementById('cc-detail');
        els.log = document.getElementById('cc-log');
        els.rightSub = document.getElementById('cc-right-sub');
        gameShellBuilt = true;
        ui.hoverDef = null;
        ui.hoverKey = '';
        updateGame(true);
    }
    function renderGameSoft() { updateGame(false); }
    function updateGame(force) {
        if (activeView !== 'game' || !state) { renderTopbar(); return; }
        if (!gameShellBuilt) { renderGameView(); return; }
        renderTopbar();
        if (!els.myHeroWrap) { renderGameView(); return; }
        els.oppHeroWrap.innerHTML = tr(renderHeroBar(1));
        els.myHeroWrap.innerHTML = tr(renderHeroBar(0));
        els.oppBoard.innerHTML = tr(boardHTML(1));
        els.myBoard.innerHTML = tr(boardHTML(0));
        if (state.config.selfPlay && els.oppHand) {
            els.oppHand.innerHTML = tr(P(1).hand.map(function (h) { return handCardHTML(h, 1, { mini: true }); }).join(''));
        }
        els.hand.innerHTML = tr(P(0).hand.map(function (h) { return handCardHTML(h, 0); }).join(''));
        updateCenterStrip();
        renderRoundOverlay();
        renderScorePanel();
        updateDetailPanel();
        renderLogPanel();
        updateChatPanel(force);
        if (els.rightSub) els.rightSub.textContent = tr(P(1).isAI ? 'AI 对手' : '自战');
        var left = document.getElementById('cc-left');
        if (left) left.classList.toggle('open', ui.mobilePanel === 'chat');
        var right = document.getElementById('cc-right');
        if (right) right.classList.toggle('open', ui.mobilePanel === 'info');
    }
    function updateCenterStrip() {
        if (!els.centerStrip || !state) return;
        var p = cur();
        var html = '';
        if (state.phase === 'playing') {
            if (ui.targeting) {
                var tLabel = TARGETS[ui.targeting.targetType] ? TARGETS[ui.targeting.targetType].label : '';
                html += '<div class="cc-turn-pill warn">🎯 请选择目标：' + esc(tLabel) + '（点击高亮目标）</div>';
            } else if (ui.selectedAttackerUid) {
                html += '<div class="cc-turn-pill warn">⚔️ 选择攻击目标（再次点击随从取消）</div>';
            } else if (p.isAI) {
                html += '<div class="cc-turn-pill opp">' + (ui.aiThinking ? '🐱 对手思考中…' : '🐱 对手的回合') + '</div>';
            } else {
                html += '<div class="cc-turn-pill me">' + (state.config.selfPlay ? 'P' + (state.turnIdx + 1) + ' 的回合' : '你的回合') +
                    ' · 能量 ' + p.mana + '/' + p.maxMana + ' · 点击手牌出牌，点击随从攻击</div>';
            }
        } else if (state.phase === 'roundOver') {
            html += '<div class="cc-turn-pill warn">第 ' + state.round + ' 局结束 · 比分 ' + state.scores[0] + ' : ' + state.scores[1] + '</div>';
        } else if (state.phase === 'matchOver') {
            html += '<div class="cc-turn-pill warn">比赛结束</div>';
        }
        if (state.phase === 'playing') {
            var canEnd = isHumanTurn() && !ui.aiThinking;
            html += '<button type="button" class="cc-endturn" id="cc-end-turn" data-act="end-turn"' + (canEnd ? '' : ' disabled') + '>' +
                (p.isAI ? '对手回合…' : '结束回合') + '</button>';
            if (ui.targeting || ui.selectedAttackerUid) {
                html += '<button type="button" class="cc-btn sm cc-cancel-target" data-act="cancel-target">取消</button>';
            }
        }
        els.centerStrip.innerHTML = tr(html);
    }
    function renderScorePanel() {
        if (!els.score || !state) return;
        var p0 = P(0), p1 = P(1);
        var av0 = p0.avatar ? '<img src="' + esc(p0.avatar) + '" alt="">' : '<span class="cc-av-ph">😼</span>';
        var av1 = p1.avatar ? '<img src="' + esc(p1.avatar) + '" alt="">' : '<span class="cc-av-ph">🐱</span>';
        var hist = state.history.map(function (h) {
            return '<span>第' + h.round + '局 ' + esc(P(h.winner).name) + ' 胜</span>';
        }).join('');
        els.score.innerHTML = tr('<div class="cc-score-card">' +
            '<div class="cc-score-top"><span class="cc-pill pink">' + esc(modeLabelOf(state.config)) + '</span>' +
            '<span>第 ' + state.round + ' 局' + (state.config.mode === 'score' ? '' : ' · 先到 ' + targetWinsOf(state.config) + ' 分') + '</span></div>' +
            '<div class="cc-score-main">' +
            '<div class="cc-score-side">' + av0 + '<span>' + esc(p0.name) + '</span></div>' +
            '<div class="cc-score-num"><b' + (p0.idx === 0 && state.scores[0] > state.scores[1] ? ' class="win"' : '') + '>' + state.scores[0] + '</b><i>:</i><b' +
            (state.scores[1] > state.scores[0] ? ' class="win"' : '') + '>' + state.scores[1] + '</b></div>' +
            '<div class="cc-score-side">' + av1 + '<span>' + esc(p1.name) + '</span></div>' +
            '</div>' + (hist ? '<div class="cc-score-hist">' + hist + '</div>' : '') + '</div>');
    }
    function updateDetailPanel() {
        if (!els.detail || !state) return;
        var def = ui.hoverDef;
        if (!def) {
            var p0 = P(0), p1 = P(1);
            els.detail.innerHTML = tr('<div class="cc-sec-head"><i class="ri-article-line"></i> 卡牌详情</div>' +
                '<div class="cc-detail-empty">把鼠标移到手牌或随从上，这里会显示卡牌详情。<br><br>' +
                '对手：<b>' + esc(p1.name) + '</b>' + (p1.isAI ? '（AI）' : (state.config.selfPlay ? '' : '（你操控）')) + '<br>' +
                '对手手牌 ' + p1.hand.length + ' 张 · 牌堆 ' + p1.deck.length + ' 张<br>' +
                '你的牌堆 ' + p0.deck.length + ' 张 · 已用 ' + p0.graveyard.length + ' 张</div>');
            return;
        }
        var kwHtml = (def.keywords || []).map(function (k) {
            return KEYWORDS[k] ? '<div><b>' + KEYWORDS[k].icon + ' ' + KEYWORDS[k].label + '</b>：' + esc(KEYWORDS[k].desc) + '</div>' : '';
        }).join('');
        var rar = RARITIES[def.rarity] || RARITIES.common;
        els.detail.innerHTML = tr('<div class="cc-sec-head"><i class="ri-article-line"></i> 卡牌详情</div>' +
            '<div class="cc-detail-top">' +
            '<div class="cc-hcard cc-bigcard rar-' + (def.rarity || 'common') + '" style="' + cardColorStyle(def) + '">' + cardFaceInner(def) + '</div>' +
            '<div class="cc-detail-info">' +
            '<div class="cc-detail-name">' + esc(def.name) + '</div>' +
            '<div class="cc-detail-meta"><span class="cc-pill">' + (def.type === 'spell' ? '法术' : '随从') + '</span>' +
            '<span class="cc-pill gold">' + def.cost + ' 费</span>' +
            (def.type === 'minion' ? '<span class="cc-pill">攻 ' + def.atk + '</span><span class="cc-pill">血 ' + def.hp + '</span>' : '') +
            '<span class="cc-pill" style="color:' + rar.c + '">' + rar.label + '</span></div>' +
            (kwHtml ? '<div class="cc-kw-list">' + kwHtml + '</div>' : '') +
            '</div></div>' +
            '<p class="cc-detail-text">' + esc(cardText(def)) + '</p>' +
            (def.flavor ? '<div class="cc-detail-flavor">「' + esc(def.flavor) + '」</div>' : ''));
    }
    function renderLogPanel() {
        if (!els.log || !state) return;
        var items = state.log.slice(-70);
        els.log.innerHTML = tr(items.map(function (it) {
            return '<div class="cc-log-item ' + esc(it.c || 'sys') + '">' + esc(it.t) + '</div>';
        }).join(''));
        els.log.scrollTop = els.log.scrollHeight;
    }
    function renderRoundOverlay() {
        if (!els.roundOverlay || !state) return;
        if (state.phase !== 'roundOver' && state.phase !== 'matchOver') {
            els.roundOverlay.hidden = true;
            els.roundOverlay.innerHTML = '';
            return;
        }
        els.roundOverlay.hidden = false;
        var self = state.config.selfPlay;
        var isMatch = state.phase === 'matchOver';
        var w = isMatch ? state.matchWinner : state.winner;
        var ic, title, sub, btns;
        if (isMatch) {
            ic = w === 0 ? '🏆' : '😿';
            title = self ? ('比赛结束 · P' + (w + 1) + ' 获胜') : (w === 0 ? '比赛胜利！' : '惜败……');
            sub = (self ? esc(P(w).name) : (w === 0 ? (isEnLang() ? 'You' : '你') : esc(P(w).name))) + ' 以 ' + state.scores[0] + ' : ' + state.scores[1] +
                ' 拿下整场比赛（' + esc(modeLabelOf(state.config)) + '）';
            btns = '<button type="button" class="cc-btn primary" data-act="rematch"><i class="ri-refresh-line"></i> 再来一场</button>' +
                '<button type="button" class="cc-btn" data-act="nav-lobby"><i class="ri-home-4-line"></i> 返回大厅</button>';
        } else {
            ic = w === 0 ? '🎉' : '💫';
            title = self ? ('第 ' + state.round + ' 局结束 · P' + (w + 1) + ' 获胜') : (w === 0 ? '你赢下了这一局！' : '这一局被拿下了');
            sub = '当前比分 ' + state.scores[0] + ' : ' + state.scores[1] + ' · ' + esc(modeLabelOf(state.config)) +
                ' · 第 ' + state.round + ' 局结束';
            btns = '<button type="button" class="cc-btn primary" data-act="next-round">下一局 <i class="ri-arrow-right-line"></i></button>' +
                '<button type="button" class="cc-btn" data-act="nav-lobby"><i class="ri-home-4-line"></i> 返回大厅</button>';
        }
        els.roundOverlay.innerHTML = tr('<div class="cc-round-box"><div class="cc-ro-ic">' + ic + '</div>' +
            '<h2>' + title + '</h2><div class="cc-ro-sub">' + sub + '</div>' +
            '<div class="cc-ro-score">' + state.scores[0] + ' : ' + state.scores[1] + '</div>' +
            '<div class="cc-ro-btns">' + btns + '</div></div>');
    }

    /* ================= 聊天面板 ================= */
    function updateChatPanel(force) {
        if (!els.chatList || !state) return;
        var list = els.chatList;
        var nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 70;
        var self = state.config.selfPlay;
        var opp = P(1);
        var html = '';
        state.chat.forEach(function (msg) {
            if (msg.from === 'sys') {
                html += '<div class="cc-msg sys"><div class="cc-bubble">' + esc(msg.text) + '</div></div>';
                return;
            }
            if (msg.from === 'me') {
                html += '<div class="cc-msg me"><span class="cc-msg-av">😼</span><div class="cc-bubble">' + esc(msg.text) + '</div></div>';
            } else {
                var av = opp.avatar ? '<img class="cc-msg-av" src="' + esc(opp.avatar) + '" alt="">' : '<span class="cc-msg-av">🐱</span>';
                html += '<div class="cc-msg">' + av + '<div class="cc-bubble">' + esc(msg.text) + '</div></div>';
            }
        });
        if (ui.chatBusy && !self) {
            var av2 = opp.avatar ? '<img class="cc-msg-av" src="' + esc(opp.avatar) + '" alt="">' : '<span class="cc-msg-av">🐱</span>';
            html += '<div class="cc-msg">' + av2 + '<div class="cc-bubble"><span class="cc-typing"><i></i><i></i><i></i></span></div></div>';
        }
        if (!html) {
            html = '<div class="cc-msg sys"><div class="cc-bubble">' +
                (self ? '自战模式：这里是你自己的笔记区，随便记点什么都行。' : '和 ' + esc(opp.name) + ' 聊两句吧，TA 会用角色口吻回你。') +
                '</div></div>';
        }
        list.innerHTML = tr(html);
        if (force || nearBottom) list.scrollTop = list.scrollHeight;
    }

    /* ================= 规则弹窗 ================= */
    function renderHelp() {
        if (!els.help) return;
        els.help.hidden = !ui.helpOpen;
        if (!ui.helpOpen) { els.help.innerHTML = ''; return; }
        els.help.innerHTML = (isEnLang() ? EN_HELP : [
            '<div class="cc-help-box">',
            '  <h2>🐾 猫娘！牌の奥义！ · 规则</h2>',
            '  <h3>怎么赢</h3>',
            '  <p>双方英雄初始生命默认 30 点。用随从攻击、法术和奥义把对手生命打到 0，就赢下这一局。大厅里可以选<b>单局决胜</b>、<b>三局两胜</b>或<b>积分赛</b>（每赢一局得 1 分，先到目标分数赢下整场）。</p>',
            '  <h3>回合流程</h3>',
            '  <ul>',
            '    <li>每回合开始：能量上限 +1（最高 10）并回满，奥义充能 +1，抽 1 张牌，己方随从恢复可攻击状态。</li>',
            '    <li>手牌左上角是<b>费用</b>，能量足够才能打出。随从入场后默认有「召唤失调」，下回合才能攻击；带<b>冲锋</b>的当回合就能攻击。</li>',
            '    <li>点击自己的随从（出现绿框）再点敌方随从或英雄即可攻击。敌方有<b>嘲讽</b>随从时，必须先处理嘲讽。</li>',
            '    <li>点击「结束回合」把回合交给对手。牌堆抽空后会吃递增的疲劳伤害。</li>',
            '  </ul>',
            '  <h3>关键词</h3>',
            '  <ul>',
            '    <li><b>🛡 嘲讽</b>：敌方必须先攻击它。</li>',
            '    <li><b>⚡ 冲锋</b>：入场当回合就能攻击。</li>',
            '    <li><b>🩸 吸血</b>：造成伤害时为你的英雄回等量生命。</li>',
            '    <li><b>✨ 圣盾</b>：抵挡第一次受到的伤害。</li>',
            '    <li><b>🌀 连击</b>：每回合可以攻击两次。</li>',
            '  </ul>',
            '  <h3>奥义</h3>',
            '  <p>每回合开始获得 1 点奥义充能（部分卡牌也能充能），攒满 <b>3 点</b>后点击英雄栏上的奥义按钮即可免费释放，每回合限一次。你和对手的奥义都可以在大厅里选。</p>',
            '  <h3>卡牌工坊 / 牌组</h3>',
            '  <p>「卡牌工坊」可以新建或复制卡牌：自定义<b>卡面</b>（表情、图片直链、配色、稀有度）、<b>费用 / 攻击 / 生命</b>、<b>关键词</b>，并用构建器组合<b>战吼 / 亡语 / 法术</b>效果（伤害、治疗、抽牌、增益、召唤、奥义充能、消灭）。「牌组」里可以把内置和自定义卡牌编进你的牌组（每张最多 2 张，12~30 张），预设牌组可以复制后改。</p>',
            '  <h3>对手与自战</h3>',
            '  <p>对手列表直接读取主站角色：内置角色、你自己创建的角色、角色卡市场导入的角色都在里面。AI 出牌走本地策略，不配 API 也能完整打完；左侧聊天区会用角色人设调模型回你（没配 API 时用兜底台词）。想让 AI 滚蛋，就选「自己和自己打」：双方手牌明牌，全由你操控。</p>',
            '  <div class="cc-help-close"><button type="button" class="cc-btn primary" data-act="close-help">知道了</button></div>',
            '</div>'
        ]).join('');
    }

    /* ================= 游戏交互 ================= */
    function onHandCardClick(uid) {
        if (!state || state.phase !== 'playing' || !isHumanTurn()) return;
        var p = cur();
        var found = findHand(p, uid);
        if (!found) return;
        var card = found.card;
        if (ui.targeting) {
            // 换选另一张手牌：先取消当前指定
            clearSelection();
        }
        if (ui.selectedHandUid === uid) {
            clearSelection();
            updateGame();
            return;
        }
        var chk = canPlayCard(p, card);
        if (!chk.ok) { toast(chk.why, 'ri-error-warning-line'); return; }
        var te = cardTargetEffect(card.def);
        if (te && needsSelection(te.target)) {
            var allowed = getSelectionTargets(p, te.target);
            if (allowed.length) {
                ui.targeting = { handUid: uid, side: p.idx, targetType: te.target, allowed: allowed };
                ui.selectedHandUid = uid;
                ui.selectedAttackerUid = null;
                updateGame();
                return;
            }
        }
        ui.selectedHandUid = uid;
        playCard(p.idx, uid, null);
    }
    function onMinionClick(uid) {
        if (!state || state.phase !== 'playing' || !isHumanTurn()) return;
        var p = cur();
        var hit = findMinionByUid(uid);
        if (!hit) return;
        var ref = { kind: 'minion', uid: uid };
        if (ui.targeting) {
            if (refInList(ref, ui.targeting.allowed)) {
                var tid = ui.targeting.handUid;
                ui.targeting = null;
                playCard(p.idx, tid, ref);
            } else {
                toast('这个目标不合法', 'ri-error-warning-line');
            }
            return;
        }
        if (ui.selectedAttackerUid) {
            if (ui.selectedAttackerUid === uid) {
                clearSelection();
                updateGame();
                return;
            }
            if (hit.side === p.idx) {
                if (minionCanAttack(p, hit.minion)) {
                    ui.selectedAttackerUid = uid;
                    updateGame();
                } else {
                    toast(hit.minion.justPlayed ? '这个随从刚入场，下回合才能攻击（除非有冲锋）' : '这个随从本回合已经行动过了', 'ri-information-line');
                    clearSelection();
                    updateGame();
                }
                return;
            }
            attackWith(p.idx, ui.selectedAttackerUid, ref);
            return;
        }
        if (hit.side === p.idx) {
            if (minionCanAttack(p, hit.minion)) {
                ui.selectedAttackerUid = uid;
                ui.selectedHandUid = null;
                updateGame();
            } else {
                toast(hit.minion.justPlayed ? '这个随从刚入场，下回合才能攻击（除非有冲锋）' : '这个随从本回合已经行动过了', 'ri-information-line');
            }
        } else {
            toast('先点一下你这边可攻击的随从，再点敌方目标', 'ri-information-line');
        }
    }
    function onHeroClick(side) {
        if (!state || state.phase !== 'playing' || !isHumanTurn()) return;
        var p = cur();
        if (ui.targeting) {
            var ref = { kind: 'hero', side: side };
            if (refInList(ref, ui.targeting.allowed)) {
                var tid = ui.targeting.handUid;
                ui.targeting = null;
                playCard(p.idx, tid, ref);
            } else {
                toast('不能选择这个目标', 'ri-error-warning-line');
            }
            return;
        }
        if (ui.selectedAttackerUid && side !== p.idx) {
            attackWith(p.idx, ui.selectedAttackerUid, { kind: 'hero', side: side });
            return;
        }
    }
    function cancelSelection() {
        if (!state) return;
        clearSelection();
        if (activeView === 'game') updateGame();
    }
    function onUltClick(side) {
        if (!state || state.phase !== 'playing') return;
        side = parseInt(side, 10);
        if (side !== state.turnIdx || !isHumanTurn()) return;
        useUlt(side);
    }
    function onSurrender() {
        if (!state || state.phase !== 'playing' || ui.busy) return;
        // 认输确认统一走游戏内嵌确认框：不依赖挂在 <body> 上的全局对话框，
        // 避免全局对话框被其它脚本/层叠样式干扰时整个界面看起来「卡死」。
        openConfirm({
            kind: 'surrender',
            title: '认输 / 结束这一局？',
            message: '这一局会直接判对手获胜，比分照常计入当前比赛。',
            okText: '确认认输',
            cancelText: '再打一会儿'
        });
    }
    /* ================= 游戏内嵌确认框 ================= */
    function openConfirm(cfg) {
        if (!cfg) return;
        ui.confirm = {
            kind: cfg.kind || 'generic',
            title: cfg.title || '请确认',
            message: cfg.message || '',
            okText: cfg.okText || '确定',
            cancelText: cfg.cancelText || '取消'
        };
        renderConfirm();
    }
    function closeConfirm() {
        if (!ui.confirm) return;
        ui.confirm = null;
        renderConfirm();
    }
    function renderConfirm() {
        var el = document.getElementById('cc-confirm');
        if (!el) return;
        var c = ui.confirm;
        if (!c) {
            el.hidden = true;
            el.innerHTML = '';
            return;
        }
        el.hidden = false;
        el.innerHTML = tr('<div class="cc-confirm-box" role="alertdialog" aria-modal="true" aria-label="' + esc(c.title) + '">' +
            '<div class="cc-confirm-ic">' + (c.kind === 'surrender' ? '🏳' : '❓') + '</div>' +
            '<h2>' + esc(c.title) + '</h2>' +
            '<p>' + esc(c.message) + '</p>' +
            '<div class="cc-confirm-btns">' +
            '<button type="button" class="cc-btn" data-act="confirm-cancel">' + esc(c.cancelText) + '</button>' +
            '<button type="button" class="cc-btn danger" data-act="confirm-ok">' + esc(c.okText) + '</button>' +
            '</div></div>');
    }
    function acceptConfirm() {
        var c = ui.confirm;
        if (!c) return;
        var kind = c.kind;
        ui.confirm = null;
        renderConfirm();
        if (kind === 'surrender') {
            if (!state || state.phase !== 'playing' || ui.busy) return;
            ui.busy = true;
            try {
                runToken += 1;
                aiRunId += 1;
                ui.aiThinking = false;
                clearSelection();
                finishRound(1);
                renderGameSoft();
            } finally {
                ui.busy = false;
            }
        } else if (kind === 'discard') {
            clearSavedMatch();
            if (activeView === 'lobby') renderLobbyView();
        } else if (kind === 'delete-card') {
            var delId = c.refId || '';
            customCards = customCards.filter(function (x) { return x.id !== delId; });
            saveCustomCards();
            // 清理牌组中的引用
            var changed = false;
            userDecks.forEach(function (dk) {
                var before = dk.cards.length;
                dk.cards = dk.cards.filter(function (cid) { return cid !== delId; });
                if (dk.cards.length !== before) changed = true;
            });
            if (changed) saveDecks();
            rebuildCardIndex();
            rebuildDeckIndex();
            ui.workshop.draft = newCardDraft();
            ui.workshop.editingId = null;
            renderWorkshopView();
            toast('已删除自定义卡牌，并清理了牌组里的引用', 'ri-delete-bin-line');
        } else if (kind === 'delete-deck') {
            var did = c.refId || '';
            userDecks = userDecks.filter(function (d) { return d.id !== did; });
            saveDecks();
            rebuildDeckIndex();
            var ids = Object.keys(decksById);
            ui.decks.selectedDeckId = ids[0] || '';
            var prefs = loadPrefs();
            if (prefs.deckEditId === did) { prefs.deckEditId = ui.decks.selectedDeckId; savePrefs(prefs); }
            renderDeckBuilderView();
            toast('牌组已删除', 'ri-delete-bin-line');
        }
    }
    function rematch() {
        if (!state) return;
        ui.confirm = null;
        var cfg = deepCopy(state.config);
        startNewMatch(cfg);
    }
    function resumeSavedMatch() {
        var s = loadSavedMatch();
        if (!s) { toast('没有可以继续的对局', 'ri-information-line'); return; }
        runToken += 1;
        aiRunId += 1;
        ui.aiThinking = false;
        ui.chatBusy = false;
        chatSeq += 1;
        state = s;
        ui.confirm = null;
        ui.hoverDef = null;
        ui.hoverKey = '';
        ui.mobilePanel = '';
        clearSelection();
        activeView = 'game';
        gameShellBuilt = false;
        renderApp();
        if (state.phase === 'playing' && state.turnIdx === 1 && P(1).isAI) maybeRunAi();
    }
    function navigate(view) {
        ui.mobilePanel = '';
        ui.confirm = null;
        if (view === 'lobby') { initLobbyDraft(true); }
        if (view === 'decks') { ensureDeckDraft(); }
        if (view === 'workshop') { ensureWorkshopDraft(); }
        activeView = view;
        if (view === 'game' && state) gameShellBuilt = false;
        renderApp();
    }
    function toggleMobilePanel(panel) {
        ui.mobilePanel = (ui.mobilePanel === panel) ? '' : panel;
        var left = document.getElementById('cc-left');
        if (left) left.classList.toggle('open', ui.mobilePanel === 'chat');
        var right = document.getElementById('cc-right');
        if (right) right.classList.toggle('open', ui.mobilePanel === 'info');
    }
    function closeGame() {
        runToken += 1;
        aiRunId += 1;
        ui.aiThinking = false;
        chatSeq += 1;
        ui.chatBusy = false;
        ui.confirm = null;
        clearSelection();
        ui.helpOpen = false;
        ui.mobilePanel = '';
        if (els.root) els.root.classList.remove('show');
        document.body.classList.remove('cc-open');
        setTimeout(function () {
            if (els.root && els.root.isConnected) els.root.remove();
            root = null; els = {}; gameShellBuilt = false;
        }, 240);
    }

    /* ================= 事件（点击 / 输入 / 键盘 / 悬停） ================= */
    function onRootClick(e) {
        if (ui.confirm && e.target && e.target.closest && e.target.closest('#cc-confirm')) {
            var cbtn = e.target.closest('[data-act]');
            var cact = cbtn ? cbtn.getAttribute('data-act') : '';
            if (cact === 'confirm-ok') acceptConfirm();
            else if (cact === 'confirm-cancel' || e.target.id === 'cc-confirm') closeConfirm();
            return;
        }
        if (ui.confirm) closeConfirm();
        var actEl = e.target.closest('[data-act]');
        if (actEl) {
            var act = actEl.getAttribute('data-act');
            // --- 顶栏 / 通用 ---
            if (act === 'close') { closeGame(); return; }
            if (act === 'open-help') { ui.helpOpen = true; renderHelp(); return; }
            if (act === 'close-help') { ui.helpOpen = false; renderHelp(); return; }
            if (act === 'toggle-panel') { toggleMobilePanel(actEl.getAttribute('data-panel')); return; }
            if (act === 'nav-lobby') { navigate('lobby'); return; }
            if (act === 'nav-workshop') { navigate('workshop'); return; }
            if (act === 'nav-decks') { navigate('decks'); return; }
            if (act === 'nav-game') {
                if (state) { activeView = 'game'; gameShellBuilt = false; renderApp(); maybeRunAi(); }
                else navigate('lobby');
                return;
            }
            // --- 大厅 ---
            if (act === 'lobby-mode') {
                lobbyDraft.mode = actEl.getAttribute('data-mode') === 'self' ? 'self' : 'ai';
                renderLobbyView();
                return;
            }
            if (act === 'pick-char') {
                lobbyDraft.charId = actEl.getAttribute('data-id') || '';
                renderLobbyView();
                return;
            }
            if (act === 'lobby-random') {
                var chars = allCharacters();
                if (!chars.length) return;
                var pool = chars.filter(function (c) { return c.id !== lobbyDraft.charId; });
                var c = pick(pool.length ? pool : chars);
                lobbyDraft.charId = c.id;
                renderLobbyView();
                return;
            }
            if (act === 'lobby-matchmode') {
                lobbyDraft.matchMode = actEl.getAttribute('data-mode') || 'single';
                var cards = els.view.querySelectorAll('.cc-mode-card');
                for (var i = 0; i < cards.length; i++) {
                    cards[i].classList.toggle('on', cards[i].getAttribute('data-mode') === lobbyDraft.matchMode);
                }
                var row = document.getElementById('cc-score-mode-row');
                if (row) row.hidden = lobbyDraft.matchMode !== 'score';
                return;
            }
            if (act === 'lobby-start') { lobbyStart(); return; }
            if (act === 'lobby-resume') { resumeSavedMatch(); return; }
            if (act === 'lobby-discard') {
                openConfirm({
                    kind: 'discard',
                    title: '放弃上一场对局？',
                    message: '当前对局存档会被删除，无法恢复。',
                    okText: '放弃',
                    cancelText: '留着'
                });
                return;
            }
            // --- 对局 ---
            if (act === 'end-turn') {
                if (state && state.phase === 'playing' && isHumanTurn() && !ui.aiThinking) {
                    clearSelection();
                    endTurn();
                }
                return;
            }
            if (act === 'ult') { onUltClick(actEl.getAttribute('data-side')); return; }
            if (act === 'cancel-target') { cancelSelection(); return; }
            if (act === 'chat-send') { sendChatMessage(); return; }
            if (act === 'quick-chat') {
                var input = document.getElementById('cc-chat-input');
                if (input) { input.value = actEl.getAttribute('data-text') || ''; sendChatMessage(); }
                return;
            }
            if (act === 'next-round') { nextRound(); return; }
            if (act === 'rematch') { rematch(); return; }
            if (act === 'surrender') { onSurrender(); return; }
            // --- 卡牌工坊 ---
            if (act.indexOf('ws-') === 0) { handleWorkshopAction(act, actEl); return; }
            // --- 牌组 ---
            if (act.indexOf('deck-') === 0) { handleDeckAction(act, actEl); return; }
        }
        if (activeView !== 'game' || !state) return;
        // --- 战场点击 ---
        var handEl = e.target.closest('[data-hand-uid]');
        if (handEl) { onHandCardClick(handEl.getAttribute('data-hand-uid')); return; }
        var minionEl = e.target.closest('[data-minion-uid]');
        if (minionEl) { onMinionClick(minionEl.getAttribute('data-minion-uid')); return; }
        var heroEl = e.target.closest('[data-hero-side]');
        if (heroEl) { onHeroClick(parseInt(heroEl.getAttribute('data-hero-side'), 10)); return; }
        // 点空白处 / 面板外：取消选择 / 关闭移动端抽屉
        if (ui.mobilePanel && !e.target.closest('.cc-side')) {
            ui.mobilePanel = '';
            updateGame();
            return;
        }
        if ((ui.targeting || ui.selectedHandUid || ui.selectedAttackerUid) && e.target.closest('#cc-board-wrap')) {
            clearSelection();
            updateGame();
        }
    }
    function onRootInput(e) {
        var t = e.target;
        if (!t) return;
        if (t.id === 'cc-char-search') { filterLobbyChips(); return; }
        if (t.id === 'cc-ws-search') { filterWorkshopLib(); return; }
        if (t.id === 'cc-deck-search') { filterDeckLib(); return; }
        if (t.id === 'cc-target-score' && lobbyDraft) { lobbyDraft.targetScore = clampInt(t.value, 2, 9, 3); return; }
        if (t.id === 'cc-hero-hp' && lobbyDraft) { lobbyDraft.heroHp = clampInt(t.value, 10, 60, 30); return; }
        if (t.id === 'cc-hand-size' && lobbyDraft) { lobbyDraft.handSize = clampInt(t.value, 2, 8, 4); return; }
        if (t.id === 'cc-draw-per-turn' && lobbyDraft) { lobbyDraft.drawPerTurn = clampInt(t.value, 1, 3, 1); return; }
        if (t.hasAttribute && t.hasAttribute('data-ws-field')) {
            if (!ui.workshop.draft) return;
            var f = t.getAttribute('data-ws-field');
            ui.workshop.draft[f] = t.value;
            updateWorkshopPreview();
            return;
        }
        if (t.hasAttribute && t.hasAttribute('data-ws-eff')) {
            var idx = parseInt(t.getAttribute('data-ws-eff'), 10);
            var field = t.getAttribute('data-ws-eff-field');
            if (ui.workshop.draft && ui.workshop.draft.effects[idx]) {
                ui.workshop.draft.effects[idx][field] = t.value;
                updateWorkshopPreview();
            }
            return;
        }
        if (t.hasAttribute && t.hasAttribute('data-deck-field')) {
            var dk = currentDeck();
            if (!dk) return;
            dk[t.getAttribute('data-deck-field')] = t.value;
            if (t.getAttribute('data-deck-field') === 'name') {
                var h = els.view.querySelector('.cc-deck-list .cc-deck-item.on strong');
                if (h) h.textContent = tr(t.value || '未命名牌组');
            }
            saveDecks();
            return;
        }
    }
    function onRootChange(e) {
        var t = e.target;
        if (!t) return;
        var id = t.id;
        if (id === 'cc-ws-import-file') {
            var file = t.files && t.files[0];
            if (!file) return;
            var reader = new FileReader();
            reader.onload = function () { importCardsFromText(String(reader.result || '')); };
            reader.onerror = function () { toast('读取文件失败', 'ri-error-warning-line'); };
            reader.readAsText(file);
            t.value = '';
            return;
        }
        if (id === 'cc-hero-hp') lobbyDraft.heroHp = clampInt(t.value, 10, 60, 30);
        else if (id === 'cc-hand-size') lobbyDraft.handSize = clampInt(t.value, 2, 8, 4);
        else if (id === 'cc-draw-per-turn') lobbyDraft.drawPerTurn = clampInt(t.value, 1, 3, 1);
        else if (id === 'cc-target-score') lobbyDraft.targetScore = clampInt(t.value, 2, 9, 3);
        else if (id === 'cc-player-deck') lobbyDraft.playerDeckId = t.value;
        else if (id === 'cc-ai-deck') lobbyDraft.aiDeckId = t.value;
        else if (id === 'cc-player-ult') {
            lobbyDraft.playerUlt = ULTS[t.value] ? t.value : 'claw';
            var hint = document.getElementById('cc-lobby-ult-hint');
            if (hint) hint.textContent = tr(ultHintHTML());
        } else if (id === 'cc-ai-ult') {
            lobbyDraft.aiUlt = (t.value === 'auto' || ULTS[t.value]) ? t.value : 'auto';
            var hint2 = document.getElementById('cc-lobby-ult-hint');
            if (hint2) hint2.textContent = tr(ultHintHTML());
        }
        else if (t.hasAttribute && t.hasAttribute('data-ws-field')) {
            if (!ui.workshop.draft) return;
            var f = t.getAttribute('data-ws-field');
            ui.workshop.draft[f] = t.value;
            if (f === 'type' || f === 'color' || f === 'rarity') {
                if (f === 'type') normalizeWorkshopEffectsForType();
                renderWorkshopView();
            } else {
                updateWorkshopPreview();
            }
        }
        else if (t.hasAttribute && t.hasAttribute('data-ws-keyword')) {
            if (!ui.workshop.draft) return;
            var k = t.getAttribute('data-ws-keyword');
            var arr = ui.workshop.draft.keywords || (ui.workshop.draft.keywords = []);
            var di = arr.indexOf(k);
            if (t.checked) { if (di < 0) arr.push(k); } else if (di >= 0) arr.splice(di, 1);
            t.closest('.cc-kw-check') && t.closest('.cc-kw-check').classList.toggle('on', t.checked);
            updateWorkshopPreview();
        }
        else if (t.hasAttribute && t.hasAttribute('data-ws-eff')) {
            if (!ui.workshop.draft) return;
            var idx = parseInt(t.getAttribute('data-ws-eff'), 10);
            var field = t.getAttribute('data-ws-eff-field');
            var eff = ui.workshop.draft.effects[idx];
            if (!eff) return;
            eff[field] = t.value;
            if (field === 'op') {
                var allowed = OPS[eff.op].targets;
                if (allowed.indexOf(eff.target) < 0) eff.target = allowed[0];
                if (eff.op === 'destroy' || eff.op === 'draw' || eff.op === 'gainUlt' || eff.op === 'summon') {
                    // 数值默认值纠正
                    if (eff.op === 'destroy') { eff.a = 0; eff.b = 0; }
                }
                renderWorkshopView();
            } else if (field === 'trigger' || field === 'target') {
                updateWorkshopPreview();
            }
        }
        else if (id === 'cc-deck-color' || id === 'cc-deck-desc') {
            var dk = currentDeck();
            if (dk && id === 'cc-deck-desc') { dk.desc = t.value; saveDecks(); }
        }
    }
    function onRootKeydown(e) {
        if (e.key === 'Escape') {
            if (ui.confirm) { closeConfirm(); e.stopPropagation(); return; }
            if (ui.helpOpen) { ui.helpOpen = false; renderHelp(); e.stopPropagation(); return; }
            if (activeView === 'game' && (ui.targeting || ui.selectedHandUid || ui.selectedAttackerUid)) {
                clearSelection(); updateGame(); e.stopPropagation();
                return;
            }
            if (activeView === 'game' && ui.mobilePanel) { ui.mobilePanel = ''; updateGame(); return; }
        }
        if (e.key === 'Enter' && e.target && e.target.id === 'cc-chat-input') {
            e.preventDefault();
            sendChatMessage();
        }
    }
    function onRootMouseOver(e) {
        if (activeView !== 'game' || !state) return;
        var t = e.target;
        if (!t || !t.closest) return;
        var key = '', def = null;
        var he = t.closest('[data-hand-uid]');
        if (he) {
            var uid = he.getAttribute('data-hand-uid');
            var side = parseInt(he.getAttribute('data-hand-side'), 10) || 0;
            var p = P(side);
            var hit = p && p.hand.filter(function (h) { return h.uid === uid; })[0];
            if (hit) { def = hit.def; key = 'h:' + uid; }
        } else {
            var me = t.closest('[data-minion-uid]');
            if (me) {
                var muid = me.getAttribute('data-minion-uid');
                var mh = findMinionByUid(muid);
                if (mh) {
                    var m = mh.minion;
                    def = {
                        id: m.cardId, name: m.name, type: 'minion', cost: m.def.cost, atk: m.atk, hp: m.hp,
                        emoji: m.emoji, art: m.art, color: m.color, rarity: m.rarity,
                        keywords: m.keywords.slice(), effects: m.def.effects || [],
                        text: m.def.text || '', flavor: m.def.flavor || ''
                    };
                    if (m.shield && def.keywords.indexOf('shield') < 0) def.keywords.push('shield');
                    key = 'm:' + muid + ':' + m.atk + ':' + m.hp + ':' + (m.shield ? 1 : 0);
                }
            }
        }
        if (!key || ui.hoverKey === key) return;
        ui.hoverKey = key;
        ui.hoverDef = def;
        updateDetailPanel();
    }
    function refreshViewOnResize() { /* 响应式交给 CSS，无需 JS */ }

    /* ================= 卡牌工坊 ================= */
    var EMOJI_PRESETS = ['🐱', '🐾', '🧶', '📦', '🥫', '🌙', '⛩️', '🖤', '👑', '🐳', '😾', '🌿', '💥', '🔥', '🐟', '💗', '🎏', '⚡', '⚖️', '☁️', '🥷', '🩹', '🪙', '⚔️', '😴', '🍷', '🐈‍⬛', '🐟', '✨', '💢'];
    function newCardDraft() {
        return {
            id: '', name: '', type: 'minion', cost: 1, atk: 1, hp: 1,
            emoji: '🐱', art: '', color: 'pink', rarity: 'common',
            keywords: [], effects: [], text: '', flavor: ''
        };
    }
    function cardToDraft(c) {
        return {
            id: c.id || '', name: c.name || '', type: c.type === 'spell' ? 'spell' : 'minion',
            cost: c.cost == null ? 1 : c.cost, atk: c.atk == null ? 1 : c.atk, hp: c.hp == null ? 1 : c.hp,
            emoji: c.emoji || '', art: c.art || '', color: c.color || 'pink', rarity: c.rarity || 'common',
            keywords: (c.keywords || []).slice(), effects: deepCopy(c.effects || []),
            text: c.text || '', flavor: c.flavor || ''
        };
    }
    function ensureWorkshopDraft() {
        if (!ui.workshop.draft) {
            ui.workshop.draft = newCardDraft();
            ui.workshop.editingId = null;
        }
    }
    function normalizeDraftEffects(d, type) {
        return (Array.isArray(d.effects) ? d.effects : []).map(function (e) {
            var op = OPS[e.op] ? e.op : 'damage';
            var allowed = OPS[op].targets;
            var target = allowed.indexOf(e.target) >= 0 ? e.target : allowed[0];
            var trigger = type === 'spell' ? 'spell'
                : (['battlecry', 'deathrattle', 'startTurn', 'endTurn'].indexOf(e.trigger) >= 0 ? e.trigger : 'battlecry');
            return {
                trigger: trigger, op: op, target: target,
                a: parseInt(e.a, 10) || 0, b: parseInt(e.b, 10) || 0
            };
        });
    }
    function draftPreviewDef(d) {
        if (!d) return null;
        var type = d.type === 'spell' ? 'spell' : 'minion';
        var def = {
            id: d.id || 'preview',
            name: String(d.name == null ? '' : d.name).trim() || '未命名卡牌',
            type: type,
            cost: clampInt(d.cost, 0,10, 1),
            emoji: String(d.emoji == null ? '' : d.emoji).trim() || (type === 'spell' ? '✨' : '🐱'),
            art: String(d.art == null ? '' : d.art).trim(),
            color: COLORS[d.color] ? d.color : 'pink',
            rarity: RARITIES[d.rarity] ? d.rarity : 'common',
            keywords: type === 'minion' ? (Array.isArray(d.keywords) ? d.keywords.slice() : []) : [],
            effects: normalizeDraftEffects(d, type),
            text: String(d.text == null ? '' : d.text).trim(),
            flavor: String(d.flavor == null ? '' : d.flavor).trim()
        };
        if (type === 'minion') {
            def.atk = clampInt(d.atk, 0, 20, 1);
            def.hp = clampInt(d.hp, 1, 30, 1);
        } else {
            def.atk = 0; def.hp = 0;
        }
        return def;
    }
    function normalizeWorkshopEffectsForType() {
        var d = ui.workshop.draft;
        if (!d) return;
        if (d.type === 'spell') {
            d.keywords = [];
            (d.effects || []).forEach(function (e) { e.trigger = 'spell'; });
        } else {
            (d.effects || []).forEach(function (e) {
                if (!e.trigger || e.trigger === 'spell') e.trigger = 'battlecry';
            });
        }
    }
    function allCardsList() {
        return BUILTIN_CARDS.concat(customCards);
    }
    function workshopLibFilter(c, filter, q) {
        if (filter === 'minion' && c.type !== 'minion') return false;
        if (filter === 'spell' && c.type !== 'spell') return false;
        if (filter === 'custom' && !c.custom) return false;
        if (q && c.name.toLowerCase().indexOf(q) < 0) return false;
        return true;
    }
    function workshopTileHTML(c, editingId) {
        return '<div class="cc-lib-tile' + (editingId === c.id ? ' editing' : '') + '" data-act="ws-pick" data-id="' + esc(c.id) + '" data-type="' + c.type + '" data-custom="' + (c.custom ? 1 : 0) + '" data-name="' + esc(String(c.name).toLowerCase()) + '">' +
            '<div class="cc-hcard rar-' + (c.rarity || 'common') + '" style="' + cardColorStyle(c) + '">' + cardFaceInner(c) + '</div>' +
            '<span class="cc-tile-flag">' + (c.custom ? '自定义' : '内置') + '</span></div>';
    }
    function effectRowHTML(e, idx, type) {
        var op = OPS[e.op] || OPS.damage;
        var trigOpts = type === 'spell'
            ? '<option value="spell" selected>施放（法术）</option>'
            : ['battlecry', 'deathrattle', 'startTurn', 'endTurn'].map(function (k) {
                return '<option value="' + k + '"' + (e.trigger === k ? ' selected' : '') + '>' + TRIGGERS[k].label + '</option>';
            }).join('');
        var opOpts = OP_KEYS.map(function (k) {
            return '<option value="' + k + '"' + (e.op === k ? ' selected' : '') + '>' + OPS[k].label + '</option>';
        }).join('');
        var allowed = op.targets;
        var tgtOpts = allowed.map(function (k) {
            return '<option value="' + k + '"' + (e.target === k ? ' selected' : '') + '>' + TARGETS[k].label + '</option>';
        }).join('');
        var aDisabled = op.unitA ? '' : ' disabled';
        var bDisabled = op.unitB ? '' : ' disabled';
        return '<div class="cc-eff-row">' +
            '<select class="cc-select" data-ws-eff="' + idx + '" data-ws-eff-field="trigger" title="触发时机">' + trigOpts + '</select>' +
            '<select class="cc-select" data-ws-eff="' + idx + '" data-ws-eff-field="op" title="效果机制">' + opOpts + '</select>' +
            '<select class="cc-select" data-ws-eff="' + idx + '" data-ws-eff-field="target" title="效果目标">' + tgtOpts + '</select>' +
            '<input class="cc-input" type="number" min="0" max="30" data-ws-eff="' + idx + '" data-ws-eff-field="a" value="' + (e.a || 0) + '" placeholder="' + esc(op.unitA || '—') + '" title="' + esc(op.unitA || '无需数值') + '"' + aDisabled + '>' +
            '<input class="cc-input" type="number" min="0" max="30" data-ws-eff="' + idx + '" data-ws-eff-field="b" value="' + (e.b || 0) + '" placeholder="' + esc(op.unitB || '—') + '" title="' + esc(op.unitB || '无需数值') + '"' + bDisabled + '>' +
            '<button type="button" class="cc-eff-del" data-act="ws-del-effect" data-idx="' + idx + '" title="删除这条效果">✕</button>' +
            '</div>';
    }
    function previewBoxInner(pd, note) {
        var kwHtml = (pd.keywords || []).map(function (k) {
            return KEYWORDS[k] ? '<div><b>' + KEYWORDS[k].icon + ' ' + KEYWORDS[k].label + '</b>：' + esc(KEYWORDS[k].desc) + '</div>' : '';
        }).join('');
        return '<div class="cc-hcard cc-bigcard rar-' + (pd.rarity || 'common') + '" style="' + cardColorStyle(pd) + '">' + cardFaceInner(pd) + '</div>' +
            '<div class="cc-preview-note">' + esc(note || '') + '</div>' +
            '<div style="width:100%;">' +
            '<div class="cc-detail-name">' + esc(pd.name) + '</div>' +
            '<div class="cc-detail-meta">' +
            '<span class="cc-pill">' + (pd.type === 'spell' ? '法术' : '随从') + '</span>' +
            '<span class="cc-pill gold">' + pd.cost + ' 费</span>' +
            (pd.type === 'minion' ? '<span class="cc-pill">攻 ' + pd.atk + '</span><span class="cc-pill">血 ' + pd.hp + '</span>' : '') +
            '<span class="cc-pill">' + (RARITIES[pd.rarity] || RARITIES.common).label + '</span>' +
            '</div>' +
            '<p class="cc-detail-text">' + esc(cardText(pd)) + '</p>' +
            (String(pd.text || '').trim() ? '' : '<div class="cc-preview-note" style="text-align:left;">↑ 描述由效果自动生成；在左侧「自定义描述」里填写可覆盖它。</div>') +
            (pd.flavor ? '<div class="cc-detail-flavor">「' + esc(pd.flavor) + '」</div>' : '') +
            (kwHtml ? '<div class="cc-kw-list">' + kwHtml + '</div>' : '') +
            '</div>';
    }
    function updateWorkshopPreview() {
        var box = document.getElementById('cc-ws-preview');
        if (!box || !ui.workshop.draft) return;
        var pd = draftPreviewDef(ui.workshop.draft);
        box.innerHTML = tr(previewBoxInner(pd, ui.workshop.editingId ? '正在编辑自定义卡牌' : '新卡牌预览（尚未保存）'));
    }
    function renderWorkshopView() {
        ensureWorkshopDraft();
        var ws = ui.workshop;
        var type = ws.draft.type === 'spell' ? 'spell' : 'minion';
        var q = (ws.search || '').trim().toLowerCase();
        var lib = allCardsList().filter(function (c) { return workshopLibFilter(c, ws.filter, q); });
        if (!lib.length) lib = allCardsList().filter(function (c) { return workshopLibFilter(c, ws.filter, ''); });
        var tiles = lib.map(function (c) { return workshopTileHTML(c, ws.editingId); }).join('');
        if (!tiles) tiles = '<p class="cc-muted" style="grid-column:1/-1;">还没有卡牌，点「新建卡牌」做一张吧。</p>';
        var pd = draftPreviewDef(ws.draft);
        var d = ws.draft;
        var filters = [['all', '全部'], ['minion', '随从'], ['spell', '法术'], ['custom', '我的自定义']];
        var filterTabs = filters.map(function (f) {
            return '<button type="button" class="cc-tab' + (ws.filter === f[0] ? ' on' : '') + '" data-act="ws-filter" data-filter="' + f[0] + '">' + f[1] + '</button>';
        }).join('');
        var emojiBtns = EMOJI_PRESETS.slice(0, 20).map(function (em) {
            return '<button type="button" class="cc-emoji-btn" data-act="ws-emoji" data-emoji="' + esc(em) + '">' + em + '</button>';
        }).join('');
        var colorDots = COLOR_KEYS.map(function (k) {
            var c = COLORS[k];
            return '<button type="button" class="cc-color-dot' + (d.color === k ? ' on' : '') + '" data-act="ws-color" data-color="' + k + '" title="' + c.label + '" style="background:linear-gradient(150deg,' + c.c1 + ',' + c.c2 + ')"></button>';
        }).join('');
        var kwChecks = type === 'minion' ? KEYWORD_KEYS.map(function (k) {
            var on = (d.keywords || []).indexOf(k) >= 0;
            return '<label class="cc-kw-check' + (on ? ' on' : '') + '"><input type="checkbox" data-ws-keyword="' + k + '"' + (on ? ' checked' : '') + '>' + KEYWORDS[k].icon + ' ' + KEYWORDS[k].label + '</label>';
        }).join('') : '';
        var effs = d.effects || [];
        var effRows = effs.map(function (e, i) { return effectRowHTML(e, i, type); }).join('');
        if (!effs.length) effRows = '<div class="cc-eff-empty">还没有效果。随从可以加战吼 / 亡语，法术加上施放效果。</div>';
        var statFields = type === 'minion'
            ? '<div class="cc-form-grid">' +
              '<div><label class="cc-label">费用（0~10）</label><input class="cc-input" type="number" min="0" max="10" data-ws-field="cost" value="' + esc(d.cost) + '"></div>' +
              '<div><label class="cc-label">攻击（0~20）</label><input class="cc-input" type="number" min="0" max="20" data-ws-field="atk" value="' + esc(d.atk) + '"></div>' +
              '<div><label class="cc-label">生命（1~30）</label><input class="cc-input" type="number" min="1" max="30" data-ws-field="hp" value="' + esc(d.hp) + '"></div>' +
              '<div><label class="cc-label">稀有度</label><select class="cc-select" data-ws-field="rarity">' +
              Object.keys(RARITIES).map(function (k) { return '<option value="' + k + '"' + (d.rarity === k ? ' selected' : '') + '>' + RARITIES[k].label + '</option>'; }).join('') +
              '</select></div></div>'
            : '<div class="cc-form-grid">' +
              '<div><label class="cc-label">费用（0~10）</label><input class="cc-input" type="number" min="0" max="10" data-ws-field="cost" value="' + esc(d.cost) + '"></div>' +
              '<div><label class="cc-label">稀有度</label><select class="cc-select" data-ws-field="rarity">' +
              Object.keys(RARITIES).map(function (k) { return '<option value="' + k + '"' + (d.rarity === k ? ' selected' : '') + '>' + RARITIES[k].label + '</option>'; }).join('') +
              '</select></div></div>';
        var html = [
            '<div class="cc-subview"><div class="cc-sub-in">',
            '  <div class="cc-sub-head">',
            '    <h2>🎨 卡牌工坊</h2>',
            '    <span class="cc-sub-desc">自定义卡面（Emoji / 图片直链 / 配色 / 稀有度）、费用、攻血、关键词与效果机制。改完保存，就能在牌组编辑里加进卡组。</span>',
            '    <span style="flex:1 1 auto;"></span>',
            '    <button type="button" class="cc-btn primary" data-act="ws-new"><i class="ri-add-line"></i> 新建卡牌</button>',
            '    <button type="button" class="cc-btn" data-act="ws-export"><i class="ri-download-2-line"></i> 导出我的卡牌</button>',
            '    <button type="button" class="cc-btn" data-act="ws-import"><i class="ri-upload-2-line"></i> 导入 JSON</button>',
            '    <input type="file" id="cc-ws-import-file" accept=".json,application/json" hidden>',
            '  </div>',
            '  <div class="cc-ws-layout">',
            '    <div class="cc-card">',
            '      <div class="cc-filter-row">',
            '        <div class="cc-tabs">' + filterTabs + '</div>',
            '        <input class="cc-input" id="cc-ws-search" type="search" placeholder="搜索卡牌名…" value="' + esc(ws.search || '') + '" autocomplete="off">',
            '      </div>',
            '      <div class="cc-lib-grid" id="cc-ws-lib">' + tiles + '</div>',
            '    </div>',
            '    <div class="cc-card cc-ws-form">',
            '      <div class="cc-sec-title">✏️ ' + (ws.editingId ? '编辑自定义卡牌' : '制作新卡牌') + ' <small>左侧点内置卡可复制一份来改</small></div>',
            '      <div class="cc-field"><label class="cc-label">卡牌名称（最多 16 字）</label><input class="cc-input" type="text" maxlength="16" data-ws-field="name" value="' + esc(d.name) + '" placeholder="例如：猫猫大元帅"></div>',
            '      <div class="cc-field"><label class="cc-label">卡牌类型</label><select class="cc-select" data-ws-field="type">' +
            '<option value="minion"' + (type === 'minion' ? ' selected' : '') + '>随从（有攻击 / 生命，可带关键词）</option>' +
            '<option value="spell"' + (type === 'spell' ? ' selected' : '') + '>法术（一次性效果）</option></select></div>',
            statFields,
            '      <div class="cc-field">',
            '        <label class="cc-label">卡面表情（Emoji）</label>',
            '        <input class="cc-input" type="text" maxlength="8" data-ws-field="emoji" value="' + esc(d.emoji) + '" placeholder="输入一个表情，如 🐱">',
            '        <div class="cc-emoji-row">' + emojiBtns + '</div>',
            '      </div>',
            '      <div class="cc-field"><label class="cc-label">卡面图片直链（可选，填了会盖过表情）</label><input class="cc-input" type="url" data-ws-field="art" value="' + esc(d.art) + '" placeholder="https://…"></div>',
            '      <div class="cc-field"><label class="cc-label">卡面配色</label><div class="cc-color-row">' + colorDots + '</div></div>',
            type === 'minion' ? '      <div class="cc-field"><label class="cc-label">关键词</label><div class="cc-kw-checks">' + kwChecks + '</div></div>' : '',
            '      <div class="cc-field">',
            '        <label class="cc-label">效果机制（最多 4 条）</label>',
            effRows,
            '        <button type="button" class="cc-btn sm" data-act="ws-add-effect"' + (effs.length >= 4 ? ' disabled' : '') + '><i class="ri-add-line"></i> 添加效果</button>',
            '      </div>',
            '      <div class="cc-field"><label class="cc-label">自定义描述（留空则按效果自动生成）</label><textarea class="cc-textarea" data-ws-field="text" maxlength="140" placeholder="' + esc(autoCardText(pd) || '留空自动生成') + '">' + esc(d.text) + '</textarea></div>',
            '      <div class="cc-field"><label class="cc-label">风味文字（可选）</label><input class="cc-input" type="text" maxlength="80" data-ws-field="flavor" value="' + esc(d.flavor) + '" placeholder="一句吐槽或背景"></div>',
            '      <div class="cc-form-actions">',
            '        <button type="button" class="cc-btn primary" data-act="ws-save"><i class="ri-save-line"></i> 保存卡牌</button>',
            '        <button type="button" class="cc-btn" data-act="ws-save-as"><i class="ri-file-add-line"></i> 另存为新卡</button>',
            ws.editingId ? '<button type="button" class="cc-btn danger" data-act="ws-delete"><i class="ri-delete-bin-line"></i> 删除这张卡</button>' : '',
            '      </div>',
            '      <p class="cc-muted" style="margin-top:8px;">自定义卡牌保存在本机浏览器（localStorage）。删除自定义卡后，牌组里引用它的位置会被自动清理。</p>',
            '    </div>',
            '    <div class="cc-card cc-ws-preview-card"><div class="cc-sec-title">👀 实时预览</div><div class="cc-ws-preview" id="cc-ws-preview">' + previewBoxInner(pd, ws.editingId ? '正在编辑自定义卡牌' : '新卡牌预览（尚未保存）') + '</div></div>',
            '  </div>',
            '</div></div>'
        ].join('');
        els.view.innerHTML = tr(html);
        filterWorkshopLib();
    }
    function filterWorkshopLib() {
        var input = document.getElementById('cc-ws-search');
        var q = (input ? input.value : (ui.workshop.search || '')).trim().toLowerCase();
        ui.workshop.search = q;
        var lib = document.getElementById('cc-ws-lib');
        if (!lib) return;
        var tiles = lib.querySelectorAll('.cc-lib-tile');
        for (var i = 0; i < tiles.length; i++) {
            var t = tiles[i];
            var okType = true;
            if (ui.workshop.filter === 'minion') okType = t.getAttribute('data-type') === 'minion';
            else if (ui.workshop.filter === 'spell') okType = t.getAttribute('data-type') === 'spell';
            else if (ui.workshop.filter === 'custom') okType = t.getAttribute('data-custom') === '1';
            var nm = t.getAttribute('data-name') || '';
            t.style.display = (okType && (!q || nm.indexOf(q) >= 0)) ? '' : 'none';
        }
    }
    function exportJsonFile(filename, data) {
        try {
            var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url; a.download = filename;
            document.body.appendChild(a);
            a.click();
            setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.remove(); }, 300);
        } catch (e) { toast('导出失败', 'ri-error-warning-line'); }
    }
    function saveWorkshopCard(forceNew) {
        var ws = ui.workshop;
        var d = ws.draft;
        if (!d) return;
        var check = draftPreviewDef(d);
        var err = validateCardDraft(check);
        if (err) { toast(err, 'ri-error-warning-line'); return; }
        if (check.type === 'minion') {
            for (var i = 0; i < check.effects.length; i++) {
                var e = check.effects[i];
                if (e.op === 'damage' || e.op === 'heal') { if (e.a < 1) { toast('第 ' + (i + 1) + ' 条效果的数值至少为 1', 'ri-error-warning-line'); return; } }
            }
        }
        var id = (!forceNew && ws.editingId) ? ws.editingId : genUid('c');
        var card = sanitizeCard({
            id: id, name: check.name, type: check.type, cost: check.cost, atk: check.atk, hp: check.hp,
            emoji: check.emoji, art: check.art, color: check.color, rarity: check.rarity,
            keywords: check.keywords, effects: check.effects, text: check.text, flavor: check.flavor
        });
        card.custom = true;
        card.builtin = false;
        var idx = -1;
        for (var j = 0; j < customCards.length; j++) if (customCards[j].id === card.id) { idx = j; break; }
        if (idx >= 0) customCards[idx] = card; else customCards.push(card);
        saveCustomCards();
        rebuildCardIndex();
        ws.editingId = card.id;
        ws.draft = cardToDraft(card);
        renderWorkshopView();
        toast((forceNew || idx < 0 ? '已保存新卡牌「' : '已更新卡牌「') + card.name + '」', 'ri-check-line');
    }
    function handleWorkshopAction(act, el) {
        var ws = ui.workshop;
        if (!ws.draft) ws.draft = newCardDraft();
        if (act === 'ws-new') {
            ws.draft = newCardDraft();
            ws.editingId = null;
            renderWorkshopView();
            return;
        }
        if (act === 'ws-filter') {
            ws.filter = el.getAttribute('data-filter') || 'all';
            renderWorkshopView();
            return;
        }
        if (act === 'ws-pick') {
            var id = el.getAttribute('data-id');
            var c = cardsById[id];
            if (!c) return;
            if (c.builtin) {
                var copy = cardToDraft(c);
                copy.id = '';
                copy.name = (c.name + '·改').slice(0, 16);
                ws.draft = copy;
                ws.editingId = null;
                toast('已把内置卡复制到编辑器，改完点「保存卡牌」就会存成你的自定义卡', 'ri-file-copy-line');
            } else {
                ws.draft = cardToDraft(c);
                ws.editingId = c.id;
            }
            renderWorkshopView();
            return;
        }
        if (act === 'ws-add-effect') {
            if ((ws.draft.effects || []).length >= 4) { toast('一张牌最多 4 条效果', 'ri-information-line'); return; }
            ws.draft.effects = ws.draft.effects || [];
            ws.draft.effects.push({
                trigger: ws.draft.type === 'spell' ? 'spell' : 'battlecry',
                op: 'damage', target: 'anyEnemy', a: 2, b: 0
            });
            renderWorkshopView();
            return;
        }
        if (act === 'ws-del-effect') {
            var di = parseInt(el.getAttribute('data-idx'), 10);
            if (ws.draft.effects && ws.draft.effects[di]) {
                ws.draft.effects.splice(di, 1);
                renderWorkshopView();
            }
            return;
        }
        if (act === 'ws-emoji') {
            ws.draft.emoji = el.getAttribute('data-emoji') || '🐱';
            var inp = els.view.querySelector('[data-ws-field="emoji"]');
            if (inp) inp.value = ws.draft.emoji;
            updateWorkshopPreview();
            return;
        }
        if (act === 'ws-color') {
            ws.draft.color = el.getAttribute('data-color') || 'pink';
            renderWorkshopView();
            return;
        }
        if (act === 'ws-save') { saveWorkshopCard(false); return; }
        if (act === 'ws-save-as') {
            ws.editingId = null;
            saveWorkshopCard(true);
            return;
        }
        if (act === 'ws-delete') {
            if (!ws.editingId) return;
            ui.confirm = {
                kind: 'delete-card', refId: ws.editingId,
                title: '删除这张自定义卡牌？', message: '删除后所有牌组里引用它的位置也会一并移除，无法恢复。',
                okText: '删除', cancelText: '留着'
            };
            renderConfirm();
            return;
        }
        if (act === 'ws-import') {
            var fi = document.getElementById('cc-ws-import-file');
            if (fi) fi.click();
            return;
        }
        if (act === 'ws-export') {
            if (!customCards.length) { toast('还没有自定义卡牌可以导出', 'ri-information-line'); return; }
            exportJsonFile('catgirl-cards-custom-' + Date.now() + '.json', customCards);
            toast('已导出自定义卡牌 JSON', 'ri-download-2-line');
            return;
        }
    }
    function importCardsFromText(text) {
        var data;
        try { data = JSON.parse(text); } catch (e) { toast('JSON 解析失败，请检查文件内容', 'ri-error-warning-line'); return; }
        var list = Array.isArray(data) ? data : [data];
        var added = 0;
        list.forEach(function (raw) {
            if (!raw || typeof raw !== 'object') return;
            var s = sanitizeCard(raw);
            if (!s) return;
            // 避免覆盖内置卡或已有 id：冲突时换新 id
            if (cardsById[s.id] || s.id.indexOf('b_') === 0) s.id = genUid('c');
            s.custom = true;
            s.builtin = false;
            customCards.push(s);
            added += 1;
        });
        if (!added) { toast('没有识别到可导入的卡牌', 'ri-error-warning-line'); return; }
        saveCustomCards();
        rebuildCardIndex();
        renderWorkshopView();
        toast('成功导入 ' + added + ' 张自定义卡牌', 'ri-check-line');
    }

    /* ================= 牌组编辑 ================= */
    function ensureDeckDraft() {
        var prefs = loadPrefs();
        var ids = Object.keys(decksById);
        if (!ui.decks.selectedDeckId || !decksById[ui.decks.selectedDeckId]) {
            var pickId = '';
            if (prefs.deckEditId && decksById[prefs.deckEditId]) pickId = prefs.deckEditId;
            else if (prefs.playerDeckId && decksById[prefs.playerDeckId]) pickId = prefs.playerDeckId;
            else pickId = ids[0] || '';
            ui.decks.selectedDeckId = pickId;
        }
    }
    function currentDeck() {
        ensureDeckDraft();
        return decksById[ui.decks.selectedDeckId] || PRESET_DECKS[0] || null;
    }
    function deckCardCount(deck, cardId) {
        var n = 0;
        (deck.cards || []).forEach(function (c) { if (c === cardId) n++; });
        return n;
    }
    function compactCardHTML(c, deck, editable) {
        var count = deck ? deckCardCount(deck, c.id) : 0;
        return '<div class="cc-compact-card" data-type="' + c.type + '" data-custom="' + (c.custom ? 1 : 0) + '" data-name="' + esc(String(c.name).toLowerCase()) + '">' +
            '<div class="cc-hcard rar-' + (c.rarity || 'common') + '" style="' + cardColorStyle(c) + '">' + cardFaceInner(c) + '</div>' +
            '<div class="cc-count-ctl">' +
            '<button type="button" data-act="deck-remove" data-card="' + esc(c.id) + '" title="从牌组移除一张"' + (editable && count > 0 ? '' : ' disabled') + '>−</button>' +
            '<span>' + count + ' / ' + MAX_COPIES + '</span>' +
            '<button type="button" data-act="deck-add" data-card="' + esc(c.id) + '" title="加入牌组"' + (editable && count < MAX_COPIES ? '' : ' disabled') + '>+</button>' +
            '</div></div>';
    }
    function curveHTML(deck) {
        var buckets = [0, 0, 0, 0, 0, 0, 0, 0]; // 0,1,2,3,4,5,6,7+
        (deck.cards || []).forEach(function (cid) {
            var c = cardsById[cid];
            if (!c) return;
            var b = Math.min(7, Math.max(0, c.cost | 0));
            buckets[b] += 1;
        });
        var max = Math.max.apply(null, buckets.concat([1]));
        return '<div class="cc-curve">' + buckets.map(function (n, i) {
            var h = n ? Math.max(4, Math.round(n / max * 46)) : 2;
            return '<div title="' + i + (i === 7 ? '+' : '') + ' 费 · ' + n + ' 张"><em style="font-style:normal;color:#9aa1b8;">' + (n || '') + '</em><i style="height:' + h + 'px"></i><span>' + i + (i === 7 ? '+' : '') + '</span></div>';
        }).join('') + '</div>';
    }
    function renderDeckBuilderView() {
        ensureDeckDraft();
        var ds = ui.decks;
        var deck = currentDeck();
        if (!deck) { els.view.innerHTML = tr('<div class="cc-subview"><div class="cc-sub-in"><p class="cc-muted">没有牌组。</p></div></div>'); return; }
        var editable = !deck.preset;
        var lib = allCardsList();
        var q = (ds.search || '').trim().toLowerCase();
        // 列表
        var deckItems = Object.keys(decksById).map(function (id) {
            var d = decksById[id];
            var valid = d.cards.length >= MIN_DECK && d.cards.length <= MAX_DECK;
            return '<button type="button" class="cc-deck-item' + (id === ds.selectedDeckId ? ' on' : '') + '" data-act="deck-select" data-id="' + esc(id) + '">' +
                '<strong>' + esc(d.name) + ' <span class="cc-pill' + (d.preset ? '' : ' pink') + '">' + (d.preset ? '预设' : '我的') + '</span></strong>' +
                '<small>' + d.cards.length + ' 张' + (valid ? '' : ' · 需 ' + MIN_DECK + '~' + MAX_DECK + ' 张') + '</small></button>';
        }).join('');
        var filters = [['all', '全部'], ['minion', '随从'], ['spell', '法术'], ['custom', '我的卡']];
        var filterTabs = filters.map(function (f) {
            return '<button type="button" class="cc-tab' + (ds.filter === f[0] ? ' on' : '') + '" data-act="deck-filter" data-filter="' + f[0] + '">' + f[1] + '</button>';
        }).join('');
        var libCards = lib.filter(function (c) {
            if (ds.filter === 'minion' && c.type !== 'minion') return false;
            if (ds.filter === 'spell' && c.type !== 'spell') return false;
            if (ds.filter === 'custom' && !c.custom) return false;
            return !q || c.name.toLowerCase().indexOf(q) >= 0;
        }).map(function (c) { return compactCardHTML(c, deck, editable); }).join('');
        if (!libCards) libCards = '<p class="cc-muted">没有匹配的卡牌。</p>';
        // 牌组内卡牌清单（按费用排序）
        var counts = {};
        (deck.cards || []).forEach(function (cid) { counts[cid] = (counts[cid] || 0) + 1; });
        var rows = Object.keys(counts).map(function (cid) {
            var c = cardsById[cid];
            if (!c) return '';
            return '<div class="cc-deck-card-row">' +
                '<em>' + c.cost + '费</em><span>' + esc(c.name) + '</span><em>×' + counts[cid] + '</em>' +
                (editable ? '<button type="button" data-act="deck-remove" data-card="' + esc(cid) + '" title="移除一张">✕</button>' : '') +
                '</div>';
        }).join('') || '<div class="cc-muted">牌组还是空的，从中间卡池点「+」加牌。</div>';
        var count = deck.cards.length;
        var status = count < MIN_DECK ? ('还需要至少 ' + (MIN_DECK - count) + ' 张才能开打（建议 ' + MIN_DECK + '~' + MAX_DECK + ' 张）')
            : (count > MAX_DECK ? ('超出上限 ' + (count - MAX_DECK) + ' 张，请删掉一些') : ('牌组可用 · ' + count + ' / ' + MAX_DECK + ' 张'));
        var html = [
            '<div class="cc-subview"><div class="cc-sub-in">',
            '  <div class="cc-sub-head">',
            '    <h2>🃏 牌组编辑</h2>',
            '    <span class="cc-sub-desc">每张卡最多 ' + MAX_COPIES + ' 张，牌组 ' + MIN_DECK + '~' + MAX_DECK + ' 张。预设牌组是只读的，点「复制当前牌组」就能改成自己的。</span>',
            '  </div>',
            '  <div class="cc-row">',
            '    <button type="button" class="cc-btn primary" data-act="deck-new"><i class="ri-add-line"></i> 新建牌组</button>',
            '    <button type="button" class="cc-btn" data-act="deck-copy"><i class="ri-file-copy-line"></i> 复制当前牌组</button>',
            editable ? '<button type="button" class="cc-btn danger" data-act="deck-delete"><i class="ri-delete-bin-line"></i> 删除当前牌组</button>' : '',
            '    <button type="button" class="cc-btn" data-act="deck-set-active"><i class="ri-star-line"></i> 设为大厅默认牌组</button>',
            '  </div>',
            '  <div class="cc-deck-layout">',
            '    <div class="cc-card"><div class="cc-sec-title">📚 全部牌组</div><div class="cc-deck-list">' + deckItems + '</div></div>',
            '    <div class="cc-card">',
            '      <div class="cc-filter-row"><div class="cc-tabs">' + filterTabs + '</div>' +
            '<input class="cc-input" id="cc-deck-search" type="search" placeholder="搜索卡牌名…" value="' + esc(ds.search || '') + '" autocomplete="off"></div>',
            (editable ? '' : '<p class="cc-muted" style="margin:0 0 8px;color:#ffd9a6;">当前是预设牌组（只读）。点上方「复制当前牌组」后就可以增删卡牌。</p>'),
            '<div class="cc-lib-compact" id="cc-deck-lib">' + libCards + '</div>',
            '    </div>',
            '    <div class="cc-deck-summary">',
            '      <h4>当前牌组</h4>',
            '      <div><label class="cc-label">牌组名</label><input class="cc-input" type="text" maxlength="16" data-deck-field="name" value="' + esc(deck.name) + '"' + (editable ? '' : ' disabled') + '></div>',
            '      <div><label class="cc-label">简介</label><input class="cc-input" type="text" maxlength="60" data-deck-field="desc" value="' + esc(deck.desc || '') + '"' + (editable ? '' : ' disabled') + ' placeholder="一句话说明"></div>',
            '      <div class="cc-muted" style="color:' + (count >= MIN_DECK && count <= MAX_DECK ? '#8fe3b0' : '#ffd9a6') + ';">' + esc(status) + '</div>',
            curveHTML(deck),
            '      <div class="cc-deck-cards">' + rows + '</div>',
            '    </div>',
            '  </div>',
            '</div></div>'
        ].join('');
        els.view.innerHTML = tr(html);
    }
    function renderDeckKeepScroll() {
        var sc = els.view.querySelector('.cc-subview');
        var top = sc ? sc.scrollTop : 0;
        renderDeckBuilderView();
        var sc2 = els.view.querySelector('.cc-subview');
        if (sc2) sc2.scrollTop = top;
    }
    function filterDeckLib() {
        var input = document.getElementById('cc-deck-search');
        var q = (input ? input.value : (ui.decks.search || '')).trim().toLowerCase();
        ui.decks.search = q;
        var lib = document.getElementById('cc-deck-lib');
        if (!lib) return;
        var tiles = lib.querySelectorAll('.cc-compact-card');
        for (var i = 0; i < tiles.length; i++) {
            var t = tiles[i];
            var okType = true;
            if (ui.decks.filter === 'minion') okType = t.getAttribute('data-type') === 'minion';
            else if (ui.decks.filter === 'spell') okType = t.getAttribute('data-type') === 'spell';
            else if (ui.decks.filter === 'custom') okType = t.getAttribute('data-custom') === '1';
            var nm = t.getAttribute('data-name') || '';
            t.style.display = (okType && (!q || nm.indexOf(q) >= 0)) ? '' : 'none';
        }
    }
    function handleDeckAction(act, el) {
        ensureDeckDraft();
        var deck = currentDeck();
        if (!deck) return;
        var prefs = loadPrefs();
        if (act === 'deck-select') {
            ui.decks.selectedDeckId = el.getAttribute('data-id') || '';
            prefs.deckEditId = ui.decks.selectedDeckId;
            savePrefs(prefs);
            renderDeckBuilderView();
            return;
        }
        if (act === 'deck-new') {
            var nd = { id: genUid('deck'), name: '我的牌组 ' + (userDecks.length + 1), desc: '', color: 'cyan', cards: [], preset: false };
            userDecks.push(nd);
            saveDecks();
            rebuildDeckIndex();
            ui.decks.selectedDeckId = nd.id;
            prefs.deckEditId = nd.id;
            savePrefs(prefs);
            renderDeckBuilderView();
            return;
        }
        if (act === 'deck-copy') {
            var cd = {
                id: genUid('deck'),
                name: (deck.name + ' 副本').slice(0, 16),
                desc: deck.desc || '',
                color: deck.color || 'cyan',
                cards: (deck.cards || []).slice(),
                preset: false
            };
            userDecks.push(cd);
            saveDecks();
            rebuildDeckIndex();
            ui.decks.selectedDeckId = cd.id;
            prefs.deckEditId = cd.id;
            savePrefs(prefs);
            renderDeckBuilderView();
            toast('已复制为可编辑牌组「' + cd.name + '」', 'ri-file-copy-line');
            return;
        }
        if (act === 'deck-delete') {
            if (deck.preset) return;
            ui.confirm = {
                kind: 'delete-deck', refId: deck.id,
                title: '删除牌组「' + deck.name + '」？', message: '只会删除这套牌组，不会删除卡牌本身，也无法恢复。',
                okText: '删除', cancelText: '留着'
            };
            renderConfirm();
            return;
        }
        if (act === 'deck-filter') {
            ui.decks.filter = el.getAttribute('data-filter') || 'all';
            renderDeckKeepScroll();
            return;
        }
        if (act === 'deck-add') {
            if (deck.preset) { toast('预设牌组只读，先点「复制当前牌组」再编辑', 'ri-information-line'); return; }
            var cid = el.getAttribute('data-card');
            if (!cardsById[cid]) return;
            if (deck.cards.length >= MAX_DECK) { toast('牌组最多 ' + MAX_DECK + ' 张', 'ri-error-warning-line'); return; }
            if (deckCardCount(deck, cid) >= MAX_COPIES) { toast('每张卡最多带 ' + MAX_COPIES + ' 张', 'ri-error-warning-line'); return; }
            deck.cards.push(cid);
            saveDecks();
            renderDeckKeepScroll();
            return;
        }
        if (act === 'deck-remove') {
            if (deck.preset) { toast('预设牌组只读，先点「复制当前牌组」再编辑', 'ri-information-line'); return; }
            var rid = el.getAttribute('data-card');
            var ri = deck.cards.lastIndexOf(rid);
            if (ri >= 0) {
                deck.cards.splice(ri, 1);
                saveDecks();
                renderDeckKeepScroll();
            }
            return;
        }
        if (act === 'deck-set-active') {
            prefs.playerDeckId = deck.id;
            savePrefs(prefs);
            toast('已把「' + deck.name + '」设为大厅默认的我的牌组', 'ri-star-line');
            return;
        }
    }

    /* ================= 入口绑定 ================= */
    function open() {
        injectStyle();
        loadLibrary();
        var modal = document.getElementById('ai-settings-modal');
        if (modal) modal.classList.remove('show');
        ui.helpOpen = false;
        ui.mobilePanel = '';
        ui.confirm = null;
        ui.chatBusy = false;
        chatSeq += 1;
        clearSelection();
        var saved = loadSavedMatch();
        if (saved) {
            resumeSavedMatch();
            return;
        }
        activeView = 'lobby';
        initLobbyDraft(false);
        renderApp();
    }
    function bindEntry() {
        var btn = document.getElementById('open-catcards-btn');
        if (!btn || btn.dataset.ccBound === '1') return;
        btn.dataset.ccBound = '1';
        btn.addEventListener('click', function () { open(); });
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindEntry);
    } else {
        bindEntry();
    }
    setTimeout(bindEntry, 1200);
    setTimeout(bindEntry, 3000);

    // 右键取消目标选择 / 结束选择，避免干扰其他场景
    document.addEventListener('contextmenu', function (e) {
        if (activeView !== 'game' || !state || !root || !root.classList.contains('show')) return;
        if (ui.targeting || ui.selectedHandUid || ui.selectedAttackerUid) {
            e.preventDefault();
            clearSelection();
            updateGame();
        }
    });

    // 主站切换语言时，若猫娘牌正开着，整块重新渲染一遍（中文原文重新过 tr()）
    try {
        window.addEventListener('sitelangchange', function () {
            if (!root || !root.isConnected || !root.classList.contains('show')) return;
            gameShellBuilt = false;
            renderApp();
        });
    } catch (e) { }

    // 初始化卡牌库索引（后续 open() 也会重新读取一次，防止其他标签页改了 localStorage）
    try { loadLibrary(); } catch (e) { }

    window.CatgirlCards = {
        open: open,
        close: closeGame,
        isRunning: function () { return Boolean(state && state.phase === 'playing'); },
        clearSave: clearSavedMatch
    };
})();
