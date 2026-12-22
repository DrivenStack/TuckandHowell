import { NextResponse, type NextRequest } from "next/server";
import { authConfig, SESSION_COOKIE } from "@/lib/auth/config";
import { readToken } from "@/lib/auth/crypto";
import { cleanNote, NOTE_MAX } from "@/lib/callbacks/done-note";
import { MAX_TRIES, TRY_OUTCOMES, type TryOutcome } from "@/lib/callbacks/lead-touches";
import { markLeadTry } from "@/lib/servicetitan/calls";
import { ServiceTitanError } from "@/lib/servicetitan/client";

/**
 * POST /api/hot-leads/try  { callId, n, outcome, note?, undo? }
 * Saves follow-up try n (1 to 3) on a hot lead, or unticks the last try (undo: true).
 * Saved in the lead call's memo in ServiceTitan, so every device shows the same.
 */
export async function POST(request: NextRequest) {
  // Signed-in users only (the proxy checks this too)
  const session = readToken(request.cookies.get(SESSION_COOKIE)?.value, authConfig().secret);
  if (!session) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { callId?: unknown; n?: unknown; outcome?: unknown; note?: unknown; undo?: unknown } | null;
  const callId = body?.callId;
  const n = body?.n;
  if (!body || typeof callId !== "number" || !Number.isSafeInteger(callId) || callId <= 0 || typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_TRIES) {
    return NextResponse.json({ error: "That lead could not be found." }, { status: 400 });
  }
  const undo = body.undo === true;
  const outcome = body.outcome as TryOutcome;
  if (!undo && !TRY_OUTCOMES.includes(outcome)) return NextResponse.json({ error: "Pick what happened on the call." }, { status: 400 });
  const note = typeof body.note === "string" ? cleanNote(body.note) : "";
  if (note.length > NOTE_MAX) return NextResponse.json({ error: `Keep the note under ${NOTE_MAX} characters.` }, { status: 400 });

  try {
    await markLeadTry(callId, { n, undo, outcome: undo ? "No answer" : outcome, note: undo ? "" : note, by: session.u });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const status = err instanceof ServiceTitanError ? err.status : 502;
    const message = err instanceof ServiceTitanError ? err.message : "Could not reach ServiceTitan.";
    console.error("[api/hot-leads/try]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: message }, { status });
  }
}
