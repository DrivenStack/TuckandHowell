"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { HotLeadRow } from "@/lib/callbacks/hot-leads";
import type { CallbackRow } from "@/lib/callbacks/live";
import type { Scorecard } from "@/lib/stats/scorecard";
import type { StatsData } from "@/lib/stats/types";
import { rangeFromPreset, type Range, type RangePreset } from "@/lib/range";
import { useLiveStore } from "@/store/live";

/* ---------------- Clock ---------------- */

const TICK_MS = 30_000;
let clockNow = 0;
const clockListeners = new Set<() => void>();
let clockTimer: number | undefined;

function subscribeClock(cb: () => void) {
  clockListeners.add(cb);
  if (clockTimer === undefined) {
    clockNow = Date.now();
    clockTimer = window.setInterval(() => {
      clockNow = Date.now();
      clockListeners.forEach((l) => l());
    }, TICK_MS);
  }
  return () => {
    clockListeners.delete(cb);
    if (!clockListeners.size && clockTimer !== undefined) {
      window.clearInterval(clockTimer);
      clockTimer = undefined;
    }
  };
}

/** Current time, updated every 30 seconds. 0 during server render. */
export function useNow(): number {
  return useSyncExternalStore(
    subscribeClock,
    () => clockNow || (clockNow = Date.now()),
    () => 0,
  );
}

export function useLocalRange(preset: RangePreset, custom: { from: number; to: number } | null): Range {
  const now = useNow();
  return useMemo(() => rangeFromPreset(preset, now || 0, custom ?? undefined), [preset, custom, now]);
}

/* ---------------- Live call backs from ServiceTitan ---------------- */

/** How often the page asks for new calls and call backs */
export const POLL_MS = 15_000;

export interface LiveCallbacks {
  status: "loading" | "ready" | "error";
  rows: CallbackRow[];
  syncedAt: number;
  error: string | null;
  /** Rows that turned done since the previous check (someone called back) */
  justDone: string[];
  /** Calls that appeared since the previous check */
  justAdded: string[];
  /** Ask the server again now (after something was saved) */
  reload: () => Promise<void>;
}

/**
 * Call backs for a date range, kept up to date by asking the server every 15 seconds
 * (and right away when the tab becomes visible again). A range that ends now stays open-ended,
 * so new calls appear as they come in.
 */
export function useLiveCallbacks(range: Range | null): LiveCallbacks {
  const [state, setState] = useState<Omit<LiveCallbacks, "reload"> & { key: string }>({ status: "loading", rows: [], syncedAt: 0, error: null, justDone: [], justAdded: [], key: "" });
  const loadNow = useRef<(() => Promise<void>) | null>(null);
  const reload = useCallback(async () => loadNow.current?.(), []);
  const report = useLiveStore((s) => s.report);
  const router = useRouter();
  const now = useNow();
  // A range that reaches the current time (today, last 7 days...) stays open-ended
  const openEnded = range ? (now || range.to) - range.to < 5 * 60_000 : true;
  const key = range ? `${range.from}:${openEnded ? "now" : range.to}` : "";

  useEffect(() => {
    if (!key) return;
    const [from, to] = key.split(":");
    let alive = true;
    let timer: number | undefined;
    let latest = 0;
    const load = async () => {
      window.clearTimeout(timer);
      const turn = ++latest;
      try {
        const url = `/api/callbacks?from=${from}${to === "now" ? "" : `&to=${to}`}`;
        const res = await fetch(url, { cache: "no-store" });
        if (res.status === 401) {
          // Session ended (signed out elsewhere or expired): back to the login page
          router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
          return;
        }
        const body = (await res.json()) as { rows?: CallbackRow[]; syncedAt?: number; error?: string };
        // A newer check has started since: its answer is the one to show
        if (!alive || turn !== latest) return;
        if (!res.ok || !body.rows) throw new Error(body.error ?? `HTTP ${res.status}`);
        const fresh = body.rows;
        setState((cur) => {
          // Compare with the previous check of the same range
          const before = cur.key === key ? new Map(cur.rows.map((r) => [r.id, r])) : null;
          const justDone = before ? fresh.filter((r) => r.done && before.get(r.id)?.done === false).map((r) => r.id) : [];
          const justAdded = before ? fresh.filter((r) => !before.has(r.id)).map((r) => r.id) : [];
          return { status: "ready", rows: fresh, syncedAt: body.syncedAt ?? Date.now(), error: null, justDone, justAdded, key };
        });
        report({ syncedAt: body.syncedAt, status: "live" });
      } catch (err) {
        if (!alive || turn !== latest) return;
        const message = err instanceof Error ? err.message : "Could not reach ServiceTitan.";
        setState((cur) => ({ ...cur, status: cur.key === key && cur.rows.length ? "ready" : "error", error: message, key }));
        report({ status: "error", error: message });
      } finally {
        if (alive && turn === latest && document.visibilityState === "visible") timer = window.setTimeout(load, POLL_MS);
      }
    };
    loadNow.current = load;
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
      else window.clearTimeout(timer);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      loadNow.current = null;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, report, router]);

  // Rows from a previous range are not shown while the new range loads
  if (state.key !== key) return { status: "loading", rows: [], syncedAt: state.syncedAt, error: null, justDone: [], justAdded: [], reload };
  return { status: state.status, rows: state.rows, syncedAt: state.syncedAt, error: state.error, justDone: state.justDone, justAdded: state.justAdded, reload };
}

