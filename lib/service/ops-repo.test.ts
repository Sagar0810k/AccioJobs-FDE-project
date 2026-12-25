import { describe, expect, it, vi } from "vitest";
import { getConversationDetail, getOpsMetrics, listConversationSummaries } from "./ops-repo";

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

describe("getOpsMetrics analytics", () => {
  it("computes rescue rate, handoff rate, outcomes, average resolution and 7-day daily counts", async () => {
    const query = vi.fn(async (sql: string, _params?: unknown[]) => {
      if (sql.includes("avg_resolution_seconds")) {
        return {
          rows: [
            {
              total_conversations: "10",
              contacted: "8",
              resolved: "4",
              rescued: "3",
              pending_handoff: "2",
              done: "4",
              handoff: "2",
              closed: "1",
              opted_out: "1",
              avg_resolution_seconds: "750",
            },
          ],
        };
      }
      if (sql.includes("from llm_usage")) {
        return { rows: [{ input_sum: "100", output_sum: "50", cost_sum: "0.0123" }] };
      }
      if (sql.includes("generate_series")) {
        return {
          rows: [
            { date: "2026-12-19", contacted: "2", resolved: "1", rescued: "1" },
            { date: "2026-12-25", contacted: "3", resolved: "2", rescued: "2" },
          ],
        };
      }
      return { rows: [] };
    });
    const metrics = await getOpsMetrics(
      { query } as unknown as import("pg").Pool,
      new Date("2026-12-25T10:00:00.000Z"),
    );

    expect(metrics.total_conversations).toBe(10);
    expect(metrics.rescue_rate).toBe(0.375);
    expect(metrics.handoff_rate).toBe(0.2);
    expect(metrics.avg_resolution_minutes).toBe(12.5);
    expect(metrics.outcomes).toEqual({ done: 4, handoff: 2, closed: 1, opted_out: 1, other: 2 });
    expect(metrics.daily).toEqual([
      { date: "2026-12-19", contacted: 2, resolved: 1, rescued: 1 },
      { date: "2026-12-25", contacted: 3, resolved: 2, rescued: 2 },
    ]);
    expect(metrics.token_total_sum).toBe(150);
    expect(metrics.llm_cost_usd_sum).toBeCloseTo(0.0123);

    const dailyCall = query.mock.calls.find((c) => String(c[0]).includes("generate_series"));
    expect(dailyCall?.[1]).toEqual(["2026-12-25"]);
  });

  it("handles zero conversations without dividing by zero", async () => {
    const query = vi.fn(async (sql: string, _params?: unknown[]) => {
      if (sql.includes("avg_resolution_seconds")) {
        return {
          rows: [
            {
              total_conversations: 0,
              contacted: 0,
              resolved: 0,
              rescued: 0,
              pending_handoff: 0,
              done: 0,
              handoff: 0,
              closed: 0,
              opted_out: 0,
              avg_resolution_seconds: null,
            },
          ],
        };
      }
      if (sql.includes("from llm_usage")) return { rows: [] };
      return { rows: [] };
    });
    const metrics = await getOpsMetrics({ query } as unknown as import("pg").Pool);
    expect(metrics.rescue_rate).toBe(0);
    expect(metrics.handoff_rate).toBe(0);
    expect(metrics.avg_resolution_minutes).toBeNull();
    expect(metrics.outcomes).toEqual({ done: 0, handoff: 0, closed: 0, opted_out: 0, other: 0 });
    expect(metrics.daily).toEqual([]);
  });
});
