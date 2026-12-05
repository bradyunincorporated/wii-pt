<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { NormalizedLandmark, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
  import { createTracker, drawPose, setMode, summarize, type PoseSummary, type Tracker } from "./lib/pose";
  import { captureVideoFrame, createVoiceController, type VoiceState } from "./lib/voice";
  import { createKinematicsAnalyzer, type MovementVisualFrame } from "./lib/visuals/kinematics";
  import {
    loadVisualPrefs,
    saveVisualPrefs,
    type CoachingVisualsPrefs,
    type DemoTempo,
    type ExerciseId,
  } from "./lib/visuals/preferences";
  import VisualsControls from "./components/VisualsControls.svelte";
  import TargetOverlay from "./components/TargetOverlay.svelte";
  import CoachAvatarCard from "./components/CoachAvatarCard.svelte";
  import MuscleGuideCard from "./components/MuscleGuideCard.svelte";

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
  let allowSnapshots = $state(false);
  let voice = $state<VoiceState>({ phase: "idle", detail: null, error: null, snapshotStatus: null });
  let visualPrefs = $state<CoachingVisualsPrefs>(loadVisualPrefs());

  const kinematicsAnalyzer = createKinematicsAnalyzer();
  let visualFrame = $state<MovementVisualFrame>(kinematicsAnalyzer.update(null, "mini-squat"));

  function updateVisualPrefs(patch: Partial<CoachingVisualsPrefs>) {
    visualPrefs = { ...visualPrefs, ...patch };
    saveVisualPrefs(visualPrefs);
    if (visualPrefs.spatialTargets || visualPrefs.muscleGuide) {
      visualFrame = kinematicsAnalyzer.update(landmarks, visualPrefs.exercise);
    }
  }

  function refreshVisualFrame() {
    if (visualPrefs.spatialTargets || visualPrefs.muscleGuide) {
      visualFrame = kinematicsAnalyzer.update(landmarks, visualPrefs.exercise);
    }
  }

  let video: HTMLVideoElement;
  let image: HTMLImageElement;
  let canvas: HTMLCanvasElement;
  let fileInput: HTMLInputElement;
  let voiceAudio: HTMLAudioElement;

  const voiceController = createVoiceController({
    onChange: (next) => {
      voice = next;
    },
    captureFrame: () => (source === "camera" ? captureVideoFrame(video) : null),
    isSnapshotsAllowed: () => allowSnapshots,
  });

  function toggleCall() {
    if (voice.phase === "idle") {
      void voiceController.startCall();
    } else {
      voiceController.endCall();
    }
  }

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
    kinematicsAnalyzer.reset();
    visualFrame = kinematicsAnalyzer.update(null, visualPrefs.exercise);
    if (canvas) drawPose(canvas, null);
    source = "idle";
    ratio = 16 / 9;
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
    refreshVisualFrame();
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
          refreshVisualFrame();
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
    voiceController.endCall();
    reset();
    discardTracker();
  }

  onMount(() => {
    voiceController.attachAudio(voiceAudio);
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
    <section class="view" aria-label="Preview">
      <p class="strip">
        <span class="mark" class:on={source !== "idle" && !busy} aria-hidden="true"></span>
        <span class="state">{busy ? "Working" : source === "camera" ? "Live" : source === "image" ? "Image" : "Standby"}</span>
        <span class="rule" aria-hidden="true"></span>
        {#if busy}
          <span>{busy}</span>
        {:else if source !== "idle" && analyzed && inferenceMs !== null}
          <span>{summary ? `${summary.keypoints} keypoints` : "No pose"}</span>
          <span>{inferenceMs.toFixed(1)} ms</span>
          <span>{delegate}</span>
        {:else}
          <span>On device</span>
        {/if}
      </p>

      <div class="stage-row" class:with-coach={visualPrefs.coachAvatar}>
        <div class="stage" style:--ratio={ratio}>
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

          {#if visualPrefs.spatialTargets}
            <TargetOverlay
              {mirrored}
              activeMedia={source !== "idle"}
              exercise={visualPrefs.exercise}
              frame={visualFrame}
              onRecalibrate={() => {
                kinematicsAnalyzer.recalibrate();
                refreshVisualFrame();
              }}
            />
          {/if}

          {#if source === "idle"}
            <div class="idle" aria-live="polite">
              {#if busy}
                <p class="idle-title">{busy}</p>
              {:else}
                {#if problem}
                  <p class="idle-title"><span class="mark alert" aria-hidden="true"></span>{problem.title}</p>
                  <p class="idle-detail">{problem.detail}</p>
                {:else}
                  <p class="idle-title">See your pose, live</p>
                  <p class="idle-detail">Frames are read on this device and never uploaded.</p>
                {/if}
                <button class="primary" type="button" onclick={startCamera}>Start camera</button>
              {/if}
            </div>
          {/if}
        </div>

        {#if visualPrefs.coachAvatar}
          <CoachAvatarCard
            exercise={visualPrefs.exercise}
            tempo={visualPrefs.tempo}
            voicePhase={voice.phase}
            getAudioElement={() => voiceAudio ?? null}
            onSelectTempo={(tempo: DemoTempo) => updateVisualPrefs({ tempo })}
          />
        {/if}
      </div>

      {#if visualPrefs.muscleGuide}
        <MuscleGuideCard exercise={visualPrefs.exercise} frame={visualFrame} />
      {/if}
    </section>

    <aside class="panel">
      <div class="intro">
        <h1>Pose Landmarker</h1>
        <p class="lede">Tracks 33 body landmarks in real time, entirely in this browser.</p>

        <div class="controls">
          <button type="button" aria-pressed={mirrored} disabled={source === "idle"} onclick={() => (mirrored = !mirrored)}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 2v12" />
              <path d="M5.5 5 2.5 8l3 3z" />
              <path d="M10.5 5l3 3-3 3z" />
            </svg>
            Flip
          </button>
          {#if cameraOn}
            <button type="button" onclick={reset}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><rect class="solid" x="4.5" y="4.5" width="7" height="7" /></svg>
              Stop
            </button>
          {:else}
            <button type="button" onclick={startCamera}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M2.5 4.5h8v7h-8z" />
                <path d="m10.5 7 3-1.75v5.5L10.5 9" />
              </svg>
              Start camera
            </button>
          {/if}
          <button type="button" onclick={() => fileInput.click()}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 10.5v-8" />
              <path d="M5 5.5l3-3 3 3" />
              <path d="M3 10.5v3h10v-3" />
            </svg>
            Upload image
          </button>
          <input bind:this={fileInput} type="file" accept="image/*" hidden onchange={chooseImage} />
        </div>
      </div>

      <VisualsControls
        coachAvatar={visualPrefs.coachAvatar}
        spatialTargets={visualPrefs.spatialTargets}
        muscleGuide={visualPrefs.muscleGuide}
        exercise={visualPrefs.exercise}
        onToggleCoach={() => updateVisualPrefs({ coachAvatar: !visualPrefs.coachAvatar })}
        onToggleTargets={() => updateVisualPrefs({ spatialTargets: !visualPrefs.spatialTargets })}
        onToggleMuscles={() => updateVisualPrefs({ muscleGuide: !visualPrefs.muscleGuide })}
        onSelectExercise={(exercise: ExerciseId) => updateVisualPrefs({ exercise })}
      />

      <section class="voice" aria-label="Voice call">
        <h2 class="strip">
          <span class="mark" class:on={voice.phase === "live"} class:alert={Boolean(voice.error)} aria-hidden="true"></span>
          <span>Voice</span>
          <span class="rule" aria-hidden="true"></span>
          <span>{voice.phase === "live" ? voice.detail ?? "Live" : voice.phase === "connecting" ? voice.detail ?? "Connecting" : "Off"}</span>
        </h2>
        <div class="voice-row">
          <button class:primary={voice.phase === "idle"} type="button" onclick={toggleCall}>
            {#if voice.phase === "idle"}
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4.2 2.5h2.3l1 3-1.4 1.1a8.2 8.2 0 0 0 3.3 3.3l1.1-1.4 3 1v2.3a1.2 1.2 0 0 1-1.2 1.2A9.8 9.8 0 0 1 3 3.7a1.2 1.2 0 0 1 1.2-1.2z" />
              </svg>
              Call
            {:else if voice.phase === "connecting"}
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
              Cancel
            {:else}
              <svg viewBox="0 0 16 16" aria-hidden="true"><rect class="solid" x="4.5" y="4.5" width="7" height="7" /></svg>
              End call
            {/if}
          </button>
          <label class="optin">
            <input
              type="checkbox"
              bind:checked={allowSnapshots}
              onchange={() => voiceController.notifySnapshotOptIn(allowSnapshots)}
            />
            <span>Allow camera snapshots</span>
          </label>
        </div>
        {#if voice.error}
          <p class="voice-msg alert" role="alert">{voice.error}</p>
        {:else if voice.snapshotStatus}
          <p class="voice-msg" aria-live="polite">{voice.snapshotStatus}</p>
        {:else if voice.phase === "idle" && voice.detail}
          <p class="voice-msg" aria-live="polite">{voice.detail}</p>
        {:else if allowSnapshots && source !== "camera"}
          <p class="voice-msg">Snapshots only work when the live camera is running.</p>
        {/if}
        <audio bind:this={voiceAudio} autoplay playsinline></audio>
      </section>

      <section class="readout">
        <h2 class="strip">
          <span>Visibility</span>
          <span class="rule" aria-hidden="true"></span>
          {#if summary}<span>{summary.worldJoints} 3D joints</span>{/if}
        </h2>
        {#if summary}
          <dl class="rows">
            <div class="row mean">
              <dt>Mean</dt>
              <div class="bar" aria-hidden="true"><span style:width={percent(summary.visibility)}></span></div>
              <dd>{percent(summary.visibility)}</dd>
            </div>
            {#each summary.regions as region (region.name)}
              <div class="row">
                <dt>{region.name}</dt>
                <div class="bar" aria-hidden="true"><span style:width={percent(region.visibility)}></span></div>
                <dd>{percent(region.visibility)}</dd>
              </div>
            {/each}
          </dl>
        {:else if analyzed}
          <p class="hint">
            <strong>No pose in frame.</strong>
            {source === "camera"
              ? "Step back until your head, hips and feet are all in view."
              : "No person was found in this image. Try one that shows a whole body."}
          </p>
        {:else}
          <p class="hint">Start the camera or upload an image to see how clearly each part of the body is tracked.</p>
        {/if}
      </section>
    </aside>

    <footer class="note">
      <p>MediaPipe Pose Landmarker (lite) runs on this device. Camera frames stay local unless you opt in to on-demand voice snapshots.</p>
    </footer>
  </main>
</div>

<style>
  .page {
    max-width: 78rem;
    margin: 0 auto;
    padding: clamp(0.75rem, 2.5vw, 2rem);
  }

  .masthead {
    padding: 0 0 0.875rem;
  }

  .wordmark {
    font-weight: 600;
    font-size: 0.9375rem;
    letter-spacing: -0.01em;
  }

  .demo {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 23rem;
    grid-template-areas: "view panel" "note note";
    background: var(--surface);
    border: 1px solid var(--line);
  }

  /* The mono label row that heads a block: label, hairline, figures. */
  .strip {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin: 0;
    color: var(--muted);
    font-family: var(--mono);
    font-size: 0.6875rem;
    font-weight: 400;
    line-height: 1;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .rule {
    flex: 1;
    min-width: 0.75rem;
    height: 1px;
    background: var(--line);
  }

  .mark {
    flex: none;
    width: 0.4375rem;
    height: 0.4375rem;
    border: 1px solid var(--muted);
    transform: rotate(45deg);
  }

  .mark.on {
    border-color: var(--ink);
    background: var(--ink);
  }

  .mark.alert {
    border-color: var(--alert);
    background: var(--alert);
  }

  .view {
    grid-area: view;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .stage-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    flex: 1;
    min-width: 0;
  }

  .stage-row.with-coach {
    grid-template-columns: minmax(0, 1fr) 16rem;
  }

  .stage-row.with-coach .stage {
    height: 100%;
    max-height: none;
  }

  .view > .strip {
    height: 2.25rem;
    padding: 0 0.875rem;
    border-bottom: 1px solid var(--line);
  }

  .view > .strip .mark {
    margin-right: -0.25rem;
  }

  .state {
    color: var(--ink);
  }

  /* The stage letterboxes; the frame inside takes the media's exact aspect ratio,
     so the video, image and canvas always share one box. */
  .stage {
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

  .idle {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
    text-align: center;
  }

  /* Viewfinder corners: the empty stage reads as a camera waiting, not a blank box. */
  .idle::before,
  .idle::after {
    content: "";
    position: absolute;
    inset: 0.875rem;
    pointer-events: none;
    --tick: 1.125rem;
    --ink-line: var(--dim);
    background:
      linear-gradient(var(--ink-line) 0 0) top left / var(--tick) 1px,
      linear-gradient(var(--ink-line) 0 0) top left / 1px var(--tick),
      linear-gradient(var(--ink-line) 0 0) bottom right / var(--tick) 1px,
      linear-gradient(var(--ink-line) 0 0) bottom right / 1px var(--tick);
    background-repeat: no-repeat;
  }

  .idle::after {
    transform: scaleX(-1);
  }

  .idle p {
    margin: 0;
    max-width: 26rem;
    text-wrap: balance;
  }

  .idle-title {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    font-size: 1.125rem;
    font-weight: 500;
    letter-spacing: -0.015em;
  }

  .idle-detail {
    margin-top: 0.375rem;
    color: var(--muted);
    font-size: 0.875rem;
  }

  .panel {
    grid-area: panel;
    display: flex;
    flex-direction: column;
    min-width: 0;
    border-left: 1px solid var(--line);
  }

  .intro {
    padding: 1rem 1rem 1.125rem;
    border-bottom: 1px solid var(--line);
  }

  h1 {
    margin: 0;
    font-size: 1.125rem;
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.3;
  }

  .lede {
    margin: 0.25rem 0 0;
    color: var(--muted);
    font-size: 0.875rem;
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    margin-top: 1rem;
  }

  button {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2rem;
    padding: 0 0.7rem 0 0.55rem;
    border: 1px solid var(--line-strong);
    border-radius: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 0.8125rem;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 0.12s ease-out,
      border-color 0.12s ease-out;
  }

  button:hover:not(:disabled) {
    border-color: var(--ink);
    background: var(--raised);
  }

  button:active:not(:disabled) {
    background: var(--line);
  }

  button:disabled {
    border-color: var(--line);
    color: var(--dim);
    cursor: not-allowed;
  }

  button[aria-pressed="true"]:not(:disabled) {
    border-color: var(--ink);
    background: var(--raised);
  }

  button svg {
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.25;
    stroke-linejoin: miter;
  }

  button svg .solid {
    fill: currentColor;
    stroke: none;
  }

  button.primary {
    min-height: 2.5rem;
    margin-top: 1.25rem;
    padding: 0 1.125rem;
    border-color: var(--ink);
    background: var(--ink);
    color: var(--bg);
  }

  button.primary:hover {
    background: transparent;
    color: var(--ink);
  }

  .readout {
    padding: 1rem;
  }

  .rows {
    display: grid;
    gap: 0.625rem;
    margin: 0.875rem 0 0;
  }

  .row {
    display: grid;
    grid-template-columns: 6.75rem minmax(0, 1fr) 2.75rem;
    align-items: center;
    column-gap: 0.75rem;
    font-size: 0.8125rem;
    line-height: 1.4;
  }

  dt {
    color: var(--muted);
  }

  dd {
    margin: 0;
    font-family: var(--mono);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .row.mean {
    padding-bottom: 0.625rem;
    border-bottom: 1px solid var(--line);
  }

  .row.mean dt {
    color: var(--ink);
    font-weight: 500;
  }

  .bar {
    height: 0.25rem;
    background: var(--line);
  }

  .bar span {
    display: block;
    height: 100%;
    background: var(--ink);
    transition: width 0.25s cubic-bezier(0.16, 1, 0.3, 1);
  }

  .hint {
    margin: 0.875rem 0 0;
    max-width: 38ch;
    color: var(--muted);
    font-size: 0.875rem;
  }

  .hint strong {
    color: var(--ink);
    font-weight: 500;
  }

  .voice {
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--line);
  }

  .voice-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    margin-top: 0.75rem;
  }

  .optin {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--muted);
    font-size: 0.8125rem;
    cursor: pointer;
    user-select: none;
  }

  .optin input {
    accent-color: var(--ink);
    margin: 0;
  }

  .voice-msg {
    margin: 0.625rem 0 0;
    color: var(--muted);
    font-size: 0.8125rem;
  }

  .voice-msg.alert {
    color: var(--alert);
  }

  .note {
    grid-area: note;
    padding: 0.625rem 0.875rem;
    border-top: 1px solid var(--line);
  }

  .note p {
    margin: 0;
    color: var(--muted);
    font-size: 0.75rem;
  }

  @media (max-width: 56rem) {
    .demo {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "view" "panel" "note";
    }

    .stage-row.with-coach {
      grid-template-columns: minmax(0, 1fr);
    }

    .stage {
      max-height: 68svh;
    }

    .panel {
      border-left: 0;
      border-top: 1px solid var(--line);
    }
  }

  @media (pointer: coarse) {
    button {
      min-height: 2.75rem;
      padding: 0 0.9rem 0 0.75rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    button,
    .bar span {
      transition: none;
    }
  }
</style>
