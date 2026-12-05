# Live Movement Comparison and Proactive Voice Coaching for `wii-pt`

**Research date:** 2026-12-05
**Question:** Comparing frames live is too much data to throw at a vision LLM. What exactly should the app do instead, and when should an underlying agent tell the conversational voice to correct, praise, or stay silent?
**Status of this document:** research only. Nothing here is implemented, no paid call was made, and no camera or voice session was run for it.
**Related:** [`real-time-webcam-movement-understanding.md`](./real-time-webcam-movement-understanding.md), [`standing-tracking-reliability.md`](./standing-tracking-reliability.md), [`standing-coach-features.md`](./standing-coach-features.md), [`realtime-conversational-voice.md`](./realtime-conversational-voice.md), [`../gpt-live-call-button-plan.md`](../gpt-live-call-button-plan.md).

---

## 1. Verdict

1. **Do not compare frames in any LLM.** The browser already turns each frame into 33 landmarks. Keep a short timestamped series of one or two derived signals (for the mini-squat: normalised hip drop), cut it into reps locally, and reduce each rep to a record of about ten numbers. Time lives in that record, so two reps whose bottom frames look identical are trivially different.
2. **The "underlying agent" in the MVP is a deterministic policy, not a model.** It reads rep records and a small memory, and emits at most one decision per valid rep: `CORRECT`, `PRAISE`, or `SILENT`. `SILENT` is the default and needs no justification; the other two need evidence from at least two reps or a link to an earlier cue.
3. **The voice is told what to say by an app-initiated append, not by delegation.** GPT-Live documents `session.commentary.append` with `delegation_id: null` as the way to hand the live model something to say that the user did not ask for. Delegation is the opposite direction (the model asks the app after the user asks the model) and stays as the on-demand path.
4. **The Live API cannot retract speech, and it paraphrases.** Both are documented. So staleness is handled before sending (drop the intent if the user speaks or starts a rep), and after sending by muting playback in the browser. The exact text is always shown as a caption, so delivery does not depend on the voice.
5. **A vision model has no place in the automatic loop for the MVP.** Event-triggered keyframe checks are the right later addition for things a skeleton cannot see (a hand gripping support), under their own consent. Tempo, depth consistency, and completeness need no image.
6. **Three things must be measured before building further**, all cheap: whether an unprompted append is spoken at all while the session is in speech-wake standby, how long speech onset takes after an append, and whether the coach's own voice from laptop speakers comes back as "user speech" and cancels itself. Section 10 gives the experiment and go/no-go numbers.

---

## 2. How to read the labels

| Label | Meaning |
| :--- | :--- |
| `[Repo]` | Read in `wii-pt` `main` at commit `7df6a66` on 2026-12-05. |
| `[Doc]` | Stated in first-party OpenAI documentation fetched on 2026-12-05 (URLs in Section 12). Documentation describes intended behaviour; none of it was exercised against the live API here. |
| `[Owner]` | Reported by the owner, not reproduced in this job. |
| `[Prior]` | Claimed in an earlier report in this repo and not re-verified here. |
| `[Hypothesis]` | Design reasoning that an experiment in Section 10 must confirm. |
| `[Unverified]` | Provider or device behaviour that documentation does not settle. |
| `[Illustrative]` | A worked number chosen to show the mechanism. Not a measurement and not a tuned threshold. |

---

## 3. Where the app is today

- `[Repo]` `apps/frontend/src/lib/pose.ts` runs MediaPipe Pose Landmarker **Lite** in `VIDEO` mode, one pose, GPU with CPU fallback. It reports landmark count and mean visibility per region. There is no filtering, calibration, rep detection, timing, or history.
- `[Owner]` That local skeleton tracks standing mini-squats acceptably.
- `[Repo]` `apps/frontend/src/lib/voice.ts` opens a WebRTC call to `gpt-live-1.1` through `/api/voice/session`, created with `wake_policy: { type: "speech" }`, `idle_timeout_s: 30`, and `delegation: { type: "client" }`. On `session.delegation.created`, if the "Allow camera snapshots" box is ticked and the camera is live, it sends one JPEG to `/api/voice/snapshot` (default `gpt-4.1-mini`, `store: false`) and returns the description with `session.commentary.append` carrying the delegation id.
- `[Repo]` That path is implemented but has never been run against the live API or real hardware (`docs/gpt-live-call-button-plan.md`, Section 5).
- `[Repo]` Nothing sends anything to the voice session on the app's own initiative, except the opt-in/opt-out instruction when the checkbox changes. Automatic temporal coaching does not exist.
- The vision model behind the snapshot endpoint is being handled by a separate job. This design does not depend on which model that is and assumes no particular upgrade is available.

