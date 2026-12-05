import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { MovementVisualFrame } from "./kinematics";
import {
  EXERCISE_MUSCLES,
  type CameraPreset,
  type MuscleGroupId,
  type MuscleRole,
} from "./muscle-catalog";
import type { ExerciseId } from "./preferences";

const ANATOMY_URL = "/anatomy/bodyparts3d-muscles.glb";

const COLOR_SHELL = new THREE.Color(0x94a3b8);
const COLOR_INACTIVE = new THREE.Color(0x363b42);
const COLOR_PRIMARY = new THREE.Color(0x6ee7ff);
const COLOR_STABILIZER = new THREE.Color(0x38bdf8);
const COLOR_CAUTION = new THREE.Color(0xff9b54);
const COLOR_SELECTED = new THREE.Color(0xf8fafc);

export interface MuscleGuideEngineOptions {
  host: HTMLElement;
  exercise: ExerciseId;
  selectedMuscle: MuscleGroupId | null;
  reducedMotion: boolean;
  onProgress?: (pct: number) => void;
  onPickMuscle?: (id: MuscleGroupId | null) => void;
}

export interface MuscleGuideEngine {
  updateState: (
    exercise: ExerciseId,
    frame: MovementVisualFrame,
    selectedMuscle: MuscleGroupId | null,
  ) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  resize: (width: number, height: number) => void;
  destroy: () => void;
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export async function createMuscleGuideEngine(opts: MuscleGuideEngineOptions): Promise<MuscleGuideEngine> {
  if (!hasWebGL()) {
    throw new Error("WebGL unavailable");
  }

  let destroyed = false;
  const rect = opts.host.getBoundingClientRect();
  let width = Math.max(1, Math.round(rect.width || 360));
  let height = Math.max(1, Math.round(rect.height || 300));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 20);
  camera.position.set(0.68, 0.08, 3.12);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(width, height, false);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.display = "block";
  opts.host.appendChild(renderer.domElement);

