import { beforeEach, describe, expect, it, vi } from "vitest";

const getEnv = vi.fn();
vi.mock("@/lib/env", () => ({ getEnv: () => getEnv() }));

const getPool = vi.fn();
vi.mock("@/lib/db", () => ({ getPool: () => getPool() }));

const checkRateLimitSharedSafe = vi.fn();
vi.mock("@/lib/security-rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security-rate-limit")>();
  return {
    ...actual,
    checkRateLimitSharedSafe: (...args: unknown[]) => checkRateLimitSharedSafe(...args),
  };
});

const startOrGetConversationForNdr = vi.fn();
vi.mock("@/lib/service/eval", () => ({
  startOrGetConversationForNdr: (...args: unknown[]) => startOrGetConversationForNdr(...args),
}));

import { POST } from "./route";

describe("POST /api/eval/conversations", () => {
  beforeEach(() => {
    getEnv.mockReset();
    getPool.mockReset();
    checkRateLimitSharedSafe.mockReset();
    startOrGetConversationForNdr.mockReset();
    getPool.mockReturnValue({ query: vi.fn() } as unknown);
    checkRateLimitSharedSafe.mockResolvedValue({ ok: true, remaining: 29, retryAfterMs: 0 });
  });

  it("returns 404 when eval hooks are disabled", async () => {
    getEnv.mockReturnValue({ ENABLE_EVAL_HOOKS: "false" });
    const res = await POST(
      new Request("http://localhost/api/eval/conversations", {
        method: "POST",
        body: JSON.stringify({ awb: "A1", tms_api_key: "secret-key" }),
      }),
    );
    const body = await res.json();
    expect(res.status).toBe(404);
    expect(body).toEqual({ ok: false, error: "not_found" });
    expect(startOrGetConversationForNdr).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid json/body", async () => {
    getEnv.mockReturnValue({ ENABLE_EVAL_HOOKS: "true" });
    const res = await POST(
      new Request("http://localhost/api/eval/conversations", { method: "POST", body: "{" }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 when required fields are missing", async () => {
    getEnv.mockReturnValue({ ENABLE_EVAL_HOOKS: "true" });
    const res = await POST(
      new Request("http://localhost/api/eval/conversations", {
        method: "POST",
        body: JSON.stringify({ awb: "A1" }),
      }),
    );
    expect(res.status).toBe(400);
    expect(startOrGetConversationForNdr).not.toHaveBeenCalled();
  });

  it("starts conversation and returns exact shape", async () => {
    getEnv.mockReturnValue({ ENABLE_EVAL_HOOKS: "true" });
    startOrGetConversationForNdr.mockResolvedValue({
      conversationId: "conv-123",
      chatUrl: "/c/tok-123",
      messages: [{ text: "Hi, please confirm delivery." }],
    });

    const res = await POST(
      new Request("http://localhost/api/eval/conversations", {
        method: "POST",
        body: JSON.stringify({ awb: "AWB123", tms_api_key: "secret-key" }),
      }),
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(startOrGetConversationForNdr).toHaveBeenCalledWith({ awb: "AWB123", tmsApiKey: "secret-key" });
    expect(body).toEqual({
      conversation_id: "conv-123",
      chat_url: "/c/tok-123",
      messages: [{ text: "Hi, please confirm delivery." }],
    });
    expect(JSON.stringify(body)).not.toContain("secret-key");
  });

  it("returns 404 when NDR is not found", async () => {
    getEnv.mockReturnValue({ ENABLE_EVAL_HOOKS: "true" });
    startOrGetConversationForNdr.mockRejectedValue(new Error("ndr_not_found"));

    const res = await POST(
      new Request("http://localhost/api/eval/conversations", {
        method: "POST",
        body: JSON.stringify({ awb: "AWB404", tms_api_key: "secret-key" }),
      }),
    );
    const body = await res.json();
    expect(res.status).toBe(404);
    expect(body).toEqual({ ok: false, error: "not_found" });
  });
});