---

## 4. Why frames are the wrong unit

`[Illustrative]` One four-second mini-squat rep at 720p and 30 frames per second, expressed four ways:

| Representation | Size for one rep | What a model would have to do with it |
| :--- | :--- | :--- |
| Raw RGB frames | 120 frames × 2.76 MB ≈ 332 MB | Not sendable. |
| JPEG frames at ~25 KB | 120 × 25 KB ≈ 3 MB; at a few hundred image tokens per frame, tens of thousands of tokens | Find the body, track it across 120 images, infer speed from differences. This is the job pose estimation already did. |
| Landmark series, squat chain only (8 landmarks × x, y, visibility, 4-byte floats) | 120 × 96 B ≈ 11.5 KB | Still a time series; an LLM reads numbers poorly at this length. |
| Per-rep record | ~250 bytes of JSON, roughly 60–80 text tokens | Read ten labelled numbers. |

The reduction from frames to a rep record is about six orders of magnitude in bytes, and nothing a tempo or completeness cue needs is lost. The per-frame image-token figure depends on provider and resolution; the earlier report quotes 66–258 tokens per frame for one provider `[Prior]`.

There is also a harder constraint than cost. `[Doc]` The `gpt-live-1.1` model page lists input as "audio, text". It takes no image or video, so "let the voice model watch" is not an option on the current stack at any price. `[Prior]` The streaming-video APIs that do exist sample at about one frame per second, which is slower than the movement.

---

## 5. Approaches compared

| | A. Continuous inference on frames | B. Sparse clips to a vision model | C. Local landmark series + per-rep measurements | D. Event-triggered keyframe verification | E. Agent memory |
| :--- | :--- | :--- | :--- | :--- | :--- |
| What it is | Stream frames to a multimodal model and let it decide when to speak | Upload a 2–3 s clip per rep or per interval | Browser keeps timestamped landmarks, segments reps, computes numbers | C decides *when*; two or three chosen frames go to a vision model to answer one yes/no question | App-held record of cues given, what happened next, and per-rep history |
| Sees timing within a rep | No at ~1 fps `[Prior]`; unavailable on GPT-Live `[Doc]` | Partly, if frames are indexed | Yes, to about one frame interval | No (inherits it from C) | Not a perception method |
| Sees non-skeletal context (hand on chair, prop) | Yes | Yes | No | Yes, on demand | No |
| Decides when to speak | Model, unprompted; the weak point in published benchmarks `[Prior]` | Model, after seconds of latency | Deterministic rules | Deterministic trigger, model only confirms | Supplies the "has this been said, did it help" inputs |
| Data leaving the device | Continuous video | A clip per rep | None for perception; a few numbers when a cue is sent | A few stills per trigger | None beyond what the cue itself carries |
| Latency to a decision | Sampling lag plus model | Encode + upload + inference: seconds `[Prior]` | Milliseconds after the rep ends | Adds one vision round trip | None |
| Marginal cost | Highest | Per rep | Zero | Per trigger, capped | Zero |
| Role here | Rejected | Rejected for the live loop | **MVP core** | Later, separate consent | **MVP core** |

C and E together answer the research question. D is the correct home for the vision model once C is trusted. A and B fail on the property that matters most for coaching, which is knowing when a rep happened and how long each part took.

---

## 6. Recommended MVP

Scope: one exercise (supported standing mini-squat, frontal view), one coached property (lowering tempo), plus rep validity. Everything else in the feature studies stays out until this loop is trusted.

```mermaid
flowchart LR
  Cam[Webcam] --> Pose[Pose Landmarker, local]
  Pose --> Sig["Signal d(t): hip drop / torso length, with timestamps"]
  Sig --> Seg[Rep segmenter]
  Seg -->|valid rep record| Pol[Coach policy]
  Seg -->|rejected rep + reason| Mem
  Pol <--> Mem[(Session memory, in RAM)]
  Pol -->|speech intent| Gate[Staleness gate]
  Mic[Mic VAD + input transcript] --> Gate
  Seg -->|rep started| Gate
  Gate -->|commentary append, delegation_id null| Live[GPT-Live voice]
  Gate -->|exact text| Cap[On-screen caption]
  Gate -->|mute / unmute| Out[Audio element]
  Live --> Out
```

### 6.1 The signal and the rep record

- Signal: `d(t) = (y_hip(t) − y_hip,standing) / torso_length_standing`, using the hip and shoulder midpoints from the 2D image landmarks. Positive means lower. This is the measure the reliability study ranks as dependable in frontal view; knee angles in degrees are not `[Prior]`.
- Every sample carries the video frame timestamp, not the time the callback ran. A stalled tab then shows up as a gap instead of as a fast movement.
- A quiet two-to-three-second stand before the first rep gives the baseline and the noise level `σ` of `d`.

