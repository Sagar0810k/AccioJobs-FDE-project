import { describe, expect, it } from "vitest";
import { handleMessage, type AgentState } from "./engine";
import { detectOptOut, detectYesNo } from "./parse";

const base = (): AgentState => ({ state: "AWAIT_INTENT", language: "en", attempts: 0, context: {} });

describe("hardening regressions", () => {
  it("keeps terminal states terminal on non-stop messages", () => {
    const now = new Date("2025-12-23T10:00:00Z");
    for (const state of ["HANDOFF", "CLOSED", "OPTED_OUT"] as const) {
      const res = handleMessage({ state: { state, language: "en", attempts: 2, context: {} }, message: "tomorrow morning", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
      expect(res.state.state).toBe(state);
      expect(res.actions).toEqual([]);
    }
  });

  it("detects STOP variants with punctuation/wrappers", () => {
    for (const msg of ["STOP!", "STOP.", "Please STOP", "stop please"]) {
      expect(detectOptOut(msg)).toBe(true);
    }
  });

  it("parses Tamil/Hindi tomorrow in real messages", () => {
    const now = new Date("2025-12-23T10:00:00Z");
    const ta = handleMessage({ state: base(), message: "நாளை காலை", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(ta.state.context.date).toBe("2025-12-24");
    expect(ta.state.context.slot).toBe("morning");
    const hi = handleMessage({ state: base(), message: "कल शाम", now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
    expect(hi.state.context.date).toBe("2025-12-24");
  });

  it("accepts Tamil yes ஆமாம்", () => {
    expect(detectYesNo("ஆமாம்")).toBe("yes");
  });
});