/* ---------------- Stats ---------------- */

/** Stats change slowly (jobs, invoices), so they refresh every minute */
export const STATS_POLL_MS = 60_000;

export interface LiveStats {
  status: "loading" | "ready" | "error";
  data: StatsData | null;
  error: string | null;
}

/** Everything on the Stats page for a date range, refreshed every minute while the tab is visible.
 *  cohort: jobs and money only from the inbound calls in the range (see lib/stats/compute.ts). */
export function useLiveStats(range: Range | null, cohort = false): LiveStats {
  const [state, setState] = useState<LiveStats & { key: string }>({ status: "loading", data: null, error: null, key: "" });
  const report = useLiveStore((s) => s.report);
  const router = useRouter();
  const now = useNow();
  const openEnded = range ? (now || range.to) - range.to < 5 * 60_000 : true;
  const key = range ? `${range.from}:${openEnded ? "now" : range.to}:${cohort ? 1 : 0}` : "";

  useEffect(() => {
    if (!key) return;
    const [from, to, coh] = key.split(":");
    let alive = true;
    let timer: number | undefined;
    const load = async () => {
      window.clearTimeout(timer);
      try {
        const res = await fetch(`/api/stats?from=${from}${to === "now" ? "" : `&to=${to}`}${coh === "1" ? "&cohort=1" : ""}`, { cache: "no-store" });
        if (res.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
          return;
        }
        const body = (await res.json()) as StatsData & { error?: string };
        if (!alive) return;
        if (!res.ok || !body.totals) throw new Error(body.error ?? `HTTP ${res.status}`);
        setState({ status: "ready", data: body, error: null, key });
        report({ syncedAt: body.syncedAt, status: "live" });
      } catch (err) {
        if (!alive) return;
        const message = err instanceof Error ? err.message : "Could not reach ServiceTitan.";
        setState((cur) => ({ ...cur, status: cur.key === key && cur.data ? "ready" : "error", error: message, key }));
        report({ status: "error", error: message });
      } finally {
        if (alive && document.visibilityState === "visible") timer = window.setTimeout(load, STATS_POLL_MS);
      }
    };
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
      else window.clearTimeout(timer);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, report, router]);

  if (state.key !== key) return { status: "loading", data: null, error: null };
  return { status: state.status, data: state.data, error: state.error };
}

/* ---------------- Live hot leads ---------------- */

/** How often the page asks for new hot leads (bookings from the jobs export update every minute) */
export const HOT_LEADS_POLL_MS = 30_000;

export interface LiveHotLeads {
  status: "loading" | "ready" | "error";
  rows: HotLeadRow[];
  error: string | null;
  /** Ask again now (after saving a follow-up try) */
  reload: () => Promise<void>;
}

