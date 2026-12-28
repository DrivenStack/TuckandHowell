/**
 * Every change to the Progress board, checked here: who may make it, and that the input is sane.
 * Pure (no storage), so the rules can be tested.
 *
 *   progress.mark_ask_done   tick a "Needs you" item done          (Super Admin)
 *   progress.send_feedback   send a question or comment from a job  (Super Admin)
 *   progress.edit            write drafts, approve or leave them out, keep the jobs and stops up to date (DrivenStack)
 */
import type { Board, DraftKind, JobState } from "./types";

/** Who is making the change: their app_users id (null without the database), name and permissions */
export type Actor = { id: string | null; name: string; can: (permission: string) => boolean };

export type Action =
  /* Super Admin */
  | { type: "ask-done"; id: string; done: boolean }
  | { type: "feedback"; jobId: string; stopId: string | null; text: string }
  /* DrivenStack team: drafts */
  | { type: "draft-add"; kind: DraftKind; jobId: string | null; stopId: string | null; text: string; detail: string; value: string; source: string }
  | { type: "draft-approve"; id: string; text: string; detail: string; value: string }
  | { type: "draft-leave-out"; id: string }
  /* DrivenStack team: jobs and stops */
  | { type: "job-add"; name: string; blurb: string; state: JobState; stops: string[] }
  | { type: "job-edit"; id: string; name: string; blurb: string; state: JobState }
  | { type: "job-move"; id: string; dir: -1 | 1 }
  | { type: "job-remove"; id: string }
  | { type: "stop-add"; jobId: string; name: string }
  | { type: "stop-edit"; jobId: string; stopId: string; name: string; done: boolean }
  | { type: "stop-move"; jobId: string; stopId: string; dir: -1 | 1 }
  | { type: "stop-remove"; jobId: string; stopId: string }
  | { type: "note-remove"; jobId: string; stopId: string; noteId: string }
  /* DrivenStack team: what is live */
  | { type: "live-remove"; list: "asks" | "finished" | "gaps"; id: string }
  | { type: "feedback-answered"; id: string; answered: boolean };

export type Result = { ok: true; board: Board } | { ok: false; error: string };

/** The permission each change needs */
export const needs = (type: Action["type"]) => (type === "ask-done" ? "progress.mark_ask_done" : type === "feedback" ? "progress.send_feedback" : "progress.edit");
export const JOB_STATES: JobState[] = ["building", "planning", "later", "done"];
const KINDS: DraftKind[] = ["update", "finished", "ask", "gap"];

/** Limits that keep the board small and the page readable */
export const LIMITS = { name: 60, line: 300, detail: 400, value: 40, source: 80, feedback: 1000, jobs: 20, stops: 12, drafts: 200, notes: 30, finished: 40, gaps: 20, asks: 20, feedbackKept: 300 };

