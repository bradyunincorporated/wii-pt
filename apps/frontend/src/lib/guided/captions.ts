// What the caption shows, one coach turn at a time. A scripted line is a whole turn. The live coach's
// own answers arrive as small transcript pieces, a word or two each, and are gathered into one turn
// that only ever grows; the turn is replaced when the session moves on, never because the coach
// paused for breath in the middle of a sentence.

export interface CaptionView {
  caption: string;
  /** Changes when the caption is a new turn, not when the current one gains words. */
  captionId: number;
  /** The caption is the live coach's own answer, still arriving. */
  captionStreamed: boolean;
  /** Finished sentences of this turn, in order, for a screen reader. */
  captionSaid: string[];
}

export interface CaptionTrack {
  /** Shows a scripted line. `spokenByCoach` means the live coach was asked to say it aloud. */
  script: (text: string, spokenByCoach: boolean) => void;
  /** A piece of the coach's transcript. */
  coachDelta: (delta: string) => void;
  /** The person spoke: `words` when it came with a transcript, not only a sound on the microphone. */
  userSpoke: (words: boolean) => void;
  coachAudio: (audible: boolean) => void;
  clear: () => void;
  dispose: () => void;
}

// The coach's transcript runs ahead of its voice in bursts, so a short gap is not a new turn.
const BARGE_IN_GAP_MS = 900;
const SILENT_GAP_MS = 2500;
const SETTLE_MS = 1600;
const ECHO_LOOKAHEAD = 8;
const EARLIER_ECHO_MS = 8000;
const MAX_TURN_CHARS = 1200;

