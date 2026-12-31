"use client";

/**
 * Cohort View only: what became of the calls that came in during the dates picked, step by step,
 * and where they dropped off. Numbers come from computeStats (lifecycle), every one with its proof.
 */
import type { ReactNode } from "react";
import { fmtInt, fmtPct, fmtUsd, ratio } from "@/lib/format";
import type { Lifecycle } from "@/lib/stats/types";
import { Proof } from "@/components/proof/proof";
import { Panel, Swatch, Tile } from "./parts";

const STEP = "var(--series-csr)";
/** Job outcomes: completed carries on the funnel blue, still open the lighter blue, canceled red */
const OUTCOMES = [
  { k: "completed", label: "Completed", color: "var(--series-csr)" },
  { k: "open", label: "Still open", color: "var(--series-ai)" },
  { k: "canceled", label: "Canceled", color: "var(--series-missed)" },
] as const;

interface Step {
  label: string;
  n: number;
  /** Share of the step before, with its proof key */
  pct: number;
  proofKey: string;
  /** What fell out between the step before and this one */
  lost: ReactNode;
  note?: ReactNode;
}

export function LifecycleSection({ life }: { life: Lifecycle }) {
  const steps: Step[] = [
    {
      label: "Leads",
      n: life.leads,
      pct: ratio(life.leads, life.calls),
      proofKey: "life:calls",
      lost: `${fmtInt(life.calls - life.leads)} calls were not leads (spam, vendors, existing customers)`,
    },
    {
      label: "Got a job",
      n: life.booked,
      pct: ratio(life.booked, life.leads),
      proofKey: "life:leads",
      lost: `${fmtInt(life.leads - life.booked)} leads got no job`,
      note: `${fmtInt(life.confirmed)} confirmed · ${fmtInt(life.inferred)} inferred`,
    },
    {
      label: "Invoiced",
      n: life.invoicedJobs,
      pct: ratio(life.invoicedJobs, life.booked),
      proofKey: "life:has-invoice",
      lost: (
        <>
          {fmtInt(life.booked - life.invoicedJobs)} jobs not invoiced: {fmtInt(life.open)} still open, {fmtInt(life.canceled)} canceled,{" "}
          <span className={life.completedNotInvoiced ? "font-medium text-warm-text" : undefined}>{fmtInt(life.completedNotInvoiced)} completed with no invoice</span>
          <Proof k="life:completed-not-invoiced" label="Completed jobs with no invoice" shown={fmtInt(life.completedNotInvoiced)} />
        </>
      ),
    },
    {
      label: "Paid in full",
      n: life.paidJobs,
      pct: ratio(life.paidJobs, life.invoicedJobs),
      proofKey: "life:paid-in-full",
      lost: `${fmtInt(life.invoicedJobs - life.paidJobs)} invoiced jobs still owe money`,
    },
  ];
  // Where most drop off, after the leads (most calls in are never leads: spam, vendors, customers)
  const worst = steps.reduce((w, s, i) => (i > 0 && s.pct < steps[w].pct ? i : w), 1);
  const owed = Math.max(0, life.invoiced - life.collected);

  return (
    <Panel
      id="lifecycle"
      title="Call lifecycle"
      question="What became of the calls that came in, and where did they drop off?"
      info="Cohort View: the inbound calls from these dates, followed to the end. A lead is a caller who wanted work (Booked or Unbooked), a caller we owed a call back, or any call that got a job. A job is the one ServiceTitan links to the call (confirmed), or else the same customer's job at the same location within 72 hours (inferred). Jobs, invoices and payments count whenever they happened. Each percentage is of the step before."
    >
      <p className="mb-5 text-body">
        Of <strong className="num font-semibold">{fmtInt(life.calls)}</strong> calls in, <strong className="num font-semibold">{fmtInt(life.booked)}</strong> got a job and{" "}
        <strong className="num font-semibold">{fmtUsd(life.collected)}</strong> has been collected so far. After the leads, the biggest drop is at <strong className="font-semibold">{steps[worst].label.toLowerCase()}</strong>: {fmtPct(steps[worst].pct)} made it from the step before.
      </p>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <ol className="space-y-5" aria-label="Call lifecycle steps">
          <li className="flex items-baseline justify-between gap-3 text-small">
            <span className="font-medium">Calls in</span>
            <span className="num inline-flex items-center font-medium">
              {fmtInt(life.calls)}
              <Proof k="calls-in" label="Calls in" shown={fmtInt(life.calls)} />
            </span>
          </li>
          {steps.map((s, i) => (
            <li key={s.label} className="min-w-0">
              <p className={i === worst ? "mb-1.5 text-caption text-alarm" : "mb-1.5 text-caption text-muted-foreground"}>↓ {s.lost}</p>
              <div className="flex items-baseline justify-between gap-3 text-small">
                <span className="min-w-0 truncate font-medium">{s.label}</span>
                <span className="num inline-flex shrink-0 items-center font-medium">
                  {fmtInt(s.n)}
                  <span className="ml-1.5 font-normal text-muted-foreground">{fmtPct(s.pct)}</span>
                  <Proof k={s.proofKey} label={`${s.label}, share of the step before`} shown={fmtPct(s.pct)} />
                </span>
              </div>
              {/* One scale for every bar: the leads */}
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-subtle">
                <div className="h-full rounded-full" style={{ width: `${Math.max(s.n > 0 ? 2 : 0, ratio(s.n, life.leads) * 100)}%`, background: STEP }} />
              </div>
              {s.note ? <p className="mt-1 text-caption text-muted-foreground">{s.note}</p> : null}
              {s.label === "Got a job" && life.booked ? <Outcomes life={life} /> : null}
            </li>
          ))}
        </ol>

        <div className="grid grid-cols-2 content-start overflow-hidden rounded-[12px] border border-line lg:grid-cols-1">
          <Tile
            label="Invoiced"
            value={fmtUsd(life.invoiced)}
            sub={`${fmtInt(life.invoicedJobs)} jobs`}
            className="border-b border-line"
            proof={<Proof k="life:invoiced" label="Invoiced, Cohort View" shown={fmtUsd(life.invoiced)} />}
          />
          <Tile
            label="Collected"
            value={fmtUsd(life.collected)}
            sub={life.invoiced ? `${fmtPct(ratio(life.collected, life.invoiced))} of invoiced` : "Nothing invoiced yet"}
            className="border-b border-line"
            proof={<Proof k="life:collected" label="Collected, Cohort View" shown={fmtUsd(life.collected)} />}
          />
          <Tile label="Still owed" value={fmtUsd(owed)} sub="Invoiced minus collected" tone={owed ? "text-warm-text" : undefined} className="col-span-2 lg:col-span-1" />
        </div>
      </div>
    </Panel>
  );
}

/** What happened to the jobs: completed, still open, canceled */
function Outcomes({ life }: { life: Lifecycle }) {
  return (
    <div className="mt-3 rounded-[10px] bg-ground p-3">
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={OUTCOMES.map((o) => `${o.label}: ${life[o.k]}`).join(", ")}>
        {OUTCOMES.filter((o) => life[o.k] > 0).map((o) => (
          <div key={o.k} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(life[o.k] / life.booked) * 100}%`, background: o.color }} title={`${o.label}: ${fmtInt(life[o.k])} (${fmtPct(ratio(life[o.k], life.booked))})`} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-caption">
        {OUTCOMES.map((o) => (
          <li key={o.k} className="flex items-center gap-1.5">
            <Swatch color={o.color} />
            <span className="text-muted-foreground">{o.label}</span>
            <span className="num font-semibold">{fmtInt(life[o.k])}</span>
            <span className="num text-muted-foreground">({fmtPct(ratio(life[o.k], life.booked))})</span>
            <Proof k={`life:${o.k}`} label={`Jobs ${o.label.toLowerCase()}`} shown={fmtInt(life[o.k])} />
          </li>
        ))}
      </ul>
    </div>
  );
}
