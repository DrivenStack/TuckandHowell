/**
 * Who can sign in and what each person can see and do. Server only.
 *
 * From Supabase (app_users, roles, role_permissions, user_permission_overrides), read at most once
 * a minute: a new user, a changed role or a disabled login takes effect within a minute, with no
 * code change. Without Supabase (or before any user is in app_users) the three logins in .env
 * are used with the built-in permissions below, so nobody is locked out.
 */
import { accounts, ROLE_LABEL } from "./config";
import type { Session } from "./crypto";
import { db, dbEnabled } from "@/lib/db/supabase";

export const PERMISSIONS = [
  "page.callcenter_stats",
  "page.callbacks",
  "page.scorecard",
  "callbacks.mark_done",
  "hot_leads.log_try",
  "proof.view",
  "page.progress",
  "progress.mark_ask_done",
  "progress.send_feedback",
  "progress.preview",
  "page.review",
  "progress.edit",
  "menu.soon_departments",
  "users.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** The same as the starting data in Supabase; used only when the database is not set up */
const CALL_CENTER: Permission[] = ["page.callcenter_stats", "page.callbacks", "page.scorecard", "callbacks.mark_done", "hot_leads.log_try"];
export const BUILT_IN: Record<string, Permission[]> = {
  superadmin: [...CALL_CENTER, "proof.view", "page.progress", "progress.mark_ask_done", "progress.send_feedback", "menu.soon_departments", "users.manage"],
  admin: CALL_CENTER,
  team: ["progress.preview", "page.review", "progress.edit"],
};

export interface AppUser {
  /** app_users.id (null for a .env login) */
  id: string | null;
  username: string;
  displayName: string;
  role: string;
  roleLabel: string;
  passwordHash: string;
  active: boolean;
  permissions: Set<string>;
}

interface Access {
  users: Map<string, AppUser>;
  byId: Map<string, AppUser>;
  source: "supabase" | "env";
}

const TTL_MS = 60_000;
const g = globalThis as unknown as { __access?: { at: number; data: Access } };

function fromEnv(): Access {
  const users = new Map<string, AppUser>();
  for (const a of accounts()) {
    users.set(a.username, {
      id: null,
      username: a.username,
      displayName: a.username,
      role: a.role,
      roleLabel: ROLE_LABEL[a.role],
      passwordHash: a.passwordHash,
      active: true,
      permissions: new Set(BUILT_IN[a.role] ?? []),
    });
  }
  return { users, byId: new Map(), source: "env" };
}

async function fromDb(): Promise<Access> {
  const [roles, links, rows, overrides] = await Promise.all([
    db<{ key: string; label: string }[]>("GET", "roles", { select: "key,label" }),
    db<{ role_key: string; permission_key: string }[]>("GET", "role_permissions", { select: "role_key,permission_key" }),
    db<{ id: string; username: string; display_name: string; password_hash: string; role_key: string; is_active: boolean }[]>("GET", "app_users", {
      select: "id,username,display_name,password_hash,role_key,is_active",
    }),
    db<{ user_id: string; permission_key: string; allowed: boolean }[]>("GET", "user_permission_overrides", { select: "user_id,permission_key,allowed" }),
  ]);
  // No users yet: keep the .env logins working until they are copied in (scripts/users.mjs import)
  if (!rows.length) return fromEnv();
  const label = new Map(roles.map((r) => [r.key, r.label]));
  const perms = new Map<string, Set<string>>();
  for (const l of links) perms.set(l.role_key, (perms.get(l.role_key) ?? new Set()).add(l.permission_key));
  const users = new Map<string, AppUser>();
  const byId = new Map<string, AppUser>();
  for (const r of rows) {
    const p = new Set(perms.get(r.role_key) ?? []);
    for (const o of overrides) {
      if (o.user_id !== r.id) continue;
      if (o.allowed) p.add(o.permission_key);
      else p.delete(o.permission_key);
    }
    const u: AppUser = { id: r.id, username: r.username.toLowerCase(), displayName: r.display_name || r.username, role: r.role_key, roleLabel: label.get(r.role_key) ?? r.role_key, passwordHash: r.password_hash, active: r.is_active, permissions: p };
    users.set(u.username, u);
    byId.set(r.id, u);
  }
  return { users, byId, source: "supabase" };
}

/** Everyone who can sign in, with their permissions (cached for a minute) */
export async function getAccess(): Promise<Access> {
  const cached = g.__access;
  if (cached && Date.now() - cached.at < TTL_MS) return cached.data;
  if (!dbEnabled()) return (g.__access = { at: Date.now(), data: fromEnv() }).data;
  try {
    return (g.__access = { at: Date.now(), data: await fromDb() }).data;
  } catch (err) {
    // Database down: keep the last good copy; with none, the .env logins
    console.error("[access] could not read users", err instanceof Error ? err.message : err);
    if (cached) return cached.data;
    return fromEnv();
  }
}

/** Read the users again on the next request (after a change) */
export function invalidateAccess() {
  g.__access = undefined;
}

/** The signed-in person, or null when their login was removed or switched off */
export async function userFor(session: Session | null): Promise<AppUser | null> {
  if (!session) return null;
  const u = (await getAccess()).users.get(session.u.toLowerCase());
  return u && u.active ? u : null;
}

export const can = (user: AppUser | null, ...anyOf: string[]) => !!user && anyOf.some((p) => user.permissions.has(p));

/** What a page or API needs (any one of these). null: any signed-in person. */
export function requiredFor(pathname: string): string[] | null {
  const at = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (pathname === "/") return ["page.callcenter_stats"];
  if (at("/callbacks")) return ["page.callbacks"];
  if (at("/scorecard")) return ["page.scorecard"];
  if (at("/progress")) return ["page.progress", "progress.preview"];
  if (at("/review")) return ["page.review"];
  if (at("/api/stats")) return ["page.callcenter_stats"];
  if (at("/api/callbacks/done")) return ["callbacks.mark_done"];
  // The live call list feeds every call center page
  if (at("/api/callbacks")) return ["page.callbacks", "page.callcenter_stats", "page.scorecard"];
  if (at("/api/hot-leads/try")) return ["hot_leads.log_try"];
  if (at("/api/hot-leads")) return ["page.callbacks", "page.callcenter_stats"];
  if (at("/api/scorecard")) return ["page.scorecard"];
  if (at("/api/proof")) return ["proof.view"];
  if (at("/api/progress")) return ["page.progress", "progress.preview", "page.review"];
  return null;
}

/** The first page this person can open (where they land after signing in), or null for none */
export function homeOf(user: AppUser): string | null {
  const pages: [string, string[]][] = [
    ["/callbacks", ["page.callbacks"]],
    ["/", ["page.callcenter_stats"]],
    ["/scorecard", ["page.scorecard"]],
    ["/review", ["page.review"]],
    ["/progress", ["page.progress", "progress.preview"]],
  ];
  return pages.find(([, p]) => can(user, ...p))?.[0] ?? null;
}
