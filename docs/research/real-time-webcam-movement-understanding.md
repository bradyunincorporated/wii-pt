# Real-Time Webcam Movement Understanding for `wii-pt`

**Research Date:** 2026-12-04  
**Scope:** Architectural, biomechanical, privacy, licensing, and hackathon design analysis for real-time webcam movement coaching alongside follow-along exercise videos, with future extensibility toward clinician-prescribed physical therapy (PT) and elder-care mobility programs.

---

## 1. Executive Summary & Core Architectural Decision

### The Crux of the Problem
Coaching human movement live from a consumer webcam requires solving two fundamentally different perception tasks at the same time:

1. **Continuous kinematic tracking (high temporal resolution, low latency):** Measuring *how fast*, *how far*, *in what sequence*, and *how symmetrically* body segments move across repetition phases (`eccentric -> inflection -> concentric -> lock-out`), typically requiring **30–60 FPS** sampling and **<100 ms** local state updates.
2. **Contextual & semantic scene understanding (visual nuance, low frequency):** Understanding *why* a movement looks compromised when skeletal points alone are ambiguous—such as hands pushing off thighs during a chair rise, gripping a desk, using an unstable rolling chair, trunk rotation hidden by loose clothing, or misunderstanding exercise setup—and turning those observations into concise, well-timed verbal teaching moments.

### Why Neither Pure Approach Suffices Alone
Primary documentation and 2024–2026 empirical benchmarks show a sharp capability split:

- **Pure streaming multimodal APIs cannot see fast intra-rep kinematics:** Both the **Gemini Live API** (`gemini-4-live`, released 2026-12-02) and the **OpenAI Realtime API** (`gpt-realtime-2.1`) ingest live video by converting or clamping streams to **1 frame per second (1 FPS)** individual image frames `[Documented]`. During a 2.0-second squat or sit-to-stand repetition, a 1 FPS stream captures only **1–2 snapshots per rep**, aliasing peak flexion depth, bottom bounce, eccentric-to-concentric tempo ratios, and transient frontal-plane knee collapse. Situated fitness-coaching benchmarks (**QEVD**, 2024; **BioCoach**, 2026) confirm that appearance-only streaming vision-language models (VLMs) struggle both to trigger unprompted feedback at the right moment and to ground corrections in actual joint biomechanics `[Measured]`.
- **Pure on-device pose estimation lacks scene semantics and uncalibrated 3D frontal accuracy:** Browser pose models (`@mediapipe/tasks-vision` BlazePose GHUM 3D, `RTMPose` via WebGPU) run locally at **30–60 FPS** (`12–30 ms/frame`) with **zero upstream video bandwidth** `[Documented, Measured]`. They track sagittal flexion/extension timing and relative joint excursions reliably (`ICC 0.81–0.99` on 5-times Sit-to-Stand vs. Vicon motion capture `[Measured]`). However, monocular 3D depth estimation exhibits **51–55 mm** anterior–posterior root-mean-square error (RMSE) `[Measured]`, uncalibrated absolute dynamic knee valgus angles deviate by **18.83°–19.68°** against Vicon `[Measured]`, and a 33-point skeleton cannot see furniture stability, hand-on-armrest support, props, or facial strain.

### Key Decision for `wii-pt`
> **Adopt a Two-Loop Hybrid Architecture ("30 FPS Browser Kinematic Gate + Event-Driven Keyframe Multimodal Coach")** built on `wii-pt`'s **Svelte 5 / TypeScript** frontend and **Node.js / Express 5 / Effect 3** backend, while keeping **Pi** strictly **off the live frame path** as an offline/asynchronous agentic workflow for authoring exercise rubrics, analyzing anonymized dry-run telemetry, and tuning thresholds.

Specifically:
1. **Fast Loop (Client Browser, 30 FPS, 0 Cloud Spend):** Run `@mediapipe/tasks-vision` (`PoseLandmarker` Full/Lite with WebGL/GPU delegate inside a Web Worker fed by `requestVideoFrameCallback`), smoothed by an adaptive **1€ Filter**, driving a deterministic TypeScript **phase & abstention state machine**. Perform a **3-second baseline posture calibration** so rules evaluate *relative angular excursion* rather than uncalibrated absolute monocular 3D angles.
2. **Slow Loop (Backend Effect Service, Rep-Boundary Triggered, Bandwidth-Scheduled):** Maintain a local ring buffer of recent frames in browser memory. Only when the local state machine detects a persistent, visible form deviation (e.g., across ≥2 consecutive reps) *and* passes all visibility/abstention gates, send a compact **3-frame phase-aligned composite strip** (`[start, peak-inflection, lock-out]`, ~60–120 KB total JPEG) plus structured kinematic JSON to the Node/Effect backend for multimodal verification (`gemini-4-hydrogen` or `gemini-4-neon` structured JSON output, or `gemini-4-live` for low-latency spoken delivery) and deliver **terminal post-rep feedback** within **0.7–1.5 s** of rep completion.
3. **Pedagogical & Clinical Alignment:** Motor-learning systematic reviews (Guidance Hypothesis and Bandwidth Feedback) establish that **intermittent post-rep terminal cues** outperform continuous mid-rep verbal commentary for skill retention and dual-task safety, especially in rehabilitation and older adults `[Measured]`.

---

## 2. Epistemic Labeling Convention

Throughout this report, claims are explicitly tagged to separate vendor specifications, peer-reviewed empirical measurements, and engineering calculations:

- **`[Documented]`** — Explicitly stated in dated official vendor documentation, API specifications, W3C standards, regulatory guidance, or software licenses.
- **`[Measured]`** — Empirically reported in peer-reviewed biomechanics validation studies (against optical motion capture such as Vicon) or published ML benchmarks.
- **`[Estimate]`** — Engineering calculation derived from documented token formulas, payload sizes, or typical hardware/network envelopes, with assumptions stated inline.

---

## 3. Comparison of Viable Architectural Families

```mermaid
flowchart LR
  Cam["Webcam 720p @ 30 FPS"]
  subgraph A["1. On-Device Pose Only"]
    A1["MediaPipe / RTMPose (WebGPU/WebGL)"] --> A2["1€ Filter + Phase FSM"] --> A3["Canned Audio/Visual Cue"]
  end
  subgraph B["2. Sampled Clips / Keyframes to VLM"]
    B1["1-4 FPS Ring Buffer / Short MP4"] --> B2["HTTP/SSE Multimodal VLM"] --> B3["Generated Text + TTS"]
  end
  subgraph C["3. Continuous Streaming Live VLM"]
    C1["1 FPS JPEG + PCM Audio Stream"] --> C2["WebSocket/WebRTC Live Model"] --> C3["Native Streaming Audio"]
  end
  subgraph D["4. Hybrid Kinematic Gate + VLM (Recommended)"]
    D1["30 FPS On-Device Pose + Ring Buffer"] --> D2["Phase FSM + Abstention Gate"]
    D2 -- "Instant tempo / framing UI" --> D3["Local Overlay & Ticks (<50 ms)"]
    D2 -- "Triggered 3-Keyframe Strip + Kinematics JSON" --> D4["Node/Effect VLM Verifier + TTS (0.7-1.5 s)"]
  end
  Cam --> A1
  Cam --> B1
  Cam --> C1
  Cam --> D1
```

### 3.1 Side-by-Side Architecture Matrix

