import { describe, expect, it } from "vitest";
import { getQuickReplies } from "./quick-replies";
import { handleMessage, type AgentState } from "./engine";

const LANGS = ["en", "hinglish", "hi", "ta"] as const;

const base = (overrides: Partial<AgentState> = {}): AgentState => ({
  state: "AWAIT_INTENT",
  language: "en",
  attempts: 0,
  context: {},
  ...overrides,
});

const now = new Date("2026-12-25T08:00:00Z"); // Fri 2026-12-25 IST

describe("quick replies", () => {
  it("returns no chips for terminal states", () => {
    for (const state of ["HANDOFF", "CLOSED", "OPTED_OUT"]) {
      expect(getQuickReplies({ state, language: "en" })).toEqual([]);
    }
  });

  it("returns confirm/cancel chips in AWAIT_CONFIRM for every language", () => {
    for (const language of LANGS) {
      const chips = getQuickReplies({ state: "AWAIT_CONFIRM", language });
      expect(chips).toHaveLength(2);
      expect(handleMessage({ state: base({ language, state: "AWAIT_CONFIRM", context: { actionType: "reattempt", date: "2026-12-26", slot: "morning" } }), message: chips[0]!, now }).state.state).toBe("DONE");
      const noRes = handleMessage({ state: base({ language, state: "AWAIT_CONFIRM", context: { actionType: "reattempt", date: "2026-12-26", slot: "morning" } }), message: chips[1]!, now });
      expect(noRes.state.state).toBe("AWAIT_DETAILS");
    }
  });

  it("asks for the missing day or slot with parseable chips", () => {
    for (const language of LANGS) {
      const dateChips = getQuickReplies({ state: "AWAIT_DETAILS", language, context: {} });
      expect(dateChips.length).toBeGreaterThanOrEqual(2);
      const dayRes = handleMessage({ state: base({ language, state: "AWAIT_DETAILS" }), message: dateChips[0]!, now });
      expect(dayRes.state.state).toBe("AWAIT_DETAILS");
      expect(dayRes.state.context.date).toBe("2026-12-26");

      const slotChips = getQuickReplies({ state: "AWAIT_DETAILS", language, context: { date: "2026-12-26" } });
      expect(slotChips).toHaveLength(3);
      const slotRes = handleMessage({ state: base({ language, state: "AWAIT_DETAILS", context: { date: "2026-12-26", actionType: "reattempt" } }), message: slotChips[0]!, now });
      expect(slotRes.state.state).toBe("AWAIT_CONFIRM");
      expect(slotRes.state.context.slot).toBe("morning");
    }
  });

  it("AWAIT_INTENT chips are understood by the engine", () => {
    for (const language of LANGS) {
      const generic = getQuickReplies({ state: "AWAIT_INTENT", language, reasonCode: "CUSTOMER_NOT_REACHABLE" });
      expect(generic.length).toBeGreaterThan(0);
      const res = handleMessage({ state: base({ language }), message: generic[0]!, now, reasonCode: "CUSTOMER_NOT_REACHABLE" });
      expect(res.state.state).not.toBe("HANDOFF");
      expect(res.replies.length).toBeGreaterThan(0);
      expect(res.debug?.reason).not.toBe("not_understood");

      const cod = getQuickReplies({ state: "AWAIT_INTENT", language, reasonCode: "COD_NOT_READY" });
      const prepaid = handleMessage({ state: base({ language }), message: cod[1]!, now, reasonCode: "COD_NOT_READY" });
      expect(prepaid.state.state).toBe("AWAIT_CONFIRM");
      expect(prepaid.state.context.actionType).toBe("payment_mode_prepaid");

      const refused = getQuickReplies({ state: "AWAIT_INTENT", language, reasonCode: "CUSTOMER_REFUSED" });
      const keep = handleMessage({ state: base({ language }), message: refused[0]!, now, reasonCode: "CUSTOMER_REFUSED" });
      expect(keep.state.state).toBe("AWAIT_DETAILS");
      const ret = handleMessage({ state: base({ language }), message: refused[1]!, now, reasonCode: "CUSTOMER_REFUSED" });
      expect(ret.state.state).toBe("AWAIT_CONFIRM");
      expect(ret.state.context.actionType).toBe("rto");
    }
  });

  it("DONE chips start the re-confirm reschedule flow", () => {
    for (const language of LANGS) {
      const chips = getQuickReplies({ state: "DONE", language });
      expect(chips).toHaveLength(1);
      const res = handleMessage({
        state: base({ language, state: "DONE", context: { actionType: "reattempt", date: "2026-12-24", slot: "morning" } }),
        message: chips[0]!,
        now,
      });
      expect(res.state.state).toBe("AWAIT_DETAILS");
      expect(res.state.context.rescheduleOfDone).toBe(true);
    }
  });
});
