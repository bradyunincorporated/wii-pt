# wiipt Hackathon Pitch, Demo Handoff & Source Audit

**Demo scope:** Standing unassisted side arm raise (shoulder abduction) on a laptop webcam.  
**Target spoken length:** ~70–75 seconds (~180 words at a natural 145–155 wpm pace), handing off directly into the live demo.

---

## 1. Main Spoken Pitch (~70–75 seconds, ~180 words)

> **[Slide 1 — Cover · ~5s]**  
> Hi everyone. We built **wiipt**, an at-home physical therapy coach that runs on the webcam you already own.
>
> **[Slide 2 — The Bottleneck · ~15s]**  
> Every year in the United States, there are roughly **4.5 million doctor visits for shoulder pain**, nearly **2 million people** for rotator cuff tears alone, and hundreds of thousands of outpatient shoulder surgeries. Today, physical therapists are bottlenecked by weekly clinic visits, while patients spend hours, travel, and money coming back into the office just to be checked and moved forward.
>
> **[Slide 3 — The Movement · ~10s]**  
> Even a simple standing side arm raise is easy to cheat at home. Your shoulder creeps up, your torso leans, or you drop your arm too fast.
>
> **[Slide 4 — Product Proof Today · ~16s]**  
> wiipt runs pose tracking locally in your browser, so zero video leaves your laptop. After a quick standing baseline, it tracks rep timing, lift, and a shoulder-rise proxy, and abstains when your head tilts, ears are blocked, or frames drop. You can also toggle a 3D coach, target arcs, an illustrative muscle guide, or live voice.
>
> **[Slide 5 — Value Story & Class II Vision · ~20s]**  
> We don't replace therapists. You go to a PT for your care plan, load it into wiipt, and turn weekly clinic visits into a clear start and endpoint. Patients fast-track personalized recovery from anywhere without the travel and office costs, and every therapist can serve far more people. Long term, our path is an **FDA Class II medical device** so the software can make validated clinical progression decisions faster and more effectively.
>
> **[Slide 6 — Demo Handoff · ~5s]**  
> Today's prototype proves the local webcam engine on standing side arm raise. Let's raise an arm.

---

## 2. Short Opening Option (~15 seconds, ~38 words)

Use this tighter cold open if time is compressed:

> "Every year in the U.S., there are 4.5 million doctor visits for shoulder pain and nearly 2 million people seen for rotator cuff tears. Therapists are bottlenecked by weekly visits, and patients pay in time and travel. **wiipt** brings personalized rehab to your webcam."

---

## 3. Specific Live Demo Handoff (Standing Side Arm Raise)

**Transition line from Slide 6:**  
> "I'm switching to the browser now. No wearables, no install, and everything you're about to see runs locally on this laptop's camera."

**Step-by-step live flow (~60–90 seconds):**

1. **Select & start:** Open `wii-pt`, verify the exercise is set to **Side arm raise**, and click **Start camera**. (Toggle on **Target Arcs** first so the room immediately sees the sweeping abduction arcs and relaxed-shoulder ceiling line; optionally toggle **3D Coach** or **Muscle Guide**.)
2. **Stand for baseline (~2–3 seconds):** Step back ~2 meters facing the camera with arms relaxed at your sides so the tracker captures your quiet standing baseline (`framing → calibrating → neutral`).
   - *Say:* "It calibrates to my own standing posture first, not a one-size-fits-all angle."
3. **Rep 1 — Controlled raise:** Lift one or both arms smoothly out to the side to a comfortable height (~70–85°), pause briefly at the top, and lower under control.
   - *Say:* "It tracks ascent, top hold, and descent locally on every frame."
4. **Rep 2 — Deliberate shoulder shrug:** Perform a raise while visibly hiking the shoulder toward the ear.
   - *Say:* "If I shrug my shoulder up, the relaxed-shoulder ceiling turns amber and the tracker flags a shoulder-rise proxy, while still knowing it's a 2D frontal proxy, not direct scapular measurement."
5. **Optional — Abstention or voice:**
   - *Abstention callout:* Briefly tilt your head or step partly out of frame and note that the tracker abstains rather than inventing a score.
   - *Optional voice call:* If `gpt-live-1.1` is configured and tested on the demo laptop's speakers beforehand, click **Call** to show live voice Q&A (and lip-sync if **3D Coach** is toggled on). If offline or unconfigured, keep the demo 100% local and note that voice is opt-in.

**Backup plan:** Keep a short local screen recording of the standing side arm raise flow ready in case room lighting, backlighting, or camera permissions interfere.

---

## 4. Product Proof Today vs. Target Value & Regulated Roadmap