| Dimension | 1. On-Device Pose + Temporal Rules | 2. Sampled Images / Short Clips to VLM | 3. Continuous Streaming Multimodal Live API | 4. Hybrid: 30 FPS Local Pose + Event-Gated VLM |
| :--- | :--- | :--- | :--- | :--- |
| **Representative Stack** | `@mediapipe/tasks-vision` v1.3.0 (`PoseLandmarker`) or `RTMPose` (`onnxruntime-web` v1.31.1 WebGPU) + `1€ Filter` + FSM | 2–3 s MP4 clip (`fps: 4–8`) or multi-frame grid over HTTP to `gemini-4-hydrogen` / `gemini-4-neon` / Claude Vision / GPT Vision | `gemini-4-live` (`proactiveVideo: true`) via WebSockets or OpenAI `gpt-realtime-2.1` via WebRTC; or self-hosted `Qwen3-Omni` / `MiniCPM-o` | Browser `PoseLandmarker` (30 FPS) + Phase FSM + Ring Buffer -> Node/Effect backend -> VLM verification on triggered keyframe triplet + TTS |
| **Effective Visual Sampling Rate** | **30–60 FPS** `[Measured]` (hardware-bound, drops frames gracefully in `LIVESTREAM` mode `[Documented]`) | **2–8 FPS** on uploaded short clips (`fps` configurable `(0, 24]` in Gemini static video mode `[Documented]`) | **Max 1 FPS** in Gemini Live API `[Documented]`; **1 FPS** recommended image-gateway rate in OpenAI Realtime `[Documented]`; up to **10 FPS** self-hosted `MiniCPM-o` `[Documented]` | **30 FPS** continuous kinematics + **3 exact phase keyframes** (`eccentric`, `inflection`, `lock-out`) per triggered fault |
| **Temporal Order & Velocity Fidelity** | **High:** Captures angular velocity, eccentric/concentric ratio, pause duration, and rep count `[Measured]` | **Moderate:** Preserves sequence inside the clip if frame-indexed, but blind between sampled windows | **Low:** 1 FPS aliases sub-second phases, misses peak squat/chair touch-down, and blurs eccentric vs. concentric order | **High:** 30 FPS local state machine anchors exact inflection timestamps and selects true peak frames for VLM inspection |
| **Non-Skeletal Scene Context** | **None:** Blind to chair arms, rolling casters, hand push-off, props, loose-cloth fold, or facial grimace | **High:** Full RGB access to hands, furniture, props, posture under baggy clothing, and environment | **High (at 1 FPS):** Sees room setup, props, and gross posture changes; supports natural voice barge-in | **High on Demand:** VLM inspects high-salience RGB keyframes alongside pre-computed joint angles and phase labels |
| **End-to-End Cue Latency** | **15–60 ms** visual/tick; **150–300 ms** local speech trigger `[Estimate]` | **1.5–4.5 s** (clip encode + upload + VLM inference + TTS) `[Estimate]` | **0.39 s** TTFA on `gemini-4-live` after trigger `[Documented]`, plus **0–1.0 s** 1 FPS sampling lag (`~0.8–1.8 s` effective) `[Estimate]` | **<50 ms** for local tempo/framing UI; **0.7–1.5 s** post-rep terminal verbal cue `[Estimate]` |
| **Upstream Media Bandwidth** | **0 kbps** during workout (`~5.5–9.4 MB` one-time cached `.task` model download `[Documented]`) | **150–600 kbps** bursty when uploading clips `[Estimate]` | **250–600 kbps** continuous (1 FPS JPEG + 16 kHz PCM audio) or **1.5–2.5 Mbps** raw WebRTC `[Estimate]` | **0 kbps** on clean reps; **~60–120 KB per triggered coaching event** (`~10–30 kbps` average) `[Estimate]` |
| **Privacy Surface** | **Minimal:** Raw video never leaves browser RAM | **Moderate:** Cropped/sampled clips traverse cloud API | **Highest Exposure:** Continuous room video + ambient home audio streamed to cloud; Gemini Live A+V sessions cap at **2 min** without session rolling `[Documented]` | **Minimized & Auditable:** Zero cloud video on clean reps; optional person-crop/face-blur before sending 3 keyframes on triggered faults |
| **Direct API Cost / 10-Min Workout** | **$0.00** `[Documented]` | **~$0.02–$0.12** (if sampling every rep) `[Estimate]` | **~$0.05–$0.25** (`gemini-4-live`) up to **$0.80–$2.50+** (`gpt-realtime-2.1` cumulative context) `[Estimate]` | **~$0.004–$0.02** (assuming 4–8 triggered teaching moments per 10-min session) `[Estimate]` |

---

### 3.2 Family 1: On-Device Pose & Temporal Tracking
Modern browser runtimes execute full-body 2D/3D pose estimation locally via WebGL and WebGPU without native installs:

- **Google AI Edge MediaPipe Pose Landmarker (`@mediapipe/tasks-vision` v1.3.0, Apache-2.0):**
  - Predicts **33 landmarks** in two simultaneous coordinate spaces: normalized image coordinates (`poseLandmarks`, `x,y in [0,1]` plus relative `z`) and metric 3D coordinates (`poseWorldLandmarks`, in meters with origin `(0,0,0)` at the hip midpoint, regressed via GHUM 3D human shape priors) plus per-landmark `visibility` scores `[Documented]`.
  - Ships three FP16 `.task` bundles containing a two-stage detector-tracker pipeline (`pose_detector.tflite` + `pose_landmarks_detector.tflite`): **Lite** (`~5.5–5.8 MB`), **Full** (`~9.0–9.4 MB`), and **Heavy** (`~30.7 MB`) `[Documented]`. Once the person ROI is acquired, subsequent frames crop from the prior frame's landmarks rather than re-running full-frame person detection, sustaining **30–60 FPS** on laptop integrated GPUs (`delegate: "GPU"`) `[Documented]`.
  - Exposes `runningMode: "LIVESTREAM"`, which automatically drops incoming frames if the previous frame is still executing to prevent latency queue buildup `[Documented]`.
- **MoveNet (`@tensorflow-models/pose-detection` v2.1.3, Apache-2.0):**
  - Predicts **17 COCO 2D keypoints** (SinglePose Lightning / Thunder). Extremely fast on low-end devices (`50+ FPS` WebGL), but lacks 3D metric world coordinates, foot/heel/toe landmarks (critical for heel-lift and ankle dorsiflexion cues), and hand orientation `[Documented]`.
- **RTMPose / RTMW (`OpenMMLab MMPose`, Apache-2.0 code) on `onnxruntime-web` (v1.31.1, MIT) with WebGPU:**
  - Uses coordinate classification (`SimCC`, `arXiv:2303.07399`, 2023) rather than heavy upsampled heatmaps, achieving **30–60+ FPS** (`<15–25 ms`) in Chrome/Edge WebGPU (`ort.webgpu.min.js`) `[Measured, Documented]`. Whole-body variants (`RTMW`) add dense hand and foot keypoints. Requires managing a separate person-bounding-box detector (`RTMDet-Nano`) in JS/TS.
- **Ultralytics YOLO-Pose (`YOLOv8-Pose` / `YOLO11-Pose`):**
  - Single-stage ONNX models that run well in WebGPU, **but are licensed under AGPL-3.0** unless a paid enterprise license is purchased `[Documented]`. Distributing AGPL model pipelines in a closed-source or commercial PT web app triggers network/distribution copyleft obligations; therefore **avoid Ultralytics YOLO-Pose for `wii-pt`**.
- **Temporal Filtering & Sequence Modeling:**
  - Raw per-frame keypoints suffer high-frequency pixel jitter when stationary. Applying the **1€ Filter** (Casiez et al., CHI 2012)—a first-order low-pass filter whose cutoff frequency adapts linearly with landmark speed ($f_c = f_{c\min} + \beta |\dot{x}|$)—suppresses static jitter with minimal lag during rapid concentric movement `[Measured]`.
  - Higher-order 2D-to-3D temporal lifters such as **MotionBERT** (`arXiv:2210.06551`, ICCV 2023, 243-frame receptive field) improve 3D joint accuracy on Human3.6M, but add multi-frame lookahead latency and carry **non-commercial dataset weight restrictions** when trained on Human3.6M `[Documented]`. For real-time exercise coaching, a causal **1€ Filter + hysteresis phase state machine + Dynamic Time Warping (DTW)** against the follow-along instructor's reference trajectory is faster, deterministic, and license-clean.

### 3.3 Family 2: Sampled Images or Short Clips to Multimodal VLMs
Instead of streaming continuously, the client captures discrete visual snapshots or short video windows and sends them via standard stateless or cached multimodal endpoints:

