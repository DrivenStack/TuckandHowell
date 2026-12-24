"use client";

/**
 * Hot leads: callers who asked for new work, were picked up, and did not book (ServiceTitan call
 * type Unbooked). Hot for 7 days, then Lost; Booked as soon as a job or a booked call follows.
 * Each lead has 3 follow-up tries to tick (saved in ServiceTitan); after 3, or a decline, it is Done.
 * Rules in lib/callbacks/hot-leads.ts.
 */
import { useState } from "react";
import { Bot, CalendarCheck, CheckCheck, Flame, Headset, Search, TimerOff } from "lucide-react";
import { HOT_LEAD_DAYS, isNotCalled, summarizeHotLeads, type HotLeadRow, type HotLeadStatus } from "@/lib/callbacks/hot-leads";
import { MAX_TRIES, triesFinished } from "@/lib/callbacks/lead-touches";
import { agentLabel, REACHED_MIN_SECONDS } from "@/lib/callbacks/live";
import { fmtElapsed, fmtInt, fmtPct, ratio } from "@/lib/format";
import { fmt, fmtTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useNow } from "@/components/app/hooks";
import { DataTable, type Col } from "@/components/common/data-table";
import { EmptyState, SourceNote } from "@/components/common/page";
import { Input } from "@/components/ui/input";
import { useIsSuperAdmin } from "@/store/me";
import { Proof } from "@/components/proof/proof";
import { NoteCell } from "./note-cell";
import { TryDialog } from "./try-dialog";

type Show = HotLeadStatus | "NotCalled" | "All";

const STATUS_ORDER: Record<HotLeadStatus, number> = { Hot: 0, Booked: 1, Done: 2, Lost: 3 };

/** Which try box was clicked: tick try n, or untick it */
type Asking = { row: HotLeadRow; n: number; undo: boolean };
type Pick = (row: HotLeadRow, n: number, undo: boolean) => void;

