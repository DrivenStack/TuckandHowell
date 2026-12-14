"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { fmtElapsed, fmtInt, fmtPct, ratio } from "@/lib/format";
import type { Bucket, StatsData, TrendPoint } from "@/lib/stats/types";
import { cn } from "@/lib/utils";
import { axisProps, ChartBox, ChartLegend, cursorFill, gridProps, makeTooltip } from "@/components/charts/kit";
import { InfoTip } from "@/components/common/page";
import { BarRow, LEVEL_COLOR, MoreDetails, OUTCOME, Panel, Swatch } from "./parts";

/** Plain names for the outcomes, as a person would say them */
const SAY = {
  us: "We called them back",
  hand: "Ticked done by hand",
  customer: "They called us again",
  open: "Still waiting for a call",
} as const;

type Key = keyof typeof SAY;

export function CallbacksSection({ data }: { data: StatsData }) {
  const { outcomes, usSpeed, customerSpeed, trend } = data;
  const total = outcomes.us + outcomes.hand + outcomes.customer + outcomes.open;
  const keys: Key[] = (["us", "hand", "customer", "open"] as const).filter((k) => k !== "hand" || outcomes.hand > 0);

  const cards: Record<Key, { line: string; info: string }> = {
    us: {
      line: usSpeed.medianMs !== null ? `Usually within ${fmtElapsed(usSpeed.medianMs)}` : "None yet",
      info: "Someone called the number back within 3 days. Time is counted from 7 am for calls that came in overnight.",
    },
    hand: { line: "On the Callbacks page", info: "Someone ticked the call done by hand on the Callbacks page." },
    customer: {
      line: customerSpeed.medianMs !== null ? `Usually after ${fmtElapsed(customerSpeed.medianMs)}` : "None",
      info: "We had not called them yet; they called again and a CSR answered, so it is sorted.",
    },
    open: { line: outcomes.open ? "Call them now" : "Everyone has been called", info: "Nobody has called the number, and the caller has not reached a CSR." },
  };

  return (
    <Panel
      id="callbacks"
      title="Call backs"
      question="Callers nobody answered, or who asked us to call them back."
      info="Missed and abandoned calls nobody answered, and call back requests Broccoli AI tagged. Same numbers as the Callbacks page, including the Done ticks."
    >
      {total === 0 ? (
        <p className="text-small text-muted-foreground">No call backs were needed in this period.</p>
      ) : (
        <>
          <p className="text-body">
            <strong className="num font-semibold">{fmtInt(total)}</strong> {total === 1 ? "caller needed" : "callers needed"} a call back.{" "}
            {outcomes.open ? (
              <>
                <strong className="num font-semibold text-alarm">{fmtInt(outcomes.open)}</strong> {outcomes.open === 1 ? "is" : "are"} still waiting.
              </>
            ) : (
              "Every one of them has been handled."
            )}
          </p>

          <div className="mt-4 flex h-5 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={keys.map((k) => `${SAY[k]}: ${outcomes[k]}`).join(", ")}>
            {keys
              .filter((k) => outcomes[k] > 0)
              .map((k) => (
                <div key={k} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(outcomes[k] / total) * 100}%`, background: OUTCOME[k].color }} title={`${SAY[k]}: ${outcomes[k]}`} />
              ))}
          </div>

          <div className={cn("mt-5 grid gap-3", keys.length === 4 ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-1 sm:grid-cols-3")}>
            {keys.map((k) => (
              <div key={k} className={cn("flex min-w-0 flex-col rounded-[12px] border p-4", k === "open" && outcomes.open ? "border-alarm/40 bg-alarm-tint/40" : "border-line")}>
                <p className="flex items-center gap-2 text-small font-medium">
                  <Swatch color={OUTCOME[k].color} />
                  <span className="min-w-0">{SAY[k]}</span>
                  <InfoTip text={cards[k].info} label={SAY[k]} />
                </p>
                <p className="mt-2 flex items-baseline gap-2">
                  <span className={cn("num text-[2rem] leading-none font-semibold tracking-[-0.03em]", k === "open" && outcomes.open && "text-alarm")}>{fmtInt(outcomes[k])}</span>
                  <span className="num text-small text-muted-foreground">{fmtPct(ratio(outcomes[k], total))}</span>
                </p>
                <p className="mt-1.5 hidden text-caption text-muted-foreground lg:block">{cards[k].line}</p>
                {k === "open" && outcomes.open ? (
                  <Link href="/callbacks" className="mt-3 inline-flex h-9 w-fit items-center gap-1.5 rounded-[10px] border border-line-strong bg-panel px-3 text-small font-medium hover:bg-subtle">
                    See who
                    <ArrowRight className="size-4" aria-hidden />
                  </Link>
                ) : null}
              </div>
            ))}
          </div>

          <MoreDetails label="how long it took, day by day">
            <div className="grid gap-6 md:grid-cols-2">
              <Speed title="How long callers waited for our call" buckets={usSpeed.buckets} />
              <Speed title="How long until they called us again" buckets={customerSpeed.buckets} />
            </div>
            <Trend points={trend.points} unit={trend.unit} keys={keys} />
          </MoreDetails>
        </>
      )}
    </Panel>
  );
}

function Speed({ title, buckets }: { title: string; buckets: Bucket[] }) {
  const max = Math.max(1, ...buckets.map((b) => b.count));
  return (
    <div className="min-w-0">
      <p className="mb-3 text-small font-medium">{title}</p>
      <ul className="space-y-2.5">
        {buckets.map((b) => (
          <BarRow key={b.id} label={b.label} value={fmtInt(b.count)} share={b.count / max} color={LEVEL_COLOR[b.level]} />
        ))}
      </ul>
    </div>
  );
}

const TrendTip = makeTooltip<TrendPoint>((p) => ({
  title: p.label,
  rows: [
    { label: SAY.us, value: fmtInt(p.us), color: OUTCOME.us.color },
    ...(p.hand ? [{ label: SAY.hand, value: fmtInt(p.hand), color: OUTCOME.hand.color }] : []),
    { label: SAY.customer, value: fmtInt(p.customer), color: OUTCOME.customer.color },
    { label: SAY.open, value: fmtInt(p.open), color: OUTCOME.open.color },
    { label: "Total", value: fmtInt(p.us + p.hand + p.customer + p.open), strong: true },
  ],
}));

function Trend({ points, unit, keys }: { points: TrendPoint[]; unit: "hour" | "day"; keys: Key[] }) {
  if (points.length < 2) return null;
  return (
    <div className="mt-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-small font-medium">Call backs needed, by {unit}</p>
        <ChartLegend items={keys.map((k) => ({ label: SAY[k], color: OUTCOME[k].color }))} />
      </div>
      <ChartBox height={220} label={`Stacked bars of call backs needed per ${unit}, split by what happened.`}>
        <BarChart data={points} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap="22%">
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={16} />
          <YAxis {...axisProps} allowDecimals={false} width={32} />
          <Tooltip content={TrendTip} cursor={cursorFill} wrapperStyle={{ zIndex: 20 }} />
          {keys.map((k, i) => (
            <Bar
              key={k}
              dataKey={k}
              stackId="a"
              fill={OUTCOME[k].color}
              stroke="var(--panel)"
              strokeWidth={1}
              radius={i === keys.length - 1 ? [4, 4, 0, 0] : undefined}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ChartBox>
    </div>
  );
}
