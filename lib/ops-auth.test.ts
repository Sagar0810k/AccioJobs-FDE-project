import { beforeEach, describe, expect, it } from "vitest";
import { isOpsAuthorized } from "./ops-auth";
import { resetEnvCacheForTests } from "./env";

function req(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/ops/metrics", { headers });
}

describe("ops auth", () => {
  beforeEach(() => {
    resetEnvCacheForTests();
    process.env.OPS_PASSWORD = "secret-pass";
    process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  });

  it("rejects when password missing", () => {
    delete process.env.OPS_PASSWORD;
    resetEnvCacheForTests();
    expect(isOpsAuthorized(req({ "x-ops-password": "anything" }))).toBe(false);
  });

  it("accepts x-ops-password", () => {
    expect(isOpsAuthorized(req({ "x-ops-password": "secret-pass" }))).toBe(true);
  });

  it("accepts bearer token", () => {
    expect(isOpsAuthorized(req({ authorization: "Bearer secret-pass" }))).toBe(true);
  });

  it("accepts basic auth password", () => {
    const basic = Buffer.from("ops:secret-pass").toString("base64");
    expect(isOpsAuthorized(req({ authorization: `Basic ${basic}` }))).toBe(true);
  });

  it("rejects wrong credentials", () => {
    expect(isOpsAuthorized(req({ "x-ops-password": "wrong" }))).toBe(false);
    expect(isOpsAuthorized(req({ authorization: "Bearer wrong" }))).toBe(false);
  });
});