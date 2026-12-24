import { describe, expect, it } from "vitest";
import type { LiveCall } from "@/lib/callbacks/live";
import { fmtElapsed, fmtInt, fmtPct, fmtUsd, ratio } from "@/lib/format";
import { computeStats } from "@/lib/stats/compute";
import { scoreWeek, weekStart } from "@/lib/stats/scorecard";
import type { Campaign, CancelLog, Invoice, Job } from "@/lib/stats/types";
import { nyTime } from "@/lib/time";
import { buildProof, PROOF_KEY } from "./build";

const T0 = nyTime(2026, 11, 23, 10, 0);
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
let seq = 1;

const call = (over: Partial<LiveCall>): LiveCall => ({
  id: seq++,
  at: T0,
  direction: "inbound",
  callType: null,
  durationSec: 30,
  from: "8645550101",
  to: "8645550000",
  agentName: null,
  customerName: "Dana Whitfield",
  voicemail: false,
  active: true,
  callbackTag: false,
  ...over,
});

const campaigns: Campaign[] = [{ id: 7, name: "Google LSA", category: "Google", numbers: ["8645550000"] }];

const calls: LiveCall[] = [
  call({ callType: "Booked", agentName: "Small, Lexa", customerId: 1, jobId: 100 }),
  call({ from: "8645550202", callType: "Unbooked", agentName: "Small, Lexa", reason: "Price Shopping" }),
  call({ from: "8645550303", callType: "Booked", agentName: "Love, Jeff", customerId: 3 }),
  call({ from: "8645550404", callType: "Abandoned" }),
  call({ direction: "outbound", at: T0 + 12 * MIN, to: "8645550404", agentName: "Love, Jeff", durationSec: 60 }),
  call({ from: "8645550505", callType: "Abandoned", at: T0 + DAY }),
  call({ from: "8645550606", callType: "Not a lead", agentName: "Love, Jeff" }),
];
const jobs: Job[] = [
  { id: 100, number: "J100", customerId: 1, campaignId: 7, leadCallId: null, status: "Completed", createdAt: T0 + MIN },
  { id: 101, number: "J101", customerId: 3, campaignId: 7, leadCallId: null, status: "Canceled", createdAt: T0 + 2 * MIN },
];
const invoices: Invoice[] = [{ id: 900, jobId: 100, total: 450, balance: 50, date: T0 + DAY }];
const logs: CancelLog[] = [{ id: 1, jobId: 101, reasonId: 5, memo: "Went with another company", at: T0 + DAY }];
const reasons = { 5: "Customer changed mind" };

const from = T0 - 60 * MIN;
const to = T0 + 5 * DAY;
const data = { calls, jobs, invoices, campaigns, logs, reasons, syncedAt: T0 + 6 * DAY, now: T0 + 6 * DAY };
const stats = computeStats({ calls, jobs, invoices, campaigns, from, to, syncedAt: data.syncedAt });
const proof = (key: string) => buildProof(key, { page: "stats", from, to }, data)!;

describe("proof lists add up to the number on the page", () => {
  it("counts and money tiles", () => {
    expect(proof("calls-in").shown).toBe(fmtInt(stats.totals.inboundCalls));
    expect(proof("booked-calls").shown).toBe(fmtInt(stats.totals.bookedCalls));
    expect(proof("booked-calls").records.every((r) => r.callType === "Booked")).toBe(true);
    expect(proof("jobs-created").shown).toBe(fmtInt(stats.totals.jobsBooked));
    expect(proof("invoiced").shown).toBe(fmtUsd(stats.totals.invoiced));
    expect(proof("paid").shown).toBe(fmtUsd(stats.totals.paid));
    expect(proof("cb:open").shown).toBe(fmtInt(stats.outcomes.open));
  });

  it("money lists only the jobs that add to the total", () => {
    for (const k of ["invoiced", "paid", "campaign:7:invoiced", "campaign:7:paid", "funnel:money", "funnel:paid"]) {
      const field = k.endsWith("paid") ? "paid" : "invoiced";
      expect(proof(k).records.every((r) => r[field] !== null && r[field] !== 0)).toBe(true);
    }
    expect(proof("paid").records.length).toBeLessThanOrEqual(proof("invoiced").records.length);
  });

  it("shares keep every record, marking the counted ones", () => {
    const team = proof("agents:team");
    const booked = stats.agents.reduce((s, a) => s + a.booked, 0);
    const lead = stats.agents.reduce((s, a) => s + a.leadCalls, 0);
    expect(team.share).toMatchObject({ counted: booked, total: lead });
    expect(team.shown).toBe(fmtPct(ratio(booked, lead)));
    const lexa = proof("agent:Lexa Small");
    expect(lexa.records.map((r) => r.agent)).toEqual(["Lexa Small", "Lexa Small"]);
    expect(lexa.share).toMatchObject({ counted: 1, total: 2 });
  });

  it("the median wait is worked out again from the listed call backs", () => {
    expect(proof("us-median").shown).toBe(fmtElapsed(stats.usSpeed.medianMs!));
  });

  it("campaigns and the lead funnel", () => {
    const row = stats.campaigns.find((c) => c.key === "7")!;
    expect(proof("campaign:7:calls").shown).toBe(fmtInt(row.calls));
    expect(proof("campaign:7:jobs").shown).toBe(fmtInt(row.jobs));
    expect(proof("campaign:7:invoiced").shown).toBe(fmtUsd(row.invoiced));
    expect(proof("funnel:leads").shown).toBe(fmtInt(stats.funnel.leads));
    expect(proof("funnel:jobs").share?.counted).toBe(stats.funnel.jobs);
    expect(proof("funnel:money").shown).toBe(fmtUsd(stats.funnel.invoiced));
  });

  it("records carry their ServiceTitan ids", () => {
    const r = proof("booked-calls").records.find((x) => x.jobId === 100)!;
    expect(r).toMatchObject({ jobNumber: "J100", customerId: 1, agent: "Lexa Small" });
    expect(typeof r.callId).toBe("number");
  });

  it("the weekly scorecard", () => {
    const week = weekStart(T0);
    const w = scoreWeek(week, data);
    const sc = (key: string) => buildProof(key, { page: "scorecard", week }, data)!;
    expect(sc("sc:missed").shown).toBe(fmtInt(w.missed.total));
    expect(sc("sc:declined").share).toMatchObject({ counted: w.declined.total, total: w.declined.leadCalls });
    expect(sc("sc:cancel").shown).toBe(fmtPct(w.cancellations.rate!));
    expect(sc("sc:cancel-reason:Customer changed mind").records[0].detail).toContain("Went with another company");
  });

  it("refuses unknown keys", () => {
    expect(buildProof("nonsense", { page: "stats", from, to }, data)).toBeNull();
    expect(PROOF_KEY.test("sc:declined-reason:Don't Provide: Service")).toBe(true);
    expect(PROOF_KEY.test("calls-in\n")).toBe(false);
  });
});