  const ambient = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 1.65);
  const keyLight = new THREE.DirectionalLight(0xf8fafc, 1.85);
  keyLight.position.set(1.8, 2.4, 2.6);
  const backLight = new THREE.DirectionalLight(0xbae6fd, 1.15);
  backLight.position.set(-1.6, 1.5, -2.5);
  scene.add(ambient, keyLight, backLight);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableDamping = !opts.reducedMotion;
  controls.dampingFactor = 0.1;
  controls.minDistance = 1.4;
  controls.maxDistance = 4.0;
  controls.target.set(0, 0.02, 0);
  controls.update();

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  let gltf;
  try {
    gltf = await loader.loadAsync(ANATOMY_URL, (ev) => {
      if (destroyed || !opts.onProgress) return;
      if (ev.lengthComputable && ev.total > 0) {
        opts.onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    });
  } catch (err) {
    controls.dispose();
    renderer.dispose();
    renderer.getContext()?.getExtension("WEBGL_lose_context")?.loseContext();
    renderer.domElement.remove();
    throw err;
  }

  if (destroyed) {
    controls.dispose();
    renderer.dispose();
    renderer.getContext()?.getExtension("WEBGL_lose_context")?.loseContext();
    renderer.domElement.remove();
    throw new Error("Aborted");
  }

  const muscleMaterials = new Map<MuscleGroupId, THREE.MeshStandardMaterial>();
  const pickableMeshes: THREE.Mesh[] = [];

  gltf.scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const rawName = (obj.name || obj.parent?.name || "").trim();
    if (rawName === "body_shell") {
      obj.material = new THREE.MeshStandardMaterial({
        color: COLOR_SHELL,
        transparent: true,
        opacity: 0.14,
        roughness: 0.45,
        metalness: 0.05,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      obj.renderOrder = 2;
      return;
    }

    const groupId = rawName as MuscleGroupId;
    const mat = new THREE.MeshStandardMaterial({
      color: COLOR_INACTIVE.clone(),
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
      roughness: 0.52,
      metalness: 0.08,
    });
    obj.material = mat;
    obj.userData.muscleId = groupId;
    obj.renderOrder = 1;
    muscleMaterials.set(groupId, mat);
    pickableMeshes.push(obj);
  });

  scene.add(gltf.scene);

  // Pointer click picking (distinguishing click from orbit drag)
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downX = 0;
  let downY = 0;

  const onPointerDown = (ev: PointerEvent) => {
    downX = ev.clientX;
    downY = ev.clientY;
  };

  const onPointerUp = (ev: PointerEvent) => {
    if (destroyed || !opts.onPickMuscle) return;
    if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return;
    const bounds = renderer.domElement.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    pointer.x = ((ev.clientX - bounds.left) / bounds.width) * 2 - 1;
    pointer.y = -((ev.clientY - bounds.top) / bounds.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(pickableMeshes, false);
    const hitId = (hits[0]?.object?.userData?.muscleId as MuscleGroupId | undefined) ?? null;
    opts.onPickMuscle(hitId);
  };

  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointerup", onPointerUp);

  let needsRender = true;
  let camTransition: {
    targetPos: THREE.Vector3;
    targetLook: THREE.Vector3;
  } | null = null;

  controls.addEventListener("change", () => {
    needsRender = true;
  });

  function setCameraPreset(preset: CameraPreset) {
    if (destroyed) return;
    const look = new THREE.Vector3(0, 0.02, 0);
    let pos: THREE.Vector3;
    if (preset === "front") {
      pos = new THREE.Vector3(0.0, 0.08, 3.15);
    } else if (preset === "back") {
      pos = new THREE.Vector3(0.0, 0.08, -3.15);
    } else {
      pos = new THREE.Vector3(0.84, 0.08, 3.02);
    }

    if (opts.reducedMotion) {
      camera.position.copy(pos);
      controls.target.copy(look);
      controls.update();
      needsRender = true;
    } else {
      camTransition = { targetPos: pos, targetLook: look };
      needsRender = true;
    }
  }

  function applyMuscleHighlights(
    exercise: ExerciseId,
    frame: MovementVisualFrame,
    selectedMuscle: MuscleGroupId | null,
  ) {
    if (destroyed) return;

    const liveEffort =
      frame.hasPose && frame.framingReady
        ? exercise === "mini-squat"
          ? Math.min(1, Math.max(0.25, frame.squatProgress))
          : Math.min(1, Math.max(0.25, frame.armRaiseProgress))
        : 0.65;

    const shrugLevel =
      frame.hasPose && exercise === "side-arm-raise"
        ? frame.isShrugging
          ? 0.95
          : Math.max(frame.leftShrugDelta, frame.rightShrugDelta) * 0.6
        : 0.18;

    const roleByMuscle = new Map<MuscleGroupId, MuscleRole>();
    for (const item of EXERCISE_MUSCLES[exercise]) {
      roleByMuscle.set(item.id, item.role);
    }
    if (exercise === "side-arm-raise") {
      roleByMuscle.set("deltoid_stabilizers", "stabilizer");
    }

    for (const [id, mat] of muscleMaterials.entries()) {
      const role = roleByMuscle.get(id) ?? null;
      const isSelected = selectedMuscle === id;

      if (!role && !isSelected) {
        mat.color.copy(COLOR_INACTIVE);
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
        continue;
      }

      if (role === "caution") {
        const intensity = isSelected ? 0.85 : shrugLevel;
        mat.color.copy(COLOR_INACTIVE).lerp(COLOR_CAUTION, Math.min(1, 0.25 + intensity * 0.75));
        mat.emissive.copy(COLOR_CAUTION);
        mat.emissiveIntensity = isSelected ? 0.65 : frame.isShrugging ? 0.75 : 0.12;
      } else if (role === "primary") {
        const strength = isSelected ? 1 : liveEffort;
        mat.color.copy(COLOR_INACTIVE).lerp(COLOR_PRIMARY, 0.45 + strength * 0.55);
        mat.emissive.copy(isSelected ? COLOR_SELECTED : COLOR_PRIMARY);
        mat.emissiveIntensity = isSelected ? 0.55 : 0.22 + strength * 0.48;
      } else if (role === "stabilizer") {
        const strength = isSelected ? 0.95 : liveEffort * 0.65;
        mat.color.copy(COLOR_INACTIVE).lerp(COLOR_STABILIZER, 0.3 + strength * 0.5);
        mat.emissive.copy(isSelected ? COLOR_SELECTED : COLOR_STABILIZER);
        mat.emissiveIntensity = isSelected ? 0.5 : 0.12 + strength * 0.26;
      } else if (isSelected) {
        mat.color.copy(COLOR_PRIMARY);
        mat.emissive.copy(COLOR_SELECTED);
        mat.emissiveIntensity = 0.5;
      }
    }

    needsRender = true;
  }

  let rafId: number | null = null;
  let lastTick = 0;

  function tick(now: number) {
    if (destroyed) return;
    rafId = requestAnimationFrame(tick);
    if (now - lastTick < 32) return;
    lastTick = now;

    if (camTransition) {
      camera.position.lerp(camTransition.targetPos, 0.18);
      controls.target.lerp(camTransition.targetLook, 0.18);
      controls.update();
      needsRender = true;
      if (camera.position.distanceTo(camTransition.targetPos) < 0.015) {
        camera.position.copy(camTransition.targetPos);
        controls.target.copy(camTransition.targetLook);
        camTransition = null;
      }
    } else if (controls.enableDamping) {
      if (controls.update()) {
        needsRender = true;
      }
    }

    if (needsRender) {
      renderer.render(scene, camera);
      needsRender = false;
    }
  }

  applyMuscleHighlights(
    opts.exercise,
    {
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
      targetHipDropNorm: 0.2,
      squatProgress: 0,
      lateralOffsetNorm: 0,
      lateralCentered: true,
      kneeInwardDrift: false,
      leftAbductionDeg: 0,
      rightAbductionDeg: 0,
      peakAbductionDeg: 0,
      targetAbductionDeg: 85,
      armRaiseProgress: 0,
      leftShrugDelta: 0,
      rightShrugDelta: 0,
      isShrugging: false,
      trunkTiltDeg: 0,
      shoulderCeilingY: null,
    },
    opts.selectedMuscle,
  );
  opts.onProgress?.(100);
  rafId = requestAnimationFrame(tick);

  return {
    updateState(exercise, frame, selectedMuscle) {
      applyMuscleHighlights(exercise, frame, selectedMuscle);
    },
    setCameraPreset,
    resize(nextW, nextH) {
      if (destroyed) return;
      const w = Math.max(1, Math.round(nextW));
      const h = Math.max(1, Math.round(nextH));
      if (w === width && h === height) return;
      width = w;
      height = h;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      needsRender = true;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            for (const m of obj.material) m.dispose();
          } else {
            obj.material?.dispose();
          }
        }
      });
      renderer.dispose();
      renderer.getContext()?.getExtension("WEBGL_lose_context")?.loseContext();
      renderer.domElement.remove();
    },
  };
}