| Layer | Status on `main` | What We Can Honestly Say | Guardrail / Distinction |
| :--- | :--- | :--- | :--- |
| **Local webcam pose tracking** | **Implemented** (`apps/frontend`, MediaPipe Pose Landmarker) | Runs locally in the browser; zero camera video leaves the device for movement tracking. | Prototype sensing engine; not yet clinically validated against optical motion capture or goniometry. |
| **Standing side arm raise tracker** | **Implemented & fixture-verified** (`apps/frontend/src/lib/side-arm-raise-tracker.ts`, wired in `App.svelte`) | Tracks rep phases, unilateral/bilateral mode, ascent/hold/descent timing, projected arm excursion, ear-to-shoulder rise proxy, variant-gated elbow check, and relative fast descent. Abstains on head tilt (`>7°`), torso lean (`>8°`), occlusion, depth foreshortening, or clock gaps (`>150 ms`). | Verified on synthetic 30 FPS fixtures (`0.21°–0.68°` frontal error, `0.00°` mirror/aspect variance). Real-webcam repeatability across varied users, lighting, and clothing is next. |
| **Togglable local coaching visuals** | **Implemented** (`docs/coaching-visuals.md`) | Three independently togglable local aids supporting **Side arm raise**: **3D Coach**, **Target Arcs** (with relaxed-shoulder ceiling), and **Target Muscle Guide** (*Illustrative · Not EMG*). | Muscle guide is educational only; webcams cannot measure EMG muscle activation. |
| **Live voice interaction (`gpt-live-1.1`)** | **Implemented (opt-in WebRTC)** (`docs/proactive-coaching.md`) | Optional live voice call with opt-in single-frame snapshot, spoken safety-stop keywords, and 3D Coach lip-sync. | Proactive automated rep-commentary injection is wired for the earlier mini-squat path, not yet side arm raise; live hardware audio/echo checks remain manual. |
| **PT plan import & start-to-endpoint care** | **Target product & value model** | Therapists prescribe the care plan and load it into wiipt, shifting from weekly clinic visits to a start and endpoint so patients save travel, time, and office costs while each PT serves far more patients. | Vision / business model — not yet built in today's hackathon prototype. |
| **FDA Class II clinical progression** | **Long-term regulatory pathway** | Target pathway: pursue clinical validation and FDA Class II clearance so wiipt can make validated clinical progression decisions faster and more consistently. | **Explicitly future roadmap:** today's prototype is not a cleared medical device and does not make clinical clearance decisions yet. |

---

## 5. Verified Statistics & Source Audit

Every statistic used in the pitch and deck is verified from a primary medical-society or peer-reviewed federal-database source, with explicit year, geography, and denominator.

| Claim Used in Pitch / Deck | Exact Figure | Year / Data Window | Geography | Denominator / Unit | Source & Canonical Link | Caveats & Guardrails |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Annual U.S. doctor visits for shoulder pain | **~4.5 million patient visits/year** | Guideline published **Aug 28, 2025** | United States | **Patient visits** (encounters, not unique individuals) | American Academy of Orthopaedic Surgeons (AAOS), *AAOS Updates Clinical Practice Guideline for the Management of Rotator Cuff Injuries* ([aaos.org](https://www.aaos.org/aaos-home/newsroom/press-releases/aaos-updates-clinical-practice-guideline-for-the-management-of-rotator-cuff-injuries/)) | Always say **"doctor visits"** or **"patient visits"**, never "4.5 million unique people." |
| Annual U.S. patients seeing a doctor for rotator cuff tears | **Almost 2 million people/year** | Current patient-education page (no single survey year stated) | United States | **People visiting a doctor** for rotator cuff tears | AAOS OrthoInfo, *Rotator Cuff Tears*, reviewed by American Shoulder and Elbow Surgeons (ASES) ([orthoinfo.org](https://www.orthoinfo.org/bodypart/shoulder/rotator-cuff-tears/)) | State "nearly 2 million people see a doctor for rotator cuff tears"; do not claim all 2 million have surgery or PT. |
| Annual U.S. ambulatory shoulder arthroscopies (hospital-owned facilities) | **264,987 encounters** (95% CI: 251,205–276,770), including **123,839 arthroscopic rotator cuff repairs** | **2021** (2016–2021 trend study) | United States | **Ambulatory surgery encounters in U.S. hospital-owned outpatient facilities** (HCUP-NASS stratified national estimate) | Pathak et al., *Changes in Trends of Shoulder and Knee Arthroscopy Because of the COVID-19 Pandemic*, *JAAOS Global Research & Reviews* (PMCID: PMC12900181, [pmc.ncbi.nlm.nih.gov](https://pmc.ncbi.nlm.nih.gov/articles/PMC12900181/)) | Excludes freestanding ambulatory surgery centers (ASCs), so total national surgical volume across all settings is higher. Never call encounters "unique people" without noting this scope. |
| Home exercise relevance after small arthroscopic rotator cuff repair *(background context)* | Supervised PT showed no additional pain/function benefit over a **well-taught home exercise program** for small tears | **Aug 28, 2025** CPG update | Clinical evidence synthesis (AAOS CPG) | Patients following arthroscopic rotator cuff repair for **small tears** | AAOS 2025 Rotator Cuff CPG Press Release ([aaos.org](https://www.aaos.org/aaos-home/newsroom/press-releases/aaos-updates-clinical-practice-guideline-for-the-management-of-rotator-cuff-injuries/)) | Applies specifically to *well-taught home exercise programs* for *small tears*. |
