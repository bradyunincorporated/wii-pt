import {
  DEFAULT_COACHING_TUNABLES,
  DEFAULT_PACE_TARGET,
  PACE_TARGETS,
  type PaceTarget,
  type PaceTargetId,
  type SquatTrackingTunables,
} from "./coaching-config";
import {
  isFramingRejectReason,
  type RepRecord,
  type SquatFrameSnapshot,
} from "./squat-tracker";

export type DecisionKind = "CORRECT" | "PRAISE" | "SILENT" | "FRAMING_HINT";
export type CueKind = "correction" | "praise_linked" | "praise_streak" | "framing_hint" | "rest_summary";
export type FaultId = "fast_lowering";

export type CueDeliveryState =
  | "caption_only"
  | "waiting_stillness"
  | "sent"
  | "audible"
  | "confirmed"
  | "sent_unconfirmed"
  | "dropped"
  | "muted_cut";

export type CueDropReason =
  | "user_speech"
  | "next_rep"
  | "stale_timeout"
  | "confidence_lost"
  | "paused"
  | "safety_hold"
  | "voice_opt_out"
  | "hangup"
  | "duplicate"
  | "teardown";

export interface CueRecord {
  id: string;
  kind: CueKind;
  fault: FaultId | null;
  evidenceReps: number[];
  valueBefore: number | null;
  captionText: string;
  spokenText: string;
  createdAtS: number;
  captionShownAtS: number | null;
  sentAtS: number | null;
  appendedAck: boolean;
  heardFromS: number | null;
  heardToS: number | null;
  /** Timestamp after which a newly started rep was performed after the user could receive the cue. */
  effectiveDoneAtS: number | null;
  delivery: CueDeliveryState;
  dropReason: CueDropReason | null;
  firstRepAfter: number | null;
  valueAfter: number | null;
  postCueFastCount: number;
  outcome: "pending" | "improved" | "unchanged" | "closed" | "n/a";
  praised: boolean;
}

export interface PolicyDecisionLog {
  rep: number;
  decision: DecisionKind;
  reason: string;
  cueId: string | null;
}

export interface SafetyHoldState {
  active: boolean;
  reason: string | null;
  triggeredAtS: number | null;
}

export interface SessionMemory {
  set: number;
  targetId: PaceTargetId;
  reps: RepRecord[];
  cues: CueRecord[];
  decisions: PolicyDecisionLog[];
  closedFaults: FaultId[];
  unlinkedPraiseGiven: boolean;
  safetyHold: SafetyHoldState;
  deferredRestNote: string | null;
}

export interface ComparisonSelection {
  mode: "linked_cue" | "consecutive" | "single";
  earlier: RepRecord | null;
  earlierLabel: string;
  latest: RepRecord;
  latestLabel: string;
  target: PaceTarget;
}

export interface VoiceBridgeCallbacks {
  /** True only when a GPT-Live call is live AND the user opted in to spoken coaching cues. */
  canSendVoiceCue: () => boolean;
  /** True when the live voice session is currently in speech-wake standby (session.paused). */
  isVoiceStandby: () => boolean;
  /** Sends session.commentary.append (delegation_id: null). Returns false if channel not open. */
  sendCommentaryCue: (cueId: string, spokenText: string) => boolean;
  /** Sends quiet per-rep measurement context via session.thinking.append when safe. */
  sendQuietRepNote: (note: string) => void;
  /** Cuts output locally (audio.muted = true) and sends session.instructions.append stop order. */
  cutVoicePlayback: (reason: CueDropReason) => void;
}

const CAPTION_READING_WINDOW_S = 1.1;

export class CoachingPolicyEngine {
  private memory: SessionMemory;
  private activeCueId: string | null = null;
  private cueSeq = 0;
  private userSpeaking = false;
  private paused = false;
  private framingRejectStreak = 0;
  private lastFramingHintAtS = -Infinity;

  constructor(
    private readonly voiceBridge: VoiceBridgeCallbacks,
    private tunables: SquatTrackingTunables = DEFAULT_COACHING_TUNABLES,
    initialTarget: PaceTargetId = DEFAULT_PACE_TARGET,
  ) {
    this.memory = this.freshMemory(1, initialTarget);
  }

