"use client";

/**
 * Weekly scorecard: missed calls, declined calls, cancellation rate and cancellation reasons for
 * one week (Monday to Sunday), next to the week before. The week is kept in the address
 * (?week=2026-12-14), so a reload or a shared link shows the same week. Rules in lib/stats/scorecard.ts.
 */
import { useMemo, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { fmtElapsed, fmtInt, fmtPct, ratio } from "@/lib/format";
import { MAX_WEEKS_BACK, type Count, type Scorecard, type WeekScore, weekStart } from "@/lib/stats/scorecard";
import { fmt, nyAddDays, nyTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useLiveScorecard, useNow } from "@/components/app/hooks";
import { PageHeader, SourceNote } from "@/components/common/page";
import { BarRow, MoreDetails, Panel, Tile } from "@/components/stats/parts";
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
  const live = useLiveScorecard(week);
  const data = live.data;
  // Proof lists are for the week these numbers were worked out for
  const shownWeek = data?.week.start;
  const scope = useMemo<ProofScope | null>(() => (shownWeek !== undefined ? { page: "scorecard", week: shownWeek } : null), [shownWeek]);

  const go = (w: number) => {
    // This week needs no address: a plain /scorecard always opens the current week
    router.replace(w === thisWeek ? pathname : `${pathname}?week=${fmt(w, "yyyy-MM-dd")}`, { scroll: false });
  };

  return (
    <div>
      <PageHeader
        title="Weekly Scorecard"
        description="Missed calls, declined calls and cancellations, Monday to Sunday, live from ServiceTitan."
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
          <StaleNotice error={live.error} />
          <Tiles data={data} />
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <MissedPanel w={data.week} />
            <DeclinedPanel w={data.week} />
            <CancellationsPanel w={data.week} className="lg:col-span-2" />
          </div>
          <SourceNote source="ServiceTitan calls, jobs and job cancellations, refreshed every minute" className="mt-6" />
        </ProofScopeProvider>
      )}
    </div>
  );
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

function Tiles({ data }: { data: Scorecard }) {
  const { week: w, prev: p } = data;
  const top = w.cancellations.reasons[0];
  const tiles: { label: string; value: ReactNode; tone?: string; sub: ReactNode; proof: ReactNode }[] = [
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
      proof: <Proof k="sc:declined" label="Declined calls" shown={fmtInt(w.declined.total)} />,
      label: "Declined calls",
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
  ];
  return (
    <section aria-label={`Week of ${w.label}`} className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-hero)] border border-line bg-line lg:grid-cols-4">
      {tiles.map((t) => (
        <Tile key={t.label} label={t.label} value={t.value} sub={t.sub} tone={t.tone} className="bg-panel" proof={t.proof} />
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
      title="Declined calls"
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
        <p className="text-small text-muted-foreground">No declined calls this week.</p>
      ) : (
        <>
          <p className="mb-5 text-body">
            <strong className="num font-semibold">{fmtInt(d.total)}</strong> of {fmtInt(d.leadCalls)} callers who wanted work did not book ({fmtPct(ratio(d.total, d.leadCalls))})
            <Proof k="sc:declined" label="Declined calls" shown={fmtPct(ratio(d.total, d.leadCalls))} />.
            {d.onFollowUp ? (
              <>
                {" "}
                <strong className="num font-semibold">{fmtInt(d.onFollowUp)}</strong>
                <Proof k="sc:followup" label="Declined on a follow-up try" shown={fmtInt(d.onFollowUp)} /> hot {d.onFollowUp === 1 ? "lead" : "leads"} said no on a follow-up try.
              </>
            ) : null}
          </p>
          <ReasonBars items={d.reasons} total={d.total} color={DECLINED} label="Declined calls by call reason" proofKey="sc:declined-reason" />
        </>
      )}
    </Panel>
  );
}

function CancellationsPanel({ w, className }: { w: WeekScore; className?: string }) {
  const c = w.cancellations;
  return (
    <Panel
      id="cancellations"
      title="Cancellations"
      question="Of the jobs booked this week, how many were canceled, and why?"
      info="Cancellation rate: of the jobs created this week, the share that are now Canceled in ServiceTitan. A job canceled next week still counts against the week it was booked, so a recent week can go up. Reasons are the cancel reason picked in ServiceTitan."
      className={className}
    >
      {c.jobs === 0 ? (
        <p className="text-small text-muted-foreground">No jobs created this week.</p>
      ) : (
        <>
          <p className="mb-5 text-body">
            <strong className="num font-semibold">{fmtInt(c.canceled)}</strong> of {fmtInt(c.jobs)} jobs created this week {c.canceled === 1 ? "was" : "were"} canceled (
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
