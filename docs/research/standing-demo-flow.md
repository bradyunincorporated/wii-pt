# Standing-Only 90-Second Coaching Demo Choreography & Use-Case Selection for `wii-pt`

**Date:** 2026-12-04  
**Scope:** Demo choreography, staging, fallback design, and use-case comparison for a standing-only, frontal-view, 90-second `wii-pt` coaching demo. Builds on [webcam-coaching-demo-ranking.md](./webcam-coaching-demo-ranking.md) and [real-time-webcam-movement-understanding.md](./real-time-webcam-movement-understanding.md) while honoring the standing-only product constraint.

---

## 1. Executive Verdict & Concrete Recommendations

**Verdict:** Adopt a **standing-only, frontal-view, 90-second lower-body coaching flow** anchored on a **Controlled-Tempo Standing Mini-Squat** as the primary teaching moment, staged with **side-adjacent fingertip support** (never a chair in front of the user), and paired with a **conditional Supported Standing Heel Raise** that falls back cleanly to a **Supported Standing Slow March** if ankle/heel tracking fails at the venue. If the venue cannot fit a ~2.2–2.5 m full-body frame, switch the entire demo to the **Standing Front-Facing Side Arm Raise (Shoulder Abduction)**—which is the highest-reliability frontal-2D alternative on current tech.

**Five Concrete Decisions:**
1. **Drop all seated phases; preserve #1's controlled lowering/return as standing eccentric tempo.** Do **not** include a sit-to-stand phase (seated/chair occlusion is unreliable in frontal 2D view), and do **not** claim a standing mini-squat is a validated CDC 30-Second Chair Stand or SPPB test. Carry forward only the biomechanical principle—**resisting gravity smoothly on the way down instead of dropping/bouncing, then returning tall under control**—inside a shallow standing mini-squat.
2. **Make Beat 1 (Controlled Lowering vs. Rushed Drop) the single audience-visible teaching moment.** It relies on large, high-visibility macro landmarks (hip/shoulder midpoint vertical velocity) that run reliably at 30 FPS in local MediaPipe Pose Landmarker (`lite`), is unmistakable from the back row, and proves why real-time coaching beats a workout video or rep counter.
3. **Merge #1's tempo concept and #3's alignment focus cleanly rather than running two redundant squat sets.** A 3-beat structure works best as: **Beat 1 (Controlled-Tempo Mini-Squat — core teaching moment)** → **Beat 2 (Aligned Mini-Squat — symmetry check, kept brief or merged into Rep 3–4)** → **Beat 3 (Supported Standing Heel Raise — fine balance finish, conditional on venue foot-tracking check)**.
4. **Never place a chair in front of the user.** Put a sturdy chair back or wall **to one side** (perpendicular to the camera-to-user line) so light fingertip support is available without occluding hips, knees, shins, or feet.
5. **Keep the core 90-second demo self-contained on local MediaPipe Pose Landmarker.** In the current `wii-pt` codebase, MediaPipe Pose Landmarker runs locally in the browser, whereas `gpt-live-1.1` voice + opt-in single-frame snapshot (`POST /api/voice/snapshot`) are separate and **not yet live-validated**. Do not make the live stage demo depend on unvalidated cloud voice/snapshot behavior.

---

## 2. Grounding in Current `wii-pt` Tech & Constraints

To keep recommendations realistic for hackathon execution, this analysis separates what is **observed** in the current repository and published literature from **assumptions** about unbuilt coaching logic:

