// Finished sessions, kept only in this browser's own storage. Nothing here is sent anywhere.

export type Feeling = "good" | "hard" | "hurt";

export interface DiaryEntry {
  id: string;
  at: string;
  sets: number;
  raises: number;
  feeling: Feeling | null;
  ended: "finished" | "stopped" | "safety";
}

const KEY = "wiipt.diary.v1";
const MAX_ENTRIES = 200;

function isEntry(value: unknown): value is DiaryEntry {
  const entry = value as DiaryEntry | null;
  return (
    typeof entry === "object" &&
    entry !== null &&
    typeof entry.id === "string" &&
    typeof entry.at === "string" &&
    Number.isFinite(Date.parse(entry.at)) &&
    Number.isFinite(entry.sets) &&
    Number.isFinite(entry.raises)
  );
}

export function loadDiary(): DiaryEntry[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return [];
  }
}

/** Returns false when this browser would not keep the entry, so the screen never claims it was saved. */
export function addDiaryEntry(entry: Omit<DiaryEntry, "id" | "at">): boolean {
  try {
    const at = new Date().toISOString();
    const entries = [{ ...entry, id: `${at}-${Math.random().toString(36).slice(2, 8)}`, at }, ...loadDiary()];
    window.localStorage.setItem(KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
    return true;
  } catch {
    return false;
  }
}

export function clearDiary(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing stored.
  }
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** Days in a row, ending today or yesterday, on which at least one session was saved. */
export function dayStreak(entries: DiaryEntry[], now = new Date()): number {
  const days = new Set(entries.map((entry) => dayKey(new Date(entry.at))));
  const cursor = new Date(now);
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}