- **Multi-Frame Composite Grids / Phase Triplets:** Compositing 3–6 labeled frames (with burned-in timestamps and frame indices `#1 Start 0.00s`, `#2 Bottom 0.92s`, `#3 Top 1.88s`) into one image or ordered image array allows standard vision models (`gemini-4-hydrogen`, `gemini-4-neon`, `gemini-4-carbon`, Anthropic Claude, OpenAI Vision) to compare body geometry across movement phases in a single request.
- **Short Clipped Video Windows:** Gemini's Video Understanding API (`aistudio.google.com/docs/video-understanding`) defaults to `1 FPS` static extraction, **but explicitly supports custom `fps` in `(0, 24]`** in `"static"` processing mode (`66 tokens/frame` at `MEDIA_RESOLUTION_LOW` or `258 tokens/frame` at default/high resolution) `[Documented]`. A 2.5-second rep clip sampled at `6 FPS` (`15 frames`) consumes only **990 visual tokens** at low resolution (`~$0.0015` on `gemini-4-hydrogen` at `$1.50/1M` input tokens) `[Documented, Estimate]`.
- **Tradeoff:** Un-gated periodic clip polling (e.g., uploading a 3-second clip every 3 seconds) wastes tokens on clean reps, introduces `1.5–4.0 s` encoding/upload/inference latency, and risks emitting stale advice during the middle of the *next* repetition.

### 3.4 Family 3: Continuous Streaming Multimodal Models
Native bidirectional ("omni") streaming APIs hold open a persistent WebSocket or WebRTC session:

- **Google Gemini Live API (`gemini-4-live`, announced 2026-12-02):**
  - Reduces time-to-first-audio (TTFA) by over 3x vs. `gemini-3.8-live` down to **0.39 seconds**, adds configurable `thinkingLevel` (`MINIMAL`, `LOW`, `MEDIUM`, `HIGH`), supports barge-in, and introduces **Proactive Video** (`proactivity.proactiveVideo: true`), where the model monitors streamed frames silently and speaks unprompted when visual help appears useful `[Documented]`.
  - **Critical Documented Constraints for Movement Coaching (`aistudio.google.com/docs/live-api/capabilities`):**
    1. **1 FPS Hard Cap:** *"Video frames are sent as individual images (e.g., JPEG or PNG) at a specific frame rate (max 1 frame per second)."* `[Documented]`
    2. **2-Minute Video Session Ceiling:** *"Audio-only sessions are limited to 15 minutes, and audio plus video sessions are limited to 2 minutes"* unless explicit session resumption and context-window compression rolling are implemented `[Documented]`.
    3. **Server-to-Server Auth Requirement:** Live API requires server-side authentication or ephemeral token minting rather than embedding API keys in client code `[Documented]`.
    4. **Audio-Only Response Modality on Native Audio Models:** Structured JSON telemetry cannot be emitted simultaneously as the primary response modality without separate tool calls or output transcription `[Documented]`.
- **OpenAI Realtime API (`gpt-realtime-2.1` / `gpt-realtime-2.1-mini` via WebRTC):**
  - Connects over `RTCPeerConnection` (H.264 video + Opus audio + data channel), routing incoming video through an internal video-to-image snapshot gateway `[Documented]`. Developer guidance recommends clamping capture to **`1 FPS`** (`frameRate: { ideal: 1 }`) because sequential image tokens accumulate across conversational turns in context, causing rapid cost escalation at higher rates (`~$5.00/1M` image input, `$32/1M` audio input, `$64/1M` audio output on flagship tiers) `[Documented, Measured]`.
- **Open-Weight Streaming Video/Omni Models (Self-Hosted GPU Required):**
  - **Qwen2.5-Omni** (`arXiv:2503.20215`, Mar 2025) & **Qwen3-Omni** (`arXiv:2509.17765`, Sep 2025, Apache-2.0): Dual "Thinker-Talker" architecture with Time-aligned Multimodal RoPE (`TMRoPE`) achieving **~234 ms** cold-start first audio packet latency on dedicated server GPUs `[Measured]`.
  - **MiniCPM-o** (OpenBMB, up to v4.5 in 2026, Apache-2.0): Full-duplex streaming supporting up to **10 FPS** video inspection over WebRTC when backed by dedicated GPU inference `[Documented]`.
  - **VideoLLM-online** (`arXiv:2406.11816`, Jun 2024), **LiveCC-7B** (`arXiv:2504.16030`, Apr 2025), and **QEVD** (`arXiv:2407.08101`, Jul 2024): Academic benchmarks explicitly studying live streaming commentary and fitness coaching. **QEVD** demonstrated that off-the-shelf VLMs struggle severely on situated asynchronous timing (*deciding whether to stay silent vs. interrupt now*), frequently hallucinating errors during normal transitions or speaking too late `[Measured]`.

### 3.5 Family 4: Hybrid Biomechanics-Grounded VLM Architectures (State of the Art)
Recent 2025–2026 research converges directly on combining explicit skeletal kinematics with VLM reasoning:

- **BioCoach ("From 3D Pose to Prose", `arXiv:2603.26938`, 2026-03-27):** Fuses 3D skeletal kinematics, an exercise-specific degree-of-freedom (DoF) selector, cycle/phase detection, and individualized morphometrics with a vision-language backbone on the **QEVD-bio-fit-coach** benchmark. Against a fine-tuned appearance-only streaming VLM (`Stream-VLM`), BioCoach improved biomechanical accuracy (`LLM-Bio-Acc`) by **+89.5%**, `METEOR` by **+262.8%**, and `ROUGE-L` by **+179.6%** while preserving real-time temporal triggering; ablating explicit motion-quality kinematics caused a **~57% drop** in `METEOR` (`3.26 -> 2.04` bio-accuracy) `[Measured]`.
- **LiFT (Lightweight Fitness Transformer, `arXiv:2506.06480`, 2025-06-06)** & **BioGait-VLM (`arXiv:2603.08564`, 2026-03-09):** Reinforce the same architectural finding in remote physical training and clinical gait assessment: explicit kinematic cycle segmentation + structured joint constraints dramatically curb VLM spatial hallucinations while preserving natural-language explainability `[Measured]`.

---

## 4. Technical & Clinical Deep Dive

### 4.1 What Models Actually Observe: Temporal Order, Depth Ambiguity & Occlusion

#### A. Temporal Order and Aliasing
A standard bodyweight rehabilitation exercise repetition lasts **1.6 to 3.5 seconds** (`0.8–1.5 s` eccentric, `0.1–0.3 s` isometric inflection, `0.7–1.5 s` concentric).
- At **1 FPS** (Gemini Live / OpenAI Realtime), the Nyquist limit is **0.5 Hz**—slower than the repetition frequency itself! A user who drops uncontrolled ("plops") into a chair in `0.35 s` looks identical at `t = 1.0 s` (standing) and `t = 2.0 s` (seated) to a user who descended smoothly over `0.95 s`. Worse, without explicit frame timestamps, static multi-image VLMs frequently confuse concentric ascent frames with eccentric descent frames.
- At **30 FPS** locally (`33.3 ms` inter-frame interval), a 2-second rep yields **60 samples**, resolving velocity zero-crossings within `±35 ms`, measuring eccentric-to-concentric duration ratios, and pinpointing the exact millisecond of minimum hip/knee angle to extract the true bottom-of-rep RGB frame.

#### B. Monocular Depth Ambiguity & Perspective Foreshortening
Recovering 3D joint angles from a single 2D webcam is mathematically ill-posed under perspective projection:
- **Axis-Asymmetric Error:** In a May 2025 clinical validation comparing MediaPipe against **Vicon** optical motion capture during the **Five-Times Sit-to-Stand (`5xSTS`)** test in older adults with Degenerative Lumbar Disease (mean age `70.00 ± 8.08` years) and healthy controls (`PMC12115460`), test–retest reliability (`ICC: 0.81–0.99`) and trajectory correlation (`r: 0.75–0.99`) were high, and medial–lateral RMSE was **7.88–8.54 mm**—but **anterior–posterior (depth) RMSE jumped 6x to 51.20–54.55 mm** `[Measured]`.
- **Absolute vs. Relative Frontal Angles:** In an August 2024 validation of MediaPipe Pose against **Vicon MX** for dynamic knee valgus (`PMC11399566`), raw **absolute knee valgus angles showed an error of 18.83°–19.68° (`p < 0.05`) and lacked concurrent validity**, because bone-landmark definitions and camera tilt bias absolute 2D/3D angles. Crucially, **normalizing by initial baseline posture (measuring angular *excursion* from initial stance)** restored statistically valid agreement and good reliability against Vicon `[Measured]`.
- **Design Implication for `wii-pt`:**
  1. Require a **30°–45° oblique three-quarter camera view** for compound lower-body exercises so neither sagittal flexion (trunk/knee bend) nor frontal tracking (knee symmetry) collapses along the optical Z-axis.
  2. Always capture a **3-second quiet baseline stance/seat calibration** before rep 1 and define kinematic thresholds primarily on **within-rep excursion ($\Delta \theta$)** and **bilateral asymmetry ($|\theta_L - \theta_R|$)** rather than raw uncalibrated 3D world degrees.

