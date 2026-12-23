import { describe, expect, it } from "vitest";
import { detectLanguage } from "./language";

describe("language detection", () => {
  it("detects by script", () => {
    expect(detectLanguage("कल शाम भेज दो")).toBe("hi");
    expect(detectLanguage("நாளை மாலை")).toBe("ta");
  });

  it("detects hinglish markers", () => {
    expect(detectLanguage("kal shaam bhej do")).toBe("hinglish");
  });

  it("falls back to english and preserves previous on lone OK", () => {
    expect(detectLanguage("ok", "hi")).toBe("hi");
    expect(detectLanguage("hello", "ta")).toBe("en");
  });
});
