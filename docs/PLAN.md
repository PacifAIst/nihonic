# Plan

What is done is described in [ARCHITECTURE.md](../ARCHITECTURE.md). This is what comes next.

## Now

- Offline package for Windows, macOS and Linux: one zip each, with speech recognition, a voice and the dictionary inside. The AI is the
  user's own local server (LM Studio, Ollama).
- First release on GitHub with the Android app and the three zips. The website links to them.

## Later

- **Premium, if the website gets used.** Today everybody gets 8 answers in 24 hours, and Nihonic pays for them. An idea: a paid plan
  without that limit, or with a better model and better voices, for people who don't want to set up an API key. To be decided when there
  are visitors: the price, the payment service, and how to recognise who paid without collecting data about anybody. It needs its own
  privacy text and terms. The app, the zips and an own API or local server stay free and without a limit.
- Signing keys of our own for the Android app and the PC launchers, then Google Play.
- Telegram bot: ready, waits for a bot token.
- A comparison of models for keigo.
