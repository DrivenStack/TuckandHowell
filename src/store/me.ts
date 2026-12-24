"use client";

import { create } from "zustand";

/** Who is signed in, as /api/me says (set by the app shell). Only used to show or hide things:
 *  the server checks the role again on every request that needs it. */
export interface Me {
  username: string;
  role: "superadmin" | "admin";
  roleLabel: string;
}

export const useMeStore = create<{ me: Me | null; set: (me: Me | null) => void }>()((set) => ({
  me: null,
  set: (me) => set({ me }),
}));

export const useIsSuperAdmin = () => useMeStore((s) => s.me?.role === "superadmin");
