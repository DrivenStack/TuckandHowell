import { NextResponse, type NextRequest } from "next/server";
import { authConfig, SESSION_COOKIE } from "@/lib/auth/config";
import { readToken } from "@/lib/auth/crypto";
import { homeOf, userFor } from "@/lib/auth/access";

/** GET /api/me: who is signed in, their role and what they can see, for the menu */
export async function GET(request: NextRequest) {
  const user = await userFor(readToken(request.cookies.get(SESSION_COOKIE)?.value, authConfig().secret));
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  return NextResponse.json(
    { username: user.username, displayName: user.displayName, role: user.role, roleLabel: user.roleLabel, permissions: [...user.permissions], home: homeOf(user) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
