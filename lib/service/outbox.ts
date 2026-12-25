import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { actionToOutbox, type AgentAction } from "@/lib/agent/engine";
import { decryptJson, encryptJson } from "@/lib/security";

export type OutboxKind = "outcome" | "opt_out" | "reattempt_change";
export type OutboxActionName = "reattempt" | "address" | "prepaid" | "rto" | "opt_out";
export type OutboxStatus = "pending" | "processing" | "done" | "failed";

export type TmsIntent = {
  kind: OutboxKind;
  action: OutboxActionName;
  payload: Record<string, unknown>;
};

export type OutboxRow = {
  id: number;
  tenant_id: string | null;
  ndr_id: string | null;
  awb: string | null;
  conversation_id: string | null;
  kind: OutboxKind;
  action: OutboxActionName;
  payload: Record<string, unknown>;
  idempotency_key: string;
  status: OutboxStatus;
  tries: number;
  last_error: string | null;
  created_at: string;
  next_retry_at: string | null;
  claimed_at: string | null;
  last_attempt_at: string | null;
  claim_token: string | null;
};

type DbQueryer = Pick<Pool, "query"> | Pick<PoolClient, "query">;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v === undefined) continue; // match JSON.stringify object behavior
      out[key] = canonicalize(v);
    }
    return out;
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function buildOutboxIdempotencyKey(input: {
  tenantId: string;
  ndrId: string;
  action: OutboxActionName;
  payload: unknown;
}): string {
  const base = `${input.tenantId}|${input.ndrId}|${input.action}|${canonicalJson(input.payload)}`;
  return createHash("sha256").update(base).digest("hex");
}

