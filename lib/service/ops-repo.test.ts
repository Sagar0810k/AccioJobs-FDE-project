import { describe, expect, it, vi } from "vitest";
import { getConversationDetail, listConversationSummaries } from "./ops-repo";

describe("ops-repo safety and list mapping", () => {
  it("treats malformed uuid conversation ids as not found", async () => {
    const db = {
      query: vi.fn().mockRejectedValue(Object.assign(new Error("invalid input syntax for type uuid"), { code: "22P02" })),
    };
    const detail = await getConversationDetail(db as unknown as import("pg").Pool, "not-a-uuid");
    expect(detail).toBeNull();
  });

  it("returns brand and language on queue summaries", async () => {
    const row = {
      id: "conv-1",
      awb: "AWB1",
      brand: "Acme",
      language: "hi",
      state: "HANDOFF",
      mode: "bot",
      contacted_at: null,
      resolved_at: null,
      handoff_reason: "tms_pending",
      reason_code: "CUSTOMER_UNREACHABLE",
      last_message_at: null,
    };
    const db = { query: vi.fn().mockResolvedValue({ rows: [row] }) };
    const result = await listConversationSummaries(db as unknown as import("pg").Pool, { limit: 10 });
    expect(result.items).toEqual([row]);
    const sql = String(db.query.mock.calls[0]?.[0] ?? "");
    expect(sql).toContain("s.brand");
    expect(sql).toContain("c.language");
  });
});
