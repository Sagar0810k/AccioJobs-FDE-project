import { describe, expect, it, vi } from "vitest";
import {
  buildOpsSummaryPrompt,
  isUnsafeSummary,
  parseOpsSummary,
  summarizeConversationWithLlm,
} from "./summary";

const CONFIG = {
  baseUrl: "https://api.example.com/v1/chat/completions",
  apiKey: "test-key",
  model: "test-model",
};

function fetchReturning(content: unknown, status = 200): typeof fetch {
  return vi.fn(async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }],
        usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
      }),
      { status, headers: { "content-type": "application/json" } },
    ),
  ) as unknown as typeof fetch;
}

describe("ops summary prompt", () => {
  it("masks phone numbers, pincodes and address tokens before building the prompt", () => {
    const prompt = buildOpsSummaryPrompt({
      messages: [
        { sender: "customer", body: "Call me on 9876543210, flat 12B near Sector 15, pincode 400001" },
        { sender: "bot", body: "Which date works for you?" },
      ],
      language: "en",
      reasonCode: "CUSTOMER_NOT_REACHABLE",
    });
    expect(prompt).toContain("reason_code=CUSTOMER_NOT_REACHABLE");
    expect(prompt).toContain("language=en");
    expect(prompt).toContain("[customer]");
    expect(prompt).toContain("[bot]");
    expect(prompt).not.toContain("9876543210");
    expect(prompt).not.toContain("400001");
    expect(prompt).not.toContain("12B");
  });

  it("fails closed when there are no usable messages", () => {
    expect(() => buildOpsSummaryPrompt({ messages: [] })).toThrow(/mask_empty/);
    expect(() => buildOpsSummaryPrompt({ messages: [{ sender: "customer", body: "   " }] })).toThrow(
      /mask_empty/,
    );
  });
});

describe("parseOpsSummary", () => {
  it("accepts a valid strict summary", () => {
    const res = parseOpsSummary({
      summary: "Customer asked to reschedule for tomorrow morning.",
      key_points: [" Preferred date: tomorrow", "Preferred slot: morning "],
      next_step: "Confirm the reschedule with the customer.",
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.summary).toContain("reschedule");
      expect(res.value.key_points).toEqual(["Preferred date: tomorrow", "Preferred slot: morning"]);
    }
  });

  it("rejects invalid or extra fields", () => {
    expect(parseOpsSummary(null).ok).toBe(false);
    expect(parseOpsSummary({ summary: "short", next_step: "x" }).ok).toBe(false);
    expect(
      parseOpsSummary({
        summary: "Customer asked to reschedule for tomorrow morning.",
        key_points: [],
        next_step: "Confirm with customer.",
        extra: "not allowed",
      }).ok,
    ).toBe(false);
  });
});

describe("isUnsafeSummary", () => {
  it("flags promises about refunds, discounts, free delivery and exact times", () => {
    expect(isUnsafeSummary("We will process the refund today.")).toBe(true);
    expect(isUnsafeSummary("Offer a discount on next order")).toBe(true);
    expect(isUnsafeSummary("Free delivery is confirmed")).toBe(true);
    expect(isUnsafeSummary("The parcel will be delivered by 5 pm")).toBe(true);
    expect(isUnsafeSummary("Customer wants the parcel delivered tomorrow morning.")).toBe(false);
  });
});

describe("summarizeConversationWithLlm", () => {
  it("returns a validated summary with usage", async () => {
    const fetchFn = fetchReturning({
      summary: "Customer wants delivery on Saturday morning.",
      key_points: ["Saturday morning requested"],
      next_step: "Confirm the new date in the chat.",
    });
    const res = await summarizeConversationWithLlm({
      messages: [
        { sender: "customer", body: "Can you deliver on Saturday morning?" },
        { sender: "bot", body: "Please confirm your preferred date." },
      ],
      language: "en",
      reasonCode: "CUSTOMER_NOT_REACHABLE",
      config: CONFIG,
      fetchFn,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.summary).toContain("Saturday");
      expect(res.usage?.totalTokens).toBe(150);
      expect(res.model).toBe("test-model");
    }
    const call = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    const sent = JSON.parse(String((call?.[1] as RequestInit).body)) as { messages: Array<{ content: string }> };
    expect(sent.messages[1]?.content).toContain("reason_code=CUSTOMER_NOT_REACHABLE");
  });

  it("rejects invalid JSON schema output", async () => {
    const fetchFn = fetchReturning({ summary: "Too short" });
    const res = await summarizeConversationWithLlm({
      messages: [{ sender: "customer", body: "Please reschedule." }],
      config: CONFIG,
      fetchFn,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe("invalid_llm_output");
  });

  it("rejects summaries that promise refunds or exact times", async () => {
    const fetchFn = fetchReturning({
      summary: "Customer asked for a reschedule and will get a refund.",
      key_points: [],
      next_step: "Tell the customer the refund is approved.",
    });
    const res = await summarizeConversationWithLlm({
      messages: [{ sender: "customer", body: "Please reschedule." }],
      config: CONFIG,
      fetchFn,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe("summary_unsafe");
  });

  it("returns llm_unavailable on provider errors", async () => {
    const fetchFn = fetchReturning({ error: "bad" }, 500);
    const res = await summarizeConversationWithLlm({
      messages: [{ sender: "customer", body: "Please reschedule." }],
      config: CONFIG,
      fetchFn,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe("llm_unavailable");
  });

  it("supports Gemini-style endpoints", async () => {
    const fetchFn = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      summary: "Customer requested a reschedule for tomorrow morning.",
                      key_points: ["Tomorrow morning"],
                      next_step: "Confirm the slot.",
                    }),
                  },
                ],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 20, totalTokenCount: 70 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    ) as unknown as typeof fetch;
    const res = await summarizeConversationWithLlm({
      messages: [{ sender: "customer", body: "Tomorrow morning please" }],
      config: { ...CONFIG, baseUrl: "https://generativelanguage.googleapis.com/v1beta" },
      fetchFn,
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.usage?.totalTokens).toBe(70);
  });
});
