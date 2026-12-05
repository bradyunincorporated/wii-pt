// The seam between a movement tracker and the guided session. The session only ever sees a
// MovementFrame, so it never scores movement itself: readiness, repetitions and cue wording all come
// from the tracker. Another exercise joins the guided flow by adding one more adapter like the one below.

import type { AbstentionReason, SideArmRaiseSnapshot } from "../side-arm-raise-tracker";

export type ViewProblem = "none" | "not-visible" | "partly-out" | "unclear" | "choppy";

export interface MovementFrame {
  problem: ViewProblem;
  /** The tracker has finished its own standing-still calibration. */
  ready: boolean;
  /** 0 to 1 while the tracker is calibrating. */
  readyProgress: number;
  /** Repetitions the tracker has accepted since it was last reset. */
  repCount: number;
  /** Set only on the frame a repetition closes. */
  repClosed: { counted: boolean } | null;
  /** The tracker's own wording for something it measured, on the frame a repetition closes. */
  cue: { code: string; message: string } | null;
  moving: boolean;
}

const PROBLEM_ORDER: Array<[AbstentionReason, ViewProblem]> = [
  ["no_pose", "not-visible"],
  ["edge_clipped", "partly-out"],
  ["low_visibility_core", "unclear"],
  ["low_fps", "choppy"],
  ["clock_gap", "choppy"],
];

export function fromSideArmRaise(snapshot: SideArmRaiseSnapshot): MovementFrame {
  let problem: ViewProblem = "none";
  for (const [reason, mapped] of PROBLEM_ORDER) {
    if (snapshot.abstentionReasons.includes(reason)) {
      problem = mapped;
      break;
    }
  }
  return {
    problem,
    ready: snapshot.calibrated,
    readyProgress: snapshot.calibrated ? 1 : Math.max(0, Math.min(1, snapshot.calibrationProgress)),
    repCount: snapshot.validRepCount,
    repClosed: snapshot.closedRep ? { counted: snapshot.closedRep.verdict === "valid" } : null,
    cue: snapshot.cue?.message ? { code: snapshot.cue.code, message: snapshot.cue.message } : null,
    moving: snapshot.phase === "ascending" || snapshot.phase === "top_hold" || snapshot.phase === "descending",
  };
}
