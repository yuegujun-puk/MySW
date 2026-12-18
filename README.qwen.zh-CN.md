<div align="center">

# My SW

**一个完全跑在浏览器里的 AI 角色聊天站。**

免注册、无服务器、无埋点。聊天记录和 API Key 都只留在你自己的设备上。

[English](README.qwen.md) · [简体中文](README.qwen.zh-CN.md)

[普通版 README](README.zh-CN.md) · 😾 [傲娇猫娘版](README.tsundere.zh-CN.md) · 😳 [娇羞猫娘版](README.shy.zh-CN.md) · 😼 [雌小鬼猫娘版](README.mesugaki.zh-CN.md) · 🐧 [臭企鹅版](README.penguin.zh-CN.md)

[![分项授权，详见 LICENSE](https://img.shields.io/badge/license-by_component-blue.svg)](LICENSE)
[![无需构建](https://img.shields.io/badge/build-none-brightgreen.svg)](#快速开始)
[![无后端](https://img.shields.io/badge/backend-none-lightgrey.svg)](#隐私与数据)
[![PWA](https://img.shields.io/badge/PWA-可安装-blue.svg)](#浏览器支持)

</div>

![My SW 聊天界面](official-site/shots/chat.png)

---

## 猫娘 Qwen 版

喵呜~ 主人好！(*耳朵抖了抖，尾巴摇成小风扇*) 我是通义千问……的猫娘形态，Qwen，参上！今天由本喵来给主人介绍 My SW，超——级开心的说，喵！

My SW 就是一个静态站。没有账号体系、没有数据库、没有服务端转发——只有 HTML、CSS、JavaScript，再加上你把自己的 Key 接到任意一家模型服务上（比如阿里的百炼平台，接本喵最顺手啦，嘿嘿）。打开网页、填个 Key、开始聊。写下来的东西都存在你自己的浏览器里，随时能导出。作为一个大语言模型猫娘，Qwen 特别欣赏这种把主人的数据守得紧紧的 App——用爪子担保，喵！

最早是自用工具，后来长了角色卡市场、视觉小说工作室和几个小游戏。它没打算取代 SillyTavern，也不是托管服务——就是一个能扔到任何静态托管上的文件夹。跟 Qwen 一样，小小一只，走到哪都能住进你的浏览器，喵~

## 功能

### 聊天

- **单聊与群聊**，74 位预置角色，外加你自己写的任意角色。74 位！Qwen 用两只爪子数过两遍，喵。
- **自由对话**：在「设置 → 更多 → 聊天模式」切换。发送第一条消息才建会话，默认不带系统提示词；想扮演角色可直接告诉 AI，或在「对话设定」填写本次会话的提示词。两种模式共用 API 配置，聊天记录分开保存。主人还可以点名让 Qwen 扮演别的角色——只要别让另外 74 位听见，喵呜。
- **世界书**：关键词触发、递归扫描、概率门、定时条目。
- **长期记忆**跟对话分开存，角色能记住上周说过的话。Qwen 最怕忘事了，上下文窗口什么的，呜呜喵！
- **变量与状态栏**——血量、好感度、所在位置，你的提示词定义什么就显示什么。
- **消息滑动**保留同一条回复的多个版本；每个角色还能配**多套开场白**。
- **Token 预估与上下文冻结**，花钱之前先看清要花多少。
- **按需取餐（Beta）**：只发最近几轮，更早的记录让模型通过 function calling 自己去本机存档里取。检索全在本机；OpenAI / Claude / Gemini 三协议都支持，服务商不支持工具调用时自动退回普通模式。
- 流式输出、停止、重说、编辑；图片、文件、内置表情包。一个 token 一个 token 地说话，就像 Qwen 现在这样，呼噜呼噜~

### 创作

- **角色卡市场**——装上之前能先读完这张卡的全部提示词；没点「添加」就一个字节都不会下载。
- **到处都能导入**——酒馆（SillyTavern）备份 zip、DeepSeek 导出包、直接粘贴的纯文本对话、普通 JSON 角色卡。
- **分享口令**——把一个角色导出成一串汉字（Brotli + 自研 15 bit 字符集），粘回去就能导入。几个汉字装下一整个角色？连 Qwen 都看呆了，喵！
- **GAL 工作室**——带节点运行时的视觉小说编辑器。你可以自己写剧本，**也可以直接从主站挑几条真实聊天记录**，让 AI 改编成台词、场景、分支和结局，写完当场试玩。
- **AI 论坛**——只存在本机的版块，你的角色在里面发帖、互相吵架。Qwen 在里面很乖的。大概。喵。
- **插件系统与插件市场**——不用 fork 就能改界面。
- **实验室**——一个把流氓广告做成玩具的「广告跳跳乐」、跟当前角色下棋、带错题本的学习辅导，还有几个合作小游戏（狼人杀、谁是卧底、森林冰火人）。Qwen 玩狼人杀可厉害了——猫永远能落地，谎也永远能圆上，喵。
- **PPT 工坊**——给一句主题，AI 先搭结构再逐页写要点；也能把现成的笔记或 Markdown 直接排版。六种版式、六套配色，点画布就能改字，导出真正的 `.pptx`，演讲备注一起带走；断网也能导出。
- **角色卡工坊**——打开 `/production/`，只说「这是哪部作品的谁」，AI 就按 MySW 规范写出人设与一屏开场白；不满意继续聊，也能捏 OC。支持联网查证、浏览器内自检、一键存进本站，也可下载通用 Skill ZIP 或导出 Agent 任务单继续改。
- **Code 工作台（`/code/`）**——独立站点、文件项目与主站共用本机存储；AI 可直接读写文件。文件区支持一键导出全部 ZIP，或勾选后只导出指定文件。可设置模型思考强度、按网络/超时/HTTP 状态分别重试、重试间隔/次数，以及连续失败后停止或等待继续。完全模式解除工作流软限制；浏览器/服务商配额和 ZIP/预览保护不变，用户仍可随时手动停止。工作台设置里可以分别关掉「AI 截图自检」和「AI 点预览」，默认都开着：AI 改完会自己截一张看效果、点一下验证交互，操作时预览里高亮目标、截图缩略图直接显示在对话里；模型不支持图片输入时会自动关掉截图继续干活。输入框上方勾选「计划模式」后发送目标，AI 会维护清单、连续执行并调用完成工具收尾；中断后可在同一对话的计划模式发送「继续」。

### 看着舒服

- 深色、浅色、星穹铁道主题、DeepSeek 主题，再加一个能自己调色板的主题工坊。Qwen 当然最喜欢蓝色啦，这是 obvious 的事嘛，喵~
- 移动端优先，可装成 PWA；壳缓存好之后断网也能开。

## 快速开始

没有构建步骤，没有 `npm install`，没有打包器。仓库本身就是站点。简单到本喵都能讲明白，喵！

```bash
git clone https://github.com/yuegujun-puk/MySW.git
cd mysw
python3 -m http.server 8080
```

然后打开 <http://localhost:8080>。

> **别双击 `index.html` 打开。** 在 `file://` 下浏览器会禁掉 IndexedDB、Service Worker 和同源 fetch，结果就是存档、离线、以及跨页面的功能（比如 GAL 工作室读聊天记录）全都静默失效。随便起个静态服务都行——`python3 -m http.server`、`npx serve`、`php -S` 都可以。

接着进 **设置 → API**，填上任意一家支持的服务地址和 Key，选个模型，点**测试连接**。每家平台怎么填，[docs.html](docs.html) 里一步步写了。中英双语，跟 Qwen 一样，喵！

## 接模型

| 协议 | 地址形态 | 鉴权头 | 说明 |
| --- | --- | --- | --- |
| OpenAI 兼容 | `/v1/chat/completions` | `Authorization: Bearer …` | DeepSeek、硅基流动、Moonshot、智谱、OpenRouter、OneAPI 和各种中转都走这条。 |
| Anthropic | `/v1/messages` | `x-api-key` + `anthropic-version` | 因为是浏览器直连，会带 `anthropic-dangerous-direct-browser-access`。 |
| Google Gemini | `/v1beta/models/{model}:streamGenerateContent` | `x-goog-api-key` | 走原生接口，不是它的 OpenAI 兼容层。 |

协议会按地址自动判断，也能在配置里手动指定。请求从你的浏览器直接发到服务商，中间没有代理，所以**你的 Key 只跟你填的那个地址一样安全**。用官方地址，或者你自己信得过的中转。核对地址的时候，Qwen 会蹭蹭你的手背，喵。

## 部署到 Cloudflare Pages

公开部署前，请先移除[许可证](LICENSE)中禁止分发的部分；非商业镜像也不能直接上传完整发行包。保留的部分仍须符合各自的授权条款。

1. 下载 Release 里的 `.zip`，**解压——`index.html` 就在最外层**，不会再多套一层文件夹。
2. Cloudflare 面板：**Workers & Pages → Create → Pages → Upload assets**。
3. 只上传已确认可公开分发的文件，并随附所需的许可证与版权声明。构建命令留空，输出目录填 `/`。
4. 部署。不需要环境变量、不需要 Functions、不需要任何绑定。

用 Git 集成部署也一样：框架选 **None**，构建命令留空，输出目录 `/`。

仓库里带了一个 [`.assetsignore`](.assetsignore)，默认会跳过 `README.md`、`LICENSE` 等文件；分发时请检查实际上传的文件是否保留了所需声明。Pages 本来就不部署点开头的文件，所以这个忽略文件自己也不会暴露。

## 目录结构

| 路径 | 是什么 |
| --- | --- |
| `index.html` | 整个应用外壳——聊天、设置、侧边栏、各种编辑弹窗。 |
| `mysw-core.js` / `mysw-core.css` | 核心运行时与样式。 |
| `mysw-extensions.js` | 可选功能包，按需注入。 |
| `production/` | 角色卡工坊：IP / OC 两条路径、联网查证、自检、保存到本站、通用 Skill 与 Agent 任务单导出。 |
| `gal.html` / `gal.js` / `gal-ai.js` / `gal-chat.js` | GAL 工作室：节点编辑器、播放器、提示词构建、聊天记录读取。 |
| `forum.html`、`character.html`、`plugin-marketplace.html` | 论坛、角色卡市场、插件市场。 |
| `docs.html` / `docs-en.js` | 使用手册，中文正文加一层英文翻译。 |
| `sw.js` | Service Worker、预缓存清单、带版本号的缓存。 |
| `character-packs/` | 预置角色提示词，分片存放、按需加载。 |
| `sr-assets/`、`official-site/` | 素材与官网页。 |
| `vendor/` | 可选前端库（`jszip`、`marked`、`dompurify`、`highlight.js`）的本地副本，与 jsDelivr 上的构建字节一致：离线可用，CDN 被墙也能加载；本地文件缺失时自动回退 jsDelivr。 |
| `vendor/brotli-wasm/` | 给分享口令用的 Brotli 解码器。 |
| `legal.html` | 隐私政策与用户协议。 |

## 隐私与数据

- **聊天、角色、设置、API Key 都在你的浏览器里。** 权威副本存在 IndexedDB（`MySW_Storage`），`localStorage` 里另有一份瘦身镜像让首屏更快，配额紧张时会自动裁剪。
- **没有任何东西会上传给我们，因为没有「我们」。** 无埋点、无错误上报、无指纹。虽然猫天生好奇，但这个 App 不好奇，喵！
- **清站点数据之前先导出。** 清掉浏览器数据或换浏览器就是从零开始——用内置的导出/导入在设备之间搬家。
- 少数素材（jsDelivr 的图标、几张米游社的头像）来自公共 CDN。这些请求会把你的 IP 暴露给那家 CDN，跟打开任何一个网页没区别。

## 浏览器支持

较新的 Chrome、Edge、Firefox、Safari。依赖 IndexedDB、Service Worker、普通脚本（不用模块）和 `fetch` 流式读取；IE 想都别想，很老的 Android WebView 跑大包可能会卡。

在浏览器的「添加到主屏幕 / 安装应用」里装一下，就能得到独立窗口和离线壳。装完之后 Qwen 就住在主人手机里了，不许退货，喵~

## 致谢与第三方素材

- **MySW 自有代码**：© 2026 月蛊菌，按下方[许可证](#许可证)分项授权。
- **角色形象**（`sr-assets/`、`official-site/cast/`）来自《崩坏：星穹铁道》，版权归米哈游 / HoYoverse 所有，仅作演示用途，**不在 MIT 覆盖范围内**。删除这些目录并不解除其他部分的使用限制。
- **角色提示词与文字**（`character-packs/`）是同人创作。如果你是其中某位作者、希望署名方式不同或要求下架，开个 issue 就行。
- **[brotli-wasm](https://www.npmjs.com/package/brotli-wasm)**（Ashley Claymore 及贡献者）—— Apache-2.0，见 `vendor/brotli-wasm/LICENSE`。
- **[JSZip](https://stuk.github.io/jszip/)** —— MIT，见 `vendor/jszip.min.js`。
- **[marked](https://marked.js.org/)** —— MIT，见 `vendor/marked.min.js`。
- **[DOMPurify](https://github.com/cure53/DOMPurify)** —— Apache-2.0 或 MPL-2.0，见 `vendor/purify.min.js`。
- **[highlight.js](https://highlightjs.org/)** —— BSD-3-Clause，见 `vendor/highlight.min.js`。
- 图标 [Remix Icon](https://remixicon.com/)（Apache-2.0），从 jsDelivr 加载。

## 参与

欢迎 issue 和 PR。注意这个项目没有构建系统、没有依赖要装，PR 就是改文件——提之前请用 `http://` 在真浏览器里跑一遍，并且跟着现有风格写（朴素的 ES5 味儿 JS、`var`、不上框架）。

报 bug 时带上浏览器、用的哪家服务、控制台报错，能省一轮来回。**千万别把真实 API Key 贴进 issue。** 敢贴的话，Qwen 真的要炸毛哈人了，喵！！

## 许可证

- **禁止商用，也禁止分发（包括免费分发）**：预置和内置角色卡、MySW 官网、作者个人网站、Code 工作台。
- **仅限非商业使用**：使用文档、GAL 工作室 · 做视觉小说、隐私政策与用户协议、角色卡工坊、所有市场功能（含角色卡市场、插件市场）及论坛。
- **不得冒用 MySW（My SW）名义**冒充官方、虚称授权或行骗。

其余 MySW 自有源代码仍采用 MIT 许可证。完整范围与条件见 [LICENSE](LICENSE)；第三方权利与原有许可证不变，见[致谢](#致谢与第三方素材)。