Rep record, built once when the rep ends:

```json
{
  "rep": 4,
  "tStart": 41.20, "tBottom": 41.86, "tEnd": 43.05,
  "descentS": 0.66, "bottomDwellS": 0.07, "ascentS": 1.12,
  "depth": 0.21,
  "peakDescentRate": 0.52,
  "returnedToStand": true,
  "minVisibility": 0.83, "maxFrameGapMs": 41, "fps": 28.6,
  "verdict": "valid", "rejectReason": null
}
```

### 6.2 Identical-looking poses, different timing

`[Illustrative]` Two reps reach the same depth, `d = 0.21`. A still at the bottom of each is the same picture.

| | Rep A | Rep B |
| :--- | :--- | :--- |
| Depth at bottom | 0.21 | 0.21 |
| Lowering time (`d` rising through 0.04 to its peak) | 0.66 s | 2.80 s |
| Samples in the lowering phase at 30 fps | about 20 | about 84 |
| Peak lowering rate (torso lengths per second) | 0.52 | 0.11 |
| Pause at the bottom | 0.07 s | 0.40 s |
| Bottom-frame image | same | same |

The difference is a factor of four in a number the browser already has. Timing resolution is about one frame interval at each end, so roughly ±0.07 s on a phase at 30 fps and ±0.10 s at 20 fps. That is 10–15% of a 0.66 s lowering and under 4% of a 2.8 s one, which is ample when the two classes being separated sit at about 1 s and 2.5 s. A band with a gap does the classifying: lowering under 1.2 s counts as fast, 2.0 s or more counts as controlled, and anything between counts as neither and is ignored `[Illustrative]`.

No model is involved, and no frame is compared with another frame. A vision model given both bottom frames would have nothing to go on, which is the owner's original objection stated precisely.

### 6.3 Rejecting noisy and incomplete reps

A rep is a candidate when `d` rises above a start threshold and stays there, and it closes when `d` falls back near zero and holds. Between those points it must pass every check below, or it is recorded as rejected with a reason and never used as evidence for or against anything.

| Check | Rejects | Starting value `[Illustrative]` |
| :--- | :--- | :--- |
| Depth above noise | Sway, shifting weight, a shrug | peak `d` ≥ larger of 0.08 and 6σ |
| Start and end hold | Jitter crossing the threshold | above 0.04 for ≥ 100 ms to open; below 0.02 for ≥ 200 ms to close |
| Returned to standing | Half reps, stopping partway, sitting down | must close within 8 s |
| Plausible duration | A flinch; walking off | whole rep between 0.8 s and 8 s |
| Single bottom | Bouncing, two dips counted as one | one dominant peak; secondary dips under 30% of depth |
| Landmarks present | Occlusion, leaving frame | hips and shoulders visible ≥ 0.65, no dropout over 250 ms |
| Clock intact | Tab stall, dropped frames | no frame gap over 150 ms during lowering; rate ≥ 15 fps |
| Same scale | Stepping toward or away from the camera | torso length within ±8% of baseline at start and end |
| Same person | A passer-by taking over the track | hip midpoint jump under 20% of frame width in 100 ms |

The visibility, frame-gap, scale, and jump values are the starting gates from the reliability study `[Prior]`. All of them are untested on this pipeline.

`[Illustrative]` Three rejections, as they would be logged:
- peak `d` 0.05 with `σ` 0.006: below the 0.08 floor, "too shallow to measure". Silent.
- lowering measured at 0.31 s with a 210 ms frame gap inside it: "clock gap". Silent, and the tempo of that rep is unknown, not fast.
- `d` reached 0.20 and never came back within 8 s: "did not return". Silent about form; this is someone who stopped.

Three rejections in a row for a framing reason earn one neutral setup line ("step back a little so your hips stay in view"), then nothing for 30 s. A rejected rep is never described to the user as a bad rep.

### 6.4 The decision: correct, praise, or silent

One decision per rep close. `SILENT` unless a row below matches and every gate in the last column passes.

| Decision | Evidence required | Also required |
| :--- | :--- | :--- |
| `CORRECT` | The same fault on two consecutive valid reps (rejected reps in between do not break or extend the run) | No cue in the last 10 s and at least two valid reps since the last one; the user is standing still; nobody is speaking; fewer than two cues for this fault already this set |
| `PRAISE` (linked) | The first valid rep that began after an earlier cue finished playing shows the cued measure back in band, and the change exceeds the noise of the measure | That cue has not been praised already |
| `PRAISE` (unlinked) | Five clean valid reps in a row with no cue outstanding | At most once per set |
| `SILENT` | Everything else: a clean rep, a single fast rep, a rejected rep, a rep in the gap between bands, cool-down, anyone speaking, a safety hold | — |

