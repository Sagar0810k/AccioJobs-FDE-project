import { beforeEach, describe, expect, it, vi } from "vitest";

const getPool = vi.fn();
vi.mock("@/lib/db", () => ({ getPool: () => getPool() }));

const ensureBootstrapOpsUsers = vi.fn();
const hashClientIp = vi.fn((ip: string) => `ip-hash-${ip.length}`);
const loginOpsAgent = vi.fn();
const loginOpsSharedPassword = vi.fn();
vi.mock("@/lib/ops-auth-db", () => ({
  ensureBootstrapOpsUsers: (...args: unknown[]) => ensureBootstrapOpsUsers(...args),
  hashClientIp: (...args: unknown[]) => hashClientIp(...(args as [string])),
  loginOpsAgent: (...args: unknown[]) => loginOpsAgent(...args),
  loginOpsSharedPassword: (...args: unknown[]) => loginOpsSharedPassword(...args),
}));

const checkRateLimitSharedSafe = vi.fn();
const hashRateLimitKey = vi.fn((parts: unknown[]) => `key:${parts.join("|")}`);
vi.mock("@/lib/security-rate-limit", () => ({
  checkRateLimitSharedSafe: (...args: unknown[]) => checkRateLimitSharedSafe(...args),
  hashRateLimitKey: (...args: unknown[]) => hashRateLimitKey(...(args as [unknown[]])),
}));

import { POST } from "./route";

function call(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request("http://localhost/api/ops/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

describe("POST /api/ops/auth/login", () => {
  const db = { query: vi.fn() };

  beforeEach(() => {
    getPool.mockReset();
    ensureBootstrapOpsUsers.mockReset();
    loginOpsAgent.mockReset();
    loginOpsSharedPassword.mockReset();
    checkRateLimitSharedSafe.mockReset();
    hashRateLimitKey.mockReset();
    hashClientIp.mockClear();
    hashRateLimitKey.mockImplementation((parts: unknown[]) => `key:${parts.join("|")}`);
    getPool.mockReturnValue(db);
    checkRateLimitSharedSafe.mockResolvedValue({ ok: true, remaining: 29, retryAfterMs: 0 });
    ensureBootstrapOpsUsers.mockResolvedValue(0);
  });

  it("returns 400 for invalid JSON", async () => {
    const res = await call("{not-json");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, error: "invalid_json" });
    expect(getPool).not.toHaveBeenCalled();
  });

  it("returns 400 for missing or oversized fields", async () => {
    expect((await call({ username: "", password: "" })).status).toBe(400);
    expect((await call({ username: "a".repeat(81), password: "x" })).status).toBe(400);
    expect((await call({ password: "x".repeat(201) })).status).toBe(400);
    const body = await (await call({})).json();
    expect(body).toEqual({ ok: false, error: "invalid_request" });
  });

  it("hashes the client IP into the rate-limit key", async () => {
    loginOpsSharedPassword.mockResolvedValue({ ok: true });
    await call({ password: "pw" }, { "x-forwarded-for": "203.0.113.9, 10.0.0.1" });
    expect(hashClientIp).toHaveBeenCalledWith("203.0.113.9");
    expect(hashRateLimitKey).toHaveBeenCalledWith(["ops:login", "ip-hash-11"]);
    const arg = checkRateLimitSharedSafe.mock.calls[0]![1] as {
      key: string;
      limit: number;
      windowMs: number;
    };
    expect(arg.key).toBe("key:ops:login|ip-hash-11");
    expect(arg.key).not.toContain("203.0.113.9");
    expect(arg.limit).toBe(30);
    expect(arg.windowMs).toBe(60_000);
  });

  it("fails closed with 503 when the shared limiter is unavailable", async () => {
    checkRateLimitSharedSafe.mockResolvedValue({
      ok: false,
      remaining: 0,
      retryAfterMs: 60_000,
      unavailable: true,
    });
    const res = await call({ password: "pw" });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: "rate_limit_unavailable" });
    expect(loginOpsSharedPassword).not.toHaveBeenCalled();
  });

  it("returns 429 with retry-after when the login rate limit is exceeded", async () => {
    checkRateLimitSharedSafe.mockResolvedValue({
      ok: false,
      remaining: 0,
      retryAfterMs: 12_300,
    });
    const res = await call({ password: "pw" });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("13");
    expect(await res.json()).toEqual({ ok: false, error: "too_many_attempts", retry_after_s: 13 });
    expect(loginOpsSharedPassword).not.toHaveBeenCalled();
  });

  it("logs in with the shared password when no username is given", async () => {
    loginOpsSharedPassword.mockResolvedValue({ ok: true });
    const res = await call({ password: "pw" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, mode: "shared" });
    expect(loginOpsAgent).not.toHaveBeenCalled();
    expect(ensureBootstrapOpsUsers).not.toHaveBeenCalled();
  });

  it("returns 401 for a wrong shared password", async () => {
    loginOpsSharedPassword.mockResolvedValue({ ok: false, error: "invalid_credentials" });
    const res = await call({ password: "wrong" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: "invalid_credentials" });
  });

  it("returns 429 when the shared password is locked out", async () => {
    loginOpsSharedPassword.mockResolvedValue({ ok: false, error: "too_many_attempts", retryAfterSeconds: 600 });
    const res = await call({ password: "pw" });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("600");
    expect(await res.json()).toEqual({ ok: false, error: "too_many_attempts", retry_after_s: 600 });
  });

  it("bootstraps and logs in a named agent", async () => {
    loginOpsAgent.mockResolvedValue({
      ok: true,
      token: "raw-token",
      expiresAt: "2026-12-25T22:00:00.000Z",
      user: { username: "priya", displayName: "Priya Sharma", role: "agent" },
    });
    const res = await call({ username: " Priya ", password: "correct-horse" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      mode: "agent",
      token: "raw-token",
      expires_at: "2026-12-25T22:00:00.000Z",
      user: { username: "priya", display_name: "Priya Sharma", role: "agent" },
    });
    expect(ensureBootstrapOpsUsers).toHaveBeenCalledWith(db);
    const arg = loginOpsAgent.mock.calls[0]![1] as { username: string; password: string; ip: string };
    expect(arg.username).toBe("Priya");
    expect(arg.password).toBe("correct-horse");
    expect(arg.ip).toBe("unknown");
    expect(loginOpsSharedPassword).not.toHaveBeenCalled();
  });

  it("returns 401 for bad agent credentials", async () => {
    loginOpsAgent.mockResolvedValue({ ok: false, error: "invalid_credentials" });
    const res = await call({ username: "priya", password: "wrong" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: "invalid_credentials" });
  });

  it("returns 429 when an agent is locked out", async () => {
    loginOpsAgent.mockResolvedValue({ ok: false, error: "too_many_attempts", retryAfterSeconds: 300 });
    const res = await call({ username: "priya", password: "wrong" });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ ok: false, error: "too_many_attempts", retry_after_s: 300 });
  });

  it("returns 500 when the database is unavailable", async () => {
    getPool.mockImplementation(() => {
      throw new Error("no db");
    });
    const res = await call({ password: "pw" });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, error: "internal_error" });
  });
});
