import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { classifyIntentWithLlm, buildLlmPrompt } from "./client";

describe("buildLlmPrompt", () => {
  it("includes masked message and does not include raw phone/pincode", () => {
    const prompt = buildLlmPrompt({ message: "kal shaam 9876543210 560038" });
    expect(prompt).not.toContain("9876543210");
    expect(prompt).not.toContain("560038");
    expect(prompt.toLowerCase()).toContain("kal");
  });
});

describe("classifyIntentWithLlm", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("returns parsed intent from generic JSON response", async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      output: JSON.stringify({ intent: "reschedule", day_offset: 1, slot: "evening", confidence: 0.9 }),
      usage: { input_tokens: 10, output_tokens: 20 },
    }), { status: 200 })) as typeof fetch;

    const res = await classifyIntentWithLlm({
      message: "kal shaam",
      config: { baseUrl: "https://example.test/v1/classify", apiKey: "k", model: "m", timeoutMs: 1000 },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.intent).toBe("reschedule");
      expect(res.usage?.inputTokens).toBe(10);
      expect(res.usage?.outputTokens).toBe(20);
    }
  });

  it("returns parsed intent from Gemini generateContent response", async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: '{"intent":"prepaid","day_offset":null,"slot":null,"confidence":0.88}' }] } }],
      usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 7 },
    }), { status: 200 })) as typeof fetch;

    const res = await classifyIntentWithLlm({
      message: "pay online",
      config: { baseUrl: "https://generativelanguage.googleapis.com/v1beta", apiKey: "k", model: "gemini-2.0-flash", timeoutMs: 1000 },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.intent).toBe("prepaid");
      expect(res.usage?.inputTokens).toBe(11);
      expect(res.usage?.outputTokens).toBe(7);
    }
  });

  it("fails closed when masking fails / input is not safe to send", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as typeof fetch;
    const res = await classifyIntentWithLlm({ message: null as unknown as string, config: { baseUrl: "https://x", apiKey: "k", model: "m" } });
    expect(res.ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns error on invalid model output", async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      output: '{"intent":"refund","confidence":0.99}',
    }), { status: 200 })) as typeof fetch;

    const res = await classifyIntentWithLlm({
      message: "give refund",
      config: { baseUrl: "https://example.test/v1/classify", apiKey: "k", model: "m", timeoutMs: 1000 },
    });
    expect(res.ok).toBe(false);
  });

  it("returns error on network failure / timeout", async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error("network"); }) as typeof fetch;
    const res = await classifyIntentWithLlm({
      message: "kal?",
      config: { baseUrl: "https://example.test/v1/classify", apiKey: "k", model: "m", timeoutMs: 1000 },
    });
    expect(res.ok).toBe(false);
  });

  it("does not include raw PII in request body", async () => {
    let seenBody = "";
    const fetchSpy = vi.fn(async (_url: string, init?: RequestInit) => {
      seenBody = String(init?.body ?? "");
      return new Response(JSON.stringify({ output: '{"intent":"unclear","day_offset":null,"slot":null,"confidence":0.6}' }), { status: 200 });
    });
    globalThis.fetch = fetchSpy as typeof fetch;

    const res = await classifyIntentWithLlm({
      message: "john@example.com 9876543210 560038 deliver tomorrow",
      config: { baseUrl: "https://example.test/v1/classify", apiKey: "k", model: "m", timeoutMs: 1000 },
    });
    expect(res.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalled();
    expect(seenBody).not.toContain("9876543210");
    expect(seenBody).not.toContain("560038");
    expect(seenBody).not.toContain("john@example.com");
  });
});
