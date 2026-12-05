<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { MovementVisualFrame } from "../lib/visuals/kinematics";
  import { prefersReducedMotion, type ExerciseId } from "../lib/visuals/preferences";
  import {
    EXERCISE_MUSCLES,
    type CameraPreset,
    type MuscleGroupId,
  } from "../lib/visuals/muscle-catalog";
  import type { MuscleGuideEngine } from "../lib/visuals/muscle-guide-engine";

  interface Props {
    exercise: ExerciseId;
    frame: MovementVisualFrame;
  }

  let { exercise, frame }: Props = $props();

  let viewportHost: HTMLDivElement;
  let engine: MuscleGuideEngine | null = null;
  let loading = $state(true);
  let progress = $state(0);
  let errorMsg = $state<string | null>(null);
  let selectedMuscle = $state<MuscleGroupId | null>(null);
  let activePreset = $state<CameraPreset>("three-quarter");
  let mountGen = 0;

  const muscles = $derived(EXERCISE_MUSCLES[exercise]);
  const focusedInfo = $derived(
    muscles.find((m) => m.id === selectedMuscle) ??
      (exercise === "side-arm-raise" && frame.isShrugging
        ? muscles.find((m) => m.id === "upper_trapezius")
        : null) ??
      muscles[0] ??
      null,
  );

  // Clear out-of-scope muscle selection when exercise switches
  $effect(() => {
    const list = EXERCISE_MUSCLES[exercise];
    if (selectedMuscle && !list.some((m) => m.id === selectedMuscle)) {
      selectedMuscle = null;
    }
  });

  $effect(() => {
    const ex = exercise;
    const fr = frame;
    const sel = selectedMuscle;
    engine?.updateState(ex, fr, sel);
  });

  function choosePreset(preset: CameraPreset) {
    activePreset = preset;
    engine?.setCameraPreset(preset);
  }

  function toggleMuscle(id: MuscleGroupId, viewHint: CameraPreset) {
    if (selectedMuscle === id) {
      selectedMuscle = null;
    } else {
      selectedMuscle = id;
      activePreset = viewHint;
      engine?.setCameraPreset(viewHint);
    }
  }

  onMount(() => {
    const myGen = ++mountGen;
    let resizeObserver: ResizeObserver | null = null;

    void import("../lib/visuals/muscle-guide-engine")
      .then(({ createMuscleGuideEngine }) => {
        if (myGen !== mountGen || !viewportHost) return null;
        return createMuscleGuideEngine({
          host: viewportHost,
          exercise,
          selectedMuscle,
          reducedMotion: prefersReducedMotion(),
          onProgress: (pct) => {
            if (myGen === mountGen) progress = pct;
          },
          onPickMuscle: (picked) => {
            if (myGen === mountGen) selectedMuscle = picked;
          },
        });
      })
      .then((created) => {
        if (!created) return;
        if (myGen !== mountGen) {
          created.destroy();
          return;
        }
        engine = created;
        loading = false;
        engine.updateState(exercise, frame, selectedMuscle);

        resizeObserver = new ResizeObserver(() => {
          if (!viewportHost || !engine) return;
          engine.resize(viewportHost.clientWidth, viewportHost.clientHeight);
        });
        resizeObserver.observe(viewportHost);
      })
      .catch((err: unknown) => {
        if (myGen !== mountGen) return;
        loading = false;
        const msg = err instanceof Error ? err.message : "";
        if (msg === "Aborted") return;
        errorMsg = msg.includes("WebGL")
          ? "Muscle Guide needs WebGL (unavailable on this device)."
          : "Anatomy meshes couldn't load. Check connection and toggle again.";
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

<section class="anatomy-card" aria-label="Target Muscle Guide (Illustrative)">
  <h2 class="strip">
    <span class="mark" class:on={!loading && !errorMsg} class:alert={Boolean(errorMsg)} aria-hidden="true"></span>
    <span>Target Muscle Guide</span>
    <span class="rule" aria-hidden="true"></span>
    <span>Illustrative · Not EMG</span>
  </h2>

  <div class="anatomy-body">
    <div class="stage-col">
      <div class="viewport" bind:this={viewportHost}></div>

      {#if loading}
        <div class="overlay" aria-live="polite">
          <p class="overlay-msg">Loading 3D anatomy ({progress}%)</p>
        </div>
      {:else if errorMsg}
        <div class="overlay" role="alert">
          <p class="overlay-msg">{errorMsg}</p>
        </div>
      {:else}
        <div class="view-bar" role="group" aria-label="3D anatomy camera angle">
          <button
            type="button"
            aria-pressed={activePreset === "front"}
            onclick={() => choosePreset("front")}
          >
            Front
          </button>
          <button
            type="button"
            aria-pressed={activePreset === "three-quarter"}
            onclick={() => choosePreset("three-quarter")}
          >
            3/4
          </button>
          <button
            type="button"
            aria-pressed={activePreset === "back"}
            onclick={() => choosePreset("back")}
          >
            Back
          </button>
        </div>
      {/if}
    </div>

    <div class="info-col">
      <p class="disclaimer">
        Educational reference showing intended target muscles for
        <strong>{exercise === "mini-squat" ? "standing mini-squat" : "side arm raise"}</strong>—not measured muscle activation.
      </p>

      <div class="muscle-list" role="group" aria-label="Inspect target muscles">
        {#each muscles as item (item.id)}
          <button
            type="button"
            class="muscle-btn"
            class:caution={item.role === "caution"}
            aria-pressed={selectedMuscle === item.id}
            onclick={() => toggleMuscle(item.id, item.viewHint)}
          >
            <span class="swatch" data-role={item.role} aria-hidden="true"></span>
            <span class="m-name">{item.name}</span>
            <span class="m-tag">
              {item.role === "primary" ? "Target" : item.role === "stabilizer" ? "Support" : "Watch"}
            </span>
          </button>
        {/each}
      </div>

      {#if focusedInfo}
        <p class="detail">
          <strong>{focusedInfo.name}:</strong>
          {focusedInfo.summary}
        </p>
      {/if}

      <p class="attribution">
        3D meshes: BodyParts3D, © The Database Center for Life Science (CC BY 4.0). Drag model to rotate.
      </p>
    </div>
  </div>
</section>

<style>
  .anatomy-card {
    border-top: 1px solid var(--line);
    background: var(--surface);
  }

  .strip {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    height: 2.25rem;
    margin: 0;
    padding: 0 0.75rem;
    border-bottom: 1px solid var(--line);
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

  .anatomy-body {
    display: grid;
    grid-template-columns: 16.5rem minmax(0, 1fr);
    min-height: 16.5rem;
  }

  .stage-col {
    position: relative;
    min-height: 16.5rem;
    background: var(--stage);
    border-right: 1px solid var(--line);
    overflow: hidden;
  }

  .viewport {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    cursor: grab;
  }

  .viewport:active {
    cursor: grabbing;
  }

  .overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    background: oklch(0.1 0 0 / 0.88);
    text-align: center;
  }

  .overlay-msg {
    margin: 0;
    color: var(--muted);
    font-size: 0.8125rem;
    max-width: 24ch;
  }

  .view-bar {
    position: absolute;
    bottom: 0.5rem;
    left: 0.5rem;
    display: inline-flex;
    gap: 0.25rem;
  }

  .view-bar button {
    min-height: 1.625rem;
    padding: 0 0.45rem;
    border: 1px solid var(--line-strong);
    border-radius: 0;
    background: oklch(0.13 0 0 / 0.88);
    color: var(--muted);
    font-family: var(--mono);
    font-size: 0.6875rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    cursor: pointer;
  }

  .view-bar button:hover,
  .view-bar button[aria-pressed="true"] {
    border-color: var(--ink);
    color: var(--ink);
    background: var(--raised);
  }

  .info-col {
    padding: 0.875rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    min-width: 0;
  }

  .disclaimer {
    margin: 0;
    color: var(--muted);
    font-size: 0.8125rem;
    line-height: 1.4;
    max-width: 62ch;
  }

  .disclaimer strong {
    color: var(--ink);
    font-weight: 500;
  }

  .muscle-list {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12.5rem, 1fr));
    gap: 0.375rem;
  }

  .muscle-btn {
    display: grid;
    grid-template-columns: 0.5rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.125rem;
    padding: 0.35rem 0.55rem;
    border: 1px solid var(--line);
    border-radius: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-size: 0.75rem;
    text-align: left;
    cursor: pointer;
  }

  .muscle-btn:hover {
    border-color: var(--line-strong);
    background: var(--raised);
  }

  .muscle-btn[aria-pressed="true"] {
    border-color: var(--ink);
    background: var(--raised);
  }

  .muscle-btn.caution[aria-pressed="true"] {
    border-color: var(--alert);
  }

  .swatch {
    width: 0.4375rem;
    height: 0.4375rem;
    background: var(--target);
  }

  .swatch[data-role="stabilizer"] {
    background: var(--target-soft);
  }

  .swatch[data-role="caution"] {
    background: var(--alert);
    transform: rotate(45deg);
  }

  .m-name {
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-tag {
    color: var(--muted);
    font-family: var(--mono);
    font-size: 0.6875rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .detail {
    margin: 0;
    color: var(--muted);
    font-size: 0.8125rem;
    line-height: 1.45;
    max-width: 65ch;
  }

  .detail strong {
    color: var(--ink);
    font-weight: 500;
  }

  .attribution {
    margin: auto 0 0;
    color: var(--muted);
    font-size: 0.6875rem;
    line-height: 1.35;
  }

  @media (max-width: 48rem) {
    .anatomy-body {
      grid-template-columns: minmax(0, 1fr);
    }

    .stage-col {
      min-height: 15rem;
      border-right: 0;
      border-bottom: 1px solid var(--line);
    }
  }

  @media (pointer: coarse) {
    .view-bar button,
    .muscle-btn {
      min-height: 2.5rem;
    }
  }
</style>
