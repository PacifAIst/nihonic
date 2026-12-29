# Put Nihonic online

The website https://nihonic.com is the Cloudflare Pages project `nihonic`, also at https://nihonic.pages.dev. It is connected to this repository: every
change on GitHub goes live by itself. What is missing in a new account is the key:

1. **OpenRouter:** create an API key at https://openrouter.ai/settings/keys and copy it. The account needs a
   little credit, because the answers come from a paid model. Give the key a limit there, such as $5: then it can never spend more.
2. **Cloudflare:** Workers & Pages > `nihonic` > Settings > Variables and Secrets > Add. Type *Secret*, name `OPENROUTER_KEY`,
   and your key as the value. Save.
3. Deployments > the newest one > Retry deployment. Secrets only reach new deployments.

Never paste the key into a chat, an issue or a file in the repository. If it leaks, delete it at OpenRouter.

A project from scratch: Workers & Pages > Create > Pages > import the repository, build command `npm run build`, output
`web/dist`. Updates by itself: GitHub > Settings > Applications > Cloudflare Workers and Pages > Configure has to list the
repository. Your own domain: Custom domains in the same project. The Telegram bot is a Worker of its own: [TELEGRAM.md](TELEGRAM.md).

## What it costs

Very little. The website uses the cheapest DeepSeek, at the end of 2026 $0.015 for a million tokens in and $0.06 out. That is
roughly 20,000 answers for a dollar. Every visitor gets 8 answers in 24 hours (`DAILY_PER_VISITOR` in `wrangler.jsonc`), and all
together 2,000 (`DAILY_FOR_ALL`), counted in the D1 database `nihonic` (table: `web/schema.sql`). Another number per visitor also
has to change in the page: `HOUSE` in `web/src/brain.ts`. If DeepSeek doesn't answer, the free models in `BRAIN_MODEL` are asked.

**Keys of visitors.** In the settings, everybody can use an own key at OpenRouter, another API, a local server or an MCP server,
for the answers and for the voice. Those requests go straight from the browser to that service and never touch yours.

**MP3.** A browser can't record its own voice, so on the website the button needs one of those voices. The Android app also saves
the voices of the phone.

## Try it on your computer

`npm install`, then `npm run dev`. The key for it goes into a file `.dev.vars` that never leaves your computer:
`OPENROUTER_KEY=...`
