"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { HOT_LEAD_DAYS, type HotLeadSummary } from "@/lib/callbacks/hot-leads";
import { fmtInt, fmtPct, ratio } from "@/lib/format";
import { Proof } from "@/components/proof/proof";
import { Panel, Swatch } from "./parts";

/** Booked, still hot, done, lost: the call back outcome colors (blue, amber, gray for finished by hand, red) */
const PARTS = [
  { k: "booked", label: "Booked", color: "var(--outcome-us)" },
  { k: "hot", label: "Still hot", color: "var(--outcome-customer)" },
  { k: "done", label: "Done (3 tries or declined)", color: "var(--outcome-hand)" },
  { k: "lost", label: "Lost", color: "var(--outcome-open)" },
] as const;

export function HotLeadsSection({ data: s }: { data: HotLeadSummary }) {
  return (
    <Panel
      id="hot-leads"
      title="Hot leads"
      question="Callers who wanted new work but did not book. Did we win them back?"
      info={`Calls a CSR or Broccoli AI picked up that ServiceTitan typed Unbooked (leaving out Wrong Number and Don't Provide Service Needed). Hot for ${HOT_LEAD_DAYS} days, then lost. Booked when the customer gets a job after the call, or the number has a Booked call after it. Done when all 3 follow-up tries are ticked, or the customer declined.`}
      actions={
        <Link href="/callbacks#hot-leads" className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-line-strong px-3 text-small font-medium hover:bg-subtle">
          See them in Callbacks
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      }
    >
      {s.total === 0 ? (
        <p className="text-small text-muted-foreground">No hot leads in this period.</p>
      ) : (
        <>
          <p className="mb-4 text-body">
            <strong className="num font-semibold">{fmtInt(s.total)}</strong>
            <Proof k="hot:total" label="Hot leads" shown={fmtInt(s.total)} /> callers did not book. We won back <strong className="num font-semibold">{fmtInt(s.booked)}</strong> (
            {fmtPct(ratio(s.booked, s.total))})
            <Proof k="hot:booked" label="Hot leads won back" shown={fmtPct(ratio(s.booked, s.total))} />.
            {s.notCalled ? (
              <>
                {" "}
                <strong className="num font-semibold text-alarm">{fmtInt(s.notCalled)}</strong>
                <Proof k="hot:notCalled" label="Hot leads not called back" shown={fmtInt(s.notCalled)} /> {s.notCalled === 1 ? "has" : "have"} not been called yet.
              </>
            ) : null}
          </p>
          <div className="flex h-4 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={PARTS.map((p) => `${p.label}: ${s[p.k]}`).join(", ")}>
            {PARTS.filter((p) => s[p.k] > 0).map((p) => (
              <div key={p.k} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(s[p.k] / s.total) * 100}%`, background: p.color }} title={`${p.label}: ${s[p.k]}`} />
            ))}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-small">
            {PARTS.map((p) => (
              <li key={p.k} className="flex items-center gap-2">
                <Swatch color={p.color} />
                <span className="text-muted-foreground">{p.label}</span>
                <span className="num font-semibold">{fmtInt(s[p.k])}</span>
                <span className="num text-muted-foreground">({fmtPct(ratio(s[p.k], s.total))})</span>
                <Proof k={`hot:${p.k}`} label={`Hot leads: ${p.label}`} shown={fmtInt(s[p.k])} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
