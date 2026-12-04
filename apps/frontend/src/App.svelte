<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { NormalizedLandmark, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
  import { createTracker, drawPose, setMode, summarize, type PoseSummary, type Tracker } from "./lib/pose";

  type Source = "idle" | "camera" | "image";
  interface Problem {
    title: string;
    detail: string;
  }

  const PROBLEMS = {
    unsupported: {
      title: "This browser can't open a camera here",
      detail: "Camera access needs a current browser on a secure (https) page. You can still upload an image.",
    },
    blocked: {
      title: "Camera access is blocked",
      detail: "Allow the camera for this site in your browser's site settings, then start it again. You can still upload an image.",
    },
    missing: {
      title: "No camera found",
      detail: "Connect a camera and start again, or upload an image instead.",
    },
    busy: {
      title: "The camera is busy",
      detail: "Another app may be using it. Close that app, then start the camera again.",
    },
    disconnected: {
      title: "The camera disconnected",
      detail: "Reconnect it and start the camera again.",
    },
    assets: {
      title: "Pose tracking couldn't load",
      detail: "The model files didn't download or this device can't run them. Check your connection and try again.",
    },
    runtime: {
      title: "Pose tracking stopped",
      detail: "Something went wrong while reading frames. Start the camera to try again.",
    },
    image: {
      title: "That image couldn't be opened",
      detail: "Try a JPEG, PNG or WebP file.",
    },
  } satisfies Record<string, Problem>;

  let source = $state<Source>("idle");
  let starting = $state(false);
  let busy = $state<string | null>(null);
  let problem = $state<Problem | null>(null);
  let summary = $state<PoseSummary | null>(null);
  let analyzed = $state(false);
  let inferenceMs = $state<number | null>(null);
  let delegate = $state<string | null>(null);
  let mirrored = $state(true);
  let ratio = $state(16 / 9);

  let video: HTMLVideoElement;
  let image: HTMLImageElement;
  let canvas: HTMLCanvasElement;
  let fileInput: HTMLInputElement;

  let stream: MediaStream | null = null;
  let imageUrl: string | null = null;
  let trackerPromise: Promise<Tracker> | null = null;
  let landmarks: NormalizedLandmark[] | null = null;
  // Bumped whenever the current source ends, so async work started for an older one can tell it is stale.
  let session = 0;
  let lastStamp = 0;

  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const cameraOn = $derived(source === "camera" || starting);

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

  // Ends whatever is on stage and releases the camera. Every stop, error and teardown path goes through here.
  function reset() {
    session += 1;
    stopTracks(stream);
    stream = null;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    if (imageUrl) {
      URL.revokeObjectURL(imageUrl);
      imageUrl = null;
      image?.removeAttribute("src");
    }
    landmarks = null;
    if (canvas) drawPose(canvas, null);
    source = "idle";
    starting = false;
    busy = null;
    summary = null;
    analyzed = false;
    inferenceMs = null;
  }

  function fail(reason: Problem) {
    reset();
    problem = reason;
  }

  function cameraProblem(error: unknown): Problem {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") return PROBLEMS.blocked;
    if (name === "NotFoundError" || name === "OverconstrainedError") return PROBLEMS.missing;
    return PROBLEMS.busy;
  }

  function show(result: PoseLandmarkerResult, milliseconds: number) {
    landmarks = result.landmarks[0] ?? null;
    drawPose(canvas, landmarks);
    summary = landmarks ? summarize(landmarks, result.worldLandmarks[0]?.length ?? 0) : null;
    inferenceMs = milliseconds;
    analyzed = true;
  }

  async function startCamera() {
    reset();
    problem = null;
    if (!navigator.mediaDevices?.getUserMedia) {
      problem = PROBLEMS.unsupported;
      return;
    }
    const mine = session;
    starting = true;
    busy = "Starting camera…";

    const [camera, loaded] = await Promise.allSettled([
      navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      }),
      getTracker(),
    ]);
    const granted = camera.status === "fulfilled" ? camera.value : null;
    if (mine !== session) {
      stopTracks(granted);
      return;
    }
    if (camera.status === "rejected" || loaded.status === "rejected") {
      stopTracks(granted);
      fail(camera.status === "rejected" ? cameraProblem(camera.reason) : PROBLEMS.assets);
      return;
    }

    const tracker = loaded.value;
    stream = granted;
    for (const track of granted!.getVideoTracks()) {
      track.onended = () => fail(PROBLEMS.disconnected);
    }
    try {
      video.srcObject = granted;
      await video.play();
      await setMode(tracker, "VIDEO");
    } catch {
      if (mine === session) fail(PROBLEMS.runtime);
      return;
    }
    if (mine !== session) return;

    ratio = video.videoWidth / video.videoHeight || ratio;
    delegate = tracker.delegate;
    mirrored = true;
    source = "camera";
    starting = false;
    busy = null;
    trackPose(tracker, mine);
  }

  function trackPose(tracker: Tracker, mine: number) {
    const perVideoFrame = "requestVideoFrameCallback" in HTMLVideoElement.prototype;
    const next = () => (perVideoFrame ? video.requestVideoFrameCallback(step) : requestAnimationFrame(step));
    let lastTime = -1;
    let published = 0;
    let spent = 0;
    let frames = 0;

    function step() {
      if (mine !== session) return;
      if (video.readyState >= 2 && video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        // MediaPipe requires strictly increasing timestamps for the life of the landmarker.
        lastStamp = Math.max(performance.now(), lastStamp + 1);
        let result: PoseLandmarkerResult;
        try {
          const began = performance.now();
          result = tracker.landmarker.detectForVideo(video, lastStamp);
          spent += performance.now() - began;
          frames += 1;
        } catch {
          discardTracker();
          fail(PROBLEMS.runtime);
          return;
        }

        const found = result.landmarks[0] ?? null;
        const now = performance.now();
        // The overlay follows every frame; the readout settles to four updates a second so it stays legible.
        if (!analyzed || (found === null) !== (summary === null) || now - published >= 250) {
          show(result, spent / frames);
          published = now;
          spent = 0;
          frames = 0;
        } else {
          landmarks = found;
          drawPose(canvas, found);
        }
      }
      next();
    }
    next();
  }

  async function chooseImage() {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;

    reset();
    problem = null;
    const mine = session;
    busy = "Reading image…";
    const url = URL.createObjectURL(file);
    try {
      image.src = url;
      await image.decode();
    } catch {
      URL.revokeObjectURL(url);
      if (mine === session) {
        image.removeAttribute("src");
        fail(PROBLEMS.image);
      }
      return;
    }
    if (mine !== session) {
      URL.revokeObjectURL(url);
      return;
    }
    imageUrl = url;
    ratio = image.naturalWidth / image.naturalHeight || ratio;
    mirrored = false;
    source = "image";
    busy = "Finding pose…";

    let tracker: Tracker;
    try {
      tracker = await getTracker();
      await setMode(tracker, "IMAGE");
    } catch {
      if (mine === session) fail(PROBLEMS.assets);
      return;
    }
    if (mine !== session) return;

    try {
      const began = performance.now();
      const result = tracker.landmarker.detect(image);
      show(result, performance.now() - began);
    } catch {
      discardTracker();
      fail(PROBLEMS.runtime);
      return;
    }
    delegate = tracker.delegate;
    busy = null;
  }

  function teardown() {
    reset();
    discardTracker();
  }

  onMount(() => {
    // Keeps the canvas bitmap matched to its on-screen box, so landmarks stay registered to the media.
    const observer = new ResizeObserver(() => {
      const density = window.devicePixelRatio || 1;
      const width = Math.round(canvas.clientWidth * density);
      const height = Math.round(canvas.clientHeight * density);
      if (canvas.width === width && canvas.height === height) return;
      canvas.width = width;
      canvas.height = height;
      drawPose(canvas, landmarks);
    });
    observer.observe(canvas);
    window.addEventListener("pagehide", teardown);
    return () => {
      observer.disconnect();
      window.removeEventListener("pagehide", teardown);
    };
  });

  onDestroy(teardown);
