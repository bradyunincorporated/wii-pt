# OpenAI `gpt-live-1.1` Call MVP & Camera Snapshot Architecture

*Status: Implemented in `wii-pt` alongside proactive local mini-squat coaching ([`docs/proactive-coaching.md`](./proactive-coaching.md)); unverified against live OpenAI API or physical mic/webcam — see Section 5.*

## 1. Architecture & File Map

Production (`deploy/worker.js` + `wrangler.jsonc`) serves the built Svelte app and `/api/*` behind the `__Host-wii-session` PIN cookie gate and does **not** run Express. Local dev (`apps/frontend/vite.config.ts`) proxies `/api` to `apps/backend/server.ts`. Both servers implement the same three narrow voice endpoints so `OPENAI_API_KEY` never enters the browser.

| File | Responsibility |
|---|---|
| `deploy/worker.js` | PIN-gated `POST /api/voice/session`, `/api/voice/hangup`, and `/api/voice/snapshot` with `Origin` check, `VOICE_LIMIT`, strict JSON/MIME/size caps, and `Cache-Control: private, no-store`. |
| `wrangler.jsonc` | Adds `VOICE_LIMIT` rate-limit binding (`20` req / `60s` per IP) alongside `LOGIN_LIMIT`. |
| `apps/backend/server.ts` | Matching Express routes with per-IP rate limiting and size caps for local `npm run dev`. |
| `apps/frontend/src/lib/voice.ts` | WebRTC client (`startCall`, `endCall`, `notifySnapshotOptIn`, `captureVideoFrame`), `oai-events` client-delegation handler, `AbortController`, generation counter, and 10-min auto-hangup. |
| `apps/frontend/src/App.svelte` | Concise `Voice` section with one `Call` / `Cancel` / `End call` button, explicit `Allow camera snapshots` opt-in checkbox (default off), visible snapshot status, and hidden `<audio autoplay playsinline>`. Independent of Pose camera lifecycle. |
| `docs/hosting.md` | Documents `OPENAI_API_KEY` secret and optional model override env vars. |

## 2. Voice + Narrow Camera Snapshot Protocol

`gpt-live-1.1` is **audio + text only**—it does not accept image inputs directly. Visual questions use OpenAI's documented **Client Delegation** (`delegation: { type: "client" }`) paired with a narrow server-side vision endpoint:

1. **Zero-context voice by default:** Clicking `Call` requests mic permission (`echoCancellation`, `noiseSuppression`, `autoGainControl`), creates an `RTCPeerConnection` + `"oai-events"` data channel, and `POST`s `{ sdp, allowSnapshots, allowCoaching }` to `/api/voice/session`. The server calls `POST https://api.openai.com/v1/live/sessions` with `model: "gpt-live-1.1"`, `wake_policy: { type: "speech" }`, `idle_timeout_s: 30`, and `delegation: { type: "client" }`. When both `allowSnapshots` and `allowCoaching` are `false` (default), `instructions` is omitted completely. Proactive movement-coaching appends (`session.commentary.append` and `session.thinking.append` with `delegation_id: null`) are documented in [`docs/proactive-coaching.md`](./proactive-coaching.md).
2. **Full-duplex & interruption:** `gpt-live-1.1` listens and speaks simultaneously over WebRTC media tracks and handles natural barge-in natively without client-side VAD or manual `response.cancel`.
3. **On-demand still snapshot (opt-in only):**
   - Enabling `Allow camera snapshots` sets a narrow delegation instruction (at call start, or mid-call via `session.instructions.append`) telling `gpt-live-1.1` to delegate only when the user asks what is visible on their webcam right now, and never to claim motion from a still.
   - The client buffers recent user speech from `session.input_transcript.delta`.
   - When `session.delegation.created` fires, the client checks both opt-in and live webcam state (`source === "camera"`). It **never** starts the webcam silently and **never** captures uploaded images or desktop screens; if opt-in or camera is off, it immediately replies via `session.commentary.append` explaining that to the model.
   - Otherwise it captures **one fresh JPEG still** (≤768px wide, ≤350 KB `data:image/jpeg;base64,...`), shows `Inspecting 1 frame…` → `Snapshot sent (HH:MM:SS)` in the UI, and `POST`s `{ imageDataUrl, question }` to `/api/voice/snapshot`.
   - The server strictly validates the base64 JPEG data URL (rejecting remote URLs or oversized payloads), never logs or stores the frame, and calls `POST https://api.openai.com/v1/responses` (`store: false`, `max_output_tokens: 120`, default `gpt-6.1-terra`) with a strict single-still prompt ("never claim to observe movement, speed, or repetition from a still image").
   - The client feeds the returned 1–2 sentence description back via `session.commentary.append` (`delegation_id`) so `gpt-live-1.1` speaks it naturally.

## 3. Teardown, Ownership & Guardrails

- **Hangup & mid-connect cancel:** `endCall()` bumps `callGen`, aborts in-flight `fetch` calls, sends `session.close` if `oai-events` is open, stops mic tracks, closes `RTCPeerConnection`, clears `<audio>.srcObject`, and leaves the Pose camera untouched. If `/api/voice/session` resolves after cancellation, the client fires a best-effort `POST /api/voice/hangup` (`keepalive: true`) to close the orphaned session.
- **Guardrails:** Worker PIN cookie (`401` JSON on `/api/*` when expired), `Origin === url.origin` check, `VOICE_LIMIT` (20 req/min/IP), body caps (32 KB SDP / 2 KB hangup / 384 KB snapshot), `idle_timeout_s: 30` standby billing, 10-min client auto-hangup, and `store: false` on vision calls.

## 4. Required Keys & Model Access

- `OPENAI_API_KEY` (required): Worker secret (`npx wrangler secret put OPENAI_API_KEY`) or local shell env var; must have access to `POST /v1/live/sessions` (`gpt-live-1.1`) and `POST /v1/responses` (`gpt-6.1-terra`).
- Optional overrides: `OPENAI_LIVE_MODEL` (default `gpt-live-1.1`), `OPENAI_VISION_MODEL` (default `gpt-6.1-terra`).

## 5. Remaining Live Checks (Not Yet Run)

1. **Live OpenAI entitlement & handshake:** Verify `POST /v1/live/sessions` accepts `gpt-live-1.1` with omitted `instructions`/`voice` (or set an explicit voice if the live API requires one).
2. **Real-device audio & interruption:** On a real laptop and phone over HTTPS, verify clicking `Call` prompts for mic, audio plays on iOS/Safari, and speaking mid-sentence interrupts cleanly without speakerphone echo loops.
3. **Live camera snapshot flow:** With `Start camera` active and `Allow camera snapshots` checked, ask *"What is my hand doing?"*—verify `Snapshot sent` appears, the answer describes only the single still frame (no fabricated motion), and unchecking the box or turning the camera off prevents any frame upload.
4. **Mid-connect cancel & hangup:** Click `Call` then `Cancel` immediately (no audio plays, mic indicator clears); hang up an active call while camera is running (mic clears, Pose tracking keeps running).

## Primary Sources

- OpenAI Live API (`POST /v1/live/sessions`, `gpt-live-1.1`, client delegation `session.delegation.created` / `session.commentary.append` / `session.instructions.append` / `session.input_transcript.delta`, `hangup`, `idle_timeout_s`): `https://platform.openai.com/docs/guides/realtime` · `https://platform.openai.com/docs/api-reference/live`
- OpenAI Responses API (`POST /v1/responses`, `input_image` base64 JPEG): `https://platform.openai.com/docs/api-reference/responses`
