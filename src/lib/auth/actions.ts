"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { accounts, authConfig, safeNext, SESSION_COOKIE, SESSION_MAX_AGE_S } from "./config";
import { createToken, safeEqual, verifyPassword } from "./crypto";

export interface LoginState {
  error?: string;
  username?: string;
}

/** Failed sign-ins per browser address: after 5 in 15 minutes, wait until the window passes */
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60_000;
const g = globalThis as unknown as { __loginFails?: Map<string, { count: number; first: number }> };
const fails = (g.__loginFails ??= new Map());

export async function login(_prev: LoginState | undefined, form: FormData): Promise<LoginState> {
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const next = safeNext(form.get("next"));
  if (!username || !password) return { error: "Enter your username and password.", username };

  const cfg = authConfig();
  const logins = accounts();
  if (!logins.length || !cfg.secret) {
    console.error("[auth] Login is not set up: app_login_username, app_login_password_hash and app_session_secret are needed in .env");
    return { error: "Sign-in is not set up on the server yet.", username };
  }

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "local";
  const now = Date.now();
  const f = fails.get(ip);
  if (f && now - f.first < WINDOW_MS && f.count >= MAX_FAILS) {
    const mins = Math.ceil((WINDOW_MS - (now - f.first)) / 60_000);
    return { error: `Too many wrong tries. Try again in ${mins} min.`, username };
  }

  // Check the password against every login, even for an unknown username, so timing gives nothing away
  let account: (typeof logins)[number] | null = null;
  for (const a of logins) {
    const passwordOk = verifyPassword(password, a.passwordHash);
    if (safeEqual(username, a.username) && passwordOk) account = a;
  }
  if (!account) {
    const fresh = !f || now - f.first >= WINDOW_MS;
    fails.set(ip, { count: fresh ? 1 : f.count + 1, first: fresh ? now : f.first });
    return { error: "That username or password is not right.", username };
  }

  fails.delete(ip);
  (await cookies()).set(SESSION_COOKIE, createToken({ u: account.username, r: account.role, exp: now + SESSION_MAX_AGE_S * 1000 }, cfg.secret), {
    httpOnly: true,
    // HTTPS only once the site is served over HTTPS (local testing runs on plain http)
    secure: (h.get("x-forwarded-proto") ?? "").split(",")[0].trim() === "https",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_S,
  });
  redirect(next);
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
