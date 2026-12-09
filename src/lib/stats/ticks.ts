/**
 * Applies the Callbacks page's "Done?" ticks to the Stats numbers, so both pages agree.
 *
 * Same rule as the Callbacks page: a tick, when there is one, beats the data.
 *  - Still open by the data, ticked done: counts as "Done by hand".
 *  - Called back (by us or by them) by the data, but unticked by hand: counts as still open.
 * The ticks live in the browser (store/app.ts), so this runs in the browser on the server's numbers.
 */
import type { CallbackOutcome, LeadOutcome, StatsData } from "./types";

type Final = CallbackOutcome | "hand";

/** A call back's outcome after the ticks */
export function finalOutcome(callId: number, byData: CallbackOutcome, ticks: Record<string, boolean>): Final {
  const tick = ticks[String(callId)];
  if (tick === true && byData === "open") return "hand";
  if (tick === false && byData !== "open") return "open";
  return byData;
}

const LEAD_OUTCOME: Record<Final, LeadOutcome> = { us: "We called back", customer: "They called us", hand: "Done by hand", open: "Still open" };

export function applyTicks(data: StatsData, ticks: Record<string, boolean>): StatsData {
  if (!Object.keys(ticks).length) return data;

  const final = new Map<number, Final>();
  const outcomes = { us: 0, customer: 0, hand: 0, open: 0 };
  for (const c of data.callbacks) {
    const f = finalOutcome(c.callId, c.outcome, ticks);
    final.set(c.callId, f);
    outcomes[f]++;
  }

  // Re-count the trend: each call back goes in the bar its call came in, like on the server
  const pts = data.trend.points;
  const points = pts.map((p) => ({ ...p, us: 0, hand: 0, customer: 0, open: 0 }));
  for (const c of data.callbacks) {
    if (!pts.length || c.at < pts[0].start) continue;
    let i = pts.length - 1;
    while (i > 0 && pts[i].start > c.at) i--;
    points[i][final.get(c.callId) ?? c.outcome]++;
  }

  const leads = data.leads.map((l) => {
    const f = final.get(l.callId);
    return f ? { ...l, outcome: LEAD_OUTCOME[f] } : l;
  });

  return {
    ...data,
    outcomes,
    trend: { ...data.trend, points },
    leads,
    funnel: { ...data.funnel, reached: leads.filter((l) => l.outcome !== "Still open").length },
  };
}
