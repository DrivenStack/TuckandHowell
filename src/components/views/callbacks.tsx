"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { AlertTriangle, Bot, Check, Flame, Headset, ListChecks, PhoneForwarded, UserX, PhoneMissed, PhoneOff, RefreshCw, Search, Voicemail, type LucideIcon } from "lucide-react";
import { agentLabel, CALLBACK_TYPES, REACHED_MIN_SECONDS, RETURN_WINDOW_MS, type CallbackRow, type CallbackType } from "@/lib/callbacks/live";
import { fmtElapsed, fmtInt } from "@/lib/format";
import type { RangePreset } from "@/lib/range";
import { fmt, fmtTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useLiveCallbacks, useLiveHotLeads, useLocalRange, useNow } from "@/components/app/hooks";
import { DataTable, type Col } from "@/components/common/data-table";
import { DateRangePicker, EmptyState, PageHeader, PageSkeleton, SourceNote } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useIsSuperAdmin } from "@/store/me";
import { ProofScopeProvider } from "@/components/proof/proof";
import type { ProofScope } from "@/lib/proof/types";
import { HotLeads } from "./hot-leads";
import { DoneDialog } from "./done-dialog";
import { NoteCell } from "./note-cell";

const TYPE_META: Record<CallbackType, { icon: LucideIcon; hint: string }> = {
  Abandoned: { icon: PhoneOff, hint: "The caller hung up before anyone answered (ServiceTitan call type: Abandoned)" },
  Missed: { icon: PhoneMissed, hint: "Inbound call with no agent on it in ServiceTitan (calls typed Not a lead are left out)" },
  "Callback request": { icon: PhoneForwarded, hint: "The caller asked to be called back (tagged \"Callback\" in ServiceTitan by Broccoli AI)" },
};