Two further rules keep it from nagging:
- If a cue is followed by two valid reps that still show the fault, the policy gets one rephrase with different wording. After that the fault is closed for the set and goes in the end-of-set summary only.
- Praise states the observation ("that one took about three seconds on the way down"). It never states an outcome about the body.

Why these and not a model's judgement: silence when performance is inside a tolerance band, and feedback after the movement rather than during it, is what the motor-learning evidence in the earlier studies supports `[Prior]`. The published live-coaching benchmark those studies cite found that deciding when to speak is where vision-language models are weakest `[Prior]`. A rule table is also the only version of this whose false-cue rate can be counted in an afternoon.

### 6.5 Memory: the cue, and whether it helped

Kept in browser memory for the length of the call:

```json
{
  "set": 1,
  "reps": ["…rep records, valid and rejected…"],
  "cues": [
    {
      "id": "c1", "fault": "fast_lowering",
      "evidenceReps": [3, 4], "valueBefore": 0.68,
      "sentAt": 43.7, "heardFrom": 44.5, "heardTo": 46.7,
      "delivery": "confirmed",
      "firstRepAfter": 6, "valueAfter": 2.6,
      "outcome": "improved", "praised": true
    }
  ],
  "closedFaults": [],
  "safetyHold": false
}
```

`[Illustrative]` A set, rep by rep:

| Rep | Verdict | Lowering | Memory before | Decision | Reason |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | valid | 2.4 s | empty | SILENT | In band |
| 2 | rejected (too shallow) | — | — | SILENT | Not evidence |
| 3 | valid | 0.70 s | — | SILENT | First fast rep; one is not a pattern |
| 4 | valid | 0.66 s | fast × 1 | **CORRECT** | Second in a row, no recent cue, user standing still |
| 5 | valid | 0.9 s | cue c1 still playing when rep 5 began | SILENT | Overlapped the cue; cannot count for or against it |
| 6 | valid | 2.6 s | c1 heard, awaiting first rep after | **PRAISE** | First rep begun after the cue ended; 0.68 s → 2.6 s |
| 7 | valid | 2.8 s | c1 improved, praised | SILENT | Already acknowledged |
| 8 | valid | 2.5 s | — | SILENT | In band |

Rep 5 is the detail that makes this honest. A rep that started while the cue was still being spoken was not performed with the cue in mind, so it is excluded from the before/after comparison in both directions.

The memory must live in the app, not in the voice session. `[Doc]` GPT-Live's context holds 128,000 tokens; past 90% it starts a replacement engine that receives the original instructions and at most 8,192 tokens of history, and the guide says older details "may be summarized or omitted" and to keep task state in the application. Nothing in the session is a dependable record of what was said three minutes ago.

Memory across sessions is a different feature with its own consent and storage questions. It is out of the MVP.

### 6.6 Cancelling stale speech

A speech intent is created by the policy and lives through these states:

`created → waiting for stillness → sent → audible → finished`, with `dropped` reachable from the first two and `cut` from the next two.

| Event | Intent not yet sent | Sent, not yet audible | Audible |
| :--- | :--- | :--- | :--- |
| User starts speaking | Drop | Mute output, tell the model to stop and not resume | Leave it to the model's own interruption handling; mute if it runs on |
| A new rep starts | Drop | Mute output, tell the model to stop and not resume | Let a nearly finished cue end; otherwise cut. Mark the rep as overlapped |
| Intent older than its time limit (1.5 s `[Illustrative]`) | Drop | — | — |
| Safety phrase or stop button | Drop everything and hold | Mute | Mute |

