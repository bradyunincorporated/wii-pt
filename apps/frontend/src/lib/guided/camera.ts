// Camera and on-device pose tracking for the guided session. The picture is analysed in this browser
// and is never uploaded from here.

import type { NormalizedLandmark, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
import { createTracker, drawPose, setMode, type Tracker } from "../pose";
import type { CameraProblem } from "./session";

export interface PoseCameraOptions {
  getVideo: () => HTMLVideoElement | null;
  getCanvas: () => HTMLCanvasElement | null;
  shouldDrawOutline: () => boolean;
  onReady: () => void;
  onFail: (problem: CameraProblem) => void;
  onPose: (landmarks: NormalizedLandmark[] | null, timestampMs: number, width: number, height: number) => void;
}

export interface PoseCamera {
  start: () => Promise<void>;
  stop: () => void;
  isRunning: () => boolean;
}

function problemFor(error: unknown): CameraProblem {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "missing";
  return "busy";
}

export function createPoseCamera(options: PoseCameraOptions): PoseCamera {
  let run = 0;
  let stream: MediaStream | null = null;
  let trackerPromise: Promise<Tracker> | null = null;
  let lastStamp = 0;
  let lastPoseTimestampMs = 0;

  function getTracker(): Promise<Tracker> {
    trackerPromise ??= createTracker().catch((error) => {
      trackerPromise = null;
      throw error;
    });
    return trackerPromise;
  }

  function discardTracker() {
    const pending = trackerPromise;
    trackerPromise = null;
    pending?.then((tracker) => tracker.landmarker.close()).catch(() => {});
  }

  function stopTracks(media: MediaStream | null) {
    for (const track of media?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
  }

  function stop() {
    run += 1;
    stopTracks(stream);
    stream = null;
    const video = options.getVideo();
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    const canvas = options.getCanvas();
    if (canvas) drawPose(canvas, null);
  }

  function fail(problem: CameraProblem) {
    stop();
    options.onFail(problem);
  }

  async function start() {
    stop();
    const mine = run;
    if (!navigator.mediaDevices?.getUserMedia) {
      options.onFail("unsupported");
      return;
    }
    const [camera, loaded] = await Promise.allSettled([
      navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      }),
      getTracker(),
    ]);
    const granted = camera.status === "fulfilled" ? camera.value : null;
    if (mine !== run) {
      stopTracks(granted);
      return;
    }
    if (camera.status === "rejected" || loaded.status === "rejected") {
      stopTracks(granted);
      options.onFail(camera.status === "rejected" ? problemFor(camera.reason) : "tracking");
      return;
    }
    const video = options.getVideo();
    if (!video || !granted) {
      stopTracks(granted);
      options.onFail("busy");
      return;
    }
    stream = granted;
    for (const track of granted.getVideoTracks()) {
      track.onended = () => {
        if (mine === run) fail("busy");
      };
    }
    try {
      video.srcObject = granted;
      await video.play();
      await setMode(loaded.value, "VIDEO");
    } catch {
      if (mine === run) fail("busy");
      return;
    }
    if (mine !== run) return;
    options.onReady();
    track(loaded.value, video, mine);
  }

  function track(tracker: Tracker, video: HTMLVideoElement, mine: number) {
    const perVideoFrame = "requestVideoFrameCallback" in HTMLVideoElement.prototype;
    let lastTime = -1;
    let mediaAnchorOffsetMs: number | null = null;
    let lastMediaMs = -1;

    const next = () => {
      if (perVideoFrame) {
        video.requestVideoFrameCallback((now, metadata) => step(now, metadata.mediaTime * 1000));
      } else {
        requestAnimationFrame((now) => step(now, video.currentTime * 1000));
      }
    };

    function step(now: number, rawMediaMs: number) {
      if (mine !== run) return;
      if (video.readyState >= 2 && video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        // MediaPipe requires strictly increasing timestamps for the life of the landmarker.
        lastStamp = Math.max(performance.now(), lastStamp + 1);
        let result: PoseLandmarkerResult;
        try {
          result = tracker.landmarker.detectForVideo(video, lastStamp);
        } catch {
          discardTracker();
          fail("tracking");
          return;
        }
        // Anchor to the video frame's own clock so a stalled tab shows up as a gap, not as slow movement.
        let frameTimestampMs: number;
        if (Number.isFinite(rawMediaMs) && rawMediaMs > lastMediaMs) {
          mediaAnchorOffsetMs ??= now - rawMediaMs;
          lastMediaMs = rawMediaMs;
          frameTimestampMs = mediaAnchorOffsetMs + rawMediaMs;
        } else {
          frameTimestampMs = Math.max(now, lastPoseTimestampMs + 1);
        }
        lastPoseTimestampMs = frameTimestampMs;
        const found = result.landmarks[0] ?? null;
        const canvas = options.getCanvas();
        if (canvas) drawPose(canvas, options.shouldDrawOutline() ? found : null);
        options.onPose(found, frameTimestampMs, video.videoWidth || 1280, video.videoHeight || 720);
      }
      next();
    }
    next();
  }

  return { start, stop, isRunning: () => stream !== null };
}
