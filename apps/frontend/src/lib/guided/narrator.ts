// One voice only: the live coach. A line is always shown as a caption and is spoken by the coach when a
// call is connected. When it is not, the words stay on screen for reading time and nothing else speaks
// in the coach's place. A newer line replaces an older one, so lines never talk over each other.

import type { VoiceController } from "../voice";

export type NarratorChannel = "coach" | "captions";

export interface NarratorOptions {
  voice: VoiceController;
  isLive: () => boolean;
  isCoachAudible: () => boolean;
  isReadAloud: () => boolean;
  onCaption: (text: string) => void;
  onChannel: (channel: NarratorChannel) => void;
  onSpeakingChange: (speaking: boolean) => void;
}

export interface SayOptions {
  /**
   * A passing remark about something that just happened. It is only worth saying straight away, so it
   * is withdrawn if the coach has not begun it in time, and it is never shown for reading instead.
   */
  passing?: boolean;
}

export interface Narrator {
  /** Resolves true when the line has been said (or shown long enough to read), false if replaced or dropped. */
  say: (text: string, options?: SayOptions) => Promise<boolean>;
  /** Stops whatever is being said now. */
  hush: () => void;
  /** Drops a passing remark the coach has not finished, because the person has started to talk. */
  yieldToPerson: () => void;
  /** Called by the session when the coach's audio starts or stops. */
  notifyCoachAudio: (audible: boolean) => void;
  dispose: () => void;
}

const COACH_START_TIMEOUT_MS = 7000;
const PASSING_START_TIMEOUT_MS = 2500;
const COACH_MAX_SPEAK_MS = 25_000;

function readingTimeMs(text: string): number {
  return Math.min(12_000, 1400 + text.length * 55);
}

export function createNarrator(options: NarratorOptions): Narrator {
  let gen = 0;
  let coachWaiter: ((audible: boolean) => void) | null = null;
  // A line handed to the coach that it has not begun to say yet.
  let unspoken = false;
  let passingNow = false;
  let disposed = false;
  const timers = new Set<number>();

  function wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        resolve();
      }, ms);
      timers.add(id);
    });
  }

  function nextCoachAudio(want: boolean, timeoutMs: number): Promise<boolean> {
    if (options.isCoachAudible() === want) return Promise.resolve(true);
    return new Promise((resolve) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        if (coachWaiter === waiter) coachWaiter = null;
        resolve(false);
      }, timeoutMs);
      timers.add(id);
      const waiter = (audible: boolean) => {
        if (audible !== want) return;
        window.clearTimeout(id);
        timers.delete(id);
        coachWaiter = null;
        resolve(true);
      };
      coachWaiter = waiter;
    });
  }

  /** Withdraws anything the coach is saying or still about to say, so an old line is never heard late. */
  function withdraw() {
    if (options.isLive() && (unspoken || options.isCoachAudible())) options.voice.cutCoachPlayback();
    unspoken = false;
  }

  async function sayWithCoach(text: string, mine: number, startTimeoutMs: number): Promise<"said" | "silent" | "replaced"> {
    if (!options.voice.sendCommentary(text)) return "silent";
    unspoken = true;
    const started = await nextCoachAudio(true, startTimeoutMs);
    if (mine !== gen) return "replaced";
    if (!started) {
      // Too late to be useful: make sure it is not spoken after the session has moved on.
      withdraw();
      return "silent";
    }
    unspoken = false;
    await nextCoachAudio(false, COACH_MAX_SPEAK_MS);
    return mine === gen ? "said" : "replaced";
  }

  async function say(text: string, sayOptions: SayOptions = {}): Promise<boolean> {
    if (disposed) return false;
    const coachCanSay = options.isReadAloud() && options.isLive();
    if (sayOptions.passing && !coachCanSay) return false;
    gen += 1;
    const mine = gen;
    withdraw();
    passingNow = Boolean(sayOptions.passing);
    options.onCaption(text);
    options.onSpeakingChange(true);

    let result: "said" | "silent" | "replaced" = "silent";
    if (coachCanSay) {
      options.onChannel("coach");
      result = await sayWithCoach(text, mine, sayOptions.passing ? PASSING_START_TIMEOUT_MS : COACH_START_TIMEOUT_MS);
    }
    if (mine !== gen) return false;
    if (result === "silent") {
      options.onChannel("captions");
      if (sayOptions.passing) {
        passingNow = false;
        options.onSpeakingChange(false);
        return false;
      }
      await wait(readingTimeMs(text));
      if (mine !== gen) return false;
    }
    passingNow = false;
    options.onSpeakingChange(false);
    return true;
  }

  return {
    say,
    hush() {
      passingNow = false;
      gen += 1;
      withdraw();
      options.onSpeakingChange(false);
    },
    yieldToPerson() {
      if (!passingNow) return;
      passingNow = false;
      gen += 1;
      withdraw();
      options.onSpeakingChange(false);
    },
    notifyCoachAudio(audible) {
      coachWaiter?.(audible);
    },
    dispose() {
      disposed = true;
      gen += 1;
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
    },
  };
}
