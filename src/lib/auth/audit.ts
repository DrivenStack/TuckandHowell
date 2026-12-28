/**
 * "Who changed what" in Supabase (audit_log). Server only. Never blocks the change itself.
 */
import { db, dbEnabled } from "@/lib/db/supabase";
import type { AppUser } from "./access";

export async function audit(user: AppUser | null, action: string, target?: string, targetId?: string | null, details?: unknown) {
  if (!dbEnabled()) return;
  try {
    await db("POST", "audit_log", {}, { user_id: user?.id ?? null, action, target: target ?? null, target_id: targetId ?? null, details: details ?? null });
  } catch {
    /* logged by db(); the change already happened */
  }
}
