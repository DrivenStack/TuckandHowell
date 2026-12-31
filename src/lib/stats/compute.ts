/**
 * Everything on the Stats page, worked out from ServiceTitan calls, jobs, invoices and campaigns.
 * Pure functions: the server runs them, the tests check them.
 *
 * Definitions (also shown on the page):
 *  - Call back outcome: from the call back rules in callbacks/live.ts. We called back, they
 *    called us (and a CSR answered), someone marked it done by hand, or still open.
 *  - Lead: an inbound call typed Booked or Unbooked (ServiceTitan's lead calls), or any call we
 *    owe a call back. Calls typed Not a lead or Excused are not leads.
 *  - A lead's job: the job booked on that call (ServiceTitan links them), otherwise the first job
 *    created for the same customer within 3 days after the call. Each job counts for one lead.
 *  - Booked after a call back: a job for the customer, or a call typed Booked with their number,
 *    within 3 days after the missed call.
 *  - Campaign of a call: the campaign ServiceTitan put on it, otherwise the campaign whose
 *    tracking number was dialed.
 *  - Invoiced: invoice totals for the job. Paid: total minus the balance still owed.
 *
 * Cohort View (`cohort`): every job and dollar on the page comes from the inbound calls in the
 * dates picked, whenever the job or payment happened. Jobs are matched to calls as in cohort.ts:
 * the job ServiceTitan links to the call (confirmed), or else the same customer's job at the same
 * location within 72 hours (inferred). Each job sits under its call's campaign.
 */
import { buildHotLeads, summarizeHotLeads } from "@/lib/callbacks/hot-leads";
import { buildCallbackRows, isAiAgent, phoneKey, SPEED_BUCKETS, timeBins, binCounts, formatPhone, type LiveCall } from "@/lib/callbacks/live";
import { fmtElapsed, median } from "@/lib/format";
import type { ProofSink } from "@/lib/proof/types";
import { isLeadCall, matchCohortJobs, matchDetail, type CohortMatch } from "./cohort";
import { DAY, fmt, nyParts, nyStartOfMonth, nyTime } from "@/lib/time";
import type { AgentRow, Bucket, Campaign, CampaignRow, Invoice, Job, LeadOutcome, LeadRow, Lifecycle, SpeedBookingRow, StatsData } from "./types";

/** A booking or a job this long after the call still counts for it */
export const BOOKING_WINDOW_MS = 3 * DAY;

const LEAD_TYPES = new Set(["Booked", "Unbooked"]);
const NO_CAMPAIGN = "No campaign";

/** "Small, Lexa" -> "Lexa Small"; "Hicks, Jesse - OFFICE" -> "Jesse Hicks (office)"; Broccoli -> "Broccoli AI" */
export function personName(name: string): string {
  const n = name.trim();
  if (isAiAgent(n)) return "Broccoli AI";
  const [base, ...rest] = n.split(" - ");
  const i = base.indexOf(",");
  const flipped = i > 0 ? `${base.slice(i + 1).trim()} ${base.slice(0, i).trim()}` : base.trim();
  return rest.length ? `${flipped} (${rest.join(" - ").trim().toLowerCase()})` : flipped;
}

/** People who pick up calls but are not call center agents: left out of Team performance.
 *  Their calls still count in the company totals (calls in, campaigns, call backs). */
const NOT_CALL_CENTER = new Set(["brandi pinell", "sam underwood"]);
export const isCallCenterAgent = (name: string) => !NOT_CALL_CENTER.has(personName(name).toLowerCase());

/** ServiceTitan status codes in plain words: "InProgress" -> "In progress" */
export const words = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^(\w)(.*)$/, (_, a: string, b: string) => a + b.toLowerCase());

const monthKey = (ts: number) => {
  const p = nyParts(ts);
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
};

function buckets(values: number[]): Bucket[] {
  return SPEED_BUCKETS.map((b) => ({ id: b.id, label: b.label, level: b.level, count: values.filter((v) => b.test(v)).length }));
}

export interface StatsInput {
  calls: LiveCall[];
  jobs: Job[];
  invoices: Invoice[];
  campaigns: Campaign[];
  from: number;
  to: number;
  syncedAt: number;
  /** Cohort View: only jobs from the inbound calls in these dates (see above) */
  cohort?: boolean;
}

/**
 * `proof`, when given, is told every record that goes into every number (Super Admin proof lists).
 * It never changes the numbers.
 */
