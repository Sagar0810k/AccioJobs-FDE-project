import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";

const getEnv = vi.fn();
vi.mock("@/lib/env", () => ({ getEnv: () => getEnv() }));

import {
  authorizeOpsRequest,
  ensureBootstrapOpsUsers,
  getSessionActor,
  hashClientIp,
  loginOpsAgent,
  loginOpsSharedPassword,
  logoutOpsSession,
  parseBootstrapUsers,
  SESSION_TTL_MS,
} from "./ops-auth-db";
import { hashPassword, hashSessionToken } from "./ops-auth";

const NOW = new Date("2026-12-25T10:00:00.000Z");
const PASSWORD_HASH = hashPassword("correct-horse");

type Lockout = {
  user_fails: number | string;
  user_last: string | null;
  ip_fails: number | string;
  ip_last: string | null;
};

type UserRow = {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: string;
  active: boolean;
};

function makeDb(options: {
  user?: UserRow | null;
  lockout?: Partial<Lockout>;
  session?: { id: string; username: string; display_name: string; role: string } | null;
} = {}) {
  const lockout: Lockout = {
    user_fails: 0,
    user_last: null,
    ip_fails: 0,
    ip_last: null,
    ...options.lockout,
  };
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params });
    if (sql.includes("from ops_login_attempts")) return { rows: [lockout], rowCount: 1 };
    if (sql.includes("from ops_users where lower(username)")) {
      return { rows: options.user ? [options.user] : [], rowCount: options.user ? 1 : 0 };
    }
    if (sql.includes("insert into ops_login_attempts")) return { rows: [], rowCount: 1 };
    if (sql.includes("delete from ops_login_attempts")) return { rows: [], rowCount: 0 };
    if (sql.includes("insert into ops_sessions")) return { rows: [], rowCount: 1 };
    if (sql.includes("delete from ops_sessions")) return { rows: [], rowCount: 1 };
    if (sql.includes("from ops_sessions s")) return { rows: options.session ? [options.session] : [], rowCount: 1 };
    if (sql.includes("insert into ops_users")) return { rows: [], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  return { db: { query } as unknown as Pick<Pool, "query">, query, calls };
}

const AGENT: UserRow = {
  id: "user-1",
  username: "priya",
  display_name: "Priya Sharma",
  password_hash: PASSWORD_HASH,
  role: "agent",
  active: true,
};

describe("parseBootstrapUsers", () => {
  it("parses comma and newline separated entries with optional display names", () => {
    const parsed = parseBootstrapUsers(
      " Priya:secret123:Priya Sharma , ravi:another1\nops:pass123:Name:With:Colon",
    );
    expect(parsed).toEqual([
      { username: "priya", password: "secret123", displayName: "Priya Sharma" },
      { username: "ravi", password: "another1", displayName: "ravi" },
      { username: "ops", password: "pass123", displayName: "Name:With:Colon" },
    ]);
  });

  it("skips malformed entries, short passwords and duplicate usernames", () => {
    const parsed = parseBootstrapUsers(
      "bad:x, :nopass, a:123456, good:123456, GOOD:654321, weird name:123456",
    );
    expect(parsed).toEqual([{ username: "good", password: "123456", displayName: "good" }]);
    expect(parseBootstrapUsers("")).toEqual([]);
    expect(parseBootstrapUsers(null)).toEqual([]);
  });
});

describe("authorizeOpsRequest", () => {
  beforeEach(() => {
    getEnv.mockReset();
    getEnv.mockReturnValue({ OPS_PASSWORD: "shared-secret" });
  });

  it("accepts the shared ops password after checking the lockout", async () => {
    const { db, query } = makeDb();
    const res = await authorizeOpsRequest(
      db,
      new Request("http://localhost/api/ops/metrics", { headers: { "x-ops-password": "shared-secret" } }),
      NOW,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.actor.kind).toBe("shared");
      expect(res.actor.username).toBe("shared");
    }
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("accepts a named agent bearer token and hashes the token before lookup", async () => {
    const { db, query } = makeDb({
      session: { id: "user-1", username: "priya", display_name: "Priya Sharma", role: "agent" },
    });
    const res = await authorizeOpsRequest(
      db,
      new Request("http://localhost/api/ops/metrics", { headers: { authorization: "Bearer raw-token" } }),
      NOW,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.actor).toEqual({
        id: "user-1",
        username: "priya",
        displayName: "Priya Sharma",
        role: "agent",
        kind: "agent",
      });
    }
    const params = query.mock.calls[0]?.[1] as unknown[];
    expect(params[0]).toBe(hashSessionToken("raw-token"));
    expect(params[0]).not.toBe("raw-token");
    expect(params[1]).toBe(NOW.toISOString());
  });

  it("rejects unknown tokens and missing credentials", async () => {
    const { db } = makeDb({ session: null });
    const bad = await authorizeOpsRequest(
      db,
      new Request("http://localhost/api/ops/metrics", { headers: { authorization: "Bearer nope" } }),
      NOW,
    );
    expect(bad.ok).toBe(false);

    const none = await authorizeOpsRequest(db, new Request("http://localhost/api/ops/metrics"), NOW);
    expect(none.ok).toBe(false);
  });

  it("does not accept a wrong shared password as a bearer token", async () => {
    const { db, query } = makeDb({ session: null });
    const res = await authorizeOpsRequest(
      db,
      new Request("http://localhost/api/ops/metrics", { headers: { authorization: "Bearer wrong" } }),
      NOW,
    );
    expect(res.ok).toBe(false);
    // session lookup, lockout check, failed attempt recorded
    expect(query).toHaveBeenCalledTimes(3);
  });
});

