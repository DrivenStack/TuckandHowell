import { NextResponse, type NextRequest } from "next/server";
import { authConfig, SESSION_COOKIE } from "@/lib/auth/config";
import { readToken } from "@/lib/auth/crypto";
import { can, userFor } from "@/lib/auth/access";
import { buildProof, PROOF_KEY } from "@/lib/proof/build";
import type { ProofScope } from "@/lib/proof/types";
import { syncBusiness, syncCancellations } from "@/lib/servicetitan/business";
import { syncCalls } from "@/lib/servicetitan/calls";
import { ServiceTitanError } from "@/lib/servicetitan/client";
import { BOOKING_WINDOW_MS } from "@/lib/stats/compute";
import { MAX_WEEKS_BACK, weekStart } from "@/lib/stats/scorecard";
import { nyAddDays } from "@/lib/time";

/** Longest range one request may ask for (same as Stats) */
const MAX_RANGE_MS = 62 * 24 * 3_600_000;
/** The date picker goes 60 days back; older starts are refused, so one request cannot pull years of calls */
const OLDEST_MS = 63 * 24 * 3_600_000;

/**
 * GET /api/proof?key=<number>&from=<ms>&to=<ms>[&cohort=1]   (Stats and Hot leads)
 * GET /api/proof?key=<number>&week=<ms>           (Weekly Scorecard)
 * Every ServiceTitan record behind one number on the page, with the rule used and how to check
 * it in ServiceTitan. Super Admin only. Reads only; nothing is written to ServiceTitan.
 */
export async function GET(request: NextRequest) {
  const user = await userFor(readToken(request.cookies.get(SESSION_COOKIE)?.value, authConfig().secret));
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  if (!can(user, "proof.view")) return NextResponse.json({ error: "This login cannot see where numbers come from." }, { status: 403 });

  const params = request.nextUrl.searchParams;
  const key = params.get("key") ?? "";
  if (!PROOF_KEY.test(key)) return NextResponse.json({ error: "Unknown number." }, { status: 400 });
  const now = Date.now();

  let scope: ProofScope;
  if (params.has("week")) {
    const at = Number(params.get("week"));
    if (!Number.isFinite(at) || at > now || weekStart(at) < nyAddDays(weekStart(now), -7 * MAX_WEEKS_BACK)) {
      return NextResponse.json({ error: `Pick a week in the last ${MAX_WEEKS_BACK} weeks.` }, { status: 400 });
    }
    scope = { page: "scorecard", week: weekStart(at), cohort: params.get("cohort") === "1" };
  } else {
    const from = Number(params.get("from"));
    const to = Math.min(params.get("to") ? Number(params.get("to")) : now, now);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) return NextResponse.json({ error: "Pick a valid date range." }, { status: 400 });
    if (to - from > MAX_RANGE_MS) return NextResponse.json({ error: "Pick a range of 62 days or less." }, { status: 400 });
    if (from < now - OLDEST_MS) return NextResponse.json({ error: "Pick dates in the last 60 days." }, { status: 400 });
    scope = { page: "stats", from, to, cohort: params.get("cohort") === "1" };
  }

  try {
    // The same ServiceTitan data, synced the same way, as the page the number is on
    const from = scope.page === "stats" ? scope.from : nyAddDays(scope.week, -7);
    const [{ calls, syncedAt }, business, cancels] = await Promise.all([
      syncCalls(from),
      syncBusiness(from - BOOKING_WINDOW_MS),
      scope.page === "scorecard" ? syncCancellations(from) : Promise.resolve({ jobs: [], logs: [], reasons: {} }),
    ]);
    const proof = buildProof(key, scope, {
      calls,
      jobs: business.jobs,
      invoices: business.invoices,
      campaigns: business.campaigns,
      logs: cancels.logs,
      reasons: cancels.reasons,
      syncedAt,
      now: Date.now(),
    });
    if (!proof) return NextResponse.json({ error: "Unknown number." }, { status: 400 });
    return NextResponse.json(proof, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const status = err instanceof ServiceTitanError ? err.status : 502;
    const message = err instanceof ServiceTitanError ? err.message : "Could not reach ServiceTitan.";
    console.error("[api/proof]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: message }, { status });
  }
}
