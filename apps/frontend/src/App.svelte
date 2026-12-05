<script lang="ts">
  import { onMount, tick } from "svelte";
  import { cubicOut, expoOut } from "svelte/easing";
  import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
  import ArmGuide from "./components/guided/ArmGuide.svelte";
  import Icon, { type IconName } from "./components/guided/Icon.svelte";
  import { createPoseCamera } from "./lib/guided/camera";
  import { clearDiary, dayStreak, loadDiary, type DiaryEntry, type Feeling } from "./lib/guided/diary";
  import { fromSideArmRaise } from "./lib/guided/movement";
  import {
    createGuidedSession,
    type CameraProblem,
    type SessionSettings,
    type SessionView,
  } from "./lib/guided/session";
  import { SideArmRaiseTracker } from "./lib/side-arm-raise-tracker";
  import { createKinematicsAnalyzer, type MovementVisualFrame } from "./lib/visuals/kinematics";
  import { captureVideoFrame, type MockVoiceHandle } from "./lib/voice";

  type Settings = SessionSettings;

  const SETTINGS_KEY = "wiipt.settings.v1";
  const RAISE_CHOICES = [5, 8, 10, 12];
  const DEFAULT_SETTINGS: Settings = {
    talkWithCoach: true,
    readAloud: true,
    allowPhoto: false,
    raisesPerSet: 8,
  };

  function loadSettings(): Settings {
    try {
      const stored = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "{}") as Partial<Settings>;
      return {
        talkWithCoach: typeof stored.talkWithCoach === "boolean" ? stored.talkWithCoach : DEFAULT_SETTINGS.talkWithCoach,
        readAloud: typeof stored.readAloud === "boolean" ? stored.readAloud : DEFAULT_SETTINGS.readAloud,
        // Sending a photo is asked for afresh on each device and is never switched on by default.
        allowPhoto: stored.allowPhoto === true,
        raisesPerSet: RAISE_CHOICES.includes(stored.raisesPerSet as number)
          ? (stored.raisesPerSet as number)
          : DEFAULT_SETTINGS.raisesPerSet,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  let settings = $state<Settings>(loadSettings());
  let screen = $state<"main" | "settings">("main");
  let diary = $state<DiaryEntry[]>(loadDiary());
  let confirmingClear = $state(false);
  let ratio = $state(16 / 9);
  let video = $state<HTMLVideoElement | null>(null);
  // Where the arms are, for the arcs drawn on the picture. Nothing else is drawn over the person.
  let guideFrame = $state.raw<MovementVisualFrame | null>(null);
  let voiceAudio = $state<HTMLAudioElement | null>(null);
  let captionEl = $state<HTMLElement | null>(null);
  let headingEl = $state<HTMLElement | null>(null);
  let synthetic = false;

  const tracker = new SideArmRaiseTracker();
  const armGuide = createKinematicsAnalyzer();
  let audioContext: AudioContext | null = null;
  let wakeLock: { release: () => Promise<void> } | null = null;

  const session = createGuidedSession({
    getSettings: () => settings,
    onChange: (next) => {
      const previous = view;
      view = next;
      if (previous.step !== next.step) onStepChange(previous.step, next.step);
    },
    captureFrame: () => captureVideoFrame(video),
    resetTracker: () => {
      tracker.reset();
      armGuide.reset();
      guideFrame = null;
    },
    stopCamera: () => {
      camera.stop();
      releaseWakeLock();
    },
    onRaiseCounted: chime,
  });
  let view = $state<SessionView>(session.getView());

  const camera = createPoseCamera({
    getVideo: () => video,
    onReady: () => {
      matchPicture();
      session.cameraReady();
    },
    onFail: (problem) => session.cameraFailed(problem),
    onPose: feedPose,
  });

  // The picture's shape changes when a phone is turned; the frame and the arcs follow it.
  function matchPicture() {
    if (video?.videoWidth && video.videoHeight) ratio = video.videoWidth / video.videoHeight;
  }

  function feedPose(landmarks: NormalizedLandmark[] | null, timestampMs: number, width: number, height: number) {
    guideFrame = armGuide.update(landmarks, "side-arm-raise", timestampMs);
    const snapshot = tracker.processFrame({
      landmarks,
      timestampMs,
      frameWidth: width,
      frameHeight: height,
      displayMirrored: true,
    });
    session.onFrame(fromSideArmRaise(snapshot), timestampMs);
  }

  function chime() {
    try {
      const context = audioContext;
      if (!context || !settings.readAloud) return;
      const now = context.currentTime;
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.type = "sine";
      tone.frequency.setValueAtTime(660, now);
      tone.frequency.setValueAtTime(880, now + 0.09);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
      tone.connect(gain).connect(context.destination);
      tone.start(now);
      tone.stop(now + 0.34);
    } catch {
      // The count on screen still changes.
    }
  }

  async function holdWakeLock() {
    try {
      const api = (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<typeof wakeLock> } })
        .wakeLock;
      wakeLock = (await api?.request("screen")) ?? null;
    } catch {
      wakeLock = null;
    }
  }

  function releaseWakeLock() {
    void wakeLock?.release().catch(() => {});
    wakeLock = null;
  }

  // Start is the one press that turns the camera and microphone on; nothing asks for them before it.
  async function start() {
    try {
      const Ctx =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      audioContext ??= Ctx ? new Ctx() : null;
      void audioContext?.resume();
    } catch {
      audioContext = null;
    }
    session.begin();
    void holdWakeLock();
    await tick();
    session.attachAudio(voiceAudio);
    if (!synthetic) void camera.start();
  }

  function retryCamera() {
    if (!synthetic) void camera.start();
  }

  function goHome() {
    session.goHome();
    diary = loadDiary();
  }

  function onStepChange(from: SessionView["step"], to: SessionView["step"]) {
    if (to === "done") diary = loadDiary();
    if (from === "home" || to === "home" || to === "done") {
      void tick().then(() => (to === "home" ? headingEl : captionEl)?.focus());
    }
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // The choice still applies until the page is closed.
    }
    session.settingsChanged();
  }

  function openSettings(open: boolean) {
    screen = open ? "settings" : "main";
    confirmingClear = false;
    void tick().then(() => headingEl?.focus());
  }

  function clearMyDiary() {
    clearDiary();
    diary = [];
    confirmingClear = false;
  }

  const inSession = $derived(view.step !== "home" && view.step !== "done");
  const live = $derived(view.voice === "live");
  const stepNumber = $derived(view.step === "raising" ? 2 : view.step === "feedback" || view.step === "another" ? 3 : 1);
  const STEPS = ["Get in view", "Lift your arms", "How it felt"];

  const streak = $derived(dayStreak(diary));
  // A day counts as done once a session on it was finished; a day with only stopped sessions is shown apart.
  const week = $derived.by(() => {
    const days = new Map<string, "done" | "stopped">();
    for (const entry of diary) {
      const key = new Date(entry.at).toDateString();
      if (entry.ended === "finished") days.set(key, "done");
      else if (!days.has(key)) days.set(key, "stopped");
    }
    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date();
      day.setDate(day.getDate() - (6 - index));
      return {
        key: day.toDateString(),
        label: index === 6 ? "Today" : new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(day),
        name: new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(day),
        date: day.getDate(),
        state: days.get(day.toDateString()) ?? ("none" as const),
        today: index === 6,
      };
    });
  });
  const DAY_WORDS = { done: "session finished", stopped: "session stopped early", none: "no session" };
  const ENTRIES_SHOWN = 5;
  let showAllEntries = $state(false);
  const entries = $derived(showAllEntries ? diary : diary.slice(0, ENTRIES_SHOWN));

  function entryDate(entry: DiaryEntry): string {
    return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(new Date(entry.at));
  }

  function entryTime(entry: DiaryEntry): string {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(entry.at));
  }

  const FEELING_WORDS: Record<Feeling, string> = { good: "Felt good", hard: "Felt hard", hurt: "It hurt" };

  function entrySummary(entry: DiaryEntry): string {
    const raises = `${entry.raises} ${entry.raises === 1 ? "raise" : "raises"}`;
    const sets = entry.sets > 1 ? ` in ${entry.sets} sets` : "";
    return `${raises}${sets}`;
  }

  // The arcs are shown only while lifting and only while the arms can be followed.
  const guideOn = $derived(
    view.step === "raising" &&
      !view.paused &&
      !view.cameraProblem &&
      view.problem === "none" &&
      Boolean(guideFrame?.hasPose && guideFrame.framingReady),
  );

  const asking = $derived(view.awaitingAnswer && !view.paused);
  const sendsPhoto = $derived(settings.talkWithCoach && settings.allowPhoto);

  // A turn that is finished with scrolls up and fades away as the next one arrives. Words added to
  // the turn being read never move it.
  const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function captionIn(_node: Element) {
    if (calm()) return { duration: 0 };
    return {
      delay: 160,
      duration: 460,
      easing: expoOut,
      css: (t: number, u: number) => `opacity:${t};transform:translateY(${u * 0.5}em)`,
    };
  }

  function captionOut(_node: Element) {
    const still = calm();
    return {
      duration: still ? 0 : 520,
      easing: cubicOut,
      css: (t: number, u: number) =>
        `position:absolute;right:0;bottom:0;left:0;opacity:${t * t};transform:translateY(${still ? 0 : u * -1.7}em)`,
    };
  }

  function afterPress() {
    // The pressed button may be gone; keep keyboard focus on the words that follow.
    void tick().then(() => {
      if (!document.activeElement || document.activeElement === document.body) captionEl?.focus();
    });
  }

  const doneTitle = $derived(view.ended === "safety" ? "We've stopped." : view.ended === "finished" ? "All done for today." : "Session stopped.");
  // The closing line often opens with the same words as the heading.
  const doneLede = $derived(view.caption.startsWith(doneTitle) ? view.caption.slice(doneTitle.length).trim() : view.caption);

  const sight = $derived.by((): { ok: boolean; text: string } => {
    if (view.step === "starting") return { ok: false, text: "Starting the camera" };
    if (view.problem === "not-visible") return { ok: false, text: "I can't see you" };
    if (view.problem === "partly-out") return { ok: false, text: "Step back a little" };
    if (view.problem === "unclear") return { ok: false, text: "Hard to see you" };
    if (view.problem === "choppy") return { ok: false, text: "Picture is not smooth" };
    return { ok: true, text: "I can see you" };
  });

  const status = $derived.by((): { icon: IconName; text: string; tone: "plain" | "listen" | "warn" } => {
    if (view.cameraProblem) return { icon: "eye-off", text: "Waiting for the camera", tone: "warn" };
    if (view.paused) {
      return live
        ? { icon: "mic", text: "Paused. I'm still listening for “continue”.", tone: "plain" }
        : { icon: "pause", text: "Paused.", tone: "plain" };
    }
    if (view.thinking?.state === "working") return { icon: "dots", text: "Thinking about your question", tone: "plain" };
    if (view.hearing) return { icon: "mic", text: "Listening", tone: "listen" };
    if (view.coachAudible) return { icon: "speaker", text: "Coach is speaking", tone: "plain" };
    if (view.awaitingAnswer) {
      return live
        ? { icon: "mic", text: "Say it, or press a button.", tone: "listen" }
        : { icon: "check", text: "Press a button to answer.", tone: "plain" };
    }
    if (view.voice === "connecting") return { icon: "dots", text: "Connecting your coach…", tone: "plain" };
    if (view.speaking && !settings.readAloud) return { icon: "captions", text: "Sound is off.", tone: "plain" };
    return { icon: "captions", text: "", tone: "plain" };
  });

  const cameraTitle: Record<CameraProblem, string> = {
    blocked: "The camera is blocked",
    missing: "No camera found",
    busy: "The camera stopped",
    unsupported: "This browser can't use the camera",
    tracking: "Movement tracking did not load",
  };

  onMount(() => {
    const leave = () => {
      camera.stop();
      session.dispose();
    };
    const visible = () => {
      if (document.visibilityState === "visible" && inSession && !wakeLock) void holdWakeLock();
    };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", visible);

    // Local verification hook, active only with ?debug=1: no camera, microphone or network is used through it.
    let cleanupDebug: (() => void) | null = null;
    if (new URLSearchParams(window.location.search).get("debug") === "1") {
      let mock: MockVoiceHandle | null = null;
      const api = {
        useSyntheticCamera(on = true) {
          synthetic = on;
        },
        cameraReady: () => session.cameraReady(),
        cameraFail: (problem: CameraProblem) => session.cameraFailed(problem),
        feed(landmarks: NormalizedLandmark[] | null, timestampMs: number) {
          feedPose(landmarks, timestampMs, 1280, 720);
        },
        startMockVoice() {
          mock = session.startMockVoice();
          return mock;
        },
        sent: () => mock?.sentEvents ?? [],
        view: () => ({ ...view }),
        guide: () => ({ on: guideOn, frame: guideFrame }),
      };
      (window as unknown as Record<string, unknown>).__wiiPtGuided = api;
      cleanupDebug = () => delete (window as unknown as Record<string, unknown>).__wiiPtGuided;
    }

    return () => {
      cleanupDebug?.();
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", visible);
      leave();
      releaseWakeLock();
    };
  });
