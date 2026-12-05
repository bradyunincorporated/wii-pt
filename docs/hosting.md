# Team demo hosting

The Cloudflare Worker serves the built Svelte app, `/api/health`, and the PIN-gated `/api/voice/*` endpoints. It does not run the Express server. All requests, including model, WASM, and voice API routes, pass through the PIN gate first. Camera frames stay on the device unless the user explicitly enables on-demand voice snapshots. This shared PIN is for demo access, not patient records.

## First deployment

From the repo root, with a Cloudflare account token authorized for Workers Scripts Edit:

```sh
npm ci
npm run build
npx wrangler deploy
npx wrangler secret put TEAM_PIN
npx wrangler secret put SESSION_KEY
npx wrangler secret put OPENAI_API_KEY
```

Use a random numeric PIN and a strong independent random session key (for example `openssl rand -hex 32`). `TEAM_PIN`, `SESSION_KEY`, and `OPENAI_API_KEY` are runtime secrets; never put them in git or in frontend environment variables. Optional overrides `OPENAI_LIVE_MODEL` (default `gpt-live-1.1`) and `OPENAI_VISION_MODEL` (default `gpt-6.1-terra`) can be set as Worker vars or local shell env vars. The thinking model runs on OpenAI Fast mode by default (`OPENAI_THINKING_SERVICE_TIER=fast`, about twice Standard token prices); see [voice-thinking.md](voice-thinking.md) for the accepted values, entitlement and cost. Until `TEAM_PIN` and `SESSION_KEY` exist the Worker refuses all requests; without `OPENAI_API_KEY` the voice endpoints return `503`. Rotating `TEAM_PIN` or `SESSION_KEY` invalidates existing sessions. Unlock cookies last seven days; login and voice routes limit attempts per IP.

## Automatic deploys

In the Worker's Cloudflare **Settings → Builds**, connect the private `wii-pt` GitHub repo, selecting **main** as the production branch. Grant the Cloudflare GitHub App access only to this repository if needed. Set build command `npm run build` and deploy command `npx wrangler deploy`; use Node 22.12+ and disable branch previews. The build token needs permission to deploy this Worker. Configure secrets on the Worker, not in the build. Confirm the first Git-triggered build publishes the expected commit and check a fresh private window: direct model and app requests must require the PIN.