  private freshMemory(set: number, targetId: PaceTargetId): SessionMemory {
    return {
      set,
      targetId,
      reps: [],
      cues: [],
      decisions: [],
      closedFaults: [],
      unlinkedPraiseGiven: false,
      safetyHold: { active: false, reason: null, triggeredAtS: null },
      deferredRestNote: null,
    };
  }

  getMemory(): SessionMemory {
    return this.memory;
  }

  getTarget(): PaceTarget {
    return PACE_TARGETS[this.memory.targetId];
  }

  setTarget(targetId: PaceTargetId): void {
    if (!PACE_TARGETS[targetId]) return;
    this.memory.targetId = targetId;
  }

  isPaused(): boolean {
    return this.paused;
  }

  setPaused(nextPaused: boolean, nowMs: number): void {
    if (this.paused === nextPaused) return;
    this.paused = nextPaused;
    if (nextPaused) {
      this.cancelActiveCue("paused", nowMs / 1000, true);
    }
  }

  triggerSafetyHold(reason: string, nowMs: number): void {
    const nowS = nowMs / 1000;
    this.memory.safetyHold = {
      active: true,
      reason,
      triggeredAtS: nowS,
    };
    this.memory.deferredRestNote = null;
    this.cancelActiveCue("safety_hold", nowS, true);
  }

  clearSafetyHold(): void {
    this.memory.safetyHold = { active: false, reason: null, triggeredAtS: null };
  }

  startNewSet(): void {
    this.cancelActiveCue("teardown", 0, false);
    this.framingRejectStreak = 0;
    this.lastFramingHintAtS = -Infinity;
    this.memory = this.freshMemory(this.memory.set + 1, this.memory.targetId);
  }

  resetSession(): void {
    this.cancelActiveCue("teardown", 0, false);
    this.framingRejectStreak = 0;
    this.lastFramingHintAtS = -Infinity;
    this.userSpeaking = false;
    this.memory = this.freshMemory(1, this.memory.targetId);
  }

  /** Called when user speech begins or ends (from local mic VAD or input transcript delta). */
  onUserSpeechState(speaking: boolean, nowMs: number): void {
    this.userSpeaking = speaking;
    if (!speaking) return;

    const cue = this.getActiveCue();
    if (!cue) return;
    const nowS = nowMs / 1000;

    if (cue.delivery === "waiting_stillness") {
      this.dropBeforeSend(cue, "user_speech");
    } else if (cue.delivery === "sent") {
      this.cutSentOrAudible(cue, "user_speech", nowS);
    } else if (cue.delivery === "audible") {
      // Per Goya 6.6: let GPT-Live barge-in act first; if coach audio runs on > 350ms, voice.ts mutes locally.
      cue.heardToS = nowS;
      cue.effectiveDoneAtS = nowS;
      cue.delivery = "muted_cut";
      cue.dropReason = "user_speech";
      this.activeCueId = null;
      this.voiceBridge.cutVoicePlayback("user_speech");
    }
  }

  /** Called when voice coaching opt-in is turned off mid-call. */
  onVoiceOptOut(nowMs: number): void {
    const cue = this.getActiveCue();
    if (!cue) return;
    const nowS = nowMs / 1000;
    if (cue.delivery === "waiting_stillness") {
      // Switch cleanly to caption-only delivery rather than losing the local cue!
      cue.delivery = "caption_only";
      cue.captionShownAtS = nowS;
      cue.effectiveDoneAtS = nowS + CAPTION_READING_WINDOW_S;
      this.activeCueId = null;
    } else if (cue.delivery === "sent" || cue.delivery === "audible") {
      this.cutSentOrAudible(cue, "voice_opt_out", nowS);
    }
  }

  /** Called when the GPT-Live call hangs up or disconnects. */
  onVoiceHangup(nowMs: number): void {
    this.userSpeaking = false;
    const cue = this.getActiveCue();
    if (!cue) return;
    const nowS = nowMs / 1000;
    if (cue.delivery === "waiting_stillness") {
      // Degrade seamlessly to caption-only when call ends.
      cue.delivery = "caption_only";
      cue.captionShownAtS = nowS;
      cue.effectiveDoneAtS = nowS + CAPTION_READING_WINDOW_S;
      this.activeCueId = null;
    } else if (cue.delivery === "sent" || cue.delivery === "audible") {
      cue.delivery = "dropped";
      cue.dropReason = "hangup";
      cue.effectiveDoneAtS = nowS;
      this.activeCueId = null;
    }
  }

