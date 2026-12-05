/**
 * Deterministic, on-device frontal 2D tracker for standing unassisted side arm
 * raises (shoulder abduction only).
 *
 * Grounded in docs/research/standing-side-arm-raise-cues-and-signals.md:
 * - Uses aspect-correct 2D geometry (normalized x scaled by frameWidth/frameHeight)
 *   and media timestamps.
 * - Captures a comfortable neutral standing baseline before scoring reps.
 * - Distinguishes anatomical left/right, unilateral vs. bilateral reps, complete
 *   concentric/top-hold/eccentric phases, durations, and peak projected elevation.
 * - Reports only observable proxies and abstains on occlusion, dropped frames,
 *   depth/foreshortening ambiguity, head tilt, torso lean, or subtle changes
 *   within the baseline noise floor.
 * - Never equates a frontal ear-to-shoulder proxy with direct scapular motion,
 *   never applies supported Level-2 tempo (2s/3s) as a standing Level-3 target,
 *   and never prescribes weights, ROM limits, or clinical clearance.
 */

import { OneEuroPoint2D, type OneEuroOptions } from "./one-euro";

export interface PoseLandmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
  presence?: number;
}

export type SideArmRaiseVariant = "straight_arm" | "elbow_led";
export type SideArmRaiseSide = "left" | "right";
export type SideArmRaiseMode = "unilateral_left" | "unilateral_right" | "bilateral";
export type SideArmRaisePhase =
  | "framing"
  | "calibrating"
  | "neutral"
  | "ascending"
  | "top_hold"
  | "descending";

export type AbstentionReason =
  | "no_pose"
  | "invalid_frame_dimensions"
  | "low_visibility_core"
  | "low_visibility_ears"
  | "edge_clipped"
  | "clock_gap"
  | "low_fps"
  | "torso_lean_confounder"
  | "head_tilt_confounder"
  | "depth_foreshortening"
  | "scale_drift";

export type RepRejectReason =
  | "too_shallow"
  | "did_not_return"
  | "duration_out_of_range"
  | "clock_gap"
  | "landmarks_missing"
  | "depth_foreshortening"
  | "cross_body_motion";

export type SideArmRaiseCueCode =
  | "shoulder_rise_proxy"
  | "elbow_bent_straight_arm_variant"
  | "bilateral_asymmetry"
  | "fast_descent_relative";

export interface SideArmRaiseCue {
  code: SideArmRaiseCueCode;
  side: SideArmRaiseSide | "bilateral";
  /** Observational, non-prescriptive phrasing grounded in source cues. */
  message: string;
  /** Distinguishes directly timed observations from frontal 2D proxies. */
  measurementBasis: "timing" | "frontal_2d_proxy";
  /** Explicit scope note (e.g., proxy is not direct scapular motion). */
  limitationNote: string;
}

export interface SideArmRaiseFrameInput {
  landmarks: readonly PoseLandmark[] | null;
  timestampMs: number;
  frameWidth: number;
  frameHeight: number;
  /** True when the displayed video is horizontally mirrored via CSS. Does not swap MediaPipe anatomical indices. */
  displayMirrored?: boolean;
  /** True ONLY if landmarks were extracted from a pre-flipped image and need left/right index swap. Default false. */
  landmarksMirrored?: boolean;
}

export interface SideArmRaiseConfig {
  variant: SideArmRaiseVariant;
  minVisibility: number;
  edgeMargin: number;
  maxFrameGapMs: number;
  minFps: number;
  calibrationDurationMs: number;
  calibrationMaxSpreadDeg: number;
  liftStartDeg: number;
  returnEndDeg: number;
  minRepElevationDeg: number;
  topHoldBandDeg: number;
  minRepDurationMs: number;
  maxRepDurationMs: number;
  foreshorteningMinRatio: number;
  torsoLeanConfounderDeg: number;
  headTiltConfounderDeg: number;
  shoulderRiseMinDeltaNorm: number;
  shoulderRiseNoiseMultiplier: number;
  elbowStraightMinDeg: number;
  bilateralAsymmetryMinDeg: number;
  /** Only flag descent as visibly faster than ascent when clearly asymmetrical (no L2 2s/3s target assumed). */
  fastDescentRatioMax: number;
  fastDescentMinAscentMs: number;
  filter: OneEuroOptions;
}

export const DEFAULT_SIDE_ARM_RAISE_CONFIG: SideArmRaiseConfig = {
  variant: "straight_arm",
  minVisibility: 0.65,
  edgeMargin: 0.025,
  maxFrameGapMs: 150,
  minFps: 15,
  calibrationDurationMs: 2000,
  calibrationMaxSpreadDeg: 10,
  liftStartDeg: 12,
  returnEndDeg: 8,
  minRepElevationDeg: 25,
  topHoldBandDeg: 5,
  minRepDurationMs: 600,
  maxRepDurationMs: 15000,
  foreshorteningMinRatio: 0.62,
  torsoLeanConfounderDeg: 8,
  headTiltConfounderDeg: 7,
  shoulderRiseMinDeltaNorm: 0.035,
  shoulderRiseNoiseMultiplier: 3.0,
  elbowStraightMinDeg: 150,
  bilateralAsymmetryMinDeg: 15,
  fastDescentRatioMax: 0.55,
  fastDescentMinAscentMs: 800,
  filter: {
    minCutoffHz: 1.2,
    beta: 0.01,
    dCutoffHz: 1.0,
    resetGapMs: 250,
  },
};

export interface SideArmRaiseBaseline {
  calibratedAtMs: number;
  sampleCount: number;
  torsoHeight: number;
  torsoTiltDeg: number;
  headTiltDeg: number | null;
  leftRestAngleDeg: number;
  rightRestAngleDeg: number;
  leftUpperArmNorm: number;
  rightUpperArmNorm: number;
  leftEarShoulderGapNorm: number | null;
  rightEarShoulderGapNorm: number | null;
  leftEarShoulderSigma: number | null;
  rightEarShoulderSigma: number | null;
  leftAngleSigmaDeg: number;
  rightAngleSigmaDeg: number;
}

