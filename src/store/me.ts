"use client";

import { create } from "zustand";

/** Who is signed in, as /api/me says (set by the app shell). Only used to show or hide things:
 *  the server checks the permission again on every request that needs it. */
export interface Me {
  username: string;
  displayName: string;
  /** roles.key: "superadmin", "admin", "team", or a role added later */
  role: string;
  roleLabel: string;
  /** permissions.key list, e.g. "proof.view" */
  permissions: string[];
  /** Their first page */
  home: string | null;
}

export const useMeStore = create<{ me: Me | null; set: (me: Me | null) => void }>()((set) => ({
  me: null,
  set: (me) => set({ me }),
}));

/** Does the signed-in person have any of these permissions? */
export const useCan = (...anyOf: string[]) => useMeStore((s) => !!s.me && anyOf.some((p) => s.me!.permissions.includes(p)));

/** Verify buttons and ServiceTitan Call IDs */
export const useIsSuperAdmin = () => useCan("proof.view");
