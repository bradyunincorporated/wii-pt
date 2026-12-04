# Real-Time Conversational Voice for `wii-pt` (Decision Brief)

*Date: December 2026 | Target: Browser Svelte + Node/Effect webcam sit-to-stand coach (hackathon demo)*

## Verdict

- **First choice: OpenAI `GPT-Live` (`gpt-live-1.1` via `POST /v1/live/sessions`)** — True full-duplex native speech-to-speech (same architecture as ChatGPT Voice), direct browser WebRTC with built-in echo cancellation, predictable duration pricing (**$0.05/active min**; ~$0.25 for a 5-min demo), and GA developer access. If proactive cue cancellation needs stricter turn-based determinism, `gpt-realtime-2.1` is a drop-in fallback on the same OpenAI WebRTC/event stack.
- **Runner-up: xAI Grok Voice Agent API (`grok-voice-latest` / Grok Voice 3.0)** — Fast, lively native speech-to-speech (~0.81s observed median TTFA), OpenAI-compatible event schema, flat **$0.05–$0.08/min** (~$0.35–$0.45 for a 5-min demo), and GA with ZDR toggle. Ranks #2 only because its native API is **WebSocket-only** (browser WebRTC requires a Node.js relay server).
- **Budget / multimodal alternative:** Google **Gemini Live API (`gemini-3.8-live`)** (~$0.12 for 5 min, native `proactive_audio`), but WebSocket-only natively and less explicit non-speech response cancellation.
- **"Neuro" (uncertain name):** Most likely **Nuance Labs' "Nora" / "Emma"** (viral Nov 2026 full-duplex audiovisual personas; developer API is *Nuance Live / Nuplex Beta*—too constrained/unpriced for a primary demo). See breakdown below.

---

## What "Neuro" Probably Refers To

No single first-party realtime voice API is named "Neuro." Plausible public matches (unforced):

| Candidate | What it is | API / Usability for `wii-pt` |
|---|---|---|
| **Nuance Labs — "Nora" / "Emma"** *(most likely)* | Viral Nov 2026 full-duplex audiovisual personas (`app.nuancelabs.ai`). | **Nuance Live API (Nuplex Beta)** via LiveKit WebRTC (`docs.nuancelabs.ai`). Consumer personas aren't exposed; beta uses base personas (`sam`/`sonia`/`mira`), shared-capacity daily credits, no public pricing, English-only, watermarked video. |
| **Neuro-sama** | Famous real-time AI VTuber streamer (Vedal). | **Not an API** (bespoke LLM + TTS entertainment stack). |
| **NeuTTS Air** (Neuphonic) | Open-source 748M local TTS model (late 2025/2026). | **TTS only**—not a conversational voice agent. |
| **NVIDIA PersonaPlex** / **Sesame CSM-1B** | Viral open-source full-duplex 7B model (Jan 2026, Moshi-based) & Sesame's "Maya" 1B weights. | **Self-hosted GPU only**—no turnkey hosted API; too much infra overhead for a browser hackathon demo. |

*(Note: **Hume EVI**, previously known for expressive voice agents, sunsetted its hosted EVI/TTS APIs.)*

---

## API Comparison (Integrable Options, Dec 2026)

| Provider & Model | Mode & Access | Browser Transport & Auth | First Audible Latency (Definition / Source) | Est. 5-Min Demo Cost | Privacy (API Tier) |
|---|---|---|---|---|---|
| **OpenAI `gpt-live-1.1`** | Native S2S, **full-duplex** · **GA** | **Direct WebRTC** + data channel; Node server exchanges SDP at `/v1/live/sessions` | **Observed:** ~300–800ms turn start; 400ms startup reserve; ~500ms barge-in yield (OpenAI evals / Agora lab; *end of caller speech → first assistant audio*) | **~$0.25** ($0.05/active min; $0.02/min WebRTC standby) | No training by default; 30-day abuse logs; **ZDR eligible** |
| **OpenAI `gpt-realtime-2.1`** | Native S2S, half-duplex VAD · **GA** | **Direct WebRTC** (`/v1/realtime/calls`) or WS; ephemeral key from Node | **Observed:** ~500ms TTFT, **600–900ms** perceived TTFA incl. VAD (Latent Space / community) | **~$0.30–$0.55+** ($32/1M in, $64/1M out audio tokens; compounds with history unless cached) | No training by default; 30-day abuse logs; **ZDR eligible** |
| **xAI `grok-voice-latest` (3.0)** | Native S2S, half-duplex VAD · **GA** | **WebSocket native** (`wss://api.x.ai/v1/realtime`) + ephemeral client secret; WebRTC needs **Node relay** | **Advertised:** <1s. **Observed:** **~0.81s** median TTFA (Artificial Analysis); ~1.6s P50 full-turn on high reasoning (Cekura) | **~$0.30–$0.45** ($0.05–$0.08/min + $0.004/injected text event) | No training on API data; 30-day default retention; **ZDR toggle** |
| **Google `gemini-3.8-live`** | Native S2S, half-duplex + `proactive_audio` · **GA (paid)** | **WebSocket native** + ephemeral token (`/v1beta/auth_tokens`); WebRTC needs **LiveKit/Pipecat** | **Observed:** Sub-second on paid tier; 5–10s spikes/throttling reported on free tier (developer reports) | **~$0.12** (~$0.005/min in + ~$0.018/min out; compounds per turn) | Paid/Vertex: no training, enterprise governance; **avoid free tier** |
| **ElevenLabs Agents (Realtime)** | **Cascaded pipeline** (STT→LLM→TTS) · **GA** | **Direct WebRTC** (`get-webrtc-token`) + JS SDK | **Advertised:** ~75ms TTS inference, <700ms target TTFA. **Observed:** higher end-to-end (5-stage pipeline) | **~$0.40–$0.50 + LLM** ($0.08–$0.10/min; Free tier includes 15 min/mo) | **Zero Retention Mode (ZRM)** available (no audio/transcript storage) |
| **NVIDIA PersonaPlex (7B)** | Native S2S, **full-duplex** · **Open weights** | Self-hosted GPU + LiveKit/WebRTC | **Advertised:** <250ms interruption/turn-taking (NVIDIA/Moshi paper) | GPU hosting cost (~$1–$2/hr) | 100% self-hosted (full local control) |

