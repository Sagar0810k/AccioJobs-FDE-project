import { describe, expect, it } from "vitest";
import { handleMessage, type AgentState } from "./engine";

const base = (): AgentState => ({ state: "AWAIT_INTENT", language: "en", attempts: 0, context: {} });

describe("engine address flow", () => {
  it("collects address and asks confirmation when serviceable", () => {
    const s1 = handleMessage({
      state: base(),
      message: "House 12, MG Road near City Mall 560038",
      now: new Date("2025-12-23T10:00:00Z"),
      reasonCode: "ADDRESS_ISSUE",
      pincodeServiceable: true,
    });
    expect(s1.state.state).toBe("AWAIT_CONFIRM");
    expect(s1.state.context.actionType).toBe("address_update");
    expect(s1.state.context.pincode).toBe("560038");
    expect(s1.replies[0]).toMatch(/confirm/i);

    const s2 = handleMessage({ state: s1.state, message: "yes", now: new Date("2025-12-23T10:00:00Z"), reasonCode: "ADDRESS_ISSUE" });
    expect(s2.state.state).toBe("DONE");
    expect(s2.actions[0]).toMatchObject({ kind: "address_update", pincode: "560038" });
  });

  it("rejects unserviceable pincode", () => {
    const res = handleMessage({
      state: base(),
      message: "House 12 near Mall 000000",
      now: new Date("2025-12-23T10:00:00Z"),
      reasonCode: "ADDRESS_ISSUE",
      pincodeServiceable: false,
    });
    expect(res.state.state).toBe("AWAIT_DETAILS");
    expect(res.actions).toEqual([]);
    expect(res.replies[0]).toMatch(/pincode|service/i);
  });
});