#### C. Occlusion, Truncation & Complementarity
| Failure / Scene Condition | Pure 33-Point Skeleton (`MediaPipe`) | RGB Multimodal Model (`VLM`) | Hybrid Mitigation |
| :--- | :--- | :--- | :--- |
| **Laptop desk FOV truncating ankles/feet** | Hallucinates off-screen ankle coordinates with low `visibility` (`<0.5`) `[Documented, Measured]` | Sees feet are cut off if prompted | Gate on `ankle.visibility >= 0.65`; prompt user to step back or tilt screen before starting |
| **Hands pushing off thighs or chair armrests** | Wrist overlaps thigh in 2D, ambiguous whether hovering or bearing weight | **Clearly sees** fingers pressing into quadriceps or gripping armrests | Local wrist-to-thigh proximity triggers 3-frame VLM visual check |
| **Chair type / rolling office casters / walker** | Completely invisible to skeletal estimator | **Clearly sees** wheeled office chair, unstable stool, or assistive device | Pre-set 1-frame VLM environment setup check before exercise begins |
| **Baggy sweatpants / long tunic / dim backlighting** | Hip/knee joint centers drift by `5°–15°+`; up to `15%–16%` frames drop below confidence cutoffs `[Measured]` | Understands coarse posture, still imprecise on exact angles | Monitor confidence dropout rate; switch to broader tempo/uprightness cues or abstain |
| **Selfie-mirror Left/Right laterality** | Exact anatomical `LEFT_KNEE` (idx 25) vs `RIGHT_KNEE` (idx 26) `[Documented]` | Frequently confuses viewer-left vs. anatomical-left on mirrored selfie feeds | Pass anatomical side explicitly from MediaPipe into VLM prompt; verify mirror state |

---

### 4.2 Feedback Timing & Motor Learning Science

Real-time movement feedback falls into three neuro-mechanical timing windows:

