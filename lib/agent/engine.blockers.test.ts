import { describe, expect, it } from "vitest";
import { handleMessage, type AgentState } from "./engine";

const base = (overrides: Partial<AgentState> = {}): AgentState => ({
  state: "AWAIT_INTENT",
  language: "en",
  attempts: 0,
  context: {},
  ...overrides,
});
const now = new Date("2025-12-23T10:00:00Z"); // Tue 2025-12-23 IST
const nowLate = new Date("2025-12-23T16:30:00Z"); // 22:00 IST, evening/morning/afternoon over

describe("blocker 1: ADDRESS_ISSUE trap", () => {
  it("does not capture arbitrary text as address in ADDRESS_ISSUE", () => {
    const res = handleMessage({ state: base(), message: "tomorrow evening", now, reasonCode: "ADDRESS_ISSUE" });
    // should follow normal reschedule flow, not address capture
    expect(res.state.context.actionType).not.toBe("address_update");
    expect(res.state.state).toBe("AWAIT_CONFIRM");
    expect(res.state.context.date).toBe("2025-12-24");
    expect(res.state.context.slot).toBe("evening");
  });

  it("does not capture gibberish as address in ADDRESS_ISSUE", () => {
    const res = handleMessage({ state: base(), message: "???", now, reasonCode: "ADDRESS_ISSUE" });
    expect(res.state.context.actionType).not.toBe("address_update");
    expect(res.state.state).toBe("AWAIT_INTENT");
    expect(res.state.attempts).toBe(1);
    expect(res.actions).toEqual([]);
  });

  it("captures address-like message with pincode/landmark/fragment", () => {
    const res = handleMessage({ state: base(), message: "House 12, MG Road near City Mall 560038", now, reasonCode: "ADDRESS_ISSUE", pincodeServiceable: true });
    expect(res.state.context.actionType).toBe("address_update");
    expect(res.state.state).toBe("AWAIT_CONFIRM");
  });

  it("preserves partial address context when asking for missing field", () => {
    const s1 = handleMessage({ state: base(), message: "House 12 MG Road", now, reasonCode: "ADDRESS_ISSUE" });
    expect(s1.state.context.actionType).toBe("address_update");
    expect(s1.state.context.line1).toMatch(/House 12/i);
    expect(s1.state.state).toBe("AWAIT_DETAILS");
    // user then gives non-address gibberish - should not wipe context, should not-understand
    const s2 = handleMessage({ state: s1.state, message: "???", now, reasonCode: "ADDRESS_ISSUE" });
    expect(s2.state.context.line1).toMatch(/House 12/i);
    expect(s2.state.context.actionType).toBe("address_update");
    expect(s2.actions).toEqual([]);
  });
});

