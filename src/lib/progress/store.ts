/**
 * Where the Progress board is saved. Server only.
 *
 * Supabase tables (progress_jobs, progress_stops, progress_notes, progress_asks, progress_finished,
 * progress_gaps, progress_drafts, progress_feedback). A change is worked out on the whole board by
 * the rules in actions.ts, then only the rows it touched are written. Nothing is thrown away:
 * reviewed drafts keep their status (approved / left out), and items taken off the page keep a
 * removed_at date.
 *
 * Without Supabase the board lives in the server's memory (lost on restart; the Review page says so).
 */
import { getAccess } from "@/lib/auth/access";
import { audit } from "@/lib/auth/audit";
import { db, DbError, dbEnabled, inList } from "@/lib/db/supabase";
import { apply, type Action, type Actor, type Result } from "./actions";
import { seedBoard } from "./seed";
import type { Board, Draft, DraftKind, JobState } from "./types";

export { DbError as StorageError };
export const storageKind = (): "supabase" | "memory" => (dbEnabled() ? "supabase" : "memory");

/* ---------------- Memory (no database) ---------------- */

const g = globalThis as unknown as { __progressBoard?: Board };

/* ---------------- Reading ---------------- */

interface JobRow { id: string; name: string; blurb: string; state: JobState; sort_order: number }
interface StopRow { id: string; job_id: string; name: string; sort_order: number; done: boolean }
interface NoteRow { id: string; stop_id: string; text: string; approved_by: string | null; created_at: string }
interface AskRow { id: string; title: string; why: string; created_at: string; done_at: string | null; done_by: string | null }
interface FinishedRow { id: string; text: string; created_at: string }
interface GapRow { id: string; title: string; detail: string; value: string; created_at: string }
interface DraftRow { id: string; kind: DraftKind; job_id: string | null; stop_id: string | null; text: string; detail: string; value: string; source: string; created_by: string | null; created_at: string }
interface FeedbackRow { id: string; job_id: string; stop_id: string | null; text: string; created_by: string | null; created_at: string; answered_by: string | null; answered_at: string | null }

const ms = (iso: string | null) => (iso ? Date.parse(iso) : null);

/** Fixed ids for the starting jobs, so two first visits at once cannot add them twice */
const seedId = (group: 0 | 1, n: number) => `00000000-0000-4000-800${group}-${String(n).padStart(12, "0")}`;

async function seedDb() {
  const b = seedBoard();
  const jobs = b.jobs.map((j, i) => ({ id: seedId(0, i + 1), name: j.name, blurb: j.blurb, state: j.state, sort_order: i }));
  const stops = b.jobs.flatMap((j, i) => j.stops.map((s, k) => ({ id: seedId(1, (i + 1) * 100 + k + 1), job_id: seedId(0, i + 1), name: s.name, sort_order: k, done: s.done, done_at: s.done ? new Date().toISOString() : null })));
  const ignore = "resolution=ignore-duplicates,return=minimal";
  await db("POST", "progress_jobs", {}, jobs, ignore);
  await db("POST", "progress_stops", {}, stops, ignore);
}

