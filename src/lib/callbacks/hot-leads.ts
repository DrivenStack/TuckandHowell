/**
 * Hot leads from real ServiceTitan calls. Pure functions, safe on server and client.
 *
 * A hot lead is a caller who asked for new work and did not book:
 *  - an inbound call that ServiceTitan types "Unbooked" (a lead call that was not booked),
 *  - picked up by someone (a CSR or Broccoli AI),
 *  - except calls whose reason says it was never real work ("Wrong Number", "Don't Provide Service Needed").
 * It stays Hot for 7 days from the call. It turns Booked as soon as that customer has a job
 * created after the call, or that phone number has a Booked call after it. Not booked within
 * 7 days: Lost. A lead booked after it was lost still turns Booked.
 * Each lead gets up to 3 follow-up tries, ticked on the Hot leads page and saved in the call memo
 * (lead-touches.ts). After 3 tries, or when the customer declines, it is Done and leaves the Hot list.
 * Booked still wins over Done.
 * Several Unbooked calls from one number in the range are one lead: the latest call, with the
 * number of times they called.
 */
import type { Job } from "@/lib/stats/types";
import { DAY } from "@/lib/time";
import { readTries, triesFinished, type LeadTry } from "./lead-touches";
import { callNote, formatPhone, isAiAgent, phoneKey, pickedUpBy, REACHED_MIN_SECONDS, type LiveCall, type PickedUpBy } from "./live";

/** A hot lead turns Lost this long after the call if it is still not booked */
export const HOT_LEAD_DAYS = 7;
export const HOT_LEAD_MS = HOT_LEAD_DAYS * DAY;

