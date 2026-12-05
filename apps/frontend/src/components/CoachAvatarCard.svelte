<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { CallPhase } from "../lib/voice";
  import { prefersReducedMotion, type DemoTempo, type ExerciseId } from "../lib/visuals/preferences";
  import type { CoachAvatarEngine, CoachDemoTelemetry } from "../lib/visuals/coach-avatar-engine";

  interface Props {
    exercise: ExerciseId;
    tempo: DemoTempo;
    voicePhase: CallPhase;
    locallyMuted?: boolean;
    getAudioElement: () => HTMLAudioElement | null;
    onSelectTempo: (tempo: DemoTempo) => void;
  }

  let { exercise, tempo, voicePhase, locallyMuted = false, getAudioElement, onSelectTempo }: Props = $props();

  let viewportHost: HTMLDivElement;
  let engine: CoachAvatarEngine | null = null;
  let loading = $state(true);
  let progress = $state(0);
  let errorMsg = $state<string | null>(null);
  let playing = $state(!prefersReducedMotion());
  let telemetry = $state<CoachDemoTelemetry>({
    phaseLabel: "Preparing demo…",
    cycleProgress: 0,
    lipSyncActive: false,
    speakingNow: false,
  });

  let mountGen = 0;

  function syncAudio() {
    engine?.syncAudioElement(getAudioElement(), voicePhase === "live", locallyMuted);
  }

  $effect(() => {
    const ex = exercise;
    engine?.setExercise(ex);
  });

  $effect(() => {
    const t = tempo;
    engine?.setTempo(t);
  });

  $effect(() => {
    const p = playing;
    engine?.setPlaying(p);
  });

  $effect(() => {
    const phase = voicePhase;
    const muted = locallyMuted;
    const el = getAudioElement();
    if (!engine) return;
    engine.syncAudioElement(el, phase === "live", muted);
  });

  onMount(() => {
    const myGen = ++mountGen;
    const abortController = new AbortController();

    const audioEvents = ["loadedmetadata", "play", "playing", "emptied", "pause", "volumechange"] as const;
    const handleAudioChange = () => syncAudio();
    const audioEl = getAudioElement();
    if (audioEl) {
      for (const ev of audioEvents) {
        audioEl.addEventListener(ev, handleAudioChange);
      }
    }

    void import("../lib/visuals/coach-avatar-engine")
      .then(({ createCoachAvatarEngine }) => {
        if (myGen !== mountGen || !viewportHost) return null;
        return createCoachAvatarEngine({
          host: viewportHost,
          exercise,
          tempo,
          playing,
          reducedMotion: prefersReducedMotion(),
          signal: abortController.signal,
          onProgress: (pct) => {
            if (myGen === mountGen) progress = pct;
          },
          onTelemetry: (next) => {
            if (myGen === mountGen) telemetry = next;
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
        syncAudio();
      })
      .catch((err: unknown) => {
        if (myGen !== mountGen) return;
        loading = false;
        const msg = err instanceof Error ? err.message : "";
        if (msg === "Aborted") return;
        errorMsg = msg.includes("WebGL2")
          ? "3D Coach needs WebGL2 (unavailable on this device)."
          : "3D Coach model couldn't load. Check connection and toggle again.";
      });

    return () => {
      mountGen += 1;
      abortController.abort();
      if (audioEl) {
        for (const ev of audioEvents) {
          audioEl.removeEventListener(ev, handleAudioChange);
        }
      }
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

<section class="coach-card" aria-label="3D Coach demonstration">
  <h2 class="strip">
    <span class="mark" class:on={!loading && !errorMsg} class:alert={Boolean(errorMsg)} aria-hidden="true"></span>
    <span>3D Coach</span>
    <span class="rule" aria-hidden="true"></span>
    <span>
      {#if errorMsg}
        Unavailable
      {:else if loading}
        {progress}%
      {:else if telemetry.lipSyncActive}
        {telemetry.speakingNow ? "Speaking" : "Voice live"}
      {:else if voicePhase === "live"}
        Voice live
      {:else if voicePhase === "connecting"}
        Connecting
      {:else}
        Call off
      {/if}
    </span>
  </h2>

  <div class="viewport-wrap">
    <div class="viewport" bind:this={viewportHost}></div>

    {#if loading}
      <div class="overlay" aria-live="polite">
        <p class="overlay-title">Loading 3D coach ({progress}%)</p>
        <div class="load-bar" aria-hidden="true"><span style:width={`${progress}%`}></span></div>
      </div>
    {:else if errorMsg}
      <div class="overlay" role="alert">
        <p class="overlay-title">{errorMsg}</p>
      </div>
    {/if}
  </div>

  {#if !errorMsg}
    <div class="footer">
      <div class="pace-row">
        <span class="phase">{telemetry.phaseLabel}</span>
        <div class="pace-bar" aria-hidden="true">
          <span style:width={`${Math.round(telemetry.cycleProgress * 100)}%`}></span>
        </div>
      </div>

      <div class="actions" role="group" aria-label="Coach pace controls">
        <button type="button" aria-pressed={playing} onclick={() => (playing = !playing)}>
          {playing ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          aria-pressed={tempo === "normal"}
          onclick={() => {
            onSelectTempo("normal");
            playing = true;
          }}
        >
          3s pace
        </button>
        <button
          type="button"
          aria-pressed={tempo === "slow"}
          onclick={() => {
            onSelectTempo("slow");
            playing = true;
          }}
        >
          Slower (4.5s)
        </button>
      </div>
      <p class="credit">CC0 MPFB avatar · TalkingHead + HeadAudio (MIT)</p>
    </div>
  {/if}
</section>

<style>
  .coach-card {
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: var(--surface);
    border-left: 1px solid var(--line);
  }

  .strip {
    display: flex;
    align-items: center;
    gap: 0.625rem;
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

  .mark.alert {
    border-color: var(--alert);
    background: var(--alert);
  }

  .viewport-wrap {
    position: relative;
    flex: 1;
    min-height: 16.5rem;
    background: var(--stage);
    overflow: hidden;
  }

  .viewport {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .overlay {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.625rem;
    padding: 1rem;
    background: oklch(0.1 0 0 / 0.88);
    text-align: center;
  }

  .overlay-title {
    margin: 0;
    color: var(--muted);
    font-size: 0.8125rem;
    max-width: 24ch;
  }

  .load-bar {
    width: 8rem;
    height: 0.25rem;
    background: var(--line);
  }

  .load-bar span {
    display: block;
    height: 100%;
    background: var(--ink);
  }

  .footer {
    padding: 0.625rem 0.75rem;
    border-top: 1px solid var(--line);
    display: grid;
    gap: 0.5rem;
  }

  .pace-row {
    display: grid;
    gap: 0.3rem;
  }

  .phase {
    color: var(--ink);
    font-family: var(--mono);
    font-size: 0.6875rem;
    letter-spacing: 0.04em;
    font-variant-numeric: tabular-nums;
  }

  .pace-bar {
    height: 0.1875rem;
    background: var(--line);
  }

  .pace-bar span {
    display: block;
    height: 100%;
    background: var(--target);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  button {
    min-height: 1.75rem;
    padding: 0 0.5rem;
    border: 1px solid var(--line-strong);
    border-radius: 0;
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: 0.75rem;
    font-weight: 500;
    cursor: pointer;
  }

  button:hover {
    border-color: var(--ink);
    color: var(--ink);
  }

  button[aria-pressed="true"] {
    border-color: var(--ink);
    background: var(--raised);
    color: var(--ink);
  }

  .credit {
    margin: 0;
    color: var(--muted);
    font-size: 0.6875rem;
    line-height: 1.3;
  }

  @media (max-width: 56rem) {
    .coach-card {
      border-left: 0;
      border-top: 1px solid var(--line);
    }

    .viewport-wrap {
      min-height: 19rem;
    }
  }

  @media (pointer: coarse) {
    button {
      min-height: 2.5rem;
      padding: 0 0.7rem;
    }
  }
</style>
