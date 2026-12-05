import * as THREE from "three";
import { TalkingHead } from "@met4citizen/talkinghead";
import { HeadAudio } from "@met4citizen/headaudio/modules/headaudio.mjs";
import type { DemoTempo, ExerciseId } from "./preferences";

const AVATAR_URL = "/coach/mpfb-coach.glb";
const WORKLET_URL = "/mediapipe/headaudio/headworklet.min.mjs";
const MODEL_URL = "/mediapipe/headaudio/model-en-mixed.bin";

const VISEME_KEYS = [
  "viseme_sil",
  "viseme_PP",
  "viseme_FF",
  "viseme_TH",
  "viseme_DD",
  "viseme_kk",
  "viseme_CH",
  "viseme_SS",
  "viseme_nn",
  "viseme_RR",
  "viseme_aa",
  "viseme_E",
  "viseme_I",
  "viseme_O",
  "viseme_U",
];

type BoneEulerMap = Record<string, [number, number, number]>;

// Calibrated against TalkingHead's 'straight' rig bone orientations
const REST_BONES: BoneEulerMap = {
  Hips: [0.047, 0.007, -0.007],
  Spine: [-0.143, -0.007, 0.005],
  Spine1: [-0.043, -0.014, 0.012],
  Spine2: [0.072, -0.013, 0.013],
  LeftShoulder: [1.62, -0.166, -1.605],
  LeftArm: [1.275, 0.544, -0.092],
  LeftForeArm: [0, 0, 0.302],
  RightShoulder: [1.615, 0.064, 1.53],
  RightArm: [1.313, -0.424, 0.131],
  RightForeArm: [0, 0, -0.317],
  LeftUpLeg: [-0.077, -0.058, 3.126],
  LeftLeg: [-0.252, 0.001, -0.018],
  LeftFoot: [1.315, -0.064, 0.315],
  RightUpLeg: [-0.083, -0.032, 3.124],
  RightLeg: [-0.272, -0.003, 0.021],
  RightFoot: [1.342, 0.076, -0.222],
};

// Comfortable shallow standing mini-squat (~48° knee bend, slight hip hinge, calm forward balance hands)
const MINI_SQUAT_PEAK: BoneEulerMap = {
  Hips: [-0.22, 0.0, 0.0],
  Spine: [0.24, 0.0, 0.0],
  Spine1: [0.08, 0.0, 0.0],
  Spine2: [0.08, 0.0, 0.0],
  LeftShoulder: [1.62, -0.14, -1.58],
  LeftArm: [0.62, 0.58, 0.18],
  LeftForeArm: [0.0, 0.0, 0.62],
  RightShoulder: [1.615, 0.05, 1.51],
  RightArm: [0.64, -0.5, -0.18],
  RightForeArm: [0.0, 0.0, -0.62],
  LeftUpLeg: [-0.95, -0.08, 3.07],
  LeftLeg: [-1.18, 0.01, -0.015],
  LeftFoot: [0.84, -0.05, 0.24],
  RightUpLeg: [-0.95, -0.02, 3.17],
  RightLeg: [-1.2, -0.01, 0.015],
  RightFoot: [0.86, 0.06, -0.18],
};

// Standing side arm raise to comfortable ~85° shoulder height, keeping trapezius/shoulders relaxed down
const SIDE_ARM_RAISE_PEAK: BoneEulerMap = {
  Hips: [0.047, 0.0, 0.0],
  Spine: [-0.12, 0.0, 0.0],
  Spine1: [-0.03, 0.0, 0.0],
  Spine2: [0.07, 0.0, 0.0],
  // Shoulders stay depressed at resting x/z so avatar models zero-shrug form
  LeftShoulder: [1.62, -0.12, -1.605],
  LeftArm: [0.08, 0.12, -0.04],
  LeftForeArm: [0.0, 0.0, 0.16],
  RightShoulder: [1.615, 0.04, 1.53],
  RightArm: [0.08, -0.12, 0.04],
  RightForeArm: [0.0, 0.0, -0.16],
  LeftUpLeg: [-0.077, -0.058, 3.105],
  LeftLeg: [-0.252, 0.001, -0.018],
  LeftFoot: [1.315, -0.064, 0.315],
  RightUpLeg: [-0.083, -0.032, 3.145],
  RightLeg: [-0.272, -0.003, 0.021],
  RightFoot: [1.342, 0.076, -0.222],
};