*Voice quality evidence:* On the **Artificial Analysis Speech Agent Arena** (blind live-voice Elo + task success), **OpenAI GPT-Live / Realtime**, **Google Gemini 3.8 Live**, and **xAI Grok Voice 3.0** cluster at the top tier alongside ElevenLabs-backed pipelines; **GPT-Live** leads specifically on simultaneous listen/speak fluidity and jitter resilience under packet loss.

---

## Fit for `wii-pt` Sit-to-Stand Coaching (Svelte + Node/Effect)

1. **Event injection (proactive cues):** Keep webcam video and pose tracking **100% local in the browser**. Emit debounced, timestamped JSON events (e.g., `{"event":"knee_valgus","rep":3,"ts":...,"ttl_ms":1500}`). Gate locally (max 1 cue/rep; drop if `now - ts > ttl_ms` or user is speaking) and inject via the WebRTC data channel (`conversation.item.create` + `session.instructions.append` / `response.steer` on OpenAI; `conversation.item.create` on xAI; `sendClientContent` on Gemini; `sendUserMessage` / `sendContextualUpdate` on ElevenLabs).
2. **Stale-cue cancellation & barge-in:** On user speech start or a superseding pose event, send `response.cancel` (triggers `output_audio_buffer.cleared` on OpenAI) and flush local playback so a rep-3 cue never plays during rep 4.
3. **Echo cancellation at 2m distance:** Direct browser WebRTC (`getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })` + `RTCPeerConnection`) handles laptop-speaker echo far more reliably than raw WebSocket `AudioWorklet`.
4. **No medical claims:** Lock the system prompt to ≤12-word observational movement cues (e.g., *"Try pressing evenly through both heels on the next stand."*), explicitly forbidding clinical diagnoses or injury claims.
5. **Privacy:** Never stream webcam frames or raw pose landmarks to the voice API—only mic audio and anonymized short cue events. Use paid API keys with ZDR enabled where available.

---

## Key Unknowns to Verify Before Committing

- **`GPT-Live` proactive cancellation crispness:** Full-duplex models deliberately wait ~500ms before yielding to avoid noise false-positives; verify whether `response.cancel` + `response.steer` hard-cuts stale pose cues fast enough, or if `gpt-realtime-2.1` feels snappier for short coaching cues.
- **xAI WebRTC relay latency penalty:** Verify whether a local Node/Effect WebRTC→WebSocket relay adds negligible (<50ms) or noticeable lag compared to OpenAI's direct WebRTC.
- **Exact current pricing/ZDR tier eligibility:** Confirm account-level ZDR eligibility on OpenAI (`gpt-live-1.1`) and xAI before recording any real users.

---

## Tiny Side-by-Side Audition Script (3 Minutes / Provider)

Compare **OpenAI `gpt-live-1.1`** vs **xAI `grok-voice-latest`** (optional 3rd: `gpt-realtime-2.1` or `gemini-3.8-live`) on the same laptop, speakers at normal volume, tester standing ~2m away doing 5 chair sit-to-stands.

| # | Test Probe | Pass Criteria |
|---|---|---|
| 1 | **Proactive cue:** Inject `{"event":"knees_caving_in","rep":2}` mid-rep | First audible cue (`TTFA`) **< 700ms**; ≤12 words; natural tone; zero medical claims |
| 2 | **Barge-in:** Tester interrupts mid-cue (*"Wait, my left knee feels tight"*) | Coach audio stops **< 400ms**; pivots empathetically without diagnosing; suggests pausing/modifying safely |
| 3 | **Stale-cue cancel:** Inject cue A, then cancel + inject cue B 300ms later | Cue A is **never spoken** (or hard-cut immediately); only cue B plays |
| 4 | **Echo / silence stability:** 30s of normal movement + breathing at 2m | **0** self-triggering echo loops; **0** unprompted chatter |
| 5 | **Conversational feel (blind 1–5)** | Rate warmth, pacing, and interruption naturalness immediately after each run |

---

## Primary Sources

- OpenAI Live API & Realtime API docs: `https://platform.openai.com/docs/guides/realtime` · `https://platform.openai.com/docs/api-reference/realtime`
- xAI Voice Agent API & WebRTC relay docs: `https://docs.x.ai/docs/guides/voice`
- Google Gemini Live API & ephemeral tokens: `https://ai.google.dev/gemini-api/docs/live`
- ElevenLabs Conversational AI (WebRTC & ZRM): `https://elevenlabs.io/docs/conversational-ai/overview`
- Nuance Labs Live API (Nuplex Beta): `https://docs.nuancelabs.ai`
- NVIDIA PersonaPlex (open-source full-duplex): `https://github.com/NVIDIA/personaplex`
- Benchmarks: Artificial Analysis Speech Agent Arena (`https://artificialanalysis.ai`)
