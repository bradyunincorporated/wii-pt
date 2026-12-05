// The guided session: one step at a time, spoken and captioned, advancing on its own when the tracker
// says the person is ready and waiting only where a person's answer is actually needed.

import {
  createVoiceController,
  type MockVoiceHandle,
  type ThinkingStatus,
  type VoiceController,
  type VoiceErrorKind,
  type VoiceState,
} from "../voice";
import { SAFETY_STOP_KEYWORDS } from "../coaching-config";
import { createCaptionTrack, type CaptionView } from "./captions";
import { addDiaryEntry, type Feeling } from "./diary";
import type { MovementFrame, ViewProblem } from "./movement";
import { createNarrator, type NarratorChannel } from "./narrator";

export type SessionStep = "home" | "starting" | "framing" | "raising" | "feedback" | "another" | "done";
export type CameraProblem = "blocked" | "missing" | "busy" | "unsupported" | "tracking";
export type EndReason = "finished" | "stopped" | "safety";

export interface SessionView extends CaptionView {
  step: SessionStep;
  paused: boolean;
  /** Who is saying the caption out loud right now, if anyone. */
  narration: NarratorChannel;
  speaking: boolean;
  /** The coach's voice is actually coming out of the loudspeaker right now. */
  coachAudible: boolean;
  voice: "off" | "connecting" | "live";
  /** Plain explanation when the spoken coach is not available. */
  voiceNotice: string | null;
  canRetryVoice: boolean;
  /** The session is waiting for the person to answer. */
  awaitingAnswer: boolean;
  hearing: boolean;
  heard: string;
  thinking: ThinkingStatus | null;
  problem: ViewProblem;
  readyProgress: number;
  raises: number;
  targetRaises: number;
  set: number;
  totalRaises: number;
  feeling: Feeling | null;
  cameraProblem: CameraProblem | null;
  ended: EndReason | null;
  saved: boolean | null;
}

export interface SessionSettings {
  talkWithCoach: boolean;
  readAloud: boolean;
  allowPhoto: boolean;
  raisesPerSet: number;
}

export interface SessionOptions {
  getSettings: () => SessionSettings;
  onChange: (view: SessionView) => void;
  captureFrame: () => string | null;
  /** Starts the tracker's calibration again from scratch. */
  resetTracker: () => void;
  /** Turns the camera off. The session turns the microphone off itself. */
  stopCamera: () => void;
  onRaiseCounted?: () => void;
}

export interface GuidedSession {
  attachAudio: (element: HTMLAudioElement | null) => void;
  begin: () => void;
  cameraReady: () => void;
  cameraFailed: (problem: CameraProblem) => void;
  onFrame: (frame: MovementFrame, nowMs: number) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  safetyStop: () => void;
  answerFeeling: (feeling: Feeling) => void;
  answerAnother: (another: boolean) => void;
  retryVoice: () => void;
  goHome: () => void;
  settingsChanged: () => void;
  startMockVoice: () => MockVoiceHandle;
  getView: () => SessionView;
  dispose: () => void;
}

const LINES = {
  intro: "Hi. Stand back so I can see all of you.",
  notVisible: "I can't see you yet. Stand in front of the screen, a few steps back.",
  partlyOut: "Take a step back, so there's room to lift your arms.",
  unclear: "I can't see you clearly. Try more light, or step back.",
  choppy: "The picture is jumpy. Stay there while it settles.",
  holdStill: "Good. Now stand still, arms by your sides.",
  lost: "I've lost you. Step back in front of the screen.",
  lostLong: "Let's set up again. Stand back so I can see all of you.",
  nudge: "Whenever you're ready, lift both arms out to the sides.",
  paused: "Paused. Say continue when you're ready.",
  resumed: "Okay, carrying on.",
  feelPrompt: "How did that feel?",
  another: "One more set, or finish for today?",
  safety:
    "Let's stop there. Sit down and rest. If it does not ease, contact your physical therapist or doctor before you exercise again.",
} as const;

function raiseLine(target: number, first: boolean): string {
  return first
    ? `That's it. Now slowly lift both arms out to the sides, and slowly lower them. ${target} times. I'll count.`
    : `Same again, ${target} more.`;
}

function setDoneLine(target: number): string {
  return `That's ${target}. Rest your arms. How did that feel?`;
}

