"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { fmtInt, fmtPct, fmtUsd, ratio } from "@/lib/format";
import { fmt, fmtTime } from "@/lib/time";
import type { LeadOutcome, LeadRow, StatsData } from "@/lib/stats/types";
import { DataTable, type Col } from "@/components/common/data-table";
import { BarRow, Note, OUTCOME, Panel, Swatch, Tile } from "./parts";

const OUTCOME_COLOR: Record<LeadOutcome, string> = {
  Answered: "var(--line-strong)",
  "We called back": OUTCOME.us.color,
  "They called us": OUTCOME.customer.color,
  "Done by hand": OUTCOME.hand.color,
  "Still open": OUTCOME.open.color,
};

type Show = "all" | "job" | "invoiced";

export function LeadsSection({ funnel, leads, csvName }: { funnel: StatsData["funnel"]; leads: LeadRow[]; csvName: string }) {
  const [show, setShow] = useState<Show>("job");
  const rows = leads.filter((l) => (show === "job" ? l.job : show === "invoiced" ? l.invoiced > 0 : true));
  const steps = [
    { label: "Leads", n: funnel.leads, detail: "Lead calls (typed Booked or Unbooked) and calls we owed a call back" },
    { label: "Talked to us", n: funnel.reached, detail: "Answered, or later called back by us or by them" },
    { label: "Job booked", n: funnel.jobs, detail: "Booked on the call, or for the same customer within 3 days" },
    { label: "Invoiced", n: funnel.invoicedJobs, detail: "The job has an invoice with an amount" },
  ];

  const columns: Col<LeadRow>[] = [
    {
      id: "at",
      header: "Lead",
      width: "6.5rem",
      value: (r) => r.at,
      cell: (r) => (
        <span className="num flex flex-col leading-tight">
          <span className="font-medium whitespace-nowrap">{fmt(r.at, "MMM d")}</span>
          <span className="mt-0.5 text-caption whitespace-nowrap text-muted-foreground">{fmtTime(r.at)}</span>
        </span>
      ),
    },
    {
      id: "caller",
      header: "Caller and source",
      mobile: "title",
      value: (r) => r.customerName,
      cell: (r) => (
        <span className="flex min-w-0 flex-col leading-tight">
          <span className={cn("truncate font-medium", r.customerName === "Unknown caller" && "font-normal text-muted-foreground")} title={r.customerName}>
            {r.customerName}
          </span>
          <span className="num mt-0.5 text-caption text-muted-foreground">{r.phone}</span>
          <span className="mt-0.5 truncate text-caption text-muted-foreground" title={r.campaign}>
            {r.campaign}
          </span>
        </span>
      ),
    },
    {
      id: "outcome",
      header: "Call back",
      width: "9.5rem",
      value: (r) => r.outcome,
      cell: (r) => (
        <span className="inline-flex items-center gap-1.5 text-small">
          <Swatch color={OUTCOME_COLOR[r.outcome]} />
          {r.outcome === "Answered" ? "Not needed" : r.outcome}
        </span>
      ),
    },
    {
      id: "job",
      header: "Job",
      width: "9rem",
      value: (r) => r.job?.number ?? "",
      cell: (r) =>
        r.job ? (
          <span className="flex flex-col leading-tight" title={r.jobLink === "customer" ? "Booked for this customer within 3 days of the call" : "Booked on this call"}>
            <span className="num font-medium">#{r.job.number}</span>
            <span className="mt-0.5 text-caption text-muted-foreground">
              {r.job.status}
              {r.jobLink === "customer" ? " · later" : ""}
            </span>
          </span>
        ) : (
          <span className="text-caption text-muted-foreground">No job</span>
        ),
    },
    { id: "invoiced", header: "Invoiced", align: "right", width: "7rem", value: (r) => Math.round(r.invoiced), cell: (r) => (r.invoiced ? fmtUsd(r.invoiced) : "–") },
    {
      id: "paid",
      header: "Paid",
      align: "right",
      width: "7rem",
      value: (r) => Math.round(r.paid),
      cell: (r) => (r.invoiced ? <span className={cn("font-medium", r.paid < r.invoiced && "text-warm-text")}>{fmtUsd(r.paid)}</span> : "–"),
    },
  ];

  const csvColumns: Col<LeadRow>[] = [
    { id: "date", header: "Lead date", value: (r) => fmt(r.at, "yyyy-MM-dd") },
    { id: "time", header: "Time", value: (r) => fmtTime(r.at) },
    { id: "name", header: "Customer", value: (r) => r.customerName },
    { id: "phone", header: "Phone", value: (r) => r.phone },
    { id: "campaign", header: "Campaign", value: (r) => r.campaign },
    { id: "outcome", header: "Call back", value: (r) => (r.outcome === "Answered" ? "Not needed" : r.outcome) },
    { id: "job", header: "Job number", value: (r) => r.job?.number ?? "" },
    { id: "status", header: "Job status", value: (r) => r.job?.status ?? "" },
    { id: "link", header: "Job linked by", value: (r) => (r.jobLink === "call" ? "Booked on the call" : r.jobLink === "customer" ? "Same customer within 3 days" : "") },
    { id: "invoiced", header: "Invoiced", value: (r) => r.invoiced.toFixed(2) },
    { id: "paid", header: "Paid", value: (r) => r.paid.toFixed(2) },
  ];

  return (
    <Panel
      id="leads"
      title="Lead to invoice"
      question="Follow every lead from the campaign it came from, through the call back, to the job and what the customer paid."
      info="A lead's job is the job booked on that call, or the first job created for the same customer within 3 days after it. Each job counts once. Invoiced is the job's invoice total; paid is that total minus what is still owed."
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <ul className="space-y-4" aria-label="From lead to invoice">
          {steps.map((s, i) => (
            <BarRow
              key={s.label}
              label={<span className="font-medium">{s.label}</span>}
              value={
                <>
                  {fmtInt(s.n)}
                  {i > 0 ? <span className="ml-1.5 font-normal text-muted-foreground">{fmtPct(ratio(s.n, funnel.leads))}</span> : null}
                </>
              }
              share={ratio(s.n, funnel.leads)}
              color="var(--series-csr)"
              detail={s.detail}
            />
          ))}
        </ul>
        <div className="grid grid-cols-2 content-start overflow-hidden rounded-[12px] border border-line lg:grid-cols-1">
          <Tile label="Invoiced from these leads" value={fmtUsd(funnel.invoiced)} sub={`${fmtInt(funnel.invoicedJobs)} invoiced jobs`} className="border-b border-line" />
          <Tile label="Paid so far" value={fmtUsd(funnel.paid)} sub={`${fmtUsd(Math.max(0, funnel.invoiced - funnel.paid))} still owed`} className="border-b border-line" />
          <Tile
            label="Average per booked lead"
            value={fmtUsd(ratio(funnel.invoiced, funnel.jobs))}
            sub="Invoiced ÷ leads with a job"
            className="col-span-2 lg:col-span-1"
          />
        </div>
      </div>

      <div className="mt-8 mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-small font-medium">Each lead</p>
        <div className="flex rounded-[10px] border border-line-strong p-0.5" role="radiogroup" aria-label="Show leads">
          {(
            [
              ["job", "With a job", leads.filter((l) => l.job).length],
              ["invoiced", "Invoiced", leads.filter((l) => l.invoiced > 0).length],
              ["all", "All leads", leads.length],
            ] as const
          ).map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={show === id}
              onClick={() => setShow(id)}
              className={cn("flex h-8 items-center gap-1.5 rounded-[8px] px-2.5 text-caption whitespace-nowrap", show === id ? "bg-ink text-on-ink" : "text-muted-foreground hover:text-ink")}
            >
              {label}
              <span className="num opacity-70">{n}</span>
            </button>
          ))}
        </div>
      </div>
      <DataTable caption="Leads" rows={rows} columns={columns} csvColumns={csvColumns} rowKey={(r) => String(r.callId)} pageSize={15} csvName={csvName} />
      <Note>Jobs that are not finished yet may have no invoice. &quot;Later&quot; means the job was booked for the same customer within 3 days, not on the call itself.</Note>
    </Panel>
  );
}
