import { describe, expect, it } from "vitest";
import { handleMessage, type AgentState } from "./engine";

const base = (): AgentState => ({ state: "AWAIT_INTENT", language: "en", attempts: 0, context: {} });
const now = new Date("2025-12-23T10:00:00Z");

describe("address flow extensions", () => {
  it("keeps partial parts and asks only missing info", () => {
    const s1 = handleMessage({ state: base(), message: "House 12 MG Road", now, reasonCode: "ADDRESS_ISSUE" });
    expect(s1.state.state).toBe("AWAIT_DETAILS");
    expect(s1.state.context.line1).toMatch(/House 12/i);
    expect(s1.replies[0]).toMatch(/missing|landmark|pincode/i);

    const s2 = handleMessage({ state: s1.state, message: "near City Mall", now, reasonCode: "ADDRESS_ISSUE" });
    expect(s2.state.state).toBe("AWAIT_DETAILS");
    expect(s2.state.context.line1).toMatch(/House 12/i);
    expect(s2.state.context.landmark).toMatch(/City Mall/i);
    expect(s2.replies[0]).toMatch(/pincode/i);
  });

  it("returns pincode check control signal when pincode present but no check provided", () => {
    const res = handleMessage({ state: base(), message: "House 12, MG Road near City Mall 560038", now, reasonCode: "ADDRESS_ISSUE" });
    expect(res.state.state).toBe("AWAIT_DETAILS");
    expect(res.actions).toEqual([]);
    expect(res.control).toEqual({ type: "check_pincode" });
    expect(res.state.context.pincode).toBe("560038");
  });

  it("asks for different pincode on serviceable false and hands off on repeated bad pincode", () => {
    const s1 = handleMessage({ state: base(), message: "House 12 near Mall 000000", now, reasonCode: "ADDRESS_ISSUE", pincodeServiceable: false });
    expect(s1.state.state).toBe("AWAIT_DETAILS");
    expect(s1.state.context.badPincodeCount).toBe(1);
    expect(s1.actions).toEqual([]);
    expect(s1.replies[0]).toMatch(/different|another|serviceable/i);

    // user gives another bad pincode
    const s2 = handleMessage({ state: { ...s1.state, context: { ...s1.state.context, pincode: undefined } }, message: "111111", now, reasonCode: "ADDRESS_ISSUE", pincodeServiceable: false });
    expect(s2.state.state).toBe("HANDOFF");
    expect(s2.state.handoffReason).toBe("pincode_not_serviceable");
    expect(s2.actions).toEqual([{ kind: "handoff", reason: "pincode_not_serviceable" }]);
  });
});
