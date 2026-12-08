"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { AlertTriangle, Bot, Check, Flame, Headset, ListChecks, PhoneForwarded, UserX, PhoneMissed, PhoneOff, RefreshCw, Search, Voicemail, type LucideIcon } from "lucide-react";
import { agentLabel, CALLBACK_TYPES, REACHED_MIN_SECONDS, RETURN_WINDOW_MS, type CallbackRow, type CallbackType } from "@/lib/callbacks/live";
import { fmtElapsed, fmtInt } from "@/lib/format";
import type { RangePreset } from "@/lib/range";
import { fmt, fmtTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/app";
import { useLiveCallbacks, useLiveHotLeads, useLocalRange, useNow } from "@/components/app/hooks";
import { DataTable, type Col } from "@/components/common/data-table";
import { DateRangePicker, EmptyState, PageHeader, PageSkeleton, SourceNote } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HotLeads } from "./hot-leads";
import { NoteCell } from "./note-cell";

const TYPE_META: Record<CallbackType, { icon: LucideIcon; hint: string }> = {
  Abandoned: { icon: PhoneOff, hint: "The caller hung up before anyone answered (ServiceTitan call type: Abandoned)" },
  Missed: { icon: PhoneMissed, hint: "Inbound call with no agent on it in ServiceTitan (calls typed Not a lead are left out)" },
  "Callback request": { icon: PhoneForwarded, hint: "The caller asked to be called back (tagged \"Callback\" in ServiceTitan by Broccoli AI)" },
};

type Status = "all" | "open" | "done";

type View = "callbacks" | "hot";
/** Link straight to the hot leads with /callbacks#hot-leads */
const HOT_HASH = "#hot-leads";
const subscribeHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

export function CallbacksView() {
  const [preset, setPreset] = useState<RangePreset>("7d");
  const [custom, setCustom] = useState<{ from: number; to: number } | null>(null);
  const range = useLocalRange(preset, custom);
  const live = useLiveCallbacks(range.from ? range : null);
  const hot = useLiveHotLeads(range.from ? range : null);
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  const [picked, setPicked] = useState<View | null>(null);
  const view: View = picked ?? (hash === HOT_HASH ? "hot" : "callbacks");
  const pick = (v: View) => {
    setPicked(v);
    window.history.replaceState(null, "", v === "hot" ? HOT_HASH : window.location.pathname);
  };
  const hotCount = hot.rows.filter((r) => r.status === "Hot").length;
  const owed = live.rows.length;

  const views: { id: View; label: string; icon: LucideIcon; count: number | null }[] = [
    { id: "callbacks", label: "Call backs", icon: ListChecks, count: live.status === "ready" ? owed : null },
    { id: "hot", label: "Hot leads", icon: Flame, count: hot.status === "ready" ? hotCount : null },
  ];

  return (
    <div>
      <PageHeader
        title="Callbacks"
        description={
          view === "hot"
            ? "Callers who asked for new work, were picked up, and did not book (ServiceTitan call type Unbooked), live from ServiceTitan. Each lead stays hot for 7 days, then turns lost; it turns booked as soon as a job or a booked call follows."
            : "Every missed or abandoned call and every call back request, live from ServiceTitan. Callback needed shows the calls nobody has called back yet; once someone calls back, the row turns done and leaves the list. Choose All to see every call."
        }
        actions={
          <DateRangePicker
            value={preset}
            custom={custom}
            onChange={(p, c) => {
              setPreset(p);
              setCustom(c ?? null);
            }}
          />
        }
      />
      <div className="mb-6 flex gap-1 border-b border-line" role="tablist" aria-label="Callbacks or hot leads">
        {views.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={view === v.id}
            onClick={() => pick(v.id)}
            className={cn(
              "-mb-px flex h-11 items-center gap-2 border-b-2 px-3 text-small font-medium",
              view === v.id ? "border-ink text-ink" : "border-transparent text-muted-foreground hover:text-ink",
            )}
          >
            <v.icon className={cn("size-4", v.id === "hot" && "text-warm")} aria-hidden />
            {v.label}
            {v.count !== null ? (
              <span className={cn("num rounded-full px-1.5 text-caption", v.id === "hot" && v.count ? "bg-warm-tint text-warm-text" : "bg-subtle")}>{fmtInt(v.count)}</span>
            ) : null}
          </button>
        ))}
      </div>
      {view === "hot" ? (
        hot.status === "loading" ? (
          <LiveLoading />
        ) : hot.status === "error" ? (
          <ConnectionError message={hot.error} />
        ) : (
          <>
            <StaleNotice error={hot.error} />
            <HotLeads rows={hot.rows} rangeLabel={range.label} csvName={`hot-leads-${preset}`} />
          </>
        )
      ) : live.status === "loading" ? (
        <LiveLoading />
      ) : live.status === "error" ? (
        <ConnectionError message={live.error} />
      ) : (
        <Callbacks rows={live.rows} rangeLabel={range.label} preset={preset} justDone={live.justDone} justAdded={live.justAdded} error={live.error} />
      )}
    </div>
  );
}

