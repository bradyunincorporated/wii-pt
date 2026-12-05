# Five Standout Open-Source Product Additions for `wii-pt`

**Research date:** 2026-12-05
**Status:** Product research only — no code changes, package installs, paid API calls, or device tests were run.
**Baseline excluded (already built or researched in `wii-pt`):** Local MediaPipe `PoseLandmarker` skeleton overlay (`apps/frontend/src/lib/pose.ts`), WebRTC `gpt-live-1.1` conversational voice + opt-in `gpt-6.1-terra` still snapshots (`apps/frontend/src/lib/voice.ts`), and already-scoped coaching/architecture docs (`proactive-coaching-temporal-architecture.md`, `standing-coach-features.md`, `standing-demo-flow.md`, `standing-tracking-reliability.md`) plus ongoing transcript/clinical-signal work.
**Scope:** Standing mini-squat and standing side arm raise; zero extra hardware; local browser processing preferred.
**Labels used:** `[Verified]` checked directly on GitHub/first-party docs on 2026-12-05; `[Unverified]` device/runtime behavior not yet tested on target hardware; `[Non-Open Alternative]` proprietary or restricted-redistribution option noted for comparison.

---

## 1-Minute Decision Summary

**Pursue #1 first:** **Embodied 3D Coach Avatar with Live Voice Lip-Sync & Tempo Demo** — it turns `wii-pt`'s existing `gpt-live-1.1` voice agent into a visible, full-body physical therapy coach that lip-syncs directly to the live WebRTC audio stream and physically demonstrates the 3-second mini-squat and side arm raise pace beside the user's skeleton.

**If time is tight (1-day sprint):** Ship **#2 (Spatial AR Target Arcs & Balance Bubble)** + **#3 (Musical Movement Sonification)** — together they deliver unmistakable *Wii PT* magic on both sight and sound in ~1.5 days with zero external 3D asset licensing friction. **Skip #5 (3D Active-Muscle "X-Ray" Guide)** first: it requires offline Blender mesh decimation, carries a CC BY-SA 4.0 ShareAlike asset license, and risks implying EMG measurement that a webcam cannot provide.

