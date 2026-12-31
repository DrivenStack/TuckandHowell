import { describe, expect, it } from "vitest";
import { addTry } from "@/lib/callbacks/lead-touches";
import type { LiveCall } from "@/lib/callbacks/live";
import { nyTime } from "@/lib/time";
import { buildScorecard, NO_REASON, weekStart } from "./scorecard";
import type { CancelLog, Job } from "./types";

// Monday, December 14, 2026
const MON = nyTime(2026, 12, 14);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
let seq = 1;

const call = (over: Partial<LiveCall>): LiveCall => ({
  id: seq++,
  at: MON + 10 * HOUR,
  direction: "inbound",
  callType: "Booked",
  durationSec: 120,
  from: `864555${String(seq).padStart(4, "0")}`,
  to: "8645559999",
  agentName: "Small, Lexa",
  customerName: "Dana Whitfield",
  voicemail: false,
  active: true,
  callbackTag: false,
  ...over,
});
const job = (over: Partial<Job>): Job => ({ id: seq++, number: String(seq), customerId: null, campaignId: null, leadCallId: null, status: "Completed", createdAt: MON + 9 * HOUR, ...over });

describe("weekly scorecard", () => {
  it("weeks start on Monday in New York", () => {
    expect(weekStart(nyTime(2026, 12, 20, 23, 30))).toBe(MON);
    expect(weekStart(MON)).toBe(MON);
    expect(weekStart(MON - 1)).toBe(nyTime(2026, 12, 7));
  });

  it("counts missed, declined and canceled for the week and the week before", () => {
    const missedOpen = call({ callType: "Abandoned", agentName: null });
    const missedCalledBack = call({ callType: null, agentName: null, from: "8645550001" });
    const ourCallBack = call({ direction: "outbound", to: "8645550001", from: "8645559999", at: MON + 11 * HOUR, callType: null });
    const lead = call({ callType: "Unbooked", reason: "Price Shopping", memo: addTry("Wants a quote", { n: 1, undo: false, outcome: "Declined", note: "", at: MON + 2 * DAY, by: "lindsey" }) });
    const calls = [
      missedOpen,
      missedCalledBack,
      ourCallBack,
      lead,
      call({ callType: "Unbooked" }),
      call({}),
      call({ callType: "NotLead", agentName: null }),
      // Last week
      call({ at: MON - 2 * DAY, callType: "Unbooked", reason: "Price Shopping" }),
    ];
    const canceled = job({ status: "Canceled" });
    const noLog = job({ status: "Canceled", createdAt: MON + 3 * DAY });
    const jobs = [canceled, noLog, job({}), job({}), job({ status: "Canceled", createdAt: MON - DAY })];
    const logs: CancelLog[] = [
      { id: 1, jobId: canceled.id, reasonId: 1168, memo: "Booked twice", at: MON + DAY },
      { id: 2, jobId: canceled.id, reasonId: 1165, memo: "Fixed itself", at: MON + 2 * DAY },
    ];
    const s = buildScorecard(MON, { calls, jobs, logs, reasons: { 1165: "Problem fixed itself", 1168: "Duplicate entry" }, now: MON + 4 * DAY, syncedAt: 0 });

    expect(s.week).toMatchObject({ label: "Dec 14 – Dec 20", partial: true });
    expect(s.week.missed).toMatchObject({ total: 2, abandoned: 1, missed: 1, stillOpen: 1 });
    expect(s.week.missed.medianReturnMs).toBe(HOUR);
    expect(s.week.declined).toEqual({ total: 2, leadCalls: 3, reasons: [{ name: "No reason given", count: 1 }, { name: "Price Shopping", count: 1 }], onFollowUp: 1 });
    expect(s.week.cancellations).toMatchObject({ jobs: 4, canceled: 2, rate: 0.5 });
    // The latest log wins; a canceled job with no log still counts
    expect(s.week.cancellations.reasons).toEqual([
      { name: NO_REASON, count: 1 },
      { name: "Problem fixed itself", count: 1 },
    ]);
    expect(s.week.cancellations.list.find((j) => j.jobId === canceled.id)).toMatchObject({ reason: "Problem fixed itself", memo: "Fixed itself" });

    expect(s.prev).toMatchObject({ label: "Dec 7 – Dec 13", partial: false });
    expect(s.prev.declined.total).toBe(1);
    expect(s.prev.cancellations).toMatchObject({ jobs: 1, canceled: 1, rate: 1 });
  });

  it("Cohort View: cancellation rate of the jobs from the week's calls, even when created or canceled later", () => {
    const c1 = call({ customerId: 1 });
    const c2 = call({ customerId: 2, callType: "Unbooked", at: MON + 6 * DAY + 20 * HOUR });
    const linked = job({ leadCallId: c1.id, status: "Canceled" });
    const nextWeek = job({ customerId: 2, createdAt: MON + 7 * DAY + 10 * HOUR }); // inferred, after the week
    const walkIn = job({ customerId: 9 }); // no call: left out of the cohort
    const logs: CancelLog[] = [{ id: 1, jobId: linked.id, at: MON + 9 * DAY, reasonId: 5, memo: null }] as CancelLog[];
    const d = { calls: [c1, c2], jobs: [linked, nextWeek, walkIn], logs, reasons: { 5: "Price" }, now: MON + 10 * DAY, syncedAt: 0 };
    expect(buildScorecard(MON, d).week.cancellations).toMatchObject({ jobs: 2, canceled: 1 });
    const s = buildScorecard(MON, { ...d, cohort: true });
    expect(s.cohort).toBe(true);
    expect(s.week.cancellations).toMatchObject({ jobs: 2, canceled: 1, rate: 0.5, reasons: [{ name: "Price", count: 1 }] });
    expect(s.week.cancellations.list.map((j) => j.jobId)).toEqual([linked.id]);
  });
});
