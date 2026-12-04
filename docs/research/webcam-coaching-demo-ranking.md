# Ranking the Strongest Webcam Coaching Demos for `wii-pt`

## Bottom Line

**Pick #1: Controlled Sit-to-Stand (Chair Stand)** as the single killer hackathon demo.

It is the clearest, safest, and most instantly legible way to show why real-time coaching beats a workout video or a rep counter. Every judge understands getting out of a chair, it connects directly to both elder care and orthopedic rehab, it works reliably on a single laptop webcam with one folding chair, and its teaching moment—catching a rushed "plop" back into the seat or an unconscious hand push-off—lands in under 60 seconds without requiring dangerous or awkward movements.

If the demo venue is too cramped to step 2 meters back from a laptop, **#2 Seated Active Shoulder Elevation (Arm Raise)** is the strongest seated, desk-distance backup. **Hip dysplasia therapy (#5)** has real clinical value in physical therapy, but it is a weak primary hackathon demo because its signature exercises rely on floor framing or subtle pelvic-rotation cues that single 2D webcams handle poorly.

---

## Ranked Shortlist (5 Specific Demo Candidates)

| Rank | Demo Candidate | Observable Movement | Standout Real-Time Feedback Moment | Best Fit / Main Limitation |
| --- | --- | --- | --- | --- |
| **1** | **Controlled Sit-to-Stand (Chair Stand)** *(Winner)* | Rising from a sturdy armless chair with arms crossed over the chest and lowering back down under control. | Catches a fast, uncontrolled drop ("plop") into the chair, uncrossed hands pushing off the thighs, or a noticeable side-to-side lean—mistakes a naive rep counter still scores as a valid rep. | Best overall bridge between elder care and rehab; needs ~2 m camera distance and one chair. |
| **2** | **Seated Active Shoulder Elevation (Arm Raise)** | Sitting upright facing the webcam and raising one arm forward (or in a slight diagonal) to a comfortable overhead height. | Catches early **shoulder hiking** (shrugging the shoulder toward the ear) or sideways trunk lean before the arm reaches target height—a textbook physical therapy compensation. | Best for tight desk/booth setups (upper body only); slightly narrower elder-care resonance than Sit-to-Stand. |
| **3** | **Chair-Supported Bodyweight Mini-Squat** | Shallow, controlled squat (~45–60° knee bend) facing the webcam, optionally with fingertips resting lightly on a chair back. | Catches **medial knee drift** (knees caving inward) or uneven weight shift during descent/ascent and prompts slower, aligned reps. | Visually clear, but squats feel like a crowded "AI fitness" cliché and 2D knee tracking is sensitive to camera rotation and baggy pants. |
| **4** | **Chair-Supported Standing Heel Raises (Calf Raises)** | Standing behind a chair for light balance, lifting smoothly onto the balls of both feet, pausing briefly at the top, and lowering slowly. | Catches bouncing at the bottom, skipping the top pause, or pitching the torso forward instead of lifting vertically. | Very safe and repeatable, but heel lift is only a few centimeters—hard for a single webcam (and a distant audience) to read cleanly. |
| **5** | **Hip Dysplasia Rehab Exercise (Standing Hip Abduction / Floor Clamshell)** | Standing hip abduction (lifting one leg out to the side with light chair support) or side-lying floor clamshells targeting hip abductors. | Catches compensatory **trunk lean** away from the lifted leg (standing) or backward pelvic roll (side-lying) when hip stabilizers fatigue. | Clinically real, but poor hackathon demo fit: floor framing/occlusion, noisy 2D pelvic-tilt tracking, niche framing, and higher clinical sensitivity. |

---

## Detailed Candidate Evaluation

### 1. Controlled Sit-to-Stand (Chair Stand) — **Winner**
* **Observable movement:** Starting seated near the front edge of a sturdy, non-rolling armless chair with feet flat and hands crossed at the chest, rising to a full upright stand, and lowering back to the seat in a slow, controlled tempo. Sit-to-stand is a core functional measure in the CDC STEADI **30-Second Chair Stand Test** and the NIA **Short Physical Performance Battery (SPPB)** for lower-body strength and independence [1, 2].
* **Standout feedback moment:** A workout video keeps playing and a basic rep counter says *"Rep 2 complete!"* even when the person pushes off their thighs or drops straight back into the chair in half a second. `wii-pt` notices the teaching moment immediately: *"You dropped into the chair quickly—try a slow, 3-second lower with your arms crossed"* (or *"You shifted right as you stood—press evenly through both feet"*).
* **Evaluation:**
  * **Audience impact (High):** Immediately relatable across ages; bridges elder-care independence and post-injury rehab in one glance.
  * **Repeatability (High):** 3–5 reps take ~25 seconds with zero fatigue and a clean seated reset between reps.
  * **Ordinary single-webcam limits (Strong):** Uses large, high-confidence 2D body segments (shoulders, hips, knees, wrists) at ~2 m in normal clothing. A front-facing or ~20–30° angled view captures hand push-offs, lateral trunk shift, incomplete stand-up, and descent speed without needing depth sensing.
  * **Feasibility (High):** Relies on robust macro signals—vertical hip velocity (eccentric descent vs. ascent), wrist-to-chest proximity, and torso midline symmetry—rather than millimeter joint precision.
  * **Safety (High):** Seated start and finish, zero external load, stable chair backed against a wall or non-slip surface; the "mistake" (rushing the sit-down or briefly uncrossing arms) is everyday and completely safe to demonstrate.