export function HotLeads({ rows: all, onSaved, rangeLabel, csvName }: { rows: HotLeadRow[]; onSaved: () => Promise<void>; rangeLabel: string; csvName: string }) {
  const [show, setShow] = useState<Show>("Hot");
  const [asking, setAsking] = useState<Asking | null>(null);
  const pick: Pick = (row, n, undo) => setAsking({ row, n, undo });
  const [query, setQuery] = useState("");
  const now = useNow();
  const superAdmin = useIsSuperAdmin();
  const s = summarizeHotLeads(all);

  const q = query.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "");
  const rows = all
    .filter((r) => {
      if (show === "NotCalled" ? !isNotCalled(r) : show !== "All" && r.status !== show) return false;
      if (
        q &&
        !r.customerName.toLowerCase().includes(q) &&
        !(r.agentName ?? "").toLowerCase().includes(q) &&
        !(r.reason ?? "").toLowerCase().includes(q) &&
        !(qDigits.length >= 3 && r.phone.replace(/\D/g, "").includes(qDigits))
      )
        return false;
      return true;
    })
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.at - a.at);

  const columns: Col<HotLeadRow>[] = [
    {
      id: "when",
      header: "When",
      width: "5.75rem",
      value: (r) => r.at,
      cell: (r) => (
        <span className="num flex flex-col leading-tight" title={fmt(r.at, "EEEE, MMMM d, yyyy")}>
          <span className="font-medium whitespace-nowrap">{fmt(r.at, "MMM d")}</span>
          <span className="mt-0.5 text-caption whitespace-nowrap text-muted-foreground">{fmtTime(r.at)}</span>
          {/* Super Admin: the ServiceTitan Call ID, to look the call up */}
          {superAdmin ? <span className="mt-0.5 text-caption whitespace-nowrap text-cool" title="ServiceTitan Call ID">ID {r.callId}</span> : null}
        </span>
      ),
    },
    { id: "caller", header: "Caller", width: "12rem", mobile: "title", value: (r) => r.customerName, cell: (r) => <CallerCell r={r} /> },
    { id: "wanted", header: "What they wanted", mobileWide: true, value: (r) => r.memo ?? r.reason ?? "", cell: (r) => <WantedCell r={r} /> },
    {
      id: "status",
      header: "Status",
      width: "14rem",
      value: (r) => STATUS_ORDER[r.status] * 1e13 + (r.status === "Hot" ? r.lostAt : -r.at),
      cell: (r) => <StatusCell r={r} now={now} onPick={pick} />,
    },
  ];

  const csvColumns: Col<HotLeadRow>[] = [
    ...(superAdmin ? [{ id: "callId", header: "ServiceTitan Call ID", value: (r: HotLeadRow) => r.callId }] : []),
    { id: "date", header: "Call date", value: (r) => fmt(r.at, "yyyy-MM-dd") },
    { id: "time", header: "Time", value: (r) => fmtTime(r.at) },
    { id: "status", header: "Status", value: (r) => r.status },
    { id: "name", header: "Customer name", value: (r) => r.customerName },
    { id: "phone", header: "Caller phone", value: (r) => r.phone },
    { id: "new", header: "New or existing customer", value: (r) => (r.newCustomer ? "New" : "Existing") },
    { id: "calls", header: "Unbooked calls", value: (r) => r.calls },
    { id: "agent", header: "Picked up by", value: (r) => r.agentName ?? "" },
    { id: "reason", header: "Call reason", value: (r) => r.reason ?? "" },
    { id: "memo", header: "Memo", value: (r) => r.memo ?? "" },
    { id: "campaign", header: "Campaign", value: (r) => r.campaign ?? "" },
    { id: "length", header: "Length (sec)", value: (r) => r.lengthSec },
    { id: "followups", header: "Our follow-up calls", value: (r) => r.followUps },
    { id: "reached", header: "Reached on a follow-up?", value: (r) => (r.reached ? "Yes" : "No") },
    { id: "tries", header: "Tries ticked", value: (r) => r.tries.length },
    { id: "tryLog", header: "Try notes", value: (r) => r.tries.map(tryText).join(" | ") },
    { id: "booked", header: "Booked", value: (r) => r.bookedVia ?? "" },
    { id: "bookedAfter", header: "Booked after", value: (r) => (r.bookedAt ? fmtElapsed(r.bookedAt - r.at) : "") },
    { id: "lost", header: "Lost on", value: (r) => (r.status === "Booked" || r.status === "Done" ? "" : fmt(r.lostAt, "yyyy-MM-dd")) },
  ];

  const tabs: { id: Show; label: string; count: number }[] = [
    { id: "Hot", label: "Hot", count: s.hot },
    { id: "NotCalled", label: "Not called back", count: s.notCalled },
    { id: "Booked", label: "Booked", count: s.booked },
    { id: "Done", label: "Done", count: s.done },
    { id: "Lost", label: "Lost", count: s.lost },
    { id: "All", label: "All", count: s.total },
  ];

  return (
    <>
      <section aria-label="Hot lead summary" className="mb-8 grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-hero)] border border-line bg-line lg:grid-cols-5">
        {[
          { k: "hot:hot", label: "Hot leads", value: fmtInt(s.hot), sub: `Not booked yet, under ${HOT_LEAD_DAYS} days old`, tone: s.hot ? "text-warm-text" : undefined },
          { k: "hot:notCalled", label: "Not called back", value: fmtInt(s.notCalled), sub: "Hot leads with no follow-up call from us", tone: s.notCalled ? "text-alarm" : undefined },
          { k: "hot:booked", label: "Booked", value: fmtInt(s.booked), sub: (
              <>
                {fmtPct(ratio(s.booked, s.total))} of {fmtInt(s.total)} leads<span className="hidden lg:inline"> · {rangeLabel}</span>
              </>
            ), tone: undefined },
          { k: "hot:done", label: "Done", value: fmtInt(s.done), sub: `${MAX_TRIES} tries made, or they declined`, tone: undefined },
          { k: "hot:lost", label: "Lost", value: fmtInt(s.lost), sub: `Not booked within ${HOT_LEAD_DAYS} days`, tone: undefined },
        ].map((c, i) => (
          <div key={c.label} className={cn("bg-panel p-5 sm:p-6", i === 4 && "col-span-2 lg:col-span-1")}>
            <p className="flex items-center gap-1 text-small text-muted-foreground">
              {c.label}
              <Proof k={c.k} label={`Hot leads: ${c.label}`} shown={c.value} />
            </p>
            <p className={cn("num mt-2 text-[2.25rem] leading-none font-semibold tracking-[-0.03em]", c.tone)}>{c.value}</p>
            <p className="mt-2 text-caption text-muted-foreground">{c.sub}</p>
          </div>
        ))}
      </section>

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Show">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={show === t.id}
              onClick={() => setShow(t.id)}
              className={cn(
                "flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-small whitespace-nowrap transition-colors",
                show === t.id ? "border-ink bg-ink text-on-ink" : "border-line-strong hover:bg-subtle",
              )}
            >
              {t.label}
              <span className={cn("num rounded-full px-1.5 text-caption", show === t.id ? "bg-white/15" : "bg-subtle")}>{t.count}</span>
            </button>
          ))}
        </div>
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, phone, agent or reason" aria-label="Search hot leads" className="pl-9" />
        </div>
      </div>

      <DataTable
        caption="Hot leads"
        rows={rows}
        columns={columns}
        csvColumns={csvColumns}
        rowKey={(r) => r.id}
        pageSize={25}
        mobileCard={(r) => <HotLeadCard r={r} now={now} onPick={pick} />}
        csvName={csvName}
        rowClassName={(r) => (r.status === "Hot" ? "bg-warm-tint/40" : undefined)}
        empty={
          <EmptyState icon={Flame} title={all.length ? "No leads match" : "No hot leads in this period"} className="rounded-[var(--radius-panel)] border border-dashed border-line-strong">
            {all.length
              ? show === "NotCalled" && !q
                ? "Every hot lead in this period has had a follow-up call from us."
                : show === "Hot" && !q
                ? "Every lead in this period has been booked, finished or lost. Choose All to see them."
                : "Try another status or date range, or clear the search."
              : "When a caller asks for new work and does not book, they appear here."}
          </EmptyState>
        }
      />

      <p className="mt-4 text-caption text-muted-foreground">
        A hot lead is a call a CSR or Broccoli AI picked up where the caller asked for new work but did not book: ServiceTitan call type Unbooked. Calls with the reason &quot;Wrong Number&quot; or
        &quot;Don&apos;t Provide Service Needed&quot; are left out. A lead stays Hot for {HOT_LEAD_DAYS} days, then turns Lost. It turns Booked when that customer gets a job created after the call,
        or that number has a Booked call after it (even after it was lost). Several Unbooked calls from one number count as one lead, shown at the latest call. Follow-up calls are our outbound
        calls to the number; reached means one lasted {REACHED_MIN_SECONDS} seconds or more. Tick a try box each time you follow up and pick what happened; it is saved as a line in the
        call&apos;s memo in ServiceTitan. After {MAX_TRIES} tries, or as soon as the customer declines, the lead is Done and leaves the Hot list. A lead that books is Booked either way.
      </p>
      {asking ? <TryDialog row={asking.row} n={asking.n} undo={asking.undo} onClose={() => setAsking(null)} onSaved={onSaved} /> : null}
      <SourceNote source="ServiceTitan calls and jobs, live" className="mt-2" />
    </>
  );
}

