# wii-pt

A Svelte page that runs MediaPipe Pose Landmarker on a live camera view or an uploaded image, times front-facing standing mini-squat reps locally in the browser with on-screen captions and rep-to-rep comparisons, offers three independently togglable local coaching visuals (3D coach avatar, spatial target arcs, and illustrative target muscle guide), and optionally connects to an OpenAI `gpt-live-1.1` voice session through a narrow Node.js / Cloudflare Worker backend.

See:
- [docs/pose-landmarker.md](docs/pose-landmarker.md) for local pose tracking behaviour, asset sources and licences.
- [docs/proactive-coaching.md](docs/proactive-coaching.md) for local mini-squat temporal coaching, consent tiers, caption-only mode, proactive voice events, and verification steps.
- [docs/coaching-visuals.md](docs/coaching-visuals.md) for the three independently togglable 3D coach, spatial target arc, and illustrative target muscle visuals and their code/asset licences.
- [docs/gpt-live-call-button-plan.md](docs/gpt-live-call-button-plan.md) for the WebRTC voice call and opt-in single-frame snapshot endpoints.
- [docs/hosting.md](docs/hosting.md) for Cloudflare Worker PIN gate and runtime secrets.

Use Node.js 22.12 or later. From the repository root:

- `npm ci` installs dependencies.
- `npm run dev` starts both apps. Open the Vite URL printed in the terminal.
- `npm run build && npm start` serves the built page and API together on port 3000 (override with `PORT`).

`dev` and `build` first run `npm run assets`, which downloads the pose model once (about 6 MB, checked against a pinned SHA-256) and copies the MediaPipe runtime and HeadAudio worklet/model into `apps/frontend/public/mediapipe/`.

To verify manually without any API key, open `/`, press "Start camera", allow access, and stand tall facing the camera for 2–3 seconds (with any support chair placed to your side): the skeleton follows you, baseline calibration completes, and mini-squat lowering pace is compared on-device with live captions. Pressing "Stop" turns the camera light off immediately. `/api/health` returns `{"status":"ok"}`. Cameras and microphones need `localhost` or https.