async function readDb(seeded = false): Promise<Board> {
  const [jobs, stops, notes, asks, finished, gaps, drafts, feedback, last, access] = await Promise.all([
    db<JobRow[]>("GET", "progress_jobs", { select: "id,name,blurb,state,sort_order", order: "sort_order.asc,created_at.asc" }),
    db<StopRow[]>("GET", "progress_stops", { select: "id,job_id,name,sort_order,done", order: "sort_order.asc,created_at.asc" }),
    db<NoteRow[]>("GET", "progress_notes", { select: "id,stop_id,text,approved_by,created_at", order: "created_at.asc" }),
    db<AskRow[]>("GET", "progress_asks", { select: "id,title,why,created_at,done_at,done_by", removed_at: "is.null", order: "created_at.asc" }),
    db<FinishedRow[]>("GET", "progress_finished", { select: "id,text,created_at", removed_at: "is.null", order: "created_at.desc", limit: 40 }),
    db<GapRow[]>("GET", "progress_gaps", { select: "id,title,detail,value,created_at", removed_at: "is.null", order: "created_at.asc" }),
    db<DraftRow[]>("GET", "progress_drafts", { select: "id,kind,job_id,stop_id,text,detail,value,source,created_by,created_at", status: "eq.pending", order: "created_at.asc" }),
    db<FeedbackRow[]>("GET", "progress_feedback", { select: "id,job_id,stop_id,text,created_by,created_at,answered_by,answered_at", order: "created_at.desc", limit: 300 }),
    db<{ reviewed_by: string | null; reviewed_at: string }[]>("GET", "progress_drafts", { select: "reviewed_by,reviewed_at", status: "eq.approved", order: "reviewed_at.desc", limit: 1 }),
    getAccess(),
  ]);
  if (!jobs.length && !seeded) {
    await seedDb();
    return readDb(true);
  }
  const name = (id: string | null) => (id ? (access.byId.get(id)?.displayName ?? "Someone") : "Someone");
  return {
    jobs: jobs.map((j) => ({
      id: j.id,
      name: j.name,
      blurb: j.blurb,
      state: j.state,
      stops: stops
        .filter((s) => s.job_id === j.id)
        .map((s) => ({ id: s.id, name: s.name, done: s.done, notes: notes.filter((n) => n.stop_id === s.id).map((n) => ({ id: n.id, text: n.text, at: ms(n.created_at)!, by: name(n.approved_by) })) })),
    })),
    asks: asks.map((a) => ({ id: a.id, title: a.title, why: a.why, at: ms(a.created_at)!, doneAt: ms(a.done_at), doneBy: a.done_at ? name(a.done_by) : null })),
    finished: finished.map((f) => ({ id: f.id, text: f.text, at: ms(f.created_at)! })),
    gaps: gaps.map((x) => ({ id: x.id, title: x.title, detail: x.detail, value: x.value, at: ms(x.created_at)! })),
    drafts: drafts.map((d) => ({ id: d.id, kind: d.kind, jobId: d.job_id, stopId: d.stop_id, text: d.text, detail: d.detail, value: d.value, source: d.source, by: name(d.created_by), at: ms(d.created_at)! })),
    feedback: feedback.map((f) => ({ id: f.id, jobId: f.job_id, stopId: f.stop_id, text: f.text, by: name(f.created_by), at: ms(f.created_at)!, answeredAt: ms(f.answered_at), answeredBy: f.answered_at ? name(f.answered_by) : null })),
    checked: last[0] ? { by: name(last[0].reviewed_by), at: ms(last[0].reviewed_at)! } : null,
  };
}

export async function getBoard(): Promise<Board> {
  if (!dbEnabled()) return (g.__progressBoard ??= seedBoard());
  return readDb();
}

/* ---------------- Writing: only what changed ---------------- */

const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
const gone = <T extends { id: string }>(before: T[], after: T[]) => {
  const keep = new Set(after.map((x) => x.id));
  return before.filter((x) => !keep.has(x.id));
};
const added = <T extends { id: string }>(before: T[], after: T[]) => {
  const had = new Set(before.map((x) => x.id));
  return after.filter((x) => !had.has(x.id));
};

async function insert(table: string, rows: object[]) {
  if (rows.length) await db("POST", table, {}, rows);
}
async function patch(table: string, id: string, values: object) {
  await db("PATCH", table, { id: `eq.${id}` }, values);
}
async function remove(table: string, ids: string[]) {
  if (ids.length) await db("DELETE", table, { id: inList(ids) });
}

