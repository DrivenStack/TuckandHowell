/**
 * Proof for a number on the page: the ServiceTitan records it was counted from. Super Admin only.
 * Shared by the server (which builds it) and the browser (which shows it).
 */

/** What a proof list is for. The key says which number; the scope says which dates. */
/** cohort: the Cohort View (jobs and money only from the calls in; see lib/stats/cohort.ts) */
export type ProofScope = { page: "stats"; from: number; to: number; cohort?: boolean } | { page: "scorecard"; week: number; cohort?: boolean };

/** Something a proof collector is told: this record went into that number */
export interface ProofRef {
  callId?: number;
  jobId?: number;
  /** Part of the top of a share (booked of lead calls): false means it is only in the bottom */
  counted?: boolean;
  /** Why it counts, in plain words: "Called back after 12 min", the cancel reason, ... */
  detail?: string;
  /** A time other than the call's or job's own (when a follow-up try was ticked) */
  at?: number;
  /** For a median: the wait this record was counted with */
  waitMs?: number;
}

export type ProofSink = (key: string, ref: ProofRef) => void;

/** One ServiceTitan record behind a number */
export interface ProofRecord {
  callId: number | null;
  jobId: number | null;
  jobNumber: string | null;
  customerId: number | null;
  at: number;
  customer: string;
  phone: string;
  agent: string | null;
  callType: string | null;
  jobStatus: string | null;
  detail: string | null;
  /** Invoice total for the job, when money is part of the number */
  invoiced: number | null;
  paid: number | null;
  invoiceIds: number[];
  counted: boolean;
}

export interface ProofResult {
  key: string;
  /** What the number is, in plain words */
  title: string;
  /** The dates it covers, as shown on the page */
  dates: string;
  /** How it was counted */
  rule: string;
  /** How to find the same number in ServiceTitan */
  check: string[];
  /** The number as the page shows it */
  shown: string;
  /** For a share: the counted records over all records */
  share: { counted: number; total: number; countedLabel: string; totalLabel: string } | null;
  /** For money: totals of the listed records */
  money: { invoiced: number; paid: number } | null;
  /** "call" lists are ServiceTitan calls; "job" lists are jobs */
  kind: "call" | "job";
  records: ProofRecord[];
  syncedAt: number;
}
