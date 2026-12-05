# wiipt Hackathon Pitch, Demo Handoff & Source Audit

**Demo scope:** Standing unassisted side arm raise (shoulder abduction) on a laptop webcam.  
**Target spoken length:** ~60–75 seconds (~165 words at a calm 140–155 wpm speaking pace), handing off directly into the live demo.

---

## 1. Main Spoken Pitch (~65–70 seconds, ~165 words)

> **[Slide 1 — Cover · ~5s]**  
> Hi everyone — we built **wiipt**, an at-home movement coach for physical therapy that runs on the webcam you already own.
>
> **[Slide 2 — The Gap at Home · ~15s]**  
> Every year in the United States, there are roughly **4.5 million doctor visits for shoulder pain** — nearly **2 million people** for rotator cuff tears alone, and hundreds of thousands of outpatient shoulder surgeries. In the clinic, a therapist watches every rep. Back home, you get a printed sheet of exercises and guess whether you're doing them right.
>
> **[Slide 3 — Why Home Form Breaks Down · ~12s]**  
> Even a simple standing side arm raise is easy to cheat without noticing. Your shoulder creeps toward your ear, your torso leans, or you drop your arm too fast on the way down.
>
> **[Slide 4 — Product Proof · ~18s]**  
> wiipt runs pose tracking locally in your browser — no video leaves your laptop. After a quick standing baseline, it tracks rep timing, arm elevation, and a shoulder-rise proxy for shrugging — and just as importantly, it **abstains** when your head tilts, your ears are blocked, or frames drop, instead of guessing. You can also toggle on a 3D coach, target arcs, an illustrative muscle guide, or live voice conversation.
>
> **[Slide 5 — Clear Boundaries & Vision · ~10s]**  
> Today's prototype focuses on observational practice feedback for one movement — not clinical measurement or autonomous clearance. Long term, we want to share clean rep summaries with your physical therapist so *they* can guide what you unlock next.
>
> **[Slide 6 — Demo Handoff · ~5s]**  
> Let's show it live.

---

## 2. Short Opening Option (~15 seconds, ~38 words)

Use this tighter cold open if the room is running short on time, then jump straight into Slide 3 or Slide 4:

> "Every year in the U.S., there are 4.5 million doctor visits for shoulder pain and nearly 2 million people seen for rotator cuff tears. In the clinic, a therapist watches every rep. At home, you're guessing. **wiipt** puts a local webcam coach in your browser."

---

## 3. Specific Live Demo Handoff (Standing Side Arm Raise)

**Transition line from Slide 6:**  
> "I'm switching to the browser now — no wearables, no install, and everything you're about to see runs locally on this laptop's camera."

**Step-by-step live flow (~60–90 seconds):**

1. **Select & start:** Open `wii-pt`, make sure the exercise is set to **Side arm raise**, and click **Start camera**. (If demonstrating visuals, toggle on **Target Arcs** first so the room can immediately see the sweeping abduction arcs and the relaxed-shoulder ceiling line; optionally toggle **3D Coach** or **Muscle Guide**.)
2. **Stand for baseline (~2–3 seconds):** Step back ~2 meters facing the camera with arms relaxed at your sides so the tracker captures your quiet standing baseline (`framing → calibrating → neutral`).
   - *Say:* "It calibrates to my own standing posture first — not a one-size-fits-all angle."
3. **Rep 1 — Controlled raise:** Lift one or both arms smoothly out to the side to a comfortable height (~70–85°), pause briefly at the top, and lower under control.
   - *Say:* "It tracks ascent, top hold, and descent locally on every frame."
4. **Rep 2 — Deliberate shoulder shrug:** Perform a raise while visibly hiking the shoulder toward the ear.
   - *Say:* "If I shrug my shoulder up, the relaxed-shoulder ceiling turns amber and the tracker flags a shoulder-rise proxy — while still knowing it's a 2D frontal proxy, not direct scapular measurement."