/** One hot lead on a phone */
function HotLeadCard({ r, now, onPick }: { r: HotLeadRow; now: number; onPick: Pick }) {
  const unknown = r.customerName === "Unknown caller";
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="num truncate text-body font-semibold">{unknown ? r.phone : r.customerName}</p>
          <p className="num mt-0.5 text-small text-muted-foreground">{unknown ? "Unknown caller" : r.phone}</p>
        </div>
        <span className="num shrink-0 text-right text-caption text-muted-foreground">
          {fmt(r.at, "MMM d")}
          <br />
          {fmtTime(r.at)}
        </span>
      </div>
      {r.memo || r.reason ? (
        <div className="text-small">
          {r.reason ? <p className="font-medium">{r.reason}</p> : null}
          {r.memo ? <NoteCell note={r.memo} /> : null}
        </div>
      ) : null}
      <StatusCell r={r} now={now} onPick={onPick} />
    </div>
  );
}

function CallerCell({ r }: { r: HotLeadRow }) {
  const unknown = r.customerName === "Unknown caller";
  return (
    <span className="flex min-w-0 flex-col items-start gap-1 leading-tight">
      <span className={cn("max-w-full truncate font-medium", unknown && "font-normal text-muted-foreground")} title={r.customerName}>
        {r.customerName}
      </span>
      <span className="num text-caption whitespace-nowrap text-muted-foreground">{r.phone}</span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={cn("inline-flex h-6 items-center rounded-full px-2 text-caption font-medium whitespace-nowrap", r.newCustomer ? "bg-cool-tint text-ink" : "bg-subtle text-ink")}
          title={r.newCustomer ? "No customer record in ServiceTitan yet" : "Already a customer in ServiceTitan"}
        >
          {r.newCustomer ? "New customer" : "Existing customer"}
        </span>
        <span className="num text-caption whitespace-nowrap text-muted-foreground" title={`The call lasted ${r.lengthSec} seconds`}>
          {fmtInt(r.lengthSec)} sec
        </span>
      </span>
      {r.calls > 1 ? <span className="num text-caption text-muted-foreground">Called {r.calls} times without booking</span> : null}
    </span>
  );
}