| Rank | Standout End-User Feature | Modality | Primary Open-Source Project | Code / Asset License | Effort | Decision |
| :---: | :--- | :--- | :--- | :--- | :---: | :--- |
| **1** | **[Embodied 3D Coach Avatar (Live Lip-Sync + Tempo Demo)](#1-embodied-3d-coach-avatar-with-live-voice-lip-sync--tempo-demo)** | 3D Coach + Voice | [`met4citizen/TalkingHead`](https://github.com/met4citizen/TalkingHead) + [`HeadAudio`](https://github.com/met4citizen/HeadAudio) | MIT / CC0 (MPFB) | 1–2 days | **#1 to pursue** |
| **2** | **[Wii-Style Spatial AR Target Arcs & Balance Bubble](#2-wii-style-spatial-ar-target-arcs--live-balance-bubble)** | Visual AR Overlay | [`pixijs/pixijs`](https://github.com/pixijs/pixijs) v8 | MIT / Procedural (none) | ~1 day | **High-impact pair** |
| **3** | **[Eyes-Free Musical Movement Sonification](#3-eyes-free-musical-movement-sonification)** | Audio Biofeedback | [`Tonejs/Tone.js`](https://github.com/Tonejs/Tone.js) | MIT / Procedural (none) | 0.5 day | **Fastest wow/value** |
| **4** | **[Hands-Free 2-Meter Gesture Remote](#4-hands-free-2-meter-gesture-remote)** | Touchless Control | [`@mediapipe/tasks-vision`](https://github.com/google-ai-edge/mediapipe) `GestureRecognizer` | Apache-2.0 / Apache-2.0 | 0.5 day | **High-utility UX** |
| **5** | **[Interactive 3D Active-Muscle "X-Ray" Guide](#5-interactive-3d-active-muscle-x-ray-guide)** | 3D Anatomy HUD | [`Z-Anatomy`](https://github.com/Z-Anatomy/Models-of-human-anatomy) + [`Three.js`](https://github.com/mrdoob/three.js) | MIT / CC BY-SA 4.0 | 1.5–2 days | **Skip if time is tight** |

---

## Detailed Feature Breakdown

### #1. Embodied 3D Coach Avatar with Live Voice Lip-Sync & Tempo Demo

* **15-second user moment:** You start a voice call and select *Standing Mini-Squat* or *Side Arm Raise*. Right beside your live webcam skeleton, a calm, full-body 3D coach appears, makes natural eye contact, lip-syncs in real time to your `gpt-live-1.1` coach's voice, and physically demonstrates a smooth 3-second mini-squat or shoulder-height side arm raise at the exact target tempo—slowing or pausing when you ask *"Show me that slower."*
* **Why useful beyond wow:** Verbal-only form cues (*"hinge slightly, pause at the bottom, keep shoulders relaxed"*) are notoriously hard for home PT patients—especially older adults—to translate into body motion. Seeing a paced human form right next to your live skeleton provides immediate visual motor modeling and makes the conversational voice feel like a real coach rather than a disembodied speaker.
* **Best concrete reusable project:**
  * Primary: [`met4citizen/TalkingHead`](https://github.com/met4citizen/TalkingHead) (1,731★, pushed 2026-11-04 `[Verified]`) + [`met4citizen/HeadAudio`](https://github.com/met4citizen/HeadAudio) (61★, pushed 2026-11-16 `[Verified]`) on [`mrdoob/three.js`](https://github.com/mrdoob/three.js) (120k★, pushed 2026-12-04 `[Verified]`).
  * First-party WebRTC OpenAI Realtime lip-sync demo: [HeadAudio OpenAI Demo](https://met4citizen.github.io/HeadAudio/openai.html) `[Verified]`.
  * Open VRM alternative: [`pixiv/three-vrm`](https://github.com/pixiv/three-vrm) + `@pixiv/three-vrm-animation` (2,331★, pushed 2026-12-03, MIT `[Verified]`) if you prefer `.vrm`/`.vrma` avatars. `[Non-Open Alternative]` Commercial cloud talking-avatar video APIs (e.g., HeyGen/Tavus) add network latency, recurring cost, and cannot mirror custom tempo-controlled full-body PT clips locally.
* **License (code AND models/assets):**
  * **Code:** `TalkingHead` (MIT), `HeadAudio` (MIT), `Three.js` (MIT) `[Verified]`.
  * **Models/Assets:** `HeadAudio`'s MFCC prototype model (`model-en-mixed.bin`) is inside the MIT repo `[Verified]`. For the 3D character, use a **CC0** MakeHuman/MPFB humanoid (`mpfb.glb` workflow documented in `TalkingHead`) and custom/CC0 Blender exercise clips. **Asset warning:** Do not redistribute proprietary third-party avatars (e.g., Ready Player Me/Avaturn ToS vary) or raw Adobe Mixamo FBX clips as open-source repo assets—Mixamo grants royalty-free project use but restricts standalone asset redistribution.
* **Current status & browser compatibility:** Actively maintained (Nov 2026 `[Verified]`). Runs 100% locally via WebGL2 + Web Audio `AudioWorklet`; tested by the author on Chrome, Edge, Firefox, Safari desktop, and iOS/iPadOS Safari `[Verified]`. Matches `wii-pt`'s existing `hasWebGL2()` check in `pose.ts`.
* **How it plugs into Svelte / local MediaPipe / voice:** Mount a `TalkingHead` container beside the camera stage in `App.svelte`. Tap `voiceAudio.srcObject` (the existing WebRTC `MediaStream` in `apps/frontend/src/lib/voice.ts`) into a Web Audio `MediaStreamAudioSourceNode` → `HeadAudio` `AudioWorkletNode` → `TalkingHead` viseme blendshapes. Trigger exercise demo clips (`playAnimation`) from Svelte exercise state or voice events. **Zero backend changes.**
* **Rough hackathon effort:** **1–2 days** (Day 1: Svelte mount + live WebRTC lip-sync via `HeadAudio`; Day 2: two clean CC0 exercise demo clips—mini-squat and side arm raise—with tempo speed slider).
* **Privacy, accessibility & accuracy risks:**
  * *Privacy:* 100% client-side rendering; no extra audio or video leaves the browser.
  * *Performance:* Two WebGL2 contexts (MediaPipe GPU + Three.js) can contend on older laptops `[Unverified]`—cap avatar rendering at 30 FPS and `devicePixelRatio: 1`, and offer a one-click "Hide 3D Coach" toggle.
  * *UX/Accessibility:* Keep avatar calm and uncluttered to avoid distracting users from their own balance; respect `prefers-reduced-motion` by freezing idle sway.
* **Manual go/no-go check:** Start a live `gpt-live-1.1` call while MediaPipe tracks a standing user on a mid-range laptop. **Pass:** avatar lip-sync visibly tracks coach speech with <150 ms perceived lag, MediaPipe stays ≥15 FPS on GPU, and triggering the mini-squat demo plays smoothly without audio crackle.

---

### #2. Wii-Style Spatial AR Target Arcs & Live Balance Bubble

* **15-second user moment:** Projected cleanly onto your live camera mirror over `wii-pt`'s dark hairline skeleton, calibrated luminous targets snap to your body. For **side arm raise**, a glowing arc sweeps out from your shoulder with a soft horizontal "no-shrug ceiling" above your trapezius; as your wrist traces the arc at a steady pace, checkpoints illuminate and burst subtle particles on a clean rep. For **mini-squat**, a live **Wii-Fit-style Balance Bubble** (hip/ankle midpoint symmetry) glides between your feet alongside a smooth **practice depth arc** at your knee/hip.
* **Why useful beyond wow:** Directly fulfills the **`wii-pt`** concept! Converts abstract form cues (*"don't shift right"*, *"keep your shoulder down"*, *"hit your comfortable depth"*) into **external-focus spatial targets**—proven in motor-learning research to outperform internal body-part instructions—and makes the product immediately readable from 2 meters away even when muted on a noisy demo floor.
* **Best concrete reusable project:**
  * Primary: [`pixijs/pixijs`](https://github.com/pixijs/pixijs) v8 (49,026★, pushed 2026-12-01, live demos at [pixijs.com/examples](https://pixijs.com/examples) `[Verified]`).
  * Optional companion for designer-authored vector HUD widgets: [`rive-app/rive-wasm`](https://github.com/rive-app/rive-wasm) (1,050★, pushed 2026-12-05, MIT runtime `[Verified]`; note Rive editor is free/freemium `[Non-Open Alternative]` for authoring `.riv` files).
* **License (code AND models/assets):**
  * **Code:** MIT (`pixijs/pixijs`) `[Verified]`.
  * **Models/Assets:** None required—100% procedural GPU vector paths, glow shaders, and particles.
* **Current status & browser compatibility:** Flagship actively maintained 2D WebGL2/WebGPU renderer (Dec 2026 `[Verified]`). Runs in all modern desktop and mobile browsers (automatic WebGL2 fallback when WebGPU is unavailable).
* **How it plugs into Svelte / local MediaPipe / voice:** Layer a transparent `PixiJS` `<canvas>` inside the same aspect-ratio stage box as `video` and `canvas` in `App.svelte` (inheriting `ratio` and `mirrored`). Feed it smoothed MediaPipe landmarks (`11/12` shoulders, `15/16` wrists, `23/24` hips, `25/26` knees, `27/28` ankles) from `pose.ts` each animation frame. Calibrate arc radius/height to the user's own 3-second comfortable range rather than rigid textbook angles.
* **Rough hackathon effort:** **~1 day** (half day for PixiJS overlay + side-arm-raise glowing arc & shoulder ceiling; half day for mini-squat balance bubble + depth arc + subtle completion burst).
* **Privacy, accessibility & accuracy risks:**
  * *Privacy:* 100% local in-browser rendering.
  * *Accuracy:* Single-webcam 2D/3D angles are not clinical goniometry—never label the arc as a medical ROM measurement; frame it explicitly as a *"personal practice target."*
  * *Accessibility:* Keep contrast ≥4.5:1 over dark/bright clothing, avoid red/green-only status (use position + shape + high-contrast luminance), and disable particle bursts when `prefers-reduced-motion` is set.
* **Manual go/no-go check:** Stand 2 meters away in normal clothing and perform 3 side arm raises (1 with a deliberate shoulder shrug) and 3 mini-squats (1 shifting weight visibly right). **Pass:** a teammate watching with **sound muted** spots both the shrug crossing the ceiling line and the balance bubble drifting right within 2 seconds, at ≥20 FPS.

---

### #3. Eyes-Free Musical Movement Sonification

* **15-second user moment:** You step back 2 meters and stop squinting at the laptop. As you lower smoothly into a mini-squat or lift your arm to the side, a warm, soft marimba/pad pitch glides gently with your movement; hitting your calibrated comfortable hold zone blooms a calm major chime; rushing the descent or hiking your shoulder triggers a subtle muted woodblock tap—instant, playful, eyes-free guidance without nagging speech.
* **Why useful beyond wow:** Staring at a laptop screen 2 meters away during standing exercises **breaks neck alignment and balance** (especially for older adults and during lateral arm raises). Real-time movement sonification is clinically studied in motor-rehabilitation literature for pacing and proprioception, requires zero visual attention, and instantly gives `wii-pt` a tactile, joyful *Wii Fit* personality.
* **Best concrete reusable project:**
  * Primary: [`Tonejs/Tone.js`](https://github.com/Tonejs/Tone.js) (15,017★, pushed 2026-12-04; interactive demos at [tonejs.github.io/examples](https://tonejs.github.io/examples/) `[Verified]`).
* **License (code AND models/assets):**
  * **Code:** MIT (`Tonejs/Tone.js`) `[Verified]`.
  * **Models/Assets:** None required—pure Web Audio procedural synthesis (sine/triangle oscillators + gentle envelope/filter), zero copyrighted `.mp3`/`.wav` sample packs.
* **Current status & browser compatibility:** Mature, actively maintained (Dec 2026 `[Verified]`). Runs on native Web Audio API across Chrome, Safari, Firefox, Edge, and mobile browsers. Unlocks cleanly on the existing "Start camera" or "Start call" click.
* **How it plugs into Svelte / local MediaPipe / voice:** Create a tiny `src/lib/sonify.ts` module subscribed to smoothed landmark signals in `App.svelte` (normalized hip vertical drop for mini-squat; wrist elevation + shoulder-ear distance for side arm raise) driving `Tone.Signal.rampTo()` for click-free pitch glides. Attach a Web Audio `AnalyserNode` to `voiceAudio.srcObject` to automatically **duck** sonification gain by −18 dB whenever `gpt-live-1.1` speaks, plus a single prominent "Sound Guide: On/Off" toggle.
* **Rough hackathon effort:** **Half a day (4–6 hours)** including pleasant musical tuning, auto-ducking, and mute toggle.
* **Privacy, accessibility & accuracy risks:**
  * *Privacy:* 100% local synthesis.
  * *Voice-loop risk (`[Unverified]`):* On laptop speakers without headphones, loud chimes could be picked up by the mic and trigger `gpt-live-1.1` speech-wake (`wake_policy: { type: "speech" }`). Mitigate by keeping sonification soft, pure-toned (non-speech spectrum), auto-ducked, and defaulting off or recommending headphones during voice calls.
  * *Accessibility:* Always opt-in/mutable with full visual parity so deaf/hard-of-hearing users or sound-sensitive users lose nothing.
* **Manual go/no-go check:** Perform 3 standing mini-squats and 3 side arm raises at 2 meters on laptop speakers with a live `gpt-live-1.1` call active. **Pass:** a tester with eyes closed can pace a ~3-second descent from audio alone, sonification ducks smoothly when the coach speaks, and chimes cause **0** false voice wake-ups.

---

### #4. Hands-Free 2-Meter Gesture Remote

* **15-second user moment:** You are already standing 2 meters back from your laptop—no walking forward to click buttons, no shouting over living-room noise. Hold a calm **👍 Thumbs Up** for 0.6 seconds to start or confirm your set, show an **✋ Open Palm** to pause/stop immediately, or hold **✌️ Victory** to switch between *Mini-Squat* and *Side Arm Raise*. A crisp radial dwell-ring fills around your hand so accidental waves never trigger anything.
* **Why useful beyond wow:** Eliminates the single biggest everyday friction of webcam home PT—the **"walk back to the laptop" tax**—which is awkward for healthy users and a real fall/fatigue hazard for older or mobility-limited adults. Also provides a reliable silent fallback in noisy rooms or crowded demo venues where voice wake-words misfire.
* **Best concrete reusable project:**
  * Primary: **`GestureRecognizer`** inside [`google-ai-edge/mediapipe`](https://github.com/google-ai-edge/mediapipe) / `@mediapipe/tasks-vision` (38k★, pushed 2026-12-05 `[Verified]`)—**already installed in `wii-pt`'s `package.json`!**
  * Official web samples & live demo: [`google-ai-edge/mediapipe-samples`](https://github.com/google-ai-edge/mediapipe-samples) (2,913★, pushed 2026-12-04 `[Verified]`).
* **License (code AND models/assets):**
  * **Code:** Apache-2.0 (`@mediapipe/tasks-vision`, already in repo `[Verified]`).
  * **Model:** `gesture_recognizer.task` (~8 MB from Google's MediaPipe model storage) — **Apache-2.0** `[Verified]`, fetched at build time with a pinned SHA-256 via the exact same pattern as `scripts/prepare-pose-assets.mjs`.
* **Current status & browser compatibility:** First-party Google AI Edge, actively maintained (Dec 2026 `[Verified]`). Identical WASM + WebGL2/CPU compatibility as `wii-pt`'s existing `PoseLandmarker`.
* **How it plugs into Svelte / local MediaPipe / voice:** Add `gesture_recognizer.task` to `scripts/prepare-pose-assets.mjs` and load `GestureRecognizer` lazily from the same `FilesetResolver` in `apps/frontend/src/lib/pose.ts`. Run it at ~5 Hz **only between reps or when idle** (or gated by wrist raised near chest) so it adds negligible GPU overhead during exercise tracking. Map 600 ms dwell-confirmed gestures (`Thumb_Up`, `Open_Palm`, `Victory`) directly to Svelte state actions (Start/Pause/Switch Exercise/Mute).
* **Rough hackathon effort:** **Half a day (3–5 hours)** — zero new npm dependencies.
* **Privacy, accessibility & accuracy risks:**
  * *Privacy:* 100% local WASM/WebGL inference.
  * *Distance accuracy (`[Unverified]`):* At 2.0–2.5 m on a 720p laptop webcam, a hand spans only ~25–45 pixels, which can reduce `Thumb_Up` vs. `Closed_Fist` reliability in dim light. **Must verify at real 2m distance before shipping.**
  * *False triggers & accessibility:* Side arm raises can briefly resemble an open palm—gate gesture recognition with a 600 ms steady-hold dwell ring and pause it during active rep motion. Because users with hand arthritis or tremor may struggle with finger poses, keep voice and large on-screen buttons as full equivalents.
* **Manual go/no-go check:** Stand at actual exercise distance (**2.0 m**) on a 720p laptop webcam in normal indoor light. Trigger 👍 (start) and ✋ (pause) 10 times each, plus perform 5 normal side arm raises. **Pass:** ≥8/10 intentional gestures register within 1.5 s and **0** false triggers occur during the 5 arm raises.

---

### #5. Interactive 3D Active-Muscle "X-Ray" Guide *(Skip if Time Is Tight)*

* **15-second user moment:** In a sleek side panel beside your skeleton, a rotatable 3D anatomical muscle silhouette dynamically lights up the **target muscles** as you move: quadriceps and glutes glow cool cyan as you bend into a standing mini-squat; during a side arm raise, the middle deltoid illuminates smoothly while the upper trapezius flashes soft amber if your shoulder hikes upward—giving instant visual intuition for *"where you should feel this."*
* **Why useful beyond wow:** Many home PT patients do not know which muscle a movement is meant to target—or why a PT cares about shoulder hiking. Pairing live movement phases with an interactive anatomical target guide builds body awareness and helps patients explain discomfort accurately to their physical therapist.
* **Best concrete reusable project:**
  * Primary assets: [`Z-Anatomy/Models-of-human-anatomy`](https://github.com/Z-Anatomy/Models-of-human-anatomy) (352★, pushed 2026-12-04 `[Verified]`, derived from BodyParts3D).
  * Renderer: [`mrdoob/three.js`](https://github.com/mrdoob/three.js) (120k★, MIT `[Verified]`) or [`google/model-viewer`](https://github.com/google/model-viewer) (8,373★, pushed 2026-12-01, Apache-2.0 `[Verified]`).
  * `[Non-Open Alternative]` Commercial web anatomy embeds (e.g., BioDigital Human, Visible Body) offer polished APIs out of the box but require paid commercial licenses and external cloud embeds.
* **License (code AND models/assets):**
  * **Code:** MIT (`Three.js`) or Apache-2.0 (`<model-viewer>`) `[Verified]`.
  * **Models/Assets:** **CC BY-SA 4.0** (`Z-Anatomy`, derived from BodyParts3D under **CC BY-SA 2.1 Japan**) `[Verified]`. **Important license obligation:** Any decimated/exported GLB muscle meshes distributed with the app require visible attribution to Z-Anatomy & BodyParts3D **and** ShareAlike (CC BY-SA 4.0) redistribution terms for those modified 3D assets.
* **Current status & browser compatibility:** `Z-Anatomy` and `Three.js` are both actively maintained (Dec 2026 `[Verified]`). Once exported to a lightweight compressed `.glb` (Draco/Meshopt, <3 MB), it renders smoothly in any WebGL2 browser.
* **How it plugs into Svelte / local MediaPipe / voice:** Pre-export a single compact `.glb` containing ~10–12 named muscle meshes (quadriceps, glutes, hamstrings, calves, middle deltoid, supraspinatus, upper trapezius) plus a translucent body shell into `apps/frontend/public/models/`. Mount a small `Three.js` viewport in `App.svelte` and modulate mesh `emissiveIntensity` from the existing MediaPipe pose phase (e.g., knee bend depth or shoulder-hike delta).
* **Rough hackathon effort:** **1.5–2 days** — most of the time is offline Blender extraction, mesh decimation, and naming cleanup from Z-Anatomy's large `.blend` template rather than Svelte code.
* **Privacy, accessibility & accuracy risks:**
  * *Privacy:* 100% local rendering.
  * *Clinical/accuracy risk (high if mislabeled):* A webcam **cannot** measure actual EMG muscle activation! Must be clearly labeled **"Target Muscle Guide (Illustrative)"**, never "Live Muscle Activation."
  * *Why to skip if time is tight:* Highest offline asset-prep overhead, ShareAlike attribution/license compliance work on the exported GLB, and overlaps visually with #1's 3D viewport if both are squeezed onto one laptop screen.
* **Manual go/no-go check:** Export the ~10-muscle GLB (<3 MB) and drive emissive highlights live from MediaPipe landmarks during 3 mini-squats and 3 side arm raises. **Pass:** GLB loads in <1.5 s locally, GPU stays ≥15 FPS alongside MediaPipe, and a tester immediately identifies the target muscle + shrug warning without mistaking it for measured EMG.

---

## Sequencing Recommendation

1. **Best single bet (1–2 days):** Build **#1 (Embodied 3D Coach Avatar)**—it directly amplifies `wii-pt`'s existing `gpt-live-1.1` voice killer feature and gives the app an unmistakable human presence.
2. **Best fast-win combo (1.5 days total):** Build **#2 (PixiJS AR Target Arcs & Balance Bubble)** + **#3 (Tone.js Musical Sonification)**—zero external 3D asset licensing, 100% MIT procedural code, and instant *Wii PT* magic on both sight and sound.
3. **Best quick UX polish (+0.5 day):** Add **#4 (MediaPipe `GestureRecognizer`)** once 2-meter recall passes the manual check—zero new npm dependencies.
4. **Defer/Skip for hackathon:** **#5 (Z-Anatomy 3D Muscle Guide)** unless a teammate already has Blender pipeline time and wants an anatomical education mode.

---

## Limitations & Unverified Items

* All GitHub repo star counts, licenses, and push dates were verified via first-party GitHub API/docs on **2026-12-05**.
* **Not tested on live hardware in this research job:** (a) simultaneous WebGL2 GPU frame rate when running MediaPipe `PoseLandmarker` + `Three.js` (`#1`/`#5`) or `PixiJS` (`#2`) on a single laptop; (b) `gpt-live-1.1` speech-wake immunity to laptop-speaker `Tone.js` sonification (`#3`); and (c) `GestureRecognizer` recall at 2.0–2.5 m on a 720p webcam (`#4`). Run the single manual go/no-go check for each feature before committing to it for a demo.
