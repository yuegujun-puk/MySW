<div align="center">

# My SW

**一个完全跑在浏览器里的 AI 角色聊天站。**

免注册、无服务器、无埋点。聊天记录和 API Key 都只留在你自己的设备上。

[English](README.idiot.md) · [简体中文](README.idiot.zh-CN.md)

[普通版 README](README.zh-CN.md) · [傲娇猫娘版](README.tsundere.zh-CN.md) · [娇羞猫娘版](README.shy.zh-CN.md) · [雌小鬼猫娘版](README.mesugaki.zh-CN.md) · [臭企鹅版](README.penguin.zh-CN.md)

[![分项授权，详见 LICENSE](https://img.shields.io/badge/license-by_component-blue.svg)](LICENSE)
[![无需构建](https://img.shields.io/badge/build-none-brightgreen.svg)](#快速开始)
[![无后端](https://img.shields.io/badge/backend-none-lightgrey.svg)](#隐私与数据)
[![PWA](https://img.shields.io/badge/PWA-可安装-blue.svg)](#浏览器支持)

</div>

![My SW 聊天界面](official-site/shots/chat.png)

---

## 傻逼版

行。普通版看不明白就直说，这里专门给你写了个傻逼版。全是人话，一句废话没有。看完还不会，那真不怪我了。

**这是啥？** 一个网页。打开就能跟 AI 角色聊天。不用注册，不用登录，不用装 App，也不用服务器。你写的东西全存在你自己的浏览器里，别人看不到。

**要钱吗？** 这个网页不要钱。AI 要钱。你得自己有个模型服务商的 Key（DeepSeek、OpenRouter 之类的都行），充点钱，把 Key 填进去。花多少是你自己的事。

## 功能

一句话一条，看不懂就再读一遍。

- **聊天**：74 个现成角色，单聊群聊都行；不满意自己写一个。
- **世界书**：写一堆关键词和设定，聊到关键词就自动塞给 AI。
- **长期记忆**：角色能记住你上周说过的话，不是七秒记忆。
- **变量和状态栏**：血量、好感度、位置，提示词里写啥就显示啥。
- **消息滑动 / 多套开场白**：这句不满意，左右滑换一个版本。
- **Token 预估**：花钱之前先告诉你要花多少。
- **按需取餐（Beta）**：只发最近几轮，更早的让 AI 自己去你本机存档里翻。
- **自由对话**：设置 → 更多 → 聊天模式。切过去就不带角色设定了，纯聊天。
- **角色卡市场**：先看完整张卡的提示词，再决定装不装。不点「添加」就一个字节都不下。
- **到处都能导入**：酒馆备份 zip、DeepSeek 导出、纯文本聊天记录、JSON 角色卡，都能塞进来。
- **分享口令**：把一个角色压成一串汉字，发给别人，别人粘回去就能用。
- **GAL 工作室**：自己做视觉小说。写剧本，或者挑几条聊天记录让 AI 改成剧本。
- **AI 论坛**：你的角色在论坛里发帖、吵架、发私信，全在你本机。
- **插件**：装插件改界面，不用改代码。
- **实验室**：广告跳跳乐、跟角色下棋、带错题本的学习辅导、狼人杀、谁是卧底、森林冰火人。
- **PPT 工坊**：说个主题，AI 给你写成 `.pptx`，演讲备注一起带走。
- **角色卡工坊（`/production/`）**：说一句「这是某某作品的某某」，AI 给你写人设和开场白。
- **Code 工作台（`/code/`）**：AI 帮你读写文件、改代码、自己截图看效果。
- **换皮**：深色、浅色、星穹铁道、DeepSeek，还能自己配色。
- **装到手机**：能装成 PWA，断网也能开。

## 快速开始

没有构建，没有 `npm install`，没有打包器。仓库本身就是网站。

1. 装个 Python 3。没有就去 python.org 下，装的时候记得勾「Add to PATH」。
2. 打开终端（Windows 叫 CMD 或 PowerShell，Mac 叫终端）。
3. 进到项目文件夹。不会就敲 `cd ` 然后把文件夹拖进窗口。

然后在终端里一行一行敲（Windows 上没有 `python3` 就换成 `python`）：

```bash
git clone https://github.com/yuegujun-puk/MySW.git
cd mysw
python3 -m http.server 8080
```

4. 浏览器打开 <http://localhost:8080>。看到界面就是成了。
5. 别关那个终端窗口。关了服务就停了。

> **再说一遍：别双击 `index.html`。** 双击打开的话，浏览器会禁掉 IndexedDB、Service Worker 和同源请求，存档、离线、跨页面功能（比如 GAL 读聊天记录）全都悄悄坏掉，还不报错，你会以为是我写的 bug。随便起个静态服务都行：`python3 -m http.server`、`npx serve`、`php -S 127.0.0.1:8080`。

## 接入模型

不接就是个空壳。

1. 打开页面，点设置（左下角齿轮）。
2. 找到 **API** 那一页。
3. 填 **API 地址**（服务商给的 base URL）和 **API Key**。
4. 选一个**模型**。
5. 点 **测试连接**。绿了就是通了。

不知道填啥？打开 [docs.html](docs.html)，每一家都有一步一步的说明。

| 你用的服务 | 地址长啥样 | Key 怎么放 |
| --- | --- | --- |
| OpenAI 兼容（DeepSeek、硅基流动、Moonshot、智谱、OpenRouter、OneAPI、各种中转） | `/v1/chat/completions` | `Authorization: Bearer 你的Key` |
| Anthropic（Claude） | `/v1/messages` | `x-api-key` + `anthropic-version`，另外带 `anthropic-dangerous-direct-browser-access` |
| Google Gemini | `/v1beta/models/模型名:streamGenerateContent` | `x-goog-api-key` |

协议是看地址自动猜的，猜错了可以手动改。

**听好了：Key 是你的浏览器直接发给服务商的，中间没有我的服务器。** 你填哪个地址，Key 就发给谁。用官方地址，或者你自己信得过的中转。**千万别把真 Key 贴进 issue**，贴出来等于把钱包送人。

## 部署到 Cloudflare Pages

先看 [LICENSE](LICENSE)。禁止分发的部分必须删掉，免费镜像也不能整包上传，别装没看见。

1. 下载 Release 的 `.zip`，**解压**。`index.html` 就在最外层，没有套娃文件夹。
2. Cloudflare 面板：**Workers & Pages → Create → Pages → Upload assets**。
3. 只拖允许分发的文件进去，许可证和版权声明一起带上。构建命令留空，输出目录填 `/`。
4. 点部署。环境变量、Functions、绑定，一个都不用。

用 Git 部署也一样：框架选 **None**，构建命令空着，输出目录 `/`。

## 项目结构

| 路径 | 一句话 |
| --- | --- |
| `index.html` | 整个应用：聊天、设置、侧边栏全在里面 |
| `mysw-core.js` / `mysw-core.css` | 核心代码和样式 |
| `mysw-extensions.js` | 可选功能，用到了才加载 |
| `production/` | 角色卡工坊 |
| `gal.html` / `gal.js` / `gal-ai.js` / `gal-chat.js` | GAL 工作室（视觉小说） |
| `forum.html`、`character.html`、`plugin-marketplace.html` | 论坛、角色市场、插件市场 |
| `docs.html` / `docs-en.js` | 使用手册，中文原文加英文翻译 |
| `sw.js` | 离线缓存（Service Worker） |
| `character-packs/` | 预置角色的提示词，分块按需加载 |
| `sr-assets/`、`official-site/` | 图片素材和官网 |
| `vendor/` | 第三方库的本地副本，离线也能用 |
| `vendor/brotli-wasm/` | 分享口令用的 Brotli 解码器 |
| `legal.html` | 隐私政策和用户协议 |

## 隐私与数据

- 聊天、角色、设置、API Key 全在你自己浏览器里（IndexedDB 里那份是正本，`localStorage` 里那份是让首屏更快的副本）。
- 没有服务器，所以没人收你的数据。没有埋点、没有错误上报、没有指纹。
- **清浏览器数据之前先导出。** 清了就没了，换浏览器也是从零开始。用内置的导出 / 导入搬家。
- 图标和几张头像从公共 CDN 拉，会暴露你的 IP，跟打开别的网站一样。

## 浏览器支持

新版 Chrome、Edge、Firefox、Safari。IE 不行，想都别想。特别老的安卓 WebView 跑大文件会卡。

手机浏览器里点「添加到主屏幕 / 安装应用」，就有独立窗口，断网也能开。

## 致谢与第三方素材

- **MySW 自己的代码**：© 2026 月蛊菌，按[许可证](#许可证)分项授权。
- **`sr-assets/`、`official-site/cast/` 里的立绘**：来自《崩坏：星穹铁道》，版权归米哈游 / HoYoverse，只作演示，**不在 MIT 里**。删掉这些文件夹也不代表别的部分就能随便用。
- **`character-packs/` 里的角色文字**：同人写的。作者想改署名或要求下架，开个 issue。
- 第三方库：[brotli-wasm](https://www.npmjs.com/package/brotli-wasm)（Apache-2.0）、[JSZip](https://stuk.github.io/jszip/)（MIT）、[marked](https://marked.js.org/)（MIT）、[DOMPurify](https://github.com/cure53/DOMPurify)（Apache-2.0 或 MPL-2.0）、[highlight.js](https://highlightjs.org/)（BSD-3-Clause）、图标 [Remix Icon](https://remixicon.com/)（Apache-2.0）。

## 参与

没有构建，没有依赖，没有 `npm install`。改文件，刷新，就这样。

提 PR 之前，用 `http://` 在真浏览器里跑一遍；风格跟着现有的写（ES5 味儿的 JS、`var`、不上框架）。

报 bug 带上：什么浏览器、用的哪家服务、控制台里的红字。**别贴真 Key。**

## 许可证

这条必须看，别装没看见。

- **禁止商用，也禁止分发（包括免费分发）**：预置和内置角色卡、MySW 官网、作者个人网站、Code 工作台及 AI 论坛。
- **仅限非商业使用**：使用文档、GAL 工作室 · 做视觉小说、隐私政策与用户协议、角色卡工坊、所有市场功能（含角色卡市场、插件市场）。
- **内置主题仅限非商业使用**：所有内置界面主题与预设配色（星铁、绝区零、鸣潮、DeepSeek 及主题工坊内置预设等）不得用于商业目的；使用、展示、复制、修改或分享时须标注出处为 MySW（作者：月蛊菌）。
- **不得冒用 MySW（My SW）名义**：冒充官方、虚称授权、骗钱骗信息，都不行。
- 剩下的 MySW 自有源代码是 MIT。完整条款看 [LICENSE](LICENSE)。

看完了？那就去跑吧。还不会就再看一遍，我已经写得够傻了。
