<div align="center">

# My SW

**An AI character chat app that runs entirely in your browser.**

No signup. No server. No telemetry. Your chats and API keys never leave your device.

[English](README.idiot.md) · [简体中文](README.idiot.zh-CN.md)

[Plain README](README.md) · [Tsundere catgirl](README.tsundere.md) · [Shy catgirl](README.shy.md) · [Mesugaki catgirl](README.mesugaki.md) · [Stinky penguin](README.penguin.md)

[![License: by component](https://img.shields.io/badge/license-by_component-blue.svg)](LICENSE)
[![No build step](https://img.shields.io/badge/build-none-brightgreen.svg)](#quick-start)
[![Backend](https://img.shields.io/badge/backend-none-lightgrey.svg)](#privacy--your-data)
[![PWA](https://img.shields.io/badge/PWA-installable-blue.svg)](#browser-support)

</div>

![My SW chat interface](official-site/shots/chat.png)

---

## Idiot edition

Fine. If the normal README was too much for you, here is the idiot edition. Plain words, short sentences, no jargon. Still stuck after this? That's on you.

**What is this?** A website. Open it, talk to AI characters. No signup, no login, no app to install, no server. Everything you write stays in your own browser. Nobody else can see it.

**Does it cost money?** The website is free. The AI is not. You need your own key from a model provider (DeepSeek, OpenRouter, whatever), with a few bucks on it, and you paste that key in. How much you spend is your problem.

## Features

One line each. Read it again if you need to.

- **Chat**: 74 preset characters, one-on-one or group. Don't like them? Write your own.
- **World book**: keywords and lore that get fed to the AI when they come up.
- **Long-term memory**: characters remember what you said last week. Not goldfish memory.
- **Variables and a status bar**: HP, affection, location — whatever your prompt defines.
- **Swipes and multiple greetings**: reply not good enough? Swipe left or right for another take.
- **Token estimate**: tells you the cost before you spend it.
- **On-demand recall (Beta)**: sends the last few turns and lets the model fetch older ones from your local archive.
- **Free chat**: Settings → More → Chat mode. No character prompt, just talk.
- **Character market**: read the whole card before installing. Nothing downloads until you click Add.
- **Import from anywhere**: SillyTavern backup zip, DeepSeek export, pasted plain text, plain JSON card.
- **Share codes**: a character squashed into a string of Chinese characters. Paste it back to import.
- **GAL Studio**: make a visual novel. Write a script, or pick a few chat messages and let the AI adapt them.
- **AI Forum**: your characters post, argue and DM each other. Local only.
- **Plugins**: change the UI without forking.
- **Lab**: ad hell simulator, chess against your character, a study tutor with a mistake notebook, Werewolf, Undercover, Forest Fire.
- **PPT Studio**: one topic in, a real `.pptx` out, speaker notes included.
- **Card workshop (`/production/`)**: say "this is X from Y" and the AI writes the persona and the opening greeting.
- **Code workspace (`/code/`)**: the AI reads, writes and edits project files, then screenshots its own work.
- **Themes**: dark, light, Honkai: Star Rail, DeepSeek, plus a theme workshop.
- **Install it**: add to home screen as a PWA. Works offline once cached.

## Quick start

No build step, no `npm install`, no bundler. The repository is the site.

1. Install Python 3. No Python? Get it from python.org and tick "Add to PATH" during setup.
2. Open a terminal (Command Prompt or PowerShell on Windows, Terminal on macOS).
3. Go into the project folder. Type `cd ` and drag the folder into the window.

Now type these in the terminal, one line at a time (on Windows without `python3`, use `python` instead):

```bash
git clone https://github.com/yuegujun-puk/MySW.git
cd mysw
python3 -m http.server 8080
```

4. Open <http://localhost:8080>. See the UI? You're done.
5. Don't close that terminal window. Close it and the server dies.

> **Again: don't double-click `index.html`.** Opened over `file://`, the browser blocks IndexedDB, service workers and same-origin fetches. Storage, offline mode and cross-page features (GAL Studio reading your chat log, for example) break silently with no error, and then you'll blame me. Use any static server: `python3 -m http.server`, `npx serve`, `php -S 127.0.0.1:8080`.

## Connecting a model

Without this it's an empty shell.

1. Open the page, click Settings (the gear, bottom left).
2. Find the **API** tab.
3. Fill in **API URL** (the provider's base URL) and **API Key**.
4. Pick a **model**.
5. Click **Test connection**. Green means it works.

No idea what to type? Open [docs.html](docs.html). Every provider is written out step by step.

| Provider type | Endpoint shape | Where the key goes |
| --- | --- | --- |
| OpenAI-compatible (DeepSeek, SiliconFlow, Moonshot, Zhipu, OpenRouter, OneAPI, most relays) | `/v1/chat/completions` | `Authorization: Bearer your-key` |
| Anthropic (Claude) | `/v1/messages` | `x-api-key` + `anthropic-version`, plus `anthropic-dangerous-direct-browser-access` |
| Google Gemini | `/v1beta/models/model-name:streamGenerateContent` | `x-goog-api-key` |

The protocol is guessed from the URL. Wrong guess? Override it by hand.

**Listen: your key goes straight from your browser to the provider. There is no server of mine in between.** So your key is only as safe as the URL you paste. Use the official endpoint or a relay you actually trust. **Never paste a real key into an issue** — that's handing over your wallet.

## Deploying to Cloudflare Pages

Read [LICENSE](LICENSE) first. Delete whatever it forbids redistributing. Even a free mirror can't upload the whole bundle. Don't pretend you didn't see that.

1. Download the release `.zip` and **unzip it**. `index.html` sits at the top level, no nested folder.
2. Cloudflare dashboard: **Workers & Pages → Create → Pages → Upload assets**.
3. Drag in only the files you're allowed to redistribute, licences and copyright notices included. Build command empty, output directory `/`.
4. Deploy. No environment variables, no Functions, no bindings.

Git deploy works the same way: framework **None**, build command empty, output directory `/`.

## Project structure

| Path | One line |
| --- | --- |
| `index.html` | The whole app: chat, settings, sidebar, everything |
| `mysw-core.js` / `mysw-core.css` | Core runtime and styles |
| `mysw-extensions.js` | Optional features, loaded when needed |
| `production/` | Card workshop |
| `gal.html` / `gal.js` / `gal-ai.js` / `gal-chat.js` | GAL Studio (visual novels) |
| `forum.html`, `character.html`, `plugin-marketplace.html` | Forum, character market, plugin market |
| `docs.html` / `docs-en.js` | The manual, Chinese with an English translation layer |
| `sw.js` | Offline cache (service worker) |
| `character-packs/` | Preset character prompts, loaded in chunks |
| `sr-assets/`, `official-site/` | Artwork and the official site |
| `vendor/` | Local copies of the third-party libraries, so they work offline |
| `vendor/brotli-wasm/` | Brotli decoder for share codes |
| `legal.html` | Privacy policy and terms of service |

## Privacy & your data

- Chats, characters, settings and API keys live in your own browser (IndexedDB is the real copy, `localStorage` is the fast mirror for first paint).
- No server, so nobody collects your data. No analytics, no error reporting, no fingerprinting.
- **Export before you clear site data.** Clear it and it's gone; switching browsers starts from zero. Use the built-in export/import to move.
- Icons and a few avatars come from public CDNs. Those requests expose your IP, same as any other website.

## Browser support

Recent Chrome, Edge, Firefox, Safari. IE? No. Very old Android WebViews will choke on the big files.

On mobile, use "Add to Home Screen" / "Install app" for a standalone window that works offline.

## Credits & third-party assets

- **MySW's own code**: © 2026 月蛊菌, licensed per component — see [License](#license).
- **Art in `sr-assets/` and `official-site/cast/`**: from *Honkai: Star Rail*, © miHoYo / HoYoverse. Demo only, **not MIT**. Deleting those folders doesn't free up anything else.
- **Character prompts in `character-packs/`**: fan writing. Author wants different credit or removal? Open an issue.
- Third-party: [brotli-wasm](https://www.npmjs.com/package/brotli-wasm) (Apache-2.0), [JSZip](https://stuk.github.io/jszip/) (MIT), [marked](https://marked.js.org/) (MIT), [DOMPurify](https://github.com/cure53/DOMPurify) (Apache-2.0 or MPL-2.0), [highlight.js](https://highlightjs.org/) (BSD-3-Clause), icons by [Remix Icon](https://remixicon.com/) (Apache-2.0).

## Contributing

No build, no dependencies, no `npm install`. Edit a file, refresh, done.

Before a PR: run it in a real browser over `http://`, and match the existing style (plain ES5-flavoured JS, `var`, no framework).

Bug report: which browser, which provider, and the red text in the console. **No real keys.**

## License

Read this one. Don't play dumb.

- **No commercial use or redistribution (even for free):** preset and built-in character cards, the MySW official site, the author's personal site, the Code workspace, and the AI forum.
- **Non-commercial use only:** the user documentation, GAL Studio visual-novel tools, privacy policy and terms of service, character card workshop, and all marketplace features (including the character and plugin markets).
- **Built-in themes are non-commercial and require attribution:** all built-in UI themes and preset color schemes (Star Rail, Zenless, Wuthering Waves, DeepSeek and the theme workshop presets) may not be used commercially; any use, display, copying, modification or sharing must credit MySW (author: 月蛊菌).
- **Don't misuse the MySW (My SW) name**: impersonating the project, faking official authorization, or defrauding anyone.
- The rest of MySW's own source code is MIT. Full terms in [LICENSE](LICENSE).

Done reading? Go run it. Still stuck? Read it again — I already wrote it down to your level.
