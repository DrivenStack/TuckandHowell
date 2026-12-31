/**
 * Jobs, invoices, job cancellations and campaigns from ServiceTitan, for the Stats and Scorecard
 * pages. Server only.
 *
 * Jobs, invoices and cancel logs come from ServiceTitan's export APIs: loaded once from the start of the
 * date range, then continued from the export's own bookmark, so each sync only gets what was
 * added or changed since. Campaigns and cancel reasons change rarely and are reloaded every few hours.
 * All reads only; nothing is written to ServiceTitan.
 */
import { after } from "next/server";
import { phoneKey } from "@/lib/callbacks/live";
import type { Campaign, CancelLog, Invoice, Job } from "@/lib/stats/types";
import { stGet, stGetAll } from "./client";

const JOBS_EXPORT = "jpm/v2/tenant/{tenant}/export/jobs";
const INVOICES_EXPORT = "accounting/v2/tenant/{tenant}/export/invoices";
const CAMPAIGNS = "marketing/v2/tenant/{tenant}/campaigns";
const CANCEL_LOGS_EXPORT = "jpm/v2/tenant/{tenant}/export/job-canceled-logs";
const CANCEL_REASONS = "jpm/v2/tenant/{tenant}/job-cancel-reasons";

/** Jobs and invoices sync at most this often */
const EXPORT_GAP_MS = 60_000;
/** Campaigns and cancel reasons reload this often */
const LIST_TTL_MS = 6 * 3_600_000;

interface ExportPage<T> {
  data: T[];
  hasMore: boolean;
  continueFrom: string | null;
}

interface ExportState<V> {
  items: Map<number, V>;
  from: number | null;
  token: string | null;
  syncedAt: number;
}

/** Keeps one ServiceTitan export in memory and up to date */
function exportStore<T extends { id: number }, V>(name: string, path: string, pick: (row: T) => V | null) {
  const g = globalThis as unknown as Record<string, ExportState<V> | undefined>;
  const key = `__st_${name}`;
  const state = (g[key] ??= { items: new Map(), from: null, token: null, syncedAt: 0 });
  let pending: Promise<void> | null = null;

  async function run(from: number) {
    let token = state.token;
    if (state.from === null || from < state.from) {
      // First load, or an earlier start date than loaded so far: read from there
      token = new Date(from).toISOString();
      state.from = from;
    } else if (Date.now() - state.syncedAt < EXPORT_GAP_MS) {
      return;
    }
    const started = Date.now();
    for (let i = 0; i < 100 && token; i++) {
      const page = await stGet<ExportPage<T>>(path, { from: token, includeRecentChanges: "true" });
      for (const row of page.data ?? []) {
        const v = pick(row);
        if (v) state.items.set(row.id, v);
        else state.items.delete(row.id);
      }
      if (page.continueFrom) token = page.continueFrom;
      if (!page.hasMore) break;
    }
    state.token = token;
    state.syncedAt = started;
  }

  return {
    async sync(from: number) {
      while (pending) await pending;
      pending = run(from).finally(() => {
        pending = null;
      });
      await pending;
    },
    values: () => [...state.items.values()],
  };
}

interface RawJob {
  id: number;
  jobNumber: string | null;
  customerId: number | null;
  campaignId: number | null;
  leadCallId: number | null;
  jobStatus: string | null;
  createdOn: string;
  active?: boolean;
  locationId?: number | null;
  recallForId?: number | null;
  warrantyId?: number | null;
}

interface RawInvoice {
  id: number;
  active?: boolean;
  total: string | number | null;
  balance: string | number | null;
  invoiceDate: string | null;
  createdOn: string;
  job: { id: number } | null;
}

const money = (v: string | number | null) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const jobs = exportStore<RawJob, Job>("jobs", JOBS_EXPORT, (j) =>
  j.active === false
    ? null
    : {
        id: j.id,
        number: j.jobNumber ?? String(j.id),
        customerId: j.customerId ?? null,
        campaignId: j.campaignId ?? null,
        leadCallId: j.leadCallId ?? null,
        status: j.jobStatus ?? "Unknown",
        createdAt: Date.parse(j.createdOn),
        locationId: j.locationId ?? null,
        followUp: !!(j.recallForId || j.warrantyId),
      },
);

const invoices = exportStore<RawInvoice, Invoice>("invoices", INVOICES_EXPORT, (i) =>
  i.active === false || !i.job?.id
    ? null
    : { id: i.id, jobId: i.job.id, total: money(i.total), balance: money(i.balance), date: Date.parse(i.invoiceDate ?? i.createdOn) },
);

interface RawCancelLog {
  id: number;
  jobId: number;
  reasonId: number | null;
  memo: string | null;
  createdOn: string;
  active?: boolean;
}

