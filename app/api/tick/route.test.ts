import { beforeEach, describe, expect, it, vi } from "vitest";

const getEnv = vi.fn();
vi.mock("@/lib/env", () => ({ getEnv: () => getEnv() }));

const runSyncRuntime = vi.fn();
vi.mock("@/lib/service/sync-runtime", () => ({
  runSyncRuntime: (...args: unknown[]) => runSyncRuntime(...args),
}));

import { POST } from "./route";

describe("POST /api/tick", () => {
  beforeEach(() => {
    getEnv.mockReset();
    runSyncRuntime.mockReset();
  });

  it("returns 401 when cron secret missing or unauthorized", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    const res = await POST(new Request("http://localhost/api/tick", { method: "POST" }));
    expect(res.status).toBe(401);
    expect(runSyncRuntime).not.toHaveBeenCalled();
  });

  it("returns 401 for wrong secret", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    const res = await POST(
      new Request("http://localhost/api/tick", {
        method: "POST",
        headers: { authorization: "Bearer wrong" },
      }),
    );
    expect(res.status).toBe(401);
    expect(runSyncRuntime).not.toHaveBeenCalled();
  });

  it("does not accept query secret", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    const res = await POST(
      new Request("http://localhost/api/tick?secret=secret", { method: "POST" }),
    );
    expect(res.status).toBe(401);
    expect(runSyncRuntime).not.toHaveBeenCalled();
  });

  it("runs bounded sync when authorized by bearer token and returns counts only", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    runSyncRuntime.mockResolvedValue({ pagesProcessed: 2, upserted: 5, nextPage: null });

    const res = await POST(
      new Request("http://localhost/api/tick", {
        method: "POST",
        headers: { authorization: "Bearer secret" },
      }),
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(runSyncRuntime).toHaveBeenCalledWith({ perPage: 50, maxPages: 2 });
    expect(body).toEqual({ ok: true, pagesProcessed: 2, upserted: 5, nextPage: null });
  });

  it("runs bounded sync when authorized by x-cron-secret header", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    runSyncRuntime.mockResolvedValue({ pagesProcessed: 1, upserted: 0, nextPage: 1 });

    const res = await POST(
      new Request("http://localhost/api/tick", {
        method: "POST",
        headers: { "x-cron-secret": "secret" },
      }),
    );

    expect(res.status).toBe(200);
    expect(runSyncRuntime).toHaveBeenCalledWith({ perPage: 50, maxPages: 2 });
  });
});
