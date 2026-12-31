"use client";

/**
 * Weekly scorecard: one dashboard for one week (Monday to Sunday), next to the week before. Calls,
 * bookings, missed and unbooked calls, cancellations and money at the top; then the detail.
 * Missed, unbooked and cancellations come from lib/stats/scorecard.ts; the rest from the same
 * calculation as Callcenter Stats (lib/stats/compute.ts) for the week's dates. The week is kept in the address
 * (?week=2026-12-14), so a reload or a shared link shows the same week. Rules in lib/stats/scorecard.ts.
 */
import { useMemo, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { fmtElapsed, fmtInt, fmtPct, fmtUsd, ratio } from "@/lib/format";
import { MAX_WEEKS_BACK, type Count, type Scorecard, type WeekScore, weekStart } from "@/lib/stats/scorecard";
import { fmt, nyAddDays, nyTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useLiveScorecard, useLiveStats, useNow } from "@/components/app/hooks";
import { rangeFromPreset } from "@/lib/range";
import type { StatsData } from "@/lib/stats/types";
import { AgentsSection } from "@/components/stats/agents-section";
import { BookingSection } from "@/components/stats/booking-section";
import { CampaignsSection } from "@/components/stats/campaigns-section";
import { HotLeadsSection } from "@/components/stats/hot-leads-section";
import { LeadsSection } from "@/components/stats/leads-section";
import { LifecycleSection } from "@/components/stats/lifecycle-section";
import { useAppStore } from "@/store/app";
import { PageHeader, SourceNote } from "@/components/common/page";
import { BarRow, CohortNote, MoreDetails, Panel, Tile } from "@/components/stats/parts";
import { Proof, ProofScopeProvider } from "@/components/proof/proof";
import type { ProofScope } from "@/lib/proof/types";
import { ConnectionError, StaleNotice } from "./callbacks";

const MISSED = "var(--outcome-open)";
const DECLINED = "var(--warm)";
const CANCELED = "var(--ink)";
/** Reasons shown before the rest fold into "Other" */
const TOP_REASONS = 6;

/** "2026-12-14" in the address -> that Monday; anything else -> null */
function parseWeek(v: string | null): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? "");
  return m ? weekStart(nyTime(Number(m[1]), Number(m[2]), Number(m[3]), 12)) : null;
}

