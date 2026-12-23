import { describe, expect, it } from "vitest";
import { z } from "zod";

// Keep a tiny smoke test so the test runner is wired in layer 1.
describe("env schema basics", () => {
  it("accepts missing optional values and applies defaults", () => {
    const schema = z.object({
      TMS_BASE_URL: z.string().url().default("https://d2fx6o52qv8n2b.cloudfront.net"),
      ENABLE_EVAL_HOOKS: z.enum(["true", "false"]).default("false"),
    });
    const parsed = schema.parse({});
    expect(parsed.TMS_BASE_URL).toBe("https://d2fx6o52qv8n2b.cloudfront.net");
    expect(parsed.ENABLE_EVAL_HOOKS).toBe("false");
  });
});
