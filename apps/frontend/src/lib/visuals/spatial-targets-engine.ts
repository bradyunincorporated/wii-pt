import { Application, Graphics } from "pixi.js";
import type { MovementVisualFrame } from "./kinematics";
import type { ExerciseId } from "./preferences";

const COLOR_BACKING = 0x111315;
const COLOR_LINE = 0xcbd5e1;
const DEFAULT_COLOR_TARGET = 0x7ce8ff;
const DEFAULT_COLOR_TARGET_BRIGHT = 0xe6fbff;
const COLOR_ALERT = 0xff9b54;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

export interface SpatialTargetsEngine {
  renderFrame: (
    frame: MovementVisualFrame,
    exercise: ExerciseId,
    activeMedia: boolean,
    reducedMotion: boolean,
  ) => void;
  resize: (width: number, height: number) => void;
  destroy: () => void;
}

function hasWebGLSupport(): boolean {
  try {
    const test = document.createElement("canvas");
    return Boolean(test.getContext("webgl2") || test.getContext("webgl"));
  } catch {
    return false;
  }
}

export interface SpatialTargetsOptions {
  /** Colours for the arcs; the lab view's are used when left out. */
  target?: number;
  targetBright?: number;
  /** The guided session leaves out the lab's shoulder line and its caution colouring. */
  shoulderCeiling?: boolean;
}

