# Architecture

What we build, and why it differs from the first specification.

## Voice on Android

    page (web/src, inside the APK) <-> Bridge <-> VoiceService (microphone, Ear, Engine)
                                              <-> Voice (Android's text to speech)
                                              <-> Net -> nihonic.pages.dev, OpenRouter or your own server

The app is a small shell in plain Java around the same page as the website. What must not stop with the screen off lives outside
the page: a foreground service hears and writes down, and `Net` talks to the AI. The page only decides what comes next. Android
puts pages to sleep that nobody sees, so `Page` tells it that somebody does, but only while a conversation runs. The page belongs
to the app and not to the window, so it survives when Android throws the window away.

Android lets an app open the microphone from the background only if its service started while the app was on the screen. That is
why hold and tap get ready as soon as the app is open. The microphone itself is off until the button or the key is pressed; it
stays on for a minute afterwards, or as long as the screen is off, so that no first syllable is lost. Left alone, everything
ends by itself: hands-free after 5 minutes of silence, the volume key after 10.

**Proactive** is hands-free plus a clock in the page. After 8 to 14 seconds of silence, depending on the level, the page asks the AI
for a question about the topic of the chat (`nudge` in `brain/prompt.ts`). The second question in a row is easier, the third
changes the angle, and then it stops, because every question costs an answer. Whoever starts to talk meanwhile goes first. Android
knows nothing of all this; it only closes the microphone before the page speaks (`pause`).

**Any phone from Android 7 on**, 64-bit and 32-bit, because some phones run a 32-bit Android on a 64-bit chip. The page needs a
WebView of 2020 (version 80), which the Play Store updates even on old phones; without one, the app says so. No phone model gets
special treatment; what differs between makers is handled by trying a second way, as with the volume key.

**No Capacitor.** The plan was a Capacitor app. Its bridge would only have wrapped the plugins that had to be written anyway, and
it brings Gradle and AndroidX along. The shell is about 1,500 lines, and the APK builds in half a minute.

**Recognizer: sherpa-onnx, on the device.** ML Kit needs Android 12, and may refuse to work from a service. It can
become an option later (step 8).

Measured on 28 December 2026 on a PC (2 cores): memory with the same engine called from Python, the rest through the
app's own code. The sentences are synthetic beginner
Japanese with noise added; no learner has spoken to it yet.

| | ReazonSpeech ("accurate") | Vosk small ("small") |
| --- | --- | --- |
| On disk | 160 MB | 87 MB |
| Memory, short sentences | about 290 MB | about 250 MB |
| Time for a 3-second sentence | about 0.13 s | 0.25 to 0.9 s, up to 1.9 s at first |
| 40 noisy beginner sentences written perfectly | 40 | 22 |

So the small model saves disk space, but hardly any memory. ReazonSpeech is the default. Neither is likely to fit on a
phone with 1 GB of RAM next to a web view: there, the app has to use the recognizer of the phone, with the screen on.

Two lessons that are now in the code:

- The speech detector cuts off the start of a sentence, and first words went missing ("mainichi gakkou e" became
  "gakkou e"). `Ear` keeps one second of sound from before the detector reacts.
- After a pause inside a sentence, ReazonSpeech sometimes drops the other half. A blank penalty of 3 made that rare: 5 of
  46 test sentences before, none after. If a sentence still comes back suspiciously short, `Speech` cuts it at the pause
  and writes both halves.
- In almost perfect silence, the detector took the last bit of noise for speech and never stopped listening to it. A
  sentence now ends after 1.5 seconds without a voice, and after 20 seconds at the latest.
- The first real phone (moto g72, 29 December 2026) heard nobody: Android gives speech apps the microphone without
  amplification, and there a voice stayed below half a percent of the full range. Every emulator and every recording had
  been far louder. `Loudness` now raises quiet sound up to 100 times and calls a voice what is clearly louder than the
  room, not what passes a fixed value. The screen shows how loud it is.

**Volume key.** With our screen in front, also over the lock screen, the key arrives like any other. With the screen
off there are two workarounds, both used at once and explained in `Keys`. In another app, the key sets the volume as always.

**Android 8.0.** On phones of that version without navigation buttons on the screen, any app that shows over the lock screen
makes the System UI crash again and again. Nihonic does not do it there. The volume key and the notification still work.

**Size.** The APK has 163 MB, because everything is inside: the model that understands Japanese (155 MB), the engine for 32-bit and
64-bit phones, and the whole dictionary. Nothing is downloaded later. An earlier version had 22 MB and fetched the model on the
first start; one file that simply works was worth more.

**Keys and money.** Keys are encrypted with Android's own key store. The page can write them, but never read them: it sends
`{{openrouter}}`, and `Net` puts the key in, only for openrouter.ai. Connections without encryption are only allowed to servers in
your own network, and `Net` checks that too.

**Play Protect.** Google's scanner stops APKs from a developer it has never seen: "Aplicación bloqueada". The big button
cancels, and the small line above it, *Install anyway*, installs. Only a release under a key that Google knows ends that.
Builds from here are signed with a public test key, so they always get the warning. Their identity is `io.github.pacifaist.kaiwa`,
so that a release with a real key can be installed next to them later.

**Voice.** Android's `TextToSpeech`, with a list of all Japanese voices. Those that work offline come first.

## Public website

    web/src -> esbuild -> web/dist -> Cloudflare Pages
    browser -> POST /api/talk -> web/src/server.ts -> worker/api.ts -> brain/ -> OpenRouter

- **No framework.** Svelte or Preact were the plan. One page with a list and a form needs neither: the whole first visit is
  37 KB, compressed, against a limit of 400. The build fails above 40.
- **Pages, with a single server file.** All other files go out without running any code. The Telegram bot is a Worker of its own.
- **The same page is the Android app.** `web/build.mjs --app` builds it for the APK. `native.ts` is the only door to Android.
- **Voice.** The browser writes down the speech and reads the answers aloud. If it can do that on the device (Chrome and Edge
  since version 139, after a download), the website asks for that. Otherwise a pop-up says who gets the sound.
- **Who answers, who speaks.** Two choices in the settings, for the website and the app alike: OpenRouter with an own key, any API
  with OpenAI's interface, a local server, or an MCP server. `brain.ts` and `speaker.ts` do both. At OpenRouter, people can pick
  the company that runs the model, with its price; without a choice, the cheapest one answers. The monthly cap covers both.
- **VOICEVOX** and AivisSpeech have an interface of their own, and `speaker.ts` speaks it, because they are the best known free
  Japanese voices for a computer at home.
- **MCP** servers offer tools, not models. One of them gets the whole conversation as a text and answers it, or gets the answer
  and gives sound back. `brain/mcp.ts` knows the version of July 2026 and the older ones with a handshake.
- **MP3.** Packed on the device, in `mp3.ts`, unless the voice already comes as one. In the app, Android writes its own voice into a
  file first. Browsers can't record theirs, so on the website the button needs one of the other voices.
- **Keys** stay in the browser and go only to the service they belong to. The page may connect to any server for that.
- **No question about speech on the device outside of Chrome and Edge.** In browsers made from Android's WebView, and in older
  Electron apps, `SpeechRecognition.available()` ends the page. On 29 December 2026 it made Nihonic crash there.
- **Chats are never stored** on the website, neither here nor on the device. A setting keeps them in the tab until it is closed.
- **Limits.** 8 answers per internet address in 24 hours and 2,000 for all together, counted in Cloudflare's database D1. A count in
  the memory of the server would not do, because Cloudflare runs many copies of it, and these answers cost money. The address is
  saved only as a hash with the API key as its secret.
- How it looks, and why: [docs/DESIGN.md](docs/DESIGN.md).

- The model is the cheapest DeepSeek, from the cheapest company at OpenRouter. The first plan was `openrouter/free`; in practice the
  free models were overloaded, answered `{}` or thought for a minute. Two of them remain as a spare. The key stays in the proxy.
- The proxy accepts level, tone, language and the turns, never a finished prompt, so nobody can use the key for
  something else.
- "Free 7/8 ?" stands in the top line. The first page and the pop-up say that a paid API answers, that this is why there is a
  limit, and that there is none with an own local server or API. The privacy page says where messages and voices go.

## Offline package for PCs (`pc/`)

A zip each for Windows, macOS and Linux, about 280 MB. Nobody has to use it: the website and the app don't need it.

| Without internet | |
|---|---|
| Interface, dictionary, chats, speech recognition, 10 voices, MP3 | right after unpacking |
| Answers | after one download of LM Studio or Ollama and a model |

- **A small launcher in Rust instead of opening `index.html`.** Browsers don't let a page from `file://` load modules or use the
  microphone properly. The launcher shows the same page as the website at `http://127.0.0.1:47811`, always the same address, because
  the browser keeps the chats for it.
- **ReazonSpeech instead of Whisper.** The same recognizer as in the Android app: Japanese only, a third
  of the size of Whisper small. The browser only lends its microphone.
- **Supertonic 3 instead of Piper or the voices of the system.** Windows and Linux often have no Japanese voice at all, and eSpeak can't
  read kanji. This one reads them right, takes less than a second for a sentence, and has 10 voices. Its licence allows passing it on with
  its rules of use, which are in the zip.
- **No CORS settings.** The launcher passes the questions on to LM Studio or Ollama, and the page finds whichever is running.
- **Only for this computer.** It listens on 127.0.0.1, refuses other host names (DNS rebinding), and wants a header that other websites
  can't send. It passes on requests to `http://` only.
- **`Nihonic check`** does all of this without a browser. The workflow `pc.yml` runs it on the three systems from the unpacked zip, on Linux
  without any network, and there also with a real Chrome (`web/smoke-pc.ts`).

## Dictionary

JMdict, the whole of it: 219,579 words, with meanings in English, German, Spanish and French. `dict/update.ts` makes one packed
file of 7 MB from it, and `dict/build.mjs` cuts that into about 900 small files. A search loads two or three of them, a few KB
each, so it works on slow phones and slow networks. The app has all of them inside; the website can keep them for later.

- Search in kanji, kana, romaji (`taberu`, `koohii`) or a meaning. Common words come first.
- A tap on a word in an answer finds it whatever its form: 食べませんでした is 食べる. No tokenizer: `origins()` undoes the
  endings, and the longest word that exists wins. TinySegmenter from the first plan only cuts, and often in the wrong place.

## Languages

The menus speak 12 languages, one small file each (`web/lang`). A test checks that none lacks a text. They were written by an
AI; corrections by native speakers are welcome.

## Telegram and WhatsApp

Checked on 28 December 2026.

**Telegram: one public bot.** People open a link and press Start. There is nothing to paste and nothing to set up, so
the settings of the app only need an "Open in Telegram" button. The first idea, a bot token from every user, would have
been work for them, and a pile of other people's tokens for us.

    Telegram -> worker/index.ts -> Chat (one Durable Object per chat) -> worker/chat.ts -> brain/ -> OpenRouter

- `Chat` stores the message, answers Telegram at once, and its alarm does the slow part. `waitUntil()` would get 30
  seconds, too little for a slow free model with a second attempt. An alarm gets 15 minutes and survives a restart.
- Durable Objects instead of KV: free KV allows 1,000 writes a day and may read old data back; this has neither problem.
- The secret for the webhook is made from the bot token, so there are two secrets to set up, not three.
- The translation is a Telegram spoiler: hidden until tapped, without a button or a second message.
- Voice messages are written down by Whisper on Workers AI, in the free allowance. There is no spoken reply yet:
  Cloudflare retired its only Japanese voice, MeloTTS, on 20 November 2026.
- Private chats only. Last 12 messages, deleted after 30 days of silence or with /delete.

**WhatsApp: through the Android app, not through a bot.** Nihonic is in Android's menu for selected text. Write Japanese in
WhatsApp, select it, tap *Nihonic*: it opens with the correction, and one button copies the corrected sentence. That works in
WhatsApp, Telegram and any other app, costs nothing, and nobody can be banned for it.

The official bot is possible later, as one more file next to `telegram.ts`, but not now:

- Since 15 January 2026, Meta's terms keep AI services off WhatsApp where the AI is the main thing on offer. The
  exceptions are forced by regulators: the European Economic Area, Brazil and Türkiye. Learners with other phone numbers
  would be shut out.
- "1,000 free conversations a month" is history. Ordinary businesses pay for every reply since 1 October 2026. For AI
  providers, replies to European numbers have been free since 13 May 2026, for as long as that lasts.
- Baileys and other clients that imitate WhatsApp Web are out: they break the terms, and numbers get banned.

## The AI call

`brain/` is one module for the website, the apps and the bot. One request returns the reply, its translation and a
correction of what the learner said. Readings are written `{漢字|かんじ}`; plain text, kana and ruby are made from that.

1. The request carries a JSON schema, except for free models, because few of them support one.
2. The answer is checked here: valid JSON, Japanese, a reading for every kanji, the right tone. Small slips are repaired
   on the spot, such as full-width braces or 漢字(かんじ).
3. If it is useless, it goes back once with the reason. With a key of your own, wrong tone and missing readings go back
   too. The same goes for the website's DeepSeek.

Still open: which model writes the best keigo. That comparison needs a key.

## Own key, own limit

In the apps, people can use their own key or a local model. A monthly cap ($1, $5, $10, another amount or no limit,
$5 by default) stops the app before it spends more. It is an estimate, so the settings also tell them to set a limit
at their provider. Local models need no cap.

## Donate

The donation button is in every menu: the website, the Android app and the offline package. Google Play has rules for links to payments, so its edition gets checked against them before we publish it.