export function LiveLoading() {
  return (
    <div>
      <p className="mb-4 flex items-center gap-2 text-small text-muted-foreground" role="status">
        <RefreshCw className="size-4 animate-spin" aria-hidden />
        Loading calls from ServiceTitan…
      </p>
      <PageSkeleton kpis={4} charts={1} />
    </div>
  );
}

export function ConnectionError({ message }: { message: string | null }) {
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-[var(--radius-panel)] border border-alarm/30 bg-alarm-tint px-6 py-12 text-center">
      <AlertTriangle className="size-6 text-alarm" aria-hidden />
      <h2 className="text-section font-semibold">Could not reach ServiceTitan</h2>
      <p className="text-small text-muted-foreground">{message ?? "Something went wrong."} The page keeps trying every 15 seconds.</p>
      <Button variant="outline" onClick={() => window.location.reload()}>
        Try again now
      </Button>
    </div>
  );
}

export function StaleNotice({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="status" className="mb-4 flex items-center gap-2 rounded-[10px] bg-warm-tint px-3 py-2 text-small text-warm-text">
      <AlertTriangle className="size-4 shrink-0" aria-hidden />
      The last check with ServiceTitan failed ({error}). Showing the last good data; retrying every 15 seconds.
    </p>
  );
}

function Callbacks({
  rows: all,
  rangeLabel,
  preset,
  justDone,
  justAdded,
  error,
}: {
  rows: CallbackRow[];
  rangeLabel: string;
  preset: RangePreset;
  justDone: string[];
  justAdded: string[];
  error: string | null;
}) {
  const overrides = useAppStore((s) => s.doneOverrides);
  const setDone = useAppStore((s) => s.setDone);
  const [type, setType] = useState<CallbackType | "all">("all");
  const [status, setStatus] = useState<Status>("open");
  const [query, setQuery] = useState("");
  const isDone = (r: CallbackRow) => overrides[String(r.callId)] ?? r.doneByData;

  // A one-second clock so "Waiting 45 sec" counts up live
  const baseNow = useNow();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const now = Math.max(baseNow, tick);

  // Live notifications: someone called a customer back, or a new call back is owed
  useEffect(() => {
    const byId = new Map(all.map((r) => [r.id, r]));
    for (const id of justDone.slice(0, 3)) {
      const r = byId.get(id);
      if (!r) continue;
      if (r.doneBy === "customer") toast.success(`Done: ${r.customerName} called us back${r.calledBackBy ? `, ${agentLabel(r.calledBackBy)} answered` : ""}`);
      else toast.success(`Done: ${r.customerName} was called back${r.calledBackBy ? ` by ${agentLabel(r.calledBackBy)}` : ""}`);
    }
    for (const id of justAdded.slice(0, 3)) {
      const r = byId.get(id);
      if (r) toast(`New ${r.type.toLowerCase()} call: ${r.customerName}, ${r.phone}`);
    }
    // Only when a new check reports changes, not on every re-render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [justDone, justAdded]);

  const counts = useMemo(() => {
    const byType: Record<string, number> = { all: all.length };
    for (const t of CALLBACK_TYPES) byType[t] = all.filter((r) => r.type === t).length;
    return byType;
  }, [all]);
  const open = all.filter((r) => !isDone(r)).length;
  const reached = all.filter((r) => r.reachedCsr).length;
  const done = new Set(justDone);
  const added = new Set(justAdded);

  const q = query.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "");
  const rows = all.filter((r) => {
    if (type !== "all" && r.type !== type) return false;
    if (status === "open" && isDone(r)) return false;
    if (status === "done" && !isDone(r)) return false;
    if (
      q &&
      !r.customerName.toLowerCase().includes(q) &&
      !r.pickedUpBy.toLowerCase().includes(q) &&
      !(qDigits.length >= 3 && r.phone.replace(/\D/g, "").includes(qDigits))
    )
      return false;
    return true;
  });
  // Open calls on top (newest first), done calls below them
  rows.sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || b.at - a.at);

  const columns: Col<CallbackRow>[] = [
    {
      id: "when",
      header: "When",
      width: "5.75rem",
      value: (r) => r.at,
      cell: (r) => (
        <span className="num flex flex-col leading-tight" title={fmt(r.at, "EEEE, MMMM d, yyyy")}>
          <span className="font-medium whitespace-nowrap">{fmt(r.at, "MMM d")}</span>
          <span className="mt-0.5 text-caption whitespace-nowrap text-muted-foreground">{fmtTime(r.at)}</span>
        </span>
      ),
    },
    {
      id: "caller",
      header: "Caller",
      width: "12rem",
      mobile: "title",
      value: (r) => r.customerName,
      cell: (r) => <CallerCell r={r} />,
    },
    {
      id: "note",
      header: "What happened",
      mobileWide: true,
      value: (r) => r.note ?? "",
      cell: (r) => <WhatHappenedCell r={r} />,
    },
    {
      id: "action",
      header: "Action needed",
      width: "11.5rem",
      // Open calls first, longest wait first; then done calls, slowest call back first
      value: (r) => (isDone(r) ? 1e13 + (r.calledBackAt ? r.calledBackAt - r.at : 0) : -(now - r.at)),
      cell: (r) => (
        <span className="flex flex-col items-start gap-0.5 leading-tight">
          {isDone(r) ? (
            r.calledBackAt && r.doneBy === "customer" ? (
              <span
                className="flex flex-col gap-0.5"
                title={`Nobody called this customer back. They called us again ${fmtElapsed(r.calledBackAt - r.at)} later${r.calledBackBy ? ` and ${agentLabel(r.calledBackBy)} answered` : " and a CSR answered"}, so it is sorted.`}
              >
                <span className="text-muted-foreground">None, customer called us</span>
                <span className="num text-caption text-muted-foreground">No call from us · after {fmtElapsed(r.calledBackAt - r.at)}</span>
              </span>
            ) : (
              <>
                <span className="text-muted-foreground">None{r.calledBackAt && r.calledBackBy ? `, called by ${agentLabel(r.calledBackBy)}` : ""}</span>
                <span className="num text-caption text-muted-foreground">{r.calledBackAt ? `Called back after ${fmtElapsed(r.calledBackAt - r.at)}` : "Ticked done by hand"}</span>
              </>
            )
          ) : (
            <>
              <span className="inline-flex h-6 items-center rounded-full bg-alarm-tint px-2.5 text-caption font-medium whitespace-nowrap text-alarm">Call back</span>
              <span className="num mt-0.5 text-caption font-medium text-alarm" aria-live="off">
                Waiting {fmtElapsed(now - r.at)}
              </span>
            </>
          )}
          <Progress r={r} />
        </span>
      ),
    },
    {
      id: "done",
      header: "Done?",
      width: "4.75rem",
      sortable: false,
      value: (r) => (isDone(r) ? 1 : 0),
      cell: (r) => (
        <label className="-m-2 inline-flex cursor-pointer items-center p-2" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={isDone(r)}
            onChange={(e) => setDone(String(r.callId), e.target.checked)}
            className="size-5 cursor-pointer rounded accent-[var(--success)]"
            aria-label={`Done: ${r.customerName}, ${r.type} call at ${fmtTime(r.at)}`}
          />
        </label>
      ),
    },
  ];

  // The CSV keeps one column per detail, for spreadsheets
  const csvColumns: Col<CallbackRow>[] = [
    { id: "date", header: "Call date", value: (r) => fmt(r.at, "yyyy-MM-dd") },
    { id: "time", header: "Time", value: (r) => fmtTime(r.at) },
    { id: "type", header: "Type", value: (r) => r.type },
    { id: "phone", header: "Caller phone", value: (r) => r.phone },
    { id: "name", header: "Customer name", value: (r) => r.customerName },
    { id: "note", header: "What happened", value: (r) => r.note ?? "" },
    { id: "picked", header: "Picked up by", value: (r) => (r.pickedUpBy === "CSR" && r.pickedUpByName ? `CSR (${r.pickedUpByName})` : r.pickedUpBy) },
    { id: "length", header: "Length (sec)", value: (r) => r.lengthSec },
    { id: "voicemail", header: "Voicemail", value: (r) => (r.voicemail ? "Yes" : "No") },
    { id: "attempts", header: "Attempt", value: (r) => r.attempts },
    { id: "reached", header: "Reached CSR?", value: (r) => (r.reachedCsr ? "Yes" : "No") },
    {
      id: "action",
      header: "Action needed",
      value: (r) => (isDone(r) ? (r.doneBy === "customer" ? "None, customer called us" : "None") : "Call back"),
    },
    { id: "by", header: "Called back by", value: (r) => (r.calledBackBy ? r.calledBackBy.trim() : "") },
    { id: "after", header: "Called back after", value: (r) => (r.calledBackAt ? fmtElapsed(r.calledBackAt - r.at) : "") },
    { id: "done", header: "Done?", value: (r) => (isDone(r) ? "Yes" : "No") },
  ];

  // Nothing left to call back (and no search or type filter is hiding anything)
  const allHandled = all.length > 0 && status === "open" && open === 0 && !q && type === "all";

  const statusTabs: { id: Status; label: string; count: number }[] = [
    { id: "open", label: "Callback needed", count: open },
    { id: "all", label: "All", count: all.length },
    { id: "done", label: "Done", count: all.length - open },
  ];

  return (
    <>
      <StaleNotice error={error} />

      <section aria-label="Summary" className="mb-8 grid grid-cols-2 overflow-hidden rounded-[var(--radius-hero)] border border-line bg-panel sm:grid-cols-4">
        {[
          { label: "Call backs owed", value: all.length, sub: rangeLabel, tone: undefined },
          { label: "Callback needed", value: open, sub: open ? "Nobody has called back yet" : "All handled", tone: open ? "text-alarm" : undefined },
          { label: "Reached a CSR", value: reached, sub: `Spoke ${REACHED_MIN_SECONDS} sec or more, or called in`, tone: undefined },
          { label: "Done", value: all.length - open, sub: "Called back, customer called us, or ticked by hand", tone: undefined },
        ].map((c, i) => (
          <div key={c.label} className={cn("p-5 sm:p-6", i % 2 === 0 && "border-r border-line", i < 2 && "border-b border-line sm:border-b-0", i === 1 && "sm:border-r")}>
            <p className="text-small text-muted-foreground">{c.label}</p>
            <p className={cn("num mt-2 text-[2.25rem] leading-none font-semibold tracking-[-0.03em]", c.tone)}>{fmtInt(c.value)}</p>
            <p className="mt-2 text-caption text-muted-foreground">{c.sub}</p>
          </div>
        ))}
      </section>

      {/* Filters */}
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Type">
          {(["all", ...CALLBACK_TYPES] as const).map((t) => {
            const active = type === t;
            const Icon = t === "all" ? ListChecks : TYPE_META[t].icon;
            return (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setType(t)}
                className={cn("flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-small transition-colors", active ? "border-ink bg-ink text-on-ink" : "border-line-strong hover:bg-subtle")}
              >
                <Icon className="size-4" aria-hidden />
                {t === "all" ? "All types" : t}
                <span className={cn("num rounded-full px-1.5 text-caption", active ? "bg-white/15" : "bg-subtle")}>{counts[t] ?? 0}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex rounded-[10px] border border-line-strong p-0.5" role="radiogroup" aria-label="Show">
            {statusTabs.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={status === s.id}
                onClick={() => setStatus(s.id)}
                className={cn("flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[8px] px-3 text-small whitespace-nowrap", status === s.id ? "bg-ink text-on-ink" : "text-muted-foreground hover:text-ink")}
              >
                {s.label}
                <span className="num opacity-70">{s.count}</span>
              </button>
            ))}
          </div>
          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or phone" aria-label="Search by name or phone" className="pl-9" />
          </div>
        </div>
      </div>

      <DataTable
        caption="Call backs owed"
        rows={rows}
        columns={columns}
        csvColumns={csvColumns}
        rowKey={(r) => r.id}
        animateRows
        pageSize={25}
        csvName={`callbacks-${preset}`}
        rowClassName={(r) => (done.has(r.id) ? "bg-success-tint" : added.has(r.id) ? "bg-cool-tint" : !isDone(r) ? "bg-alarm-tint/40" : undefined)}
        empty={
          <EmptyState
            icon={ListChecks}
            title={allHandled ? "No call backs needed right now" : all.length ? "No calls match" : "No call backs owed in this period"}
            className="rounded-[var(--radius-panel)] border border-dashed border-line-strong"
          >
            {allHandled
              ? "Every call in this period has been handled. Choose All to see them."
              : all.length
                ? "Try another type, status or date range, or clear the search."
                : "New ones will appear here within 15 seconds of reaching ServiceTitan."}
          </EmptyState>
        }
      />

      <p className="mt-4 text-caption text-muted-foreground">
        Abandoned is ServiceTitan&apos;s call type for callers who hung up before anyone answered. Missed is any other inbound call with no agent on it. Callback request is a call Broccoli AI tagged &quot;Callback&quot; because the caller asked to be called back (booked calls are left out). Calls ServiceTitan types &quot;Not a lead&quot;, and calls typed Abandoned that have an agent on them, are not shown. A call back is any
        outbound call to the caller&apos;s number within {Math.round(RETURN_WINDOW_MS / 86_400_000)} days; it marks the row done. If nobody calls back but the caller calls us
        again later and a CSR answers, the row is done too, marked &quot;no call back from us&quot;.
        Attempts count our outbound calls. Reached CSR means a call of {REACHED_MIN_SECONDS} seconds or more, or the caller reaching a CSR.
        Picked up by shows who answered the call: Broccoli AI (the agent &quot;Broccoli&quot; in ServiceTitan), a CSR, or nobody. What happened is the call&apos;s Call Memo in ServiceTitan (Broccoli AI&apos;s summary or the CSR&apos;s note), or its call reason when there is no memo;
        ServiceTitan&apos;s automatic job notes such as &quot;Booked&quot; or &quot;Added note&quot; are left out. Whose line rang is not recorded in ServiceTitan when
        nobody picks up; Dialpad can add it once connected.
      </p>
      <SourceNote source="ServiceTitan, live" className="mt-2" />
    </>
  );
}

/** Name, phone, call type and how long the call lasted, stacked so the row stays narrow */
function CallerCell({ r }: { r: CallbackRow }) {
  const m = TYPE_META[r.type];
  const unknown = r.customerName === "Unknown caller";
  return (
    <span className="flex min-w-0 flex-col items-start gap-1 leading-tight">
      <span className={cn("max-w-full truncate font-medium", unknown && "font-normal text-muted-foreground")} title={r.customerName}>
        {r.customerName}
      </span>
      <span className="num text-caption whitespace-nowrap text-muted-foreground">{r.phone}</span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span title={m.hint} className="inline-flex h-6 items-center gap-1 rounded-full bg-subtle px-2 text-caption font-medium whitespace-nowrap text-ink">
          <m.icon className="size-3.5 text-muted-foreground" aria-hidden />
          {r.type}
        </span>
        <span
          className="num inline-flex items-center gap-1 text-caption whitespace-nowrap text-muted-foreground"
          title={`The call lasted ${r.lengthSec} seconds${r.voicemail ? " and the caller left a voicemail" : ""}`}
        >
          {r.voicemail ? <Voicemail className="size-3.5" aria-label="Left a voicemail" /> : null}
          {fmtInt(r.lengthSec)} sec
        </span>
      </span>
    </span>
  );
}

const PICKED_UP: Record<CallbackRow["pickedUpBy"], { icon: LucideIcon; className: string; hint: string }> = {
  "Broccoli AI": { icon: Bot, className: "bg-cool-tint text-ink", hint: "Broccoli AI answered this call (agent \"Broccoli\" in ServiceTitan)" },
  CSR: { icon: Headset, className: "bg-subtle text-ink", hint: "A CSR answered this call" },
  Nobody: { icon: UserX, className: "bg-subtle text-muted-foreground", hint: "Nobody answered this call" },
};

/** Who picked up the call (Broccoli AI, a CSR, or nobody), then the memo */
function WhatHappenedCell({ r }: { r: CallbackRow }) {
  const p = PICKED_UP[r.pickedUpBy];
  const label = r.pickedUpBy === "CSR" ? (r.pickedUpByName ? `CSR · ${agentLabel(r.pickedUpByName)}` : "CSR") : r.pickedUpBy === "Nobody" ? "Not picked up" : "Broccoli AI";
  return (
    <span className="flex flex-col items-start gap-1.5">
      <span title={p.hint} className={cn("inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2 text-caption font-medium whitespace-nowrap", p.className)}>
        <p.icon className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate">{r.pickedUpBy === "Nobody" ? label : `Picked up by ${label}`}</span>
      </span>
      <NoteCell note={r.note} />
    </span>
  );
}

/** Our attempts so far and whether anyone reached the customer */
function Progress({ r }: { r: CallbackRow }) {
  const tries = r.attempts ? `${r.attempts} ${r.attempts === 1 ? "attempt" : "attempts"}` : "";
  if (r.reachedCsr)
    return (
      <span className="mt-1 inline-flex items-center gap-1 text-caption font-medium text-success">
        <Check className="size-3.5" aria-hidden />
        Reached CSR{tries ? ` · ${tries}` : ""}
      </span>
    );
  if (tries) return <span className="num mt-1 text-caption text-muted-foreground">{tries}, not reached</span>;
  return null;
}
