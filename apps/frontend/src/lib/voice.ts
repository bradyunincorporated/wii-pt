import { matchesSafetyPhrase } from "./coaching-config";

export type CallPhase = "idle" | "connecting" | "live";

export interface VoiceState {
  phase: CallPhase;
  detail: string | null;
  error: string | null;
  snapshotStatus: string | null;
  standby: boolean;
  coachAudible: boolean;
  locallyMuted: boolean;
  userSpeaking: boolean;
  /** Why the last call failed, so the guided view can explain it in its own plain words. */
  errorKind: VoiceErrorKind | null;
  micEnabled: boolean;
  /** The browser is still asking the person whether the microphone may be used. */
  micPending: boolean;
  thinking: ThinkingStatus | null;
}

export type VoiceErrorKind = "mic-blocked" | "mic-missing" | "unsupported" | "not-configured" | "connection";

/** What happened to the most recent question handed to the background thinking model. */
export interface ThinkingStatus {
  state: "working" | "answered" | "failed" | "cancelled";
  model: string | null;
  /** Service tier OpenAI reports it actually used, which can differ from the one requested. */
  serviceTier: string | null;
  requestedServiceTier: string | null;
  ms: number | null;
  withPhoto: boolean;
}

export interface UserSpeechInfo {
  /** Words heard since the person's current turn began. */
  utterance: string;
  /** False when the words arrived while the coach was audible and the local mic level saw no speech (likely echo). */
  trusted: boolean;
}

export interface VoiceControllerOptions {
  /** "guided" is the participant session; the default is the team lab view's behaviour. */
  mode?: "guided" | "lab";
  /** Guided mode: short plain notes about where the session is, sent with each question to the thinking model. */
  getThinkingContext?: () => string;
  onUserTranscript?: (delta: string, info: UserSpeechInfo) => void;
  onCoachTranscript?: (delta: string) => void;
  onChange: (state: VoiceState) => void;
  captureFrame: () => string | null;
  isSnapshotsAllowed: () => boolean;
  isCoachingAllowed: () => boolean;
  getCoachingSummary?: () => string | null;
  onUserSpeechChange?: (speaking: boolean, timestampMs: number) => void;
  onCoachAudioStart?: (timestampMs: number) => void;
  onCoachAudioEnd?: (timestampMs: number) => void;
  onCommentaryAppended?: (cueId?: string) => void;
  onSafetyPhrase?: (keyword: string, timestampMs: number) => void;
  onHangup?: (timestampMs: number) => void;
}

export interface MockVoiceHandle {
  sentEvents: Array<Record<string, unknown>>;
  injectServerEvent: (event: Record<string, unknown>) => void;
  simulateCoachAudio: (active: boolean) => void;
  simulateUserMic: (speaking: boolean) => void;
  disconnect: () => void;
}

export interface VoiceController {
  attachAudio: (element: HTMLAudioElement | null) => void;
  startCall: () => Promise<void>;
  endCall: (notice?: string | null) => void;
  notifySnapshotOptIn: (allowed: boolean) => void;
  notifyCoachingOptIn: (allowed: boolean) => void;
  sendProactiveCommentary: (cueId: string, spokenText: string) => boolean;
  sendQuietThinking: (note: string) => boolean;
  cutCoachPlayback: () => void;
  startMockCall: () => MockVoiceHandle;
  /** Guided mode: a line for the coach to say. Returns false when there is no live call to say it. */
  sendCommentary: (spokenText: string) => boolean;
  /** Guided mode: silent background note for the coach. */
  sendThinking: (note: string) => boolean;
  sendInstructions: (text: string) => boolean;
  /** Stops sending microphone audio without ending the call. */
  setMicEnabled: (enabled: boolean) => void;
  /** Keeps the coach's voice silent for as long as the person has sound switched off. */
  silenceOutput: (silent: boolean) => void;
  /** Drops any question the thinking model is still working on. */
  cancelThinking: () => void;
}

const MAX_CALL_MS = 10 * 60 * 1000;
const MAX_SNAPSHOT_CHARS = 350_000;
const MAX_SNAPSHOT_WIDTH = 768;
const MAX_APPEND_CHARS = 900; // Well below documented 500-token limit.

const SNAPSHOT_OPT_IN_INSTRUCTION =
  "Camera snapshots are now enabled. Only when the user asks what you can see on their webcam right now, delegate to the client to inspect one still webcam frame. Never claim to observe motion from a single still frame.";

const SNAPSHOT_OPT_OUT_INSTRUCTION =
  "Camera snapshots are now turned off. Do not delegate for camera inspection; if asked what you can see, explain that camera snapshots are off.";

const COACHING_OPT_IN_INSTRUCTION =
  "Proactive movement coaching is now enabled. Stay silent while the user exercises unless directly addressed or given session commentary to speak. Keep spoken coaching cues under 10 words, calm, and purely observational from provided measurements. Never diagnose, judge pain or safety, or suggest clinical progression. If the user mentions pain, dizziness, or unsteadiness, tell them calmly to stop and rest.";