* **Why #1:** Highest combined score on audience clarity, elder-care/rehab relevance, and single-webcam reliability.

### 2. Seated Active Shoulder Elevation (Arm Raise) — **Best Desk-Distance Backup**
* **Observable movement:** Seated facing the camera, raising one arm smoothly forward/upward within a comfortable, pain-free range and lowering with control.
* **Standout feedback moment:** When people have shoulder stiffness or weakness, they often "cheat" extra height by hiking the shoulder toward the ear (upper-trapezius compensation) or leaning the torso away [3]. `wii-pt` ignores raw hand height alone and catches the compensation: *"Your right shoulder started shrugging up—relax it down away from your ear and stop just below that point."*
* **Evaluation:**
  * **Audience impact (High):** Very crisp "a physical therapist would notice that" moment; immediately obvious on screen.
  * **Repeatability (High):** Effortless to perform 4–5 slow reps in 30 seconds.
  * **Ordinary single-webcam limits (Strongest for small spaces):** Upper-body only; works right at a laptop desk (~1–1.5 m) with zero floor or foot framing issues.
  * **Feasibility (High):** Clear 2D frontal-plane geometry (ear-to-shoulder vertical distance, shoulder-line tilt, and torso lean relative to arm elevation).
  * **Safety (High):** Seated, zero fall risk, zero load, easily kept within a comfortable range.
* **Why #2:** Technically the easiest to frame in a cramped booth, but slightly narrower in emotional and elder-care resonance than Sit-to-Stand.

### 3. Chair-Supported Bodyweight Mini-Squat
* **Observable movement:** Facing the webcam, performing a shallow, controlled squat (~45–60° knee flexion) with optional light fingertip contact on a chair back, then returning to standing.
* **Standout feedback moment:** Detecting **dynamic medial knee drift (knee valgus)** or uneven hip shift—a well-documented movement coordination pattern targeted in physical therapy movement retraining [4]—and cueing: *"Your left knee drifted inward on the way up—track your knees over your middle toes and slow the descent."*
* **Evaluation:**
  * **Audience impact (Medium-High):** Familiar to everyone, but carries a strong "yet another AI fitness squat counter" first impression unless the compensation cue is unmistakably clear.
  * **Repeatability (High):** Easy to repeat 3–5 shallow reps cleanly.
  * **Ordinary single-webcam limits (Moderate):** Requires full-body framing (~2.5 m), clear visibility of knees and ankles, and minimal camera rotation (slight body rotation can mimic 2D valgus; loose pants degrade knee-center accuracy).
  * **Feasibility (Medium-High):** Frontal-plane knee-to-ankle alignment and tempo are feasible, though noisier than Sit-to-Stand's macro vertical/torso signals.
  * **Safety (Medium-High):** Safe when kept shallow and supported, though slightly more knee-loading and balance demand than seated/chair-based options.
* **Why #3:** Strong movement, but less distinctive as a hackathon pitch and more sensitive to clothing and camera angle than #1 and #2.

### 4. Chair-Supported Standing Heel Raises (Calf Raises)
* **Observable movement:** Standing behind a sturdy chair with light hand support, rising smoothly onto the balls of both feet, holding briefly at the top, and lowering slowly [2].
* **Standout feedback moment:** Catching **bouncing / rushed lowering** or **forward torso pitch** instead of a vertical lift: *"Pause for one full beat at the top and lower slowly—avoid bouncing off the floor."*
* **Evaluation:**
  * **Audience impact (Medium-Low):** Practical for balance and ankle/calf rehab, but visually small from across a demo room.
  * **Repeatability (High):** Fast, low-fatigue, easy to reset.
  * **Ordinary single-webcam limits (Weak):** Ankle/heel displacement is only a few centimeters, feet sit at the bottom edge of the frame (frequently clipped or shadowed), and shoes/floor contrast add tracking jitter.
  * **Feasibility (Medium):** Detecting tempo/bounce from head or shoulder height is possible, but verifying true heel-lift height and ankle alignment reliably on an ordinary webcam is fragile.
  * **Safety (High):** Very safe with chair support.
