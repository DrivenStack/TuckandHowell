"use client";

/**
 * Proof for the Super Admin: a small "verify" button next to a number. It opens a panel with every
 * ServiceTitan record the number was counted from, the rule used, and how to check it in
 * ServiceTitan. Hidden for everyone else (and the server refuses them the list too).
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { BadgeCheck, Check, CircleAlert, Copy, ExternalLink, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtInt, fmtUsd } from "@/lib/format";
import { stCustomerUrl, stInvoiceUrl, stJobUrl } from "@/lib/proof/links";
import type { ProofRecord, ProofResult, ProofScope } from "@/lib/proof/types";
import { fmt, fmtTime } from "@/lib/time";
import { useIsSuperAdmin } from "@/store/me";
import { CsvButton, type Col } from "@/components/common/data-table";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/overlays";

const ScopeContext = createContext<ProofScope | null>(null);

/** The dates the numbers inside it are for (the page's date range, or its week) */
export function ProofScopeProvider({ scope, children }: { scope: ProofScope | null; children: ReactNode }) {
  return <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>;
}

/** Verify buttons show here: the Super Admin is signed in and the page has its dates */
export function useProofOn(): boolean {
  const superAdmin = useIsSuperAdmin();
  const scope = useContext(ScopeContext);
  return superAdmin && scope !== null;
}

/**
 * The verify button. `k` names the number (see lib/proof/build.ts); `shown` is the number as the
 * page shows it, to compare with the one worked out again from the records. `of="total"`: the number
 * is the whole of a share (lead calls), not its counted part.
 */