const COACHING_OPT_OUT_INSTRUCTION =
  "Proactive movement coaching is now turned off. Stay silent unless the user speaks to you directly, and do not give unsolicited exercise cues.";

// A question about how the person looks or is positioned right now needs a photo: "how is this?",
// "is this too high?", "am I doing it right?". A passing "I see" or a question about anything else
// must never send one.
const PHOTO_QUESTION_RE = new RegExp(
  [
    "\\b(what (can|do|could) you see|(can|could|do|did) you see\\b|see me\\b|have a look|take a look|check (me|my|this|that)\\b)",
    "\\blook(ing)? at (me|my|this|that|how)\\b",
    "\\bhow('s| is| about| does| was)? (this|that)\\b|\\bhow (do|did) i look|\\bhow am i\\b|\\bhow are my\\b|\\bhow does it look",
    "\\b(is|was|are|am) (this|that|i|my \\w+|these|they)\\b.{0,30}\\b(high|low|far|close|wide|straight|level|even|right|correct|ok|okay|good|enough|wrong|bent|crooked)\\b",
    "\\btoo (high|low|far|wide|close)\\b|\\b(high|low|far|straight|level|wide) enough\\b",
    "\\blike (this|that)\\b",
    "\\b(doing|done) (it|this|that) (right|correctly|properly|wrong|okay|ok)\\b",
  ].join("|"),
  "i",
);
const USER_TURN_GAP_MS = 4000;

const GUIDED_PHOTO_ON_INSTRUCTION =
  "The person has now allowed the helper to look at one still photo from their camera. Whenever they ask anything that needs eyes on them, delegate it at once, without asking them to confirm and without waiting for the words photo or screenshot: for example \"how is this?\", \"is this too high?\", \"am I doing it right?\", \"are my arms level?\", \"how do I look?\", \"can you see me?\". Never answer such a question from a guess, and never say you cannot see. Say what the helper reports in your own plain words. Never claim to see movement from a still photo.";
const GUIDED_PHOTO_OFF_INSTRUCTION =
  "Photos are now switched off. You cannot see the person. If they ask what you can see, say the photo setting is off and that they can turn it on in Settings.";

const STOP_SPEAKING_INSTRUCTION =
  "Stop speaking immediately and do not resume that cue. Stay silent until the user speaks to you or new commentary arrives.";

let eventSeq = 0;
function nextEventId(): string {
  eventSeq += 1;
  return `evt_wii_${Date.now()}_${eventSeq}`;
}

export function captureVideoFrame(video: HTMLVideoElement | null): string | null {
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  const scale = Math.min(1, MAX_SNAPSHOT_WIDTH / video.videoWidth);
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, width, height);
  let dataUrl = canvas.toDataURL("image/jpeg", 0.72);
  if (dataUrl.length > MAX_SNAPSHOT_CHARS) {
    dataUrl = canvas.toDataURL("image/jpeg", 0.5);
  }
  return dataUrl.length <= MAX_SNAPSHOT_CHARS ? dataUrl : null;
}

function stopMedia(stream: MediaStream | null) {
  for (const track of stream?.getTracks() ?? []) {
    track.onended = null;
    track.stop();
  }
}

function micErrorKind(error: unknown): VoiceErrorKind {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "mic-blocked";
  return "mic-missing";
}

function micErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Microphone access is blocked. Allow the mic in site settings and try again.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No microphone found. Connect a mic and try again.";
  }
  return "Could not open the microphone. Another app may be using it.";
}

function postHangup(sessionId: string) {
  void fetch("/api/voice/hangup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId }),
    keepalive: true,
  }).catch(() => {});
}

function computeRms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples[i]!;
    sum += v * v;
  }
  return samples.length > 0 ? Math.sqrt(sum / samples.length) : 0;
}