/** Hot leads for a date range, refreshed every 30 seconds while the tab is visible */
export function useLiveHotLeads(range: Range | null): LiveHotLeads {
  const [state, setState] = useState<Omit<LiveHotLeads, "reload"> & { key: string }>({ status: "loading", rows: [], error: null, key: "" });
  const loadNow = useRef<(() => Promise<void>) | null>(null);
  const reload = useCallback(async () => loadNow.current?.(), []);
  const report = useLiveStore((s) => s.report);
  const router = useRouter();
  const now = useNow();
  const openEnded = range ? (now || range.to) - range.to < 5 * 60_000 : true;
  const key = range ? `${range.from}:${openEnded ? "now" : range.to}` : "";

  useEffect(() => {
    if (!key) return;
    const [from, to] = key.split(":");
    let alive = true;
    let timer: number | undefined;
    let latest = 0;
    const load = async () => {
      window.clearTimeout(timer);
      const turn = ++latest;
      try {
        const res = await fetch(`/api/hot-leads?from=${from}${to === "now" ? "" : `&to=${to}`}`, { cache: "no-store" });
        if (res.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
          return;
        }
        const body = (await res.json()) as { rows?: HotLeadRow[]; syncedAt?: number; error?: string };
        if (!alive || turn !== latest) return;
        if (!res.ok || !body.rows) throw new Error(body.error ?? `HTTP ${res.status}`);
        setState({ status: "ready", rows: body.rows, error: null, key });
        if (body.syncedAt) report({ syncedAt: body.syncedAt, status: "live" });
      } catch (err) {
        if (!alive || turn !== latest) return;
        const message = err instanceof Error ? err.message : "Could not reach ServiceTitan.";
        setState((cur) => ({ ...cur, status: cur.key === key && cur.status !== "loading" ? "ready" : "error", error: message, key }));
      } finally {
        if (alive && turn === latest && document.visibilityState === "visible") timer = window.setTimeout(load, HOT_LEADS_POLL_MS);
      }
    };
    loadNow.current = load;
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
      else window.clearTimeout(timer);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      loadNow.current = null;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, report, router]);

  if (state.key !== key) return { status: "loading", rows: [], error: null, reload };
  return { status: state.status, rows: state.rows, error: state.error, reload };
}

/* ---------------- Live weekly scorecard ---------------- */

/** How often the scorecard asks for new numbers */
export const SCORECARD_POLL_MS = 60_000;

export interface LiveScorecard {
  status: "loading" | "ready" | "error";
  data: Scorecard | null;
  error: string | null;
}

/** The scorecard for the week starting `week` (Monday, New York), refreshed every minute while visible.
 *  cohort: cancellations of jobs from that week's calls (see lib/stats/scorecard.ts). */
export function useLiveScorecard(week: number | null, cohort = false): LiveScorecard {
  const [state, setState] = useState<LiveScorecard & { key: string }>({ status: "loading", data: null, error: null, key: "" });
  const report = useLiveStore((s) => s.report);
  const router = useRouter();
  const key = week ? `${week}:${cohort ? 1 : 0}` : "";

  useEffect(() => {
    if (!key) return;
    let alive = true;
    let timer: number | undefined;
    let latest = 0;
    const load = async () => {
      window.clearTimeout(timer);
      const turn = ++latest;
      try {
        const [w, coh] = key.split(":");
        const res = await fetch(`/api/scorecard?week=${w}${coh === "1" ? "&cohort=1" : ""}`, { cache: "no-store" });
        if (res.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
          return;
        }
        const body = (await res.json()) as Scorecard & { error?: string };
        if (!alive || turn !== latest) return;
        if (!res.ok || !body.week) throw new Error(body.error ?? `HTTP ${res.status}`);
        setState({ status: "ready", data: body, error: null, key });
        report({ syncedAt: body.syncedAt, status: "live" });
      } catch (err) {
        if (!alive || turn !== latest) return;
        const message = err instanceof Error ? err.message : "Could not reach ServiceTitan.";
        setState((cur) => ({ ...cur, status: cur.key === key && cur.data ? "ready" : "error", error: message, key }));
        report({ status: "error", error: message });
      } finally {
        if (alive && turn === latest && document.visibilityState === "visible") timer = window.setTimeout(load, SCORECARD_POLL_MS);
      }
    };
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
      else window.clearTimeout(timer);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, report, router]);

  if (state.key !== key) return { status: "loading", data: null, error: null };
  return { status: state.status, data: state.data, error: state.error };
}

/* ---------------- Layout ---------------- */

const mdQuery = "(min-width: 768px)";
const subscribeMd = (cb: () => void) => {
  const m = window.matchMedia(mdQuery);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

/**
 * True on tablet and desktop widths (768px and up). Used to render only the visible
 * layout, so charts never mount inside a hidden container.
 */
export function useIsWide(): boolean {
  return useSyncExternalStore(subscribeMd, () => window.matchMedia(mdQuery).matches, () => true);
}
