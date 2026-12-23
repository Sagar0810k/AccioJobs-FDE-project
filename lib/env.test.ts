import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getEnv, resetEnvCacheForTests } from "./env";

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  resetEnvCacheForTests();
  process.env = { ...ORIGINAL_ENV };
  // Keep test deterministic: remove keys we assert on, then set required ones explicitly.
  delete process.env.DATABASE_URL;
  delete process.env.TMS_API_KEY;
  delete process.env.LLM_BASE_URL;
  delete process.env.LLM_API_KEY;
  delete process.env.LLM_MODEL;
  delete process.env.ENCRYPTION_KEY;
  delete process.env.ENABLE_EVAL_HOOKS;
  delete process.env.CRON_SECRET;
  delete process.env.OPS_PASSWORD;
  delete process.env.TMS_BASE_URL;
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  resetEnvCacheForTests();
});

describe("env", () => {
  it("fails closed when ENCRYPTION_KEY is missing", () => {
    expect(() => getEnv()).toThrow(/ENCRYPTION_KEY/);
  });

  it("fails closed when ENCRYPTION_KEY is empty", () => {
    process.env.ENCRYPTION_KEY = "";
    expect(() => getEnv()).toThrow(/ENCRYPTION_KEY/);
  });

  it("parses when required ENCRYPTION_KEY is present and applies defaults", () => {
    process.env.ENCRYPTION_KEY = "test-encryption-key";
    const env = getEnv();
    expect(env.ENCRYPTION_KEY).toBe("test-encryption-key");
    expect(env.TMS_BASE_URL).toBe("https://d2fx6o52qv8n2b.cloudfront.net");
    expect(env.ENABLE_EVAL_HOOKS).toBe("false");
    expect(env.DATABASE_URL).toBeUndefined();
  });
});
