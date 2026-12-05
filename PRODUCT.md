# Product

<!-- impeccable:product-schema 1 -->

Every fact below is inferred from the owner's written brief and the repository, not from an interview. Treat each as a working assumption until the owner confirms it.

## Platform

web

## Users

Older adults doing a physiotherapy exercise at home, alone, with little confidence in technology. They stand about two metres from a laptop, tablet or propped-up phone, so they read the screen from across the room and cannot comfortably reach it mid-exercise. A team member or relative may open the page and enter the PIN for them.

## Product Purpose

wii-pt guides one home exercise session by voice: it tells the person where to stand, checks on its own that it can see them, counts their side arm raises, asks how it felt, listens, responds and moves on. Success is a person finishing a session without touching anything after the first button and without being asked to understand how it works.

## Positioning

The camera picture is analysed on the device and never streamed. The coach speaks and listens, and moves forward by itself when the camera shows the person is ready, so the person does not operate software while exercising.

## Operating Context

- One exercise in the participant flow: standing side arm raises.
- A spoken coach (OpenAI `gpt-live-1.1`) that can hand harder questions to a background reasoning model (`gpt-6.1-terra`) through the app's own backend.
- When the spoken coach is unavailable, the device reads the steps aloud and the person answers with buttons.
- A shared team PIN protects the hosted demo. It is a demonstration, not a patient record system.

## Capabilities and Constraints

- Pose tracking runs in the browser with MediaPipe Pose Landmarker.
- Camera and microphone start only when the person presses the start button.
- A still photo leaves the device only when the photo setting is on and the person asks the coach to look.
- No clinical scoring, diagnosis, range targets or automatic progression. Framing checks and raise counting are engineering heuristics.
- The optional visuals (3D coach, target arcs, muscle guide) and the team lab view stay available but out of the participant's way.
- Undecided: clinician-reviewed cues and precision signals for the shoulder exercise are still with the owner for review.

## Brand Commitments

The name wii-pt. No other identity commitments exist.

## Evidence on Hand

No testimonials, outcome data or clinical validation exist. None may be implied.

## Product Principles

1. One thing at a time, said plainly, readable from across the room.
2. The app does the operating; the person does the exercise.
3. Never pretend: if it cannot hear, see or connect, it says so and offers a button.
4. Every spoken path has a button that does the same job.
5. Permissions are asked for once, in plain words, and never widened quietly.

## Accessibility & Inclusion

Older eyes and hands: very large type, strong contrast, large touch targets, full keyboard operation, captions for everything spoken, no reliance on colour alone, reduced motion respected.
