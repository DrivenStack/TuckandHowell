import { describe, expect, it } from "vitest";
import type { Job } from "@/lib/stats/types";
import { nyTime } from "@/lib/time";
import { buildHotLeads, HOT_LEAD_MS, summarizeHotLeads } from "./hot-leads";
import { addTry, type TryOutcome } from "./lead-touches";
import type { LiveCall } from "./live";

const T0 = nyTime(2026, 12, 1, 10, 0);
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
let seq = 1;

const call = (over: Partial<LiveCall>): LiveCall => ({
  id: seq++,
  at: T0,
  direction: "inbound",
  callType: "Unbooked",
  durationSec: 180,
  from: "8645550101",
  to: "8645559999",
  agentName: "Small, Lexa",
  customerName: "Dana Whitfield",
  voicemail: false,
  active: true,
  callbackTag: false,
  ...over,
});

const job = (over: Partial<Job>): Job => ({ id: seq++, number: "1001", customerId: null, campaignId: null, leadCallId: null, status: "Scheduled", createdAt: T0, ...over });

const leads = (calls: LiveCall[], jobs: Job[] = [], now = T0 + DAY) => buildHotLeads(calls, jobs, T0 - DAY, T0 + 2 * DAY, now);

describe("hot leads", () => {
  it("an answered Unbooked call is a hot lead; other call types are not", () => {
    const r = leads([
      call({ reason: "Price Shopping", memo: "Wants a quote for a water heater", campaignName: "Google LSA" }),
      call({ from: "8645550202", callType: "Booked" }),
      call({ from: "8645550303", callType: "Excused" }),
      call({ from: "8645550404", callType: "NotLead" }),
      // Nobody answered: that is a missed call (Callbacks), not a hot lead
      call({ from: "8645550505", agentName: null }),
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: "Hot", reason: "Price Shopping", memo: "Wants a quote for a water heater", campaign: "Google LSA", newCustomer: true, pickedUpBy: "CSR" });
    expect(r[0].lostAt).toBe(T0 + HOT_LEAD_MS);
  });

  it("leaves out Wrong Number and Don't Provide Service Needed, keeps every other reason", () => {
    const r = leads([
      call({ reason: "Wrong Number" }),
      call({ from: "8645550202", reason: "Don't Provide Service Needed" }),
      call({ from: "8645550303", reason: "Membership inquires" }),
      call({ from: "8645550404", reason: "Didn't Want To Pay Dispatch Fee" }),
    ]);
    expect(r.map((x) => x.reason).sort()).toEqual(["Didn't Want To Pay Dispatch Fee", "Membership inquires"]);
  });

  it("turns Lost after 7 days without a booking", () => {
    expect(leads([call({})], [], T0 + 7 * DAY - 1)[0].status).toBe("Hot");
    expect(leads([call({})], [], T0 + 7 * DAY)[0].status).toBe("Lost");
  });

  it("turns Booked when the customer gets a job after the call", () => {
    const [r] = leads([call({ customerId: 77 })], [job({ customerId: 77, number: "152120368", createdAt: T0 + 3 * 60 * MIN })]);
    expect(r).toMatchObject({ status: "Booked", bookedVia: "Job #152120368", bookedAt: T0 + 3 * 60 * MIN });
  });

  it("an older job for the same customer does not count", () => {
    expect(leads([call({ customerId: 77 })], [job({ customerId: 77, createdAt: T0 - DAY })])[0].status).toBe("Hot");
  });

  it("turns Booked on a later Booked call with the number, ours or theirs, even after it was lost", () => {
    expect(leads([call({}), call({ direction: "outbound", from: "8645559999", to: "(864) 555-0101", at: T0 + 60 * MIN, callType: "Booked" })])[0]).toMatchObject({
      status: "Booked",
      bookedVia: "Booked on our call",
    });
    expect(leads([call({}), call({ at: T0 + 9 * DAY, callType: "Booked" })], [], T0 + 10 * DAY)[0].status).toBe("Booked");
  });

  it("a new caller who gets a customer record on a later call is matched to that customer's job", () => {
    const r = leads([call({}), call({ at: T0 + DAY, callType: "Excused", customerId: 88 })], [job({ customerId: 88, createdAt: T0 + DAY + 5 * MIN })]);
    expect(r[0].status).toBe("Booked");
  });

  it("counts our follow-up calls and whether one reached them", () => {
    const [r] = leads([
      call({}),
      call({ direction: "outbound", from: "8645559999", to: "8645550101", at: T0 + 10 * MIN, callType: null, durationSec: 8, agentName: "Love, Jeff" }),
      call({ direction: "outbound", from: "8645559999", to: "8645550101", at: T0 + 90 * MIN, callType: null, durationSec: 95, agentName: "Love, Jeff" }),
    ]);
    expect(r).toMatchObject({ status: "Hot", followUps: 2, reached: true, lastFollowUpAt: T0 + 90 * MIN, lastFollowUpBy: "Love, Jeff" });
  });

  it("several Unbooked calls from one number are one lead: the latest, with the count", () => {
    const r = leads([call({}), call({ at: T0 + 2 * 60 * MIN, agentName: "Broccoli " })]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ at: T0 + 2 * 60 * MIN, calls: 2, pickedUpBy: "Broccoli AI", agentName: "Broccoli AI" });
  });

  it("summarizes hot, booked, lost and not called yet", () => {
    const rows = leads(
      [call({ customerId: 1 }), call({ from: "8645550202" }), call({ from: "8645550303", at: T0 - 20 * 60 * MIN })],
      [job({ customerId: 1, createdAt: T0 + MIN })],
      T0 + 7 * DAY - 10 * 60 * MIN,
    );
    expect(summarizeHotLeads(rows)).toEqual({ total: 3, hot: 1, booked: 1, lost: 1, done: 0, notCalled: 1 });
  });

  it("is Done after 3 tries, or sooner when the customer declines; Booked still wins", () => {
    const tried = (outcomes: TryOutcome[]) => outcomes.reduce<string | null>((m, o, i) => addTry(m, { n: i + 1, undo: false, outcome: o, note: "", at: T0 + (i + 1) * MIN, by: "lindsey" }), "Wants a quote");
    const r = leads(
      [
        call({ memo: tried(["No answer", "No answer"]) }),
        call({ from: "8645550202", memo: tried(["No answer", "No answer", "No answer"]) }),
        call({ from: "8645550303", memo: tried(["Declined"]) }),
        call({ from: "8645550404", customerId: 4, memo: tried(["Declined"]) }),
      ],
      [job({ customerId: 4, createdAt: T0 + 5 * MIN })],
    );
    const by = new Map(r.map((x) => [x.phone, x]));
    expect(by.get("(864) 555-0101")).toMatchObject({ status: "Hot", memo: "Wants a quote" });
    expect(by.get("(864) 555-0101")?.tries).toHaveLength(2);
    expect(by.get("(864) 555-0202")?.status).toBe("Done");
    expect(by.get("(864) 555-0303")?.status).toBe("Done");
    expect(by.get("(864) 555-0404")?.status).toBe("Booked");
    // A lead with a try ticked has been called, even if the call is not in ServiceTitan
    expect(summarizeHotLeads(r)).toMatchObject({ hot: 1, done: 2, booked: 1, notCalled: 0 });
  });
});
