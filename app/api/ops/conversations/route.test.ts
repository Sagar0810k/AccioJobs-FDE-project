import { beforeEach, describe, expect, it, vi } from "vitest";

const getEnv = vi.fn();
vi.mock("@/lib/env", () => ({ getEnv: () => getEnv() }));

const getPool = vi.fn();
vi.mock("@/lib/db", () => ({ getPool: () => getPool() }));

const listConversationSummaries = vi.fn();
vi.mock("@/lib/service/ops-repo", () => ({
  listConversationSummaries: (...args: unknown[]) => listConversationSummaries(...args),
  parseListLimit: (v: unknown) => {
    const n = typeof v === "string" ? Number(v) : NaN;
    return Number.isFinite(n) ? Math.max(1, Math.min(100, Math.trunc(n))) : 50;
  },
}));

import { GET } from "./route";

describe("GET /api/ops/conversations", () => {
  beforeEach(() => {
    getEnv.mockReset();
    getPool.mockReset();
    listConversationSummaries.mockReset();
    getEnv.mockReturnValue({ OPS_PASSWORD: "pw" });
    getPool.mockReturnValue({ query: vi.fn().mockResolvedValue({ rows: [] }) } as unknown);
  });

  it("returns 401 without auth", async () => {
    const res = await GET(new Request("http://localhost/api/ops/conversations"));
    expect(res.status).toBe(401);
    expect(listConversationSummaries).not.toHaveBeenCalled();
  });

  it("returns list when authorized", async () => {
    listConversationSummaries.mockResolvedValue({ items: [{ id: "c1", awb: "A1", state: "HANDOFF", mode: "human", last_message_at: null, contacted_at: null, resolved_at: null, handoff_reason: "tms_pending", reason_code: "COD_NOT_READY" }], next_cursor: null });
    const res = await GET(new Request("http://localhost/api/ops/conversations?state=HANDOFF&limit=10", { headers: { "x-ops-password": "pw" } }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.items[0].awb).toBe("A1");
    expect(body.next_cursor).toBeNull();
    expect(listConversationSummaries).toHaveBeenCalledWith(expect.anything(), { state: "HANDOFF", mode: null, limit: 10, cursor: null });
  });
});