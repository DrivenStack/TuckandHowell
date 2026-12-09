"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { fmtElapsed, fmtInt, fmtPct, ratio } from "@/lib/format";
import type { Bucket, StatsData, TrendPoint } from "@/lib/stats/types";
import { axisProps, ChartBox, ChartLegend, cursorFill, gridProps, makeTooltip } from "@/components/charts/kit";
import { BarRow, LEVEL_COLOR, Note, OUTCOME, Panel, Swatch } from "./parts";

export function CallbacksSection({ data }: { data: StatsData }) {
  const { outcomes, usSpeed, customerSpeed, trend } = data;
  const total = outcomes.us + outcomes.hand + outcomes.customer + outcomes.open;

  return (
    <Panel
      id="callbacks"
      title="Call backs"
      question={`${fmtInt(total)} calls needed a call back. What happened to them?`}
      info="Calls nobody answered (Abandoned, Missed) and call back requests tagged by Broccoli AI. Done when we call the number within 3 days, or the caller calls again and a CSR answers. Done ticks on the Callbacks page count here too, so both pages show the same numbers."
    >
      {total === 0 ? (
        <p className="text-small text-muted-foreground">No call backs were needed in this period.</p>
      ) : (
        <>
          <SplitBar outcomes={outcomes} total={total} />
          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <QuestionCard
              color={OUTCOME.us.color}
              question="Did we call them back?"
              count={outcomes.us}
              total={total}
              headline={usSpeed.medianMs !== null ? `Typical wait for our call: ${fmtElapsed(usSpeed.medianMs)}` : "No call backs from us yet"}
              hint="Counted from when we open (7 am) for calls that came in overnight."
              buckets={usSpeed.buckets}
            />
            <QuestionCard
              color={OUTCOME.customer.color}
              question="Did they call us back?"
              count={outcomes.customer}
              total={total}
              headline={customerSpeed.medianMs !== null ? `Typically called again after ${fmtElapsed(customerSpeed.medianMs)}` : "No caller has called us back"}
              hint="We had not called them yet; they called again and a CSR answered."
              buckets={customerSpeed.buckets}
            />
            <OpenCard count={outcomes.open} total={total} hand={outcomes.hand} />
          </div>
          <Trend points={trend.points} unit={trend.unit} />
        </>
      )}
    </Panel>
  );
}