/** Call reasons that mean the caller never wanted work from us */
const NOT_NEW_WORK = /wrong number|(don'?t|do not) provide/i;

/** Done: all 3 follow-up tries made, or the customer declined */
export type HotLeadStatus = "Hot" | "Booked" | "Done" | "Lost";
export const HOT_LEAD_STATUSES: HotLeadStatus[] = ["Hot", "Booked", "Done", "Lost"];

export interface HotLeadRow {
  id: string;
  callId: number;
  at: number;
  phone: string;
  customerName: string;
  /** No ServiceTitan customer record yet: someone new */
  newCustomer: boolean;
  lengthSec: number;
  /** Unbooked calls from this number in the range (1 = just this call) */
  calls: number;
  pickedUpBy: PickedUpBy;
  /** Agent who answered, as in ServiceTitan ("Small, Lexa"); "Broccoli AI" for the AI */
  agentName: string | null;
  /** ServiceTitan call reason, e.g. "Price Shopping" */
  reason: string | null;
  /** The Call Memo (Broccoli AI's summary or the CSR's note), without ServiceTitan's automatic notes */
  memo: string | null;
  campaign: string | null;
  status: HotLeadStatus;
  /** When it turns (or turned) Lost if it is not booked */
  lostAt: number;
  bookedAt: number | null;
  /** How we know it booked: the job number, or the booked call */
  bookedVia: string | null;
  /** Our outbound calls to the number after the lead call (until it booked) */
  followUps: number;
  lastFollowUpAt: number | null;
  lastFollowUpBy: string | null;
  /** One of our follow-up calls lasted 20 seconds or more */
  reached: boolean;
  /** Follow-up tries ticked on the Hot leads page (saved in the call memo), oldest first */
  tries: LeadTry[];
}

export const isHotLeadCall = (c: LiveCall) =>
  c.direction === "inbound" && c.callType === "Unbooked" && !!c.agentName && !NOT_NEW_WORK.test(c.reason ?? "");

export function buildHotLeads(calls: LiveCall[], jobs: Job[], from: number, to: number, now: number): HotLeadRow[] {
  const numberOf = (c: LiveCall) => phoneKey(c.direction === "outbound" ? c.to : c.from);

  // Every call per phone number, oldest first
  const byPhone = new Map<string, LiveCall[]>();
  for (const c of calls) {
    const k = numberOf(c);
    if (!k) continue;
    const arr = byPhone.get(k);
    if (arr) arr.push(c);
    else byPhone.set(k, [c]);
  }
  for (const arr of byPhone.values()) arr.sort((a, b) => a.at - b.at);

  const jobsByCustomer = new Map<number, Job[]>();
  const jobByLeadCall = new Map<number, Job>();
  const jobById = new Map<number, Job>();
  for (const j of jobs) {
    jobById.set(j.id, j);
    if (j.leadCallId) jobByLeadCall.set(j.leadCallId, j);
    if (!j.customerId) continue;
    const arr = jobsByCustomer.get(j.customerId);
    if (arr) arr.push(j);
    else jobsByCustomer.set(j.customerId, [j]);
  }

  // The latest Unbooked call per number in the range is the lead
  const latest = new Map<string, { call: LiveCall; count: number }>();
  for (const c of calls) {
    if (c.at < from || c.at > to || !isHotLeadCall(c)) continue;
    const k = phoneKey(c.from);
    if (!k) continue;
    const cur = latest.get(k);
    if (!cur) latest.set(k, { call: c, count: 1 });
    else latest.set(k, { call: c.at > cur.call.at ? c : cur.call, count: cur.count + 1 });
  }

  const rows: HotLeadRow[] = [];
  for (const [k, { call: c, count }] of latest) {
    const later = (byPhone.get(k) ?? []).filter((x) => x.at > c.at && x.id !== c.id);

    // Booked? Earliest of: a job ServiceTitan linked to the call, a job for the customer after
    // the call, or a Booked call with the number after it.
    let bookedAt: number | null = null;
    let bookedVia: string | null = null;
    const consider = (at: number, via: string) => {
      if (bookedAt === null || at < bookedAt) {
        bookedAt = at;
        bookedVia = via;
      }
    };
    const direct = (c.jobId ? jobById.get(c.jobId) : undefined) ?? jobByLeadCall.get(c.id);
    if (direct) consider(Math.max(direct.createdAt, c.at), `Job #${direct.number}`);
    // The caller may only get a customer record on a later call, so check those customers too
    const customers = new Set<number>();
    if (c.customerId) customers.add(c.customerId);
    for (const x of later) if (x.customerId) customers.add(x.customerId);
    for (const id of customers) for (const j of jobsByCustomer.get(id) ?? []) if (j.createdAt >= c.at) consider(j.createdAt, `Job #${j.number}`);
    for (const x of later) if (x.callType === "Booked") consider(x.at, x.direction === "outbound" ? "Booked on our call" : "Booked when they called again");

    let followUps = 0;
    let lastFollowUpAt: number | null = null;
    let lastFollowUpBy: string | null = null;
    let reached = false;
    for (const x of later) {
      if (x.direction !== "outbound") continue;
      if (bookedAt !== null && x.at > bookedAt) break;
      followUps++;
      lastFollowUpAt = x.at;
      lastFollowUpBy = x.agentName;
      if (x.durationSec >= REACHED_MIN_SECONDS) reached = true;
    }

    const lostAt = c.at + HOT_LEAD_MS;
    const tries = readTries(c.memo);
    rows.push({
      id: `hl_${c.id}`,
      callId: c.id,
      at: c.at,
      phone: formatPhone(c.from),
      customerName: c.customerName || "Unknown caller",
      newCustomer: !c.customerId,
      lengthSec: c.durationSec,
      calls: count,
      pickedUpBy: pickedUpBy(c.agentName),
      agentName: c.agentName ? (isAiAgent(c.agentName) ? "Broccoli AI" : c.agentName.trim()) : null,
      reason: c.reason?.trim() || null,
      memo: callNote({ memo: c.memo, reason: null }),
      campaign: c.campaignName?.trim() || null,
      status: bookedAt !== null ? "Booked" : triesFinished(tries) ? "Done" : now >= lostAt ? "Lost" : "Hot",
      lostAt,
      bookedAt,
      bookedVia,
      followUps,
      lastFollowUpAt,
      lastFollowUpBy,
      reached,
      tries,
    });
  }
  return rows.sort((a, b) => b.at - a.at);
}

export interface HotLeadSummary {
  total: number;
  hot: number;
  booked: number;
  lost: number;
  /** Finished: 3 tries made, or the customer declined */
  done: number;
  /** Hot leads nobody has called yet */
  notCalled: number;
}

/** Still hot, and we have not called them since (no call in ServiceTitan, no try ticked) */
export const isNotCalled = (r: HotLeadRow) => r.status === "Hot" && r.followUps === 0 && r.tries.length === 0;

export function summarizeHotLeads(rows: HotLeadRow[]): HotLeadSummary {
  const hot = rows.filter((r) => r.status === "Hot");
  return {
    total: rows.length,
    hot: hot.length,
    booked: rows.filter((r) => r.status === "Booked").length,
    lost: rows.filter((r) => r.status === "Lost").length,
    done: rows.filter((r) => r.status === "Done").length,
    notCalled: rows.filter(isNotCalled).length,
  };
}
