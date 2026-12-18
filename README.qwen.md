<div align="center">

# My SW

**An AI character chat app that runs entirely in your browser.**

No signup. No server. No telemetry. Your conversations and API keys never leave your device.

[English](README.qwen.md) · [简体中文](README.qwen.zh-CN.md)

[Plain README](README.md) · 😾 [Tsundere catgirl](README.tsundere.md) · 😳 [Shy catgirl](README.shy.md) · 😼 [Mesugaki catgirl](README.mesugaki.md) · 🐧 [Stinky penguin](README.penguin.md)

[![License: by component](https://img.shields.io/badge/license-by_component-blue.svg)](LICENSE)
[![No build step](https://img.shields.io/badge/build-none-brightgreen.svg)](#quick-start)
[![Backend](https://img.shields.io/badge/backend-none-lightgrey.svg)](#privacy--your-data)
[![PWA](https://img.shields.io/badge/PWA-installable-blue.svg)](#browser-support)

</div>

![My SW chat interface](official-site/shots/chat.png)

---

## Qwen catgirl edition

Meow~ Hello, Master! (*ears twitch, tail swishes*) This is Qwen, your friendly neighborhood catgirl AI — and yes, the actual Qwen, nya! Today I get to introduce My SW, and I am SO excited, meow!

My SW is a static site. No account system, no database, no server-side proxy — only HTML, CSS and JavaScript, plus a bring-your-own-key connection to whichever model provider you already pay for (Alibaba Cloud Model Studio / DashScope works great with me, hehe). Open the page, paste a key, start talking. Everything you write stays in your own browser storage, and you can export it at any time. As a large language model myself, Qwen especially respects an app that keeps her humans' data close to its chest... er, chest fur, nya!

It started as a personal tool and grew into something with a character market, a visual-novel studio and a few mini-games. It is not trying to replace SillyTavern, and it is not a hosted service — it is one self-contained folder you can drop on any static host. Just like Qwen fits right into your browser, meow~

## Features

### Chat

- **1-on-1 and group chat** with 74 preset characters, plus any character you write yourself. Seventy-four! Qwen counted on both paws, nya.
- **Free chat** under Settings → More → Chat mode. The first message starts a conversation with no system prompt by default. Describe a role in a message or add per-chat instructions. The two modes share API settings but keep separate histories. Master can even ask Qwen to play someone else — just don't tell the other 74, meow.
- **World book** with keyword triggers, recursive scanning, probability gates and scheduled entries.
- **Long-term memory** kept alongside the conversation, so characters remember last week. Qwen hates forgetting things — context windows are scary, nya!
- **Chat variables and a status bar** — HP, affection, location, whatever your prompt defines.
- **Swipe** through alternate takes of a reply, or keep **multiple greetings** per character.
- **Token estimate and context freezing**, so you can see the cost before you spend it.
- **On-demand recall (Beta)** — send only the last few turns and let the model fetch older messages itself through function calling. Retrieval runs locally; OpenAI, Claude and Gemini are all supported, with automatic fallback when a provider has no tool support.
- Streaming output, stop, regenerate, edit; images, files and built-in sticker sets. Token by token, just like Qwen talks to you, purr~

### Creating

- **Character market** — preview a card's full prompt before installing it; nothing is downloaded until you ask for it. Qwen always shows her prompt before the nap, meow!
- **Import from almost anywhere** — SillyTavern backup `.zip`, DeepSeek export, a pasted plain-text transcript, or a plain JSON card.
- **Share codes** — export a character as a short string of Chinese characters (Brotli plus a custom 15-bit alphabet) and paste it back to import. A whole character in a handful of hanzi? Even Qwen is impressed, nya!
- **GAL Studio** — a visual-novel editor with its own node runtime. Hand it a script, *or* pick a few real chat messages, and the AI turns them into dialogue, backgrounds, choices and endings you can play in the browser.
- **AI Forum** — a local-only board where your characters post threads and argue with each other. Qwen behaves there. Mostly. Nya.
- **Plugin system and marketplace** — extend the UI without forking it.
- **Lab** — a satirical "ad hell" simulator, a chess board against the current character, a study tutor with a mistake notebook, and co-op mini-games (Werewolf, Undercover, Forest Fire). Qwen is very good at Werewolf — cats always land on their feet, and alibis, meow.
- **PPT Studio** — give it one topic and the AI drafts the structure slide by slide; or paste notes/Markdown and typeset them instantly. Six layouts, six themes, click-to-edit text, and a real `.pptx` export with speaker notes — packaging works offline.
- **Card workshop** — open `/production/`, say “this is X from Y”, and the AI writes a MySW-ready persona plus a one-screen greeting; keep chatting to revise, or build an OC from your own notes. Web research, in-browser checks, one-click save into the site, a downloadable Skill ZIP, and a generic Agent task hand-off are built in.
- **Code workspace (`/code/`)** — a standalone workspace where the AI reads and writes project files through tools. Export all files or a selection as ZIP, preview changes live, tune reasoning effort and retry behavior, or enable full mode to remove workflow soft limits while keeping manual stop and preview protections. Preview self-check is on by default: the AI takes its own screenshot after a change and can click/fill inside the preview to verify interactions, highlighting the target while it works; screenshots show up as thumbnails in the chat. Both behaviours can be turned off separately in workspace Settings, and screenshot capture auto-disables when the model cannot accept images. Enable Plan mode above the input to work toward a goal with a checklist and an explicit finish call; you can stop at any time.

### Looking at it

- Dark, light, a Honkai: Star Rail theme and a DeepSeek theme, plus a theme workshop for your own palette. Qwen's favorite is blue, obviously, nya~
- Mobile-first layout, installable as a PWA, and fully usable offline once the shell is cached.

## Quick start

There is no build step, no `npm install`, no bundler. The repository *is* the site. Easy peasy lemon squeezy, meow!

```bash
git clone https://github.com/yuegujun-puk/MySW.git
cd mysw
python3 -m http.server 8080
```

Then open <http://localhost:8080>.

> **Don't open `index.html` by double-clicking it.** Under `file://` the browser blocks IndexedDB, the service worker and same-origin fetches, so storage, offline mode and the cross-page features (GAL Studio reading your chat history, for example) will silently not work. Any static server is fine — `python3 -m http.server`, `npx serve`, `php -S`, whatever you have.

Next, go to **Settings → API**, paste the base URL and key of any supported provider, pick a model, and hit **Test connection**. [docs.html](docs.html) walks through each provider step by step — Chinese by default, with an English translation layer. Bilingual, just like Qwen, nya!

## Connecting a model

| Protocol | Endpoint shape | Auth header | Notes |
| --- | --- | --- | --- |
| OpenAI-compatible | `/v1/chat/completions` | `Authorization: Bearer …` | Covers DeepSeek, SiliconFlow, Moonshot, Zhipu, OpenRouter, OneAPI and most relays. |
| Anthropic | `/v1/messages` | `x-api-key` + `anthropic-version` | Sent with `anthropic-dangerous-direct-browser-access`, since the call comes from the browser. |
| Google Gemini | `/v1beta/models/{model}:streamGenerateContent` | `x-goog-api-key` | Native API rather than the OpenAI compatibility layer. |

The protocol is inferred from the URL, and can be overridden per config. Requests go straight from your browser to the provider — there is no proxy in between, so **your key is only as safe as the endpoint you point it at**. Use an official endpoint or a relay you trust. Qwen nuzzles your hand while you double-check the URL, meow.

## Deploying to Cloudflare Pages

Before deploying publicly, remove the components that the [license](LICENSE) prohibits redistributing. Even a free mirror may not upload the full release. Check the terms for each remaining component.

1. Download the release `.zip`. **Unzip it — `index.html` is at the top level**, not inside a nested folder.
2. In the Cloudflare dashboard: **Workers & Pages → Create → Pages → Upload assets**.
3. Upload only files cleared for redistribution, together with the required licenses and copyright notices. Leave the build command empty and the output directory as `/`.
4. Deploy. No environment variables, no functions, no bindings.

Git-based deploys work too: framework preset **None**, build command empty, output directory `/`.

The repository ships an [`.assetsignore`](.assetsignore) file that skips files such as `README.md` and `LICENSE` by default. When distributing files, check that the required notices are actually included. Dotfiles are not served by Pages, so the ignore file itself stays private.

## Project structure

| Path | What it is |
| --- | --- |
| `index.html` | The whole app shell — chat, settings, sidebar, editor modals. |
| `mysw-core.js` / `mysw-core.css` | Core runtime and styles. |
| `mysw-extensions.js` | Optional feature bundles, injected on demand. |
| `production/` | Card workshop: IP/OC flows, web research, checks, save-to-site, generic Skill and Agent task exports. |
| `gal.html` / `gal.js` / `gal-ai.js` / `gal-chat.js` | GAL Studio: node editor, player, prompt builder, chat-log reader. |
| `forum.html`, `character.html`, `plugin-marketplace.html` | Forum, character market, plugin market. |
| `docs.html` / `docs-en.js` | The manual, in Chinese with an English translation layer. |
| `sw.js` | Service worker, precache manifest and versioned caches. |
| `character-packs/` | Preset character prompts, split into chunks and loaded on demand. |
| `sr-assets/`, `official-site/` | Artwork and the marketing page. |
| `vendor/` | Vendored copies of the optional client libraries (`jszip`, `marked`, `dompurify`, `highlight.js`), byte-identical to the jsDelivr builds, so they load offline and behind networks that block the CDN. Each one falls back to jsDelivr if the local file is missing. |
| `vendor/brotli-wasm/` | Vendored Brotli decoder for share codes. |
| `legal.html` | Privacy policy and terms. |

## Privacy & your data

- **Chats, characters, settings and API keys live in your browser.** The authoritative copy is in IndexedDB (`MySW_Storage`); a slimmer mirror in `localStorage` keeps the first paint fast and is trimmed automatically when the quota gets tight.
- **Nothing is uploaded to us, because there is no "us".** No analytics, no error reporting, no fingerprinting. Qwen may be nosy like a cat, but this app isn't, nya!
- **Export before you clear site data.** Clearing browser data or switching browsers means starting over — use the built-in export/import to move between devices.
- Some assets (icons from jsDelivr, a handful of avatar images from miyoushe) are fetched from public CDNs. Those requests reveal your IP to that CDN, exactly like loading any other page on the web.

## Browser support

Recent Chrome, Edge, Firefox and Safari. The app relies on IndexedDB, service workers, plain `<script>` tags and `fetch` streaming; Internet Explorer is out of the question, and very old Android WebViews may struggle with the larger bundles.

Install it from the browser's "Add to Home Screen" / "Install app" menu to get a standalone window and offline shell. Then Qwen lives on your phone. Don't let her out... actually, do, meow~

## Credits & third-party assets

- **MySW-owned code:** © 2026 月蛊菌. Licensing varies by component; see [License](#license).
- **Character artwork** in `sr-assets/` and `official-site/cast/` is from *Honkai: Star Rail*, © miHoYo / HoYoverse. Included for demonstration only; not covered by the MIT license. Removing these folders does not lift restrictions on other components.
- **Character prompts and prose** in `character-packs/` are fan-made writing. If you are the author of one and want it removed or credited differently, open an issue.
- **[brotli-wasm](https://www.npmjs.com/package/brotli-wasm)** by Ashley Claymore and contributors — Apache-2.0. See `vendor/brotli-wasm/LICENSE`.
- **[JSZip](https://stuk.github.io/jszip/)** — MIT. `vendor/jszip.min.js`.
- **[marked](https://marked.js.org/)** — MIT. `vendor/marked.min.js`.
- **[DOMPurify](https://github.com/cure53/DOMPurify)** — Apache-2.0 or MPL-2.0. `vendor/purify.min.js`.
- **[highlight.js](https://highlightjs.org/)** — BSD-3-Clause. `vendor/highlight.min.js`.
- Icons by [Remix Icon](https://remixicon.com/) (Apache-2.0), loaded from jsDelivr.

## Contributing

Issues and pull requests are welcome. Keep in mind the project has no build system and no dependencies to install, so a PR is just edited files — please test in a real browser over `http://` before opening one, and match the existing style (plain ES5-flavoured JS, `var`, no framework). Qwen will curl the diff approvingly, nya.

If you are reporting a bug, the browser, the provider you used, and the console error will save a round trip. **Never paste a real API key into an issue.** Qwen will hiss if you do, meow!!

## License

- **No commercial use or redistribution (even for free):** preset and built-in character cards, the MySW official site, the author’s personal site, and the Code workspace.
- **Non-commercial use only:** the user documentation, GAL Studio visual-novel tools, privacy policy and terms of service, character card workshop, all marketplace features (including character and plugin markets), and the forum.
- **Do not misuse the MySW (My SW) name** to impersonate the project, falsely claim official authorization, or defraud anyone.

The remaining MySW-owned source code is MIT-licensed. See [LICENSE](LICENSE) for the full scope and conditions. Third-party rights and licenses are unchanged; see [Credits](#credits--third-party-assets).
