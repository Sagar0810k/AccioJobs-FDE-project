import { getEnv } from "@/lib/env";
import { createTmsClient, type TmsClient } from "@/lib/tms/client";
import { createDbRateLimiter } from "@/lib/tms/rate-limit";
import { ensureTenant, getSyncCursor, setSyncCursor, upsertShipment } from "./sync-db";
import { syncNdrs, type NdrListResponse } from "./sync";
import { tenantIdFromApiKey } from "./tms-runtime";

export type SyncRuntimeResult = {
  pagesProcessed: number;
  upserted: number;
  nextPage: number | null;
};

export type SyncRuntimeOptions = {
  perPage?: number;
  maxPages?: number;
  /** Per-request API key (e.g. eval). When omitted, falls back to env TMS_API_KEY. */
  apiKey?: string;
  /** Precomputed tenant id; derived from apiKey when omitted. */
  tenantId?: string;
  /** Injected TMS client (skips env-key/client construction). */
  tmsClient?: TmsClient;
};

/**
 * Server-only runtime wiring for NDR sync. No PII in logs/return values.
 */
export async function runSyncRuntime(options?: SyncRuntimeOptions): Promise<SyncRuntimeResult> {
  const env = getEnv();
  const apiKey = options?.apiKey ?? env.TMS_API_KEY;
  if (!apiKey && !options?.tmsClient) throw new Error("TMS_API_KEY is not configured");
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");

  const tenantId = options?.tenantId ?? (apiKey ? tenantIdFromApiKey(apiKey) : null);
  if (!tenantId) throw new Error("tenantId is required");
  await ensureTenant(tenantId);

  const client =
    options?.tmsClient ??
    createTmsClient({
      baseUrl: env.TMS_BASE_URL,
      apiKey: apiKey!,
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

/** Explicit per-tenant sync entrypoint (for eval/future routes). */
export async function runSyncForTenant(
  options: SyncRuntimeOptions & { apiKey: string },
): Promise<SyncRuntimeResult> {
  return runSyncRuntime(options);
}
