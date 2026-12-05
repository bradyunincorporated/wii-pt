# wii-pt

A voice-guided home exercise session for older adults: press Start, stand in view, and a spoken coach talks through standing side arm raises, counts them on the device with MediaPipe Pose Landmarker, asks how it felt and keeps a diary in the browser. The coach is an OpenAI `gpt-live-1.1` voice session that hands harder questions to `gpt-6.1-terra` through a narrow Node.js / Cloudflare Worker backend. The earlier measurement dashboard (mini-squat timing, coaching visuals, image upload) remains as the lab view at `/?lab=1`.

> **Pitch Deck:** [View Slides on GitHub (PDF)](docs/pitch/wiipt-pitch-deck.pdf) · [Original Interactive HTML Deck](docs/pitch/wiipt-pitch-deck.html) *(download and open locally for animations and speaker notes)*

## Architecture

![wii-pt architecture: camera, pose tracking, coach session and diary stay on the device; voice audio goes to OpenAI live voice, and call setup, questions and an optional single photo go through the server to OpenAI](docs/architecture/wii-pt-architecture.svg)

Video is analysed in the browser and never uploaded. Voice audio goes straight to OpenAI during a session; the server only sets up the call and passes questions to the thinking model, with one still photo when that setting is switched on (off by default). Edit the diagram by opening [docs/architecture/wii-pt-architecture.excalidraw](docs/architecture/wii-pt-architecture.excalidraw) in [Excalidraw](https://excalidraw.com).

See:
- [docs/pose-landmarker.md](docs/pose-landmarker.md) for local pose tracking behaviour, asset sources and licences.
- [docs/proactive-coaching.md](docs/proactive-coaching.md) for local mini-squat temporal coaching, consent tiers, caption-only mode, proactive voice events, and verification steps.
- [docs/coaching-visuals.md](docs/coaching-visuals.md) for the three independently togglable 3D coach, spatial target arc, and illustrative target muscle visuals and their code/asset licences.
- [docs/gpt-live-call-button-plan.md](docs/gpt-live-call-button-plan.md) for the WebRTC voice call and opt-in single-frame snapshot endpoints.
- [docs/guided-session.md](docs/guided-session.md) for the voice-guided participant session, its tracker seam and recovery behaviour.
- [docs/voice-thinking.md](docs/voice-thinking.md) for the live voice to thinking model path, the fast setting, entitlement and cost.
- [docs/hosting.md](docs/hosting.md) for Cloudflare Worker PIN gate and runtime secrets.

Use Node.js 22.12 or later. From the repository root:

- `npm ci` installs dependencies.
- `npm run dev` starts both apps. Open the Vite URL printed in the terminal.
- `npm run build && npm start` serves the built page and API together on port 3000 (override with `PORT`).

`dev` and `build` first run `npm run assets`, which downloads the pose model once (about 6 MB, checked against a pinned SHA-256) and copies the MediaPipe runtime and HeadAudio worklet/model into `apps/frontend/public/mediapipe/`.

To verify manually without any API key, open `/`, press "Start camera", allow access, and stand tall facing the camera for 2–3 seconds (with any support chair placed to your side): the skeleton follows you, baseline calibration completes, and mini-squat lowering pace is compared on-device with live captions. Pressing "Stop" turns the camera light off immediately. `/api/health` returns `{"status":"ok"}`. Cameras and microphones need `localhost` or https.
