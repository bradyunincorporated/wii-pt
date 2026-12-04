# Standing Movement Tracking Reliability for `wii-pt`

**Research Date:** 2026-12-04  
**Scope:** Technical reliability audit of standing, front-facing webcam movement tracking using `wii-pt`'s local MediaPipe Pose Landmarker pipeline—mapping candidate movements to landmarks and phases, analyzing frontal vs. side/depth failure modes (especially heels near the floor and body translation), ranking measurable signals, specifying calibration/framing/abstention gates, defining Minimum Detectable Change (MDC) and a practical manual validation protocol, and setting objective go/no-go disqualification criteria.  
**Related Repo Docs:** [`webcam-coaching-demo-ranking.md`](./webcam-coaching-demo-ranking.md), [`real-time-webcam-movement-understanding.md`](./real-time-webcam-movement-understanding.md).

---

## 1. Executive Verdict & Concrete Recommendations

### Bottom Line
Under the **standing-only, frontal-view** constraint, a 1–2 minute standing routine built on `wii-pt`'s local MediaPipe Pose Landmarker should **not** blindly chain Mini-Squat + Heel Raise as equal-reliability peers. Technical signal-to-noise ratio (SNR) splits the three standing candidates cleanly into two tiers:

1. **Tier 1 (Recommended Core Pair — Highest Frontal Reliability):**
   - **Standing Front-Facing Side Arm Raise (Active Shoulder Abduction):** Highest 2D frontal-plane signal-to-noise ratio of all candidates. Large in-plane excursion (`0°–150°+`), zero floor/foot framing risk, minimal clothing/support occlusion, and directly supports **controlled eccentric lowering/return** (preserving the core "don't drop/rush the return" teaching moment from Sit-to-Stand) plus clear textbook compensations (shoulder hiking/shrug, contralateral trunk lean).
   - **Supported Standing Mini-Squat (Shallow, ~45–60° knee bend, with *side* hand support—never behind a chair):** Reliable in frontal view **if and only if** measured via **normalized vertical hip drop, eccentric/concentric tempo, lateral trunk/hip shift, and relative Knee-to-Ankle Separation Ratio (KASR)** rather than raw monocular 3D knee flexion degrees or uncalibrated absolute knee valgus degrees. Preserves the **controlled lowering/return** coaching concept in a standing movement without claiming to be a validated CDC STEADI 30-Second Chair Stand or SPPB test.
2. **Tier 2 (High Disqualification Risk — Conditional / Optional Only):**
   - **Supported Standing Heel Raise (Bilateral Calf Raise):** Weakest technical reliability in frontal view. Normal full heel lift is only **4–7 cm** (`≥2 cm` minimum functional cutoff `[Measured in Literature]`), which maps to roughly **10–18 pixels** on a 720p webcam at ~2.5 m—often swamped by bottom-of-frame truncation, shoe/floor low contrast, frontal heel self-occlusion, and MediaPipe ankle/heel jitter. Tracking whole-body vertical rise (head/shoulders/hips) recovers tempo/bounce, **but cannot distinguish a true heel raise from knee/hip extension or slight camera-ward sway** without clean ankle/heel verification.

