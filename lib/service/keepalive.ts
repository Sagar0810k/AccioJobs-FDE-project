import type { Pool } from "pg";
import { getPool } from "@/lib/db";

export type KeepaliveResult = { ok: boolean; insertedId?: number; deleted: number };

export async function runKeepalivePing(input: { db?: Pool; source?: string; now?: Date } = {}): Promise<KeepaliveResult> {
  const db = input.db ?? getPool();
  const source = (input.source ?? "tick").slice(0, 32);
  const now = (input.now ?? new Date()).toISOString();

  const ins = await db.query<{ id: number }>(
    `insert into keepalive_pings (source, created_at) values ($1, $2::timestamptz) returning id`,
    [source, now],
  );
  const insertedId = ins.rows[0]?.id;

  // Keep table tiny: delete rows older than 7 days and also delete the just-inserted row.
  const del = await db.query(
    `delete from keepalive_pings
     where id = $1
        or created_at < ($2::timestamptz - interval '7 days')`,
    [insertedId ?? -1, now],
  );

  return { ok: true, insertedId, deleted: del.rowCount ?? 0 };
}
