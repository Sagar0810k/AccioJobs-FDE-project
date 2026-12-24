import type { Pool, PoolClient } from "pg";
import { t } from "@/lib/agent/templates";
import type { Language } from "@/lib/agent/language";

type DbQueryer = Pick<Pool, "query"> | Pick<PoolClient, "query">;

export type ProcessRemindersResult = {
  claimed: number;
  sent: number;
  skipped: number;
};

type ReminderCandidate = {
  id: string;
  tenant_id: string | null;
  awb: string | null;
  language: string | null;
  state: string;
  phone_hash: string | null;
};

const REMINDER_ELIGIBLE_STATES = ["AWAIT_INTENT", "AWAIT_DETAILS", "AWAIT_CONFIRM"] as const;

function asLanguage(value: unknown): Language {
  return value === "hi" || value === "ta" || value === "hinglish" || value === "en" ? value : "en";
}

async function withTx<T>(db: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {
      // ignore rollback error
    }
    throw err;
  } finally {
    client.release();
  }
}

function isPool(db: DbQueryer): db is Pool {
  return typeof (db as Pool).connect === "function";
}

export async function processReminders(input: {
  db: DbQueryer;
  now: Date;
  limit?: number;
  leaseMs?: number;
  hours?: number;
}): Promise<ProcessRemindersResult> {
  const limit = Math.max(1, Math.min(100, Math.trunc(input.limit ?? 25)));
  const leaseMs = Math.max(1000, Math.trunc(input.leaseMs ?? 90_000));
  const hours = Math.max(1, Math.trunc(input.hours ?? 4));
  const nowIso = input.now.toISOString();
  const cutoffIso = new Date(input.now.getTime() - hours * 60 * 60 * 1000).toISOString();
  const leaseUntilIso = new Date(input.now.getTime() + leaseMs).toISOString();

  // Discovery only (no side effects). Actual claim is atomic per-row below.
  const candidates = await input.db.query<ReminderCandidate>(
    `select c.id, c.tenant_id, c.awb, c.language, c.state, s.phone_hash
     from conversations c
     left join shipments s on s.tenant_id = c.tenant_id and s.awb = c.awb
     where c.reminded_at is null
       and c.last_inbound_at is null
       and c.mode = 'bot'
       and c.state = any($1::text[])
       and c.contacted_at <= $2::timestamptz
       and (c.locked_until is null or c.locked_until < $3::timestamptz)
       and exists (
         select 1
         from shipments s_phone
         where s_phone.tenant_id = c.tenant_id and s_phone.awb = c.awb and s_phone.phone_hash is not null and s_phone.phone_hash <> ''
       )
       and not exists (
         select 1
         from shipments s2
         join opt_outs o on o.tenant_id = s2.tenant_id and o.phone_hash = s2.phone_hash
         where s2.tenant_id = c.tenant_id and s2.awb = c.awb
       )
     order by c.contacted_at asc
     limit $4`,
    [REMINDER_ELIGIBLE_STATES, cutoffIso, nowIso, limit],
  );

  let claimed = 0;
  let sent = 0;
  let skipped = 0;

  for (const cand of candidates.rows) {
    const did = await claimAndSendReminder(input.db, {
      candidate: cand,
      nowIso,
      cutoffIso,
      leaseUntilIso,
    });
    if (did === "claimed_sent") {
      claimed += 1;
      sent += 1;
    } else if (did === "claimed_skipped") {
      claimed += 1;
      skipped += 1;
    }
    // "missed" means lost race / no longer eligible - not counted as claimed.
  }

  return { claimed, sent, skipped };
}

type ClaimSendResult = "claimed_sent" | "claimed_skipped" | "missed";

async function claimAndSendReminder(
  db: DbQueryer,
  input: {
    candidate: ReminderCandidate;
    nowIso: string;
    cutoffIso: string;
    leaseUntilIso: string;
  },
): Promise<ClaimSendResult> {
  // Use a transaction when we have a Pool; otherwise run statements sequentially (tests/mock).
  if (isPool(db)) {
    return await withTx(db, async (tx) => claimAndSendReminderTx(tx, input));
  }
  return await claimAndSendReminderTx(db, input);
}

