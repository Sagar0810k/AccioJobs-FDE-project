import { describe, expect, it } from "vitest";
import { isSundayIst, istDateISO, resolveDeliveryDate } from "./date";

describe("date rules (IST)", () => {
  it("resolves tomorrow/day-after within 0-3 day window", () => {
    const now = new Date("2025-12-23T10:00:00Z"); // Tue in IST? 2025-12-23 is Tue
    expect(istDateISO(now)).toBe("2025-12-23");
    expect(resolveDeliveryDate({ text: "kal", now })).toMatchObject({ ok: true, date: "2025-12-24" });
    expect(resolveDeliveryDate({ text: "parso", now })).toMatchObject({ ok: true, date: "2025-12-25" });
  });

  it("rejects Sunday and suggests alternatives", () => {
    // 2025-12-26 is Friday, +3 would be 2025-12-29 Monday; choose a now where +2 is Sunday.
    const now = new Date("2025-12-26T10:00:00Z"); // Fri 2025-12-26 IST
    const res = resolveDeliveryDate({ text: "day after tomorrow", now }); // 2025-12-28 Sunday
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("sunday");
      expect(res.suggestions.length).toBeGreaterThan(0);
      expect(res.suggestions).not.toContain("2025-12-28");
    }
    expect(isSundayIst("2025-12-28")).toBe(true);
  });

  it("rejects dates outside 0-3 day window", () => {
    const now = new Date("2025-12-23T10:00:00Z");
    const res = resolveDeliveryDate({ text: "next week", now });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe("out_of_range");
  });
});