export interface ArmRepSummary {
  active: boolean;
  peakProjectedElevationDeg: number;
  peakExcursionDeg: number;
  /** Null when ears occluded, head/torso confounded, or within baseline noise floor. */
  peakShoulderRiseProxyNorm: number | null;
  shoulderRiseAbstention: AbstentionReason | null;
  /** Null in elbow_led variant, when wrist occluded, or when arm is foreshortened. */
  minElbowAngleDeg: number | null;
  elbowAbstention: AbstentionReason | "variant_not_applicable" | null;
  depthAmbiguous: boolean;
}

export interface SideArmRaiseRepRecord {
  repIndex: number;
  validIndex: number | null;
  verdict: "valid" | "rejected";
  rejectReason: RepRejectReason | null;
  mode: SideArmRaiseMode;
  variant: SideArmRaiseVariant;
  tStartMs: number;
  tPeakEnterMs: number;
  tPeakExitMs: number;
  tEndMs: number;
  ascentMs: number;
  topHoldMs: number;
  descentMs: number;
  totalMs: number;
  left: ArmRepSummary;
  right: ArmRepSummary;
  /** Null for unilateral reps or when either arm had depth ambiguity. */
  bilateralPeakDiffDeg: number | null;
  maxTorsoLeanDeltaDeg: number;
  maxHeadTiltDeltaDeg: number | null;
  maxFrameGapMs: number;
  minCoreVisibility: number;
  cue: SideArmRaiseCue | null;
}

export interface SideArmRaiseLiveMetrics {
  leftProjectedElevationDeg: number | null;
  rightProjectedElevationDeg: number | null;
  leftExcursionDeg: number | null;
  rightExcursionDeg: number | null;
  leftElbowAngleDeg: number | null;
  rightElbowAngleDeg: number | null;
  leftShoulderRiseProxyNorm: number | null;
  rightShoulderRiseProxyNorm: number | null;
  torsoLeanDeltaDeg: number | null;
  headTiltDeltaDeg: number | null;
  effectiveFps: number;
}

export interface SideArmRaiseSnapshot {
  timestampMs: number;
  phase: SideArmRaisePhase;
  variant: SideArmRaiseVariant;
  displayMirrored: boolean;
  calibrated: boolean;
  calibrationProgress: number;
  confidence: number;
  confidenceStatus: "ok" | "abstained";
  abstentionReasons: AbstentionReason[];
  live: SideArmRaiseLiveMetrics;
  baseline: SideArmRaiseBaseline | null;
  validRepCount: number;
  lastRep: SideArmRaiseRepRecord | null;
  /** Non-null only on the exact frame a repetition closes. */
  closedRep: SideArmRaiseRepRecord | null;
  cue: SideArmRaiseCue | null;
}

interface Pt2 {
  x: number;
  y: number;
}

interface CalSample {
  tMs: number;
  torsoHeight: number;
  torsoTiltDeg: number;
  headTiltDeg: number | null;
  leftAngleDeg: number;
  rightAngleDeg: number;
  leftUpperArmNorm: number;
  rightUpperArmNorm: number;
  leftEarGapNorm: number | null;
  rightEarGapNorm: number | null;
}

interface RepFrameSample {
  tMs: number;
  gapMs: number;
  leftElevationDeg: number;
  rightElevationDeg: number;
  leftExcursionDeg: number;
  rightExcursionDeg: number;
  leftOutward: boolean;
  rightOutward: boolean;
  leftForeshortened: boolean;
  rightForeshortened: boolean;
  leftElbowDeg: number | null;
  rightElbowDeg: number | null;
  leftElbowAbstain: AbstentionReason | "variant_not_applicable" | null;
  rightElbowAbstain: AbstentionReason | "variant_not_applicable" | null;
  leftShoulderRiseNorm: number | null;
  rightShoulderRiseNorm: number | null;
  leftShoulderRiseAbstain: AbstentionReason | null;
  rightShoulderRiseAbstain: AbstentionReason | null;
  torsoLeanDeltaDeg: number;
  headTiltDeltaDeg: number | null;
  minCoreVis: number;
}

// MediaPipe Pose Landmarker anatomical indices
const IDX = {
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
} as const;

const RAD_TO_DEG = 180 / Math.PI;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function sub(a: Pt2, b: Pt2): Pt2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

