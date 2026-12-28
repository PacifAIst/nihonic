# Architecture

What we build, and why it differs from the first specification.

## Voice on Android

The whole conversation runs in one foreground service in plain Java: microphone, speech detection, recognition, the AI
call and the voice. The web view only shows it. With the screen off, Android slows down or stops web pages, so nothing
that must go on may live there. Android also lets an app open the microphone from the background only if it started
while the app was on the screen. That is why a session starts with a tap, before the phone is locked.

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
| 40 noisy beginner sentences written perfectly | 38 | 22 |

So the small model saves disk space, but hardly any memory. ReazonSpeech is the default. Neither is likely to fit on a
phone with 1 GB of RAM next to a web view: there, the app has to use the recognizer of the phone, with the screen on.

Two lessons that are now in the code:

- The speech detector cuts off the start of a sentence, and first words went missing ("mainichi gakkou e" became
  "gakkou e"). `Ear` keeps one second of sound from before the detector reacts.
- ReazonSpeech sometimes drops half of a sentence with a pause in it. With a blank penalty of 3, broken sentences went
  from 5 of 46 to none in the test. It can still happen: "ohayou gozaimasu, kyou wa ii tenki desu ne" can lose its end.

**Volume key.** With our screen in front, also over the lock screen, the key arrives like any other. With the screen
off there are two workarounds, explained in `Keys`. The test app has both, to find out which one works on which phone.

**Voice.** Android's `TextToSpeech`, and only a Japanese voice that works offline.

## Public website

- The model is `openrouter/free`, which picks a free model at random for every message. The key stays in the proxy.
- The proxy accepts level, tone, language and the turns, never a finished prompt, so nobody can use the key for
  something else.
- Free models allow 20 requests a minute and 50 a day *for all visitors together*, 1,000 a day once the account has
  bought $10 of credit. When the day is used up, the site says so and points to the downloads.
- A banner that can't be closed:

  > **Free demo.** Each answer comes from whichever free AI model is available, so expect mistakes. For better practice,
  > get the Android app or the offline package and use your own key or a local model. Your messages go to OpenRouter
  > and the model's provider, and are not saved here.

## Own key, own limit

In the apps, people can use their own key or a local model. A monthly cap ($1, $5, $10, another amount or no limit,
$5 by default) stops the app before it spends more. It is an estimate, so the settings also tell them to set a limit
at their provider. Local models need no cap.

## Donate

The donation button is on every screen that has a menu: the website, the Android app, the offline package, and the voice
test. Google Play has rules for links to payments, so its edition gets checked against them before we publish it.
