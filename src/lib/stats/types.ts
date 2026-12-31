/** Shapes shared by the stats calculations (server) and the Stats page (browser). */

import type { HotLeadSummary } from "@/lib/callbacks/hot-leads";

export interface Job {
  id: number;
  number: string;
  customerId: number | null;
  campaignId: number | null;
  /** The call the job was booked from, when ServiceTitan linked one */
  leadCallId: number | null;
  status: string;
  createdAt: number;
  /** Service location of the job */
  locationId?: number | null;
  /** A recall or warranty visit for an earlier job: not a new service request */
  followUp?: boolean;
}

/** A job cancellation in ServiceTitan: which job, the reason picked, and the note typed */
export interface CancelLog {
  id: number;
  jobId: number;
  reasonId: number | null;
  memo: string | null;
  at: number;
}

export interface Invoice {
  id: number;
  jobId: number;
  total: number;
  balance: number;
  date: number;
}

export interface Campaign {
  id: number;
  name: string;
  category: string | null;
  /** Tracking numbers, last 10 digits */
  numbers: string[];
}

export interface Bucket {
  id: string;
  label: string;
  /** 1 (best) to 5 (worst) */
  level: 1 | 2 | 3 | 4 | 5;
  count: number;
}

export interface SpeedBookingRow {
  id: string;
  label: string;
  level: 1 | 2 | 3 | 4 | 5;
  /** Call backs we made in this time */
  calls: number;
  /** Of those, how many led to a booking within 3 days */
  booked: number;
  rate: number;
}

export interface TrendPoint {
  start: number;
  label: string;
  /** Call backs from this time nobody has called back yet */
  open: number;
}

export interface CampaignRow {
  key: string;
  name: string;
  category: string | null;
  /** Inbound calls to the campaign's numbers */
  calls: number;
  /** Calls typed Booked or Unbooked (ServiceTitan's lead calls) */
  leadCalls: number;
  bookedCalls: number;
  /** Booked calls / lead calls */
  conversion: number;
  /** Jobs created with this campaign */
  jobs: number;
  invoiced: number;
  paid: number;
}

export type LeadOutcome = "Answered" | "We called back" | "They called us" | "Done by hand" | "Still open";

export interface LeadRow {
  callId: number;
  at: number;
  customerName: string;
  phone: string;
  campaign: string;
  outcome: LeadOutcome;
  job: { id: number; number: string; status: string; createdAt: number } | null;
  /** How the job was linked: booked on this call, or for this customer within 3 days */
  jobLink: "call" | "customer" | null;
  invoiced: number;
  paid: number;
}

export interface AgentCounts {
  /** Inbound calls the agent picked up */
  pickedUp: number;
  /** Of those, lead calls: the caller wanted work (typed Booked or Unbooked) */
  leadCalls: number;
  /** Of those, calls typed Booked */
  booked: number;
}

export interface AgentRow extends AgentCounts {
  name: string;
  months: Record<string, AgentCounts>;
}

/** The cohort's path: calls in -> leads -> jobs booked -> job outcome -> invoiced -> collected */
export interface Lifecycle {
  calls: number;
  /** Callers who wanted work or needed a call back, plus any call that got a job */
  leads: number;
  /** Jobs from those calls (one per call) */
  booked: number;
  confirmed: number;
  inferred: number;
  completed: number;
  canceled: number;
  /** Scheduled, dispatched, working or on hold */
  open: number;
  /** Completed jobs with no invoice above $0: work done, nothing billed */
  completedNotInvoiced: number;
  /** Jobs with an invoice total above $0, and that money */
  invoicedJobs: number;
  invoiced: number;
  /** Jobs with nothing left to pay, and the money collected on all jobs */
  paidJobs: number;
  collected: number;
}

export interface StatsData {
  from: number;
  to: number;
  syncedAt: number;
  /** Cohort View: jobs and money only from the inbound calls in these dates (see stats/cohort.ts) */
  cohort: boolean;
  /** Cohort View: how the jobs were tied to the calls */
  matches: { confirmed: number; inferred: number } | null;
  /** Cohort View: where the calls in went, step by step (see computeStats) */
  lifecycle: Lifecycle | null;
  totals: {
    inboundCalls: number;
    /** Inbound calls the CSR typed Booked in ServiceTitan (the number Lace reports as booked) */
    bookedCalls: number;
    leads: number;
    jobsBooked: number;
    invoiced: number;
    paid: number;
  };
  /** hand: marked done by hand on the Callbacks page, with a reason saved in ServiceTitan */
  outcomes: { us: number; customer: number; hand: number; open: number };
  usSpeed: { buckets: Bucket[]; medianMs: number | null };
  customerSpeed: { buckets: Bucket[]; medianMs: number | null };
  trend: { unit: "hour" | "day"; points: TrendPoint[] };
  speedVsBooking: SpeedBookingRow[];
  campaigns: CampaignRow[];
  /** ServiceTitan's campaigns list has not loaded yet: calls are matched only by the campaign on the call */
  campaignsPending?: boolean;
  funnel: { leads: number; reached: number; jobs: number; invoicedJobs: number; invoiced: number; paid: number };
  leads: LeadRow[];
  hotLeads: HotLeadSummary;
  agents: AgentRow[];
  months: { key: string; label: string }[];
}
