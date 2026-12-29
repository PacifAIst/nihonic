<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg"><img src="brand/logo.svg" width="120" alt="Nihonic"></picture></p>

# Nihonic

A light Japanese conversation trainer that corrects you: a website, an Android app that also works with the screen
locked, and a fully offline package for PCs.

**Website:** https://nihonic.pages.dev. ARCHITECTURE.md has the reasons, docs/PLAN.md what comes next.

| Step | What | State |
| --- | --- | --- |
| 1 | Android voice test: locked screen, volume key, memory | done, now part of the app |
| 2 | Prompt, schema, parser | done, except for the model comparison |
| 3 | Website and proxy: [docs/WEBSITE.md](docs/WEBSITE.md) | online |
| 4 | Dictionary, 12 languages | done |
| 5 | Android app, also from the text menu of WhatsApp and other apps | first version |
| + | Telegram bot: [docs/TELEGRAM.md](docs/TELEGRAM.md) | built and tested, not online yet |
| 6 | MP3 and Markdown export | done in the app; MP3 on the website is optional |
| 7 | Offline package for Windows, macOS and Linux: `pc/` | first version, in the [release](https://github.com/PacifAIst/nihonic/releases/latest) |
| 8 | Optional ML Kit and Edge TTS voices | |

## Test

`npm install`, then `npm test`, `npm run check` and `npm run smoke` (uses the website in a real Chrome). Node 22 or newer.

## Offline package for PCs

`node web/build.mjs --pc`, `python3 pc/pack.py parts parts`, then `cargo build --release` in `pc/` with `SHERPA_ONNX_ARCHIVE_DIR` set to
the full path of `parts/engine`, and `python3 pc/pack.py zip linux pc/target/release/nihonic parts` (or `windows`, `macos`). `Nihonic check`
tries everything out.

## Android

Android 7 and newer, 64-bit and 32-bit. A script installs and uses every change of the app on emulators with Android 11, 13 and 14,
and on request on all from 7 to 16. The newest pictures and reports are in the branch `results`.

To build it: `npm install`, `node web/build.mjs --app`, `android/fetch.sh parts` (the speech engine, 750 MB once), then
`android/build.sh`, which needs javac, aapt2, d8, apksigner and the files named at its top. No Gradle.

`android/core` has no Android in it and is tested on a PC, with real audio: `java ... CoreTest <models> <folder with 1.wav, 2.wav...>`

## Support

Nihonic is free. If it helps you: https://whydonate.com/fundraising/support-100-free-open-source-github-repositories

## Licence

AGPL-3.0, or a commercial licence: [COMMERCIAL.md](COMMERCIAL.md). Contributions need the [CLA](CLA.md).