/** A short remark after a raise the tracker counted. Only the count and what the tracker reported go into it. */
function countedLine(raises: number, target: number, better: boolean, turn: number): string | null {
  const left = target - raises;
  if (better) return "That's it, that one was better.";
  if (left === 1) return "One more.";
  if (target >= 6 && left === Math.floor(target / 2)) return `Halfway. ${left} to go.`;
  if (raises === 1) return "That's one. Nice and slow.";
  if (left === 2) return "Two more.";
  return [`That's ${raises}.`, "Nice and steady.", `${left} to go.`][turn % 3] ?? null;
}

function cameraLine(problem: CameraProblem): string {
  if (problem === "blocked") return "The camera is blocked. Press the lock or camera symbol beside the web address, choose Allow, then press Try again.";
  if (problem === "missing") return "I can't find a camera on this device. Plug one in, then press Try again.";
  if (problem === "busy") return "The camera stopped working. Close anything else that is using it, then press Try again.";
  if (problem === "unsupported") return "This browser can't use the camera here. Open the page in an up to date browser.";
  return "Movement tracking did not load. Check the connection, then press Try again.";
}

function voiceNoticeFor(kind: VoiceErrorKind | null, dropped: boolean): string {
  if (kind === "mic-blocked") return "The microphone is blocked, so the coach can't talk with you. Read the words here and use the buttons.";
  if (kind === "mic-missing") return "No microphone found, so the coach can't talk with you. Read the words here and use the buttons.";
  if (kind === "unsupported") return "This browser can't run the coach's voice. Read the words here and use the buttons.";
  if (kind === "not-configured") return "The coach's voice is not set up on this site. Read the words here and use the buttons.";
  return dropped
    ? "The coach's voice has dropped out. Read the words here and use the buttons."
    : "The coach's voice could not connect. Read the words here and use the buttons.";
}

const VOICE_SLOW_NOTICE = "The coach's voice is slow to connect. Read the words here for now.";