* **Why #4:** Good elder-care exercise, poor visual signal-to-noise ratio for a single webcam and a live audience.

### 5. Hip Dysplasia Rehab Exercise (Standing Hip Abduction / Floor Clamshell) — **Explicit Evaluation**
* **Observable movement:** Non-operative physical therapy for adult acetabular (hip) dysplasia centers on strengthening the **gluteus medius and hip abductors** and building **lumbopelvic stability**—commonly via side-lying clamshells, side-lying hip abduction, or standing hip abduction / single-leg pelvic-control drills [5, 6].
* **Standout feedback moment:** In standing hip abduction (light chair support), catching **compensatory trunk lean** away from the lifting leg (or hip hiking) when the user tries to lift the leg higher than their hip control allows: *"You leaned sideways to lift higher—keep your torso tall and make the leg lift smaller and steadier."*
* **Evaluation:**
  * **Audience impact (Low-Medium):** Niche clinical framing. Many non-clinical listeners first associate "hip dysplasia" with infants (DDH) or pets, so the presenter spends precious demo time explaining the condition instead of showing the product.
  * **Repeatability (Medium):** Standing abduction is repeatable; floor clamshells are awkward to enter/exit on stage.
  * **Ordinary single-webcam limits (Weak):**
    * *Floor exercises (clamshells / side-lying abduction):* Require angling the webcam at the floor, create heavy self-occlusion (top leg over bottom leg), and hide the key error—**backward pelvic roll**—in the camera's depth axis.
    * *Standing abduction / single-leg pelvic drop:* Gross trunk lean is visible, but true **contralateral pelvic drop (Trendelenburg-style pelvic obliquity)** is subtle (a few degrees) and easily obscured by shirts, waistbands, and approximate 2D hip-joint landmarks.
  * **Feasibility (Low-Medium):** Reliable only for obvious trunk lean; prone to false positives/negatives for the subtle pelvic and femoral-rotation control that hip dysplasia PT actually cares about [6].
  * **Safety & Clinical Sensitivity (Lower):** Adult hip dysplasia involves structural acetabular undercoverage where certain end-range hip positions (such as deep flexion with adduction/internal rotation) or unstable single-leg loading can aggravate symptoms or labral irritation [5, 6]. Framing a hackathon prototype around a specific structural diagnosis also risks implying personalized medical prescription.
* **Why #5:** Real clinical need, wrong flagship demo. Save hip-specific rehab for a later clinician-configured protocol once core coaching is proven on #1 or #2.

> **Recommendation on Hip Dysplasia Therapy:** Do **not** lead the hackathon demo with hip dysplasia therapy. Mention it as a *future clinician-prescribed use case* if asked, while demoing **Controlled Sit-to-Stand** on stage.

---

## Stage-Ready Demo Sequence for the Winner: Controlled Sit-to-Stand

**Target runtime:** ~60–75 seconds live.

### 1. Setup (Before Going on Stage)
* **Chair & Space:** One sturdy, armless, non-rolling chair placed ~2.0–2.3 meters from the laptop webcam, backed against a wall or non-slip mat so it cannot slide [1].
* **Camera Angle:** Front-facing (or ~20° slight angle) at roughly chest/waist height so the entire body—from head to ankles—and the chair seat stay inside the frame both seated and standing.
* **Lighting & Clothing:** Even front lighting (no bright window directly behind the presenter); fitted or contrasting top/bottom so shoulders, hips, and knees separate cleanly from the background.
* **UI Layout on Screen:** Large live webcam feed on the left (clean, minimal overlay: subtle posture/symmetry guide and a live **Descent Control** bar/timer); concise live coach card + optional spoken cue on the right.

