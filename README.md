# wii-pt

A blank Svelte page and a Node.js backend written in TypeScript with Effect.

Use Node.js 22.12 or later. From the repository root:

- `npm ci` installs dependencies.
- `npm run dev` starts both apps. Open the Vite URL printed in the terminal.
- `npm run build && npm start` serves the built page and API together on port 3000 (override with `PORT`).

To verify manually, open `/` for the intentionally blank page and `/api/health` for `{"status":"ok"}`.
