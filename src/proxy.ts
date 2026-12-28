import { NextResponse, type NextRequest } from "next/server";
import { authConfig, SESSION_COOKIE } from "@/lib/auth/config";
import { readToken } from "@/lib/auth/crypto";
import { can, homeOf, requiredFor, userFor } from "@/lib/auth/access";

/**
 * Every page and API call needs a signed-in session, except the login page.
 * Not signed in: pages go to /login (and come back after), API calls get 401.
 *
 * What each person can open comes from their role's permissions (lib/auth/access.ts, from
 * Supabase): a page they cannot open sends them to their own first page; an API call gets 403.
 * A login removed or switched off in the database is signed out within a minute.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const session = readToken(request.cookies.get(SESSION_COOKIE)?.value, authConfig().secret);
  const user = await userFor(session);

  if (pathname === "/login") {
    // Already signed in: skip the form
    const home = user ? homeOf(user) : null;
    return home ? NextResponse.redirect(new URL(home, request.url)) : NextResponse.next();
  }

  if (!user) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    const login = new URL("/login", request.url);
    if (pathname !== "/" && pathname !== "/callbacks") login.searchParams.set("next", pathname + search);
    const res = NextResponse.redirect(login);
    // A session for a login that was removed or switched off: forget it
    if (session) res.cookies.delete(SESSION_COOKIE);
    return res;
  }

  const needs = requiredFor(pathname);
  if (!needs || can(user, ...needs)) return NextResponse.next();

  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "This login cannot see that." }, { status: 403 });
  const home = homeOf(user);
  if (!home) return new NextResponse("This login has no pages yet. Ask the Super Admin to give it access.", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return NextResponse.redirect(new URL(home, request.url));
}

export const config = {
  // Everything except Next.js build files and static files (icons, images)
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico|txt|webmanifest)$).*)"],
};