function WantedCell({ r }: { r: HotLeadRow }) {
  const ai = r.pickedUpBy === "Broccoli AI";
  const Icon = ai ? Bot : Headset;
  return (
    <span className="flex flex-col items-start gap-1.5">
      <span className="flex flex-wrap items-center gap-1.5">
        <span className={cn("inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2 text-caption font-medium whitespace-nowrap", ai ? "bg-cool-tint text-ink" : "bg-subtle text-ink")}>
          <Icon className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">Picked up by {ai ? "Broccoli AI" : r.agentName ? agentLabel(r.agentName) : "a CSR"}</span>
        </span>
        {r.reason ? (
          <span className="inline-flex h-6 items-center rounded-full border border-line-strong px-2 text-caption whitespace-nowrap" title="Call reason in ServiceTitan">
            {r.reason}
          </span>
        ) : null}
      </span>
      {r.memo ? <NoteCell note={r.memo} /> : <span className="text-caption text-muted-foreground">No memo</span>}
      {r.campaign ? <span className="text-caption text-muted-foreground">Campaign: {r.campaign}</span> : null}
    </span>
  );
}

function StatusCell({ r, now, onPick }: { r: HotLeadRow; now: number; onPick: Pick }) {
  return (
    <span className="flex flex-col items-start gap-2.5">
      <StatusLine r={r} now={now} />
      <Tries r={r} onPick={onPick} />
    </span>
  );
}