export interface CoachDemoTelemetry {
  phaseLabel: string;
  cycleProgress: number;
  lipSyncActive: boolean;
  speakingNow: boolean;
}

export interface CoachAvatarEngineOptions {
  host: HTMLElement;
  exercise: ExerciseId;
  tempo: DemoTempo;
  playing: boolean;
  reducedMotion: boolean;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
  onTelemetry?: (telemetry: CoachDemoTelemetry) => void;
}

export interface CoachAvatarEngine {
  setExercise: (exercise: ExerciseId) => void;
  setTempo: (tempo: DemoTempo) => void;
  setPlaying: (playing: boolean) => void;
  syncAudioElement: (audioEl: HTMLAudioElement | null, callLive: boolean, forceMuted?: boolean) => void;
  destroy: () => void;
}

function hasWebGL2(): boolean {
  try {
    return document.createElement("canvas").getContext("webgl2") !== null;
  } catch {
    return false;
  }
}

function smoothStep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * c);
}

interface CycleSample {
  blend: number;
  phaseLabel: string;
  cycleProgress: number;
}

function sampleExerciseCycle(elapsedSec: number, exercise: ExerciseId, tempo: DemoTempo): CycleSample {
  if (exercise === "mini-squat") {
    const lowerSec = tempo === "slow" ? 4.5 : 3.0;
    const holdSec = 0.65;
    const returnSec = tempo === "slow" ? 2.8 : 2.0;
    const restSec = 1.15;
    const total = lowerSec + holdSec + returnSec + restSec;
    const t = elapsedSec % total;
    const cycleProgress = t / total;

    if (t < lowerSec) {
      return {
        blend: smoothStep01(t / lowerSec),
        phaseLabel: `Lower (${lowerSec.toFixed(1)}s pace)`,
        cycleProgress,
      };
    }
    if (t < lowerSec + holdSec) {
      return {
        blend: 1,
        phaseLabel: "Bottom hold",
        cycleProgress,
      };
    }
    if (t < lowerSec + holdSec + returnSec) {
      const u = (t - lowerSec - holdSec) / returnSec;
      return {
        blend: 1 - smoothStep01(u),
        phaseLabel: "Return tall",
        cycleProgress,
      };
    }
    return {
      blend: 0,
      phaseLabel: "Tall reset",
      cycleProgress,
    };
  }

  // Side arm raise: smooth raise, brief shoulder-height pause, controlled 3.0s / 4.5s lower
  const raiseSec = tempo === "slow" ? 3.0 : 2.1;
  const holdSec = 0.75;
  const lowerSec = tempo === "slow" ? 4.5 : 3.0;
  const restSec = 1.05;
  const total = raiseSec + holdSec + lowerSec + restSec;
  const t = elapsedSec % total;
  const cycleProgress = t / total;

  if (t < raiseSec) {
    return {
      blend: smoothStep01(t / raiseSec),
      phaseLabel: "Raise to shoulder height",
      cycleProgress,
    };
  }
  if (t < raiseSec + holdSec) {
    return {
      blend: 1,
      phaseLabel: "Relaxed-shoulder hold",
      cycleProgress,
    };
  }
  if (t < raiseSec + holdSec + lowerSec) {
    const u = (t - raiseSec - holdSec) / lowerSec;
    return {
      blend: 1 - smoothStep01(u),
      phaseLabel: `Lower (${lowerSec.toFixed(1)}s pace)`,
      cycleProgress,
    };
  }
  return {
    blend: 0,
    phaseLabel: "Tall reset",
    cycleProgress,
  };
}

