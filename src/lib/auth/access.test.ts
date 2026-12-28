import { describe, expect, it } from "vitest";
import { BUILT_IN, can, homeOf, PERMISSIONS, requiredFor, type AppUser } from "./access";
import { supabaseUrl } from "@/lib/db/supabase";

const user = (role: string): AppUser => ({ id: null, username: role, displayName: role, role, roleLabel: role, passwordHash: "", active: true, permissions: new Set(BUILT_IN[role]) });

describe("who can open what", () => {
  it("matches the starting permissions in Supabase", () => {
    for (const list of Object.values(BUILT_IN)) for (const p of list) expect(PERMISSIONS).toContain(p);
  });

  it("keeps each role on its own pages", () => {
    const [sa, admin, team] = [user("superadmin"), user("admin"), user("team")];
    const opens = (u: AppUser, path: string) => {
      const needs = requiredFor(path);
      return !needs || can(u, ...needs);
    };
    expect(["/", "/callbacks", "/scorecard", "/progress", "/api/proof"].every((p) => opens(sa, p))).toBe(true);
    expect(opens(sa, "/review")).toBe(false);
    expect(["/", "/callbacks", "/scorecard", "/api/hot-leads/try", "/api/callbacks/done"].every((p) => opens(admin, p))).toBe(true);
    expect(["/progress", "/review", "/api/proof", "/api/progress"].some((p) => opens(admin, p))).toBe(false);
    expect(["/review", "/progress", "/api/progress", "/api/me"].every((p) => opens(team, p))).toBe(true);
    expect(["/", "/callbacks", "/api/stats", "/api/callbacks", "/api/proof"].some((p) => opens(team, p))).toBe(false);
  });

  it("lands each person on their first page", () => {
    expect(homeOf(user("admin"))).toBe("/callbacks");
    expect(homeOf(user("team"))).toBe("/review");
    expect(homeOf({ ...user("admin"), permissions: new Set() })).toBeNull();
  });
});

describe("the Supabase address", () => {
  it("accepts the API address or the dashboard link", () => {
    expect(supabaseUrl("https://abcdefghijklmnop.supabase.co/")).toBe("https://abcdefghijklmnop.supabase.co");
    expect(supabaseUrl("https://supabase.com/dashboard/project/abcdefghijklmnop")).toBe("https://abcdefghijklmnop.supabase.co");
  });
});
