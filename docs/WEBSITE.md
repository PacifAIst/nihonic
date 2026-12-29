# Put Nihonic online

The website is the Cloudflare Pages project `nihonic`, https://nihonic.pages.dev. It is connected to this repository: every
change on GitHub goes live by itself. What is missing in a new account is the key:

1. **OpenRouter:** create an API key at https://openrouter.ai/settings/keys and copy it. If the account has credit, give the
   key a low limit there. The website only uses free models, so it should never spend any.
2. **Cloudflare:** Workers & Pages > `nihonic` > Settings > Variables and Secrets > Add. Type *Secret*, name `OPENROUTER_KEY`,
   and your key as the value. Save.
3. Deployments > the newest one > Retry deployment. Secrets only reach new deployments.

Never paste the key into a chat, an issue or a file in the repository. If it leaks, delete it at OpenRouter.

A project from scratch: Workers & Pages > Create > Pages > import the repository, build command `npm run build`, output
`web/dist`. Your own domain: Custom domains in the same project. The Telegram bot is a Worker of its own: [TELEGRAM.md](TELEGRAM.md).

## What it costs

Nothing. OpenRouter allows 50 free answers a day for the whole account, or 1,000 after buying $10 of credit once. All visitors
and the Telegram bot share them, and failed attempts count too. `DAILY_PER_VISITOR` in `wrangler.jsonc` limits how many one
visitor gets (20). When the day is used up, the website says so until midnight UTC.

**MP3 on the website is off**, because no free service speaks Japanese, and a browser can't record its own voice. With
`VOICE_MODEL` set to `hexgrad/kokoro-82m` in `wrangler.jsonc`, the button works and uses your OpenRouter credit: $0.62 for a
million characters in December 2026, so about 3 cents for a thousand answers. Then say so in `web/static/privacy.html` too.
The Android app makes its MP3 files itself, for nothing.

## Try it on your computer

`npm install`, then `npm run dev`. The key for it goes into a file `.dev.vars` that never leaves your computer:
`OPENROUTER_KEY=...`
