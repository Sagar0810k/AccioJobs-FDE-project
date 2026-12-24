import { describe, expect, it, vi } from "vitest";
import { actionToOutbox } from "@/lib/agent/engine";
import {
  agentActionToTmsIntent,
  buildOutboxIdempotencyKey,
  canonicalJson,
  claimOutboxRowById,
  markOutboxDone,
  markOutboxFailedTerminal,
  markOutboxRetry,
  nextOutboxRetryAt,
} from "./outbox";

describe("canonicalJson", () => {
  it("sorts object keys deterministically", () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(canonicalJson({ a: 2, b: 1 })).toBe('{"a":2,"b":1}');
  });

  it("canonicalizes nested objects and arrays", () => {
    expect(canonicalJson({ z: [{ b: 2, a: 1 }], a: true })).toBe('{"a":true,"z":[{"a":1,"b":2}]}');
  });

  it("handles primitives and null", () => {
    expect(canonicalJson(null)).toBe("null");
    expect(canonicalJson("x")).toBe('"x"');
    expect(canonicalJson(3)).toBe("3");
  });
});

describe("buildOutboxIdempotencyKey", () => {
  it("is deterministic for same input", () => {
    const a = buildOutboxIdempotencyKey({
      tenantId: "t1",
      ndrId: "n1",
      action: "reattempt",
      payload: { date: "2025-12-24", slot: "morning" },
    });
    const b = buildOutboxIdempotencyKey({
      tenantId: "t1",
      ndrId: "n1",
      action: "reattempt",
      payload: { slot: "morning", date: "2025-12-24" },
    });
    expect(a).toBe(b);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
  });

  it("changes when tenant/ndr/action/payload differs", () => {
    const base = {
      tenantId: "t1",
      ndrId: "n1",
      action: "reattempt" as const,
      payload: { date: "2025-12-24", slot: "morning" },
    };
    const baseKey = buildOutboxIdempotencyKey(base);
    expect(buildOutboxIdempotencyKey({ ...base, tenantId: "t2" })).not.toBe(baseKey);
    expect(buildOutboxIdempotencyKey({ ...base, ndrId: "n2" })).not.toBe(baseKey);
    expect(buildOutboxIdempotencyKey({ ...base, action: "rto" })).not.toBe(baseKey);
    expect(buildOutboxIdempotencyKey({ ...base, payload: { date: "2025-12-25", slot: "morning" } })).not.toBe(
      baseKey,
    );
  });
});

describe("agentActionToTmsIntent", () => {
  it("maps reattempt action using actionToOutbox", () => {
    const action = { kind: "reattempt" as const, date: "2025-12-24", slot: "morning" as const };
    expect(actionToOutbox(action)).toEqual({ kind: "outcome", action: "reattempt" });
    expect(agentActionToTmsIntent(action, { awb: "AWB1", city: "Delhi" })).toEqual({
      kind: "outcome",
      action: "reattempt",
      payload: { date: "2025-12-24", slot: "morning" },
    });
  });

  it("maps address_update action and includes required TMS fields", () => {
    const action = {
      kind: "address_update" as const,
      line1: "L1",
      landmark: "LM",
      pincode: "110001",
    };
    expect(agentActionToTmsIntent(action, { awb: "AWB1", city: "Delhi" })).toEqual({
      kind: "outcome",
      action: "address",
      payload: { line1: "L1", landmark: "LM", city: "Delhi", pincode: "110001" },
    });
  });

  it("maps payment_mode prepaid", () => {
    const action = { kind: "payment_mode" as const, mode: "prepaid" as const };
    expect(agentActionToTmsIntent(action, { awb: "AWB1" })).toEqual({
      kind: "outcome",
      action: "prepaid",
      payload: { mode: "prepaid" },
    });
  });

  it("maps rto and opt_out", () => {
    expect(agentActionToTmsIntent({ kind: "rto", reason: "customer_refused" }, { awb: "AWB1" })).toEqual({
      kind: "outcome",
      action: "rto",
      payload: { reason: "customer_refused" },
    });
    expect(agentActionToTmsIntent({ kind: "opt_out" }, { awb: "AWB1" })).toEqual({
      kind: "opt_out",
      action: "opt_out",
      payload: {},
    });
  });

  it("returns null for handoff actions (no TMS write)", () => {
    expect(agentActionToTmsIntent({ kind: "handoff", reason: "x" }, { awb: "AWB1" })).toBeNull();
  });
});

describe("nextOutboxRetryAt", () => {
  it("is deterministic and backs off exponentially with cap", () => {
    const now = new Date("2025-12-23T10:00:00.000Z");
    expect(nextOutboxRetryAt(1, now).toISOString()).toBe("2025-12-23T10:00:01.000Z");
    expect(nextOutboxRetryAt(2, now).toISOString()).toBe("2025-12-23T10:00:02.000Z");
    expect(nextOutboxRetryAt(3, now).toISOString()).toBe("2025-12-23T10:00:04.000Z");
    // exp capped at 8 => 256s, also under 5min max
    expect(nextOutboxRetryAt(99, now).toISOString()).toBe("2025-12-23T10:04:16.000Z");
  });
});

describe("claimOutboxRowById and fenced status updates", () => {
  const now = new Date("2026-12-24T10:00:00Z");

  it("claims a single pending row with processing status and tries increment", async () => {
    const fakeRow = { id: 7, status: "processing", tries: 2 };
    const db = { query: vi.fn().mockResolvedValue({ rows: [fakeRow], rowCount: 1 }) };
    const claimed = await claimOutboxRowById(db as unknown as import("pg").Pool, { id: 7, now });
    expect(claimed).toMatchObject({ id: 7, tries: 2, status: "processing" });
    expect(claimed?.claim_token).toBeTruthy();
    const [sql, params] = db.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("status = 'pending'");
    expect(sql).toContain("next_retry_at is null or next_retry_at <= $2::timestamptz");
    expect(params[0]).toBe(7);
    expect(params[1]).toBe(now.toISOString());
    expect(params[2]).toBe(claimed?.claim_token);
  });

  it("returns null when row is already claimed or not due", async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }) };
    await expect(claimOutboxRowById(db as unknown as import("pg").Pool, { id: 7, now })).resolves.toBeNull();
  });

  it("mark helpers return false when the claim token is stale (0 rows updated)", async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 0 }) };
    await expect(markOutboxDone(db as unknown as import("pg").Pool, { id: 7, claimToken: "old" })).resolves.toBe(false);
    await expect(markOutboxRetry(db as unknown as import("pg").Pool, { id: 7, claimToken: "old", error: "x" })).resolves.toBe(false);
    await expect(markOutboxFailedTerminal(db as unknown as import("pg").Pool, { id: 7, claimToken: "old", error: "x" })).resolves.toBe(false);
    for (const call of db.query.mock.calls) {
      expect(call[0]).toContain("claim_token");
    }
  });

  it("mark helpers return true when the claim owner updates the row", async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) };
    await expect(markOutboxDone(db as unknown as import("pg").Pool, { id: 7, claimToken: "mine" })).resolves.toBe(true);
    await expect(markOutboxRetry(db as unknown as import("pg").Pool, { id: 7, claimToken: "mine", error: "x" })).resolves.toBe(true);
    await expect(markOutboxFailedTerminal(db as unknown as import("pg").Pool, { id: 7, claimToken: "mine", error: "x" })).resolves.toBe(true);
  });
});