export async function createSpatialTargetsEngine(
  host: HTMLElement,
  engineOptions: SpatialTargetsOptions = {},
): Promise<SpatialTargetsEngine> {
  const COLOR_TARGET = engineOptions.target ?? DEFAULT_COLOR_TARGET;
  const COLOR_TARGET_BRIGHT = engineOptions.targetBright ?? DEFAULT_COLOR_TARGET_BRIGHT;
  const showCeiling = engineOptions.shoulderCeiling !== false;
  if (!hasWebGLSupport()) {
    throw new Error("WebGL is unavailable in this browser.");
  }

  const app = new Application();
  const rect = host.getBoundingClientRect();
  const initW = Math.max(1, Math.round(rect.width || 640));
  const initH = Math.max(1, Math.round(rect.height || 360));

  await app.init({
    preference: "webgl",
    width: initW,
    height: initH,
    backgroundAlpha: 0,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoStart: false,
  });

  // Render strictly on demand when frames or resizes arrive, saving GPU cycles when idle.
  app.ticker.stop();

  const canvas = app.canvas;
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  canvas.style.pointerEvents = "none";
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);

  const gBacking = new Graphics();
  const gGuides = new Graphics();
  const gActive = new Graphics();
  const gSparks = new Graphics();
  app.stage.addChild(gBacking, gGuides, gActive, gSparks);

  let width = initW;
  let height = initH;
  let destroyed = false;
  let wasInZone = false;
  let lastExercise: ExerciseId | null = null;
  let lastBurstAt = 0;
  let lastRenderAt = performance.now();
  let sparkRafId: number | null = null;
  let lastReducedMotion = false;
  const sparks: Spark[] = [];

  function scheduleSparkDrain() {
    if (destroyed || sparkRafId !== null || sparks.length === 0) return;
    sparkRafId = requestAnimationFrame(() => {
      sparkRafId = null;
      if (destroyed || sparks.length === 0) return;
      const now = performance.now();
      const dtSec = Math.min(0.1, Math.max(0.008, (now - lastRenderAt) / 1000));
      lastRenderAt = now;
      updateSparks(dtSec, lastReducedMotion);
      app.renderer.render(app.stage);
      if (sparks.length > 0) scheduleSparkDrain();
    });
  }

  function spawnBurst(cx: number, cy: number, count = 8) {
    const now = performance.now();
    if (now - lastBurstAt < 900) return;
    lastBurstAt = now;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + 0.2;
      const speed = 42 + (i % 2) * 22;
      sparks.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        maxLife: 0.48,
      });
    }
  }

  function updateSparks(dtSec: number, reducedMotion: boolean) {
    gSparks.clear();
    if (reducedMotion) {
      sparks.length = 0;
      return;
    }
    for (let i = sparks.length - 1; i >= 0; i -= 1) {
      const s = sparks[i]!;
      s.life += dtSec;
      if (s.life >= s.maxLife) {
        sparks.splice(i, 1);
        continue;
      }
      s.x += s.vx * dtSec;
      s.y += s.vy * dtSec;
      const t = 1 - s.life / s.maxLife;
      const r = 2.5 + t * 2.5;
      gSparks.rect(s.x - r, s.y - r, r * 2, r * 2).fill({ color: COLOR_TARGET_BRIGHT, alpha: t * 0.92 });
      gSparks.rect(s.x - r - 1, s.y - r - 1, r * 2 + 2, r * 2 + 2).stroke({
        color: COLOR_BACKING,
        width: 1.25,
        alpha: t * 0.85,
      });
    }
  }

  function strokeArc(
    g: Graphics,
    cx: number,
    cy: number,
    r: number,
    a1: number,
    a2: number,
    style: { color: number; width: number; alpha: number },
  ) {
    const lo = Math.min(a1, a2);
    const hi = Math.max(a1, a2);
    if (hi - lo < 1e-3) return;
    g.moveTo(cx + Math.cos(lo) * r, cy + Math.sin(lo) * r)
      .arc(cx, cy, r, lo, hi, false)
      .stroke({ ...style, cap: "butt" });
  }

  function drawMiniSquat(frame: MovementVisualFrame, reducedMotion: boolean) {
    const lHip = frame.leftHip!;
    const rHip = frame.rightHip!;
    const hipMidX = ((lHip.x + rHip.x) * 0.5) * width;
    const hipMidY = ((lHip.y + rHip.y) * 0.5) * height;

    const lAnk = frame.leftAnkle;
    const rAnk = frame.rightAnkle;
    const ankleMidX = lAnk && rAnk ? ((lAnk.x + rAnk.x) * 0.5) * width : hipMidX;
    const rawAnkleY = lAnk && rAnk ? ((lAnk.y + rAnk.y) * 0.5) * height : height * 0.86;
    const railY = Math.min(height - 26, Math.max(height * 0.62, rawAnkleY + 14));
    const stancePx =
      lAnk && rAnk
        ? Math.max(110, Math.min(width * 0.44, Math.abs(lAnk.x - rAnk.x) * width * 1.35))
        : Math.max(130, width * 0.28);

    const halfRail = stancePx * 0.5;
    const zoneHalf = halfRail * 0.32;

    // 1. Wii-style Lateral Alignment Rail + Balance Bubble
    gBacking
      .roundRect(ankleMidX - halfRail - 6, railY - 10, stancePx + 12, 20, 10)
      .fill({ color: COLOR_BACKING, alpha: 0.82 })
      .stroke({ color: COLOR_LINE, width: 1, alpha: 0.35 });

    // Center target bracket
    gGuides
      .roundRect(ankleMidX - zoneHalf, railY - 7, zoneHalf * 2, 14, 7)
      .fill({ color: COLOR_TARGET, alpha: 0.16 })
      .stroke({ color: COLOR_TARGET, width: 1.5, alpha: 0.85 });

    // Center notch ticks
    gGuides
      .moveTo(ankleMidX, railY - 12)
      .lineTo(ankleMidX, railY - 7)
      .moveTo(ankleMidX, railY + 7)
      .lineTo(ankleMidX, railY + 12)
      .stroke({ color: COLOR_TARGET_BRIGHT, width: 1.5, alpha: 0.9 });

    const bubbleX =
      ankleMidX + Math.max(-halfRail + 8, Math.min(halfRail - 8, frame.lateralOffsetNorm * halfRail * 1.6));

    if (frame.lateralCentered && !frame.kneeInwardDrift) {
      gActive
        .circle(bubbleX, railY, 7.5)
        .fill({ color: COLOR_TARGET_BRIGHT, alpha: 0.96 })
        .stroke({ color: COLOR_BACKING, width: 2.2, alpha: 0.95 });
      gActive.circle(bubbleX, railY, 3).fill({ color: COLOR_BACKING, alpha: 0.9 });
    } else {
      // Diamond caution shape + return arrow toward center (shape + luminance + position)
      const s = 8.5;
      gActive
        .poly([bubbleX, railY - s, bubbleX + s, railY, bubbleX, railY + s, bubbleX - s, railY])
        .fill({ color: COLOR_ALERT, alpha: 0.96 })
        .stroke({ color: COLOR_BACKING, width: 2, alpha: 0.95 });

      const dir = bubbleX > ankleMidX ? -1 : 1;
      gActive
        .moveTo(bubbleX + dir * 13, railY - 4)
        .lineTo(bubbleX + dir * 18, railY)
        .lineTo(bubbleX + dir * 13, railY + 4)
        .stroke({ color: COLOR_ALERT, width: 2, alpha: 0.95 });
    }

    // 2. Personal Practice Depth Arc cleanly outside the outer silhouette
    const torsoPx = Math.max(70, frame.torsoLength * height);
    const targetDropPx = Math.max(34, frame.targetHipDropNorm * torsoPx);
    const topY = hipMidY - frame.hipDropNorm * torsoPx;
    const arcRadius = Math.max(66, targetDropPx * 1.55);
    const outerHipX = Math.max(lHip.x, rHip.x) * width;
    const outerBodyX =
      Math.max(
        lHip.x,
        rHip.x,
        frame.leftShoulder?.x ?? lHip.x,
        frame.rightShoulder?.x ?? rHip.x,
        frame.leftElbow?.x ?? lHip.x,
        frame.rightElbow?.x ?? rHip.x,
        frame.leftWrist?.x ?? lHip.x,
        frame.rightWrist?.x ?? rHip.x,
        frame.leftKnee?.x ?? lHip.x,
        frame.rightKnee?.x ?? rHip.x,
      ) * width;
    const arcOuterX = Math.min(width - 20, Math.max(outerHipX + 68, outerBodyX + 34));
    const arcCenterX = arcOuterX - arcRadius;
    const arcCenterY = topY + targetDropPx * 0.5;
    const startAngle = -0.58;
    const endAngle = 0.58;

    strokeArc(gBacking, arcCenterX, arcCenterY, arcRadius, startAngle, endAngle, {
      color: COLOR_BACKING,
      width: 9,
      alpha: 0.8,
    });

    strokeArc(gGuides, arcCenterX, arcCenterY, arcRadius, startAngle, endAngle, {
      color: COLOR_LINE,
      width: 2,
      alpha: 0.45,
    });

    // Target sweet-spot segment near bottom of arc
    const zoneStart = startAngle + (endAngle - startAngle) * 0.78;
    strokeArc(gGuides, arcCenterX, arcCenterY, arcRadius, zoneStart, endAngle, {
      color: COLOR_TARGET,
      width: 4.5,
      alpha: 0.9,
    });

    const clampedProg = Math.min(1, Math.max(0, frame.squatProgress));
    if (clampedProg > 0.02) {
      const curAngle = startAngle + (endAngle - startAngle) * clampedProg;
      strokeArc(gActive, arcCenterX, arcCenterY, arcRadius, startAngle, curAngle, {
        color: COLOR_TARGET_BRIGHT,
        width: 3.5,
        alpha: 0.95,
      });
    }

    // Three checkpoints (33%, 66%, 100%)
    for (const step of [0.33, 0.66, 1.0]) {
      const a = startAngle + (endAngle - startAngle) * step;
      const px = arcCenterX + Math.cos(a) * arcRadius;
      const py = arcCenterY + Math.sin(a) * arcRadius;
      const hit = frame.squatProgress >= step - 0.05;
      gActive
        .circle(px, py, step === 1 ? 5.5 : 4)
        .fill({ color: hit ? COLOR_TARGET_BRIGHT : COLOR_BACKING, alpha: 0.95 })
        .stroke({ color: hit ? COLOR_BACKING : COLOR_TARGET, width: 1.75, alpha: 0.95 });
    }

    // Current depth rider
    const riderAngle = startAngle + (endAngle - startAngle) * clampedProg;
    const rx = arcCenterX + Math.cos(riderAngle) * arcRadius;
    const ry = arcCenterY + Math.sin(riderAngle) * arcRadius;
    gActive
      .rect(rx - 5, ry - 5, 10, 10)
      .fill({ color: COLOR_TARGET_BRIGHT, alpha: 1 })
      .stroke({ color: COLOR_BACKING, width: 2, alpha: 0.95 });

    const inTargetZone = frame.squatProgress >= 0.88 && frame.lateralCentered;
    if (inTargetZone && !wasInZone && !reducedMotion) {
      spawnBurst(rx, ry, 8);
    }
    wasInZone = inTargetZone;
  }

  function drawSideArmRaise(frame: MovementVisualFrame, reducedMotion: boolean) {
    const lSh = frame.leftShoulder!;
    const rSh = frame.rightShoulder!;
    const shrugging = showCeiling && frame.isShrugging;
    const torsoPx = Math.max(70, frame.torsoLength * height);
    const radius = Math.max(64, Math.min(width * 0.24, torsoPx * 0.86));

    // 1. Soft horizontal "Relaxed-Shoulder Ceiling" line above shoulders
    if (showCeiling && frame.shoulderCeilingY !== null) {
      const ceilY = frame.shoulderCeilingY * height;
      const minX = Math.max(20, Math.min(lSh.x, rSh.x) * width - radius * 0.55);
      const maxX = Math.min(width - 20, Math.max(lSh.x, rSh.x) * width + radius * 0.55);

      gBacking
        .moveTo(minX, ceilY)
        .lineTo(maxX, ceilY)
        .stroke({ color: COLOR_BACKING, width: 6, alpha: 0.78 });

      if (shrugging) {
        gActive
          .moveTo(minX, ceilY)
          .lineTo(maxX, ceilY)
          .stroke({ color: COLOR_ALERT, width: 2.75, alpha: 0.98 });

        // Downward relaxation chevrons above each shoulder
        for (const sh of [lSh, rSh]) {
          const sx = sh.x * width;
          gActive
            .moveTo(sx - 6, ceilY - 9)
            .lineTo(sx, ceilY - 3)
            .lineTo(sx + 6, ceilY - 9)
            .stroke({ color: COLOR_ALERT, width: 2.2, alpha: 0.98 });
        }
      } else {
        // Calm dashed ceiling line
        const dash = 8;
        const gap = 6;
        for (let x = minX; x < maxX; x += dash + gap) {
          gGuides
            .moveTo(x, ceilY)
            .lineTo(Math.min(maxX, x + dash), ceilY)
            .stroke({ color: COLOR_LINE, width: 1.5, alpha: 0.55 });
        }
      }
    }

    // 2. Bilateral sweeping abduction target arcs from each shoulder
    const leftSideIsImageRight = lSh.x >= rSh.x;
    const arms = [
      {
        sh: lSh,
        deg: frame.leftAbductionDeg,
        outwardRight: leftSideIsImageRight,
      },
      {
        sh: rSh,
        deg: frame.rightAbductionDeg,
        outwardRight: !leftSideIsImageRight,
      },
    ];

    let bothHit = true;
    let sparkX = 0;
    let sparkY = 0;

    for (const arm of arms) {
      const cx = arm.sh.x * width;
      const cy = arm.sh.y * height;

      // Angle 0 in canvas is +X (right), PI/2 is +Y (down)
      // Outward sweep from straight down (PI/2) to shoulder-height (~5 deg below horizontal)
      const downAngle = Math.PI * 0.5;
      const sweepSign = arm.outwardRight ? -1 : 1;
      const startA = downAngle + sweepSign * ((14 * Math.PI) / 180);
      const targetA = downAngle + sweepSign * ((frame.targetAbductionDeg * Math.PI) / 180);

      strokeArc(gBacking, cx, cy, radius, startA, targetA, {
        color: COLOR_BACKING,
        width: 8,
        alpha: 0.78,
      });

      strokeArc(gGuides, cx, cy, radius, startA, targetA, {
        color: COLOR_LINE,
        width: 2,
        alpha: 0.45,
      });

      // Highlighted target zone (72°..85°)
      const zoneStartA = downAngle + sweepSign * ((72 * Math.PI) / 180);
      strokeArc(gGuides, cx, cy, radius, zoneStartA, targetA, {
        color: shrugging ? COLOR_ALERT : COLOR_TARGET,
        width: 4.5,
        alpha: 0.9,
      });

      const clampedDeg = Math.max(14, Math.min(98, arm.deg));
      const curA = downAngle + sweepSign * ((clampedDeg * Math.PI) / 180);
      if (arm.deg > 16) {
        strokeArc(gActive, cx, cy, radius, startA, curA, {
          color: shrugging ? COLOR_ALERT : COLOR_TARGET_BRIGHT,
          width: 3.25,
          alpha: 0.95,
        });
      }

      // Checkpoints at 35°, 60°, and 85° target
      for (const degStep of [35, 60, frame.targetAbductionDeg]) {
        const a = downAngle + sweepSign * ((degStep * Math.PI) / 180);
        const px = cx + Math.cos(a) * radius;
        const py = cy + Math.sin(a) * radius;
        const reached = arm.deg >= degStep - 4;
        gActive
          .circle(px, py, degStep === frame.targetAbductionDeg ? 5.5 : 3.75)
          .fill({
            color: reached ? (shrugging ? COLOR_ALERT : COLOR_TARGET_BRIGHT) : COLOR_BACKING,
            alpha: 0.95,
          })
          .stroke({
            color: reached ? COLOR_BACKING : COLOR_TARGET,
            width: 1.75,
            alpha: 0.95,
          });
      }

      // Rider marker on arc
      const rx = cx + Math.cos(curA) * radius;
      const ry = cy + Math.sin(curA) * radius;
      sparkX = rx;
      sparkY = ry;

      if (shrugging) {
        const s = 6.5;
        gActive
          .poly([rx, ry - s, rx + s, ry, rx, ry + s, rx - s, ry])
          .fill({ color: COLOR_ALERT, alpha: 0.98 })
          .stroke({ color: COLOR_BACKING, width: 2, alpha: 0.95 });
      } else {
        gActive
          .circle(rx, ry, 5.5)
          .fill({ color: COLOR_TARGET_BRIGHT, alpha: 0.98 })
          .stroke({ color: COLOR_BACKING, width: 2, alpha: 0.95 });
      }

      if (arm.deg < 76 || shrugging) {
        bothHit = false;
      }
    }

    if (bothHit && !wasInZone && !reducedMotion) {
      spawnBurst(sparkX, sparkY, 8);
    }
    wasInZone = bothHit;
  }

  function renderFrame(
    frame: MovementVisualFrame,
    exercise: ExerciseId,
    activeMedia: boolean,
    reducedMotion: boolean,
  ) {
    if (destroyed) return;
    lastReducedMotion = reducedMotion;
    if (lastExercise !== exercise) {
      lastExercise = exercise;
      sparks.length = 0;
      gSparks.clear();
      wasInZone = false;
    }

    const now = performance.now();
    const dtSec = Math.min(0.1, Math.max(0.004, (now - lastRenderAt) / 1000));
    lastRenderAt = now;

    gBacking.clear();
    gGuides.clear();
    gActive.clear();

    if (!activeMedia || !frame.hasPose || !frame.leftShoulder || !frame.rightShoulder || !frame.leftHip || !frame.rightHip) {
      sparks.length = 0;
      gSparks.clear();
      wasInZone = false;
      app.renderer.render(app.stage);
      return;
    }

    // Dim slightly when framing is incomplete so user knows targets are waiting for full visibility
    const groupAlpha = frame.framingReady ? 1 : 0.35;
    gBacking.alpha = groupAlpha;
    gGuides.alpha = groupAlpha;
    gActive.alpha = groupAlpha;

    if (exercise === "mini-squat") {
      drawMiniSquat(frame, reducedMotion);
    } else {
      drawSideArmRaise(frame, reducedMotion);
    }

    updateSparks(dtSec, reducedMotion);
    app.renderer.render(app.stage);
    if (sparks.length > 0) scheduleSparkDrain();
  }

  function resize(nextW: number, nextH: number) {
    if (destroyed) return;
    const w = Math.max(1, Math.round(nextW));
    const h = Math.max(1, Math.round(nextH));
    if (w === width && h === height) return;
    width = w;
    height = h;
    app.renderer.resize(w, h);
    app.renderer.render(app.stage);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (sparkRafId !== null) {
      cancelAnimationFrame(sparkRafId);
      sparkRafId = null;
    }
    sparks.length = 0;
    try {
      const gl = (app.renderer as unknown as { gl?: WebGLRenderingContext | null }).gl;
      app.destroy(true, { children: true });
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      // Ignore teardown errors if context was already lost
    }
  }

  return {
    renderFrame,
    resize,
    destroy,
  };
}