How each piece maps to what the platform offers:
- **Before sending** is fully in the app's hands and is the main defence. Nothing has reached the provider, so dropping is exact.
- **After sending there is no recall.** `[Doc]` The delegation guide describes no event to retract or cancel a queued append, and the server-controls guide says "corrective instructions cannot retract audio the caller has already heard." What is documented: `session.instructions.append` "can interrupt the model's current speech or behavior"; the prompting guide warns instructions "do not provide precise control over when it stops speaking" and that the model "may keep speaking briefly after an interruption"; and for anything that must be silent, "control playback at the client or media relay."
- **So the cut is local.** On WebRTC the coach's voice arrives on a media track that the page plays through an audio element `[Repo]`. Muting that element is immediate. The stop instruction goes out at the same moment, and playback is unmuted only once the app's own check of the incoming audio level shows the model has gone quiet. `[Doc]` The guide is explicit that an instruction acknowledgment "is not a signal to resume" and that output voice detection is the application's job.
- **Detecting "user is speaking"** uses two sources: a level check on the microphone in the browser (fast) and `session.input_transcript.delta` (slower, but confirms words). `[Unverified]` At two metres with laptop speakers, the coach's own voice may come back through the microphone as input transcript and cancel the coach. Section 10 tests this first.
- **A dropped correction is not replayed.** It was evidence about a pattern. If the next valid rep still shows the pattern, a fresh intent is built from the fresh rep. If it does not, there is nothing left to say.
- **A user who never pauses hears no between-rep cue.** Stillness of about 0.4 s `[Illustrative]` after the rep closes is required before sending. Continuous reps defer the cue to the first real rest, as a one-line set summary.
- **The caption is the guaranteed channel.** `[Doc]` Commentary is paraphrased ("trained to paraphrase the text"), exact wording "can vary", and an acknowledgment confirms injection, "not … speech or playback." The app therefore shows its own exact cue text on screen whenever it sends one, and counts a cue as heard only when the app sees coach audio begin shortly after the append.

---

## 7. What the Live API actually offers

Verified by reading first-party documentation on 2026-12-05. None of it was exercised.

### 7.1 App-initiated speech and context

| Mechanism | Documented behaviour `[Doc]` | Use here |
| :--- | :--- | :--- |
| `session.commentary.append`, `delegation_id: null` | Content the model should speak aloud; it paraphrases. `null` is for session-wide context not tied to a delegation. | The cue: one short factual sentence. |
| `session.thinking.append`, `delegation_id: null` | "Information for internal reasoning, not spoken on append but usable for relevant user questions." | Quiet rep facts, so "how was that last one?" can be answered from measurements. |
| `session.instructions.append` | For an ongoing conversation, "such as a disclosure or direction to stop speaking"; can interrupt current speech. Verbatim text goes here with a "Read the following exactly … `<say>`" form, still without a guarantee. | The stop order; the coaching-mode rules at opt-in. |
| Startup `instructions` | Up to 16,384 tokens, immutable after start. | Standing rules: stay silent unless addressed or given commentary; short observational phrasing; no clinical statements. |

Limits `[Doc]`: each append is a plain string of at most 500 tokens, with a required `delegation_id` field. Acknowledgments (`session.*.appended`) confirm acceptance for injection only. Any thinking or commentary append "cancels all pending automatic acknowledgments in the session," including those for unrelated delegations, so quiet rep facts should be held back while a user-initiated delegation is in flight. Voice billing is by session duration, so appends add no token charge; they do consume context.

The documentation has no feature named proactive speech. It gives no latency figure for speech after an append and does not say whether the model may decline, delay until the user stops talking, or stay silent on an unprompted commentary append. Those are `[Unverified]`.

### 7.2 User-initiated delegation

`[Doc]` The model decides to delegate, usually after the user asks for something. In client mode the app receives `session.delegation.created` with a delegation id; the event "does not contain the user's utterance or task text," so the app reconstructs the question from transcript deltas, does the work, and answers with a commentary or thinking append carrying that id. Delegation mode is fixed at session creation. Interrupting speech leaves backend work running.

This is what `voice.ts` implements for the still snapshot `[Repo]`. Once rep memory exists, the same event can be answered from measurements with no image at all, which is a better answer to "was that one slower?" than any still.

| | Proactive (app starts it) | Delegation (user starts it) |
| :--- | :--- | :--- |
| Trigger | Coach policy, at a rep close | The user asks; the model delegates |
| Event to the model | Append with `delegation_id: null` | Append with the delegation's id |
| Who decides whether anything is said | The app decides to send; the model decides how, and possibly whether, to voice it | The model has already decided to answer |
| Timing risk | High: the moment passes in a second or two | Low: the user is waiting |
| Needs camera consent | No image involved | Still-only consent, for the snapshot variant |

### 7.3 Limits that shape the design

