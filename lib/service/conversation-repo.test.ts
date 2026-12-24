import { describe, expect, it, vi } from "vitest";
import { getConversationById, releaseConversationLease } from "./conversation-repo";

describe("conversation-repo safety guards", () => {
  it("treats malformed uuid (22P02) as conversation not found", async () => {
    const db = {
      query: vi.fn().mockRejectedValue(Object.assign(new Error("invalid input syntax for type uuid"), { code: "22P02" })),
    };
    const row = await getConversationById(db as unknown as import("pg").Pool, "not-a-uuid");
    expect(row).toBeNull();
  });

  it("rethrows non-uuid database errors", async () => {
    const db = {
      query: vi.fn().mockRejectedValue(Object.assign(new Error("boom"), { code: "08006" })),
    };
    await expect(getConversationById(db as unknown as import("pg").Pool, "id")).rejects.toThrow("boom");
  });

  it("releaseConversationLease is fenced by lockedUntil when provided", async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 0 }) };
    const released = await releaseConversationLease(db as unknown as import("pg").Pool, {
      conversationId: "conv-1",
      lockedUntil: "2026-12-24T10:01:30.000Z",
    });
    expect(released).toBe(false);
    expect(db.query).toHaveBeenCalledTimes(1);
    const [sql, params] = db.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("locked_until = $2::timestamptz");
    expect(params).toEqual(["conv-1", "2026-12-24T10:01:30.000Z"]);
  });

  it("releaseConversationLease returns true when the lease owner releases it", async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) };
    const released = await releaseConversationLease(db as unknown as import("pg").Pool, {
      conversationId: "conv-1",
      lockedUntil: "2026-12-24T10:01:30.000Z",
    });
    expect(released).toBe(true);
  });
});
