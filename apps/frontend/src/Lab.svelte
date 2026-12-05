<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { NormalizedLandmark, PoseLandmarkerResult } from "@mediapipe/tasks-vision";
  import { createTracker, drawPose, setMode, summarize, type PoseSummary, type Tracker } from "./lib/pose";
  import { captureVideoFrame, createVoiceController, type MockVoiceHandle, type VoiceState } from "./lib/voice";
  import {
    DEFAULT_COACHING_TUNABLES,
    DEFAULT_PACE_TARGET,
    PACE_TARGETS,
    type PaceTargetId,
  } from "./lib/coaching-config";
  import {
    SquatTracker,
    describeRejectReason,
    type LandmarkInput,
    type RepRecord,
    type SquatFrameSnapshot,
  } from "./lib/squat-tracker";
  import {
    SideArmRaiseTracker,
    type SideArmRaiseSnapshot,
  } from "./lib/side-arm-raise-tracker";
  import {
    CoachingPolicyEngine,
    describeDeliveryBadge,
    selectComparisonPair,
    type CueRecord,
    type SessionMemory,
  } from "./lib/coaching-policy";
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

  const TARGET_OPTIONS: PaceTargetId[] = ["moderate_2s", "steady_3s", "slow_4s"];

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
  let allowVoiceCoaching = $state(false);
  let voice = $state<VoiceState>({
    phase: "idle",
    detail: null,
    error: null,
    snapshotStatus: null,
    standby: false,
    coachAudible: false,
    locallyMuted: false,
    userSpeaking: false,
  });

  // Reactive coaching state (mirrored from deterministic local engine).
  let targetId = $state<PaceTargetId>(DEFAULT_PACE_TARGET);
  let coachPaused = $state(false);
  let coachSnapshot = $state<SquatFrameSnapshot | null>(null);
  let sideArmRaiseSnapshot = $state<SideArmRaiseSnapshot | null>(null);
  let coachMemory = $state<SessionMemory>({
    set: 1,
    targetId: DEFAULT_PACE_TARGET,
    reps: [],
    cues: [],
    decisions: [],
    closedFaults: [],
    unlinkedPraiseGiven: false,
    safetyHold: { active: false, reason: null, triggeredAtS: null },
    deferredRestNote: null,
  });

  // Read-only optional coaching visuals state (isolated from local rep policy & voice engine).
  let visualPrefs = $state<CoachingVisualsPrefs>(loadVisualPrefs());
  const kinematicsAnalyzer = createKinematicsAnalyzer();
  let visualFrame = $state<MovementVisualFrame>(kinematicsAnalyzer.update(null, "mini-squat"));

  function updateVisualPrefs(patch: Partial<CoachingVisualsPrefs>) {
    const prevExercise = visualPrefs.exercise;
    visualPrefs = { ...visualPrefs, ...patch };
    saveVisualPrefs(visualPrefs);
    if (patch.exercise && patch.exercise !== prevExercise) {
      sideArmRaiseTracker.reset();
      sideArmRaiseSnapshot = null;
    }
    if (visualPrefs.spatialTargets || visualPrefs.muscleGuide) {
      visualFrame = kinematicsAnalyzer.update(landmarks, visualPrefs.exercise);
    }
  }

  function refreshVisualFrame(timestampMs?: number) {
    if (visualPrefs.spatialTargets || visualPrefs.muscleGuide) {
      visualFrame = kinematicsAnalyzer.update(landmarks, visualPrefs.exercise, timestampMs);
    }
  }

  let video: HTMLVideoElement;
  let image: HTMLImageElement;
  let canvas: HTMLCanvasElement;
  let fileInput: HTMLInputElement;
  let voiceAudio: HTMLAudioElement;

  const squatTracker = new SquatTracker(DEFAULT_COACHING_TUNABLES);
  const sideArmRaiseTracker = new SideArmRaiseTracker();

  function cloneMemory(mem: SessionMemory): SessionMemory {
    return {
      set: mem.set,
      targetId: mem.targetId,
      reps: mem.reps.map((r) => ({ ...r })),
      cues: mem.cues.map((c) => ({ ...c, evidenceReps: [...c.evidenceReps] })),
      decisions: mem.decisions.map((d) => ({ ...d })),
      closedFaults: [...mem.closedFaults],
      unlinkedPraiseGiven: mem.unlinkedPraiseGiven,
      safetyHold: { ...mem.safetyHold },
      deferredRestNote: mem.deferredRestNote,
    };
  }

  function syncCoachState() {
    coachMemory = cloneMemory(policyEngine.getMemory());
  }

  function buildSpokenCoachingSummary(): string | null {
    const valid = coachMemory.reps.filter((r) => r.verdict === "valid");
    if (valid.length === 0) return "No completed mini-squat reps recorded in this set yet.";
    const last = valid[valid.length - 1]!;
    const tgt = PACE_TARGETS[coachMemory.targetId];
    return `Set ${coachMemory.set}: ${valid.length} valid mini-squat reps. Latest rep #${last.validIndex}: lower ${last.descentS.toFixed(2)}s, bottom pause ${last.bottomDwellS.toFixed(2)}s, rise ${last.ascentS.toFixed(2)}s (practice target ${tgt.controlledMinS.toFixed(1)}s+ lower).`;
  }

  const voiceController = createVoiceController({
    onChange: (next) => {
      voice = next;
      syncCoachState();
    },
    captureFrame: () => (source === "camera" ? captureVideoFrame(video) : null),
    isSnapshotsAllowed: () => allowSnapshots,
    isCoachingAllowed: () => allowVoiceCoaching,
    getCoachingSummary: buildSpokenCoachingSummary,
    onUserSpeechChange: (speaking, ts) => {
      policyEngine.onUserSpeechState(speaking, ts);
      syncCoachState();
    },
    onCoachAudioStart: (ts) => {
      policyEngine.onCoachAudioStarted(ts);
      syncCoachState();
    },
    onCoachAudioEnd: (ts) => {
      policyEngine.onCoachAudioFinished(ts);
      syncCoachState();
    },
    onCommentaryAppended: (cueId) => {
      policyEngine.onCommentaryAppendedAck(cueId);
      syncCoachState();
    },
    onSafetyPhrase: (keyword, ts) => {
      squatTracker.cancelCandidate();
      policyEngine.triggerSafetyHold(`Spoken stop trigger ("${keyword}")`, ts);
      syncCoachState();
    },
    onHangup: (ts) => {
      policyEngine.onVoiceHangup(ts);
      syncCoachState();
    },
  });

  const policyEngine = new CoachingPolicyEngine(
    {
      canSendVoiceCue: () => voice.phase === "live" && allowVoiceCoaching,
      isVoiceStandby: () => voice.standby,
      sendCommentaryCue: (cueId, spokenText) => voiceController.sendProactiveCommentary(cueId, spokenText),
      sendQuietRepNote: (note) => {
        voiceController.sendQuietThinking(note);
      },
      cutVoicePlayback: () => {
        voiceController.cutCoachPlayback();
      },
    },
    DEFAULT_COACHING_TUNABLES,
    DEFAULT_PACE_TARGET,
  );

  function toggleCall() {
    if (voice.phase === "idle") {
      void voiceController.startCall();
    } else {
      voiceController.endCall();
    }
  }

  function handleVoiceCoachingToggle() {
    voiceController.notifyCoachingOptIn(allowVoiceCoaching);
    if (!allowVoiceCoaching) {
      policyEngine.onVoiceOptOut(performance.now());
      syncCoachState();
    }
  }

  function selectTarget(id: PaceTargetId) {
    targetId = id;
    policyEngine.setTarget(id);
    syncCoachState();
  }

  function toggleCoachPause() {
    coachPaused = !coachPaused;
    if (coachPaused) {
      squatTracker.cancelCandidate();
    }
    policyEngine.setPaused(coachPaused, lastPoseTimestampMs || performance.now());
    syncCoachState();
  }

  function recalibrateCoach() {
    squatTracker.resetCalibration();
    coachSnapshot = null;
    syncCoachState();
  }

  function resetCoachSet() {
    squatTracker.resetAll();
    policyEngine.startNewSet();
    coachSnapshot = null;
    syncCoachState();
  }

  function triggerSafetyStop() {
    squatTracker.cancelCandidate();
    policyEngine.triggerSafetyHold("Stopped by user", lastPoseTimestampMs || performance.now());
    syncCoachState();
  }

  function resumeFromSafetyHold() {
    policyEngine.clearSafetyHold();
    coachPaused = false;
    policyEngine.setPaused(false, lastPoseTimestampMs || performance.now());
    squatTracker.resetCalibration();
    coachSnapshot = null;
    syncCoachState();
  }

  let stream: MediaStream | null = null;
  let imageUrl: string | null = null;
  let trackerPromise: Promise<Tracker> | null = null;
  let landmarks: NormalizedLandmark[] | null = null;
  // Bumped whenever the current source ends, so async work started for an older one can tell it is stale.
  let session = 0;
  let lastStamp = 0;
  let lastPoseTimestampMs = 0;
  let lastCoachingPublishMs = 0;

  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const cameraOn = $derived(source === "camera" || starting);
  const activeTarget = $derived(PACE_TARGETS[targetId]);
  const validReps = $derived(coachMemory.reps.filter((r) => r.verdict === "valid"));
  const recentReps = $derived(coachMemory.reps.slice(-5));
  const comparison = $derived(selectComparisonPair(coachMemory));
  const voiceModeLabel = $derived(
    voice.phase === "live" && allowVoiceCoaching
      ? voice.locallyMuted
        ? "Voice muted locally"
        : voice.standby
          ? "Voice standby · captions active"
          : voice.coachAudible
            ? "Voice audible"
            : "Voice + captions"
      : "Captions only · on device",
  );

  // Latest visible cue (either waiting/sent/audible/confirmed/caption_only, or recently cut/dropped).
  const latestCue = $derived.by<CueRecord | null>(() => {
    for (let i = coachMemory.cues.length - 1; i >= 0; i -= 1) {
      const c = coachMemory.cues[i]!;
      if (c.captionShownAtS !== null || c.delivery === "dropped" || c.delivery === "waiting_stillness") {
        return c;
      }
    }
    return null;
  });

  const stageCue = $derived.by<CueRecord | null>(() => {
    for (let i = coachMemory.cues.length - 1; i >= 0; i -= 1) {
      const c = coachMemory.cues[i]!;
      if (c.captionShownAtS !== null && c.delivery !== "dropped") {
        return c;
      }
    }
    return null;
  });

  const coachHeadlineState = $derived.by<string>(() => {
    if (source === "image") return "Needs camera";
    if (source !== "camera") return "Standby";
    if (coachMemory.safetyHold.active) return "Safety hold";
    if (coachPaused) return "Paused";
    if (!coachSnapshot || !coachSnapshot.calibrated) {
      return coachSnapshot?.phase === "calibrating" ? "Calibrating" : "Framing";
    }
    if (coachSnapshot.phase === "descending") return "Lowering";
    if (coachSnapshot.phase === "bottom") return "Bottom";
    if (coachSnapshot.phase === "ascending") return "Rising";
    return validReps.length > 0 ? `Ready · ${validReps.length} reps` : "Ready";
  });

  function paceStatus(rep: RepRecord): { label: string; tone: "steady" | "warn" | "neutral" } {
    if (rep.descentS < activeTarget.fastMaxS) {
      return { label: "Faster than target", tone: "warn" };
    }
    if (rep.descentS >= activeTarget.controlledMinS) {
      return { label: "Target met", tone: "steady" };
    }
    return { label: "In gap", tone: "neutral" };
  }

  function paceBarPercent(descentS: number): number {
    const scaleMax = Math.max(3.6, activeTarget.controlledMinS * 1.45);
    return Math.min(100, Math.max(6, Math.round((descentS / scaleMax) * 100)));
  }

  function formatSigned(val: number | null, unit = "", digits = 2): string {
    if (val === null) return "Abstained";
    const prefix = val > 0 ? "+" : "";
    return `${prefix}${val.toFixed(digits)}${unit}`;
  }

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
    squatTracker.cancelCandidate();
    squatTracker.resetCalibration();
    if (!coachPaused) {
      policyEngine.setPaused(true, lastPoseTimestampMs || performance.now());
      policyEngine.setPaused(false, lastPoseTimestampMs || performance.now());
    }
    coachSnapshot = null;
    syncCoachState();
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

  function feedCoachingPose(found: readonly LandmarkInput[] | null, frameTimestampMs: number, forceSync = false) {
    lastPoseTimestampMs = frameTimestampMs;
    if (coachPaused || coachMemory.safetyHold.active) {
      return;
    }
    if (visualPrefs.exercise === "side-arm-raise") {
      const frameWidth = video?.videoWidth || canvas?.width || 1280;
      const frameHeight = video?.videoHeight || canvas?.height || 720;
      const sarSnap = sideArmRaiseTracker.processFrame({
        landmarks: found,
        timestampMs: frameTimestampMs,
        frameWidth,
        frameHeight,
        displayMirrored: mirrored,
      });
      if (
        forceSync ||
        sarSnap.closedRep !== null ||
        sideArmRaiseSnapshot === null ||
        sarSnap.phase !== sideArmRaiseSnapshot.phase ||
        frameTimestampMs - lastCoachingPublishMs >= 160
      ) {
        sideArmRaiseSnapshot = sarSnap;
        lastCoachingPublishMs = frameTimestampMs;
      }
      return;
    }
    const prevCueCount = policyEngine.getMemory().cues.length;
    const snap = squatTracker.processFrame(found, frameTimestampMs);
    policyEngine.stepFrame(snap);

    const cueChanged = policyEngine.getMemory().cues.length !== prevCueCount;
    if (
      forceSync ||
      snap.closedRep !== null ||
      snap.repStartedThisFrame ||
      cueChanged ||
      coachSnapshot === null ||
      snap.phase !== coachSnapshot.phase ||
      frameTimestampMs - lastCoachingPublishMs >= 160
    ) {
      coachSnapshot = snap;
      lastCoachingPublishMs = frameTimestampMs;
      syncCoachState();
    }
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

    squatTracker.resetAll();
    sideArmRaiseTracker.reset();
    sideArmRaiseSnapshot = null;
    policyEngine.resetSession();
    policyEngine.setTarget(targetId);
    policyEngine.setPaused(coachPaused, performance.now());
    coachSnapshot = null;
    syncCoachState();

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
    let lastTime = -1;
    let published = 0;
    let spent = 0;
    let frames = 0;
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

        // Anchor to video frame media timestamp when advancing monotonically, so tab stalls surface as gaps.
        let frameTimestampMs: number;
        if (Number.isFinite(rawMediaMs) && rawMediaMs > lastMediaMs) {
          if (mediaAnchorOffsetMs === null) {
            mediaAnchorOffsetMs = now - rawMediaMs;
          }
          lastMediaMs = rawMediaMs;
          frameTimestampMs = mediaAnchorOffsetMs + rawMediaMs;
        } else {
          frameTimestampMs = Math.max(now, lastPoseTimestampMs + 1);
        }

        const found = result.landmarks[0] ?? null;
        const after = performance.now();
        // The overlay follows every frame; the readout settles to four updates a second so it stays legible.
        if (!analyzed || (found === null) !== (summary === null) || after - published >= 250) {
          show(result, spent / frames);
          published = after;
          spent = 0;
          frames = 0;
        } else {
          landmarks = found;
          drawPose(canvas, found);
          refreshVisualFrame();
        }

        feedCoachingPose(found, frameTimestampMs);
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
    squatTracker.cancelCandidate();
    policyEngine.resetSession();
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

    // Zero-cost local synthetic verification hook, active only when ?debug=1 is present.
    let cleanupDebug: (() => void) | null = null;
    if (new URLSearchParams(window.location.search).get("debug") === "1") {
      let activeMock: MockVoiceHandle | null = null;
      const debugApi = {
        startSyntheticCamera() {
          reset();
          problem = null;
          squatTracker.resetAll();
          policyEngine.resetSession();
          policyEngine.setTarget(targetId);
          policyEngine.setPaused(coachPaused, 0);
          delegate = "CPU";
          inferenceMs = 4.2;
          mirrored = true;
          source = "camera";
          analyzed = true;
          syncCoachState();
        },
        feedPoseFrame(frameLandmarks: NormalizedLandmark[] | null, timestampMs: number) {
          landmarks = frameLandmarks;
          drawPose(canvas, frameLandmarks);
          refreshVisualFrame(timestampMs);
          summary = frameLandmarks ? summarize(frameLandmarks, 33) : null;
          analyzed = true;
          feedCoachingPose(frameLandmarks, timestampMs, true);
        },
        startMockVoice() {
          activeMock = voiceController.startMockCall();
          return activeMock;
        },
        setVoiceCoaching(allowed: boolean) {
          allowVoiceCoaching = allowed;
          handleVoiceCoachingToggle();
        },
        setAllowSnapshots(allowed: boolean) {
          allowSnapshots = allowed;
          voiceController.notifySnapshotOptIn(allowed);
        },
        setTarget(id: PaceTargetId) {
          selectTarget(id);
        },
        pauseCoach(paused: boolean) {
          if (coachPaused !== paused) toggleCoachPause();
        },
        stopCamera() {
          reset();
        },
        endCall() {
          voiceController.endCall();
        },
        getState() {
          return {
            source,
            coachPaused,
            allowVoiceCoaching,
            allowSnapshots,
            voiceModeLabel,
            coachHeadlineState,
            snapshot: coachSnapshot,
            sideArmRaiseSnapshot,
            memory: cloneMemory(policyEngine.getMemory()),
            voice: { ...voice },
            audioMuted: voiceAudio?.muted ?? false,
            sentVoiceEvents: activeMock?.sentEvents ?? [],
          };
        },
      };
      (window as unknown as Record<string, unknown>).__wiiPtCoachDebug = debugApi;
      cleanupDebug = () => {
        delete (window as unknown as Record<string, unknown>).__wiiPtCoachDebug;
      };
    }

    return () => {
      cleanupDebug?.();
      observer.disconnect();
      window.removeEventListener("pagehide", teardown);
    };
  });

  onDestroy(teardown);
