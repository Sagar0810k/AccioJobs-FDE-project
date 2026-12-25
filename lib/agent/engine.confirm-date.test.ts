import { describe, expect, it } from "vitest";
import { handleMessage } from "./engine";

// Friday 25 Dec 2026, so "day after tomorrow" is a Sunday.
const now = new Date("2026-12-25T08:00:00Z");

describe("correcting to an unavailable day", () => {
  it.each(["no, day after tomorrow evening", "yes, day after tomorrow", "next week"])(
    "drops the old date for %s",
    (message) => {
      const result = handleMessage({
        state: { state: "AWAIT_CONFIRM", language: "en", attempts: 0, context: { actionType: "reattempt", date: "2026-12-26", slot: "morning" } },
        message,
        now,
      });
      expect(result.actions).toEqual([]);
      expect(result.state.state).toBe("AWAIT_DETAILS");
      expect(result.state.context.date).toBeUndefined();
    },
  );
});

describe("confirming with a payment word", () => {
  it("still confirms", () => {
    const result = handleMessage({
      state: { state: "AWAIT_CONFIRM", language: "en", attempts: 0, context: { actionType: "reattempt", date: "2026-12-26", slot: "morning" } },
      message: "yes, I will pay cash",
      now,
    });
    expect(result.state.state).toBe("DONE");
  });
});
