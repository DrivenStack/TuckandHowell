"use client";

import { useState, type FormEvent } from "react";
import { CircleAlert, MessageSquare, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { fmt } from "@/lib/time";
import type { Feedback, Job, ProgressView } from "@/lib/progress/types";
import { useCan } from "@/store/me";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/primitives";
import { currentStop, StateBadge, Track } from "@/components/progress/track";
import { useBoard } from "@/components/progress/use-board";

const WORDS = ["Nothing", "One thing", "Two things", "Three things", "Four things", "Five things", "Six things", "Seven things", "Eight things", "Nine things"];

function headline(v: ProgressView) {
  const open = v.asks.filter((a) => !a.doneAt).length;
  const moving = v.jobs.some((j) => j.state === "building");
  const needs = open === 0 ? "Nothing needs you." : `${WORDS[open] ?? `${open} things`} ${open === 1 ? "needs" : "need"} you.`;
  return `${moving ? "Work is moving." : "All caught up."} ${needs}`;
}

const card = "rounded-[var(--radius-panel)] border border-line bg-panel";

/** The Super Admin's Progress page: what DrivenStack is building, in plain English */
export function ProgressViewPage() {
  // Without the owner's permissions (the DrivenStack team), the same page as a preview with its buttons off
  const canTick = useCan("progress.mark_ask_done");
  const canAsk = useCan("progress.send_feedback");
  const preview = !canTick && !canAsk;
  const { data, error, busy, act, reload } = useBoard<ProgressView>();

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
  if (!data) return <ProgressSkeleton />;

  const open = data.asks.filter((a) => !a.doneAt);

  return (
    <div className="grid gap-5 sm:gap-6">
      {preview ? (
        <p className="rounded-[12px] border border-cool/30 bg-cool-tint px-4 py-2.5 text-small text-cool">Preview: this is the page the Super Admin sees. Their buttons are switched off here.</p>
      ) : null}

      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[1.375rem] leading-7 font-semibold tracking-[-0.015em] sm:text-title">{headline(data)}</h1>
          <p className="mt-1 text-small text-muted-foreground sm:text-body">What your DrivenStack team is working on, in plain English.</p>
        </div>
        {data.checked ? (
          <p className="shrink-0 text-caption text-muted-foreground sm:text-small">
            Checked by {data.checked.by} on {fmt(data.checked.at, "EEE, MMM d")}
          </p>
        ) : null}
      </header>

      {open.length ? (
        <section aria-labelledby="needs-you" className="rounded-[var(--radius-panel)] border border-warm/40 bg-[color-mix(in_oklab,var(--warm)_7%,var(--panel))] px-4 py-4 sm:px-6 sm:py-5">
          <h2 id="needs-you" className="text-section font-semibold">
            Needs you
          </h2>
          <ul className="mt-3 divide-y divide-warm/25 border-t border-warm/25">
            {open.map((a) => (
              <li key={a.id} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                <div className="min-w-0">
                  <p className="text-small font-semibold sm:text-body">{a.title}</p>
                  {a.why ? <p className="mt-0.5 text-small text-muted-foreground">{a.why}</p> : null}
                </div>
                <Button
                  variant="outline"
                  className="w-full sm:w-auto"
                  disabled={preview || busy}
                  onClick={async () => {
                    if (await act({ type: "ask-done", id: a.id, done: true }))
                      toast.success(`Done: ${a.title}`, { action: { label: "Undo", onClick: () => void act({ type: "ask-done", id: a.id, done: false }) } });
                  }}
                >
                  Mark as done
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="jobs-title" className={card}>
        <div className="flex flex-col gap-1 border-b border-line px-4 py-4 sm:flex-row sm:items-end sm:justify-between sm:px-6 sm:py-5">
          <div>
            <h2 id="jobs-title" className="text-section font-semibold">
              Where each job stands
            </h2>
            <p className="mt-0.5 text-small text-muted-foreground">The van shows the stop we are at now. Tap any stop for the details.</p>
          </div>
          <p className="hidden shrink-0 text-small text-muted-foreground sm:block">In priority order</p>
        </div>
        {data.jobs.length ? (
          <ul className="divide-y divide-line">
            {data.jobs.map((j, i) => (
              <JobRow key={j.id} job={j} startOpen={i === data.jobs.findIndex((x) => x.state === "building")} feedback={data.feedback.filter((f) => f.jobId === j.id)} preview={preview} busy={busy} act={act} />
            ))}
          </ul>
        ) : (
          <p className="px-6 py-10 text-center text-small text-muted-foreground">No jobs on the board yet.</p>
        )}
      </section>

      <div className="grid gap-5 sm:gap-6 lg:grid-cols-2">
        <section aria-labelledby="finished-title" className={cn(card, "px-4 py-4 sm:px-6 sm:py-5")}>
          <h2 id="finished-title" className="text-section font-semibold">
            Finished lately
          </h2>
          {data.finished.length ? (
            <ul className="mt-3 space-y-3">
              {data.finished.slice(0, 6).map((f) => (
                <li key={f.id} className="grid grid-cols-[3.75rem_1fr] gap-2 text-small sm:text-body">
                  <span className="num text-muted-foreground">{fmt(f.at, "MMM d")}</span>
                  <span>{f.text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-small text-muted-foreground">Nothing finished yet. Done stops show up here.</p>
          )}
        </section>

        <section aria-labelledby="gaps-title" className={cn(card, "px-4 py-4 sm:px-6 sm:py-5")}>
          <h2 id="gaps-title" className="text-section font-semibold">
            Gaps we found
          </h2>
          {data.gaps.length ? (
            <ul className="mt-3 divide-y divide-line">
              {data.gaps.map((g) => (
                <li key={g.id} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-small font-semibold sm:text-body">{g.title}</p>
                    {g.detail ? <p className="mt-0.5 text-small text-muted-foreground">{g.detail}</p> : null}
                  </div>
                  {g.value ? <span className={cn("num shrink-0 text-right", /^[$\d]/.test(g.value) ? "text-section font-semibold text-success" : "max-w-28 text-caption text-muted-foreground sm:text-small")}>{g.value}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-small text-muted-foreground">No gaps found so far.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function JobRow({ job, startOpen, feedback, preview, busy, act }: { job: Job; startOpen: boolean; feedback: Feedback[]; preview: boolean; busy: boolean; act: ReturnType<typeof useBoard<ProgressView>>["act"] }) {
  const cur = currentStop(job);
  const [open, setOpen] = useState(startOpen);
  const [picked, setPicked] = useState<string | null>(null);
  const done = job.stops.filter((s) => s.done).length;
  const stopId = picked && job.stops.some((s) => s.id === picked) ? picked : (job.stops[cur]?.id ?? (cur === -1 && job.stops.every((s) => s.done) ? job.stops.at(-1)?.id : job.stops[0]?.id) ?? null);
  const panelId = `job-${job.id}-details`;

  return (
    <li className="px-4 py-4 sm:px-6 sm:py-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2.5">
        <div className="min-w-0 flex-1 basis-56">
          <h3 className="text-body font-semibold sm:text-section">{job.name}</h3>
          {job.blurb ? <p className="mt-0.5 text-small text-muted-foreground sm:text-body">{job.blurb}</p> : null}
        </div>
        <div className="flex w-full items-center gap-2.5 sm:w-auto sm:gap-3">
          <span className="num text-small font-medium whitespace-nowrap">
            {done} of {job.stops.length} done
          </span>
          <StateBadge state={job.state} />
          <Button variant="outline" size="sm" className="ml-auto h-9 sm:ml-0" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
            {open ? "Hide details" : "See details"}
          </Button>
        </div>
      </div>

      <div className="mt-4 sm:mt-5">
        <Track
          job={job}
          selected={open ? stopId : null}
          onPick={(id) => {
            setPicked(id);
            setOpen(true);
          }}
        />
      </div>

      {open && stopId ? <Details id={panelId} job={job} stopId={stopId} feedback={feedback} preview={preview} busy={busy} act={act} /> : null}
    </li>
  );
}

function Details({ id, job, stopId, feedback, preview, busy, act }: { id: string; job: Job; stopId: string; feedback: Feedback[]; preview: boolean; busy: boolean; act: ReturnType<typeof useBoard<ProgressView>>["act"] }) {
  const i = job.stops.findIndex((s) => s.id === stopId);
  const stop = job.stops[i];
  const cur = currentStop(job);
  const [text, setText] = useState("");
  const asked = feedback.filter((f) => f.stopId === stopId || f.stopId === null).slice(0, 3);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (await act({ type: "feedback", jobId: job.id, stopId, text })) {
      setText("");
      toast.success("Sent to the DrivenStack team.");
    }
  };

  return (
    <div id={id} className="mt-4 rounded-[12px] border border-line bg-ground/60 px-4 py-4 sm:mt-5 sm:px-5">
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="text-body font-semibold">{stop.name}</h4>
        <span className={cn("shrink-0 text-caption font-medium sm:text-small", stop.done ? "text-success" : i === cur ? "text-warm-text" : "text-muted-foreground")}>
          {stop.done ? "Done" : i === cur ? "We are here now" : "Coming up"}
        </span>
      </div>
      {stop.notes.length ? (
        <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-small sm:text-body">
          {stop.notes.map((n) => (
            <li key={n.id}>{n.text}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-small text-muted-foreground">No updates on this stop yet.</p>
      )}

      <form onSubmit={send} className="mt-4 border-t border-line pt-4">
        <label htmlFor={`${id}-ask`} className="text-small text-muted-foreground">
          Question or feedback?
        </label>
        <div className="mt-1.5 flex gap-2">
          <Input id={`${id}-ask`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type it here" maxLength={1000} disabled={preview} className="flex-1" />
          <Button type="submit" disabled={preview || busy || !text.trim()}>
            Send
          </Button>
        </div>
      </form>

      {asked.length ? (
        <ul className="mt-3 space-y-2" aria-label="Questions you sent">
          {asked.map((f) => (
            <li key={f.id} className="flex items-start gap-2 text-caption text-muted-foreground sm:text-small">
              <MessageSquare className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span className="min-w-0">
                <span className="text-ink">&ldquo;{f.text}&rdquo;</span> · {fmt(f.at, "MMM d")} · {f.answeredAt ? <span className="text-success">Answered{f.answeredBy ? ` by ${f.answeredBy}` : ""}</span> : "Waiting for an answer"}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ProgressSkeleton() {
  return (
    <div className="grid gap-6" aria-busy="true">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-8 w-96 max-w-full" />
      <Skeleton className="h-4 w-72 max-w-full" />
      <Skeleton className="h-36 w-full rounded-[var(--radius-panel)]" />
      <Skeleton className="h-96 w-full rounded-[var(--radius-panel)]" />
    </div>
  );
}