const SENTENCE_END_RE = /[.!?…]+["”’)]*\s/g;

function wordKey(token: string): string {
  return token.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function createCaptionTrack(onChange: (view: CaptionView) => void): CaptionTrack {
  let id = 0;
  let text = "";
  let streamed = false;
  let said: string[] = [];
  let saidUpTo = 0;

  // The coach's transcript of a scripted line repeats words already on screen, so it is matched
  // against the script and dropped. Words that stop matching are the coach's own answer.
  let echo: { words: string[]; at: number; unmatched: string[]; earlier: Set<string>; since: number } | null = null;
  let lastScript: { words: string[]; at: number } | null = null;
  let pending = "";

  let userSpokeSince = false;
  let userWordsSince = false;
  let lastDeltaAt = 0;
  let quietSince: number | null = 0;
  let settleTimer: number | null = null;

  function publish() {
    onChange({ caption: text.trim(), captionId: id, captionStreamed: streamed, captionSaid: said });
  }

  function clearSettle() {
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    settleTimer = null;
  }

  function startTurn(isStreamed: boolean) {
    id += 1;
    text = "";
    streamed = isStreamed;
    said = [];
    saidUpTo = 0;
    userSpokeSince = false;
    userWordsSince = false;
  }

  function collectSaid(all: boolean) {
    let end = saidUpTo;
    if (all) {
      end = text.length;
    } else {
      SENTENCE_END_RE.lastIndex = saidUpTo;
      for (let match = SENTENCE_END_RE.exec(text); match; match = SENTENCE_END_RE.exec(text)) {
        end = match.index + match[0].length;
      }
    }
    const piece = text.slice(saidUpTo, end).trim();
    saidUpTo = end;
    if (!piece) return false;
    said = [...said, piece];
    return true;
  }

  function appendReply(piece: string, now: number) {
    const quiet = quietSince !== null && now - quietSince >= SILENT_GAP_MS;
    const gap = now - lastDeltaAt;
    const movedOn =
      !streamed ||
      (userSpokeSince && (userWordsSince || gap >= BARGE_IN_GAP_MS)) ||
      (quiet && gap >= SILENT_GAP_MS);
    if (movedOn) startTurn(true);
    // A sound on the microphone that the coach talked straight through was not the person's turn.
    else if (userSpokeSince && !userWordsSince) userSpokeSince = false;
    lastDeltaAt = now;
    text = (text + piece).replace(/\s+/g, " ").trimStart();
    if (text.length > MAX_TURN_CHARS) {
      // Far more than the caption can show; let go of the oldest sentences, never part of a word.
      const cut = text.indexOf(". ", text.length - MAX_TURN_CHARS);
      const drop = cut >= 0 ? cut + 2 : text.indexOf(" ", text.length - MAX_TURN_CHARS) + 1;
      text = text.slice(drop);
      saidUpTo = Math.max(0, saidUpTo - drop);
    }
    collectSaid(false);
    publish();
  }

  /** Sorts whole words into echo of the script or the start of an answer. Returns the answer's text. */
  function sortEcho(flush: boolean): string | null {
    if (!echo) return null;
    for (;;) {
      const match = /^\s*\S+\s+/.exec(pending) ?? (flush ? /^\s*\S+\s*$/.exec(pending) : null);
      if (!match) break;
      pending = pending.slice(match[0].length);
      const key = wordKey(match[0]);
      const found = key ? echo.words.indexOf(key, echo.at) : -1;
      if (!key && echo.unmatched.length === 0) continue;
      if (found >= 0 && found - echo.at < ECHO_LOOKAHEAD) {
        echo.at = found + 1;
        echo.unmatched = [];
      } else if (echo.at === 0 && echo.earlier.has(key) && performance.now() - echo.since < EARLIER_ECHO_MS) {
        // The tail of the line this one replaced, still on its way when the session moved on.
        continue;
      } else {
        echo.unmatched.push(match[0]);
      }
      const limit = userSpokeSince ? 2 : 3;
      const strangers = echo.unmatched.filter((token) => wordKey(token)).length;
      if (strangers >= limit) {
        const answer = echo.unmatched.join("") + pending;
        echo = null;
        pending = "";
        return answer;
      }
      if (echo.at >= echo.words.length && echo.unmatched.length === 0) {
        // The whole line has been heard back; whatever follows is the coach's own.
        const answer = pending;
        echo = null;
        pending = "";
        return answer;
      }
    }
    return null;
  }

  function settle() {
    settleTimer = null;
    const now = performance.now();
    const answer = sortEcho(true);
    if (answer?.trim()) appendReply(answer, now);
    if (echo) {
      // A word or two that never matched: a short answer if the person had spoken, otherwise a slip of the tongue.
      const short = echo.unmatched.join("");
      echo.unmatched = [];
      if (userSpokeSince && wordKey(short)) {
        echo = null;
        appendReply(short, now);
      }
    }
    if (streamed && collectSaid(true)) publish();
  }

  return {
    script(line, spokenByCoach) {
      clearSettle();
      startTurn(false);
      text = line;
      said = [line];
      saidUpTo = line.length;
      pending = "";
      const now = performance.now();
      const words = line.split(/\s+/).map(wordKey).filter(Boolean);
      const earlier = new Set(lastScript && now - lastScript.at < EARLIER_ECHO_MS ? lastScript.words : []);
      echo = spokenByCoach ? { words, at: 0, unmatched: [], earlier, since: now } : null;
      lastScript = spokenByCoach ? { words, at: now } : null;
      publish();
    },
    coachDelta(delta) {
      if (!delta) return;
      const now = performance.now();
      clearSettle();
      settleTimer = window.setTimeout(settle, SETTLE_MS);
      if (echo) {
        pending += delta;
        const answer = sortEcho(false);
        if (answer === null) {
          lastDeltaAt = now;
          return;
        }
        if (answer) appendReply(answer, now);
        return;
      }
      appendReply(delta, now);
    },
    userSpoke(words) {
      userSpokeSince = true;
      if (words) userWordsSince = true;
    },
    coachAudio(audible) {
      quietSince = audible ? null : performance.now();
    },
    clear() {
      clearSettle();
      echo = null;
      pending = "";
      startTurn(false);
      publish();
    },
    dispose() {
      clearSettle();
    },
  };
}
