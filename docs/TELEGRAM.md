# Put Nihonic on Telegram

Is the [website](WEBSITE.md) already online? Then you only need step 1, the secret `TELEGRAM_TOKEN` of step 4, and step 5.

About five minutes, no terminal. The names of buttons on other people's sites may change.

1. **Telegram:** open @BotFather, send `/newbot`, choose a name. Copy the token that it gives you.
2. **OpenRouter:** create an API key at https://openrouter.ai/settings/keys and copy it.
3. **Cloudflare:** Workers & Pages > Create > import the GitHub repository `nihonic` > Deploy. From then on, every
   change on GitHub goes live by itself.
4. In the new Worker: Settings > Variables and Secrets. Add two entries of the type *Secret*: `TELEGRAM_TOKEN` and
   `OPENROUTER_KEY`. Deploy.
5. Open `https://nihonic.<your account>.workers.dev/telegram/connect`. The page shows the link to your bot.

With a terminal instead of steps 3 and 4: `npm install`, `npx wrangler deploy`, `npx wrangler secret put TELEGRAM_TOKEN`,
`npx wrangler secret put OPENROUTER_KEY`.

Never paste the token or the key into a chat, an issue or a file in the repository. If one leaks, make a new one:
`/revoke` at @BotFather, or delete the key at OpenRouter.

## What people can do

Write or speak. `/settings` has buttons for level, tone and readings. `/new`, `/lang es`, `/delete`, `/donate`, `/help`.
The translation is hidden until it is tapped. The dictionary command comes with the dictionary (step 4).

## What it costs

Nothing, within these daily limits, which all users share: 50 AI answers (1,000 after buying $10 of OpenRouter credit
once) and about 200 minutes of voice messages. Change `DAILY_PER_CHAT` in `wrangler.jsonc` to share them out differently.
