// Puts the MediaPipe runtime, pose model, and HeadAudio lip-sync worklet/model
// where the web app serves them from its own origin.
// Sources and licences: docs/pose-landmarker.md and docs/coaching-visuals.md.
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const MODEL_SHA256 = "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a";

const out = resolve("apps/frontend/public/mediapipe");
const wasmSource = resolve("node_modules/@mediapipe/tasks-vision/wasm");
const headAudioSource = resolve("node_modules/@met4citizen/headaudio/dist");
const modelPath = resolve(out, "pose_landmarker_lite.task");

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

await mkdir(resolve(out, "wasm"), { recursive: true });
for (const file of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) {
  await copyFile(resolve(wasmSource, file), resolve(out, "wasm", file));
}

await mkdir(resolve(out, "headaudio"), { recursive: true });
for (const file of ["headworklet.min.mjs", "model-en-mixed.bin"]) {
  await copyFile(resolve(headAudioSource, file), resolve(out, "headaudio", file));
}

const existing = await readFile(modelPath).catch(() => null);
if (!existing || sha256(existing) !== MODEL_SHA256) {
  console.log(`Downloading ${MODEL_URL}`);
  const response = await fetch(MODEL_URL);
  if (!response.ok) throw new Error(`Model download failed with HTTP ${response.status}`);
  const model = Buffer.from(await response.arrayBuffer());
  if (sha256(model) !== MODEL_SHA256) throw new Error("Model download does not match the pinned SHA-256");
  await writeFile(`${modelPath}.part`, model);
  await rename(`${modelPath}.part`, modelPath);
}
console.log("Pose and HeadAudio assets ready in apps/frontend/public/mediapipe");
