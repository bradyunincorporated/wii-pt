import { FilesetResolver, PoseLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";

// Both are copied into public/mediapipe by scripts/prepare-pose-assets.mjs, so
// inference never depends on a third-party host at runtime.
const WASM_PATH = "/mediapipe/wasm";
const MODEL_PATH = "/mediapipe/pose_landmarker_lite.task";

export type Delegate = "GPU" | "CPU";
export type RunningMode = "IMAGE" | "VIDEO";

export interface Tracker {
  landmarker: PoseLandmarker;
  delegate: Delegate;
  mode: RunningMode;
  switching: Promise<void>;
}

export interface RegionVisibility {
  name: string;
  visibility: number;
}

export interface PoseSummary {
  keypoints: number;
  worldJoints: number;
  visibility: number;
  regions: RegionVisibility[];
}

// Index ranges follow the Pose Landmarker topology (0 nose … 32 right foot index).
const REGIONS: { name: string; indices: number[] }[] = [
  { name: "Head", indices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
  { name: "Torso", indices: [11, 12, 23, 24] },
  { name: "Arms and hands", indices: [13, 14, 15, 16, 17, 18, 19, 20, 21, 22] },
  { name: "Legs and feet", indices: [25, 26, 27, 28, 29, 30, 31, 32] },
];

function hasWebGL2(): boolean {
  try {
    return document.createElement("canvas").getContext("webgl2") !== null;
  } catch {
    return false;
  }
}

export async function createTracker(): Promise<Tracker> {
  const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
  const create = (delegate: Delegate) =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_PATH, delegate },
      runningMode: "VIDEO",
      numPoses: 1,
    });

  if (hasWebGL2()) {
    try {
      return { landmarker: await create("GPU"), delegate: "GPU", mode: "VIDEO", switching: Promise.resolve() };
    } catch {
      // Fall through: the CPU attempt below reports the error if the assets themselves are the problem.
    }
  }
  return { landmarker: await create("CPU"), delegate: "CPU", mode: "VIDEO", switching: Promise.resolve() };
}

// Mode switches are queued so a camera start and an image upload cannot interleave.
export function setMode(tracker: Tracker, mode: RunningMode): Promise<void> {
  const run = tracker.switching.then(async () => {
    if (tracker.mode === mode) return;
    await tracker.landmarker.setOptions({ runningMode: mode });
    tracker.mode = mode;
  });
  tracker.switching = run.catch(() => {});
  return run;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

export function summarize(landmarks: NormalizedLandmark[], worldJoints: number): PoseSummary {
  const visibility = (index: number) => landmarks[index]?.visibility ?? 0;
  return {
    keypoints: landmarks.length,
    worldJoints,
    visibility: mean(landmarks.map((landmark) => landmark.visibility ?? 0)),
    regions: REGIONS.map(({ name, indices }) => ({ name, visibility: mean(indices.map(visibility)) })),
  };
}

const INK = "oklch(0.98 0 0)";
const EDGE = "oklch(0.13 0 0)";

/** Draws one pose onto a canvas whose box matches the media it overlays. */
export function drawPose(canvas: HTMLCanvasElement, landmarks: NormalizedLandmark[] | null): void {
  const context = canvas.getContext("2d");
  if (!context) return;
  const { width, height } = canvas;
  context.clearRect(0, 0, width, height);
  if (!landmarks) return;

  // Canvas pixels per CSS pixel, so strokes keep their weight on dense screens.
  const scale = canvas.clientWidth ? width / canvas.clientWidth : 1;
  const opacity = (landmark: NormalizedLandmark) => 0.25 + 0.75 * Math.min(1, Math.max(0, landmark.visibility ?? 0));

  // Each bone is a light line over a dark one, so it reads on bright and dark footage alike.
  context.lineCap = "butt";
  for (const [color, weight] of [[EDGE, 4], [INK, 2]] as const) {
    context.strokeStyle = color;
    context.lineWidth = weight * scale;
    for (const { start, end } of PoseLandmarker.POSE_CONNECTIONS) {
      const from = landmarks[start];
      const to = landmarks[end];
      if (!from || !to) continue;
      context.globalAlpha = Math.min(opacity(from), opacity(to));
      context.beginPath();
      context.moveTo(from.x * width, from.y * height);
      context.lineTo(to.x * width, to.y * height);
      context.stroke();
    }
  }

  const half = 3 * scale;
  context.lineWidth = scale;
  context.fillStyle = INK;
  context.strokeStyle = EDGE;
  for (const landmark of landmarks) {
    const x = Math.round(landmark.x * width);
    const y = Math.round(landmark.y * height);
    context.globalAlpha = opacity(landmark);
    context.fillRect(x - half, y - half, half * 2, half * 2);
    context.strokeRect(x - half - scale / 2, y - half - scale / 2, half * 2 + scale, half * 2 + scale);
  }
  context.globalAlpha = 1;
}
