"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { authConfig, safeNext, SESSION_COOKIE, SESSION_MAX_AGE_S } from "./config";
import { createToken, safeEqual, verifyPassword } from "./crypto";
import { getAccess, homeOf, type AppUser } from "./access";
import { audit } from "./audit";
import { db, dbEnabled } from "@/lib/db/supabase";

export interface LoginState {
  error?: string;
  username?: string;
}

/** Failed sign-ins per browser address: after 5 in 15 minutes, wait until the window passes */
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60_000;
const g = globalThis as unknown as { __loginFails?: Map<string, { count: number; first: number }> };
const fails = (g.__loginFails ??= new Map());

/** Wrong passwords from this address in the window: from the database (shared by every server), else memory */
async function recentFails(ip: string, now: number): Promise<{ count: number; first: number }> {
  if (dbEnabled()) {
    try {
      const rows = await db<{ at: string }[]>("GET", "login_attempts", { select: "at", ip: `eq.${ip}`, ok: "eq.false", at: `gte.${new Date(now - WINDOW_MS).toISOString()}`, order: "at.asc" });
      return { count: rows.length, first: rows.length ? Date.parse(rows[0].at) : now };
    } catch {
      /* fall back to this server's memory */
    }
  }
  const f = fails.get(ip);
  return f && now - f.first < WINDOW_MS ? f : { count: 0, first: now };
}

async function recordAttempt(ip: string, username: string, ok: boolean, now: number) {
  if (!ok) {
    const f = fails.get(ip);
    const fresh = !f || now - f.first >= WINDOW_MS;
    fails.set(ip, { count: fresh ? 1 : f.count + 1, first: fresh ? now : f.first });
  } else fails.delete(ip);
  if (!dbEnabled()) return;
  try {
    await db("POST", "login_attempts", {}, { ip, username: username.slice(0, 80), ok });
  } catch {
    /* a missed log line never blocks sign-in */
  }
}

export async function login(_prev: LoginState | undefined, form: FormData): Promise<LoginState> {
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!username || !password) return { error: "Enter your username and password.", username };

  const cfg = authConfig();
  const access = await getAccess();
  if (!access.users.size || !cfg.secret) {
    console.error("[auth] Login is not set up: users in Supabase (or .env) and app_session_secret are needed");
    return { error: "Sign-in is not set up on the server yet.", username };
  }

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "local";
  const now = Date.now();
  const f = await recentFails(ip, now);
  if (f.count >= MAX_FAILS) {
    const mins = Math.max(1, Math.ceil((WINDOW_MS - (now - f.first)) / 60_000));
    return { error: `Too many wrong tries. Try again in ${mins} min.`, username };
  }

  // Check the password against every login, even for an unknown username, so timing gives nothing away
  let account: AppUser | null = null;
  for (const a of access.users.values()) {
    const passwordOk = verifyPassword(password, a.passwordHash);
    if (safeEqual(username, a.username) && passwordOk) account = a;
  }
  if (!account || !account.active) {
    await recordAttempt(ip, username, false, now);
    return { error: "That username or password is not right.", username };
  }
  const home = homeOf(account);
  if (!home) return { error: "This login has no pages yet. Ask the Super Admin to give it access.", username };

  await recordAttempt(ip, username, true, now);
  if (account.id) {
    await db("PATCH", "app_users", { id: `eq.${account.id}` }, { last_login_at: new Date(now).toISOString() }).catch(() => {});
    await audit(account, "user.login", "app_users", account.id);
  }

  (await cookies()).set(SESSION_COOKIE, createToken({ u: account.username, r: account.role, exp: now + SESSION_MAX_AGE_S * 1000 }, cfg.secret), {
    httpOnly: true,
    // HTTPS only once the site is served over HTTPS (local testing runs on plain http)
    secure: (h.get("x-forwarded-proto") ?? "").split(",")[0].trim() === "https",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_S,
  });
  // Back to the page they asked for; the proxy sends them to their own first page if they cannot open it
  const asked = form.get("next");
  redirect(asked ? safeNext(asked) : home);
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
