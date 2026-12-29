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

**Keys of visitors.** In the settings, everybody can use an own key at OpenRouter, another API, a local server or an MCP server,
for the answers and for the voice. Those requests go straight from the browser to that service and never touch yours.

**MP3.** A browser can't record its own voice, so on the website the button needs one of those voices. The Android app also saves
the voices of the phone.

## Try it on your computer

`npm install`, then `npm run dev`. The key for it goes into a file `.dev.vars` that never leaves your computer:
`OPENROUTER_KEY=...`