export function ScorecardView() {
  const now = useNow();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const thisWeek = now ? weekStart(now) : null;
  const oldest = thisWeek ? nyAddDays(thisWeek, -7 * MAX_WEEKS_BACK) : null;
  const asked = parseWeek(params.get("week"));
  const week = thisWeek && oldest ? (asked && asked >= oldest && asked <= thisWeek ? asked : thisWeek) : null;
  const cohort = useAppStore((s) => s.view) === "cohort";
  const live = useLiveScorecard(week, cohort);
  const data = live.data;
  // Proof lists are for the week these numbers were worked out for
  const shownWeek = data?.week.start;
  const shownCohort = data?.cohort ?? false;
  const scope = useMemo<ProofScope | null>(() => (shownWeek !== undefined ? { page: "scorecard", week: shownWeek, cohort: shownCohort } : null), [shownWeek, shownCohort]);

  // The same numbers as Callcenter Stats, for this week and the week before
  const stats = useWeekStats(week, now, cohort);
  const prevStats = useWeekStats(week ? nyAddDays(week, -7) : null, now, cohort);
  const statsData = stats.live.data;
  const sFrom = statsData?.from;
  const sTo = statsData?.to;
  const sCohort = statsData?.cohort ?? false;
  const statsScope = useMemo<ProofScope | null>(() => (sFrom !== undefined && sTo !== undefined ? { page: "stats", from: sFrom, to: sTo, cohort: sCohort } : null), [sFrom, sTo, sCohort]);
  const csv = (what: string) => (week ? `${what}-week-of-${fmt(week, "yyyy-MM-dd")}` : what);

  const go = (w: number) => {
    // This week needs no address: a plain /scorecard always opens the current week
    router.replace(w === thisWeek ? pathname : `${pathname}?week=${fmt(w, "yyyy-MM-dd")}`, { scroll: false });
  };

  return (
    <div>
      <PageHeader
        title="Weekly Scorecard"
        description="Calls, bookings, missed calls, cancellations and money, Monday to Sunday, live from ServiceTitan."
        actions={week && thisWeek && oldest ? <WeekPicker week={week} thisWeek={thisWeek} oldest={oldest} onChange={go} /> : <div className="h-11 w-full animate-pulse rounded-[10px] bg-subtle sm:w-80" />}
      />
      {live.status === "loading" || !data ? (
        live.status === "error" ? (
          <ConnectionError message={live.error} />
        ) : (
          <p className="flex items-center gap-2 text-small text-muted-foreground" role="status">
            <RefreshCw className="size-4 animate-spin" aria-hidden />
            Loading calls, jobs and cancellations from ServiceTitan…
          </p>
        )
      ) : (
        <ProofScopeProvider scope={scope}>
          <StaleNotice error={live.error ?? stats.live.error} />
          {data.cohort ? (
            <CohortNote>
              everything follows this week&apos;s inbound calls. Their jobs, cancellations, invoices and payments count here even if they happened later.
              {statsData?.matches ? ` Jobs: ${fmtInt(statsData.matches.confirmed)} confirmed (linked to the call in ServiceTitan), ${fmtInt(statsData.matches.inferred)} inferred (same customer and location within 72 hours).` : ""}
            </CohortNote>
          ) : null}
          <Tiles data={data} stats={statsData} prevStats={prevStats.live.data} statsScope={statsScope} loading={!stats.tooOld && !statsData} />
          {statsData?.lifecycle && statsScope ? (
            <div className="mt-6">
              <ProofScopeProvider scope={statsScope}>
                <LifecycleSection life={statsData.lifecycle} />
              </ProofScopeProvider>
            </div>
          ) : null}
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <MissedPanel w={data.week} />
            <DeclinedPanel w={data.week} />
            <CancellationsPanel w={data.week} cohort={data.cohort} className="lg:col-span-2" />
          </div>
          {statsData && statsScope ? (
            <ProofScopeProvider scope={statsScope}>
              <div className="mt-6 grid gap-6">
                <AgentsSection agents={statsData.agents} months={statsData.months} csvName={csv("team-performance")} />
                <HotLeadsSection data={statsData.hotLeads} />
                <CampaignsSection rows={statsData.campaigns} pending={statsData.campaignsPending} cohort={statsData.cohort} csvName={csv("campaigns")} />
                <LeadsSection funnel={statsData.funnel} leads={statsData.leads} cohort={statsData.cohort} csvName={csv("leads")} />
                <BookingSection rows={statsData.speedVsBooking} />
              </div>
            </ProofScopeProvider>
          ) : stats.tooOld ? (
            <p className="mt-6 text-small text-muted-foreground">Team performance, campaigns, leads and money go back {STATS_OLDEST_DAYS} days. Pick a more recent week to see them.</p>
          ) : stats.live.status === "error" ? (
            <div className="mt-6">
              <ConnectionError message={stats.live.error} />
            </div>
          ) : (
            <p className="mt-6 flex items-center gap-2 text-small text-muted-foreground" role="status">
              <RefreshCw className="size-4 animate-spin" aria-hidden />
              Loading team performance, campaigns, leads and money from ServiceTitan…
            </p>
          )}
          <SourceNote source="ServiceTitan calls, jobs, cancellations, invoices and campaigns, refreshed every minute" className="mt-6" />
        </ProofScopeProvider>
      )}
    </div>
  );
}

/** Jobs, money, campaigns and team numbers are read this far back (see the stats API) */
const STATS_OLDEST_DAYS = 60;

/** The Callcenter Stats numbers for one week (Monday to Sunday, or to now this week) */
function useWeekStats(week: number | null, now: number, cohort: boolean) {
  const end = week ? Math.min(nyAddDays(week, 7) - 1, now) : 0;
  const tooOld = !!week && !!now && week < nyAddDays(now, -STATS_OLDEST_DAYS);
  const range = useMemo(() => (week && now ? rangeFromPreset("custom", now, { from: week, to: end }) : null), [week, end, now]);
  const live = useLiveStats(tooOld ? null : range, cohort);
  return { live, tooOld };
}

