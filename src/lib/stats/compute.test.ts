import { describe, expect, it } from "vitest";
import type { LiveCall } from "@/lib/callbacks/live";
import { nyTime } from "@/lib/time";
import { computeStats, personName, words } from "./compute";
import type { Campaign, Invoice, Job } from "./types";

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

const job = (over: Partial<Job>): Job => ({
  id: seq++,
  number: "J1",
  customerId: null,
  campaignId: null,
  leadCallId: null,
  status: "Completed",
  createdAt: T0,
  ...over,
});

const campaigns: Campaign[] = [
  { id: 7, name: "Google LSA", category: "Google", numbers: ["8645550000"] },
  { id: 8, name: "Direct Mail", category: null, numbers: ["8645551111"] },
];

const run = (calls: LiveCall[], jobs: Job[] = [], invoices: Invoice[] = []) =>
  computeStats({ calls, jobs, invoices, campaigns, from: T0 - 60 * MIN, to: T0 + 5 * DAY, syncedAt: T0 });

describe("call back outcomes", () => {
  it("counts we called back, they called us, and done by hand and still open, with how long each took", () => {
    const s = run([
      call({ callType: "Abandoned" }),
      call({ direction: "outbound", at: T0 + 10 * MIN, to: "8645550101", agentName: "Small, Lexa", durationSec: 60 }),
      call({ from: "8645550202", callType: "Abandoned" }),
      call({ from: "8645550202", at: T0 + 2 * 60 * MIN, agentName: "Padgett, Mikala", callType: "Unbooked" }),
      call({ from: "8645550303", callType: "Abandoned" }),
      call({ from: "8645550404", callType: "Abandoned", memo: "Call back done (11/23/2026 11:00 am, lindsey): Emailed them" }),
    ]);
    expect(s.outcomes).toEqual({ us: 1, customer: 1, hand: 1, open: 1 });
    expect(s.trend.points.reduce((n, p) => n + p.open, 0)).toBe(1);
    expect(s.leads.filter((l) => l.outcome === "Done by hand")).toHaveLength(1);
    expect(s.usSpeed.medianMs).toBe(10 * MIN);
    expect(s.usSpeed.buckets.find((b) => b.id === "15m")?.count).toBe(1);
    expect(s.customerSpeed.medianMs).toBe(2 * 60 * MIN);
  });
});

describe("call back time vs booking", () => {
  it("a call back followed by a booking within 3 days counts as booked, in its time group", () => {
    const s = run(
      [
        call({ callType: "Abandoned", customerId: 11 }),
        call({ direction: "outbound", at: T0 + 3 * MIN, to: "8645550101", agentName: "Small, Lexa", durationSec: 90 }),
        call({ from: "8645550202", callType: "Abandoned", customerId: 12 }),
        call({ direction: "outbound", at: T0 + 5 * 60 * MIN, to: "8645550202", agentName: "Small, Lexa", durationSec: 90 }),
      ],
      [job({ customerId: 11, createdAt: T0 + 20 * MIN })],
    );
    const fast = s.speedVsBooking.find((b) => b.id === "5m")!;
    const slow = s.speedVsBooking.find((b) => b.id === "slow")!;
    expect([fast.calls, fast.booked, fast.rate]).toEqual([1, 1, 1]);
    expect([slow.calls, slow.booked, slow.rate]).toEqual([1, 0, 0]);
  });
});

describe("campaigns", () => {
  it("uses the call's campaign, else the tracking number dialed; counts conversion and jobs", () => {
    const s = run(
      [
        call({ campaignId: 8, campaignName: "Direct Mail", to: "8645559999", callType: "Booked", agentName: "Small, Lexa" }),
        call({ callType: "Unbooked", agentName: "Small, Lexa" }),
        call({ callType: "Booked", agentName: "Small, Lexa" }),
        call({ to: "8640000000", callType: "NotLead" }),
      ],
      [job({ campaignId: 7, id: 500 }), job({ campaignId: 7, id: 501 })],
      [{ id: 1, jobId: 500, total: 1000, balance: 250, date: T0 }],
    );
    const lsa = s.campaigns.find((c) => c.name === "Google LSA")!;
    expect([lsa.calls, lsa.leadCalls, lsa.bookedCalls, lsa.conversion]).toEqual([2, 2, 1, 0.5]);
    expect([lsa.jobs, lsa.invoiced, lsa.paid]).toEqual([2, 1000, 750]);
    expect(s.campaigns.find((c) => c.name === "Direct Mail")?.bookedCalls).toBe(1);
    expect(s.campaigns.find((c) => c.name === "No campaign")?.calls).toBe(1);
  });
});