5. **Optional — Confidence / abstention or voice:**
   - *Abstention callout:* Briefly tilt your head or step partly out of frame and note that the tracker abstains rather than inventing a score.
   - *Optional voice call:* If `gpt-live-1.1` is configured and tested on the demo laptop's speakers beforehand, click **Call** to show live voice Q&A (and lip-sync if **3D Coach** is toggled on). If offline or unconfigured, keep the demo 100% local and note that voice is opt-in.

**Backup plan:** Keep a short local screen recording of the standing side arm raise flow ready in case room lighting, backlighting, or camera permissions interfere.

---

## 4. Product Proof vs. Future PT-Guided Progression

| Layer | Status on `main` | What We Can Honestly Say | What We Must NOT Claim |
| :--- | :--- | :--- | :--- |
| **Local webcam pose tracking** | **Implemented** (`apps/frontend`, MediaPipe Pose Landmarker) | Runs locally in the browser; zero camera video is streamed to a server for movement tracking. | Do not claim clinical-grade optical motion capture or therapist-level goniometry. |
| **Deterministic standing side arm raise tracker** | **Implemented & fixture-verified** (`apps/frontend/src/lib/side-arm-raise-tracker.ts`, wired in `App.svelte`) | Tracks rep phases (`framing → calibrating → neutral → ascending → top_hold → descending`), unilateral/bilateral mode, ascent/hold/descent timing, projected arm excursion, ear-to-shoulder rise proxy, variant-gated elbow check (`straight_arm` vs. `elbow_led`), and relative fast descent. Abstains on head tilt (`>7°`), torso lean (`>8°`), ear/landmark occlusion, depth foreshortening, or clock gaps (`>150 ms`). | Not yet validated on physical webcams across real users, varied lighting/clothing, or against clinical reference measurements. Do not claim direct scapular kinematics or universal ROM cutoffs. |
| **Togglable local coaching visuals** | **Implemented** (`docs/coaching-visuals.md`) | Three independently togglable local aids supporting **Side arm raise**: **3D Coach** (paced ~85° abduction + WebRTC lip-sync), **Target Arcs** (bilateral arcs + relaxed-shoulder ceiling line), and **Target Muscle Guide** (explicitly labeled *Illustrative · Not EMG*). | Muscle guide is educational/illustrative only — webcams cannot measure muscle activation (EMG). |
| **Live voice interaction (`gpt-live-1.1`)** | **Implemented (opt-in WebRTC)** (`docs/proactive-coaching.md`) | Optional live voice call with opt-in single-frame snapshot and spoken safety-stop keywords; 3D Coach lip-syncs to coach speech when enabled. Note: proactive automated rep-commentary injection is currently wired for the earlier mini-squat path, not yet side arm raise; live hardware audio/echo checks remain manual. | Do not claim automated proactive voice rep-coaching is live for side arm raise unless wired and hardware-tested before the demo. |
| **PT-guided progression** | **Future clinical direction** | Vision: share concise rep-quality summaries between clinic visits so a licensed physical therapist can adjust exercises and guide progression. | Never claim autonomous clearance, automated clinical progression, universal rehab ladders, 100% PT referrals, or guaranteed cost/visit savings. |

### Verification Summary (from `docs/side-arm-raise-tracker.md`)
- **Verified (disposable synthetic 30 FPS fixtures):** `0.21°–0.68°` frontal angle error at 30°/60°/90°; `0.00°` difference across 4:3 vs. 16:9 aspect ratios and mirrored vs. unmirrored landmarks; zero false reps/cues under 5 s stationary jitter; clean rejection/abstention on 260 ms clock gaps, 12° head tilt, 11° torso lean, occluded ear (`vis=0.2`), and `0.45×` depth foreshortening.
- **Not yet verified:** Real-person physical webcam repeatability across varied clothing, lighting, and hair/collar ear occlusion; independent optical motion-capture or clinician rating validation; live hardware speakerphone echo and `gpt-live-1.1` standby latency tests.