function WeekPicker({ week, thisWeek, oldest, onChange }: { week: number; thisWeek: number; oldest: number; onChange: (w: number) => void }) {
  const end = nyAddDays(week, 6);
  const name = week === thisWeek ? "This week" : week === nyAddDays(thisWeek, -7) ? "Last week" : null;
  const step = "flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-line-strong hover:bg-subtle disabled:pointer-events-none disabled:opacity-40";
  return (
    <div className="flex w-full items-center gap-2 sm:w-auto" role="group" aria-label="Week">
      <button type="button" className={step} onClick={() => onChange(nyAddDays(week, -7))} disabled={week <= oldest} aria-label="Previous week">
        <ChevronLeft className="size-5" aria-hidden />
      </button>
      <div className="flex h-11 min-w-0 flex-1 flex-col items-center justify-center rounded-[10px] border border-line-strong px-3 leading-tight sm:w-60 sm:flex-none" aria-live="polite">
        <span className="num truncate text-small font-medium">
          {fmt(week, "MMM d")} – {fmt(end, fmt(week, "MMM") === fmt(end, "MMM") ? "d" : "MMM d")}, {fmt(end, "yyyy")}
        </span>
        {name ? <span className="text-caption text-muted-foreground">{name}</span> : null}
      </div>
      <button type="button" className={step} onClick={() => onChange(nyAddDays(week, 7))} disabled={week >= thisWeek} aria-label="Next week">
        <ChevronRight className="size-5" aria-hidden />
      </button>
      {week !== thisWeek ? (
        <button type="button" onClick={() => onChange(thisWeek)} className="h-11 shrink-0 rounded-[10px] px-3 text-small font-medium text-cool hover:bg-subtle">
          This week
        </button>
      ) : null}
    </div>
  );
}

/** "Last week: 12" under each number. A plain figure, so a week still running is not read as a drop. */
function LastWeek({ value }: { value: string }) {
  return (
    <span className="num">
      Last week: <span className="font-medium text-ink">{value}</span>
    </span>
  );
}

