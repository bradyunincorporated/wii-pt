# Standing Unassisted Side Arm Raise Tracker (`side-arm-raise-tracker.ts`)

**Date:** 2026-12-05  
**Source grounding:** [docs/research/standing-side-arm-raise-cues-and-signals.md](research/standing-side-arm-raise-cues-and-signals.md) (PR #20).  
**Scope:** On-device deterministic frontal-2D tracking for **standing unassisted side arm raises (shoulder abduction)** only.

---

## 1. Module Contract (Pure Interface for UI / Voice Consumers)

File: `apps/frontend/src/lib/side-arm-raise-tracker.ts` (zero DOM or Svelte dependencies; reuses `OneEuroPoint2D` from `apps/frontend/src/lib/one-euro.ts`).

### Construction & Controls
- `new SideArmRaiseTracker(overrides?: Partial<SideArmRaiseConfig>)`
- `tracker.processFrame(input: SideArmRaiseFrameInput): SideArmRaiseSnapshot`
- `tracker.setVariant(variant: "straight_arm" | "elbow_led"): void`
- `tracker.reset(): void`

### Typed Per-Frame Input (`SideArmRaiseFrameInput`)
- `landmarks: readonly PoseLandmark[] | null` (MediaPipe Pose Landmarker 33-point normalized output)
- `timestampMs: number` (monotonic media timestamp from `requestVideoFrameCallback`)
- `frameWidth: number`, `frameHeight: number` (required for isotropic aspect-correct 2D geometry: `x` scaled by `frameWidth / frameHeight`)
- `displayMirrored?: boolean` (true when `<video>` is CSS-mirrored; does **not** swap MediaPipe anatomical indices)
- `landmarksMirrored?: boolean` (default `false`; set `true` only if landmarks were extracted from a pre-flipped image)

### Typed Output (`SideArmRaiseSnapshot`)
- **State & confidence:** `phase` (`framing | calibrating | neutral | ascending | top_hold | descending`), `calibrated`, `calibrationProgress`, `confidence`, `confidenceStatus` (`ok | abstained`), `abstentionReasons[]`.
- **Live metrics:** `leftProjectedElevationDeg`, `rightProjectedElevationDeg`, `leftExcursionDeg`, `rightExcursionDeg`, `leftElbowAngleDeg`, `rightElbowAngleDeg`, `leftShoulderRiseProxyNorm`, `rightShoulderRiseProxyNorm`, `torsoLeanDeltaDeg`, `headTiltDeltaDeg`, `effectiveFps` (nullable whenever gated/abstained).
- **Completed reps:** `validRepCount`, `lastRep`, and `closedRep` (non-null only on the exact frame a rep closes), reporting `mode` (`unilateral_left | unilateral_right | bilateral`), `ascentMs`, `topHoldMs`, `descentMs`, `totalMs`, per-arm peak projected elevation/excursion, gated proxies, and `verdict` (`valid | rejected` with `rejectReason`).
- **Observational cue (`cue: SideArmRaiseCue | null`):** At most one observational cue per valid rep (`shoulder_rise_proxy`, `elbow_bent_straight_arm_variant`, `fast_descent_relative`, or `bilateral_asymmetry`), each carrying `measurementBasis` and an explicit `limitationNote`.

### Camera-Path Integration (`apps/frontend/src/App.svelte`)
- Minimal, non-intrusive wiring: when `visualPrefs.exercise === "side-arm-raise"`, `feedCoachingPose()` feeds live camera frames (`video.videoWidth`, `video.videoHeight`, `mirrored`, `frameTimestampMs`) into `sideArmRaiseTracker.processFrame(...)` and stores `sideArmRaiseSnapshot` (also exposed via `?debug=1` `getState().sideArmRaiseSnapshot`).
- Resets cleanly on camera start and exercise switch without duplicating guided UI or voice session flow.

---

## 2. Explicit Scope & Non-Claims

- **Shoulder-rise proxy is not direct scapular motion:** Uses baseline-normalized ear-to-shoulder vertical compression (`(shoulder.y - ear.y) / H_torso`) gated on ear visibility, head-tilt (`<= 7°`), torso-lean (`<= 8°`), and `>= max(0.035, 3 * baselineSigma)`.
- **No Level-2 tempo transfer:** East Sussex Level 2's ~2 s up / ~3 s down tempo is **not** imposed on standing unassisted raises; only clearly asymmetrical fast drops relative to the user's own ascent are flagged.
- **Variant-gated elbow check:** Active only in `straight_arm` mode; automatically marked `variant_not_applicable` in `elbow_led` mode.
- **No clinical prescriptions, load targets, ROM cutoffs, or therapist-level accuracy claims.**

---

## 3. Manual Fixture Verification Results (Disposable Synthetic Fixtures)

Verified locally via a disposable TypeScript harness (not committed to the repository, per `AGENTS.md`) against synthetic known-angle and timing fixtures at 30 FPS (`33 ms` step):

| Check | Fixture Reference | Observed Result | Error / Status |
| :--- | :--- | :--- | :--- |
| **Known-angle frontal geometry (16:9 `1280×720`)** | 30°, 60°, 90° unilateral left (5° neutral rest) | 29.79° *(rejected: 24.79° < 25° min excursion)*, 59.55° *(valid)*, 89.32° *(valid)* | **0.21° – 0.68°** (`1€` filter lag on 1.2 s ramp) |
| **Aspect-ratio invariance (4:3 `640×480` vs. 16:9)** | 30°, 60°, 90° | 29.79°, 59.55°, 89.32° | **0.00°** difference across aspect ratios |
| **Mirroring invariance (`landmarksMirrored: true` vs. `false`)** | 80° unilateral left | Both `unilateral_left`, 79.40° vs. 79.40° | **0.0000°** difference; anatomical side preserved |
| **Unilateral L/R, Bilateral & Timing** | 1500 ms up / 500 ms hold / 1500 ms down (85°) | Correct `unilateral_left`, `unilateral_right`, `bilateral`; `ascent=1188 ms`, `hold=627 ms`, `descent=1320 ms`; `cue=none` | Hysteresis entry/exit (`12°`/`8°`) trims ~312 ms from linear ramp endpoints; `5°` top band adds ~127 ms to hold; no L2 tempo false-flag |
| **Stationary jitter (5 s @ ±0.004 norm noise)** | Quiet neutral stance | `falseReps=0`, `falseCues=0`, `baselineAngleSigma=0.70°` | **Pass** |
| **Dropped frames / clock gap** | 260 ms gap during descent (`>150 ms`) | `verdict=rejected`, `rejectReason=clock_gap`, `maxGapMs=260`, `cue=none` | **Pass** |
| **Shoulder-rise proxy: clear vs. subtle vs. confounders** | Clear `+0.060`, subtle `+0.015`, head tilt `12°`, torso lean `11°`, ear `vis=0.2` | Clear → `proxy=0.065`, `cue=shoulder_rise_proxy`; subtle → `cue=none`; head tilt / torso lean / occluded ear → `proxy=null` with matching abstention reason and `cue=none` | **Pass** |
| **Elbow variant gating & depth foreshortening** | `115°` elbow (`straight_arm` vs. `elbow_led`); `0.45×` upper-arm foreshortening | `straight_arm`: `114.9°` (**0.1°** err) → cue; `elbow_led`: `variant_not_applicable`, `cue=none`; foreshortened: `rejected (depth_foreshortening)` | **Pass** |
| **Fast descent relative** | 1800 ms up / 450 ms down | `ascent=1386 ms`, `descent=528 ms`, `cue=fast_descent_relative` | **Pass** |
| **Reset** | After calibrated valid rep | `phase=framing`, `calibrated=false`, `validRepCount=0`, `lastRep=null`, `baseline=null` | **Pass** |

### Unverified Outside Synthetic Fixtures (Required Before Scoring Subtle Real-World Changes)
- **Physical webcam & real-person repeatability:** Not yet run on live laptop/phone cameras with varied clothing, lighting, hair/collar ear occlusion, or real human movement jitter.
- **Independent-reference & clinical validity:** Not validated against optical motion capture, manual video goniometry, or clinician visual ratings; do not claim therapist-level or clinical single-camera accuracy.
