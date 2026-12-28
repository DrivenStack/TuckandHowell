/**
 * Logins in Supabase (app_users). Reads the Supabase settings from .env.
 *
 *   node scripts/users.mjs import                                  copy the logins in .env into Supabase (once)
 *   node scripts/users.mjs add <username> <role> ["Display name"]   a new login; prints its password once
 *   node scripts/users.mjs password <username>                     a new password for a login; prints it once
 *   node scripts/users.mjs list                                     everyone, with their role
 *
 * Roles are the keys in the roles table: superadmin, admin, team (or one you add).
 * Only the scrypt hash is stored (same format as src/lib/auth/crypto.ts), never the password.
 * To switch a login off, set is_active to false in the Supabase Table Editor (takes effect within a minute).
 */
import { randomBytes, randomInt, scryptSync } from "node:crypto";
import fs from "node:fs";

const env = Object.fromEntries(
  (fs.existsSync(".env") ? fs.readFileSync(".env", "utf8") : "")
    .split(/\r?\n/)
    .filter((l) => /^[A-Za-z_]\w*=/.test(l))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")];
    }),
);
const pick = (...names) => names.map((n) => process.env[n] || env[n] || env[n.toLowerCase()] || "").find(Boolean) || "";
const rawUrl = pick("SUPABASE_URL", "project_url");
const key = pick("SUPABASE_SECRET_KEY", "supabase_secret", "SUPABASE_SERVICE_ROLE_KEY");
const dash = rawUrl.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
const url = dash ? `https://${dash[1].toLowerCase()}.supabase.co` : rawUrl.replace(/\/+$/, "");
if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SECRET_KEY in .env first.");
  process.exit(1);
}

async function api(method, path, body, prefer = "return=representation") {
  const headers = { apikey: key, "Content-Type": "application/json", Prefer: prefer };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${url}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : [];
}

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const newPassword = () => `${group()}-${group()}-${group()}`;
const hash = (password) => {
  const salt = randomBytes(16);
  return `scrypt:${salt.toString("base64url")}:${scryptSync(password.normalize("NFKC"), salt, 64).toString("base64url")}`;
};
const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const [cmd, a, b, c] = process.argv.slice(2);

if (cmd === "import") {
  const logins = [
    ["app_superadmin", "superadmin", "Super Admin"],
    ["app_login", "admin", null],
    ["app_team", "team", "DrivenStack"],
  ]
    .map(([k, role, name]) => ({ username: (env[`${k}_username`] || "").toLowerCase(), password_hash: env[`${k}_password_hash`] || "", role_key: role, name }))
    .filter((l) => l.username && l.password_hash)
    .map((l) => ({ username: l.username, password_hash: l.password_hash, role_key: l.role_key, display_name: l.name ?? title(l.username) }));
  if (!logins.length) throw new Error("No logins found in .env");
  // Existing users are left as they are (their name or role may have been changed in Supabase)
  const rows = await api("POST", "app_users?on_conflict=username", logins, "resolution=ignore-duplicates,return=representation");
  console.log(`Copied ${rows.length} new login(s) into Supabase; ${logins.length - rows.length} were already there.`);
  for (const l of logins) console.log(`  ${l.username} (${l.role_key})`);
} else if (cmd === "add") {
  if (!a || !b) throw new Error('Usage: node scripts/users.mjs add <username> <role> ["Display name"]');
  const password = newPassword();
  await api("POST", "app_users", { username: a.toLowerCase(), role_key: b, display_name: c || title(a), password_hash: hash(password) });
  console.log(`Login added. Username: ${a.toLowerCase()}  Password: ${password}  Role: ${b}`);
} else if (cmd === "password") {
  if (!a) throw new Error("Usage: node scripts/users.mjs password <username>");
  const password = newPassword();
  const rows = await api("PATCH", `app_users?username=eq.${encodeURIComponent(a.toLowerCase())}`, { password_hash: hash(password), updated_at: new Date().toISOString() });
  if (!rows.length) throw new Error(`No login called ${a}`);
  console.log(`New password for ${a.toLowerCase()}: ${password}`);
} else if (cmd === "list") {
  const rows = await api("GET", "app_users?select=username,display_name,role_key,is_active,last_login_at&order=username");
  for (const r of rows) console.log(`${r.username.padEnd(16)} ${r.role_key.padEnd(11)} ${r.is_active ? "active" : "OFF   "} ${r.display_name}${r.last_login_at ? `  (last sign-in ${r.last_login_at.slice(0, 10)})` : ""}`);
} else {
  console.error("Commands: import | add <username> <role> [name] | password <username> | list");
  process.exit(1);
}