</script>

<svelte:head>
  <title>{inSession ? "Session in progress · wiipt" : "wiipt"}</title>
</svelte:head>

<!-- svelte-ignore a11y_media_has_caption -->
<audio bind:this={voiceAudio} autoplay></audio>

{#if view.step === "home" && screen === "settings"}
  <div class="page">
    <header class="top">
      <span class="wordmark" aria-label="wiipt">wii<b>pt</b></span>
      <button class="btn quiet" onclick={() => openSettings(false)}>
        <Icon name="back" />
        Back
      </button>
    </header>
    <main class="column">
      <h1 tabindex="-1" bind:this={headingEl}>Settings</h1>
      <ul class="options">
        <li>
          <label class="switch">
            <input type="checkbox" role="switch" bind:checked={settings.talkWithCoach} onchange={saveSettings} />
            <span class="track" aria-hidden="true"></span>
            <span class="words">
              <strong>Talk with the coach</strong>
              <span>
                Uses your microphone. Your voice goes to the coach service, run by OpenAI. When off, the microphone is
                never used and you answer with buttons.
              </span>
            </span>
          </label>
        </li>
        <li>
          <label class="switch">
            <input type="checkbox" role="switch" bind:checked={settings.readAloud} onchange={saveSettings} />
            <span class="track" aria-hidden="true"></span>
            <span class="words">
              <strong>Sound</strong>
              <span>The coach's voice and a tone for each raise. The words are always on screen too.</span>
            </span>
          </label>
        </li>
        <li>
          <label class="switch">
            <input type="checkbox" role="switch" bind:checked={settings.allowPhoto} onchange={saveSettings} />
            <span class="track" aria-hidden="true"></span>
            <span class="words">
              <strong>Let the coach look when I ask</strong>
              <span>
                When on, asking “what can you see?” sends one still photo from your camera to the coach service. No
                other photo is sent, and never video.
              </span>
            </span>
          </label>
        </li>
      </ul>

      <fieldset class="choice">
        <legend>Raises in one set</legend>
        <p>Use the number your therapist gave you.</p>
        <div class="segments">
          {#each RAISE_CHOICES as count (count)}
            <label>
              <input type="radio" name="raises" value={count} bind:group={settings.raisesPerSet} onchange={saveSettings} />
              <span>{count}</span>
            </label>
          {/each}
        </div>
      </fieldset>

      <section class="plain">
        <h2>Your diary</h2>
        <p>
          {diary.length === 0
            ? "Nothing is saved yet."
            : `${diary.length} ${diary.length === 1 ? "session is" : "sessions are"} saved on this device only.`}
        </p>
        {#if diary.length > 0}
          {#if confirmingClear}
            <div class="row">
              <button class="btn warn" onclick={clearMyDiary}>Yes, delete my diary</button>
              <button class="btn ghost" onclick={() => (confirmingClear = false)}>Keep it</button>
            </div>
          {:else}
            <button class="btn ghost" onclick={() => (confirmingClear = true)}>Delete my diary</button>
          {/if}
        {/if}
      </section>

    </main>
  </div>
{:else if view.step === "home"}
  <div class="page">
    <header class="top">
      <span class="wordmark" aria-label="wiipt">wii<b>pt</b></span>
      <button class="btn quiet" onclick={() => openSettings(true)}>
        <Icon name="settings" />
        Settings
      </button>
    </header>
    <main class="home">
      <section class="hero" aria-labelledby="today-title">
        <h1 id="today-title" tabindex="-1" bind:this={headingEl}>Side arm raises</h1>
        <p class="plan">Standing, {settings.raisesPerSet} slow raises</p>
        <svg class="figure" viewBox="0 0 360 380" fill="none" stroke-linecap="round" aria-hidden="true" focusable="false">
          <path class="floor" d="M70 364h220" />
          <path class="path" d="M150 216A104 104 0 0 1 46 112M210 216A104 104 0 0 0 314 112" />
          <path class="body" d="M180 80v150M150 112h60M180 230l-24 122M180 230l24 122" />
          <circle class="body" cx="180" cy="52" r="26" />
          <path class="arm left" d="M150 112v104" />
          <path class="arm right" d="M210 112v104" />
        </svg>
        <button class="btn primary start" onclick={start}>Start</button>
        <div class="shares">
          <p>Start turns on your camera{settings.talkWithCoach ? " and microphone" : ""}.</p>
          <dl>
            <div>
              <dt><Icon name="eye" size={22} />Camera</dt>
              <dd>
                The picture stays on this device{settings.talkWithCoach && settings.allowPhoto
                  ? ", except one still photo each time you ask the coach what it can see."
                  : "."}
              </dd>
            </div>
            <div>
              <dt><Icon name={settings.talkWithCoach ? "mic" : "mic-off"} size={22} />Microphone</dt>
              <dd>{settings.talkWithCoach ? "Your voice goes to the talking coach." : "Not used."}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section class="diary" aria-labelledby="diary-title">
        <header>
          <h2 id="diary-title">Diary</h2>
          {#if streak > 1}<p class="streak">{streak} days in a row</p>{/if}
          <p class="kept">Saved on this device only.</p>
        </header>
        <div class="log">
          <ol class="week" aria-label="The last seven days">
            {#each week as day (day.key)}
              <li class={day.state} class:this-day={day.today} aria-current={day.today ? "date" : undefined}>
                <span aria-hidden="true">{day.label}</span>
                <strong aria-hidden="true">{day.date}</strong>
                <span class="mark" aria-hidden="true">{#if day.state === "done"}<Icon name="check" size={22} />{/if}</span>
                <span class="sr">{day.name}, {DAY_WORDS[day.state]}</span>
              </li>
            {/each}
          </ol>
          {#if diary.length === 0}
            <p class="empty">No sessions yet.</p>
          {:else}
            <ul class="entries">
              {#each entries as entry (entry.id)}
                <li>
                  <span class="when"><strong>{entryDate(entry)}</strong> {entryTime(entry)}</span>
                  <span class="what">{entrySummary(entry)}</span>
                  {#if entry.ended === "safety"}
                    <span class="how flag"><Icon name="alert" size={20} />Stopped for pain or unsteadiness</span>
                  {:else if entry.ended === "stopped"}
                    <span class="how">Stopped early</span>
                  {:else}
                    <span class="how">{entry.feeling ? FEELING_WORDS[entry.feeling] : "Finished"}</span>
                  {/if}
                </li>
              {/each}
            </ul>
            {#if diary.length > ENTRIES_SHOWN}
              <button class="btn ghost small" aria-expanded={showAllEntries} onclick={() => (showAllEntries = !showAllEntries)}>
                {showAllEntries ? "Show fewer" : `Show all ${diary.length} sessions`}
              </button>
            {/if}
          {/if}
        </div>
      </section>
    </main>
  </div>
{:else if view.step === "done"}
  <div class="page">
    <header class="top">
      <span class="wordmark" aria-label="wiipt">wii<b>pt</b></span>
    </header>
    <main class="column finish" class:safety={view.ended === "safety"}>
      <span class="badge" aria-hidden="true"><Icon name={view.ended === "safety" ? "alert" : "check"} size={40} /></span>
      <h1 tabindex="-1" bind:this={captionEl}>{doneTitle}</h1>
      <p class="lede" aria-live="polite">{doneLede}</p>
      {#if view.totalRaises > 0}
        <dl class="tally">
          <div><dt>Raises</dt><dd>{view.totalRaises}</dd></div>
          <div><dt>Sets</dt><dd>{view.set}</dd></div>
          {#if view.feeling && view.ended !== "safety"}
            <div><dt>How it felt</dt><dd class="word">{view.feeling === "good" ? "Good" : "Hard"}</dd></div>
          {/if}
        </dl>
      {/if}
      <p class="aside">
        <Icon name="shield" size={20} />
        {view.voice === "off"
          ? settings.talkWithCoach
            ? "The camera and microphone are now off."
            : "The camera is now off."
          : "The camera is off. The microphone switches off as soon as the coach finishes speaking."}
        {view.saved === false ? " This device would not save the session to your diary." : ""}
      </p>
      <button class="btn primary start" onclick={goHome}>Back to home</button>
    </main>
  </div>
{:else}
  <div class="session" class:asking style:--ratio={ratio}>
    <section class="stage" aria-label="Your camera picture">
      <div class="frame">
        <!-- svelte-ignore a11y_media_has_caption -->
        <video bind:this={video} playsinline muted onresize={matchPicture}></video>
        <ArmGuide frame={guideFrame} show={guideOn} />

        <div class="strip">
          <span class="pill" class:ok={sight.ok && !view.cameraProblem}>
            <Icon name={sight.ok ? "eye" : "eye-off"} size={20} />
            {view.cameraProblem ? "Camera off" : sight.text}
          </span>
          <span class="pill muted">
            <Icon name="shield" size={20} />
            {sendsPhoto ? "A photo is sent only when you ask" : "Picture stays on this device"}
          </span>
        </div>

        {#if view.cameraProblem}
          <div class="blocked">
            <Icon name="eye-off" size={44} />
            <h2>{cameraTitle[view.cameraProblem]}</h2>
            {#if view.cameraProblem !== "unsupported"}
              <button class="btn primary" onclick={retryCamera}>
                <Icon name="retry" />
                Try again
              </button>
            {/if}
          </div>
        {:else if view.step === "starting"}
          <div class="blocked">
            <span class="spinner" aria-hidden="true"></span>
            <h2>Getting ready</h2>
            <p>Your browser may ask to use the camera{settings.talkWithCoach ? " and microphone" : ""}. Choose Allow.</p>
          </div>
        {:else if view.step === "framing"}
          <div class="ready" role="progressbar" aria-label="Getting you in view" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(view.readyProgress * 100)}>
            <span>{view.readyProgress > 0 && sight.ok ? "Hold still" : "Finding you"}</span>
            <span class="bar"><span style:transform={`scaleX(${sight.ok ? view.readyProgress : 0})`}></span></span>
          </div>
        {:else if view.step === "raising"}
          <p class="count" aria-label={`${view.raises} of ${view.targetRaises} raises`}>
            <strong>{view.raises}</strong><span>of {view.targetRaises}</span>
          </p>
        {/if}
      </div>
    </section>

    <section class="coach" aria-label="Coach">
      <header class="coach-top">
        <span class="wordmark small" aria-label="wiipt">wii<b>pt</b></span>
        <ol class="steps" aria-label="Steps">
          {#each STEPS as label, index (label)}
            <li class:now={stepNumber === index + 1} class:past={stepNumber > index + 1} aria-current={stepNumber === index + 1 ? "step" : undefined}>
              <span class="num">{#if stepNumber > index + 1}<Icon name="check" size={18} />{:else}{index + 1}{/if}</span>
              <span class="label">{label}</span>
            </li>
          {/each}
        </ol>
      </header>

      <div class="say">
        <div class="caption-view" class:streamed={view.captionStreamed} tabindex="-1" bind:this={captionEl}>
          {#key view.captionId}
            <p class="caption" in:captionIn out:captionOut>{view.caption}</p>
          {/key}
        </div>
        <!-- A screen reader hears whole sentences, once each, not every word as it arrives. -->
        <div class="sr" aria-live="polite">
          {#each view.captionSaid as sentence, index (`${view.captionId}:${index}`)}
            <span>{sentence} </span>
          {/each}
        </div>
        <p class="status {status.tone}" class:empty={!status.text}>
          <span class="status-icon" class:pulse={status.tone === "listen"}><Icon name={status.icon} /></span>
          <span role="status">{status.text}</span>
        </p>
        <div class="heard-slot">
          {#if live && view.heard && (view.hearing || view.awaitingAnswer)}
            <p class="heard"><span>You said</span> “{view.heard}”</p>
          {/if}
        </div>
      </div>

      {#if view.awaitingAnswer && !view.paused}
        <div class="answers" role="group" aria-label={view.step === "feedback" ? "How did that feel?" : "One more set?"}>
          {#if view.step === "feedback"}
            <button class="btn answer" onclick={() => (session.answerFeeling("good"), afterPress())}>It felt good</button>
            <button class="btn answer" onclick={() => (session.answerFeeling("hard"), afterPress())}>It was hard</button>
            <button class="btn answer hurt" onclick={() => session.answerFeeling("hurt")}>It hurt</button>
          {:else}
            <button class="btn answer" onclick={() => (session.answerAnother(true), afterPress())}>One more set</button>
            <button class="btn answer" onclick={() => session.answerAnother(false)}>Finish for today</button>
          {/if}
        </div>
      {/if}

      {#if view.voiceNotice}
        <div class="notice" role="status">
          <Icon name="mic-off" />
          <p>{view.voiceNotice}</p>
          {#if view.canRetryVoice}
            <button class="btn ghost small" onclick={() => session.retryVoice()}>Try the voice again</button>
          {/if}
        </div>
      {/if}

    </section>

    <footer class="controls" aria-label="Session controls">
      <div class="row">
        {#if asking}
          <!-- Nothing is running to pause while a question is waiting. -->
        {:else if view.paused}
          <button class="btn primary" onclick={() => (session.resume(), afterPress())}>
            <Icon name="play" />
            Continue
          </button>
        {:else}
          <button class="btn ghost" onclick={() => (session.pause(), afterPress())} disabled={view.step === "starting" || view.cameraProblem !== null}>
            <Icon name="pause" />
            Pause
          </button>
        {/if}
        <button class="btn ghost" onclick={() => session.stop()}>
          <Icon name="stop" />
          Stop
        </button>
      </div>
      {#if !(asking && view.step === "feedback")}
        <button class="btn warn" onclick={() => session.safetyStop()}>
          <Icon name="alert" />
          Pain or unsteady
        </button>
      {/if}
      <p class="mic">
        <Icon name={live ? "mic" : "mic-off"} size={20} />
        {live ? "Microphone on" : view.voice === "connecting" ? "Microphone starting" : "Microphone off"}
      </p>
    </footer>
  </div>
{/if}