describe("lead to invoice", () => {
  it("links the job booked on the call, else the customer's next job within 3 days, and its invoice", () => {
    const booked = call({ callType: "Booked", agentName: "Small, Lexa", customerId: 21 });
    const missed = call({ from: "8645550202", callType: "Abandoned", customerId: 22 });
    const late = call({ from: "8645550303", callType: "Unbooked", agentName: "Small, Lexa", customerId: 23 });
    const s = run(
      [booked, missed, late],
      [
        job({ id: 900, number: "900", leadCallId: booked.id, customerId: 21 }),
        job({ id: 901, number: "901", customerId: 22, createdAt: T0 + DAY }),
        job({ id: 902, number: "902", customerId: 23, createdAt: T0 + 4 * DAY }),
      ],
      [
        { id: 1, jobId: 900, total: 500, balance: 0, date: T0 },
        { id: 2, jobId: 901, total: 300, balance: 300, date: T0 },
      ],
    );
    const byCall = new Map(s.leads.map((l) => [l.callId, l]));
    expect(byCall.get(booked.id)).toMatchObject({ outcome: "Answered", jobLink: "call", invoiced: 500, paid: 500 });
    expect(byCall.get(missed.id)).toMatchObject({ outcome: "Still open", jobLink: "customer", invoiced: 300, paid: 0 });
    // A job 4 days later is too late to credit to the call
    expect(byCall.get(late.id)?.job).toBeNull();
    expect(s.funnel).toEqual({ leads: 3, reached: 2, jobs: 2, invoicedJobs: 2, invoiced: 800, paid: 500 });
  });

  it("does not count calls typed Not a lead or Excused as leads", () => {
    expect(run([call({ callType: "NotLead" }), call({ callType: "Excused", agentName: "Small, Lexa" })]).leads).toHaveLength(0);
  });
});

describe("agents", () => {
  it("leaves out people who are not in the call center, but keeps their calls in the totals", () => {
    const s = run([
      call({ agentName: "Pinell, Brandi", callType: "Excused" }),
      call({ agentName: "Underwood, Sam ", callType: "Booked" }),
      call({ agentName: "Small, Lexa", callType: "Booked" }),
    ]);
    expect(s.agents.map((a) => a.name)).toEqual(["Lexa Small"]);
    expect(s.totals.inboundCalls).toBe(3);
    expect(s.totals.bookedCalls).toBe(2);
  });

  it("counts the calls each agent picked up and how many of them were booked, per month", () => {
    const s = run([
      call({ callType: "Booked", agentName: "Small, Lexa" }),
      call({ callType: "Unbooked", agentName: "Small, Lexa", from: "8645550909" }),
      call({ callType: "Excused", agentName: "Small, Lexa" }),
      call({ callType: "NotLead", agentName: "Small, Lexa" }),
      // Calls she made and calls nobody answered are not picked up
      call({ direction: "outbound", callType: "Booked", agentName: "Small, Lexa", to: "8645550202" }),
      call({ callType: "Abandoned" }),
    ]);
    const lexa = s.agents.find((a) => a.name === "Lexa Small")!;
    // 4 picked up, 2 of them lead calls (Booked, Unbooked), 1 booked
    expect([lexa.pickedUp, lexa.leadCalls, lexa.booked]).toEqual([4, 2, 1]);
    expect(lexa.months["2026-11"]).toEqual({ pickedUp: 4, leadCalls: 2, booked: 1 });
    expect(s.agents).toHaveLength(1);
    expect(s.months.map((m) => m.key)).toEqual(["2026-11"]);
  });

  it("writes names the way people say them", () => {
    expect(personName("Small, Lexa")).toBe("Lexa Small");
    expect(personName("Hicks, Jesse - OFFICE")).toBe("Jesse Hicks (office)");
    expect(personName("Broccoli ")).toBe("Broccoli AI");
    expect(personName("tuckandhowellinc")).toBe("tuckandhowellinc");
  });
});