/** One row of numbers for the week: calls and bookings, what went wrong, then money */
function Tiles({ data, stats, prevStats, statsScope, loading }: { data: Scorecard; stats: StatsData | null; prevStats: StatsData | null; statsScope: ProofScope | null; loading: boolean }) {
  const { week: w, prev: p } = data;
  const top = w.cancellations.reasons[0];
  const t = stats?.totals;
  const pt = prevStats?.totals;
  // Numbers from the stats calculation check their proof against the week's stats dates
  const statsProof = (k: string, label: string, shown: string) =>
    statsScope ? (
      <ProofScopeProvider scope={statsScope}>
        <Proof k={k} label={label} shown={shown} />
      </ProofScopeProvider>
    ) : null;
  const pending = <span className="inline-block h-8 w-16 animate-pulse rounded-[6px] bg-subtle align-middle" aria-label="Loading" />;
  const fromStats = (value: (x: NonNullable<typeof t>) => string, last: (x: NonNullable<typeof t>) => string, sub: (x: NonNullable<typeof t>) => ReactNode) => ({
    value: t ? value(t) : loading ? pending : "–",
    sub: t ? (
      <>
        {sub(t)}
        {pt ? (
          <>
            <br />
            <LastWeek value={last(pt)} />
          </>
        ) : null}
      </>
    ) : null,
  });
  const open = stats?.outcomes.open ?? 0;
  const tiles: { label: string; value: ReactNode; tone?: string; sub: ReactNode; proof: ReactNode }[] = [
    {
      label: "Calls in",
      proof: t ? statsProof("calls-in", "Calls in", fmtInt(t.inboundCalls)) : null,
      ...fromStats((x) => fmtInt(x.inboundCalls), (x) => fmtInt(x.inboundCalls), () => "Inbound calls"),
    },
    {
      label: "Booked calls",
      proof: t ? statsProof("booked-calls", "Booked calls", fmtInt(t.bookedCalls)) : null,
      ...fromStats((x) => fmtInt(x.bookedCalls), (x) => fmtInt(x.bookedCalls), () => "Calls in typed Booked"),
    },
    {
      proof: <Proof k="sc:missed" label="Missed calls" shown={fmtInt(w.missed.total)} />,
      label: "Missed calls",
      value: fmtInt(w.missed.total),
      tone: w.missed.stillOpen ? "text-alarm" : undefined,
      sub: (
        <>
          {w.missed.stillOpen ? <span className="font-medium text-alarm">{fmtInt(w.missed.stillOpen)} still open</span> : "All called back"}
          <br />
          <LastWeek value={fmtInt(p.missed.total)} />
        </>
      ),
    },
    {
      proof: <Proof k="sc:declined" label="Unbooked calls" shown={fmtInt(w.declined.total)} />,
      label: "Unbooked calls",
      value: fmtInt(w.declined.total),
      sub: (
        <>
          {w.declined.leadCalls ? `${fmtPct(ratio(w.declined.total, w.declined.leadCalls))} of ${fmtInt(w.declined.leadCalls)} lead calls` : "No lead calls"}
          <br />
          <LastWeek value={fmtInt(p.declined.total)} />
        </>
      ),
    },
    {
      label: "Open call backs",
      tone: open ? "text-alarm" : undefined,
      proof: stats ? statsProof("cb:open", "Open call backs", fmtInt(open)) : null,
      value: stats ? fmtInt(open) : loading ? pending : "–",
      sub: stats ? (open ? "Still waiting for a call" : "All handled") : null,
    },
    {
      label: "Jobs created",
      proof: t ? statsProof("jobs-created", "Jobs created", fmtInt(t.jobsBooked)) : null,
      ...fromStats(
        (x) => fmtInt(x.jobsBooked),
        (x) => fmtInt(x.jobsBooked),
        () => (stats?.cohort && stats.matches ? `${fmtInt(stats.matches.confirmed)} confirmed · ${fmtInt(stats.matches.inferred)} inferred` : "From calls, web and office"),
      ),
    },
    {
      proof: w.cancellations.rate === null ? null : <Proof k="sc:cancel" label="Cancellation rate" shown={fmtPct(w.cancellations.rate)} />,
      label: "Cancellation rate",
      value: w.cancellations.rate === null ? "–" : fmtPct(w.cancellations.rate),
      sub: (
        <>
          {fmtInt(w.cancellations.canceled)} of {fmtInt(w.cancellations.jobs)} jobs
          <br />
          <LastWeek value={p.cancellations.rate === null ? "–" : fmtPct(p.cancellations.rate)} />
        </>
      ),
    },
    {
      proof: top ? <Proof k={`sc:cancel-reason:${top.name}`} label={`Canceled: ${top.name}`} shown={fmtInt(top.count)} /> : null,
      label: "Top cancel reason",
      value: top ? <span className="line-clamp-2 text-[1.125rem] leading-snug tracking-normal sm:text-[1.25rem]">{top.name}</span> : "–",
      sub: top ? (
        <>
          {fmtInt(top.count)} of {fmtInt(w.cancellations.canceled)} cancellations
          <br />
          <LastWeek value={p.cancellations.reasons[0]?.name ?? "none"} />
        </>
      ) : (
        "No jobs canceled"
      ),
    },
    {
      label: "Invoiced",
      proof: t ? statsProof("invoiced", "Invoiced", fmtUsd(t.invoiced)) : null,
      ...fromStats((x) => fmtUsd(x.invoiced), (x) => fmtUsd(x.invoiced), () => "For those jobs"),
    },
    {
      label: "Paid",
      proof: t ? statsProof("paid", "Paid", fmtUsd(t.paid)) : null,
      ...fromStats((x) => fmtUsd(x.paid), (x) => fmtUsd(x.paid), (x) => `${fmtUsd(Math.max(0, x.invoiced - x.paid))} still owed`),
    },
  ];
  return (
    <section aria-label={`Week of ${w.label}`} className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-hero)] border border-line bg-line lg:grid-cols-5">
      {tiles.map((x) => (
        <Tile key={x.label} label={x.label} value={x.value} sub={x.sub} tone={x.tone} className="bg-panel" proof={x.proof} />
      ))}
    </section>
  );
}