describe("getSessionActor", () => {
  it("returns null when the session row is missing", async () => {
    const { db } = makeDb({ session: null });
    expect(await getSessionActor(db, "token", NOW)).toBeNull();
  });
});

describe("loginOpsAgent", () => {
  beforeEach(() => {
    getEnv.mockReset();
    getEnv.mockReturnValue({ OPS_PASSWORD: "shared-secret" });
  });

  it("creates a session for valid credentials and resets failures", async () => {
    const { db, query } = makeDb({ user: AGENT });
    const res = await loginOpsAgent(db, { username: " Priya ", password: "correct-horse", ip: "1.2.3.4", now: NOW });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.token.length).toBeGreaterThanOrEqual(32);
      expect(res.expiresAt).toBe(new Date(NOW.getTime() + SESSION_TTL_MS).toISOString());
      expect(res.user).toEqual({ username: "priya", displayName: "Priya Sharma", role: "agent" });
    }
    const sessionCall = callsMatching(query, "insert into ops_sessions")[0];
    const sessionParams = sessionCall?.params as unknown[];
    expect(sessionParams[0]).toMatch(/^[a-f0-9]{64}$/);
    if (res.ok) expect(sessionParams[0]).toBe(hashSessionToken(res.token));
    expect(sessionParams[1]).toBe("user-1");
    const attemptCall = callsMatching(query, "insert into ops_login_attempts")[0];
    expect((attemptCall?.params as unknown[])[2]).toBe(true);
    expect(callsMatching(query, "delete from ops_login_attempts").length).toBe(1);
  });

  it("rejects a wrong password and records the failure", async () => {
    const { db, query } = makeDb({ user: AGENT });
    const res = await loginOpsAgent(db, { username: "priya", password: "wrong-password", ip: "1.2.3.4", now: NOW });
    expect(res).toEqual({ ok: false, error: "invalid_credentials" });
    expect(callsMatching(query, "insert into ops_sessions").length).toBe(0);
    const attemptCall = callsMatching(query, "insert into ops_login_attempts")[0];
    expect((attemptCall?.params as unknown[])[2]).toBe(false);
    expect(callsMatching(query, "delete from ops_login_attempts").length).toBe(0);
  });

  it("rejects an inactive user even with the correct password", async () => {
    const { db } = makeDb({ user: { ...AGENT, active: false } });
    const res = await loginOpsAgent(db, { username: "priya", password: "correct-horse", ip: "1.2.3.4", now: NOW });
    expect(res).toEqual({ ok: false, error: "invalid_credentials" });
  });

  it("rejects an unknown user without leaking whether the username exists", async () => {
    const { db, query } = makeDb({ user: null });
    const res = await loginOpsAgent(db, { username: "ghost", password: "correct-horse", ip: "1.2.3.4", now: NOW });
    expect(res).toEqual({ ok: false, error: "invalid_credentials" });
    expect(callsMatching(query, "insert into ops_sessions").length).toBe(0);
  });

  it("locks out after 5 failures for the username and reports retry seconds", async () => {
    const last = new Date(NOW.getTime() - 5 * 60_000).toISOString();
    const { db, query } = makeDb({
      user: AGENT,
      lockout: { user_fails: 5, user_last: last, ip_fails: 2, ip_last: last },
    });
    const res = await loginOpsAgent(db, { username: "priya", password: "correct-horse", ip: "1.2.3.4", now: NOW });
    expect(res.ok).toBe(false);
    if (!res.ok && res.error === "too_many_attempts") {
      expect(res.retryAfterSeconds).toBe(10 * 60);
    } else {
      throw new Error("expected too_many_attempts");
    }
    expect(callsMatching(query, "from ops_users").length).toBe(0);
    expect(callsMatching(query, "insert into ops_login_attempts").length).toBe(0);
    expect(callsMatching(query, "insert into ops_sessions").length).toBe(0);
  });

  it("locks out by hashed IP after 20 failures across usernames", async () => {
    const last = new Date(NOW.getTime() - 60_000).toISOString();
    const { db } = makeDb({
      user: AGENT,
      lockout: { user_fails: 1, user_last: last, ip_fails: 20, ip_last: last },
    });
    const res = await loginOpsAgent(db, { username: "other", password: "x", ip: "9.9.9.9", now: NOW });
    expect(res.ok).toBe(false);
    if (!res.ok && res.error === "too_many_attempts") {
      expect(res.retryAfterSeconds).toBe(14 * 60);
    } else {
      throw new Error("expected too_many_attempts");
    }
  });

  it("hashes the client IP before storing attempts", async () => {
    const { db, query } = makeDb({ user: AGENT });
    await loginOpsAgent(db, { username: "priya", password: "wrong-password", ip: "203.0.113.9", now: NOW });
    const attemptCall = callsMatching(query, "insert into ops_login_attempts")[0];
    const ipHash = (attemptCall?.params as unknown[])[1];
    expect(ipHash).toBe(hashClientIp("203.0.113.9"));
    expect(String(ipHash)).not.toContain("203.0.113.9");
  });
});

