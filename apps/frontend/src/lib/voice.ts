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
}

export interface VoiceControllerOptions {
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
  };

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
      audioEl.muted = muted;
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
      options.onCoachAudioStart?.(now);
    } else {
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
      audioEl.muted = false;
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
    emit({
      phase: "idle",
      detail: notice,
      error: null,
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

  function failCall(mine: number, message: string) {
    if (mine !== callGen) return;
    endCall(null);
    emit({ error: message });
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

  function handleTranscriptDelta(delta: string) {
    if (!delta) return;
    recentTranscript = (recentTranscript + delta).slice(-400);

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
      const refId = typeof event.event_id === "string" ? commentaryEventToCue.get(event.event_id) : undefined;
      options.onCommentaryAppended?.(refId);
    } else if (type === "session.input_transcript.delta" && typeof event.delta === "string") {
      handleTranscriptDelta(event.delta);
    } else if (type === "session.delegation.created") {
      const delegation = event.delegation as { id?: unknown } | undefined;
      if (typeof delegation?.id === "string" && delegation.id) {
        void handleDelegation(mine, delegation.id);
      }
    } else if (type === "session.closed") {
      endCall("Call ended.");
    }
  }

  async function startCall() {
    endCall(null);
    const mine = callGen;

    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      emit({ error: "Voice calls need a modern browser on a secure (https) page." });
      return;
    }

    emit({ phase: "connecting", detail: "Requesting mic…", error: null, snapshotStatus: null });

    let granted: MediaStream;
    try {
      granted = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch (error) {
      failCall(mine, micErrorMessage(error));
      return;
    }

    if (mine !== callGen) {
      stopMedia(granted);
      return;
    }

    micStream = granted;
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
      failCall(mine, msg);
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
        content: allowed ? SNAPSHOT_OPT_IN_INSTRUCTION : SNAPSHOT_OPT_OUT_INSTRUCTION,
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
  };
}