/** One line of text: no control characters, single spaces, trimmed, cut to length */
export function clean(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** A longer message: keeps line breaks (at most two in a row) */
function cleanMessage(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

/** New ids are UUIDs, the same as the database keys */
const newId = () => globalThis.crypto.randomUUID();
const str = (v: unknown) => (typeof v === "string" ? v : "");
const dir = (v: unknown): -1 | 1 | null => (v === -1 || v === 1 ? v : null);

/** Read an action from a request body, or null when it is not one we know */
export function parseAction(body: unknown): Action | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const id = str(b.id);
  switch (b.type) {
    case "ask-done":
      return typeof b.done === "boolean" ? { type: "ask-done", id, done: b.done } : null;
    case "feedback":
      return { type: "feedback", jobId: str(b.jobId), stopId: b.stopId ? str(b.stopId) : null, text: str(b.text) };
    case "draft-add":
      return KINDS.includes(b.kind as DraftKind)
        ? { type: "draft-add", kind: b.kind as DraftKind, jobId: b.jobId ? str(b.jobId) : null, stopId: b.stopId ? str(b.stopId) : null, text: str(b.text), detail: str(b.detail), value: str(b.value), source: str(b.source) }
        : null;
    case "draft-approve":
      return { type: "draft-approve", id, text: str(b.text), detail: str(b.detail), value: str(b.value) };
    case "draft-leave-out":
      return { type: "draft-leave-out", id };
    case "job-add":
      return JOB_STATES.includes(b.state as JobState) && Array.isArray(b.stops)
        ? { type: "job-add", name: str(b.name), blurb: str(b.blurb), state: b.state as JobState, stops: b.stops.map(str) }
        : null;
    case "job-edit":
      return JOB_STATES.includes(b.state as JobState) ? { type: "job-edit", id, name: str(b.name), blurb: str(b.blurb), state: b.state as JobState } : null;
    case "job-move":
      return dir(b.dir) ? { type: "job-move", id, dir: dir(b.dir)! } : null;
    case "job-remove":
      return { type: "job-remove", id };
    case "stop-add":
      return { type: "stop-add", jobId: str(b.jobId), name: str(b.name) };
    case "stop-edit":
      return typeof b.done === "boolean" ? { type: "stop-edit", jobId: str(b.jobId), stopId: str(b.stopId), name: str(b.name), done: b.done } : null;
    case "stop-move":
      return dir(b.dir) ? { type: "stop-move", jobId: str(b.jobId), stopId: str(b.stopId), dir: dir(b.dir)! } : null;
    case "stop-remove":
      return { type: "stop-remove", jobId: str(b.jobId), stopId: str(b.stopId) };
    case "note-remove":
      return { type: "note-remove", jobId: str(b.jobId), stopId: str(b.stopId), noteId: str(b.noteId) };
    case "live-remove":
      return b.list === "asks" || b.list === "finished" || b.list === "gaps" ? { type: "live-remove", list: b.list, id } : null;
    case "feedback-answered":
      return typeof b.answered === "boolean" ? { type: "feedback-answered", id, answered: b.answered } : null;
    default:
      return null;
  }
}

const fail = (error: string): Result => ({ ok: false, error });

function move<T>(list: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** A job with every stop done is done */
function settle(board: Board): Board {
  return { ...board, jobs: board.jobs.map((j) => (j.stops.length && j.stops.every((s) => s.done) ? { ...j, state: "done" } : j)) };
}

/** Apply one change. Returns the new board (the old one is not changed) or why it was refused. */
export function apply(board: Board, action: Action, actor: Actor, now = Date.now()): Result {
  if (!actor.can(needs(action.type))) return fail("This login cannot do that.");
  const b: Board = structuredClone(board);
  const job = (id: string) => b.jobs.find((j) => j.id === id);

  switch (action.type) {
    case "ask-done": {
      const ask = b.asks.find((a) => a.id === action.id);
      if (!ask) return fail("That item is no longer on the list.");
      ask.doneAt = action.done ? now : null;
      ask.doneBy = action.done ? actor.name : null;
      return { ok: true, board: b };
    }
    case "feedback": {
      const j = job(action.jobId);
      if (!j) return fail("That job is no longer on the board.");
      const text = cleanMessage(action.text, LIMITS.feedback);
      if (text.length < 2) return fail("Type a question or comment first.");
      const stopId = action.stopId && j.stops.some((s) => s.id === action.stopId) ? action.stopId : null;
      b.feedback = [{ id: newId(), jobId: j.id, stopId, text, by: actor.name, at: now, answeredAt: null, answeredBy: null }, ...b.feedback].slice(0, LIMITS.feedbackKept);
      return { ok: true, board: b };
    }

    case "draft-add": {
      const text = clean(action.text, LIMITS.line);
      if (text.length < 3) return fail("Write the line first.");
      if (b.drafts.length >= LIMITS.drafts) return fail("Too many drafts waiting. Approve or leave some out first.");
      let jobId: string | null = null;
      let stopId: string | null = null;
      if (action.kind === "update" || action.kind === "finished") {
        const j = job(action.jobId ?? "");
        const s = j?.stops.find((x) => x.id === action.stopId);
        if (!j || !s) return fail("Pick the job and stop this line is about.");
        jobId = j.id;
        stopId = s.id;
      }
      const detail = clean(action.detail, LIMITS.detail);
      if (action.kind === "ask" && !detail) return fail("Say why it matters, in one line.");
      b.drafts.push({ id: newId(), kind: action.kind, jobId, stopId, text, detail: action.kind === "ask" || action.kind === "gap" ? detail : "", value: action.kind === "gap" ? clean(action.value, LIMITS.value) : "", source: clean(action.source, LIMITS.source), by: actor.name, at: now });
      return { ok: true, board: b };
    }
    case "draft-leave-out": {
      if (!b.drafts.some((d) => d.id === action.id)) return fail("That draft is gone. Someone may have handled it already.");
      b.drafts = b.drafts.filter((d) => d.id !== action.id);
      return { ok: true, board: b };
    }
    case "draft-approve": {
      const d = b.drafts.find((x) => x.id === action.id);
      if (!d) return fail("That draft is gone. Someone may have handled it already.");
      // The reviewer may have edited the line before approving
      const text = clean(action.text, LIMITS.line) || d.text;
      const detail = clean(action.detail, LIMITS.detail) || d.detail;
      const value = clean(action.value, LIMITS.value) || d.value;
      if (d.kind === "update" || d.kind === "finished") {
        const j = job(d.jobId ?? "");
        const s = j?.stops.find((x) => x.id === d.stopId);
        if (!j || !s) return fail("The job or stop for this line was removed. Leave it out.");
        s.notes = [...s.notes, { id: newId(), text, at: now, by: actor.name }].slice(-LIMITS.notes);
        if (d.kind === "finished") {
          s.done = true;
          b.finished = [{ id: newId(), text, at: now }, ...b.finished].slice(0, LIMITS.finished);
        }
      } else if (d.kind === "ask") {
        if (b.asks.filter((a) => !a.doneAt).length >= LIMITS.asks) return fail("Too many open asks. Remove some first.");
        b.asks.push({ id: newId(), title: text, why: detail, at: now, doneAt: null, doneBy: null });
      } else {
        if (b.gaps.length >= LIMITS.gaps) return fail("Too many gaps listed. Remove some first.");
        b.gaps.push({ id: newId(), title: text, detail, value, at: now });
      }
      b.drafts = b.drafts.filter((x) => x.id !== d.id);
      b.checked = { by: actor.name, at: now };
      return { ok: true, board: settle(b) };
    }

    case "job-add": {
      const name = clean(action.name, LIMITS.name);
      const stops = action.stops.map((s) => clean(s, LIMITS.name)).filter(Boolean);
      if (!name) return fail("Give the job a name.");
      if (!stops.length) return fail("Add at least one stop.");
      if (stops.length > LIMITS.stops) return fail(`At most ${LIMITS.stops} stops.`);
      if (b.jobs.length >= LIMITS.jobs) return fail(`At most ${LIMITS.jobs} jobs.`);
      const id = newId();
      b.jobs.push({ id, name, blurb: clean(action.blurb, LIMITS.line), state: action.state, stops: stops.map((s) => ({ id: newId(), name: s, done: false, notes: [] })) });
      return { ok: true, board: b };
    }
    case "job-edit": {
      const j = job(action.id);
      const name = clean(action.name, LIMITS.name);
      if (!j) return fail("That job is no longer on the board.");
      if (!name) return fail("Give the job a name.");
      j.name = name;
      j.blurb = clean(action.blurb, LIMITS.line);
      j.state = action.state;
      return { ok: true, board: b };
    }
    case "job-move":
      b.jobs = move(b.jobs, b.jobs.findIndex((j) => j.id === action.id), action.dir);
      return { ok: true, board: b };
    case "job-remove": {
      if (!job(action.id)) return fail("That job is no longer on the board.");
      b.jobs = b.jobs.filter((j) => j.id !== action.id);
      b.drafts = b.drafts.filter((d) => d.jobId !== action.id);
      return { ok: true, board: b };
    }
    case "stop-add": {
      const j = job(action.jobId);
      const name = clean(action.name, LIMITS.name);
      if (!j) return fail("That job is no longer on the board.");
      if (!name) return fail("Give the stop a name.");
      if (j.stops.length >= LIMITS.stops) return fail(`At most ${LIMITS.stops} stops.`);
      j.stops.push({ id: newId(), name, done: false, notes: [] });
      if (j.state === "done") j.state = "building";
      return { ok: true, board: b };
    }
    case "stop-edit": {
      const s = job(action.jobId)?.stops.find((x) => x.id === action.stopId);
      const name = clean(action.name, LIMITS.name);
      if (!s) return fail("That stop is no longer on the board.");
      if (!name) return fail("Give the stop a name.");
      s.name = name;
      s.done = action.done;
      const j = job(action.jobId)!;
      if (!action.done && j.state === "done") j.state = "building";
      return { ok: true, board: settle(b) };
    }
    case "stop-move": {
      const j = job(action.jobId);
      if (!j) return fail("That job is no longer on the board.");
      j.stops = move(j.stops, j.stops.findIndex((s) => s.id === action.stopId), action.dir);
      return { ok: true, board: b };
    }
    case "stop-remove": {
      const j = job(action.jobId);
      if (!j?.stops.some((s) => s.id === action.stopId)) return fail("That stop is no longer on the board.");
      if (j.stops.length === 1) return fail("A job needs at least one stop.");
      j.stops = j.stops.filter((s) => s.id !== action.stopId);
      b.drafts = b.drafts.filter((d) => d.stopId !== action.stopId);
      return { ok: true, board: settle(b) };
    }
    case "note-remove": {
      const s = job(action.jobId)?.stops.find((x) => x.id === action.stopId);
      if (!s?.notes.some((n) => n.id === action.noteId)) return fail("That line is already gone.");
      s.notes = s.notes.filter((n) => n.id !== action.noteId);
      return { ok: true, board: b };
    }
    case "live-remove": {
      const list = b[action.list] as { id: string }[];
      if (!list.some((x) => x.id === action.id)) return fail("That item is already gone.");
      (b[action.list] as { id: string }[]) = list.filter((x) => x.id !== action.id);
      return { ok: true, board: b };
    }
    case "feedback-answered": {
      const f = b.feedback.find((x) => x.id === action.id);
      if (!f) return fail("That message is gone.");
      f.answeredAt = action.answered ? now : null;
      f.answeredBy = action.answered ? actor.name : null;
      return { ok: true, board: b };
    }
  }
}
