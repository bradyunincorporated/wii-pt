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
  intro: "Hello. Let's do your side arm raises together. Step one. Stand back, so I can see all of you from head to feet.",
  notVisible: "I can't see you yet. Stand in front of the screen, a few steps back.",
  partlyOut: "Part of you is outside the picture. Take a step back, and leave room to lift your arms.",
  unclear: "I can't see you clearly. Try a brighter light, or take a step back.",
  choppy: "The picture is not smooth right now. Stay where you are while it settles.",
  holdStill: "Good, I can see you. Now stand still, with your arms down by your sides.",
  lost: "I've lost sight of you. Step back in front of the screen and we'll carry on.",
  lostLong: "I still can't see you, so let's set up again. Stand back, so I can see all of you.",
  nudge: "Take your time. When you're ready, lift both arms out to the sides.",
  paused: "Paused. Say continue, or press Continue, when you're ready.",
  resumed: "Okay, let's carry on.",
  feelPrompt: "Take your time. Tell me how that felt, or press one of the buttons.",
  another: "Would you like to do one more set, or finish for today?",
  safety:
    "Let's stop there. Sit down and rest. If it does not ease, contact your physical therapist or doctor before you exercise again.",
} as const;

function raiseLine(target: number, first: boolean): string {
  return first
    ? `That's it, all set. Step two. Slowly lift both arms out to the sides, then slowly lower them. Let's do ${target}. I'll count.`
    : `Same again. ${target} more, slow and steady. I'll count.`;
}

function setDoneLine(target: number): string {
  return `Well done, that's ${target}. Rest your arms. How did that feel?`;
}

function cameraLine(problem: CameraProblem): string {
  if (problem === "blocked") return "The camera is blocked, so I can't see you. Press the lock or camera symbol beside the web address and choose Allow. Then press Try again.";
  if (problem === "missing") return "I can't find a camera on this device. Plug one in, then press Try again.";
  if (problem === "busy") return "The camera stopped working. Close anything else that is using it, then press Try again.";
  if (problem === "unsupported") return "This browser can't use the camera here. Open the page in an up to date browser.";
  return "The part that follows your movement did not load. Check the connection, then press Try again.";
}

function voiceNoticeFor(kind: VoiceErrorKind | null, dropped: boolean): string {
  if (kind === "mic-blocked") return "The microphone is blocked, so I can't hear you. Use the buttons to answer.";
  if (kind === "mic-missing") return "I can't find a microphone, so I can't hear you. Use the buttons to answer.";
  if (kind === "unsupported") return "This browser can't hold a voice call. Use the buttons to answer.";
  if (kind === "not-configured") return "The talking coach is not set up on this site. Use the buttons to answer.";
  return dropped
    ? "The talking coach has dropped out, so I can't hear you now. Use the buttons to answer."
    : "The talking coach could not connect, so I can't hear you. Use the buttons to answer.";
}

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
const NUDGE_AFTER_MS = 25_000;
const CUE_GAP_MS = 9000;
const ANSWER_PROMPT_MS = 25_000;
const VOICE_WAIT_MS = 9000;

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
      captions.userSpoke(false);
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
      hearing: next.phase === "live" && next.userSpeaking,
      thinking: next.thinking,
    };
    if (next.phase === "live") {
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
    if (!active() || view.paused) return;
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

    const voiceSettled = settings.talkWithCoach
      ? Promise.race([
          new Promise<void>((resolve) => {
            voiceWaiters.push(resolve);
            void voice.startCall();
          }),
          sleep(VOICE_WAIT_MS),
        ])
      : Promise.resolve();
    await Promise.all([new Promise<void>((resolve) => (cameraOk ? resolve() : cameraWaiters.push(resolve))), voiceSettled]);
    if (mine !== flow) return;
    if (view.cameraProblem) return;
    options.resetTracker();
    enterStep("framing");
    void narrator.say(LINES.intro);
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

    if (frame.moving) lastActivityAt = now;
    if (frame.repClosed) {
      lastActivityAt = now;
      const raises = Math.max(0, frame.repCount - repBase);
      if (frame.repClosed.counted && raises !== view.raises) {
        emit({ raises });
        options.onRaiseCounted?.();
        if (raises >= view.targetRaises) {
          finishSet();
          return;
        }
      }
      if (frame.cue && now - lastCueAt >= CUE_GAP_MS && !busyTalking()) {
        lastCueAt = now;
        void narrator.say(frame.cue.message);
        return;
      }
      const left = view.targetRaises - raises;
      if (frame.repClosed.counted && view.targetRaises >= 6 && left === Math.floor(view.targetRaises / 2) && !busyTalking()) {
        void narrator.say(`Halfway. ${left} more.`);
      }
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
    const ack = feeling === "good" ? "Glad to hear it." : "Thank you for telling me. Rest as long as you like.";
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
          ? `All done for today. ${tally} ${kept} Well done.`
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
        ? "Okay. How did that set feel?"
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
    emit({ step: "home", paused: false, awaitingAnswer: false, cameraProblem: null, voiceNotice: null, heard: "" });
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
