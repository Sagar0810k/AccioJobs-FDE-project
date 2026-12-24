import { beforeEach, describe, expect, it, vi } from "vitest";

const { getEnv, getPool, createTmsClient, createDbRateLimiter, runSyncRuntime, processOutboxBatch, processReminders, runKeepalivePing } = vi.hoisted(() => ({
  getEnv: vi.fn(),
  getPool: vi.fn(),
  createTmsClient: vi.fn(),
  createDbRateLimiter: vi.fn(),
  runSyncRuntime: vi.fn(),
  processOutboxBatch: vi.fn(),
  processReminders: vi.fn(),
  runKeepalivePing: vi.fn(),
}));

vi.mock("@/lib/env", () => ({ getEnv }));
vi.mock("@/lib/db", () => ({ getPool }));
vi.mock("@/lib/tms/client", () => ({ createTmsClient }));
vi.mock("@/lib/tms/rate-limit", () => ({ createDbRateLimiter }));
vi.mock("./sync-runtime", () => ({ runSyncRuntime }));
vi.mock("./orchestrator", () => ({ processOutboxBatch }));
vi.mock("./reminders", () => ({ processReminders }));
vi.mock("./keepalive", () => ({ runKeepalivePing }));

import { createHash } from "node:crypto";
import { runTick } from "./tick";

describe("runTick", () => {
  beforeEach(() => {
    getEnv.mockReset();
    getPool.mockReset();
    createTmsClient.mockReset();
    createDbRateLimiter.mockReset();
    runSyncRuntime.mockReset();
    processOutboxBatch.mockReset();
    processReminders.mockReset();
    runKeepalivePing.mockReset();
    runKeepalivePing.mockResolvedValue({ ok: true, insertedId: 1, deleted: 1 });
  });

  it("uses env key by default and scopes sync+outbox+reminders to same tenant", async () => {
    getEnv.mockReturnValue({ DATABASE_URL: "postgres://example", TMS_BASE_URL: "https://tms.example", TMS_API_KEY: "secret-key" });
    const limiter = { take: vi.fn() };
    createDbRateLimiter.mockReturnValue(limiter);
    const client = { reattempt: vi.fn() };
    createTmsClient.mockReturnValue(client);
    const db = { query: vi.fn() };
    getPool.mockReturnValue(db);
    runSyncRuntime.mockResolvedValue({ pagesProcessed: 1, upserted: 2, nextPage: null });
    processOutboxBatch.mockResolvedValue({ claimed: 1, done: 1, retryScheduled: 0, failed: 0 });
    processReminders.mockResolvedValue({ claimed: 1, sent: 1, skipped: 0 });

    const res = await runTick({ perPage: 10, maxPages: 1, outboxLimit: 5, now: new Date("2025-12-23T10:00:00Z") });

    const expectedTenant = createHash("sha256").update("secret-key").digest("hex");
    expect(runSyncRuntime).toHaveBeenCalledWith({
      perPage: 10,
      maxPages: 1,
      apiKey: "secret-key",
      tenantId: expectedTenant,
      tmsClient: undefined,
    });
    expect(createTmsClient).toHaveBeenCalledWith({
      baseUrl: "https://tms.example",
      apiKey: "secret-key",
      tenantId: expectedTenant,
      limiter,
    });
    expect(processOutboxBatch).toHaveBeenCalledWith({
      limit: 5,
      now: new Date("2025-12-23T10:00:00Z"),
      db,
      tmsClient: client,
    });
    expect(processReminders).toHaveBeenCalledWith({
      db,
      now: new Date("2025-12-23T10:00:00Z"),
      limit: 25,
    });
    expect(res.sync.upserted).toBe(2);
    expect(res.reminders).toEqual({ claimed: 1, sent: 1, skipped: 0 });
  });

  it("supports per-request apiKey injection (no env TMS_API_KEY)", async () => {
    getEnv.mockReturnValue({ DATABASE_URL: "postgres://example", TMS_BASE_URL: "https://tms.example" });
    const limiter = { take: vi.fn() };
    createDbRateLimiter.mockReturnValue(limiter);
    const client = { reattempt: vi.fn() };
    createTmsClient.mockReturnValue(client);
    const db = { query: vi.fn() };
    getPool.mockReturnValue(db);
    runSyncRuntime.mockResolvedValue({ pagesProcessed: 0, upserted: 0, nextPage: null });
    processOutboxBatch.mockResolvedValue({ claimed: 0, done: 0, retryScheduled: 0, failed: 0 });
    processReminders.mockResolvedValue({ claimed: 0, sent: 0, skipped: 0 });

    await runTick({ apiKey: "eval-key", outboxLimit: 2 });

    const expectedTenant = createHash("sha256").update("eval-key").digest("hex");
    expect(runSyncRuntime).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "eval-key", tenantId: expectedTenant }));
    expect(createTmsClient).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "eval-key", tenantId: expectedTenant }));
    expect(processReminders).toHaveBeenCalled();
  });

  it("supports injected tmsClient+tenantId without constructing a new client", async () => {
    getEnv.mockReturnValue({ DATABASE_URL: "postgres://example", TMS_BASE_URL: "https://tms.example" });
    const injected = { reattempt: vi.fn() } as unknown as import("@/lib/tms/client").TmsClient;
    const db = { query: vi.fn() };
    getPool.mockReturnValue(db);
    runSyncRuntime.mockResolvedValue({ pagesProcessed: 0, upserted: 0, nextPage: null });
    processOutboxBatch.mockResolvedValue({ claimed: 0, done: 0, retryScheduled: 0, failed: 0 });
    processReminders.mockResolvedValue({ claimed: 0, sent: 0, skipped: 0 });

    await runTick({ tmsClient: injected, tenantId: "tenant_explicit", outboxLimit: 1 });

    expect(createTmsClient).not.toHaveBeenCalled();
    expect(runSyncRuntime).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant_explicit", tmsClient: injected }));
    expect(processOutboxBatch).toHaveBeenCalledWith(expect.objectContaining({ tmsClient: injected, db }));
    expect(processReminders).toHaveBeenCalledWith(expect.objectContaining({ db, limit: 25 }));
  });

  it("still drains outbox/reminders/keepalive when no env TMS_API_KEY exists", async () => {
    getEnv.mockReturnValue({ DATABASE_URL: "postgres://example", TMS_BASE_URL: "https://tms.example" });
    const db = { query: vi.fn() };
    getPool.mockReturnValue(db);
    processOutboxBatch.mockResolvedValue({ claimed: 1, done: 1, retryScheduled: 0, failed: 0 });
    processReminders.mockResolvedValue({ claimed: 0, sent: 0, skipped: 0 });

    const res = await runTick({ outboxLimit: 5, now: new Date("2026-12-24T10:00:00Z") });

    expect(runSyncRuntime).not.toHaveBeenCalled();
    expect(createTmsClient).not.toHaveBeenCalled();
    expect(processOutboxBatch).toHaveBeenCalledWith({
      limit: 5,
      now: new Date("2026-12-24T10:00:00Z"),
      db,
      tmsClient: null,
    });
    expect(processReminders).toHaveBeenCalled();
    expect(runKeepalivePing).toHaveBeenCalled();
    expect(res.sync).toEqual({ pagesProcessed: 0, upserted: 0, nextPage: null });
    expect(res.outbox.done).toBe(1);
  });
});
