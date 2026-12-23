import { createHash } from "node:crypto";
import { getEnv } from "@/lib/env";
import { createTmsClient } from "@/lib/tms/client";
import { createDbRateLimiter } from "@/lib/tms/rate-limit";
import { ensureTenant, getSyncCursor, setSyncCursor, upsertShipment } from "./sync-db";
import { syncNdrs, type NdrListResponse } from "./sync";

export type SyncRuntimeResult = {
  pagesProcessed: number;
  upserted: number;
  nextPage: number | null;
};

/**
 * Server-only runtime wiring for NDR sync. No PII in logs/return values.
 */
export async function runSyncRuntime(options?: {
  perPage?: number;
  maxPages?: number;
}): Promise<SyncRuntimeResult> {
  const env = getEnv();
  const apiKey = env.TMS_API_KEY;
  if (!apiKey) throw new Error("TMS_API_KEY is not configured");
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");

  const tenantId = createHash("sha256").update(apiKey).digest("hex");
  await ensureTenant(tenantId);

  const client = createTmsClient({
    baseUrl: env.TMS_BASE_URL,
    apiKey,
    tenantId,
    limiter: createDbRateLimiter(),
  });

  const result = await syncNdrs({
    tenantId,
    listNdrs: (params) => client.listNdrs(params) as Promise<NdrListResponse>,
    upsertShipment,
    getCursor: getSyncCursor,
    setCursor: setSyncCursor,
    perPage: options?.perPage ?? 50,
    maxPages: options?.maxPages ?? 2,
    status: "open",
  });

  return {
    pagesProcessed: result.pagesProcessed,
    upserted: result.upserted,
    nextPage: result.nextPage,
  };
}
