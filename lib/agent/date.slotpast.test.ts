import { describe, expect, it } from "vitest";
import { isSlotPastForDate } from "./date";

describe("slot past check", () => {
  it("treats morning as past late at night IST", () => {
    // 2025-12-23 16:30:00Z = 22:00 IST
    expect(isSlotPastForDate("2025-12-23", "morning", new Date("2025-12-23T16:30:00Z"))).toBe(true);
  });
  it("does not treat tomorrow morning as past", () => {
    expect(isSlotPastForDate("2025-12-24", "morning", new Date("2025-12-23T16:30:00Z"))).toBe(false);
  });
});