  /** Called when oai-events confirms session.commentary.appended (injection only, NOT playback). */
  onCommentaryAppendedAck(cueId?: string): void {
    const cue = cueId ? this.memory.cues.find((c) => c.id === cueId) : this.getActiveCue();
    if (cue) {
      cue.appendedAck = true;
    }
  }

  /** Called when WebAudio RMS monitor confirms coach audio playback began on the remote track. */
  onCoachAudioStarted(nowMs: number): void {
    const cue = this.getActiveCue();
    if (!cue) return;
    if (cue.delivery === "sent") {
      cue.delivery = "audible";
      cue.heardFromS = Math.round((nowMs / 1000) * 100) / 100;
    }
  }

  /** Called when WebAudio RMS monitor confirms coach audio returned to silence after speaking. */
  onCoachAudioFinished(nowMs: number): void {
    const cue = this.getActiveCue();
    if (!cue) return;
    if (cue.delivery === "audible") {
      const nowS = Math.round((nowMs / 1000) * 100) / 100;
      cue.heardToS = nowS;
      cue.effectiveDoneAtS = nowS;
      cue.delivery = "confirmed";
      this.activeCueId = null;
    }
  }

  /**
   * Advances the staleness gate and evaluates rep decisions on each pose frame.
   */
  stepFrame(snapshot: SquatFrameSnapshot): void {
    const nowMs = snapshot.timestampMs;
    const nowS = nowMs / 1000;

    if (this.paused || this.memory.safetyHold.active) {
      return;
    }

    // 1. Handle rep start against any pending/active cue (Goya 6.6).
    if (snapshot.repStartedThisFrame) {
      this.handleRepStarted(nowS);
    }

    // 2. Handle confidence loss while an intent is waiting or sent.
    if (snapshot.framingIssue !== null && snapshot.coreVisibility < this.tunables.gates.minCoreVisibility) {
      const active = this.getActiveCue();
      if (active && active.delivery === "waiting_stillness" && active.kind !== "framing_hint") {
        this.dropBeforeSend(active, "confidence_lost");
      }
    }

    // 3. Evaluate newly closed rep (valid or rejected).
    if (snapshot.closedRep) {
      this.evaluateClosedRep(snapshot.closedRep, nowS);
    }

    // 4. Advance pending stillness gate or voice confirmation timeout.
    this.advanceActiveCue(snapshot, nowMs);

    // 5. Emit deferred rest summary once user pauses >= restSummaryStillnessMs.
    if (
      !this.getActiveCue() &&
      this.memory.deferredRestNote &&
      snapshot.phase === "standing" &&
      snapshot.stillDurationMs >= this.tunables.policy.restSummaryStillnessMs &&
      !this.userSpeaking
    ) {
      const text = this.memory.deferredRestNote;
      this.memory.deferredRestNote = null;
      const cue = this.appendCue({
        kind: "rest_summary",
        fault: "fast_lowering",
        evidenceReps: [],
        valueBefore: null,
        captionText: text,
        spokenText: text,
        createdAtS: nowS,
      });
      this.dispatchCueNow(cue, nowS);
    }
  }

  private getActiveCue(): CueRecord | null {
    if (!this.activeCueId) return null;
    return this.memory.cues.find((c) => c.id === this.activeCueId) ?? null;
  }

  private cancelActiveCue(reason: CueDropReason, nowS: number, cutAudio: boolean): void {
    const cue = this.getActiveCue();
    if (!cue) {
      if (cutAudio) this.voiceBridge.cutVoicePlayback(reason);
      return;
    }
    if (cue.delivery === "waiting_stillness") {
      this.dropBeforeSend(cue, reason);
    } else if (cue.delivery === "sent" || cue.delivery === "audible") {
      if (cutAudio) {
        this.cutSentOrAudible(cue, reason, nowS);
      } else {
        cue.delivery = "dropped";
        cue.dropReason = reason;
        this.activeCueId = null;
      }
    }
  }

