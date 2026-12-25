import { describe, expect, it } from "vitest";
import { handleMessage, type AgentState } from "./engine";
import {
  allowedDeliveryDates,
  formatAllowedDates,
  formatDateForLanguage,
  resolveDeliveryDate,
} from "./date";

const base = (overrides: Partial<AgentState> = {}): AgentState => ({
  state: "AWAIT_INTENT",
  language: "en",
  attempts: 0,
  context: {},
  ...overrides,
});

const tuesday = new Date("2026-12-22T08:00:00Z"); // Tue 2026-12-22 IST
const friday = new Date("2026-12-25T08:00:00Z"); // Fri 2026-12-25 IST

describe("payment questions", () => {
  it("answers COD amount from shipment context without changing flow state", () => {
    const res = handleMessage({
      state: base(),
      message: "how much do I pay?",
      now: tuesday,
      reasonCode: "COD_NOT_READY",
      paymentMode: "COD",
      codAmount: 1499,
    });
    expect(res.state.state).toBe("AWAIT_INTENT");
    expect(res.actions).toEqual([]);
    expect(res.replies[0]).toContain("1,499");
  });

  it("answers prepaid orders without inventing charges", () => {
    const res = handleMessage({
      state: base({ language: "hi" }),
      message: "kitna paisa dena hai",
      now: tuesday,
      paymentMode: "prepaid",
      codAmount: 0,
    });
    expect(res.state.state).toBe("AWAIT_INTENT");
    expect(res.actions).toEqual([]);
    expect(res.replies[0]).toMatch(/prepaid/i);
    expect(res.replies[0]).not.toContain("₹");
  });

  it("hands off when payment details are missing (never guesses)", () => {
    const res = handleMessage({
      state: base(),
      message: "what is the cod amount",
      now: tuesday,
      paymentMode: null,
      codAmount: null,
    });
    expect(res.state.state).toBe("HANDOFF");
    expect(res.state.handoffReason).toBe("payment_info_missing");
    expect(res.actions).toEqual([{ kind: "handoff", reason: "payment_info_missing" }]);
  });

  it("does not treat a plain payment statement as a payment question", () => {
    const res = handleMessage({
      state: base(),
      message: "yes I will pay cash",
      now: tuesday,
      reasonCode: "COD_NOT_READY",
      paymentMode: "COD",
      codAmount: 500,
    });
    expect(res.state.state).not.toBe("HANDOFF");
  });
});

describe("weekday and allowed-date handling", () => {
  it("explains allowed dates when next Monday is outside the 3-day window", () => {
    const res = handleMessage({
      state: base(),
      message: "next Monday please",
      now: tuesday,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
    });
    expect(res.state.state).toBe("AWAIT_DETAILS");
    expect(res.actions).toEqual([]);
    const allowed = allowedDeliveryDates(tuesday);
    expect(res.replies[0]).toContain(formatAllowedDates(allowed, "en"));
  });

  it("accepts a weekday inside the allowed window", () => {
    const res = handleMessage({
      state: base(),
      message: "Monday morning",
      now: friday,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
    });
    expect(res.state.state).toBe("AWAIT_CONFIRM");
    expect(res.state.context.date).toBe("2026-12-28");
    expect(res.state.context.slot).toBe("morning");
  });

  it("rejects Sunday with the allowed date list", () => {
    const res = handleMessage({
      state: base(),
      message: "Sunday",
      now: tuesday,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
    });
    expect(res.state.state).toBe("AWAIT_DETAILS");
    expect(res.replies[0]).toContain(formatAllowedDates(allowedDeliveryDates(tuesday), "en"));
  });

  it("resolves Hindi and Tamil weekday words", () => {
    expect(resolveDeliveryDate({ text: "सोमवार", now: friday })).toMatchObject({ ok: true, date: "2026-12-28" });
    expect(resolveDeliveryDate({ text: "திங்கள்", now: friday })).toMatchObject({ ok: true, date: "2026-12-28" });
  });
});

describe("localized date formatting", () => {
  it("formats confirmation dates in Hindi and Tamil", () => {
    const hi = handleMessage({
      state: base({
        language: "hi",
        state: "AWAIT_CONFIRM",
        context: { actionType: "reattempt", date: "2026-12-26", slot: "morning" },
      }),
      message: "हाँ",
      now: friday,
    });
    expect(hi.state.state).toBe("DONE");
    expect(hi.replies[0]).toContain(formatDateForLanguage("2026-12-26", "hi"));
    expect(hi.replies[0]).toMatch(/[\u0900-\u097F]/);
    expect(hi.replies[0]).not.toContain("Sat");

    const ta = handleMessage({
      state: base({
        language: "ta",
        state: "AWAIT_CONFIRM",
        context: { actionType: "reattempt", date: "2026-12-26", slot: "morning" },
      }),
      message: "ஆம்",
      now: friday,
    });
    expect(ta.state.state).toBe("DONE");
    expect(ta.replies[0]).toContain(formatDateForLanguage("2026-12-26", "ta"));
    expect(ta.replies[0]).toMatch(/[\u0B80-\u0BFF]/);
    expect(ta.replies[0]).not.toContain("Sat");
  });

  it("formats allowed dates in the customer language", () => {
    const hi = formatAllowedDates(["2026-12-23", "2026-12-24"], "hi");
    const ta = formatAllowedDates(["2026-12-23", "2026-12-24"], "ta");
    expect(hi).toMatch(/[\u0900-\u097F]/);
    expect(ta).toMatch(/[\u0B80-\u0BFF]/);
  });
});