/** Reasons as bars, most first; past the top few they fold into "Other" */
function ReasonBars({ items, total, color, label, proofKey }: { items: Count[]; total: number; color: string; label: string; proofKey: string }) {
  const shown = items.length > TOP_REASONS + 1 ? [...items.slice(0, TOP_REASONS), { name: "Other", count: items.slice(TOP_REASONS).reduce((s, r) => s + r.count, 0) }] : items;
  const max = Math.max(1, ...shown.map((r) => r.count));
  return (
    <ul className="space-y-3" aria-label={label}>
      {shown.map((r) => (
        <BarRow
          key={r.name}
          label={r.name}
          value={
            <span className="inline-flex items-center gap-0.5">
              {fmtInt(r.count)} · {fmtPct(ratio(r.count, total))}
              {/* "Other" is several reasons together: each has its own list */}
              {r.name === "Other" && items.length > TOP_REASONS + 1 ? null : <Proof k={`${proofKey}:${r.name}`} label={r.name} shown={fmtInt(r.count)} />}
            </span>
          }
          share={r.count / max}
          color={color}
        />
      ))}
    </ul>
  );
}

function MissedPanel({ w }: { w: WeekScore }) {
  const m = w.missed;
  const max = Math.max(1, m.abandoned, m.missed);
  return (
    <Panel
      id="missed"
      title="Missed calls"
      question="Callers nobody picked up. Did we call them back?"
      info="The same calls as the Callbacks page: Abandoned (hung up before anyone answered) and Missed (any other inbound call with no agent). Calls typed Not a lead are left out. Still open means nobody has called them back and they have not got through since."
      actions={
        <Link href="/callbacks" className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-line-strong px-3 text-small font-medium hover:bg-subtle">
          Call backs
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      }
    >
      {m.total === 0 ? (
        <p className="text-small text-muted-foreground">No missed calls this week.</p>
      ) : (
        <>
          <p className="mb-5 text-body">
            <strong className="num font-semibold">{fmtInt(m.total)}</strong>
            <Proof k="sc:missed" label="Missed calls" shown={fmtInt(m.total)} /> missed calls.{" "}
            {m.stillOpen ? (
              <>
                <strong className="num font-semibold text-alarm">{fmtInt(m.stillOpen)}</strong>
                <Proof k="sc:missed:open" label="Missed calls still open" shown={fmtInt(m.stillOpen)} /> still need a call back.
              </>
            ) : (
              "Every one has been called back or got through."
            )}
            {m.medianReturnMs !== null ? (
              <>
                {" "}
                Half were called back within {fmtElapsed(m.medianReturnMs)}
                <Proof k="sc:missed:median" label="Usual wait for our call back" shown={fmtElapsed(m.medianReturnMs)} />.
              </>
            ) : null}
          </p>
          <ul className="space-y-3" aria-label="Missed calls by type">
            <BarRow
              label="Abandoned (hung up first)"
              value={
                <span className="inline-flex items-center gap-0.5">
                  {fmtInt(m.abandoned)}
                  <Proof k="sc:missed:abandoned" label="Abandoned calls" shown={fmtInt(m.abandoned)} />
                </span>
              }
              share={m.abandoned / max}
              color={MISSED}
            />
            <BarRow
              label="Missed (nobody answered)"
              value={
                <span className="inline-flex items-center gap-0.5">
                  {fmtInt(m.missed)}
                  <Proof k="sc:missed:missed" label="Missed calls (nobody answered)" shown={fmtInt(m.missed)} />
                </span>
              }
              share={m.missed / max}
              color={MISSED}
            />
          </ul>
        </>
      )}
    </Panel>
  );
}

