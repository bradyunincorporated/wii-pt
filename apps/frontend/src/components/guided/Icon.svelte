<script lang="ts">
  export type IconName =
    | "settings"
    | "mic"
    | "mic-off"
    | "speaker"
    | "captions"
    | "pause"
    | "play"
    | "stop"
    | "shield"
    | "check"
    | "alert"
    | "eye"
    | "eye-off"
    | "back"
    | "retry"
    | "dots";

  let { name, size = 24 }: { name: IconName; size?: number } = $props();

  const PATHS: Record<IconName, string> = {
    settings:
      "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM19 12a7 7 0 0 0-.1-1.3l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2.2-1.3L14 3h-4l-.4 2.4a7 7 0 0 0-2.2 1.3l-2.3-.9-2 3.4 2 1.5a7 7 0 0 0 0 2.6l-2 1.5 2 3.4 2.3-.9a7 7 0 0 0 2.2 1.3L10 21h4l.4-2.4a7 7 0 0 0 2.2-1.3l2.3.9 2-3.4-2-1.5c.1-.4.1-.9.1-1.3Z",
    mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3",
    "mic-off":
      "M9 9v3a3 3 0 0 0 4.6 2.5M15 11V6a3 3 0 0 0-5.6-1.5M5.5 11.5a6.5 6.5 0 0 0 10.6 5M18.5 11.5c0 .8-.1 1.5-.4 2.2M12 18v3M4 4l16 16",
    speaker: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4ZM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11",
    captions: "M4 6h16v12H4zM7.5 13.5h4M13.5 13.5h3M7.5 10.5h2M11.5 10.5h5",
    pause: "M8.5 5.5v13M15.5 5.5v13",
    play: "M8 5.5v13l10.5-6.5L8 5.5Z",
    stop: "M6.5 6.5h11v11h-11z",
    shield: "M12 3.5 5 6v5.5c0 4.2 2.9 7.7 7 9 4.1-1.3 7-4.8 7-9V6l-7-2.5ZM9 12l2.2 2.2L15.2 10",
    check: "M5 12.5l4.5 4.5L19 7.5",
    alert: "M12 4 2.8 19.5h18.4L12 4ZM12 10v4.5M12 17.2v.3",
    eye: "M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12ZM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z",
    "eye-off":
      "M4 4l16 16M9.9 5.8A9 9 0 0 1 12 5.5c6 0 9.500 6.5 9.5 6.5a16 16 0 0 1-2.800 3.600M6.200 7.300C3.800 9.100 2.500 12 2.500 12s3.500 6.500 9.500 6.500c1.500 0 2.800-.400 4-1M10 10a2.800 2.800 0 0 0 4 4",
    back: "M14.5 5.5 8 12l6.5 6.5",
    retry: "M19.500 12a7.500 7.500 0 1 1-2.200-5.300M19.500 4.500v4.500H15",
    dots: "M6 12h.01M12 12h.01M18 12h.01",
  };
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  focusable="false"
>
  <path d={PATHS[name]} />
</svg>
