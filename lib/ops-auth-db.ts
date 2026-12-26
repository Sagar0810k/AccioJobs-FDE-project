import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { getEnv } from "@/lib/env";
import {
  extractBearerToken,
  hashPassword,
  hashSessionToken,
  isOpsAuthorized,
  verifyPassword,
} from "./ops-auth";

type DbQueryer = Pick<Pool, "query"> | Pick<PoolClient, "query">;

export type OpsActor = {
  id: string | null;
  username: string;
  displayName: string;
  role: string;
  kind: "agent" | "shared";
};

export type OpsAuthResult = { ok: true; actor: OpsActor } | { ok: false };

export const LOGIN_MAX_USER_FAILS = 5;
export const LOGIN_MAX_IP_FAILS = 20;
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const SESSION_TTL_MS = 12 * 60 * 60_000;

const DUMMY_HASH = hashPassword("not-a-real-password");

export function hashClientIp(ip: string): string {
  return createHash("sha256").update(`ops-login:${ip}`).digest("hex");
}

function sharedActor(): OpsActor {
  return {
    id: null,
    username: "shared",
    displayName: "Shared ops password",
    role: "legacy",
    kind: "shared",
  };
}

/**
 * Authorizes an ops API request.
 * Accepts either the legacy shared OPS_PASSWORD (header/bearer/basic) or a named
 * agent session token stored in ops_sessions.
 */
export async function authorizeOpsRequest(
  db: DbQueryer,
  request: Request,
  now: Date = new Date(),
): Promise<OpsAuthResult> {
  if (!request.headers.get("x-ops-password") && !request.headers.get("authorization")) return { ok: false };
  const shared = isOpsAuthorized(request);
  const token = extractBearerToken(request);
  if (!shared && token) {
    const actor = await getSessionActor(db, token, now);
    if (actor) return { ok: true, actor };
  }
  // Same lockout as the login form, counted per IP, so the password can't be guessed here.
  const ipHash = hashClientIp(request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown");
  const key = `api:${ipHash}`;
  if ((await checkLockout(db, key, ipHash, now)).locked) return { ok: false };
  if (shared) return { ok: true, actor: sharedActor() };
  await recordAttempt(db, { username: key, ipHash, success: false, now });
  return { ok: false };
}

export async function getSessionActor(
  db: DbQueryer,
  token: string,
  now: Date = new Date(),
): Promise<OpsActor | null> {
  const tokenHash = hashSessionToken(token);
  const res = await db.query<{
    id: string;
    username: string;
    display_name: string;
    role: string;
  }>(
    `select u.id, u.username, u.display_name, u.role
     from ops_sessions s
     join ops_users u on u.id = s.user_id
     where s.token_hash = $1
       and s.expires_at > $2::timestamptz
       and u.active = true
     limit 1`,
    [tokenHash, now.toISOString()],
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    kind: "agent",
  };
}

export type BootstrapUser = { username: string; password: string; displayName: string };

/** Parses OPS_AGENT_USERS: comma/newline separated "username:password[:Display Name]". */
export function parseBootstrapUsers(raw: string | undefined | null): BootstrapUser[] {
  if (!raw) return [];
  const out: BootstrapUser[] = [];
  for (const entry of raw.split(/[,\n]+/)) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(":");
    if (parts.length < 2) continue;
    const username = (parts[0] ?? "").trim().toLowerCase();
    const password = parts[1] ?? "";
    const displayName = parts.slice(2).join(":").trim() || username;
    if (!/^[a-z0-9._-]{2,40}$/.test(username)) continue;
    if (password.length < 6 || password.length > 200) continue;
    if (out.some((u) => u.username === username)) continue;
    out.push({ username, password, displayName: displayName.slice(0, 80) });
  }
  return out;
}

/**
 * Inserts bootstrap agents from OPS_AGENT_USERS if they do not already exist.
 * Existing users are left untouched (password changes are an explicit admin action).
 */
export async function ensureBootstrapOpsUsers(db: DbQueryer): Promise<number> {
  const users = parseBootstrapUsers(getEnv().OPS_AGENT_USERS);
  let inserted = 0;
  for (const u of users) {
    const res = await db.query(
      `insert into ops_users (username, display_name, password_hash, role, active)
       values ($1, $2, $3, 'agent', true)
       on conflict (username) do nothing`,
      [u.username, u.displayName, hashPassword(u.password)],
    );
    inserted += res.rowCount ?? 0;
  }
  return inserted;
}

type LoginInput = { username: string; password: string; ip: string; now: Date };

export type LoginResult =
  | {
      ok: true;
      token: string;
      expiresAt: string;
      user: { username: string; displayName: string; role: string };
    }
  | { ok: false; error: "invalid_credentials" }
  | { ok: false; error: "too_many_attempts"; retryAfterSeconds: number };

type LockoutCheck = { locked: false } | { locked: true; retryAfterSeconds: number };