/** One bar split into the three outcomes, labeled */
function SplitBar({ outcomes, total }: { outcomes: StatsData["outcomes"]; total: number }) {
  // "Done by hand" only shows up when someone ticked a call back done on the Callbacks page
  const parts = (["us", "hand", "customer", "open"] as const).filter((k) => k !== "hand" || outcomes.hand > 0).map((k) => ({ k, n: outcomes[k], ...OUTCOME[k] }));
  return (
    <div>
      <div className="flex h-4 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.label}: ${p.n}`).join(", ")}>
        {parts
          .filter((p) => p.n > 0)
          .map((p) => (
            <div key={p.k} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.n / total) * 100}%`, background: p.color }} title={`${p.label}: ${p.n}`} />
          ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-small">
        {parts.map((p) => (
          <li key={p.k} className="flex items-center gap-2">
            <Swatch color={p.color} />
            <span className="text-muted-foreground">{p.label}</span>
            <span className="num font-semibold">{fmtInt(p.n)}</span>
            <span className="num text-muted-foreground">({fmtPct(ratio(p.n, total))})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function QuestionCard({
  color,
  question,
  count,
  total,
  headline,
  hint,
  buckets,
}: {
  color: string;
  question: string;
  count: number;
  total: number;
  headline: string;
  hint: string;
  buckets: Bucket[];
}) {
  const max = Math.max(1, ...buckets.map((b) => b.count));
  return (
    <div className="flex min-w-0 flex-col rounded-[12px] border border-line p-4">
      <p className="flex items-center gap-2 text-small font-medium">
        <Swatch color={color} />
        {question}
      </p>
      <p className="mt-2 flex items-baseline gap-2">
        <span className="num text-[2rem] leading-none font-semibold tracking-[-0.03em]">{fmtInt(count)}</span>
        <span className="num text-small text-muted-foreground">
          of {fmtInt(total)} · {fmtPct(ratio(count, total))}
        </span>
      </p>
      <p className="mt-1.5 text-small">{headline}</p>
      <p className="mt-0.5 text-caption text-muted-foreground">{hint}</p>
      <p className="mt-4 mb-2 text-caption font-medium text-muted-foreground">How long it took</p>
      <ul className="space-y-2.5">
        {buckets.map((b) => (
          <BarRow key={b.id} label={b.label} value={fmtInt(b.count)} share={b.count / max} color={LEVEL_COLOR[b.level]} />
        ))}
      </ul>
    </div>
  );
}

function OpenCard({ count, total, hand }: { count: number; total: number; hand: number }) {
  return (
    <div className="flex min-w-0 flex-col rounded-[12px] border border-line p-4">
      <p className="flex items-center gap-2 text-small font-medium">
        <Swatch color={OUTCOME.open.color} />
        Is the call back still open?
      </p>
      <p className="mt-2 flex items-baseline gap-2">
        <span className="num text-[2rem] leading-none font-semibold tracking-[-0.03em]" style={{ color: count ? "var(--alarm)" : undefined }}>
          {fmtInt(count)}
        </span>
        <span className="num text-small text-muted-foreground">
          of {fmtInt(total)} · {fmtPct(ratio(count, total))}
        </span>
      </p>
      <p className="mt-1.5 text-small">{count ? `${count === 1 ? "1 caller has" : `${fmtInt(count)} callers have`} not been called back yet.` : "Everyone has been called back."}</p>
      <p className="mt-0.5 text-caption text-muted-foreground">
        Nobody has called the number, and the caller has not reached a CSR.
        {hand ? ` ${fmtInt(hand)} more ${hand === 1 ? "was" : "were"} ticked done by hand on the Callbacks page.` : ""}
      </p>
      <div className="mt-4 flex flex-1 items-end">
        <Link
          href="/callbacks"
          className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-line-strong px-3 text-small font-medium hover:bg-subtle"
        >
          See them in Callbacks
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    </div>
  );
}

const TrendTip = makeTooltip<TrendPoint>((p) => ({
  title: p.label,
  rows: [
    { label: OUTCOME.us.label, value: fmtInt(p.us), color: OUTCOME.us.color },
    ...(p.hand ? [{ label: OUTCOME.hand.label, value: fmtInt(p.hand), color: OUTCOME.hand.color }] : []),
    { label: OUTCOME.customer.label, value: fmtInt(p.customer), color: OUTCOME.customer.color },
    { label: OUTCOME.open.label, value: fmtInt(p.open), color: OUTCOME.open.color },
    { label: "Total", value: fmtInt(p.us + p.hand + p.customer + p.open), strong: true },
  ],
}));

function Trend({ points, unit }: { points: TrendPoint[]; unit: "hour" | "day" }) {
  if (points.length < 2) return null;
  const keys = (["us", "hand", "customer", "open"] as const).filter((k) => k !== "hand" || points.some((p) => p.hand > 0));
  return (
    <div className="mt-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-small font-medium">Call backs needed, by {unit}</p>
        <ChartLegend items={keys.map((k) => ({ label: OUTCOME[k].label, color: OUTCOME[k].color }))} />
      </div>
      <ChartBox height={220} label={`Stacked bars of call backs needed per ${unit}, split by outcome.`}>
        <BarChart data={points} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap="22%">
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={16} />
          <YAxis {...axisProps} allowDecimals={false} width={32} />
          <Tooltip content={TrendTip} cursor={cursorFill} wrapperStyle={{ zIndex: 20 }} />
          <Bar dataKey="us" stackId="a" fill={OUTCOME.us.color} stroke="var(--panel)" strokeWidth={1} isAnimationActive={false} />
          {keys.includes("hand") ? <Bar dataKey="hand" stackId="a" fill={OUTCOME.hand.color} stroke="var(--panel)" strokeWidth={1} isAnimationActive={false} /> : null}
          <Bar dataKey="customer" stackId="a" fill={OUTCOME.customer.color} stroke="var(--panel)" strokeWidth={1} isAnimationActive={false} />
          <Bar dataKey="open" stackId="a" fill={OUTCOME.open.color} stroke="var(--panel)" strokeWidth={1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ChartBox>
      <Note>Each bar counts the calls that came in that {unit}, colored by what happened to them since.</Note>
    </div>
  );
}