  private dropBeforeSend(cue: CueRecord, reason: CueDropReason): void {
    cue.delivery = "dropped";
    cue.dropReason = reason;
    cue.outcome = "n/a";
    this.activeCueId = null;
  }

  private cutSentOrAudible(cue: CueRecord, reason: CueDropReason, nowS: number): void {
    cue.delivery = "muted_cut";
    cue.dropReason = reason;
    cue.heardToS = Math.round(nowS * 100) / 100;
    cue.effectiveDoneAtS = cue.heardToS;
    this.activeCueId = null;
    this.voiceBridge.cutVoicePlayback(reason);
  }

  private handleRepStarted(nowS: number): void {
    const cue = this.getActiveCue();
    if (!cue) return;

    if (cue.delivery === "waiting_stillness") {
      if (cue.kind === "correction") {
        const target = this.getTarget();
        this.memory.deferredRestNote = `Continuous set note: recent lowers were quick — aim for ${target.controlledMinS.toFixed(1)}s+ on the next set.`;
      }
      this.dropBeforeSend(cue, "next_rep");
      return;
    }

    if (cue.delivery === "sent") {
      this.cutSentOrAudible(cue, "next_rep", nowS);
      return;
    }

    if (cue.delivery === "audible") {
      const elapsedAudibleS = cue.heardFromS !== null ? nowS - cue.heardFromS : 0;
      // Goya 6.6: let a nearly finished cue (>= 1.5s into ~2.0s sentence) finish; otherwise cut locally.
      if (elapsedAudibleS < 1.5) {
        this.cutSentOrAudible(cue, "next_rep", nowS);
      }
    }
  }

  private advanceActiveCue(snapshot: SquatFrameSnapshot, nowMs: number): void {
    const cue = this.getActiveCue();
    if (!cue) return;
    const nowS = nowMs / 1000;

    if (cue.delivery === "waiting_stillness") {
      const ageMs = (nowS - cue.createdAtS) * 1000;
      if (ageMs > this.tunables.policy.maxIntentAgeMs) {
        if (cue.kind === "correction") {
          const target = this.getTarget();
          this.memory.deferredRestNote = `Rest note: recent lowers averaged ${cue.valueBefore?.toFixed(2) ?? "under 1.2"}s (target ${target.controlledMinS.toFixed(1)}s+).`;
        }
        this.dropBeforeSend(cue, "stale_timeout");
        return;
      }

      if (this.userSpeaking) {
        this.dropBeforeSend(cue, "user_speech");
        return;
      }

      const readyToSend =
        cue.kind === "framing_hint" ||
        (snapshot.phase === "standing" &&
          snapshot.stillDurationMs >= this.tunables.policy.stillnessBeforeSendMs &&
          snapshot.framingIssue === null);

      if (readyToSend) {
        this.dispatchCueNow(cue, nowS);
      }
      return;
    }

    if (cue.delivery === "sent" && cue.sentAtS !== null) {
      const waitMs = (nowS - cue.sentAtS) * 1000;
      if (waitMs >= this.tunables.policy.voiceConfirmTimeoutMs) {
        // Honest fallback: append was sent (e.g. during standby), but no audio playback started.
        // The on-screen caption was already shown at sentAtS, so mark sent_unconfirmed cleanly.
        cue.delivery = "sent_unconfirmed";
        cue.effectiveDoneAtS = Math.round((cue.sentAtS + CAPTION_READING_WINDOW_S) * 100) / 100;
        this.activeCueId = null;
      }
    }
  }

  private dispatchCueNow(cue: CueRecord, nowS: number): void {
    const stampS = Math.round(nowS * 100) / 100;
    cue.captionShownAtS = stampS;

    if (this.voiceBridge.canSendVoiceCue()) {
      const sent = this.voiceBridge.sendCommentaryCue(cue.id, cue.spokenText);
      if (sent) {
        cue.sentAtS = stampS;
        cue.delivery = "sent";
        return;
      }
    }

    // Functional caption-only fallback whenever voice is off or unavailable.
    cue.delivery = "caption_only";
    cue.effectiveDoneAtS = Math.round((stampS + CAPTION_READING_WINDOW_S) * 100) / 100;
    this.activeCueId = null;
  }

