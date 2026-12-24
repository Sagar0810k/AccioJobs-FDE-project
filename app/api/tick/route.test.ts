import { beforeEach, describe, expect, it, vi } from "vitest";

const getEnv = vi.fn();
vi.mock("@/lib/env", () => ({ getEnv: () => getEnv() }));

const runTick = vi.fn();
vi.mock("@/lib/service/tick", () => ({
  runTick: (...args: unknown[]) => runTick(...args),
}));

import { POST } from "./route";

describe("POST /api/tick", () => {
  beforeEach(() => {
    getEnv.mockReset();
    runTick.mockReset();
  });

  it("returns 401 when cron secret missing or unauthorized", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    const res = await POST(new Request("http://localhost/api/tick", { method: "POST" }));
    expect(res.status).toBe(401);
    expect(runTick).not.toHaveBeenCalled();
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
    expect(runTick).not.toHaveBeenCalled();
  });

  it("does not accept query secret", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    const res = await POST(
      new Request("http://localhost/api/tick?secret=secret", { method: "POST" }),
    );
    expect(res.status).toBe(401);
    expect(runTick).not.toHaveBeenCalled();
  });

  it("runs bounded sync+outbox+reminders when authorized by bearer token and returns counts only", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    runTick.mockResolvedValue({
      sync: { pagesProcessed: 2, upserted: 5, nextPage: null },
      outbox: { claimed: 3, done: 2, retryScheduled: 1, failed: 0 },
      reminders: { claimed: 1, sent: 1, skipped: 0 },
      keepalive: { ok: true, deleted: 1 },
    });

    const res = await POST(
      new Request("http://localhost/api/tick", {
        method: "POST",
        headers: { authorization: "Bearer secret" },
      }),
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(runTick).toHaveBeenCalledWith({ perPage: 50, maxPages: 2, outboxLimit: 25, reminderLimit: 25 });
    expect(body).toEqual({
      ok: true,
      sync: { pagesProcessed: 2, upserted: 5, nextPage: null },
      outbox: { claimed: 3, done: 2, retryScheduled: 1, failed: 0 },
      reminders: { claimed: 1, sent: 1, skipped: 0 },
      keepalive: { ok: true, deleted: 1 },
    });
  });

  it("runs bounded sync+outbox+reminders when authorized by x-cron-secret header", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    runTick.mockResolvedValue({
      sync: { pagesProcessed: 1, upserted: 0, nextPage: 1 },
      outbox: { claimed: 0, done: 0, retryScheduled: 0, failed: 0 },
      reminders: { claimed: 0, sent: 0, skipped: 0 },
      keepalive: { ok: true, deleted: 0 },
    });

    const res = await POST(
      new Request("http://localhost/api/tick", {
        method: "POST",
        headers: { "x-cron-secret": "secret" },
      }),
    );

    expect(res.status).toBe(200);
    expect(runTick).toHaveBeenCalledWith({ perPage: 50, maxPages: 2, outboxLimit: 25, reminderLimit: 25 });
  });

  it("returns 500 generic error on failure", async () => {
    getEnv.mockReturnValue({ CRON_SECRET: "secret" });
    runTick.mockRejectedValue(new Error("boom secret"));

    const res = await POST(
      new Request("http://localhost/api/tick", {
        method: "POST",
        headers: { authorization: "Bearer secret" },
      }),
    );
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body).toEqual({ ok: false, error: "tick_failed" });
  });
});
