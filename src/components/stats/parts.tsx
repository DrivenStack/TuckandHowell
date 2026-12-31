"use client";

/** Building blocks shared by the Stats sections: panels, labeled bar rows, tiles. */
import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtInt } from "@/lib/format";
import { InfoTip } from "@/components/common/page";

export const OUTCOME = {
  us: { label: "We called back", color: "var(--outcome-us)" },
  hand: { label: "Done by hand", color: "var(--outcome-hand)" },
  customer: { label: "They called us", color: "var(--outcome-customer)" },
  open: { label: "Still open", color: "var(--outcome-open)" },
} as const;

export const LEVEL_COLOR = ["", "var(--level-1)", "var(--level-2)", "var(--level-3)", "var(--level-4)", "var(--level-5)"];

export function Panel({
  id,
  title,
  question,
  info,
  actions,
  children,
  className,
}: {
  id: string;
  title: string;
  /** The question the panel answers, in plain words */
  question?: string;
  info?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className={cn("min-w-0 rounded-[var(--radius-panel)] border border-line bg-panel", className)}>
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="flex items-center gap-1.5 text-section font-semibold">
            {title}
            {info ? <InfoTip text={info} label={title} /> : null}
          </h2>
          {question ? <p className="mt-0.5 text-small text-muted-foreground">{question}</p> : null}
        </div>
        {actions}
      </header>
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  );
}

/** One labeled horizontal bar: name on the left, value text on the right, bar under it */
export function BarRow({
  label,
  value,
  share,
  color,
  detail,
  title,
}: {
  label: ReactNode;
  value: ReactNode;
  /** 0 to 1, the bar's length */
  share: number;
  color: string;
  detail?: ReactNode;
  title?: string;
}) {
  return (
    <li className="min-w-0" title={title}>
      <div className="flex items-baseline justify-between gap-3 text-small">
        <span className="min-w-0 truncate">{label}</span>
        <span className="num shrink-0 font-medium">{value}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-subtle">
        <div className="h-full rounded-full" style={{ width: `${Math.max(share > 0 ? 2 : 0, Math.min(100, share * 100))}%`, background: color }} />
      </div>
      {/* Extra words under a bar are left off small screens */}
      {detail ? <p className="mt-1 hidden text-caption text-muted-foreground lg:block">{detail}</p> : null}
    </li>
  );
}

/** The strip at the top of a page in Cohort View, saying what its numbers follow */
export function CohortNote({ children }: { children: ReactNode }) {
  return (
    <p className="mb-4 rounded-[12px] border border-cool/30 bg-cool-tint px-4 py-3 text-small" role="status">
      <strong className="font-semibold">Cohort View:</strong> {children}
    </p>
  );
}

export function Tile({ label, value, sub, tone, className, proof }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string; className?: string; proof?: ReactNode }) {
  return (
    <div className={cn("min-w-0 p-4 sm:p-5", className)}>
      <p className="flex min-w-0 items-center gap-1 text-small text-muted-foreground">
        <span className="truncate">{label}</span>
        {proof}
      </p>
      <p className={cn("num mt-1.5 text-[1.75rem] leading-none font-semibold tracking-[-0.03em] sm:text-[2rem]", tone)}>{value}</p>
      {sub ? <p className="mt-1.5 text-caption text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

/** A small swatch next to a label, so identity never rests on color alone */
export function Swatch({ color }: { color: string }) {
  return <span className="inline-block size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} aria-hidden />;
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="mt-4 text-caption text-muted-foreground">{children}</p>;
}

/** A thin bar with its value and unit beside it (two of these compare two counts on one scale) */
export function PairBar({ value, max, color, label, proof }: { value: number; max: number; color: string; label: string; proof?: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-3 min-w-0 flex-1">
        <div className="h-full rounded-r-[4px]" style={{ width: `${Math.max(value ? 1.5 : 0, (value / max) * 100)}%`, background: color }} />
      </div>
      <span className="num flex w-24 shrink-0 items-center text-caption">
        <span className="font-medium text-ink">{fmtInt(value)}</span>&nbsp;<span className="text-muted-foreground">{label}</span>
        {proof}
      </span>
    </div>
  );
}

/** Extra detail, hidden until asked for: a "Show ..." button that opens it in place */
export function MoreDetails({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={cn("mt-6", className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-line-strong px-3 text-small font-medium hover:bg-subtle"
      >
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
        {open ? "Hide" : "Show"} {label}
      </button>
      {open ? (
        <div id={id} className="mt-5">
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** The green-to-red performance scale, as a key */
export function PerformanceKey({ items }: { items: { color: string; label: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-caption text-muted-foreground" aria-label="Color key">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <Swatch color={i.color} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}
