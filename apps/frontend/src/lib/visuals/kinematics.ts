import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import type { ExerciseId } from "./preferences";

export interface Point2D {
  x: number;
  y: number;
  visibility: number;
}

export interface PersonalBaseline {
  torsoLength: number;
  hipY: number;
  shoulderY: number;
  ankleWidth: number;
  lateralOffset: number;
  leftEarShoulderGap: number;
  rightEarShoulderGap: number;
  kasr: number;
  capturedAtMs: number;
}

export interface MovementVisualFrame {
  hasPose: boolean;
  framingReady: boolean;
  framingHint: string | null;
  calibrated: boolean;
  calibrationProgress: number;

  // Smoothed key joints in normalized [0..1] image coordinates
  leftEar: Point2D | null;
  rightEar: Point2D | null;
  leftShoulder: Point2D | null;
  rightShoulder: Point2D | null;
  leftElbow: Point2D | null;
  rightElbow: Point2D | null;
  leftWrist: Point2D | null;
  rightWrist: Point2D | null;
  leftHip: Point2D | null;
  rightHip: Point2D | null;
  leftKnee: Point2D | null;
  rightKnee: Point2D | null;
  leftAnkle: Point2D | null;
  rightAnkle: Point2D | null;

  torsoLength: number;

  // Mini-squat practice target metrics (illustrative / target comparison only)
  hipDropNorm: number;
  targetHipDropNorm: number;
  squatProgress: number;
  lateralOffsetNorm: number;
  lateralCentered: boolean;
  kneeInwardDrift: boolean;

  // Side arm raise practice target metrics (illustrative / target comparison only)
  leftAbductionDeg: number;
  rightAbductionDeg: number;
  peakAbductionDeg: number;
  targetAbductionDeg: number;
  armRaiseProgress: number;
  leftShrugDelta: number;
  rightShrugDelta: number;
  isShrugging: boolean;
  trunkTiltDeg: number;
  shoulderCeilingY: number | null;
}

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
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const;

const TRACKED_INDICES = Object.values(IDX);
const MIN_VISIBILITY = 0.55;
const TARGET_HIP_DROP_NORM = 0.2;
const TARGET_ABDUCTION_DEG = 85;
const CALIBRATION_HOLD_MS = 650;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const hypot = (dx: number, dy: number) => Math.hypot(dx, dy);

function emptyFrame(): MovementVisualFrame {
  return {
    hasPose: false,
    framingReady: false,
    framingHint: null,
    calibrated: false,
    calibrationProgress: 0,
    leftEar: null,
    rightEar: null,
    leftShoulder: null,
    rightShoulder: null,
    leftElbow: null,
    rightElbow: null,
    leftWrist: null,
    rightWrist: null,
    leftHip: null,
    rightHip: null,
    leftKnee: null,
    rightKnee: null,
    leftAnkle: null,
    rightAnkle: null,
    torsoLength: 0.25,
    hipDropNorm: 0,
    targetHipDropNorm: TARGET_HIP_DROP_NORM,
    squatProgress: 0,
    lateralOffsetNorm: 0,
    lateralCentered: true,
    kneeInwardDrift: false,
    leftAbductionDeg: 0,
    rightAbductionDeg: 0,
    peakAbductionDeg: 0,
    targetAbductionDeg: TARGET_ABDUCTION_DEG,
    armRaiseProgress: 0,
    leftShrugDelta: 0,
    rightShrugDelta: 0,
    isShrugging: false,
    trunkTiltDeg: 0,
    shoulderCeilingY: null,
  };
}

function abductionDegrees(
  shoulder: Point2D,
  distal: Point2D,
  torsoDownX: number,
  torsoDownY: number,
): number {
  const armX = distal.x - shoulder.x;
  const armY = distal.y - shoulder.y;
  const armLen = hypot(armX, armY);
  const torsoLen = hypot(torsoDownX, torsoDownY);
  if (armLen < 1e-4 || torsoLen < 1e-4) return 0;
  const dot = clamp((armX * torsoDownX + armY * torsoDownY) / (armLen * torsoLen), -1, 1);
  return (Math.acos(dot) * 180) / Math.PI;
}

export interface KinematicsAnalyzer {
  update: (landmarks: NormalizedLandmark[] | null, exercise: ExerciseId, nowMs?: number) => MovementVisualFrame;
  recalibrate: () => void;
  reset: () => void;
  hasBaseline: () => boolean;
}

/**
 * Pure read-only kinematic helper for visual overlays and illustrative muscle highlights.
 * Never mutates incoming MediaPipe landmarks or interferes with rep counting / voice logic.
 */
