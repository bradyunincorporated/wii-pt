# Team demo hosting

The Cloudflare Worker serves the built Svelte app and `/api/health`. It does not run the Express server. All requests, including model and WASM assets, pass through the PIN gate first. Camera frames stay on the device. This shared PIN is for demo access, not patient records.

## First deployment

From the repo root, with a Cloudflare account token authorized for Workers Scripts Edit:

```sh
npm ci
npm run build
npx wrangler deploy
npx wrangler secret put TEAM_PIN
npx wrangler secret put SESSION_KEY
```

Use a random numeric PIN and a strong independent random session key (for example `openssl rand -hex 32`). Both are runtime secrets; never put them in git or in frontend environment variables. Until both exist the Worker refuses all requests. Rotating either invalidates existing sessions. Unlock cookies last seven days; the login path limits attempts per IP.

## Automatic deploys

In the Worker's Cloudflare **Settings → Builds**, connect the private `wii-pt` GitHub repo, selecting **main** as the production branch. Grant the Cloudflare GitHub App access only to this repository if needed. Set build command `npm run build` and deploy command `npx wrangler deploy`; use Node 22.12+ and disable branch previews. The build token needs permission to deploy this Worker. Configure secrets on the Worker, not in the build. Confirm the first Git-triggered build publishes the expected commit and check a fresh private window: direct model and app requests must require the PIN.
