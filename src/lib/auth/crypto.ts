/**
 * Password hashes and signed session tokens. Server only (Node crypto).
 *
 * Passwords are never stored: .env holds a scrypt hash ("scrypt:<salt>:<hash>", no "$": Next.js would expand it in .env).
 * A session is "<payload>.<signature>": the payload says who is signed in and until when,
 * signed with HMAC-SHA256 so it cannot be forged or extended without the secret.
 */
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const KEY_LEN = 64;

export function hashPassword(password: string, salt = randomBytes(16)): string {
  const hash = scryptSync(password.normalize("NFKC"), salt, KEY_LEN);
  return `scrypt:${salt.toString("base64url")}:${hash.toString("base64url")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltB64, hashB64] = stored.split(":");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64url");
  const actual = scryptSync(password.normalize("NFKC"), Buffer.from(saltB64, "base64url"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Compare two strings without leaking where they differ */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export interface Session {
  /** Username */
  u: string;
  /** Role key (roles.key); sessions made before roles existed have none and are Admin.
   *  Only a hint: access is checked against the current role in the database on every request. */
  r?: string;
  /** Expires at (ms) */
  exp: number;
}

const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("base64url");

export function createToken(session: Session, secret: string): string {
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

/** The session in a token, or null when it is forged, malformed or expired */
export function readToken(token: string | undefined, secret: string, now = Date.now()): Session | null {
  if (!token || !secret) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !safeEqual(sig, sign(payload, secret))) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, "base64url").toString()) as Session;
    return typeof s.u === "string" && typeof s.exp === "number" && s.exp > now ? { u: s.u, exp: s.exp, r: typeof s.r === "string" && /^[a-z][a-z0-9_-]{0,31}$/.test(s.r) ? s.r : "admin" } : null;
  } catch {
    return null;
  }
}
