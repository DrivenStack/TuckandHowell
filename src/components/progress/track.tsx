"use client";

import { Check, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Job, JobState, Stop } from "@/lib/progress/types";

/** The stop we are at: the first one not done (-1 when every stop is done, or the job has not started) */
export const currentStop = (job: Job) => (job.state === "later" ? -1 : job.stops.findIndex((s) => !s.done));

export const STATE_LABEL: Record<JobState, string> = { building: "Building now", planning: "Planning", later: "Later", done: "Done" };

export function StateBadge({ state }: { state: JobState }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-caption font-medium whitespace-nowrap",
        state === "building" && "bg-success-tint text-success",
        state === "planning" && "bg-cool-tint text-cool",
        state === "later" && "bg-subtle text-muted-foreground",
        state === "done" && "bg-success text-white dark:text-ground",
      )}
    >
      {STATE_LABEL[state]}
    </span>
  );
}

function Dot({ stop, i, current, selected }: { stop: Stop; i: number; current: boolean; selected: boolean }) {
  return (
    <span
      className={cn(
        "relative z-10 flex shrink-0 items-center justify-center rounded-full transition-shadow",
        stop.done && "size-7 bg-success text-white dark:text-ground",
        current && "size-11 bg-warm text-white shadow-[0_0_0_4px_var(--warm-tint)]",
        !stop.done && !current && "size-7 border-[1.5px] border-line-strong bg-panel text-caption font-medium text-muted-foreground",
        selected && !current && "ring-2 ring-cool ring-offset-2 ring-offset-panel",
      )}
      aria-hidden
    >
      {stop.done ? <Check className="size-4" strokeWidth={3} /> : current ? <Truck className="size-5" /> : i + 1}
    </span>
  );
}

const stopLabel = (stop: Stop, i: number, total: number, current: boolean) =>
  `${stop.name}, stop ${i + 1} of ${total}: ${stop.done ? "done" : current ? "we are here now" : "coming up"}`;

/**
 * The stops of a job, with the van at the stop we are at. Across on wider screens, down on
 * phones (the names stay readable). Tapping a stop shows its details when `onPick` is given.
 */
export function Track({ job, selected, onPick }: { job: Job; selected?: string | null; onPick?: (stopId: string) => void }) {
  const cur = currentStop(job);
  const n = job.stops.length;
  const Item = onPick ? "button" : "div";

  return (
    <>
      {/* Wider screens: across */}
      <ol className="hidden sm:grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }} aria-label={`${job.name} stops`}>
        {job.stops.map((s, i) => (
          <li key={s.id} className="relative flex min-w-0 flex-col items-center">
            {/* The road: green up to the van, grey after */}
            {i > 0 ? <span className={cn("absolute top-[21px] left-0 h-[3px] w-1/2 -translate-y-1/2", job.stops[i - 1].done ? "bg-success" : "bg-line")} aria-hidden /> : null}
            {i < n - 1 ? <span className={cn("absolute top-[21px] right-0 h-[3px] w-1/2 -translate-y-1/2", s.done ? "bg-success" : "bg-line")} aria-hidden /> : null}
            <Item
              {...(onPick ? { type: "button" as const, onClick: () => onPick(s.id), "aria-pressed": selected === s.id } : {})}
              aria-label={stopLabel(s, i, n, i === cur)}
              className={cn("flex min-w-0 flex-col items-center gap-2.5 rounded-[10px] px-1 pb-1 outline-none focus-visible:ring-2 focus-visible:ring-cool", onPick && "cursor-pointer")}
            >
              <span className="flex h-11 items-center">
                <Dot stop={s} i={i} current={i === cur} selected={selected === s.id} />
              </span>
              <span className={cn("text-center text-small leading-snug text-balance", i === cur ? "font-semibold text-ink" : "text-ink/85", selected === s.id && "underline decoration-cool decoration-2 underline-offset-4")}>{s.name}</span>
            </Item>
          </li>
        ))}
      </ol>

      {/* Phones: down */}
      <ol className="sm:hidden" aria-label={`${job.name} stops`}>
        {job.stops.map((s, i) => (
          <li key={s.id} className="relative">
            {i < n - 1 ? <span className={cn("absolute top-[22px] bottom-[-22px] left-[21px] w-[3px] -translate-x-1/2", s.done ? "bg-success" : "bg-line")} aria-hidden /> : null}
            <Item
              {...(onPick ? { type: "button" as const, onClick: () => onPick(s.id), "aria-pressed": selected === s.id } : {})}
              aria-label={stopLabel(s, i, n, i === cur)}
              className={cn("relative flex min-h-12 w-full items-center gap-3 rounded-[10px] text-left outline-none focus-visible:ring-2 focus-visible:ring-cool", selected === s.id && "bg-subtle")}
            >
              <span className="flex w-11 shrink-0 justify-center">
                <Dot stop={s} i={i} current={i === cur} selected={false} />
              </span>
              <span className={cn("min-w-0 flex-1 py-2 text-small", i === cur ? "font-semibold text-ink" : "text-ink/85")}>{s.name}</span>
              {i === cur ? <span className="mr-2 shrink-0 text-caption font-medium text-warm-text">Now</span> : null}
            </Item>
          </li>
        ))}
      </ol>
    </>
  );
}
