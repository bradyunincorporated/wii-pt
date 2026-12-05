---
version: 1
slug: "apps-frontend-src-app-svelte"
primary_target: "apps/frontend/src/App.svelte"
related_targets: ["apps/frontend/src/guided.css"]
---

# Guided session (participant view)

Mode: Operate. Scene: an older adult standing about two metres from a laptop, tablet or propped phone at home, hands free, reading across the room and mostly listening.

Audience and job: one person doing standing side arm raises alone. One action starts everything; the app then speaks each step, moves on by itself when the tracker is ready, and waits only for an answer. Constraints: no score, no clinical thresholds, no fake progress; camera and microphone start only from the person's own press; pause, stop and a pain button are always in reach; every spoken thing is also on screen with a button equivalent.

Unresolved: the mockup's Plan, Shop, reminders, named therapist and 0 to 10 pain scale are deferred (no data source, or more controls than this audience needs).

## Direction contract

THESIS: The owner's wiipt mockup, reduced to what a grandparent needs: one Start, then a coach that talks. It refuses the mockup's own dashboard tendencies (tabs, toggles, tiles of numbers) wherever they ask the participant to operate something.

OWN-WORLD: The mockup's green world on a white ground (the owner asked for white instead of black). Ground #ffffff, surfaces #f3f8f5 and #e2efe7, hairlines #d3e2d9, green-black text #06180e, sage secondary #456052, deep green #007a3d for the one primary action and "I can see you", dark amber #9a4f00 only for pain and warnings, white backing for labels over the camera picture. Bricolage Grotesque, extrabold tight headings, "wii" plus green "pt" wordmark, 18 to 24px rounded bordered cards, solid green primary button with white text.

STORY: The person sees what today is, presses Start once, and is talked through three steps. They believe the app because it says plainly what it can see and hear, and when it cannot.

FIRST VIEWPORT: On home the "wiipt" wordmark is the heading, with quiet Settings top right, a wide green Start button and a two-row camera and microphone disclosure, with the diary beside it (below on phones): seven day cells and the session list, stopped sessions included. Home fits one screen and never scrolls; a long diary scrolls inside its own list. In session: the mirror picture with a status strip and big count, beside (below on phones) a caption panel carrying the step, the coach's words at reading-across-the-room size, the listening state, then Pause, Stop and the amber pain button.

FORM: seed: none (pinned) "this zip file is the UI mockup ... integrate it into our real app." Signature move: the coach caption as the largest thing on screen, with listening shown as its own state distinct from the calibration bar.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
