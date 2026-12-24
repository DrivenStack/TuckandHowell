"use client";

import { useState } from "react";
import { ChartColumn, ChevronDown, Table2 } from "lucide-react";
import { fmtInt, fmtPct, ratio } from "@/lib/format";
import { MIN_LEAD_CALLS, PERFORMANCE_BANDS, performanceLevel, type Level } from "@/lib/stats/performance";
import type { AgentCounts, AgentRow, StatsData } from "@/lib/stats/types";
import { DataTable, type Col } from "@/components/common/data-table";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Proof, useProofOn } from "@/components/proof/proof";
import { LEVEL_COLOR, Panel, PerformanceKey, Swatch } from "./parts";

const NO_LEVEL = "var(--line-strong)";
const colorOf = (l: Level | null) => (l ? LEVEL_COLOR[l] : NO_LEVEL);
const wordOf = (l: Level | null) => (l ? PERFORMANCE_BANDS.find((b) => b.level === l)!.word : "Too few to judge");

const rateOf = (v: AgentCounts) => ratio(v.booked, v.leadCalls);
const levelOf = (v: AgentCounts) => performanceLevel(v.booked, v.leadCalls);

/** Colored dot, the rate, and the plain word, so the color never stands alone */
function Rating({ v, words = true }: { v: AgentCounts; words?: boolean }) {
  const l = levelOf(v);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Swatch color={colorOf(l)} />
      <span className="num font-semibold">{v.leadCalls ? fmtPct(rateOf(v)) : "–"}</span>
      {words ? <span className="text-muted-foreground">{wordOf(l)}</span> : null}
    </span>
  );
}

const NO_CALLS: AgentCounts = { pickedUp: 0, leadCalls: 0, booked: 0 };

/** Phones: the verify button for one person, above their numbers (Super Admin only) */
function AgentProof({ a }: { a: AgentRow }) {
  const on = useProofOn();
  if (!on) return null;
  return (
    <p className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5 text-caption text-muted-foreground">
      Verify in ServiceTitan
      <Proof k={`agent:${a.name}`} label={`${a.name} booking rate`} shown={fmtPct(rateOf(a))} />
    </p>
  );
}

