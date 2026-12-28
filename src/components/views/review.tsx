"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, CircleAlert, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { fmt } from "@/lib/time";
import { JOB_STATES, LIMITS, type Action } from "@/lib/progress/actions";
import type { Draft, DraftKind, Job, JobState, ReviewView } from "@/lib/progress/types";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/overlays";
import { Label, Skeleton } from "@/components/ui/primitives";
import { currentStop, STATE_LABEL, StateBadge } from "@/components/progress/track";
import { useBoard } from "@/components/progress/use-board";

type Act = (a: Action) => Promise<boolean>;

const card = "rounded-[var(--radius-panel)] border border-line bg-panel";

const KIND_LABEL: Record<DraftKind, string> = { update: "Update on a stop", finished: "Stop finished", ask: "Needs the owner", gap: "Gap found" };

function where(d: Draft, jobs: Job[]): string {
  if (d.kind === "ask") return "Needs you";
  if (d.kind === "gap") return "Gaps we found";
  const j = jobs.find((x) => x.id === d.jobId);
  const i = j ? j.stops.findIndex((s) => s.id === d.stopId) : -1;
  if (!j || i < 0) return "Removed stop";
  return `${j.name}, stop ${i + 1} of ${j.stops.length}${d.kind === "finished" ? " · finishes it" : ""}`;
}