export async function createCoachAvatarEngine(opts: CoachAvatarEngineOptions): Promise<CoachAvatarEngine> {
  if (!hasWebGL2()) {
    throw new Error("WebGL2 unavailable");
  }

  let destroyed = Boolean(opts.signal?.aborted);
  opts.signal?.addEventListener(
    "abort",
    () => {
      destroyed = true;
    },
    { once: true },
  );
  if (destroyed) {
    throw new Error("Aborted");
  }

  // Dedicated AudioContext with safe resume/suspend guards so TalkingHead's unawaited
  // stop()/start() calls never emit unhandled InvalidStateError when closed on rapid toggle-off.
  const audioCtx = new AudioContext();
  const rawResume = audioCtx.resume.bind(audioCtx);
  const rawSuspend = audioCtx.suspend.bind(audioCtx);
  audioCtx.resume = () => (audioCtx.state === "closed" ? Promise.resolve() : rawResume().catch(() => {}));
  audioCtx.suspend = () => (audioCtx.state === "closed" ? Promise.resolve() : rawSuspend().catch(() => {}));

  const safeCloseAudio = () => {
    if (audioCtx.state !== "closed") {
      void audioCtx.close().catch(() => {});
    }
  };
  let currentExercise: ExerciseId = opts.exercise;
  let currentTempo: DemoTempo = opts.tempo;
  let isPlaying: boolean = opts.playing;
  let demoElapsedSec = 0;
  let currentBlend = 0;
  let currentTurnY = opts.exercise === "mini-squat" ? 0.38 : 0;
  let lastWallMs = performance.now();

  let headAudio: HeadAudio | null = null;
  let headAudioReady = false;
  let mediaSource: MediaStreamAudioSourceNode | null = null;
  let gateGain: GainNode | null = null;
  let attachedStream: MediaStream | null = null;
  let watchedAudioEl: HTMLAudioElement | null = null;
  let externallyMuted = false;
  let speakingNow = false;
  let lastTelemetryMs = 0;

  const restQuats = new Map<string, THREE.Quaternion>();
  const squatQuats = new Map<string, THREE.Quaternion>();
  const armQuats = new Map<string, THREE.Quaternion>();
  const tempEuler = new THREE.Euler();
  const workQuat = new THREE.Quaternion();
  const leftFootWorld = new THREE.Vector3();
  const rightFootWorld = new THREE.Vector3();

  for (const [bone, [rx, ry, rz]] of Object.entries(REST_BONES)) {
    restQuats.set(bone, new THREE.Quaternion().setFromEuler(tempEuler.set(rx, ry, rz, "XYZ")));
  }
  for (const [bone, [rx, ry, rz]] of Object.entries(MINI_SQUAT_PEAK)) {
    squatQuats.set(bone, new THREE.Quaternion().setFromEuler(tempEuler.set(rx, ry, rz, "XYZ")));
  }
  for (const [bone, [rx, ry, rz]] of Object.entries(SIDE_ARM_RAISE_PEAK)) {
    armQuats.set(bone, new THREE.Quaternion().setFromEuler(tempEuler.set(rx, ry, rz, "XYZ")));
  }

  const head = new TalkingHead(opts.host, {
    audioCtx,
    ttsEndpoint: "N/A",
    lipsyncModules: [],
    cameraView: "full",
    modelFPS: 30,
    modelPixelRatio: 1,
    modelMovementFactor: opts.reducedMotion ? 0 : 0.35,
    dracoEnabled: false,
    cameraRotateEnable: false,
    cameraPanEnable: false,
    cameraZoomEnable: false,
    lightAmbientColor: 0xffffff,
    lightAmbientIntensity: 2.2,
    lightDirectColor: 0xdbeafe,
    lightDirectIntensity: 24,
    lightDirectPhi: 0.9,
    lightDirectTheta: 2.1,
    lightSpotIntensity: 0,
    avatarMood: "neutral",
    avatarIdleEyeContact: 0.55,
    avatarIdleHeadMove: opts.reducedMotion ? 0 : 0.25,
    avatarSpeakingEyeContact: 0.8,
    avatarSpeakingHeadMove: opts.reducedMotion ? 0 : 0.4,
  });

  const boneRefs = new Map<string, THREE.Object3D>();
  let hipsRef: THREE.Object3D | null = null;
  let leftGroundRef: THREE.Object3D | null = null;
  let rightGroundRef: THREE.Object3D | null = null;

  try {
    await head.showAvatar(
      {
        url: AVATAR_URL,
        body: "F",
        avatarMood: "neutral",
        baseline: {
          headRotateX: -0.01,
          eyeBlinkLeft: 0.05,
          eyeBlinkRight: 0.05,
        },
      },
      (ev) => {
        if (destroyed || !opts.onProgress) return;
        if (ev?.lengthComputable && ev.total > 0) {
          opts.onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
        }
      },
    );
  } catch (err) {
    try {
      head.dispose();
    } catch {}
    safeCloseAudio();
    throw err;
  }

  if (destroyed) {
    try {
      head.dispose();
    } catch {}
    safeCloseAudio();
    throw new Error("Aborted");
  }

  // Keep base pose upright and steady rather than switching to lounging poses
  if (head.poseTemplates["straight"]) {
    head.setPoseFromTemplate(head.poseTemplates["straight"], 200);
  }
  head.setView("full", { cameraDistance: 0.25, cameraY: 0.02 });

  if (head.armature) {
    for (const boneName of restQuats.keys()) {
      const obj = head.armature.getObjectByName(boneName);
      if (obj) boneRefs.set(boneName, obj);
    }
    hipsRef = head.armature.getObjectByName("Hips") ?? null;
    leftGroundRef =
      head.armature.getObjectByName("LeftToe_End") ??
      head.armature.getObjectByName("LeftToeBase") ??
      head.armature.getObjectByName("LeftFoot") ??
      null;
    rightGroundRef =
      head.armature.getObjectByName("RightToe_End") ??
      head.armature.getObjectByName("RightToeBase") ??
      head.armature.getObjectByName("RightFoot") ??
      null;
  }
  lastWallMs = performance.now();

  // Initialize HeadAudio lip-sync worklet and English MFCC prototype model locally
  try {
    await head.audioCtx.audioWorklet.addModule(WORKLET_URL);
    if (!destroyed) {
      headAudio = new HeadAudio(head.audioCtx, {
        visemeMinMs: 110,
        parameterData: {
          vadGateActiveDb: -42,
          vadGateInactiveDb: -58,
        },
      });
      await headAudio.loadModel(MODEL_URL);

      headAudio.onvalue = (key: string, value: number) => {
        if (destroyed || !head.mtAvatar[key]) return;
        const muted = externallyMuted || (watchedAudioEl?.muted ?? false);
        Object.assign(head.mtAvatar[key], {
          newvalue: muted ? 0 : value,
          needsUpdate: true,
        });
      };

      let lastEnded = 0;
      headAudio.onstarted = () => {
        if (destroyed || externallyMuted || watchedAudioEl?.muted) return;
        speakingNow = true;
        head.isSpeaking = true;
        if (Date.now() - lastEnded > 160) {
          head.lookAtCamera(500);
        }
      };
      headAudio.onended = () => {
        speakingNow = false;
        head.isSpeaking = false;
        lastEnded = Date.now();
      };
      headAudioReady = true;
    }
  } catch {
    // Lip-sync degrades cleanly if AudioWorklet is blocked; tempo movement demo still works.
    headAudio = null;
    headAudioReady = false;
  }

  function resetVisemes() {
    speakingNow = false;
    head.isSpeaking = false;
    for (const key of VISEME_KEYS) {
      if (head.mtAvatar?.[key]) {
        Object.assign(head.mtAvatar[key], { newvalue: 0, needsUpdate: true });
      }
    }
  }

  function detachStream() {
    if (mediaSource) {
      try {
        mediaSource.disconnect();
      } catch {}
      mediaSource = null;
    }
    if (gateGain) {
      try {
        gateGain.disconnect();
      } catch {}
      gateGain = null;
    }
    attachedStream = null;
    resetVisemes();
  }

  function syncAudioElement(audioEl: HTMLAudioElement | null, callLive: boolean, forceMuted = false) {
    if (destroyed) return;
    watchedAudioEl = audioEl;
    externallyMuted = forceMuted;
    const isMuted = forceMuted || (audioEl?.muted ?? false);
    if (!headAudioReady || !headAudio || !callLive || !audioEl) {
      detachStream();
      return;
    }

    const rawObj = audioEl.srcObject;
    const stream = rawObj instanceof MediaStream ? rawObj : null;
    if (!stream || stream.getAudioTracks().length === 0) {
      detachStream();
      return;
    }

    if (attachedStream === stream && gateGain) {
      gateGain.gain.value = isMuted ? 0 : 1;
      if (isMuted) resetVisemes();
      return;
    }

    detachStream();
    try {
      if (head.audioCtx.state !== "running") {
        void head.audioCtx.resume().catch(() => {});
      }
      // Tap stream into HeadAudio ONLY (0 audio outputs -> zero duplicate speaker playback!)
      mediaSource = head.audioCtx.createMediaStreamSource(stream);
      gateGain = head.audioCtx.createGain();
      gateGain.gain.value = isMuted ? 0 : 1;
      mediaSource.connect(gateGain);
      gateGain.connect(headAudio);
      attachedStream = stream;
    } catch {
      detachStream();
    }
  }

  head.opt.update = (dtMs: number) => {
    if (destroyed) return;

    // 1. Update real-time WebRTC audio-driven visemes
    if (headAudio && attachedStream) {
      const muted = externallyMuted || (watchedAudioEl?.muted ?? false);
      if (gateGain) {
        gateGain.gain.value = muted ? 0 : 1;
      }
      if (muted) {
        if (speakingNow) resetVisemes();
      } else {
        headAudio.update(dtMs);
      }
    }

    // 2. Update paced full-body exercise demonstration using real wall-clock seconds
    // so 3.0s / 4.5s tempos stay exact even when device frame rate varies.
    const now = performance.now();
    const wallDtSec = Math.min(0.25, Math.max(0, (now - lastWallMs) / 1000));
    lastWallMs = now;

    let phaseLabel = "Paused · standing ready";
    let cycleProgress = 0;

    if (isPlaying) {
      demoElapsedSec += wallDtSec;
      const sample = sampleExerciseCycle(demoElapsedSec, currentExercise, currentTempo);
      currentBlend = sample.blend;
      phaseLabel = sample.phaseLabel;
      cycleProgress = sample.cycleProgress;
    } else {
      currentBlend = Math.max(0, currentBlend - wallDtSec * 1.8);
    }

    // Real PT coaching angle: slight 3/4 turn on mini-squat so hip hinge and knee bend read clearly;
    // straight-on frontal view on side arm raise so shoulder symmetry reads clearly.
    const targetTurnY = currentExercise === "mini-squat" ? 0.4 : 0;
    currentTurnY += (targetTurnY - currentTurnY) * Math.min(1, wallDtSec * 6);
    if (head.armature) {
      head.armature.rotation.y = currentTurnY;
    }

    const targetMap = currentExercise === "mini-squat" ? squatQuats : armQuats;
    if (currentBlend > 0.001) {
      for (const [boneName, boneObj] of boneRefs.entries()) {
        const qRest = restQuats.get(boneName);
        const qPeak = targetMap.get(boneName);
        if (!qRest || !qPeak) continue;
        workQuat.copy(qRest).slerp(qPeak, currentBlend);
        boneObj.quaternion.copy(workQuat);
      }

      // Plant feet cleanly onto the stage floor using live bone world coordinates
      if (head.armature && hipsRef && leftGroundRef && rightGroundRef) {
        head.armature.updateMatrixWorld(true);
        leftGroundRef.getWorldPosition(leftFootWorld);
        rightGroundRef.getWorldPosition(rightFootWorld);
        const floorDelta = Math.min(leftFootWorld.y, rightFootWorld.y) - head.armature.position.y;
        if (Number.isFinite(floorDelta)) {
          hipsRef.position.y -= floorDelta - 0.025;
        }
      }
    }

    if (opts.onTelemetry && now - lastTelemetryMs >= 120) {
      lastTelemetryMs = now;
      opts.onTelemetry({
        phaseLabel,
        cycleProgress,
        lipSyncActive: Boolean(attachedStream && headAudioReady),
        speakingNow,
      });
    }
  };

  head.start();
  opts.onProgress?.(100);

  return {
    setExercise(next: ExerciseId) {
      if (next === currentExercise) return;
      currentExercise = next;
      demoElapsedSec = 0;
    },
    setTempo(next: DemoTempo) {
      if (next === currentTempo) return;
      currentTempo = next;
      demoElapsedSec = 0;
    },
    setPlaying(next: boolean) {
      isPlaying = next;
    },
    syncAudioElement,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      detachStream();
      if (headAudio) {
        headAudio.onvalue = null;
        headAudio.onstarted = null;
        headAudio.onended = null;
        try {
          headAudio.disconnect();
        } catch {}
        headAudio = null;
      }
      try {
        head.dispose();
      } catch {}
      safeCloseAudio();
    },
  };
}
