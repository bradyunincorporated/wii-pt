export type ExerciseId = "mini-squat" | "side-arm-raise";
export type DemoTempo = "normal" | "slow";

export interface CoachingVisualsPrefs {
  coachAvatar: boolean;
  spatialTargets: boolean;
  muscleGuide: boolean;
  exercise: ExerciseId;
  tempo: DemoTempo;
}

const STORAGE_KEY = "wii-pt:coaching-visuals:v1";

export const DEFAULT_VISUAL_PREFS: CoachingVisualsPrefs = {
  coachAvatar: false,
  spatialTargets: false,
  muscleGuide: false,
  exercise: "mini-squat",
  tempo: "normal",
};

function isExerciseId(value: unknown): value is ExerciseId {
  return value === "mini-squat" || value === "side-arm-raise";
}

function isDemoTempo(value: unknown): value is DemoTempo {
  return value === "normal" || value === "slow";
}

export function loadVisualPrefs(): CoachingVisualsPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_VISUAL_PREFS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VISUAL_PREFS };
    const parsed = JSON.parse(raw) as Partial<Record<keyof CoachingVisualsPrefs, unknown>> | null;
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_VISUAL_PREFS };
    return {
      coachAvatar: parsed.coachAvatar === true,
      spatialTargets: parsed.spatialTargets === true,
      muscleGuide: parsed.muscleGuide === true,
      exercise: isExerciseId(parsed.exercise) ? parsed.exercise : DEFAULT_VISUAL_PREFS.exercise,
      tempo: isDemoTempo(parsed.tempo) ? parsed.tempo : DEFAULT_VISUAL_PREFS.tempo,
    };
  } catch {
    return { ...DEFAULT_VISUAL_PREFS };
  }
}

export function saveVisualPrefs(prefs: CoachingVisualsPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        coachAvatar: Boolean(prefs.coachAvatar),
        spatialTargets: Boolean(prefs.spatialTargets),
        muscleGuide: Boolean(prefs.muscleGuide),
        exercise: prefs.exercise,
        tempo: prefs.tempo,
      }),
    );
  } catch {
    // Storage may be disabled in strict private browsing; keep in-memory state working.
  }
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
