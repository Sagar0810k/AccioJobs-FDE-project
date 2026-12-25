import { beforeEach, describe, expect, it, vi } from "vitest";

const getPool = vi.fn();
vi.mock("@/lib/db", () => ({ getPool: () => getPool() }));

const authorizeOpsRequest = vi.fn();
vi.mock("@/lib/ops-auth-db", () => ({
  authorizeOpsRequest: (...args: unknown[]) => authorizeOpsRequest(...args),
}));

const checkRateLimitSharedSafe = vi.fn();
const hashRateLimitKey = vi.fn((...args: unknown[]) => `key:${args.join("|")}`);
vi.mock("@/lib/security-rate-limit", () => ({
  checkRateLimitSharedSafe: (...args: unknown[]) => checkRateLimitSharedSafe(...args),
  hashRateLimitKey: (...args: unknown[]) => hashRateLimitKey(...args),
}));

const summarizeConversation = vi.fn();
vi.mock("@/lib/service/ai-summary", () => ({
  summarizeConversation: (...args: unknown[]) => summarizeConversation(...args),
}));

import { POST } from "./route";

function call(id = "conv-1", headers: Record<string, string> = { "x-ops-password": "pw" }) {
  return POST(new Request(`http://localhost/api/ops/conversations/${id}/summary`, { method: "POST", headers }), {
    params: { id },
  });
}

describe("POST /api/ops/conversations/[id]/summary", () => {
  beforeEach(() => {
    getPool.mockReset();
    authorizeOpsRequest.mockReset();
    checkRateLimitSharedSafe.mockReset();
    summarizeConversation.mockReset();
    getPool.mockReturnValue({ query: vi.fn() } as unknown);
    authorizeOpsRequest.mockResolvedValue({
      ok: true,
      actor: { id: null, username: "shared", displayName: "Shared", role: "legacy", kind: "shared" },
    });
    checkRateLimitSharedSafe.mockResolvedValue({ ok: true, remaining: 2, retryAfterMs: 0 });
  });

  it("returns 401 without auth", async () => {
    authorizeOpsRequest.mockResolvedValue({ ok: false });
    const res = await call();
    expect(res.status).toBe(401);
    expect(summarizeConversation).not.toHaveBeenCalled();
  });

  it("returns 404 when disabled (service reports not_found)", async () => {
    summarizeConversation.mockResolvedValue({ ok: false, error: "not_found" });
    const res = await call();
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toEqual({ ok: false, error: "not_found" });
  });

  it("returns the validated summary on success", async () => {
    const summary = {
      summary: "Customer wants a reschedule.",
      key_points: ["Preferred date: tomorrow"],
      next_step: "Confirm the date.",
    };
    summarizeConversation.mockResolvedValue({ ok: true, summary, model: "m" });
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, summary, model: "m" });
    const arg = summarizeConversation.mock.calls[0]![1] as { conversationId: string; now: Date };
    expect(arg.conversationId).toBe("conv-1");
    expect(arg.now).toBeInstanceOf(Date);
  });

  it("returns 503 when the LLM is unavailable", async () => {
    summarizeConversation.mockResolvedValue({ ok: false, error: "llm_unavailable" });
    const res = await call();
    expect(res.status).toBe(503);
  });

  it("returns 422 for invalid or unsafe model output", async () => {
    summarizeConversation.mockResolvedValue({ ok: false, error: "summary_unsafe" });
    const res = await call();
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe("summary_unsafe");
  });

  it("returns 404 for an empty id", async () => {
    const res = await call("   ");
    expect(res.status).toBe(404);
    expect(summarizeConversation).not.toHaveBeenCalled();
  });
});
