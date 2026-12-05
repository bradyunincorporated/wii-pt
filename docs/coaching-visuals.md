# Independently Togglable Coaching Visuals

`wii-pt` includes three optional, independently togglable visual coaching aids alongside the local MediaPipe skeleton and conversational voice agent. All three run locally in the browser, default **off** on first visit so zero extra libraries or 3D assets download unasked, persist across reloads in `localStorage` (`wii-pt:coaching-visuals:v1`), and never start the camera, microphone, or voice call implicitly.

## Features and Scope Boundaries

### 1. 3D Coach (`coachAvatar`)
- **What it does:** Renders a full-body 3D coach beside the camera stage that demonstrates a paced **Standing Mini-Squat** (`3.0 s` standard or `4.5 s` slower lowering pace, bottom hold, controlled return) or **Standing Side Arm Raise** (comfortable ~85° shoulder-height abduction with relaxed shoulders and `3.0 s` / `4.5 s` lowering).
- **Live WebRTC lip-sync:** When a `gpt-live-1.1` voice call is active, taps the existing `<audio>` element's `MediaStream` via a Web Audio `MediaStreamAudioSourceNode` into `HeadAudio` (`AudioWorkletNode`, 0 audio outputs) to drive 15 Oculus viseme blendshapes in real time. Audio continues to play solely through the existing page `<audio>` element—no duplicate playback occurs, and muting the `<audio>` element immediately stops viseme motion.
- **Lazy load & teardown:** Dynamically imports `@met4citizen/talkinghead` and `@met4citizen/headaudio` only when toggled on; toggling off disposes the Three.js scene, forces `WEBGL_lose_context`, disconnects audio nodes, and closes the `AudioContext`.

### 2. Target Arcs & Lateral Alignment Bubble (`spatialTargets`)
- **What it does:** Projects a transparent GPU vector overlay (`PixiJS` v8) registered to the live camera or uploaded image box:
  - **Mini-squat:** A personal practice depth arc beside the hip and a horizontal **lateral hip-to-ankle alignment bubble** between the ankles.
  - **Side arm raise:** Bilateral sweeping shoulder-abduction practice arcs (`14°–85°`) and a horizontal **relaxed-shoulder ceiling** line above the shoulders that flags upward shoulder hiking in high-contrast amber.
- **Scope boundary:** Displays **personal practice targets** calibrated from the user's quiet standing baseline—never clinical range-of-motion goniometry or force-plate weight distribution.
- **Lazy load & teardown:** Dynamically imports `pixi.js` only when toggled on, renders strictly on demand when frames or resizes arrive, disables completion sparks under `prefers-reduced-motion: reduce`, and destroys the PixiJS `Application` and WebGL context immediately when toggled off.

### 3. Target Muscle Guide (`muscleGuide`)
- **What it does:** Displays an interactive, rotatable 3D anatomical muscle silhouette (`Three.js` + `OrbitControls`) with front, 3/4, and back camera presets plus clickable/keyboard-selectable muscle descriptions for **Standing Mini-Squat** (*quadriceps femoris*, *gluteus maximus & medius*, *hamstrings*, *gastrocnemius & soleus*) and **Standing Side Arm Raise** (*middle deltoid*, *supraspinatus*, *middle & lower trapezius*, and *upper trapezius* shrug watch). When a pose is in view, target highlights modulate with movement progress.
- **Scope boundary:** Explicitly labeled **Illustrative · Not EMG**. A webcam cannot measure muscle activation; highlights indicate educational target and compensation regions for the selected movement.
- **Lazy load & teardown:** Dynamically imports `three` + `GLTFLoader` + `MeshoptDecoder` only when toggled on; toggling off cancels the animation loop, disposes all geometries and materials, and releases the WebGL context.

## Code and Asset Licences

| Component / Asset | Version / File | Source | Licence |
| --- | --- | --- | --- |
| `@met4citizen/talkinghead` | 1.8.2 | https://github.com/met4citizen/TalkingHead | MIT |
| `@met4citizen/headaudio` (`headaudio.mjs`, `headworklet.min.mjs`, `model-en-mixed.bin`) | 1.1.0 | https://github.com/met4citizen/HeadAudio | MIT |
| MPFB 3D coach character (`public/coach/mpfb-coach.glb`) | WebP + Meshopt compressed from `avatars/mpfb.glb` (`6318ff8`) | Created with Blender & MakeHuman MPFB; documented in `met4citizen/TalkingHead` README | **CC0 1.0 Public Domain** |
| Coach exercise animations (`coach-avatar-engine.ts`) | Procedural quaternion keyframes | Authored in this repository (no Mixamo FBX assets redistributed) | Repository licence |
| `pixi.js` | 8.23.0 | https://github.com/pixijs/pixijs | MIT |
| `three` | 0.187.0 | https://github.com/mrdoob/three.js | MIT |
| Anatomical muscle & body-shell meshes (`public/anatomy/bodyparts3d-muscles.glb`) | BodyParts3D (`FMA7163` skin + 36 bilateral FMA muscle STL structures, simplified & Meshopt compressed) | **BodyParts3D, © The Database Center for Life Science**, https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html (updated 2025-02-27) | **CC BY 4.0 International** |

## Real-Device Manual Verification Steps

1. **Lazy-load baseline:** Open `/` in a fresh window with DevTools **Network** open and all three switches **Off**. Verify zero `.glb`, `pixi`, `three`, or `talkinghead` requests occur, and neither camera nor microphone activates.
2. **Persistence & 8 toggle combinations:** Toggle **3D Coach**, **Target Arcs**, and **Muscle Guide** across all eight states, reload the page, and verify saved states restore cleanly on desktop and mobile widths.
3. **2-meter camera targets:** Click **Start camera**, stand ~2 m back for 1 second to calibrate, then perform 3 slow mini-squats (including one deliberate lateral hip shift) and switch to **Side arm raise** for 3 raises (including one deliberate shoulder shrug). Confirm the alignment bubble drifts on lateral shift and the shoulder ceiling + upper trapezius turn amber on a shrug.
4. **Live WebRTC voice lip-sync & single audio output:** With **3D Coach** on, click **Call** and speak with the coach. Confirm the 3D coach maintains natural eye contact, lip-syncs to coach speech with zero echoed/duplicate audio, and continues audio uninterrupted if **3D Coach** is toggled off mid-call.
