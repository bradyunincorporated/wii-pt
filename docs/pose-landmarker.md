# Pose Landmarker demo

The web app runs Google's MediaPipe Pose Landmarker in the browser. It draws the 33 body landmarks over a live camera view or an uploaded image and reports what the model returns: landmark count, mean landmark visibility (overall and per body region), time per inference, and whether inference ran on the GPU or CPU delegate.

Pose inference and standing mini-squat rep timing are processed on the device. Camera frames and uploaded images are never sent to the backend or to any other service unless the user explicitly enables on-demand single-frame voice snapshots during a call (see [docs/gpt-live-call-button-plan.md](gpt-live-call-button-plan.md) and [docs/proactive-coaching.md](proactive-coaching.md)).

## Behaviour

- The camera only opens after "Start camera" is pressed. Stop, any error, switching to an image, and leaving the page all stop the camera tracks.
- The camera view starts mirrored; "Flip" toggles mirroring for the camera or an image. The video and the overlay sit in one box that takes the media's aspect ratio, so they flip and resize together.
- "Upload image" analyses one local image file in place of the camera.
- The readout shows "No pose in frame" when the model returns no landmarks.
- Blocked, missing, busy or disconnected cameras, unreadable images, and model files that fail to load each show a message with a way forward.
- The GPU delegate is used when WebGL 2 is available and the model initialises on it; otherwise the CPU delegate is used. The readout names the one in use.

## Sources and licences

| Asset | Version | Source | Licence |
| --- | --- | --- | --- |
| `@mediapipe/tasks-vision` (JavaScript API and WebAssembly runtime) | 1.3.0 | npm package, built from https://github.com/google-ai-edge/mediapipe | Apache-2.0 |
| Pose Landmarker model, lite, float16 | 1 | https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task, documented at https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker | Apache-2.0, stated on Google's "BlazePose GHUM 3D" model card linked from that page |
| Geist typeface | variable, latin subset | Google Fonts | SIL Open Font License 1.1 |
| Geist Mono typeface | variable, latin subset | Google Fonts | SIL Open Font License 1.1 |

The model is not committed. `npm run assets` (run automatically before `npm run dev` and `npm run build`) downloads it once, checks it against a pinned SHA-256, and copies the WebAssembly runtime out of `node_modules`, both into `apps/frontend/public/mediapipe/`. The app then loads them from its own origin, so nothing is fetched from a third party while it runs.

SHA-256 of the pinned model: `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`

## Related features

- Local standing mini-squat rep segmentation, comparison, caption-only mode, and opt-in proactive voice cues: [docs/proactive-coaching.md](proactive-coaching.md).
- Optional WebRTC voice call and opt-in single-still snapshot endpoint: [docs/gpt-live-call-button-plan.md](gpt-live-call-button-plan.md).
