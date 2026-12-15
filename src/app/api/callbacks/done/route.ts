import { NextResponse, type NextRequest } from "next/server";
import { authConfig, SESSION_COOKIE } from "@/lib/auth/config";
import { readToken } from "@/lib/auth/crypto";
import { cleanNote, noteProblem } from "@/lib/callbacks/done-note";
import { markCallback } from "@/lib/servicetitan/calls";
import { ServiceTitanError } from "@/lib/servicetitan/client";

/**
 * POST /api/callbacks/done  { callId, done, note }
 * Marks a call back done by hand, with a reason, or puts it back on the list (done: false).
 * Saved in the call's memo in ServiceTitan, so every device shows the same.
 */
export async function POST(request: NextRequest) {
  // Signed-in users only (the proxy checks this too)
  const session = readToken(request.cookies.get(SESSION_COOKIE)?.value, authConfig().secret);
  if (!session) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { callId?: unknown; done?: unknown; note?: unknown } | null;
  const callId = body?.callId;
  if (!body || typeof callId !== "number" || !Number.isSafeInteger(callId) || callId <= 0 || typeof body.done !== "boolean") {
    return NextResponse.json({ error: "That call could not be found." }, { status: 400 });
  }
  const note = typeof body.note === "string" ? cleanNote(body.note) : "";
  const problem = body.done ? noteProblem(note) : null;
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  try {
    await markCallback(callId, { done: body.done, note: body.done ? note : "", by: session.u });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const status = err instanceof ServiceTitanError ? err.status : 502;
    const message = err instanceof ServiceTitanError ? err.message : "Could not reach ServiceTitan.";
    console.error("[api/callbacks/done]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: message }, { status });
  }
}