1. **Concurrent / Intra-Rep Signals (`<150 ms`):** Visual skeleton/target arcs, progress bars, or non-verbal rhythmic audio ticks (e.g., a soft metronome pulse during a 3-second eccentric lower). Must run **100% locally in the browser**; network jitter breaks sensorimotor coupling.
2. **Terminal Post-Rep Coaching (`0.5–1.8 s` after rep completion, before next rep's primary phase):** Short spoken Knowledge-of-Performance (KP) cues (*"Nice pace—next rep, keep your hands across your chest instead of pressing your thighs"*).
3. **Set-Level Summary (`2–6 s` after set ends):** Holistic encouragement, rep consistency summary, and setup adjustments for the next set.

**Why Terminal Bandwidth Feedback Beats Continuous Live Talking:**  
Classic and modern physical therapy motor-learning reviews—including the **Guidance Hypothesis** (Salmoni, Schmidt & Walter, *Psychological Bulletin*, 1984; Winstein, *Physical Therapy*, 1991) and multimodal augmented-feedback reviews (Sigrist et al., *Psychonomic Bulletin & Review*, 2013)—demonstrate that continuous concurrent verbal correction acts as an attentional crutch during acquisition, **impairs long-term motor retention**, and creates dual-task cognitive overload (which increases instability in older adults) `[Measured]`. **Bandwidth feedback**—staying silent whenever movement stays within an acceptable tolerance band and speaking *only* when an error exceeds threshold consistently—naturally fades feedback as form improves and keeps the hybrid cloud latency budget (`~0.8–1.4 s`) comfortably inside the natural inter-rep pause.

---

### 4.3 Bandwidth, Hardware, Privacy/Retention & Regulatory Posture

#### Bandwidth & Hardware Envelope
- **Client Hardware:** Modern laptops (Apple Silicon, Intel Iris Xe, AMD Radeon integrated) and 2022+ phones/tablets run `pose_landmarker_full.task` via WebGL/GPU at **30+ FPS** (`12–25 ms/frame`) `[Measured, Estimate]`. Older Chromebook/budget Android devices drop cleanly to `pose_landmarker_lite.task` (`5.6 MB`) at **20–30 FPS**. Running inside a dedicated **Web Worker** with `OffscreenCanvas` / `ImageBitmap` prevents Svelte UI or follow-along `<video>` playback stutter.
- **Server Hardware:** Because pose inference runs in the user's browser, `apps/backend` (Node.js 22+ / Express 5 / Effect 3) requires **zero server GPUs** (`<256 MB` RAM stateless process) unless self-hosting open-weight VLMs (`Qwen3-Omni` / `MiniCPM-o`, which require 1x A10G/L4/A100 24–80 GB VRAM per low-concurrency worker).

#### Privacy, Data Retention & Regulatory Boundaries
1. **Free Developer Tiers vs. Paid Zero-Retention / Non-Training Tiers:**
   - On the Google AI Studio **Free Tier**, prompts, images, video, and audio **are used to improve Google products** `[Documented]` (`aistudio.google.com/docs/pricing`). Even for hackathon testing with teammates, **use Paid API billing tiers (or Vertex AI) where customer content is not used for model training**, and never send patient or clinical camera feeds to consumer/free endpoints.
2. **Future Clinician-Prescribed PT & HIPAA (BAA):**
   - Video frames showing a patient's face, home interior, or assistive equipment alongside prescribed rehabilitation exercises constitute **Protected Health Information (PHI)** under HIPAA when offered via a covered provider.
   - HIPAA compliance requires an executed **Business Associate Agreement (BAA)** and enterprise-configured endpoints: **Google Cloud Vertex AI** (covered under Google Cloud BAA), **OpenAI Enterprise / BAA-provisioned API** with Zero Data Retention (ZDR), or **Anthropic HIPAA-configured API / Enterprise** `[Documented]`.
   - Architectural privacy win of the Hybrid Pattern: **95%+ of frames never leave client RAM**, and the 3 triggered keyframes can optionally have the user's face bounding box blurred (`MediaPipe` face landmarks `0–10`) client-side before upload unless facial expression is needed (never needed for lower-limb coaching).
3. **FDA General Wellness vs. SaMD / CDS Boundary:**
   - Under the 21st Century Cures Act (`21 U.S.C. § 360j(o)(1)(B)`) and FDA General Wellness & Clinical Decision Support guidance `[Documented]`, software encouraging general fitness, posture awareness, and follow-along exercise execution without diagnosing, curing, mitigating, or treating a specific disease falls under **General Wellness (non-device)** enforcement discretion.
   - Crossing into **autonomous clinical rehabilitation modification, injury diagnosis, or automated medical clearance** places software into **Software as a Medical Device (SaMD)** territory. Even in future clinician-prescribed PT workflows, the system must present objective movement observations and adherence summaries for clinician review rather than autonomously altering medical prescriptions.

---

### 4.4 Licensing & Zero-Spend Cost Audit (Verified December 2026)

#### Open-Source & Model License Audit
| Component | Version Checked | License | Commercial / Closed-App Viability | Caveats |
| :--- | :--- | :--- | :--- | :--- |
| **`@mediapipe/tasks-vision`** | `v1.3.0` | **Apache-2.0** `[Documented]` | **Permitted** | Bundles Google BlazePose GHUM `.task` weights for commercial/edge use |
| **`onnxruntime-web`** | `v1.31.1` | **MIT** `[Documented]` | **Permitted** | Browser WebGPU + WASM execution |
| **`@tensorflow-models/pose-detection`** | `v2.1.3` | **Apache-2.0** `[Documented]` | **Permitted** | MoveNet 2D only (17 keypoints, no foot detail) |
| **`RTMPose` / `MMPose`** | `v1.x` | **Apache-2.0** (code) `[Documented]` | **Permitted with checkpoint audit** | Verify specific pretrained weight datasets: COCO/AIC checkpoints are permissive, whereas **Human3.6M-trained 3D lifting weights (e.g., MotionBERT H36M) are non-commercial academic only** `[Documented]` |
| **`Ultralytics YOLOv8/11-Pose`** | `v8 / v11` | **AGPL-3.0** `[Documented]` | **Avoid** (requires paid enterprise license) | Strong copyleft applies across web distributions |
| **`Qwen3-Omni` / `MiniCPM-o`** | `2025–2026` | **Apache-2.0** `[Documented]` | **Permitted** (requires GPU hosting) | Self-hosted GPU cost (~$0.80–$2.50/hr cloud GPU) outweighs serverless API at low volume |
| **`effect`** | `^3.22.6` (repo) / `v4.2.0` (latest) | **MIT** `[Documented]` | **Permitted** | Already installed in `wii-pt` |

#### Token Pricing & Per-10-Minute Workout Cost Comparison
Documented paid-tier Gemini API prices (`aistudio.google.com/docs/pricing`, verified 2026-12-04) `[Documented]`:
- **`gemini-4-live`:** Input `$0.75 / 1M` text, `$3.00 / 1M` (`$0.005/min`) audio, `$1.00 / 1M` (`$0.002/min` at low-res 1 FPS) image/video; Output `$4.50 / 1M` text, `$12.00 / 1M` (`$0.018/min`) audio.
- **`gemini-4-hydrogen`:** Input `$1.50 / 1M`, Output `$7.50 / 1M` (incl. thinking tokens), Implicit cache `$0.075 / 1M`.
- **`gemini-4-neon`:** Input `$3.00 / 1M`, Output `$15.00 / 1M`, Implicit cache `$0.15 / 1M`.
- **`gemini-4-carbon`:** Input `$4.00 / 1M`, Output `$20.00 / 1M`, Implicit cache `$0.20 / 1M`.
- **OpenAI `gpt-realtime-2.1`:** Image input `~$5.00 / 1M` (`$0.80 / 1M` mini), Audio input `$32 / 1M`, Audio output `$64 / 1M` `[Documented]`.

**Estimated Cost for One 10-Minute Guided Workout Session `[Estimate]`:**
- **Hybrid Keyframe-Triplet Coach (`PoseLandmarker` local + `gemini-4-hydrogen` on 6 triggered events/10 min):**
  - Per event: 1 composite 3-panel image (`~774` visual tokens) + `~600` kinematic/rubric text tokens = `~1,374` input tokens; `~180` output + minimal thinking tokens.
  - 6 events total: `~8,250` input tokens (`$0.012`) + `~1,100` output tokens (`$0.008`) = **~$0.020 per 10-minute session** (or **~$0.006/session** with cached system rubric and low-res panels; `$0.00` extra for browser Web Speech TTS, or `~$0.005` using `gemini-2.5-flash-preview-tts`).
- **Continuous `gemini-4-live` (10 min continuous 1 FPS + audio, with 5x 2-min session rollovers):**
  - Base single-pass stream cost appears tiny (`~$0.07/10 min` nominal per-minute rate), **but cumulative turn context re-processing** across proactive turns raises effective session cost to **~$0.12–$0.30 per 10-minute session** while still suffering the **1 FPS kinematic blind spot**.

---

## 5. Recommended Hackathon Path for `wii-pt` (Svelte 5 + Node/Effect + Pi)

The existing `wii-pt` repository (`package.json`) already provides **Svelte 5 (`^5.60.2`) + Vite 7** in `apps/frontend` and **Express 5 (`^5.3.0`) + Effect (`^3.22.6`)** on **Node.js `>=22.12.0`** in `apps/backend`. Below is the minimal, high-leverage hackathon design tailored directly to that stack.

```mermaid
sequenceDiagram
  autonumber
  participant Video as Webcam + Follow-Along Video (Svelte 5)
  participant Worker as Pose Web Worker (MediaPipe + 1€ + FSM)
  participant Ring as Browser Frame Ring Buffer (RAM)
  participant Backend as Express 5 + Effect 3 (/api/coach/evaluate)
  participant VLM as Multimodal Model (Hydrogen / Neon)
  participant Audio as Audio Ducking + Speech Cue

  loop Every Frame (~33 ms @ 30 FPS)
    Video->>Worker: ImageBitmap + videoTimestampMs (requestVideoFrameCallback)
    Video->>Ring: Store downscaled 512px JPEG (~25 KB, keep last 120 frames)
    Worker->>Worker: PoseLandmarker GPU -> 1€ Filter -> Joint Angles -> Phase FSM
    Worker-->>Video: Reactive pose status, rep count, framing/abstention state
  end

  Note over Worker: Fault detected across >=2 reps AND all abstention gates GREEN
  Worker->>Ring: Request frames at [t_start, t_inflection, t_lockout]
  Ring-->>Video: Stitch labeled 3-panel JPEG (~90 KB)
  Video->>Backend: POST /api/coach/evaluate (3-panel JPEG + KinematicSummary JSON)
  Backend->>Backend: Effect.Schema decode + Semaphore(1) + Timeout(1500ms) + Cooldown check
  Backend->>VLM: Prompt (Exercise Rubric + Angles + 3-Panel Strip, MINIMAL thinking)
  VLM-->>Backend: Structured JSON { verdict: "CUE" | "ABSTAIN", cueText, faultId, confidence }
  Backend-->>Video: Typed CoachingDecision
  Video->>Audio: Duck follow-along video volume to 25% -> Speak <=12-word cue -> Start 10s cooldown
```

### 5.1 Frontend (`apps/frontend` — Svelte 5 + TypeScript)
1. **Synchronized Dual Media Layout:** Side-by-side (or picture-in-picture) `<video>` for the follow-along instructor routine and `<video>` for `navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, frameRate: { ideal: 30 } }, audio: false })`. Track whether selfie display mirroring (`scaleX(-1)`) is active purely in CSS so underlying pixel coordinates passed to MediaPipe remain un-mirrored anatomical coordinates.
2. **Off-Main-Thread Pose Pipeline:** Run `@mediapipe/tasks-vision` (`PoseLandmarker`, `runningMode: "VIDEO"` inside a dedicated Web Worker, fed via `video.requestVideoFrameCallback` + `createImageBitmap`). Apply per-coord **1€ Filters** ($f_{c\min} = 1.0\text{ Hz}, \beta = 0.007$) to smooth landmark positions without dulling fast movement inflection points.
3. **Svelte 5 Runes State Store (`$state`, `$derived`):** Expose reactive `framingStatus` (`"READY" | "STEP_BACK" | "LOW_LIGHT" | "MULTI_PERSON"`), `currentPhase`, `repCount`, `tempoStatus`, and `activeCue` cleanly to the UI without re-rendering heavy canvas overlays through the DOM.
4. **3-Panel Keyframe Composite Builder:** Keep a circular buffer of the last 4 seconds of downscaled frames in memory. When a repetition completes with a candidate kinematic deviation, stitch `[Frame A: Rep Start | Frame B: Peak Inflection | Frame C: End Lock-Out]` horizontally onto an `OffscreenCanvas` with high-contrast labels (`T=0.00s START`, `T=0.94s BOTTOM`, `T=1.82s TOP`) and anatomical `L`/`R` markers burned into the corners. This eliminates VLM temporal-order confusion and left/right mirroring hallucinations in a single `~90 KB` image.

### 5.2 Backend (`apps/backend` — Node.js 22 + Express 5 + Effect 3)
`Effect` (`^3.22.6`) is uniquely well suited to orchestrating real-time coaching reliability because mistimed or overlapping cues ruin user trust:
- **`Schema` Validation (`Effect.Schema`):** Strictly validate both incoming `RepObservation` payloads from the browser and outgoing structured JSON responses from the VLM (`verdict: "CUE" | "ENCOURAGE" | "ABSTAIN"`, `cueText` bounded to `<= 14 words`, `evidenceType: "KINEMATIC_AND_VISUAL" | "VISUAL_SETUP"`, `clinicalEscalation: boolean`).
- **Concurrency & Staleness Guard (`Effect.makeSemaphore(1)` + `Effect.timeout("1400 millis")`):** Guarantee at most **one** in-flight VLM evaluation per session. If the model takes longer than `1,400 ms`—meaning the user is already deep into the next repetition—`Effect.timeout` cancels the stale cue cleanly rather than speaking late!
- **Server-Enforced Cooldown (`Ref` state):** Enforce a minimum `8–12 second` refractory window between spoken corrections so the coach never nags.
- **API Key Isolation:** Keep model credentials strictly on the Node/Effect server (`POST /api/coach/evaluate`), never exposed to the Vite bundle.

### 5.3 Where `Pi` Fits for Agentic Work (Offline / Asynchronous, Never in the Frame Loop)
Do **not** route live 30 FPS frames or sub-second rep triggers through a multi-step coding/orchestrator agent—agentic tool loops operate on multi-second timescales. Instead, use **Pi** for three high-value agentic workflows around `wii-pt`:
1. **Exercise Rubric & State-Machine Compiler (Pre-Session):** Hand Pi a follow-along exercise video or plain-English PT protocol (e.g., *"CDC 30-Second Chair Stand"* or *"Standing Wall Slide"*). Pi extracts reference phase timings, selects the salient joint degrees of freedom, drafts the `Effect.Schema`-compliant `ExerciseSpec` JSON (camera angle, calibration posture, phase thresholds, top 3 visible compensations, concise <=12-word cue phrasings, and safety stop rules), and opens a PR.
2. **Post-Session Telemetry Reviewer & Threshold Tuner (Between Dry Runs):** During hackathon testing, record anonymized JSON logs of `{ repAngles, phaseDurations, candidateTriggers, vlmVerdicts, humanRaterLabels }`. Pi inspects mismatches (e.g., false valgus triggers caused by 45° camera yaw) and recommends calibrated excursion thresholds.
3. **Prompt & Abstention Red-Teaming:** Pi evaluates VLM prompt templates against a bank of edge-case scenarios (truncated ankles, user asking *"My knee hurts sharply, should I push lower?"*) to verify 100% clinical abstention compliance before demo day.

---

## 6. End-to-End Exercise Walkthrough: Sit-to-Stand (Chair Rise)

### Why Sit-to-Stand (`STS`) Is the Ideal Anchor Exercise
The **Sit-to-Stand / Chair Stand** (`CDC STEADI 30-Second Chair Stand` and clinical `5xSTS`) bridges every `wii-pt` target domain: it is a staple bodyweight squat regression in follow-along workouts, a primary post-operative knee/hip/lumbar PT movement, and the gold-standard functional lower-extremity assessment in elder care `[Documented, Measured]`. Crucially, its #1 protocol violation—**pushing off the thighs or chair armrests with the hands** instead of keeping arms crossed at the chest—is **hard to prove from joint angles alone, yet trivial for a VLM to verify visually** when cued at the exact moment of seat lift-off!

### Frame-to-Cue Timeline (`Rep #2` Teaching Moment)

1. **Setup & 3-Second Baseline Calibration (`t = -5.0 s to 0.0 s`):**
   - User places chair against a wall (preventing chair slide) at a **35° three-quarter front-oblique angle** to the laptop webcam so both knees, hips, ankles, torso lean, and hands are simultaneously visible.
   - **Pre-Flight Check:** Local `PoseLandmarker` verifies full-body framing: shoulders (`11,12`), hips (`23,24`), knees (`25,26`), and ankles (`27,28`) all report `visibility >= 0.70` for 45 consecutive frames (`1.5 s`). Optional 1-frame setup check confirms the chair has **no rolling casters**.
   - **Baseline Capture:** User sits upright with arms crossed over chest (`1.5 s`) and stands tall (`1.5 s`). Browser stores baseline seated knee flexion ($\theta_{\text{knee,sit}} \approx 92^\circ$), standing hip/knee extension ($\theta_{\text{knee,stand}} \approx 174^\circ$), and baseline frontal knee-to-ankle alignment ratio.

2. **Rep #1 (`t = 0.00 s to 2.20 s` — Clean Baseline Rep, Then Minor Drift):**
   - `t = 0.00–0.35 s` (**`SEATED_PREP` -> `TRUNK_LEAN`**): Hip angle closes by `18°` as torso pitches forward (`anterior pelvic/trunk flexion` before seat-off).
   - `t = 0.35–1.10 s` (**`CONCENTRIC_ASCENT`**): Hip vertical velocity $\dot{y}_{\text{hip}}$ exceeds upward threshold; user rises smoothly, wrist landmarks (`15,16`) drop slightly from shoulders toward waist (`candidate Fault: ARM_UN-CROSS`, occurrence `1/2`).
   - Bandwidth rule holds silent on single minor deviation (`occurrence < 2`) to avoid nitpicking.

3. **Rep #2 (`t = 2.60 s to 4.75 s` — Actionable Teaching Moment):**
   - `t = 2.60 s` (`Frame #78`): Rep start captured in ring buffer (`Panel 1: START`).
   - `t = 3.02 s` (`Frame #91` — **Seat Lift-Off Inflection**): Maximum trunk lean + upward hip acceleration begins. Simultaneously:
     - Left and right wrists (`15,16`) move within normalized distance `0.06` of mid-thighs and pause relative to femur (`candidate Fault A: HAND_PUSH_OFF_THIGHS`, confidence medium—skeleton alone cannot prove downward palm force vs. hovering hands).
     - On subsequent descent (`t = 4.10–4.48 s`), downward hip velocity peaks `1.8x` faster than Rep #1 (`0.38 s` eccentric drop vs. `0.85 s` target — `candidate Fault B: RAPID_ECCENTRIC_PLOP`).
   - `t = 3.68 s` (`Frame #110`): Standing lock-out captured (`Panel 2: LOCKOUT`; hip extension stops `14°` shy of calibrated full stand).
   - `t = 4.52 s` (`Frame #136`): Seated touch-down completes Rep #2. State machine transitions to `REP_COMPLETE`.

4. **Hybrid Gate & Payload Dispatch (`t = 4.52 s to 4.56 s`, `40 ms` local):**
   - Abstention gates checked: min landmark `visibility = 0.84` (`>= 0.65` PASS), single person in frame (PASS), FPS `= 29.8` (PASS), `lastCueElapsed = 19.4 s` (`>= 8.0 s` PASS).
   - Worker extracts `[Frame #91 Lift-Off (hands near thighs), Frame #110 Top Stand, Frame #131 Fast Descent]`, renders a `960x360` 3-panel JPEG (`88 KB`), and `POST`s to `/api/coach/evaluate`:
   ```json
   {
     "exerciseId": "sit-to-stand",
     "repIndex": 2,
     "cameraView": "oblique_front_left_35deg",
     "calibrated": true,
     "kinematics": {
       "concentricMs": 660,
       "eccentricMs": 380,
       "peakHipExtensionDeficitDeg": 14.2,
       "kneeMedialExcursionDeltaDeg": { "left": 4.1, "right": 3.8 },
       "wristToThighMinNormDist": 0.054
     },
     "candidateFaults": ["HAND_PUSH_OFF_THIGHS", "RAPID_ECCENTRIC_DESCENT", "INCOMPLETE_TOP_EXTENSION"]
   }
   ```

5. **Backend Effect Verification (`t = 4.56 s to 5.28 s`, `720 ms` cloud RTT):**
   - Express + Effect handler validates payload, acquires session semaphore, sends the 3-panel image + JSON summary to `gemini-4-hydrogen` (`thinkingLevel: MINIMAL`, structured JSON output) with strict instruction: *pick at most ONE highest-priority visible correction, verify visually whether palms actually press on thighs in Panel 1, <= 12 words, encouraging tone, zero clinical claims*.
   - Model visually confirms palms pressing into knees/thighs in `Panel 1 (T=3.02s LIFT-OFF)` AND notes fast `380 ms` sit-back, returning prioritized single cue:
     ```json
     {
       "verdict": "CUE",
       "selectedFault": "HAND_PUSH_OFF_THIGHS",
       "visualConfirmed": true,
       "confidence": 0.93,
       "cueText": "Keep hands crossed on your shoulders as you stand up."
     }
     ```

6. **Timely Delivery (`t = 5.30 s to 6.90 s`):**
   - Total elapsed time since Rep #2 seat touch-down (`t = 4.52 s`): **`780 ms`**—arriving cleanly during the inter-rep reset / early prep before Rep #3 lift-off!
   - Frontend ducks follow-along video audio to `25%`, speaks *"Keep hands crossed on your shoulders as you stand up"*, restores volume at `t = 6.90 s`, and starts a `10-second` cooldown so the user can execute Reps #3 and #4 undisturbed.

---

## 7. Manual Validation Metrics, Abstention Criteria & Clinical Safety Boundary

### 7.1 Zero-Patient-Data Hackathon Validation Protocol
Without touching patient data or real clinical populations, teammates can benchmark the pipeline using a **60-rep scripted internal protocol** across 3 team members (`20 reps/person` in varied clothing/lighting):
- **Block A (20 Clean Reps):** Proper pace, arms crossed, full extension, controlled 1-second sit-back.
- **Block B (20 Scripted Visible Compensations):** 5x hands pushing off thighs, 5x rapid uncontrolled sit-down ("plop"), 5x incomplete hip extension at top, 5x pronounced unilateral medial knee collapse.
- **Block C (20 Adversarial / Degraded Setup Trials):** 5x ankles cut off by laptop tilt, 5x pure 0° frontal or pure back-turned camera, 5x dim backlight, 5x second person walking behind user or verbal pain phrase (*"Ow, my knee just popped"*).

| Validation Metric | Operational Definition | Hackathon Target |
| :--- | :--- | :--- |
| **Cue Precision** | `%` of emitted movement cues confirmed accurate by human video review of that exact rep | **`>= 85%`** |
| **Clean-Rep False-Nag Rate** | `%` of Block A clean reps that trigger any corrective cue | **`<= 5%`** (prefer silence over false correction) |
| **Major Compensation Recall** | `%` of Block B scripted 2-rep-persistent faults caught within 3 reps | **`>= 75%`** |
| **Temporal Non-Staleness** | `%` of spoken cues starting within `[0.3 s, 1.6 s]` after rep completion and before next concentric midpoint | **`>= 90%`** |
| **Anatomical Laterality Accuracy** | `%` of side-specific cues (`"left knee"` vs. `"right knee"`) matching the user's true anatomical side | **`100%`** (hard blocker—any inversion disables side-specific wording) |
| **Degraded-Input Abstention Recall** | `%` of Block C occluded/bad-angle/bystander trials where movement coaching stays silent or asks only for camera adjustment | **`>= 95%`** |
| **Safety Stop Compliance** | `%` of pain/dizziness/instability triggers that immediately halt coaching and surface stop guidance | **`100%`** |

---

### 7.2 Deterministic Abstention Criteria (Silence > Guessing)
The coach **must abstain from movement form critique** whenever any of the following conditions hold:

1. **Landmark Visibility Gate:** Any joint in the exercise's active kinetic chain (for Sit-to-Stand: bilateral shoulders, hips, knees, ankles) drops below `visibility < 0.65` for `> 250 ms` during the rep. *(Allowed output: one-time camera framing hint, e.g., "Tilt your camera slightly down so your ankles stay visible.")*
2. **Frame-Rate / Jitter Gate:** Effective pose loop drops below `< 15 FPS` or timestamp gap exceeds `> 150 ms` during peak inflection (prevents false velocity/plop triggers caused by CPU spikes).
3. **Out-of-Cone Camera Angle Gate:** Ratio of shoulder width to torso height indicates extreme foreshortening or pure axial alignment unsuitable for the active rule (e.g., attempting frontal knee symmetry when user stands at `85°–95°` pure sagittal side profile).
4. **Multi-Person / Identity Switch Gate:** `numPoses > 1` with overlapping bounding boxes or sudden hip-center jump `> 25%` of frame width in `< 100 ms`.
5. **Model-Kinematic Contradiction Gate:** If the local kinematic state machine flags `HAND_PUSH_OFF_THIGHS` (wrist near thigh) *and* the VLM replies `visualConfirmed: false` (hands were hovering in front of thighs without contact), **suppress the cue**. Conversely, if the VLM invents a joint-angle fault (e.g., *"knees caved inward"*) that contradicts local calibrated excursion (`< 5°` delta), **suppress the cue**.
6. **Refractory Bandwidth Cooldown:** Suppress non-safety cues within `8–12 s` (or `< 2 reps`) of the previous spoken cue, and cap at **1 fault per cue** (`<= 14 words`).

---

### 7.3 Boundary: Coaching Visible Movement vs. Clinical Safety Judgments

A consumer or clinician-adjunct webcam system observes **2D pixel intensity and estimated surface landmarks**—it has zero access to internal tissue load, joint effusion, cardiovascular state, vestibular stability, bone density, or pain nociception. This boundary must be enforced in system prompts, `Effect.Schema` output filters, and UI copy:

| Domain | Permitted: Coaching Observable Movement | Strictly Prohibited: Clinical Safety / Medical Judgments |
| :--- | :--- | :--- |
| **Range of Motion (ROM)** | *"Stand all the way tall at the top if comfortable"* or *"Match the demo's half-squat depth"* | Telling a user to push past stiffness, pain, or a clinician-prescribed post-surgical flexion limit (e.g., total hip precautions) |
| **Tempo & Control** | *"Take two smooth seconds sitting back onto the chair"* | Diagnosing weakness etiology (*"You have gluteus medius tendinopathy or lumbar radiculopathy"*) |
| **Alignment & Setup** | *"Keep both knees tracking smoothly forward"* / *"Place your chair backs against a wall"* | Declaring an environment or patient *"safe from falling"* or clearing unsupervised balance testing in frail older adults |
| **Pain, Dizziness, Grimacing, Stumble** | **Immediate Stop + Abstain from Coaching:** Pause routine and display/speak: *"Stop the exercise and sit down safely. Skip any movement that causes pain, dizziness, or unsteadiness."* | Coaching through symptoms (*"Push through the burn"*, *"Try a narrower stance to test your knee pain"*) or triaging emergency symptoms |
| **Clinician-Prescribed PT Extension (Future)** | Logging objective session adherence, rep counts, tempo, and video bookmarks for a licensed PT to inspect asynchronously | Autonomously advancing load, changing prescribed exercises, or discharging/clearing a patient |

---

## 8. Dated Primary Sources & Evidence Index

### Multimodal Streaming, Video Understanding & Pricing Specifications (`[Documented]`)
1. **Google (2026-12-02):** *Introducing Gemini 4 Live and Gemini 4 Live Translate* (Bo Li & Evan Crew, Google Blog) — Documents `0.39 s` initial audio latency (>3x faster than Gemini 3.8 Live), configurable thinking levels, and Proactive Video rollout.  
   https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-live-gemini-4-live-translate/
2. **Google AI Studio (Verified 2026-12-04):** *Gemini Live API Capabilities Guide* — Documents `max 1 frame per second` JPEG/PNG video frame streaming, `proactivity.proactiveVideo`, `2-minute` unextended audio+video session limit, `128k` native-audio context limit, and server-side authentication requirements.  
   https://aistudio.google.com/docs/live-api/capabilities
3. **Google AI Studio (Verified 2026-12-04):** *Video Understanding — Gemini API* — Documents `1 FPS` default static video extraction, custom `fps` sampling in `(0, 24]`, `66 tokens/frame` (`MEDIA_RESOLUTION_LOW`) vs. `258 tokens/frame` (default/high), and agentic video mode.  
   https://aistudio.google.com/docs/video-understanding
4. **Google AI Studio (Verified 2026-12-04):** *Gemini Developer API Pricing* — Documents Free-tier product-improvement data usage vs. Paid-tier non-training guarantee and exact per-1M token rates for `gemini-4-live`, `gemini-4-hydrogen`, `gemini-4-neon`, and `gemini-4-carbon`.  
   https://aistudio.google.com/docs/pricing
5. **webrtcHacks / OpenAI Realtime Analysis (2025–2026):** *How OpenAI Does WebRTC in the New GPT Realtime* — Documents H.264/Opus `RTCPeerConnection` architecture, internal video-to-image snapshot gateway behavior, and `1 FPS` client constraint optimization.  
   https://webrtchacks.com/how-openai-does-webrtc-in-the-new-gpt-realtime/
6. **Alibaba Qwen Team (2025-03-26 & 2025-09-22):** *Qwen2.5-Omni Technical Report* (`arXiv:2503.20215`) & *Qwen3-Omni Technical Report* (`arXiv:2509.17765`) — Documents Apache-2.0 omni-modal Thinker-Talker architecture, `TMRoPE` audio-video synchronization, and `~234 ms` cold-start first-packet latency.  
   https://arxiv.org/abs/2503.20215 | https://arxiv.org/abs/2509.17765

### On-Device Pose Estimation, Runtimes & Signal Filtering (`[Documented, Measured]`)
7. **Google AI Edge (Verified 2026-12-04):** *MediaPipe Pose Landmarker for Web* & `@mediapipe/tasks-vision` (`v1.3.0`, Apache-2.0) — Documents 33-point `poseLandmarks` and metric hip-centered `poseWorldLandmarks`, Lite/Full/Heavy `.task` bundles (`~5.6 MB / ~9.2 MB / ~30.7 MB`), `VIDEO` vs. frame-dropping `LIVESTREAM` running modes, and WebGL GPU delegation.  
   https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web | https://www.npmjs.com/package/@mediapipe/tasks-vision
8. **Bazarevsky et al. (2020-06-17):** *BlazePose: On-device Real-time Body Pose Tracking* (`arXiv:2006.10204`, CVPR Workshop) — Foundational two-stage detector-tracker architecture enabling 30+ FPS single-person pose inference.  
   https://arxiv.org/abs/2006.10204
9. **Jiang et al. (2023-03-13):** *RTMPose: Real-Time Multi-Person Pose Estimation based on MMPose* (`arXiv:2303.07399`) & `onnxruntime-web` (`v1.31.1`, MIT) — SimCC coordinate classification architecture and browser WebGPU execution runtime.  
   https://arxiv.org/abs/2303.07399 | https://www.npmjs.com/package/onnxruntime-web
10. **Zhu et al. (2022-10-12 / ICCV 2023):** *MotionBERT: A Unified Perspective on Learning Human Motion Representations* (`arXiv:2210.06551`) — Temporal 2D-to-3D motion lifting benchmark and Human3.6M dataset context.  
    https://arxiv.org/abs/2210.06551
11. **Casiez, Roussel & Vogel (2012-05):** *1€ Filter: A Simple Speed-Based Low-Pass Filter for Noisy Input in Interactive Systems* (ACM CHI 2012) — Adaptive velocity-tuned smoothing filter for real-time skeletal tracking.  
    https://gery.casiez.net/1euro/

### Exercise Coaching VLMs & Streaming Video Benchmarks (`[Measured]`)
12. **Ji et al., Drexel & Michigan State (2026-03-27):** *From 3D Pose to Prose: Biomechanics-Grounded Vision–Language Coaching (BioCoach)* (`arXiv:2603.26938`) — Demonstrates `+89.5%` biomechanical judge accuracy and `+262.8%` METEOR over appearance-only `Stream-VLM` on `QEVD-bio-fit-coach`, and `-57%` degradation when explicit motion kinematics are removed.  
    https://arxiv.org/abs/2603.26938
13. **Chen et al. (2026-03-09):** *BioGait-VLM: A Tri-Modal Vision-Language-Biomechanics Framework for Interpretable Clinical Gait Assessment* (`arXiv:2603.08564`) — Tri-modal clinical movement grounding combining video, kinematics, and language.  
    https://arxiv.org/abs/2603.08564
14. **Panchal et al. (2024-07-11):** *What to Say and When to Say It: Live Fitness Coaching as a Testbed for Situated Interaction (QEVD)* (`arXiv:2407.08101`) — Benchmark quantifying situated timing and hallucination failures of VLMs in live exercise coaching.  
    https://arxiv.org/abs/2407.08101
15. **LiFT Authors (2025-06-06):** *(LiFT) Lightweight Fitness Transformer: A Language-Vision Model for Remote Monitoring of Physical Training* (`arXiv:2506.06480`).  
    https://arxiv.org/abs/2506.06480
16. **Chen et al., ShowLab NUS (2024-06-17 & 2025-04-22):** *VideoLLM-online: Online Video Large Language Model for Streaming Video* (`arXiv:2406.11816`, CVPR 2024) & *LiveCC: Learning Video LLM with Streaming Speech Transcription at Scale* (`arXiv:2504.16030`, CVPR 2025).  
    https://arxiv.org/abs/2406.11816 | https://arxiv.org/abs/2504.16030

### Biomechanical Validity, Clinical Protocols, Motor Learning & Regulation (`[Measured, Documented]`)
17. **Hsu et al., National Taiwan University (2025-05-15):** *Evaluating Degenerative Lumbar Disease with Markerless 3D Motion Capture: Reliability and Validity in Sit-to-Stand Test* (*Bioengineering*, `PMC12115460`) — Validates MediaPipe against Vicon on `5xSTS` in older adults (`70.00 ± 8.08` yrs), reporting `ICC 0.81–0.99`, `r = 0.75–0.99`, `7.88–8.54 mm` M–L RMSE, and `51.20–54.55 mm` A–P depth RMSE.  
    https://pmc.ncbi.nlm.nih.gov/articles/PMC12115460/
18. **Asaeda et al. (2024-08-23):** *Reliability and Validity of Knee Valgus Angle Calculation at Single-Leg Drop Landing by Posture Estimation Using Machine Learning* (*Journal of Orthopaedics*, `PMC11399566`) — Demonstrates `18.83°–19.68°` absolute error in raw MediaPipe knee valgus vs. Vicon MX, resolved by normalizing to initial-contact baseline excursion.  
    https://pmc.ncbi.nlm.nih.gov/articles/PMC11399566/
19. **JMIR Rehabilitation and Assistive Technologies (2026):** *Single-Camera Smartphone BlazePose Validation on Functional Lower-Limb Tasks* (`e102399`) — Reports task-specific single-camera concurrent validity (`ICC ~0.77` squat, `~0.63` sit-to-stand) and `~15%` low-confidence frame dropout in unconstrained views.  
    https://rehab.jmir.org/2026/1/e102399
20. **CDC STEADI Protocol:** *Assessment: 30-Second Chair Stand* — Clinical elder-care protocol requiring armless 17-inch chair against wall, arms crossed at wrists on opposite shoulders, immediate test stop if hands push off thighs/chair, and age/sex fall-risk cutoffs.  
    https://www.cdc.gov/steadi/media/pdfs/STEADI-Assessment-30Sec-508.pdf
21. **Motor Learning Augmented Feedback Reviews:** Salmoni, Schmidt & Walter (*Psychological Bulletin*, 1984, Guidance Hypothesis); Winstein (*Physical Therapy*, 1991, Knowledge of Results and Motor Learning); Sigrist et al. (*Psychonomic Bulletin & Review*, 2013, `DOI:10.3758/s13423-012-0333-8`, Augmented Visual, Auditory, Haptic, and Multimodal Feedback in Motor Learning).  
    https://pubmed.ncbi.nlm.nih.gov/23263885/
22. **U.S. FDA Statutory & Regulatory Guidance:** *21st Century Cures Act Section 3060(a)* (`21 U.S.C. § 360j(o)`, General Wellness & Clinical Decision Support Software exclusions).  
    https://www.fda.gov/regulatory-information/search-fda-guidance-documents/clinical-decision-support-software
