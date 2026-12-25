import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

type DbQueryer = Pick<Pool, "query"> | Pick<PoolClient, "query">;

/**
 * In-memory limiter. Kept only for unit-level callers; request handlers must use
 * checkRateLimitShared so limits are shared across server instances.
 */
export function checkRateLimit(input: {
  key: string;
  limit: number;
  windowMs: number;
  now?: Date;
}): { ok: boolean; remaining: number; resetAt: number } {
  const now = (input.now ?? new Date()).getTime();
  const limit = Math.max(1, Math.trunc(input.limit));
  const windowMs = Math.max(1000, Math.trunc(input.windowMs));

  // Best-effort prune to avoid unbounded growth in long-lived processes.
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) {
      if (v.resetAt <= now) buckets.delete(k);
    }
    if (buckets.size > 5000) buckets.clear();
  }

  const existing = buckets.get(input.key);

  if (!existing || existing.resetAt <= now) {
    const resetAt = now + windowMs;
    buckets.set(input.key, { count: 1, resetAt });
    return { ok: true, remaining: Math.max(0, limit - 1), resetAt };
  }

  if (existing.count >= limit) {
    return { ok: false, remaining: 0, resetAt: existing.resetAt };
  }

  existing.count += 1;
  return { ok: true, remaining: Math.max(0, limit - existing.count), resetAt: existing.resetAt };
}

/** Hashes limiter key parts so raw IPs / tokens are never stored in the database. */
export function hashRateLimitKey(parts: Array<string | null | undefined>): string {
  return createHash("sha256").update(parts.map((p) => p ?? "").join("|")).digest("hex");
}

export type SharedRateLimitResult = {
  ok: boolean;
  remaining: number;
  retryAfterMs: number;
  unavailable?: boolean;
};

/**
 * DB-backed shared rate limiter (see take_rate_limit in migration 007).
 * Throws on database errors; use checkRateLimitSharedSafe in request handlers.
 */
export async function checkRateLimitShared(
  db: DbQueryer,
  input: { key: string; limit: number; windowMs: number; now?: Date },
): Promise<SharedRateLimitResult> {
  const now = input.now ?? new Date();
  const limit = Math.max(1, Math.trunc(input.limit));
  const windowMs = Math.max(1000, Math.trunc(input.windowMs));
  const res = await db.query<{ allowed: boolean; remaining: number | string; retry_after_ms: number | string }>(
    `select allowed, remaining, retry_after_ms
     from take_rate_limit($1, $2, $3, $4::timestamptz)`,
    [input.key, limit, windowMs, now.toISOString()],
  );
  const row = res.rows[0];
  if (!row) throw new Error("rate_limit_empty_result");
  return {
    ok: Boolean(row.allowed),
    remaining: Math.max(0, Number(row.remaining) || 0),
    retryAfterMs: Math.max(0, Number(row.retry_after_ms) || 0),
  };
}

/**
 * Fail closed: if the shared limiter cannot be reached, deny the request instead of
 * allowing unlimited traffic.
 */
export async function checkRateLimitSharedSafe(
  db: DbQueryer,
  input: { key: string; limit: number; windowMs: number; now?: Date },
): Promise<SharedRateLimitResult> {
  try {
    return await checkRateLimitShared(db, input);
  } catch {
    return { ok: false, remaining: 0, retryAfterMs: 60_000, unavailable: true };
  }
}

export function __resetRateLimitForTests(): void {
  buckets.clear();
}
