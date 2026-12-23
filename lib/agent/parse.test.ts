import { describe, expect, it } from "vitest";
import { detectOptOut, detectSlot, detectYesNo } from "./parse";

describe("slot parsing", () => {
  it("detects slots across languages", () => {
    expect(detectSlot("tomorrow morning")).toBe("morning");
    expect(detectSlot("kal shaam")).toBe("evening");
    expect(detectSlot("कल दोपहर")).toBe("afternoon");
    expect(detectSlot("நாளை காலை")).toBe("morning");
  });
});

describe("yes/no parsing", () => {
  it("detects confirmation and rejection", () => {
    expect(detectYesNo("haan sahi hai")).toBe("yes");
    expect(detectYesNo("हाँ")).toBe("yes");
    expect(detectYesNo("ஆம்")).toBe("yes");
    expect(detectYesNo("no")).toBe("no");
    expect(detectYesNo("nahi")).toBe("no");
  });
});

describe("opt-out parsing", () => {
  it("matches STOP and clear stop-messaging phrases", () => {
    expect(detectOptOut("STOP")).toBe(true);
    expect(detectOptOut("stop")).toBe(true);
    expect(detectOptOut("please stop messaging me")).toBe(true);
    expect(detectOptOut("stop bhejna band karo")).toBe(true);
  });

  it("does not opt out on bare stop inside another sentence", () => {
    expect(detectOptOut("stop wasting my time")).toBe(false);
  });
});
