import { describe, expect, it } from "vitest";
import { parseLlmIntent } from "./schema";

describe("LlmIntentSchema", () => {
  it("accepts a valid intent payload", () => {
    const parsed = parseLlmIntent({
      intent: "reschedule",
      day_offset: 1,
      slot: "evening",
      confidence: 0.91,
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.intent).toBe("reschedule");
      expect(parsed.value.day_offset).toBe(1);
      expect(parsed.value.slot).toBe("evening");
    }
  });

  it("rejects invalid intent", () => {
    const parsed = parseLlmIntent({ intent: "refund", confidence: 0.9 });
    expect(parsed.ok).toBe(false);
  });

  it("rejects out-of-range confidence/day_offset", () => {
    expect(parseLlmIntent({ intent: "reschedule", day_offset: 9, slot: "morning", confidence: 0.5 }).ok).toBe(false);
    expect(parseLlmIntent({ intent: "reschedule", day_offset: 1, slot: "morning", confidence: 2 }).ok).toBe(false);
  });

  it("accepts null slot/day_offset for non-reschedule", () => {
    const parsed = parseLlmIntent({ intent: "unclear", day_offset: null, slot: null, confidence: 0.2 });
    expect(parsed.ok).toBe(true);
  });

  it("rejects extra garbage types", () => {
    expect(parseLlmIntent("hello").ok).toBe(false);
    expect(parseLlmIntent({ intent: "reschedule", day_offset: "1", slot: "morning", confidence: 0.8 }).ok).toBe(false);
  });
});