export function createVoiceController(options: VoiceControllerOptions): VoiceController {
  let state: VoiceState = {
    phase: "idle",
    detail: null,
    error: null,
    snapshotStatus: null,
    standby: false,
    coachAudible: false,
    locallyMuted: false,
    userSpeaking: false,
    errorKind: null,
    micEnabled: true,
    micPending: false,
    thinking: null,
  };
  const guided = options.mode === "guided";

  let audioEl: HTMLAudioElement | null = null;
  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;
  let mockSendSink: ((payload: Record<string, unknown>) => boolean) | null = null;
  let micStream: MediaStream | null = null;
  let abort: AbortController | null = null;
  let sessionId: string | null = null;
  let maxTimer: number | null = null;
  let levelTimer: number | null = null;
  let muteSafetyTimer: number | null = null;
  let transcriptSpeechTimer: number | null = null;
  let audioCtx: AudioContext | null = null;
  let micAnalyser: AnalyserNode | null = null;
  let remoteAnalyser: AnalyserNode | null = null;

  let callGen = 0;
  let recentTranscript = "";
  let safetyCheckedLen = 0;
  const inFlightDelegations = new Set<string>();
  let thinkingAbort: AbortController | null = null;
  let outputSilenced = false;
  // Guided mode: what the coach has just been saying, so its own voice coming back through the
  // microphone is not mistaken for the person.
  let coachWords: string[] = [];
  let coachQuietAt = -Infinity;
  let micVoiceAt = -Infinity;
  let heldInput = "";
  let heldInputTimer: number | null = null;
  let userUtterance = "";
  let lastUserDeltaAt = 0;
  let coachSpokeSinceUser = false;
  const commentaryEventToCue = new Map<string, string>();

  // Level-monitor hysteresis counters.
  let remoteActiveMs = 0;
  let remoteSilentMs = 0;
  let micActiveMs = 0;
  let micSilentMs = 0;
  let mockCoachAudioActive = false;
  let mockUserMicActive = false;

  function emit(patch: Partial<VoiceState>) {
    state = { ...state, ...patch };
    options.onChange(state);
  }

  function setLocalMute(muted: boolean) {
    if (muteSafetyTimer !== null) {
      window.clearTimeout(muteSafetyTimer);
      muteSafetyTimer = null;
    }
    if (audioEl) {
      audioEl.muted = muted || outputSilenced;
    }
    if (state.locallyMuted !== muted) {
      emit({ locallyMuted: muted });
    }
    if (muted) {
      // Never leave output muted permanently if remote stream stops sending frames.
      muteSafetyTimer = window.setTimeout(() => {
        setLocalMute(false);
      }, 3800);
    }
  }

  function setUserSpeaking(next: boolean) {
    if (state.userSpeaking === next) return;
    emit({ userSpeaking: next });
    options.onUserSpeechChange?.(next, performance.now());
    if (next && state.locallyMuted && !state.coachAudible) {
      // Safe to restore output element for the user's new turn once coach output is quiet.
      setLocalMute(false);
    }
  }

  function setCoachAudible(next: boolean) {
    if (state.coachAudible === next) return;
    const detail = next ? "Speaking" : state.standby ? "Standby" : "Listening";
    emit({ coachAudible: next, detail: state.phase === "live" ? detail : state.detail });
    const now = performance.now();
    if (next) {
      coachSpokeSinceUser = true;
      options.onCoachAudioStart?.(now);
    } else {
      coachQuietAt = now;
      options.onCoachAudioEnd?.(now);
      if (state.locallyMuted) {
        setLocalMute(false);
      }
    }
  }

  function sendEvent(payload: Record<string, unknown>): boolean {
    if (mockSendSink) {
      return mockSendSink(payload);
    }
    if (!dc || dc.readyState !== "open") return false;
    try {
      dc.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  function cleanupAudioMonitors() {
    if (levelTimer !== null) {
      window.clearInterval(levelTimer);
      levelTimer = null;
    }
    if (muteSafetyTimer !== null) {
      window.clearTimeout(muteSafetyTimer);
      muteSafetyTimer = null;
    }
    if (transcriptSpeechTimer !== null) {
      window.clearTimeout(transcriptSpeechTimer);
      transcriptSpeechTimer = null;
    }
    micAnalyser = null;
    remoteAnalyser = null;
    remoteActiveMs = 0;
    remoteSilentMs = 0;
    micActiveMs = 0;
    micSilentMs = 0;
    mockCoachAudioActive = false;
    mockUserMicActive = false;
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  }

  function ensureLevelLoop(mine: number) {
    if (levelTimer !== null) return;
    const micBuf = new Float32Array(256);
    const remBuf = new Float32Array(256);
    const tickMs = 60;

    levelTimer = window.setInterval(() => {
      if (mine !== callGen || state.phase !== "live") return;

      // 1. Remote coach output audio detection (runs on incoming track before audioEl.muted).
      let remSpeaking = mockCoachAudioActive;
      if (!remSpeaking && remoteAnalyser) {
        remoteAnalyser.getFloatTimeDomainData(remBuf);
        remSpeaking = computeRms(remBuf) >= 0.012;
      }

      if (remSpeaking) {
        remoteActiveMs += tickMs;
        remoteSilentMs = 0;
        if (!state.coachAudible && remoteActiveMs >= 60) {
          setCoachAudible(true);
        }
      } else {
        remoteSilentMs += tickMs;
        remoteActiveMs = 0;
        if (state.coachAudible && remoteSilentMs >= 360) {
          setCoachAudible(false);
        } else if (!state.coachAudible && state.locallyMuted && remoteSilentMs >= 420) {
          setLocalMute(false);
        }
      }

      // 2. Local mic VAD with higher threshold while coach plays unmuted (echo guard).
      let micSpeaking = mockUserMicActive;
      if (!micSpeaking && micAnalyser) {
        micAnalyser.getFloatTimeDomainData(micBuf);
        const rms = computeRms(micBuf);
        const threshold = state.coachAudible && !state.locallyMuted ? 0.048 : 0.02;
        micSpeaking = rms >= threshold;
      }

      if (micSpeaking) {
        if (!state.coachAudible) micVoiceAt = performance.now();
        micActiveMs += tickMs;
        micSilentMs = 0;
        if (!state.userSpeaking && micActiveMs >= 60) {
          setUserSpeaking(true);
        }
      } else if (transcriptSpeechTimer === null) {
        micSilentMs += tickMs;
        micActiveMs = 0;
        if (state.userSpeaking && micSilentMs >= 420) {
          setUserSpeaking(false);
        }
      }
    }, tickMs);
  }

  function attachStreamAnalyser(stream: MediaStream, kind: "mic" | "remote", mine: number) {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      audioCtx ??= new Ctx();
      if (audioCtx.state === "suspended") {
        void audioCtx.resume().catch(() => {});
      }
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      if (kind === "mic") {
        micAnalyser = analyser;
      } else {
        remoteAnalyser = analyser;
      }
      ensureLevelLoop(mine);
    } catch {
      // Browser blocked WebAudio analysis; caption and transcript paths still function.
    }
  }

  function endCall(notice: string | null = null) {
    const wasActive = state.phase !== "idle";
    callGen += 1;
    if (maxTimer !== null) {
      window.clearTimeout(maxTimer);
      maxTimer = null;
    }
    abort?.abort();
    abort = null;

    const activeId = sessionId;
    sessionId = null;
    const dcWasOpen = dc?.readyState === "open" || mockSendSink !== null;
    if (dcWasOpen) {
      sendEvent({ type: "session.close", event_id: nextEventId() });
    }
    mockSendSink = null;
    if (dc) {
      dc.onopen = null;
      dc.onmessage = null;
      dc.onerror = null;
      dc.onclose = null;
      try {
        dc.close();
      } catch {}
      dc = null;
    }
    stopMedia(micStream);
    micStream = null;
    cleanupAudioMonitors();

    if (pc) {
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {}
      pc = null;
    }
    if (audioEl) {
      audioEl.muted = outputSilenced;
      audioEl.pause();
      audioEl.srcObject = null;
    }
    if (activeId && !dcWasOpen) {
      postHangup(activeId);
    }
    recentTranscript = "";
    safetyCheckedLen = 0;
    inFlightDelegations.clear();
    commentaryEventToCue.clear();
    thinkingAbort?.abort();
    thinkingAbort = null;
    coachWords = [];
    coachQuietAt = -Infinity;
    micVoiceAt = -Infinity;
    heldInput = "";
    if (heldInputTimer !== null) window.clearTimeout(heldInputTimer);
    heldInputTimer = null;
    userUtterance = "";
    coachSpokeSinceUser = false;
    emit({
      phase: "idle",
      detail: notice,
      error: null,
      errorKind: null,
      micEnabled: true,
      micPending: false,
      thinking: state.thinking?.state === "working" ? { ...state.thinking, state: "cancelled" } : state.thinking,
      snapshotStatus: null,
      standby: false,
      coachAudible: false,
      locallyMuted: false,
      userSpeaking: false,
    });
    if (wasActive) {
      options.onHangup?.(performance.now());
    }
  }

  function failCall(mine: number, message: string, kind: VoiceErrorKind = "connection") {
    if (mine !== callGen) return;
    endCall(null);
    emit({ error: message, errorKind: kind });
  }

  function replyToDelegation(delegationId: string, content: string, spoken = true) {
    sendEvent({
      type: spoken ? "session.commentary.append" : "session.thinking.append",
      event_id: nextEventId(),
      delegation_id: delegationId,
      content: content.slice(0, MAX_APPEND_CHARS),
    });
  }

  // Guided mode: the spoken coach hands a question to the background thinking model through this app's
  // backend, and the answer goes back for the coach to say. A newer question replaces an older one.
  async function handleGuidedDelegation(mine: number, delegationId: string) {
    if (mine !== callGen || inFlightDelegations.has(delegationId)) return;
    thinkingAbort?.abort();
    const controller = new AbortController();
    thinkingAbort = controller;
    inFlightDelegations.add(delegationId);

    // The coach can hand a question over a moment before its words have arrived here.
    if (!(userUtterance || recentTranscript).trim()) {
      await new Promise((resolve) => window.setTimeout(resolve, 600));
      if (mine !== callGen || controller.signal.aborted) {
        inFlightDelegations.delete(delegationId);
        return;
      }
    }
    const question = (userUtterance || recentTranscript).trim().slice(-400);
    // A photo leaves the device only when the setting is on and the person's own words need the coach to look.
    const wantsPhoto = options.isSnapshotsAllowed() && PHOTO_QUESTION_RE.test(question);
    const imageDataUrl = wantsPhoto ? options.captureFrame() : null;
    const context = [
      options.getThinkingContext?.() ?? "",
      options.isSnapshotsAllowed()
        ? imageDataUrl
          ? "One still photo is attached."
          : wantsPhoto
            ? "The camera picture could not be read just now, so no photo is attached."
            : "No photo is attached."
        : "Photos are switched off, so you cannot see the person.",
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 600);
    const base: ThinkingStatus = {
      state: "working",
      model: null,
      serviceTier: null,
      requestedServiceTier: null,
      ms: null,
      withPhoto: Boolean(imageDataUrl),
    };
    emit({ thinking: base });
    const started = performance.now();

    try {
      const res = await fetch("/api/voice/think", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, context, ...(imageDataUrl ? { imageDataUrl } : {}) }),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => null)) as {
        answer?: unknown;
        model?: unknown;
        serviceTier?: unknown;
        requestedServiceTier?: unknown;
      } | null;
      if (mine !== callGen || controller.signal.aborted) return;
      const answer = typeof body?.answer === "string" ? body.answer.trim() : "";
      if (!res.ok || !answer) {
        emit({ thinking: { ...base, state: "failed", ms: Math.round(performance.now() - started) } });
        replyToDelegation(
          delegationId,
          "The helper could not work that out just now. Tell the person so in one short sentence and carry on.",
        );
        return;
      }
      emit({
        thinking: {
          ...base,
          state: "answered",
          model: typeof body?.model === "string" ? body.model : null,
          serviceTier: typeof body?.serviceTier === "string" ? body.serviceTier : null,
          requestedServiceTier: typeof body?.requestedServiceTier === "string" ? body.requestedServiceTier : null,
          ms: Math.round(performance.now() - started),
        },
      });
      replyToDelegation(delegationId, answer);
    } catch {
      if (mine !== callGen) return;
      if (controller.signal.aborted) {
        // Dropped on purpose (a newer question, pause or stop): tell the coach quietly, say nothing aloud.
        if (state.thinking?.state === "working" && thinkingAbort === controller) {
          emit({ thinking: { ...base, state: "cancelled" } });
        }
        replyToDelegation(delegationId, "That question was dropped. Do not answer it.", false);
        return;
      }
      emit({ thinking: { ...base, state: "failed", ms: Math.round(performance.now() - started) } });
      replyToDelegation(
        delegationId,
        "The helper could not be reached just now. Tell the person so in one short sentence and carry on.",
      );
    } finally {
      inFlightDelegations.delete(delegationId);
      if (thinkingAbort === controller) thinkingAbort = null;
    }
  }

  async function handleDelegation(mine: number, delegationId: string) {
    if (mine !== callGen || inFlightDelegations.has(delegationId)) return;
    inFlightDelegations.add(delegationId);

    try {
      if (!options.isSnapshotsAllowed()) {
        const repContext = options.isCoachingAllowed() ? options.getCoachingSummary?.() : null;
        const suffix = repContext ? ` Local movement summary (no camera image): ${repContext}` : "";
        sendEvent({
          type: "session.commentary.append",
          event_id: nextEventId(),
          delegation_id: delegationId,
          content:
            `Camera snapshots are turned off. Tell the user to enable Allow camera snapshots if they want you to look at a single webcam frame.${suffix}`.slice(
              0,
              MAX_APPEND_CHARS,
            ),
        });
        return;
      }

      const imageDataUrl = options.captureFrame();
      if (!imageDataUrl) {
        sendEvent({
          type: "session.commentary.append",
          event_id: nextEventId(),
          delegation_id: delegationId,
          content:
            "The webcam is currently off. Tell the user to click Start camera if they want you to inspect a single still frame.",
        });
        return;
      }

      const question = recentTranscript.trim().slice(-400) || undefined;
      emit({ snapshotStatus: "Inspecting 1 frame…" });

      const res = await fetch("/api/voice/snapshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageDataUrl, question }),
        signal: abort?.signal,
      });
      if (mine !== callGen) return;

      if (!res.ok) {
        emit({ snapshotStatus: "Snapshot failed" });
        sendEvent({
          type: "session.commentary.append",
          event_id: nextEventId(),
          delegation_id: delegationId,
          content: "Could not inspect the webcam frame right now. Let the user know briefly.",
        });
        return;
      }

      const body = (await res.json().catch(() => null)) as { description?: unknown } | null;
      const description = typeof body?.description === "string" ? body.description.trim() : "";
      if (!description) {
        emit({ snapshotStatus: "Snapshot failed" });
        sendEvent({
          type: "session.commentary.append",
          event_id: nextEventId(),
          delegation_id: delegationId,
          content: "Could not read the webcam frame clearly. Let the user know briefly.",
        });
        return;
      }

      const stamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      emit({ snapshotStatus: `Snapshot sent (${stamp})` });
      sendEvent({
        type: "session.commentary.append",
        event_id: nextEventId(),
        delegation_id: delegationId,
        content: `Single still webcam frame observation (still frame only, no motion observed): ${description}`.slice(
          0,
          MAX_APPEND_CHARS,
        ),
      });
    } catch {
      if (mine !== callGen) return;
      emit({ snapshotStatus: "Snapshot failed" });
      sendEvent({
        type: "session.commentary.append",
        event_id: nextEventId(),
        delegation_id: delegationId,
        content: "Could not inspect the webcam frame right now. Let the user know briefly.",
      });
    } finally {
      inFlightDelegations.delete(delegationId);
    }
  }

  const ECHO_TAIL_MS = 2500;
  const ECHO_WORD_MEMORY = 90;

  function wordsOf(text: string): string[] {
    return text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  }

  function rememberCoachWords(text: string) {
    const words = wordsOf(text);
    if (words.length === 0) return;
    coachWords = coachWords.concat(words).slice(-ECHO_WORD_MEMORY);
  }

  /** The coach is speaking, or stopped so recently that its last words can still be arriving as input. */
  function echoWindowOpen(): boolean {
    if (state.coachAudible && !state.locallyMuted) return true;
    // Once the microphone itself has picked up a voice in the quiet after the coach, the person is talking.
    return performance.now() - coachQuietAt < ECHO_TAIL_MS && micVoiceAt <= coachQuietAt;
  }

  // Input words that only repeat what the coach is saying are its own voice picked up by the
  // microphone. Each word is judged by itself, so a real "stop" spoken over the coach still gets through.
  function withoutEcho(text: string): string {
    const said = new Set(coachWords);
    return text
      .split(/(\s+)/)
      .filter((part) => {
        const words = wordsOf(part);
        return words.length === 0 || !words.every((word) => said.has(word));
      })
      .join("")
      .replace(/\s+/g, " ");
  }

  function flushHeldInput() {
    if (heldInputTimer !== null) window.clearTimeout(heldInputTimer);
    heldInputTimer = null;
    const held = heldInput;
    heldInput = "";
    const kept = withoutEcho(held);
    if (kept.trim()) acceptTranscript(kept);
  }

  function handleTranscriptDelta(delta: string) {
    if (!delta) return;
    if (!guided) {
      acceptTranscript(delta);
      return;
    }
    if (!echoWindowOpen() && !heldInput) {
      acceptTranscript(delta);
      return;
    }
    // Words can arrive in pieces, so they are judged once whole.
    heldInput += delta;
    const cut = heldInput.search(/\s\S*$/);
    if (cut > 0) {
      const whole = heldInput.slice(0, cut);
      heldInput = heldInput.slice(cut);
      const kept = withoutEcho(whole);
      if (kept.trim()) acceptTranscript(kept);
    }
    if (heldInputTimer !== null) window.clearTimeout(heldInputTimer);
    heldInputTimer = window.setTimeout(flushHeldInput, 320);
  }

  function acceptTranscript(delta: string) {
    recentTranscript = (recentTranscript + delta).slice(-400);
    const now = performance.now();
    if (coachSpokeSinceUser || now - lastUserDeltaAt > USER_TURN_GAP_MS) {
      userUtterance = "";
      coachSpokeSinceUser = false;
    }
    lastUserDeltaAt = now;
    userUtterance = (userUtterance + delta).slice(-400);
    options.onUserTranscript?.(delta, {
      utterance: userUtterance,
      trusted: !state.coachAudible || state.locallyMuted || micActiveMs > 0 || mockUserMicActive,
    });

    // Check newly arrived words for pain, dizziness, or unsteadiness stop triggers.
    const tail = recentTranscript.slice(Math.max(0, safetyCheckedLen - 24));
    safetyCheckedLen = recentTranscript.length;
    const safetyWord = matchesSafetyPhrase(tail);
    if (safetyWord) {
      options.onSafetyPhrase?.(safetyWord, performance.now());
    }

    // Treat input transcript activity as user speech unless coach is currently speaking unmuted
    // without local mic confirmation (guards against laptop speaker bleed).
    if (!state.coachAudible || state.locallyMuted) {
      setUserSpeaking(true);
      if (transcriptSpeechTimer !== null) {
        window.clearTimeout(transcriptSpeechTimer);
      }
      transcriptSpeechTimer = window.setTimeout(() => {
        transcriptSpeechTimer = null;
        if (!mockUserMicActive && micActiveMs === 0) {
          setUserSpeaking(false);
        }
      }, 650);
    }
  }

  function onServerEvent(mine: number, raw: unknown) {
    if (mine !== callGen || typeof raw !== "string") return;
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = event.type;
    if (type === "session.started") {
      emit({ phase: "live", detail: "Listening", standby: false, error: null });
    } else if (type === "session.paused") {
      emit({ standby: true, detail: "Standby" });
    } else if (type === "session.resumed") {
      emit({ standby: false, detail: state.coachAudible ? "Speaking" : "Listening" });
    } else if (type === "session.commentary.appended") {
      // The acknowledgement names the event it answers in `client_event_id`; older builds read `event_id`.
      const ackId =
        typeof event.client_event_id === "string"
          ? event.client_event_id
          : typeof event.event_id === "string"
            ? event.event_id
            : null;
      options.onCommentaryAppended?.(ackId ? commentaryEventToCue.get(ackId) : undefined);
    } else if (type === "session.output_transcript.delta" && typeof event.delta === "string") {
      if (guided) rememberCoachWords(event.delta);
      options.onCoachTranscript?.(event.delta);
    } else if (type === "session.input_transcript.delta" && typeof event.delta === "string") {
      handleTranscriptDelta(event.delta);
    } else if (type === "session.delegation.created") {
      const delegation = event.delegation as { id?: unknown } | undefined;
      if (typeof delegation?.id === "string" && delegation.id) {
        void (guided ? handleGuidedDelegation(mine, delegation.id) : handleDelegation(mine, delegation.id));
      }
    } else if (type === "session.closed") {
      endCall("Call ended.");
    }
  }

  async function startCall() {
    endCall(null);
    const mine = callGen;

    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      emit({ error: "Voice calls need a modern browser on a secure (https) page.", errorKind: "unsupported" });
      return;
    }

    emit({
      phase: "connecting",
      detail: "Requesting mic…",
      error: null,
      errorKind: null,
      snapshotStatus: null,
      micPending: true,
    });

    let granted: MediaStream;
    try {
      granted = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch (error) {
      failCall(mine, micErrorMessage(error), micErrorKind(error));
      return;
    }

    if (mine !== callGen) {
      stopMedia(granted);
      return;
    }

    micStream = granted;
    emit({ micPending: false });
    for (const track of granted.getAudioTracks()) {
      track.onended = () => failCall(mine, "Microphone disconnected.");
    }
    attachStreamAnalyser(granted, "mic", mine);

    const peer = new RTCPeerConnection();
    pc = peer;
    for (const track of granted.getAudioTracks()) {
      peer.addTrack(track, granted);
    }
    peer.ontrack = (event) => {
      if (mine !== callGen) return;
      const remote = event.streams[0] ?? new MediaStream([event.track]);
      attachStreamAnalyser(remote, "remote", mine);
      if (audioEl) {
        audioEl.srcObject = remote;
        void audioEl.play().catch(() => {});
      }
    };
    peer.onconnectionstatechange = () => {
      if (mine !== callGen) return;
      if (peer.connectionState === "connected" && state.phase === "connecting") {
        emit({ phase: "live", detail: "Listening", standby: false });
        ensureLevelLoop(mine);
      } else if (peer.connectionState === "failed" || peer.connectionState === "disconnected") {
        failCall(mine, "Call disconnected. Click Call to try again.");
      }
    };

    const channel = peer.createDataChannel("oai-events");
    dc = channel;
    channel.onopen = () => {
      if (mine !== callGen) return;
      emit({ phase: "live", detail: "Listening", standby: false });
      ensureLevelLoop(mine);
    };
    channel.onmessage = (event) => onServerEvent(mine, event.data);

    emit({ detail: "Connecting…" });

    let offer: RTCSessionDescriptionInit;
    try {
      offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
    } catch {
      failCall(mine, "Could not start WebRTC audio.");
      return;
    }
    if (mine !== callGen || !offer.sdp) return;

    const controller = new AbortController();
    abort = controller;

    let res: Response;
    try {
      res = await fetch("/api/voice/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sdp: offer.sdp,
          ...(guided ? { mode: "guided" } : {}),
          allowSnapshots: options.isSnapshotsAllowed(),
          allowCoaching: options.isCoachingAllowed(),
        }),
        signal: controller.signal,
      });
    } catch {
      if (mine === callGen) failCall(mine, "Could not reach the voice server.");
      return;
    }

    const body = (await res.json().catch(() => null)) as {
      sessionId?: unknown;
      sdp?: unknown;
      error?: unknown;
    } | null;

    if (mine !== callGen) {
      if (typeof body?.sessionId === "string") postHangup(body.sessionId);
      return;
    }

    if (!res.ok) {
      const msg =
        res.status === 401
          ? "Session expired. Reload and enter the PIN."
          : typeof body?.error === "string"
            ? body.error
            : "Could not start voice call.";
      failCall(mine, msg, res.status === 503 ? "not-configured" : "connection");
      return;
    }

    if (typeof body?.sessionId !== "string" || typeof body?.sdp !== "string") {
      failCall(mine, "Unexpected response from voice server.");
      return;
    }

    sessionId = body.sessionId;
    try {
      await peer.setRemoteDescription({ type: "answer", sdp: body.sdp });
    } catch {
      failCall(mine, "Could not complete WebRTC handshake.");
      return;
    }
    if (mine !== callGen) return;

    maxTimer = window.setTimeout(() => {
      if (mine === callGen) endCall("Ended after 10-minute demo limit.");
    }, MAX_CALL_MS);
  }

  function startMockCall(): MockVoiceHandle {
    endCall(null);
    const mine = callGen;
    const sentEvents: Array<Record<string, unknown>> = [];
    mockSendSink = (payload) => {
      sentEvents.push(payload);
      return true;
    };
    emit({
      phase: "live",
      detail: "Listening",
      error: null,
      errorKind: null,
      snapshotStatus: null,
      standby: false,
      coachAudible: false,
      locallyMuted: false,
      userSpeaking: false,
    });
    ensureLevelLoop(mine);

    return {
      sentEvents,
      injectServerEvent(event) {
        onServerEvent(mine, JSON.stringify(event));
      },
      simulateCoachAudio(active) {
        mockCoachAudioActive = active;
      },
      simulateUserMic(speaking) {
        mockUserMicActive = speaking;
      },
      disconnect() {
        if (mine === callGen) {
          endCall("Mock call ended.");
        }
      },
    };
  }

  return {
    attachAudio(element) {
      audioEl = element;
    },
    startCall,
    endCall,
    notifySnapshotOptIn(allowed) {
      if (state.phase !== "live") return;
      sendEvent({
        type: "session.instructions.append",
        event_id: nextEventId(),
        delegation_id: null,
        content: guided
          ? allowed
            ? GUIDED_PHOTO_ON_INSTRUCTION
            : GUIDED_PHOTO_OFF_INSTRUCTION
          : allowed
            ? SNAPSHOT_OPT_IN_INSTRUCTION
            : SNAPSHOT_OPT_OUT_INSTRUCTION,
      });
    },
    notifyCoachingOptIn(allowed) {
      if (state.phase !== "live") return;
      sendEvent({
        type: "session.instructions.append",
        event_id: nextEventId(),
        delegation_id: null,
        content: allowed ? COACHING_OPT_IN_INSTRUCTION : COACHING_OPT_OUT_INSTRUCTION,
      });
    },
    sendProactiveCommentary(cueId, spokenText) {
      if (state.phase !== "live" || !options.isCoachingAllowed()) return false;
      const eventId = nextEventId();
      commentaryEventToCue.set(eventId, cueId);
      if (commentaryEventToCue.size > 24) {
        const oldest = commentaryEventToCue.keys().next().value;
        if (oldest) commentaryEventToCue.delete(oldest);
      }
      setLocalMute(false);
      return sendEvent({
        type: "session.commentary.append",
        event_id: eventId,
        delegation_id: null,
        content: spokenText.trim().slice(0, MAX_APPEND_CHARS),
      });
    },
    sendQuietThinking(note) {
      // Hold back quiet thinking appends while a delegation is in flight or session is in standby
      // (per GPT-Live docs: any append cancels pending automatic delegation acknowledgments).
      if (
        state.phase !== "live" ||
        state.standby ||
        !options.isCoachingAllowed() ||
        inFlightDelegations.size > 0
      ) {
        return false;
      }
      return sendEvent({
        type: "session.thinking.append",
        event_id: nextEventId(),
        delegation_id: null,
        content: note.trim().slice(0, MAX_APPEND_CHARS),
      });
    },
    cutCoachPlayback() {
      if (state.phase !== "live") return;
      setLocalMute(true);
      sendEvent({
        type: "session.instructions.append",
        event_id: nextEventId(),
        delegation_id: null,
        content: STOP_SPEAKING_INSTRUCTION,
      });
    },
    startMockCall,
    sendCommentary(spokenText) {
      if (state.phase !== "live") return false;
      // The coach may put the line in its own words, so the line itself is remembered as well.
      rememberCoachWords(spokenText);
      setLocalMute(false);
      return sendEvent({
        type: "session.commentary.append",
        event_id: nextEventId(),
        delegation_id: null,
        content: spokenText.trim().slice(0, MAX_APPEND_CHARS),
      });
    },
    sendThinking(note) {
      // Any append cancels a pending automatic delegation acknowledgement, so hold notes back meanwhile.
      if (state.phase !== "live" || inFlightDelegations.size > 0) return false;
      return sendEvent({
        type: "session.thinking.append",
        event_id: nextEventId(),
        delegation_id: null,
        content: note.trim().slice(0, MAX_APPEND_CHARS),
      });
    },
    sendInstructions(text) {
      if (state.phase !== "live") return false;
      return sendEvent({
        type: "session.instructions.append",
        event_id: nextEventId(),
        delegation_id: null,
        content: text.trim().slice(0, MAX_APPEND_CHARS),
      });
    },
    setMicEnabled(enabled) {
      for (const track of micStream?.getAudioTracks() ?? []) {
        track.enabled = enabled;
      }
      if (!enabled) setUserSpeaking(false);
      if (state.micEnabled !== enabled) emit({ micEnabled: enabled });
    },
    silenceOutput(silent) {
      outputSilenced = silent;
      if (audioEl) audioEl.muted = silent || state.locallyMuted;
    },
    cancelThinking() {
      thinkingAbort?.abort();
    },
  };
}
