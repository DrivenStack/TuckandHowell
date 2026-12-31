/**
 * Cohort View: the inbound calls that came in during the dates picked, followed through to their
 * jobs, cancellations and money, whenever those happened. Pure functions.
 *
 * Which job came from which call:
 *  1. Confirmed: the job ServiceTitan links to the call (booked on the call).
 *  2. Inferred, only when a lead call has no linked job: the first job created for the same
 *     customer within 72 hours after the call, at the same service location when both are known.
 *     Recall and warranty visits are not new service requests and are never matched.
 * Each job is matched to one call only. Confirmed links are taken first, then calls oldest first.
 */
import { typeOf, type LiveCall } from "@/lib/callbacks/live";
import { DAY } from "@/lib/time";
import type { Job } from "./types";

/** How long after a call its customer's job can still be inferred to come from it */
export const COHORT_MATCH_MS = 3 * DAY;

export type MatchKind = "confirmed" | "inferred";

export interface CohortMatch {
  call: LiveCall;
  job: Job;
  match: MatchKind;
}

const LEAD_TYPES = new Set(["Booked", "Unbooked"]);

/** A caller who wanted work (typed Booked or Unbooked), or one we owed a call back */
export const isLeadCall = (c: LiveCall) => c.direction === "inbound" && ((c.callType !== null && LEAD_TYPES.has(c.callType)) || typeOf(c) !== null);

/** Jobs for the cohort calls, by call id. `calls`: the cohort (inbound calls in the dates picked). */
export function matchCohortJobs(calls: LiveCall[], jobs: Job[]): Map<number, CohortMatch> {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const byLeadCall = new Map<number, Job>();
  const byCustomer = new Map<number, Job[]>();
  for (const j of jobs) {
    if (j.leadCallId) byLeadCall.set(j.leadCallId, j);
    if (j.customerId && !j.followUp) {
      const arr = byCustomer.get(j.customerId) ?? [];
      arr.push(j);
      byCustomer.set(j.customerId, arr);
    }
  }
  for (const arr of byCustomer.values()) arr.sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);

  const ordered = [...calls].sort((a, b) => a.at - b.at || a.id - b.id);
  const out = new Map<number, CohortMatch>();
  const claimed = new Set<number>();
  for (const c of ordered) {
    const j = (c.jobId ? byId.get(c.jobId) : undefined) ?? byLeadCall.get(c.id);
    if (j && !claimed.has(j.id)) {
      claimed.add(j.id);
      out.set(c.id, { call: c, job: j, match: "confirmed" });
    }
  }
  // Jobs linked to some other call belong to that call, even one outside the cohort
  const linkedElsewhere = new Set(jobs.filter((j) => j.leadCallId).map((j) => j.id));
  for (const c of ordered) {
    if (out.has(c.id) || !c.customerId || !isLeadCall(c)) continue;
    const end = c.at + COHORT_MATCH_MS;
    const j = (byCustomer.get(c.customerId) ?? []).find(
      (x) =>
        !claimed.has(x.id) &&
        !linkedElsewhere.has(x.id) &&
        x.createdAt >= c.at &&
        x.createdAt <= end &&
        (!c.locationId || !x.locationId || c.locationId === x.locationId),
    );
    if (j) {
      claimed.add(j.id);
      out.set(c.id, { call: c, job: j, match: "inferred" });
    }
  }
  return out;
}

/** A short line for proof lists: how the job was tied to the call */
export const matchDetail = (m: CohortMatch) =>
  m.match === "confirmed" ? `Job #${m.job.number} · confirmed (booked on the call)` : `Job #${m.job.number} · inferred (same customer${m.call.locationId && m.job.locationId ? " and location" : ""} within 72 hours)`;
