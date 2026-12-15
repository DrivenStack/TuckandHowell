/**
 * "Done by hand" notes, kept in the call's Call Memo in ServiceTitan. Pure functions.
 *
 * ServiceTitan has no "called back" field on a call, so the app adds one line to the memo:
 *   Call back done (12/15/2026 10:40 am, lindsey): Spoke with them by email
 * and, when someone puts the call back on the list:
 *   Call back reopened (12/15/2026 11:05 am, lindsey)
 * The last line wins. The rest of the memo is never changed, so every device (and anyone
 * looking at the call in ServiceTitan) sees the same thing.
 */
import { fmtTime, nyParts, nyTime } from "@/lib/time";

export const NOTE_MIN = 3;
export const NOTE_MAX = 200;

export interface HandMark {
  kind: "done" | "reopened";
  at: number;
  by: string;
  note: string;
}

const HEAD = String.raw`Call back (done|reopened) \((\d{2})\/(\d{2})\/(\d{4}) (\d{1,2}):(\d{2}) (am|pm), ([^)]+)\)`;
// The note runs to the end of its line, or to the next mark if ServiceTitan joined the lines
const MARK = new RegExp(String.raw`${HEAD}(?:: (.*?))?(?=\s*Call back (?:done|reopened) \(\d|\r?\n|$)`, "gi");

/** One clean line: no line breaks, no double spaces */
export const cleanNote = (note: string) => note.replace(/\s+/g, " ").trim();

/** Why a note cannot be saved, or null when it is fine */
export function noteProblem(note: string): string | null {
  const n = cleanNote(note);
  if (n.length < NOTE_MIN) return "Write a short reason first.";
  if (n.length > NOTE_MAX) return `Keep the reason under ${NOTE_MAX} characters.`;
  return null;
}

/** The latest mark in a memo, or null when the call was never ticked by hand */
export function readMark(memo: string | null | undefined): HandMark | null {
  const last = [...(memo ?? "").matchAll(MARK)].at(-1);
  if (!last) return null;
  const [, kind, month, day, year, hour, minute, half, by, note] = last;
  const h = (Number(hour) % 12) + (half.toLowerCase() === "pm" ? 12 : 0);
  return { kind: kind.toLowerCase() as HandMark["kind"], at: nyTime(Number(year), Number(month), Number(day), h, Number(minute)), by: by.trim(), note: (note ?? "").trim() };
}

/** The memo without our lines */
export const stripMarks = (memo: string) => memo.replace(MARK, "");

/** The memo with a new mark added under what is already there */
export function addMark(memo: string | null | undefined, mark: HandMark): string {
  const p = nyParts(mark.at);
  const date = `${String(p.month).padStart(2, "0")}/${String(p.day).padStart(2, "0")}/${p.year}`;
  const by = mark.by.replace(/[()\r\n]/g, "").trim() || "app";
  const line = `Call back ${mark.kind} (${date} ${fmtTime(mark.at).toLowerCase()}, ${by})${mark.note ? `: ${cleanNote(mark.note)}` : ""}`;
  const before = (memo ?? "").trimEnd();
  return before ? `${before}\n${line}` : line;
}
