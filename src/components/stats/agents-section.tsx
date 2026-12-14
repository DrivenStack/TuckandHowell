"use client";

import { fmtInt, fmtPct, ratio } from "@/lib/format";
import { MIN_LEAD_CALLS, PERFORMANCE_BANDS, performanceLevel, type Level } from "@/lib/stats/performance";
import type { AgentCounts, AgentRow, StatsData } from "@/lib/stats/types";
import { DataTable, type Col } from "@/components/common/data-table";
import { LEVEL_COLOR, MoreDetails, Panel, PerformanceKey, Swatch } from "./parts";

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

export function AgentsSection({ agents, months, csvName }: { agents: AgentRow[]; months: StatsData["months"]; csvName: string }) {
  // Judged agents first, best booking rate on top; then those with too few lead calls
  const sorted = [...agents].sort((a, b) => {
    const la = levelOf(a) !== null;
    const lb = levelOf(b) !== null;
    if (la !== lb) return la ? -1 : 1;
    return la ? rateOf(b) - rateOf(a) || b.leadCalls - a.leadCalls : b.pickedUp - a.pickedUp;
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
            {fmtInt(v.booked)} of {fmtInt(v.leadCalls)} · {fmtInt(v.pickedUp)} calls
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
    { id: "pickedUp", header: "Calls picked up", align: "right", value: (a) => a.pickedUp, cell: (a) => fmtInt(a.pickedUp) },
    { id: "leadCalls", header: "Wanted work", align: "right", value: (a) => a.leadCalls, cell: (a) => fmtInt(a.leadCalls) },
    { id: "booked", header: "Booked", align: "right", value: (a) => a.booked, cell: (a) => fmtInt(a.booked) },
    { id: "rate", header: "Booking rate", align: "right", value: (a) => (levelOf(a) ? rateOf(a) : -1), cell: (a) => <Rating v={a} words={false} /> },
  ];
  const csvColumns: Col<AgentRow>[] = [
    { id: "name", header: "Agent", value: (a) => a.name },
    ...months.flatMap((m): Col<AgentRow>[] => [
      { id: `${m.key}-p`, header: `${m.label} calls picked up`, value: (a) => a.months[m.key]?.pickedUp ?? 0 },
      { id: `${m.key}-l`, header: `${m.label} wanted work`, value: (a) => a.months[m.key]?.leadCalls ?? 0 },
      { id: `${m.key}-b`, header: `${m.label} booked`, value: (a) => a.months[m.key]?.booked ?? 0 },
    ]),
    { id: "pickedUp", header: "Calls picked up", value: (a) => a.pickedUp },
    { id: "leadCalls", header: "Wanted work (lead calls)", value: (a) => a.leadCalls },
    { id: "booked", header: "Booked", value: (a) => a.booked },
    { id: "rate", header: "Booking rate", value: (a) => (a.leadCalls ? fmtPct(rateOf(a)) : "") },
    { id: "rating", header: "Rating", value: (a) => wordOf(levelOf(a)) },
  ];

  return (
    <Panel
      id="agents"
      title="Team performance"
      question="Of the callers who wanted work, how many did each agent book?"
      info={`Booking rate = calls booked ÷ calls where the caller wanted work (ServiceTitan lead calls: typed Booked or Unbooked). Other calls an agent picks up (existing jobs, billing, not a lead) do not count against them. Agents with fewer than ${MIN_LEAD_CALLS} such calls are not rated.`}
    >
      {agents.length === 0 ? (
        <p className="text-small text-muted-foreground">No calls were picked up in this period.</p>
      ) : (
        <>
          {team.leadCalls ? (
            <p className="mb-5 text-body">
              The team booked <strong className="num font-semibold">{fmtPct(ratio(team.booked, team.leadCalls))}</strong> of callers who wanted work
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

          {/* Small screens: one line per rated agent (name and rating) over its bar; the rest go in one line */}
          <ul className="space-y-3.5 lg:hidden" aria-label="Booking rate by agent">
            {judged.map((a) => {
              const l = levelOf(a);
              return (
                <li key={a.name} className="min-w-0">
                  <div className="flex items-baseline justify-between gap-3 text-small">
                    <span className="min-w-0 truncate font-medium">{a.name}</span>
                    <Rating v={a} />
                  </div>
                  <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-subtle" role="img" aria-label={`${a.name}: booked ${a.booked} of ${a.leadCalls}`}>
                    <div className="h-full rounded-full" style={{ width: `${Math.max(2, rateOf(a) * 100)}%`, background: colorOf(l) }} />
                  </div>
                </li>
              );
            })}
          </ul>
          {sorted.length > judged.length ? (
            <p className="mt-4 text-caption text-muted-foreground lg:hidden">
              Not rated (under {MIN_LEAD_CALLS} callers who wanted work):{" "}
              {sorted
                .filter((a) => levelOf(a) === null)
                .map((a) => a.name)
                .join(", ")}
              .
            </p>
          ) : null}

          <ul className="hidden space-y-3 lg:block" aria-label="Booking rate by agent">
            {sorted.map((a) => {
              const l = levelOf(a);
              return (
                <li
                  key={a.name}
                  className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_minmax(0,15rem)] items-center gap-x-4"
                  title={`${a.name}: booked ${a.booked} of ${a.leadCalls} callers who wanted work. Picked up ${a.pickedUp} calls in all.`}
                >
                  <p className="min-w-0">
                    <span className="block truncate text-small font-medium">{a.name}</span>
                    <span className="num block text-caption text-muted-foreground">{fmtInt(a.pickedUp)} calls picked up</span>
                  </p>
                  <div className="h-3 min-w-0 overflow-hidden rounded-full bg-subtle" role="img" aria-label={`${a.name}: ${l ? fmtPct(rateOf(a)) : "not rated"}`}>
                    {a.leadCalls ? <div className="h-full rounded-full" style={{ width: `${Math.max(2, rateOf(a) * 100)}%`, background: colorOf(l) }} /> : null}
                  </div>
                  <p className="text-right text-small">
                    <Rating v={a} />
                    <span className="num block text-caption text-muted-foreground">
                      {a.leadCalls ? `Booked ${fmtInt(a.booked)} of ${fmtInt(a.leadCalls)} who wanted work` : "No callers wanted work"}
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

          <MoreDetails label={months.length > 1 ? "month by month" : "the table"}>
            <DataTable caption="Team performance" rows={sorted} columns={columns} csvColumns={csvColumns} rowKey={(a) => a.name} pageSize={15} csvName={csvName} />
          </MoreDetails>
        </>
      )}
    </Panel>
  );
}