| Fact | Source | Consequence |
| :--- | :--- | :--- |
| Input and output are audio and text only | `[Doc]` model page | The voice model cannot watch. All perception is the app's. |
| With `wake_policy.type = "speech"`, inference waits for speech; `idle_timeout_s` (5–60) returns the session to standby after that long "without transcript activity" | `[Doc]` | The app's session uses 30 s `[Repo]`. Someone exercising quietly for 30 s puts the session in standby. Whether an append wakes it, is queued, or is lost is `[Unverified]` and is the first thing to test. |
| Startup fields are not updatable; `session.update` changes only Responses-delegation settings | `[Doc]` | A coaching call that needs a different idle setting must be created that way; it cannot be switched mid-call. |
| $0.05 per active minute, $0.02 per standby minute, billed per second | `[Doc]` pricing page | Bounded by the call length (Section 9). |
| Sessions end with reason `expired` at a duration limit; no number is given | `[Doc]` | The app's own 10-minute cap `[Repo]` is the operative bound. |
| `session.input_audio.mute` affects the caller's microphone only | `[Doc]` | It is not a way to silence the coach. |
| On WebRTC, audio has no JSON timing; transcripts carry `start_ms`/`end_ms` | `[Doc]` | "Coach is audible" is detected from the audio level in the page; transcripts are used for logging. |
| A sideband WebSocket can attach to a session and send the same appends | `[Doc]` | Not needed while the policy runs in the browser. |

One correction to an earlier brief in this repo: `realtime-conversational-voice.md` lists `response.cancel`, `response.steer`, and `conversation.item.create` as the OpenAI injection and cancellation events. Those names do not appear in the GPT-Live event reference read for this report; the documented Live events are the three appends above, and there is no client cancel. `[Unverified]` whether they exist undocumented; the design here does not rely on them.

---

## 8. Consent, privacy, and scope

**Consent tiers.** Each is its own switch, off by default, and none implies another.

| Tier | What it permits | State |
| :--- | :--- | :--- |
| Camera, local pose | Frames processed on the device; nothing leaves it | Exists `[Repo]` |
| Still on request | One frame to the backend vision model, only when the user asks what the camera shows | Exists `[Repo]` ("Allow camera snapshots") |
| **Movement coaching** | The coach may speak without being asked, and short measurement sentences derived from the user's movement go to the voice provider. No image. | New; MVP |
| Automatic frame checks | The app may choose a moment and send frames without being asked | New; not in the MVP |

Why the still permission cannot cover the others: it was granted for a single frame, at a moment the user picks, in answer to a question the user just asked. Coaching changes who initiates (the app), what leaves (numbers about how someone moves, repeatedly), and what the coach is allowed to do (interrupt silence). Automatic frame checks change who picks the moment an image is taken. A person who agreed to the first has not agreed to either of the others.

Turning coaching off mid-call stops sends immediately, drops any pending intent, and tells the model with an instruction append, as the snapshot toggle already does `[Repo]`. Every proactive cue shows its caption, so it is always visible that the app spoke on its own initiative and why.

**Data.** Measurements about a person's movement in a therapy setting are health-adjacent even without an image; treat them as sensitive. For the MVP the memory is held in page memory and gone when the call ends. The cue sentence sent to the provider should carry the least that makes the cue sayable (one number, no history). `[Doc]` Stored session recordings are kept 30 days, and under Zero Data Retention storage is off; whether this project's sessions are stored by default was not checked `[Unverified]`.

**Dwell time.** Two different waits, both required:
- Evidence dwell: a fault must persist across two valid reps before anything is said. `[Illustrative]` At about four seconds a rep, the earliest correction comes roughly eight seconds after the habit first shows. That delay is the price of not reacting to one odd rep.
- Stillness dwell: the user must be standing still for the cue to start, and stay still for it to finish. See the budget below.

**No clinical clearance.** The policy can only emit sentences about tempo, pauses, and whether a rep was measurable. It has no rule that outputs depth targets, load, progression, readiness, or anything about pain or injury, and praise is a statement of what was measured. A spoken or tapped pain, dizziness, or unsteadiness signal sets a hold: all proactive speech stops, the stop guidance from the feature study is shown, and the hold clears only when the user restarts. The standing instructions tell the voice model the same, but the guarantee comes from the policy having no such output, not from the prompt. A mini-squat coached this way is not a validated clinical test and is not scored as one `[Prior]`.

---

## 9. Latency and cost bounds

### 9.1 Latency budget for one cue `[Illustrative]`

| Step | Time | Basis |
| :--- | :--- | :--- |
| Rep closes: `d` back near zero and held | 0.20 s | Close-hold from Section 6.3 |
| Stillness check | 0.40 s | Section 6.6 |
| Policy decision and append on the data channel | under 0.05 s | Local |
| Append to first audible word | **0.5–1.0 s planning value** | `[Unverified]`. An earlier report quotes 0.3–0.8 s for turn starts from third-party tests `[Prior]`; nothing is documented for appends |
| Cue of six words at about 2.7 words per second | 2.2 s | Speaking-rate assumption |
| First word heard after standing | about 1.2–1.7 s | Sum |
| Cue finished after standing | about 3.4–3.9 s | Sum |

