import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";

const getEnv = vi.fn();
vi.mock("@/lib/env", () => ({ getEnv: () => getEnv() }));

const loadLlmConfigFromEnv = vi.fn();
vi.mock("@/lib/llm/client", () => ({
  loadLlmConfigFromEnv: () => loadLlmConfigFromEnv(),
}));

const summarizeConversationWithLlm = vi.fn();
vi.mock("@/lib/llm/summary", () => ({
  summarizeConversationWithLlm: (...args: unknown[]) => summarizeConversationWithLlm(...args),
}));

const logLlmUsage = vi.fn();
vi.mock("@/lib/llm/usage", () => ({
  logLlmUsage: (...args: unknown[]) => logLlmUsage(...args),
}));

const getConversationDetail = vi.fn();
vi.mock("./ops-repo", () => ({
  getConversationDetail: (...args: unknown[]) => getConversationDetail(...args),
}));

const appendEvent = vi.fn();
vi.mock("./conversation-repo", () => ({
  appendEvent: (...args: unknown[]) => appendEvent(...args),
}));

import { summarizeConversation } from "./ai-summary";

const db = { query: vi.fn() } as unknown as Pick<Pool, "query">;
const NOW = new Date("2026-12-25T10:00:00.000Z");
const CONFIG = { baseUrl: "https://llm.example.com", apiKey: "k", model: "m" };

const DETAIL = {
  conversation: {
    id: "conv-1",
    public_token: "tok",
    tenant_id: "tenant-1",
    awb: "AWB1",
    ndr_id: "ndr-1",
    language: "en",
    state: "HANDOFF",
    mode: "bot",
    context: {},
    attempts: 1,
    handoff_reason: "customer_requested",
    reminded_at: null,
    last_inbound_at: null,
    contacted_at: null,
    resolved_at: null,
    locked_until: null,
  },
  shipment: {
    awb: "AWB1",
    ndr_id: "ndr-1",
    brand: "Acme",
    reason_code: "CUSTOMER_NOT_REACHABLE",
    attempt_no: 1,
    payment_mode: "COD",
    cod_amount: 499,
    city: "Pune",
    pincode: "411001",
    attempted_at: null,
  },
  messages: [
    { id: 1, sender: "customer", body: "Call 9876543210 to reschedule", created_at: "2026-12-25T09:00:00.000Z", meta: null },
    { id: 2, sender: "bot", body: "Which date works?", created_at: "2026-12-25T09:01:00.000Z", meta: null },
  ],
  events: [],
};

describe("summarizeConversation service", () => {
  beforeEach(() => {
    getEnv.mockReset();
    loadLlmConfigFromEnv.mockReset();
    summarizeConversationWithLlm.mockReset();
    logLlmUsage.mockReset();
    getConversationDetail.mockReset();
    appendEvent.mockReset();
    getEnv.mockReturnValue({ ENABLE_AI_SUMMARY: "true" });
    loadLlmConfigFromEnv.mockReturnValue(CONFIG);
    getConversationDetail.mockResolvedValue(DETAIL);
    logLlmUsage.mockResolvedValue(undefined);
    appendEvent.mockResolvedValue(undefined);
  });

  it("is disabled by default and returns not_found without touching the DB", async () => {
    getEnv.mockReturnValue({ ENABLE_AI_SUMMARY: "false" });
    const res = await summarizeConversation(db, { conversationId: "conv-1", now: NOW });
    expect(res).toEqual({ ok: false, error: "not_found" });
    expect(getConversationDetail).not.toHaveBeenCalled();
    expect(summarizeConversationWithLlm).not.toHaveBeenCalled();
  });

  it("returns not_found when the conversation does not exist", async () => {
    getConversationDetail.mockResolvedValue(null);
    const res = await summarizeConversation(db, { conversationId: "missing", now: NOW });
    expect(res).toEqual({ ok: false, error: "not_found" });
    expect(summarizeConversationWithLlm).not.toHaveBeenCalled();
  });

  it("returns llm_unavailable when no LLM is configured", async () => {
    loadLlmConfigFromEnv.mockReturnValue(null);
    const res = await summarizeConversation(db, { conversationId: "conv-1", now: NOW });
    expect(res).toEqual({ ok: false, error: "llm_unavailable" });
    expect(summarizeConversationWithLlm).not.toHaveBeenCalled();
  });

  it("logs usage and stores only the accepted summary event (no raw messages)", async () => {
    const value = {
      summary: "Customer wants a reschedule.",
      key_points: ["Call requested"],
      next_step: "Confirm the new date.",
    };
    summarizeConversationWithLlm.mockResolvedValue({
      ok: true,
      value,
      usage: { inputTokens: 100, outputTokens: 40, totalTokens: 140 },
      model: "m",
    });
    const res = await summarizeConversation(db, { conversationId: "conv-1", now: NOW });
    expect(res).toEqual({ ok: true, summary: value, model: "m" });

    const llmArg = summarizeConversationWithLlm.mock.calls[0]![0] as {
      messages: Array<{ sender: string; body: string }>;
      language: string;
      reasonCode: string;
      config: unknown;
    };
    expect(llmArg.messages).toHaveLength(2);
    expect(llmArg.reasonCode).toBe("CUSTOMER_NOT_REACHABLE");
    expect(llmArg.config).toBe(CONFIG);

    expect(logLlmUsage).toHaveBeenCalledWith(db, {
      conversationId: "conv-1",
      usage: { inputTokens: 100, outputTokens: 40, totalTokens: 140 },
      model: "m",
      ok: true,
      error: null,
    });
    expect(appendEvent).toHaveBeenCalledWith(db, {
      tenantId: "tenant-1",
      awb: "AWB1",
      conversationId: "conv-1",
      type: "ai_summary",
      detail: { ...value, model: "m" },
    });
    const eventDetail = JSON.stringify(appendEvent.mock.calls[0]![1]);
    expect(eventDetail).not.toContain("9876543210");
    expect(eventDetail).not.toContain("Call 9876543210");
  });

  it("logs failed usage and stores no event when the LLM fails validation", async () => {
    summarizeConversationWithLlm.mockResolvedValue({
      ok: false,
      error: "invalid_llm_output",
      usage: { inputTokens: 100, outputTokens: 10 },
      model: "m",
    });
    const res = await summarizeConversation(db, { conversationId: "conv-1", now: NOW });
    expect(res).toEqual({ ok: false, error: "invalid_llm_output" });
    expect(logLlmUsage).toHaveBeenCalledWith(db, {
      conversationId: "conv-1",
      usage: { inputTokens: 100, outputTokens: 10 },
      model: "m",
      ok: false,
      error: "invalid_llm_output",
    });
    expect(appendEvent).not.toHaveBeenCalled();
  });
});
