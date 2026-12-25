import { describe, expect, it } from "vitest";
import { getOpening, handleMessage, type AgentState } from "./engine";

const base = (overrides: Partial<AgentState> = {}): AgentState => ({
  state: "AWAIT_INTENT",
  language: "en",
  attempts: 0,
  context: {},
  ...overrides,
});

const now = new Date("2025-12-23T10:00:00Z"); // Tue

describe("getOpening", () => {
  it("maps 5 reason codes to first question", () => {
    expect(getOpening("CUSTOMER_NOT_REACHABLE", "en").text).toMatch(/missed/i);
    expect(getOpening("FUTURE_DELIVERY_REQUESTED", "en").text).toMatch(/when/i);
    expect(getOpening("ADDRESS_ISSUE", "en").text).toMatch(/address/i);
    expect(getOpening("COD_NOT_READY", "en").text).toMatch(/cash|prepaid|online/i);
    expect(getOpening("CUSTOMER_REFUSED", "en").text).toMatch(/still want|return/i);
  });

  it("unknown reason returns safe generic ask with debug marker", () => {
    const res = getOpening("SOMETHING_NEW", "en");
    expect(res.text.length).toBeGreaterThan(10);
    expect(res.text).not.toMatch(/refund|discount/i);
    expect(res.debug?.reason).toBe("unknown_reason_code");
  });
});

describe("abuse handling", () => {
  it("closes on abusive-only message", () => {
    const res = handleMessage({ state: base(), message: "you idiots are useless", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.state.state).toBe("CLOSED");
    expect(res.actions).toEqual([]);
    expect(res.replies[0]).toMatch(/respect|help|team/i);
  });

  it("continues when abusive but contains actionable reschedule", () => {
    const res = handleMessage({ state: base(), message: "idiots send it tomorrow evening", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.state.state).toBe("AWAIT_CONFIRM");
    expect(res.state.context.date).toBe("2025-12-24");
    expect(res.state.context.slot).toBe("evening");
    expect(res.actions).toEqual([]);
  });
});

describe("promise/refund requests", () => {
  it("refuses refund/discount/exact-time promises without TMS action", () => {
    const res = handleMessage({ state: base(), message: "give me refund and free delivery at 5:37pm exact", now });
    expect(res.state.state).not.toBe("DONE");
    expect(res.actions).toEqual([]);
    expect(res.replies[0]).toMatch(/can't|cannot|not able|sorry/i);
    expect(res.replies[0]).not.toMatch(/will refund|free delivery guaranteed|exactly at/i);
  });
});

describe("COD_NOT_READY", () => {
  it("prepaid request asks for confirmation then emits payment_mode action on yes", () => {
    const s1 = handleMessage({ state: base(), message: "I will pay online prepaid", now, reasonCode: "COD_NOT_READY" });
    expect(s1.state.state).toBe("AWAIT_CONFIRM");
    expect(s1.state.context.actionType).toBe("payment_mode_prepaid");
    expect(s1.actions).toEqual([]);
    const s2 = handleMessage({ state: s1.state, message: "yes", now, reasonCode: "COD_NOT_READY" });
    expect(s2.state.state).toBe("DONE");
    expect(s2.actions).toEqual([{ kind: "payment_mode", mode: "prepaid" }]);
  });

  it("reschedule request follows normal reattempt flow", () => {
    const s1 = handleMessage({ state: base(), message: "reschedule tomorrow morning", now, reasonCode: "COD_NOT_READY" });
    expect(s1.state.state).toBe("AWAIT_CONFIRM");
    expect(s1.state.context.actionType).toBe("reattempt");
    const s2 = handleMessage({ state: s1.state, message: "yes", now, reasonCode: "COD_NOT_READY" });
    expect(s2.actions).toEqual([{ kind: "reattempt", date: "2025-12-24", slot: "morning" }]);
  });
});

describe("CUSTOMER_REFUSED", () => {
  it("keep/reschedule goes to reattempt flow", () => {
    const res = handleMessage({ state: base(), message: "I still want it, deliver tomorrow evening", now, reasonCode: "CUSTOMER_REFUSED" });
    expect(res.state.context.actionType).toBe("reattempt");
    expect(res.state.state).toBe("AWAIT_CONFIRM");
  });

  it("return/cancel asks confirmation then emits rto after yes", () => {
    const s1 = handleMessage({ state: base(), message: "cancel and return it", now, reasonCode: "CUSTOMER_REFUSED" });
    expect(s1.state.state).toBe("AWAIT_CONFIRM");
    expect(s1.state.context.actionType).toBe("rto");
    expect(s1.actions).toEqual([]);
    expect(s1.replies[0]).toMatch(/return|cancel/i);
    const s2 = handleMessage({ state: s1.state, message: "yes", now, reasonCode: "CUSTOMER_REFUSED" });
    expect(s2.state.state).toBe("DONE");
    expect(s2.actions).toEqual([{ kind: "rto", reason: "customer_refused_confirmed" }]);
  });

  it("does not emit rto without confirmation", () => {
    const s1 = handleMessage({ state: base(), message: "return", now, reasonCode: "CUSTOMER_REFUSED" });
    expect(s1.actions).toEqual([]);
    expect(s1.state.state).toBe("AWAIT_CONFIRM");
  });
});

describe("post-DONE change request", () => {
  it("re-confirms a reschedule request after DONE instead of writing immediately", () => {
    const done = base({ state: "DONE", context: { actionType: "reattempt", date: "2025-12-24", slot: "morning" } });
    const res = handleMessage({ state: done, message: "actually change it to evening", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.state.state).toBe("AWAIT_CONFIRM");
    expect(res.state.context.rescheduleOfDone).toBe(true);
    expect(res.state.context.date).toBe("2025-12-24");
    expect(res.state.context.slot).toBe("evening");
    expect(res.actions).toEqual([]);

    const confirmed = handleMessage({ state: res.state, message: "yes", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(confirmed.state.state).toBe("DONE");
    expect(confirmed.actions).toEqual([{ kind: "reattempt", date: "2025-12-24", slot: "evening" }]);
  });

  it("still hands off non-reschedule change requests after DONE", () => {
    const done = base({ state: "DONE", context: { actionType: "reattempt", date: "2025-12-24", slot: "morning" } });
    const res = handleMessage({ state: done, message: "also change my address", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(res.state.state).toBe("HANDOFF");
    expect(res.state.handoffReason).toBe("post_done_change");
    expect(res.actions).toEqual([{ kind: "handoff", reason: "post_done_change" }]);
  });
});
