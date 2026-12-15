import { describe, expect, it } from "vitest";
import { nyTime } from "@/lib/time";
import { addMark, noteProblem, readMark, stripMarks } from "./done-note";
import { buildCallbackRows, callNote, type LiveCall } from "./live";

const T0 = nyTime(2026, 12, 15, 10, 27);
const MIN = 60_000;
const done = { kind: "done" as const, at: T0 + 13 * MIN, by: "lindsey", note: "Spoke by text (no service needed): all good" };

const call = (over: Partial<LiveCall>): LiveCall => ({
  id: 1,
  at: T0,
  direction: "inbound",
  callType: "Abandoned",
  durationSec: 30,
  from: "8645550101",
  to: "8645559999",
  agentName: null,
  customerName: null,
  voicemail: false,
  active: true,
  callbackTag: false,
  ...over,
});
const build = (...calls: LiveCall[]) => buildCallbackRows(calls, T0 - MIN, T0 + MIN);
const outbound = (at: number) => call({ id: 2, at, direction: "outbound", callType: null, to: "8645550101", agentName: "Small, Lexa" });

describe("done notes in the call memo", () => {
  it("writes one readable line and reads it back", () => {
    const memo = addMark(null, done);
    expect(memo).toBe("Call back done (12/15/2026 10:40 am, lindsey): Spoke by text (no service needed): all good");
    expect(readMark(memo)).toEqual(done);
  });

  it("keeps the memo that was already there", () => {
    const memo = addMark("-Wants a quote\nLeft gate code", done);
    expect(memo.startsWith("-Wants a quote\nLeft gate code\n")).toBe(true);
    expect(stripMarks(memo).trim()).toBe("-Wants a quote\nLeft gate code");
    expect(callNote({ memo })).toBe("Wants a quote Left gate code");
  });

  it("the last mark wins, even if ServiceTitan joins the lines, and later notes are kept", () => {
    const reopened = addMark(addMark("Hi", done), { kind: "reopened", at: T0 + 20 * MIN, by: "lindsey", note: "" });
    expect(readMark(reopened)?.kind).toBe("reopened");
    expect(readMark(reopened.replace(/\n/g, " "))?.kind).toBe("reopened");
    const again = addMark(reopened, { ...done, at: T0 + 30 * MIN, note: "Emailed" });
    expect(readMark(again.replace(/\n/g, " "))).toMatchObject({ kind: "done", note: "Emailed" });
    expect(callNote({ memo: `${again}\nCSR added this` })).toBe("Hi CSR added this");
  });

  it("works at noon and midnight, and ignores ordinary memos", () => {
    for (const at of [nyTime(2026, 12, 15, 0, 5), nyTime(2026, 12, 15, 12, 5), nyTime(2026, 7, 1, 23, 59)]) expect(readMark(addMark("", { ...done, at }))?.at).toBe(at);
    expect(readMark("Call back done")).toBeNull();
    expect(readMark(null)).toBeNull();
  });

  it("needs a real reason", () => {
    expect(noteProblem("   ")).not.toBeNull();
    expect(noteProblem("x".repeat(201))).not.toBeNull();
    expect(noteProblem("Left voicemail")).toBeNull();
  });
});

describe("call backs marked by hand", () => {
  it("a marked call is done, with its reason", () => {
    const [r] = build(call({ memo: addMark(null, done) }));
    expect(r).toMatchObject({ done: true, doneBy: "hand", handDone: { note: done.note, by: "lindsey" }, note: null });
  });

  it("a real call back still counts as ours", () => {
    expect(build(call({ memo: addMark(null, done) }), outbound(T0 + 5 * MIN))[0].doneBy).toBe("us");
  });

  it("put back on the list: open again until someone calls after that", () => {
    const memo = addMark(null, { kind: "reopened", at: T0 + 30 * MIN, by: "lindsey", note: "" });
    const before = outbound(T0 + 5 * MIN);
    expect(build(call({ memo }), before)[0]).toMatchObject({ done: false, attempts: 1 });
    expect(build(call({ memo }), before, { ...outbound(T0 + 60 * MIN), id: 3 })[0]).toMatchObject({ done: true, doneBy: "us", attempts: 2 });
  });
});
