/**
 * The weekly scorecard: missed calls, declined calls, cancellation rate and cancellation reasons,
 * for one week (Monday to Sunday, New York time) next to the week before. Pure functions.
 *
 *  - Missed calls: the same calls as the Callbacks page, typed Abandoned or Missed (inbound calls
 *    nobody picked up; Not a lead calls left out). Still open: nobody has called them back yet.
 *  - Declined calls: inbound lead calls where the caller did not book (ServiceTitan type Unbooked),
 *    out of all lead calls (Booked + Unbooked). Plus hot leads marked Declined on a follow-up try.
 *  - Cancellation rate: of the jobs created that week, the share that are now Canceled. Jobs
 *    canceled later still count against the week they were booked in.
 *  - Cancellation reasons: the reason picked in ServiceTitan when those jobs were canceled.
 *  - Cohort View (`cohort`): the cancellation rate is of the jobs that came from that week's inbound
 *    calls (matched as in cohort.ts, confirmed or inferred), whenever they were created.
 */
import { buildCallbackRows, type LiveCall } from "@/lib/callbacks/live";
import { readTries } from "@/lib/callbacks/lead-touches";
import { fmtElapsed } from "@/lib/format";
import type { ProofSink } from "@/lib/proof/types";
import { fmt, nyAddDays, nyStartOfDay, nyStartOfWeek } from "@/lib/time";
import { matchCohortJobs, matchDetail, type CohortMatch } from "./cohort";
import type { CancelLog, Job } from "./types";

export const NO_REASON = "No reason picked";

/** How many weeks back the scorecard goes */
export const MAX_WEEKS_BACK = 12;

export interface Count {
  name: string;
  count: number;
}

export interface CanceledJob {
  jobId: number;
  number: string;
  createdAt: number;
  canceledAt: number | null;
  reason: string;
  memo: string | null;
}

export interface WeekScore {
  /** Monday 12:00 am, New York */
  start: number;
  /** The next Monday 12:00 am (not included) */
  end: number;
  label: string;
  /** The week is still running */
  partial: boolean;
  missed: {
    total: number;
    abandoned: number;
    missed: number;
    stillOpen: number;
    /** Median wait until our first call back, for those we called back */
    medianReturnMs: number | null;
  };
  declined: {
    /** Lead calls the caller did not book (Unbooked) */
    total: number;
    /** All lead calls (Booked + Unbooked) */
    leadCalls: number;
    /** Call reasons on the declined calls, most first */
    reasons: Count[];
    /** Hot leads marked Declined on a follow-up try this week */
    onFollowUp: number;
  };
  cancellations: {
    /** Jobs created this week */
    jobs: number;
    /** Of those, how many are now Canceled */
    canceled: number;
    /** canceled ÷ jobs, or null with no jobs */
    rate: number | null;
    reasons: Count[];
    list: CanceledJob[];
  };
}

export interface Scorecard {
  week: WeekScore;
  prev: WeekScore;
  syncedAt: number;
  /** Cohort View: cancellations of jobs from each week's calls */
  cohort: boolean;
}

type WeekData = { calls: LiveCall[]; jobs: Job[]; logs: CancelLog[]; reasons: Record<number, string>; now: number; cohort?: boolean };

