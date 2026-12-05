<script lang="ts">
  import { onMount } from "svelte";
  import type { MovementVisualFrame } from "../../lib/visuals/kinematics";
  import { prefersReducedMotion } from "../../lib/visuals/preferences";
  import type { SpatialTargetsEngine } from "../../lib/visuals/spatial-targets-engine";

  // The arcs that show where to lift each arm, drawn over the live picture. Only the arcs are drawn:
  // the person's outline is never shown here. With no WebGL the picture simply has no arcs.

  interface Props {
    frame: MovementVisualFrame | null;
    /** False whenever the arms cannot be followed reliably; the arcs are cleared rather than guessed. */
    show: boolean;
  }

  let { frame, show }: Props = $props();

  let host: HTMLDivElement;
  let engine = $state.raw<SpatialTargetsEngine | null>(null);

  function draw() {
    if (!engine || !frame) return;
    engine.renderFrame(frame, "side-arm-raise", show, prefersReducedMotion());
  }

  $effect(draw);

  onMount(() => {
    let gone = false;
    let created: SpatialTargetsEngine | null = null;
    const observer = new ResizeObserver(() => {
      if (!created || !host.clientWidth || !host.clientHeight) return;
      created.resize(host.clientWidth, host.clientHeight);
      draw();
    });

    void import("../../lib/visuals/spatial-targets-engine")
      .then(({ createSpatialTargetsEngine }) =>
        createSpatialTargetsEngine(host, { target: 0x2dff8a, targetBright: 0xe9fff3, shoulderCeiling: false }),
      )
      .then((made) => {
        if (gone) {
          made.destroy();
          return;
        }
        created = made;
        engine = made;
        observer.observe(host);
      })
      .catch(() => {
        // The spoken and written cues carry the session without the arcs.
      });

    return () => {
      gone = true;
      observer.disconnect();
      created?.destroy();
      created = null;
      engine = null;
    };
  });
</script>

<div class="arm-guide" bind:this={host} aria-hidden="true"></div>
