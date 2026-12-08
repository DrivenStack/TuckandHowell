"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/** The call memo from ServiceTitan. Long ones show three lines, with a button for the rest. */
export function NoteCell({ note }: { note: string | null }) {
  const [open, setOpen] = useState(false);
  if (!note) return <span className="text-caption text-muted-foreground">No memo</span>;
  const long = note.length > 150;
  return (
    <span className="block leading-snug">
      <span className={cn("block", long && !open && "line-clamp-3")} title={long && !open ? note : undefined}>
        {note}
      </span>
      {long ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(!open);
          }}
          className="mt-1 text-caption font-medium text-muted-foreground underline decoration-line-strong underline-offset-4 hover:text-ink"
        >
          {open ? "Show less" : "Show more"}
        </button>
      ) : null}
    </span>
  );
}