/** Why each canceled job was canceled, as picked in ServiceTitan */
const cancelLogs = exportStore<RawCancelLog, CancelLog>("cancelLogs", CANCEL_LOGS_EXPORT, (l) =>
  l.active === false ? null : { id: l.id, jobId: l.jobId, reasonId: l.reasonId ?? null, memo: l.memo?.trim() || null, at: Date.parse(l.createdOn) },
);

interface RawCampaign {
  id: number;
  name: string;
  category?: { name: string | null } | null;
  campaignPhoneNumbers?: string[] | null;
}

/** A rarely changing ServiceTitan list, kept in memory and reloaded every few hours */
interface ListCache<T> {
  value?: T;
  loadedAt: number;
  pending?: Promise<T> | null;
}

const gl = globalThis as unknown as { __stCampaigns?: ListCache<Campaign[]>; __stReasons?: ListCache<Record<number, string>> };

/** Keeps a load going after the answer is sent (on Vercel the function would otherwise be paused) */
function keepAlive(p: Promise<unknown>): void {
  try {
    after(() => p.catch(() => undefined));
  } catch {
    // Not inside a request (tests, scripts): the promise simply runs on
  }
}

/**
 * The cached list. A stale copy is returned at once while a new one loads in the background.
 * With no copy yet: waits at most `waitMs` (then undefined), or for the whole load if waitMs is not given.
 */
async function cachedList<T>(c: ListCache<T>, load: () => Promise<T>, waitMs?: number): Promise<T | undefined> {
  if (c.value !== undefined && Date.now() - c.loadedAt < LIST_TTL_MS) return c.value;
  if (!c.pending) {
    c.pending = load()
      .then((v) => {
        c.value = v;
        c.loadedAt = Date.now();
        return v;
      })
      .finally(() => {
        c.pending = null;
      });
    c.pending.catch((e: unknown) => console.warn("ServiceTitan list could not be loaded:", e instanceof Error ? e.message : e));
  }
  const pending = c.pending;
  keepAlive(pending);
  if (c.value !== undefined) return c.value;
  if (waitMs === undefined) return pending;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((r) => (timer = setTimeout(r, waitMs, undefined)));
  try {
    return await Promise.race([pending.catch(() => undefined), late]);
  } finally {
    clearTimeout(timer);
  }
}

async function loadCampaigns(): Promise<Campaign[]> {
  const camps = await stGetAll<RawCampaign>(CAMPAIGNS, {});
  return camps.map((c) => ({
    id: c.id,
    name: c.name.trim(),
    category: c.category?.name?.trim() || null,
    numbers: (c.campaignPhoneNumbers ?? []).map(phoneKey).filter(Boolean),
  }));
}

async function loadCancelReasons(): Promise<Record<number, string>> {
  const reasons = await stGetAll<{ id: number; name: string | null }>(CANCEL_REASONS, {});
  // Old reasons are renamed "...deactivated" in ServiceTitan; the jobs canceled with them keep the plain name
  return Object.fromEntries(reasons.map((r) => [r.id, (r.name ?? "").replace(/\s*deactivated\s*$/i, "").trim() || "Unnamed reason"]));
}

/**
 * ServiceTitan's campaigns list can take a minute or more to answer. The pages wait for it only briefly
 * the first time; until it arrives, calls still show the campaign name ServiceTitan put on them.
 */
const CAMPAIGN_WAIT_MS = 8_000;

export interface BusinessData {
  jobs: Job[];
  invoices: Invoice[];
  campaigns: Campaign[];
  /** The campaigns list is still loading: calls matched only by tracking number are not shown yet */
  campaignsPending: boolean;
}

/** Jobs and invoices changed since `from` (and everything after), plus campaigns */
export async function syncBusiness(from: number): Promise<BusinessData> {
  const [campaigns] = await Promise.all([
    cachedList((gl.__stCampaigns ??= { loadedAt: 0 }), loadCampaigns, CAMPAIGN_WAIT_MS),
    jobs.sync(from),
    invoices.sync(from),
  ]);
  return { jobs: jobs.values(), invoices: invoices.values(), campaigns: campaigns ?? [], campaignsPending: !campaigns };
}

/** Jobs changed since `from` (and everything after). Same cache as syncBusiness. */
export async function syncJobs(from: number): Promise<Job[]> {
  await jobs.sync(from);
  return jobs.values();
}

export interface CancellationData {
  jobs: Job[];
  logs: CancelLog[];
  reasons: Record<number, string>;
}

/** Jobs and cancel logs changed since `from` (and everything after), plus cancel reason names */
export async function syncCancellations(from: number): Promise<CancellationData> {
  const [reasons] = await Promise.all([
    // Only shown as names on the Scorecard: never let them break the page
    cachedList((gl.__stReasons ??= { loadedAt: 0 }), loadCancelReasons).catch(() => undefined),
    jobs.sync(from),
    cancelLogs.sync(from),
  ]);
  return { jobs: jobs.values(), logs: cancelLogs.values(), reasons: reasons ?? {} };
}
