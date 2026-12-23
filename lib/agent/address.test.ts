import { describe, expect, it } from "vitest";
import { extractPincode, parseAddressParts } from "./address";

describe("pincode extraction", () => {
  it("extracts a 6-digit pincode", () => {
    expect(extractPincode("pincode 110016")).toBe("110016");
  });

  it("does not treat a 10-digit phone number as pincode", () => {
    expect(extractPincode("call me 9876543210 pincode 560038")).toBe("560038");
    expect(extractPincode("my number is 9876543210")).toBeNull();
  });

  it("ignores short numbers like sector 21", () => {
    expect(extractPincode("Sector 21 near metro 560038")).toBe("560038");
  });
});

describe("address parsing", () => {
  it("extracts line1 landmark and pincode", () => {
    const res = parseAddressParts("House 12, MG Road near City Mall 560038");
    expect(res.pincode).toBe("560038");
    expect(res.landmark?.toLowerCase()).toContain("city mall");
    expect(res.line1?.toLowerCase()).toContain("house 12");
    expect(res.line1?.toLowerCase()).not.toContain("560038");
  });

  it("keeps partial parts when only pincode is present", () => {
    const res = parseAddressParts("110016");
    expect(res).toEqual({ line1: null, landmark: null, pincode: "110016" });
  });
});