type Status = "open" | "done";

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
  // Proof lists (Super Admin) for the hot lead numbers use the page's dates
  const scope = useMemo<ProofScope | null>(() => (range.from ? { page: "stats", from: range.from, to: range.to } : null), [range.from, range.to]);
  const open = live.rows.filter((r) => !r.done).length;

  const views: { id: View; label: string; icon: LucideIcon; count: number | null }[] = [
    { id: "callbacks", label: "Call backs", icon: ListChecks, count: live.status === "ready" ? open : null },
    { id: "hot", label: "Hot leads", icon: Flame, count: hot.status === "ready" ? hotCount : null },
  ];

  return (
    <div>
      <PageHeader
        title="Callbacks"
        description={
          view === "hot"
            ? "Callers who wanted new work but did not book. Call them within 7 days."
            : "Callers we still need to call back, live from ServiceTitan."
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
              <span className={cn("num rounded-full px-1.5 text-caption", !v.count ? "bg-subtle" : v.id === "hot" ? "bg-warm-tint text-warm-text" : "bg-alarm-tint text-alarm")}>{fmtInt(v.count)}</span>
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
            <ProofScopeProvider scope={scope}>
              <HotLeads rows={hot.rows} onSaved={hot.reload} rangeLabel={range.label} csvName={`hot-leads-${preset}`} />
            </ProofScopeProvider>
          </>
        )
      ) : live.status === "loading" ? (
        <LiveLoading />
      ) : live.status === "error" ? (
        <ConnectionError message={live.error} />
      ) : (
        <Callbacks rows={live.rows} reload={live.reload} preset={preset} justDone={live.justDone} justAdded={live.justAdded} error={live.error} />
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
  reload,
  preset,
  justDone,
  justAdded,
  error,
}: {
  rows: CallbackRow[];
  reload: () => Promise<void>;
  preset: RangePreset;
  justDone: string[];
  justAdded: string[];
  error: string | null;
}) {
  const [type, setType] = useState<CallbackType | "all">("all");
  const [status, setStatus] = useState<Status>("open");
  const [query, setQuery] = useState("");
  /** The call back being marked done (or put back), while its dialog is open */
  const [asking, setAsking] = useState<CallbackRow | null>(null);
  const superAdmin = useIsSuperAdmin();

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
      if (r.doneBy === "hand") toast.success(`Done: ${r.customerName}, marked by hand`);
      else if (r.doneBy === "customer") toast.success(`Done: ${r.customerName} called us back${r.calledBackBy ? `, ${agentLabel(r.calledBackBy)} answered` : ""}`);
      else toast.success(`Done: ${r.customerName} was called back${r.calledBackBy ? ` by ${agentLabel(r.calledBackBy)}` : ""}`);
    }
    for (const id of justAdded.slice(0, 3)) {
      const r = byId.get(id);
      if (r) toast(`New ${r.type.toLowerCase()} call: ${r.customerName}, ${r.phone}`);
    }
    // Only when a new check reports changes, not on every re-render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [justDone, justAdded]);

  // Only open call backs are counted, so every number on the page means "still to do"
  const openRows = useMemo(() => all.filter((r) => !r.done), [all]);
  const open = openRows.length;
  const done = new Set(justDone);
  const added = new Set(justAdded);

  const q = query.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "");
  const rows = all.filter((r) => {
    if (type !== "all" && r.type !== type) return false;
    if (r.done !== (status === "done")) return false;
    if (
      q &&
      !r.customerName.toLowerCase().includes(q) &&
      !r.pickedUpBy.toLowerCase().includes(q) &&
      !(qDigits.length >= 3 && r.phone.replace(/\D/g, "").includes(qDigits))
    )
      return false;
    return true;
  });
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
          {/* Super Admin: the ServiceTitan Call ID, to look the call up */}
          {superAdmin ? <span className="mt-0.5 text-caption whitespace-nowrap text-cool" title="ServiceTitan Call ID">ID {r.callId}</span> : null}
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
      value: (r) => (r.done ? 1e13 + (r.calledBackAt ? r.calledBackAt - r.at : 0) : -(now - r.at)),
      cell: (r) => (
        <span className="flex flex-col items-start gap-0.5 leading-tight">
          {r.done ? (
            r.calledBackAt && r.doneBy === "customer" ? (
              <span
                className="flex flex-col gap-0.5"
                title={`Nobody called this customer back. They called us again ${fmtElapsed(r.calledBackAt - r.at)} later${r.calledBackBy ? ` and ${agentLabel(r.calledBackBy)} answered` : " and a CSR answered"}, so it is sorted.`}
              >
                <span className="text-muted-foreground">None, customer called us</span>
                <span className="num text-caption text-muted-foreground">No call from us · after {fmtElapsed(r.calledBackAt - r.at)}</span>
              </span>
            ) : r.doneBy === "hand" ? (
              <HandDone r={r} />
            ) : (
              <>
                <span className="text-muted-foreground">None{r.calledBackAt && r.calledBackBy ? `, called by ${agentLabel(r.calledBackBy)}` : ""}</span>
                <span className="num text-caption text-muted-foreground">{r.calledBackAt ? `Called back after ${fmtElapsed(r.calledBackAt - r.at)}` : null}</span>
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
      value: (r) => (r.done ? 1 : 0),
      cell: (r) => (
        <label className="-m-2 inline-flex cursor-pointer items-center p-2" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={r.done}
            onChange={() => setAsking(r)}
            className="size-5 cursor-pointer rounded accent-[var(--success)]"
            aria-label={`Done: ${r.customerName}, ${r.type} call at ${fmtTime(r.at)}`}
          />
        </label>
      ),
    },
  ];

  // The CSV keeps one column per detail, for spreadsheets
  const csvColumns: Col<CallbackRow>[] = [
    ...(superAdmin ? [{ id: "callId", header: "ServiceTitan Call ID", value: (r: CallbackRow) => r.callId }] : []),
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
      value: (r) => (r.done ? (r.doneBy === "customer" ? "None, customer called us" : "None") : "Call back"),
    },
    { id: "by", header: "Called back by", value: (r) => (r.calledBackBy ? r.calledBackBy.trim() : "") },
    { id: "after", header: "Called back after", value: (r) => (r.calledBackAt ? fmtElapsed(r.calledBackAt - r.at) : "") },
    { id: "done", header: "Done?", value: (r) => (r.done ? "Yes" : "No") },
    { id: "doneNote", header: "Done by hand: reason", value: (r) => r.handDone?.note ?? "" },
    { id: "doneNoteBy", header: "Done by hand: by", value: (r) => r.handDone?.by ?? "" },
  ];

  // Nothing left to call back (and no search or type filter is hiding anything)
  const allHandled = all.length > 0 && status === "open" && open === 0 && !q && type === "all";

  const statusTabs: { id: Status; label: string }[] = [
    { id: "open", label: "Callback needed" },
    { id: "done", label: "Done" },
  ];

  return (
    <>
      <StaleNotice error={error} />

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
                {t !== "all" && status === "open" ? (
                  <span className={cn("num rounded-full px-1.5 text-caption", active ? "bg-white/15" : "bg-subtle")}>{openRows.filter((r) => r.type === t).length}</span>
                ) : null}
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
        caption={status === "open" ? "Call backs needed" : "Call backs done"}
        rows={rows}
        columns={columns}
        csvColumns={csvColumns}
        rowKey={(r) => r.id}
        animateRows
        mobileCard={(r) => <CallbackCard r={r} now={now} onDone={() => setAsking(r)} />}
        pageSize={25}
        csvName={`callbacks-${preset}`}
        rowClassName={(r) => (done.has(r.id) ? "bg-success-tint" : added.has(r.id) ? "bg-cool-tint" : undefined)}
        empty={
          <EmptyState
            icon={ListChecks}
            title={allHandled ? "No call backs needed right now" : all.length ? "No calls match" : "No call backs needed in this period"}
            className="rounded-[var(--radius-panel)] border border-dashed border-line-strong"
          >
            {allHandled
              ? "Every caller in this period has been handled. Choose Done to see them."
              : all.length
                ? `Try ${status === "open" ? "the Done list" : "Callback needed"}, another type or date range, or clear the search.`
                : "New ones will appear here within 15 seconds of reaching ServiceTitan."}
          </EmptyState>
        }
      />

      <details className="mt-4 text-caption text-muted-foreground">
        <summary className="w-fit cursor-pointer py-1 font-medium hover:text-ink">How this list works</summary>
        <p className="mt-1">
          Abandoned is ServiceTitan&apos;s call type for callers who hung up before anyone answered. Missed is any other inbound call with no agent on it. Callback request is a call Broccoli AI
          tagged &quot;Callback&quot; because the caller asked to be called back (booked calls are left out). Calls ServiceTitan types &quot;Not a lead&quot;, and calls typed Abandoned that have
          an agent on them, are not shown.
        </p>
        <p className="mt-2">
          A call is done when we call the number within {Math.round(RETURN_WINDOW_MS / 86_400_000)} days, when the caller calls again and a CSR answers, or when someone marks it done with a reason.
          The reason is saved in the call&apos;s memo in ServiceTitan, so everyone sees it. Attempts count our outbound calls. Reached CSR means a call of {REACHED_MIN_SECONDS} seconds or more,
          or the caller reaching a CSR.
        </p>
        <p className="mt-2">
          What happened is the call&apos;s memo in ServiceTitan (Broccoli AI&apos;s summary or the CSR&apos;s note), or its call reason when there is no memo. Whose line rang is not recorded in
          ServiceTitan when nobody picks up; Dialpad can add it once connected.
        </p>
      </details>
      <SourceNote source="ServiceTitan, live" className="mt-2" />
      {asking ? <DoneDialog row={asking} onClose={() => setAsking(null)} onSaved={reload} /> : null}
    </>
  );
}

