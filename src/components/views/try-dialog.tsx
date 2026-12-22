"use client";

import { useState, type FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import { cleanNote, NOTE_MAX } from "@/lib/callbacks/done-note";
import type { HotLeadRow } from "@/lib/callbacks/hot-leads";
import { MAX_TRIES, TRY_OUTCOMES, type TryOutcome } from "@/lib/callbacks/lead-touches";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/overlays";

const HINT: Record<TryOutcome, string> = {
  "No answer": "No pick up, or left a voicemail",
  "Talked, still deciding": "Spoke with them, not booked yet",
  Declined: "They do not want to book. Ends the follow-ups.",
};

/**
 * Asks what happened on a hot lead follow-up try before it is ticked, or confirms unticking the
 * last try. Both are saved on the lead call in ServiceTitan.
 */
export function TryDialog({ row, n, undo, onClose, onSaved }: { row: HotLeadRow; n: number; undo: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
  const [outcome, setOutcome] = useState<TryOutcome | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const who = row.customerName === "Unknown caller" ? row.phone : `${row.customerName}, ${row.phone}`;
  const finishes = !undo && (n === MAX_TRIES || outcome === "Declined");

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!undo && !outcome) return setError("Pick what happened on the call.");
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/hot-leads/try", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId: row.callId, n, undo, outcome, note: cleanNote(note) }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Could not save to ServiceTitan.");
      await onSaved();
      onClose();
    } catch (err) {
      // fetch throws a TypeError when the phone or computer is offline
      setError(err instanceof TypeError ? "No connection. Check the internet and try again." : err instanceof Error ? err.message : "Could not save to ServiceTitan.");
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      {/* At the top on phones, so the keyboard does not cover it */}
      <DialogContent className="top-4 bottom-auto max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <form onSubmit={save} className="grid gap-4">
          <div className="grid gap-1">
            <DialogTitle>{undo ? `Untick try ${n}?` : `Follow-up try ${n} of ${MAX_TRIES}`}</DialogTitle>
            <DialogDescription>
              {who}. {undo ? "The try stays in the call memo history, marked undone." : "Saved on the call in ServiceTitan, for everyone."}
            </DialogDescription>
          </div>
          {!undo ? (
            <>
              <fieldset className="grid gap-2">
                <legend className="mb-1.5 text-small font-medium">What happened?</legend>
                {TRY_OUTCOMES.map((o) => (
                  <label
                    key={o}
                    className={cn(
                      "flex min-h-12 cursor-pointer items-center gap-3 rounded-[10px] border px-3 py-2 transition-colors",
                      outcome === o ? (o === "Declined" ? "border-alarm bg-alarm-tint" : "border-ink bg-subtle") : "border-line-strong hover:bg-subtle",
                    )}
                  >
                    <input type="radio" name="outcome" value={o} checked={outcome === o} onChange={() => setOutcome(o)} className="size-4 accent-[var(--ink)]" />
                    <span className="grid">
                      <span className="text-small font-medium">{o}</span>
                      <span className="text-caption text-muted-foreground">{HINT[o]}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <div className="grid gap-1.5">
                <label htmlFor="try-note" className="text-small font-medium">
                  Note <span className="font-normal text-muted-foreground">(optional)</span>
                </label>
                <Textarea
                  id="try-note"
                  rows={2}
                  maxLength={NOTE_MAX}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Example: Left a voicemail, call after 5 pm"
                  className="text-base sm:text-small"
                />
              </div>
              {finishes ? (
                <p className="rounded-[10px] bg-subtle px-3 py-2 text-small">
                  {outcome === "Declined" ? "The lead will be marked Done and leave the Hot list. No more tries." : "This is the last try. The lead will be marked Done and leave the Hot list."}
                </p>
              ) : null}
            </>
          ) : null}
          {error ? (
            <p role="alert" className="text-small text-alarm">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || (!undo && !outcome)}>
              {saving ? <RefreshCw className="animate-spin" aria-hidden /> : null}
              {saving ? "Saving…" : undo ? "Untick" : `Save try ${n}`}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
