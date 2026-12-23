import { beforeEach, describe, expect, it, vi } from "vitest";

const getEnv = vi.fn();
vi.mock("@/lib/env", () => ({ getEnv: () => getEnv() }));

const runSyncRuntime = vi.fn();
vi.mock("@/lib/service/sync-runtime", () => ({
  runSyncRuntime: (...args: unknown[]) => runSyncRuntime(...args),
}));

import { POST } from "./route";

describe("POST /api/webhooks/tms", () => {
  beforeEach(() => {
    getEnv.mockReset();
    runSyncRuntime.mockReset();
  });

  it("returns 401 for forged/unauthorized request and does not sync", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    const res = await POST(
      new Request("http://localhost/api/webhooks/tms", {
        method: "POST",
        body: JSON.stringify({ awb: "A1", status: "fake" }),
      }),
    );

    expect(res.status).toBe(401);
    expect(runSyncRuntime).not.toHaveBeenCalled();
  });

  it("triggers bounded sync when authorized by header and ignores body", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    runSyncRuntime.mockResolvedValue({ pagesProcessed: 1, upserted: 2, nextPage: null });

    const res = await POST(
      new Request("http://localhost/api/webhooks/tms", {
        method: "POST",
        headers: { "x-cron-secret": "secret", "content-type": "application/json" },
        body: JSON.stringify({ malicious: true, awb: "SHOULD_NOT_BE_USED" }),
      }),
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(runSyncRuntime).toHaveBeenCalledTimes(1);
    expect(runSyncRuntime).toHaveBeenCalledWith({ perPage: 50, maxPages: 1 });
    expect(body).toEqual({ ok: true, accepted: true, pagesProcessed: 1, upserted: 2, nextPage: null });
  });

  it("accepts legacy query secret only as fallback", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    runSyncRuntime.mockResolvedValue({ pagesProcessed: 1, upserted: 0, nextPage: null });

    const res = await POST(
      new Request("http://localhost/api/webhooks/tms?secret=secret", { method: "POST" }),
    );

    expect(res.status).toBe(200);
    expect(runSyncRuntime).toHaveBeenCalledWith({ perPage: 50, maxPages: 1 });
  });

  it("prefers/accepts bearer header auth", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    runSyncRuntime.mockResolvedValue({ pagesProcessed: 1, upserted: 0, nextPage: null });

    const res = await POST(
      new Request("http://localhost/api/webhooks/tms", {
        method: "POST",
        headers: { authorization: "Bearer secret" },
      }),
    );

    expect(res.status).toBe(200);
  });
});
