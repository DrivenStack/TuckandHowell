/**
 * Jobs, invoices, job cancellations and campaigns from ServiceTitan, for the Stats and Scorecard
 * pages. Server only.
 *
 * Jobs, invoices and cancel logs come from ServiceTitan's export APIs: loaded once from the start of the
 * date range, then continued from the export's own bookmark, so each sync only gets what was
 * added or changed since. Campaigns and cancel reasons change rarely and are reloaded every few hours.
 * All reads only; nothing is written to ServiceTitan.
 */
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
/** Campaigns reload this often */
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

interface Lists {
  campaigns: Campaign[];
  /** Cancel reason id -> name */
  cancelReasons: Record<number, string>;
  loadedAt: number;
}

const gl = globalThis as unknown as { __stLists?: Lists; __stListsPending?: Promise<Lists> | null };

async function loadLists(): Promise<Lists> {
  const [camps, reasons] = await Promise.all([stGetAll<RawCampaign>(CAMPAIGNS, {}), stGetAll<{ id: number; name: string | null }>(CANCEL_REASONS, {}).catch((e: unknown) => {
      // Only the Scorecard needs these: never let them break the Stats page
      console.warn("ServiceTitan cancel reasons could not be loaded:", e instanceof Error ? e.message : e);
      return [];
    }),
  ]);
  return {
    campaigns: camps.map((c) => ({
      id: c.id,
      name: c.name.trim(),
      category: c.category?.name?.trim() || null,
      numbers: (c.campaignPhoneNumbers ?? []).map(phoneKey).filter(Boolean),
    })),
    // Old reasons are renamed "...deactivated" in ServiceTitan; the jobs canceled with them keep the plain name
    cancelReasons: Object.fromEntries(reasons.map((r) => [r.id, (r.name ?? "").replace(/\s*deactivated\s*$/i, "").trim() || "Unnamed reason"])),
    loadedAt: Date.now(),
  };
}

async function lists(): Promise<Lists> {
  // (a copy made before cancel reasons were added is reloaded)
  if (gl.__stLists?.cancelReasons && Date.now() - gl.__stLists.loadedAt < LIST_TTL_MS) return gl.__stLists;
  gl.__stListsPending ??= loadLists().finally(() => {
    gl.__stListsPending = null;
  });
  try {
    gl.__stLists = await gl.__stListsPending;
  } catch (e) {
    // Keep using the last good copy if there is one
    if (!gl.__stLists) throw e;
    console.warn("ServiceTitan campaigns could not be refreshed:", e instanceof Error ? e.message : e);
  }
  return gl.__stLists;
}

export interface BusinessData {
  jobs: Job[];
  invoices: Invoice[];
  campaigns: Campaign[];
}

/** Jobs and invoices changed since `from` (and everything after), plus campaigns */
export async function syncBusiness(from: number): Promise<BusinessData> {
  const [l] = await Promise.all([lists(), jobs.sync(from), invoices.sync(from)]);
  return { jobs: jobs.values(), invoices: invoices.values(), campaigns: l.campaigns };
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
  const [l] = await Promise.all([lists(), jobs.sync(from), cancelLogs.sync(from)]);
  return { jobs: jobs.values(), logs: cancelLogs.values(), reasons: l.cancelReasons ?? {} };
}
