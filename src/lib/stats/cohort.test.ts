import { describe, expect, it } from "vitest";
import type { LiveCall } from "@/lib/callbacks/live";
import { nyTime } from "@/lib/time";
import { matchCohortJobs } from "./cohort";
import type { Job } from "./types";

const T0 = nyTime(2026, 12, 7, 10, 0);
const HOUR = 3_600_000;
let seq = 1;

const call = (over: Partial<LiveCall>): LiveCall => ({
  id: seq++,
  at: T0,
  direction: "inbound",
  callType: "Unbooked",
  durationSec: 60,
  from: "8645550101",
  to: "8645550000",
  agentName: "Small, Lexa",
  customerName: "Dana Whitfield",
  voicemail: false,
  active: true,
  callbackTag: false,
  customerId: 1,
  locationId: 10,
  ...over,
});
const job = (over: Partial<Job>): Job => ({ id: seq++, number: "J", customerId: 1, campaignId: null, leadCallId: null, status: "Scheduled", createdAt: T0 + HOUR, locationId: 10, ...over });

describe("matchCohortJobs", () => {
  it("takes the ServiceTitan link first, as confirmed", () => {
    const c = call({ callType: "Booked" });
    const linked = job({ leadCallId: c.id, createdAt: T0 + 100 * HOUR });
    const m = matchCohortJobs([c], [job({}), linked]).get(c.id);
    expect(m).toMatchObject({ job: { id: linked.id }, match: "confirmed" });
  });

  it("infers the same customer's job at the same location within 72 hours", () => {
    const c = call({});
    const j = job({ createdAt: T0 + 71 * HOUR });
    expect(matchCohortJobs([c], [j]).get(c.id)).toMatchObject({ job: { id: j.id }, match: "inferred" });
  });

  it("does not infer after 72 hours, at another location, for recalls, or for a job linked to another call", () => {
    const c = call({});
    const jobs = [
      job({ createdAt: T0 + 73 * HOUR }),
      job({ locationId: 11 }),
      job({ followUp: true }),
      job({ leadCallId: 999_999 }),
      job({ createdAt: T0 - HOUR }),
    ];
    expect(matchCohortJobs([c], jobs).size).toBe(0);
  });

  it("matches when either side has no location", () => {
    const c = call({ locationId: null });
    expect(matchCohortJobs([c], [job({ locationId: 11 })]).get(c.id)?.match).toBe("inferred");
  });

  it("gives each job to one call only, the earliest", () => {
    const first = call({});
    const second = call({ at: T0 + HOUR / 2 });
    const j = job({});
    const m = matchCohortJobs([second, first], [j]);
    expect(m.get(first.id)?.job.id).toBe(j.id);
    expect(m.has(second.id)).toBe(false);
  });

  it("never infers for calls that were not leads", () => {
    const c = call({ callType: "Not a lead" });
    expect(matchCohortJobs([c], [job({})]).size).toBe(0);
  });
});
