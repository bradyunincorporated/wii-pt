# Proactive Mini-Squat Rep Coaching & GPT-Live Voice Integration

*Status: Implemented end-to-end in `wii-pt`. Verified locally with synthetic timestamped pose streams, adverse noise/occlusion/frame-gap inputs, desktop/mobile rendering, and mock GPT-Live WebRTC/data-channel sessions. Real physical webcam and live OpenAI `gpt-live-1.1` audio checks (including speech-wake standby) remain manual hardware checks — see Section 6.*

Related research: [`docs/research/proactive-coaching-temporal-architecture.md`](./research/proactive-coaching-temporal-architecture.md), [`docs/research/standing-tracking-reliability.md`](./research/standing-tracking-reliability.md), [`docs/research/standing-coach-features.md`](./research/standing-coach-features.md).

---

## 1. Architecture & Module Map

No camera frames are streamed to a model for movement comparison. MediaPipe Pose Landmarker (`lite`) runs locally on every video frame; a causal 1€ Filter and timestamped state machine segment front-facing standing mini-squats into compact per-rep records (~15 numbers), and a deterministic rule policy chooses `CORRECT`, `PRAISE`, or `SILENT`.

| File | Responsibility |
| :--- | :--- |
| `apps/frontend/src/lib/coaching-config.ts` | Isolated, replaceable engineering tunables (1€ Filter cutoffs, calibration bounds, framing/dropout/gap/scale/jump gates, segmentation thresholds, policy cooldowns/caps), user-selectable practice pace targets (`2s`, `3s`, `4s`), and spoken safety-stop keywords. |
| `apps/frontend/src/lib/one-euro.ts` | Causal 1€ Filter (`OneEuroScalar`, `OneEuroPoint2D`) driven strictly by media frame timestamps (`ms`), resetting cleanly across landmark dropouts or frame gaps `> 250 ms`. |
| `apps/frontend/src/lib/squat-tracker.ts` | Extracts normalized hip drop `d(t) = (y_hip(t) - y_hip,0) / L_torso,0` and trustworthy secondary frontal measures, runs quiet-standing baseline calibration (`L_torso,0`, `σ`, `MDC_95 = 2.77σ`), segments phases (`framing`, `calibrating`, `standing`, `descending`, `bottom`, `ascending`), and enforces 9 rep-validity/abstention gates. |
| `apps/frontend/src/lib/coaching-policy.ts` | Bounded in-RAM `SessionMemory` (`≤ 30` reps, `≤ 20` cues), deterministic `CORRECT` / `PRAISE` / `SILENT` / `FRAMING_HINT` policy, cue-overlap exclusion, 1-rephrase + fault-closure anti-nagging cap, staleness gate (`waiting_stillness → sent → audible → confirmed`), and rep comparison pair selector. |
| `apps/frontend/src/lib/voice.ts` | Preserves existing WebRTC `gpt-live-1.1` call + opt-in still snapshot delegation; adds proactive `session.commentary.append`, quiet `session.thinking.append` (suppressed during standby or in-flight delegations), `session.instructions.append` stop/opt-in rules, WebAudio RMS detection for coach output confirmation and mic VAD, and immediate local `<audio>.muted` cuts. |
| `apps/frontend/src/App.svelte` | Preserves dark, square, hairline UI and independent camera vs. voice lifecycles; adds standing-distance stage caption bar, `Mini-squat` panel with user-selected target controls, `Pause`/`Recalibrate`/`New set`/`Pain / unsteady` controls, visual two-rep comparison strip, and independent `Speak coaching cues in call` opt-in. |
| `apps/backend/server.ts` & `deploy/worker.js` | Accepts optional `allowCoaching: boolean` on `POST /api/voice/session` to set standing non-clinical coaching instructions at call startup when opted in; omits `instructions` completely when both `allowSnapshots` and `allowCoaching` are `false`. |

---

## 2. Honest Measurements, Targets & Clinical Boundary

- **No invented clinical thresholds or medical judgments:** Lowering pace is compared only against an explicit **user-selected practice target** (`2s lower (1.6s+)`, default `3s lower (2.0s+)`, or `4s lower (2.8s+)`), with a neutral deadband between fast and controlled bands so borderline reps stay silent.
- **Trustworthy frontal measures & abstention:** Per-rep summaries record `descentS`, `bottomDwellS`, `ascentS`, and normalized `depth` (`×` standing torso length). Secondary frontal measures — lateral hip shift (normalized by baseline ankle width) and relative Knee-to-Ankle Separation Ratio change (`ΔKASR`) — are gated on knee/ankle visibility (`≥ 0.65`), frame margin, and frontal shoulder-width yaw checks; when lower legs are occluded or out of frame, they report `Abstained` (`null`) rather than guessing. No raw monocular 3D knee flexion or absolute valgus angles are claimed.
- **Validity & noise rejection:** Candidate reps are logged as `rejected` (never called "bad form" or used as fault evidence) on shallow excursions (`< max(0.08, 6σ)`), frame stalls (`> 150 ms` gap during lowering or `< 15 fps`), landmark dropouts (`> 250 ms` or core visibility `< 0.65`), edge clipping, distance/scale drift (`> ±8%` torso length), sudden horizontal track jumps (`> 20%` frame width in `100 ms`), incomplete return (`> 8 s`), or secondary bounce dips (`> 30%` prominence). Three consecutive framing rejections emit one neutral setup hint with a `30 s` cooldown.
- **Immediate safety hold:** Clicking `Pain / unsteady` or speaking a symptom keyword (`pain`, `hurt`, `sharp`, `dizzy`, `lightheaded`, `faint`, `unsteady`, `falling`) halts coaching immediately, drops pending intents, mutes active coach speech, and shows calm rest guidance until manually cleared.
- **Replaceable tunables:** All numeric constants live in `apps/frontend/src/lib/coaching-config.ts` so thresholds and wording can be updated cleanly once clinician transcript synthesis and live webcam validation complete.

