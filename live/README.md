# live model blueprint

The animated image at the top of the profile README. A Cloudflare Worker draws it fresh on every view:

- **Model blueprint.** Every 30 minutes a cron job picks the top trending open text-generation model on Hugging Face and reads its real `config.json`: layers, attention and KV heads, sliding-window layers, mixture-of-experts experts, context length. Gated repos, quantised re-uploads and "uncensored" finetunes are skipped, and the rank shown is the model's real place in the trending list. The expert routing animation is the only illustrative part, and the image says so.
- **Guardrail strip.** The same cron runs `@cf/meta/llama-guard-3-8b` on Workers AI against one curated prompt from `src/guard.js`, rotating each half hour, and records the verdict and latency. Visitors never send text.
- **MacBook presence (optional).** A launchd agent posts the Mac's GPU use every 5 minutes. The header then shows "online now", or "asleep · last seen 3h ago".

Views only read KV and render, so they stay fast. Animation is SMIL, which GitHub runs inside README images; there is no JavaScript.

## Preview locally

```sh
npm install
npm run preview      # live Hugging Face data + fixed layouts -> preview/index.html
npm test
```

The guard verdicts in the preview are made up; only the deployed Worker runs Llama Guard.

## Deploy

```sh
npx wrangler login
npx wrangler kv namespace create LIVE     # paste the printed id into wrangler.toml
npm run deploy                            # prints https://live.<your-subdomain>.workers.dev
```

Open `https://live.<your-subdomain>.workers.dev/art.svg` once: the first view draws the first blueprint, and views after that show it. Then put that host into the two URLs in the profile `README.md`.

To try the cron locally: `npm run dev`, then `curl "http://localhost:8787/__scheduled?cron=*/30+*+*+*+*"`. Workers AI calls go to Cloudflare even in local dev and count against the free allowance.

## MacBook heartbeat (optional)

```sh
npx wrangler secret put BEAT_TOKEN        # paste a long random string, e.g. from: openssl rand -hex 32
mkdir -p ~/.config/rzeta-live
printf 'LIVE_URL=https://live.<your-subdomain>.workers.dev\nBEAT_TOKEN=<the same string>\n' > ~/.config/rzeta-live/env
chmod 600 ~/.config/rzeta-live/env
sed "s|__BEAT_SCRIPT__|$PWD/mac/beat.sh|" mac/dev.rzeta.live-beat.plist > ~/Library/LaunchAgents/dev.rzeta.live-beat.plist
launchctl load ~/Library/LaunchAgents/dev.rzeta.live-beat.plist
```

To stop it, `launchctl unload` the same plist; after 7 days without a beat the header line disappears. The heartbeat makes it public when the Mac is awake, so leave it off if that matters to you.

## Free-tier budget

| | per day | free allowance |
|---|---|---|
| Llama Guard calls | 48 (about 10 neurons each) | 10,000 neurons |
| KV writes | 48 state + 288 beats | 1,000 |
| Worker requests | one per README view | 100,000 |
| Cron triggers | 1 | 5 per account |