const SAFETY_RE = new RegExp(`\\b(${SAFETY_STOP_KEYWORDS.join("|")})\\b`, "gi");
// "No pain" is not a report of pain, but "not much pain" still is.
const NEGATION_RE = /\b(no|not|never|without|didn'?t|doesn'?t|don'?t|isn'?t|wasn'?t|any)\s+(?:\w+\s+){0,2}$/i;
const QUANTITY_RE = /\b(much|too|very|really|bad|badly|lot)\b/i;

export function reportsTrouble(text: string): boolean {
  for (const match of text.matchAll(SAFETY_RE)) {
    const before = text.slice(Math.max(0, (match.index ?? 0) - 28), match.index ?? 0);
    const negation = NEGATION_RE.exec(before);
    if (!negation || QUANTITY_RE.test(negation[0])) return true;
  }
  return false;
}

/** The end of what the person said, cut between words. */
function heardTail(utterance: string): string {
  const said = utterance.replace(/\s+/g, " ").trim();
  if (said.length <= 120) return said;
  const tail = said.slice(-120);
  return `… ${tail.slice(tail.indexOf(" ") + 1)}`;
}

const PAUSE_RE = /\b(pause|wait|hold on|one moment|give me a (minute|moment|second))\b/i;
const RESUME_RE = /\b(continue|resume|carry on|go on|keep going|i'?m ready|ready)\b/i;
const STOP_RE = /\b(stop|finish|i'?m done|that'?s enough|end (the |this )?session|quit)\b/i;
const GOOD_RE = /\b(good|fine|great|easy|okay|ok|all right|alright|comfortable|not bad|lovely)\b/i;
const HARD_RE = /\b(hard|tired|tiring|tough|difficult|heavy|sore|stiff|ache|aching|achy|struggl\w*)\b/i;
// "Not good" is an answer too, and it is not "good".
const NOT_GOOD_RE = /\b(not|wasn'?t|isn'?t|didn'?t feel|doesn'?t feel)\s+(?:(?:very|so|that|too|really|all that|feeling)\s+)*(good|fine|great|easy|okay|ok|all right|alright|comfortable|lovely)\b/i;
const YES_RE = /\b(yes|yeah|yep|another|again|one more|sure|more|let'?s go)\b/i;
const NO_RE = /\b(no|nope|finish|done|enough|that'?s all|not today)\b/i;

const HINT_SETTLE_MS = 1400;
const HINT_REPEAT_MS = 14_000;
const LOST_AFTER_MS = 3000;
const LOST_RESET_MS = 20_000;
const NUDGE_AFTER_MS = 15_000;
const CUE_GAP_MS = 9000;
const CUE_REPEAT_MS = 25_000;
const REMARK_GAP_MS = 6000;
const VIEW_FIX_AFTER_MS = 4000;
const VIEW_FIX_REPEAT_MS = 15_000;
const ANSWER_PROMPT_MS = 25_000;
// Counted from the moment the microphone is allowed; answering the browser's own question is not a delay.
const VOICE_CONNECT_MS = 10_000;
const HEARD_FRESH_MS = 1500;

export function createGuidedSession(options: SessionOptions): GuidedSession {
  let view: SessionView = {
    step: "home",
    paused: false,
    caption: "",
    captionId: 0,
    captionStreamed: false,
    captionSaid: [],
    narration: "captions",
    speaking: false,
    coachAudible: false,
    voice: "off",
    voiceNotice: null,
    canRetryVoice: false,
    awaitingAnswer: false,
    hearing: false,
    heard: "",
    thinking: null,
    problem: "none",
    readyProgress: 0,
    raises: 0,
    targetRaises: options.getSettings().raisesPerSet,
    set: 1,
    totalRaises: 0,
    feeling: null,
    cameraProblem: null,
    ended: null,
    saved: null,
  };
  let voiceState: VoiceState | null = null;
  let flow = 0;
  let disposed = false;

  let cameraOk = false;
  let cameraWaiters: Array<() => void> = [];
  let voiceWaiters: Array<() => void> = [];
  let voiceRetries = 0;

  let repBase = 0;
  let lastRepCount = 0;
  let stepEnteredAt = 0;
  let problemSince = 0;
  let trackedProblem: ViewProblem = "none";
  let hintSpoken: ViewProblem | "hold" | null = null;
  let hintAt = 0;
  let lostSaid = false;
  let lastActivityAt = 0;
  let lastNudgeAt = 0;
  let lastCueAt = 0;
  let lastCueCode = "";
  let lastRemarkAt = 0;
  let remarkTurn = 0;
  let fixPending = false;
  let viewFixAt = 0;
  let lastWordsAt = -Infinity;
  let voiceSlow = false;
  let answerPromptAt = 0;
  let answerPrompted = false;
  let consumed = 0;
  let lastUtterance = "";
  let ticker: number | null = null;

  function emit(patch: Partial<SessionView>) {
    view = { ...view, ...patch };
    if (!disposed) options.onChange(view);
  }

  const captions = createCaptionTrack((caption) => emit(caption));

  const active = () => view.step !== "home" && view.step !== "done";
  const isLive = () => voiceState?.phase === "live";

  const voice: VoiceController = createVoiceController({
    mode: "guided",
    captureFrame: options.captureFrame,
    isSnapshotsAllowed: () => options.getSettings().allowPhoto,
    isCoachingAllowed: () => true,
    getThinkingContext: thinkingContext,
    onUserTranscript: (_delta, info) => {
      if (!info.trusted) return;
      lastWordsAt = performance.now();
      captions.userSpoke(true);
      hear(info.utterance);
    },
    onCoachTranscript: (delta) => {
      // The caption already shows a scripted line while the coach says it. Anything else the coach
      // says is its own answer to the person, and the caption track gathers that into one turn.
      if (active()) captions.coachDelta(delta);
    },
    onCoachAudioStart: () => {
      captions.coachAudio(true);
      narrator.notifyCoachAudio(true);
    },
    onCoachAudioEnd: () => {
      captions.coachAudio(false);
      narrator.notifyCoachAudio(false);
    },
    onUserSpeechChange: (speaking) => {
      if (!speaking) return;
      lastActivityAt = performance.now();
      // While the coach's own voice is playing, sound at the microphone may only be that voice.
      if (voiceState?.coachAudible) return;
      captions.userSpoke(false);
      // The person comes first: a passing remark gives way as soon as they start to talk.
      narrator.yieldToPerson();
    },
    onChange: onVoiceChange,
  });

  const narrator = createNarrator({
    voice,
    isLive,
    isCoachAudible: () => Boolean(voiceState?.coachAudible) && !voiceState?.locallyMuted,
    isReadAloud: () => options.getSettings().readAloud,
    onCaption: (caption) => captions.script(caption, isLive() && options.getSettings().readAloud),
    onChannel: (narration) => emit({ narration }),
    onSpeakingChange: (speaking) => emit({ speaking }),
  });

  function thinkingContext(): string {
    const where =
      view.step === "framing"
        ? "Step one: getting the person fully in the camera's view."
        : view.step === "raising"
          ? `Step two: side arm raises, ${view.raises} of ${view.targetRaises} counted in set ${view.set}.`
          : view.step === "feedback"
            ? "The person was just asked how the set felt."
            : view.step === "another"
              ? "The person was just asked whether to do one more set or finish."
              : "Between steps.";
    const sight =
      view.problem === "none" ? "The camera can follow the person." : "The camera cannot follow the person well right now.";
    return `${where} ${view.paused ? "The session is paused. " : ""}${sight} The app counts raises itself and gives no score.`;
  }

  let voiceDropped = false;

  function onVoiceChange(next: VoiceState) {
    const previous = voiceState;
    voiceState = next;
    const patch: Partial<SessionView> = {
      voice: next.phase === "live" ? "live" : next.phase === "connecting" ? "connecting" : "off",
      hearing: hearingNow(next),
      coachAudible: next.phase === "live" && next.coachAudible && !next.locallyMuted,
      thinking: next.thinking,
    };
    const joinedLate = next.phase === "live" && previous?.phase !== "live" && active() && view.step !== "starting";
    if (next.phase === "live") {
      voiceSlow = false;
      patch.voiceNotice = null;
      patch.canRetryVoice = false;
    } else if (next.phase === "idle" && previous && previous.phase === "idle" && next.errorKind && active()) {
      // The controller hangs up first and names the reason in a second update.
      patch.voiceNotice = voiceNoticeFor(next.errorKind, voiceDropped);
      patch.canRetryVoice = next.errorKind !== "unsupported" && next.errorKind !== "not-configured";
    } else if (next.phase === "idle" && previous && previous.phase !== "idle" && active()) {
      const dropped = previous.phase === "live";
      voiceDropped = dropped;
      const kind = next.errorKind;
      patch.voiceNotice = voiceNoticeFor(kind, dropped);
      patch.canRetryVoice = kind === null || kind === "connection" || kind === "mic-blocked" || kind === "mic-missing";
      patch.heard = "";
      if (dropped && (kind === null || kind === "connection") && voiceRetries < 2) {
        // A dropped connection is retried quietly; the microphone was already allowed for this session.
        voiceRetries += 1;
        const mine = flow;
        window.setTimeout(() => {
          if (mine === flow && active() && !isLive() && options.getSettings().talkWithCoach) void voice.startCall();
        }, 1500);
      }
    }
    emit(patch);
    if (next.phase !== "connecting") {
      const waiters = voiceWaiters;
      voiceWaiters = [];
      for (const resolve of waiters) resolve();
    }
    if (joinedLate) coachJoined();
  }

  // While the coach's own voice is playing, sound at the microphone is not proof that the person is
  // talking; only words that got past the echo check are.
  function hearingNow(state: VoiceState): boolean {
    if (state.phase !== "live") return false;
    if (state.coachAudible && !state.locallyMuted) return performance.now() - lastWordsAt < HEARD_FRESH_MS;
    return state.userSpeaking;
  }

  /** The coach connected after the session had already started. It picks up from now, never from old lines. */
  function coachJoined() {
    if (view.paused || view.cameraProblem) return;
    if (view.awaitingAnswer) {
      void narrator.say(view.step === "feedback" ? LINES.feelPrompt : LINES.another);
    } else if (view.step === "framing") {
      hintSpoken = null;
    } else if (view.step === "raising") {
      void narrator.say(`I'm with you now. ${view.targetRaises - view.raises} to go.`, { passing: true });
    }
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  /** Waits until neither the coach nor the person has spoken for a moment, so lines never collide. */
  async function quiet(mine: number, maxMs = 7000) {
    const until = performance.now() + maxMs;
    let calm = 0;
    await sleep(900);
    while (mine === flow && performance.now() < until && calm < 3) {
      const busy = Boolean(voiceState?.coachAudible) || Boolean(voiceState?.userSpeaking) || view.thinking?.state === "working";
      calm = busy ? 0 : calm + 1;
      await sleep(300);
    }
  }

  function startTicker() {
    if (ticker !== null) return;
    ticker = window.setInterval(tick, 500);
  }

  function stopTicker() {
    if (ticker !== null) window.clearInterval(ticker);
    ticker = null;
  }

  function busyTalking(): boolean {
    return view.speaking || Boolean(voiceState?.coachAudible) || Boolean(voiceState?.userSpeaking) || view.thinking?.state === "working";
  }

  function tick() {
    if (!active()) return;
    if (voiceState) {
      const hearing = hearingNow(voiceState);
      if (hearing !== view.hearing) emit({ hearing });
    }
    if (view.paused) return;
    const now = performance.now();
    if (view.awaitingAnswer && !answerPrompted && !busyTalking() && now - answerPromptAt > ANSWER_PROMPT_MS) {
      answerPrompted = true;
      void narrator.say(view.step === "feedback" ? LINES.feelPrompt : LINES.another);
    }
  }

  function enterStep(step: SessionStep, patch: Partial<SessionView> = {}) {
    stepEnteredAt = performance.now();
    lastActivityAt = stepEnteredAt;
    lastNudgeAt = stepEnteredAt;
    answerPromptAt = stepEnteredAt;
    answerPrompted = false;
    trackedProblem = "none";
    problemSince = stepEnteredAt;
    hintSpoken = null;
    hintAt = 0;
    lostSaid = false;
    emit({ step, awaitingAnswer: false, heard: "", ...patch });
  }

  async function begin() {
    if (active()) return;
    flow += 1;
    const mine = flow;
    const settings = options.getSettings();
    cameraOk = false;
    voiceRetries = 0;
    voiceSlow = false;
    lastWordsAt = -Infinity;
    voice.silenceOutput(!settings.readAloud);
    repBase = lastRepCount;
    consumed = 0;
    lastUtterance = "";
    emit({
      step: "starting",
      paused: false,
      speaking: false,
      voiceNotice: null,
      canRetryVoice: false,
      awaitingAnswer: false,
      heard: "",
      problem: "none",
      readyProgress: 0,
      raises: 0,
      targetRaises: settings.raisesPerSet,
      set: 1,
      totalRaises: 0,
      feeling: null,
      cameraProblem: null,
      ended: null,
      saved: null,
    });
    captions.script("Getting ready…", false);
    startTicker();

    const cameraSettled = new Promise<void>((resolve) => (cameraOk ? resolve() : cameraWaiters.push(resolve)));
    const voiceSettled = settings.talkWithCoach
      ? Promise.race([
          new Promise<void>((resolve) => {
            // Starting a call first clears any old one, which must not count as this call settling.
            void voice.startCall();
            voiceWaiters.push(resolve);
          }),
          voiceTooSlow(mine),
        ])
      : Promise.resolve();
    void cameraSettled.then(() => {
      if (mine === flow && view.step === "starting" && voiceState?.phase === "connecting") {
        captions.script("Connecting your coach…", false);
      }
    });
    await Promise.all([cameraSettled, voiceSettled]);
    if (mine !== flow) return;
    if (view.cameraProblem) return;
    if (voiceState?.phase === "connecting") {
      // Carry on in words rather than keep the person waiting; the coach joins in when it connects.
      voiceSlow = true;
      emit({ voiceNotice: VOICE_SLOW_NOTICE, canRetryVoice: false });
    }
    options.resetTracker();
    enterStep("framing");
    void narrator.say(LINES.intro);
  }

  /** Resolves once the call has spent too long connecting, not counting time spent on the microphone question. */
  async function voiceTooSlow(mine: number) {
    let waited = 0;
    while (mine === flow && waited < VOICE_CONNECT_MS) {
      await sleep(250);
      if (voiceState?.phase !== "connecting") return;
      if (!voiceState.micPending) waited += 250;
    }
  }

  function cameraReady() {
    cameraOk = true;
    const hadProblem = view.cameraProblem !== null;
    emit({ cameraProblem: null });
    const waiters = cameraWaiters;
    cameraWaiters = [];
    for (const resolve of waiters) resolve();
    if (hadProblem && active() && view.step !== "starting") {
      // The camera came back part way through: set up the view again before counting anything.
      flow += 1;
      options.resetTracker();
      repBase = 0;
      lastRepCount = 0;
      // Raises already counted stay counted, and a finished set is not done twice under one number.
      const asked = view.step === "feedback" || view.step === "another";
      enterStep("framing", {
        paused: false,
        raises: 0,
        totalRaises: view.totalRaises + (view.step === "raising" ? view.raises : 0),
        set: asked ? view.set + 1 : view.set,
      });
      void narrator.say(LINES.intro);
    }
  }

  function cameraFailed(problem: CameraProblem) {
    if (!active()) return;
    cameraOk = false;
    flow += 1;
    const mine = flow;
    emit({ cameraProblem: problem, awaitingAnswer: false, paused: false });
    void narrator.say(cameraLine(problem));
    if (view.step === "starting") {
      // Wait here for the camera; the session carries on by itself once it works.
      void new Promise<void>((resolve) => cameraWaiters.push(resolve)).then(() => {
        if (mine !== flow || view.step !== "starting") return;
        options.resetTracker();
        enterStep("framing");
        void narrator.say(LINES.intro);
      });
    }
  }

  function hintFor(problem: ViewProblem): string | null {
    if (problem === "not-visible") return LINES.notVisible;
    if (problem === "partly-out") return LINES.partlyOut;
    if (problem === "unclear") return LINES.unclear;
    if (problem === "choppy") return LINES.choppy;
    return null;
  }

  function onFrame(frame: MovementFrame, nowMs: number) {
    lastRepCount = frame.repCount;
    if (!active() || view.cameraProblem || view.step === "starting") return;
    const now = performance.now();
    if (frame.problem !== trackedProblem) {
      trackedProblem = frame.problem;
      problemSince = now;
    }
    const settled = now - problemSince >= HINT_SETTLE_MS;
    if (settled && frame.problem !== view.problem) emit({ problem: frame.problem });
    if (view.paused) return;
    void nowMs;

    if (view.step === "framing") {
      const progress = Math.round(frame.readyProgress * 20) / 20;
      if (progress !== view.readyProgress) emit({ readyProgress: progress });
      if (frame.ready) {
        // Let the line being spoken finish; the person is already in place, so nothing is lost by waiting.
        if (view.speaking && now - stepEnteredAt < 15_000) return;
        startRaising(true);
        return;
      }
      if (!settled || busyTalking() || now - stepEnteredAt < 1200) return;
      const wanted: ViewProblem | "hold" = frame.problem === "none" ? "hold" : frame.problem;
      if (wanted === hintSpoken && (wanted === "hold" || now - hintAt < HINT_REPEAT_MS)) return;
      hintSpoken = wanted;
      hintAt = now;
      void narrator.say(wanted === "hold" ? LINES.holdStill : (hintFor(frame.problem) ?? LINES.notVisible));
      return;
    }

    if (view.step !== "raising") return;

    if (frame.problem === "not-visible") {
      const lostFor = now - problemSince;
      if (lostFor >= LOST_RESET_MS) {
        flow += 1;
        options.resetTracker();
        repBase = 0;
        lastRepCount = 0;
        enterStep("framing", {
          readyProgress: 0,
          raises: 0,
          totalRaises: view.totalRaises + (view.step === "raising" ? view.raises : 0),
        });
        hintSpoken = "not-visible";
        hintAt = now;
        void narrator.say(LINES.lostLong);
        return;
      }
      if (lostFor >= LOST_AFTER_MS && !lostSaid && !busyTalking()) {
        lostSaid = true;
        void narrator.say(LINES.lost);
      }
      return;
    }
    if (lostSaid && settled) {
      lostSaid = false;
      lastActivityAt = now;
      if (!busyTalking()) void narrator.say(`There you are. ${view.targetRaises - view.raises} to go.`);
    }

    // The view has gone wrong for a while, though the person is still there: say how to fix it.
    if (frame.problem !== "none") {
      const fix = hintFor(frame.problem);
      if (fix && now - problemSince >= VIEW_FIX_AFTER_MS && now - viewFixAt >= VIEW_FIX_REPEAT_MS && !busyTalking()) {
        viewFixAt = now;
        void narrator.say(fix);
      }
      return;
    }

    if (frame.moving) lastActivityAt = now;
    if (frame.repClosed) {
      lastActivityAt = now;
      const raises = Math.max(0, frame.repCount - repBase);
      const counted = frame.repClosed.counted && raises !== view.raises;
      if (counted) {
        emit({ raises });
        options.onRaiseCounted?.();
        if (raises >= view.targetRaises) {
          finishSet();
          return;
        }
      }
      if (frame.cue) {
        // The tracker's own cue, word for word, but not the same one over and over.
        const repeat = frame.cue.code === lastCueCode && now - lastCueAt < CUE_REPEAT_MS;
        fixPending = true;
        if (!repeat && now - lastCueAt >= CUE_GAP_MS && !busyTalking()) {
          lastCueAt = now;
          lastRemarkAt = now;
          lastCueCode = frame.cue.code;
          void narrator.say(frame.cue.message, { passing: true });
        }
        return;
      }
      if (!counted) return;
      // A counted raise with nothing flagged, straight after one that was: the tracker saw it improve.
      const better = fixPending;
      fixPending = false;
      const left = view.targetRaises - raises;
      const due = better || left <= 2 || raises === 1 || now - lastRemarkAt >= REMARK_GAP_MS;
      if (!due || busyTalking()) return;
      const line = countedLine(raises, view.targetRaises, better, remarkTurn);
      if (!line) return;
      remarkTurn += 1;
      lastRemarkAt = now;
      void narrator.say(line, { passing: true });
      return;
    }
    if (now - lastActivityAt >= NUDGE_AFTER_MS && now - lastNudgeAt >= NUDGE_AFTER_MS && !busyTalking()) {
      lastNudgeAt = now;
      void narrator.say(LINES.nudge);
    }
  }

  function startRaising(first: boolean) {
    flow += 1;
    repBase = lastRepCount;
    lastCueAt = 0;
    lastCueCode = "";
    lastRemarkAt = 0;
    fixPending = false;
    viewFixAt = 0;
    enterStep("raising", { raises: 0, readyProgress: 1, feeling: null });
    void narrator.say(raiseLine(view.targetRaises, first && view.set === 1));
  }

  function finishSet() {
    flow += 1;
    emit({ totalRaises: view.totalRaises + view.raises });
    enterStep("feedback", { awaitingAnswer: true });
    consumed = lastUtterance.length;
    void narrator.say(setDoneLine(view.targetRaises)).then(() => {
      answerPromptAt = performance.now();
    });
  }

  async function answerFeeling(feeling: Feeling, spoken = false) {
    if (view.step !== "feedback" || view.paused) return;
    if (feeling === "hurt") {
      emit({ feeling });
      safetyStop();
      return;
    }
    flow += 1;
    const mine = flow;
    emit({ feeling, awaitingAnswer: false });
    if (spoken && isLive()) {
      // The coach acknowledges what it heard in its own words; wait for that before the next question.
      await quiet(mine);
      if (mine !== flow) return;
      enterStep("another", { awaitingAnswer: true });
      void narrator.say(LINES.another).then(() => {
        answerPromptAt = performance.now();
      });
      return;
    }
    enterStep("another", { awaitingAnswer: true });
    const ack = feeling === "good" ? "Glad to hear it." : "Thanks for telling me. Rest as long as you like.";
    void narrator.say(`${ack} ${LINES.another}`).then(() => {
      answerPromptAt = performance.now();
    });
  }

  function answerAnother(another: boolean) {
    if (view.step !== "another" || view.paused) return;
    if (!another) {
      end("finished");
      return;
    }
    emit({ set: view.set + 1, targetRaises: options.getSettings().raisesPerSet });
    startRaising(false);
  }

  function end(reason: EndReason) {
    if (!active()) return;
    flow += 1;
    const pending = view.step === "raising" ? view.raises : 0;
    const totalRaises = view.totalRaises + pending;
    const completedSets = view.step === "feedback" || view.step === "another" ? view.set : view.set - 1;
    const sets = completedSets + (pending > 0 ? 1 : 0);
    const saved =
      totalRaises > 0 ? addDiaryEntry({ sets, raises: totalRaises, feeling: view.feeling, ended: reason }) : null;
    voice.cancelThinking();
    stopTicker();
    cameraOk = false;
    cameraWaiters = [];

    const tally = totalRaises > 0 ? `You did ${totalRaises} ${totalRaises === 1 ? "raise" : "raises"}.` : "";
    const kept =
      saved === true ? "I've saved it in your diary." : saved === false ? "I could not save it on this device." : "";
    const line =
      reason === "safety"
        ? LINES.safety
        : reason === "finished"
          ? `All done for today. ${tally} ${kept}`
          : totalRaises > 0
            ? `Okay, we'll stop there. ${tally} ${kept}`
            : "Okay, we'll stop there.";
    options.stopCamera();
    emit({
      step: "done",
      paused: false,
      awaitingAnswer: false,
      ended: reason,
      saved,
      totalRaises,
      set: sets,
      cameraProblem: null,
      problem: "none",
      hearing: false,
      heard: "",
    });
    const mine = flow;
    // The closing line is the last thing the microphone session is used for; then it is switched off.
    void narrator.say(line.replace(/\s+/g, " ").trim()).then(() => {
      if (mine === flow) voice.endCall(null);
    });
    window.setTimeout(() => {
      if (mine === flow) voice.endCall(null);
    }, 30_000);
  }

  function pause() {
    if (!active() || view.paused || view.step === "starting") return;
    flow += 1;
    voice.cancelThinking();
    emit({ paused: true });
    void narrator.say(LINES.paused);
  }

  function resume() {
    if (!active() || !view.paused) return;
    flow += 1;
    const now = performance.now();
    repBase = lastRepCount - view.raises;
    lastActivityAt = now;
    lastNudgeAt = now;
    answerPromptAt = now;
    trackedProblem = "none";
    problemSince = now;
    hintSpoken = null;
    lostSaid = false;
    emit({ paused: false, awaitingAnswer: view.step === "feedback" || view.step === "another" });
    const line =
      view.step === "feedback"
        ? "Okay. How did that feel?"
        : view.step === "another"
          ? `Okay. ${LINES.another}`
          : view.step === "raising"
            ? `${LINES.resumed} ${view.targetRaises - view.raises} to go.`
            : LINES.resumed;
    void narrator.say(line);
  }

  function safetyStop() {
    if (!active()) return;
    end("safety");
  }

  function hear(utterance: string) {
    // A new utterance does not continue the last one, however long it is.
    if (!utterance.startsWith(lastUtterance)) consumed = 0;
    lastUtterance = utterance;
    if (!active()) return;
    emit({ heard: heardTail(utterance) });
    const fresh = utterance.slice(consumed);
    if (!fresh.trim()) return;
    const take = () => {
      consumed = utterance.length;
    };

    if (reportsTrouble(fresh)) {
      take();
      safetyStop();
      return;
    }
    if (view.paused) {
      if (RESUME_RE.test(fresh)) {
        take();
        resume();
      } else if (STOP_RE.test(fresh)) {
        take();
        end("stopped");
      }
      return;
    }
    if (PAUSE_RE.test(fresh)) {
      take();
      pause();
      return;
    }
    if (view.step === "another") {
      const yes = YES_RE.test(fresh);
      const no = NO_RE.test(fresh) || STOP_RE.test(fresh);
      if (yes !== no) {
        take();
        answerAnother(yes);
      }
      return;
    }
    if (STOP_RE.test(fresh)) {
      take();
      end(view.step === "feedback" ? "finished" : "stopped");
      return;
    }
    if (view.step === "feedback") {
      const hard = HARD_RE.test(fresh) || NOT_GOOD_RE.test(fresh);
      const good = !hard && GOOD_RE.test(fresh);
      if (hard || good) {
        take();
        void answerFeeling(hard ? "hard" : "good", true);
      }
    }
  }

  function goHome() {
    flow += 1;
    narrator.hush();
    voice.endCall(null);
    stopTicker();
    if (active()) options.stopCamera();
    captions.clear();
    emit({
      step: "home",
      paused: false,
      awaitingAnswer: false,
      speaking: false,
      cameraProblem: null,
      voiceNotice: null,
      heard: "",
    });
  }

  return {
    attachAudio: (element) => voice.attachAudio(element),
    begin: () => void begin(),
    cameraReady,
    cameraFailed,
    onFrame,
    pause,
    resume,
    stop: () => end(view.step === "another" || view.step === "feedback" ? "finished" : "stopped"),
    safetyStop,
    answerFeeling: (feeling) => void answerFeeling(feeling),
    answerAnother,
    retryVoice() {
      if (!active() || isLive() || voiceState?.phase === "connecting") return;
      voiceRetries = 0;
      emit({ voiceNotice: null, canRetryVoice: false });
      void voice.startCall();
    },
    goHome,
    settingsChanged() {
      const settings = options.getSettings();
      voice.notifySnapshotOptIn(settings.allowPhoto);
      if (!settings.readAloud) narrator.hush();
      voice.silenceOutput(!settings.readAloud);
      if (!active()) emit({ targetRaises: settings.raisesPerSet });
    },
    startMockVoice() {
      return voice.startMockCall();
    },
    getView: () => view,
    dispose() {
      disposed = true;
      flow += 1;
      stopTicker();
      narrator.dispose();
      captions.dispose();
      voice.endCall(null);
    },
  };
}
