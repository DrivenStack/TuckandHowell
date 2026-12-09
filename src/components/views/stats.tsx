"use client";

/**
 * Stats: call backs, campaigns, lead to invoice, call back speed vs booking, and calls picked
 * up and booked by agent, for any date range. Calculated on the server from ServiceTitan (see lib/stats/compute.ts).
 */
import { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { fmtInt, fmtUsd } from "@/lib/format";
import type { RangePreset } from "@/lib/range";
import { applyTicks } from "@/lib/stats/ticks";
import type { StatsData } from "@/lib/stats/types";
import { fmt } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/app";
import { useLiveStats, useLocalRange } from "@/components/app/hooks";
import { DateRangePicker, PageHeader, PageSkeleton, SourceNote } from "@/components/common/page";
import { AgentsSection } from "@/components/stats/agents-section";
import { BookingSection } from "@/components/stats/booking-section";
import { CallbacksSection } from "@/components/stats/callbacks-section";
import { CampaignsSection } from "@/components/stats/campaigns-section";
import { HotLeadsSection } from "@/components/stats/hot-leads-section";
import { LeadsSection } from "@/components/stats/leads-section";
import { Tile } from "@/components/stats/parts";
import { ConnectionError, StaleNotice } from "./callbacks";

export function StatsView() {
  const [preset, setPreset] = useState<RangePreset>("7d");
  const [custom, setCustom] = useState<{ from: number; to: number } | null>(null);
  const range = useLocalRange(preset, custom);
  const live = useLiveStats(range.from ? range : null);
  // The Callbacks page's Done ticks count here too, so both pages show the same numbers
  const ticks = useAppStore((s) => s.doneOverrides);
  const data = useMemo(() => (live.data ? applyTicks(live.data, ticks) : null), [live.data, ticks]);
  // Only used once data has loaded, so the range is set
  const csv = (what: string) => `${what}-${fmt(range.from, "yyyy-MM-dd")}-to-${fmt(range.to, "yyyy-MM-dd")}`;

  return (
    <div>
      <PageHeader
        title="Stats"
        description="Call backs, campaigns, bookings and invoices, live from ServiceTitan. Every number follows the date range you pick."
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
        <>
          <StaleNotice error={live.error} />
          <Totals data={data} rangeLabel={range.label} />
          <div className="mt-6 grid gap-6">
            <CallbacksSection data={data} />
            <HotLeadsSection data={data.hotLeads} />
            <BookingSection rows={data.speedVsBooking} />
            <CampaignsSection rows={data.campaigns} csvName={csv("campaigns")} />
            <LeadsSection funnel={data.funnel} leads={data.leads} csvName={csv("leads")} />
            <AgentsSection agents={data.agents} months={data.months} csvName={csv("agent-calls")} />
          </div>
          <SourceNote source="ServiceTitan calls, jobs, invoices and campaigns, refreshed every minute" className="mt-6" />
        </>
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
      <PageSkeleton kpis={6} charts={2} />
    </div>
  );
}

function Totals({ data, rangeLabel }: { data: StatsData; rangeLabel: string }) {
  const t = data.totals;
  const tiles = [
    { label: "Inbound calls", value: fmtInt(t.inboundCalls), sub: rangeLabel },
    { label: "Leads", value: fmtInt(t.leads), sub: "Lead calls and call backs owed" },
    { label: "Call backs needed", value: fmtInt(t.callbacksOwed), sub: `${fmtInt(data.outcomes.open)} still open`, tone: data.outcomes.open ? "text-alarm" : undefined },
    { label: "Jobs booked", value: fmtInt(t.jobsBooked), sub: "Created in this period" },
    { label: "Invoiced", value: fmtUsd(t.invoiced), sub: "For those jobs" },
    { label: "Paid", value: fmtUsd(t.paid), sub: `${fmtUsd(Math.max(0, t.invoiced - t.paid))} still owed` },
  ];
  return (
    <section aria-label="Totals" className="grid grid-cols-2 overflow-hidden rounded-[var(--radius-hero)] border border-line bg-panel sm:grid-cols-3 xl:grid-cols-6">
      {tiles.map((c, i) => (
        <Tile
          key={c.label}
          label={c.label}
          value={c.value}
          sub={c.sub}
          tone={c.tone}
          className={cn("border-line", i % 2 === 0 && "border-r", i < 4 && "border-b", "sm:border-r sm:border-b-0", i < 3 && "sm:border-b", i % 3 === 2 && "sm:border-r-0", "xl:border-b-0", i < 5 ? "xl:border-r" : "xl:border-r-0")}
        />
      ))}
    </section>
  );
}
