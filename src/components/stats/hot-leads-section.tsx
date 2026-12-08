"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { HOT_LEAD_DAYS, type HotLeadSummary } from "@/lib/callbacks/hot-leads";
import { fmtInt, fmtPct, ratio } from "@/lib/format";
import { Panel, Swatch, Tile } from "./parts";

/** Booked, still hot, lost: the same three colors as the call back outcomes (blue, amber, red) */
const PARTS = [
  { k: "booked", label: "Booked", color: "var(--outcome-us)" },
  { k: "hot", label: "Still hot", color: "var(--outcome-customer)" },
  { k: "lost", label: "Lost", color: "var(--outcome-open)" },
] as const;

export function HotLeadsSection({ data: s }: { data: HotLeadSummary }) {
  return (
    <Panel
      id="hot-leads"
      title="Hot leads"
      question={`${fmtInt(s.total)} callers asked for new work and did not book. How many did we win back?`}
      info={`Calls a CSR or Broccoli AI picked up that ServiceTitan typed Unbooked (leaving out Wrong Number and Don't Provide Service Needed). Hot for ${HOT_LEAD_DAYS} days, then lost. Booked when the customer gets a job after the call, or the number has a Booked call after it.`}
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
              </li>
            ))}
          </ul>
          <div className="mt-6 grid grid-cols-2 overflow-hidden rounded-[12px] border border-line sm:grid-cols-4">
            <Tile label="Hot leads" value={fmtInt(s.total)} sub="Asked for new work, not booked" className="border-r border-b border-line sm:border-b-0" />
            <Tile label="Won back" value={fmtPct(ratio(s.booked, s.total))} sub={`${fmtInt(s.booked)} booked later`} className="border-b border-line sm:border-r sm:border-b-0" />
            <Tile label="Still hot" value={fmtInt(s.hot)} sub={`Under ${HOT_LEAD_DAYS} days old`} className="border-r border-line" />
            <Tile label="Not called yet" value={fmtInt(s.notCalled)} sub="Still hot, no follow-up call" tone={s.notCalled ? "text-alarm" : undefined} />
          </div>
        </>
      )}
    </Panel>
  );
}
