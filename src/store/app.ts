"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type ThemeChoice = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "th-theme";

/** Activity View: what happened in the dates picked. Cohort View: what became of the calls that came in then. */
export type ReportView = "activity" | "cohort";

interface AppState {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
  view: ReportView;
  setView: (view: ReportView) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      theme: "system",
      setTheme: (theme) => set({ theme }),
      view: "activity",
      setView: (view) => set({ view }),
    }),
    {
      name: "th-call-center",
      version: 6,
      // Older saved versions also had Done ticks; those are now saved in ServiceTitan with a reason
      migrate: (persisted) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        return { theme: p.theme ?? "system", view: p.view === "cohort" ? "cohort" : "activity" } as AppState;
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
      partialize: (s) => ({ theme: s.theme, view: s.view }),
    },
  ),
);