function StatusLine({ r, now }: { r: HotLeadRow; now: number }) {
  const tries = r.followUps ? `${r.followUps} follow-up ${r.followUps === 1 ? "call" : "calls"}${r.reached ? ", reached" : ", not reached"}` : null;
  if (r.status === "Booked")
    return (
      <span className="flex flex-col items-start gap-0.5 leading-tight">
        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-success-tint px-2.5 text-caption font-medium whitespace-nowrap text-success">
          <CalendarCheck className="size-3.5" aria-hidden />
          Booked
        </span>
        <span className="num mt-0.5 text-caption text-muted-foreground">
          {r.bookedVia}
          {r.bookedAt ? ` · after ${fmtElapsed(r.bookedAt - r.at)}` : ""}
        </span>
        {tries ? <span className="num text-caption text-muted-foreground">{tries}</span> : null}
      </span>
    );
  if (r.status === "Done") {
    const declined = r.tries.find((t) => t.outcome === "Declined");
    return (
      <span className="flex flex-col items-start gap-0.5 leading-tight">
        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-subtle px-2.5 text-caption font-medium whitespace-nowrap text-ink">
          <CheckCheck className="size-3.5" aria-hidden />
          Done
        </span>
        <span className="mt-0.5 text-caption text-muted-foreground">{declined ? `Declined on try ${declined.n}` : `All ${MAX_TRIES} tries made`}</span>
        {tries ? <span className="num text-caption text-muted-foreground">{tries}</span> : null}
      </span>
    );
  }
  if (r.status === "Lost")
    return (
      <span className="flex flex-col items-start gap-0.5 leading-tight">
        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-subtle px-2.5 text-caption font-medium whitespace-nowrap text-muted-foreground">
          <TimerOff className="size-3.5" aria-hidden />
          Lost
        </span>
        <span className="mt-0.5 text-caption text-muted-foreground">Not booked within {HOT_LEAD_DAYS} days</span>
        <span className="num text-caption text-muted-foreground">{tries ?? "No follow-up call from us"}</span>
      </span>
    );
  return (
    <span className="flex flex-col items-start gap-0.5 leading-tight">
      <span className="inline-flex h-6 items-center gap-1 rounded-full bg-warm-tint px-2.5 text-caption font-medium whitespace-nowrap text-warm-text">
        <Flame className="size-3.5" aria-hidden />
        Hot · call them
      </span>
      <span className="num mt-0.5 text-caption text-muted-foreground" title={`Turns Lost on ${fmt(r.lostAt, "MMM d")} at ${fmtTime(r.lostAt)}`}>
        Turns lost in {fmtElapsed(Math.max(0, r.lostAt - now))}
      </span>
      {tries ? (
        <span className="num text-caption text-muted-foreground">
          {tries}
          {r.lastFollowUpBy ? `, last by ${agentLabel(r.lastFollowUpBy)}` : ""}
        </span>
      ) : (
        <span className="text-caption font-medium text-alarm">No follow-up call yet</span>
      )}
    </span>
  );
}

const tryText = (t: HotLeadRow["tries"][number]) => `Try ${t.n}: ${t.outcome}${t.note ? ` - ${t.note}` : ""} (${fmt(t.at, "MMM d")} ${fmtTime(t.at)}, ${t.by})`;

/** The 3 follow-up try boxes, and what happened on each try */
function Tries({ r, onPick }: { r: HotLeadRow; onPick: Pick }) {
  const booked = r.status === "Booked";
  // A booked lead needs no more tries; show what was done, if anything
  if (booked && !r.tries.length) return null;
  const done = r.tries.length;
  const finished = triesFinished(r.tries);
  const who = r.customerName === "Unknown caller" ? r.phone : r.customerName;
  return (
    <span className="flex w-full flex-col items-start gap-1.5">
      <span className="text-caption font-medium text-muted-foreground">Follow-up tries</span>
      <span className="flex gap-1.5">
        {Array.from({ length: MAX_TRIES }, (_, i) => {
          const n = i + 1;
          const checked = n <= done;
          // Only the next try can be ticked, and only the last one unticked
          const enabled = !booked && (checked ? n === done : n === done + 1 && !finished);
          return (
            <label
              key={n}
              className={cn(
                "inline-flex h-10 items-center gap-1.5 rounded-[8px] border px-2.5 text-small select-none",
                checked ? "border-success/40 bg-success-tint" : "border-line-strong",
                enabled ? "cursor-pointer hover:bg-subtle" : "opacity-50",
              )}
              title={enabled ? (checked ? `Untick try ${n}` : `Tick try ${n}`) : undefined}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={!enabled}
                onChange={() => onPick(r, n, checked)}
                className="size-4.5 cursor-pointer rounded accent-[var(--success)] disabled:cursor-default"
                aria-label={`Follow-up try ${n} for ${who}`}
              />
              <span className="num font-medium">{n}</span>
            </label>
          );
        })}
      </span>
      {r.tries.map((t) => (
        <span key={t.n} className="text-caption leading-snug">
          <span className={cn("font-medium", t.outcome === "Declined" && "text-alarm")}>
            {t.n}. {t.outcome}
          </span>
          {t.note ? <span> - {t.note}</span> : null}
          <span className="num text-muted-foreground">
            {" "}
            · {fmt(t.at, "MMM d")} {fmtTime(t.at)}, {t.by}
          </span>
        </span>
      ))}
    </span>
  );
}
