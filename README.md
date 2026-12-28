# Nihonic

A light Japanese conversation trainer that corrects you: a website, an Android app that also works with the screen
locked, and a fully offline package for PCs.

**Status: step 1 of 8.** So far there is the voice engine and a test app for Android. ARCHITECTURE.md has the plan and
the reasons.

| Step | What | State |
| --- | --- | --- |
| 1 | Android voice test: locked screen, volume key, memory | built, waiting for a real phone |
| 2 | Prompt, schema, parser, model comparison | |
| 3 | Website and proxy | |
| 4 | Dictionary | |
| 5 | Full voice loop on Android | |
| 6 | Export, accessibility, documentation, release | |
| 7 | Offline package for Windows, macOS and Linux | |
| 8 | Optional ML Kit and Edge TTS voices | |

## Build the voice test

`android/voicetest/build.sh` needs javac, aapt2, d8, apksigner and the files named at its top. No Gradle.

The core has no Android in it and is tested on a PC, with real audio:
`java ... CoreTest <models> <folder with 1.wav, 2.wav...>`

## Support

Nihonic is free. If it helps you: https://whydonate.com/fundraising/support-100-free-open-source-github-repositories

## Licence

AGPL-3.0, or a commercial licence: [COMMERCIAL.md](COMMERCIAL.md). Contributions need the [CLA](CLA.md).