export function agentActionToTmsIntent(
  action: AgentAction,
  ctx: { awb: string; city?: string | null },
  opts?: { postDoneReschedule?: boolean },
): TmsIntent | null {
  const mapped = actionToOutbox(action);
  if (!mapped) return null;

  switch (action.kind) {
    case "opt_out":
      return { kind: mapped.kind, action: mapped.action, payload: {} };
    case "reattempt":
      return {
        kind: opts?.postDoneReschedule ? "reattempt_change" : mapped.kind,
        action: mapped.action,
        payload: { date: action.date, slot: action.slot },
      };
    case "address_update":
      return {
        kind: mapped.kind,
        action: mapped.action,
        payload: {
          line1: action.line1,
          landmark: action.landmark,
          city: ctx.city ?? "",
          pincode: action.pincode,
        },
      };
    case "payment_mode":
      return {
        kind: mapped.kind,
        action: mapped.action,
        payload: { mode: action.mode },
      };
    case "rto":
      return {
        kind: mapped.kind,
        action: mapped.action,
        payload: { reason: action.reason },
      };
    case "handoff":
      return null;
    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

function encodeOutboxPayload(payload: unknown): string {
  // Encrypt sensitive payload at rest (address/pincode). Fail closed if encryption fails.
  return canonicalJson({ __enc: encryptJson(payload) });
}

export const OUTBOX_PAYLOAD_DECRYPT_FAILED = "__decrypt_failed" as const;

export function decodeOutboxPayload(payload: unknown): Record<string, unknown> {
  const rec = typeof payload === "object" && payload !== null && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : {};
  const enc = rec.__enc;
  if (typeof enc === "string" && enc) {
    try {
      const decoded = decryptJson<unknown>(enc);
      if (typeof decoded === "object" && decoded !== null && !Array.isArray(decoded)) {
        return decoded as Record<string, unknown>;
      }
      return { [OUTBOX_PAYLOAD_DECRYPT_FAILED]: true };
    } catch {
      return { [OUTBOX_PAYLOAD_DECRYPT_FAILED]: true };
    }
  }
  return rec;
}

export async function insertOutboxIntent(
  db: DbQueryer,
  input: {
    tenantId: string;
    ndrId: string;
    awb: string;
    conversationId: string;
    intent: TmsIntent;
    idempotencyKey: string;
  },
): Promise<{ row: OutboxRow; inserted: boolean }> {
  const insert = await db.query<OutboxRow>(
    `insert into outbox (
      tenant_id, ndr_id, awb, conversation_id, kind, action, payload, idempotency_key, status
    ) values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,'pending')
    on conflict (idempotency_key) do nothing
    returning *`,
    [
      input.tenantId,
      input.ndrId,
      input.awb,
      input.conversationId,
      input.intent.kind,
      input.intent.action,
      encodeOutboxPayload(input.intent.payload),
      input.idempotencyKey,
    ],
  );

  if (insert.rows[0]) {
    return { row: insert.rows[0], inserted: true };
  }

  const existing = await db.query<OutboxRow>(
    `select * from outbox where idempotency_key = $1 limit 1`,
    [input.idempotencyKey],
  );
  const row = existing.rows[0];
  if (!row) {
    throw new Error("Outbox insert conflict but existing row not found");
  }
  return { row, inserted: false };
}

export type ClaimedOutboxRow = OutboxRow & { claim_token: string };

export async function claimOutboxRowById(
  db: DbQueryer,
  input: { id: number; now: Date; claimToken?: string },
): Promise<ClaimedOutboxRow | null> {
  const claimToken = input.claimToken ?? randomUUID();
  const nowIso = input.now.toISOString();
  const res = await db.query<OutboxRow>(
    `update outbox
     set status = 'processing',
         claimed_at = $2::timestamptz,
         last_attempt_at = $2::timestamptz,
         claim_token = $3,
         tries = tries + 1
     where id = $1
       and status = 'pending'
       and (next_retry_at is null or next_retry_at <= $2::timestamptz)
     returning *`,
    [input.id, nowIso, claimToken],
  );
  const row = res.rows[0];
  return row ? { ...row, claim_token: claimToken } : null;
}

export async function getOutboxRowById(
  db: DbQueryer,
  id: number,
): Promise<OutboxRow | null> {
  const res = await db.query<OutboxRow>(`select * from outbox where id = $1 limit 1`, [id]);
  return res.rows[0] ?? null;
}

export async function claimOutboxBatch(
  db: DbQueryer,
  input: { limit: number; now?: Date; claimToken?: string; staleProcessingMs?: number },
): Promise<ClaimedOutboxRow[]> {
  const limit = Math.max(1, Math.min(100, Math.trunc(input.limit)));
  const claimToken = input.claimToken ?? randomUUID();
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const staleProcessingMs = Math.max(30_000, Math.trunc(input.staleProcessingMs ?? 120_000));
  const staleBeforeIso = new Date(now.getTime() - staleProcessingMs).toISOString();

  // Reclaim stale processing rows (crashed worker). Keep TMS idempotency key unchanged.
  await db.query(
    `update outbox
     set status = 'pending',
         claimed_at = null,
         claim_token = null,
         next_retry_at = coalesce(next_retry_at, $2::timestamptz)
     where status = 'processing'
       and claimed_at is not null
       and claimed_at < $1::timestamptz`,
    [staleBeforeIso, nowIso],
  );

  const res = await db.query<OutboxRow>(
    `with picked as (
      select id
      from outbox
      where status = 'pending'
        and (next_retry_at is null or next_retry_at <= $2::timestamptz)
      order by created_at asc
      for update skip locked
      limit $1
    )
    update outbox o
    set status = 'processing',
        claimed_at = $2::timestamptz,
        last_attempt_at = $2::timestamptz,
        claim_token = $3,
        tries = o.tries + 1
    from picked
    where o.id = picked.id
    returning o.*`,
    [limit, nowIso, claimToken],
  );

  return res.rows.map((row) => ({ ...row, claim_token: claimToken }));
}

export async function markOutboxDone(
  db: DbQueryer,
  input: { id: number; claimToken?: string },
): Promise<boolean> {
  if (input.claimToken) {
    const res = await db.query(
      `update outbox
       set status = 'done', claimed_at = null, claim_token = null, last_error = null
       where id = $1 and claim_token = $2`,
      [input.id, input.claimToken],
    );
    return (res.rowCount ?? 0) > 0;
  }
  const res = await db.query(
    `update outbox
     set status = 'done', claimed_at = null, claim_token = null, last_error = null
     where id = $1`,
    [input.id],
  );
  return (res.rowCount ?? 0) > 0;
}

export function nextOutboxRetryAt(tries: number, now: Date): Date {
  // tries is the attempt count AFTER claim increment. Keep backoff small & deterministic.
  const baseMs = 1000;
  const maxMs = 5 * 60 * 1000;
  const exp = Math.max(0, Math.trunc(tries) - 1);
  const delay = Math.min(maxMs, baseMs * Math.pow(2, Math.min(exp, 8)));
  return new Date(now.getTime() + delay);
}

export async function markOutboxRetry(
  db: DbQueryer,
  input: { id: number; claimToken?: string; error: string; nextRetryAt?: Date | null },
): Promise<boolean> {
  const nextRetryAt = input.nextRetryAt ?? null;
  const err = input.error.slice(0, 500);
  if (input.claimToken) {
    const res = await db.query(
      `update outbox
       set status = 'pending',
           claimed_at = null,
           claim_token = null,
           last_error = $2,
           next_retry_at = $3::timestamptz
       where id = $1 and claim_token = $4`,
      [input.id, err, nextRetryAt ? nextRetryAt.toISOString() : null, input.claimToken],
    );
    return (res.rowCount ?? 0) > 0;
  }
  const res = await db.query(
    `update outbox
     set status = 'pending',
         claimed_at = null,
         claim_token = null,
         last_error = $2,
         next_retry_at = $3::timestamptz
     where id = $1`,
    [input.id, err, nextRetryAt ? nextRetryAt.toISOString() : null],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function markOutboxFailedTerminal(
  db: DbQueryer,
  input: { id: number; claimToken?: string; error: string },
): Promise<boolean> {
  const err = input.error.slice(0, 500);
  if (input.claimToken) {
    const res = await db.query(
      `update outbox
       set status = 'failed', claimed_at = null, claim_token = null, last_error = $2
       where id = $1 and claim_token = $3`,
      [input.id, err, input.claimToken],
    );
    return (res.rowCount ?? 0) > 0;
  }
  const res = await db.query(
    `update outbox
     set status = 'failed', claimed_at = null, claim_token = null, last_error = $2
     where id = $1`,
    [input.id, err],
  );
  return (res.rowCount ?? 0) > 0;
}
