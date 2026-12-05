<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { MovementVisualFrame } from "../lib/visuals/kinematics";
  import { prefersReducedMotion, type ExerciseId } from "../lib/visuals/preferences";
  import type { SpatialTargetsEngine } from "../lib/visuals/spatial-targets-engine";

  interface Props {
    mirrored: boolean;
    activeMedia: boolean;
    exercise: ExerciseId;
    frame: MovementVisualFrame;
    onRecalibrate: () => void;
  }

  let { mirrored, activeMedia, exercise, frame, onRecalibrate }: Props = $props();

  let canvasHost: HTMLDivElement;
  let engine: SpatialTargetsEngine | null = null;
  let loadError = $state<string | null>(null);
  let loading = $state(true);
  let mountGen = 0;

  const statusText = $derived.by(() => {
    if (loadError) return loadError;
    if (loading) return "Loading target overlay…";
    if (!activeMedia) return "Start camera or upload image to project personal targets";
    if (!frame.hasPose) return "Step into view to align personal practice targets";
    if (!frame.framingReady && frame.framingHint) return frame.framingHint;
    if (!frame.calibrated) return `Calibrating standing baseline (${Math.round(frame.calibrationProgress * 100)}%)…`;
    if (exercise === "mini-squat") {
      if (!frame.lateralCentered) return "Hip midpoint shifted — glide bubble back to center";
      if (frame.squatProgress >= 0.88) return "Target depth reached · return tall smoothly";
      return "Mini-squat target · lateral hip-ankle alignment (not force/weight)";
    }
    if (frame.isShrugging) return "Shoulders elevated — relax traps below ceiling line";
    if (frame.armRaiseProgress >= 0.88) return "Shoulder-height target reached · lower smoothly";
    return "Side arm raise target · comfortable shoulder-height arc";
  });

  const isCaution = $derived(
    Boolean(loadError) ||
      (activeMedia &&
        frame.hasPose &&
        frame.framingReady &&
        ((exercise === "mini-squat" && !frame.lateralCentered) ||
          (exercise === "side-arm-raise" && frame.isShrugging))),
  );

  $effect(() => {
    const currentFrame = frame;
    const currentExercise = exercise;
    const media = activeMedia;
    engine?.renderFrame(currentFrame, currentExercise, media, prefersReducedMotion());
  });

  onMount(() => {
    const myGen = ++mountGen;
    let resizeObserver: ResizeObserver | null = null;

    void import("../lib/visuals/spatial-targets-engine")
      .then(({ createSpatialTargetsEngine }) => {
        if (myGen !== mountGen || !canvasHost) return null;
        return createSpatialTargetsEngine(canvasHost);
      })
      .then((created) => {
        if (!created) return;
        if (myGen !== mountGen) {
          created.destroy();
          return;
        }
        engine = created;
        loading = false;
        engine.renderFrame(frame, exercise, activeMedia, prefersReducedMotion());

        resizeObserver = new ResizeObserver(() => {
          if (!canvasHost || !engine) return;
          engine.resize(canvasHost.clientWidth, canvasHost.clientHeight);
          engine.renderFrame(frame, exercise, activeMedia, prefersReducedMotion());
        });
        resizeObserver.observe(canvasHost);
      })
      .catch((err: unknown) => {
        if (myGen !== mountGen) return;
        loading = false;
        loadError =
          err instanceof Error && err.message.includes("WebGL")
            ? "Target overlay needs WebGL (unavailable on this device)."
            : "Target overlay couldn't initialize.";
      });

    return () => {
      mountGen += 1;
      resizeObserver?.disconnect();
      engine?.destroy();
      engine = null;
    };
  });

  onDestroy(() => {
    mountGen += 1;
    engine?.destroy();
    engine = null;
  });
</script>

<div class="target-layer" class:mirrored bind:this={canvasHost} aria-hidden="true"></div>

<div class="target-hud" class:idle-pos={!activeMedia} role="status" aria-live="polite">
  <span class="badge" class:caution={isCaution}>
    <span class="dot" aria-hidden="true"></span>
    <span class="txt">{statusText}</span>
  </span>
  {#if activeMedia && frame.hasPose && !loadError}
    <button type="button" class="recal" onclick={onRecalibrate}>Reset baseline</button>
  {/if}
</div>

<style>
  .target-layer {
    position: absolute;
    inset: 0;
    margin: auto;
    width: min(100cqw, calc(100cqh * var(--ratio)));
    aspect-ratio: var(--ratio);
    pointer-events: none;
  }

  .target-layer.mirrored {
    transform: scaleX(-1);
  }

  .target-hud {
    position: absolute;
    top: 0.625rem;
    left: 0.625rem;
    right: 0.625rem;
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    pointer-events: none;
  }

  .target-hud.idle-pos {
    top: auto;
    bottom: 0.625rem;
  }

  .badge {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    max-width: 100%;
    padding: 0.3rem 0.55rem;
    border: 1px solid var(--line-strong);
    background: oklch(0.13 0 0 / 0.88);
    color: var(--ink);
    font-family: var(--mono);
    font-size: 0.6875rem;
    line-height: 1.3;
    letter-spacing: 0.03em;
  }

  .badge .dot {
    flex: none;
    width: 0.4375rem;
    height: 0.4375rem;
    background: var(--target);
    transform: rotate(45deg);
  }

  .badge.caution {
    border-color: var(--alert);
  }

  .badge.caution .dot {
    background: var(--alert);
  }

  .txt {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .recal {
    pointer-events: auto;
    min-height: 1.75rem;
    padding: 0 0.55rem;
    border: 1px solid var(--line-strong);
    border-radius: 0;
    background: oklch(0.13 0 0 / 0.9);
    color: var(--ink);
    font-family: var(--mono);
    font-size: 0.6875rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    cursor: pointer;
  }

  .recal:hover {
    border-color: var(--ink);
    background: var(--raised);
  }

  @media (pointer: coarse) {
    .recal {
      min-height: 2.5rem;
      padding: 0 0.75rem;
    }
  }
</style>