  private evaluateClosedRep(rep: RepRecord, nowS: number): void {
    const target = this.getTarget();

    // Flag overlap if rep started while a cue was still queued/playing/being read.
    const overlappingCue = this.findOverlappingCue(rep);
    if (overlappingCue) {
      rep.overlappedCueId = overlappingCue.id;
    }

    this.pushRep(rep);

    if (rep.verdict === "rejected") {
      if (isFramingRejectReason(rep.rejectReason)) {
        this.framingRejectStreak += 1;
        if (
          this.framingRejectStreak >= this.tunables.policy.framingHintRejectStreak &&
          nowS - this.lastFramingHintAtS >= this.tunables.policy.framingHintCooldownS &&
          !this.getActiveCue()
        ) {
          this.framingRejectStreak = 0;
          this.lastFramingHintAtS = nowS;
          const cue = this.createIntent({
            kind: "framing_hint",
            fault: null,
            evidenceReps: [rep.rep],
            valueBefore: null,
            captionText: "Step back slightly so your shoulders and hips stay clearly in view.",
            spokenText: "Step back a little so your hips stay in view.",
            createdAtS: nowS,
          });
          this.logDecision(rep.rep, "FRAMING_HINT", "Three consecutive framing rejections", cue.id);
          return;
        }
      } else {
        this.framingRejectStreak = 0;
      }
      this.logDecision(rep.rep, "SILENT", `Rejected (${rep.rejectReason ?? "invalid"})`, null);
      return;
    }

    // Valid rep resets consecutive framing-rejection streak.
    this.framingRejectStreak = 0;

    // Send quiet factual measurement context to GPT-Live thinking channel (never spoken automatically).
    this.voiceBridge.sendQuietRepNote(
      `Mini-squat rep ${rep.rep} (valid #${rep.validIndex}): lower ${rep.descentS.toFixed(2)}s, hold ${rep.bottomDwellS.toFixed(2)}s, rise ${rep.ascentS.toFixed(2)}s, depth ${rep.depth.toFixed(2)}x torso (${target.targetDescription}). Stay silent unless asked.`,
    );

    if (rep.overlappedCueId !== null) {
      this.logDecision(rep.rep, "SILENT", `Overlapped cue ${rep.overlappedCueId}`, null);
      return;
    }

    const isFast = rep.descentS < target.fastMaxS;
    const isControlled = rep.descentS >= target.controlledMinS;

    // 1. Evaluate link to an earlier delivered correction cue awaiting follow-up.
    const awaitingCue = this.findPendingCorrectionCue();
    if (awaitingCue) {
      if (awaitingCue.firstRepAfter === null) {
        awaitingCue.firstRepAfter = rep.rep;
        awaitingCue.valueAfter = rep.descentS;

        const delta = rep.descentS - (awaitingCue.valueBefore ?? 0);
        if (isControlled && delta >= this.tunables.policy.minImprovementDeltaS && !awaitingCue.praised) {
          awaitingCue.outcome = "improved";
          awaitingCue.praised = true;

          if (!this.userSpeaking && !this.getActiveCue()) {
            const beforeStr = awaitingCue.valueBefore !== null ? `${awaitingCue.valueBefore.toFixed(2)}s` : "prior rep";
            const cue = this.createIntent({
              kind: "praise_linked",
              fault: "fast_lowering",
              evidenceReps: [...awaitingCue.evidenceReps, rep.rep],
              valueBefore: awaitingCue.valueBefore,
              captionText: `Rep #${rep.validIndex}: ${rep.descentS.toFixed(2)}s lower (from ${beforeStr}) — inside your ${target.controlledMinS.toFixed(1)}s+ target.`,
              spokenText: `Steady pace — ${rep.descentS.toFixed(1)} seconds on the way down.`,
              createdAtS: nowS,
            });
            this.logDecision(rep.rep, "PRAISE", `Improved after ${awaitingCue.id}`, cue.id);
            return;
          }
        } else if (!isFast) {
          awaitingCue.outcome = "unchanged";
        }
      }

      if (isFast && awaitingCue.outcome === "pending") {
        awaitingCue.postCueFastCount += 1;
        const deliveredCorrections = this.countDeliveredCorrections("fast_lowering");
        if (
          awaitingCue.postCueFastCount >= 2 &&
          deliveredCorrections >= this.tunables.policy.maxCuesPerFaultPerSet
        ) {
          awaitingCue.outcome = "closed";
          if (!this.memory.closedFaults.includes("fast_lowering")) {
            this.memory.closedFaults.push("fast_lowering");
          }
          this.memory.deferredRestNote = `Set summary: lowering stayed under ${target.fastMaxS.toFixed(1)}s — try a slower count on your next set.`;
          this.logDecision(rep.rep, "SILENT", "Fault closed for set after two unimproved cues", null);
          return;
        }
      }
    }

    // 2. Check CORRECT: same fault on 2 consecutive valid non-overlapped reps.
    if (isFast) {
      const validNonOverlapped = this.memory.reps.filter(
        (r) => r.verdict === "valid" && r.overlappedCueId === null,
      );
      const prevValid = validNonOverlapped[validNonOverlapped.length - 2] ?? null;
      const consecutiveFast = prevValid !== null && prevValid.descentS < target.fastMaxS;

      if (!consecutiveFast) {
        this.logDecision(rep.rep, "SILENT", "Single fast rep; awaiting pattern confirmation", null);
        return;
      }

      if (this.memory.closedFaults.includes("fast_lowering")) {
        this.logDecision(rep.rep, "SILENT", "Fault closed for current set", null);
        return;
      }

      const deliveredCount = this.countDeliveredCorrections("fast_lowering");
      if (deliveredCount >= this.tunables.policy.maxCuesPerFaultPerSet) {
        if (!this.memory.closedFaults.includes("fast_lowering")) {
          this.memory.closedFaults.push("fast_lowering");
        }
        this.logDecision(rep.rep, "SILENT", "Max cues per fault reached for set", null);
        return;
      }

      if (!this.cooldownPassed(nowS)) {
        this.logDecision(rep.rep, "SILENT", "Cue cooldown active", null);
        return;
      }

      if (this.userSpeaking || this.getActiveCue() !== null) {
        this.logDecision(rep.rep, "SILENT", "User speaking or cue active", null);
        return;
      }

      // Close previous pending cue so the rephrase takes over cleanly.
      if (awaitingCue && awaitingCue.outcome === "pending") {
        awaitingCue.outcome = "unchanged";
      }

      const avgBefore = Math.round(((prevValid.descentS + rep.descentS) / 2) * 100) / 100;
      const isRephrase = deliveredCount === 1;
      const captionText = isRephrase
        ? `Rep #${rep.validIndex}: ${rep.descentS.toFixed(2)}s lower. Count ${target.countWords} smoothly before the turn.`
        : `Rep #${rep.validIndex}: ${rep.descentS.toFixed(2)}s lower (target ${target.controlledMinS.toFixed(1)}s+). Next rep, ease down for ${target.countWords}.`;
      const spokenText = isRephrase
        ? `Ease down slower — count ${target.countWords}.`
        : `${rep.descentS.toFixed(1)}-second lower — take ${target.countWords} going down.`;

      const cue = this.createIntent({
        kind: "correction",
        fault: "fast_lowering",
        evidenceReps: [prevValid.rep, rep.rep],
        valueBefore: avgBefore,
        captionText,
        spokenText,
        createdAtS: nowS,
      });
      this.logDecision(
        rep.rep,
        "CORRECT",
        isRephrase ? "Second consecutive fast rep (rephrase)" : "Two consecutive fast reps",
        cue.id,
      );
      return;
    }

    // 3. Check PRAISE (unlinked): 5 clean controlled valid reps in a row with no cue outstanding, once per set.
    if (isControlled && !this.memory.unlinkedPraiseGiven && !awaitingCue) {
      const validNonOverlapped = this.memory.reps.filter(
        (r) => r.verdict === "valid" && r.overlappedCueId === null,
      );
      const streak = this.tunables.policy.unlinkedPraiseStreak;
      if (validNonOverlapped.length >= streak) {
        const tail = validNonOverlapped.slice(-streak);
        const allControlled = tail.every((r) => r.descentS >= target.controlledMinS);
        if (allControlled && this.cooldownPassed(nowS) && !this.userSpeaking && !this.getActiveCue()) {
          this.memory.unlinkedPraiseGiven = true;
          const cue = this.createIntent({
            kind: "praise_streak",
            fault: null,
            evidenceReps: tail.map((r) => r.rep),
            valueBefore: null,
            captionText: `${streak} steady lowers in a row inside your ${target.controlledMinS.toFixed(1)}s+ target.`,
            spokenText: `Five steady lowers in a row.`,
            createdAtS: nowS,
          });
          this.logDecision(rep.rep, "PRAISE", `${streak} controlled valid reps in a row`, cue.id);
          return;
        }
      }
    }

    this.logDecision(
      rep.rep,
      "SILENT",
      isControlled ? "In target band" : "In neutral deadband",
      null,
    );
  }

