import { NextResponse, type NextRequest } from "next/server";
import { authConfig, SESSION_COOKIE } from "@/lib/auth/config";
import { readToken } from "@/lib/auth/crypto";
import { syncCancellations } from "@/lib/servicetitan/business";
import { syncCalls } from "@/lib/servicetitan/calls";
import { ServiceTitanError } from "@/lib/servicetitan/client";
import { buildScorecard, MAX_WEEKS_BACK, weekStart } from "@/lib/stats/scorecard";
import { nyAddDays } from "@/lib/time";

/**
 * GET /api/scorecard?week=<ms>[&cohort=1]
 * The weekly scorecard for the week (Monday to Sunday, New York) containing `week`, and the week
 * before it, live from ServiceTitan (read only). Defaults to this week.
 */
export async function GET(request: NextRequest) {
  // Signed-in users only (the proxy checks this too)
  if (!readToken(request.cookies.get(SESSION_COOKIE)?.value, authConfig().secret)) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const now = Date.now();
  const param = request.nextUrl.searchParams.get("week");
  const at = param ? Number(param) : now;
  const thisWeek = weekStart(now);
  if (!Number.isFinite(at) || at > now || weekStart(at) < nyAddDays(thisWeek, -7 * MAX_WEEKS_BACK)) {
    return NextResponse.json({ error: `Pick a week in the last ${MAX_WEEKS_BACK} weeks.` }, { status: 400 });
  }
  const start = weekStart(at);
  const from = nyAddDays(start, -7);
  try {
    const [{ calls, syncedAt }, { jobs, logs, reasons }] = await Promise.all([syncCalls(from), syncCancellations(from)]);
    const cohort = request.nextUrl.searchParams.get("cohort") === "1";
    const card = buildScorecard(start, { calls, jobs, logs, reasons, now: Date.now(), syncedAt, cohort });
    return NextResponse.json(card, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const status = err instanceof ServiceTitanError ? err.status : 502;
    const message = err instanceof ServiceTitanError ? err.message : "Could not reach ServiceTitan.";
    console.error("[api/scorecard]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: message }, { status });
  }
}
