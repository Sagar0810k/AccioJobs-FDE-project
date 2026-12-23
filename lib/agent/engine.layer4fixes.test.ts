import { describe, expect, it } from "vitest";
import { handleMessage, type AgentState } from "./engine";
import { actionToOutbox } from "./engine";

const base = (overrides: Partial<AgentState> = {}): AgentState => ({
  state: "AWAIT_INTENT",
  language: "en",
  attempts: 0,
  context: {},
  ...overrides,
});
const now = new Date("2025-12-23T10:00:00Z");

describe("layer 4 fixes", () => {
  it("gates reattempt when capability disabled (no action, safe handoff)", () => {
    const res = handleMessage({
      state: base(),
      message: "tomorrow morning",
      now,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
      capabilities: { allowReattempt: false },
    });
    expect(res.actions.some((a) => a.kind === "reattempt")).toBe(false);
    expect(res.state.state).toBe("HANDOFF");
    expect(res.state.handoffReason).toBe("capability_not_allowed");
    expect(res.actions).toEqual([{ kind: "handoff", reason: "capability_not_allowed" }]);
  });

  it("gates reattempt at confirmation emission when capability disabled", () => {
    const confirmState = base({ state: "AWAIT_CONFIRM", context: { actionType: "reattempt", date: "2025-12-24", slot: "morning" } });
    const res = handleMessage({
      state: confirmState,
      message: "yes",
      now,
      reasonCode: "CUSTOMER_NOT_REACHABLE",
      capabilities: { allowReattempt: false },
    });
    expect(res.actions.some((a) => a.kind === "reattempt")).toBe(false);
    expect(res.state.state).toBe("HANDOFF");
    expect(res.state.handoffReason).toBe("capability_not_allowed");
  });

  it("uses non-English missing-address template (hinglish)", () => {
    const res = handleMessage({
      state: base({ language: "hinglish" }),
      message: "ghar 12 MG Road",
      now,
      reasonCode: "ADDRESS_ISSUE",
    });
    expect(res.state.state).toBe("AWAIT_DETAILS");
    expect(res.state.context.actionType).toBe("address_update");
    // must not use hardcoded English
    const reply = res.replies[0] ?? "";
    expect(reply).not.toContain("Please share the missing details:");
    // should be hinglish template
    expect(reply.toLowerCase()).toMatch(/missing details|landmark|pincode/);
    expect(reply).toMatch(/Kripya|bhejein/i);
  });

  it("accepts unicode short address answer (Hindi) when missing line1", () => {
    const s1 = handleMessage({
      state: base({ state: "AWAIT_DETAILS", context: { actionType: "address_update", landmark: "City Mall", pincode: "560001" } }),
      message: "मकान बारह",
      now,
      reasonCode: "ADDRESS_ISSUE",
      pincodeCheck: { serviceable: true, pincode: "560001" },
    });
    // should accept the Hindi short answer and move forward (confirm), not not-understood loop
    expect(s1.state.context.actionType).toBe("address_update");
    expect(s1.state.attempts).toBe(0);
    expect(s1.replies.join(" ")).not.toMatch(/didn't understand|samajh/i);
    expect(s1.state.state).toBe("AWAIT_CONFIRM");
  });

  it("check_pincode control contract: no action, no state transition, caller re-calls", () => {
    const res = handleMessage({
      state: base(),
      message: "House 12, MG Road near City Mall 560038",
      now,
      reasonCode: "ADDRESS_ISSUE",
    });
    expect(res.control).toEqual({ type: "check_pincode" });
    expect(res.actions).toEqual([]);
    // no transition to CONFIRM/DONE/HANDOFF
    expect(res.state.state).toBe("AWAIT_DETAILS");
    expect(res.state.context.pincode).toBe("560038");
    expect(res.state.context.actionType).toBe("address_update");
  });

  it("STOP after DONE still opts out", () => {
    const done = base({ state: "DONE", context: { actionType: "reattempt", date: "2025-12-24", slot: "morning" } });
    const res = handleMessage({ state: done, message: "STOP", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.state.state).toBe("OPTED_OUT");
    expect(res.actions).toEqual([{ kind: "opt_out" }]);
  });

  it("STOP after HANDOFF still opts out", () => {
    const handoff = base({ state: "HANDOFF", handoffReason: "not_understood" });
    const res = handleMessage({ state: handoff, message: "STOP", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.state.state).toBe("OPTED_OUT");
    expect(res.actions).toEqual([{ kind: "opt_out" }]);
  });
});

describe("actionToOutbox mapping", () => {
  it("maps agent actions to outbox kind/action", () => {
    expect(actionToOutbox({ kind: "reattempt", date: "2025-12-24", slot: "morning" })).toEqual({ kind: "outcome", action: "reattempt" });
    expect(actionToOutbox({ kind: "address_update", line1: "a", landmark: "b", pincode: "560001" })).toEqual({ kind: "outcome", action: "address" });
    expect(actionToOutbox({ kind: "payment_mode", mode: "prepaid" })).toEqual({ kind: "outcome", action: "prepaid" });
    expect(actionToOutbox({ kind: "rto", reason: "x" })).toEqual({ kind: "outcome", action: "rto" });
    expect(actionToOutbox({ kind: "opt_out" })).toEqual({ kind: "opt_out", action: "opt_out" });
    expect(actionToOutbox({ kind: "handoff", reason: "x" })).toBeNull();
  });
});
