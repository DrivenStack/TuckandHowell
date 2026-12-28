/**
 * Supabase, over its REST API (PostgREST). Server only: the secret key never reaches the browser.
 *
 * Settings (.env locally, Environment Variables on Vercel):
 *   SUPABASE_URL          https://<project id>.supabase.co   (also read: project_url)
 *   SUPABASE_SECRET_KEY   the secret / service_role key      (also read: supabase_secret, SUPABASE_SERVICE_ROLE_KEY)
 *
 * Every table has row level security on with no policies, so only this secret key can read or write.
 * Without these settings the app falls back to the logins in .env and keeps Progress in memory.
 */
const env = (...names: string[]) =>
  names.map((n) => (process.env[n] ?? process.env[n.toLowerCase()] ?? "").trim().replace(/^["']|["']$/g, "")).find(Boolean) ?? "";

/** The API address. A dashboard link (supabase.com/dashboard/project/<id>) is turned into it too. */
export function supabaseUrl(raw: string): string {
  const fromDashboard = raw.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (fromDashboard) return `https://${fromDashboard[1].toLowerCase()}.supabase.co`;
  return raw.replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
}

function config() {
  const url = env("SUPABASE_URL", "project_url");
  const key = env("SUPABASE_SECRET_KEY", "supabase_secret", "SUPABASE_SERVICE_ROLE_KEY");
  return url && key ? { url: supabaseUrl(url), key } : null;
}

export const dbEnabled = () => config() !== null;

export class DbError extends Error {
  constructor(
    message: string,
    readonly status = 503,
  ) {
    super(message);
  }
}

type Query = Record<string, string | number | undefined>;

/**
 * One REST call: db("GET", "app_users", { select: "*", username: "eq.lindsey" }).
 * Filters use PostgREST syntax (eq., in.(), is.null). Returns the rows (or [] when none).
 */
export async function db<T = unknown>(method: "GET" | "POST" | "PATCH" | "DELETE", table: string, query: Query = {}, body?: unknown, prefer?: string): Promise<T> {
  const cfg = config();
  if (!cfg) throw new DbError("The database is not set up.");
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined) q.set(k, String(v));
  const headers: Record<string, string> = { apikey: cfg.key, "Content-Type": "application/json", Accept: "application/json" };
  // Older service_role keys are JWTs and go in Authorization too; new sb_secret_ keys only in apikey
  if (cfg.key.startsWith("eyJ")) headers.Authorization = `Bearer ${cfg.key}`;
  if (prefer) headers.Prefer = prefer;
  else if (method !== "GET") headers.Prefer = "return=minimal";

  let res: Response;
  try {
    res = await fetch(`${cfg.url}/rest/v1/${table}${q.size ? `?${q}` : ""}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new DbError("Could not reach the database.");
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error(`[db] ${method} ${table} ${res.status}`, detail.slice(0, 300));
    throw new DbError(res.status === 401 || res.status === 403 ? "The database refused the key." : "The database could not save that.");
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : []) as T;
}

/** Postgres "in" list for PostgREST: in.("a","b") */
export const inList = (ids: string[]) => `in.(${ids.map((i) => `"${i.replace(/"/g, "")}"`).join(",")})`;
