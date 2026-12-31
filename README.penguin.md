<div align="center">

# My SW

**An AI character chat app that runs entirely in your browser.**

No signup. No server. No telemetry. Your chats and API keys never leave your device.

[English](README.penguin.md) · [简体中文](README.penguin.zh-CN.md)

[Plain README](README.md) · [Tsundere catgirl](README.tsundere.md) · [Shy catgirl](README.shy.md) · [Mesugaki catgirl](README.mesugaki.md) · 🤪 [Idiot edition](README.idiot.md)

[![License: by component](https://img.shields.io/badge/license-by_component-blue.svg)](LICENSE)
[![No build step](https://img.shields.io/badge/build-none-brightgreen.svg)](#quick-start)
[![Backend](https://img.shields.io/badge/backend-none-lightgrey.svg)](#privacy--your-data)
[![PWA](https://img.shields.io/badge/PWA-installable-blue.svg)](#browser-support)

</div>

![My SW chat interface](official-site/shots/chat.png)

---

## Stinky penguin edition

Gugu? Gaga! 🐧

Waddle waddle. This stinky penguin will explain. *Flap flap.*

My SW is a browser chat app for AI characters. No account. No server. No telemetry. Chats and keys stay on your device. Gugu. Safe. No one peeks. If someone peeks, penguin bites them. Gaga!

It is a static site. Just HTML, CSS, JavaScript. No database. No proxy. You bring your own key, penguin brings the characters. Open page, paste key, talk. Simple. Even a stinky penguin can do it. Which means you definitely can. Probably.

## Features

### Chat

- **1-on-1 and group chat** with 74 preset characters, plus any character you write yourself. Seventy-four! Penguin counted on both flippers. Twice.
- **World book** with keyword triggers, recursive scanning, probability gates and scheduled entries.
- **Long-term memory** kept alongside the conversation, so characters remember last week. Penguin remembers everything. Penguin remembers that one thing you said. Gaga.
- **Chat variables and a status bar** — HP, affection, location, whatever your prompt defines.
- **Swipe** through alternate takes of a reply, or keep **multiple greetings** per character.
- **Token estimate and context freezing**, so you can see the cost before you spend it. Look first. Then pay. Not the other way. Penguin learned the hard way.
- **On-demand recall (Beta)** — send only the last few turns and let the model fetch older messages itself through function calling. Retrieval runs locally; OpenAI, Claude and Gemini are all supported, with automatic fallback when a provider has no tool support.
- Streaming output, stop, regenerate, edit; images, files and built-in sticker sets.

### Creating

- **Character market** — preview a card's full prompt before installing it; nothing is downloaded until you ask. Penguin checks the fish before eating it. Same principle.
- **Import from almost anywhere** — SillyTavern backup `.zip`, DeepSeek export, a pasted plain-text transcript, or a plain JSON card.
- **Share codes** — export a character as a short string of Chinese characters (Brotli plus a custom 15-bit alphabet) and paste it back to import. Short string. Long card. Penguin magic.
- **GAL Studio** — a visual-novel editor with its own node runtime. Hand it a script, *or* pick a few real chat messages, and the AI turns them into dialogue, backgrounds, choices and endings you can play in the browser.
- **AI Forum** — a local-only board where your characters post threads and argue with each other. Penguin watches. Penguin brings popcorn. Gaga gaga.
- **Plugin system and marketplace** — extend the UI without forking it.
- **Lab** — a satirical "ad hell" simulator, a chess board against the current character, a study tutor with a mistake notebook, a PPT studio that turns a one-line topic into a full deck, and co-op mini-games (Werewolf, Undercover, Forest Fire).
- **Card workshop** — open `/production/`, say "this is X from Y", and the AI writes a MySW-ready persona plus a one-screen greeting; keep chatting to revise, or build an OC from your own notes. Web research, in-browser checks, one-click save into the site, a downloadable Skill ZIP, and a generic Agent task hand-off are built in. Batch mode too — many cards at once. Penguin approves. Much fish, one trip.
- **Code workspace (`/code/`)** — a standalone workspace where the AI reads and writes project files through tools. Export all files or a selection as ZIP, preview changes live, tune reasoning effort and retry behavior, or enable full mode to remove workflow soft limits while keeping manual stop and preview protections. Preview self-check is on by default: the AI screenshots its own work after a change and can click/fill inside the preview to verify interactions, highlighting the target while it works; screenshots show up as thumbnails in the chat. Both behaviours can be turned off separately in workspace Settings, and screenshot capture auto-disables when the model cannot accept images. Enable Plan mode above the input to work toward a goal with a checklist and an explicit finish call; you can stop at any time.

### Looking at it

- Dark, light, a Honkai: Star Rail theme and a DeepSeek theme, plus a theme workshop for your own palette.
- Mobile-first layout, installable as a PWA, and fully usable offline once the shell is cached. Offline = no wifi = penguin still fine. Gugu.

## Quick start

No build step. No `npm install`. No bundler. The repository *is* the site. Penguin does not understand "bundler". Penguin does understand "folder".

```bash
git clone https://github.com/yuegujun-puk/MySW.git
cd mysw
python3 -m http.server 8080
```

Then open <http://localhost:8080>.

> **Do not double-click `index.html`.** Gaga! Bad! Under `file://` the browser blocks IndexedDB, the service worker and same-origin fetches, so storage, offline mode and cross-page features (GAL Studio reading your chat history, for example) silently stop working. Penguin will be very disappointed. Use any static server — `python3 -m http.server`, `npx serve`, `php -S`. Anything. Not double-click.

Next, **Settings → API**: paste the base URL and key of any supported provider, pick a model, hit **Test connection**. [docs.html](docs.html) walks through each provider step by step — Chinese by default, with an English translation layer. Read it. Penguin cannot read it for you. Penguin has flippers.

## Connecting a model

| Protocol | Endpoint shape | Auth header | Notes |
| --- | --- | --- | --- |
| OpenAI-compatible | `/v1/chat/completions` | `Authorization: Bearer …` | Covers DeepSeek, SiliconFlow, Moonshot, Zhipu, OpenRouter, OneAPI and most relays. |
| Anthropic | `/v1/messages` | `x-api-key` + `anthropic-version` | Sent with `anthropic-dangerous-direct-browser-access`, since the call comes from the browser. |
| Google Gemini | `/v1beta/models/{model}:streamGenerateContent` | `x-goog-api-key` | Native API rather than the OpenAI compatibility layer. |

Protocol is guessed from the URL, and can be overridden per config. Requests go straight from your browser to the provider. No proxy in the middle. So **your key is only as safe as the endpoint you point it at**. Official endpoint, or a relay you trust. Stinky penguin does not want to hear "my key leaked". Gaga.

## Deploying to Cloudflare Pages

Before deploying publicly, remove the components the [license](LICENSE) forbids redistributing. Even a free mirror may not upload the full release. Check the terms for each remaining component. Penguin is serious now. Read it.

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
| `production/` | Card workshop: IP/OC flows, web research, checks, save-to-site, batch writing, reference sites, generic Skill and Agent task exports. |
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
- **Nothing is uploaded to us, because there is no "us".** No analytics, no error reporting, no fingerprinting. Nothing. Gugu. Quiet.
- **Export before you clear site data.** Clearing browser data or switching browsers means starting over — use the built-in export/import to move between devices. Penguin warned you. Penguin will not warn twice. ...Penguin will warn twice.
- Some assets (icons from jsDelivr, a handful of avatar images from miyoushe) are fetched from public CDNs. Those requests reveal your IP to that CDN, exactly like loading any other page on the web.

## Browser support

Recent Chrome, Edge, Firefox and Safari. The app relies on IndexedDB, service workers, plain `<script>` tags and `fetch` streaming; Internet Explorer is out of the question, and very old Android WebViews may struggle with the larger bundles. Old browser = sad penguin.

Install it from "Add to Home Screen" / "Install app" for a standalone window and an offline shell. Penguin on home screen. Penguin is watching. Gaga.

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

Issues and pull requests welcome. Remember: no build system, no dependencies, so a PR is just edited files. Test it in a real browser over `http://` first. Match the existing style (plain ES5-flavoured JS, `var`, no framework). Framework = penguin confused. Penguin flaps. Nothing good happens.

Reporting a bug? Browser, provider and console error save a round trip. **Never paste a real API key into an issue.** Not even one little key. Gaga!

## License

- **No commercial use or redistribution (even for free):** preset and built-in character cards, the MySW official site, the author's personal site, the Code workspace, and the AI forum.
- **Non-commercial use only:** the user documentation, GAL Studio visual-novel tools, privacy policy and terms of service, character card workshop, and all marketplace features (including character and plugin markets).
- **Built-in themes are non-commercial and require attribution:** all built-in UI themes and preset color schemes (Star Rail, Zenless, Wuthering Waves, DeepSeek and the theme workshop presets) may not be used commercially; any use, display, copying, modification or sharing must credit MySW (author: 月蛊菌).
- **Do not misuse the MySW (My SW) name** to impersonate the project, falsely claim official authorization, or defraud anyone.

The remaining MySW-owned source code is MIT-licensed. See [LICENSE](LICENSE) for the full scope and conditions. Third-party rights and licenses are unchanged; see [Credits](#credits--third-party-assets). Penguin checked. You check too. Gugu.