export function Proof({ k, label, shown, of, className }: { k: string; label: string; shown: string; of?: "total"; className?: string }) {
  const superAdmin = useIsSuperAdmin();
  const scope = useContext(ScopeContext);
  // The dates when it was opened: the page may move on while the panel is open
  const [open, setOpen] = useState<ProofScope | null>(null);
  if (!superAdmin || !scope) return null;
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(scope);
        }}
        title="Verify in ServiceTitan"
        aria-label={`Verify ${label} (${shown}) in ServiceTitan`}
        className={cn("inline-flex size-6 shrink-0 items-center justify-center rounded-full align-middle text-cool hover:bg-cool-tint focus-visible:outline-2 focus-visible:outline-[var(--cool)]", className)}
      >
        <BadgeCheck className="size-4" aria-hidden />
      </button>
      {open ? <ProofSheet k={k} scope={open} shown={shown} of={of} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function proofUrl(k: string, scope: ProofScope) {
  const q = new URLSearchParams({ key: k });
  if (scope.page === "scorecard") q.set("week", String(scope.week));
  else {
    q.set("from", String(scope.from));
    q.set("to", String(scope.to));
  }
  return `/api/proof?${q}`;
}

const PAGE = 100;

function ProofSheet({ k, scope, shown, of, onClose }: { k: string; scope: ProofScope; shown: string; of?: "total"; onClose: () => void }) {
  const [data, setData] = useState<ProofResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [countedOnly, setCountedOnly] = useState(of !== "total");
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    let alive = true;
    fetch(proofUrl(k, scope), { cache: "no-store" })
      .then(async (r) => {
        const body = (await r.json().catch(() => ({}))) as ProofResult & { error?: string };
        if (!r.ok) throw new Error(body.error ?? "Could not load the records.");
        if (alive) setData(body);
      })
      .catch((e: unknown) => alive && setError(e instanceof TypeError ? "No connection. Check the internet and try again." : e instanceof Error ? e.message : "Could not load the records."));
    return () => {
      alive = false;
    };
  }, [k, scope]);

  const records = data ? (data.share && countedOnly ? data.records.filter((r) => r.counted) : data.records) : [];

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="sm:max-w-[44rem]">
        <div className="border-b border-line px-5 pt-5 pb-4 pr-16 sm:px-6">
          <p className="flex items-center gap-1.5 text-caption font-semibold tracking-[0.08em] text-cool uppercase">
            <BadgeCheck className="size-4" aria-hidden />
            Proof from ServiceTitan
          </p>
          <SheetTitle className="mt-1">{data?.title ?? "Loading…"}</SheetTitle>
          <SheetDescription>{data ? data.dates : "Getting the records from ServiceTitan."}</SheetDescription>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {error ? (
            <p className="flex items-start gap-2 rounded-[12px] border border-alarm/40 bg-alarm-tint/40 p-4 text-small" role="alert">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-alarm" aria-hidden />
              {error}
            </p>
          ) : !data ? (
            <p className="flex items-center gap-2 text-small text-muted-foreground" role="status">
              <RefreshCw className="size-4 animate-spin" aria-hidden />
              Loading the records behind this number…
            </p>
          ) : (
            <div className="grid gap-6">
              <Match data={data} shown={shown} of={of} />

              <section aria-labelledby="proof-rule">
                <h3 id="proof-rule" className="text-small font-semibold">
                  How it is counted
                </h3>
                <p className="mt-1 text-small text-muted-foreground">{data.rule}</p>
              </section>

              <section aria-labelledby="proof-check">
                <h3 id="proof-check" className="text-small font-semibold">
                  Check it in ServiceTitan
                </h3>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-small text-muted-foreground">
                  {data.check.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              </section>

              <section aria-labelledby="proof-records">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 id="proof-records" className="text-small font-semibold">
                    {data.kind === "job" ? "Jobs" : "Calls"} ({fmtInt(records.length)})
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    {data.share ? (
                      <div className="flex rounded-[10px] border border-line-strong p-0.5" role="radiogroup" aria-label="Which records">
                        {[
                          { v: true, label: `${data.share.countedLabel} (${fmtInt(data.share.counted)})` },
                          { v: false, label: `All (${fmtInt(data.share.total)})` },
                        ].map((o) => (
                          <button
                            key={String(o.v)}
                            type="button"
                            role="radio"
                            aria-checked={countedOnly === o.v}
                            onClick={() => {
                              setCountedOnly(o.v);
                              setLimit(PAGE);
                            }}
                            className={cn("h-8 rounded-[8px] px-2.5 text-caption whitespace-nowrap", countedOnly === o.v ? "bg-ink text-on-ink" : "text-muted-foreground hover:text-ink")}
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {data.records.length ? <CsvButton name={`proof-${data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} columns={CSV} rows={data.records} /> : null}
                  </div>
                </div>
                {records.length === 0 ? (
                  <p className="mt-3 text-small text-muted-foreground">No records: the number is zero.</p>
                ) : (
                  <ul className="mt-3 divide-y divide-line rounded-[12px] border border-line">
                    {records.slice(0, limit).map((r, i) => (
                      <RecordItem key={`${r.callId ?? ""}-${r.jobId ?? ""}-${i}`} r={r} share={!!data.share} />
                    ))}
                  </ul>
                )}
                {records.length > limit ? (
                  <button type="button" onClick={() => setLimit(limit + PAGE)} className="mt-3 inline-flex h-10 items-center rounded-[10px] border border-line-strong px-3 text-small font-medium hover:bg-subtle">
                    Show {fmtInt(Math.min(PAGE, records.length - limit))} more
                  </button>
                ) : null}
              </section>
              <p className="text-caption text-muted-foreground">Read from ServiceTitan {fmtTime(data.syncedAt)}. Times are Eastern.</p>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** The number on the page next to the same number worked out again from the records */
function Match({ data, shown, of }: { data: ProofResult; shown: string; of?: "total" }) {
  // A share can be shown on the page as its percent, its count, or the count of the whole
  const fromRecords = data.share && !shown.endsWith("%") && !shown.startsWith("$") ? fmtInt(of === "total" ? data.share.total : data.share.counted) : data.shown;
  const same = fromRecords === shown;
  return (
    <div className={cn("rounded-[12px] border p-4", same ? "border-success/40 bg-success/[0.06]" : "border-warm/50 bg-warm-tint/40")}>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="text-caption text-muted-foreground">On the page</p>
          <p className="num mt-0.5 text-[1.5rem] leading-tight font-semibold">{shown}</p>
        </div>
        <div>
          <p className="text-caption text-muted-foreground">From the records below</p>
          <p className="num mt-0.5 text-[1.5rem] leading-tight font-semibold">{fromRecords}</p>
        </div>
      </div>
      <p className="mt-3 flex items-start gap-1.5 text-small">
        {same ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-warm-text" aria-hidden />}
        <span>
          {same ? "They match." : "They differ: ServiceTitan changed since the page loaded. Reload the page to see the latest number."}
          {data.share ? ` ${fmtInt(data.share.counted)} ${data.share.countedLabel.toLowerCase()} of ${fmtInt(data.share.total)} ${data.share.totalLabel.toLowerCase()}.` : ""}
          {data.money ? ` ${fmtUsd(data.money.invoiced)} invoiced, ${fmtUsd(data.money.paid)} paid, across ${fmtInt(data.records.length)} jobs.` : ""}
        </span>
      </p>
    </div>
  );
}

function RecordItem({ r, share }: { r: ProofRecord; share: boolean }) {
  return (
    <li className="min-w-0 px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-small">
          <span className="font-medium">{r.customer}</span>
          {r.phone ? <span className="num text-muted-foreground"> · {r.phone}</span> : null}
        </p>
        <p className="num shrink-0 text-caption text-muted-foreground">
          {fmt(r.at, "MMM d, yyyy")} {fmtTime(r.at)}
        </p>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-caption">
        {share ? <Chip className={r.counted ? "bg-success/10 text-success" : "bg-subtle text-muted-foreground"}>{r.counted ? "Counted" : "Not counted"}</Chip> : null}
        {r.callId ? <CopyChip label="Call ID" value={String(r.callId)} /> : null}
        {r.jobId ? (
          <a href={stJobUrl(r.jobId)} target="_blank" rel="noreferrer" className="inline-flex h-6 items-center gap-1 rounded-full bg-cool-tint px-2 font-medium text-cool hover:underline">
            Job #{r.jobNumber ?? r.jobId}
            <ExternalLink className="size-3" aria-hidden />
            <span className="sr-only">(opens ServiceTitan)</span>
          </a>
        ) : null}
        {r.customerId ? (
          <a href={stCustomerUrl(r.customerId)} target="_blank" rel="noreferrer" className="inline-flex h-6 items-center gap-1 rounded-full bg-subtle px-2 text-ink hover:underline">
            Customer
            <ExternalLink className="size-3" aria-hidden />
            <span className="sr-only">(opens ServiceTitan)</span>
          </a>
        ) : null}
        {r.callType ? <Chip>Type: {r.callType}</Chip> : null}
        {r.agent ? <Chip>Agent: {r.agent}</Chip> : null}
        {r.jobStatus ? <Chip>Job: {r.jobStatus}</Chip> : null}
      </div>
      {r.detail ? <p className="mt-1.5 text-caption text-muted-foreground">{r.detail}</p> : null}
      {r.invoiced !== null ? (
        <p className="num mt-1.5 text-caption">
          <span className="font-medium">{fmtUsd(r.invoiced)}</span> invoiced · <span className="font-medium">{fmtUsd(r.paid ?? 0)}</span> paid
          {r.invoiceIds.map((id) => (
            <a key={id} href={stInvoiceUrl(id)} target="_blank" rel="noreferrer" className="ml-2 text-cool hover:underline">
              Invoice {id}
              <span className="sr-only"> (opens ServiceTitan)</span>
            </a>
          ))}
        </p>
      ) : null}
    </li>
  );
}

function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex h-6 items-center rounded-full bg-subtle px-2 text-ink", className)}>{children}</span>;
}

function CopyChip({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="num inline-flex h-6 items-center gap-1 rounded-full bg-subtle px-2 text-ink hover:bg-line"
      aria-label={`Copy ${label} ${value}`}
    >
      {label} {value}
      {copied ? <Check className="size-3 text-success" aria-hidden /> : <Copy className="size-3 text-muted-foreground" aria-hidden />}
    </button>
  );
}

const CSV: Col<ProofRecord>[] = [
  { id: "date", header: "Date", value: (r) => fmt(r.at, "yyyy-MM-dd") },
  { id: "time", header: "Time (Eastern)", value: (r) => fmtTime(r.at) },
  { id: "counted", header: "Counted", value: (r) => (r.counted ? "Yes" : "No") },
  { id: "callId", header: "ServiceTitan Call ID", value: (r) => r.callId },
  { id: "jobNumber", header: "Job number", value: (r) => r.jobNumber },
  { id: "jobId", header: "ServiceTitan Job ID", value: (r) => r.jobId },
  { id: "customerId", header: "ServiceTitan Customer ID", value: (r) => r.customerId },
  { id: "customer", header: "Customer", value: (r) => r.customer },
  { id: "phone", header: "Phone", value: (r) => r.phone },
  { id: "agent", header: "Agent", value: (r) => r.agent },
  { id: "callType", header: "Call type", value: (r) => r.callType },
  { id: "jobStatus", header: "Job status", value: (r) => r.jobStatus },
  { id: "detail", header: "Why", value: (r) => r.detail },
  { id: "invoiced", header: "Invoiced", value: (r) => (r.invoiced === null ? null : r.invoiced.toFixed(2)) },
  { id: "paid", header: "Paid", value: (r) => (r.paid === null ? null : r.paid.toFixed(2)) },
  { id: "invoices", header: "Invoice IDs", value: (r) => r.invoiceIds.join(" ") },
];
