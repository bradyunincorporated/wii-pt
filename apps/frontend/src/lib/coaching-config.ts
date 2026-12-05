/**
 * Replaceable tunables and user-selectable practice targets for standing
 * front-facing mini-squat coaching.
 *
 * Epistemic note: Numeric thresholds below are engineering starting values from
 * docs/research/proactive-coaching-temporal-architecture.md and
 * docs/research/standing-tracking-reliability.md. None are validated clinical
 * cutoffs or medical progression rules, and all are kept isolated here so they
 * can be updated once clinician transcript synthesis and hardware benchmarks land.
 */

export type PaceTargetId = "moderate_2s" | "steady_3s" | "slow_4s";

export interface PaceTarget {
  id: PaceTargetId;
  label: string;
  shortLabel: string;
  targetDescription: string;
  /** Lowering duration below this is classified as faster than target. */
  fastMaxS: number;
  /** Lowering duration at or above this meets the controlled target band. */
  controlledMinS: number;
  /** Nominal count spoken in concise external-focus cues. */
  countWords: string;
}

export const PACE_TARGETS: Record<PaceTargetId, PaceTarget> = {
  moderate_2s: {
    id: "moderate_2s",
    label: "2s lower (1.6s+)",
    shortLabel: "2s target",
    targetDescription: "Practice target: 1.6s or slower on the way down",
    fastMaxS: 1.0,
    controlledMinS: 1.6,
    countWords: "two smooth counts",
  },
  steady_3s: {
    id: "steady_3s",
    label: "3s lower (2.0s+)",
    shortLabel: "2–3s target",
    targetDescription: "Practice target: 2.0–3.0s controlled lower",
    fastMaxS: 1.2,
    controlledMinS: 2.0,
    countWords: "three smooth counts",
  },
  slow_4s: {
    id: "slow_4s",
    label: "4s lower (2.8s+)",
    shortLabel: "3–4s target",
    targetDescription: "Practice target: 2.8s or slower on the way down",
    fastMaxS: 1.6,
    controlledMinS: 2.8,
    countWords: "four slow counts",
  },
};

export const DEFAULT_PACE_TARGET: PaceTargetId = "steady_3s";

export interface SquatTrackingTunables {
  /** 1-Euro causal filter parameters for 2D normalized landmarks. */
  filter: {
    minCutoffHz: number;
    beta: number;
    dCutoffHz: number;
    resetGapMs: number;
  };
  /** Quiet standing calibration before Rep 1. */
  calibration: {
    windowMs: number;
    minSamples: number;
    maxGapMs: number;
    maxHipSpanNorm: number;
    maxHipJumpX: number;
    minTorsoLength: number;
    minShoulderToTorsoRatio: number;
    sigmaFloor: number;
  };
  /** Frame quality, framing, scale, and continuity gates. */
  gates: {
    minCoreVisibility: number;
    minLowerVisibility: number;
    edgeMarginX: number;
    edgeMarginY: number;
    maxDropoutMs: number;
    maxLoweringGapMs: number;
    maxRepGapMs: number;
    minRepFps: number;
    maxScaleDriftRatio: number;
    scaleRecalibrateHoldMs: number;
    maxHipJumpX: number;
    hipJumpWindowMs: number;
    maxYawWidthDropRatio: number;
  };
  /** Rep segmentation & validity checks. */
  segmentation: {
    startThresholdNorm: number;
    startHoldMs: number;
    closeFloorNorm: number;
    closeCapNorm: number;
    closeHoldMs: number;
    minDepthNorm: number;
    minDepthSigmaMultiple: number;
    minRepDurationS: number;
    maxRepDurationS: number;
    bottomBandRatio: number;
    maxSecondaryDipRatio: number;
    stillnessVelocityMax: number;
  };
  /** Policy & staleness gate timing. */
  policy: {
    consecutiveRepsForCorrection: number;
    minCueIntervalS: number;
    minValidRepsBetweenCues: number;
    maxCuesPerFaultPerSet: number;
    unlinkedPraiseStreak: number;
    minImprovementDeltaS: number;
    stillnessBeforeSendMs: number;
    maxIntentAgeMs: number;
    restSummaryStillnessMs: number;
    framingHintRejectStreak: number;
    framingHintCooldownS: number;
    voiceConfirmTimeoutMs: number;
    maxRepsMemory: number;
    maxCuesMemory: number;
  };
}

export const DEFAULT_COACHING_TUNABLES: SquatTrackingTunables = {
  filter: {
    minCutoffHz: 1.2,
    beta: 0.01,
    dCutoffHz: 1.0,
    resetGapMs: 250,
  },
  calibration: {
    windowMs: 2400,
    minSamples: 24,
    maxGapMs: 250,
    maxHipSpanNorm: 0.04,
    maxHipJumpX: 0.05,
    minTorsoLength: 0.08,
    minShoulderToTorsoRatio: 0.38,
    sigmaFloor: 0.002,
  },
  gates: {
    minCoreVisibility: 0.65,
    minLowerVisibility: 0.65,
    edgeMarginX: 0.05,
    edgeMarginY: 0.04,
    maxDropoutMs: 250,
    maxLoweringGapMs: 150,
    maxRepGapMs: 250,
    minRepFps: 15,
    maxScaleDriftRatio: 0.08,
    scaleRecalibrateHoldMs: 1200,
    maxHipJumpX: 0.2,
    hipJumpWindowMs: 100,
    maxYawWidthDropRatio: 0.25,
  },
  segmentation: {
    startThresholdNorm: 0.04,
    startHoldMs: 100,
    closeFloorNorm: 0.02,
    closeCapNorm: 0.035,
    closeHoldMs: 200,
    minDepthNorm: 0.08,
    minDepthSigmaMultiple: 6,
    minRepDurationS: 0.8,
    maxRepDurationS: 8.0,
    bottomBandRatio: 0.985,
    maxSecondaryDipRatio: 0.3,
    stillnessVelocityMax: 0.08,
  },
  policy: {
    consecutiveRepsForCorrection: 2,
    minCueIntervalS: 10,
    minValidRepsBetweenCues: 2,
    maxCuesPerFaultPerSet: 2,
    unlinkedPraiseStreak: 5,
    minImprovementDeltaS: 0.35,
    stillnessBeforeSendMs: 400,
    maxIntentAgeMs: 1500,
    restSummaryStillnessMs: 2400,
    framingHintRejectStreak: 3,
    framingHintCooldownS: 30,
    voiceConfirmTimeoutMs: 2500,
    maxRepsMemory: 30,
    maxCuesMemory: 20,
  },
};

export const SAFETY_STOP_KEYWORDS: readonly string[] = [
  "pain",
  "painful",
  "hurt",
  "hurts",
  "sharp",
  "dizzy",
  "dizziness",
  "lightheaded",
  "faint",
  "unsteady",
  "falling",
];

export function matchesSafetyPhrase(transcript: string): string | null {
  const normalized = transcript.toLowerCase();
  for (const word of SAFETY_STOP_KEYWORDS) {
    const pattern = new RegExp(`\\b${word}\\b`, "i");
    if (pattern.test(normalized)) return word;
  }
  return null;
}