### 2. Live Sequence (What the Audience Sees & How the Coach Responds)
1. **Framing Check (5 sec):** Presenter sits on the chair with arms crossed over the chest. The screen shows a calm green **"Ready — Full body in view"** indicator.
2. **Rep 1 — The "Rep Counter Trap" (15 sec):** Presenter stands up cleanly, then **drops back into the chair quickly** (a safe, everyday ~0.5-second "plop")—or briefly uncrosses a hand to push off a thigh on the way up.
   * **What a naive app would do (presenter's 1-line narration):** *"A workout video keeps playing, and a rep counter just gives me a checkmark."*
   * **How `wii-pt` responds (in real time, within ~1 second):** One short, calm, actionable cue (spoken + on screen):
     > *"Good stand—on the way down, you dropped in quickly. Next rep, keep your arms crossed and lower slowly for about 3 seconds."*
   * **What the audience sees:** The Descent Control bar highlights amber/short (~0.6 s) on Rep 1, flagging the exact teaching moment without harsh error alarms.
3. **Rep 2 — Applying the Cue (15 sec):** Presenter stands up smoothly with arms crossed and lowers back to the chair in a deliberate, steady ~3-second descent.
   * **How `wii-pt` responds:** Immediate positive reinforcement tied to the specific change:
     > *"Much steadier—smooth 3-second lower with your weight centered."*
   * **What the audience sees:** The Descent Control bar fills smoothly into the green target zone (~2.8–3.2 s), and the side-to-side alignment indicator stays centered.
4. **Rep 3 — Consistency Confirmation (15 sec):** Presenter performs one more controlled rep to prove it wasn't a one-off fluke. The coach closes the mini-set with a crisp summary (*"2 controlled reps in a row — steady descent and even balance"*).

### 3. How the Audience Knows It Helped
* **Visible contrast:** Side-by-side rep timeline (Rep 1: `0.6s drop — rushed` vs. Rep 2 & 3: `3.0s controlled — steady`) makes the improvement unmistakable even from the back row.
* **Behavioral proof:** The audience watches the presenter physically change *how* they move in response to one specific cue—and sees the coach immediately recognize the correction.

### 4. Fallback When Tracking Fails
Live hackathon rooms have harsh backlighting, people walking behind the presenter, and bumpy tables. Build a three-tier graceful fallback:
1. **Live Confidence Guard (Default):** If key landmarks (hips, knees, or shoulders) drop below confidence or leave the frame, the coach **pauses feedback** instead of hallucinating bad cues, displaying a neutral prompt: *"Tracking paused — step back slightly or clear the background."*
2. **2-Second Camera Reset:** Keep a small corner framing silhouette so the presenter can re-center in 2 seconds without restarting the app.
3. **One-Click Local Replay Mode (Stage Insurance):** Keep a pre-recorded 30-second video of the exact same 3-rep Sit-to-Stand sequence fed through the **same real-time coaching pipeline** (clearly labeled **"Recorded Input — Live Coach"**). If stage lighting or a camera glitch breaks live capture, toggle the input source in one click so the audience still sees the real-time coaching engine work honestly.

---

## Safety & Clinical Scope Guardrails

* **Coaching, not diagnosis or prescription:** Frame `wii-pt` explicitly as a **movement-practice and form-awareness coach** intended to support general wellness or *clinician-prescribed* home exercises—never to diagnose conditions, prescribe individualized rehab plans, or replace a licensed physical therapist.
* **No deliberate unsafe movements:** Every demonstrated "teaching moment" should be a mild, everyday habit (rushing a sit-down, pushing off thighs, subtle shoulder shrug), never an exaggerated, painful, or high-fall-risk maneuver.
* **Clear stop cue:** Include a calm reminder in the UI to stop if any movement causes pain, dizziness, or instability.

---

## Authoritative Public Sources

1. **Centers for Disease Control and Prevention (CDC) — STEADI Toolkit:** *30-Second Chair Stand Test* (protocol: armless chair against a wall, arms crossed at chest, full stand and sit without pushing off legs/chair; used to assess lower-body strength and fall risk in older adults). https://www.cdc.gov/steadi/
2. **National Institute on Aging (NIA / NIH):** *Short Physical Performance Battery (SPPB)* and older-adult strength/balance guidance covering chair stands and heel raises (toe stands) for lower-extremity function and balance. https://www.nia.nih.gov/
3. **Ludewig PM, Reynolds JF (2009):** *The Association of Scapular Kinematics and Glenohumeral Joint Pathologies.* Journal of Orthopaedic & Sports Physical Therapy (JOSPT), 39(2):90–104. https://doi.org/10.2519/jospt.2009.2808
4. **Willy RW, Hoglund LT, Barton CJ, et al. (2019):** *Patellofemoral Pain: Clinical Practice Guidelines* (Academy of Orthopaedic Physical Therapy, APTA). Journal of Orthopaedic & Sports Physical Therapy (JOSPT), 49(9):CPG1–CPG95. https://doi.org/10.2519/jospt.2019.0302
5. **American Academy of Orthopaedic Surgeons (AAOS) — OrthoInfo:** *Developmental Dysplasia of the Hip (DDH) / Adolescent and Adult Hip Dysplasia* (structural acetabular undercoverage, joint-preservation considerations, and individualized care). https://orthoinfo.aaos.org/
6. **Non-Operative Rehabilitation Principles for Use in Individuals with Acetabular Dysplasia: A North American Based Delphi Study (2023):** International Journal of Sports Physical Therapy (IJSPT), PMC10693488 (gluteus medius/hip abductor dynamic stabilization, lumbopelvic alignment, and avoiding symptom-provoking end ranges). https://doi.org/10.26603/001c.89265
