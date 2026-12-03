/**
 * Who can sign in, from .env (server only). For now there is one fixed login:
 *   app_login_username       e.g. lindsey
 *   app_login_password_hash  scrypt hash, made with `node scripts/make-login.mjs`
 *   app_session_secret       random string that signs session cookies
 */
export const SESSION_COOKIE = "th_session";
/** Stay signed in for 7 days */
export const SESSION_MAX_AGE_S = 7 * 24 * 60 * 60;

const env = (name: string) => (process.env[name] ?? process.env[name.toUpperCase()] ?? "").trim();

export function authConfig() {
  return {
    username: env("app_login_username").toLowerCase(),
    passwordHash: env("app_login_password_hash"),
    secret: env("app_session_secret"),
  };
}

/** Only same-site paths, so the login page cannot be used to send people elsewhere */
export function safeNext(next: unknown): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") && !next.startsWith("/login") ? next : "/callbacks";
}
