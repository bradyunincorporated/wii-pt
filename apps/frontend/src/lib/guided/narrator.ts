// One narrator at a time. A line is always shown as a caption; it is spoken by the live coach when a
// call is connected, otherwise by this device's own speech voice, otherwise not at all (and says so).
// A newer line replaces an older one, so two voices never talk over each other.

import type { VoiceController } from "../voice";

export type NarratorChannel = "coach" | "device" | "captions";

export interface NarratorOptions {
  voice: VoiceController;
  isLive: () => boolean;
  isCoachAudible: () => boolean;
  isReadAloud: () => boolean;
  onCaption: (text: string) => void;
  onChannel: (channel: NarratorChannel) => void;
  onSpeakingChange: (speaking: boolean) => void;
}

export interface Narrator {
  /** Resolves when the line has been said (or shown long enough to read), or false if it was replaced. */
  say: (text: string) => Promise<boolean>;
  /** Stops whatever is being said now. */
  hush: () => void;
  /** Called by the session when the coach's audio starts or stops. */
  notifyCoachAudio: (audible: boolean) => void;
  dispose: () => void;
}

const COACH_START_TIMEOUT_MS = 3500;
const COACH_MAX_SPEAK_MS = 25_000;
const DEVICE_START_TIMEOUT_MS = 2500;

function readingTimeMs(text: string): number {
  return Math.min(12_000, 1400 + text.length * 55);
}

export function createNarrator(options: NarratorOptions): Narrator {
  let gen = 0;
  let coachWaiter: ((audible: boolean) => void) | null = null;
  let deviceVoiceBroken = typeof window === "undefined" || !("speechSynthesis" in window);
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

  function stopDeviceVoice() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Nothing to stop.
      }
    }
    options.voice.holdOutput(false);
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

  async function sayWithCoach(text: string, mine: number): Promise<"said" | "silent" | "replaced"> {
    if (!options.voice.sendCommentary(text)) return "silent";
    const started = await nextCoachAudio(true, COACH_START_TIMEOUT_MS);
    if (mine !== gen) return "replaced";
    if (!started) return "silent";
    await nextCoachAudio(false, COACH_MAX_SPEAK_MS);
    return mine === gen ? "said" : "replaced";
  }

  function sayWithDevice(text: string, mine: number): Promise<"said" | "silent" | "replaced"> {
    if (deviceVoiceBroken) return Promise.resolve("silent");
    return new Promise((resolve) => {
      let started = false;
      let settled = false;
      const finish = (result: "said" | "silent" | "replaced") => {
        if (settled) return;
        settled = true;
        resolve(mine === gen ? result : "replaced");
      };
      try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 0.92;
        utterance.lang = "en";
        utterance.onstart = () => {
          started = true;
        };
        utterance.onend = () => finish(started ? "said" : "silent");
        utterance.onerror = () => {
          // Being cut off by a newer line is not a broken voice.
          if (mine === gen && !started) deviceVoiceBroken = true;
          finish("silent");
        };
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
        void wait(DEVICE_START_TIMEOUT_MS).then(() => {
          if (settled || started) return;
          // The browser accepted the line but never began to speak it: treat this device as silent.
          if (mine === gen) {
            deviceVoiceBroken = true;
            try {
              window.speechSynthesis.cancel();
            } catch {
              // Nothing to stop.
            }
          }
          finish("silent");
        });
        void wait(readingTimeMs(text) * 2 + 4000).then(() => finish(started ? "said" : "silent"));
      } catch {
        deviceVoiceBroken = true;
        finish("silent");
      }
    });
  }

  async function say(text: string): Promise<boolean> {
    if (disposed) return false;
    gen += 1;
    const mine = gen;
    stopDeviceVoice();
    if (options.isLive() && options.isCoachAudible()) options.voice.cutCoachPlayback();
    options.onCaption(text);
    options.onSpeakingChange(true);

    let result: "said" | "silent" | "replaced" = "silent";
    if (options.isReadAloud()) {
      if (options.isLive()) {
        options.onChannel("coach");
        result = await sayWithCoach(text, mine);
        if (result === "silent" && mine === gen) {
          // The coach did not start speaking. Keep its audio shut while this device reads the line instead.
          options.voice.cutCoachPlayback();
          options.voice.holdOutput(true);
          options.onChannel(deviceVoiceBroken ? "captions" : "device");
          result = await sayWithDevice(text, mine);
          if (mine === gen) options.voice.holdOutput(false);
        }
      } else {
        options.onChannel(deviceVoiceBroken ? "captions" : "device");
        result = await sayWithDevice(text, mine);
      }
    }
    if (mine !== gen) return false;
    if (result === "silent") {
      options.onChannel("captions");
      await wait(readingTimeMs(text));
      if (mine !== gen) return false;
    }
    options.onSpeakingChange(false);
    return true;
  }

  return {
    say,
    hush() {
      gen += 1;
      stopDeviceVoice();
      if (options.isLive() && options.isCoachAudible()) options.voice.cutCoachPlayback();
      options.onSpeakingChange(false);
    },
    notifyCoachAudio(audible) {
      coachWaiter?.(audible);
    },
    dispose() {
      disposed = true;
      gen += 1;
      stopDeviceVoice();
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
    },
  };
}
