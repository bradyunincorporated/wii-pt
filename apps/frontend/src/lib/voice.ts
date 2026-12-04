export type CallPhase = "idle" | "connecting" | "live";

export interface VoiceState {
  phase: CallPhase;
  detail: string | null;
  error: string | null;
  snapshotStatus: string | null;
}

export interface VoiceControllerOptions {
  onChange: (state: VoiceState) => void;
  captureFrame: () => string | null;
  isSnapshotsAllowed: () => boolean;
}

export interface VoiceController {
  attachAudio: (element: HTMLAudioElement | null) => void;
  startCall: () => Promise<void>;
  endCall: (notice?: string | null) => void;
  notifySnapshotOptIn: (allowed: boolean) => void;
}

const MAX_CALL_MS = 10 * 60 * 1000;
const MAX_SNAPSHOT_CHARS = 350_000;
const MAX_SNAPSHOT_WIDTH = 768;

const SNAPSHOT_OPT_IN_INSTRUCTION =
  "Camera snapshots are now enabled. Only when the user asks what you can see on their webcam right now, delegate to the client to inspect one still webcam frame. Never claim to observe motion from a single still frame.";

const SNAPSHOT_OPT_OUT_INSTRUCTION =
  "Camera snapshots are now turned off. Do not delegate for camera inspection; if asked what you can see, explain that camera snapshots are off.";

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

export function createVoiceController(options: VoiceControllerOptions): VoiceController {
  let state: VoiceState = { phase: "idle", detail: null, error: null, snapshotStatus: null };
  let audioEl: HTMLAudioElement | null = null;
  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;
  let micStream: MediaStream | null = null;
  let abort: AbortController | null = null;
  let sessionId: string | null = null;
  let maxTimer: number | null = null;
  let callGen = 0;
  let recentTranscript = "";
  const inFlightDelegations = new Set<string>();

  function emit(patch: Partial<VoiceState>) {
    state = { ...state, ...patch };
    options.onChange(state);
  }

  function sendEvent(payload: Record<string, unknown>): boolean {
    if (!dc || dc.readyState !== "open") return false;
    try {
      dc.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  function endCall(notice: string | null = null) {
    callGen += 1;
    if (maxTimer !== null) {
      window.clearTimeout(maxTimer);
      maxTimer = null;
    }
    abort?.abort();
    abort = null;

    const activeId = sessionId;
    sessionId = null;
    const dcWasOpen = dc?.readyState === "open";
    if (dcWasOpen) {
      sendEvent({ type: "session.close", event_id: nextEventId() });
    }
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

    if (pc) {
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {}
      pc = null;
    }
    if (audioEl) {
      audioEl.pause();
      audioEl.srcObject = null;
    }
    if (activeId && !dcWasOpen) {
      postHangup(activeId);
    }
    recentTranscript = "";
    inFlightDelegations.clear();
    emit({ phase: "idle", detail: notice, error: null, snapshotStatus: null });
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
        sendEvent({
          type: "session.commentary.append",
          event_id: nextEventId(),
          delegation_id: delegationId,
          content:
            "Camera snapshots are turned off. Tell the user to enable Allow camera snapshots if they want you to look at a single webcam frame.",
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
        content: `Single still webcam frame observation (still frame only, no motion observed): ${description}`,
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
      emit({ phase: "live", detail: "Listening", error: null });
    } else if (type === "session.paused") {
      emit({ detail: "Standby" });
    } else if (type === "session.resumed") {
      emit({ detail: "Listening" });
    } else if (type === "session.input_transcript.delta" && typeof event.delta === "string") {
      recentTranscript = (recentTranscript + event.delta).slice(-400);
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

    const peer = new RTCPeerConnection();
    pc = peer;
    for (const track of granted.getAudioTracks()) {
      peer.addTrack(track, granted);
    }
    peer.ontrack = (event) => {
      if (mine !== callGen || !audioEl) return;
      audioEl.srcObject = event.streams[0] ?? new MediaStream([event.track]);
      void audioEl.play().catch(() => {});
    };
    peer.onconnectionstatechange = () => {
      if (mine !== callGen) return;
      if (peer.connectionState === "connected" && state.phase === "connecting") {
        emit({ phase: "live", detail: "Listening" });
      } else if (peer.connectionState === "failed" || peer.connectionState === "disconnected") {
        failCall(mine, "Call disconnected. Click Call to try again.");
      }
    };

    const channel = peer.createDataChannel("oai-events");
    dc = channel;
    channel.onopen = () => {
      if (mine === callGen) emit({ phase: "live", detail: "Listening" });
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
        body: JSON.stringify({ sdp: offer.sdp, allowSnapshots: options.isSnapshotsAllowed() }),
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
  };
}
