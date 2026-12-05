# Guided session

The participant app (`apps/frontend/src/App.svelte`) runs one exercise, standing side arm raises, as
three spoken steps:

1. **Get in view.** The person stands back. When the tracker has held a steady baseline the session
   moves on by itself.
2. **Lift your arms.** The app counts raises that the tracker closes as valid and stops the set at
   the chosen number.
3. **How it felt.** The person answers by voice or with a button, then chooses another set or to
   finish.

Pressing Start is the only step that turns on the camera and microphone. "Pause", "continue" and
"stop" work by voice and by button at any time, and "Pain or unsteady" (or saying so) ends the
session at once.

## Parts

| File | Job |
| --- | --- |
| `lib/guided/session.ts` | The step machine: lines to say, when to advance, answers, pause, stop, recovery. |
| `lib/guided/narrator.ts` | One voice only: the live coach. Captions always. Nothing else speaks in its place. |
| `components/guided/ArmGuide.svelte` | The arm arcs on the live picture (the lab's target engine, arcs only). |
| `lib/guided/movement.ts` | The seam to the movement tracker. |
| `lib/guided/camera.ts` | Camera and on-device pose loop. |
| `lib/guided/diary.ts` | Session diary in this browser's storage. |

## Tracker seam

`movement.ts` turns a `SideArmRaiseTracker` snapshot into a `MovementFrame`:

- `problem`: why the person cannot be followed (`not-visible`, `partly-out`, `unclear`, `choppy`) or `none`
- `ready`, `readyProgress`: calibration state
- `repCount`, `repClosed`: valid raises so far and whether a raise closed on this frame
- `cue`: the tracker's own cue for a closed raise, passed through word for word
- `moving`

The session reads nothing else from the tracker. It adds no scoring, thresholds or progression; the
number of raises in a set is a setting the person chooses and it never changes by itself. A different
exercise needs its own adapter that returns the same shape.

## When things go wrong

- **Camera blocked, missing or busy:** the picture area says so with a Try again button. Nothing is
  counted.
- **Voice not available** (microphone blocked, not configured, connection lost): a notice names the
  reason, the buttons carry on working, and the words are shown as captions.
  A dropped call is retried twice quietly; after that "Try the voice again" is offered.
- **Voice slow to connect:** time spent on the browser's microphone question is not counted. After
  ten seconds of connecting the session starts in captions with a notice; when the coach connects
  it picks up from the present step and never replays earlier lines.
- **No sound at all:** the status line says the words must be read; steps wait for reading time.
- **Person leaves the picture:** counting waits, the coach says so, and after 20 seconds the session
  returns to step one.

## Settings

Kept out of the way behind one Settings button: talk with the coach, sound, photo on request (off by
default), raises in one set, delete the diary. The earlier measurement
dashboard is still available at `/?lab=1`.

## The coach's voice

Every spoken line, from the first one, is sent to the connected `gpt-live-1.1` call as
`session.commentary.append` and said in the coach's own voice. The browser's speech synthesis is not
used anywhere. Guided calls are created without a speech wake policy so the coach can speak first;
this keeps inference active for the whole call (see `docs/voice-thinking.md`).

The coach also speaks without being asked, from events the tracker reports and nothing else:

- calibration finished: the cue to lift
- a counted raise: a short remark (the count, "Halfway", "Two more", "One more"), at most one every
  six seconds apart from the first and last two
- a counted raise with no tracker cue straight after one that had a cue: "that one was better"
- the tracker's own cue for a raise, word for word, not repeated within 25 seconds
- the view lost or unclear for a few seconds: how to fix it

These are passing remarks: they are skipped while the person or the coach is talking or a question is
being thought about, withdrawn if the coach has not begun them within 2.5 seconds, and cut when the
person starts to speak. Stop and pain words act at once.

### Echo

The coach's voice can reach the microphone through the loudspeaker. While the coach is audible, and
for 2.5 seconds after unless the microphone has clearly picked up a new voice, words in the incoming
transcript that the coach itself has just said are dropped before they reach the command matcher or
the "You said" line. Words the coach did not say, such as "stop", pass straight through.

## Arm arcs

During step two the picture shows an arc from each shoulder with the arm's position on it, drawn by
`lib/visuals/spatial-targets-engine.ts` from MediaPipe landmarks. The skeleton is never drawn in the
participant session. The arcs are cleared when the view has a problem, when shoulders, hips or arms
are not reliably visible, while paused, and outside step two. The layer is mirrored and sized exactly
as the video is, so it stays aligned at any size or orientation.

## Verification hook

`/?debug=1` exposes `window.__wiiPtGuided` for local checks: a synthetic camera (pose landmarks are
fed in by script), a mock voice channel that records what the app would send and accepts injected
server events, and the current view. It uses no camera, microphone or network for those parts and
does nothing without the query parameter.

## Left out on purpose

The design mockup also showed a plan page, a shop, reminders, a named therapist and visit date, a
0 to 10 pain scale and sample history. None of these have a real source in this app, so they are not
shown.
