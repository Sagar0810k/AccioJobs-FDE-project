import { describe, expect, it } from "vitest";
import { handleMessage, type AgentState } from "./engine";

const baseState = (): AgentState => ({
  state: "AWAIT_INTENT",
  language: "en",
  attempts: 0,
  context: {},
});

describe("agent engine", () => {
  it("opts out on STOP immediately", () => {
    const res = handleMessage({
      state: baseState(),
      message: "STOP",
      now: new Date("2025-12-23T10:00:00Z"),
      reasonCode: "CUSTOMER_NOT_REACHABLE",
    });
    expect(res.state.state).toBe("OPTED_OUT");
    expect(res.actions).toEqual([{ kind: "opt_out" }]);
    expect(res.replies[0]).toMatch(/opted out/i);
  });

  it("collects reschedule slot then confirms then writes action on yes", () => {
    const s1 = handleMessage({
      state: baseState(),
      message: "kal shaam",
      now: new Date("2025-12-23T10:00:00Z"),
      reasonCode: "CUSTOMER_NOT_REACHABLE",
    });
    expect(s1.state.state).toBe("AWAIT_CONFIRM");
    expect(s1.state.context.date).toBe("2025-12-24");
    expect(s1.state.context.slot).toBe("evening");

    const s2 = handleMessage({
      state: s1.state,
      message: "haan sahi hai",
      now: new Date("2025-12-23T10:00:00Z"),
      reasonCode: "CUSTOMER_NOT_REACHABLE",
    });
    expect(s2.state.state).toBe("DONE");
    expect(s2.actions).toEqual([
      { kind: "reattempt", date: "2025-12-24", slot: "evening" },
    ]);
  });

  it("rejects Sunday and asks for another day", () => {
    const res = handleMessage({
      state: baseState(),
      message: "day after tomorrow evening",
      now: new Date("2025-12-26T10:00:00Z"), // +2 => 2025-12-28 Sunday
      reasonCode: "CUSTOMER_NOT_REACHABLE",
    });
    expect(res.state.state).toBe("AWAIT_DETAILS");
    expect(res.actions).toEqual([]);
    expect(res.replies[0]).toMatch(/Sunday/i);
  });

  it("hands off after two not-understood messages", () => {
    const s1 = handleMessage({ state: baseState(), message: "???", now: new Date("2025-12-23T10:00:00Z") });
    expect(s1.state.state).toBe("AWAIT_INTENT");
    expect(s1.state.attempts).toBe(1);
    const s2 = handleMessage({ state: s1.state, message: "still ???", now: new Date("2025-12-23T10:00:00Z") });
    expect(s2.state.state).toBe("HANDOFF");
    expect(s2.actions).toEqual([{ kind: "handoff", reason: "not_understood" }]);
  });
});
