"use client";

import { Bar, BarChart, CartesianGrid, LabelList, Tooltip, XAxis, YAxis } from "recharts";
import { fmtInt, fmtPct } from "@/lib/format";
import type { SpeedBookingRow } from "@/lib/stats/types";
import { axisProps, ChartBox, cursorFill, gridProps, makeTooltip } from "@/components/charts/kit";
import { Note, Panel } from "./parts";

/** Groups with fewer call backs than this are too small to compare */
const MIN_SAMPLE = 5;

/** How each group reads in a sentence: "called back ..." */
const PHRASE: Record<string, string> = {
  "5m": "within 5 minutes",
  "15m": "in 5 to 15 minutes",
  "1h": "in 15 to 60 minutes",
  "4h": "in 1 to 4 hours",
  slow: "after more than 4 hours",
};

const SHORT: Record<string, string> = {
  "5m": "≤ 5 min",
  "15m": "5–15 min",
  "1h": "15–60 min",
  "4h": "1–4 hr",
  slow: "> 4 hr",
};

type Point = SpeedBookingRow & { short: string; pct: number };

const Tip = makeTooltip<Point>((p) => ({
  title: `Called back ${PHRASE[p.id]}`,
  rows: [
    { label: "Call backs", value: fmtInt(p.calls) },
    { label: "Booked within 3 days", value: fmtInt(p.booked) },
    { label: "Booking rate", value: fmtPct(p.rate), strong: true, color: "var(--series-csr)" },
  ],
  footer: p.calls < MIN_SAMPLE ? "Few calls in this group: treat the rate with care" : undefined,
}));

export function BookingSection({ rows }: { rows: SpeedBookingRow[] }) {
  const points: Point[] = rows.map((r) => ({ ...r, short: SHORT[r.id] ?? r.label, pct: Math.round(r.rate * 1000) / 10 }));
  const total = rows.reduce((s, r) => s + r.calls, 0);
  const comparable = rows.filter((r) => r.calls >= MIN_SAMPLE);
  const best = comparable.length ? comparable.reduce((a, b) => (b.rate > a.rate ? b : a)) : null;
  const last = comparable.length > 1 ? comparable[comparable.length - 1] : null;

  return (
    <Panel
      id="booking"
      title="Call back time vs booking rate"
      question="When we call back faster, do more callers book a job?"
      info="Our call backs, grouped by how long the caller waited (from 7 am for overnight calls). Booked: a job was created for the customer, or a call with their number was typed Booked, within 3 days of the missed call."
    >
      {total === 0 ? (
        <p className="text-small text-muted-foreground">No call backs from us in this period yet.</p>
      ) : (
        <>
          {best ? (
            <p className="mb-5 text-body">
              Called back <strong className="font-semibold">{PHRASE[best.id]}</strong>: <strong className="num font-semibold">{fmtPct(best.rate)}</strong> booked
              {last && last.id !== best.id ? (
                <>
                  , compared with <strong className="num font-semibold">{fmtPct(last.rate)}</strong> when called back {PHRASE[last.id]}
                </>
              ) : null}
              .
            </p>
          ) : null}
          <ChartBox height={260} label={`Booking rate by call back time: ${points.map((p) => `${p.short} ${fmtPct(p.rate)} of ${p.calls}`).join(", ")}.`}>
            <BarChart data={points} margin={{ top: 24, right: 4, bottom: 0, left: -12 }} barCategoryGap="28%">
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="short" {...axisProps} interval={0} height={44} tick={(t: TickProps) => <Tick {...t} points={points} />} />
              <YAxis {...axisProps} width={48} domain={[0, (max: number) => Math.max(10, Math.ceil(max / 10) * 10)]} tickFormatter={(v: number) => `${v}%`} />
              <Tooltip content={Tip} cursor={cursorFill} wrapperStyle={{ zIndex: 20 }} />
              <Bar dataKey="pct" fill="var(--series-csr)" radius={[4, 4, 0, 0]} maxBarSize={72} isAnimationActive={false}>
                <LabelList dataKey="pct" position="top" formatter={(v) => `${v}%`} style={{ fill: "var(--ink)", fontSize: 12, fontWeight: 600 }} />
              </Bar>
            </BarChart>
          </ChartBox>
          <Note>
            Under each bar: bookings out of call backs in that group.{" "}
            {comparable.length < rows.length ? `Groups with fewer than ${MIN_SAMPLE} call backs are too small to compare; pick a longer date range for a clearer picture.` : null}
          </Note>
        </>
      )}
    </Panel>
  );
}

interface TickProps {
  x?: number | string;
  y?: number | string;
  index?: number;
}

/** Time group on the first line, "booked of call backs" under it */
function Tick({ x = 0, y = 0, index = 0, points }: TickProps & { points: Point[] }) {
  const p = points[index];
  if (!p) return <g />;
  return (
    <g transform={`translate(${x},${y})`}>
      <text dy={12} textAnchor="middle" fill="var(--chart-axis)" fontSize={12}>
        {p.short}
      </text>
      <text dy={28} textAnchor="middle" fill="var(--muted-text)" fontSize={11} className="num">
        {fmtInt(p.booked)} of {fmtInt(p.calls)}
      </text>
    </g>
  );
}
