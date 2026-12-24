import { describe, expect, it, vi } from "vitest";
import { executeOutboxRow, classifyTmsError } from "./tms-executor";

function makeRow(overrides: Partial<import("./outbox").OutboxRow> = {}) {
  return {
    id: 1,
    tenant_id: "t1",
    ndr_id: "ndr1",
    awb: "AWB1",
    conversation_id: "c1",
    kind: "outcome" as const,
    action: "reattempt" as const,
    payload: { date: "2025-12-24", slot: "morning" },
    idempotency_key: "idem-1",
    status: "pending" as const,
    tries: 0,
    last_error: null,
    created_at: "2025-12-23T00:00:00Z",
    next_retry_at: null,
    claimed_at: null,
    last_attempt_at: null,
    claim_token: null,
    ...overrides,
  };
}

describe("classifyTmsError", () => {
  it("classifies timeout as retryable_unknown", () => {
    const err = Object.assign(new Error("TMS POST /x timed out after 8000ms"), { retryable: true });
    expect(classifyTmsError(err)).toEqual({ disposition: "retryable_unknown", reason: "timeout" });
  });

  it("classifies AbortError as retryable_unknown", () => {
    const err = new Error("aborted");
    err.name = "AbortError";
    expect(classifyTmsError(err)).toEqual({ disposition: "retryable_unknown", reason: "timeout" });
  });

  it("classifies TypeError network failure as retryable_unknown", () => {
    expect(classifyTmsError(new TypeError("fetch failed"))).toEqual({
      disposition: "retryable_unknown",
      reason: "network",
    });
  });

  it("classifies 429 as retryable_error", () => {
    expect(classifyTmsError(Object.assign(new Error("rate limited"), { status: 429, retryable: true }))).toEqual({
      disposition: "retryable_error",
      reason: "http_429",
    });
  });

  it("classifies 5xx as retryable_error", () => {
    expect(classifyTmsError(Object.assign(new Error("server"), { status: 503, retryable: true }))).toEqual({
      disposition: "retryable_error",
      reason: "http_5xx",
    });
  });

  it("classifies other 4xx as terminal_error", () => {
    expect(classifyTmsError(Object.assign(new Error("bad request"), { status: 400, retryable: false }))).toEqual({
      disposition: "terminal_error",
      reason: "http_4xx",
    });
    expect(classifyTmsError(Object.assign(new Error("conflict"), { status: 409, retryable: false }))).toEqual({
      disposition: "terminal_error",
      reason: "http_4xx",
    });
  });

  it("classifies unknown errors without status as retryable_unknown (fail safe)", () => {
    expect(classifyTmsError(new Error("weird"))).toEqual({ disposition: "retryable_unknown", reason: "unknown" });
  });
});

describe("executeOutboxRow", () => {
  it("calls reattempt with row idempotency key and payload fields", async () => {
    const client = { reattempt: vi.fn().mockResolvedValue({ ok: true }) } as unknown as import('@/lib/tms/client').TmsClient;
    const row = makeRow({ action: "reattempt", payload: { date: "2025-12-24", slot: "morning" }, idempotency_key: "k1" });
    const res = await executeOutboxRow(client, row);
    expect(res).toEqual({ ok: true });
    expect(client.reattempt).toHaveBeenCalledWith({
      awb: "AWB1",
      date: "2025-12-24",
      slot: "morning",
      idempotencyKey: "k1",
    });
  });

  it("calls address update with stored key", async () => {
    const client = { updateAddress: vi.fn().mockResolvedValue({ ok: true }) } as unknown as import('@/lib/tms/client').TmsClient;
    const row = makeRow({
      action: "address",
      payload: { line1: "L1", landmark: "LM", city: "Delhi", pincode: "110001" },
      idempotency_key: "k2",
    });
    const res = await executeOutboxRow(client, row);
    expect(res).toEqual({ ok: true });
    expect(client.updateAddress).toHaveBeenCalledWith({
      awb: "AWB1",
      line1: "L1",
      landmark: "LM",
      city: "Delhi",
      pincode: "110001",
      idempotencyKey: "k2",
    });
  });

  it("calls payment mode prepaid with stored key", async () => {
    const client = { setPaymentMode: vi.fn().mockResolvedValue({ ok: true }) } as unknown as import('@/lib/tms/client').TmsClient;
    const row = makeRow({ action: "prepaid", payload: { mode: "prepaid" }, idempotency_key: "k3" });
    await executeOutboxRow(client, row);
    expect(client.setPaymentMode).toHaveBeenCalledWith({ awb: "AWB1", mode: "prepaid", idempotencyKey: "k3" });
  });

  it("calls rto and opt_out with stored key", async () => {
    const rto = { markRto: vi.fn().mockResolvedValue({}) } as unknown as import('@/lib/tms/client').TmsClient;
    await executeOutboxRow(rto, makeRow({ action: "rto", payload: { reason: "customer_refused" }, idempotency_key: "k4" }));
    expect(rto.markRto).toHaveBeenCalledWith({ awb: "AWB1", reason: "customer_refused", idempotencyKey: "k4" });

    const opt = { optOut: vi.fn().mockResolvedValue({}) } as unknown as import('@/lib/tms/client').TmsClient;
    await executeOutboxRow(opt, makeRow({ kind: "opt_out", action: "opt_out", payload: {}, idempotency_key: "k5" }));
    expect(opt.optOut).toHaveBeenCalledWith({ awb: "AWB1", idempotencyKey: "k5" });
  });

  it("returns classified error on timeout (retryable_unknown)", async () => {
    const err = Object.assign(new Error("timed out after 8000ms"), { retryable: true });
    const client = { reattempt: vi.fn().mockRejectedValue(err) } as unknown as import('@/lib/tms/client').TmsClient;
    const res = await executeOutboxRow(client, makeRow());
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.disposition).toBe("retryable_unknown");
    expect(res.reason).toBe("timeout");
  });

  it("returns terminal_error on 4xx and does not throw", async () => {
    const err = Object.assign(new Error("bad"), { status: 400, retryable: false });
    const client = { reattempt: vi.fn().mockRejectedValue(err) } as unknown as import('@/lib/tms/client').TmsClient;
    const res = await executeOutboxRow(client, makeRow());
    expect(res).toEqual({ ok: false, disposition: "terminal_error", reason: "http_4xx" });
  });

  it("returns terminal decrypt_failed when encrypted payload cannot be decoded", async () => {
    const prev = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    try {
      const client = { reattempt: vi.fn() } as unknown as import('@/lib/tms/client').TmsClient;
      const res = await executeOutboxRow(client, makeRow({ payload: { __enc: "not-valid-ciphertext" } }));
      expect(res).toEqual({ ok: false, disposition: "terminal_error", reason: "decrypt_failed" });
      expect(client.reattempt).not.toHaveBeenCalled();
    } finally {
      if (prev === undefined) delete process.env.ENCRYPTION_KEY;
      else process.env.ENCRYPTION_KEY = prev;
    }
  });

  it("returns error when awb missing", async () => {
    const client = { reattempt: vi.fn() } as unknown as import('@/lib/tms/client').TmsClient;
    const res = await executeOutboxRow(client, makeRow({ awb: null }));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.disposition).toBe("terminal_error");
    expect(client.reattempt).not.toHaveBeenCalled();
  });
});