function safeEqualText(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

async function checkLockout(
  db: DbQueryer,
  username: string,
  ipHash: string,
  now: Date,
): Promise<LockoutCheck> {
  const windowStartIso = new Date(now.getTime() - LOGIN_WINDOW_MS).toISOString();
  const attempts = await db.query<{
    user_fails: number | string | null;
    user_last: string | null;
    ip_fails: number | string | null;
    ip_last: string | null;
  }>(
    `select
       count(*) filter (where lower(username) = lower($1)) as user_fails,
       max(attempted_at) filter (where lower(username) = lower($1)) as user_last,
       count(*) filter (where ip_hash = $2) as ip_fails,
       max(attempted_at) filter (where ip_hash = $2) as ip_last
     from ops_login_attempts
     where success = false and attempted_at > $3::timestamptz`,
    [username, ipHash, windowStartIso],
  );
  const a = attempts.rows[0];
  const userFails = Number(a?.user_fails ?? 0);
  const ipFails = Number(a?.ip_fails ?? 0);
  const userLocked = userFails >= LOGIN_MAX_USER_FAILS;
  const ipLocked = ipFails >= LOGIN_MAX_IP_FAILS;
  if (!userLocked && !ipLocked) return { locked: false };
  const lastIso = userLocked ? a?.user_last : a?.ip_last;
  const lastMs = lastIso ? Date.parse(lastIso) : now.getTime();
  const unlockAt = (Number.isFinite(lastMs) ? lastMs : now.getTime()) + LOGIN_WINDOW_MS;
  const retryAfterSeconds = Math.max(1, Math.ceil((unlockAt - now.getTime()) / 1000));
  return { locked: true, retryAfterSeconds };
}

async function recordAttempt(
  db: DbQueryer,
  input: { username: string; ipHash: string; success: boolean; now: Date },
): Promise<void> {
  await db.query(
    `insert into ops_login_attempts (username, ip_hash, success, attempted_at)
     values ($1, $2, $3, $4::timestamptz)`,
    [input.username.slice(0, 80), input.ipHash, input.success, input.now.toISOString()],
  );
  if (input.success) {
    // A successful sign-in resets earlier failures for that username.
    await db
      .query(`delete from ops_login_attempts where success = false and lower(username) = lower($1)`, [
        input.username,
      ])
      .catch(() => {
        // best-effort cleanup
      });
  }
}

export type SharedLoginResult =
  | { ok: true }
  | { ok: false; error: "invalid_credentials" }
  | { ok: false; error: "too_many_attempts"; retryAfterSeconds: number };

/**
 * Legacy shared OPS_PASSWORD sign-in, with the same attempt lockout as named agents.
 * Password comparisons are constant-time over digests (no length leak).
 */
export async function loginOpsSharedPassword(
  db: DbQueryer,
  input: { password: string; ip: string; now: Date },
): Promise<SharedLoginResult> {
  const username = "__shared__";
  const ipHash = hashClientIp(input.ip);
  const lock = await checkLockout(db, username, ipHash, input.now);
  if (lock.locked) return { ok: false, error: "too_many_attempts", retryAfterSeconds: lock.retryAfterSeconds };

  const configured = getEnv().OPS_PASSWORD ?? "";
  const success = configured.length > 0 && safeEqualText(input.password, configured);
  await recordAttempt(db, { username, ipHash, success, now: input.now });
  if (!success) return { ok: false, error: "invalid_credentials" };
  return { ok: true };
}

export async function loginOpsAgent(db: DbQueryer, input: LoginInput): Promise<LoginResult> {
  const username = input.username.trim().toLowerCase();
  const ipHash = hashClientIp(input.ip);
  const nowIso = input.now.toISOString();

  // Lockout check before verifying the password. Locked attempts are not recorded
  // (so retrying cannot extend the lock indefinitely).
  const lock = await checkLockout(db, username, ipHash, input.now);
  if (lock.locked) {
    return { ok: false, error: "too_many_attempts", retryAfterSeconds: lock.retryAfterSeconds };
  }

  const userRes = await db.query<{
    id: string;
    username: string;
    display_name: string;
    password_hash: string;
    role: string;
    active: boolean;
  }>(
    `select id, username, display_name, password_hash, role, active
     from ops_users where lower(username) = lower($1) limit 1`,
    [username],
  );
  const user = userRes.rows[0] ?? null;
  const passwordOk = verifyPassword(input.password, user?.password_hash ?? DUMMY_HASH);
  const success = Boolean(user && user.active && passwordOk);

  await recordAttempt(db, { username, ipHash, success, now: input.now });

  if (!success || !user) {
    return { ok: false, error: "invalid_credentials" };
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(input.now.getTime() + SESSION_TTL_MS).toISOString();
  await db.query(
    `insert into ops_sessions (token_hash, user_id, created_at, expires_at, last_seen_at)
     values ($1, $2, $3::timestamptz, $4::timestamptz, $3::timestamptz)`,
    [hashSessionToken(token), user.id, nowIso, expiresAt],
  );
  await db.query(`delete from ops_sessions where expires_at <= $1::timestamptz`, [nowIso]).catch(() => {
    // best-effort cleanup
  });

  return {
    ok: true,
    token,
    expiresAt,
    user: { username: user.username, displayName: user.display_name, role: user.role },
  };
}

export async function logoutOpsSession(db: DbQueryer, token: string): Promise<void> {
  await db.query(`delete from ops_sessions where token_hash = $1`, [hashSessionToken(token)]);
}