/** The DrivenStack team's page: approve lines before the Super Admin sees them, and keep the plan up to date */
export function ReviewViewPage() {
  const { data, error, busy, act, reload } = useBoard<ReviewView>();

  if (error && !data) {
    return (
      <div className={cn(card, "flex flex-col items-start gap-3 p-5")} role="alert">
        <p className="flex items-center gap-2 text-body font-medium">
          <CircleAlert className="size-5 text-alarm" aria-hidden />
          {error}
        </p>
        <Button variant="outline" onClick={() => void reload()}>
          <RefreshCw aria-hidden />
          Try again
        </Button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="grid gap-6" aria-busy="true">
        <Skeleton className="h-8 w-80 max-w-full" />
        <Skeleton className="h-80 w-full rounded-[var(--radius-panel)]" />
      </div>
    );
  }

  const waiting = data.feedback.filter((f) => !f.answeredAt).length;

  return (
    <div className="grid gap-5 sm:gap-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[1.375rem] leading-7 font-semibold tracking-[-0.015em] sm:text-title">Review before the owner sees it</h1>
          <p className="mt-1 text-small text-muted-foreground sm:text-body">DrivenStack team only. Nothing goes live until you approve it.</p>
        </div>
        <span className="inline-flex h-10 w-fit shrink-0 items-center rounded-[10px] bg-subtle px-4 text-small font-medium text-muted-foreground sm:h-11">
          {data.drafts.length ? `${data.drafts.length} left to review` : "All reviewed"}
        </span>
      </header>

      {data.storage === "memory" ? (
        <p className="flex items-start gap-2 rounded-[12px] border border-alarm/40 bg-alarm-tint/50 px-4 py-3 text-small" role="status">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-alarm" aria-hidden />
          <span>
            <span className="font-semibold">Not saved for good yet.</span> The Supabase settings are missing on the server, so changes are lost when it restarts.
          </span>
        </p>
      ) : null}

      <div className="grid items-start gap-5 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="drafts-title" className={cn(card, "px-4 py-4 sm:px-6 sm:py-5")}>
          <h2 id="drafts-title" className="text-section font-semibold">
            Draft lines
          </h2>
          {data.drafts.length ? (
            <ul className="mt-3 divide-y divide-line border-t border-line">
              {data.drafts.map((d) => (
                <DraftItem key={d.id} d={d} label={where(d, data.jobs)} busy={busy} act={act} />
              ))}
            </ul>
          ) : (
            <p className="mt-3 border-t border-line pt-4 text-small text-muted-foreground">Nothing to review. Add a line with the form{" "}<span className="lg:hidden">below</span><span className="max-lg:hidden">on the right</span>.</p>
          )}
        </section>

        <NewDraft jobs={data.jobs} busy={busy} act={act} />
      </div>

      <section aria-labelledby="questions-title" className={cn(card, "px-4 py-4 sm:px-6 sm:py-5")}>
        <h2 id="questions-title" className="text-section font-semibold">
          Questions from the owner {waiting ? <span className="ml-1 rounded-full bg-warm px-2 py-0.5 text-caption text-white">{waiting} new</span> : null}
        </h2>
        {data.feedback.length ? (
          <ul className="mt-3 divide-y divide-line border-t border-line">
            {[...data.feedback]
              .sort((a, b) => Number(!!a.answeredAt) - Number(!!b.answeredAt) || b.at - a.at)
              .slice(0, 30)
              .map((f) => {
                const j = data.jobs.find((x) => x.id === f.jobId);
                const s = j?.stops.find((x) => x.id === f.stopId);
                return (
                  <li key={f.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                    <div className="min-w-0">
                      <p className="text-caption text-muted-foreground">
                        {j?.name ?? "Removed job"}
                        {s ? `, ${s.name}` : ""} · {f.by} · {fmt(f.at, "MMM d, h:mm a")}
                      </p>
                      <p className={cn("mt-0.5 text-small whitespace-pre-line", f.answeredAt && "text-muted-foreground")}>{f.text}</p>
                    </div>
                    <Button variant={f.answeredAt ? "quiet" : "outline"} size="sm" className="h-9 w-fit shrink-0" disabled={busy} onClick={() => void act({ type: "feedback-answered", id: f.id, answered: !f.answeredAt })}>
                      {f.answeredAt ? (
                        <>
                          <Check className="text-success" aria-hidden /> Answered · undo
                        </>
                      ) : (
                        "Mark answered"
                      )}
                    </Button>
                  </li>
                );
              })}
          </ul>
        ) : (
          <p className="mt-2 text-small text-muted-foreground">No questions yet. They come from the box under each job on Progress.</p>
        )}
      </section>

      <JobsManager jobs={data.jobs} busy={busy} act={act} />
      <LiveItems data={data} busy={busy} act={act} />
    </div>
  );
}

/* ---------------- Drafts ---------------- */

function DraftItem({ d, label, busy, act }: { d: Draft; label: string; busy: boolean; act: Act }) {
  const [text, setText] = useState(d.text);
  const [detail, setDetail] = useState(d.detail);
  const [value, setValue] = useState(d.value);
  const idp = `draft-${d.id}`;
  return (
    <li className="py-4">
      <label htmlFor={`${idp}-text`} className="text-small text-muted-foreground">
        {label}
      </label>
      <Textarea id={`${idp}-text`} value={text} maxLength={LIMITS.line} rows={1} onChange={(e) => setText(e.target.value)} className="mt-1.5 min-h-11 resize-none [field-sizing:content] sm:min-h-10" />
      {d.kind === "ask" || d.kind === "gap" ? (
        <div className={cn("mt-2 grid gap-2", d.kind === "gap" && "sm:grid-cols-[1fr_9rem]")}>
          <Input aria-label={d.kind === "ask" ? "Why it matters" : "What we found and the next step"} placeholder={d.kind === "ask" ? "Why it matters" : "What we found, next step"} value={detail} maxLength={LIMITS.detail} onChange={(e) => setDetail(e.target.value)} />
          {d.kind === "gap" ? <Input aria-label="What it is worth" placeholder="$ or note" value={value} maxLength={LIMITS.value} onChange={(e) => setValue(e.target.value)} /> : null}
        </div>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption text-muted-foreground">
          {d.source ? `From ${d.source}` : `By ${d.by}`}, {fmt(d.at, "MMM d")}
        </p>
        <div className="flex w-full gap-2 sm:w-auto">
          <Button
            variant="outline"
            className="flex-1 border-success/60 text-success hover:bg-success-tint sm:flex-none"
            disabled={busy || text.trim().length < 3}
            onClick={async () => {
              if (await act({ type: "draft-approve", id: d.id, text, detail, value })) toast.success("Approved. It is on Progress now.");
            }}
          >
            Approve
          </Button>
          <Button variant="outline" className="flex-1 sm:flex-none" disabled={busy} onClick={() => void act({ type: "draft-leave-out", id: d.id })}>
            Leave out
          </Button>
        </div>
      </div>
    </li>
  );
}

function NewDraft({ jobs, busy, act }: { jobs: Job[]; busy: boolean; act: Act }) {
  const [kind, setKind] = useState<DraftKind>("update");
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const [stopId, setStopId] = useState("");
  const [text, setText] = useState("");
  const [detail, setDetail] = useState("");
  const [value, setValue] = useState("");
  const [source, setSource] = useState("");
  const job = jobs.find((j) => j.id === jobId) ?? jobs[0];
  const stop = job?.stops.find((s) => s.id === stopId) ?? job?.stops[Math.max(0, currentStop(job))];
  const onStop = kind === "update" || kind === "finished";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await act({ type: "draft-add", kind, jobId: onStop ? (job?.id ?? null) : null, stopId: onStop ? (stop?.id ?? null) : null, text, detail, value, source });
    if (ok) {
      setText("");
      setDetail("");
      setValue("");
      toast.success("Draft added. Approve it to put it on Progress.");
    }
  };

  return (
    <section aria-labelledby="new-draft" className={cn(card, "px-4 py-4 sm:px-5")}>
      <h2 id="new-draft" className="text-section font-semibold">
        New draft line
      </h2>
      <form onSubmit={submit} className="mt-3 grid gap-3">
        <div role="radiogroup" aria-label="What kind of line" className="grid grid-cols-2 gap-1 rounded-[12px] bg-ground p-1">
          {(Object.keys(KIND_LABEL) as DraftKind[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cn("h-9 rounded-[9px] px-2 text-caption font-medium", kind === k ? "bg-panel text-ink shadow-sm" : "text-muted-foreground hover:text-ink")}>
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        {onStop && job ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
            <Field label="Job">
              <Select
                value={job.id}
                onValueChange={(v) => {
                  setJobId(v);
                  setStopId("");
                }}
              >
                <SelectTrigger aria-label="Job">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {jobs.map((j) => (
                    <SelectItem key={j.id} value={j.id}>
                      {j.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Stop">
              <Select value={stop?.id ?? ""} onValueChange={setStopId}>
                <SelectTrigger aria-label="Stop">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {job.stops.map((s, i) => (
                    <SelectItem key={s.id} value={s.id}>
                      {i + 1}. {s.name}
                      {s.done ? " ✓" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
        ) : null}
        <Field label={kind === "ask" ? "What the owner needs to do" : kind === "gap" ? "The gap" : "The line, in plain English"} id="draft-text">
          <Textarea id="draft-text" value={text} maxLength={LIMITS.line} onChange={(e) => setText(e.target.value)} className="min-h-16" placeholder={kind === "finished" ? "The weekly scorecard is live." : kind === "ask" ? "Pick a day for our call" : kind === "gap" ? "December ad spend missing" : "Next we show where every number comes from."} />
        </Field>
        {kind === "ask" || kind === "gap" ? (
          <Field label={kind === "ask" ? "Why it matters" : "What we found and the next step"} id="draft-detail">
            <Input id="draft-detail" value={detail} maxLength={LIMITS.detail} onChange={(e) => setDetail(e.target.value)} />
          </Field>
        ) : null}
        {kind === "gap" ? (
          <Field label="What it is worth (optional)" id="draft-value">
            <Input id="draft-value" value={value} maxLength={LIMITS.value} onChange={(e) => setValue(e.target.value)} placeholder="$6,968 or Working out value" />
          </Field>
        ) : null}
        <Field label="Where it came from (optional)" id="draft-source">
          <Input id="draft-source" value={source} maxLength={LIMITS.source} onChange={(e) => setSource(e.target.value)} placeholder="#tuckandhowell-callcenter" />
        </Field>
        {kind === "finished" ? <p className="text-caption text-muted-foreground">Approving it ticks the stop done and lists it under Finished lately.</p> : null}
        <Button type="submit" disabled={busy || text.trim().length < 3}>
          <Plus aria-hidden />
          Add draft
        </Button>
      </form>
    </section>
  );
}

function Field({ label, id, children }: { label: string; id?: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label htmlFor={id} className="text-caption text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

/* ---------------- Jobs and stops ---------------- */

function JobsManager({ jobs, busy, act }: { jobs: Job[]; busy: boolean; act: Act }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const job = jobs.find((j) => j.id === editing);
  return (
    <section aria-labelledby="jobs-manage" className={cn(card, "px-4 py-4 sm:px-6 sm:py-5")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="jobs-manage" className="text-section font-semibold">
            Jobs and stops
          </h2>
          <p className="mt-0.5 text-small text-muted-foreground">The plan on Progress, in priority order. Changes here show at once.</p>
        </div>
        <Button variant="outline" onClick={() => setEditing("new")}>
          <Plus aria-hidden />
          Add job
        </Button>
      </div>
      <ul className="mt-3 divide-y divide-line border-t border-line">
        {jobs.map((j, i) => (
          <li key={j.id} className="flex items-center gap-2 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-small font-medium">{j.name}</p>
              <p className="num text-caption text-muted-foreground">
                {j.stops.filter((s) => s.done).length} of {j.stops.length} done
              </p>
            </div>
            <span className="max-sm:hidden">
              <StateBadge state={j.state} />
            </span>
            <Button variant="ghost" size="icon-sm" aria-label={`Move ${j.name} up`} disabled={busy || i === 0} onClick={() => void act({ type: "job-move", id: j.id, dir: -1 })}>
              <ArrowUp aria-hidden />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={`Move ${j.name} down`} disabled={busy || i === jobs.length - 1} onClick={() => void act({ type: "job-move", id: j.id, dir: 1 })}>
              <ArrowDown aria-hidden />
            </Button>
            <Button variant="outline" size="sm" className="h-9" onClick={() => setEditing(j.id)}>
              <Pencil aria-hidden />
              Edit
            </Button>
          </li>
        ))}
      </ul>
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        {editing === "new" ? <AddJob busy={busy} act={act} onDone={() => setEditing(null)} /> : job ? <EditJob key={job.id} job={job} busy={busy} act={act} onDone={() => setEditing(null)} /> : null}
      </Dialog>
    </section>
  );
}

function StatePicker({ value, onChange }: { value: JobState; onChange: (s: JobState) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as JobState)}>
      <SelectTrigger aria-label="Where it sits">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {JOB_STATES.map((s) => (
          <SelectItem key={s} value={s}>
            {STATE_LABEL[s]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function AddJob({ busy, act, onDone }: { busy: boolean; act: Act; onDone: () => void }) {
  const [name, setName] = useState("");
  const [blurb, setBlurb] = useState("");
  const [state, setState] = useState<JobState>("planning");
  const [stops, setStops] = useState("");
  return (
    <DialogContent className="max-h-[88dvh] overflow-y-auto">
      <DialogTitle>Add a job</DialogTitle>
      <DialogDescription>It shows on Progress straight away.</DialogDescription>
      <form
        className="grid gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act({ type: "job-add", name, blurb, state, stops: stops.split("\n") })) onDone();
        }}
      >
        <Field label="Name" id="job-name">
          <Input id="job-name" value={name} maxLength={LIMITS.name} onChange={(e) => setName(e.target.value)} placeholder="Marketing spend" />
        </Field>
        <Field label="What it is for, in one line" id="job-blurb">
          <Input id="job-blurb" value={blurb} maxLength={LIMITS.line} onChange={(e) => setBlurb(e.target.value)} placeholder="Know what every marketing dollar brings back." />
        </Field>
        <Field label="Where it sits">
          <StatePicker value={state} onChange={setState} />
        </Field>
        <Field label="Stops, one per line" id="job-stops">
          <Textarea id="job-stops" value={stops} onChange={(e) => setStops(e.target.value)} className="min-h-28" placeholder={"Connect the data\nBuild the page\nCheck the numbers"} />
        </Field>
        <Button type="submit" disabled={busy || !name.trim() || !stops.trim()}>
          Add job
        </Button>
      </form>
    </DialogContent>
  );
}

function EditJob({ job, busy, act, onDone }: { job: Job; busy: boolean; act: Act; onDone: () => void }) {
  const [name, setName] = useState(job.name);
  const [blurb, setBlurb] = useState(job.blurb);
  const [state, setState] = useState<JobState>(job.state);
  const [newStop, setNewStop] = useState("");
  const [confirm, setConfirm] = useState(false);
  const changed = name !== job.name || blurb !== job.blurb || state !== job.state;

  return (
    <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-xl">
      <DialogTitle>Edit {job.name}</DialogTitle>
      <DialogDescription>Changes show on Progress straight away.</DialogDescription>
      <form
        className="grid gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act({ type: "job-edit", id: job.id, name, blurb, state })) toast.success("Saved.");
        }}
      >
        <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
          <Field label="Name" id="edit-name">
            <Input id="edit-name" value={name} maxLength={LIMITS.name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Where it sits">
            <StatePicker value={state} onChange={setState} />
          </Field>
        </div>
        <Field label="What it is for, in one line" id="edit-blurb">
          <Input id="edit-blurb" value={blurb} maxLength={LIMITS.line} onChange={(e) => setBlurb(e.target.value)} />
        </Field>
        <Button type="submit" variant="outline" className="w-fit" disabled={busy || !changed || !name.trim()}>
          Save name and status
        </Button>
      </form>

      <div className="border-t border-line pt-3">
        <h3 className="text-small font-semibold">Stops</h3>
        <p className="text-caption text-muted-foreground">Tick a stop when it is done. The van moves to the first one not ticked.</p>
        <ul className="mt-2 grid gap-2">
          {job.stops.map((s, i) => (
            <StopRow key={s.id} job={job} i={i} busy={busy} act={act} />
          ))}
        </ul>
        <form
          className="mt-2 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act({ type: "stop-add", jobId: job.id, name: newStop })) setNewStop("");
          }}
        >
          <Input aria-label="New stop" placeholder="New stop" value={newStop} maxLength={LIMITS.name} onChange={(e) => setNewStop(e.target.value)} className="flex-1" />
          <Button type="submit" variant="outline" disabled={busy || !newStop.trim()}>
            <Plus aria-hidden />
            Add
          </Button>
        </form>
      </div>

      <div className="flex justify-between gap-2 border-t border-line pt-3">
        <Button
          variant={confirm ? "destructive" : "quiet"}
          disabled={busy}
          onClick={async () => {
            if (!confirm) return setConfirm(true);
            if (await act({ type: "job-remove", id: job.id })) onDone();
          }}
        >
          <Trash2 aria-hidden />
          {confirm ? "Click again to remove" : "Remove job"}
        </Button>
        <Button onClick={onDone}>Done</Button>
      </div>
    </DialogContent>
  );
}

function StopRow({ job, i, busy, act }: { job: Job; i: number; busy: boolean; act: Act }) {
  const s = job.stops[i];
  const [name, setName] = useState(s.name);
  const [showNotes, setShowNotes] = useState(false);
  const save = (done = s.done) => act({ type: "stop-edit", jobId: job.id, stopId: s.id, name: name.trim() ? name : s.name, done });
  return (
    <li className="rounded-[10px] border border-line p-2">
      <div className="flex items-center gap-1.5">
        <input type="checkbox" checked={s.done} disabled={busy} onChange={(e) => void save(e.target.checked)} aria-label={`${s.name} done`} className="size-5 shrink-0 accent-[var(--success)]" />
        <Input aria-label={`Stop ${i + 1} name`} value={name} maxLength={LIMITS.name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== s.name && void save()} className="h-9 flex-1 sm:h-9" />
        <Button variant="ghost" size="icon-sm" aria-label={`Move ${s.name} up`} disabled={busy || i === 0} onClick={() => void act({ type: "stop-move", jobId: job.id, stopId: s.id, dir: -1 })}>
          <ArrowUp aria-hidden />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={`Move ${s.name} down`} disabled={busy || i === job.stops.length - 1} onClick={() => void act({ type: "stop-move", jobId: job.id, stopId: s.id, dir: 1 })}>
          <ArrowDown aria-hidden />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${s.name}`} disabled={busy || job.stops.length === 1} onClick={() => void act({ type: "stop-remove", jobId: job.id, stopId: s.id })}>
          <Trash2 aria-hidden />
        </Button>
      </div>
      {s.notes.length ? (
        <div className="mt-1 pl-7">
          <button type="button" className="text-caption text-cool hover:underline" aria-expanded={showNotes} onClick={() => setShowNotes(!showNotes)}>
            {s.notes.length} {s.notes.length === 1 ? "line" : "lines"} on Progress
          </button>
          {showNotes ? (
            <ul className="mt-1 grid gap-1">
              {s.notes.map((n) => (
                <li key={n.id} className="flex items-start justify-between gap-2 text-caption">
                  <span className="min-w-0">{n.text}</span>
                  <button type="button" className="shrink-0 text-muted-foreground hover:text-alarm" disabled={busy} onClick={() => void act({ type: "note-remove", jobId: job.id, stopId: s.id, noteId: n.id })}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/* ---------------- What is live ---------------- */

function LiveItems({ data, busy, act }: { data: ReviewView; busy: boolean; act: Act }) {
  const groups: { list: "asks" | "gaps" | "finished"; title: string; items: { id: string; text: string; meta: string }[] }[] = [
    { list: "asks", title: "Needs you", items: data.asks.map((a) => ({ id: a.id, text: a.title, meta: a.doneAt ? `Done by ${a.doneBy ?? "owner"}, ${fmt(a.doneAt, "MMM d")}` : "Open" })) },
    { list: "gaps", title: "Gaps we found", items: data.gaps.map((g) => ({ id: g.id, text: g.title, meta: g.value || fmt(g.at, "MMM d") })) },
    { list: "finished", title: "Finished lately", items: data.finished.map((f) => ({ id: f.id, text: f.text, meta: fmt(f.at, "MMM d") })) },
  ];
  return (
    <section aria-labelledby="live-title" className={cn(card, "px-4 py-4 sm:px-6 sm:py-5")}>
      <h2 id="live-title" className="text-section font-semibold">
        Live on Progress
      </h2>
      <p className="mt-0.5 text-small text-muted-foreground">Approved items. Remove one to take it off the owner&rsquo;s page.</p>
      <div className="mt-3 grid gap-5 md:grid-cols-3">
        {groups.map((g) => (
          <div key={g.list} className="min-w-0">
            <h3 className="text-small font-semibold">{g.title}</h3>
            {g.items.length ? (
              <ul className="mt-1.5 divide-y divide-line">
                {g.items.map((it) => (
                  <li key={it.id} className="flex items-start justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="text-small">{it.text}</p>
                      <p className="text-caption text-muted-foreground">{it.meta}</p>
                    </div>
                    <button type="button" className="shrink-0 rounded-[8px] px-1.5 py-1 text-caption text-muted-foreground hover:bg-subtle hover:text-alarm" disabled={busy} onClick={() => void act({ type: "live-remove", list: g.list, id: it.id })}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-caption text-muted-foreground">None.</p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
