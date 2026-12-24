"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { fmtElapsed, fmtInt, fmtPct, ratio } from "@/lib/format";
import type { Bucket, StatsData, TrendPoint } from "@/lib/stats/types";
import { axisProps, ChartBox, cursorFill, gridProps, makeTooltip } from "@/components/charts/kit";
import { Proof } from "@/components/proof/proof";
import { BarRow, LEVEL_COLOR, MoreDetails, OUTCOME, Panel } from "./parts";

/** Only open call backs are counted here; finished ones are on the Callbacks page under Done */
export function CallbacksSection({ data }: { data: StatsData }) {
  const { outcomes, usSpeed, customerSpeed, trend } = data;
  const open = outcomes.open;
  const anySpeed = usSpeed.medianMs !== null || customerSpeed.medianMs !== null;

  return (
    <Panel
      id="callbacks"
      title="Open call backs"
      question="Callers still waiting for us to call them back."
      info="Missed and abandoned calls nobody answered, and call back requests Broccoli AI tagged, that nobody has called back yet. A call leaves this number when we call back, the caller reaches a CSR, or someone marks it done with a reason. Same number as the Callbacks page."
    >
      <div className={`flex flex-wrap items-center justify-between gap-4 rounded-[12px] border p-4 ${open ? "border-alarm/40 bg-alarm-tint/40" : "border-line"}`}>
        <p className="flex items-center gap-3">
          <span className={`num text-[2.25rem] leading-none font-semibold tracking-[-0.03em] ${open ? "text-alarm" : ""}`}>{fmtInt(open)}</span>
          <span className="text-small font-medium">{open ? `${open === 1 ? "caller" : "callers"} waiting for a call` : "Everyone has been called back"}</span>
          <Proof k="cb:open" label="Open call backs" shown={fmtInt(open)} />
        </p>
        {open ? (
          <Link href="/callbacks" className="inline-flex h-11 items-center gap-1.5 rounded-[10px] border border-line-strong bg-panel px-4 text-small font-medium hover:bg-subtle sm:h-10">
            See who
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        ) : null}
      </div>
      {usSpeed.medianMs !== null ? (
        <p className="mt-4 text-small text-muted-foreground">
          When we call back, it usually takes <strong className="num font-semibold text-ink">{fmtElapsed(usSpeed.medianMs)}</strong>.{" "}
          <Proof k="us-median" label="Usual wait for our call back" shown={fmtElapsed(usSpeed.medianMs)} />
        </p>
      ) : null}
      {anySpeed || open ? (
        <MoreDetails label="how fast we call back">
          <div className="grid gap-6 md:grid-cols-2">
            <Speed title="How long callers waited for our call" buckets={usSpeed.buckets} proofKey="us-speed" />
            <Speed title="How long until they called us again" buckets={customerSpeed.buckets} proofKey="customer-speed" />
          </div>
          {open ? <Trend points={trend.points} unit={trend.unit} /> : null}
        </MoreDetails>
      ) : null}
    </Panel>
  );
}

/** Shares, not counts, so the only call back count on the page is the open one */
function Speed({ title, buckets, proofKey }: { title: string; buckets: Bucket[]; proofKey: string }) {
  const total = buckets.reduce((s, b) => s + b.count, 0);
  return (
    <div className="min-w-0">
      <p className="mb-3 text-small font-medium">{title}</p>
      {total ? (
        <ul className="space-y-2.5">
          {buckets.map((b) => (
            <BarRow
              key={b.id}
              label={b.label}
              value={
                <span className="inline-flex items-center gap-0.5">
                  {fmtPct(ratio(b.count, total))}
                  <Proof k={`${proofKey}:${b.id}`} label={`${title}: ${b.label}`} shown={fmtPct(ratio(b.count, total))} />
                </span>
              }
              share={b.count / total}
              color={LEVEL_COLOR[b.level]}
            />
          ))}
        </ul>
      ) : (
        <p className="text-small text-muted-foreground">None in this period.</p>
      )}
    </div>
  );
}

const TrendTip = makeTooltip<TrendPoint>((p) => ({
  title: p.label,
  rows: [{ label: "Still open", value: fmtInt(p.open), color: OUTCOME.open.color }],
}));

function Trend({ points, unit }: { points: TrendPoint[]; unit: "hour" | "day" }) {
  if (points.length < 2) return null;
  return (
    <div className="mt-8">
      <p className="mb-3 text-small font-medium">When the open ones called, by {unit}</p>
      <ChartBox height={200} label={`Open call backs per ${unit}: ${points.filter((p) => p.open).map((p) => `${p.label} ${p.open}`).join(", ")}.`}>
        <BarChart data={points} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap="22%">
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={16} />
          <YAxis {...axisProps} allowDecimals={false} width={32} />
          <Tooltip content={TrendTip} cursor={cursorFill} wrapperStyle={{ zIndex: 20 }} />
          <Bar dataKey="open" fill={OUTCOME.open.color} radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false} />
        </BarChart>
      </ChartBox>
    </div>
  );
}
