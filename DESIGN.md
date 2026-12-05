---
name: wiipt
description: A voice-guided home exercise session for older adults.
colors:
  bg: "#ffffff"
  surface-1: "#f3f8f5"
  surface-2: "#e2efe7"
  line: "#d3e2d9"
  line-strong: "#6b8c7a"
  text: "#06180e"
  muted: "#456052"
  accent: "#007a3d"
  accent-hover: "#00612f"
  ink: "#ffffff"
  warn: "#9a4f00"
  warn-bg: "#fff3d9"
typography:
  display:
    fontFamily: "Bricolage Grotesque Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.25rem, 6vw, 3.25rem)"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "-0.035em"
  caption:
    fontFamily: "Bricolage Grotesque Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(1.7rem, 2.9vw, 2.6rem)"
    fontWeight: 800
    lineHeight: 1.16
    letterSpacing: "-0.03em"
  body:
    fontFamily: "Bricolage Grotesque Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  control: "14px"
  card: "24px"
  pill: "999px"
spacing:
  sm: "0.6rem"
  md: "1.25rem"
  lg: "2rem"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "4.5rem"
  button-ghost:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: "4rem"
  button-warn:
    backgroundColor: "{colors.warn-bg}"
    textColor: "{colors.warn}"
    rounded: "{rounded.control}"
    height: "4rem"
  card:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.text}"
    rounded: "{rounded.card}"
---

## Overview

wiipt is used at home by an older adult standing a few steps from a screen. The interface says one
thing at a time in very large type, and the coach's voice carries the session. The look comes from the
owner's design mockup, moved to a white ground at the owner's request: green-black text, one deep
green accent, heavy Bricolage Grotesque. The
values in `apps/frontend/src/guided.css` are the source of truth.

## Colors

Light by the owner's choice: a white ground with green-tinted surfaces, and near-black text so the
words read from across a room. Labels over the camera picture sit on a near-opaque white backing
(`--scrim`) so they read whatever is behind them. `--ink` is the text colour on accent and amber
fills. Accent
green marks the one thing to do next and confirmed states. Amber is kept for pain, unsteadiness and
things that are not working. Muted text is tinted green, never gray, and stays above 4.5:1 on every
surface.

## Typography

One family. Weight 800 with tight tracking for headings, the caption and numbers; weight 400 to 600
for supporting text. The root size is 112.5% so nothing a participant needs is under 16px. The
caption is the largest text on the session screen because it is read from a distance.

## Layout

Home, Settings and the finish screen share a 66rem frame, flat on the ground colour and scaled up on
very wide screens. Home is one screen that never scrolls: the "wiipt" wordmark at display size, Start and the two-row camera and
microphone disclosure on the left, the diary on the right (below on a phone): seven day cells (filled
with a tick for a finished session, outlined with a bar for a stopped one) and the session list,
which scrolls inside itself when it is long. Settings is a 44rem column in the same frame. The
session is two areas: the camera picture with the
controls under it, and the coach panel. On a phone or in portrait they stack as picture, coach,
controls, and the picture shrinks while a question is waiting.

## Elevation & Depth

Depth comes from the three surface tones and one-pixel lines. There are no shadows.

## Shapes

Rounded rectangles: 14px on controls, 24px on cards and the picture, full pills for status.

## Components

- **Primary button:** one per screen. Start, Continue, Back to home, Try again.
- **Session controls:** Pause, Stop and the amber "Pain or unsteady", always in the same place.
- **Caption:** the line being spoken, with a status line under it that separates speaking, listening,
  thinking and silence.
- **Answer buttons:** shown only while a question is waiting, as the equal of answering by voice.
- **Status pills:** on the picture, saying whether the person can be seen.

## Do's and Don'ts

- Do keep one instruction on screen at a time.
- Do say plainly when the camera, microphone or sound is not working, with the way to recover.
- Do give every voice action a button.
- Don't add a control a participant has to understand before starting.
- Don't show scores, targets or progress the app does not measure.
- Don't use amber for anything that is not a warning.
