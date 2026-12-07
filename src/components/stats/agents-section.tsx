"use client";

import { fmtInt, fmtPct, ratio } from "@/lib/format";
import type { AgentCounts, AgentRow, StatsData } from "@/lib/stats/types";
import { ChartLegend } from "@/components/charts/kit";
import { DataTable, type Col } from "@/components/common/data-table";
import { Note, Panel } from "./parts";

const PICKED = "var(--series-ai)";
const BOOKED = "var(--series-csr)";

/** "120 picked up · 18 booked" */
function Counts({ v }: { v: AgentCounts }) {
  return (
    <span className="num whitespace-nowrap">
      {fmtInt(v.pickedUp)} <span className="text-muted-foreground">picked up</span> · {fmtInt(v.booked)} <span className="text-muted-foreground">booked</span>
    </span>
  );
}

export function AgentsSection({ agents, months, csvName }: { agents: AgentRow[]; months: StatsData["months"]; csvName: string }) {
  const max = Math.max(1, ...agents.map((a) => a.pickedUp));

  const monthCols: Col<AgentRow>[] = months.map((m) => ({
    id: m.key,
    header: m.label,
    align: "right",
    value: (a) => a.months[m.key]?.pickedUp ?? 0,
    cell: (a) => {
      const v = a.months[m.key];
      return v ? <Counts v={v} /> : "–";
    },
  }));
  const columns: Col<AgentRow>[] = [
    { id: "name", header: "Agent", mobile: "title", value: (a) => a.name, cell: (a) => <span className="font-medium">{a.name}</span> },
    ...(months.length > 1 ? monthCols : []),
    { id: "pickedUp", header: "Calls picked up", align: "right", value: (a) => a.pickedUp, cell: (a) => fmtInt(a.pickedUp) },
    { id: "booked", header: "Booked", align: "right", value: (a) => a.booked, cell: (a) => <span className="font-medium">{fmtInt(a.booked)}</span> },
    { id: "rate", header: "Booking rate", align: "right", value: (a) => ratio(a.booked, a.pickedUp), cell: (a) => fmtPct(ratio(a.booked, a.pickedUp)) },
  ];
  const csvColumns: Col<AgentRow>[] = [
    { id: "name", header: "Agent", value: (a) => a.name },
    ...months.flatMap((m): Col<AgentRow>[] => [
      { id: `${m.key}-p`, header: `${m.label} calls picked up`, value: (a) => a.months[m.key]?.pickedUp ?? 0 },
      { id: `${m.key}-b`, header: `${m.label} booked`, value: (a) => a.months[m.key]?.booked ?? 0 },
    ]),
    { id: "pickedUp", header: "Calls picked up", value: (a) => a.pickedUp },
    { id: "booked", header: "Booked", value: (a) => a.booked },
    { id: "rate", header: "Booking rate", value: (a) => fmtPct(ratio(a.booked, a.pickedUp)) },
  ];

  return (
    <Panel
      id="agents"
      title="Calls by agent"
      question={
        months.length > 1
          ? `How many calls each agent picked up, and how many of them were booked (${months.map((m) => m.label).join(", ")}).`
          : `How many calls each agent picked up in ${months[0]?.label ?? "this period"}, and how many of them were booked.`
      }
      info="Picked up: incoming calls the agent answered, of any type (new customers, existing customers, not a lead). Booked: those calls ServiceTitan typed Booked. Calls the agent made are not counted."
    >
      {agents.length === 0 ? (
        <p className="text-small text-muted-foreground">No calls were picked up in this period.</p>
      ) : (
        <>
          <ChartLegend
            className="mb-4"
            items={[
              { label: "Calls picked up", color: PICKED },
              { label: "Booked", color: BOOKED },
            ]}
          />
          <ul className="space-y-3" aria-label="Calls picked up and booked, by agent">
            {agents.slice(0, 15).map((a) => (
              <li key={a.name} className="grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] sm:items-center">
                <p className="truncate text-small font-medium">{a.name}</p>
                <div className="h-4 min-w-0" role="img" aria-label={`${a.name}: ${a.pickedUp} calls picked up, ${a.booked} booked`}>
                  <div className="relative h-full rounded-r-[4px]" style={{ width: `${Math.max(1.5, (a.pickedUp / max) * 100)}%`, background: PICKED }}>
                    {a.booked > 0 ? (
                      <div
                        className="absolute inset-y-0 left-0 rounded-r-[4px] border-r-2 border-panel"
                        style={{ width: `${Math.max(2, (a.booked / a.pickedUp) * 100)}%`, background: BOOKED }}
                      />
                    ) : null}
                  </div>
                </div>
                <p className="text-caption sm:w-56 sm:text-right">
                  <Counts v={a} /> <span className="num text-muted-foreground">({fmtPct(ratio(a.booked, a.pickedUp))})</span>
                </p>
              </li>
            ))}
          </ul>
          <Note>
            {agents.length > 15 ? "Showing the 15 agents who picked up the most calls. The table lists everyone. " : ""}
            The dark part of each bar is the calls that were booked.
          </Note>
          <div className="mt-6">
            <DataTable caption="Calls by agent" rows={agents} columns={columns} csvColumns={csvColumns} rowKey={(a) => a.name} initialSort={{ id: "pickedUp", desc: true }} pageSize={10} csvName={csvName} />
          </div>
        </>
      )}
    </Panel>
  );
}
