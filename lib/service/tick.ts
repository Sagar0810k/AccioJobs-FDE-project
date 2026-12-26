import { getEnv } from "@/lib/env";
import { getPool } from "@/lib/db";
import type { Pool } from "pg";
import { createTmsClient, type TmsClient } from "@/lib/tms/client";
import { createDbRateLimiter } from "@/lib/tms/rate-limit";
import { runSyncRuntime } from "./sync-runtime";
import { processOutboxBatch } from "./orchestrator";
import { tenantIdFromApiKey } from "./tms-runtime";
import { processReminders, type ProcessRemindersResult } from "./reminders";
import { runKeepalivePing } from "./keepalive";
import { contactNewShipments } from "./first-contact";

export type TickResult = {
  sync: { pagesProcessed: number; upserted: number; nextPage: number | null };
  outbox: { claimed: number; done: number; retryScheduled: number; failed: number };
  reminders: ProcessRemindersResult;
  keepalive: { ok: boolean; deleted: number };
};

export type TickOptions = {
  perPage?: number;
  maxPages?: number;
  outboxLimit?: number;
  reminderLimit?: number;
  now?: Date;
  /** Per-request API key (e.g. eval). When omitted, falls back to env TMS_API_KEY. */
  apiKey?: string;
  /** Precomputed tenant id; derived from apiKey when omitted. */
  tenantId?: string;
  /** Injected TMS client (skips env-key/client construction). */
  tmsClient?: TmsClient;
  /** Optional DB pool (tests/future). */
  db?: Pool;
};

/**
 * Server-only tick: bounded sync + bounded outbox drain + bounded reminders. No PII/secrets in result.
 */
export async function runTick(options?: TickOptions): Promise<TickResult> {
  const env = getEnv();
  const apiKey = options?.apiKey ?? env.TMS_API_KEY;
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");

  const tenantId = options?.tenantId ?? (apiKey ? tenantIdFromApiKey(apiKey) : null);
  const db = options?.db ?? getPool();
  const now = options?.now ?? new Date();

  let sync: TickResult["sync"] = { pagesProcessed: 0, upserted: 0, nextPage: null };
  let client: TmsClient | null = options?.tmsClient ?? null;

  if (tenantId && (apiKey || client)) {
    // A TMS outage must not stop the outbox and reminders below.
    sync = await runSyncRuntime({
      perPage: options?.perPage ?? 50,
      maxPages: options?.maxPages ?? 2,
      apiKey: apiKey ?? undefined,
      tenantId,
      tmsClient: client ?? undefined,
    }).catch(() => sync);
    if (!client) {
      client = createTmsClient({
        baseUrl: env.TMS_BASE_URL,
        apiKey: apiKey!,
        tenantId,
        limiter: createDbRateLimiter(),
      });
    }
  }

  // Outbox drain works from stored tenant keys even when no env TMS_API_KEY exists.
  const outbox = await processOutboxBatch({
    limit: options?.outboxLimit ?? 25,
    now,
    db,
    tmsClient: client,
  });

  if (tenantId) await contactNewShipments(db, { tenantId, limit: 25 }).catch(() => 0);

  const reminders = await processReminders({
    db,
    now,
    limit: options?.reminderLimit ?? 25,
  });

  const keepalive = await runKeepalivePing({ db, source: "tick", now }).catch(() => ({
    ok: false,
    deleted: 0,
  }));

  return { sync, outbox, reminders, keepalive };
}

/** Explicit per-tenant tick entrypoint (for eval/future routes). */
export async function runTickForTenant(
  options: TickOptions & { apiKey: string },
): Promise<TickResult> {
  return runTick(options);
}