  private findOverlappingCue(rep: RepRecord): CueRecord | null {
    const active = this.getActiveCue();
    if (
      active &&
      (active.delivery === "waiting_stillness" ||
        active.delivery === "sent" ||
        active.delivery === "audible") &&
      active.createdAtS <= rep.tEnd
    ) {
      return active;
    }

    for (let i = this.memory.cues.length - 1; i >= 0; i -= 1) {
      const c = this.memory.cues[i]!;
      if (c.delivery === "dropped") continue;
      if (c.effectiveDoneAtS !== null && rep.tStart < c.effectiveDoneAtS && c.createdAtS <= rep.tStart) {
        return c;
      }
    }
    return null;
  }

  private findPendingCorrectionCue(): CueRecord | null {
    for (let i = this.memory.cues.length - 1; i >= 0; i -= 1) {
      const c = this.memory.cues[i]!;
      if (
        c.kind === "correction" &&
        c.outcome === "pending" &&
        (c.delivery === "confirmed" ||
          c.delivery === "caption_only" ||
          c.delivery === "sent_unconfirmed")
      ) {
        return c;
      }
    }
    return null;
  }

  private countDeliveredCorrections(fault: FaultId): number {
    return this.memory.cues.filter(
      (c) =>
        c.kind === "correction" &&
        c.fault === fault &&
        c.delivery !== "dropped",
    ).length;
  }

