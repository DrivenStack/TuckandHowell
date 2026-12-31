import { NextResponse, type NextRequest } from "next/server";
import { authConfig, SESSION_COOKIE } from "@/lib/auth/config";
import { readToken } from "@/lib/auth/crypto";
import { syncBusiness } from "@/lib/servicetitan/business";
import { syncCalls } from "@/lib/servicetitan/calls";
import { ServiceTitanError } from "@/lib/servicetitan/client";
import { BOOKING_WINDOW_MS, computeStats } from "@/lib/stats/compute";

/** Longest range one request may ask for */
const MAX_RANGE_MS = 62 * 24 * 3_600_000;
/** The date picker goes 60 days back; older starts are refused, so one request cannot pull years of calls */
const OLDEST_MS = 63 * 24 * 3_600_000;

/**
 * GET /api/stats?from=<ms>&to=<ms>
 * Everything on the Stats page for calls between `from` and `to`, from ServiceTitan calls,
 * jobs, invoices and campaigns. Jobs and invoices made after `to` still count for leads in it.
 */
export async function GET(request: NextRequest) {
  // Signed-in users only (the proxy checks this too)
  if (!readToken(request.cookies.get(SESSION_COOKIE)?.value, authConfig().secret)) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const params = request.nextUrl.searchParams;
  const now = Date.now();
  const from = Number(params.get("from"));
  const to = Math.min(params.get("to") ? Number(params.get("to")) : now, now);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) {
    return NextResponse.json({ error: "Pick a valid date range." }, { status: 400 });
  }
  if (to - from > MAX_RANGE_MS) {
    return NextResponse.json({ error: "Pick a range of 62 days or less." }, { status: 400 });
  }
  if (from < now - OLDEST_MS) {
    return NextResponse.json({ error: "Pick dates in the last 60 days." }, { status: 400 });
  }
  try {
    const [{ calls, syncedAt }, business] = await Promise.all([
      syncCalls(from),
      // Jobs and invoices are synced from a few days before, to catch jobs booked just before a call
      syncBusiness(from - BOOKING_WINDOW_MS),
    ]);
    const cohort = request.nextUrl.searchParams.get("cohort") === "1";
    const stats = computeStats({ calls, ...business, from, to, syncedAt, cohort });
    return NextResponse.json({ ...stats, campaignsPending: business.campaignsPending }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const status = err instanceof ServiceTitanError ? err.status : 502;
    const message = err instanceof ServiceTitanError ? err.message : "Could not reach ServiceTitan.";
    console.error("[api/stats]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: message }, { status });
  }
}
