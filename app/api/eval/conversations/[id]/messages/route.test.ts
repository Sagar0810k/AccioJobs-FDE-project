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

const handleEvalConversationMessage = vi.fn();
vi.mock("@/lib/service/eval", () => ({
  handleEvalConversationMessage: (...args: unknown[]) => handleEvalConversationMessage(...args),
}));

import { POST } from "./route";

describe("POST /api/eval/conversations/[id]/messages", () => {
  beforeEach(() => {
    getEnv.mockReset();
    getPool.mockReset();
    checkRateLimitSharedSafe.mockReset();
    handleEvalConversationMessage.mockReset();
    getPool.mockReturnValue({ query: vi.fn() } as unknown);
    checkRateLimitSharedSafe.mockResolvedValue({ ok: true, remaining: 59, retryAfterMs: 0 });
  });

  it("returns 404 when eval hooks are disabled", async () => {
    getEnv.mockReturnValue({ ENABLE_EVAL_HOOKS: "false" });
    const res = await POST(
      new Request("http://localhost/api/eval/conversations/conv-1/messages", {
        method: "POST",
        body: JSON.stringify({ text: "hello" }),
      }),
      { params: { id: "conv-1" } },
    );
    const body = await res.json();
    expect(res.status).toBe(404);
    expect(body).toEqual({ ok: false, error: "not_found" });
    expect(handleEvalConversationMessage).not.toHaveBeenCalled();
  });

  it("returns 400 for missing text", async () => {
    getEnv.mockReturnValue({ ENABLE_EVAL_HOOKS: "true" });
    const res = await POST(
      new Request("http://localhost/api/eval/conversations/conv-1/messages", {
        method: "POST",
        body: JSON.stringify({}),
      }),
      { params: { id: "conv-1" } },
    );
    expect(res.status).toBe(400);
    expect(handleEvalConversationMessage).not.toHaveBeenCalled();
  });

  it("returns agent replies in exact shape", async () => {
    getEnv.mockReturnValue({ ENABLE_EVAL_HOOKS: "true" });
    handleEvalConversationMessage.mockResolvedValue({
      ok: true,
      messages: [{ text: "Which day works for you?" }],
    });

    const res = await POST(
      new Request("http://localhost/api/eval/conversations/conv-1/messages", {
        method: "POST",
        body: JSON.stringify({ text: "tomorrow morning" }),
      }),
      { params: { id: "conv-1" } },
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(handleEvalConversationMessage).toHaveBeenCalledWith({
      conversationId: "conv-1",
      text: "tomorrow morning",
      clientId: null,
    });
    expect(body).toEqual({ messages: [{ text: "Which day works for you?" }] });
  });

  it("returns 404 when conversation is missing", async () => {
    getEnv.mockReturnValue({ ENABLE_EVAL_HOOKS: "true" });
    handleEvalConversationMessage.mockRejectedValue(new Error("conversation_not_found"));

    const res = await POST(
      new Request("http://localhost/api/eval/conversations/missing/messages", {
        method: "POST",
        body: JSON.stringify({ text: "hello" }),
      }),
      { params: { id: "missing" } },
    );
    const body = await res.json();
    expect(res.status).toBe(404);
    expect(body).toEqual({ ok: false, error: "not_found" });
  });
});