/** Marked done by hand: the reason, and who marked it when */
function HandDone({ r }: { r: CallbackRow }) {
  if (!r.handDone) return null;
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="break-words">{r.handDone.note}</span>
      <span className="num text-caption text-muted-foreground">
        Done by hand by {r.handDone.by}, {fmt(r.handDone.at, "MMM d")} {fmtTime(r.handDone.at)}
      </span>
    </span>
  );
}

/** How a done call was sorted, in one short line */
function doneLine(r: CallbackRow): string {
  const after = r.calledBackAt ? ` after ${fmtElapsed(r.calledBackAt - r.at)}` : "";
  if (r.doneBy === "customer") return `They called us again${after}`;
  return `${r.calledBackBy ? `${agentLabel(r.calledBackBy)} called` : "Called"} back${after}`;
}

/** One call back on a phone: who, when, how long they have waited, what they said, and one button */
function CallbackCard({ r, now, onDone }: { r: CallbackRow; now: number; onDone: () => void }) {
  const m = TYPE_META[r.type];
  const unknown = r.customerName === "Unknown caller";
  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="num truncate text-body font-semibold">{unknown ? r.phone : r.customerName}</p>
          <p className="num mt-0.5 text-small text-muted-foreground">{unknown ? "Unknown caller" : r.phone}</p>
        </div>
        {r.done ? (
          <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-success-tint px-2.5 text-caption font-medium text-success">
            <Check className="size-3.5" aria-hidden />
            Done
          </span>
        ) : (
          <span className="num inline-flex h-6 shrink-0 items-center rounded-full bg-alarm-tint px-2.5 text-caption font-medium whitespace-nowrap text-alarm">Waiting {fmtElapsed(now - r.at)}</span>
        )}
      </div>
      <p className="num flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
        <span className="inline-flex items-center gap-1 font-medium text-ink">
          <m.icon className="size-3.5 text-muted-foreground" aria-hidden />
          {r.type}
        </span>
        <span aria-hidden>·</span>
        <span>
          {fmt(r.at, "MMM d")}, {fmtTime(r.at)}
        </span>
        {r.voicemail ? (
          <span className="inline-flex items-center gap-1">
            <Voicemail className="size-3.5" aria-hidden />
            Voicemail
          </span>
        ) : null}
      </p>
      {r.note ? (
        <div className="text-small">
          <NoteCell note={r.note} />
        </div>
      ) : null}
      {r.done ? (
        <div className="rounded-[10px] bg-subtle px-3 py-2 text-small">{r.doneBy === "hand" ? <HandDone r={r} /> : doneLine(r)}</div>
      ) : null}
      <Button variant={r.done ? "quiet" : "outline"} className={cn("mt-auto", r.done ? "-mb-2 -ml-4 w-fit" : "w-full")} onClick={onDone}>
        {r.done ? null : <Check aria-hidden />}
        {r.done ? "Put back on the list" : "Mark done"}
      </Button>
    </div>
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
