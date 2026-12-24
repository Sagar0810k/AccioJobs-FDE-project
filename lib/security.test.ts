import { afterEach, describe, expect, it } from "vitest";
import { decryptJson, encryptJson, hmacSha256 } from "./security";

const ORIGINAL_KEY = process.env.ENCRYPTION_KEY;

afterEach(() => {
  if (ORIGINAL_KEY === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = ORIGINAL_KEY;
});

describe("security (fail-closed)", () => {
  it("throws when ENCRYPTION_KEY is missing", () => {
    delete process.env.ENCRYPTION_KEY;
    expect(() => hmacSha256("phone")).toThrow(/ENCRYPTION_KEY/);
    expect(() => encryptJson({ a: 1 })).toThrow(/ENCRYPTION_KEY/);
  });

  it("throws when ENCRYPTION_KEY is invalid length", () => {
    process.env.ENCRYPTION_KEY = "too-short";
    expect(() => hmacSha256("phone")).toThrow(/ENCRYPTION_KEY/);
    expect(() => encryptJson({ a: 1 })).toThrow(/ENCRYPTION_KEY/);
  });

  it("hmacSha256 returns deterministic hex for a valid key", () => {
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const a = hmacSha256("9999999999");
    const b = hmacSha256("9999999999");
    const c = hmacSha256("8888888888");
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("encryptJson returns base64 ciphertext and uses random IV", () => {
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const a = encryptJson({ name: "A", phone: "9999999999" });
    const b = encryptJson({ name: "A", phone: "9999999999" });
    expect(typeof a).toBe("string");
    expect(typeof b).toBe("string");
    expect((a as string).length).toBeGreaterThan(20);
    // Different IVs => different ciphertext.
    expect(a).not.toBe(b);
    // Valid base64
    expect(Buffer.from(a as string, "base64").toString("base64")).toBe(a);
  });

  it("decryptJson round-trips encrypted payload", () => {
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const payload = { apiKey: "secret-key", nested: { ok: true } };
    const enc = encryptJson(payload);
    expect(decryptJson(enc)).toEqual(payload);
  });
});