export function createKinematicsAnalyzer(): KinematicsAnalyzer {
  const smoothed = new Map<number, Point2D>();
  let baseline: PersonalBaseline | null = null;
  let calmStartMs: number | null = null;
  let prevHipY: number | null = null;
  let lastFrameMs = 0;

  // Accumulators for steady standing baseline capture
  let accumCount = 0;
  let accumTorso = 0;
  let accumHipY = 0;
  let accumShoulderY = 0;
  let accumAnkleWidth = 0;
  let accumLateral = 0;
  let accumLeftGap = 0;
  let accumRightGap = 0;
  let accumKasr = 0;

  function clearAccum() {
    calmStartMs = null;
    accumCount = 0;
    accumTorso = 0;
    accumHipY = 0;
    accumShoulderY = 0;
    accumAnkleWidth = 0;
    accumLateral = 0;
    accumLeftGap = 0;
    accumRightGap = 0;
    accumKasr = 0;
  }

  function recalibrate() {
    baseline = null;
    clearAccum();
  }

  function reset() {
    smoothed.clear();
    baseline = null;
    prevHipY = null;
    lastFrameMs = 0;
    clearAccum();
  }

  function smoothLandmark(landmarks: NormalizedLandmark[], idx: number, alpha: number): Point2D | null {
    const raw = landmarks[idx];
    if (!raw) return null;
    const vis = raw.visibility ?? 0;
    const prev = smoothed.get(idx);
    if (!prev) {
      const init = { x: raw.x, y: raw.y, visibility: vis };
      smoothed.set(idx, init);
      return init;
    }
    // Adaptive smoothing: faster response when moving quickly, steadier when still
    const move = hypot(raw.x - prev.x, raw.y - prev.y);
    const adaptiveAlpha = clamp(alpha + move * 4.5, 0.24, 0.78);
    const next: Point2D = {
      x: prev.x + (raw.x - prev.x) * adaptiveAlpha,
      y: prev.y + (raw.y - prev.y) * adaptiveAlpha,
      visibility: prev.visibility + (vis - prev.visibility) * 0.35,
    };
    smoothed.set(idx, next);
    return next;
  }

  function update(
    landmarks: NormalizedLandmark[] | null,
    exercise: ExerciseId,
    nowMs: number = performance.now(),
  ): MovementVisualFrame {
    if (!landmarks || landmarks.length < 29) {
      prevHipY = null;
      clearAccum();
      return emptyFrame();
    }

    const rawElapsedMs = lastFrameMs > 0 ? Math.max(4, nowMs - lastFrameMs) : 33;
    const dtMs = clamp(rawElapsedMs, 4, 200);
    lastFrameMs = nowMs;
    const baseAlpha = clamp(dtMs / 95, 0.2, 0.55);

    for (const idx of TRACKED_INDICES) {
      smoothLandmark(landmarks, idx, baseAlpha);
    }

    const p = (idx: number) => smoothed.get(idx) ?? null;
    const leftEar = p(IDX.LEFT_EAR);
    const rightEar = p(IDX.RIGHT_EAR);
    const leftShoulder = p(IDX.LEFT_SHOULDER);
    const rightShoulder = p(IDX.RIGHT_SHOULDER);
    const leftElbow = p(IDX.LEFT_ELBOW);
    const rightElbow = p(IDX.RIGHT_ELBOW);
    const leftWrist = p(IDX.LEFT_WRIST);
    const rightWrist = p(IDX.RIGHT_WRIST);
    const leftHip = p(IDX.LEFT_HIP);
    const rightHip = p(IDX.RIGHT_HIP);
    const leftKnee = p(IDX.LEFT_KNEE);
    const rightKnee = p(IDX.RIGHT_KNEE);
    const leftAnkle = p(IDX.LEFT_ANKLE);
    const rightAnkle = p(IDX.RIGHT_ANKLE);

    if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) {
      return emptyFrame();
    }

    const coreVis = Math.min(
      leftShoulder.visibility,
      rightShoulder.visibility,
      leftHip.visibility,
      rightHip.visibility,
    );

    const lowerVis =
      leftKnee && rightKnee && leftAnkle && rightAnkle
        ? Math.min(leftKnee.visibility, rightKnee.visibility, leftAnkle.visibility, rightAnkle.visibility)
        : 0;

    const upperVis =
      leftElbow && rightElbow && leftWrist && rightWrist
        ? Math.min(leftElbow.visibility, rightElbow.visibility, leftWrist.visibility, rightWrist.visibility)
        : 0;

    let framingReady = coreVis >= MIN_VISIBILITY;
    let framingHint: string | null = null;

    if (coreVis < MIN_VISIBILITY) {
      framingReady = false;
      framingHint = "Center your torso in view so shoulders and hips stay visible.";
    } else if (exercise === "mini-squat" && lowerVis < MIN_VISIBILITY) {
      framingReady = false;
      framingHint = "Step back slightly so hips, knees, and ankles stay in view.";
    } else if (exercise === "side-arm-raise" && upperVis < 0.45) {
      framingReady = false;
      framingHint = "Step back slightly so both arms and wrists stay inside the frame.";
    }

    const shMidX = (leftShoulder.x + rightShoulder.x) * 0.5;
    const shMidY = (leftShoulder.y + rightShoulder.y) * 0.5;
    const hipMidX = (leftHip.x + rightHip.x) * 0.5;
    const hipMidY = (leftHip.y + rightHip.y) * 0.5;

    const torsoDownX = hipMidX - shMidX;
    const torsoDownY = hipMidY - shMidY;
    const currentTorso = Math.max(0.08, hypot(torsoDownX, torsoDownY));

    const ankleMidX = leftAnkle && rightAnkle ? (leftAnkle.x + rightAnkle.x) * 0.5 : hipMidX;
    const currentAnkleWidth =
      leftAnkle && rightAnkle ? Math.max(0.05, Math.abs(leftAnkle.x - rightAnkle.x)) : Math.abs(leftHip.x - rightHip.x) * 1.15;
    const currentKneeWidth = leftKnee && rightKnee ? Math.abs(leftKnee.x - rightKnee.x) : currentAnkleWidth;
    const currentKasr = currentKneeWidth / Math.max(0.05, currentAnkleWidth);
    const rawLateral = (hipMidX - ankleMidX) / Math.max(0.06, currentAnkleWidth);

    const leftGap = leftEar ? (leftShoulder.y - leftEar.y) / currentTorso : 0.36;
    const rightGap = rightEar ? (rightShoulder.y - rightEar.y) / currentTorso : 0.36;

    // Distal arm reference: prefer wrist when visible, fallback to elbow
    const leftDistal = leftWrist && leftWrist.visibility >= 0.45 ? leftWrist : leftElbow;
    const rightDistal = rightWrist && rightWrist.visibility >= 0.45 ? rightWrist : rightElbow;

    const leftAbductionDeg = leftDistal ? abductionDegrees(leftShoulder, leftDistal, torsoDownX, torsoDownY) : 0;
    const rightAbductionDeg = rightDistal ? abductionDegrees(rightShoulder, rightDistal, torsoDownX, torsoDownY) : 0;
    const peakAbductionDeg = Math.max(leftAbductionDeg, rightAbductionDeg);

    const trunkTiltDeg = (Math.atan2(Math.abs(shMidX - hipMidX), Math.max(0.05, hipMidY - shMidY)) * 180) / Math.PI;

    // Auto-calibrate personal baseline when standing tall and calm
    const hipVel = prevHipY !== null ? Math.abs(hipMidY - prevHipY) / (rawElapsedMs / 1000) : 0;
    prevHipY = hipMidY;

    const ankleMidY = leftAnkle && rightAnkle ? (leftAnkle.y + rightAnkle.y) * 0.5 : null;
    const legsStandingTall =
      ankleMidY === null || lowerVis < MIN_VISIBILITY || (ankleMidY - hipMidY) / currentTorso >= 1.12;

    if (!baseline && coreVis >= MIN_VISIBILITY) {
      const armsRelaxed = peakAbductionDeg < 34;
      const torsoUpright = trunkTiltDeg < 12;
      const steady = hipVel < 0.14;
      if (armsRelaxed && torsoUpright && steady && legsStandingTall) {
        if (calmStartMs === null) calmStartMs = nowMs;
        accumCount += 1;
        accumTorso += currentTorso;
        accumHipY += hipMidY;
        accumShoulderY += shMidY;
        accumAnkleWidth += currentAnkleWidth;
        accumLateral += rawLateral;
        accumLeftGap += leftGap;
        accumRightGap += rightGap;
        accumKasr += currentKasr;

        if (nowMs - calmStartMs >= CALIBRATION_HOLD_MS && accumCount >= 3) {
          baseline = {
            torsoLength: accumTorso / accumCount,
            hipY: accumHipY / accumCount,
            shoulderY: accumShoulderY / accumCount,
            ankleWidth: accumAnkleWidth / accumCount,
            lateralOffset: accumLateral / accumCount,
            leftEarShoulderGap: accumLeftGap / accumCount,
            rightEarShoulderGap: accumRightGap / accumCount,
            kasr: accumKasr / accumCount,
            capturedAtMs: nowMs,
          };
          clearAccum();
        }
      } else {
        clearAccum();
      }
    } else if (baseline && hipVel < 0.08 && trunkTiltDeg < 8) {
      // Refresh if user stood up noticeably taller than an initial crouched baseline or stepped closer/farther
      const stoodTaller = hipMidY < baseline.hipY - baseline.torsoLength * 0.045;
      const scaleRatio = currentTorso / baseline.torsoLength;
      if (stoodTaller || (peakAbductionDeg < 25 && (scaleRatio < 0.86 || scaleRatio > 1.14))) {
        recalibrate();
      }
    }

    const calibrationProgress = baseline
      ? 1
      : calmStartMs !== null
        ? clamp((nowMs - calmStartMs) / CALIBRATION_HOLD_MS, 0, 0.99)
        : 0;

    const refTorso = baseline?.torsoLength ?? currentTorso;
    const refHipY = baseline?.hipY ?? hipMidY;
    const refShoulderY = baseline?.shoulderY ?? shMidY;
    const refLateral = baseline?.lateralOffset ?? 0;
    const refLeftGap = baseline?.leftEarShoulderGap ?? Math.max(0.28, leftGap);
    const refRightGap = baseline?.rightEarShoulderGap ?? Math.max(0.28, rightGap);
    const refKasr = baseline?.kasr ?? currentKasr;

    const hipDropNorm = baseline ? Math.max(0, (hipMidY - refHipY) / Math.max(0.08, refTorso)) : 0;
    const squatProgress = clamp(hipDropNorm / TARGET_HIP_DROP_NORM, 0, 1.35);

    const lateralOffsetNorm = clamp(rawLateral - refLateral, -1, 1);
    const lateralCentered = Math.abs(lateralOffsetNorm) <= 0.16;

    const kneeInwardDrift =
      lowerVis >= MIN_VISIBILITY && hipDropNorm > 0.06 && currentKasr - refKasr < -0.11;

    const armRaiseProgress = clamp(peakAbductionDeg / TARGET_ABDUCTION_DEG, 0, 1.35);

    // Shrug detection: decrease in ear-to-shoulder vertical gap OR upward shoulder hike relative to hips
    const leftGapDrop = refLeftGap > 0.12 ? Math.max(0, (refLeftGap - leftGap) / refLeftGap) : 0;
    const rightGapDrop = refRightGap > 0.12 ? Math.max(0, (refRightGap - rightGap) / refRightGap) : 0;
    const shoulderToHipSpan = hipMidY - shMidY;
    const shoulderRiseNorm = baseline
      ? Math.max(0, (shoulderToHipSpan - refTorso) / Math.max(0.08, refTorso))
      : 0;

    const leftShrugDelta = clamp(Math.max(leftGapDrop, shoulderRiseNorm * 1.8), 0, 1);
    const rightShrugDelta = clamp(Math.max(rightGapDrop, shoulderRiseNorm * 1.8), 0, 1);
    const isShrugging =
      peakAbductionDeg > 22 && (Math.max(leftShrugDelta, rightShrugDelta) > 0.2 || trunkTiltDeg > 11);

    const shoulderCeilingY = clamp(hipMidY - refTorso * 1.07, 0.04, 0.92);

    return {
      hasPose: true,
      framingReady,
      framingHint,
      calibrated: baseline !== null,
      calibrationProgress,
      leftEar,
      rightEar,
      leftShoulder,
      rightShoulder,
      leftElbow,
      rightElbow,
      leftWrist,
      rightWrist,
      leftHip,
      rightHip,
      leftKnee,
      rightKnee,
      leftAnkle,
      rightAnkle,
      torsoLength: refTorso,
      hipDropNorm,
      targetHipDropNorm: TARGET_HIP_DROP_NORM,
      squatProgress,
      lateralOffsetNorm,
      lateralCentered,
      kneeInwardDrift,
      leftAbductionDeg,
      rightAbductionDeg,
      peakAbductionDeg,
      targetAbductionDeg: TARGET_ABDUCTION_DEG,
      armRaiseProgress,
      leftShrugDelta,
      rightShrugDelta,
      isShrugging,
      trunkTiltDeg,
      shoulderCeilingY,
    };
  }

  return {
    update,
    recalibrate,
    reset,
    hasBaseline: () => baseline !== null,
  };
}
