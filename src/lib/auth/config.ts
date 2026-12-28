/**
 * Who can sign in, from .env (server only). Three logins:
 *   app_login_username / app_login_password_hash             the Admin login (e.g. lindsey)
 *   app_superadmin_username / app_superadmin_password_hash   the Super Admin login (optional)
 *   app_team_username / app_team_password_hash               the DrivenStack team login (optional):
 *                            only the Review and Progress pages, none of the call center data
 *   app_session_secret       random string that signs session cookies
 * Hashes are scrypt, made with `node scripts/make-login.mjs`.
 */
export const SESSION_COOKIE = "th_session";
/** Stay signed in for 7 days */
export const SESSION_MAX_AGE_S = 7 * 24 * 60 * 60;

const env = (name: string) => (process.env[name] ?? process.env[name.toUpperCase()] ?? "").trim();

export type Role = "superadmin" | "admin" | "team";

export const ROLE_LABEL: Record<Role, string> = { superadmin: "Super Admin", admin: "Admin", team: "DrivenStack" };

export interface Account {
  username: string;
  passwordHash: string;
  role: Role;
}

/** The logins set up in .env (a login with no username or hash is left out) */
export function accounts(): Account[] {
  const list: Account[] = [
    { username: env("app_superadmin_username").toLowerCase(), passwordHash: env("app_superadmin_password_hash"), role: "superadmin" },
    { username: env("app_login_username").toLowerCase(), passwordHash: env("app_login_password_hash"), role: "admin" },
    { username: env("app_team_username").toLowerCase(), passwordHash: env("app_team_password_hash"), role: "team" },
  ];
  return list.filter((a) => a.username && a.passwordHash);
}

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