Consequences:
- A person pausing one second between reps will start the next rep before the cue begins, and the cue is dropped. The between-rep cue only lands for people who pause about four seconds, or who are asked to.
- The feature study's limit of twelve words `[Prior]` would run about 4.4 s. For between-rep cues the working limit should be about six words, with longer sentences kept for rests. Since commentary is paraphrased `[Doc]`, the word count actually spoken has to be measured, not assumed.
- If measured onset is much above one second, between-rep spoken cues are not viable on this API and the design falls back to a caption plus a short local tone between reps, with speech at set end.

### 9.2 Cost bounds `[Illustrative]` from documented rates

| Item | Bound | Working |
| :--- | :--- | :--- |
| Voice, one call | at most $0.50 | 10-minute cap `[Repo]` × $0.05 active `[Doc]` |
| Voice, same call mostly in standby | about $0.20–$0.30 | $0.02 standby `[Doc]`; depends on how often it wakes |
| Proactive appends | $0 marginal | Duration billing `[Doc]` |
| Context used by appends | about 6% of the window | 40 cues and 60 quiet rep notes at up to ~80 tokens each ≈ 8,000 of 128,000 tokens |
| Pose, segmentation, policy, memory | $0 | Local |
| Later: keyframe checks | well under $0.01 per call | Cap of 4 per call; each a few thousand input tokens at $0.40 per million and about 100 output tokens at $1.60 per million on the current default model `[Doc]`. Image token accounting not verified. |

The voice minutes are the whole cost. Coaching adds nothing measurable to a call that is already open. The one cost decision is whether coaching calls run without the idle timeout, which moves a call from the lower figure to the $0.50 ceiling.

Hard caps to build in regardless: at most two corrections per fault per set, a minimum of ten seconds between cues, and the existing 10-minute call limit.

---

## 10. A small manual experiment, and go/no-go

One healthy team member, one laptop, about an hour. No patients, nothing recorded or saved beyond numbers written down, and under a dollar of voice time (three calls of five minutes is $0.75 at the active rate). It needs two throwaway debug aids that are not built here: a log of rep records to the console, and a way to fire an append by hand during a call.

**Part A. Camera only, no network, no cost.**
1. Stand still for 10 s. Note `σ` of `d`.
2. With a metronome: 10 reps lowering over three beats at 60 bpm, 10 reps dropping in under one beat. Compare logged lowering time with the beat.
3. 10 deliberate non-reps: two half-depth dips, two weight shifts, two step-forward-and-back, two bends to pick something up, one walk out of frame and back, one with a hand passed in front of the hips.
4. Three reps with the tab made to stutter (switch tabs or load the machine).

**Part B. Voice, hand-fired appends, about 15 minutes of call time.**
1. Speak once to wake the session, then send a commentary append while silent. Does it speak, and how long from send to first sound? Ten trials.
2. Stay silent past the idle timeout until standby, then send one. Spoken, queued until next wake, or lost? Five trials.
3. Send a thinking append. Does it stay silent? Ten trials.
4. Send a commentary append while talking. What happens?
5. While a cue is playing, send the stop instruction. Time to silence. Then repeat with local mute.
6. Count the words actually spoken for ten six-word cues.
7. Stand two metres away on laptop speakers. While the coach talks, watch for input transcript events with nobody speaking.
8. Move and breathe for 60 s with no appends. Count anything the coach says.

**Part C. Paper run.** Walk the Section 6.5 table against the Part A log by hand: does the rule table produce the decisions a person watching would have made?

| Measure | Go | No-go, and what follows |
| :--- | :--- | :--- |
| Lowering time vs metronome (A2) | Within ±0.25 s on at least 18 of 20 | Tempo coaching is not ready; fix filtering or frame timing first |
| Fast vs controlled separation (A2) | 20 of 20 on the correct side, none in the gap by error | Widen the gap or drop to set-level feedback |
| Non-reps rejected (A3) | At least 9 of 10 | Tighten segmentation before any speech is attached |
| False fast-rep from stutter (A4) | 0 of 3 | Clock-gap gate is mandatory before release |
| Unprompted append is spoken while active (B1) | At least 9 of 10 | Below 7: commentary appends cannot carry cues; use local speech |
| Append to first sound, median (B1) | 1.0 s or less | 1.0–2.0 s: rest-only speech. Over 2.0 s: captions and tones between reps |
| Append in standby (B2) | Spoken on 5 of 5 | Anything less: create coaching calls without the idle timeout and accept the higher rate |
| Thinking append stays silent (B3) | 10 of 10 | Any leak: do not send quiet rep facts |
| Local mute to silence (B5) | Under 0.2 s | Should be immediate; a failure means the audio path is not what the code suggests |
| Stop instruction alone to silence (B5) | Recorded only | Informs how long playback stays muted |
| Words spoken for a six-word cue (B6) | Median 9 or fewer, none over 14 | Move cue text to the exact-reading instruction form, or to local speech |
| Coach heard as user (B7) | 0 events over 10 cues | Any: use the local microphone level with the coach's playback as a reference, or require headphones for coaching |
| Unprompted chatter (B8) | 0 in 60 s | Tighten standing instructions; if it persists, mute output except in a window after each append |
| Paper decisions match a human observer (C) | All corrections and praises agree; no correction on a clean or rejected rep | Adjust the table before writing code |

