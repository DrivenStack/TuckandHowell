"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { Action } from "@/lib/progress/actions";

/**
 * The progress board from /api/progress, and `act` to change it. Each change answers with the
 * whole new board, so the page always shows what is saved.
 */
export function useBoard<T>() {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/progress", { cache: "no-store" });
      const body = (await r.json().catch(() => ({}))) as T & { error?: string };
      if (!r.ok) throw new Error(body.error ?? "Could not load the progress board.");
      setData(body);
      setError(null);
    } catch (e) {
      setError(e instanceof TypeError ? "No connection. Try again." : e instanceof Error ? e.message : "Could not load the progress board.");
    }
  }, []);

  useEffect(() => {
    // Load once, then quietly refresh when the person comes back to the tab
    const first = window.setTimeout(load, 0);
    const onFocus = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearTimeout(first);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [load]);

  /** Save one change. Resolves true when saved; shows the reason in a toast when not. */
  const act = useCallback(async (action: Action): Promise<boolean> => {
    setBusy(true);
    try {
      const r = await fetch("/api/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      });
      const body = (await r.json().catch(() => ({}))) as T & { error?: string };
      if (!r.ok) {
        toast.error(body.error ?? "Could not save. Try again.");
        if (r.status === 409) void load();
        return false;
      }
      setData(body);
      return true;
    } catch {
      toast.error("No connection. Nothing was saved.");
      return false;
    } finally {
      setBusy(false);
    }
  }, [load]);

  return { data, error, busy, act, reload: load };
}
