import { describe, expect, it } from "vitest";
import { applyTicks, finalOutcome } from "./ticks";
import type { LeadRow, StatsData } from "./types";

const H = 3_600_000;
const lead = (callId: number, outcome: LeadRow["outcome"]): LeadRow => ({
  callId,
  at: 0,
  customerName: "Dana",
  phone: "",
  campaign: "",
  outcome,
  job: null,
  jobLink: null,
  invoiced: 0,
  paid: 0,
});

// 4 call backs: 1 open, 2 open, 3 called back by us, 4 they called us. Two bars (hour 0 and hour 1).
const data = {
  outcomes: { us: 1, customer: 1, hand: 0, open: 2 },
  callbacks: [
    { callId: 1, at: 10, outcome: "open" },
    { callId: 2, at: H + 10, outcome: "open" },
    { callId: 3, at: H + 20, outcome: "us" },
    { callId: 4, at: 20, outcome: "customer" },
  ],
  trend: {
    unit: "hour",
    points: [
      { start: 0, label: "12 am", us: 0, hand: 0, customer: 1, open: 1 },
      { start: H, label: "1 am", us: 1, hand: 0, customer: 0, open: 1 },
    ],
  },
  leads: [lead(1, "Still open"), lead(3, "We called back"), lead(9, "Answered")],
  funnel: { leads: 3, reached: 2, jobs: 0, invoicedJobs: 0, invoiced: 0, paid: 0 },
} as unknown as StatsData;

describe("Done ticks on Stats", () => {
  it("follows the Callbacks page: a tick beats the data", () => {
    expect(finalOutcome(1, "open", { 1: true })).toBe("hand");
    expect(finalOutcome(1, "open", { 1: false })).toBe("open");
    expect(finalOutcome(3, "us", { 3: false })).toBe("open");
    expect(finalOutcome(3, "us", { 3: true })).toBe("us");
    expect(finalOutcome(3, "us", {})).toBe("us");
  });

  it("no ticks: the numbers stay as they are", () => {
    expect(applyTicks(data, {})).toBe(data);
  });

  it("moves ticked open call backs to Done by hand, everywhere on the page", () => {
    const s = applyTicks(data, { 1: true, 2: true });
    expect(s.outcomes).toEqual({ us: 1, customer: 1, hand: 2, open: 0 });
    expect(s.trend.points.map((p) => [p.us, p.hand, p.customer, p.open])).toEqual([
      [0, 1, 1, 0],
      [1, 1, 0, 0],
    ]);
    expect(s.leads[0].outcome).toBe("Done by hand");
    expect(s.funnel.reached).toBe(3);
  });

  it("an unticked call back counts as open again", () => {
    const s = applyTicks(data, { 3: false });
    expect(s.outcomes).toEqual({ us: 0, customer: 1, hand: 0, open: 3 });
    expect(s.leads[1].outcome).toBe("Still open");
    expect(s.funnel.reached).toBe(1);
  });

  it("ticks for calls outside the range change nothing", () => {
    expect(applyTicks(data, { 999: true }).outcomes).toEqual(data.outcomes);
  });
});
