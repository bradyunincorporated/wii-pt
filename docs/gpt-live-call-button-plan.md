# Plan: Minimal OpenAI `gpt-live-1.1` Call Button in `wii-pt`

*Scope: Docs-only integration plan (no implementation yet). MVP goal: one Call/End button to talk live with `gpt-live-1.1` with zero context, full-duplex speaking/listening, and natural interruption.*

## 1. Architecture & File Map

Production (`deploy/worker.js` + `wrangler.jsonc`) serves the built Svelte app and `/api/health` behind a PIN cookie gate (`__Host-wii-session`) and does **not** run Express. Local dev (`apps/frontend/vite.config.ts`) proxies `/api` to `apps/backend/server.ts`. Both servers must expose the same tiny handshake route so the browser never holds `OPENAI_API_KEY`.

| File | Planned Change |
|---|---|
| `deploy/worker.js` | After the PIN cookie check, add `POST /api/voice/session` (Origin check, `VOICE_LIMIT`, 32 KB cap) → forwards SDP to `POST https://api.openai.com/v1/live/sessions` using `env.OPENAI_API_KEY`; add `POST /api/voice/hangup` → `POST /v1/live/sessions/{id}/hangup`. |
| `wrangler.jsonc` | Add a `VOICE_LIMIT` rate-limit binding (e.g., 10 requests / 60s per IP) alongside `LOGIN_LIMIT`. |
| `apps/backend/server.ts` | Add `express.json({ limit: "32kb" })` and matching `POST /api/voice/session` + `POST /api/voice/hangup` using `process.env.OPENAI_API_KEY` (returns `503` if unset) for local `npm run dev`. |
| `apps/frontend/src/lib/voice.ts` *(new)* | Self-contained WebRTC client (`startCall`, `endCall`, state `idle \| connecting \| live`, error mapping, `AbortController`, generation counter, 10-min safety cap). |
| `apps/frontend/src/App.svelte` | Add one Call/End button (independent of camera/pose), hidden `<audio autoplay playsinline>`, concise inline call status/error copy, and hook `endCall()` into `pagehide` and `onDestroy`. |
| `docs/hosting.md` | Document `npx wrangler secret put OPENAI_API_KEY` (and optional `.env` / shell var for local dev). |

## 2. OpenAI Live (`gpt-live-1.1`) Handshake & Audio Flow

1. **Click-only mic permission:** On Call click (never on mount), request `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false })`.
2. **WebRTC setup:** Create `RTCPeerConnection`, attach the mic track (`addTrack`), create the `"oai-events"` data channel, and bind `pc.ontrack` to `<audio autoplay playsinline>` (priming `.play()` inside the click gesture for iOS/Safari).
3. **Protected server handshake:** Client creates SDP offer (`createOffer` → `setLocalDescription`) and `POST`s `{ sdp }` to `/api/voice/session` with an `AbortController`. Server calls OpenAI:
   ```json
   POST https://api.openai.com/v1/live/sessions
   {
     "session": {
       "model": "gpt-live-1.1",
       "wake_policy": { "type": "speech" },
       "idle_timeout_s": 30
     },
     "transport": { "type": "webrtc", "sdp": "<client offer>" }
   }
   ```
   **Zero context:** omit `instructions`, tools, delegation, webcam frames, and pose events. Server returns `{ sessionId: data.session.id, sdp: data.transport.sdp }`.
4. **Live full-duplex & interruption:** Client applies `pc.setRemoteDescription({ type: "answer", sdp })` and enters `live` once `oai-events` opens / `session.started` arrives. `gpt-live-1.1` natively listens and speaks simultaneously over the WebRTC media tracks, distinguishing backchannels from true barge-in without client-side VAD or manual `response.cancel`.

## 3. Hangup, Teardown & Error Recovery

- **Prompt teardown (including mid-connect cancel):** One idempotent `endCall()` increments a generation counter (`callGen`), aborts the in-flight `fetch`, sends `{"type":"session.close"}` if `oai-events` is open, stops all mic tracks, closes `RTCPeerConnection`, pauses and clears `<audio>.srcObject`, and clears timers.
- **Race protection:** If `POST /api/voice/session` resolves after `callGen` bumped (user clicked Cancel while OpenAI created the session), discard the answer and send a best-effort `POST /api/voice/hangup` (`keepalive: true`) so the orphaned session closes immediately.
- **Error recovery:** Every failure (mic denied/missing/busy, `401` expired PIN cookie → reload prompt, `429` rate limit, `503` key missing, upstream/ICE disconnect) runs `endCall()`, shows one short plain-language message, and resets the button to `Call` for clean retry.

## 4. Cost & Abuse Guardrails

- **Access & rate limits:** Worker PIN cookie (`__Host-wii-session`) + strict `Origin === url.origin` check + `VOICE_LIMIT` (10 starts/min/IP) + 32 KB request cap.
- **Billing caps:** `idle_timeout_s: 30` + `wake_policy: { type: "speech" }` drops idle billing from **$0.05/min** active to **$0.02/min** standby; client auto-hangs up at **10 min**; set a hard monthly spend limit on the OpenAI project.

## 5. Manual Acceptance Checks (Once Implemented)

1. **Idle privacy:** Page load triggers zero mic prompts and zero network calls to `/api/voice/*`.
2. **Auth gate:** Unauthenticated `POST /api/voice/session` returns `401` on Cloudflare Worker.
3. **Start & talk:** Clicking `Call` prompts for mic, connects in <3s, and plays live voice response.
4. **Natural interruption:** Speaking over the assistant mid-sentence causes it to yield and respond to the interruption without echo-looping itself on laptop/phone speakers.
5. **Cancel while connecting:** Clicking `Cancel` immediately after `Call` aborts handshake, releases the mic indicator, and plays zero audio.
6. **Clean hangup & retry:** Clicking `End call` (or closing the tab) stops audio immediately, releases the mic indicator, and allows starting a second call cleanly; camera/pose demo remains unaffected.

## 6. Prerequisites & Unverified Items (Do Not Assume)

- **OpenAI API key & `gpt-live-1.1` entitlement:** Requires an OpenAI project key with `POST /v1/live/sessions` and `gpt-live-1.1` enabled (not verified in this repo); also confirm on first live call whether omitting `instructions` and `audio.output.voice` is accepted or needs an explicit default voice (e.g., `"marin"`).
- **Live hosting secret & binding:** Requires deploying `wrangler.jsonc` (`VOICE_LIMIT`) and setting `OPENAI_API_KEY` on the Cloudflare Worker (`wrangler secret put OPENAI_API_KEY`) for HTTPS testing.
- **Real-device audio check:** Requires testing speakerphone echo cancellation and Safari/iOS WebRTC autoplay on an actual phone and laptop (cannot be verified in headless tests).

## Primary Sources

- OpenAI Live API & WebRTC (`POST /v1/live/sessions`, `gpt-live-1.1`, `session.close`, `hangup`, `idle_timeout_s` / `wake_policy`): `https://platform.openai.com/docs/guides/realtime` · `https://platform.openai.com/docs/api-reference/live`
- Repo context: `deploy/worker.js`, `wrangler.jsonc`, `apps/backend/server.ts`, `apps/frontend/src/App.svelte`, `docs/hosting.md`
