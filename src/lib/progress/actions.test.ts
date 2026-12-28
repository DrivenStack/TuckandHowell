import { describe, expect, it } from "vitest";
import { apply, parseAction, type Action, type Actor, type Result } from "./actions";
import { seedBoard } from "./seed";
import type { Board } from "./types";

const team: Actor = { id: null, name: "Bilal", can: (p) => p === "progress.edit" };
const owner: Actor = { id: null, name: "amanda", can: (p) => p === "progress.mark_ask_done" || p === "progress.send_feedback" };

function ok(r: Result): Board {
  if (!r.ok) throw new Error(r.error);
  return r.board;
}
const run = (b: Board, a: Action, who = team) => ok(apply(b, a, who, 1_000));

describe("progress board", () => {
  it("only shows a draft once it is approved, with the reviewer's edits", () => {
    let b = run(seedBoard(), { type: "draft-add", kind: "update", jobId: "call-center", stopId: "call-center-4", text: "Built  and\nbeing checked.", detail: "", value: "", source: "#tuckandhowell-callcenter" });
    expect(b.drafts).toHaveLength(1);
    expect(b.jobs[0].stops[3].notes).toHaveLength(0);
    b = run(b, { type: "draft-approve", id: b.drafts[0].id, text: "The weekly scorecard is built and being checked.", detail: "", value: "" });
    expect(b.drafts).toHaveLength(0);
    expect(b.jobs[0].stops[3].notes.map((n) => n.text)).toEqual(["The weekly scorecard is built and being checked."]);
    expect(b.checked).toEqual({ by: "Bilal", at: 1_000 });
  });

  it("a finished line ticks the stop and lists it under Finished lately", () => {
    let b = run(seedBoard(), { type: "draft-add", kind: "finished", jobId: "call-center", stopId: "call-center-4", text: "The first weekly scorecard went live.", detail: "", value: "", source: "" });
    b = run(b, { type: "draft-approve", id: b.drafts[0].id, text: "", detail: "", value: "" });
    expect(b.jobs[0].stops[3].done).toBe(true);
    expect(b.finished[0].text).toBe("The first weekly scorecard went live.");
    expect(b.jobs[0].state).toBe("building");
    // The last stop done: the whole job is done
    b = run(b, { type: "draft-add", kind: "finished", jobId: "call-center", stopId: "call-center-5", text: "Each role has its own login.", detail: "", value: "", source: "" });
    b = run(b, { type: "draft-approve", id: b.drafts[0].id, text: "", detail: "", value: "" });
    expect(b.jobs[0].state).toBe("done");
  });

  it("asks and gaps go live on approval; the Super Admin ticks asks done", () => {
    let b = run(seedBoard(), { type: "draft-add", kind: "ask", jobId: null, stopId: null, text: "Pick a day for our call", detail: "So you always know when we talk.", value: "", source: "" });
    b = run(b, { type: "draft-add", kind: "gap", jobId: null, stopId: null, text: "Ad spend missing", detail: "Three campaigns show $0.", value: "$6,968", source: "" });
    b = run(b, { type: "draft-approve", id: b.drafts[0].id, text: "", detail: "", value: "" });
    b = run(b, { type: "draft-approve", id: b.drafts[0].id, text: "", detail: "", value: "" });
    expect(b.asks[0]).toMatchObject({ title: "Pick a day for our call", doneAt: null });
    expect(b.gaps[0]).toMatchObject({ title: "Ad spend missing", value: "$6,968" });
    b = run(b, { type: "ask-done", id: b.asks[0].id, done: true }, owner);
    expect(b.asks[0]).toMatchObject({ doneAt: 1_000, doneBy: "amanda" });
  });

  it("each login can only do its own changes", () => {
    const b = seedBoard();
    expect(apply(b, { type: "job-remove", id: "call-center" }, owner).ok).toBe(false);
    expect(apply(b, { type: "feedback", jobId: "call-center", stopId: null, text: "Looks good" }, team).ok).toBe(false);
    expect(apply(b, { type: "feedback", jobId: "call-center", stopId: "call-center-4", text: "Looks good" }, owner).ok).toBe(true);
  });

  it("refuses empty or unknown input", () => {
    const b = seedBoard();
    expect(apply(b, { type: "draft-add", kind: "update", jobId: "call-center", stopId: "nope", text: "Hello there", detail: "", value: "", source: "" }, team).ok).toBe(false);
    expect(apply(b, { type: "draft-add", kind: "ask", jobId: null, stopId: null, text: "Do this", detail: "", value: "", source: "" }, team).ok).toBe(false);
    expect(apply(b, { type: "feedback", jobId: "call-center", stopId: null, text: " " }, owner).ok).toBe(false);
    expect(parseAction({ type: "drop-database" })).toBeNull();
    expect(parseAction({ type: "job-move", id: "x", dir: 5 })).toBeNull();
  });

  it("keeps the jobs and stops in order and never edits the old board", () => {
    const b = seedBoard();
    const moved = run(b, { type: "job-move", id: "marketing", dir: -1 });
    expect(moved.jobs.map((j) => j.id).slice(0, 2)).toEqual(["marketing", "call-center"]);
    expect(b.jobs[0].id).toBe("call-center");
    const added = run(b, { type: "job-add", name: "Payroll", blurb: "", state: "later", stops: ["Look", "", "Build"] });
    expect(added.jobs.at(-1)!.stops.map((s) => s.name)).toEqual(["Look", "Build"]);
    expect(apply(b, { type: "stop-remove", jobId: "call-center", stopId: "call-center-1" }, team).ok).toBe(true);
  });
});
