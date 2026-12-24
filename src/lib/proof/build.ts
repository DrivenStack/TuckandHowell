/**
 * Proof lists: for one number on the page, every ServiceTitan record it was counted from, with
 * the rule used and how to check it in ServiceTitan. Server only; Super Admin only.
 *
 * The records come from the same calculation that made the number (computeStats / scoreWeek are
 * told to report what they count), so the list always adds up to the number on the page.
 */
import { buildHotLeads, isNotCalled, type HotLeadRow } from "@/lib/callbacks/hot-leads";
import { formatPhone, type LiveCall } from "@/lib/callbacks/live";
import { fmtElapsed, fmtInt, fmtPct, fmtUsd, median, ratio } from "@/lib/format";
import { computeStats, personName, words } from "@/lib/stats/compute";
import { scoreWeek } from "@/lib/stats/scorecard";
import type { CancelLog, Campaign, Invoice, Job } from "@/lib/stats/types";
import { fmt, nyAddDays } from "@/lib/time";
import type { ProofRecord, ProofRef, ProofResult, ProofScope } from "./types";

/** Keys are short ids from the page; anything else is refused */
export const PROOF_KEY = /^[a-z-]+(:[^\u0000-\u001f]{1,200})?$/;

interface Describe {
  title: string;
  rule: string;
  check: string[];
  kind: "call" | "job";
  /** The number is a share: names for the counted part and the whole */
  share?: [string, string];
  /** The number is money from these jobs' invoices */
  money?: "invoiced" | "paid";
  /** The number is a middle value (median wait) */
  median?: boolean;
}

const CALLS_CHECK = (dates: string, filter: string) => [
  `In ServiceTitan, open Calls and set the dates to ${dates} (Eastern time).`,
  filter,
  "Every call listed here has its ServiceTitan Call ID: search for any one to see its type, agent and time.",
];
const JOBS_CHECK = (dates: string, filter: string) => [
  `In ServiceTitan, open a job report and filter jobs created ${dates} (Eastern time).`,
  filter,
  "Every job listed here has its job number and a link that opens it in ServiceTitan.",
];

const SPEED_LABEL: Record<string, string> = { "5m": "within 5 minutes", "15m": "5 to 15 minutes", "1h": "15 to 60 minutes", "4h": "1 to 4 hours", slow: "more than 4 hours" };
const HOT_LABEL: Record<string, string> = { total: "All hot leads", hot: "Still hot", booked: "Booked (won back)", done: "Done (3 tries or declined)", lost: "Lost", notCalled: "Not called back yet" };

