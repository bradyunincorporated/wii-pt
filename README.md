# wii-pt

A Svelte page that runs MediaPipe Pose Landmarker on a live camera view or an uploaded image, entirely in the browser, with optional local 3D coach, spatial target arcs, and illustrative target muscle visuals, plus a Node.js backend written in TypeScript with Effect. See [docs/pose-landmarker.md](docs/pose-landmarker.md) and [docs/coaching-visuals.md](docs/coaching-visuals.md) for behaviour, asset sources and licences.

Use Node.js 22.12 or later. From the repository root:

- `npm ci` installs dependencies.
- `npm run dev` starts both apps. Open the Vite URL printed in the terminal.
- `npm run build && npm start` serves the built page and API together on port 3000 (override with `PORT`).

`dev` and `build` first run `npm run assets`, which downloads the pose model once (about 6 MB, checked against a pinned SHA-256) and copies the MediaPipe runtime into `apps/frontend/public/mediapipe/`.

To verify manually, open `/`, press "Start camera" and allow access: the skeleton should follow you, and "Stop" should turn the camera light off. `/api/health` returns `{"status":"ok"}`. Cameras need `localhost` or https.
