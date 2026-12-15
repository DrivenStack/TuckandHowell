"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type ThemeChoice = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "th-theme";

interface AppState {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      theme: "system",
      setTheme: (theme) => set({ theme }),
    }),
    {
      name: "th-call-center",
      version: 5,
      // Older saved versions also had Done ticks; those are now saved in ServiceTitan with a reason
      migrate: (persisted) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        return { theme: p.theme ?? "system" } as AppState;
      },
      storage: createJSONStorage(() => {
        try {
          if (typeof window === "undefined") throw new Error("server");
          return window.localStorage;
        } catch {
          // No storage available: settings last for this visit only
          const mem = new Map<string, string>();
          return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
        }
      }),
      // Rehydrated after mount (see AppProviders) so server and first client render match.
      skipHydration: true,
      partialize: (s) => ({ theme: s.theme }),
    },
  ),
);
