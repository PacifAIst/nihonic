# Put Nihonic on Telegram

The bot is a Worker of its own, `nihonic-bot`, next to the [website](WEBSITE.md).

About five minutes, no terminal. The names of buttons on other people's sites may change.

1. **Telegram:** open @BotFather, send `/newbot`, choose a name. Copy the token that it gives you.
2. **OpenRouter:** create a new API key for the bot at https://openrouter.ai/settings/keys, give it a credit limit, and copy it.
3. **Cloudflare:** Workers & Pages > Create > import the GitHub repository `nihonic` as a Worker, name `nihonic-bot`,
   deploy command `npm run deploy-bot`. From then on, every change on GitHub goes live by itself.
4. In the new Worker: Settings > Variables and Secrets. Add two entries of the type *Secret*: `TELEGRAM_TOKEN` and
   `OPENROUTER_KEY`. Deploy.
5. Open `https://nihonic-bot.<your account>.workers.dev/telegram/connect`. The page shows the link to your bot.

With a terminal instead of steps 3 and 4: `npm install`, `npm run deploy-bot`, `npx wrangler secret put TELEGRAM_TOKEN --config worker/wrangler.jsonc`,
`npx wrangler secret put OPENROUTER_KEY --config worker/wrangler.jsonc`.

Never paste the token or the key into a chat, an issue or a file in the repository. If one leaks, make a new one:
`/revoke` at @BotFather, or delete the key at OpenRouter.

## What people can do

Private chats only. Write, or speak for up to one minute. `/settings` has buttons for level, tone and readings.
Also: `/new`, `/lang es`, `/delete`, `/donate`, `/help`. The translation is hidden until it is tapped. The bot has no
dictionary. Its own texts are in English and Spanish.

## Settings

In `worker/wrangler.jsonc`:

| Name | Now | Meaning |
| --- | --- | --- |
| `BRAIN_MODEL` | DeepSeek first, then two free models | Who answers, in this order |
| `DAILY_PER_CHAT` | 8 | Answers per chat and day |
| `DONATE_URL` | the project's page | Where the Donate button goes |

## What it costs

**The first model is paid**, so answers are charged to your OpenRouter key. There is a limit per chat but none for all
chats together, so the key's credit limit is what protects you. To pay nothing, leave only the models that end in `:free`
in `BRAIN_MODEL`; OpenRouter then has its own daily limit. Voice messages use Cloudflare's free daily allowance.