</script>

<div class="page">
  <header class="masthead">
    <span class="wordmark">wii-pt</span>
  </header>

  <main class="demo">
    <section class="stage" style:--ratio={ratio} aria-label="Preview">
      <div class="frame" class:mirrored>
        <video
          bind:this={video}
          hidden={source !== "camera"}
          playsinline
          muted
          onresize={() => {
            if (video.videoWidth && video.videoHeight) ratio = video.videoWidth / video.videoHeight;
          }}
        ></video>
        <img bind:this={image} hidden={source !== "image"} alt="Your uploaded file" />
        <canvas bind:this={canvas} aria-hidden="true"></canvas>
      </div>

      {#if source !== "idle"}
        {#if analyzed}
          <p class="chip tally">
            {#if summary}
              {summary.keypoints} body keypoints · {percent(summary.visibility)} visibility
            {:else}
              No pose in frame
            {/if}
          </p>
        {/if}
        {#if busy}
          <p class="chip status">{busy}</p>
        {:else if inferenceMs !== null}
          <p class="chip status" class:live={source === "camera"}>
            <span class="lamp" aria-hidden="true"></span>
            <strong>{source === "camera" ? "Live" : "Image"}</strong>
            <span class="timing">{inferenceMs.toFixed(1)} ms · {delegate}</span>
          </p>
        {/if}
      {:else}
        <div class="idle" aria-live="polite">
          {#if busy}
            <p class="idle-title">{busy}</p>
          {:else}
            {#if problem}
              <p class="idle-title">{problem.title}</p>
              <p class="idle-detail">{problem.detail}</p>
            {:else}
              <p class="idle-title">See your pose, live</p>
              <p class="idle-detail">Frames are read on this device and never uploaded.</p>
            {/if}
            <button class="primary" type="button" onclick={startCamera}>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h7A1.5 1.5 0 0 1 13 6.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5z" />
                <path d="m13 8.5 4-2.25v7.5L13 11.5" />
              </svg>
              Start camera
            </button>
          {/if}
        </div>
      {/if}
    </section>

    <aside class="panel">
      <h1><span class="dot" aria-hidden="true"></span>Pose Landmarker</h1>
      <p class="lede">Tracks 33 body landmarks in real time, entirely in this browser.</p>

      <div class="controls">
        <button type="button" aria-pressed={mirrored} disabled={source === "idle"} onclick={() => (mirrored = !mirrored)}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M10 3v14" />
            <path d="M7 6.5 3 10l4 3.5z" />
            <path d="M13 6.5 17 10l-4 3.5z" />
          </svg>
          Flip
        </button>
        {#if cameraOn}
          <button type="button" onclick={reset}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><rect class="solid" x="5.5" y="5.5" width="9" height="9" rx="1" /></svg>
            Stop
          </button>
        {:else}
          <button type="button" onclick={startCamera}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h7A1.5 1.5 0 0 1 13 6.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5z" />
              <path d="m13 8.5 4-2.25v7.5L13 11.5" />
            </svg>
            Start camera
          </button>
        {/if}
        <button type="button" onclick={() => fileInput.click()}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M10 13V3.5" />
            <path d="M6.5 7 10 3.5 13.5 7" />
            <path d="M4 13v2.5h12V13" />
          </svg>
          Upload image
        </button>
        <input bind:this={fileInput} type="file" accept="image/*" hidden onchange={chooseImage} />
      </div>

      <section class="readout" aria-label="Landmark visibility">
        {#if summary}
          <div class="headline">
            <h2>{summary.worldJoints} 3D joints · mean visibility</h2>
            <span class="figure">{percent(summary.visibility)}</span>
          </div>
          <div class="bar" aria-hidden="true"><span style:width={percent(summary.visibility)}></span></div>
          <dl class="regions">
            {#each summary.regions as region (region.name)}
              <div class="region">
                <dt>{region.name}</dt>
                <dd>{percent(region.visibility)}</dd>
                <div class="bar slim" aria-hidden="true"><span style:width={percent(region.visibility)}></span></div>
              </div>
            {/each}
          </dl>
        {:else if analyzed}
          <h2>No pose in frame</h2>
          <p class="hint">
            {source === "camera"
              ? "Step back until your head, hips and feet are all in view."
              : "No person was found in this image. Try one that shows a whole body."}
          </p>
        {:else}
          <h2>Landmark visibility</h2>
          <p class="hint">Start the camera or upload an image to see how clearly each part of the body is tracked.</p>
        {/if}
      </section>
    </aside>

    <footer class="note">
      <p>
        Runs MediaPipe Pose Landmarker (lite) on this device. Camera frames and uploaded images never leave your browser.
      </p>
    </footer>
  </main>
</div>

<style>
  .page {
    max-width: 75rem;
    margin: 0 auto;
    padding: clamp(0.75rem, 2.5vw, 2rem);
  }

  .masthead {
    padding: 0.25rem 0.25rem 1rem;
  }

  .wordmark {
    font-weight: 600;
    font-size: 1.0625rem;
    letter-spacing: -0.01em;
  }

  .demo {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 26.5rem;
    grid-template-areas: "stage panel" "note note";
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 1.25rem;
    overflow: hidden;
    box-shadow:
      0 1px 2px oklch(0.25 0.03 262 / 0.05),
      0 12px 32px -12px oklch(0.25 0.03 262 / 0.14);
  }

  /* The stage letterboxes; the frame inside takes the media's exact aspect ratio,
     so the video, image and canvas always share one box. */
  .stage {
    grid-area: stage;
    position: relative;
    container-type: size;
    display: grid;
    place-items: center;
    width: 100%;
    aspect-ratio: var(--ratio);
    min-height: 12.5rem;
    max-height: min(78svh, 46rem);
    background: var(--stage);
    overflow: hidden;
  }

  .frame {
    position: relative;
    width: min(100cqw, 100cqh * var(--ratio));
    aspect-ratio: var(--ratio);
  }

  .frame.mirrored {
    transform: scaleX(-1);
  }

  .frame > * {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
  }

  .frame > [hidden] {
    display: none;
  }

  .chip {
    position: absolute;
    top: 0.75rem;
    display: flex;
    align-items: center;
    gap: 0.4rem;
    max-width: calc(100% - 1.5rem);
    margin: 0;
    padding: 0.25rem 0.7rem;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface);
    color: var(--ink);
    font-size: 0.8125rem;
    line-height: 1.4;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    box-shadow: 0 2px 8px oklch(0.17 0.015 262 / 0.3);
  }

  .tally {
    left: 0.75rem;
  }

  .status {
    right: 0.75rem;
  }

  .status strong {
    font-weight: 600;
  }

  .lamp {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--accent);
  }

  .status.live {
    border-color: var(--live-line);
    background: var(--live-soft);
  }

  .status.live .lamp {
    background: var(--live);
  }

  .status.live strong {
    color: var(--live);
  }

  .timing {
    padding-left: 0.5rem;
    border-left: 1px solid color-mix(in oklch, currentColor 25%, transparent);
    font-family: var(--mono);
    font-size: 0.75rem;
  }

  .idle {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
    text-align: center;
    color: var(--stage-ink);
  }

  .idle p {
    margin: 0;
    max-width: 26rem;
    text-wrap: balance;
  }

  .idle-title {
    font-size: 1.25rem;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .idle-detail {
    margin-top: 0.35rem;
    color: var(--stage-muted);
    font-size: 0.9375rem;
  }

  .panel {
    grid-area: panel;
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 1.25rem;
    border-left: 1px solid var(--line);
  }

  h1 {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
    font-size: 1.125rem;
    font-weight: 600;
    letter-spacing: -0.01em;
    line-height: 1.3;
  }

  .dot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--accent);
  }

  .lede {
    margin: 0.25rem 0 0;
    color: var(--muted);
    font-size: 0.9375rem;
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  button {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2.25rem;
    padding: 0 0.85rem 0 0.65rem;
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: 0.9375rem;
    white-space: nowrap;
    font-weight: 500;
    cursor: pointer;
    transition:
      background-color 0.15s ease-out,
      border-color 0.15s ease-out;
  }

  button:hover:not(:disabled) {
    background: var(--accent-soft);
    border-color: var(--accent-line);
  }

  button:active:not(:disabled) {
    background: var(--accent-line);
  }

  button:disabled {
    color: color-mix(in oklch, var(--muted) 65%, var(--surface));
    cursor: not-allowed;
  }

  button[aria-pressed="true"]:not(:disabled) {
    background: var(--accent-soft);
    border-color: var(--accent-line);
    color: var(--accent-strong);
  }

  button svg {
    width: 1.125rem;
    height: 1.125rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  button svg .solid {
    fill: currentColor;
  }

  button.primary {
    min-height: 2.75rem;
    margin-top: 1.25rem;
    padding: 0 1.25rem 0 1rem;
    border-color: transparent;
    background: var(--accent);
    color: oklch(0.99 0.005 258);
  }

  button.primary:hover {
    background: var(--accent-strong);
    border-color: transparent;
  }

  button.primary:focus-visible {
    outline-color: var(--stage-ink);
  }

  .readout {
    min-height: 11.5rem;
    margin-top: 1rem;
    padding: 0.9rem 1rem 1rem;
    border: 1px solid var(--accent-line);
    border-radius: 0.875rem;
    background: var(--accent-soft);
  }

  .headline {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
  }

  h2,
  .figure {
    margin: 0;
    color: var(--accent-strong);
    font-size: 1rem;
    font-weight: 600;
    line-height: 1.35;
  }

  .figure,
  dd {
    font-variant-numeric: tabular-nums;
  }

  .bar {
    height: 0.25rem;
    margin-top: 0.45rem;
    border-radius: 999px;
    background: var(--surface);
    overflow: hidden;
  }

  .bar span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--accent);
    transition: width 0.25s cubic-bezier(0.16, 1, 0.3, 1);
  }

  .regions {
    display: grid;
    gap: 0.7rem;
    margin: 1.1rem 0 0;
  }

  .region {
    display: grid;
    grid-template-columns: 1fr auto;
    column-gap: 0.75rem;
    font-size: 0.875rem;
    line-height: 1.35;
  }

  dt {
    color: oklch(0.38 0.07 262);
  }

  dd {
    margin: 0;
    color: var(--accent-strong);
    font-weight: 500;
  }

  .bar.slim {
    grid-column: 1 / -1;
    height: 0.1875rem;
    margin-top: 0.3rem;
  }

  .hint {
    margin: 0.3rem 0 0;
    max-width: 34ch;
    color: oklch(0.38 0.07 262);
    font-size: 0.9375rem;
  }

  .note {
    grid-area: note;
    padding: 0.75rem 1.25rem;
    border-top: 1px solid var(--line);
    background: var(--bg);
  }

  .note p {
    margin: 0;
    color: var(--muted);
    font-size: 0.8125rem;
  }

  @media (max-width: 56rem) {
    .demo {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "stage" "panel" "note";
    }

    .stage {
      max-height: 68svh;
    }

    .panel {
      border-left: 0;
      border-top: 1px solid var(--line);
      padding: 1rem;
    }

    .note {
      padding: 0.75rem 1rem;
    }
  }

  @media (max-width: 26rem) {
    .chip {
      top: 0.5rem;
      padding: 0.2rem 0.55rem;
      font-size: 0.75rem;
    }

    .tally {
      left: 0.5rem;
    }

    /* Two pills no longer fit on one line of a narrow stage. */
    .status {
      top: auto;
      right: auto;
      left: 0.5rem;
      bottom: 0.5rem;
    }
  }

  @media (pointer: coarse) {
    button {
      min-height: 2.75rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    button,
    .bar span {
      transition: none;
    }
  }
</style>