/** Monday 12:00 am (New York) of the week a time falls in */
export const weekStart = (ts: number) => nyStartOfDay(nyStartOfWeek(ts));

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const tally = (names: string[]): Count[] => {
  const m = new Map<string, number>();
  for (const n of names) m.set(n, (m.get(n) ?? 0) + 1);
  return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

/** `proof`, when given, is told every record behind every number (Super Admin proof lists) */
export function scoreWeek(start: number, d: WeekData, proof?: ProofSink): WeekScore {
  const end = nyAddDays(start, 7);
  const last = Math.min(end, d.now) - 1;
  const inWeek = (t: number) => t >= start && t < end;

  const missedRows = buildCallbackRows(d.calls, start, last).filter((r) => r.type === "Abandoned" || r.type === "Missed");
  const returns = missedRows.map((r) => r.returnMs).filter((x): x is number => x !== null);

  const inbound = d.calls.filter((c) => c.direction === "inbound" && inWeek(c.at));
  const unbooked = inbound.filter((c) => c.callType === "Unbooked");
  const booked = inbound.filter((c) => c.callType === "Booked");
  let onFollowUp = 0;
  for (const c of d.calls)
    for (const t of readTries(c.memo))
      if (t.outcome === "Declined" && inWeek(t.at)) {
        onFollowUp++;
        proof?.("sc:followup", { callId: c.id, at: t.at, detail: `Try ${t.n} declined · ${t.by}${t.note ? ` · ${t.note}` : ""}` });
      }

  // The latest cancel log per job says why it was canceled
  const logByJob = new Map<number, CancelLog>();
  for (const l of d.logs) {
    const cur = logByJob.get(l.jobId);
    if (!cur || l.at > cur.at) logByJob.set(l.jobId, l);
  }
  // Jobs created that week, or (Cohort View) the jobs from that week's inbound calls
  const matches = d.cohort ? matchCohortJobs(inbound, d.jobs) : null;
  const matchOf = new Map<number, CohortMatch>();
  for (const m of matches?.values() ?? []) matchOf.set(m.job.id, m);
  const created = matches ? [...matches.values()].map((m) => m.job) : d.jobs.filter((j) => inWeek(j.createdAt));
  const list: CanceledJob[] = created
    .filter((j) => j.status === "Canceled")
    .map((j) => {
      const log = logByJob.get(j.id);
      const reason = log?.reasonId != null ? (d.reasons[log.reasonId] ?? `Reason #${log.reasonId}`) : NO_REASON;
      return { jobId: j.id, number: j.number, createdAt: j.createdAt, canceledAt: log?.at ?? null, reason, memo: log?.memo ?? null };
    })
    .sort((a, b) => (b.canceledAt ?? b.createdAt) - (a.canceledAt ?? a.createdAt));

  if (proof) {
    for (const r of missedRows) {
      const how = r.done ? (r.doneBy === "us" ? `Called back${r.returnMs !== null ? ` after ${fmtElapsed(r.returnMs)}` : ""}` : r.doneBy === "customer" ? "They called us again" : "Marked done by hand") : "Still open";
      const ref = { callId: r.callId, detail: `${r.type} · ${how}` };
      proof("sc:missed", ref);
      proof(`sc:missed:${r.type === "Abandoned" ? "abandoned" : "missed"}`, ref);
      if (!r.done) proof("sc:missed:open", ref);
      if (r.returnMs !== null) proof("sc:missed:median", { ...ref, waitMs: r.returnMs });
    }
    for (const c of [...unbooked, ...booked]) {
      const reason = c.reason?.trim() || "No reason given";
      proof("sc:declined", { callId: c.id, counted: c.callType === "Unbooked", detail: c.callType === "Unbooked" ? `Reason: ${reason}` : undefined });
      if (c.callType === "Unbooked") proof(`sc:declined-reason:${reason}`, { callId: c.id, detail: `Reason: ${reason}` });
    }
    const canceled = new Map(list.map((j) => [j.jobId, j]));
    for (const j of created) {
      const x = canceled.get(j.id);
      const m = matchOf.get(j.id);
      const how = m ? matchDetail(m) : undefined;
      const why = x ? `Canceled: ${x.reason}${x.memo ? ` (${x.memo})` : ""}` : undefined;
      proof("sc:cancel", { jobId: j.id, callId: m?.call.id, counted: !!x, detail: [why, how].filter(Boolean).join(" · ") || undefined });
      if (x) proof(`sc:cancel-reason:${x.reason}`, { jobId: j.id, detail: `Canceled: ${x.reason}${x.memo ? ` (${x.memo})` : ""}` });
    }
  }

  return {
    start,
    end,
    label: `${fmt(start, "MMM d")} – ${fmt(nyAddDays(start, 6), "MMM d")}`,
    partial: d.now < end,
    missed: {
      total: missedRows.length,
      abandoned: missedRows.filter((r) => r.type === "Abandoned").length,
      missed: missedRows.filter((r) => r.type === "Missed").length,
      stillOpen: missedRows.filter((r) => !r.done).length,
      medianReturnMs: median(returns),
    },
    declined: {
      total: unbooked.length,
      leadCalls: unbooked.length + booked.length,
      reasons: tally(unbooked.map((c) => c.reason?.trim() || "No reason given")),
      onFollowUp,
    },
    cancellations: {
      jobs: created.length,
      canceled: list.length,
      rate: created.length ? list.length / created.length : null,
      reasons: tally(list.map((j) => j.reason)),
      list,
    },
  };
}

export function buildScorecard(start: number, d: WeekData & { syncedAt: number }): Scorecard {
  return { week: scoreWeek(start, d), prev: scoreWeek(nyAddDays(start, -7), d), syncedAt: d.syncedAt, cohort: !!d.cohort };
}
