import { beforeEach, describe, expect, it, vi } from "vitest";

const { getEnv, createTmsClient, createDbRateLimiter, ensureTenant } = vi.hoisted(() => ({
  getEnv: vi.fn(),
  createTmsClient: vi.fn(),
  createDbRateLimiter: vi.fn(),
  ensureTenant: vi.fn(),
}));

vi.mock("@/lib/env", () => ({ getEnv }));
vi.mock("@/lib/tms/client", () => ({ createTmsClient }));
vi.mock("@/lib/tms/rate-limit", () => ({ createDbRateLimiter }));
vi.mock("./sync-db", () => ({ ensureTenant }));

import { createHash } from "node:crypto";
import { createTenantTmsRuntime, tenantIdFromApiKey } from "./tms-runtime";

describe("tms-runtime", () => {
  beforeEach(() => {
    getEnv.mockReset();
    createTmsClient.mockReset();
    createDbRateLimiter.mockReset();
    ensureTenant.mockReset();
  });

  it("derives tenant id as sha256(apiKey)", () => {
    expect(tenantIdFromApiKey("secret-key")).toBe(createHash("sha256").update("secret-key").digest("hex"));
  });

  it("creates tenant-scoped TMS client (ensureTenant + DB limiter + tenantId)", async () => {
    getEnv.mockReturnValue({ DATABASE_URL: "postgres://example", TMS_BASE_URL: "https://tms.example" });
    const limiter = { take: vi.fn() };
    createDbRateLimiter.mockReturnValue(limiter);
    const client = { checkPincode: vi.fn() };
    createTmsClient.mockReturnValue(client);
    ensureTenant.mockResolvedValue(undefined);

    const rt = await createTenantTmsRuntime({ apiKey: "secret-key" });

    const expectedTenant = createHash("sha256").update("secret-key").digest("hex");
    expect(ensureTenant).toHaveBeenCalledWith(expectedTenant);
    expect(createDbRateLimiter).toHaveBeenCalledTimes(1);
    expect(createTmsClient).toHaveBeenCalledWith({
      baseUrl: "https://tms.example",
      apiKey: "secret-key",
      tenantId: expectedTenant,
      limiter,
    });
    expect(rt).toEqual({ tenantId: expectedTenant, tmsClient: client });
  });

  it("uses explicit baseUrl override and can skip ensure when requested", async () => {
    getEnv.mockReturnValue({ DATABASE_URL: "postgres://example", TMS_BASE_URL: "https://env.example" });
    createDbRateLimiter.mockReturnValue({ take: vi.fn() });
    createTmsClient.mockReturnValue({});

    const rt = await createTenantTmsRuntime({ apiKey: "k2", baseUrl: "https://override.example", ensure: false });

    expect(ensureTenant).not.toHaveBeenCalled();
    expect(createTmsClient).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: "https://override.example", tenantId: tenantIdFromApiKey("k2") }),
    );
    expect(rt.tenantId).toBe(tenantIdFromApiKey("k2"));
  });

  it("fails closed when DATABASE_URL missing and ensure is required", async () => {
    getEnv.mockReturnValue({ TMS_BASE_URL: "https://tms.example" });
    await expect(createTenantTmsRuntime({ apiKey: "k" })).rejects.toThrow(/DATABASE_URL/);
    expect(createTmsClient).not.toHaveBeenCalled();
  });
});