async function claimAndSendReminderTx(
  tx: DbQueryer,
  input: {
    candidate: ReminderCandidate;
    nowIso: string;
    cutoffIso: string;
    leaseUntilIso: string;
  },
): Promise<ClaimSendResult> {
  const c = input.candidate;
  // Atomic claim: sets reminded_at + lease. Prevents double-send on retry and reply race.
  const claimed = await tx.query<ReminderCandidate>(
    `update conversations c
     set reminded_at = $2::timestamptz,
         locked_until = $3::timestamptz
     where c.id = $1
       and c.reminded_at is null
       and c.last_inbound_at is null
       and c.mode = 'bot'
       and c.state = any($4::text[])
       and c.contacted_at <= $5::timestamptz
       and (c.locked_until is null or c.locked_until < $2::timestamptz)
       and exists (
         select 1
         from shipments s_phone
         where s_phone.tenant_id = c.tenant_id and s_phone.awb = c.awb and s_phone.phone_hash is not null and s_phone.phone_hash <> ''
       )
       and not exists (
         select 1
         from shipments s
         join opt_outs o on o.tenant_id = s.tenant_id and o.phone_hash = s.phone_hash
         where s.tenant_id = c.tenant_id and s.awb = c.awb
       )
     returning c.id, c.tenant_id, c.awb, c.language, c.state,
       (select s.phone_hash from shipments s where s.tenant_id = c.tenant_id and s.awb = c.awb limit 1) as phone_hash`,
    [c.id, input.nowIso, input.leaseUntilIso, REMINDER_ELIGIBLE_STATES, input.cutoffIso],
  );

  const row = claimed.rows[0];
  if (!row) return "missed";

  // Defensive opt-out check (state already excluded; table checked in SQL). Never send to opted_out.
  if (row.state === "OPTED_OUT") {
    await tx.query(`insert into events (tenant_id, awb, conversation_id, type, detail) values ($1,$2,$3,$4,$5::jsonb)`, [row.tenant_id, row.awb, row.id, "reminder_skipped_opted_out", JSON.stringify({ reason: "state" })]);
    await tx.query(`update conversations set locked_until = null where id = $1`, [row.id]);
    return "claimed_skipped";
  }
  if (row.tenant_id && typeof row.phone_hash === "string" && row.phone_hash.trim()) {
    const opt = await tx.query(`select 1 from opt_outs where tenant_id = $1 and phone_hash = $2 limit 1`, [row.tenant_id, row.phone_hash]);
    if ((opt.rowCount ?? 0) > 0) {
      await tx.query(`insert into events (tenant_id, awb, conversation_id, type, detail) values ($1,$2,$3,$4,$5::jsonb)`, [row.tenant_id, row.awb, row.id, "reminder_skipped_opted_out", JSON.stringify({ reason: "opt_out_table" })]);
      await tx.query(`update conversations set locked_until = null where id = $1`, [row.id]);
      return "claimed_skipped";
    }
  }

  const body = t(asLanguage(row.language), "reminder");
  await tx.query(
    `insert into messages (conversation_id, sender, body, meta) values ($1,'bot',$2,$3::jsonb)`,
    [row.id, body, JSON.stringify({ kind: "reminder" })],
  );
  await tx.query(
    `insert into events (tenant_id, awb, conversation_id, type, detail) values ($1,$2,$3,$4,$5::jsonb)`,
    [row.tenant_id, row.awb, row.id, "reminder_sent", JSON.stringify({ hours: 4 })],
  );
  // Release lease. reminded_at stays set (atomic, prevents double-send).
  await tx.query(`update conversations set locked_until = null where id = $1`, [row.id]);
  return "claimed_sent";
}
