"use client";

import { useState, type FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import { cleanNote, NOTE_MAX, noteProblem } from "@/lib/callbacks/done-note";
import type { CallbackRow } from "@/lib/callbacks/live";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/overlays";

/**
 * Asks for a short reason before a call back is marked done by hand, or confirms putting one
 * back on the list. Both are saved on the call in ServiceTitan.
 */
export function DoneDialog({ row, onClose, onSaved }: { row: CallbackRow; onClose: () => void; onSaved: () => Promise<void> }) {
  const marking = !row.done;
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const problem = marking ? noteProblem(note) : null;
    if (problem) return setError(problem);
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/callbacks/done", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId: row.callId, done: marking, note: cleanNote(note) }),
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
            <DialogTitle>{marking ? "Mark as done" : "Put back on the list?"}</DialogTitle>
            <DialogDescription>
              {row.customerName}, {row.phone}. {marking ? "Your reason is saved on the call in ServiceTitan." : "It will show as Callback needed again, for everyone."}
            </DialogDescription>
          </div>
          {marking ? (
            <div className="grid gap-1.5">
              <label htmlFor="done-note" className="text-small font-medium">
                Why is it done?
              </label>
              <Textarea
                id="done-note"
                autoFocus
                required
                rows={3}
                maxLength={NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Example: Spoke with them by text, no service needed"
                aria-invalid={!!error}
                aria-describedby={error ? "done-error" : undefined}
                className="text-base sm:text-small"
              />
              <p className="num text-right text-caption text-muted-foreground">
                {note.length}/{NOTE_MAX}
              </p>
            </div>
          ) : null}
          {error ? (
            <p id="done-error" role="alert" className="text-small text-alarm">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || (marking && noteProblem(note) !== null)}>
              {saving ? <RefreshCw className="animate-spin" aria-hidden /> : null}
              {saving ? "Saving…" : marking ? "Mark done" : "Put back"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
