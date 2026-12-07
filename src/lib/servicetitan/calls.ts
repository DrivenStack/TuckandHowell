/**
 * Live cache of ServiceTitan calls. Server only.
 *
 * First request for a window loads every call created in it. After that, each sync asks
 * ServiceTitan only for calls modified since the last sync (with a minute of overlap), so
 * new calls and call backs show up within seconds without re-downloading everything.
 *
 * Call memos (the "Call Memo" column in ServiceTitan reports: Broccoli AI's summary or the
 * CSR's note) are only in ServiceTitan's export API, so they are pulled from there and kept
 * up to date with its continuation token.
 */
import { CALLBACK_TAG, type LiveCall } from "@/lib/callbacks/live";
import { stGet, stGetAll } from "./client";

const CALLS = "telecom/v3/tenant/{tenant}/calls";
const CALLS_EXPORT = "telecom/v2/tenant/{tenant}/export/calls";
/** Do not ask ServiceTitan for changes more often than this */
const MIN_SYNC_GAP_MS = 8_000;
const OVERLAP_MS = 60_000;

interface RawCall {
  id: number;
  leadCall: {
    id: number;
    receivedOn: string;
    modifiedOn: string;
    duration: string | null;
    from: string | null;
    to: string | null;
    direction: "Inbound" | "Outbound";
    callType: string | null;
    voiceMailUrl: string | null;
    active: boolean;
    customer: { id: number; name: string | null } | null;
    campaign?: { id: number; name: string | null } | null;
    agent: { id: number; name: string | null } | null;
    reason?: { name: string | null } | null;
    tags?: { id: number; typeName: string | null }[] | null;
  };
}

interface ExportCall {
  id: number;
  excuseMemo: string | null;
  /** The job booked from this call */
  job?: { id: number } | null;
}

interface ExportPage {
  data: ExportCall[];
  hasMore: boolean;
  continueFrom: string | null;
}

interface Cache {
  calls: Map<number, LiveCall>;
  /** Call id -> memo text */
  memos: Map<number, string>;
  /** Call id -> id of the job booked from it */
  callJobs: Map<number, number>;
  /** Memos are loaded for calls changed at or after this time */
  memosFrom: number | null;
  /** Where the export continues from next time */
  memoToken: string | null;
  /** Calls created at or after this time are fully loaded */
  loadedFrom: number | null;
  lastSyncAt: number;
  pending: Promise<void> | null;
}

const g = globalThis as typeof globalThis & { __stCalls?: Cache };
const cache: Cache = (g.__stCalls ??= { calls: new Map(), memos: new Map(), callJobs: new Map(), memosFrom: null, memoToken: null, loadedFrom: null, lastSyncAt: 0, pending: null });
// A cache made before memos existed
cache.memos ??= new Map();
cache.callJobs ??= new Map();
cache.memosFrom ??= null;
cache.memoToken ??= null;

function seconds(d: string | null): number {
  if (!d) return 0;
  const [h, m, s] = d.split(":").map(Number);
  return Math.round((h || 0) * 3600 + (m || 0) * 60 + (s || 0));
}

function toLive(r: RawCall): LiveCall {
  const c = r.leadCall;
  return {
    id: c.id,
    at: Date.parse(c.receivedOn),
    direction: c.direction === "Outbound" ? "outbound" : "inbound",
    callType: c.callType || null,
    durationSec: seconds(c.duration),
    from: c.from ?? "",
    to: c.to ?? "",
    agentName: c.agent?.id ? (c.agent.name ?? "CSR") : null,
    customerName: c.customer?.name ?? null,
    customerId: c.customer?.id ?? null,
    campaignId: c.campaign?.id ?? null,
    campaignName: c.campaign?.name?.trim() || null,
    voicemail: !!c.voiceMailUrl,
    active: c.active !== false,
    reason: c.reason?.name?.trim() || null,
    callbackTag: (c.tags ?? []).some((t) => (t.typeName ?? "").trim().toLowerCase() === CALLBACK_TAG),
  };
}

function merge(rows: RawCall[]) {
  // Note: ServiceTitan's "active" flag is false on most finished calls, so it is not used to drop calls
  for (const r of rows) {
    const call = toLive(r);
    cache.calls.set(call.id, call);
  }
}

async function run(task: () => Promise<void>) {
  // One ServiceTitan sync at a time; other requests wait for it
  while (cache.pending) await cache.pending;
  cache.pending = task().finally(() => {
    cache.pending = null;
  });
  await cache.pending;
}

/** Pull new and changed memos. The first run starts at `from`; later runs continue where the last stopped. */
async function syncMemos(from: number) {
  let token = cache.memoToken;
  if (cache.memosFrom === null || from < cache.memosFrom) {
    token = new Date(from).toISOString();
    cache.memosFrom = from;
  }
  for (let i = 0; i < 50 && token; i++) {
    const page = await stGet<ExportPage>(CALLS_EXPORT, { from: token, includeRecentChanges: "true" });
    for (const c of page.data ?? []) {
      const memo = c.excuseMemo?.trim();
      if (memo) cache.memos.set(c.id, memo);
      else cache.memos.delete(c.id);
      if (c.job?.id) cache.callJobs.set(c.id, c.job.id);
    }
    if (page.continueFrom) token = page.continueFrom;
    if (!page.hasMore) break;
  }
  cache.memoToken = token;
}

/** Memos are extra detail: if the export fails, calls still load and memos catch up next time */
async function syncMemosSafely(from: number) {
  try {
    await syncMemos(from);
  } catch (e) {
    console.warn("ServiceTitan call memos could not be loaded:", e instanceof Error ? e.message : e);
  }
}

/** Make sure every call created since `from` is loaded, then pull recent changes. */
export async function syncCalls(from: number): Promise<{ calls: LiveCall[]; syncedAt: number }> {
  if (cache.loadedFrom === null || from < cache.loadedFrom) {
    await run(async () => {
      if (cache.loadedFrom !== null && from >= cache.loadedFrom) return;
      const started = Date.now();
      const before = cache.loadedFrom ?? started + 86_400_000;
      const rows = await stGetAll<RawCall>(CALLS, {
        createdOnOrAfter: new Date(from).toISOString(),
        createdBefore: new Date(before).toISOString(),
      });
      merge(rows);
      // Memo export is ordered by change time; start a day early to cover calls changed late
      await syncMemosSafely(from - 86_400_000);
      if (cache.loadedFrom === null) cache.lastSyncAt = started;
      cache.loadedFrom = from;
    });
  }
  if (Date.now() - cache.lastSyncAt >= MIN_SYNC_GAP_MS) {
    await run(async () => {
      if (Date.now() - cache.lastSyncAt < MIN_SYNC_GAP_MS) return;
      const started = Date.now();
      const rows = await stGetAll<RawCall>(CALLS, { modifiedOnOrAfter: new Date(cache.lastSyncAt - OVERLAP_MS).toISOString() });
      merge(rows.filter((r) => cache.loadedFrom !== null && Date.parse(r.leadCall.receivedOn) >= cache.loadedFrom - 86_400_000));
      if (cache.loadedFrom !== null) await syncMemosSafely(cache.loadedFrom - 86_400_000);
      cache.lastSyncAt = started;
    });
  }
  const calls = [...cache.calls.values()].map((c) => {
    const memo = cache.memos.get(c.id) ?? null;
    const jobId = cache.callJobs.get(c.id) ?? null;
    return memo === c.memo && jobId === c.jobId ? c : { ...c, memo, jobId };
  });
  return { calls, syncedAt: cache.lastSyncAt };
}