function DeclinedPanel({ w }: { w: WeekScore }) {
  const d = w.declined;
  return (
    <Panel
      id="declined"
      title="Unbooked calls"
      question="Callers who wanted work but did not book. Why?"
      info="Inbound lead calls ServiceTitan typed Unbooked: the caller asked about work and did not book. The share is out of all lead calls (Booked + Unbooked). Reasons are the call reason picked in ServiceTitan. Hot leads that declined on a follow-up try are counted separately."
      actions={
        <Link href="/callbacks#hot-leads" className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-line-strong px-3 text-small font-medium hover:bg-subtle">
          Hot leads
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      }
    >
      {d.total === 0 ? (
        <p className="text-small text-muted-foreground">No unbooked calls this week.</p>
      ) : (
        <>
          <p className="mb-5 text-body">
            <strong className="num font-semibold">{fmtInt(d.total)}</strong> of {fmtInt(d.leadCalls)} callers who wanted work did not book ({fmtPct(ratio(d.total, d.leadCalls))})
            <Proof k="sc:declined" label="Unbooked calls" shown={fmtPct(ratio(d.total, d.leadCalls))} />.
            {d.onFollowUp ? (
              <>
                {" "}
                <strong className="num font-semibold">{fmtInt(d.onFollowUp)}</strong>
                <Proof k="sc:followup" label="Declined on a follow-up try" shown={fmtInt(d.onFollowUp)} /> hot {d.onFollowUp === 1 ? "lead" : "leads"} said no on a follow-up try.
              </>
            ) : null}
          </p>
          <ReasonBars items={d.reasons} total={d.total} color={DECLINED} label="Unbooked calls by call reason" proofKey="sc:declined-reason" />
        </>
      )}
    </Panel>
  );
}

function CancellationsPanel({ w, cohort, className }: { w: WeekScore; cohort?: boolean; className?: string }) {
  const c = w.cancellations;
  return (
    <Panel
      id="cancellations"
      title="Cancellations"
      question={cohort ? "Of the jobs from this week's calls, how many were canceled, and why?" : "Of the jobs booked this week, how many were canceled, and why?"}
      info={cohort ? "Cohort View: of the jobs that came from this week's inbound calls (linked to the call in ServiceTitan, or the same customer and location within 72 hours), the share that are now Canceled. A job canceled later still counts for the week of its call. Reasons are the cancel reason picked in ServiceTitan." : "Cancellation rate: of the jobs created this week, the share that are now Canceled in ServiceTitan. A job canceled next week still counts against the week it was booked, so a recent week can go up. Reasons are the cancel reason picked in ServiceTitan."}
      className={className}
    >
      {c.jobs === 0 ? (
        <p className="text-small text-muted-foreground">{cohort ? "No jobs from this week's calls." : "No jobs created this week."}</p>
      ) : (
        <>
          <p className="mb-5 text-body">
            <strong className="num font-semibold">{fmtInt(c.canceled)}</strong> of {fmtInt(c.jobs)} {cohort ? "jobs from this week's calls" : "jobs created this week"} {c.canceled === 1 ? "was" : "were"} canceled (
            <strong className="num font-semibold">{fmtPct(c.rate ?? 0)}</strong>
            <Proof k="sc:cancel" label="Cancellation rate" shown={fmtPct(c.rate ?? 0)} />).
          </p>
          {c.canceled ? (
            <>
              <ReasonBars items={c.reasons} total={c.canceled} color={CANCELED} label="Canceled jobs by reason" proofKey="sc:cancel-reason" />
              <MoreDetails label={`the ${fmtInt(c.canceled)} canceled ${c.canceled === 1 ? "job" : "jobs"}`}>
                <ul className="divide-y divide-line rounded-[12px] border border-line">
                  {c.list.map((j) => (
                    <li key={j.jobId} className="grid gap-1 px-4 py-3 sm:grid-cols-[7rem_12rem_1fr] sm:gap-4">
                      <span className="num text-small font-medium">Job #{j.number}</span>
                      <span className="text-small">
                        {j.reason}
                        <span className="num block text-caption text-muted-foreground">
                          Booked {fmt(j.createdAt, "MMM d")}
                          {j.canceledAt ? `, canceled ${fmt(j.canceledAt, "MMM d")}` : ""}
                        </span>
                      </span>
                      <span className={cn("text-small", !j.memo && "text-muted-foreground")}>{j.memo ?? "No note"}</span>
                    </li>
                  ))}
                </ul>
              </MoreDetails>
            </>
          ) : (
            <p className="text-small text-muted-foreground">No jobs from this week have been canceled.</p>
          )}
        </>
      )}
    </Panel>
  );
}