---

## 3. Consent Tiers & Caption-Only Mode

Each permission is independent and **off by default** beyond local device pose:

1. **Start camera (local only):** Runs MediaPipe Pose Landmarker, mini-squat calibration, rep comparison, and **Caption-only (`Caption only · on device`)** coaching entirely in the browser. Zero frames or movement numbers leave the device.
2. **Speak coaching cues in call (`allowVoiceCoaching`, default off):** During an active `gpt-live-1.1` call, permits short derived rep-measurement sentences (no camera images) to be sent via `session.commentary.append` and `session.thinking.append` (`delegation_id: null`). Unchecking mid-call immediately stops sends, converts any waiting cue to caption-only, cuts active proactive speech, and appends an opt-out instruction.
3. **Allow camera snapshots (`allowSnapshots`, default off):** Unchanged — permits one single JPEG frame via `POST /api/voice/snapshot` only when the user asks what the camera shows (`session.delegation.created`).

When voice is off, disconnected, or returns `503 Voice API is not configured`, coaching continues uninterrupted in **Caption-only mode**.

---

## 4. Proactive Voice Delivery & Staleness Cancellation

- **Sent vs. confirmed audible playback:** Sending `session.commentary.append` (and receiving `session.commentary.appended`, which OpenAI documents as confirming context injection only) marks a cue `Sent to voice · awaiting audio`. A cue advances to `Voice audible now` and `Voice heard · playback confirmed` **only** when WebAudio RMS monitoring on the incoming WebRTC track detects actual coach speech onset and completion. If no audio starts within `2.5 s` (for example while the session is in speech-wake `Standby` after `30 s` without user speech), the cue resolves honestly to `Sent to voice · no audio (caption shown)`.
- **Dropping & cutting stale speech:**
  - *Before send (`waiting_stillness`, requires `400 ms` quiet standing within `1.5 s` of rep close):* Dropped cleanly if the user speaks, starts the next rep (deferring a one-line rest summary to the next `2.4 s` rest), loses tracking confidence, pauses coaching, or hangs up.
  - *After send (`sent` or `audible`):* Since GPT-Live has no event to retract queued speech, user speech, a newly started rep (within the first `1.5 s` of playback), pause, opt-out, or safety hold immediately sets `audioElement.muted = true` locally and sends `session.instructions.append` (`delegation_id: null`) ordering the model to stop speaking. Local output unmutes only after the incoming WebRTC track's pre-mute `AnalyserNode` confirms `≥ 420 ms` of silence (bounded by a `3.8 s` safety fallback).
- **Cue overlap honesty:** Any rep whose descent began before an active cue finished playing (or before a `1.1 s` caption reading window in caption-only mode) is tagged `overlappedCueId` and excluded from before/after improvement or persistent-fault counts.

---

## 5. Setup & Local Zero-Cost Verification

From the repository root (Node.js `22.12+`):

```sh
npm ci
npm run build
npm start
```

Open `http://localhost:3000`:
- **Standard standing flow (no API key required):** Click **Start camera**, place any sturdy chair or wall **to your side** (never between you and the camera), stand tall facing the camera for ~2.5 seconds until `Calibrated` appears, and perform shallow comfortable mini-squats. Select between `2s`, `3s`, and `4s` practice lowering targets at any time.
- **Zero-cost synthetic verification (`?debug=1`):** Opening `http://localhost:3000/?debug=1` exposes `window.__wiiPtCoachDebug` (`startSyntheticCamera`, `feedPoseFrame(landmarks, timestampMs)`, `startMockVoice`, `getState`) so timestamped landmark sequences, frame-gap stalls, occlusions, and mock `oai-events` / WebAudio transitions can be verified deterministically in the browser with zero paid API calls or camera recordings. (On normal `/`, `__wiiPtCoachDebug` is not registered.)

---

## 6. Remaining Real-Hardware & Live GPT-Live Checks

Because no physical webcam recordings or paid OpenAI Live calls were run in this build environment, run the manual protocol from [`docs/research/proactive-coaching-temporal-architecture.md`](./research/proactive-coaching-temporal-architecture.md) Section 10 on the target demo laptop/phone before relying on spoken cues live:

1. **Standby append behavior (`B2` — highest priority):** Let a live `gpt-live-1.1` call sit quiet past `idle_timeout_s: 30` until `Voice` shows `Standby` (`session.paused`), then complete two fast mini-squats. Verify whether `session.commentary.append` wakes the session and speaks (`Voice heard · playback confirmed`) or stays silent (`Sent to voice · no audio (caption shown)`). If standby drops or queues appends, raise `idle_timeout_s` or keep caption-only between reps.
2. **Append-to-first-sound latency & paraphrase length (`B1`, `B6`):** Measure median time from `Sent to voice` to `Voice audible now` across 10 cues (target `≤ 1.0 s`) and count spoken words after GPT-Live paraphrasing (target median `≤ 9` words).
3. **Speakerphone echo at 2 meters (`B7`):** With laptop speakers at standing distance (~2 m) and no headphones, verify the coach's own voice does not trigger `session.input_transcript.delta` or mic VAD self-cancellation.
4. **Live webcam metronome & framing check (`A1–A4`):** With a healthy teammate at ~2.2–2.5 m in normal room lighting and side support, verify quiet-standing `σ`, 60 BPM metronome 3-beat vs. 1-beat lowering separation (`≥ 18/20` within `±0.25 s`), and clean rejection of partial dips, frame exits, and tab stutters.
