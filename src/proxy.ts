import { NextResponse, type NextRequest } from "next/server";
import { authConfig, SESSION_COOKIE } from "@/lib/auth/config";
import { readToken } from "@/lib/auth/crypto";

/**
 * Every page and API call needs a signed-in session, except the login page.
 * Not signed in: pages go to /login (and come back after), API calls get 401.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const session = readToken(request.cookies.get(SESSION_COOKIE)?.value, authConfig().secret);

  if (pathname === "/login") {
    // Already signed in: skip the form
    return session ? NextResponse.redirect(new URL("/callbacks", request.url)) : NextResponse.next();
  }
  if (session) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const login = new URL("/login", request.url);
  if (pathname !== "/" && pathname !== "/callbacks") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except Next.js build files and static files (icons, images)
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico|txt|webmanifest)$).*)"],
};
