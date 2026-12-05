import {
  DEFAULT_COACHING_TUNABLES,
  type SquatTrackingTunables,
} from "./coaching-config";
import { OneEuroPoint2D, OneEuroScalar } from "./one-euro";

export interface LandmarkInput {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
  presence?: number;
}

export type SquatPhase =
  | "framing"
  | "calibrating"
  | "standing"
  | "descending"
  | "bottom"
  | "ascending";

export type RepRejectReason =
  | "too_shallow"
  | "did_not_return"
  | "duration_out_of_range"
  | "double_dip"
  | "landmarks_missing"
  | "edge_clipped"
  | "clock_gap"
  | "scale_drift"
  | "person_jump";

export interface StandingBaseline {
  hipY0: number;
  hipX0: number;
  torsoLength0: number;
  shoulderWidth0: number;
  trunkAngleDeg0: number;
  ankleWidth0: number | null;
  hipAnkleOffset0: number | null;
  kasr0: number | null;
  sigmaD: number;
  mdcD: number;
  calibratedAtMs: number;
}

export interface RepRecord {
  rep: number;
  validIndex: number | null;
  tStart: number;
  tBottom: number;
  tEnd: number;
  descentS: number;
  bottomDwellS: number;
  ascentS: number;
  depth: number;
  peakDescentRate: number;
  returnedToStand: boolean;
  minVisibility: number;
  maxFrameGapMs: number;
  maxLoweringGapMs: number;
  fps: number;
  verdict: "valid" | "rejected";
  rejectReason: RepRejectReason | null;
  /** Neutral secondary frontal measures; null when lower-body or yaw gate abstains. */
  peakLateralShift: number | null;
  bottomKasrDelta: number | null;
  peakTrunkTiltDeg: number;
  overlappedCueId: string | null;
}

export interface SquatFrameSnapshot {
  timestampMs: number;
  phase: SquatPhase;
  calibrated: boolean;
  calibrationProgress: number;
  framingIssue: string | null;
  hipDropNorm: number | null;
  descentRateNorm: number | null;
  stillDurationMs: number;
  coreVisibility: number;
  lowerVisibility: number;
  baseline: StandingBaseline | null;
  repStartedThisFrame: boolean;
  closedRep: RepRecord | null;
}

interface RawCalSample {
  tMs: number;
  hipX: number;
  hipY: number;
  torsoLength: number;
  shoulderWidth: number;
  trunkAngleDeg: number;
  ankleWidth: number | null;
  hipAnkleOffset: number | null;
  kasr: number | null;
}

interface SignalSample {
  tMs: number;
  gapMs: number;
  d: number;
  rawD: number;
  rate: number;
  coreMinVis: number;
  coreInMargin: boolean;
  torsoRatio: number;
  hipX: number;
  lateralShift: number | null;
  kasrDelta: number | null;
  trunkTiltDeltaDeg: number;
  dropout: boolean;
  edgeClipped: boolean;
}

interface CandidateRep {
  samples: SignalSample[];
  confirmedStart: boolean;
  aboveStartSinceMs: number;
  belowCloseSinceMs: number | null;
  dropoutAccumMs: number;
  maxDropoutMs: number;
  hadPreOpenDropout: boolean;
  hadEdgeClip: boolean;
  hadPersonJump: boolean;
  peakD: number;
  reachedBottom: boolean;
}

