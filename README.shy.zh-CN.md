<div align="center">

# My SW

**一个完全跑在浏览器里的 AI 角色聊天站。**

免注册、无服务器、无埋点。聊天记录和 API Key 都只留在你自己的设备上。

[English](README.shy.md) · [简体中文](README.shy.zh-CN.md)

[普通版 README](README.zh-CN.md) · [傲娇猫娘版](README.tsundere.zh-CN.md) · [雌小鬼猫娘版](README.mesugaki.zh-CN.md) · [臭企鹅版](README.penguin.zh-CN.md) · 🤪 [傻逼版](README.idiot.zh-CN.md)

[![分项授权，详见 LICENSE](https://img.shields.io/badge/license-by_component-blue.svg)](LICENSE)
[![无需构建](https://img.shields.io/badge/build-none-brightgreen.svg)](#快速开始)
[![无后端](https://img.shields.io/badge/backend-none-lightgrey.svg)](#隐私与数据)
[![PWA](https://img.shields.io/badge/PWA-可安装-blue.svg)](#浏览器支持)

</div>

![My SW 聊天界面](official-site/shots/chat.png)

---

## 娇羞猫娘版

呜……你好。你真的点开娇羞猫娘版了呀？谢、谢谢你……My SW 是一个完全跑在浏览器里的 AI 角色聊天站。免注册、无服务器、无埋点——聊天记录和 API Key 都只留在你自己的设备上。我、我不是在偷偷关注你的隐私啦……只是觉得你可能想知道。

它就是一个静态站：没有账号体系、没有数据库、没有服务端转发，只有 HTML、CSS、JavaScript，再加上你接入模型服务商的 Key。打开网页、填上 Key、选个角色，就可以开始聊天了。写下来的东西都会存在你自己的浏览器里，想导出的时候随时可以导出。如、如果你找不到按钮的话……我可以告诉你。也、也许吧。

## 功能

### 聊天

- **单聊与群聊**，74 位预置角色，外加你自己写的任意角色。是、是 74 个……我数了两遍才确定的。
- **世界书**：关键词触发、递归扫描、概率门、定时条目。
- **长期记忆**跟对话分开存，角色能记住你上周说过的话。这样……也挺好的，对吧？
- **变量与状态栏**——血量、好感度、所在位置，你的提示词定义什么就显示什么。
- **消息滑动**保留同一条回复的多个版本；每个角色还能配**多套开场白**。
- **Token 预估与上下文冻结**，花钱之前先看清要花多少。提、提前知道比较好……我是这么想的。
- **按需取餐（Beta）**：只发最近几轮，更早的记录让模型通过 function calling 自己去本机存档里取。检索全在本机；OpenAI / Claude / Gemini 三协议都支持，服务商不支持工具调用时自动退回普通模式。
- 流式输出、停止、重说、编辑；图片、文件、内置表情包。

### 创作

- **角色卡市场**——装上之前能先读完这张卡的全部提示词；没点「添加」就一个字节都不会下载。所以、所以可以慢慢考虑要不要安装。
- **到处都能导入**——酒馆（SillyTavern）备份 zip、DeepSeek 导出包、直接粘贴的纯文本对话、普通 JSON 角色卡。
- **分享口令**——把一个角色导出成一串汉字（Brotli + 自研 15 bit 字符集），粘回去就能导入。挺、挺可爱的……对吧？
- **GAL 工作室**——带节点运行时的视觉小说编辑器。你可以自己写剧本，**也可以直接从主站挑几条真实聊天记录**，让 AI 改编成台词、场景、分支和结局，写完当场试玩。
- **AI 论坛**——只存在本机的版块，你的角色在里面发帖、互相吵架。和它们一起看看……好、好像也挺有趣的。
- **插件系统与插件市场**——不用 fork 就能改界面。
- **实验室**——一个把流氓广告做成玩具的「广告跳跳乐」、跟当前角色下棋、带错题本的学习辅导、能把一句主题写成整套幻灯片的「PPT 工坊」，还有几个合作小游戏（狼人杀、谁是卧底、森林冰火人）。
- **角色卡工坊**——打开 `/production/`，只说「这是哪部作品的谁」，AI 就按 MySW 规范写出人设与一屏开场白；不满意继续聊，也能捏 OC。支持联网查证、浏览器内自检、一键存进本站，也可下载通用 Skill ZIP 或导出 Agent 任务单继续改。还有批量模式，如果你脑子里有很多想法的话……
- **Code 工作台（`/code/`）**——独立站点、文件项目与主站共用本机存储；AI 可直接读写文件。文件区支持一键导出全部 ZIP，或勾选后只导出指定文件。可设置模型思考强度、按网络/超时/HTTP 状态分别重试、重试间隔/次数，以及连续失败后停止或等待继续。完全模式解除工作流软限制；浏览器/服务商配额和 ZIP/预览保护不变，用户仍可随时手动停止。工作台设置里可以分别关掉「AI 截图自检」和「AI 点预览」，默认都开着：AI 改完会自己截一张看效果、点一下验证交互，操作时预览里高亮目标、截图缩略图直接显示在对话里；模型不支持图片输入时会自动关掉截图继续干活。输入框上方勾选「计划模式」后发送目标，AI 会维护清单、连续执行并调用完成工具收尾；中断后可在同一对话的计划模式发送「继续」。

### 看着舒服

- 深色、浅色、星穹铁道主题、DeepSeek 主题，再加一个能自己调色板的主题工坊。
- 移动端优先，可装成 PWA；壳缓存好之后断网也能开。

## 快速开始

没有构建步骤，没有 `npm install`，没有打包器。仓库本身就是站点。我、我保证不难……就算你以前没做过这些也没关系。

```bash
git clone https://github.com/yuegujun-puk/MySW.git
cd mysw
python3 -m http.server 8080
```

然后打开 <http://localhost:8080>。

> **请不要双击 `index.html` 打开。** `file://` 下浏览器会禁掉 IndexedDB、Service Worker 和同源请求，存档、离线和跨页面功能（比如 GAL 工作室读聊天记录）会悄悄不工作。静态服务器随便用哪个都行——`python3 -m http.server`、`npx serve`、`php -S`，有什么用什么。要、要是哪里出问题了……可以来问我。

接着去**设置 → API**，填任意支持服务商的地址和 Key，选模型，点**测试连接**。[docs.html](docs.html) 有每个服务商的分步说明——默认中文，带英文翻译层。看起来可能有点多，但是……你一定没问题的。

## 接入模型

| 协议 | 端点形态 | 鉴权头 | 说明 |
| --- | --- | --- | --- |
| OpenAI 兼容 | `/v1/chat/completions` | `Authorization: Bearer …` | 覆盖 DeepSeek、硅基流动、Moonshot、智谱、OpenRouter、OneAPI 和大多数中转。 |
| Anthropic | `/v1/messages` | `x-api-key` + `anthropic-version` | 因为是浏览器直连，会带 `anthropic-dangerous-direct-browser-access`。 |
| Google Gemini | `/v1beta/models/{model}:streamGenerateContent` | `x-goog-api-key` | 走原生 API，不是 OpenAI 兼容层。 |

协议按 URL 推断，也能按配置单独覆盖。请求从浏览器直接发给服务商——中间没有代理，所以**你的 Key 只跟你填的那个端点一样安全**。用官方地址，或者你信得过的中转。请、请一定小心一点，好吗？如果出了什么事……我会、会很难过的。

## 部署到 Cloudflare Pages

公开发布之前，先把[许可证](LICENSE)禁止再分发的部分删掉。免费的镜像也不能整包上传。剩下的每个组件都要看条款。这、这是很重要的，所以请认真读完……

1. 下载发布包 `.zip`。**解压它——`index.html` 在最外层**，不在嵌套文件夹里。
2. Cloudflare 面板：**Workers & Pages → Create → Pages → Upload assets**。
3. 只上传允许再分发的文件，并带上必须的许可证和版权声明。构建命令留空，输出目录填 `/`。
4. 部署。不需要环境变量、函数或绑定。

Git 部署也行：框架预设选 **None**，构建命令留空，输出目录 `/`。

仓库自带 [`.assetsignore`](.assetsignore)，默认跳过 `README.md`、`LICENSE` 这类文件。分发时记得确认必需的声明真的带上去了。Pages 不服务点文件，所以这个忽略文件本身不会公开。

## 项目结构

| 路径 | 是什么 |
| --- | --- |
| `index.html` | 整个应用外壳——聊天、设置、侧边栏、编辑弹窗。 |
| `mysw-core.js` / `mysw-core.css` | 核心运行时与样式。 |
| `mysw-extensions.js` | 可选功能包，按需注入。 |
| `production/` | 角色卡工坊：IP / OC 流程、联网查证、自检、存进本站、批量写卡、资料站、通用 Skill 与 Agent 任务导出。 |
| `gal.html` / `gal.js` / `gal-ai.js` / `gal-chat.js` | GAL 工作室：节点编辑器、播放器、提示词构建、聊天记录读取。 |
| `forum.html`、`character.html`、`plugin-marketplace.html` | 论坛、角色市场、插件市场。 |
| `docs.html` / `docs-en.js` | 使用文档，中文原文加英文翻译层。 |
| `sw.js` | Service Worker、预缓存清单与版本化缓存。 |
| `character-packs/` | 预置角色提示词，分块按需加载。 |
| `sr-assets/`、`official-site/` | 美术资源与官网页面。 |
| `vendor/` | 可选前端库（`jszip`、`marked`、`dompurify`、`highlight.js`）的本地副本，与 jsDelivr 上的构建字节一致：离线可用，CDN 被墙也能加载；本地文件缺失时自动回退 jsDelivr。 |
| `vendor/brotli-wasm/` | 分享口令用的 Brotli 解码器。 |
| `legal.html` | 隐私政策与条款。 |

## 隐私与数据

- **聊天、角色、设置和 API Key 都存在你的浏览器里。** 权威副本在 IndexedDB（`MySW_Storage`），`localStorage` 里有一份精简镜像让首屏更快，配额紧张时会自动裁剪。
- **不会上传给我们，因为根本没有「我们」。** 没有埋点、没有错误上报、没有指纹。所以……你的东西真的会留在你这里。
- **清站点数据之前先导出。** 清浏览器数据或换浏览器就等于从头开始——用内置的导出 / 导入在设备间搬家。提、提前保存一份会比较好。
- 有些资源（jsDelivr 的图标、少量来自米游社的头像）会从公共 CDN 拉取。这些请求会把你的 IP 暴露给那个 CDN，跟访问任何普通网页一样。

## 浏览器支持

较新的 Chrome、Edge、Firefox、Safari。应用依赖 IndexedDB、Service Worker、普通 `<script>` 和 `fetch` 流式输出；IE 想都别想，很老的 Android WebView 跑大一点的包可能会当场罢工。

从浏览器的「添加到主屏幕」/「安装应用」装一下，就有独立窗口和离线壳。希、希望它能让你用得开心。

## 致谢与第三方资源

- **MySW 自有代码：** © 2026 月蛊菌。各组件授权不同，见[许可证](#许可证)。
- **`sr-assets/` 与 `official-site/cast/` 里的角色美术**来自《崩坏：星穹铁道》，© miHoYo / HoYoverse。仅作展示，不在 MIT 授权范围内。删掉这些文件夹也不会解除其它组件的限制。
- **`character-packs/` 里的角色提示词与文本**是二次创作。如果你是其作者并希望移除或改署名，开个 issue。
- **[brotli-wasm](https://www.npmjs.com/package/brotli-wasm)**，作者 Ashley Claymore 及贡献者，Apache-2.0。见 `vendor/brotli-wasm/LICENSE`。
- **[JSZip](https://stuk.github.io/jszip/)** —— MIT，见 `vendor/jszip.min.js`。
- **[marked](https://marked.js.org/)** —— MIT，见 `vendor/marked.min.js`。
- **[DOMPurify](https://github.com/cure53/DOMPurify)** —— Apache-2.0 或 MPL-2.0，见 `vendor/purify.min.js`。
- **[highlight.js](https://highlightjs.org/)** —— BSD-3-Clause，见 `vendor/highlight.min.js`。
- 图标来自 [Remix Icon](https://remixicon.com/)（Apache-2.0），由 jsDelivr 加载。

## 参与贡献

欢迎 issue 和 PR。注意这个项目没有构建系统、没有要装的依赖，PR 就是改文件——提交前请在真实浏览器里用 `http://` 测一遍，并保持现有风格（朴素 ES5 风味 JS、`var`、不用框架）。如、如果有不确定的地方，问出来也没关系的。

报 bug 时带上浏览器、用的服务商和控制台报错，能省一轮来回。**千万别把真 Key 贴进 issue。** 请、请一定小心保管它。

## 许可证

- **禁止商用、禁止再分发（免费也不行）：** 预置与内置角色卡、MySW 官网、作者个人站、Code 工作台，以及 AI 论坛。
- **仅限非商业使用：** 使用文档、GAL 工作室视觉小说工具、隐私政策与服务条款、角色卡工坊，以及全部市场功能（含角色市场与插件市场）。
- **内置主题仅限非商业使用**：所有内置界面主题与预设配色（星铁、绝区零、鸣潮、DeepSeek 及主题工坊内置预设等）不得用于商业目的；使用、展示、复制、修改或分享时须标注出处为 MySW（作者：月蛊菌）。
- **不要冒用 MySW（My SW）名义**冒充项目、谎称官方授权或行骗。

其余 MySW 自有源码为 MIT 授权。完整范围与条件见 [LICENSE](LICENSE)。第三方权利与授权不变，见[致谢](#致谢与第三方资源)。