describe("words", () => {
  it("turns status codes into plain words", () => {
    expect(words("InProgress")).toBe("In progress");
    expect(words("Completed")).toBe("Completed");
  });
});

describe("Cohort View", () => {
  it("counts only jobs from the calls in (confirmed or inferred) and their money, under the call's campaign", () => {
    const booked = call({ callType: "Booked", agentName: "Small, Lexa", customerId: 5, campaignId: 7 });
    const later = call({ from: "8645550202", callType: "Unbooked", agentName: "Small, Lexa", customerId: 6 });
    const onCall = job({ leadCallId: booked.id, customerId: 5, campaignId: 8 });
    const sameCustomer = job({ customerId: 6, createdAt: T0 + DAY }); // not linked: inferred (same customer within 72 hours)
    const web = job({ campaignId: 8 }); // no call at all
    const invoices: Invoice[] = [
      { jobId: onCall.id, total: 500, balance: 100 },
      { jobId: sameCustomer.id, total: 300, balance: 0 },
      { jobId: web.id, total: 900, balance: 0 },
    ] as Invoice[];
    const jobs = [onCall, sameCustomer, web];

    const all = run([booked, later], jobs, invoices);
    expect(all.cohort).toBe(false);
    expect(all.totals).toMatchObject({ inboundCalls: 2, bookedCalls: 1, jobsBooked: 3, invoiced: 1700, paid: 1600 });
    expect(all.funnel.jobs).toBe(2);

    const c = computeStats({ calls: [booked, later], jobs, invoices, campaigns, from: T0 - 60 * MIN, to: T0 + 5 * DAY, syncedAt: T0, cohort: true });
    expect(c.cohort).toBe(true);
    expect(c.totals).toMatchObject({ inboundCalls: 2, bookedCalls: 1, jobsBooked: 2, invoiced: 800, paid: 700 });
    expect(c.matches).toEqual({ confirmed: 1, inferred: 1 });
    expect(c.funnel.jobs).toBe(2);
    expect(c.leads.find((l) => l.callId === later.id)?.jobLink).toBe("customer");
    // Both calls dialed the Google LSA number: their jobs sit there, not under the job's own campaign (Direct Mail)
    expect(c.campaigns.find((r) => r.name === "Google LSA")).toMatchObject({ jobs: 2, invoiced: 800, paid: 700 });
    expect(c.campaigns.find((r) => r.name === "Direct Mail")).toBeUndefined();
    // Lifecycle: 2 calls, both leads, both got a job; one paid in full, one still owes $100
    expect(all.lifecycle).toBeNull();
    expect(c.lifecycle).toEqual({ calls: 2, leads: 2, booked: 2, confirmed: 1, inferred: 1, completed: 2, canceled: 0, open: 0, completedNotInvoiced: 0, invoicedJobs: 2, invoiced: 800, paidJobs: 1, collected: 700 });
  });
});

describe("cohort lifecycle", () => {
  it("follows the calls in to job outcomes and money, and keeps non-leads out", () => {
    const spam = call({ callType: "Not a lead", agentName: "Small, Lexa" });
    const lead = call({ from: "8645550303", callType: "Unbooked", agentName: "Small, Lexa", customerId: 31 });
    const booked = call({ from: "8645550404", callType: "Booked", agentName: "Small, Lexa", customerId: 32 });
    const excused = call({ from: "8645550505", callType: "Excused", agentName: "Small, Lexa", customerId: 33 });
    const canceled = job({ leadCallId: booked.id, customerId: 32, status: "Canceled" });
    const open = job({ leadCallId: excused.id, customerId: 33, status: "Scheduled" }); // a job makes the call a lead
    const s = computeStats({ calls: [spam, lead, booked, excused], jobs: [canceled, open], invoices: [], campaigns, from: T0 - 60 * MIN, to: T0 + 5 * DAY, syncedAt: T0, cohort: true });
    expect(s.lifecycle).toMatchObject({ calls: 4, leads: 3, booked: 2, completed: 0, canceled: 1, open: 1, invoicedJobs: 0, paidJobs: 0, invoiced: 0, collected: 0 });
  });
});