const ACTIVE_INDICES = [11, 12, 23, 24, 25, 26, 27, 28] as const;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function stdDev(values: number[], avg: number): number {
  if (values.length < 2) return 0;
  const variance = values.reduce((acc, v) => acc + (v - avg) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

export function describeRejectReason(reason: RepRejectReason): string {
  switch (reason) {
    case "too_shallow":
      return "too shallow to measure";
    case "did_not_return":
      return "did not return to stand";
    case "duration_out_of_range":
      return "outside timing bounds";
    case "double_dip":
      return "two dips / bounce";
    case "landmarks_missing":
      return "hips or shoulders out of view";
    case "edge_clipped":
      return "close to frame edge";
    case "clock_gap":
      return "frame timing gap";
    case "scale_drift":
      return "distance to camera changed";
    case "person_jump":
      return "pose track jumped";
  }
}

export function isFramingRejectReason(reason: RepRejectReason | null): boolean {
  return (
    reason === "landmarks_missing" ||
    reason === "edge_clipped" ||
    reason === "scale_drift" ||
    reason === "person_jump"
  );
}

export class SquatTracker {
  private readonly filters = new Map<number, OneEuroPoint2D>();
  private readonly rateFilter: OneEuroScalar;
  private baseline: StandingBaseline | null = null;
  private calBuffer: RawCalSample[] = [];
  private preBuffer: SignalSample[] = [];
  private recentHipHistory: Array<{ tMs: number; hipX: number }> = [];
  private candidate: CandidateRep | null = null;

  private lastTimestampMs: number | null = null;
  private lastD: number | null = null;
  private stillDurationMs = 0;
  private scaleDriftDurationMs = 0;
  private repSeq = 0;
  private validSeq = 0;

  constructor(private tunables: SquatTrackingTunables = DEFAULT_COACHING_TUNABLES) {
    for (const idx of ACTIVE_INDICES) {
      this.filters.set(idx, new OneEuroPoint2D(this.tunables.filter));
    }
    this.rateFilter = new OneEuroScalar({
      minCutoffHz: 1.5,
      beta: 0.02,
      dCutoffHz: 1.0,
      resetGapMs: this.tunables.filter.resetGapMs,
    });
  }

  setTunables(next: SquatTrackingTunables): void {
    this.tunables = next;
  }

  getBaseline(): StandingBaseline | null {
    return this.baseline;
  }

  /** Clears session rep counters and baseline (e.g., camera stop or new set). */
  resetAll(): void {
    this.resetCalibration();
    this.repSeq = 0;
    this.validSeq = 0;
  }

  /** Keeps rep numbers in the current set but re-measures quiet standing baseline. */
  resetCalibration(): void {
    this.baseline = null;
    this.calBuffer = [];
    this.preBuffer = [];
    this.recentHipHistory = [];
    this.candidate = null;
    this.lastTimestampMs = null;
    this.lastD = null;
    this.stillDurationMs = 0;
    this.scaleDriftDurationMs = 0;
    this.rateFilter.reset();
    for (const f of this.filters.values()) {
      f.reset();
    }
  }

  /** Discards any open candidate rep when coaching is paused or put on hold. */
  cancelCandidate(): void {
    this.candidate = null;
    this.preBuffer = [];
    this.stillDurationMs = 0;
  }

  processFrame(landmarks: readonly LandmarkInput[] | null, timestampMs: number): SquatFrameSnapshot {
    if (this.lastTimestampMs !== null && timestampMs <= this.lastTimestampMs) {
      return {
        timestampMs: this.lastTimestampMs,
        phase: this.currentPhase(),
        calibrated: this.baseline !== null,
        calibrationProgress: this.calibrationProgress(),
        framingIssue: null,
        hipDropNorm: this.lastD,
        descentRateNorm: 0,
        stillDurationMs: this.stillDurationMs,
        coreVisibility: 0,
        lowerVisibility: 0,
        baseline: this.baseline,
        repStartedThisFrame: false,
        closedRep: null,
      };
    }

    const gapMs = this.lastTimestampMs === null ? 0 : timestampMs - this.lastTimestampMs;
    this.lastTimestampMs = timestampMs;

    const extracted = this.extractGeometry(landmarks, timestampMs);

    if (!this.baseline) {
      return this.stepCalibration(extracted, timestampMs, gapMs);
    }

    return this.stepTracking(extracted, timestampMs, gapMs);
  }

  private currentPhase(): SquatPhase {
    if (!this.baseline) {
      return this.calBuffer.length > 0 ? "calibrating" : "framing";
    }
    if (!this.candidate || !this.candidate.confirmedStart) {
      return "standing";
    }
    if (this.candidate.reachedBottom) {
      const latest = this.candidate.samples[this.candidate.samples.length - 1];
      if (latest && latest.d >= this.tunables.segmentation.bottomBandRatio * this.candidate.peakD) {
        return "bottom";
      }
      return "ascending";
    }
    return "descending";
  }

  private calibrationProgress(): number {
    if (this.baseline) return 1;
    if (this.calBuffer.length < 2) return 0;
    const spanMs = this.calBuffer[this.calBuffer.length - 1]!.tMs - this.calBuffer[0]!.tMs;
    return Math.min(1, Math.max(0, spanMs / this.tunables.calibration.windowMs));
  }

  private extractGeometry(landmarks: readonly LandmarkInput[] | null, timestampMs: number) {
    if (!landmarks || landmarks.length < 29) {
      for (const f of this.filters.values()) f.reset();
      return null;
    }

    const visOf = (idx: number) => {
      const lm = landmarks[idx];
      if (!lm) return 0;
      const v = lm.visibility ?? 0;
      const p = lm.presence ?? v;
      return Math.min(v, p);
    };

    const coreMinVis = Math.min(visOf(11), visOf(12), visOf(23), visOf(24));
    const lowerMinVis = Math.min(visOf(25), visOf(26), visOf(27), visOf(28));

    const pts = new Map<number, { x: number; y: number }>();
    for (const idx of ACTIVE_INDICES) {
      const lm = landmarks[idx];
      const f = this.filters.get(idx)!;
      if (!lm || visOf(idx) < 0.45) {
        f.reset();
        if (lm) pts.set(idx, { x: lm.x, y: lm.y });
      } else {
        pts.set(idx, f.filter(lm.x, lm.y, timestampMs));
      }
    }

    const l11 = pts.get(11);
    const r12 = pts.get(12);
    const l23 = pts.get(23);
    const r24 = pts.get(24);
    if (!l11 || !r12 || !l23 || !r24) return null;

    const { edgeMarginX, edgeMarginY } = this.tunables.gates;
    const inMargin = (p: { x: number; y: number }) =>
      p.x >= edgeMarginX &&
      p.x <= 1 - edgeMarginX &&
      p.y >= edgeMarginY &&
      p.y <= 1 - edgeMarginY;

    const coreInMargin = inMargin(l11) && inMargin(r12) && inMargin(l23) && inMargin(r24);

    const shoulderMid = { x: (l11.x + r12.x) / 2, y: (l11.y + r12.y) / 2 };
    const hipMid = { x: (l23.x + r24.x) / 2, y: (l23.y + r24.y) / 2 };
    const rawHipMidX = ((landmarks[23]?.x ?? l23.x) + (landmarks[24]?.x ?? r24.x)) / 2;
    const rawHipMidY = ((landmarks[23]?.y ?? l23.y) + (landmarks[24]?.y ?? r24.y)) / 2;
    const torsoLength = Math.hypot(shoulderMid.x - hipMid.x, shoulderMid.y - hipMid.y);
    const shoulderWidth = Math.hypot(l11.x - r12.x, l11.y - r12.y);
    const trunkAngleDeg =
      Math.atan2(shoulderMid.x - hipMid.x, Math.max(1e-4, hipMid.y - shoulderMid.y)) * (180 / Math.PI);

    let ankleWidth: number | null = null;
    let hipAnkleOffset: number | null = null;
    let kasr: number | null = null;

    const l25 = pts.get(25);
    const r26 = pts.get(26);
    const l27 = pts.get(27);
    const r28 = pts.get(28);
    if (
      lowerMinVis >= this.tunables.gates.minLowerVisibility &&
      l25 &&
      r26 &&
      l27 &&
      r28 &&
      inMargin(l25) &&
      inMargin(r26) &&
      inMargin(l27) &&
      inMargin(r28)
    ) {
      const span = Math.abs(l27.x - r28.x);
      if (span >= 0.035) {
        ankleWidth = span;
        const ankleMidX = (l27.x + r28.x) / 2;
        hipAnkleOffset = (hipMid.x - ankleMidX) / span;
        kasr = Math.abs(l25.x - r26.x) / span;
      }
    }

    return {
      coreMinVis,
      lowerMinVis,
      coreInMargin,
      shoulderMid,
      hipMid,
      rawHipMidX,
      rawHipMidY,
      torsoLength,
      shoulderWidth,
      trunkAngleDeg,
      ankleWidth,
      hipAnkleOffset,
      kasr,
    };
  }

  private framingDiagnostic(extracted: ReturnType<SquatTracker["extractGeometry"]>): string | null {
    if (!extracted) {
      return "Step into view so your shoulders and hips are visible.";
    }
    if (extracted.coreMinVis < this.tunables.gates.minCoreVisibility) {
      return "Step back slightly so shoulders and hips stay unobstructed.";
    }
    if (!extracted.coreInMargin) {
      return "Center yourself in the frame with room above your head and below your hips.";
    }
    if (extracted.torsoLength < this.tunables.calibration.minTorsoLength) {
      return "Move slightly closer so your upper body and hips read clearly.";
    }
    if (extracted.shoulderWidth / extracted.torsoLength < this.tunables.calibration.minShoulderToTorsoRatio) {
      return "Face the camera squarely to calibrate front-view tracking.";
    }
    return null;
  }

  private stepCalibration(
    extracted: ReturnType<SquatTracker["extractGeometry"]>,
    timestampMs: number,
    gapMs: number,
  ): SquatFrameSnapshot {
    const issue = this.framingDiagnostic(extracted);
    if (issue || !extracted) {
      this.calBuffer = [];
      return {
        timestampMs,
        phase: "framing",
        calibrated: false,
        calibrationProgress: 0,
        framingIssue: issue,
        hipDropNorm: null,
        descentRateNorm: null,
        stillDurationMs: 0,
        coreVisibility: extracted?.coreMinVis ?? 0,
        lowerVisibility: extracted?.lowerMinVis ?? 0,
        baseline: null,
        repStartedThisFrame: false,
        closedRep: null,
      };
    }

    if (gapMs > this.tunables.calibration.maxGapMs) {
      this.calBuffer = [];
    }

    this.calBuffer.push({
      tMs: timestampMs,
      hipX: extracted.hipMid.x,
      hipY: extracted.hipMid.y,
      torsoLength: extracted.torsoLength,
      shoulderWidth: extracted.shoulderWidth,
      trunkAngleDeg: extracted.trunkAngleDeg,
      ankleWidth: extracted.ankleWidth,
      hipAnkleOffset: extracted.hipAnkleOffset,
      kasr: extracted.kasr,
    });

    const cutoffMs = timestampMs - this.tunables.calibration.windowMs - 300;
    while (this.calBuffer.length > 0 && this.calBuffer[0]!.tMs < cutoffMs) {
      this.calBuffer.shift();
    }

    // Trim leading movement so calibration settles smoothly once the user stands still.
    while (this.calBuffer.length > 2) {
      const torsoMean = mean(this.calBuffer.map((s) => s.torsoLength));
      const ys = this.calBuffer.map((s) => s.hipY);
      const xs = this.calBuffer.map((s) => s.hipX);
      const ySpanNorm = (Math.max(...ys) - Math.min(...ys)) / Math.max(0.05, torsoMean);
      const xSpan = Math.max(...xs) - Math.min(...xs);
      if (
        ySpanNorm <= this.tunables.calibration.maxHipSpanNorm &&
        xSpan <= this.tunables.calibration.maxHipJumpX
      ) {
        break;
      }
      this.calBuffer.shift();
    }

    const spanMs =
      this.calBuffer.length >= 2
        ? this.calBuffer[this.calBuffer.length - 1]!.tMs - this.calBuffer[0]!.tMs
        : 0;

    if (
      spanMs >= this.tunables.calibration.windowMs &&
      this.calBuffer.length >= this.tunables.calibration.minSamples
    ) {
      const hipY0 = mean(this.calBuffer.map((s) => s.hipY));
      const hipX0 = mean(this.calBuffer.map((s) => s.hipX));
      const torsoLength0 = mean(this.calBuffer.map((s) => s.torsoLength));
      const shoulderWidth0 = mean(this.calBuffer.map((s) => s.shoulderWidth));
      const trunkAngleDeg0 = mean(this.calBuffer.map((s) => s.trunkAngleDeg));

      const dSeries = this.calBuffer.map((s) => (s.hipY - hipY0) / torsoLength0);
      const rawSigma = stdDev(dSeries, 0);
      const sigmaD = Math.max(this.tunables.calibration.sigmaFloor, rawSigma);

      const ankleSamples = this.calBuffer.filter(
        (s): s is RawCalSample & { ankleWidth: number; hipAnkleOffset: number; kasr: number } =>
          s.ankleWidth !== null && s.hipAnkleOffset !== null && s.kasr !== null,
      );
      const hasReliableLower = ankleSamples.length >= Math.ceil(this.calBuffer.length * 0.8);

      this.baseline = {
        hipY0,
        hipX0,
        torsoLength0,
        shoulderWidth0,
        trunkAngleDeg0,
        ankleWidth0: hasReliableLower ? mean(ankleSamples.map((s) => s.ankleWidth)) : null,
        hipAnkleOffset0: hasReliableLower ? mean(ankleSamples.map((s) => s.hipAnkleOffset)) : null,
        kasr0: hasReliableLower ? mean(ankleSamples.map((s) => s.kasr)) : null,
        sigmaD,
        mdcD: 2.77 * sigmaD,
        calibratedAtMs: timestampMs,
      };
      this.calBuffer = [];
      this.lastD = 0;
      this.stillDurationMs = 0;

      return {
        timestampMs,
        phase: "standing",
        calibrated: true,
        calibrationProgress: 1,
        framingIssue: null,
        hipDropNorm: 0,
        descentRateNorm: 0,
        stillDurationMs: 0,
        coreVisibility: extracted.coreMinVis,
        lowerVisibility: extracted.lowerMinVis,
        baseline: this.baseline,
        repStartedThisFrame: false,
        closedRep: null,
      };
    }

    return {
      timestampMs,
      phase: "calibrating",
      calibrated: false,
      calibrationProgress: Math.min(1, spanMs / this.tunables.calibration.windowMs),
      framingIssue: null,
      hipDropNorm: null,
      descentRateNorm: null,
      stillDurationMs: 0,
      coreVisibility: extracted.coreMinVis,
      lowerVisibility: extracted.lowerMinVis,
      baseline: null,
      repStartedThisFrame: false,
      closedRep: null,
    };
  }

  private closeThreshold(): number {
    if (!this.baseline) return this.tunables.segmentation.closeFloorNorm;
    return Math.min(
      this.tunables.segmentation.closeCapNorm,
      Math.max(this.tunables.segmentation.closeFloorNorm, this.baseline.mdcD),
    );
  }

  private stepTracking(
    extracted: ReturnType<SquatTracker["extractGeometry"]>,
    timestampMs: number,
    gapMs: number,
  ): SquatFrameSnapshot {
    const base = this.baseline!;
    const closeThresh = this.closeThreshold();
    let repStartedThisFrame = false;
    let closedRep: RepRecord | null = null;

    if (!extracted) {
      this.stillDurationMs = 0;
      this.rateFilter.reset();
      if (this.candidate) {
        const prevD = this.lastD ?? 0;
        const dropoutSample: SignalSample = {
          tMs: timestampMs,
          gapMs,
          d: prevD,
          rawD: prevD,
          rate: 0,
          coreMinVis: 0,
          coreInMargin: false,
          torsoRatio: 1,
          hipX: base.hipX0,
          lateralShift: null,
          kasrDelta: null,
          trunkTiltDeltaDeg: 0,
          dropout: true,
          edgeClipped: false,
        };
        this.candidate.samples.push(dropoutSample);
        this.candidate.dropoutAccumMs += gapMs;
        this.candidate.maxDropoutMs = Math.max(this.candidate.maxDropoutMs, this.candidate.dropoutAccumMs);

        const openSpanMs = timestampMs - this.candidate.samples[0]!.tMs;
        if (
          this.candidate.confirmedStart &&
          (this.candidate.dropoutAccumMs > 600 || openSpanMs > this.tunables.segmentation.maxRepDurationS * 1000)
        ) {
          closedRep = this.finalizeCandidate(this.candidate, false, "landmarks_missing");
          this.candidate = null;
        } else if (!this.candidate.confirmedStart) {
          this.candidate = null;
        }
      }
      return {
        timestampMs,
        phase: this.candidate?.confirmedStart ? this.currentPhase() : "framing",
        calibrated: true,
        calibrationProgress: 1,
        framingIssue: "Step back into view so your shoulders and hips stay visible.",
        hipDropNorm: this.lastD,
        descentRateNorm: null,
        stillDurationMs: 0,
        coreVisibility: 0,
        lowerVisibility: 0,
        baseline: base,
        repStartedThisFrame: false,
        closedRep,
      };
    }

    const d = (extracted.hipMid.y - base.hipY0) / base.torsoLength0;
    const rawD = (extracted.rawHipMidY - base.hipY0) / base.torsoLength0;
    const rawRate = this.lastD !== null && gapMs > 0 && gapMs <= 250 ? (d - this.lastD) / (gapMs / 1000) : 0;
    const rate = this.rateFilter.filter(rawRate, timestampMs);
    this.lastD = d;

    const yawOk =
      extracted.shoulderWidth >= base.shoulderWidth0 * (1 - this.tunables.gates.maxYawWidthDropRatio);
    const lateralShift =
      yawOk && extracted.hipAnkleOffset !== null && base.hipAnkleOffset0 !== null
        ? extracted.hipAnkleOffset - base.hipAnkleOffset0
        : null;
    const kasrDelta =
      yawOk && extracted.kasr !== null && base.kasr0 !== null ? extracted.kasr - base.kasr0 : null;
    const trunkTiltDeltaDeg = extracted.trunkAngleDeg - base.trunkAngleDeg0;
    const torsoRatio = extracted.torsoLength / base.torsoLength0;

    // Detect bystander takeover / sudden horizontal jump within 100 ms using raw (unsmoothed) hip X.
    this.recentHipHistory.push({ tMs: timestampMs, hipX: extracted.rawHipMidX });
    const jumpWindowStart = timestampMs - this.tunables.gates.hipJumpWindowMs;
    while (this.recentHipHistory.length > 0 && this.recentHipHistory[0]!.tMs < jumpWindowStart) {
      this.recentHipHistory.shift();
    }
    const minRecentX = Math.min(...this.recentHipHistory.map((h) => h.hipX));
    const maxRecentX = Math.max(...this.recentHipHistory.map((h) => h.hipX));
    const jumped = maxRecentX - minRecentX > this.tunables.gates.maxHipJumpX;

    const lowVis = extracted.coreMinVis < this.tunables.gates.minCoreVisibility;
    const edgeClipped = !extracted.coreInMargin;

    const sample: SignalSample = {
      tMs: timestampMs,
      gapMs,
      d,
      rawD,
      rate,
      coreMinVis: extracted.coreMinVis,
      coreInMargin: extracted.coreInMargin,
      torsoRatio,
      hipX: extracted.hipMid.x,
      lateralShift,
      kasrDelta,
      trunkTiltDeltaDeg,
      dropout: lowVis || edgeClipped,
      edgeClipped,
    };

    // Update stillness tracker when outside a confirmed rep.
    if (
      !this.candidate?.confirmedStart &&
      !lowVis &&
      !edgeClipped &&
      !jumped &&
      Math.abs(d) <= closeThresh &&
      Math.abs(rate) <= this.tunables.segmentation.stillnessVelocityMax
    ) {
      this.stillDurationMs += gapMs;
    } else if (this.candidate?.confirmedStart || Math.abs(d) > closeThresh || lowVis || edgeClipped) {
      this.stillDurationMs = 0;
    }

    // Automatic scale-drift recalibration when standing upright after stepping closer/farther.
    if (
      !this.candidate &&
      !lowVis &&
      !edgeClipped &&
      Math.abs(torsoRatio - 1) > this.tunables.gates.maxScaleDriftRatio &&
      Math.abs(rate) <= this.tunables.segmentation.stillnessVelocityMax
    ) {
      this.scaleDriftDurationMs += gapMs;
      if (this.scaleDriftDurationMs >= this.tunables.gates.scaleRecalibrateHoldMs) {
        this.resetCalibration();
        return {
          timestampMs,
          phase: "calibrating",
          calibrated: false,
          calibrationProgress: 0,
          framingIssue: "Distance changed — hold still briefly to recalibrate.",
          hipDropNorm: null,
          descentRateNorm: null,
          stillDurationMs: 0,
          coreVisibility: extracted.coreMinVis,
          lowerVisibility: extracted.lowerMinVis,
          baseline: null,
          repStartedThisFrame: false,
          closedRep: null,
        };
      }
    } else {
      this.scaleDriftDurationMs = 0;
    }

    if (!this.candidate) {
      this.preBuffer.push(sample);
      const preCutoff = timestampMs - 1150;
      while (this.preBuffer.length > 0 && this.preBuffer[0]!.tMs < preCutoff) {
        this.preBuffer.shift();
      }

      if (d >= this.tunables.segmentation.startThresholdNorm && !lowVis && !edgeClipped && !jumped) {
        const onsetSamples = this.selectPreBufferOnset(this.preBuffer, closeThresh);
        const recentDropout = this.preBuffer.some(
          (s) => timestampMs - s.tMs <= 400 && s.dropout,
        );
        this.candidate = {
          samples: onsetSamples,
          confirmedStart: false,
          aboveStartSinceMs: timestampMs,
          belowCloseSinceMs: null,
          dropoutAccumMs: 0,
          maxDropoutMs: 0,
          hadPreOpenDropout: recentDropout && d >= 0.065,
          hadEdgeClip: false,
          hadPersonJump: false,
          peakD: d,
          reachedBottom: false,
        };
      }
    } else {
      const cand = this.candidate;
      cand.samples.push(sample);
      if (edgeClipped) cand.hadEdgeClip = true;
      if (jumped) cand.hadPersonJump = true;

      if (sample.dropout) {
        cand.dropoutAccumMs += gapMs;
        cand.maxDropoutMs = Math.max(cand.maxDropoutMs, cand.dropoutAccumMs);
      } else {
        cand.dropoutAccumMs = 0;
      }

      if (d > cand.peakD) {
        cand.peakD = d;
      }
      if (cand.peakD >= 0.06 && (rate <= 0.02 || d < cand.peakD * 0.94)) {
        cand.reachedBottom = true;
      }

      if (!cand.confirmedStart) {
        if (d < this.tunables.segmentation.startThresholdNorm) {
          // Sub-100ms jitter excursion; discard silently without logging a rep.
          this.candidate = null;
        } else if (timestampMs - cand.aboveStartSinceMs >= this.tunables.segmentation.startHoldMs) {
          cand.confirmedStart = true;
          this.stillDurationMs = 0;
          repStartedThisFrame = true;
        }
      } else {
        const elapsedSinceStartMs = timestampMs - cand.samples[0]!.tMs;
        if (elapsedSinceStartMs > this.tunables.segmentation.maxRepDurationS * 1000) {
          closedRep = this.finalizeCandidate(cand, false, "did_not_return");
          this.candidate = null;
          this.preBuffer = [];
          if (Math.abs(d) > 0.06) {
            // User stayed seated or moved away; recalibrate once they stand again.
            this.resetCalibration();
          }
        } else if (d <= closeThresh && !sample.dropout) {
          cand.belowCloseSinceMs ??= timestampMs;
          if (timestampMs - cand.belowCloseSinceMs >= this.tunables.segmentation.closeHoldMs) {
            closedRep = this.finalizeCandidate(cand, true, null);
            this.candidate = null;
            this.preBuffer = [sample];
            this.stillDurationMs = timestampMs - cand.belowCloseSinceMs;
          }
        } else {
          cand.belowCloseSinceMs = null;
        }
      }
    }

    const framingIssue = lowVis
      ? "Keep shoulders and hips clearly visible."
      : edgeClipped
        ? "Step back slightly from the frame edge."
        : null;

    return {
      timestampMs,
      phase: this.currentPhase(),
      calibrated: this.baseline !== null,
      calibrationProgress: this.baseline ? 1 : 0,
      framingIssue,
      hipDropNorm: d,
      descentRateNorm: rate,
      stillDurationMs: this.stillDurationMs,
      coreVisibility: extracted.coreMinVis,
      lowerVisibility: extracted.lowerMinVis,
      baseline: this.baseline,
      repStartedThisFrame,
      closedRep,
    };
  }

  /**
   * Walks backward in the short pre-buffer from the threshold crossing to capture
   * true movement onset on smooth human minimum-jerk/cosine trajectories without
   * pulling in earlier stationary standing frames.
   */
  private selectPreBufferOnset(preBuffer: SignalSample[], closeThresh: number): SignalSample[] {
    if (preBuffer.length === 0) return [];
    let startIdx = preBuffer.length - 1;
    const latestT = preBuffer[preBuffer.length - 1]!.tMs;
    const quietD = Math.min(0.005, closeThresh * 0.25);

    while (startIdx > 0) {
      const prev = preBuffer[startIdx - 1]!;
      const curr = preBuffer[startIdx]!;
      if (latestT - prev.tMs > 980) break;
      if (curr.gapMs > this.tunables.gates.maxLoweringGapMs) break;
      if (prev.dropout) break;
      if (curr.d - prev.d < 0.0003 && curr.rate < 0.006) {
        break;
      }
      if (prev.d > curr.d + 0.003) break;
      startIdx -= 1;
    }
    return preBuffer.slice(startIdx);
  }

  private finalizeCandidate(
    cand: CandidateRep,
    returnedToStand: boolean,
    forcedReason: RepRejectReason | null,
  ): RepRecord {
    this.repSeq += 1;
    const base = this.baseline!;

    // Trim trailing close-hold samples after the initial return to stand so
    // ascentS reflects actual return movement rather than the 200ms confirmation hold.
    let endIdx = cand.samples.length - 1;
    if (returnedToStand && cand.belowCloseSinceMs !== null) {
      const idx = cand.samples.findIndex(
        (s, i) => i > 0 && s.tMs >= cand.belowCloseSinceMs!,
      );
      if (idx > 0) endIdx = idx;
    }

    const repSamples = cand.samples.slice(0, endIdx + 1);
    const first = repSamples[0]!;
    const last = repSamples[repSamples.length - 1]!;

    let peakIdx = 0;
    let depth = 0;
    for (let i = 0; i < repSamples.length; i += 1) {
      if (repSamples[i]!.d > depth) {
        depth = repSamples[i]!.d;
        peakIdx = i;
      }
    }

    // Bottom plateau around peak depth (d >= bottomBandRatio * depth and near-zero vertical speed).
    const bottomFloor = Math.max(0.04, depth * this.tunables.segmentation.bottomBandRatio);
    let bottomStartIdx = peakIdx;
    while (
      bottomStartIdx > 0 &&
      repSamples[bottomStartIdx - 1]!.d >= bottomFloor &&
      Math.abs(repSamples[bottomStartIdx - 1]!.rate) <= 0.015
    ) {
      bottomStartIdx -= 1;
    }
    let bottomEndIdx = peakIdx;
    while (
      bottomEndIdx < repSamples.length - 1 &&
      repSamples[bottomEndIdx + 1]!.d >= bottomFloor &&
      Math.abs(repSamples[bottomEndIdx + 1]!.rate) <= 0.015
    ) {
      bottomEndIdx += 1;
    }

    const tStartMs = first.tMs;
    const tBottomStartMs = repSamples[bottomStartIdx]!.tMs;
    const tBottomEndMs = repSamples[bottomEndIdx]!.tMs;
    const tEndMs = last.tMs;

    const totalS = Math.max(0.01, (tEndMs - tStartMs) / 1000);
    const descentS = Math.max(0, (tBottomStartMs - tStartMs) / 1000);
    const bottomDwellS = Math.max(0, (tBottomEndMs - tBottomStartMs) / 1000);
    const ascentS = Math.max(0, (tEndMs - tBottomEndMs) / 1000);

    let peakDescentRate = 0;
    let maxLoweringGapMs = first.d > this.closeThreshold() ? first.gapMs : 0;
    for (let i = 1; i <= peakIdx; i += 1) {
      peakDescentRate = Math.max(peakDescentRate, repSamples[i]!.rate);
      maxLoweringGapMs = Math.max(maxLoweringGapMs, repSamples[i]!.gapMs);
    }

    let maxFrameGapMs = maxLoweringGapMs;
    let minVisibility = 1;
    for (let i = 0; i < repSamples.length; i += 1) {
      if (i > 0) maxFrameGapMs = Math.max(maxFrameGapMs, repSamples[i]!.gapMs);
      minVisibility = Math.min(minVisibility, repSamples[i]!.coreMinVis);
    }

    const fps = repSamples.length > 1 ? (repSamples.length - 1) / totalS : 0;

    // Secondary trustworthy frontal measures (abstained if lower-body landmarks were unavailable).
    const validShifts = repSamples
      .map((s) => s.lateralShift)
      .filter((v): v is number => v !== null);
    const peakLateralShift =
      validShifts.length >= Math.ceil(repSamples.length * 0.6)
        ? validShifts.reduce((best, cur) => (Math.abs(cur) > Math.abs(best) ? cur : best), 0)
        : null;

    const bottomSlice = repSamples.slice(Math.max(0, peakIdx - 2), Math.min(repSamples.length, peakIdx + 3));
    const bottomKasrs = bottomSlice.map((s) => s.kasrDelta).filter((v): v is number => v !== null);
    const bottomKasrDelta = bottomKasrs.length > 0 ? mean(bottomKasrs) : null;

    const peakTrunkTiltDeg = repSamples.reduce(
      (best, s) => (Math.abs(s.trunkTiltDeltaDeg) > Math.abs(best) ? s.trunkTiltDeltaDeg : best),
      0,
    );

    const minDepthRequired = Math.max(
      this.tunables.segmentation.minDepthNorm,
      this.tunables.segmentation.minDepthSigmaMultiple * base.sigmaD,
    );

    const startScaleBad = Math.abs(first.torsoRatio - 1) > this.tunables.gates.maxScaleDriftRatio;
    const endScaleBad =
      returnedToStand && Math.abs(last.torsoRatio - 1) > this.tunables.gates.maxScaleDriftRatio;

    const hasDoubleDip = this.detectSecondaryDip(repSamples, depth);

    let rejectReason: RepRejectReason | null = forcedReason;
    if (!rejectReason) {
      if (cand.hadPersonJump) {
        rejectReason = "person_jump";
      } else if (
        cand.hadPreOpenDropout ||
        cand.maxDropoutMs > this.tunables.gates.maxDropoutMs ||
        minVisibility < this.tunables.gates.minCoreVisibility
      ) {
        rejectReason = cand.hadEdgeClip ? "edge_clipped" : "landmarks_missing";
      } else if (cand.hadEdgeClip) {
        rejectReason = "edge_clipped";
      } else if (startScaleBad || endScaleBad) {
        rejectReason = "scale_drift";
      } else if (
        maxLoweringGapMs > this.tunables.gates.maxLoweringGapMs ||
        maxFrameGapMs > this.tunables.gates.maxRepGapMs ||
        fps < this.tunables.gates.minRepFps
      ) {
        rejectReason = "clock_gap";
      } else if (!returnedToStand) {
        rejectReason = "did_not_return";
      } else if (depth < minDepthRequired) {
        rejectReason = "too_shallow";
      } else if (
        totalS < this.tunables.segmentation.minRepDurationS ||
        totalS > this.tunables.segmentation.maxRepDurationS
      ) {
        rejectReason = "duration_out_of_range";
      } else if (hasDoubleDip) {
        rejectReason = "double_dip";
      }
    }

    const verdict = rejectReason === null ? "valid" : "rejected";
    const validIndex = verdict === "valid" ? (this.validSeq += 1) : null;

    return {
      rep: this.repSeq,
      validIndex,
      tStart: round2(tStartMs / 1000),
      tBottom: round2(tBottomStartMs / 1000),
      tEnd: round2(tEndMs / 1000),
      descentS: round2(descentS),
      bottomDwellS: round2(bottomDwellS),
      ascentS: round2(ascentS),
      depth: round3(depth),
      peakDescentRate: round2(peakDescentRate),
      returnedToStand,
      minVisibility: round2(minVisibility),
      maxFrameGapMs: Math.round(maxFrameGapMs),
      maxLoweringGapMs: Math.round(maxLoweringGapMs),
      fps: round2(fps),
      verdict,
      rejectReason,
      peakLateralShift: peakLateralShift !== null ? round3(peakLateralShift) : null,
      bottomKasrDelta: bottomKasrDelta !== null ? round3(bottomKasrDelta) : null,
      peakTrunkTiltDeg: round2(peakTrunkTiltDeg),
      overlappedCueId: null,
    };
  }

  /**
   * Checks valley prominence between two sub-peaks inside a candidate rep.
   * Rejects bouncing / two dips counted as one when secondary dip exceeds 30% of depth.
   */
  private detectSecondaryDip(samples: SignalSample[], depth: number): boolean {
    if (samples.length < 5 || depth <= 0) return false;
    const n = samples.length;
    // Use 3-sample median of rawD so 1-frame spikes are ignored while fast bounces aren't over-smoothed.
    const series = samples.map((s, i) => {
      const a = samples[Math.max(0, i - 1)]!.rawD;
      const b = s.rawD;
      const c = samples[Math.min(n - 1, i + 1)]!.rawD;
      return a + b + c - Math.min(a, b, c) - Math.max(a, b, c);
    });
    const seriesPeak = Math.max(depth, ...series);
    const leftMax = new Array<number>(n);
    const rightMax = new Array<number>(n);

    leftMax[0] = series[0]!;
    for (let i = 1; i < n; i += 1) {
      leftMax[i] = Math.max(leftMax[i - 1]!, series[i]!);
    }
    rightMax[n - 1] = series[n - 1]!;
    for (let i = n - 2; i >= 0; i -= 1) {
      rightMax[i] = Math.max(rightMax[i + 1]!, series[i]!);
    }

    const limit = this.tunables.segmentation.maxSecondaryDipRatio * seriesPeak;
    for (let k = 1; k < n - 1; k += 1) {
      const prominence = Math.min(leftMax[k]! - series[k]!, rightMax[k]! - series[k]!);
      if (prominence > limit) {
        return true;
      }
    }
    return false;
  }
}