</script>

<div class="page">
  <header class="masthead">
    <span class="wordmark">wii-pt</span>
    <span class="masthead-note">Standing movement practice · local pose</span>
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
                  <p class="idle-detail">Frames and mini-squat timing stay on this device. Place any support chair to your side.</p>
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
            locallyMuted={voice.locallyMuted}
            getAudioElement={() => voiceAudio ?? null}
            onSelectTempo={(tempo: DemoTempo) => updateVisualPrefs({ tempo })}
          />
        {/if}
      </div>

      {#if source === "camera"}
        <div class="stage-caption" role="status" aria-live="polite">
          {#if coachMemory.safetyHold.active}
            <div class="caption-top">
              <span class="mark alert" aria-hidden="true"></span>
              <span class="caption-mode alert-text">Safety hold</span>
              <button class="caption-action" type="button" onclick={resumeFromSafetyHold}>Clear hold &amp; recalibrate</button>
            </div>
            <p class="caption-line">Coaching paused — rest now. Stop immediately if you feel pain, dizziness, or unsteadiness.</p>
          {:else if coachPaused}
            <div class="caption-top">
              <span class="mark" aria-hidden="true"></span>
              <span class="caption-mode">Mini-squat coach paused · camera still live</span>
            </div>
            <p class="caption-line muted-line">Press Resume in the coach panel whenever you want to continue counting reps.</p>
          {:else if !coachSnapshot || !coachSnapshot.calibrated}
            <div class="caption-top">
              <span class="mark" class:on={coachSnapshot?.phase === "calibrating"} aria-hidden="true"></span>
              <span class="caption-mode">
                {coachSnapshot?.phase === "calibrating"
                  ? `Calibrating quiet stand · ${Math.round((coachSnapshot.calibrationProgress ?? 0) * 100)}%`
                  : "Framing check · front view"}
              </span>
              <span class="caption-delivery">{voiceModeLabel}</span>
            </div>
            <p class="caption-line">
              {coachSnapshot?.framingIssue ??
                "Stand tall facing the camera (light hand support beside you, never in front) for 2–3 seconds."}
            </p>
            {#if coachSnapshot?.phase === "calibrating"}
              <div class="cal-track" aria-hidden="true">
                <span style:width={`${Math.round(coachSnapshot.calibrationProgress * 100)}%`}></span>
              </div>
            {/if}
          {:else if stageCue}
            {@const badge = describeDeliveryBadge(stageCue)}
            <div class="caption-top">
              <span
                class="mark"
                class:on={stageCue.kind === "praise_linked" || stageCue.kind === "praise_streak"}
                class:warn={stageCue.kind === "correction"}
                aria-hidden="true"
              ></span>
              <span class="caption-mode">
                {stageCue.kind === "correction"
                  ? "Pace cue"
                  : stageCue.kind === "framing_hint"
                    ? "Framing note"
                    : stageCue.kind === "rest_summary"
                      ? "Rest note"
                      : "Pace observation"}
              </span>
              <span class="caption-delivery" class:confirmed={badge.confirmedAudio} class:cut={badge.mutedOrDropped}>
                {badge.label}
              </span>
            </div>
            <p class="caption-line">{stageCue.captionText}</p>
          {:else}
            <div class="caption-top">
              <span class="mark on" aria-hidden="true"></span>
              <span class="caption-mode">
                Calibrated · {activeTarget.targetDescription}
              </span>
              <span class="caption-delivery">{voiceModeLabel}</span>
            </div>
            <p class="caption-line">
              {coachSnapshot.framingIssue ??
                (validReps.length === 0
                  ? "Baseline ready. Perform a comfortable shallow mini-squat with side fingertip support if needed."
                  : `Rep #${validReps[validReps.length - 1]!.validIndex} recorded (${validReps[validReps.length - 1]!.descentS.toFixed(2)}s lower). Coach stays silent while pace stays steady.`)}
            </p>
          {/if}
        </div>
      {/if}

      {#if visualPrefs.muscleGuide}
        <MuscleGuideCard exercise={visualPrefs.exercise} frame={visualFrame} />
      {/if}
    </section>

    <aside class="panel">
      <div class="intro">
        <h1>Pose Landmarker</h1>
        <p class="lede">Tracks 33 body landmarks locally and times front-facing mini-squat reps in this browser.</p>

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

      <section class="coach" aria-label="Mini-squat coach">
        <h2 class="strip">
          <span
            class="mark"
            class:on={source === "camera" && Boolean(coachSnapshot?.calibrated) && !coachPaused && !coachMemory.safetyHold.active}
            class:alert={coachMemory.safetyHold.active}
            aria-hidden="true"
          ></span>
          <span>Mini-squat</span>
          <span class="rule" aria-hidden="true"></span>
          <span>Set {coachMemory.set} · {coachHeadlineState}</span>
        </h2>

        <div class="target-block">
          <div class="target-header">
            <span class="field-label">Lowering target (user-selected)</span>
            <span class="field-meta">&lt;{activeTarget.fastMaxS.toFixed(1)}s fast · {activeTarget.controlledMinS.toFixed(1)}s+ steady</span>
          </div>
          <div class="target-buttons" role="group" aria-label="Select practice lowering pace target">
            {#each TARGET_OPTIONS as optId (optId)}
              {@const opt = PACE_TARGETS[optId]}
              <button
                type="button"
                aria-pressed={targetId === optId}
                onclick={() => selectTarget(optId)}
              >
                {opt.label}
              </button>
            {/each}
          </div>
        </div>

        <div class="coach-controls">
          <button type="button" disabled={source !== "camera" || coachMemory.safetyHold.active} onclick={toggleCoachPause}>
            {#if coachPaused}
              <svg viewBox="0 0 16 16" aria-hidden="true"><path class="solid" d="M5 3.8 12 8l-7 4.2z" /></svg>
              Resume
            {:else}
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <rect class="solid" x="4.5" y="4" width="2.3" height="8" />
                <rect class="solid" x="9.2" y="4" width="2.3" height="8" />
              </svg>
              Pause
            {/if}
          </button>
          <button type="button" disabled={source !== "camera"} onclick={recalibrateCoach}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 2.5v3M8 10.5v3M2.5 8h3M10.5 8h3" />
              <circle cx="8" cy="8" r="2.5" />
            </svg>
            Recalibrate
          </button>
          <button type="button" disabled={coachMemory.reps.length === 0 && !coachMemory.safetyHold.active} onclick={resetCoachSet}>
            New set
          </button>
          {#if coachMemory.safetyHold.active}
            <button class="stop-btn active" type="button" onclick={resumeFromSafetyHold}>
              Clear hold
            </button>
          {:else}
            <button class="stop-btn" type="button" onclick={triggerSafetyStop}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 3.2v5.3" />
                <rect class="solid" x="7.2" y="10.5" width="1.6" height="1.6" />
              </svg>
              Pain / unsteady
            </button>
          {/if}
        </div>

        {#if source === "image"}
          <p class="coach-empty">Temporal mini-squat coaching needs a live camera stream rather than a single still image.</p>
        {:else if comparison}
          {@const latestStatus = paceStatus(comparison.latest)}
          <div class="comparison" aria-label="Rep comparison">
            <div class="comp-head">
              <span>Rep comparison</span>
              <span class="comp-sub">{activeTarget.shortLabel}</span>
            </div>

            {#if comparison.earlier}
              {@const earlierStatus = paceStatus(comparison.earlier)}
              <div class="comp-row">
                <div class="comp-top">
                  <span class="comp-label">{comparison.earlierLabel}</span>
                  <span class="comp-val" class:steady={earlierStatus.tone === "steady"} class:warn={earlierStatus.tone === "warn"}>
                    {comparison.earlier.descentS.toFixed(2)}s lower · {earlierStatus.label}
                  </span>
                </div>
                <div class="bar comp-bar" aria-hidden="true">
                  <span
                    class:steady={earlierStatus.tone === "steady"}
                    class:warn={earlierStatus.tone === "warn"}
                    style:width={`${paceBarPercent(comparison.earlier.descentS)}%`}
                  ></span>
                </div>
                <div class="comp-metrics">
                  <span>Hold {comparison.earlier.bottomDwellS.toFixed(2)}s</span>
                  <span>Rise {comparison.earlier.ascentS.toFixed(2)}s</span>
                  <span>Depth {comparison.earlier.depth.toFixed(2)}×</span>
                  <span>Shift {comparison.earlier.peakLateralShift !== null ? formatSigned(comparison.earlier.peakLateralShift * 100, "%", 0) : "Abstained"}</span>
                </div>
              </div>
            {/if}

            <div class="comp-row current">
              <div class="comp-top">
                <span class="comp-label">{comparison.latestLabel}</span>
                <span class="comp-val" class:steady={latestStatus.tone === "steady"} class:warn={latestStatus.tone === "warn"}>
                  {comparison.latest.descentS.toFixed(2)}s lower · {latestStatus.label}
                </span>
              </div>
              <div class="bar comp-bar" aria-hidden="true">
                <span
                  class:steady={latestStatus.tone === "steady"}
                  class:warn={latestStatus.tone === "warn"}
                  style:width={`${paceBarPercent(comparison.latest.descentS)}%`}
                ></span>
              </div>
              <div class="comp-metrics">
                <span>Hold {comparison.latest.bottomDwellS.toFixed(2)}s</span>
                <span>Rise {comparison.latest.ascentS.toFixed(2)}s</span>
                <span>Depth {comparison.latest.depth.toFixed(2)}×</span>
                <span>KASR Δ {formatSigned(comparison.latest.bottomKasrDelta, "", 2)}</span>
              </div>
            </div>
          </div>
        {:else}
          <p class="coach-empty">
            {source === "camera"
              ? "Stand tall for 2–3 seconds to calibrate baseline hip height, then perform shallow mini-squats."
              : "Start the camera to measure lowering tempo and compare reps locally."}
          </p>
        {/if}

        {#if recentReps.length > 0}
          <ul class="rep-log" aria-label="Recent reps in session memory">
            {#each recentReps as item (item.rep)}
              <li>
                <span class="rep-id">{item.verdict === "valid" ? `Rep #${item.validIndex}` : `Attempt ${item.rep}`}</span>
                {#if item.verdict === "valid"}
                  <span class="rep-detail">
                    {item.descentS.toFixed(2)}s down · {item.ascentS.toFixed(2)}s up{item.overlappedCueId ? " · overlapped cue" : ""}
                  </span>
                {:else}
                  <span class="rep-detail muted">Skipped · {item.rejectReason ? describeRejectReason(item.rejectReason) : "incomplete"}</span>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}

        {#if latestCue && (latestCue.delivery === "dropped" || latestCue.delivery === "waiting_stillness")}
          {@const latestBadge = describeDeliveryBadge(latestCue)}
          <div class="cue-status">
            <span class="cue-badge" class:cut={latestBadge.mutedOrDropped}>
              {latestBadge.label}
            </span>
          </div>
        {/if}

        <p class="safety-note">
          Stop if you feel pain, dizziness, or unsteadiness. Practice tempo feedback only — not medical judgment or a clinical chair-stand test.
        </p>
      </section>

      <section class="voice" aria-label="Voice call">
        <h2 class="strip">
          <span class="mark" class:on={voice.phase === "live"} class:alert={Boolean(voice.error)} aria-hidden="true"></span>
          <span>Voice</span>
          <span class="rule" aria-hidden="true"></span>
          <span>
            {voice.phase === "live"
              ? voice.locallyMuted
                ? "Muted locally"
                : voice.detail ?? "Live"
              : voice.phase === "connecting"
                ? voice.detail ?? "Connecting"
                : "Off · captions active"}
          </span>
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
        </div>
        <div class="consent-list">
          <label class="optin">
            <input
              type="checkbox"
              bind:checked={allowVoiceCoaching}
              onchange={handleVoiceCoachingToggle}
            />
            <span>Speak coaching cues in call (sends rep numbers, no images)</span>
          </label>
          <label class="optin">
            <input
              type="checkbox"
              bind:checked={allowSnapshots}
              onchange={() => voiceController.notifySnapshotOptIn(allowSnapshots)}
            />
            <span>Allow camera snapshots (1 still frame only when asked)</span>
          </label>
        </div>
        {#if voice.error}
          <p class="voice-msg alert" role="alert">{voice.error} On-screen coaching captions remain active.</p>
        {:else if voice.snapshotStatus}
          <p class="voice-msg" aria-live="polite">{voice.snapshotStatus}</p>
        {:else if voice.phase === "idle" && voice.detail}
          <p class="voice-msg" aria-live="polite">{voice.detail}</p>
        {:else if allowSnapshots && source !== "camera"}
          <p class="voice-msg">Snapshots only work when the live camera is running.</p>
        {:else if allowVoiceCoaching && voice.phase === "idle"}
          <p class="voice-msg">Start a call to hear spoken cues; captions already run locally.</p>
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
      <p>
        MediaPipe Pose Landmarker (lite) and mini-squat rep timing run on this device. Camera frames never leave the browser unless you enable on-demand snapshots; short rep measurements only go to voice when spoken cues are opted in.
      </p>
    </footer>
  </main>
</div>

<style>
  .page {
    max-width: 82rem;
    margin: 0 auto;
    padding: 1.25rem;
  }

  .masthead {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 1rem;
    padding: 0 0 0.875rem;
  }

  .wordmark {
    font-weight: 600;
    font-size: 0.9375rem;
    letter-spacing: -0.01em;
  }

  .masthead-note {
    color: var(--muted);
    font-family: var(--mono);
    font-size: 0.6875rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .demo {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 25rem;
    grid-template-areas: "view panel" "note note";
    background: var(--surface);
    border: 1px solid var(--line);
  }

  /* The mono label row that heads a block: label, hairline, figures. */
  .strip {
    display: flex;
    align-items: center;
    gap: 0.65rem;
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
    overflow: hidden;
  }

  .strip > span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rule {
    flex: 1;
    min-width: 0.5rem;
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

  .mark.warn {
    border-color: var(--warn);
    background: var(--warn);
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
    min-height: 15rem;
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

  /* Standing-distance caption bar docked cleanly below the camera stage so ankles never clip. */
  .stage-caption {
    padding: 0.85rem 1rem 0.95rem;
    background: var(--surface);
    border-top: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
  }

  .caption-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.55rem;
    font-family: var(--mono);
    font-size: 0.6875rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
  }

  .caption-mode {
    color: var(--ink);
  }

  .caption-mode.alert-text {
    color: var(--alert);
  }

  .caption-delivery {
    margin-left: auto;
    color: var(--muted);
  }

  .caption-delivery.confirmed {
    color: var(--steady);
  }

  .caption-delivery.cut {
    color: var(--warn);
  }

  .caption-action {
    margin-left: auto;
    min-height: 1.75rem;
    padding: 0 0.6rem;
    font-size: 0.75rem;
  }

  .caption-line {
    margin: 0.375rem 0 0;
    max-width: 68ch;
    color: var(--ink);
    font-size: 1.0625rem;
    font-weight: 500;
    line-height: 1.38;
    letter-spacing: -0.01em;
  }

  .caption-line.muted-line {
    color: var(--muted);
    font-weight: 400;
  }

  .cal-track {
    height: 0.1875rem;
    margin-top: 0.5rem;
    background: var(--line);
  }

  .cal-track span {
    display: block;
    height: 100%;
    background: var(--ink);
    transition: width 0.16s ease-out;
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
    max-width: 28rem;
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
    margin-top: 0.875rem;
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
      background-color 0.15s ease-out,
      border-color 0.15s ease-out;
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
    min-height: 2.375rem;
    margin-top: 1.125rem;
    padding: 0 1.125rem;
    border-color: var(--ink);
    background: var(--ink);
    color: var(--bg);
  }

  .voice-row button.primary {
    margin-top: 0;
    min-height: 2rem;
    padding: 0 0.85rem 0 0.65rem;
  }

  button.primary:hover {
    background: transparent;
    color: var(--ink);
  }

  .coach {
    padding: 1rem;
    border-bottom: 1px solid var(--line);
  }

  .target-block {
    margin-top: 0.875rem;
  }

  .target-header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.45rem;
  }

  .field-label {
    color: var(--muted);
    font-size: 0.75rem;
  }

  .field-meta {
    color: var(--muted);
    font-family: var(--mono);
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
  }

  .target-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .target-buttons button {
    padding: 0 0.6rem;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  .coach-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    margin-top: 0.65rem;
  }

  .coach-controls button {
    padding: 0 0.6rem;
    font-size: 0.75rem;
  }

  .stop-btn {
    border-color: var(--alert);
    color: var(--ink);
  }

  .stop-btn.active {
    background: var(--raised);
    border-color: var(--ink);
  }

  .coach-empty {
    margin: 0.875rem 0 0;
    color: var(--muted);
    font-size: 0.8125rem;
    line-height: 1.45;
  }

  .comparison {
    margin-top: 0.875rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--line);
  }

  .comp-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    font-family: var(--mono);
    font-size: 0.6875rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
  }

  .comp-sub {
    color: var(--ink);
  }

  .comp-row {
    margin-top: 0.65rem;
  }

  .comp-row.current {
    padding-top: 0.65rem;
    border-top: 1px solid var(--line);
  }

  .comp-top {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
    font-size: 0.8125rem;
  }

  .comp-label {
    color: var(--muted);
  }

  .comp-row.current .comp-label {
    color: var(--ink);
    font-weight: 500;
  }

  .comp-val {
    font-family: var(--mono);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }

  .comp-val.steady {
    color: var(--steady);
  }

  .comp-val.warn {
    color: var(--warn);
  }

  .comp-bar {
    margin: 0.35rem 0;
    height: 0.3125rem;
  }

  .bar span.steady {
    background: var(--steady);
  }

  .bar span.warn {
    background: var(--warn);
  }

  .comp-metrics {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem 0.75rem;
    color: var(--muted);
    font-family: var(--mono);
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
  }

  .rep-log {
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0.625rem 0 0;
    border-top: 1px solid var(--line);
    display: grid;
    gap: 0.3rem;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  .rep-log li {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .rep-id {
    color: var(--ink);
    font-family: var(--mono);
    font-size: 0.6875rem;
  }

  .rep-detail {
    color: var(--muted);
    font-family: var(--mono);
    font-size: 0.6875rem;
    text-align: right;
  }

  .rep-detail.muted {
    color: var(--muted);
  }

  .cue-status {
    margin-top: 0.75rem;
    padding: 0.6rem 0.65rem;
    background: var(--stage);
    border: 1px solid var(--line);
  }

  .cue-badge {
    display: inline-block;
    font-family: var(--mono);
    font-size: 0.6875rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--muted);
  }

  .cue-badge.cut {
    color: var(--warn);
  }

  .safety-note {
    margin: 0.75rem 0 0;
    color: var(--muted);
    font-size: 0.75rem;
    line-height: 1.4;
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
    transition: width 0.2s cubic-bezier(0.16, 1, 0.3, 1);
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
    padding: 1rem;
    border-bottom: 1px solid var(--line);
  }

  .voice-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    margin-top: 0.75rem;
  }

  .consent-list {
    display: grid;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  .optin {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    color: var(--muted);
    font-size: 0.8125rem;
    line-height: 1.35;
    cursor: pointer;
    user-select: none;
  }

  .optin input {
    accent-color: var(--ink);
    margin: 0.15rem 0 0;
    flex: none;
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
    max-width: 75ch;
    color: var(--muted);
    font-size: 0.75rem;
  }

  @media (max-width: 60rem) {
    .demo {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "view" "panel" "note";
    }

    .stage-row.with-coach {
      grid-template-columns: minmax(0, 1fr);
    }

    .stage {
      min-height: 16rem;
      max-height: 68svh;
    }

    .panel {
      border-left: 0;
      border-top: 1px solid var(--line);
    }

    .masthead {
      flex-wrap: wrap;
    }
  }

  @media (max-width: 30rem) {
    .page {
      padding: 0.625rem;
    }

    .stage-caption {
      padding: 0.55rem 0.7rem 0.65rem;
    }

    .caption-line {
      font-size: 0.9375rem;
    }

    .caption-delivery {
      margin-left: 0;
      width: 100%;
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
    .bar span,
    .cal-track span {
      transition: none;
    }
  }
</style>
