import { NextResponse, type NextRequest } from "next/server";
import { authConfig, ROLE_LABEL, SESSION_COOKIE } from "@/lib/auth/config";
import { readToken } from "@/lib/auth/crypto";

/** GET /api/me: who is signed in and their role, for the header */
export async function GET(request: NextRequest) {
  const session = readToken(request.cookies.get(SESSION_COOKIE)?.value, authConfig().secret);
  if (!session) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const role = session.r ?? "admin";
  return NextResponse.json({ username: session.u, role, roleLabel: ROLE_LABEL[role] }, { headers: { "Cache-Control": "no-store" } });
}
