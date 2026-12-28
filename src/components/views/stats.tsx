"use client";

/**
 * Stats: call backs, campaigns, lead to invoice, call back speed vs booking, and calls picked
 * up and booked by agent, for any date range. Calculated on the server from ServiceTitan (see lib/stats/compute.ts).
 */
import { useMemo, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { fmtInt, fmtUsd } from "@/lib/format";
import type { RangePreset } from "@/lib/range";
import type { StatsData } from "@/lib/stats/types";
import { fmt } from "@/lib/time";
import { useLiveStats, useLocalRange } from "@/components/app/hooks";
import { DateRangePicker, PageHeader, PageSkeleton, SourceNote } from "@/components/common/page";
import { AgentsSection } from "@/components/stats/agents-section";
import { BookingSection } from "@/components/stats/booking-section";
import { CallbacksSection } from "@/components/stats/callbacks-section";
import { CampaignsSection } from "@/components/stats/campaigns-section";
import { HotLeadsSection } from "@/components/stats/hot-leads-section";
import { LeadsSection } from "@/components/stats/leads-section";
import { Tile } from "@/components/stats/parts";
import { Proof, ProofScopeProvider } from "@/components/proof/proof";
import type { ProofScope } from "@/lib/proof/types";
import { ConnectionError, StaleNotice } from "./callbacks";

export function StatsView() {
  const [preset, setPreset] = useState<RangePreset>("7d");
  const [custom, setCustom] = useState<{ from: number; to: number } | null>(null);
  const range = useLocalRange(preset, custom);
  const live = useLiveStats(range.from ? range : null);
  const data = live.data;
  // Only used once data has loaded, so the range is set
  const csv = (what: string) => `${what}-${fmt(range.from, "yyyy-MM-dd")}-to-${fmt(range.to, "yyyy-MM-dd")}`;
  // Proof lists use the exact dates the server worked these numbers out for
  const from = data?.from;
  const to = data?.to;
  const scope = useMemo<ProofScope | null>(() => (from !== undefined && to !== undefined ? { page: "stats", from, to } : null), [from, to]);

  return (
    <div>
      <PageHeader
        title="Callcenter Stats"
        description="How the call center is doing, live from ServiceTitan, for the dates you pick."
        actions={
          <DateRangePicker
            value={preset}
            custom={custom}
            onChange={(p, c) => {
              setPreset(p);
              setCustom(c ?? null);
            }}
          />
        }
      />
      {live.status === "loading" || !data ? (
        live.status === "error" ? (
          <ConnectionError message={live.error} />
        ) : (
          <StatsLoading />
        )
      ) : (
        <ProofScopeProvider scope={scope}>
          <StaleNotice error={live.error} />
          <Totals data={data} rangeLabel={range.label} />
          <div className="mt-6 grid gap-6">
            <CallbacksSection data={data} />
            <AgentsSection agents={data.agents} months={data.months} csvName={csv("team-performance")} />
            <HotLeadsSection data={data.hotLeads} />
            <CampaignsSection rows={data.campaigns} pending={data.campaignsPending} csvName={csv("campaigns")} />
            <LeadsSection funnel={data.funnel} leads={data.leads} csvName={csv("leads")} />
            <BookingSection rows={data.speedVsBooking} />
          </div>
          <SourceNote source="ServiceTitan calls, jobs, invoices and campaigns, refreshed every minute" className="mt-6" />
        </ProofScopeProvider>
      )}
    </div>
  );
}

function StatsLoading() {
  return (
    <div>
      <p className="mb-4 flex items-center gap-2 text-small text-muted-foreground" role="status">
        <RefreshCw className="size-4 animate-spin" aria-hidden />
        Loading calls, jobs and invoices from ServiceTitan… The first load of a date range can take up to a minute.
      </p>
      <PageSkeleton kpis={5} charts={2} />
    </div>
  );
}

function Totals({ data, rangeLabel }: { data: StatsData; rangeLabel: string }) {
  const t = data.totals;
  const open = data.outcomes.open;
  const tiles: { k: string; label: string; value: string; sub: ReactNode; tone?: string }[] = [
    { k: "calls-in", label: "Calls in", value: fmtInt(t.inboundCalls), sub: <span className="hidden lg:inline">{rangeLabel}</span> },
    {
      k: "cb:open",
      label: "Open call backs",
      value: fmtInt(open),
      sub: open ? "Still waiting for a call" : "All handled",
      tone: open ? "text-alarm" : undefined,
    },
    { k: "booked-calls", label: "Booked calls", value: fmtInt(t.bookedCalls), sub: "Calls in typed Booked" },
    { k: "jobs-created", label: "Jobs created", value: fmtInt(t.jobsBooked), sub: "From calls, web and office" },
    { k: "invoiced", label: "Invoiced", value: fmtUsd(t.invoiced), sub: "For those jobs" },
    { k: "paid", label: "Paid", value: fmtUsd(t.paid), sub: `${fmtUsd(Math.max(0, t.invoiced - t.paid))} still owed` },
  ];
  return (
    <section aria-label="Totals" className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-hero)] border border-line bg-line lg:grid-cols-3 xl:grid-cols-6">
      {tiles.map((c) => (
        <Tile key={c.label} label={c.label} value={c.value} sub={c.sub} tone={c.tone} className="bg-panel" proof={<Proof k={c.k} label={c.label} shown={c.value} />} />
      ))}
    </section>
  );
}