  private cooldownPassed(nowS: number): boolean {
    let lastDeliveredCue: CueRecord | null = null;
    for (let i = this.memory.cues.length - 1; i >= 0; i -= 1) {
      const c = this.memory.cues[i]!;
      if (c.delivery !== "dropped" && c.kind !== "framing_hint") {
        lastDeliveredCue = c;
        break;
      }
    }
    if (!lastDeliveredCue) return true;

    const refTimeS = lastDeliveredCue.sentAtS ?? lastDeliveredCue.captionShownAtS ?? lastDeliveredCue.createdAtS;
    if (nowS - refTimeS < this.tunables.policy.minCueIntervalS) {
      return false;
    }

    const lastEvidenceRep =
      lastDeliveredCue.evidenceReps[lastDeliveredCue.evidenceReps.length - 1] ?? 0;
    const validSince = this.memory.reps.filter(
      (r) => r.verdict === "valid" && r.rep > lastEvidenceRep,
    ).length;
    return validSince >= this.tunables.policy.minValidRepsBetweenCues;
  }

  private createIntent(params: {
    kind: CueKind;
    fault: FaultId | null;
    evidenceReps: number[];
    valueBefore: number | null;
    captionText: string;
    spokenText: string;
    createdAtS: number;
  }): CueRecord {
    const existing = this.getActiveCue();
    if (existing && existing.delivery === "waiting_stillness") {
      this.dropBeforeSend(existing, "duplicate");
    }

    const cue = this.appendCue(params);
    this.activeCueId = cue.id;
    return cue;
  }

  private appendCue(params: {
    kind: CueKind;
    fault: FaultId | null;
    evidenceReps: number[];
    valueBefore: number | null;
    captionText: string;
    spokenText: string;
    createdAtS: number;
  }): CueRecord {
    this.cueSeq += 1;
    const cue: CueRecord = {
      id: `c${this.cueSeq}`,
      kind: params.kind,
      fault: params.fault,
      evidenceReps: params.evidenceReps,
      valueBefore: params.valueBefore,
      captionText: params.captionText,
      spokenText: params.spokenText,
      createdAtS: Math.round(params.createdAtS * 100) / 100,
      captionShownAtS: null,
      sentAtS: null,
      appendedAck: false,
      heardFromS: null,
      heardToS: null,
      effectiveDoneAtS: null,
      delivery: "waiting_stillness",
      dropReason: null,
      firstRepAfter: null,
      valueAfter: null,
      postCueFastCount: 0,
      outcome: params.kind === "correction" ? "pending" : "n/a",
      praised: false,
    };

    this.memory.cues.push(cue);
    if (this.memory.cues.length > this.tunables.policy.maxCuesMemory) {
      this.memory.cues.shift();
    }
    return cue;
  }

