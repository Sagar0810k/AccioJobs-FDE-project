import { getPool } from "@/lib/db";
import type { TmsRateLimiter } from "./types";

export function createDbRateLimiter(): TmsRateLimiter {
  return {
    async take(tenantKey: string) {
      const pool = getPool();
      const result = await pool.query<{ take_tms_token: number }>(
        "select take_tms_token($1) as take_tms_token",
        [tenantKey],
      );
      const waitMs = result.rows[0]?.take_tms_token ?? 0;
      return Math.max(0, Number(waitMs));
    },
  };
}
