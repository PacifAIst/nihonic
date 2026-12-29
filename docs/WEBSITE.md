# Put Nihonic online

About five minutes, no terminal. The names of buttons on other people's sites may change.

1. **OpenRouter:** create an API key at https://openrouter.ai/settings/keys and copy it. If the
   account has credit, give the key a low limit there. The website only uses free models, so it should never spend any.
2. **Cloudflare:** Workers & Pages > Create > import the GitHub repository `nihonic` > Deploy. From then on, every change
   on GitHub goes live by itself.
3. In the new Worker: Settings > Variables and Secrets. Add an entry of the type *Secret* with the name
   `OPENROUTER_KEY` and your key. Deploy.
4. Open `https://nihonic.<your account>.workers.dev`.

Your own domain: Settings > Domains & Routes > Add > Custom domain.
The Telegram bot runs in the same Worker and needs one more secret: [TELEGRAM.md](TELEGRAM.md).

Never paste the key into a chat, an issue or a file in the repository. If it leaks, delete it at OpenRouter.

## What it costs

Nothing. OpenRouter allows 50 free answers a day for the whole account, or 1,000 after buying $10 of credit once. All
visitors and the Telegram bot share them, and failed attempts count too. `DAILY_PER_VISITOR` in `wrangler.jsonc` limits
how many one visitor gets (20). When the day is used up, the website says so until midnight UTC.

## Try it on your computer

`npm install`, then `npm run dev`. The key for it goes into a file `.dev.vars` that never leaves your computer:
`OPENROUTER_KEY=...`
