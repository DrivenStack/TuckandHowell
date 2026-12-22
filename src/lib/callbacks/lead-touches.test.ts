import { describe, expect, it } from "vitest";
import { nyTime } from "@/lib/time";
import { addMark, readMark } from "./done-note";
import { addTry, readTries, stripTries, triesFinished, tryProblem } from "./lead-touches";

const at = nyTime(2026, 12, 22, 10, 40);
const add = (memo: string | null, n: number, outcome: "No answer" | "Talked, still deciding" | "Declined", note = "", undo = false) =>
  addTry(memo, { n, undo, outcome, note, at: at + n * 60_000, by: "lindsey" });

describe("hot lead tries", () => {
  it("writes one readable line per try under the memo", () => {
    const memo = add("Wants a quote for a water heater", 1, "No answer", "left a voicemail");
    expect(memo).toBe("Wants a quote for a water heater\nHot lead try 1 (12/22/2026 10:41 am, lindsey): No answer - left a voicemail");
    expect(readTries(memo)).toEqual([{ n: 1, outcome: "No answer", note: "left a voicemail", at: at + 60_000, by: "lindsey" }]);
  });

  it("reads tries in order and undoes only the last one", () => {
    let memo = add(null, 1, "No answer");
    memo = add(memo, 2, "Talked, still deciding", "call after payday");
    memo = add(memo, 2, "No answer", "", true);
    expect(readTries(memo).map((t) => t.n)).toEqual([1]);
    memo = add(memo, 2, "No answer");
    memo = add(memo, 3, "No answer");
    expect(readTries(memo).map((t) => t.outcome)).toEqual(["No answer", "No answer", "No answer"]);
    expect(triesFinished(readTries(memo))).toBe(true);
  });

  it("ignores lines that skip a try", () => {
    expect(readTries("Hot lead try 2 (12/22/2026 10:41 am, lindsey): No answer")).toEqual([]);
  });

  it("finishes early when the customer declines", () => {
    const tries = readTries(add(null, 1, "Declined", "went with someone else"));
    expect(tries[0]).toMatchObject({ outcome: "Declined", note: "went with someone else" });
    expect(triesFinished(tries)).toBe(true);
    expect(tryProblem(tries, 2, false)).toMatch(/finished/);
  });

  it("only allows the next try, or unticking the last", () => {
    const tries = readTries(add(null, 1, "No answer"));
    expect(tryProblem(tries, 2, false)).toBeNull();
    expect(tryProblem(tries, 1, false)).toMatch(/already/);
    expect(tryProblem(tries, 3, false)).toMatch(/try 2 first/);
    expect(tryProblem(tries, 1, true)).toBeNull();
    expect(tryProblem(tries, 2, true)).not.toBeNull();
  });

  it("lives next to call back marks without mixing them up", () => {
    let memo = addMark("Caller wants AC checked", { kind: "done", at, by: "lindsey", note: "Spoke by text" });
    memo = add(memo, 1, "No answer");
    // ServiceTitan sometimes joins the lines
    const joined = memo.replace("\n", " ").replace("\n", " ");
    expect(readMark(joined)?.note).toBe("Spoke by text");
    expect(readTries(joined)).toHaveLength(1);
    expect(stripTries(memo)).not.toMatch(/Hot lead/);
  });
});
