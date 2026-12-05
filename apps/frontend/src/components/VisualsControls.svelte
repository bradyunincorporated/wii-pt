<script lang="ts">
  import type { ExerciseId } from "../lib/visuals/preferences";

  interface Props {
    coachAvatar: boolean;
    spatialTargets: boolean;
    muscleGuide: boolean;
    exercise: ExerciseId;
    onToggleCoach: () => void;
    onToggleTargets: () => void;
    onToggleMuscles: () => void;
    onSelectExercise: (exercise: ExerciseId) => void;
  }

  let {
    coachAvatar,
    spatialTargets,
    muscleGuide,
    exercise,
    onToggleCoach,
    onToggleTargets,
    onToggleMuscles,
    onSelectExercise,
  }: Props = $props();

  const activeCount = $derived(Number(coachAvatar) + Number(spatialTargets) + Number(muscleGuide));
</script>

<section class="visuals" aria-label="Coaching visuals">
  <h2 class="strip">
    <span class="mark" class:on={activeCount > 0} aria-hidden="true"></span>
    <span>Coaching visuals</span>
    <span class="rule" aria-hidden="true"></span>
    <span>{activeCount}/3 on</span>
  </h2>

  <div class="switches" role="group" aria-label="Toggle coaching visuals">
    <button
      type="button"
      role="switch"
      class="switch-row"
      aria-checked={coachAvatar}
      aria-describedby="desc-coach-avatar"
      onclick={onToggleCoach}
    >
      <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="3.5" r="1.75" />
        <path d="M5 7h6M8 7v4.25M5.5 14.25 8 11.25l2.5 3" />
      </svg>
      <span class="copy">
        <span class="label">3D Coach</span>
        <span class="desc" id="desc-coach-avatar">Voice lip-sync &amp; pace demo</span>
      </span>
      <span class="pill" class:on={coachAvatar} aria-hidden="true">
        <span class="thumb"></span>
        <span class="state-txt">{coachAvatar ? "On" : "Off"}</span>
      </span>
    </button>

    <button
      type="button"
      role="switch"
      class="switch-row"
      aria-checked={spatialTargets}
      aria-describedby="desc-spatial-targets"
      onclick={onToggleTargets}
    >
      <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2.5 11.5a5.5 5.5 0 0 1 11 0" />
        <circle cx="8" cy="11.5" r="1.75" />
        <path d="M8 3v2" />
      </svg>
      <span class="copy">
        <span class="label">Target Arcs</span>
        <span class="desc" id="desc-spatial-targets">Practice arcs &amp; alignment bubble</span>
      </span>
      <span class="pill" class:on={spatialTargets} aria-hidden="true">
        <span class="thumb"></span>
        <span class="state-txt">{spatialTargets ? "On" : "Off"}</span>
      </span>
    </button>

    <button
      type="button"
      role="switch"
      class="switch-row"
      aria-checked={muscleGuide}
      aria-describedby="desc-muscle-guide"
      onclick={onToggleMuscles}
    >
      <svg class="icon" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M5.25 2.5h5.5l1.25 3.5-1.5 7.5h-5L4 6z" />
        <path d="M8 4.5v7.5M5.75 7.25h4.5" />
      </svg>
      <span class="copy">
        <span class="label">Muscle Guide</span>
        <span class="desc" id="desc-muscle-guide">3D illustrative target anatomy</span>
      </span>
      <span class="pill" class:on={muscleGuide} aria-hidden="true">
        <span class="thumb"></span>
        <span class="state-txt">{muscleGuide ? "On" : "Off"}</span>
      </span>
    </button>
  </div>

  {#if activeCount > 0}
    <div class="movement-picker" role="group" aria-label="Practice movement">
      <span class="picker-label">Movement</span>
      <div class="picker-buttons">
        <button
          type="button"
          class="seg"
          aria-pressed={exercise === "mini-squat"}
          onclick={() => onSelectExercise("mini-squat")}
        >
          Mini-squat
        </button>
        <button
          type="button"
          class="seg"
          aria-pressed={exercise === "side-arm-raise"}
          onclick={() => onSelectExercise("side-arm-raise")}
        >
          Side arm raise
        </button>
      </div>
    </div>
  {/if}
</section>

<style>
  .visuals {
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--line);
  }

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

  .switches {
    display: grid;
    gap: 0.375rem;
    margin-top: 0.75rem;
  }

  .switch-row {
    display: grid;
    grid-template-columns: 1rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.625rem;
    width: 100%;
    min-height: 2.875rem;
    padding: 0.45rem 0.625rem;
    border: 1px solid var(--line);
    border-radius: 0;
    background: transparent;
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      background-color 0.14s ease-out,
      border-color 0.14s ease-out;
  }

  .switch-row:hover {
    border-color: var(--line-strong);
    background: var(--raised);
  }

  .switch-row[aria-checked="true"] {
    border-color: var(--ink);
    background: var(--raised);
  }

  .switch-row:active {
    background: var(--line);
  }

  .icon {
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.25;
    stroke-linejoin: miter;
  }

  .switch-row[aria-checked="true"] .icon {
    stroke: var(--ink);
  }

  .copy {
    display: grid;
    gap: 0.125rem;
    min-width: 0;
  }

  .label {
    font-size: 0.8125rem;
    font-weight: 500;
    line-height: 1.25;
    color: var(--ink);
  }

  .desc {
    font-size: 0.75rem;
    line-height: 1.3;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.1875rem 0.4375rem;
    border: 1px solid var(--line-strong);
    font-family: var(--mono);
    font-size: 0.6875rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    font-variant-numeric: tabular-nums;
    color: var(--muted);
  }

  .pill .thumb {
    width: 0.375rem;
    height: 0.375rem;
    border: 1px solid currentColor;
  }

  .pill.on {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--bg);
  }

  .pill.on .thumb {
    background: var(--bg);
    border-color: var(--bg);
  }

  .movement-picker {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.625rem;
    margin-top: 0.625rem;
    padding-top: 0.625rem;
    border-top: 1px solid var(--line);
  }

  .picker-label {
    color: var(--muted);
    font-family: var(--mono);
    font-size: 0.6875rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .picker-buttons {
    display: inline-flex;
    gap: 0.25rem;
  }

  .seg {
    min-height: 1.875rem;
    padding: 0 0.55rem;
    border: 1px solid var(--line-strong);
    border-radius: 0;
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: 0.75rem;
    font-weight: 500;
    cursor: pointer;
    transition:
      background-color 0.14s ease-out,
      border-color 0.14s ease-out,
      color 0.14s ease-out;
  }

  .seg:hover {
    border-color: var(--ink);
    color: var(--ink);
  }

  .seg[aria-pressed="true"] {
    border-color: var(--ink);
    background: var(--raised);
    color: var(--ink);
  }

  @media (pointer: coarse) {
    .switch-row {
      min-height: 3.25rem;
    }
    .seg {
      min-height: 2.5rem;
      padding: 0 0.75rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .switch-row,
    .seg {
      transition: none;
    }
  }
</style>
