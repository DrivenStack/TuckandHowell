import { NextResponse, type NextRequest } from "next/server";
import { authConfig, SESSION_COOKIE } from "@/lib/auth/config";
import { readToken } from "@/lib/auth/crypto";
import { can, userFor, type AppUser } from "@/lib/auth/access";
import { parseAction, type Actor } from "@/lib/progress/actions";
import { getBoard, StorageError, storageKind, updateBoard } from "@/lib/progress/store";
import type { Board, ProgressView, ReviewView } from "@/lib/progress/types";

/**
 * GET  /api/progress            the board: approved work for Progress, everything for Review (progress.edit)
 * POST /api/progress {type,…}   one change (see lib/progress/actions.ts); answers with the new board
 *
 * Needs page.progress, progress.preview or page.review (the proxy checks this too); each change
 * needs its own permission.
 */
const NO_STORE = { "Cache-Control": "no-store" };

async function who(request: NextRequest): Promise<AppUser | null> {
  const user = await userFor(readToken(request.cookies.get(SESSION_COOKIE)?.value, authConfig().secret));
  return can(user, "page.progress", "progress.preview", "page.review") ? user : null;
}

function view(board: Board, user: AppUser): ProgressView | ReviewView {
  if (can(user, "progress.edit")) return { ...board, storage: storageKind() };
  return { jobs: board.jobs, asks: board.asks, finished: board.finished, gaps: board.gaps, checked: board.checked, feedback: board.feedback };
}

function failed(err: unknown) {
  const message = err instanceof StorageError ? err.message : "Could not load the progress board.";
  if (!(err instanceof StorageError)) console.error("[api/progress]", err instanceof Error ? err.message : err);
  return NextResponse.json({ error: message }, { status: 503, headers: NO_STORE });
}

export async function GET(request: NextRequest) {
  const user = await who(request);
  if (!user) return NextResponse.json({ error: "This login cannot see the progress board." }, { status: 403 });
  try {
    return NextResponse.json(view(await getBoard(), user), { headers: NO_STORE });
  } catch (err) {
    return failed(err);
  }
}

export async function POST(request: NextRequest) {
  const user = await who(request);
  if (!user) return NextResponse.json({ error: "This login cannot change the progress board." }, { status: 403 });
  const action = parseAction(await request.json().catch(() => null));
  if (!action) return NextResponse.json({ error: "That change was not understood." }, { status: 400 });
  const actor: Actor = { id: user.id, name: user.displayName, can: (p) => user.permissions.has(p) };
  try {
    const result = await updateBoard(action, actor);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409, headers: NO_STORE });
    return NextResponse.json(view(result.board, user), { headers: NO_STORE });
  } catch (err) {
    return failed(err);
  }
}