describe("loginOpsSharedPassword", () => {
  beforeEach(() => {
    getEnv.mockReset();
    getEnv.mockReturnValue({ OPS_PASSWORD: "shared-secret" });
  });

  it("accepts the configured shared password", async () => {
    const { db, query } = makeDb();
    const res = await loginOpsSharedPassword(db, { password: "shared-secret", ip: "1.2.3.4", now: NOW });
    expect(res).toEqual({ ok: true });
    const attemptCall = callsMatching(query, "insert into ops_login_attempts")[0];
    expect((attemptCall?.params as unknown[])[2]).toBe(true);
  });

  it("rejects a wrong shared password", async () => {
    const { db } = makeDb();
    const res = await loginOpsSharedPassword(db, { password: "wrong", ip: "1.2.3.4", now: NOW });
    expect(res).toEqual({ ok: false, error: "invalid_credentials" });
  });

  it("fails closed when OPS_PASSWORD is not configured", async () => {
    getEnv.mockReturnValue({});
    const { db } = makeDb();
    const res = await loginOpsSharedPassword(db, { password: "anything", ip: "1.2.3.4", now: NOW });
    expect(res).toEqual({ ok: false, error: "invalid_credentials" });
  });

  it("honours shared-password lockout", async () => {
    const last = new Date(NOW.getTime() - 60_000).toISOString();
    const { db, query } = makeDb({
      lockout: { user_fails: 5, user_last: last, ip_fails: 1, ip_last: last },
    });
    const res = await loginOpsSharedPassword(db, { password: "shared-secret", ip: "1.2.3.4", now: NOW });
    expect(res.ok).toBe(false);
    if (!res.ok && res.error === "too_many_attempts") {
      expect(res.retryAfterSeconds).toBe(14 * 60);
    } else {
      throw new Error("expected too_many_attempts");
    }
    expect(callsMatching(query, "insert into ops_login_attempts").length).toBe(0);
  });
});

describe("ensureBootstrapOpsUsers", () => {
  it("inserts parsed agents and leaves existing users untouched via on conflict do nothing", async () => {
    getEnv.mockReturnValue({ OPS_AGENT_USERS: "priya:secret123:Priya Sharma,ravi:another1" });
    const { db, query } = makeDb();
    const inserted = await ensureBootstrapOpsUsers(db);
    expect(inserted).toBe(2);
    const inserts = callsMatching(query, "insert into ops_users");
    expect(inserts.length).toBe(2);
    expect(inserts[0]?.sql).toContain("on conflict (username) do nothing");
    const params = inserts[0]?.params as unknown[];
    expect(params[0]).toBe("priya");
    expect(params[1]).toBe("Priya Sharma");
    expect(String(params[2])).toMatch(/^scrypt\$/);
  });
});

describe("logoutOpsSession", () => {
  it("deletes the hashed session token", async () => {
    const { db, query } = makeDb();
    await logoutOpsSession(db, "raw-token");
    const call = callsMatching(query, "delete from ops_sessions where token_hash")[0];
    expect((call?.params as unknown[])[0]).toBe(hashSessionToken("raw-token"));
  });
});

function callsMatching(query: ReturnType<typeof vi.fn>, needle: string) {
  return query.mock.calls
    .map((c) => ({ sql: String(c[0]), params: c[1] }))
    .filter((c) => c.sql.includes(needle));
}
