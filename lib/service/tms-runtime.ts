import { createHash } from "node:crypto";
import { getEnv } from "@/lib/env";
import { createTmsClient, type TmsClient } from "@/lib/tms/client";
import { createDbRateLimiter } from "@/lib/tms/rate-limit";
import { ensureTenant } from "./sync-db";

export function tenantIdFromApiKey(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex");
}

export type TenantTmsRuntime = {
  tenantId: string;
  tmsClient: TmsClient;
};

/**
 * Creates a tenant-scoped TMS client from a supplied API key.
 * Ensures the tenant row exists (DB) and uses the DB-backed rate limiter.
 * No secrets are returned.
 */
export async function createTenantTmsRuntime(input: {
  apiKey: string;
  baseUrl?: string;
  ensure?: boolean;
}): Promise<TenantTmsRuntime> {
  const env = getEnv();
  const tenantId = tenantIdFromApiKey(input.apiKey);
  if (input.ensure !== false) {
    if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
    await ensureTenant(tenantId);
  }
  const tmsClient = createTmsClient({
    baseUrl: input.baseUrl ?? env.TMS_BASE_URL,
    apiKey: input.apiKey,
    tenantId,
    limiter: createDbRateLimiter(),
  });
  return { tenantId, tmsClient };
}
