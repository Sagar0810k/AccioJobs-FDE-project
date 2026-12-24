import { describe, expect, it } from "vitest";
import { maskForLlm, maskDigitsAndPii } from "./mask";

describe("maskForLlm", () => {
  it("masks phone numbers and pincodes", () => {
    const out = maskForLlm("call me 9876543210 pincode 560038");
    expect(out.masked).not.toContain("9876543210");
    expect(out.masked).not.toContain("560038");
    expect(out.masked).toContain("[PHONE]");
    expect(out.masked).toContain("[PINCODE]");
  });

  it("masks emails", () => {
    const out = maskForLlm("email me at john.doe@example.com");
    expect(out.masked).not.toContain("john.doe@example.com");
    expect(out.masked).toContain("[EMAIL]");
  });

  it("masks address-like content conservatively", () => {
    const out = maskForLlm("Flat 12B, Sector 21, near City Mall, 560038");
    expect(out.masked).not.toContain("560038");
    expect(out.masked).not.toContain("12B");
    expect(out.masked).not.toMatch(/Sector\s+21/i);
  });

  it("preserves intent words while masking PII", () => {
    const out = maskForLlm("kal shaam deliver karna, number 9876543210");
    expect(out.masked.toLowerCase()).toContain("kal");
    expect(out.masked.toLowerCase()).toContain("shaam");
    expect(out.masked).not.toContain("9876543210");
  });

  it("fails closed on empty/invalid input shape", () => {
    expect(() => maskForLlm(null as unknown as string)).toThrow();
  });
});

describe("maskDigitsAndPii", () => {
  it("masks digit runs", () => {
    expect(maskDigitsAndPii("order 12345")).not.toContain("12345");
  });
});