describe("blocker 2: negated date/slot", () => {
  it("does not select tomorrow when user says not tomorrow", () => {
    const res = handleMessage({ state: base(), message: "not tomorrow", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.actions).toEqual([]);
    expect(res.state.context.date).not.toBe("2025-12-24");
    expect(res.state.state).not.toBe("AWAIT_CONFIRM");
    expect(res.replies.join(" ").toLowerCase()).toMatch(/which day|what day|when|day/);
  });

  it("does not select tomorrow when user says kal nahi", () => {
    const res = handleMessage({ state: base(), message: "kal nahi", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.actions).toEqual([]);
    expect(res.state.context.date).not.toBe("2025-12-24");
    expect(res.state.state).not.toBe("AWAIT_CONFIRM");
  });

  it("does not select morning when user says no not morning", () => {
    const res = handleMessage({ state: base(), message: "no not morning", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.actions).toEqual([]);
    expect(res.state.context.slot).not.toBe("morning");
    expect(res.state.state).not.toBe("AWAIT_CONFIRM");
  });

  it("does not select negated slot+date not morning tomorrow", () => {
    const res = handleMessage({ state: base(), message: "not morning tomorrow", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.actions).toEqual([]);
    // must not confirm morning tomorrow
    const confirmedWrong = res.state.state === "AWAIT_CONFIRM" && res.state.context.date === "2025-12-24" && res.state.context.slot === "morning";
    expect(confirmedWrong).toBe(false);
  });
});

describe("blocker 3: today slot already over (IST)", () => {
  it("does not confirm today morning when morning is over", () => {
    // 2025-12-23 16:30:00Z = 22:00 IST, all slots over
    const res = handleMessage({ state: base(), message: "today morning", now: nowLate, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.actions).toEqual([]);
    const confirmedPast = res.state.state === "AWAIT_CONFIRM" && res.state.context.date === "2025-12-23";
    expect(confirmedPast).toBe(false);
    expect(res.replies.join(" ").toLowerCase()).toMatch(/not available|already|another|tomorrow|slot|day/);
  });

  it("does not confirm today evening when evening is over", () => {
    const res = handleMessage({ state: base(), message: "today evening", now: nowLate, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.actions).toEqual([]);
    const confirmedPast = res.state.state === "AWAIT_CONFIRM" && res.state.context.date === "2025-12-23" && res.state.context.slot === "evening";
    expect(confirmedPast).toBe(false);
  });
});

describe("blocker 4: confirm conflict", () => {
  it("does not confirm old slot when user says yes morning with conflicting slot", () => {
    const confirmState = base({ state: "AWAIT_CONFIRM", context: { actionType: "reattempt", date: "2025-12-24", slot: "evening" } });
    const res = handleMessage({ state: confirmState, message: "yes morning", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.actions).toEqual([]);
    // should not book evening
    const bookedEvening = res.actions.some((a) => a.kind === "reattempt" && a.slot === "evening");
    expect(bookedEvening).toBe(false);
    // should move to morning confirmation or ask
    if (res.state.state === "AWAIT_CONFIRM") {
      expect(res.state.context.slot).toBe("morning");
    }
  });

  it("applies new details when user says no make it tomorrow morning", () => {
    const confirmState = base({ state: "AWAIT_CONFIRM", context: { actionType: "reattempt", date: "2025-12-23", slot: "afternoon" } });
    const res = handleMessage({ state: confirmState, message: "no make it tomorrow morning", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.actions.find((a) => a.kind === "reattempt" && a.date === "2025-12-23" && a.slot === "afternoon")).toBeUndefined();
    expect(res.state.state).toBe("AWAIT_CONFIRM");
    expect(res.state.context.date).toBe("2025-12-24");
    expect(res.state.context.slot).toBe("morning");
  });
});

describe("blocker 5: stale pincode serviceability binding", () => {
  it("does not apply serviceable result for a different pincode", () => {
    const res = handleMessage({
      state: base({ state: "AWAIT_DETAILS", context: { actionType: "address_update", line1: "House 12", landmark: "City Mall", pincode: "560038" } }),
      message: "560038",
      now,
      reasonCode: "ADDRESS_ISSUE",
      pincodeCheck: { serviceable: false, pincode: "110011" },
    });
    // should not falsely handoff/reject for wrong pincode; should ask/check for current
    expect(res.state.state).not.toBe("HANDOFF");
    expect(res.actions.find((a) => a.kind === "handoff" && a.reason === "pincode_not_serviceable")).toBeUndefined();
  });

  it("applies serviceable false only when pincode matches", () => {
    const res = handleMessage({
      state: base({ state: "AWAIT_DETAILS", context: { actionType: "address_update", line1: "House 12", landmark: "City Mall", pincode: "560038" } }),
      message: "560038",
      now,
      reasonCode: "ADDRESS_ISSUE",
      pincodeCheck: { serviceable: false, pincode: "560038" },
    });
    expect(res.state.state).toBe("AWAIT_DETAILS");
    expect(res.replies.join(" ").toLowerCase()).toMatch(/not serviceable|different/);
  });
});

describe("blocker 6: capability gating", () => {
  it("handoffs safely when prepaid not allowed", () => {
    const res = handleMessage({ state: base(), message: "I will pay online prepaid", now, reasonCode: "COD_NOT_READY", capabilities: { allowPrepaid: false } });
    expect(res.actions.some((a) => a.kind === "payment_mode")).toBe(false);
    expect(res.state.state).toBe("HANDOFF");
  });

  it("handoffs safely when rto not allowed", () => {
    const res = handleMessage({ state: base(), message: "cancel and return it", now, reasonCode: "CUSTOMER_REFUSED", capabilities: { allowRto: false } });
    expect(res.actions.some((a) => a.kind === "rto")).toBe(false);
    expect(res.state.state).toBe("HANDOFF");
  });

  it("handoffs safely when address_update not allowed", () => {
    const res = handleMessage({ state: base(), message: "House 12, MG Road near City Mall 560038", now, reasonCode: "ADDRESS_ISSUE", pincodeServiceable: true, capabilities: { allowAddressUpdate: false } });
    expect(res.actions.some((a) => a.kind === "address_update")).toBe(false);
    expect(res.state.state).toBe("HANDOFF");
  });
});