function mid(a: Pt2, b: Pt2): Pt2 {
  return { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
}

function norm(v: Pt2): number {
  return Math.hypot(v.x, v.y);
}

function dot(a: Pt2, b: Pt2): number {
  return a.x * b.x + a.y * b.y;
}

function angleBetweenDeg(a: Pt2, b: Pt2): number {
  const denom = norm(a) * norm(b);
  if (denom < 1e-6) return 0;
  return Math.acos(clamp(dot(a, b) / denom, -1, 1)) * RAD_TO_DEG;
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

function stdDev(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  let acc = 0;
  for (const v of values) {
    const d = v - m;
    acc += d * d;
  }
  return Math.sqrt(acc / (values.length - 1));
}

function visOf(lm: PoseLandmark | undefined): number {
  if (!lm) return 0;
  return typeof lm.visibility === "number" ? lm.visibility : 1;
}

function inMargin(lm: PoseLandmark | undefined, margin: number): boolean {
  if (!lm) return false;
  return (
    Number.isFinite(lm.x) &&
    Number.isFinite(lm.y) &&
    lm.x >= margin &&
    lm.x <= 1 - margin &&
    lm.y >= margin &&
    lm.y <= 1 - margin
  );
}

export class SideArmRaiseTracker {
  private readonly cfg: SideArmRaiseConfig;
  private readonly filters: Record<string, OneEuroPoint2D>;

  private phase: SideArmRaisePhase = "framing";
  private baseline: SideArmRaiseBaseline | null = null;
  private calSamples: CalSample[] = [];
  private repSamples: RepFrameSample[] = [];

  private lastStampMs: number | null = null;
  private recentGapsMs: number[] = [];
  private totalRepAttempts = 0;
  private validRepCount = 0;
  private lastRep: SideArmRaiseRepRecord | null = null;

  constructor(overrides: Partial<SideArmRaiseConfig> = {}) {
    this.cfg = {
      ...DEFAULT_SIDE_ARM_RAISE_CONFIG,
      ...overrides,
      filter: {
        ...DEFAULT_SIDE_ARM_RAISE_CONFIG.filter,
        ...(overrides.filter ?? {}),
      },
    };
    this.filters = {
      lEar: new OneEuroPoint2D(this.cfg.filter),
      rEar: new OneEuroPoint2D(this.cfg.filter),
      lShoulder: new OneEuroPoint2D(this.cfg.filter),
      rShoulder: new OneEuroPoint2D(this.cfg.filter),
      lElbow: new OneEuroPoint2D(this.cfg.filter),
      rElbow: new OneEuroPoint2D(this.cfg.filter),
      lWrist: new OneEuroPoint2D(this.cfg.filter),
      rWrist: new OneEuroPoint2D(this.cfg.filter),
      lHip: new OneEuroPoint2D(this.cfg.filter),
      rHip: new OneEuroPoint2D(this.cfg.filter),
    };
  }

  setVariant(variant: SideArmRaiseVariant): void {
    if (this.cfg.variant !== variant) {
      this.cfg.variant = variant;
      this.repSamples = [];
      if (this.baseline) {
        this.phase = "neutral";
      }
    }
  }

  reset(): void {
    this.phase = "framing";
    this.baseline = null;
    this.calSamples = [];
    this.repSamples = [];
    this.lastStampMs = null;
    this.recentGapsMs = [];
    this.totalRepAttempts = 0;
    this.validRepCount = 0;
    this.lastRep = null;
    for (const f of Object.values(this.filters)) {
      f.reset();
    }
  }

  processFrame(input: SideArmRaiseFrameInput): SideArmRaiseSnapshot {
    const { timestampMs, frameWidth, frameHeight } = input;
    const displayMirrored = Boolean(input.displayMirrored);
    const landmarksMirrored = Boolean(input.landmarksMirrored);

    const abstentions: AbstentionReason[] = [];
    const emptyLive: SideArmRaiseLiveMetrics = {
      leftProjectedElevationDeg: null,
      rightProjectedElevationDeg: null,
      leftExcursionDeg: null,
      rightExcursionDeg: null,
      leftElbowAngleDeg: null,
      rightElbowAngleDeg: null,
      leftShoulderRiseProxyNorm: null,
      rightShoulderRiseProxyNorm: null,
      torsoLeanDeltaDeg: null,
      headTiltDeltaDeg: null,
      effectiveFps: this.computeEffectiveFps(),
    };

    if (!Number.isFinite(frameWidth) || !Number.isFinite(frameHeight) || frameWidth <= 0 || frameHeight <= 0) {
      return this.makeSnapshot(timestampMs, displayMirrored, 0, ["invalid_frame_dimensions"], emptyLive, null);
    }

    // Track frame gaps & FPS
    let gapMs = 0;
    if (this.lastStampMs !== null) {
      gapMs = timestampMs - this.lastStampMs;
      if (gapMs <= 0) {
        return this.makeSnapshot(timestampMs, displayMirrored, 0, ["clock_gap"], emptyLive, null);
      }
      this.recentGapsMs.push(gapMs);
      if (this.recentGapsMs.length > 20) this.recentGapsMs.shift();
      if (gapMs > this.cfg.maxFrameGapMs) {
        abstentions.push("clock_gap");
      }
    }
    this.lastStampMs = timestampMs;
    const effectiveFps = this.computeEffectiveFps();
    emptyLive.effectiveFps = effectiveFps;
    if (this.recentGapsMs.length >= 5 && effectiveFps < this.cfg.minFps) {
      abstentions.push("low_fps");
    }

    const lms = input.landmarks;
    if (!lms || lms.length < 25) {
      this.abortActiveRepIfStale("landmarks_missing", timestampMs);
      this.calSamples = [];
      if (!this.baseline) this.phase = "framing";
      return this.makeSnapshot(timestampMs, displayMirrored, 0, [...abstentions, "no_pose"], emptyLive, null);
    }

    // Resolve anatomical indices (only swap if landmarks were extracted from a pre-flipped image)
    const getLm = (leftIdx: number, rightIdx: number, side: SideArmRaiseSide): PoseLandmark => {
      const wantLeft = landmarksMirrored ? side === "right" : side === "left";
      return lms[wantLeft ? leftIdx : rightIdx];
    };

    const rawLEar = getLm(IDX.LEFT_EAR, IDX.RIGHT_EAR, "left");
    const rawREar = getLm(IDX.LEFT_EAR, IDX.RIGHT_EAR, "right");
    const rawLShoulder = getLm(IDX.LEFT_SHOULDER, IDX.RIGHT_SHOULDER, "left");
    const rawRShoulder = getLm(IDX.LEFT_SHOULDER, IDX.RIGHT_SHOULDER, "right");
    const rawLElbow = getLm(IDX.LEFT_ELBOW, IDX.RIGHT_ELBOW, "left");
    const rawRElbow = getLm(IDX.LEFT_ELBOW, IDX.RIGHT_ELBOW, "right");
    const rawLWrist = getLm(IDX.LEFT_WRIST, IDX.RIGHT_WRIST, "left");
    const rawRWrist = getLm(IDX.LEFT_WRIST, IDX.RIGHT_WRIST, "right");
    const rawLHip = getLm(IDX.LEFT_HIP, IDX.RIGHT_HIP, "left");
    const rawRHip = getLm(IDX.LEFT_HIP, IDX.RIGHT_HIP, "right");

    const coreList = [rawLShoulder, rawRShoulder, rawLElbow, rawRElbow, rawLHip, rawRHip];
    const minCoreVis = Math.min(...coreList.map(visOf));
    const coreVisible = minCoreVis >= this.cfg.minVisibility;
    const coreInFrame = coreList.every((lm) => inMargin(lm, this.cfg.edgeMargin));

    if (!coreVisible) abstentions.push("low_visibility_core");
    if (!coreInFrame) abstentions.push("edge_clipped");

    if (!coreVisible || !coreInFrame) {
      this.calSamples = [];
      if (this.repSamples.length > 0 && abstentions.includes("clock_gap")) {
        const rejected = this.closeRep(timestampMs, "clock_gap");
        return this.makeSnapshot(timestampMs, displayMirrored, minCoreVis, abstentions, emptyLive, rejected);
      }
      if (!this.baseline) this.phase = "framing";
      return this.makeSnapshot(timestampMs, displayMirrored, minCoreVis, abstentions, emptyLive, null);
    }

    // Convert to aspect-correct isotropic 2D coordinates: x in [0, aspect], y in [0, 1]
    const aspect = frameWidth / frameHeight;
    const toIso = (lm: PoseLandmark, key: string): Pt2 => {
      const ix = (landmarksMirrored ? 1 - lm.x : lm.x) * aspect;
      const iy = lm.y;
      return this.filters[key].filter(ix, iy, timestampMs);
    };

    const lShoulder = toIso(rawLShoulder, "lShoulder");
    const rShoulder = toIso(rawRShoulder, "rShoulder");
    const lElbow = toIso(rawLElbow, "lElbow");
    const rElbow = toIso(rawRElbow, "rElbow");
    const lHip = toIso(rawLHip, "lHip");
    const rHip = toIso(rawRHip, "rHip");

    const lWristOk = visOf(rawLWrist) >= this.cfg.minVisibility && inMargin(rawLWrist, this.cfg.edgeMargin);
    const rWristOk = visOf(rawRWrist) >= this.cfg.minVisibility && inMargin(rawRWrist, this.cfg.edgeMargin);
    const lWrist = lWristOk ? toIso(rawLWrist, "lWrist") : null;
    const rWrist = rWristOk ? toIso(rawRWrist, "rWrist") : null;

    const lEarOk = visOf(rawLEar) >= this.cfg.minVisibility && inMargin(rawLEar, this.cfg.edgeMargin);
    const rEarOk = visOf(rawREar) >= this.cfg.minVisibility && inMargin(rawREar, this.cfg.edgeMargin);
    const lEar = lEarOk ? toIso(rawLEar, "lEar") : null;
    const rEar = rEarOk ? toIso(rawREar, "rEar") : null;

    if (!lEarOk || !rEarOk) {
      abstentions.push("low_visibility_ears");
    }

    const midShoulder = mid(lShoulder, rShoulder);
    const midHip = mid(lHip, rHip);
    const torsoVec = sub(midHip, midShoulder); // downward in image coords
    const torsoHeight = norm(torsoVec);
    if (torsoHeight < 0.08) {
      abstentions.push("low_visibility_core");
      return this.makeSnapshot(timestampMs, displayMirrored, minCoreVis, abstentions, emptyLive, null);
    }

    const torsoTiltDeg = Math.atan2(torsoVec.x, torsoVec.y) * RAD_TO_DEG;
    const headTiltDeg =
      lEar && rEar ? Math.atan2(lEar.y - rEar.y, lEar.x - rEar.x) * RAD_TO_DEG : null;

    // Outward direction vectors for anatomical left and right sides
    const shoulderAxisL = sub(lShoulder, rShoulder);
    const shoulderAxisR = sub(rShoulder, lShoulder);

    const lUpperVec = sub(lElbow, lShoulder);
    const rUpperVec = sub(rElbow, rShoulder);
    const lUpperNorm = norm(lUpperVec) / torsoHeight;
    const rUpperNorm = norm(rUpperVec) / torsoHeight;

    const leftElevationDeg = angleBetweenDeg(lUpperVec, torsoVec);
    const rightElevationDeg = angleBetweenDeg(rUpperVec, torsoVec);

    // Outward check: prevent cross-body adduction from counting as abduction
    const lOutwardDot = norm(lUpperVec) > 1e-5 && norm(shoulderAxisL) > 1e-5
      ? dot(lUpperVec, shoulderAxisL) / (norm(lUpperVec) * norm(shoulderAxisL))
      : 0;
    const rOutwardDot = norm(rUpperVec) > 1e-5 && norm(shoulderAxisR) > 1e-5
      ? dot(rUpperVec, shoulderAxisR) / (norm(rUpperVec) * norm(shoulderAxisR))
      : 0;
    const leftOutward = leftElevationDeg < this.cfg.liftStartDeg || lOutwardDot >= -0.15;
    const rightOutward = rightElevationDeg < this.cfg.liftStartDeg || rOutwardDot >= -0.15;

    const leftEarGapNorm = lEar ? (lShoulder.y - lEar.y) / torsoHeight : null;
    const rightEarGapNorm = rEar ? (rShoulder.y - rEar.y) / torsoHeight : null;

    // 1) Calibration phase (comfortable quiet neutral standing)
    if (!this.baseline) {
      this.phase = "calibrating";
      if (abstentions.includes("clock_gap")) {
        this.calSamples = [];
      } else {
        this.calSamples.push({
          tMs: timestampMs,
          torsoHeight,
          torsoTiltDeg,
          headTiltDeg,
          leftAngleDeg: leftElevationDeg,
          rightAngleDeg: rightElevationDeg,
          leftUpperArmNorm: lUpperNorm,
          rightUpperArmNorm: rUpperNorm,
          leftEarGapNorm,
          rightEarGapNorm,
        });
        // Keep a sliding window matching calibrationDurationMs
        while (
          this.calSamples.length > 2 &&
          timestampMs - this.calSamples[0].tMs > this.cfg.calibrationDurationMs + 200
        ) {
          this.calSamples.shift();
        }
        const spanMs =
          this.calSamples.length >= 2
            ? this.calSamples[this.calSamples.length - 1].tMs - this.calSamples[0].tMs
            : 0;
        const lAngles = this.calSamples.map((s) => s.leftAngleDeg);
        const rAngles = this.calSamples.map((s) => s.rightAngleDeg);
        const lSpread = Math.max(...lAngles) - Math.min(...lAngles);
        const rSpread = Math.max(...rAngles) - Math.min(...rAngles);

        // Require quiet neutral standing (arms comfortably low and steady)
        if (
          spanMs >= this.cfg.calibrationDurationMs &&
          this.calSamples.length >= 10 &&
          lSpread <= this.cfg.calibrationMaxSpreadDeg &&
          rSpread <= this.cfg.calibrationMaxSpreadDeg &&
          mean(lAngles) <= 35 &&
          mean(rAngles) <= 35
        ) {
          const lEarVals = this.calSamples
            .map((s) => s.leftEarGapNorm)
            .filter((v): v is number => v !== null);
          const rEarVals = this.calSamples
            .map((s) => s.rightEarGapNorm)
            .filter((v): v is number => v !== null);
          const headVals = this.calSamples
            .map((s) => s.headTiltDeg)
            .filter((v): v is number => v !== null);

          this.baseline = {
            calibratedAtMs: timestampMs,
            sampleCount: this.calSamples.length,
            torsoHeight: mean(this.calSamples.map((s) => s.torsoHeight)),
            torsoTiltDeg: mean(this.calSamples.map((s) => s.torsoTiltDeg)),
            headTiltDeg: headVals.length >= 5 ? mean(headVals) : null,
            leftRestAngleDeg: mean(lAngles),
            rightRestAngleDeg: mean(rAngles),
            leftUpperArmNorm: mean(this.calSamples.map((s) => s.leftUpperArmNorm)),
            rightUpperArmNorm: mean(this.calSamples.map((s) => s.rightUpperArmNorm)),
            leftEarShoulderGapNorm: lEarVals.length >= 5 ? mean(lEarVals) : null,
            rightEarShoulderGapNorm: rEarVals.length >= 5 ? mean(rEarVals) : null,
            leftEarShoulderSigma: lEarVals.length >= 5 ? stdDev(lEarVals) : null,
            rightEarShoulderSigma: rEarVals.length >= 5 ? stdDev(rEarVals) : null,
            leftAngleSigmaDeg: stdDev(lAngles),
            rightAngleSigmaDeg: stdDev(rAngles),
          };
          this.phase = "neutral";
        }
      }

      const live: SideArmRaiseLiveMetrics = {
        leftProjectedElevationDeg: leftElevationDeg,
        rightProjectedElevationDeg: rightElevationDeg,
        leftExcursionDeg: null,
        rightExcursionDeg: null,
        leftElbowAngleDeg: lWrist ? angleBetweenDeg(sub(lShoulder, lElbow), sub(lWrist, lElbow)) : null,
        rightElbowAngleDeg: rWrist ? angleBetweenDeg(sub(rShoulder, rElbow), sub(rWrist, rElbow)) : null,
        leftShoulderRiseProxyNorm: null,
        rightShoulderRiseProxyNorm: null,
        torsoLeanDeltaDeg: null,
        headTiltDeltaDeg: null,
        effectiveFps,
      };
      return this.makeSnapshot(timestampMs, displayMirrored, minCoreVis, abstentions, live, null);
    }

    // 2) Calibrated live metrics & confounder checks
    const b = this.baseline;
    const scaleRatio = torsoHeight / b.torsoHeight;
    if (scaleRatio < 0.72 || scaleRatio > 1.38) {
      abstentions.push("scale_drift");
    }

    const torsoLeanDeltaDeg = Math.abs(torsoTiltDeg - b.torsoTiltDeg);
    if (torsoLeanDeltaDeg > this.cfg.torsoLeanConfounderDeg) {
      abstentions.push("torso_lean_confounder");
    }

    const headTiltDeltaDeg =
      headTiltDeg !== null && b.headTiltDeg !== null
        ? Math.abs(headTiltDeg - b.headTiltDeg)
        : null;
    if (headTiltDeltaDeg !== null && headTiltDeltaDeg > this.cfg.headTiltConfounderDeg) {
      abstentions.push("head_tilt_confounder");
    }

    const leftExcursionDeg = Math.max(0, leftElevationDeg - b.leftRestAngleDeg);
    const rightExcursionDeg = Math.max(0, rightElevationDeg - b.rightRestAngleDeg);

    const leftForeshortened =
      b.leftUpperArmNorm > 0.05 && lUpperNorm < this.cfg.foreshorteningMinRatio * b.leftUpperArmNorm;
    const rightForeshortened =
      b.rightUpperArmNorm > 0.05 && rUpperNorm < this.cfg.foreshorteningMinRatio * b.rightUpperArmNorm;
    if ((leftExcursionDeg >= this.cfg.liftStartDeg && leftForeshortened) ||
        (rightExcursionDeg >= this.cfg.liftStartDeg && rightForeshortened)) {
      abstentions.push("depth_foreshortening");
    }

    // Shoulder-rise proxy per side (strictly gated; never equated with direct scapular motion)
    const evalShoulderRise = (
      earGap: number | null,
      baseGap: number | null
    ): { val: number | null; abstain: AbstentionReason | null } => {
      if (earGap === null || baseGap === null) return { val: null, abstain: "low_visibility_ears" };
      if (headTiltDeltaDeg !== null && headTiltDeltaDeg > this.cfg.headTiltConfounderDeg) {
        return { val: null, abstain: "head_tilt_confounder" };
      }
      if (torsoLeanDeltaDeg > this.cfg.torsoLeanConfounderDeg) {
        return { val: null, abstain: "torso_lean_confounder" };
      }
      return { val: baseGap - earGap, abstain: null };
    };

    const lRise = evalShoulderRise(leftEarGapNorm, b.leftEarShoulderGapNorm);
    const rRise = evalShoulderRise(rightEarGapNorm, b.rightEarShoulderGapNorm);

    // Elbow straightness per side (straight_arm variant only; gated on wrist visibility + foreshortening)
    const evalElbow = (
      shoulder: Pt2,
      elbow: Pt2,
      wrist: Pt2 | null,
      foreshortened: boolean
    ): { val: number | null; abstain: AbstentionReason | "variant_not_applicable" | null } => {
      if (this.cfg.variant !== "straight_arm") {
        return { val: null, abstain: "variant_not_applicable" };
      }
      if (!wrist) return { val: null, abstain: "low_visibility_core" };
      if (foreshortened) return { val: null, abstain: "depth_foreshortening" };
      return { val: angleBetweenDeg(sub(shoulder, elbow), sub(wrist, elbow)), abstain: null };
    };

    const lElbowEval = evalElbow(lShoulder, lElbow, lWrist, leftForeshortened);
    const rElbowEval = evalElbow(rShoulder, rElbow, rWrist, rightForeshortened);

    const live: SideArmRaiseLiveMetrics = {
      leftProjectedElevationDeg: leftForeshortened ? null : leftElevationDeg,
      rightProjectedElevationDeg: rightForeshortened ? null : rightElevationDeg,
      leftExcursionDeg: leftForeshortened ? null : leftExcursionDeg,
      rightExcursionDeg: rightForeshortened ? null : rightExcursionDeg,
      leftElbowAngleDeg: lElbowEval.val,
      rightElbowAngleDeg: rElbowEval.val,
      leftShoulderRiseProxyNorm: lRise.val,
      rightShoulderRiseProxyNorm: rRise.val,
      torsoLeanDeltaDeg,
      headTiltDeltaDeg,
      effectiveFps,
    };

    // 3) Repetition phase state machine (neutral -> ascending -> top_hold -> descending -> neutral)
    let closedRep: SideArmRaiseRepRecord | null = null;
    const maxExcursion = Math.max(leftExcursionDeg, rightExcursionDeg);

    if (this.phase === "neutral") {
      if (maxExcursion >= this.cfg.liftStartDeg && !abstentions.includes("clock_gap")) {
        this.phase = "ascending";
        this.repSamples = [];
      }
    }

    if (this.phase !== "neutral") {
      this.repSamples.push({
        tMs: timestampMs,
        gapMs,
        leftElevationDeg,
        rightElevationDeg,
        leftExcursionDeg,
        rightExcursionDeg,
        leftOutward,
        rightOutward,
        leftForeshortened,
        rightForeshortened,
        leftElbowDeg: lElbowEval.val,
        rightElbowDeg: rElbowEval.val,
        leftElbowAbstain: lElbowEval.abstain,
        rightElbowAbstain: rElbowEval.abstain,
        leftShoulderRiseNorm: lRise.val,
        rightShoulderRiseNorm: rRise.val,
        leftShoulderRiseAbstain: lRise.abstain,
        rightShoulderRiseAbstain: rRise.abstain,
        torsoLeanDeltaDeg,
        headTiltDeltaDeg,
        minCoreVis,
      });

      // Track current peak & update phase
      let peakEx = 0;
      for (const s of this.repSamples) {
        peakEx = Math.max(peakEx, s.leftExcursionDeg, s.rightExcursionDeg);
      }

      if (maxExcursion <= this.cfg.returnEndDeg) {
        closedRep = this.closeRep(timestampMs, null);
        this.phase = "neutral";
      } else if (timestampMs - this.repSamples[0].tMs > this.cfg.maxRepDurationMs) {
        closedRep = this.closeRep(timestampMs, "did_not_return");
        this.phase = "neutral";
      } else if (peakEx >= this.cfg.minRepElevationDeg && maxExcursion >= peakEx - this.cfg.topHoldBandDeg) {
        this.phase = "top_hold";
      } else if (peakEx >= this.cfg.minRepElevationDeg && maxExcursion < peakEx - this.cfg.topHoldBandDeg) {
        this.phase = "descending";
      } else {
        this.phase = "ascending";
      }
    }

    return this.makeSnapshot(timestampMs, displayMirrored, minCoreVis, abstentions, live, closedRep);
  }

  private abortActiveRepIfStale(reason: RepRejectReason, timestampMs: number): void {
    if (this.repSamples.length > 0 && timestampMs - this.repSamples[this.repSamples.length - 1].tMs > this.cfg.maxFrameGapMs) {
      this.closeRep(timestampMs, reason);
      this.phase = this.baseline ? "neutral" : "framing";
    }
  }

  private closeRep(endMs: number, forcedReject: RepRejectReason | null): SideArmRaiseRepRecord | null {
    const samples = this.repSamples;
    this.repSamples = [];
    if (samples.length < 3 || !this.baseline) return null;

    this.totalRepAttempts += 1;
    const tStartMs = samples[0].tMs;
    const tEndMs = endMs;
    const totalMs = Math.max(0, tEndMs - tStartMs);

    const leftPeakEx = Math.max(...samples.map((s) => s.leftExcursionDeg));
    const rightPeakEx = Math.max(...samples.map((s) => s.rightExcursionDeg));
    const leftActive = leftPeakEx >= this.cfg.minRepElevationDeg;
    const rightActive = rightPeakEx >= this.cfg.minRepElevationDeg;

    const mode: SideArmRaiseMode =
      leftActive && rightActive
        ? "bilateral"
        : leftActive
          ? "unilateral_left"
          : rightActive
            ? "unilateral_right"
            : leftPeakEx >= rightPeakEx
              ? "unilateral_left"
              : "unilateral_right";

    const repSeries = samples.map((s) =>
      mode === "bilateral"
        ? (s.leftExcursionDeg + s.rightExcursionDeg) * 0.5
        : mode === "unilateral_left"
          ? s.leftExcursionDeg
          : s.rightExcursionDeg
    );
    const overallPeak = Math.max(...repSeries);
    const topThreshold = Math.max(this.cfg.liftStartDeg, overallPeak - this.cfg.topHoldBandDeg);

    let peakEnterIdx = repSeries.findIndex((v) => v >= topThreshold);
    if (peakEnterIdx < 0) peakEnterIdx = Math.floor(samples.length / 2);
    let peakExitIdx = peakEnterIdx;
    for (let i = samples.length - 1; i >= peakEnterIdx; i--) {
      if (repSeries[i] >= topThreshold) {
        peakExitIdx = i;
        break;
      }
    }

    const tPeakEnterMs = samples[peakEnterIdx].tMs;
    const tPeakExitMs = samples[peakExitIdx].tMs;
    const ascentMs = Math.max(0, tPeakEnterMs - tStartMs);
    const topHoldMs = Math.max(0, tPeakExitMs - tPeakEnterMs);
    const descentMs = Math.max(0, tEndMs - tPeakExitMs);

    const maxFrameGapMs = Math.max(0, ...samples.slice(1).map((s) => s.gapMs));
    const minCoreVisibility = Math.min(...samples.map((s) => s.minCoreVis));
    const maxTorsoLeanDeltaDeg = Math.max(...samples.map((s) => s.torsoLeanDeltaDeg));
    const headDeltas = samples
      .map((s) => s.headTiltDeltaDeg)
      .filter((v): v is number => v !== null);
    const maxHeadTiltDeltaDeg = headDeltas.length > 0 ? Math.max(...headDeltas) : null;

    const summarizeArm = (side: SideArmRaiseSide): ArmRepSummary => {
      const isLeft = side === "left";
      const active = isLeft ? leftActive : rightActive;
      const peakProjectedElevationDeg = Math.max(
        ...samples.map((s) => (isLeft ? s.leftElevationDeg : s.rightElevationDeg))
      );
      const peakExcursionDeg = isLeft ? leftPeakEx : rightPeakEx;

      // Focus quality checks on elevated frames (>= liftStartDeg)
      const lifted = samples.filter(
        (s) => (isLeft ? s.leftExcursionDeg : s.rightExcursionDeg) >= this.cfg.liftStartDeg
      );
      const evalSet = lifted.length > 0 ? lifted : samples;

      const depthAmbiguous = evalSet.some((s) =>
        isLeft ? s.leftForeshortened : s.rightForeshortened
      );

      // Shoulder-rise proxy summary (abstain if any confounder or occlusion occurred during lift)
      const riseAbstain = evalSet
        .map((s) => (isLeft ? s.leftShoulderRiseAbstain : s.rightShoulderRiseAbstain))
        .find((a): a is AbstentionReason => a !== null) ?? null;
      const riseVals = evalSet
        .map((s) => (isLeft ? s.leftShoulderRiseNorm : s.rightShoulderRiseNorm))
        .filter((v): v is number => v !== null);
      const peakShoulderRiseProxyNorm =
        riseAbstain === null && riseVals.length > 0 ? Math.max(...riseVals) : null;

      // Elbow straightness summary (straight_arm variant only)
      const elbowAbstain =
        this.cfg.variant !== "straight_arm"
          ? "variant_not_applicable"
          : (evalSet
              .map((s) => (isLeft ? s.leftElbowAbstain : s.rightElbowAbstain))
              .find((a): a is AbstentionReason | "variant_not_applicable" => a !== null) ?? null);
      const elbowVals = evalSet
        .map((s) => (isLeft ? s.leftElbowDeg : s.rightElbowDeg))
        .filter((v): v is number => v !== null);
      const minElbowAngleDeg =
        elbowAbstain === null && elbowVals.length > 0 ? Math.min(...elbowVals) : null;

      return {
        active,
        peakProjectedElevationDeg,
        peakExcursionDeg,
        peakShoulderRiseProxyNorm,
        shoulderRiseAbstention: riseAbstain,
        minElbowAngleDeg,
        elbowAbstention: elbowAbstain,
        depthAmbiguous,
      };
    };

    const left = summarizeArm("left");
    const right = summarizeArm("right");

    const anyOutwardViolation = samples.some(
      (s) => (leftActive && !s.leftOutward) || (rightActive && !s.rightOutward)
    );
    const activeDepthAmbiguous =
      (leftActive && left.depthAmbiguous) || (rightActive && right.depthAmbiguous);

    let rejectReason: RepRejectReason | null = forcedReject;
    if (!rejectReason) {
      if (maxFrameGapMs > this.cfg.maxFrameGapMs) rejectReason = "clock_gap";
      else if (!leftActive && !rightActive) rejectReason = "too_shallow";
      else if (totalMs < this.cfg.minRepDurationMs || totalMs > this.cfg.maxRepDurationMs) {
        rejectReason = "duration_out_of_range";
      } else if (anyOutwardViolation) rejectReason = "cross_body_motion";
      else if (activeDepthAmbiguous) rejectReason = "depth_foreshortening";
    }

    const bilateralPeakDiffDeg =
      mode === "bilateral" && !left.depthAmbiguous && !right.depthAmbiguous
        ? Math.abs(left.peakProjectedElevationDeg - right.peakProjectedElevationDeg)
        : null;

    const verdict: "valid" | "rejected" = rejectReason === null ? "valid" : "rejected";
    let validIndex: number | null = null;
    let cue: SideArmRaiseCue | null = null;

    if (verdict === "valid") {
      this.validRepCount += 1;
      validIndex = this.validRepCount;
      cue = this.selectCue(mode, left, right, bilateralPeakDiffDeg, ascentMs, descentMs);
    }

    const record: SideArmRaiseRepRecord = {
      repIndex: this.totalRepAttempts,
      validIndex,
      verdict,
      rejectReason,
      mode,
      variant: this.cfg.variant,
      tStartMs,
      tPeakEnterMs,
      tPeakExitMs,
      tEndMs,
      ascentMs,
      topHoldMs,
      descentMs,
      totalMs,
      left,
      right,
      bilateralPeakDiffDeg,
      maxTorsoLeanDeltaDeg,
      maxHeadTiltDeltaDeg,
      maxFrameGapMs,
      minCoreVisibility,
      cue,
    };
    this.lastRep = record;
    return record;
  }

  private selectCue(
    mode: SideArmRaiseMode,
    left: ArmRepSummary,
    right: ArmRepSummary,
    bilateralPeakDiffDeg: number | null,
    ascentMs: number,
    descentMs: number
  ): SideArmRaiseCue | null {
    const b = this.baseline!;

    // Priority 1: Shoulder-rise proxy (strongest 3/4 spoken consensus: CCGI, MGH, OrthoIndy)
    // Gated by BOTH minimum threshold AND 3x baseline quiet-stance noise floor.
    const leftRiseThresh = Math.max(
      this.cfg.shoulderRiseMinDeltaNorm,
      (b.leftEarShoulderSigma ?? 0) * this.cfg.shoulderRiseNoiseMultiplier
    );
    const rightRiseThresh = Math.max(
      this.cfg.shoulderRiseMinDeltaNorm,
      (b.rightEarShoulderSigma ?? 0) * this.cfg.shoulderRiseNoiseMultiplier
    );

    const leftShrugged =
      left.active &&
      left.peakShoulderRiseProxyNorm !== null &&
      left.peakShoulderRiseProxyNorm >= leftRiseThresh;
    const rightShrugged =
      right.active &&
      right.peakShoulderRiseProxyNorm !== null &&
      right.peakShoulderRiseProxyNorm >= rightRiseThresh;

    if (leftShrugged || rightShrugged) {
      const side: SideArmRaiseSide | "bilateral" =
        leftShrugged && rightShrugged ? "bilateral" : leftShrugged ? "left" : "right";
      const label = side === "bilateral" ? "Both shoulders" : `Your ${side} shoulder`;
      return {
        code: "shoulder_rise_proxy",
        side,
        message: `${label} rose toward your ear—try keeping your shoulders relaxed down as you lift.`,
        measurementBasis: "frontal_2d_proxy",
        limitationNote:
          "Frontal 2D ear-to-shoulder distance proxy only; does not directly measure scapular kinematics.",
      };
    }

    // Priority 2: Straight-arm elbow cue (East Sussex L3 / band; disabled for CCGI elbow_led variant)
    if (this.cfg.variant === "straight_arm") {
      const leftBent =
        left.active &&
        left.minElbowAngleDeg !== null &&
        left.minElbowAngleDeg < this.cfg.elbowStraightMinDeg;
      const rightBent =
        right.active &&
        right.minElbowAngleDeg !== null &&
        right.minElbowAngleDeg < this.cfg.elbowStraightMinDeg;
      if (leftBent || rightBent) {
        const side: SideArmRaiseSide | "bilateral" =
          leftBent && rightBent ? "bilateral" : leftBent ? "left" : "right";
        const label = side === "bilateral" ? "both arms" : `your ${side} arm`;
        return {
          code: "elbow_bent_straight_arm_variant",
          side,
          message: `Keep ${label} comfortably straight as you raise out to the side.`,
          measurementBasis: "frontal_2d_proxy",
          limitationNote:
            "Projected 2D elbow angle (straight-arm variant only); sensitive to out-of-plane forearm rotation.",
        };
      }
    }

    // Priority 3: Relative fast descent vs. ascent (observational smoothness check; NOT an L2 2s/3s clinical tempo rule)
    if (
      ascentMs >= this.cfg.fastDescentMinAscentMs &&
      descentMs > 0 &&
      descentMs / ascentMs <= this.cfg.fastDescentRatioMax
    ) {
      const side: SideArmRaiseSide | "bilateral" =
        mode === "bilateral" ? "bilateral" : mode === "unilateral_left" ? "left" : "right";
      return {
        code: "fast_descent_relative",
        side,
        message: "Lower smoothly with control—your lowering phase was much faster than your lift.",
        measurementBasis: "timing",
        limitationNote:
          "Relative within-rep timing comparison only; no numeric standing tempo target is prescribed.",
      };
    }

    // Priority 4: Bilateral projected elevation asymmetry (bilateral reps only)
    if (
      mode === "bilateral" &&
      bilateralPeakDiffDeg !== null &&
      bilateralPeakDiffDeg >= this.cfg.bilateralAsymmetryMinDeg
    ) {
      return {
        code: "bilateral_asymmetry",
        side: "bilateral",
        message: "One arm lifted noticeably higher—try raising both arms evenly within a comfortable range.",
        measurementBasis: "frontal_2d_proxy",
        limitationNote:
          "Projected 2D frontal elevation difference only; does not prescribe target height or clinical symmetry.",
      };
    }

    return null;
  }

  private computeEffectiveFps(): number {
    if (this.recentGapsMs.length === 0) return 0;
    const avgGap = mean(this.recentGapsMs);
    return avgGap > 0 ? 1000 / avgGap : 0;
  }

  private makeSnapshot(
    timestampMs: number,
    displayMirrored: boolean,
    confidence: number,
    abstentions: AbstentionReason[],
    live: SideArmRaiseLiveMetrics,
    closedRep: SideArmRaiseRepRecord | null
  ): SideArmRaiseSnapshot {
    const uniqueAbstentions = Array.from(new Set(abstentions));
    const calProgress = this.baseline
      ? 1
      : this.calSamples.length >= 2
        ? clamp(
            (this.calSamples[this.calSamples.length - 1].tMs - this.calSamples[0].tMs) /
              this.cfg.calibrationDurationMs,
            0,
            0.99
          )
        : 0;

    return {
      timestampMs,
      phase: this.phase,
      variant: this.cfg.variant,
      displayMirrored,
      calibrated: this.baseline !== null,
      calibrationProgress: calProgress,
      confidence: clamp(confidence, 0, 1),
      confidenceStatus: uniqueAbstentions.length === 0 ? "ok" : "abstained",
      abstentionReasons: uniqueAbstentions,
      live,
      baseline: this.baseline,
      validRepCount: this.validRepCount,
      lastRep: this.lastRep,
      closedRep,
      cue: closedRep?.cue ?? null,
    };
  }
}