async function writeDb(before: Board, after: Board, action: Action, actor: Actor) {
  const now = new Date().toISOString();
  const uid = actor.id;
  const approved = action.type === "draft-approve" ? before.drafts.find((d) => d.id === action.id) : undefined;

  type FlatStop = { id: string; jobId: string; name: string; done: boolean; sort: number };
  const flatStops = (b: Board): FlatStop[] => b.jobs.flatMap((j) => j.stops.map((s, i) => ({ id: s.id, jobId: j.id, name: s.name, done: s.done, sort: i })));
  const flatNotes = (b: Board) => b.jobs.flatMap((j) => j.stops.flatMap((s) => s.notes.map((n) => ({ ...n, stopId: s.id }))));
  const oldJobs = byId(before.jobs.map((j, i) => ({ ...j, sort: i })));
  const oldStops = byId(flatStops(before));

  // 1. New rows, parents first
  await insert("progress_jobs", added(before.jobs, after.jobs).map((j) => ({ id: j.id, name: j.name, blurb: j.blurb, state: j.state, sort_order: after.jobs.indexOf(j), created_by: uid })));
  await insert("progress_stops", added(flatStops(before), flatStops(after)).map((s) => ({ id: s.id, job_id: s.jobId, name: s.name, sort_order: s.sort, done: s.done, done_at: s.done ? now : null })));
  await insert("progress_drafts", added(before.drafts, after.drafts).map((d: Draft) => ({ id: d.id, kind: d.kind, job_id: d.jobId, stop_id: d.stopId, text: d.text, detail: d.detail, value: d.value, source: d.source, created_by: uid })));
  const draftId = approved?.id ?? null;
  await Promise.all([
    insert("progress_notes", added(flatNotes(before), flatNotes(after)).map((n) => ({ id: n.id, stop_id: n.stopId, text: n.text, approved_by: uid, draft_id: draftId }))),
    insert("progress_asks", added(before.asks, after.asks).map((a) => ({ id: a.id, title: a.title, why: a.why, draft_id: draftId }))),
    insert("progress_finished", added(before.finished, after.finished).map((f) => ({ id: f.id, text: f.text, stop_id: approved?.stopId ?? null, draft_id: draftId }))),
    insert("progress_gaps", added(before.gaps, after.gaps).map((x) => ({ id: x.id, title: x.title, detail: x.detail, value: x.value, draft_id: draftId }))),
    insert("progress_feedback", added(before.feedback, after.feedback).map((f) => ({ id: f.id, job_id: f.jobId, stop_id: f.stopId, text: f.text, created_by: uid }))),
  ]);

  // 2. Changed rows
  const updates: Promise<void>[] = [];
  after.jobs.forEach((j, i) => {
    const o = oldJobs.get(j.id);
    if (o && (o.name !== j.name || o.blurb !== j.blurb || o.state !== j.state || o.sort !== i)) updates.push(patch("progress_jobs", j.id, { name: j.name, blurb: j.blurb, state: j.state, sort_order: i, updated_at: now }));
  });
  for (const s of flatStops(after)) {
    const o = oldStops.get(s.id);
    if (o && (o.name !== s.name || o.sort !== s.sort || o.done !== s.done))
      updates.push(patch("progress_stops", s.id, { name: s.name, sort_order: s.sort, done: s.done, ...(o.done !== s.done ? { done_at: s.done ? now : null } : {}) }));
  }
  const oldAsks = byId(before.asks);
  for (const a of after.asks) {
    const o = oldAsks.get(a.id);
    if (o && !!o.doneAt !== !!a.doneAt) updates.push(patch("progress_asks", a.id, { done_at: a.doneAt ? now : null, done_by: a.doneAt ? uid : null }));
  }
  const oldFeedback = byId(before.feedback);
  for (const f of after.feedback) {
    const o = oldFeedback.get(f.id);
    if (o && !!o.answeredAt !== !!f.answeredAt) updates.push(patch("progress_feedback", f.id, { answered_at: f.answeredAt ? now : null, answered_by: f.answeredAt ? uid : null }));
  }
  // Reviewed drafts stay, with what happened to them
  for (const d of gone(before.drafts, after.drafts)) updates.push(patch("progress_drafts", d.id, { status: d.id === approved?.id ? "approved" : "left_out", reviewed_by: uid, reviewed_at: now }));
  // Taken off the page: kept, with the date
  for (const a of gone(before.asks, after.asks)) updates.push(patch("progress_asks", a.id, { removed_at: now }));
  for (const f of gone(before.finished, after.finished)) updates.push(patch("progress_finished", f.id, { removed_at: now }));
  for (const x of gone(before.gaps, after.gaps)) updates.push(patch("progress_gaps", x.id, { removed_at: now }));
  await Promise.all(updates);

  // 3. Removed jobs, stops and lines (their notes and pending drafts go with them)
  await remove("progress_notes", gone(flatNotes(before), flatNotes(after)).map((n) => n.id));
  const jobsGone = new Set(gone(before.jobs, after.jobs).map((j) => j.id));
  await remove("progress_stops", gone(flatStops(before), flatStops(after)).filter((s) => !jobsGone.has(s.jobId)).map((s) => s.id));
  await remove("progress_jobs", [...jobsGone]);
}

/** Apply one change for this person and save it. Returns the new board, or why it was refused. */
export async function updateBoard(action: Action, actor: Actor): Promise<Result> {
  if (!dbEnabled()) {
    const result = apply((g.__progressBoard ??= seedBoard()), action, actor);
    if (result.ok) g.__progressBoard = result.board;
    return result;
  }
  const before = await readDb();
  const result = apply(before, action, actor);
  if (!result.ok) return result;
  await writeDb(before, result.board, action, actor);
  const user = actor.id ? (await getAccess()).byId.get(actor.id) ?? null : null;
  await audit(user, `progress.${action.type}`, "progress", "id" in action ? action.id : null, action);
  // Read back what was saved, so the page shows the database's own dates and names
  return { ok: true, board: await readDb() };
}