export function computeStats({ calls, jobs, invoices, campaigns, from, to, syncedAt, cohort = false }: StatsInput, proof?: ProofSink): StatsData {
  const put: ProofSink = proof ?? (() => {});
  const inRange = (t: number) => t >= from && t <= to;
  const rows = buildCallbackRows(calls, from, to);
  const callsById = new Map(calls.map((c) => [c.id, c]));
  const inbound = calls.filter((c) => c.direction === "inbound" && inRange(c.at));

  /* ---------- Money per job ---------- */
  const money = new Map<number, { total: number; balance: number }>();
  for (const inv of invoices) {
    const m = money.get(inv.jobId) ?? { total: 0, balance: 0 };
    m.total += inv.total;
    m.balance += inv.balance;
    money.set(inv.jobId, m);
  }
  const invoicedOf = (jobId: number) => money.get(jobId)?.total ?? 0;
  const paidOf = (jobId: number) => {
    const m = money.get(jobId);
    return m ? Math.max(0, m.total - m.balance) : 0;
  };

  /* ---------- Jobs by customer, booked calls by phone ---------- */
  const jobsById = new Map(jobs.map((j) => [j.id, j]));
  const jobByLeadCall = new Map<number, Job>();
  const jobsByCustomer = new Map<number, Job[]>();
  for (const j of jobs) {
    if (j.leadCallId) jobByLeadCall.set(j.leadCallId, j);
    if (j.customerId) {
      const arr = jobsByCustomer.get(j.customerId) ?? [];
      arr.push(j);
      jobsByCustomer.set(j.customerId, arr);
    }
  }
  for (const arr of jobsByCustomer.values()) arr.sort((a, b) => a.createdAt - b.createdAt);
  const bookedCallsByPhone = new Map<string, number[]>();
  for (const c of calls) {
    if (c.callType !== "Booked") continue;
    const k = phoneKey(c.direction === "outbound" ? c.to : c.from);
    if (!k) continue;
    const arr = bookedCallsByPhone.get(k) ?? [];
    arr.push(c.at);
    bookedCallsByPhone.set(k, arr);
  }
  const directJob = (c: LiveCall) => (c.jobId ? jobsById.get(c.jobId) : undefined) ?? jobByLeadCall.get(c.id);
  const bookedWithin = (c: LiveCall) => {
    const end = c.at + BOOKING_WINDOW_MS;
    if (directJob(c)) return true;
    if (c.customerId && (jobsByCustomer.get(c.customerId) ?? []).some((j) => j.createdAt >= c.at && j.createdAt <= end)) return true;
    return (bookedCallsByPhone.get(phoneKey(c.from)) ?? []).some((t) => t > c.at && t <= end);
  };

  /* ---------- Call back outcomes ---------- */
  const us = rows.filter((r) => r.doneBy === "us");
  const customer = rows.filter((r) => r.doneBy === "customer");
  const hand = rows.filter((r) => r.doneBy === "hand");
  const open = rows.filter((r) => !r.done);
  const usTimes = us.map((r) => r.returnMs).filter((v): v is number => v !== null);
  const customerTimes = customer.map((r) => (r.calledBackAt ?? r.at) - r.at);
  if (proof) {
    for (const r of rows) {
      const how = r.doneBy === "us" ? `Called back${r.returnMs !== null ? ` after ${fmtElapsed(r.returnMs)}` : ""}${r.calledBackBy ? ` by ${r.calledBackBy}` : ""}` : r.doneBy === "customer" ? "They called us again" : r.doneBy === "hand" ? `Done by hand${r.handDone?.note ? `: ${r.handDone.note}` : ""}` : "Not called back yet";
      put(`cb:${r.doneBy ?? "open"}`, { callId: r.callId, detail: `${r.type} · ${how}` });
    }
    for (const r of us) {
      if (r.returnMs === null) continue;
      put("us-median", { callId: r.callId, waitMs: r.returnMs, detail: `Waited ${fmtElapsed(r.returnMs)}` });
      for (const b of SPEED_BUCKETS) put(`us-speed:${b.id}`, { callId: r.callId, counted: b.test(r.returnMs), detail: `Waited ${fmtElapsed(r.returnMs)}` });
    }
    for (const r of customer) {
      const ms = (r.calledBackAt ?? r.at) - r.at;
      for (const b of SPEED_BUCKETS) put(`customer-speed:${b.id}`, { callId: r.callId, counted: b.test(ms), detail: `Called again after ${fmtElapsed(ms)}` });
    }
  }
  const bins = timeBins(from, to);
  const openBins = binCounts(
    bins,
    open.map((r) => r.at),
  );

  /* ---------- Call back time vs booking ---------- */
  const speedVsBooking: SpeedBookingRow[] = SPEED_BUCKETS.map((b) => {
    const inBucket = us.filter((r) => r.returnMs !== null && b.test(r.returnMs));
    const booked = inBucket.filter((r) => {
      const c = callsById.get(r.callId);
      const yes = c ? bookedWithin(c) : false;
      put(`speed-booking:${b.id}`, { callId: r.callId, counted: yes, detail: `Called back after ${fmtElapsed(r.returnMs ?? 0)} · ${yes ? "Booked" : "Not booked"}` });
      return yes;
    }).length;
    return { id: b.id, label: b.label, level: b.level, calls: inBucket.length, booked, rate: inBucket.length ? booked / inBucket.length : 0 };
  });

  /* ---------- Campaigns ---------- */
  const campaignById = new Map(campaigns.map((c) => [c.id, c]));
  const campaignByNumber = new Map<string, Campaign>();
  for (const c of campaigns) for (const n of c.numbers) campaignByNumber.set(n, c);
  const campaignOf = (c: LiveCall): { key: string; name: string; category: string | null } => {
    const known = c.campaignId ? campaignById.get(c.campaignId) : undefined;
    if (known) return { key: String(known.id), name: known.name, category: known.category };
    if (c.campaignId && c.campaignName) return { key: String(c.campaignId), name: c.campaignName, category: null };
    const byNumber = campaignByNumber.get(phoneKey(c.to));
    if (byNumber) return { key: String(byNumber.id), name: byNumber.name, category: byNumber.category };
    return { key: "none", name: NO_CAMPAIGN, category: null };
  };
  const campaignRows = new Map<string, CampaignRow>();
  const campaignRow = (key: string, name: string, category: string | null) => {
    let row = campaignRows.get(key);
    if (!row) {
      row = { key, name, category, calls: 0, leadCalls: 0, bookedCalls: 0, conversion: 0, jobs: 0, invoiced: 0, paid: 0 };
      campaignRows.set(key, row);
    }
    return row;
  };
  for (const c of inbound) {
    const k = campaignOf(c);
    const row = campaignRow(k.key, k.name, k.category);
    row.calls++;
    if (c.callType && LEAD_TYPES.has(c.callType)) row.leadCalls++;
    if (c.callType === "Booked") row.bookedCalls++;
    put(`campaign:${k.key}:calls`, { callId: c.id, detail: c.campaignId ? "Campaign on call" : k.key === "none" ? "No campaign" : "By number dialed" });
    if (c.callType && LEAD_TYPES.has(c.callType)) put(`campaign:${k.key}:conversion`, { callId: c.id, counted: c.callType === "Booked" });
    put("calls-in", { callId: c.id });
    if (c.callType === "Booked") put("booked-calls", { callId: c.id });
  }
  // Jobs created: every job made in these dates, or (Cohort View) the jobs from the calls in
  const cohortJobs = cohort ? matchCohortJobs(inbound, jobs) : null;
  const pageJobs: { job: Job; call?: LiveCall; m?: CohortMatch }[] = cohortJobs
    ? [...cohortJobs.values()].map((m) => ({ job: m.job, call: m.call, m }))
    : jobs.filter((j) => inRange(j.createdAt)).map((job) => ({ job }));
  for (const { job: j, call, m } of pageJobs) {
    let row: CampaignRow;
    if (call) {
      const k = campaignOf(call);
      row = campaignRow(k.key, k.name, k.category);
    } else {
      const camp = j.campaignId ? campaignById.get(j.campaignId) : undefined;
      row = camp ? campaignRow(String(camp.id), camp.name, camp.category) : campaignRow("none", NO_CAMPAIGN, null);
    }
    row.jobs++;
    row.invoiced += invoicedOf(j.id);
    row.paid += paidOf(j.id);
    const detail = m ? matchDetail(m) : undefined;
    put(`campaign:${row.key}:jobs`, { jobId: j.id, callId: call?.id, detail });
    put("jobs-created", { jobId: j.id, callId: call?.id, detail });
  }
  for (const row of campaignRows.values()) row.conversion = row.leadCalls ? row.bookedCalls / row.leadCalls : 0;

  /* ---------- Cohort lifecycle: where the calls in went ---------- */
  let lifecycle: Lifecycle | null = null;
  if (cohortJobs) {
    const life: Lifecycle = { calls: inbound.length, leads: 0, booked: 0, confirmed: 0, inferred: 0, completed: 0, canceled: 0, open: 0, completedNotInvoiced: 0, invoicedJobs: 0, invoiced: 0, paidJobs: 0, collected: 0 };
    for (const c of inbound) {
      const m = cohortJobs.get(c.id);
      const lead = isLeadCall(c) || !!m;
      put("life:calls", { callId: c.id, counted: lead, detail: lead ? (m ? matchDetail(m) : "Lead, no job") : "Not a lead" });
      if (!lead) continue;
      life.leads++;
      put("life:leads", { callId: c.id, counted: !!m, detail: m ? matchDetail(m) : "No job" });
    }
    for (const m of cohortJobs.values()) {
      const j = m.job;
      const outcome = j.status === "Completed" ? "completed" : j.status === "Canceled" ? "canceled" : "open";
      const inv = invoicedOf(j.id);
      const paid = paidOf(j.id);
      const ref = { jobId: j.id, callId: m.call.id, detail: `${words(j.status)} · ${matchDetail(m)}` };
      life.booked++;
      life[m.match]++;
      life[outcome]++;
      if (inv > 0) life.invoicedJobs++;
      else if (outcome === "completed") {
        life.completedNotInvoiced++;
        put("life:completed-not-invoiced", ref);
      }
      if (inv > 0 && paid >= inv - 0.005) life.paidJobs++;
      life.invoiced += inv;
      life.collected += paid;
      put("life:booked", ref);
      put(`life:${outcome}`, ref);
      put("life:has-invoice", { ...ref, counted: inv > 0 });
      if (inv > 0) put("life:paid-in-full", { ...ref, counted: paid >= inv - 0.005 });
    }
    lifecycle = life;
  }

  /* ---------- Leads, from source to invoice ---------- */
  const rowByCall = new Map(rows.map((r) => [r.callId, r]));
  const leadCalls = inbound.filter((c) => rowByCall.has(c.id) || (c.callType !== null && LEAD_TYPES.has(c.callType))).sort((a, b) => a.at - b.at);
  const claimed = new Set<number>();
  const linked = new Map<number, { job: Job; link: "call" | "customer" }>();
  // Cohort View: the cohort's matches. Otherwise jobs booked on the call itself first, then the customer's next job within 3 days
  for (const c of cohortJobs ? [] : leadCalls) {
    const j = directJob(c);
    if (j && !claimed.has(j.id)) {
      claimed.add(j.id);
      linked.set(c.id, { job: j, link: "call" });
    }
  }
  if (cohortJobs) for (const c of leadCalls) {
    const m = cohortJobs.get(c.id);
    if (m) linked.set(c.id, { job: m.job, link: m.match === "confirmed" ? "call" : "customer" });
  }
  for (const c of cohortJobs ? [] : leadCalls) {
    if (linked.has(c.id) || !c.customerId) continue;
    const j = (jobsByCustomer.get(c.customerId) ?? []).find((x) => !claimed.has(x.id) && x.createdAt >= c.at && x.createdAt <= c.at + BOOKING_WINDOW_MS);
    if (j) {
      claimed.add(j.id);
      linked.set(c.id, { job: j, link: "customer" });
    }
  }
  const leads: LeadRow[] = leadCalls
    .map((c) => {
      const r = rowByCall.get(c.id);
      const outcome: LeadOutcome = !r ? "Answered" : r.doneBy === "us" ? "We called back" : r.doneBy === "customer" ? "They called us" : r.doneBy === "hand" ? "Done by hand" : "Still open";
      const l = linked.get(c.id);
      return {
        callId: c.id,
        at: c.at,
        customerName: c.customerName || "Unknown caller",
        phone: formatPhone(c.from),
        campaign: campaignOf(c).name,
        outcome,
        job: l ? { id: l.job.id, number: l.job.number, status: words(l.job.status), createdAt: l.job.createdAt } : null,
        jobLink: l?.link ?? null,
        invoiced: l ? invoicedOf(l.job.id) : 0,
        paid: l ? paidOf(l.job.id) : 0,
      };
    })
    .sort((a, b) => b.at - a.at);

  if (proof) {
    for (const l of leads) {
      const ref = { callId: l.callId, jobId: l.job?.id, detail: `${l.outcome === "Answered" ? "Answered" : `Call back: ${l.outcome}`}${l.job ? ` · Job #${l.job.number} ${l.jobLink === "call" ? "on this call" : "within 3 days"}` : ""}` };
      put("funnel:leads", ref);
      put("funnel:reached", { ...ref, counted: l.outcome !== "Still open" });
      put("funnel:jobs", { ...ref, counted: !!l.job });
      put("funnel:invoiced", { ...ref, counted: l.invoiced > 0 });
    }
  }

  /* ---------- Agents ---------- */
  const agents = new Map<string, AgentRow>();
  const agent = (name: string) => {
    let a = agents.get(name);
    if (!a) {
      a = { name, pickedUp: 0, leadCalls: 0, booked: 0, months: {} };
      agents.set(name, a);
    }
    return a;
  };
  // Calls picked up: inbound calls with an agent on them. Booked: those typed Booked.
  for (const c of inbound) {
    if (!c.agentName || !isCallCenterAgent(c.agentName)) continue;
    const a = agent(personName(c.agentName));
    const m = (a.months[monthKey(c.at)] ??= { pickedUp: 0, leadCalls: 0, booked: 0 });
    a.pickedUp++;
    m.pickedUp++;
    if (c.callType === "Booked" || c.callType === "Unbooked") {
      a.leadCalls++;
      m.leadCalls++;
      put(`agent:${a.name}`, { callId: c.id, counted: c.callType === "Booked" });
      put("agents:team", { callId: c.id, counted: c.callType === "Booked" });
    }
    if (c.callType === "Booked") {
      a.booked++;
      m.booked++;
    }
  }
  const months: StatsData["months"] = [];
  for (let m = nyStartOfMonth(from), guard = 0; m <= to && guard < 24; guard++) {
    months.push({ key: monthKey(m), label: fmt(m, "MMMM yyyy") });
    const p = nyParts(m);
    m = nyTime(p.month === 12 ? p.year + 1 : p.year, p.month === 12 ? 1 : p.month + 1, 1);
  }

  const invoicedLeads = leads.filter((l) => l.invoiced > 0);
  return {
    from,
    to,
    syncedAt,
    cohort,
    lifecycle,
    matches: cohortJobs ? { confirmed: pageJobs.filter((p) => p.m?.match === "confirmed").length, inferred: pageJobs.filter((p) => p.m?.match === "inferred").length } : null,
    totals: {
      inboundCalls: inbound.length,
      bookedCalls: inbound.filter((c) => c.callType === "Booked").length,
      leads: leads.length,
      jobsBooked: pageJobs.length,
      invoiced: pageJobs.reduce((s, p) => s + invoicedOf(p.job.id), 0),
      paid: pageJobs.reduce((s, p) => s + paidOf(p.job.id), 0),
    },
    outcomes: { us: us.length, customer: customer.length, hand: hand.length, open: open.length },
    usSpeed: { buckets: buckets(usTimes), medianMs: usTimes.length ? median(usTimes) : null },
    customerSpeed: { buckets: buckets(customerTimes), medianMs: customerTimes.length ? median(customerTimes) : null },
    trend: {
      unit: bins.unit,
      points: bins.starts.map((start, i) => ({ start, label: bins.labels[i], open: openBins[i] })),
    },
    speedVsBooking,
    campaigns: [...campaignRows.values()].sort((a, b) => b.calls - a.calls || b.jobs - a.jobs),
    funnel: {
      leads: leads.length,
      reached: leads.filter((l) => l.outcome !== "Still open").length,
      jobs: leads.filter((l) => l.job).length,
      invoicedJobs: invoicedLeads.length,
      invoiced: leads.reduce((s, l) => s + l.invoiced, 0),
      paid: leads.reduce((s, l) => s + l.paid, 0),
    },
    leads,
    // Hot leads as of the last sync: answered Unbooked lead calls (see lib/callbacks/hot-leads.ts)
    hotLeads: summarizeHotLeads(buildHotLeads(calls, jobs, from, to, syncedAt)),
    agents: [...agents.values()].sort((a, b) => b.pickedUp - a.pickedUp || b.booked - a.booked),
    months,
  };
}
