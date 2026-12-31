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

/** Two short steps: where to look in ServiceTitan (same dates as the title), then what to filter */
const CALLS_CHECK = (_dates: string, filter: string) => ["Calls", filter];
const JOBS_CHECK = (_dates: string, filter: string) => ["Jobs report (date created)", filter];

const SPEED_LABEL: Record<string, string> = { "5m": "in 5 min", "15m": "in 5–15 min", "1h": "in 15–60 min", "4h": "in 1–4 hrs", slow: "after 4+ hrs" };
const HOT_LABEL: Record<string, string> = { total: "All", hot: "Still hot", booked: "Booked", done: "Done", lost: "Lost", notCalled: "Not called yet" };

function describe(key: string, dates: string, campaignName: (k: string) => string): Describe | null {
  // base:a:b, where b may itself hold colons (a reason or a name)
  const [base, a, ...rest] = key.split(":");
  const b = rest.join(":");
  const calls = (filter: string) => CALLS_CHECK(dates, filter);
  const jobs = (filter: string) => JOBS_CHECK(dates, filter);
  const lead = "Booked or Unbooked";
  switch (base) {
    case "calls-in":
      return { title: "Calls in", kind: "call", rule: "All inbound calls, answered or not.", check: calls("Filter: Inbound") };
    case "booked-calls":
      return { title: "Booked calls", kind: "call", rule: "Inbound calls typed Booked.", check: calls("Filter: Inbound + Booked") };
    case "jobs-created":
      return { title: "Jobs created", kind: "job", rule: "All jobs created in these dates.", check: jobs("Count all jobs") };
    case "invoiced":
      return { title: "Invoiced", kind: "job", money: "invoiced", rule: "Invoice totals of these jobs.", check: jobs("Add up invoice totals") };
    case "paid":
      return { title: "Paid", kind: "job", money: "paid", rule: "Invoice totals minus balance owed.", check: jobs("Add up totals minus balances") };
    case "cb": {
      const what = { us: "We called back", customer: "They called us", hand: "Done by hand", open: "Still open" }[a] ?? a;
      return { title: a === "open" ? "Open call backs" : `Call backs: ${what}`, kind: "call", rule: "Missed calls and AI Callback tags. Open = no call back in 3 days.", check: calls("Filter: Inbound, no agent") };
    }
    case "us-median":
      return { title: "Usual wait for call back", kind: "call", median: true, rule: "Middle wait from missed call to our first call back (overnight counts from 7 am).", check: calls("Find our first call to each number") };
    case "us-speed":
    case "customer-speed":
      return {
        title: base === "us-speed" ? `Called back ${SPEED_LABEL[a] ?? a}` : `Called us again ${SPEED_LABEL[a] ?? a}`,
        kind: "call",
        share: ["In time", "All"],
        rule: base === "us-speed" ? "Share of our call backs made in this time." : "Share of callers who called us again in this time.",
        check: calls("Wait = time to next call from that number"),
      };
    case "speed-booking":
      return { title: `Booked, called back ${SPEED_LABEL[a] ?? a}`, kind: "call", share: ["Booked", "Call backs"], rule: "Booked = a job or Booked call within 3 days.", check: calls("Look for a job or Booked call within 3 days") };
    case "agent":
    case "agents":
      return {
        title: base === "agents" ? "Team booking rate" : `Booking rate: ${a}`,
        kind: "call",
        share: ["Booked", "Leads"],
        rule: `Booked ÷ (Booked + Unbooked) calls picked up.`,
        check: calls(`Filter: Inbound${base === "agents" ? "" : `, Agent ${a}`}, ${lead}`),
      };
    case "campaign": {
      const name = campaignName(a);
      if (b === "jobs") return { title: `Jobs: ${name}`, kind: "job", rule: `Jobs with campaign ${name}.`, check: jobs(`Filter: Campaign ${name}`) };
      if (b === "invoiced" || b === "paid") return { title: `${b === "paid" ? "Paid" : "Invoiced"}: ${name}`, kind: "job", money: b, rule: `Invoice totals${b === "paid" ? " minus balance" : ""} of ${name} jobs.`, check: jobs(`Filter: Campaign ${name}, add invoices`) };
      if (b === "conversion") return { title: `Conversion: ${name}`, kind: "call", share: ["Booked", "Leads"], rule: `Booked ÷ (Booked + Unbooked) calls.`, check: calls(`Filter: Inbound, ${name}, ${lead}`) };
      return { title: `Calls: ${name}`, kind: "call", rule: "Campaign on the call, or of the number dialed.", check: calls(`Filter: Inbound, Campaign ${name}`) };
    }
    case "funnel": {
      if (a === "money" || a === "paid")
        return { title: a === "paid" ? "Paid from leads" : "Invoiced from leads", kind: "call", money: a === "paid" ? "paid" : "invoiced", rule: `Invoices${a === "paid" ? " minus balance" : ""} of jobs from these leads.`, check: calls("Open each lead's job, add invoices") };
      const t = { leads: "Leads", reached: "Leads reached", jobs: "Leads booked", invoiced: "Leads invoiced" }[a] ?? a;
      return { title: t, kind: "call", share: a === "leads" ? undefined : [t, "Leads"], rule: "Lead = Booked/Unbooked or missed call. Job = on the call or within 3 days.", check: calls(`Filter: Inbound, ${lead}, plus missed calls`) };
    }
    case "life": {
      const matched = "Job = ServiceTitan link (confirmed), else same customer + location within 72 h (inferred).";
      const each = calls("Filter: Inbound. Open each call's job");
      if (a === "calls") return { title: "Leads from calls in (Cohort View)", kind: "call", share: ["Leads", "Calls in"], rule: "Lead = Booked/Unbooked, missed call, or any call that got a job.", check: calls("Filter: Inbound") };
      if (a === "leads") return { title: "Leads booked (Cohort View)", kind: "call", share: ["Booked", "Leads"], rule: matched, check: each };
      if (a === "booked") return { title: "Jobs booked (Cohort View)", kind: "job", rule: matched, check: each };
      if (a === "completed" || a === "canceled" || a === "open") {
        const t = { completed: "Completed", canceled: "Canceled", open: "Still open" }[a];
        return { title: `Jobs ${t.toLowerCase()} (Cohort View)`, kind: "job", rule: a === "open" ? "Jobs from these calls not yet Completed or Canceled." : `Jobs from these calls with status ${t}.`, check: each };
      }
      if (a === "invoiced") return { title: "Invoiced (Cohort View)", kind: "job", money: "invoiced", rule: "Invoice totals of the jobs from these calls.", check: each };
      if (a === "collected") return { title: "Collected (Cohort View)", kind: "job", money: "paid", rule: "Invoice totals minus balance owed, jobs from these calls.", check: each };
      if (a === "completed-not-invoiced") return { title: "Completed, not invoiced (Cohort View)", kind: "job", rule: "Completed jobs from these calls with no invoice above $0 (no-charge visits, or a bill not sent).", check: each };
      if (a === "has-invoice") return { title: "Jobs invoiced (Cohort View)", kind: "job", share: ["Invoiced", "Jobs"], rule: "Jobs from these calls with an invoice total above $0.", check: each };
      if (a === "paid-in-full") return { title: "Paid in full (Cohort View)", kind: "job", share: ["Paid in full", "Invoiced jobs"], rule: "Invoiced jobs with no balance left.", check: each };
      return null;
    }
    case "hot":
      return { title: `Hot leads: ${HOT_LABEL[a] ?? a}`, kind: "call", share: a === "total" || a === "notCalled" ? undefined : [HOT_LABEL[a] ?? a, "All"], rule: "Unbooked calls picked up. Lost = no booking in 7 days. Done = 3 tries or declined.", check: calls("Filter: Inbound + Unbooked") };
    case "sc": {
      if (a === "missed")
        return {
          title: { "": "Missed calls", abandoned: "Abandoned calls", missed: "Missed (no answer)", open: "Missed, still open", median: "Usual wait for call back" }[b] ?? "Missed calls",
          kind: "call",
          median: b === "median",
          rule: "Inbound calls nobody picked up.",
          check: calls("Filter: Inbound, no agent"),
        };
      if (a === "declined") return { title: "Unbooked calls", kind: "call", share: ["Unbooked", "Leads"], rule: `Unbooked ÷ (Booked + Unbooked).`, check: calls(`Filter: Inbound, ${lead}`) };
      if (a === "declined-reason") return { title: `Unbooked: ${b}`, kind: "call", rule: `Unbooked calls with reason ${b}.`, check: calls(`Filter: Unbooked, Reason ${b}`) };
      if (a === "followup") return { title: "Declined on follow-up", kind: "call", rule: "Hot lead tries ticked Declined.", check: calls("Open the call and read its memo") };
      if (a === "cancel") return { title: "Cancellation rate", kind: "job", share: ["Canceled", "Jobs"], rule: "Jobs created this week now Canceled.", check: jobs("Count status Canceled") };
      if (a === "cancel-reason") return { title: `Canceled: ${b}`, kind: "job", rule: `Canceled jobs with reason ${b}.`, check: jobs("Open each job to see its reason") };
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

/** Cohort View: jobs and money come only from jobs matched to the inbound calls (lib/stats/cohort.ts) */
const MATCHED = "Matched: ServiceTitan link (confirmed), else same customer + location within 72 h (inferred).";
function cohortRule(key: string, info: Describe, dates: string, campaignName: (k: string) => string): Describe {
  const [base, a, b] = key.split(":");
  const title = `${info.title} (Cohort View)`;
  const calls = (filter: string) => CALLS_CHECK(dates, filter);
  const each = "Open each call's job, or the customer's jobs";
  if (base === "jobs-created") return { ...info, title, kind: "job", rule: `Jobs from the inbound calls in these dates. ${MATCHED}`, check: calls(`Filter: Inbound. ${each}`) };
  if (base === "invoiced" || base === "paid") return { ...info, title, rule: `Invoice totals${base === "paid" ? " minus balance" : ""} of jobs from these calls, paid at any time.`, check: calls(`Filter: Inbound. ${each}`) };
  if (base === "campaign" && (b === "jobs" || b === "invoiced" || b === "paid")) {
    const name = campaignName(a);
    const what = b === "jobs" ? "Jobs" : `Invoice totals${b === "paid" ? " minus balance" : ""} of jobs`;
    return { ...info, title, rule: `${what} from ${name} calls. ${MATCHED}`, check: calls(`Filter: Inbound, Campaign ${name}. ${each}`) };
  }
  if (base === "funnel") return { ...info, title, rule: a === "money" || a === "paid" ? info.rule : `Lead = Booked/Unbooked or missed call. ${MATCHED}` };
  if (base === "sc" && a === "cancel") return { ...info, title, rule: `Of the jobs from this week's inbound calls, the share now Canceled. ${MATCHED}`, check: calls(`Filter: Inbound, this week. ${each}`) };
  if (base === "sc" && a === "cancel-reason") return { ...info, title, rule: `Jobs from this week's calls canceled with this reason.` };
  return info;
}

/** The proof list for one number, or null when the key is not a number we show */
export function buildProof(key: string, scope: ProofScope, d: Data): ProofResult | null {
  const from = scope.page === "stats" ? scope.from : scope.week;
  const to = scope.page === "stats" ? scope.to : Math.min(nyAddDays(scope.week, 7), d.now) - 1;
  const dates = `${fmt(from, "MMM d")} – ${fmt(to, "MMM d, yyyy")}`;
  const campaignName = (k: string) => (k === "none" ? "No campaign" : (d.campaigns.find((c) => String(c.id) === k)?.name ?? d.calls.find((c) => String(c.campaignId) === k)?.campaignName ?? `Campaign ${k}`));
  const described = describe(key, dates, campaignName);
  if (!described) return null;
  const cohort = !!scope.cohort && !key.startsWith("hot:");
  const info = cohort ? cohortRule(key, described, dates, campaignName) : described;

  /* ---------- Which records: from the same calculation as the page ---------- */
  const refs: ProofRef[] = [];
  // Money numbers are counted from the same jobs as their count
  const want = key === "invoiced" || key === "paid" ? "jobs-created" : key === "life:invoiced" || key === "life:collected" ? "life:booked" : key.replace(/^(campaign:.+):(invoiced|paid)$/, "$1:jobs").replace(/^funnel:(money|paid)$/, "funnel:jobs");
  const onlyCounted = /^funnel:(money|paid)$/.test(key);
  if (key.startsWith("hot:")) {
    const status = key.split(":")[1];
    const rows = buildHotLeads(d.calls, d.jobs, from, Math.min(to, d.now), d.syncedAt);
    const pool = status === "notCalled" ? rows.filter(isNotCalled) : rows;
    for (const r of pool) refs.push({ callId: r.callId, counted: hotCounts(r, status), detail: hotDetail(r) });
  } else if (scope.page === "stats") {
    computeStats({ calls: d.calls, jobs: d.jobs, invoices: d.invoices, campaigns: d.campaigns, from, to, syncedAt: d.syncedAt, cohort }, (k, ref) => {
      if (k === want && (!onlyCounted || ref.counted)) refs.push(onlyCounted ? { ...ref, counted: true } : ref);
    });
  } else {
    scoreWeek(scope.week, { ...d, cohort }, (k, ref) => {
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
  // Money: only the jobs that add to the total (a $0 job does not change it)
  if (info.money) {
    const field = info.money;
    for (let i = records.length - 1; i >= 0; i--) if (!records[i][field]) records.splice(i, 1);
  }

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
  if (r.bookedVia) parts.push(`via ${r.bookedVia}`);
  if (r.tries.length) parts.push(`${r.tries.length} ${r.tries.length === 1 ? "try" : "tries"}`);
  if (r.followUps) parts.push(`${r.followUps} follow-up`);
  if (r.reason) parts.push(r.reason);
  return parts.join(" · ");
}