| Category | Current Status | Implication for Demo Choreography |
| :--- | :--- | :--- |
| **On-Device Pose (`[Observed — Repo]`)** | `@mediapipe/tasks-vision` v1.3.0 running `pose_landmarker_lite.task` (float16, Apache-2.0) locally in the browser (`docs/pose-landmarker.md`). Outputs 33 landmarks, mean visibility (overall + per body region), inference ms, and GPU/CPU delegate. No exercise scoring or coaching state machine exists yet. | Choreography must prioritize **large, high-visibility 2D frontal landmarks** (shoulders, hips, knees, elbows, wrists) over fine millimeter foot/heel geometry, and use **relative baseline-normalized deltas** rather than raw uncalibrated 3D world angles. |
| **Voice + Single Frame (`[Observed — Repo]`)** | OpenAI `gpt-live-1.1` WebRTC voice + opt-in single-frame `POST /api/voice/snapshot` (`gpt-4.1-mini`) are implemented separately from the Pose loop (`docs/gpt-live-call-button-plan.md`), explicitly **unverified against live OpenAI API or physical mic/webcam**, and explicitly barred from claiming motion from a still image. | Motion/tempo coaching must run **locally from 30 FPS pose kinematics** with deterministic browser visual cues (and optional browser speech). Cloud voice + single still frame can only be layered later as an *optional setup check* (e.g., "Am I framed cleanly?") once live-validated. |
| **Frontal View & Standing Constraint (`[Observed — Owner Testing]`)** | Seated/chair occlusion proved unreliable; frontal view performed better than oblique/seated setups; demo must remain **standing-only**. | Eliminates seated Chair Stand (#1 as originally staged) and front-of-body chair placement. Favors 2D frontal-plane metrics (`x, y` pixel vectors), which 2024–2025 validation studies also find more reliable than single-camera 3D `z`-depth estimation `[Observed — Literature]`. |
| **Clinical Boundary (`[Observed — Regulatory]`)** | `wii-pt` is a **general movement-practice and form-awareness coach**, not a diagnostic tool, clinical assessment substitute, or autonomous rehab prescriber. | Never claim a standing mini-squat replaces the CDC 30-Second Chair Stand or SPPB, never promise perfect tracking accuracy, and include a calm pain/dizziness stop cue. |

---

## 3. Timed 90-Second Standing-Only Demo Flow (Combining Ideas #1, #3, and #4)

**Target runtime:** **90 seconds** (fits comfortably inside the 1–2 minute window with a 15–30 second buffer for live narration).  
**Camera:** Single laptop webcam at chest/waist height (~1.0–1.2 m), **frontal view (0°)**, **~2.2–2.5 m** from presenter, head-to-shoe full body inside frame.  
**Support Staging:** Sturdy chair back or wall placed **to the presenter's right or left side** (arm's length, completely outside the torso/leg silhouette).

```mermaid
flowchart LR
  S0["0:00-0:10<br/>Framing & Baseline<br/>(10s)"]
  B1["0:10-0:38<br/>Beat 1: Controlled-Tempo<br/>Mini-Squat (28s)<br/>*Primary Teaching Moment*"]
  B2["0:38-0:60<br/>Beat 2: Aligned<br/>Mini-Squat (22s)<br/>*Symmetry Check*"]
  B3["0:60-0:82<br/>Beat 3: Supported<br/>Heel Raise (22s)<br/>*or Slow March Fallback*"]
  END["0:82-0:90<br/>Calm Summary<br/>(8s)"]

  S0 --> B1 --> B2 --> B3 --> END
```

### Beat-by-Beat Run of Show

