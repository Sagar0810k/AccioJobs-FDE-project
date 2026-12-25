import { describe, expect, it, vi } from "vitest";
import {
  checkRateLimitShared,
  checkRateLimitSharedSafe,
  hashRateLimitKey,
} from "./security-rate-limit";

describe("hashRateLimitKey", () => {
  it("returns a deterministic sha256 hex digest", () => {
    const a = hashRateLimitKey(["chat", "1.2.3.4", "tok"]);
    const b = hashRateLimitKey(["chat", "1.2.3.4", "tok"]);
    const c = hashRateLimitKey(["chat", "1.2.3.4", "other"]);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("never contains the raw key parts", () => {
    const key = hashRateLimitKey(["eval", "203.0.113.9", "secret-token"]);
    expect(key).not.toContain("203.0.113.9");
    expect(key).not.toContain("secret-token");
  });

  it("treats null and undefined parts as empty strings", () => {
    expect(hashRateLimitKey(["a", null, undefined])).toBe(hashRateLimitKey(["a", "", ""]));
  });
});

describe("checkRateLimitShared", () => {
  it("calls take_rate_limit and maps the row", async () => {
    const db = {
      query: vi.fn().mockResolvedValue({
        rows: [{ allowed: true, remaining: "4", retry_after_ms: "0" }],
      }),
    };
    const now = new Date("2026-12-25T10:00:00.000Z");
    const res = await checkRateLimitShared(db as unknown as import("pg").Pool, {
      key: "k1",
      limit: 5,
      windowMs: 60_000,
      now,
    });
    expect(res).toEqual({ ok: true, remaining: 4, retryAfterMs: 0 });
    const call = db.query.mock.calls[0]!;
    expect(String(call[0])).toContain("take_rate_limit");
    expect(call[1]).toEqual(["k1", 5, 60_000, now.toISOString()]);
  });

  it("clamps negative or non-numeric values and truncates inputs", async () => {
    const db = {
      query: vi.fn().mockResolvedValue({
        rows: [{ allowed: false, remaining: -3, retry_after_ms: "1500" }],
      }),
    };
    const res = await checkRateLimitShared(db as unknown as import("pg").Pool, {
      key: "k1",
      limit: 0.5,
      windowMs: 10,
    });
    expect(res).toEqual({ ok: false, remaining: 0, retryAfterMs: 1500 });
    const call = db.query.mock.calls[0]!;
    expect(call[1]).toEqual(["k1", 1, 1000, expect.any(String)]);
  });

  it("throws when the function returns no row", async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) };
    await expect(
      checkRateLimitShared(db as unknown as import("pg").Pool, { key: "k", limit: 1, windowMs: 1000 }),
    ).rejects.toThrow(/rate_limit_empty_result/);
  });
});

describe("checkRateLimitSharedSafe", () => {
  it("fails closed when the database errors", async () => {
    const db = { query: vi.fn().mockRejectedValue(new Error("db down")) };
    const res = await checkRateLimitSharedSafe(db as unknown as import("pg").Pool, {
      key: "k",
      limit: 10,
      windowMs: 60_000,
    });
    expect(res).toEqual({ ok: false, remaining: 0, retryAfterMs: 60_000, unavailable: true });
  });

  it("passes through successful results", async () => {
    const db = {
      query: vi.fn().mockResolvedValue({ rows: [{ allowed: true, remaining: 9, retry_after_ms: 0 }] }),
    };
    const res = await checkRateLimitSharedSafe(db as unknown as import("pg").Pool, {
      key: "k",
      limit: 10,
      windowMs: 60_000,
    });
    expect(res).toEqual({ ok: true, remaining: 9, retryAfterMs: 0 });
  });
});
