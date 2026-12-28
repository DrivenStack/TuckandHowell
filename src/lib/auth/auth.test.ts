import { describe, expect, it } from "vitest";
import { createToken, hashPassword, readToken, verifyPassword } from "./crypto";
import { safeNext } from "./config";

describe("passwords", () => {
  it("checks a password against its hash", () => {
    const h = hashPassword("Kx7m-Pq4R-t9wZ");
    expect(h.startsWith("scrypt:")).toBe(true);
    expect(verifyPassword("Kx7m-Pq4R-t9wZ", h)).toBe(true);
    expect(verifyPassword("kx7m-pq4r-t9wz", h)).toBe(false);
    expect(verifyPassword("anything", "not a hash")).toBe(false);
  });
});

describe("session tokens", () => {
  const secret = "test-secret";
  const now = Date.now();

  it("reads back a valid session", () => {
    expect(readToken(createToken({ u: "lindsey", exp: now + 60_000 }, secret), secret, now)?.u).toBe("lindsey");
  });

  it("keeps the role, and treats sessions without one as Admin", () => {
    expect(readToken(createToken({ u: "superadmin", r: "superadmin", exp: now + 60_000 }, secret), secret, now)?.r).toBe("superadmin");
    expect(readToken(createToken({ u: "drivenstack", r: "team", exp: now + 60_000 }, secret), secret, now)?.r).toBe("team");
    expect(readToken(createToken({ u: "lindsey", exp: now + 60_000 }, secret), secret, now)?.r).toBe("admin");
  });

  it("refuses expired, tampered or wrongly signed tokens", () => {
    expect(readToken(createToken({ u: "lindsey", exp: now - 1 }, secret), secret, now)).toBeNull();
    const [, sig] = createToken({ u: "lindsey", exp: now + 60_000 }, secret).split(".");
    const forged = `${Buffer.from(JSON.stringify({ u: "lindsey", exp: now + 9e9 })).toString("base64url")}.${sig}`;
    expect(readToken(forged, secret, now)).toBeNull();
    expect(readToken(createToken({ u: "lindsey", exp: now + 60_000 }, "other"), secret, now)).toBeNull();
    expect(readToken(undefined, secret, now)).toBeNull();
    expect(readToken("garbage", secret, now)).toBeNull();
  });
});

describe("where to go after signing in", () => {
  it("only allows paths on this site", () => {
    expect(safeNext("/callbacks?x=1")).toBe("/callbacks?x=1");
    expect(safeNext("https://evil.example")).toBe("/callbacks");
    expect(safeNext("//evil.example")).toBe("/callbacks");
    expect(safeNext("/\\evil.example")).toBe("/callbacks");
    expect(safeNext("/login")).toBe("/callbacks");
    expect(safeNext(null)).toBe("/callbacks");
  });
});
