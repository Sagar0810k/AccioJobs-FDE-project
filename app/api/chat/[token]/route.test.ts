import { beforeEach, describe, expect, it, vi } from "vitest";

const getPool = vi.fn();
vi.mock("@/lib/db", () => ({ getPool: () => getPool() }));

const getConversationByPublicToken = vi.fn();
const listMessages = vi.fn();
const getChatOrderSummary = vi.fn();
vi.mock("@/lib/service/conversation-repo", () => ({
  getConversationByPublicToken: (...args: unknown[]) => getConversationByPublicToken(...args),
  listMessages: (...args: unknown[]) => listMessages(...args),
  getChatOrderSummary: (...args: unknown[]) => getChatOrderSummary(...args),
}));

const handleInboundMessage = vi.fn();
vi.mock("@/lib/service/orchestrator", () => ({
  handleInboundMessage: (...args: unknown[]) => handleInboundMessage(...args),
}));

const checkRateLimitSharedSafe = vi.fn();
vi.mock("@/lib/security-rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security-rate-limit")>();
  return {
    ...actual,
    checkRateLimitSharedSafe: (...args: unknown[]) => checkRateLimitSharedSafe(...args),
  };
});

import { GET, POST } from "./route";

describe("/api/chat/[token]", () => {
  beforeEach(() => {
    getPool.mockReset();
    getConversationByPublicToken.mockReset();
    listMessages.mockReset();
    getChatOrderSummary.mockReset();
    handleInboundMessage.mockReset();
    checkRateLimitSharedSafe.mockReset();
    getPool.mockReturnValue({ query: vi.fn() } as unknown);
    getChatOrderSummary.mockResolvedValue(null);
    checkRateLimitSharedSafe.mockResolvedValue({ ok: true, remaining: 29, retryAfterMs: 0 });
  });

  it("GET returns 404 when conversation not found", async () => {
    getConversationByPublicToken.mockResolvedValue(null);
    const res = await GET(new Request("http://localhost/api/chat/tok"), { params: { token: "tok" } });
    expect(res.status).toBe(404);
  });

  it("GET returns conversation + messages + quick replies + order summary", async () => {
    getConversationByPublicToken.mockResolvedValue({
      id: "conv-1",
      state: "AWAIT_INTENT",
      language: "en",
      context: {},
      attempts: 1,
    });
    listMessages.mockResolvedValue([
      { id: 1, sender: "bot", body: "Hi", created_at: "2026-01-01T00:00:00.000Z", client_id: null },
      { id: 2, sender: "customer", body: "Yes", created_at: "2026-01-01T00:01:00.000Z", client_id: "c1" },
    ]);
    getChatOrderSummary.mockResolvedValue({
      brand: "Acme",
      awb: "AWB1",
      payment_mode: "COD",
      cod_amount: 499,
      attempts: 1,
      reason_code: "CUSTOMER_NOT_REACHABLE",
    });

    const res = await GET(new Request("http://localhost/api/chat/tok"), { params: { token: "tok" } });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      conversation_id: "conv-1",
      state: "AWAIT_INTENT",
      language: "en",
      messages: [
        { id: 1, sender: "bot", body: "Hi", created_at: "2026-01-01T00:00:00.000Z", client_id: null },
        { id: 2, sender: "customer", body: "Yes", created_at: "2026-01-01T00:01:00.000Z", client_id: "c1" },
      ],
      quick_replies: ["Reschedule tomorrow", "Reschedule day after tomorrow"],
      order_summary: {
        brand: "Acme",
        awb: "AWB1",
        payment_mode: "COD",
        cod_amount: 499,
        attempts: 1,
        reason_code: "CUSTOMER_NOT_REACHABLE",
      },
    });
    expect(listMessages).toHaveBeenCalledWith(expect.anything(), { conversationId: "conv-1", limit: 500 });
  });

  it("GET passes after_id for incremental polling and localizes quick replies", async () => {
    getConversationByPublicToken.mockResolvedValue({
      id: "conv-1",
      state: "AWAIT_CONFIRM",
      language: "hi",
      context: { actionType: "reattempt", date: "2026-12-26", slot: "morning" },
      attempts: 0,
    });
    listMessages.mockResolvedValue([]);

    const res = await GET(new Request("http://localhost/api/chat/tok?after_id=42"), { params: { token: "tok" } });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(listMessages).toHaveBeenCalledWith(expect.anything(), {
      conversationId: "conv-1",
      limit: 500,
      afterId: 42,
    });
    expect(body.quick_replies).toEqual(["हाँ, ठीक है", "नहीं, बदलें"]);
  });

  it("POST validates body", async () => {
    const res = await POST(new Request("http://localhost/api/chat/tok", { method: "POST", body: "{}" }), { params: { token: "tok" } });
    expect(res.status).toBe(400);
  });

  it("POST calls orchestrator with publicToken+clientId and returns replies", async () => {
    handleInboundMessage.mockResolvedValue({
      ok: true,
      conversationId: "conv-1",
      state: "AWAIT_CONFIRM",
      replies: ["Confirm?"],
    });

    const res = await POST(
      new Request("http://localhost/api/chat/tok", {
        method: "POST",
        headers: { "x-forwarded-for": "1.2.3.4" },
        body: JSON.stringify({ text: "tomorrow morning", client_id: "c1" }),
      }),
      { params: { token: "tok" } },
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(handleInboundMessage).toHaveBeenCalledTimes(1);
    const arg = handleInboundMessage.mock.calls[0]![0] as { publicToken: string; message: string; clientId: string | null; now: Date };
    expect(arg.publicToken).toBe("tok");
    expect(arg.message).toBe("tomorrow morning");
    expect(arg.clientId).toBe("c1");
    expect(arg.now).toBeInstanceOf(Date);
    expect(body).toEqual({
      conversation_id: "conv-1",
      state: "AWAIT_CONFIRM",
      replies: [{ text: "Confirm?" }],
    });
  });

  it("POST rate limit key hashes IP and token (no raw values stored)", async () => {
    handleInboundMessage.mockResolvedValue({ ok: true, conversationId: "conv-1", state: "AWAIT_INTENT", replies: [] });
    await POST(
      new Request("http://localhost/api/chat/tok-secret", {
        method: "POST",
        headers: { "x-forwarded-for": "203.0.113.9" },
        body: JSON.stringify({ text: "hi" }),
      }),
      { params: { token: "tok-secret" } },
    );
    expect(checkRateLimitSharedSafe).toHaveBeenCalledTimes(1);
    const input = checkRateLimitSharedSafe.mock.calls[0]![1] as { key: string; limit: number; windowMs: number };
    expect(input.key).toMatch(/^[a-f0-9]{64}$/);
    expect(input.key).not.toContain("tok-secret");
    expect(input.key).not.toContain("203.0.113.9");
    expect(input.limit).toBe(30);
    expect(input.windowMs).toBe(60_000);
  });

  it("POST returns 429 with retry-after when rate limited", async () => {
    checkRateLimitSharedSafe.mockResolvedValue({ ok: false, remaining: 0, retryAfterMs: 1500 });
    const res = await POST(
      new Request("http://localhost/api/chat/tok", { method: "POST", body: JSON.stringify({ text: "hi" }) }),
      { params: { token: "tok" } },
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("2");
    expect(handleInboundMessage).not.toHaveBeenCalled();
  });

  it("POST fails closed with 503 when shared limiter is unavailable", async () => {
    checkRateLimitSharedSafe.mockResolvedValue({ ok: false, remaining: 0, retryAfterMs: 60_000, unavailable: true });
    const res = await POST(
      new Request("http://localhost/api/chat/tok", { method: "POST", body: JSON.stringify({ text: "hi" }) }),
      { params: { token: "tok" } },
    );
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBe("rate_limit_unavailable");
    expect(handleInboundMessage).not.toHaveBeenCalled();
  });

  it("POST returns 404 when orchestrator cannot find conversation", async () => {
    handleInboundMessage.mockResolvedValue({ ok: false, error: "conversation_not_found", replies: [] });
    const res = await POST(
      new Request("http://localhost/api/chat/missing", { method: "POST", body: JSON.stringify({ text: "hi" }) }),
      { params: { token: "missing" } },
    );
    expect(res.status).toBe(404);
  });
});