---

## 5. Verified Statistics & Source Audit

Every statistic used in the pitch and deck is verified from a primary medical-society or peer-reviewed federal-database source, with explicit year, geography, and denominator.

| Claim Used in Pitch / Deck | Exact Figure | Year / Data Window | Geography | Denominator / Unit | Source & Canonical Link | Caveats & Guardrails |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Annual U.S. doctor visits for shoulder pain | **~4.5 million patient visits/year** | Guideline published **Aug 28, 2025** | United States | **Patient visits** (encounters, not unique individuals) | American Academy of Orthopaedic Surgeons (AAOS), *AAOS Updates Clinical Practice Guideline for the Management of Rotator Cuff Injuries* ([aaos.org](https://www.aaos.org/aaos-home/newsroom/press-releases/aaos-updates-clinical-practice-guideline-for-the-management-of-rotator-cuff-injuries/)) | Always say **"patient visits"** or **"doctor visits"**, never "4.5 million unique people." |
| Annual U.S. patients seeing a doctor for rotator cuff tears | **Almost 2 million people/year** | Current patient-education page (no single survey year stated) | United States | **People visiting a doctor** for rotator cuff tears | AAOS OrthoInfo, *Rotator Cuff Tears*, reviewed by American Shoulder and Elbow Surgeons (ASES) ([orthoinfo.org](https://www.orthoinfo.org/bodypart/shoulder/rotator-cuff-tears/)) | State "nearly 2 million people see a doctor for rotator cuff tears"; do not claim all 2 million have surgery or PT. |
| Annual U.S. ambulatory shoulder arthroscopies (hospital-owned facilities) | **264,987 encounters** (95% CI: 251,205–276,770), including **123,839 arthroscopic rotator cuff repairs** | **2021** (2016–2021 trend study) | United States | **Ambulatory surgery encounters in U.S. hospital-owned outpatient facilities** (HCUP-NASS stratified national estimate) | Pathak et al., *Changes in Trends of Shoulder and Knee Arthroscopy Because of the COVID-19 Pandemic*, *JAAOS Global Research & Reviews* (PMCID: PMC12900181, [pmc.ncbi.nlm.nih.gov](https://pmc.ncbi.nlm.nih.gov/articles/PMC12900181/)) | Excludes freestanding ambulatory surgery centers (ASCs), so total national surgical volume across all settings is higher. Never call encounters "unique people" without noting this scope. |
| Home exercise relevance after small arthroscopic rotator cuff repair *(background context)* | Supervised PT showed no additional pain/function benefit over a **well-taught home exercise program** for small tears | **Aug 28, 2025** CPG update | Clinical evidence synthesis (AAOS CPG) | Patients following arthroscopic rotator cuff repair for **small tears** | AAOS 2025 Rotator Cuff CPG Press Release ([aaos.org](https://www.aaos.org/aaos-home/newsroom/press-releases/aaos-updates-clinical-practice-guideline-for-the-management-of-rotator-cuff-injuries/)) | Applies specifically to *well-taught home exercise programs* for *small tears* — supports why quality at-home execution matters, without claiming software replaces PTs. |

---

## 6. Explicit Non-Claims & Pitch Guardrails

- **No clinical accuracy claims:** Never call webcam measurements "clinical goniometry" or "therapist-level accuracy."
- **No autonomous clearance:** Never say "wiipt decides when you're ready for the next exercise." Progression decisions belong to clinicians.
- **No universal rehab ladder:** Do not claim every shoulder patient follows the same fixed sequence of exercises.
- **No 100% referral or extrapolated cost claims:** Do not claim 100% of surgical patients go to PT, and do not multiply visits × hours or visits × dollars without primary justification.
- **No personal anecdotes or personal info:** Keep the pitch focused on the universal patient experience at home; do not include team personal details or invented founder stories.