### Concrete Technical Recommendations
1. **Lead the 1–2 minute standing demo with Side Arm Raise + Supported Standing Mini-Squat** (preserving controlled eccentric lowering/return in both). Include **Heel Raise only if** it passes the explicit frontal-view SNR and MDC disqualification gate in Section 8 on the actual demo webcam.
2. **Enforce *side* support (chair back or wall/countertop to the user's left or right), never standing behind a chair:** Standing behind a chair places the chair back directly between a frontal camera and the user's hips/thighs/knees, recreating the exact chair-occlusion failure mode that motivated dropping seated Sit-to-Stand.
3. **Upgrade the local pose pipeline before tuning exercise rules:** `[Observed in Repo]` `apps/frontend/src/lib/pose.ts` currently runs `pose_landmarker_lite.task` with raw unfiltered landmarks and region-averaged visibility. Switch to **`pose_landmarker_full.task`** (benchmark `heavy` if laptop GPU sustains `≥24 FPS`), add a causal **1€ Filter** per landmark, add a **3-second quiet standing calibration**, and replace region-averaged visibility with **per-chain-landmark visibility + presence + frame-edge margin gates**.
4. **Keep voice + opt-in single frame strictly decoupled from kinematic gating:** `[Observed in Repo]` Voice and opt-in single-frame snapshot are separate and not yet live-validated for real-time coaching. All rep-phase transitions, tempo bars, and abstention decisions must remain deterministic and local at 30 FPS.

---

## 2. Epistemic Labels & System Baseline

To prevent overclaiming accuracy or clinical validity, every technical claim below is tagged:
- **`[Observed in Repo]`** — Verified directly in `wii-pt` source files on `main` (commit `dc6d219`).
- **`[Documented]`** — Stated in official vendor documentation, model cards, or clinical test protocols.
- **`[Measured in Literature]`** — Empirically reported in dated peer-reviewed biomechanics or pose-estimation studies.
- **`[Engineering Assumption / Unvalidated]`** — Geometric calculation or design threshold not yet empirically measured on `wii-pt`; must be verified before demo claims.
- **`[Manual Acceptance Check Required]`** — Must be tested directly by the team using the protocol in Section 7.

### Current `wii-pt` Pose Baseline (`[Observed in Repo]`)
Inspecting `apps/frontend/src/lib/pose.ts`:
- Runs `@mediapipe/tasks-vision` `PoseLandmarker` locally in the browser using **`/mediapipe/pose_landmarker_lite.task`**, `runningMode: "VIDEO"`, `numPoses: 1`, `GPU` (WebGL2) delegate with `CPU` fallback.
- Outputs 33 normalized image landmarks (`poseLandmarks`, `x, y ∈ [0, 1]`, relative `z`) and counts 3D metric world landmarks (`poseWorldLandmarks`, hip-centered meters).
- Currently computes only coarse mean visibility across 4 regions (`Head`, `Torso`, `Arms and hands`, `Legs and feet`), with **no temporal filter**, **no baseline calibration**, **no phase state machine**, and **no abstention gate**.
- Voice call and opt-in single-frame snapshot are separate subsystems and are **not live-validated** for closed-loop movement coaching.

---

## 3. Candidate Movement Mapping: Landmarks, Phases & Controlled-Return Concept

### Why Seated Sit-to-Stand Is Excluded (and What Is Preserved)
Under the owner's standing-only constraint, seated Sit-to-Stand is excluded because a chair seat and backrest occlude hips/thighs/ankles in frontal view, seated-to-standing height shifts stress narrow laptop vertical FOV, and sagittal knee/hip flexion collapses along the frontal optical Z-axis. **What we explicitly preserve** is Sit-to-Stand's highest-value coaching concept: **controlled eccentric lowering/return** (detecting a rushed drop/bounce vs. a smooth, deliberate 2.5–3.0 s return). Neither Mini-Squat nor Side Arm Raise is presented as a validated CDC STEADI 30-Second Chair Stand or SPPB clinical test.

### 3.1 Movement-to-Landmark & Phase Matrix

MediaPipe Pose Landmarker 33-point indices `[Documented]`:
- Ears: `7` (L), `8` (R) | Shoulders: `11` (L), `12` (R) | Elbows: `13` (L), `14` (R) | Wrists: `15` (L), `16` (R)
- Hips: `23` (L), `24` (R) | Knees: `25` (L), `26` (R) | Ankles: `27` (L), `28` (R) | Heels: `29` (L), `30` (R) | Foot indices (toes): `31` (L), `32` (R)

| Candidate Movement | Required Active Kinetic Chain | Coordinate Space & Normalization | Phase State Machine (with Controlled Return) | Primary Observable Coaching Targets | Main Frontal-View Failure Modes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **A. Standing Side Arm Raise** *(Shoulder Abduction — unilateral or bilateral)* | `7, 8, 11, 12, 13, 14, 15, 16, 23, 24` *(upper body + hips; feet optional)* | 2D `poseLandmarks` `(x, y)` normalized by standing torso height $L_{\text{torso}}$ and shoulder width $W_{\text{sh}}$ | `1. STAND_NEUTRAL` (arm `<20°` from torso) → `2. CONCENTRIC_RAISE` (abduction velocity $> v_{\text{up}}$) → `3. TOP_HOLD` (peak elevation, optional 1 s pause) → `4. ECCENTRIC_LOWER` (**controlled 2–3 s return** vs. rushed arm drop) → `5. REP_COMPLETE` | 1. **Controlled lowering tempo** (eccentric duration vs. concentric)<br>2. **Shoulder hiking / shrug** (drop in ear-to-shoulder vertical gap + shoulder-line tilt)<br>3. **Contralateral trunk lean** (torso midline tilt away from raising arm)<br>4. **Elbow bend** (elbow angle `11-13-15` / `12-14-16` collapse) | 1. Raising arm forward (flexion) instead of sideways (abduction) foreshortens humerus in 2D.<br>2. Overhead reach clipping top of frame if camera is too close (`<1.5 m`).<br>3. Loose hoodies/bulky sweaters masking shoulder joint center `11/12`. |
| **B. Supported Standing Mini-Squat** *(Shallow ~45–60° knee bend, light **side** fingertip support)* | `11, 12, 23, 24, 25, 26, 27, 28` *(head-to-ankles; heels optional)* | 2D `poseLandmarks` `(x, y)` normalized by standing $L_{\text{torso}}$ and baseline stance width $W_{\text{ankle},0}$ | `1. STAND_READY` (hip height within $\pm 3\%$ of baseline) → `2. ECCENTRIC_DESCENT` (**controlled 2–3 s lower**; hip $y$ descends) → `3. BOTTOM_INFLECTION` (min hip height / velocity zero-crossing; detect bounce) → `4. CONCENTRIC_ASCENT` (return to standing) → `5. REP_COMPLETE` | 1. **Controlled lowering tempo** (rushed drop / bottom bounce vs. smooth 2–3 s descent)<br>2. **Relative medial knee drift** ($\Delta\text{KASR}$ from standing baseline)<br>3. **Lateral hip/weight shift** (horizontal shift of hip midpoint relative to ankle midpoint)<br>4. **Incomplete return to tall stand** | 1. **Chair-back occlusion** if standing *behind* a chair (must use *side* support).<br>2. Frontal view cannot measure true sagittal knee flexion degrees directly (foreshortened along Z).<br>3. Yaw rotation (`>15°` off-frontal) mimics 2D knee valgus.<br>4. Baggy pants / dark leggings on dark floor blur knees `25/26`. |
| **C. Supported Standing Heel Raise** *(Bilateral calf raise, light **side** fingertip support)* | `11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32` *(full body + feet/heels)* | 2D `poseLandmarks` `(x, y)` anchored to baseline standing ankle/heel $y_0$ and torso/hip $y_0$; **not** hip-centered `poseWorldLandmarks` alone | `1. FLAT_STAND` (ankles & hips at baseline) → `2. CONCENTRIC_LIFT` (upward vertical rise of ankles/hips) → `3. TOP_PAUSE` (hold $\ge 0.8\text{ s}$ at peak) → `4. ECCENTRIC_LOWER` (**controlled 2–3 s lower** vs. bounce) → `5. REP_COMPLETE` | 1. **Controlled lowering / anti-bounce** (eccentric duration + top pause)<br>2. **Gross vertical lift proxy** (whole-body rise, *not* true cm heel height)<br>3. **Lateral sway / hip shift** during lift | 1. **Tiny signal:** 4–7 cm lift = ~10–18 px at 2.5 m (720p).<br>2. **Frontal heel self-occlusion:** heels `29/30` sit behind ankles/shoes.<br>3. **Floor/edge clipping:** feet sit in bottom 5–10% of frame.<br>4. **Confounded proxy:** whole-body rise cannot separate heel lift from knee un-bending or forward sway without foot lock. |

---

## 4. Frontal vs. Side/Depth Limitations: Physics of Failure

### 4.1 Monocular Depth Ambiguity (`poseLandmarks` vs. `poseWorldLandmarks`)
MediaPipe outputs two coordinate spaces `[Documented]`:
- **`poseLandmarks` (2D normalized image `x, y` + relative `z`):** High in-plane stability when movement lies parallel to the camera sensor (frontal plane for side arm raise, lateral sway, and KASR), but subject to **pinhole perspective scaling** ($x_{\text{img}} \propto X/Z, \; y_{\text{img}} \propto Y/Z$).
- **`poseWorldLandmarks` (3D metric meters, origin at hip midpoint):** Removes image-resolution dependence, **but** monocular 3D depth is regressed from a single RGB image using GHUM shape priors `[Documented]`. Peer-reviewed validation against Vicon optical motion capture on older adults (`PMC12115460`, May 2025) measured **7.88–8.54 mm medial–lateral RMSE** vs. **51.20–54.55 mm anterior–posterior (depth) RMSE**—a **6x error penalty along the optical Z-axis** `[Measured in Literature]`.

**Direct consequences for our three standing candidates:**
1. **Side Arm Raise (Frontal Advantage):** Pure shoulder abduction occurs in the **coronal (frontal) plane**, perpendicular to the optical axis. In-plane `(x, y)` geometry directly captures arm elevation angle, elbow angle, shoulder hiking, and trunk lean with minimal Z-axis dependence. Validation studies report high relative reliability for frontal shoulder abduction (`ICC 0.85–0.99`, though raw uncalibrated RMSE can still reach `5°–12°` and increases above `90°` if the arm drifts forward out of plane) `[Measured in Literature]`.
2. **Mini-Squat (Frontal Tradeoff):** Knee flexion and anterior trunk lean occur primarily in the **sagittal plane** (along the camera's Z-axis in frontal view). Therefore, in frontal view:
   - **Do NOT compute raw 2D or 3D knee flexion degrees** (`hip-knee-ankle` angle) as a depth readout; sagittal flexion foreshortens the femur toward the camera, making angle estimates noisy and bias-prone.
   - **DO compute normalized vertical hip drop** ($\Delta y_{\text{hip}} / L_{\text{torso}}$) for phase/tempo/depth consistency, **bilateral lateral hip shift**, and **relative $\Delta\text{KASR}$** (change in knee-to-ankle horizontal separation ratio from standing baseline). In 2D video studies, KASR demonstrates stronger reliability (`ICC 0.89–0.94`) and better correlation with 3D knee abduction mechanics than raw FPPA (Mizner et al., 2012) `[Measured in Literature]`, while normalizing MediaPipe knee valgus to baseline posture eliminates the `18.83°–19.68°` absolute bias observed against Vicon MX (Asaeda et al., 2024, `PMC11399566`) `[Measured in Literature]`.
3. **Heel Raise (Worst-Case Frontal Geometry):** Plantarflexion rotates the foot in the **sagittal plane**. In a frontal view, the heel landmarks (`29, 30`) sit *behind* the forefoot/ankle/shoe sole and compress into a tiny 2D region near the floor.

### 4.2 Heels Near the Floor: Pixel Budget & Occlusion Analysis
Clinical biomechanics literature (Silbernagel; Hébert-Losier et al., 2009 & 2017) establishes that normal maximal standing heel-rise height in healthy adults is **4–7 cm**, with **$\ge 2\text{ cm}$** often used as the minimum functional repetition cutoff `[Measured in Literature]`.

Consider a typical laptop webcam (`1280×720`, ~60° vertical FOV) placed at **2.5 m** to fit a 1.75 m standing adult with head and foot margin (`[Engineering Assumption / Unvalidated]` geometric calculation):
- Visible vertical height at 2.5 m: $H \approx 2 \times 2.5 \times \tan(30^\circ) \approx 2.89\text{ m}$ (`~2.5 px/cm` or `~4.0 mm/px`).
- A **5 cm** heel lift equals **~12.5 pixels** (only **1.7%** of normalized image height `y`). A **2 cm** shallow lift equals **~5 pixels** (**0.7%** of image height).
- Meanwhile, `pose_landmarker_lite.task` exhibits multi-pixel frame-to-frame jitter on lower-extremity landmarks—especially when feet sit in the bottom 10% of the frame, shoes match a dark floor or mat, or overhead room lighting casts a shadow under the heel.
- **Why `poseWorldLandmarks` does NOT save frontal Heel Raise:** Because `poseWorldLandmarks` places `(0, 0, 0)` at the **hip midpoint**, lifting the entire body upward on the toes moves the floor away from the hips, *not* the hips away from the origin. Measuring ankle-to-heel vertical delta in world space depends on tiny foot-segment predictions (`27-29-31`) that are heavily occluded in frontal view and subject to the 51–55 mm monocular depth error floor `[Measured in Literature]`.
- **Why whole-body rise (shoulders/hips `y`) is a leaky proxy:** In a frontal view, if the user straightens slightly bent knees or leans 10 cm toward the camera while keeping heels flat, hip/shoulder `y` shifts by a similar `10–15 px` amount (`[Engineering Assumption / Unvalidated]`). Thus, whole-body vertical rise can track **tempo and bounce** *only* when paired with a verified flat-vs-lifted foot check—or it risks false-positive reps.

### 4.3 Body Translation & Perspective Scale Drift
Standing users naturally shift weight, step slightly closer/farther between sets, or sway forward/backward:
- **Anterior–posterior translation ($\Delta Z$):** Stepping just **20 cm closer** from 2.5 m to 2.3 m increases apparent pixel height by **~8.7%** (`2.5 / 2.3`). For a 1.75 m person occupying ~440 px, the head/shoulders shift by **~19 px**—larger than an entire 5 cm heel raise!
- **Mitigation:**
  1. **Scale-invariant ratios first:** Express vertical displacements relative to the user's *current* or *calibrated* torso length $L_{\text{torso}} = \|\bar{P}_{\text{shoulder}} - \bar{P}_{\text{hip}}\|$ and horizontal knee alignment as $\text{KASR} = |x_{25} - x_{26}| / |x_{27} - x_{28}|$.
  2. **Scale-drift guard:** Monitor torso-length ratio $L_{\text{torso}}(t) / L_{\text{torso},0}$ (when torso is upright). If it drifts by **$> \pm 8\%$** (indicating the user stepped closer/farther), **trigger automatic recalibration or abstain** rather than comparing raw image `y` against stale baselines (`[Engineering Assumption / Unvalidated]`).
  3. **Camera pitch:** Keep the laptop camera near waist-to-chest height and level (`<10°` downward tilt). Steep downward tilt from a low table compresses lower-leg vertical travel and amplifies perspective distortion when hips move posteriorly during a mini-squat.

---

## 5. Signal Reliability Ranking (Frontal-View Single Webcam)

Signals are ranked from **highest** to **lowest** technical reliability under local MediaPipe Pose Landmarker (assuming upgrade to `full` + 1€ Filter + 3 s standing calibration).

| Rank | Signal | Target Movement(s) | Exact Landmark Formula (2D `poseLandmarks`) | SNR & Frontal Robustness | Primary Failure Mode |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **In-plane shoulder abduction angle & eccentric lowering duration** | Side Arm Raise | Angle between torso vector $(\bar{P}_{11,12} \to \bar{P}_{23,24})$ and upper-arm vector $(P_{11} \to P_{13})$ or $(P_{12} \to P_{14})$; phase duration from peak-to-return velocity zero-crossings | **Very High** — Large excursion (`60°–150°`), purely in frontal plane, zero floor occlusion, immune to mild distance change | User raises arm forward (sagittal flexion) instead of sideways; overhead clipping if too close |
| **2** | **Contralateral trunk lean (frontal torso tilt)** | Side Arm Raise, Mini-Squat | Angle of midline vector $(\bar{P}_{23,24} \to \bar{P}_{11,12})$ relative to vertical $(0, -1)$, minus standing baseline $\theta_{\text{trunk},0}$ | **High** — Anchored by the 4 largest, highest-confidence core landmarks (`11, 12, 23, 24`) | Very loose/boxy tops shifting apparent hip/shoulder centers |
| **3** | **Normalized vertical hip drop & eccentric/concentric tempo** | Mini-Squat | $\Delta y_{\text{hip,norm}}(t) = (y_{\bar{23,24}}(t) - y_{\bar{23,24},0}) / L_{\text{torso},0}$; eccentric duration $t_{\text{inflection}} - t_{\text{start}}$ | **High** — Macro displacement (`15–30 cm` = `35–75 px` at 2.5 m); robust for tempo/plop/bounce detection | Chair placed *behind* user (occludes `23, 24`); stepping closer/farther without recalibration |
| **4** | **Shoulder hiking / shrug delta** | Side Arm Raise | Relative decrease in vertical ear-to-shoulder gap $(y_{11} - y_7)/L_{\text{torso}}$ (or `12-8`) plus shoulder-line tilt $\text{atan2}(y_{12}-y_{11}, x_{12}-x_{11})$ vs. baseline | **Medium-High** — Clear frontal-plane cue when shrug is visible (`≥15–20%` gap drop), though small in raw pixels | Hair/headgear obscuring ears `7, 8`; user tilting head sideways instead of hiking shoulder |
| **5** | **Relative Knee-to-Ankle Separation Ratio ($\Delta\text{KASR}$)** | Mini-Squat | $\text{KASR}(t) = \frac{\|x_{25} - x_{26}\|}{\|x_{27} - x_{28}\|}$; evaluate $\Delta\text{KASR} = \text{KASR}(t) - \text{KASR}_0$ | **Medium** — Dimensionless, cancels perspective scale, superior to raw 2D FPPA `[Measured in Literature]` | Body yaw (`>15°` off frontal) creates false valgus; baggy pants/dark leggings blur `25, 26` |
| **6** | **Lateral hip/weight shift** | Mini-Squat, Heel Raise | Horizontal offset $(x_{\bar{23,24}}(t) - x_{\bar{27,28}}(t)) / W_{\text{ankle},0}$ minus baseline | **Medium** — Good for gross unilateral shift (`>12–15%` of stance width) | Ankle occlusion or narrow stance shrinking denominator $W_{\text{ankle},0}$ |
| **7** | **Whole-body vertical rise (tempo proxy for heel raise)** | Heel Raise | $(y_{\bar{11,12},0} - y_{\bar{11,12}}(t)) / L_{\text{torso},0}$ combined with $(y_{\bar{23,24},0} - y_{\bar{23,24}}(t)) / L_{\text{torso},0}$ | **Low-Medium** — Cleaner than raw heel `y`, tracks bounce/tempo if feet stay planted, **but confounded** by knee straightening or forward sway | Stepping/swaying forward mimics upward lift; cannot verify actual heel clearance |
| **8** | **Direct frontal heel/ankle vertical lift** | Heel Raise | $(y_{29,30,0} - y_{29,30}(t)) / L_{\text{torso},0}$ or heel-to-toe vertical gap $(y_{31} - y_{29})$ | **Low (Disqualification Risk)** — Only `10–18 px` full lift at 2.5 m; frontal self-occlusion behind shoe/ankle; bottom-of-frame truncation | Fails frequently in normal shoes, dark floors, or laptop desk FOV |
| **9** | **Uncalibrated absolute 3D knee flexion / valgus degrees (frontal)** | Mini-Squat | Raw 3D angle from `poseWorldLandmarks` | **Unreliable (Do Not Use)** — `18.8°–19.7°` raw valgus bias (`PMC11399566`) and `51–55 mm` A–P depth RMSE (`PMC12115460`) `[Measured in Literature]` | Systematic error exceeds physiological coaching thresholds |

---

## 6. Calibration, Framing & Abstention Specification

### 6.1 Pipeline Upgrades Needed Before Exercise Logic
1. **Model Variant:** Upgrade `MODEL_PATH` in `apps/frontend/src/lib/pose.ts` from `pose_landmarker_lite.task` (~5.6 MB, lower occlusion resilience) to **`pose_landmarker_full.task`** (~9.2 MB) `[Documented]`. Benchmark `pose_landmarker_heavy.task` (~30.7 MB) on the target demo laptop; adopt `heavy` only if sustained inference stays `≥24 FPS` without dropping frames (`[Manual Acceptance Check Required]`).
2. **Causal Smoothing (1€ Filter):** Apply a per-coordinate **1€ Filter** (Casiez et al., 2012) to `poseLandmarks` `(x, y)` before computing angles or velocities `[Measured in Literature]`. Starting parameters (`[Engineering Assumption / Unvalidated]`, tune in validation): `minCutoff = 1.0 Hz`, `beta = 0.007`, `dCutoff = 1.0 Hz`—suppresses static standing jitter without lagging fast drop/bounce detection.
3. **Strict Mirror Separation:** Apply selfie mirroring (`scaleX(-1)`) purely in CSS display, never to landmark coordinates, so `LEFT_*` and `RIGHT_*` anatomical indices remain invariant.

### 6.2 Two-Mode Pre-Flight Framing & 3-Second Baseline Calibration
Because Side Arm Raise only needs head-to-hips while Mini-Squat/Heel Raise need head-to-feet, run a **mode-aware pre-flight framing check** followed by a **3-second quiet standing calibration**:

1. **Framing Gate (must hold green for 1.0 s before starting):**
   - **Required landmarks** (per movement's Active Kinetic Chain in Section 3.1) must all have `visibility >= 0.65` AND `presence >= 0.70` `[Documented]` (note: `presence` confirms the joint is inside the frame; `visibility` confirms it is unoccluded).
   - **Edge-margin safety band:** All required landmarks must sit inside `x ∈ [0.08, 0.92]` and `y ∈ [0.06, 0.94]` (`[Engineering Assumption / Unvalidated]`). For Side Arm Raise, require top-of-head `y_0 >= 0.18` so overhead/high-abduction wrists don't clip the top edge; for Heel Raise/Mini-Squat, require ankles/heels `y <= 0.93` so feet aren't cropped.
   - **Frontal alignment check:** Shoulder width-to-torso height ratio $W_{\text{sh}} / L_{\text{torso}}$ must be `>= 0.45` (flags severe side-profile yaw; tune per person during calibration) and shoulder-line tilt `< 10°`.
   - **Support placement prompt (for Mini-Squat / Heel Raise):** Prompt user to place a sturdy chair or wall **to their side** (light fingertip contact), never directly in front of their legs/hips.

2. **3-Second Quiet Standing Calibration (90 frames @ 30 FPS):**
   Capture and store per-user baseline means and **empirical static noise standard deviations ($\sigma_{\text{static}}$)**:
   - Standing torso length $L_{\text{torso},0}$ and shoulder width $W_{\text{sh},0}$ (scale normalizers).
   - Baseline hip midpoint $y_{\bar{23,24},0}$, baseline ankle/heel $y_0$, baseline KASR$_0$, baseline ear-to-shoulder vertical gaps, and baseline trunk tilt $\theta_{\text{trunk},0}$.
   - **Live static noise floor** $\sigma_{\text{static}}$ for each active metric (e.g., $\sigma_{\text{abduction}}$, $\sigma_{\text{hipDrop}}$, $\sigma_{\text{KASR}}$, $\sigma_{\text{heelY}}$). This directly feeds the per-session MDC gate in Section 7!

### 6.3 Deterministic Abstention Rules (Silence Beats False Cues)
The local engine **must suppress form critique** (and optionally display a neutral setup hint) whenever any gate trips:

| Abstention Gate | Trigger Condition (`[Engineering Assumption / Unvalidated]` starting thresholds) | Required System Behavior |
| :--- | :--- | :--- |
| **1. Landmark Occlusion / Dropout** | Any active-chain landmark has `visibility < 0.65` or `presence < 0.70` for `> 250 ms` during a rep | Pause rep scoring; show neutral framing hint (*"Step back slightly so your legs stay in view"*) |
| **2. Edge Clipping** | Any active-chain landmark enters outer 5% border (`x < 0.05` or `x > 0.95` or `y < 0.04` or `y > 0.96`) | Abstain from ROM/alignment cue; prompt user to recenter |
| **3. Frame-Rate / Timing Jitter** | Rolling FPS `< 15` or inter-frame timestamp gap `> 150 ms` during eccentric/concentric phase | Suppress all tempo/rushed-lowering cues for that rep (CPU stalls mimic fast drops) |
| **4. Scale Drift (Body Translation)** | Upright $L_{\text{torso}}$ changes by `> ±8%` vs. $L_{\text{torso},0}$ between reps | Auto-invalidate baseline and prompt 2 s pause to recalibrate; suppress height-based cues |
| **5. Out-of-Plane Yaw** | Apparent shoulder width drops `> 25%` below $W_{\text{sh},0}$ (user turned `> ~40°` sideways) | Suppress frontal KASR, shoulder-shrug, and lateral-shift cues |
| **6. Multi-Person / Identity Jump** | Hip midpoint jumps `> 20%` of frame width in `< 100 ms` (bystander hijack) | Discard current rep; wait 1.0 s for single-pose stability |
| **7. Below-MDC Noise Gate** | Observed deviation $|\Delta m|$ is `< max(fixed_floor, 2.77 × σ_static)` | Treat as indistinguishable from measurement noise; stay silent |

---

## 7. Minimum Detectable Change (MDC) & Practical Manual Validation Protocol

### 7.1 Why We Do Not Invent Accuracy Numbers
No peer-reviewed study has validated `wii-pt`'s exact browser pipeline (`@mediapipe/tasks-vision` + laptop webcam + standing demo lighting) on these three standing exercises. Claiming "95% accuracy" or "±2° error" would be fabricated. Instead, we anchor on:
1. **Standard statistical MDC definition `[Documented]`:**
   $$\text{SEM} = \text{SD} \times \sqrt{1 - \text{ICC}}, \qquad \text{MDC}_{95} = 1.96 \times \sqrt{2} \times \text{SEM} \approx 2.77 \times \text{SEM}$$
   For within-session real-time thresholding against quiet-standing jitter, the **minimum within-session signal floor** is $2.77 \times \sigma_{\text{static}}$ (measured during the 3-second calibration). Any coaching cue triggered by a change smaller than $\text{MDC}_{95}$ is statistically indistinguishable from tracking noise.
2. **Published literature reference bounds `[Measured in Literature]`** (as sanity checks, *not* substitutes for local testing):
   - 2D frontal knee valgus FPPA (video/app): $\text{SEM} = 2.72^\circ\text{–}3.01^\circ$, $\text{MDC}_{95} = 7.54^\circ\text{–}8.93^\circ$ (Munro et al., 2012).
   - MediaPipe 5xSTS vs. Vicon: medial–lateral RMSE `7.88–8.54 mm`, anterior–posterior RMSE `51.20–54.55 mm` (`PMC12115460`, 2025).
   - MediaPipe raw knee valgus vs. Vicon: `18.83°–19.68°` absolute bias, resolved by baseline excursion normalization (`PMC11399566`, 2024).
   - MediaPipe frontal shoulder abduction vs. lab/goniometer: `ICC 0.85–0.99`, raw uncalibrated RMSE `~5°–12°` depending on angle and camera orthogonality `[Measured in Literature]`.

### 7.2 Zero-Patient-Data Manual Validation Protocol (`[Manual Acceptance Check Required]`)
Before locking the demo routine, run a **45-minute internal team validation** (2–3 teammates, zero patient data, no real recordings committed to the repo) on the actual demo laptop webcam (`1280×720 @ 30 FPS`) under realistic room lighting:

1. **Part 1 — Static Noise Floor & Scale-Drift Test (5 min/person):**
   - Stand quietly for 10 s in frontal view at `2.2–2.5 m` (full body) and `1.5–1.8 m` (upper body). Record `σ_static` and compute $2.77 \times \sigma_{\text{static}}$ for: shoulder abduction angle, ear-to-shoulder gap, trunk tilt, normalized hip `y`, KASR, and heel/ankle `y`.
   - Step 20 cm forward and 20 cm back while keeping heels flat; verify whether the scale-drift gate catches it and whether Heel Raise false-triggers.

2. **Part 2 — Physical Reference / Ground-Truth Calibration Check (10 min/person):**
   - **Tempo ground truth:** Use a 60 BPM phone metronome. Perform 5 reps at **3 s eccentric lower** (clean) and 5 reps at **0.8 s rushed lower** (fault) for each candidate movement. Compare logged eccentric duration against metronome ground truth (target error `≤ ±0.25 s`).
   - **Heel-height ground truth:** Place a 5 cm reference block (e.g., taped stack of coasters/book) beside the heel on the floor; perform 5 full raises matching block height and 5 flat-foot knee-straightening "fake" raises. Measure peak heel/ankle `y` and hip `y` excursion vs. `2.77 × σ_static`.
   - **Arm-raise & squat alignment ground truth:** Tape a vertical plumb line (masking tape on wall behind user) to verify trunk lean and shoulder hike visually during review; perform 5 clean reps + 5 scripted fault reps per movement (shrug, trunk lean, medial knee collapse, rushed return).

3. **Part 3 — Adversarial / Degraded Framing Test (10 min):**
   - Test 4 failure conditions per movement: (a) chair placed *behind* user vs. *beside* user, (b) dark shoes on dark floor / shadow at feet, (c) loose hoodie/sweatpants, (d) feet clipped at bottom edge or bystander crossing background.
   - Verify the abstention gate stays silent or prompts framing rather than firing a false form cue.

### 7.3 Manual Acceptance Targets (Pass/Fail Before Demo)
- **Clean-rep false-nag rate:** `≤ 5%` across all clean metronome reps (silence beats false correction).
- **Rushed-return (eccentric tempo) detection:** `≥ 90%` recall separating `≤ 1.0 s` rushed lower from `≥ 2.5 s` controlled lower, with `0%` false triggers during CPU/FPS dips.
- **Scripted compensation recall (arm shrug, trunk lean, medial knee drift):** `≥ 80%` on exaggerated-to-moderate scripted faults across ≥2 consecutive reps.
- **Degraded-input abstention recall:** `≥ 95%` (system pauses/prompts framing instead of hallucinating cues).
- **Anatomical laterality accuracy:** `100%` (hard blocker—any left/right swap disables side-specific phrasing).

---

## 8. Disqualification Criteria: What Removes Part of the Routine

Use these explicit, testable go/no-go gates during the manual validation run. If a movement fails any **Disqualify** trigger on the actual demo hardware/venue, drop it from the live routine rather than shipping a fragile demo:

| Movement | Hard Disqualification Trigger | Fallback / Mitigation |
| :--- | :--- | :--- |
| **Supported Standing Heel Raise** | 1. Frontal heel/ankle vertical excursion during a full 5 cm raise is **`< 3.0 × σ_static`** (SNR too low to separate lift from jitter), **OR**<br>2. Flat-foot forward sway (15–20 cm) or knee straightening triggers a false rep on the whole-body proxy, **OR**<br>3. Venue camera distance/desk angle clips feet (`y > 0.94`) or drops ankle/heel `visibility < 0.65` on `> 15%` of frames. | **Drop Heel Raise from the live routine.** Run a tighter, higher-reliability 1–2 min routine with **Side Arm Raise + Supported Standing Mini-Squat** (or switch Heel Raise to a strict side-profile camera only if the demo allows turning 90°, which conflicts with the single-orientation frontal preference). |
| **Supported Standing Mini-Squat** | 1. Demo setup forces standing **behind** a chair (chair back occludes hips/knees `visibility < 0.65`), **OR**<br>2. Venue lacks `~2.2–2.5 m` depth for head-to-ankle framing, **OR**<br>3. Loose clothing or lighting pushes KASR `2.77 × σ_static` above `0.15` (masking real medial knee drift). | 1. Move support chair/wall to the **side**.<br>2. If KASR is noisy but normalized hip-drop tempo is clean, **restrict Mini-Squat cues to controlled lowering tempo + lateral hip shift** and disable knee-valgus cues.<br>3. If space is `< 2.0 m`, fall back to **Side Arm Raise only**. |
| **Standing Side Arm Raise** | 1. Overhead/high-abduction wrists clip top of frame (`y < 0.04`) and user cannot step back to `~1.6–1.8 m`, **OR**<br>2. Shoulder-hike `2.77 × σ_static` exceeds `20%` of baseline ear-to-shoulder gap under demo lighting. | Cap target abduction range at shoulder height (`~90°–110°`, which eliminates top-of-frame clipping while still cleanly showing controlled lowering, shoulder shrug, and trunk lean). |
| **Global Pipeline (`pose_landmarker_lite`)** | `pose_landmarker_lite.task` fails clean-rep false-nag (`> 5%`) or static jitter bounds even after 1€ filtering. | Upgrade to `pose_landmarker_full.task` (or `heavy` if `≥ 24 FPS`); if hardware cannot sustain `≥ 15 FPS`, abstain from tempo coaching. |

---

## 9. Scope & Clinical Safety Guardrails

- **Coaching observable form, never diagnosing or clearing:** `wii-pt` is a movement-practice and form-awareness coach—not a clinical diagnostic tool, not a substitute for a licensed physical therapist, and not an autonomous rehabilitation clearance system.
- **No equivalence claims to validated clinical tests:** A supported standing mini-squat or side arm raise preserves the *controlled eccentric lowering/return* coaching concept, but must **not** be labeled or scored as a validated CDC STEADI 30-Second Chair Stand or SPPB assessment.
- **No perfect-accuracy promises:** Monocular webcam pose estimation is inherently sensitive to lighting, clothing, occlusion, and out-of-plane rotation. Deterministic abstention (Section 6.3) is a primary safety and trust feature, not a fallback afterthought.
- **Immediate stop rule:** Surface a clear, calm UI reminder to stop immediately if any movement causes pain, dizziness, or instability; never coach a user to push through symptoms.

---

## 10. Dated Authoritative Public Sources

1. **Google AI Edge (Verified 2026-12-04):** *MediaPipe Pose Landmarker Guide for Web* & `@mediapipe/tasks-vision` — Documents 33-point landmark topology (including ankles `27/28`, heels `29/30`, foot indices `31/32`), `poseLandmarks` vs. hip-centered metric `poseWorldLandmarks`, `visibility` vs. `presence` scores, and `Lite` / `Full` / `Heavy` `.task` model tiers.  
   https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web
2. **Bazarevsky V, Grishchenko I, Raveendran K, Zhu T, Zhang F, Grundmann M (2020-06-17):** *BlazePose: On-device Real-time Body Pose Tracking* (`arXiv:2006.10204`, CVPR Workshop) — Two-stage detector-tracker architecture and Lite/Full/Heavy accuracy-latency tradeoffs.  
   https://arxiv.org/abs/2006.10204
3. **Casiez G, Roussel N, Vogel D (2012-05):** *1€ Filter: A Simple Speed-Based Low-Pass Filter for Noisy Input in Interactive Systems* (ACM CHI 2012) — Adaptive velocity-tuned smoothing filter for real-time skeletal tracking.  
   https://gery.casiez.net/1euro/
4. **Hsu et al. (2025-05-15):** *Evaluating Degenerative Lumbar Disease with Markerless 3D Motion Capture: Reliability and Validity in Sit-to-Stand Test* (*Bioengineering*, `PMC12115460`) — Validates MediaPipe against Vicon in older adults, reporting `7.88–8.54 mm` medial–lateral RMSE vs. `51.20–54.55 mm` anterior–posterior depth RMSE (`ICC 0.81–0.99`).  
   https://pmc.ncbi.nlm.nih.gov/articles/PMC12115460/
5. **Asaeda et al. (2024-08-23):** *Reliability and Validity of Knee Valgus Angle Calculation at Single-Leg Drop Landing by Posture Estimation Using Machine Learning* (*Journal of Orthopaedics*, `PMC11399566`) — Documents `18.83°–19.68°` raw absolute knee valgus error in MediaPipe vs. Vicon MX, resolved by normalizing to baseline excursion.  
   https://pmc.ncbi.nlm.nih.gov/articles/PMC11399566/
6. **Mizner RL, Chmielewski TL, Toepke JJ, Tofte KB (2012):** *Comparison of 2-Dimensional Measurement Techniques for Predicting Knee Angle and Moment During a Drop Vertical Jump* (*Clinical Journal of Sport Medicine*, PMID `22544058`) — Introduces and validates Knee-to-Ankle Separation Ratio (KASR, `ICC 0.89–0.94`) as a stronger 2D frontal proxy for 3D knee abduction mechanics than raw FPPA.  
   https://doi.org/10.1097/JSM.0b013e31823a46ce
7. **Munro A, Herrington L, Comfort P (2012):** *Reliability of 2-Dimensional Video Assessment of Frontal-Plane Dynamic Knee Valgus During Common Athletic Screening Tasks* (*Journal of Sport Rehabilitation*, PMID `22104115`) — Establishes 2D FPPA reliability (`ICC 0.59–0.91`), `SEM = 2.72°–3.01°`, and `MDC95 / SDD = 7.54°–8.93°`.  
   https://doi.org/10.1123/jsr.21.1.7
8. **Hébert-Losier K, Newsham-West RJ, Schneiders AG, Sullivan SJ (2009) & Hébert-Losier K et al. (2017):** *Raising the Standards of the Calf-Raise Test: A Systematic Review* (*Journal of Science and Medicine in Sport*, PMID `19231286`) & *Updated Reliability and Normative Values for the Standing Heel-Rise Test in Healthy Adults* (*Physiotherapy*, 2017) — Documents standing heel-rise height biomechanics (`4–7+ cm` healthy normative lift; `≥2 cm` minimum functional repetition cutoff) and standardization gaps.  
   https://doi.org/10.1016/j.jsams.2008.12.628 | https://doi.org/10.1016/j.physio.2017.03.002
9. **JMIR Rehabilitation and Assistive Technologies (2026):** *Single-Camera Smartphone BlazePose Validation on Functional Lower-Limb Tasks* (`e102399`) — Reports task-specific single-camera concurrent validity (`ICC ~0.77` squat) and `~15%` low-confidence frame dropout in unconstrained views.  
   https://rehab.jmir.org/2026/1/e102399
10. **Ludewig PM, Reynolds JF (2009):** *The Association of Scapular Kinematics and Glenohumeral Joint Pathologies* (*JOSPT*, 39(2):90–104) — Clinical basis for observing shoulder hiking / upper-trapezius compensation during arm elevation.  
    https://doi.org/10.2519/jospt.2009.2808
11. **CDC STEADI Toolkit:** *30-Second Chair Stand Test* — Cited strictly to clarify why standing mini-squat preserves controlled-return coaching *without* claiming equivalence to the validated chair-stand clinical protocol.  
    https://www.cdc.gov/steadi/