A2, A3, B1, B2, and B7 are the ones that decide the architecture. The rest tune it.

---

## 11. Verified, assumed, unknown

**Verified in the repo:** the pose pipeline has no temporal logic; the voice call's session settings; the still-snapshot delegation flow; the 10-minute cap; coach audio plays through a page audio element; no app-initiated speech exists.

**Verified in first-party documentation, not exercised:** commentary, thinking, and instruction appends with a null delegation id; the 500-token limit; acknowledgments confirm injection only; commentary is paraphrased; no retract or cancel event; instructions can interrupt but without precise timing; playback control belongs to the client; microphone mute does not affect output; audio-and-text-only input; speech-wake and idle-timeout semantics; context replacement at 90% with 8,192 tokens of history; per-minute rates.

**Taken from earlier reports here, not re-verified:** pose accuracy figures; the reliability gates and their starting values; the motor-learning case for sparse, after-the-rep feedback; third-party latency figures; the frame-rate limits of other providers' streaming video.

**Hypotheses the experiment must settle:** hip drop from Lite landmarks times a lowering phase to within a quarter second; the rejection table separates real reps from everyday movement; two consecutive reps is the right evidence rule; six words is sayable in a natural pause.

**Unknown provider or device behaviour:** whether an unprompted commentary append is reliably voiced; its onset latency; what happens to an append in standby; whether an append during user speech waits, overlaps, or is dropped; how far the paraphrase strays in length; whether speaker echo at two metres registers as user speech; the session duration limit; default storage of session audio for this project; whether undocumented cancel events exist.

**Owner-reported:** the Lite skeleton tracks standing mini-squats.

---

## 12. Sources

First-party OpenAI documentation, fetched 2026-12-05:
1. Delegation and tools in GPT-Live — append channels, null delegation id, 500-token limit, acknowledgment semantics, client vs Responses delegation. https://developers.openai.com/api/docs/guides/live-delegation
2. Prompting GPT-Live — paraphrase, verbatim form, silence, interruption caveats, application-controlled playback. https://developers.openai.com/api/docs/guides/live-prompting
3. Server-side controls (Live) — playback control at the client, no retraction, microphone-only mute, output voice detection is the app's, sideband attach. https://developers.openai.com/api/docs/guides/voice-server-controls?api=live
4. Managing GPT-Live sessions — wake policy, idle timeout, standby events, context window and replacement, close reasons, storage. https://developers.openai.com/api/docs/guides/live-conversations
5. GPT-Live overview — transports, duration billing, full duplex. https://developers.openai.com/api/docs/guides/live
6. `gpt-live-1.1` model page — modalities, rates, endpoints. https://developers.openai.com/api/docs/models/gpt-live-1.1
7. Pricing — GPT-Live active and standby rates; `gpt-4.1-mini` token rates. https://developers.openai.com/api/docs/pricing
8. Build more natural voice experiences with GPT-Live-1 in the API (announcement). https://openai.com/index/introducing-gpt-live-1-in-the-api/

Secondary, used only to cross-check the event table:
9. Microsoft Learn, GPT-Live event API reference (page dated 2026-09-04, updated 2026-11-24). https://learn.microsoft.com/en-us/azure/foundry/openai/gpt-live-reference

Repository, `main` at `7df6a66`: `apps/frontend/src/lib/pose.ts`, `apps/frontend/src/lib/voice.ts`, `apps/backend/server.ts`, `docs/gpt-live-call-button-plan.md`, `docs/pose-landmarker.md`, and the research reports listed at the top. Biomechanics, motor-learning, and benchmark citations are carried by those reports and are not repeated here.

---

## 13. Limitations

- Documentation was read through a fetch tool that returns extracted text, so quotations are as extracted and short. Anything decisive should be re-read at the source before code depends on it.
- No live API call, camera session, or measurement was made. Every number marked illustrative is there to show a mechanism.
- The design covers one exercise and one coached property. Side arm raise, lateral shift, and knee alignment need their own signals and their own rejection tables.
- The rule table is a starting policy. Its false-cue rate is unknown until Part A and Part C of the experiment are run.
