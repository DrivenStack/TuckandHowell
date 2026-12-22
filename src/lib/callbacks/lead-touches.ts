/**
 * Hot lead follow-up tries, kept in the lead call's Call Memo in ServiceTitan. Pure functions.
 *
 * Each hot lead gets up to 3 tries. Ticking a try adds one line to the memo:
 *   Hot lead try 1 (12/22/2026 10:40 am, lindsey): No answer - left a voicemail
 * Unticking the last try adds:
 *   Hot lead try 1 undone (12/22/2026 10:45 am, lindsey)
 * The lines are read in order, so every device (and anyone looking at the call in ServiceTitan)
 * sees the same tries. A lead is finished after 3 tries, or sooner when the customer declines.
 */
import { addLine, cleanNote, LINE_END, NOTE_MAX, stamp, STAMP, stampTime } from "./done-note";

export const MAX_TRIES = 3;

export const TRY_OUTCOMES = ["No answer", "Talked, still deciding", "Declined"] as const;
export type TryOutcome = (typeof TRY_OUTCOMES)[number];

export interface LeadTry {
  n: number;
  outcome: TryOutcome;
  at: number;
  by: string;
  note: string;
}

const TRY = new RegExp(String.raw`Hot lead try ([1-9])( undone)? ${STAMP}(?:: (.*?))?${LINE_END}`, "gi");

const outcomeOf = (text: string): { outcome: TryOutcome; note: string } => {
  const t = text.trim();
  for (const o of TRY_OUTCOMES) {
    if (t.toLowerCase() === o.toLowerCase()) return { outcome: o, note: "" };
    if (t.toLowerCase().startsWith(`${o.toLowerCase()} - `)) return { outcome: o, note: t.slice(o.length + 3).trim() };
  }
  // Someone edited the line in ServiceTitan: keep what they wrote as the note
  return { outcome: "No answer", note: t };
};

/** The tries saved in a memo, oldest first. Out-of-order lines are ignored. */
export function readTries(memo: string | null | undefined): LeadTry[] {
  const tries: LeadTry[] = [];
  for (const m of (memo ?? "").matchAll(TRY)) {
    const [, n, undone, month, day, year, hour, minute, half, by, text] = m;
    const num = Number(n);
    if (undone) {
      if (num === tries.length) tries.pop();
      continue;
    }
    if (num !== tries.length + 1 || num > MAX_TRIES) continue;
    tries.push({ n: num, ...outcomeOf(text ?? ""), at: stampTime(month, day, year, hour, minute, half), by: by.trim() });
  }
  return tries;
}

/** All tries used, or the customer said no: nothing more to do */
export const triesFinished = (tries: LeadTry[]) => tries.length >= MAX_TRIES || tries.some((t) => t.outcome === "Declined");

/** The memo without our try lines */
export const stripTries = (memo: string) => memo.replace(TRY, "");

/** Why a try cannot be saved, or null when it is fine */
export function tryProblem(tries: LeadTry[], n: number, undo: boolean): string | null {
  if (undo) return n === tries.length && n > 0 ? null : "Only the last try can be unticked. Reload to see the latest.";
  if (n !== tries.length + 1) return n <= tries.length ? `Try ${n} is already saved.` : `Save try ${tries.length + 1} first.`;
  if (triesFinished(tries)) return "This lead is already finished.";
  return null;
}

/** The memo with a try (or the undo of the last try) added */
export function addTry(memo: string | null | undefined, t: { n: number; undo: boolean; outcome: TryOutcome; note: string; at: number; by: string }): string {
  const note = cleanNote(t.note).slice(0, NOTE_MAX);
  const text = t.undo ? "" : `: ${t.outcome}${note ? ` - ${note}` : ""}`;
  return addLine(memo, `Hot lead try ${t.n}${t.undo ? " undone" : ""} ${stamp(t.at, t.by)}${text}`);
}
