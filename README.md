<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg"><img src="brand/logo.svg" width="120" alt="Nihonic"></picture></p>

# Nihonic

A light Japanese conversation trainer that corrects you: a website, an Android app that also works with the screen
locked, and a fully offline package for PCs.

**Try it now:** https://nihonic.com  ·  **Android and PC downloads:** [latest release](https://github.com/PacifAIst/nihonic/releases/latest)

[![Donate](https://img.shields.io/badge/%E2%99%A5_Donate-support_Nihonic-D7002A?style=for-the-badge)](https://whydonate.com/fundraising/support-100-free-open-source-github-repositories)

## Downloads

Version 1.1 is lighter: the app went from 163 to about 45 MB. Older versions stay in the [list of releases](https://github.com/PacifAIst/nihonic/releases).

| Download | For |
| --- | --- |
| [nihonic-offline-windows.zip](https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic-offline-windows.zip) | Offline on Windows |
| [nihonic-offline-macos.zip](https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic-offline-macos.zip) | Offline on macOS |
| [nihonic-offline-linux.zip](https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic-offline-linux.zip) | Offline on Linux |
| [nihonic.apk](https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic.apk) | Android 7 and newer |

## Screenshots

<p align="center">
  <img src="docs/screenshots/splash.png" width="200" alt="The first page: how it works">
  <img src="docs/screenshots/correct.png" width="200" alt="A correction in red above the answer">
  <img src="docs/screenshots/talk.png" width="200" alt="Answers with readings and a translation">
  <img src="docs/screenshots/modes.png" width="200" alt="The Proactive mode explained">
</p>
<p align="center">
  <img src="docs/screenshots/dictionary.png" width="200" alt="The dictionary">
  <img src="docs/screenshots/dark.png" width="200" alt="Dark colours">
  <img src="docs/screenshots/menu.png" width="200" alt="Menu: language, level and tone">
  <img src="docs/screenshots/settings.png" width="200" alt="Settings: who answers and who speaks">
</p>

<sub>The Google Play build of the Android app, with example answers.</sub>

## Features

**Conversation**
- Write or speak, in Japanese or in your own language; the answer is in Japanese.
- Your mistakes are corrected in red, with a short reason.
- Readings above kanji, and a translation that shows when you ask for it.
- Levels: Beginner (JLPT N5–N4), Moderate (N3–N2), Advanced (N1 and above).
- Tones: Formal, Informal, Keigo.
- Menus and translations in 12 languages.

**Voice**
- Listens with [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR), on your device: always in the Android app and the PC version, and on the website after one download of 41 MB (Settings).
- Four modes: **Tap**, **Hold**, **Hands-free**, and **Proactive** (it asks you something when you stay quiet).
- The Android app also works with the screen off (Volume Down in Tap and Hold).
- Read aloud, adjustable speed, save an answer as MP3 (in a browser, only with an API or local voice).

**Tools**
- Dictionary (JMdict): kanji, kana, romaji or a meaning; it can work offline. Tap any word in an answer.
- Several chats: rename, pin, export to Markdown.
- Copy the corrected sentence with one tap.
- From other Android apps: send text to Nihonic ([WhatsApp](#whatsapp)).

**Your choice of AI**
- Built in: DeepSeek, 8 answers per person in 24 hours, no key needed.
- Your own OpenRouter key (model, provider, monthly cap), any OpenAI-compatible API, LM Studio or Ollama, or an MCP server.
- The voice can come from the device, an API, a local server or MCP.
- No telemetry and no analytics.

## Usage guide

1. Open https://nihonic.com, or install `nihonic.apk` from the [release](https://github.com/PacifAIst/nihonic/releases/latest) (Android 7 and newer).
2. The first page shows how it works. It comes back with **FAQ** in the menu ☰, where you also choose your language, level and tone.
3. Tap an example sentence, write in the box, or press the red button and talk.
4. Read the correction. Under an answer: translation, read aloud, copy, MP3.
5. The hand (or brain) button at the bottom left changes the voice mode.

### Use your own AI (no daily limit)

Menu ☰ > **Settings** > **Who answers**, then **Test**.

| Choice | What to fill in |
| --- | --- |
| My OpenRouter key | Key from https://openrouter.ai/settings/keys, a model, and the most it may spend per month |
| Another API | Address (often ends in `/v1`), key, model |
| Local model | LM Studio: start its server and allow CORS, address `http://localhost:1234`. Ollama: start it with `OLLAMA_ORIGINS=*`, port 11434 |
| MCP server | Address and the tool that answers a text |

The website reaches a local server on the same device only. The Android app also reaches a computer on your Wi-Fi: use its
address, such as `http://192.168.1.20:1234`, and let the server listen on the network.

### Offline on a PC

Download the zip for [Windows](https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic-offline-windows.zip), [macOS](https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic-offline-macos.zip) or [Linux](https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic-offline-linux.zip), unpack it and read `START-HERE.txt`. Speech recognition, voices and the
dictionary are inside; the AI is your LM Studio or Ollama. The programs are not signed, so the system warns the first time.

## WhatsApp

WhatsApp is set up **on your Android phone**. There is no bot, phone number, token or WhatsApp Business account.

**Set up (once)**
1. Install [nihonic.apk](https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic.apk). Allow your browser to install apps if Android asks. If Play Protect warns, press the small line *Install anyway*.
2. Open Nihonic once. In the menu ☰ choose your language, level and tone.
3. Optional: in **Settings > Who answers**, use your own key or server to lift the daily limit.

That is all: Nihonic now offers itself in Android's menu for selected text.

**Check a message before you send it**
1. In WhatsApp, write your Japanese in the message box. Don't send it.
2. Long-press a word, then tap **Select all**.
3. In the menu that pops up, tap **⋮** (if needed) and then **Nihonic**.
4. Nihonic opens a new chat and corrects the sentence.
5. Tap the copy button next to the red sentence, return to WhatsApp, replace your text and paste.

**Check a message you received:** long-press it, tap the copy icon, open Nihonic, paste into the box and send.

**No "Nihonic" in the menu?** Look behind **⋮**. Restart WhatsApp after installing. Some phones or keyboards don't show
other apps there; then copy the text and paste it into Nihonic.

The same works in other Android apps with this menu or **Share** for text. Up to 500 characters; each check is one answer
of your AI. Not on iPhone or WhatsApp Web.

## Telegram

There is no public Nihonic bot yet. You can run your own on Cloudflare's free plan: **[step-by-step setup](docs/TELEGRAM.md)**.

1. In @BotFather: `/newbot`, copy the token.
2. Create a separate OpenRouter key **with a credit limit**.
3. In Cloudflare, deploy this repository as the Worker `nihonic-bot` with the deploy command `npm run deploy-bot`.
4. Add the secrets `TELEGRAM_TOKEN` and `OPENROUTER_KEY`.
5. Open `https://nihonic-bot.<your account>.workers.dev/telegram/connect`.

## For developers

[ARCHITECTURE.md](ARCHITECTURE.md) has the reasons, [docs/PLAN.md](docs/PLAN.md) what comes next, [docs/WEBSITE.md](docs/WEBSITE.md) how to host the website.

### Test

`npm install`, then `npm test`, `npm run check` and `npm run smoke` (uses the website in a real Chrome). Node 22 or newer.

### Offline package for PCs

| System | Ready to download | Pack it yourself |
| --- | --- | --- |
| Windows | [nihonic-offline-windows.zip](https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic-offline-windows.zip) | `python3 pc/pack.py zip windows pc/target/release/nihonic parts` |
| macOS | [nihonic-offline-macos.zip](https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic-offline-macos.zip) | `python3 pc/pack.py zip macos pc/target/release/nihonic parts` |
| Linux | [nihonic-offline-linux.zip](https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic-offline-linux.zip) | `python3 pc/pack.py zip linux pc/target/release/nihonic parts` |

To build, first run `node web/build.mjs --pc` and `python3 pc/pack.py parts parts`, then `cargo build --release` in `pc/` with
`SHERPA_ONNX_ARCHIVE_DIR` set to the full path of `parts/engine`, and then the command of your system above.
`Nihonic check` tries everything out.

### Android app

Android 7 and newer, 64-bit and 32-bit. A script installs and uses every change of the app on emulators with Android 11, 13 and 14,
and on request on all from 7 to 16. The newest pictures and reports are in the branch `results`.

To build it: `npm install`, `node web/build.mjs --app`, `android/fetch.sh parts` (builds the speech engine, needs Rust and the NDK), then
`android/build.sh`, which needs javac, aapt2, d8, apksigner and the files named at its top. No Gradle.

`android/core` has no Android in it and is tested on a PC, with real audio: `java -Djava.library.path=ears/target/release ... CoreTest <models> <folder with 1.wav, 2.wav...>`

## Support

Nihonic is free. If it helps you: https://whydonate.com/fundraising/support-100-free-open-source-github-repositories

## Licence

AGPL-3.0, or a commercial licence: [COMMERCIAL.md](COMMERCIAL.md). Contributions need the [CLA](CLA.md).
