import { createHash } from "node:crypto";
import { getEnv } from "@/lib/env";
import { getPool } from "@/lib/db";
import { createTmsClient } from "@/lib/tms/client";
import { createDbRateLimiter } from "@/lib/tms/rate-limit";
import { runSyncRuntime } from "./sync-runtime";
import { processOutboxBatch } from "./orchestrator";

export type TickResult = {
  sync: { pagesProcessed: number; upserted: number; nextPage: number | null };
  outbox: { claimed: number; done: number; retryScheduled: number; failed: number };
};

/**
 * Server-only tick: bounded sync + bounded outbox drain. No PII/secrets in result.
 */
export async function runTick(options?: {
  perPage?: number;
  maxPages?: number;
  outboxLimit?: number;
  now?: Date;
}): Promise<TickResult> {
  const env = getEnv();
  const apiKey = env.TMS_API_KEY;
  if (!apiKey) throw new Error("TMS_API_KEY is not configured");
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");

  const sync = await runSyncRuntime({ perPage: options?.perPage ?? 50, maxPages: options?.maxPages ?? 2 });

  const tenantId = createHash("sha256").update(apiKey).digest("hex");
  const client = createTmsClient({
    baseUrl: env.TMS_BASE_URL,
    apiKey,
    tenantId,
    limiter: createDbRateLimiter(),
  });

  const outbox = await processOutboxBatch({
    limit: options?.outboxLimit ?? 25,
    now: options?.now ?? new Date(),
    db: getPool(),
    tmsClient: client,
  });

  return { sync, outbox };
}
