import { beforeEach, describe, expect, it, vi } from "vitest";

const getPool = vi.fn();
vi.mock("@/lib/db", () => ({ getPool: () => getPool() }));

const getConversationByPublicToken = vi.fn();
const listMessages = vi.fn();
vi.mock("@/lib/service/conversation-repo", () => ({
  getConversationByPublicToken: (...args: unknown[]) => getConversationByPublicToken(...args),
  listMessages: (...args: unknown[]) => listMessages(...args),
}));

const handleInboundMessage = vi.fn();
vi.mock("@/lib/service/orchestrator", () => ({
  handleInboundMessage: (...args: unknown[]) => handleInboundMessage(...args),
}));

import { GET, POST } from "./route";

describe("/api/chat/[token]", () => {
  beforeEach(() => {
    getPool.mockReset();
    getConversationByPublicToken.mockReset();
    listMessages.mockReset();
    handleInboundMessage.mockReset();
    getPool.mockReturnValue({} as unknown);
  });

  it("GET returns 404 when conversation not found", async () => {
    getConversationByPublicToken.mockResolvedValue(null);
    const res = await GET(new Request("http://localhost/api/chat/tok"), { params: { token: "tok" } });
    expect(res.status).toBe(404);
  });

  it("GET returns conversation + messages shape", async () => {
    getConversationByPublicToken.mockResolvedValue({ id: "conv-1", state: "AWAIT_INTENT", language: "en" });
    listMessages.mockResolvedValue([
      { id: 1, sender: "bot", body: "Hi", created_at: "2026-01-01T00:00:00.000Z" },
      { id: 2, sender: "customer", body: "Yes", created_at: "2026-01-01T00:01:00.000Z" },
    ]);

    const res = await GET(new Request("http://localhost/api/chat/tok"), { params: { token: "tok" } });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      conversation_id: "conv-1",
      state: "AWAIT_INTENT",
      language: "en",
      messages: [
        { id: 1, sender: "bot", body: "Hi", created_at: "2026-01-01T00:00:00.000Z" },
        { id: 2, sender: "customer", body: "Yes", created_at: "2026-01-01T00:01:00.000Z" },
      ],
    });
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

  it("POST returns 404 when orchestrator cannot find conversation", async () => {
    handleInboundMessage.mockResolvedValue({ ok: false, error: "conversation_not_found", replies: [] });
    const res = await POST(
      new Request("http://localhost/api/chat/missing", { method: "POST", body: JSON.stringify({ text: "hi" }) }),
      { params: { token: "missing" } },
    );
    expect(res.status).toBe(404);
  });
});