import { describe, expect, it } from "vitest";
import { t } from "./templates";

describe("templates", () => {
  it("returns language-specific opening", () => {
    expect(t("en", "opening_unreachable")).toMatch(/delivery attempt/);
    expect(t("hi", "opening_unreachable")).toMatch(/डिलीवरी/);
    expect(t("ta", "opening_unreachable")).toMatch(/டெலிவரி/);
    expect(t("hinglish", "opening_unreachable").toLowerCase()).toMatch(/delivery/);
  });

  it("returns opt-out message", () => {
    expect(t("en", "opted_out")).toMatch(/opted out/i);
  });
});
