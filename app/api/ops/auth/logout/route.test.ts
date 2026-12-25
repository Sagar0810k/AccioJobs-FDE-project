import { beforeEach, describe, expect, it, vi } from "vitest";

const getPool = vi.fn();
vi.mock("@/lib/db", () => ({ getPool: () => getPool() }));

const logoutOpsSession = vi.fn();
vi.mock("@/lib/ops-auth-db", () => ({
  logoutOpsSession: (...args: unknown[]) => logoutOpsSession(...args),
}));

import { POST } from "./route";

describe("POST /api/ops/auth/logout", () => {
  beforeEach(() => {
    getPool.mockReset();
    logoutOpsSession.mockReset();
    getPool.mockReturnValue({ query: vi.fn() });
    logoutOpsSession.mockResolvedValue(undefined);
  });

  it("deletes the bearer session and returns ok", async () => {
    const res = await POST(
      new Request("http://localhost/api/ops/auth/logout", {
        method: "POST",
        headers: { authorization: "Bearer raw-token" },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(logoutOpsSession).toHaveBeenCalledWith(expect.anything(), "raw-token");
  });

  it("returns ok without touching the DB when there is no bearer token", async () => {
    const res = await POST(new Request("http://localhost/api/ops/auth/logout", { method: "POST" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(logoutOpsSession).not.toHaveBeenCalled();
  });

  it("still returns ok when logout fails", async () => {
    logoutOpsSession.mockRejectedValue(new Error("db down"));
    const res = await POST(
      new Request("http://localhost/api/ops/auth/logout", {
        method: "POST",
        headers: { authorization: "Bearer raw-token" },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