  private pushRep(rep: RepRecord): void {
    this.memory.reps.push(rep);
    if (this.memory.reps.length > this.tunables.policy.maxRepsMemory) {
      this.memory.reps.shift();
    }
  }

  private logDecision(rep: number, decision: DecisionKind, reason: string, cueId: string | null): void {
    this.memory.decisions.push({ rep, decision, reason, cueId });
    if (this.memory.decisions.length > this.tunables.policy.maxRepsMemory) {
      this.memory.decisions.shift();
    }
  }
}

export function selectComparisonPair(memory: SessionMemory): ComparisonSelection | null {
  const target = PACE_TARGETS[memory.targetId];
  const validReps = memory.reps.filter((r) => r.verdict === "valid");
  if (validReps.length === 0) return null;

  const latest = validReps[validReps.length - 1]!;
  if (validReps.length === 1) {
    return {
      mode: "single",
      earlier: null,
      earlierLabel: "",
      latest,
      latestLabel: `Rep #${latest.validIndex ?? latest.rep}`,
      target,
    };
  }

  // Prefer anchoring the "before" card on the most recent delivered correction cue's evidence rep
  // once at least one post-cue valid rep exists, so cue -> adjustment stays visible.
  for (let i = memory.cues.length - 1; i >= 0; i -= 1) {
    const cue = memory.cues[i]!;
    if (cue.kind === "correction" && cue.delivery !== "dropped") {
      const refRepNum = cue.evidenceReps[cue.evidenceReps.length - 1];
      const refRep = validReps.find((r) => r.rep === refRepNum);
      if (refRep && refRep.rep !== latest.rep) {
        return {
          mode: "linked_cue",
          earlier: refRep,
          earlierLabel: `Before cue · Rep #${refRep.validIndex ?? refRep.rep}`,
          latest,
          latestLabel: `Latest · Rep #${latest.validIndex ?? latest.rep}`,
          target,
        };
      }
    }
  }

  const prev = validReps[validReps.length - 2]!;
  return {
    mode: "consecutive",
    earlier: prev,
    earlierLabel: `Prior · Rep #${prev.validIndex ?? prev.rep}`,
    latest,
    latestLabel: `Latest · Rep #${latest.validIndex ?? latest.rep}`,
    target,
  };
}

export function describeDeliveryBadge(cue: CueRecord): { label: string; confirmedAudio: boolean; mutedOrDropped: boolean } {
  switch (cue.delivery) {
    case "caption_only":
      return { label: "Caption only · on device", confirmedAudio: false, mutedOrDropped: false };
    case "waiting_stillness":
      return { label: "Queued · waiting for stand", confirmedAudio: false, mutedOrDropped: false };
    case "sent":
      return {
        label: cue.appendedAck ? "Sent to voice · awaiting audio" : "Sending to voice…",
        confirmedAudio: false,
        mutedOrDropped: false,
      };
    case "audible":
      return { label: "Voice audible now", confirmedAudio: true, mutedOrDropped: false };
    case "confirmed":
      return { label: "Voice heard · playback confirmed", confirmedAudio: true, mutedOrDropped: false };
    case "sent_unconfirmed":
      return { label: "Sent to voice · no audio (caption shown)", confirmedAudio: false, mutedOrDropped: false };
    case "muted_cut":
      return {
        label: `Voice muted locally (${cue.dropReason?.replace(/_/g, " ") ?? "interrupted"})`,
        confirmedAudio: false,
        mutedOrDropped: true,
      };
    case "dropped":
      return {
        label: `Cue dropped (${cue.dropReason?.replace(/_/g, " ") ?? "stale"})`,
        confirmedAudio: false,
        mutedOrDropped: true,
      };
  }
}
