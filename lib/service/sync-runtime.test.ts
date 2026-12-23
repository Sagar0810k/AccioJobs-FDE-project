import { beforeEach, describe, expect, it, vi } from "vitest";

const { getEnv, createTmsClient, createDbRateLimiter, ensureTenant, getSyncCursor, setSyncCursor, upsertShipment, syncNdrs } =
  vi.hoisted(() => ({
    getEnv: vi.fn(),
    createTmsClient: vi.fn(),
    createDbRateLimiter: vi.fn(),
    ensureTenant: vi.fn(),
    getSyncCursor: vi.fn(),
    setSyncCursor: vi.fn(),
    upsertShipment: vi.fn(),
    syncNdrs: vi.fn(),
  }));

vi.mock("@/lib/env", () => ({ getEnv }));
vi.mock("@/lib/tms/client", () => ({ createTmsClient }));
vi.mock("@/lib/tms/rate-limit", () => ({ createDbRateLimiter }));
vi.mock("./sync-db", () => ({
  ensureTenant,
  getSyncCursor,
  setSyncCursor,
  upsertShipment,
}));
vi.mock("./sync", () => ({
  syncNdrs,
}));

import { createHash } from "node:crypto";
import { runSyncRuntime } from "./sync-runtime";

describe("runSyncRuntime", () => {
  beforeEach(() => {
    getEnv.mockReset();
    createTmsClient.mockReset();
    createDbRateLimiter.mockReset();
    ensureTenant.mockReset();
    getSyncCursor.mockReset();
    setSyncCursor.mockReset();
    upsertShipment.mockReset();
    syncNdrs.mockReset();
  });

  it("wires tenant hash, DB rate limiter, bounded sync and returns counts only", async () => {
    getEnv.mockReturnValue({
      DATABASE_URL: "postgres://example",
      TMS_BASE_URL: "https://tms.example",
      TMS_API_KEY: "secret-key",
    });
    const limiter = { take: vi.fn() };
    createDbRateLimiter.mockReturnValue(limiter);
    const listNdrs = vi.fn();
    createTmsClient.mockReturnValue({ listNdrs });
    ensureTenant.mockResolvedValue(undefined);
    syncNdrs.mockResolvedValue({ page: 1, pagesProcessed: 1, upserted: 3, nextPage: null });

    const result = await runSyncRuntime({ perPage: 50, maxPages: 2 });

    const expectedTenant = createHash("sha256").update("secret-key").digest("hex");
    expect(ensureTenant).toHaveBeenCalledWith(expectedTenant);
    expect(createDbRateLimiter).toHaveBeenCalledTimes(1);
    expect(createTmsClient).toHaveBeenCalledWith({
      baseUrl: "https://tms.example",
      apiKey: "secret-key",
      tenantId: expectedTenant,
      limiter,
    });
    expect(syncNdrs).toHaveBeenCalledTimes(1);
    const deps = syncNdrs.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(deps.tenantId).toBe(expectedTenant);
    expect(deps.perPage).toBe(50);
    expect(deps.maxPages).toBe(2);
    expect(deps.status).toBe("open");
    expect(deps.listNdrs).toBeTypeOf("function");
    expect(deps.getCursor).toBe(getSyncCursor);
    expect(deps.setCursor).toBe(setSyncCursor);
    expect(deps.upsertShipment).toBe(upsertShipment);

    expect(result).toEqual({ pagesProcessed: 1, upserted: 3, nextPage: null });
    expect(JSON.stringify(result)).not.toContain("secret-key");
    expect(JSON.stringify(result)).not.toContain("postgres://");
  });

  it("throws when TMS_API_KEY missing (fail closed)", async () => {
    getEnv.mockReturnValue({ DATABASE_URL: "postgres://example", TMS_BASE_URL: "https://tms.example" });
    await expect(runSyncRuntime()).rejects.toThrow(/TMS_API_KEY/);
    expect(syncNdrs).not.toHaveBeenCalled();
  });

  it("throws when DATABASE_URL missing (fail closed)", async () => {
    getEnv.mockReturnValue({ TMS_API_KEY: "k", TMS_BASE_URL: "https://tms.example" });
    await expect(runSyncRuntime()).rejects.toThrow(/DATABASE_URL/);
    expect(syncNdrs).not.toHaveBeenCalled();
  });

  it("supports per-request apiKey (no env TMS_API_KEY) and scopes tenant", async () => {
    getEnv.mockReturnValue({
      DATABASE_URL: "postgres://example",
      TMS_BASE_URL: "https://tms.example",
      // TMS_API_KEY intentionally missing
    });
    const limiter = { take: vi.fn() };
    createDbRateLimiter.mockReturnValue(limiter);
    const listNdrs = vi.fn();
    createTmsClient.mockReturnValue({ listNdrs });
    ensureTenant.mockResolvedValue(undefined);
    syncNdrs.mockResolvedValue({ page: 1, pagesProcessed: 1, upserted: 2, nextPage: null });

    const result = await runSyncRuntime({ perPage: 10, maxPages: 1, apiKey: "eval-key" });

    const expectedTenant = createHash("sha256").update("eval-key").digest("hex");
    expect(ensureTenant).toHaveBeenCalledWith(expectedTenant);
    expect(createTmsClient).toHaveBeenCalledWith({
      baseUrl: "https://tms.example",
      apiKey: "eval-key",
      tenantId: expectedTenant,
      limiter,
    });
    const deps = syncNdrs.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(deps.tenantId).toBe(expectedTenant);
    expect(result).toEqual({ pagesProcessed: 1, upserted: 2, nextPage: null });
  });

  it("supports injected tmsClient+tenantId (no env key, no client construction)", async () => {
    getEnv.mockReturnValue({
      DATABASE_URL: "postgres://example",
      TMS_BASE_URL: "https://tms.example",
      // no TMS_API_KEY
    });
    const injected = { listNdrs: vi.fn() };
    ensureTenant.mockResolvedValue(undefined);
    syncNdrs.mockResolvedValue({ page: 1, pagesProcessed: 0, upserted: 0, nextPage: null });

    const result = await runSyncRuntime({
      tmsClient: injected as unknown as import("@/lib/tms/client").TmsClient,
      tenantId: "tenant_explicit",
      maxPages: 1,
    });

    expect(ensureTenant).toHaveBeenCalledWith("tenant_explicit");
    expect(createTmsClient).not.toHaveBeenCalled();
    const deps = syncNdrs.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(deps.tenantId).toBe("tenant_explicit");
    expect(result).toEqual({ pagesProcessed: 0, upserted: 0, nextPage: null });
  });
});
