"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { fmtInt, fmtPct, fmtUsd } from "@/lib/format";
import type { CampaignRow } from "@/lib/stats/types";
import { ChartLegend } from "@/components/charts/kit";
import { DataTable, type Col } from "@/components/common/data-table";
import { Proof } from "@/components/proof/proof";
import { BarRow, MoreDetails, PairBar, Panel } from "./parts";

const CALLS = "var(--series-ai)";
const JOBS = "var(--series-csr)";

type SortKey = "jobs" | "calls" | "invoiced";
const SORTS: { id: SortKey; label: string }[] = [
  { id: "jobs", label: "Jobs created" },
  { id: "calls", label: "Calls" },
  { id: "invoiced", label: "Invoiced" },
];

/** A table number with its verify button. `total`: the number is the whole of a share (lead calls). */
function WithProof({ k, label, shown, strong, total }: { k: string; label: string; shown: string; strong?: boolean; total?: boolean }) {
  return (
    <span className={cn("inline-flex items-center justify-end gap-0.5", strong && "font-medium")}>
      {shown}
      <Proof k={k} label={label} shown={total ? `all:${shown}` : shown} />
    </span>
  );
}

export function CampaignsSection({ rows, pending, cohort, csvName }: { rows: CampaignRow[]; pending?: boolean; cohort?: boolean; csvName: string }) {
  const [sort, setSort] = useState<SortKey>("jobs");
  const named = rows.filter((r) => r.key !== "none");
  const top = [...named].sort((a, b) => b[sort] - a[sort] || b.calls - a.calls).slice(0, 10);
  const max = Math.max(1, ...top.map((r) => Math.max(r.calls, r.jobs)));
  const small = top.slice(0, 5);
  const smallMax = Math.max(1, ...small.map((r) => r[sort]));
  const none = rows.find((r) => r.key === "none");

  const columns: Col<CampaignRow>[] = [
    {
      id: "name",
      header: "Campaign",
      width: "16rem",
      mobile: "title",
      value: (r) => r.name,
      cell: (r) => (
        <span className="flex min-w-0 flex-col leading-tight">
          <span className={cn("truncate font-medium", r.key === "none" && "font-normal text-muted-foreground")} title={r.name}>
            {r.name}
          </span>
          {r.category ? (
            <span className="mt-0.5 truncate text-caption text-muted-foreground" title={r.category}>
              {r.category}
            </span>
          ) : null}
        </span>
      ),
    },
    { id: "calls", header: "Calls", align: "right", value: (r) => r.calls, cell: (r) => <WithProof k={`campaign:${r.key}:calls`} label={`${r.name} calls`} shown={fmtInt(r.calls)} /> },
    { id: "leadCalls", header: "Lead calls", align: "right", value: (r) => r.leadCalls, cell: (r) => (r.leadCalls ? <WithProof k={`campaign:${r.key}:conversion`} label={`${r.name} lead calls`} shown={fmtInt(r.leadCalls)} total /> : "0") },
    { id: "bookedCalls", header: "Booked calls", align: "right", value: (r) => r.bookedCalls, cell: (r) => (r.leadCalls ? <WithProof k={`campaign:${r.key}:conversion`} label={`${r.name} booked calls`} shown={fmtInt(r.bookedCalls)} /> : "0") },
    { id: "conversion", header: "Conversion", align: "right", value: (r) => r.conversion, cell: (r) => (r.leadCalls ? <WithProof k={`campaign:${r.key}:conversion`} label={`${r.name} conversion`} shown={fmtPct(r.conversion)} /> : "–") },
    { id: "jobs", header: "Jobs created", align: "right", value: (r) => r.jobs, cell: (r) => <WithProof k={`campaign:${r.key}:jobs`} label={`${r.name} jobs created`} shown={fmtInt(r.jobs)} strong /> },
    { id: "invoiced", header: "Invoiced", align: "right", value: (r) => Math.round(r.invoiced), cell: (r) => <WithProof k={`campaign:${r.key}:invoiced`} label={`${r.name} invoiced`} shown={fmtUsd(r.invoiced)} /> },
    { id: "paid", header: "Paid", align: "right", value: (r) => Math.round(r.paid), cell: (r) => <WithProof k={`campaign:${r.key}:paid`} label={`${r.name} paid`} shown={fmtUsd(r.paid)} /> },
  ];

  return (
    <Panel
      id="campaigns"
      title="Campaigns"
      question="Which marketing brings calls, and which brings booked jobs?"
      info={`Each call is matched to the campaign ServiceTitan put on it, or else to the campaign whose tracking number was dialed. Lead calls are calls typed Booked or Unbooked; conversion is booked ÷ lead calls. ${cohort ? "Cohort View: jobs created are the jobs from that campaign's calls (linked in ServiceTitan, or the same customer and location within 72 hours)" : "Jobs created are jobs made in these dates with that campaign"}; invoiced and paid come from their invoices.${none && none.calls ? ` ${none.calls} calls had no campaign; almost all are typed Not a lead (spam, vendors, existing customers on the main line).` : ""}`}
    >
      {pending && (
        <p className="mb-3 text-caption text-muted-foreground" role="status">
          Still loading the campaign list from ServiceTitan. Some calls may show as no campaign until it arrives.
        </p>
      )}
      {named.length === 0 ? (
        <p className="text-small text-muted-foreground">No campaign calls or jobs in this period.</p>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="hidden lg:block">
              <ChartLegend
                items={[
                  { label: "Calls", color: CALLS },
                  { label: "Jobs created", color: JOBS },
                ]}
              />
            </div>
            <p className="text-small font-medium lg:hidden">Top {small.length} by</p>
            <div className="flex rounded-[10px] border border-line-strong p-0.5" role="radiogroup" aria-label="Top 10 by">
              {SORTS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={sort === s.id}
                  onClick={() => setSort(s.id)}
                  className={cn("h-8 rounded-[8px] px-2.5 text-caption whitespace-nowrap", sort === s.id ? "bg-ink text-on-ink" : "text-muted-foreground hover:text-ink")}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          {/* Small screens: the top 5, one bar each for the measure picked above */}
          <ul className="space-y-3.5 lg:hidden" aria-label="Top campaigns">
            {small.map((r) => (
              <BarRow
                key={r.key}
                label={<span className="font-medium">{r.name}</span>}
                value={
                  <span className="inline-flex items-center gap-0.5">
                    {sort === "invoiced" ? fmtUsd(r.invoiced) : `${fmtInt(r[sort])} ${sort === "jobs" ? "jobs" : "calls"}`}
                    <Proof k={`campaign:${r.key}:${sort}`} label={`${r.name} ${sort}`} shown={sort === "invoiced" ? fmtUsd(r.invoiced) : fmtInt(r[sort])} />
                  </span>
                }
                share={r[sort] / smallMax}
                color={sort === "calls" ? CALLS : JOBS}
                title={r.name}
              />
            ))}
          </ul>

          <p className="mb-3 hidden text-caption text-muted-foreground lg:block">Top {top.length} campaigns by {SORTS.find((s) => s.id === sort)!.label.toLowerCase()}</p>
          <ul className="hidden space-y-4 lg:block" aria-label="Top campaigns">
            {top.map((r) => (
              <li key={r.key} className="grid grid-cols-[minmax(0,15rem)_minmax(0,1fr)] items-center gap-x-4">
                <div className="min-w-0">
                  <p className="truncate text-small font-medium" title={r.name}>
                    {r.name}
                  </p>
                  <p className="num flex flex-wrap items-center text-caption text-muted-foreground">
                    {r.leadCalls ? `${fmtPct(r.conversion)} of lead calls booked` : "No lead calls"}
                    {r.leadCalls ? <Proof k={`campaign:${r.key}:conversion`} label={`${r.name} conversion`} shown={fmtPct(r.conversion)} /> : null}
                    <span className="mx-1">·</span>
                    {fmtUsd(r.invoiced)} invoiced
                    <Proof k={`campaign:${r.key}:invoiced`} label={`${r.name} invoiced`} shown={fmtUsd(r.invoiced)} />
                  </p>
                </div>
                <div className="space-y-1" title={`${r.name}: ${r.calls} calls, ${r.jobs} jobs created`}>
                  <PairBar value={r.calls} max={max} color={CALLS} label="calls" proof={<Proof k={`campaign:${r.key}:calls`} label={`${r.name} calls`} shown={fmtInt(r.calls)} />} />
                  <PairBar value={r.jobs} max={max} color={JOBS} label="jobs" proof={<Proof k={`campaign:${r.key}:jobs`} label={`${r.name} jobs created`} shown={fmtInt(r.jobs)} />} />
                </div>
              </li>
            ))}
          </ul>
          <MoreDetails label={`all ${fmtInt(rows.length)} campaigns`}>
            <DataTable caption="Campaigns" rows={rows} columns={columns} rowKey={(r) => r.key} initialSort={{ id: "jobs", desc: true }} pageSize={10} csvName={csvName} />
          </MoreDetails>
        </>
      )}
    </Panel>
  );
}