function describe(key: string, dates: string, campaignName: (k: string) => string): Describe | null {
  // base:a:b, where b may itself hold colons (a reason or a name)
  const [base, a, ...rest] = key.split(":");
  const b = rest.join(":");
  const inboundCalls = (filter: string) => CALLS_CHECK(dates, filter);
  switch (base) {
    case "calls-in":
      return { title: "Calls in", kind: "call", rule: "Every inbound call in these dates, whatever it was about, answered or not.", check: inboundCalls("Filter Direction: Inbound. The count should match.") };
    case "booked-calls":
      return { title: "Booked calls", kind: "call", rule: "Inbound calls in these dates that the CSR typed Booked in ServiceTitan.", check: inboundCalls("Filter Direction: Inbound and Call type: Booked. The count should match.") };
    case "jobs-created":
    case "invoiced":
    case "paid":
      return {
        title: base === "jobs-created" ? "Jobs created" : base === "invoiced" ? "Invoiced" : "Paid",
        kind: "job",
        money: base === "invoiced" ? "invoiced" : base === "paid" ? "paid" : undefined,
        rule:
          base === "jobs-created"
            ? "Every job created in these dates, from calls, the web or the office."
            : base === "invoiced"
              ? "The invoice totals of the jobs created in these dates, added up."
              : "For the jobs created in these dates: invoice total minus the balance still owed, added up.",
        check: JOBS_CHECK(dates, base === "jobs-created" ? "The count should match." : "Add up the invoice totals (and balances) of these jobs; each job lists its invoices."),
      };
    case "cb": {
      const what = { us: "We called back", customer: "They called us", hand: "Done by hand", open: "Still open" }[a] ?? a;
      return {
        title: a === "open" ? "Open call backs" : `Call backs: ${what}`,
        kind: "call",
        rule: "Inbound calls nobody answered (Abandoned or missed), and calls Broccoli AI tagged Callback, in these dates. Calls typed Not a lead are left out. Open: nobody called the number back within 3 days, the caller has not reached a CSR since, and nobody marked it done.",
        check: inboundCalls("Filter Direction: Inbound with no agent (missed and abandoned calls). For each one listed, check the calls to and from the same number after it."),
      };
    }
    case "us-median":
      return { title: "Usual wait for our call back", kind: "call", median: true, rule: "The middle wait of all our call backs in these dates: half waited less, half waited more. Wait is counted from the missed call (from 7 am for calls overnight) to our first outbound call to that number.", check: inboundCalls("For each missed call listed, find the first outbound call to the same number after it.") };
    case "us-speed":
    case "customer-speed":
      return {
        title: base === "us-speed" ? `Called back ${SPEED_LABEL[a] ?? a}` : `They called us again ${SPEED_LABEL[a] ?? a}`,
        kind: "call",
        share: ["In this time", base === "us-speed" ? "All our call backs" : "All who called us again"],
        rule: base === "us-speed" ? "Of the call backs we made, the share where the caller waited this long (from 7 am for calls overnight)." : "Of the callers who called us again and reached a CSR, the share who did so this long after the missed call.",
        check: inboundCalls("For each missed call listed, the wait is the time to the next call with the same number."),
      };
    case "speed-booking":
      return {
        title: `Booked after a call back ${SPEED_LABEL[a] ?? a}`,
        kind: "call",
        share: ["Booked within 3 days", "Call backs in this time"],
        rule: "Our call backs made this long after the missed call. Booked: the customer got a job, or a call with their number was typed Booked, within 3 days of the missed call.",
        check: inboundCalls("For each missed call listed, look for a job for the customer, or a Booked call from the same number, in the 3 days after it."),
      };
    case "agent":
    case "agents":
      return {
        title: base === "agents" ? "Team booking rate" : `Booking rate: ${a}`,
        kind: "call",
        share: ["Booked", "Callers who wanted work"],
        rule: `Inbound calls ${base === "agents" ? "the team" : a} picked up that were typed Booked or Unbooked (the caller wanted work). The rate is Booked ÷ those calls. Other calls do not count.`,
        check: inboundCalls(`Filter Direction: Inbound${base === "agents" ? "" : `, Agent: ${a}`}, and Call type Booked or Unbooked. Count the Booked ones.`),
      };
    case "campaign": {
      const name = campaignName(a);
      if (b === "jobs") return { title: `Jobs created: ${name}`, kind: "job", rule: `Jobs created in these dates with the campaign ${name} on them.`, check: JOBS_CHECK(dates, `Filter Campaign: ${name}. The count should match.`) };
      if (b === "invoiced" || b === "paid")
        return { title: `${b === "paid" ? "Paid" : "Invoiced"}: ${name}`, kind: "job", money: b, rule: `The invoice totals${b === "paid" ? " minus balances still owed" : ""} of the jobs created in these dates with the campaign ${name}, added up.`, check: JOBS_CHECK(dates, `Filter Campaign: ${name}, then add up their invoices.`) };
      if (b === "conversion") return { title: `Conversion: ${name}`, kind: "call", share: ["Booked", "Lead calls"], rule: `Inbound calls for ${name} typed Booked or Unbooked; conversion is Booked ÷ those calls.`, check: inboundCalls(`Filter Direction: Inbound, Campaign: ${name}, and Call type Booked or Unbooked.`) };
      return { title: `Calls: ${name}`, kind: "call", rule: `Inbound calls with the campaign ${name}: the campaign ServiceTitan put on the call, or else the campaign whose tracking number was dialed.`, check: inboundCalls(`Filter Direction: Inbound and Campaign: ${name}. Calls with no campaign on them were matched by the number dialed.`) };
    }
    case "funnel": {
      if (a === "money" || a === "paid")
        return { title: a === "paid" ? "Paid from these leads" : "Invoiced from these leads", kind: "call", money: a === "paid" ? "paid" : "invoiced", rule: "The invoice totals (for paid: minus what is still owed) of the jobs linked to the leads in these dates. A lead's job is the job booked on the call, or else the first job for the same customer within 3 days after it.", check: inboundCalls("For each lead listed, open its job and add up its invoices.") };
      const t = { leads: "Leads", reached: "Leads we talked to", jobs: "Leads with a job booked", invoiced: "Leads with an invoice" }[a] ?? a;
      return {
        title: t,
        kind: "call",
        share: a === "leads" ? undefined : [t, "All leads"],
        rule: "A lead is an inbound call typed Booked or Unbooked, or a call we owed a call back. Its job is the job booked on that call, or else the first job for the same customer within 3 days after it (each job counts once).",
        check: inboundCalls("Filter Direction: Inbound and Call type Booked or Unbooked; add the missed calls from the Callbacks page."),
      };
    }
    case "hot":
      return {
        title: `Hot leads: ${HOT_LABEL[a] ?? a}`,
        kind: "call",
        share: a === "total" || a === "notCalled" ? undefined : [HOT_LABEL[a] ?? a, "All hot leads"],
        rule: "Inbound calls a CSR or Broccoli AI picked up that were typed Unbooked (not Wrong Number or Don't Provide Service Needed). Booked: a job for the customer, or a Booked call from the number, after it. Lost: not booked within 7 days. Done: 3 tries ticked, or the customer declined.",
        check: inboundCalls("Filter Direction: Inbound and Call type: Unbooked."),
      };
    case "sc": {
      if (a === "missed" || a?.startsWith("missed"))
        return {
          title: { missed: "Missed calls", "missed:abandoned": "Abandoned calls", "missed:missed": "Missed calls (nobody answered)", "missed:open": "Missed calls still open", "missed:median": "Usual wait for our call back" }[[a, b].filter(Boolean).join(":")] ?? "Missed calls",
          kind: "call",
          median: b === "median",
          rule: "Inbound calls this week nobody picked up: typed Abandoned (the caller hung up first) or no agent on the call. Calls typed Not a lead are left out. Still open: nobody has called the number back.",
          check: inboundCalls("Filter Direction: Inbound, with no agent on the call (and Call type Abandoned for abandoned)."),
        };
      if (a === "declined") return { title: "Declined calls", kind: "call", share: ["Unbooked", "Lead calls (Booked + Unbooked)"], rule: "Inbound calls this week typed Unbooked: the caller asked about work and did not book. The share is out of all lead calls (Booked + Unbooked).", check: inboundCalls("Filter Direction: Inbound and Call type Booked or Unbooked. Count the Unbooked ones.") };
      if (a === "declined-reason") return { title: `Declined: ${b}`, kind: "call", rule: `Unbooked inbound calls this week with the call reason ${b}.`, check: inboundCalls(`Filter Direction: Inbound, Call type Unbooked, Reason: ${b}.`) };
      if (a === "followup") return { title: "Declined on a follow-up try", kind: "call", rule: "Hot lead tries ticked Declined this week on the Hot leads page. Each one is saved as a line in the call's memo in ServiceTitan.", check: inboundCalls("Open each call listed and read its memo: the Hot lead try line shows who ticked it and when.") };
      if (a === "cancel") return { title: "Cancellation rate", kind: "job", share: ["Canceled", "Jobs created this week"], rule: "Jobs created this week, and how many are now Canceled. Jobs canceled later still count against the week they were booked in.", check: JOBS_CHECK(dates, "Count the ones with status Canceled.") };
      if (a === "cancel-reason") return { title: `Canceled: ${b}`, kind: "job", rule: `Jobs created this week that are now Canceled, with the cancel reason ${b}.`, check: JOBS_CHECK(dates, `Status Canceled; open each job to see its cancel reason.`) };
      return null;
    }
    default:
      return null;
  }
}