| Time | Beat & Source Concept | Presenter Action | What Local Pose Measures (Frontal 2D) | On-Screen UI & Coach Output |
| :--- | :--- | :--- | :--- | :--- |
| **0:00–0:10** *(10s)* | **Setup & Baseline Calibration** | Stands tall facing camera, fingertips resting lightly on side chair back/wall, feet hip-width apart. | Verifies `shoulders, hips, knees, ankles` visibility `≥ 0.65` for 1.5 s; records baseline standing hip/shoulder `y`, knee-to-ankle `x` ratio, and shoulder-line levelness. | Green **"Ready — Full body in view"** badge. Subtle vertical midline guide and calm stop reminder (*"Stop if you feel pain, dizziness, or unsteadiness"*). |
| **0:10–0:38** *(28s)* | **Beat 1: Controlled-Tempo Standing Mini-Squat** *(Preserves #1's controlled lowering/return without sitting)* | **Rep 1 (0:10–0:20):** Performs a shallow mini-squat (~40–50° knee bend), **dropping quickly into the bottom (~0.5–0.6 s) with a small bounce**, then stands up.<br>**Rep 2 (0:20–0:38):** Applies cue—lowers smoothly over **~3 seconds**, pauses briefly, and returns tall with control. | Hip-midpoint and shoulder-midpoint vertical displacement ($\Delta y$) and downward velocity ($\dot{y}_{\text{down}}$) at 30 FPS; eccentric descent duration (`ms`) and inflection bounce. | **★ Single Audience-Visible Teaching Moment:**<br>• Rep 1 bar flashes amber (`0.6s — rushed drop`). Coach: *"Good depth—you dropped quickly on the way down. Next rep, take 3 smooth seconds to lower."*<br>• Rep 2 bar fills smoothly green (`3.0s — controlled`). Coach: *"Much steadier—smooth 3-second lower and tall return."* |
| **0:38–0:60** *(22s)* | **Beat 2: Aligned Standing Mini-Squat** *(Preserves #3's alignment focus)* | Performs **2 controlled shallow reps**: on Rep 3, allows a slight, safe **uneven weight shift / mild inward knee drift**; on Rep 4, keeps knees tracking smoothly over middle toes with centered hips. *(Optional: if keeping the demo to one single fault, perform 2 clean aligned reps to show consistency instead of staging a second fault.)* | Baseline-normalized medial knee excursion ($\Delta x_{\text{knee}}$ relative to ankle midpoint) and hip-center lateral shift ($\Delta x_{\text{hip}}$), gated by visibility `≥ 0.70`. | If staging the second cue: *"Your hips shifted right—stay centered and track both knees forward."* On Rep 4: *"Even and steady—knees aligned over your toes."* |
| **0:60–0:82** *(22s)* | **Beat 3: Supported Standing Heel Raise** *(Preserves #4's balance/ankle finish — or swaps to Slow March fallback)* | With light side fingertip support, performs **3 slow heel raises**: Rep 1 rushed with a quick bottom bounce; Reps 2–3 smooth lift, **1-second top pause**, slow lower. | Primary: ankle/heel vertical lift ($\Delta y_{\text{ankle}}$) + pause duration at peak. Fallback signal: shoulder/hip midpoint vertical rise + rhythmic bounce detection. | Rep 1: *"Pause one full beat at the top and lower slowly—avoid bouncing."* Reps 2–3: *"Steady lift and controlled lower."* |
| **0:82–0:90** *(8s)* | **Calm Session Summary** | Steps back to neutral standing posture. | Aggregates rep count, descent tempo improvement (`0.6s → 3.0s`), and stability consistency. | Clean 3-line summary card (e.g., *Tempo improved: 0.6s → 3.0s controlled lower; 6 steady standing reps*). No clinical score, no diagnosis, no clearance claim. |

### Clinical Honesty Note on Preserving #1 Without a Chair Stand
* **What is preserved:** Eccentric lower-body control (slowing downward momentum against gravity) and controlled concentric return to full upright extension—the exact movement-quality habit that separates mindful practice from a hurried rep.
* **What is explicitly NOT claimed:** A standing mini-squat is **not** a validated CDC STEADI 30-Second Chair Stand Test or NIA Short Physical Performance Battery (SPPB) 5-Times Sit-to-Stand test `[Observed — Literature]`. Those clinical tests require a standardized 17-inch armless chair, full seated contact, and arms-crossed protocol. In narration and UI copy, describe Beat 1 as a **"Controlled-Tempo Mini-Squat"** (analogous to the Otago Exercise Programme's standing knee bends), never as a "standing chair-stand test."

---

## 4. Beat-by-Beat Value Audit & The Single Teaching Moment

### The Single Audience-Visible Teaching Moment
> **Beat 1, Rep 1 → Rep 2: Catching a rushed 0.6-second drop/bounce in a shallow standing mini-squat and confirming a smooth 3.0-second controlled lower on the very next rep.**

**Why this single moment should carry the demo:**
1. **High signal-to-noise ratio in frontal 2D:** Vertical hip/shoulder displacement during a mini-squat is ~15–25 cm and uses the highest-confidence torso/hip landmarks in MediaPipe Pose Landmarker `lite`. Unlike absolute 3D knee valgus angles—which exhibit **18.83°–19.68° raw error** against Vicon optical motion capture without baseline normalization `[Observed — Literature]`—eccentric descent duration (`0.6 s` vs. `3.0 s`) is a macro temporal signal that 30 FPS local tracking resolves cleanly.
2. **Instant "back-row" legibility:** Judges do not need biomechanics training to see a hurried drop-and-bounce transform into a slow, deliberate 3-second lower with a live Tempo Bar shifting from amber (`0.6s`) to green (`3.0s`).
3. **Clear contrast against naive tools:** A follow-along video keeps playing regardless, and a rep counter increments `1` on a rushed drop. Catching *how* the rep was lowered—and immediately confirming the presenter's correction—proves closed-loop coaching in 25 seconds.

### Does Every Beat Actually Add Value?

| Beat | Value Added to a 90-Second Demo | Risk / Drawback | Verdict |
| :--- | :--- | :--- | :--- |
| **Beat 1: Controlled-Tempo Mini-Squat** | **High.** Carries the core teaching moment, macro-signal reliability, and direct link to everyday lower-body control. | Low—robust even in normal clothing and imperfect lighting. | **Keep (Core Anchor).** |
| **Beat 2: Aligned Mini-Squat** | **Moderate (Conditional).** Shows frontal-plane symmetry (left/right weight shift or knee tracking) that a simple timer cannot see. | **Repetition & false-positive risk:** Running two separate mini-squat beats back-to-back can feel like repeating the same exercise. Frontal knee valgus tracking is sensitive to baggy pants and camera yaw, and requires baseline-normalized excursion (`PMC11399566`). | **Fold into Beat 1 as Reps 3–4 (or keep to 15s max).** Do not pitch two separate squat exercises; treat Beat 1+2 as one 4-rep **"Controlled & Centered Mini-Squat"** block where tempo is the primary spoken cue and symmetry is a calm secondary indicator. |
| **Beat 3: Supported Standing Heel Raise** | **Moderate Clinically / Low-to-Moderate Visually.** Completes a realistic Otago-style standing progression (quads/glutes → calves/ankle balance) and shows multi-exercise flow in 90 seconds. | **High tracking fragility:** Heel lift is only ~4–8 cm, feet sit at the bottom frame edge (clipped/shadowed), shoes/dark floors degrade `pose_landmarker_lite` ankle/heel landmarks, and small lift height is hard to see from across a room. | **Keep only if venue acceptance check passes; otherwise swap to Graceful Substitute.** |

---

## 5. Support & Staging Assessment (Safety Without Occlusion)

Standard clinical guides (e.g., Otago Exercise Programme, NIA) instruct users to stand *behind* a chair or facing a counter for knee bends and calf raises `[Observed — Literature]`. In a **frontal single-webcam** setup, putting a chair directly in front of the user places the chair back between the camera and the user's hips, knees, and shins—reintroducing the exact occlusion problem the standing-only constraint is meant to eliminate.

| Staging Option | Frontal Webcam Visibility | Physical Safety / Support | Practicality in Hackathon / Home | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **1. Side-Adjacent Support** *(Sturdy chair back or counter placed to one side, perpendicular to camera-user axis, braced against wall/mat)* | **Excellent (Unobstructed).** Entire frontal body silhouette from head to shoes stays clear of furniture. | **Good** for light fingertip balance support (matches Otago progression to one-hand support). *Caveat:* leaning heavily on one side can create slight lateral trunk shift—cue "light fingertips, tall torso." | **High.** Fits any room with one sturdy non-rolling chair or kitchen counter. | **Recommended Default.** |
| **2. Side-Wall Fingertip Touch** *(Presenter stands sideways ~arm's length from a wall, facing camera)* | **Best (Zero Furniture).** Zero chair legs/backs in frame; clean background contrast. | **Very Good** for light balance support; a wall cannot tip or slide like an unsecured folding chair. | **Very High.** Available in almost every home and demo room. | **Best Zero-Chair Alternative.** |
| **3. Two-Side Support** *(Narrow hallway, doorframe, or two chairs outside silhouette)* | **Good** if supports stay strictly outside shoulder width. | **Highest** bilateral balance support for frail or balance-limited users. | **Low on stage; Moderate at home.** | **Best for Higher-Support Home Users** *(not needed on stage)*. |
| **4. Freestanding (No Support)** | **Best.** | **Safe only for healthy presenters; inadequate for balance-limited/older adults.** | **High on stage.** | **Acceptable for healthy presenter demo only**—always state that real balance-limited users should use side-wall or side-counter support. |
| **5. Chair in Front (Classic "Behind Chair")** | **Poor.** Chair back occludes hips/knees/shins in frontal view. | High bilateral support. | High, but breaks tracking. | **Avoid for frontal webcam tracking.** |

---

## 6. Graceful Substitute When Heel Tracking Fails

Because Standing Heel Raises (#4) have the lowest visual signal-to-noise ratio of the three beats, build a **two-tier graceful fallback**:

### Tier 1 — Signal-Level Fallback (Keep Heel Raise, Drop Fragile Foot Metrics)
If ankle/heel landmark visibility (`indices 27–32`) drops below `0.65` or jitter exceeds threshold during calibration, **do not fabricate heel-height feedback**. Either:
* Track **whole-body vertical rise & tempo** from the shoulder/hip midpoint (`y` lift + top-pause duration + bounce cadence) and explicitly limit coaching copy to tempo/pause (*"Pause one beat at the top and lower slowly"*), never claiming ankle alignment or exact heel height; **or**
* Abstain from Beat 3 form critique and trigger Tier 2.

### Tier 2 — Exercise-Level Graceful Substitute (Recommended Venue Swap)
If pre-demo testing shows foot clipping, dark-floor jitter, or poor audience visibility for heel raises, replace Beat 3 (0:60–0:82) with one of two standing-only substitutes:

1. **Primary Lower-Body Substitute: Supported Standing Slow March (Alternating Knee Lift)**
   * **Movement:** With light side-wall/side-chair fingertip support, lift one knee smoothly to a comfortable hip-height march (~45–70° hip flexion), hold 1 full second, and place the foot down softly; repeat alternating sides (2 reps/side).
   * **Why it works when heel raises fail:** Knee/hip vertical travel is **20–35 cm** (4–6× larger than a heel raise), uses high-visibility hip/knee/torso landmarks, stays 100% standing and frontal-view friendly, and remains clinically aligned with lower-body balance and single-leg stance control (Otago-style balance progression).
   * **Observable coaching cue:** Catches **rushed foot drop** or **compensatory sideways trunk lean** away from the lifted leg (*"Keep your torso tall—lift the knee a little lower so you don't lean sideways"*).
2. **Cramped-Venue / Upper-Body Pivot Substitute: Standing Front-Facing Side Arm Raise (Shoulder Abduction)**
   * If full-body framing (~2.2–2.5 m) itself is blocked by a crowded booth or desk, replace the full-body lower-limb sequence with the **Standing Side Arm Raise** (evaluated in Section 7).

---

## 7. Comparison: Standing Lower-Body Flow vs. Standing Front-Facing Side Arm Raise (Shoulder Alternative)

The strongest alternative to the standing lower-body sequence is **Standing Front-Facing Side Arm Raise (Shoulder Abduction)**: standing upright facing the webcam (~1.3–1.8 m away), raising one or both arms smoothly out to the side in the frontal plane to a comfortable height (~90–120°), and lowering slowly over 3 seconds.

### Head-to-Head Comparison

| Criterion | Option A: Standing Lower-Body Flow *(Controlled Mini-Squat + Heel Raise / Slow March)* | Option B: Standing Front-Facing Side Arm Raise *(Shoulder Abduction)* |
| :--- | :--- | :--- |
| **Frontal 2D Webcam Reliability (`pose_landmarker_lite`)** | **Strong on Beat 1 (Mini-Squat tempo)**; **Moderate on Beat 2 (knee alignment)**; **Fragile on Beat 3 (heel raise)** due to bottom-of-frame foot clipping and 4–8 cm displacement. | **Strongest overall.** Abduction happens *directly in the 2D frontal plane* using large, high-visibility upper-body landmarks (ears, shoulders, elbows, wrists, hips). Validation studies report good-to-excellent MediaPipe shoulder abduction reliability (commonly `ICC > 0.85–0.95` vs. goniometry/mocap, typical agreement ~`±6°–7°`) `[Observed — Literature]`. |
| **Camera Distance & Framing** | Needs **~2.2–2.5 m** clear floor space to keep head through shoes in frame. | Needs only **~1.3–1.8 m** (waist-up / thigh-up framing); zero floor/foot clipping risk. |
| **Teaching Moment Clarity** | **Very high:** Rushed 0.6s drop vs. smooth 3.0s controlled lower is instantly intuitive to every judge. | **Very high:** Catching **early shoulder hiking** (shrugging the shoulder toward the ear) or **sideways trunk lean** before the arm reaches target height is a textbook PT cue (`Ludewig & Reynolds, 2009`), immediately visible on screen. |
| **Preserves #1's Controlled Lowering Concept?** | **Directly** (eccentric lower-body descent + tall return). | **Partially** (controlled 3-second eccentric arm lowering vs. dropping the arm, though less directly linked to standing/getting-up mobility). |
| **Safety & Staging** | Safe when shallow and paired with side-wall/side-chair support; slightly higher balance demand than upper-body work. | **Highest safety margin** (stable two-foot stance, zero load, easy to stop below any uncomfortable range). |
| **Audience Resonance** | **Broadest elder-care & everyday mobility appeal** (falls prevention, leg strength, independence), though squats can risk an "AI fitness app" first impression if not framed around controlled rehab/mobility tempo. | **Sharpest "a real PT would notice that" differentiation** (shoulder hiking is rarely caught by fitness rep counters), slightly narrower elder-care resonance than lower-body leg strength. |

### Substantiating Population & Clinical Need (Without Implying Demand)
Both use cases sit inside large, well-documented public-health and rehabilitation problem spaces `[Observed — Literature]`:

* **Lower-Body Standing Strength & Fall Prevention (Option A):**
  * **CDC Older Adult Falls Data:** More than **1 in 4 U.S. adults aged 65+** (over **14 million** people) report falling each year, leading to roughly **4.5 million emergency department visits** and over **43,000 deaths** annually; falling once doubles the risk of falling again (`CDC, 2024–2025`).
  * **Exercise Efficacy:** A landmark **Cochrane Systematic Review** (`Sherrington et al., 2019`; 81 trials, 19,684 participants) found high-certainty evidence that structured exercise reduces the rate of falls in community-dwelling older adults by **23%** overall—**24%** for balance/functional exercises and **34%** for programs combining balance/functional training with resistance exercises.
  * **Protocol Precedent:** The evidence-based **Otago Exercise Programme (OEP)** explicitly includes **standing knee bends (mini-squats)** and **standing calf/heel raises** with progressive hand support as core home-based strength and balance exercises.
* **Shoulder Pain & Active Elevation Rehab (Option B):**
  * **Epidemiology:** Shoulder pain is consistently reported as one of the top three musculoskeletal complaints in outpatient care (behind low back and knee pain). Systematic reviews (`Luime et al., 2004`; `Lucas et al., 2022`) document wide global prevalence across recall windows (e.g., point prevalence ~7%–26%, 1-year ~5%–47%, lifetime up to ~67% depending on case definition and cohort).
  * **Clinical Relevance of the Cue:** Active exercise therapy is frontline conservative care for rotator cuff-related shoulder pain (RCRSP), and abnormal scapular elevation ("shoulder hiking" / upper-trapezius overactivity) during arm elevation is a well-documented compensatory pattern addressed in physical therapy (`Ludewig & Reynolds, 2009`).
* **Shared Unsupervised Home Exercise Problem:**
  * Systematic reviews of home-based physical therapy (`Jack et al., 2010`; `Essery et al., 2017`; `Argent et al., 2018`) report unsupervised home exercise program (HEP) non-adherence commonly ranging from **~30% to 50%+** (and up to 70% in some musculoskeletal cohorts), with **self-efficacy** (confidence in performing exercises correctly) identified as a key predictor of adherence.
* **Explicit Non-Demand Boundary:** High epidemiological prevalence and documented HEP non-adherence establish that these are **real, consequential clinical movement domains**, **not** evidence of product-market fit, user willingness to pay, or validated adoption for a webcam coaching app like `wii-pt`.

### Clear Use-Case Recommendation
* **If the demo venue has ~2.2–2.5 m of clear space and good front lighting:** Lead with **Option A (90-second Standing Lower-Body Flow: Controlled-Tempo Mini-Squat + Heel Raise / Slow March fallback)** because it satisfies the standing-only constraint, preserves #1's controlled lowering/return concept, and carries the broadest elder-care + rehab story.
* **If the venue is tight (<2 m), dimly lit at floor level, or requires maximum tracking reliability with zero foot-framing risk:** Switch cleanly to **Option B (Standing Front-Facing Side Arm Raise)**—it is the most geometrically forgiving frontal-2D exercise on `pose_landmarker_lite`.

---

## 8. Epistemic Ledger: Observed Evidence vs. Assumptions vs. Manual Acceptance Checks

### A. Observed Evidence
* **Repo state:** `pose_landmarker_lite.task` runs locally in-browser via `@mediapipe/tasks-vision` v1.3.0 with 33 landmarks and per-region visibility readouts (`docs/pose-landmarker.md`). Voice (`gpt-live-1.1`) + opt-in single still snapshot (`gpt-4.1-mini`) exist on a separate path and have **not** been live-tested (`docs/gpt-live-call-button-plan.md`).
* **Owner testing:** Seated/chair occlusion was unreliable; frontal view performed better; demo must be standing-only.
* **Published biomechanics & clinical evidence:** Raw MediaPipe absolute knee valgus deviates by 18.83°–19.68° vs. Vicon until normalized to initial baseline excursion (`PMC11399566`, 2024); monocular anterior-posterior depth RMSE is ~6× worse than medial-lateral RMSE (`PMC12115460`, 2025); frontal 2D vectors outperform single-camera 3D depth lifting for frontal tasks; MediaPipe shoulder abduction achieves high reliability (`ICC > 0.85–0.95`) in clear frontal views; terminal post-rep bandwidth feedback outperforms continuous mid-rep commentary for motor learning (`Salmoni et al., 1984`; `Sigrist et al., 2013`); CDC falls, Cochrane Sherrington (2019), Otago OEP, shoulder prevalence (`Lucas et al., 2022`), and HEP non-adherence (`Essery et al., 2017`; `Argent et al., 2018`).

### B. Assumptions (Must Be Validated Before Stage Use)
1. **Unbuilt local coaching state machine:** Assumes a deterministic browser TypeScript state machine (1€ Filter + baseline calibration + eccentric descent timer + visibility abstention gate) will be implemented on top of the existing Pose Landmarker loop.
2. **Venue geometry & lighting:** Assumes the demo space allows ~2.2–2.5 m distance for full-body framing with even front lighting (no strong window/projector backlight directly behind the presenter).
3. **Clothing contrast:** Assumes the presenter wears contrasting, non-baggy trousers/shoes so knees and ankles separate cleanly from the floor and background.
4. **Local speech/UI sufficiency:** Assumes concise on-screen visual cues (Tempo Bar + single-line coach text, optionally paired with browser Web Speech API) deliver the teaching moment reliably even if `gpt-live-1.1` voice is disabled.

### C. Manual Acceptance Checks (Zero Patient Data — Run Before Demo Day)
Perform these pass/fail checks with a healthy teammate on the actual demo laptop, webcam, lighting, and clothing (no patient data, no real clinical recordings):

1. **Framing & Side-Support Occlusion Check (Pass/Fail):** Stand at ~2.3 m in frontal view with fingertips on a side-adjacent chair back or wall. Verify `pose_landmarker_lite` sustains `≥ 20 FPS` and mean visibility `≥ 0.70` across shoulders, hips, knees, and ankles for 10 seconds with zero landmark jumps onto the chair.
2. **Beat 1 Teaching-Moment Separation Check (Pass/Fail):** Perform 5 rushed mini-squat drops (~0.5–0.7 s lower) and 5 controlled lowers (~2.5–3.5 s lower). **Pass criteria:** ≥ 4/5 rushed drops trigger the tempo cue within 1.5 s of rep completion, and 0/5 controlled lowers trigger a false rushed-drop cue.
3. **Beat 2 Symmetry Baseline Check (Pass/Fail):** Perform 5 centered shallow mini-squats in demo trousers. **Pass criteria:** 0/5 clean centered reps trigger a false knee-drift or hip-shift cue after baseline calibration.
4. **Beat 3 Heel-Raise Go/No-Go Check (Pass/Fail):** Perform 5 slow heel raises (1-second top pause) and 5 bounced heel raises at venue distance. **Pass criteria:** Ankle/heel visibility stays `≥ 0.65` and the peak lift cleanly exceeds static standing jitter by ≥ 2.5×. **If this check fails, lock in the Supported Standing Slow March substitute** and drop heel raises from the stage script.
5. **Degraded-Input Abstention Check (Pass/Fail):** Step 0.5 m closer so ankles exit the frame, or have a second person walk behind the presenter. **Pass criteria:** Movement coaching pauses/abstains rather than emitting hallucinated form errors.
6. **Shoulder Alternative Fallback Check (Pass/Fail):** Stand at ~1.5 m facing the camera; perform 3 clean side arm raises and 3 raises with mild shoulder shrugging. Verify shoulder-to-ear compression is visually distinct and clean reps trigger 0 false alerts.
7. **Separate Voice + Snapshot Verification (Only if Enabling Cloud Voice):** Complete the 4 unverified live checks in `docs/gpt-live-call-button-plan.md` (API handshake, real-device audio/barge-in, single-still opt-in snapshot without fabricated motion, clean hangup while Pose keeps running). If any check fails or adds latency, keep cloud voice **off** for the 90-second stage demo.

---

## 9. Safety & Scope Guardrails

* **No accuracy promises:** Never claim millimeter precision, clinical-grade goniometry, or 100% error detection from a single consumer webcam.
* **No diagnosis, prescription, or rehab clearance:** Frame `wii-pt` strictly as a **movement-practice and form-awareness coach** for general wellness or future *clinician-prescribed* home routines—never to diagnose injuries, replace a physical therapist, or clear someone as "safe from falling."
* **Safe demonstration habits only:** Every staged "mistake" on stage must be a mild, everyday habit (a slightly rushed 0.6 s shallow mini-squat lower, a quick bounce on a heel raise, or a mild shoulder shrug)—never deep painful flexion, exaggerated knee collapse, or unstable balance stunts.
* **Visible stop rule:** Keep a calm stop cue visible during every session: *"Stop immediately if you feel pain, dizziness, or unsteadiness."*

---

## 10. Dated Authoritative Public Sources

1. **Centers for Disease Control and Prevention (CDC) (Updated 2024–2025):** *Older Adult Falls Data & STEADI Toolkit* — Documents >14 million (>1 in 4) U.S. adults aged 65+ falling annually, ~4.5 million ED visits, >43,000 deaths, and the standardized 30-Second Chair Stand Test protocol.  
   https://www.cdc.gov/falls/data-research/index.html | https://www.cdc.gov/steadi/
2. **Sherrington C, Fairhall NJ, Wallbank GK, et al. (2019-01-31):** *Exercise for preventing falls in older people living in the community.* Cochrane Database of Systematic Reviews, Issue 1, Art. No. CD012424 — High-certainty evidence of 23% overall fall-rate reduction (24% balance/functional; 34% combined balance/functional + resistance).  
   https://doi.org/10.1002/14651858.CD012424.pub2
3. **Campbell AJ, Robertson MC / University of Otago (2003; UNC CGEC U.S. Implementation Guide):** *Otago Exercise Programme to Prevent Falls in Older Adults* — Home-based strength and balance protocol prescribing standing knee bends (mini-squats) and standing calf raises with progressive hand support.  
   https://www.med.unc.edu/aging/cgwep/courses/otago-exercise-program/
4. **Lucas J, van Doorn P, Hegedus E, Lewis J, van der Windt D (2022-12-08):** *A systematic review of the global prevalence and incidence of shoulder pain.* BMC Musculoskeletal Disorders, 23:1073.  
   https://doi.org/10.1186/s12891-022-05973-8
5. **Luime JJ, Koes BW, Hendriksen IJM, et al. (2004):** *Prevalence and incidence of shoulder pain in the general population; a systematic review.* Scandinavian Journal of Rheumatology, 33(2):73–81.  
   https://doi.org/10.1080/03009740310004667
6. **Ludewig PM, Reynolds JF (2009-02):** *The Association of Scapular Kinematics and Glenohumeral Joint Pathologies.* Journal of Orthopaedic & Sports Physical Therapy (JOSPT), 39(2):90–104.  
   https://doi.org/10.2519/jospt.2009.2808
7. **Essery R, Geraghty AWA, Kirby S, Yardley L (2017; Epub 2016-04):** *Predictors of adherence to home-based physical therapies: a systematic review.* Disability and Rehabilitation, 39(6):519–534.  
   https://doi.org/10.3109/09638288.2016.1153160
8. **Argent R, Daly A, Caulfield B (2018-03-01):** *Patient Involvement With Home-Based Exercise Programs: Can Connected Health Interventions Influence Adherence?* JMIR mHealth and uHealth, 6(3):e47.  
   https://doi.org/10.2196/mhealth.8518
9. **Asaeda M, et al. (2024-08-23):** *Reliability and Validity of Knee Valgus Angle Calculation at Single-Leg Drop Landing by Posture Estimation Using Machine Learning.* Journal of Orthopaedics (`PMC11399566`) — Documents 18.83°–19.68° raw absolute MediaPipe knee-valgus error vs. Vicon MX, resolved by baseline-normalized excursion.  
   https://pmc.ncbi.nlm.nih.gov/articles/PMC11399566/
10. **Hsu et al. (2025-05-15):** *Evaluating Degenerative Lumbar Disease with Markerless 3D Motion Capture: Reliability and Validity in Sit-to-Stand Test.* Bioengineering (`PMC12115460`) — Documents 7.88–8.54 mm medial-lateral RMSE vs. 51.20–54.55 mm anterior-posterior depth RMSE for single-camera MediaPipe against Vicon.  
    https://pmc.ncbi.nlm.nih.gov/articles/PMC12115460/
11. **Google AI Edge (Verified 2026-12-04):** *MediaPipe Pose Landmarker for Web* (`@mediapipe/tasks-vision` v1.3.0, Apache-2.0; `pose_landmarker_lite.task` float16).  
    https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
12. **Sigrist R, Rauter G, Riener R, Wolf P (2013-02):** *Augmented visual, auditory, haptic, and multimodal feedback in motor learning: A review.* Psychonomic Bulletin & Review, 20(1):21–53 (building on Salmoni, Schmidt & Walter, 1984 Guidance Hypothesis).  
    https://doi.org/10.3758/s13423-012-0333-8
13. **U.S. Food and Drug Administration (FDA):** *21st Century Cures Act Section 3060(a) (`21 U.S.C. § 360j(o)`) & General Wellness / Clinical Decision Support Software Guidance* — Defines the non-device general wellness boundary vs. Software as a Medical Device (SaMD).  
    https://www.fda.gov/regulatory-information/search-fda-guidance-documents/clinical-decision-support-software