/** One person on a phone: name, rating and bar; tapping opens only their numbers, as a small table */
function AgentItem({ a, months, open, onToggle }: { a: AgentRow; months: StatsData["months"]; open: boolean; onToggle: () => void }) {
  const id = `agent-${a.name.replace(/\W+/g, "-")}`;
  // One column per month when the dates cover more than one, then the total
  const cols: { key: string; label: string; v: AgentCounts }[] = [
    ...(months.length > 1 ? months.map((m) => ({ key: m.key, label: m.label.slice(0, 3), v: a.months[m.key] ?? NO_CALLS })) : []),
    { key: "total", label: "Total", v: a },
  ];
  const lines: { label: string; value: (v: AgentCounts) => string }[] = [
    { label: "Wanted work", value: (v) => fmtInt(v.leadCalls) },
    { label: "Booked", value: (v) => fmtInt(v.booked) },
    { label: "Not booked", value: (v) => fmtInt(v.leadCalls - v.booked) },
    { label: "Booking rate", value: (v) => (v.leadCalls ? fmtPct(rateOf(v)) : "–") },
  ];
  return (
    <li className="min-w-0">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} className="block w-full rounded-[10px] px-2 py-2.5 text-left active:bg-subtle">
        <span className="flex items-center justify-between gap-3 text-small">
          <span className="min-w-0 truncate font-medium">{a.name}</span>
          <span className="flex shrink-0 items-center gap-1.5">
            <Rating v={a} />
            <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
          </span>
        </span>
        <span className="mt-1.5 block h-2.5 overflow-hidden rounded-full bg-subtle" aria-hidden>
          {a.leadCalls ? <span className="block h-full rounded-full" style={{ width: `${Math.max(2, rateOf(a) * 100)}%`, background: colorOf(levelOf(a)) }} /> : null}
        </span>
      </button>
      {open ? (
        <div id={id} className="mx-2 mt-1 mb-3 overflow-x-auto rounded-[10px] border border-line">
          <AgentProof a={a} />
          <table className="w-full text-small">
            <caption className="sr-only">{a.name}</caption>
            {cols.length > 1 ? (
              <thead>
                <tr className="border-b border-line text-caption text-muted-foreground">
                  <td className="px-3 py-2" />
                  {cols.map((c) => (
                    <th key={c.key} scope="col" className="px-3 py-2 text-right font-medium">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
            ) : null}
            <tbody>
              {lines.map((l) => (
                <tr key={l.label} className="border-b border-line last:border-0">
                  <th scope="row" className="px-3 py-2 text-left font-normal text-muted-foreground">
                    {l.label}
                  </th>
                  {cols.map((c) => (
                    <td key={c.key} className="num px-3 py-2 text-right font-medium">
                      {l.value(c.v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </li>
  );
}

export function AgentsSection({ agents: all, months, csvName }: { agents: AgentRow[]; months: StatsData["months"]; csvName: string }) {
  // Only booking calls count here: people with no callers who wanted work are left out
  const agents = all.filter((a) => a.leadCalls > 0);
  /** Computer view: the table instead of the bars */
  const [table, setTable] = useState(false);
  /** Phone view: the person whose numbers are open */
  const [picked, setPicked] = useState<string | null>(null);
  // Judged agents first, best booking rate on top; then those with too few lead calls
  const sorted = [...agents].sort((a, b) => {
    const la = levelOf(a) !== null;
    const lb = levelOf(b) !== null;
    if (la !== lb) return la ? -1 : 1;
    return la ? rateOf(b) - rateOf(a) || b.leadCalls - a.leadCalls : b.leadCalls - a.leadCalls;
  });
  const judged = sorted.filter((a) => levelOf(a) !== null);
  const team = agents.reduce((s, a) => ({ booked: s.booked + a.booked, leadCalls: s.leadCalls + a.leadCalls }), { booked: 0, leadCalls: 0 });
  const best = judged[0];
  const worst = judged.length > 1 ? judged[judged.length - 1] : null;

  const monthCols: Col<AgentRow>[] = months.map((m) => ({
    id: m.key,
    header: m.label,
    align: "right",
    value: (a) => rateOf(a.months[m.key] ?? { pickedUp: 0, leadCalls: 0, booked: 0 }),
    cell: (a) => {
      const v = a.months[m.key];
      return v ? (
        <span className="flex flex-col items-end leading-tight">
          <Rating v={v} words={false} />
          <span className="num mt-0.5 text-caption text-muted-foreground">
            {fmtInt(v.booked)} of {fmtInt(v.leadCalls)} booked
          </span>
        </span>
      ) : (
        "–"
      );
    },
  }));
  const columns: Col<AgentRow>[] = [
    { id: "name", header: "Agent", mobile: "title", value: (a) => a.name, cell: (a) => <span className="font-medium">{a.name}</span> },
    ...(months.length > 1 ? monthCols : []),
    { id: "leadCalls", header: "Wanted work", align: "right", value: (a) => a.leadCalls, cell: (a) => fmtInt(a.leadCalls) },
    { id: "booked", header: "Booked", align: "right", value: (a) => a.booked, cell: (a) => fmtInt(a.booked) },
    { id: "notBooked", header: "Not booked", align: "right", value: (a) => a.leadCalls - a.booked, cell: (a) => fmtInt(a.leadCalls - a.booked) },
    {
      id: "rate",
      header: "Booking rate",
      align: "right",
      value: (a) => (levelOf(a) ? rateOf(a) : -1),
      cell: (a) => (
        <span className="inline-flex items-center gap-1">
          <Rating v={a} words={false} />
          <Proof k={`agent:${a.name}`} label={`${a.name} booking rate`} shown={fmtPct(rateOf(a))} />
        </span>
      ),
    },
  ];
  const csvColumns: Col<AgentRow>[] = [
    { id: "name", header: "Agent", value: (a) => a.name },
    ...months.flatMap((m): Col<AgentRow>[] => [
      { id: `${m.key}-l`, header: `${m.label} wanted work`, value: (a) => a.months[m.key]?.leadCalls ?? 0 },
      { id: `${m.key}-b`, header: `${m.label} booked`, value: (a) => a.months[m.key]?.booked ?? 0 },
    ]),
    { id: "leadCalls", header: "Wanted work (lead calls)", value: (a) => a.leadCalls },
    { id: "booked", header: "Booked", value: (a) => a.booked },
    { id: "notBooked", header: "Not booked", value: (a) => a.leadCalls - a.booked },
    { id: "rate", header: "Booking rate", value: (a) => (a.leadCalls ? fmtPct(rateOf(a)) : "") },
    { id: "rating", header: "Rating", value: (a) => wordOf(levelOf(a)) },
  ];

  return (
    <Panel
      id="agents"
      title="Team performance"
      question="Of the callers who wanted work, how many did each agent book?"
      info={`Booking rate = calls booked ÷ calls where the caller wanted work (ServiceTitan lead calls: typed Booked or Unbooked). Only these calls are shown: other calls an agent picks up (existing jobs, billing, not a lead) are left out and do not count against them. Agents with fewer than ${MIN_LEAD_CALLS} such calls are not rated.`}
      actions={
        agents.length ? (
          <Button variant="outline" className="hidden lg:inline-flex" onClick={() => setTable(!table)}>
            {table ? <ChartColumn aria-hidden /> : <Table2 aria-hidden />}
            {table ? "Convert to bar view" : "Convert to table view"}
          </Button>
        ) : null
      }
    >
      {agents.length === 0 ? (
        <p className="text-small text-muted-foreground">No callers wanted work in this period.</p>
      ) : (
        <>
          {team.leadCalls ? (
            <p className="mb-5 text-body">
              The team booked <strong className="num font-semibold">{fmtPct(ratio(team.booked, team.leadCalls))}</strong>
              <Proof k="agents:team" label="Team booking rate" shown={fmtPct(ratio(team.booked, team.leadCalls))} /> of callers who wanted work
              {best ? (
                <>
                  . Best: <strong className="font-semibold">{best.name}</strong> ({fmtPct(rateOf(best))})
                </>
              ) : null}
              {worst && levelOf(worst)! >= 4 ? (
                <>
                  . Needs attention: <strong className="font-semibold">{worst.name}</strong> ({fmtPct(rateOf(worst))})
                </>
              ) : null}
              .
            </p>
          ) : null}

          {/* Small screens: tap a person to open their own numbers under their bar */}
          <p className="mb-2 text-caption text-muted-foreground lg:hidden">Tap a name to see their numbers.</p>
          <ul className="-mx-2 lg:hidden" aria-label="Booking rate by agent">
            {sorted.map((a) => (
              <AgentItem key={a.name} a={a} months={months} open={picked === a.name} onToggle={() => setPicked(picked === a.name ? null : a.name)} />
            ))}
          </ul>

          {table ? (
            <div className="hidden lg:block">
              <DataTable caption="Team performance" rows={sorted} columns={columns} csvColumns={csvColumns} rowKey={(a) => a.name} pageSize={15} csvName={csvName} />
            </div>
          ) : null}
          <ul className={cn("hidden space-y-3", !table && "lg:block")} aria-label="Booking rate by agent">
            {sorted.map((a) => {
              const l = levelOf(a);
              return (
                <li
                  key={a.name}
                  className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_minmax(0,15rem)] items-center gap-x-4"
                  title={`${a.name}: booked ${a.booked} of ${a.leadCalls} callers who wanted work.`}
                >
                  <p className="min-w-0">
                    <span className="block truncate text-small font-medium">{a.name}</span>
                    <span className="num block text-caption text-muted-foreground">{fmtInt(a.leadCalls)} {a.leadCalls === 1 ? "caller" : "callers"} wanted work</span>
                  </p>
                  <div className="h-3 min-w-0 overflow-hidden rounded-full bg-subtle" role="img" aria-label={`${a.name}: ${l ? fmtPct(rateOf(a)) : "not rated"}`}>
                    {a.leadCalls ? <div className="h-full rounded-full" style={{ width: `${Math.max(2, rateOf(a) * 100)}%`, background: colorOf(l) }} /> : null}
                  </div>
                  <p className="text-right text-small">
                    <Rating v={a} />
                    <Proof k={`agent:${a.name}`} label={`${a.name} booking rate`} shown={fmtPct(rateOf(a))} className="ml-1" />
                    <span className="num block text-caption text-muted-foreground">
                      {`${fmtInt(a.booked)} booked · ${fmtInt(a.leadCalls - a.booked)} not booked`}
                    </span>
                  </p>
                </li>
              );
            })}
          </ul>
          <div className="mt-5 hidden lg:block">
            <PerformanceKey
              items={[...PERFORMANCE_BANDS.map((b) => ({ color: LEVEL_COLOR[b.level], label: `${b.word} (${b.label})` })), { color: NO_LEVEL, label: `Too few to judge (under ${MIN_LEAD_CALLS})` }]}
            />
          </div>
        </>
      )}
    </Panel>
  );
}
