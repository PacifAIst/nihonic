<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg"><img src="brand/logo.svg" width="120" alt="Nihonic"></picture></p>

# Nihonic

A light Japanese conversation trainer that corrects you: a website, an Android app that also works with the screen
locked, and a fully offline package for PCs.

**Status:** the website, a Telegram bot, and a voice test for Android. ARCHITECTURE.md has the plan and the reasons.

| Step | What | State |
| --- | --- | --- |
| 1 | Android voice test: locked screen, volume key, memory | runs on a real phone since 29 December 2026 |
| 2 | Prompt, schema, parser | done, except for the model comparison |
| + | Telegram bot: [docs/TELEGRAM.md](docs/TELEGRAM.md) | built and tested, not online yet |
| 3 | Website and proxy: [docs/WEBSITE.md](docs/WEBSITE.md) | built and tested, not online yet |
| 4 | Dictionary | |
| 5 | Full voice loop on Android, and Nihonic inside WhatsApp and other apps | |
| 6 | Export, accessibility, documentation, release | |
| 7 | Offline package for Windows, macOS and Linux | |
| 8 | Optional ML Kit and Edge TTS voices | |

## Test

`npm install`, then `npm test`, `npm run check` and `npm run smoke` (uses the website in a real Chrome). Node 22 or newer.

## Android versions

Android 7 and newer, 64-bit and 32-bit. A script installs and uses every change of the app on
emulators with Android 7, 13 and 14, and on request on all from 7 to 16. The newest pictures and reports are in the
branch `results`.

## Build the voice test

`android/voicetest/build.sh` needs javac, aapt2, d8, apksigner and the files named at its top. No Gradle.

The core has no Android in it and is tested on a PC, with real audio:
`java ... CoreTest <models> <folder with 1.wav, 2.wav...>`

## Support

Nihonic is free. If it helps you: https://whydonate.com/fundraising/support-100-free-open-source-github-repositories

## Licence

AGPL-3.0, or a commercial licence: [COMMERCIAL.md](COMMERCIAL.md). Contributions need the [CLA](CLA.md).
