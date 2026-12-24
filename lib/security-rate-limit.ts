type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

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

export function __resetRateLimitForTests(): void {
  buckets.clear();
}
