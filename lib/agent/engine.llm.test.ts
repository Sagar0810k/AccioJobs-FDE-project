import { describe, expect, it } from "vitest";
import { handleMessage } from "./engine";

const now = new Date("2025-12-23T10:00:00Z"); // IST same day morning context; safe for tests

describe("engine LLM hint fallback (rules-first)", () => {
  it("uses llm reschedule hint only when rules cannot decide", () => {
    const first = handleMessage({
      state: { state: "AWAIT_INTENT", language: "en", attempts: 0, context: {} },
      message: "maybe come later sometime",
      now,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
    });
    expect(first.debug?.reason).toBe("not_understood");

    const hinted = handleMessage({
      state: { state: "AWAIT_INTENT", language: "en", attempts: 0, context: {} },
      message: "maybe come later sometime",
      now,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
      llm: { intent: "reschedule", confidence: 0.9, dayOffset: 1, slot: "evening" },
    });
    expect(hinted.state.state).toBe("AWAIT_CONFIRM");
    expect(hinted.state.context.actionType).toBe("reattempt");
    expect(hinted.state.context.date).toBe("2025-12-24");
    expect(hinted.state.context.slot).toBe("evening");
  });

  it("ignores llm hint when rules can decide", () => {
    const res = handleMessage({
      state: { state: "AWAIT_INTENT", language: "en", attempts: 0, context: {} },
      message: "tomorrow morning",
      now,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
      llm: { intent: "return", confidence: 0.99, dayOffset: null, slot: null },
    });
    expect(res.state.state).toBe("AWAIT_CONFIRM");
    expect(res.state.context.actionType).toBe("reattempt");
  });

  it("ignores unsafe/low-confidence llm hints and falls back to rules", () => {
    const low = handleMessage({
      state: { state: "AWAIT_INTENT", language: "en", attempts: 1, context: {} },
      message: "hmm",
      now,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
      llm: { intent: "reschedule", confidence: 0.2, dayOffset: 1, slot: "morning" },
    });
    expect(low.state.state).toBe("HANDOFF");
    expect(low.state.handoffReason).toBe("not_understood");

    const promise = handleMessage({
      state: { state: "AWAIT_INTENT", language: "en", attempts: 0, context: {} },
      message: "hmm",
      now,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
      llm: { intent: "promise", confidence: 0.99, dayOffset: null, slot: null },
    });
    expect(promise.debug?.reason).toBe("not_understood");
    expect(promise.state.state).toBe("AWAIT_INTENT");
  });

  it("never takes optout/abuse from llm hint", () => {
    const opt = handleMessage({
      state: { state: "AWAIT_INTENT", language: "en", attempts: 0, context: {} },
      message: "stop wasting my time",
      now,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
      llm: { intent: "optout", confidence: 0.99, dayOffset: null, slot: null },
    });
    // rules already make it not-understood (not optout). LLM must not override.
    expect(opt.state.state).not.toBe("OPTED_OUT");

    const abuse = handleMessage({
      state: { state: "AWAIT_INTENT", language: "en", attempts: 0, context: {} },
      message: "hmm ok",
      now,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
      llm: { intent: "abuse", confidence: 0.99, dayOffset: null, slot: null },
    });
    expect(abuse.state.state).not.toBe("CLOSED");
  });
});