interface Data {
  calls: LiveCall[];
  jobs: Job[];
  invoices: Invoice[];
  campaigns: Campaign[];
  logs: CancelLog[];
  reasons: Record<number, string>;
  syncedAt: number;
  now: number;
}

/** The proof list for one number, or null when the key is not a number we show */
export function buildProof(key: string, scope: ProofScope, d: Data): ProofResult | null {
  const from = scope.page === "stats" ? scope.from : scope.week;
  const to = scope.page === "stats" ? scope.to : Math.min(nyAddDays(scope.week, 7), d.now) - 1;
  const dates = `${fmt(from, "MMM d, yyyy")} to ${fmt(to, "MMM d, yyyy")}`;
  const campaignName = (k: string) => (k === "none" ? "No campaign" : (d.campaigns.find((c) => String(c.id) === k)?.name ?? d.calls.find((c) => String(c.campaignId) === k)?.campaignName ?? `Campaign ${k}`));
  const info = describe(key, dates, campaignName);
  if (!info) return null;

  /* ---------- Which records: from the same calculation as the page ---------- */
  const refs: ProofRef[] = [];
  // Money numbers are counted from the same jobs as their count
  const want = key === "invoiced" || key === "paid" ? "jobs-created" : key.replace(/^(campaign:.+):(invoiced|paid)$/, "$1:jobs").replace(/^funnel:(money|paid)$/, "funnel:jobs");
  const onlyCounted = /^funnel:(money|paid)$/.test(key);
  if (key.startsWith("hot:")) {
    const status = key.split(":")[1];
    const rows = buildHotLeads(d.calls, d.jobs, from, Math.min(to, d.now), d.syncedAt);
    const pool = status === "notCalled" ? rows.filter(isNotCalled) : rows;
    for (const r of pool) refs.push({ callId: r.callId, counted: hotCounts(r, status), detail: hotDetail(r) });
  } else if (scope.page === "stats") {
    computeStats({ calls: d.calls, jobs: d.jobs, invoices: d.invoices, campaigns: d.campaigns, from, to, syncedAt: d.syncedAt }, (k, ref) => {
      if (k === want && (!onlyCounted || ref.counted)) refs.push(onlyCounted ? { ...ref, counted: true } : ref);
    });
  } else {
    scoreWeek(scope.week, d, (k, ref) => {
      if (k === key) refs.push(ref);
    });
  }

  /* ---------- Turn them into rows ---------- */
  const callsById = new Map(d.calls.map((c) => [c.id, c]));
  const jobsById = new Map(d.jobs.map((j) => [j.id, j]));
  const nameByCustomer = new Map<number, string>();
  for (const c of d.calls) if (c.customerId && c.customerName) nameByCustomer.set(c.customerId, c.customerName);
  const invoicesByJob = new Map<number, Invoice[]>();
  for (const i of d.invoices) invoicesByJob.set(i.jobId, [...(invoicesByJob.get(i.jobId) ?? []), i]);

  const records: ProofRecord[] = refs.map((r) => {
    const c = r.callId ? callsById.get(r.callId) : undefined;
    const j = r.jobId ? jobsById.get(r.jobId) : c?.jobId ? jobsById.get(c.jobId) : undefined;
    const inv = j ? (invoicesByJob.get(j.id) ?? []) : [];
    const money = !!info.money;
    const customerId = c?.customerId ?? j?.customerId ?? null;
    return {
      callId: c?.id ?? null,
      jobId: j?.id ?? null,
      jobNumber: j?.number ?? null,
      customerId,
      at: r.at ?? (info.kind === "job" && j ? j.createdAt : (c?.at ?? j?.createdAt ?? 0)),
      customer: c?.customerName || (customerId ? nameByCustomer.get(customerId) : undefined) || (customerId ? `Customer ${customerId}` : "Unknown caller"),
      phone: c ? formatPhone(c.direction === "outbound" ? c.to : c.from) : "",
      agent: c?.agentName ? personName(c.agentName) : null,
      callType: c?.callType ?? null,
      jobStatus: j ? words(j.status) : null,
      detail: r.detail ?? null,
      invoiced: money && j ? inv.reduce((s, i) => s + i.total, 0) : null,
      paid: money && j ? inv.reduce((s, i) => s + Math.max(0, i.total - i.balance), 0) : null,
      invoiceIds: money ? inv.map((i) => i.id) : [],
      counted: r.counted ?? true,
    };
  });
  records.sort((x, y) => Number(y.counted) - Number(x.counted) || y.at - x.at);

  /* ---------- The number, worked out again from the list ---------- */
  const counted = records.filter((r) => r.counted).length;
  const invoiced = records.reduce((s, r) => s + (r.invoiced ?? 0), 0);
  const paid = records.reduce((s, r) => s + (r.paid ?? 0), 0);
  let shown = fmtInt(records.length);
  if (info.share) shown = fmtPct(ratio(counted, records.length));
  if (info.money === "invoiced") shown = fmtUsd(invoiced);
  if (info.money === "paid") shown = fmtUsd(paid);

  return {
    key,
    title: info.title,
    dates,
    rule: info.rule,
    check: info.check,
    shown: info.median ? medianShown(refs) : shown,
    share: info.share ? { counted, total: records.length, countedLabel: info.share[0], totalLabel: info.share[1] } : null,
    money: info.money ? { invoiced, paid } : null,
    kind: info.kind,
    records,
    syncedAt: d.syncedAt,
  };
}

/** The median wait, from the wait each call back was counted with */
function medianShown(refs: ProofRef[]): string {
  const ms = refs.map((r) => r.waitMs).filter((x): x is number => typeof x === "number");
  return ms.length ? fmtElapsed(median(ms)) : "–";
}

function hotCounts(r: HotLeadRow, status: string): boolean {
  if (status === "total") return true;
  if (status === "notCalled") return isNotCalled(r);
  return r.status.toLowerCase() === status;
}

function hotDetail(r: HotLeadRow): string {
  const parts: string[] = [r.status];
  if (r.bookedVia) parts.push(`booked via ${r.bookedVia}`);
  if (r.tries.length) parts.push(`${r.tries.length} ${r.tries.length === 1 ? "try" : "tries"} ticked`);
  if (r.followUps) parts.push(`${r.followUps} follow-up ${r.followUps === 1 ? "call" : "calls"}`);
  if (r.reason) parts.push(`reason: ${r.reason}`);
  return parts.join(", ");
}
