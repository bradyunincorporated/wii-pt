declare module "@met4citizen/talkinghead" {
  import type * as THREE from "three";

  export interface AvatarSpec {
    url: string;
    body?: "M" | "F";
    avatarMood?: string;
    lipsyncLang?: string;
    baseline?: Record<string, number>;
    retarget?: Record<string, unknown>;
    modelDynamicBones?: unknown[];
    avatarIdleEyeContact?: number;
    avatarIdleHeadMove?: number;
    avatarSpeakingEyeContact?: number;
    avatarSpeakingHeadMove?: number;
  }

  export interface PoseTemplate {
    standing?: boolean;
    sitting?: boolean;
    lying?: boolean;
    props: Record<string, { x: number; y: number; z: number }>;
  }

  export interface TalkingHeadOptions {
    ttsEndpoint?: string;
    lipsyncModules?: string[];
    audioCtx?: AudioContext | null;
    modelRoot?: string;
    modelPixelRatio?: number;
    modelFPS?: number;
    modelMovementFactor?: number;
    cameraView?: "full" | "mid" | "upper" | "head";
    dracoEnabled?: boolean;
    cameraDistance?: number;
    cameraX?: number;
    cameraY?: number;
    cameraRotateX?: number;
    cameraRotateY?: number;
    cameraRotateEnable?: boolean;
    cameraPanEnable?: boolean;
    cameraZoomEnable?: boolean;
    lightAmbientColor?: number;
    lightAmbientIntensity?: number;
    lightDirectColor?: number;
    lightDirectIntensity?: number;
    lightDirectPhi?: number;
    lightDirectTheta?: number;
    lightSpotIntensity?: number;
    avatarMood?: string;
    avatarMute?: boolean;
    avatarIdleEyeContact?: number;
    avatarIdleHeadMove?: number;
    avatarSpeakingEyeContact?: number;
    avatarSpeakingHeadMove?: number;
    avatarIgnoreCamera?: boolean;
    update?: ((dtMs: number) => void) | null;
  }

  export class TalkingHead {
    opt: TalkingHeadOptions;
    audioCtx: AudioContext;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer | null;
    armature: THREE.Object3D | null;
    mtAvatar: Record<string, { newvalue?: number; realtime?: number | null; needsUpdate?: boolean; value?: number }>;
    poseTemplates: Record<string, PoseTemplate>;
    poseCurrentTemplate: PoseTemplate;
    isSpeaking: boolean;

    constructor(node: HTMLElement, opt?: TalkingHeadOptions | null);
    showAvatar(
      avatar: AvatarSpec,
      onprogress?: ((event: ProgressEvent) => void) | null,
      onpreprocess?: ((gltf: unknown) => void) | null,
    ): Promise<void>;
    setView(
      view: "full" | "mid" | "upper" | "head",
      opt?: {
        cameraDistance?: number;
        cameraX?: number;
        cameraY?: number;
        cameraRotateX?: number;
        cameraRotateY?: number;
      },
    ): void;
    setLighting(opt: Record<string, number>): void;
    setMood(mood: string): void;
    playPose(name: string, onprogress?: unknown, dur?: number): void;
    setPoseFromTemplate(template: PoseTemplate, ms?: number): void;
    lookAtCamera(ms?: number): void;
    speakWithHands(): void;
    start(): void;
    stop(): void;
    dispose(): void;
  }
}

declare module "@met4citizen/headaudio/modules/headaudio.mjs" {
  export interface HeadAudioOptions {
    visemeMinMs?: number;
    visemeRampMs?: number;
    visemeEasingSharpness?: number;
    processorOptions?: Record<string, unknown>;
    parameterData?: Record<string, number>;
  }

  export class HeadAudio extends AudioWorkletNode {
    onvalue: ((key: string, value: number) => void) | null;
    onstarted: (() => void) | null;
    onended: (() => void) | null;
    constructor(audioCtx: AudioContext, options?: HeadAudioOptions | null);
    loadModel(url: string): Promise<void>;
    update(dtMs: number): void;
  }
}
