import type { Pool, PoolClient } from "pg";

type DbQueryer = Pick<Pool, "query"> | Pick<PoolClient, "query">;

export type ConversationMode = "bot" | "human";
export type ConversationStateName =
  | "AWAIT_INTENT"
  | "AWAIT_DETAILS"
  | "AWAIT_CONFIRM"
  | "DONE"
  | "HANDOFF"
  | "CLOSED"
  | "OPTED_OUT";

export type ConversationRow = {
  id: string;
  public_token: string;
  tenant_id: string | null;
  awb: string | null;
  ndr_id: string | null;
  language: string | null;
  state: ConversationStateName | string;
  mode: ConversationMode | string;
  context: Record<string, unknown>;
  attempts: number;
  handoff_reason: string | null;
  reminded_at: string | null;
  last_inbound_at: string | null;
  contacted_at: string | null;
  resolved_at: string | null;
  locked_until: string | null;
};

export type MessageRow = {
  id: number;
  conversation_id: string;
  sender: "customer" | "bot" | "agent" | string;
  body: string;
  meta: Record<string, unknown> | null;
  client_id: string | null;
  created_at: string;
};

export async function getConversationByPublicToken(
  db: DbQueryer,
  publicToken: string,
): Promise<ConversationRow | null> {
  const res = await db.query<ConversationRow>(
    `select * from conversations where public_token = $1 limit 1`,
    [publicToken],
  );
  return res.rows[0] ?? null;
}

export async function getConversationById(
  db: DbQueryer,
  id: string,
): Promise<ConversationRow | null> {
  try {
    const res = await db.query<ConversationRow>(`select * from conversations where id = $1 limit 1`, [id]);
    return res.rows[0] ?? null;
  } catch (err) {
    // Malformed uuid (22P02) is a lookup miss, not a server error.
    if (err && typeof err === "object" && (err as { code?: unknown }).code === "22P02") {
      return null;
    }
    throw err;
  }
}

export async function getConversationByTenantNdr(
  db: DbQueryer,
  input: { tenantId: string; ndrId: string },
): Promise<ConversationRow | null> {
  const res = await db.query<ConversationRow>(
    `select * from conversations where tenant_id = $1 and ndr_id = $2 limit 1`,
    [input.tenantId, input.ndrId],
  );
  return res.rows[0] ?? null;
}

export async function createConversation(
  db: DbQueryer,
  input: {
    publicToken: string;
    tenantId: string;
    awb: string;
    ndrId: string;
    language?: string | null;
    state: ConversationStateName;
    mode?: ConversationMode;
    context?: Record<string, unknown>;
    attempts?: number;
    lastInboundAt?: Date | null;
  },
): Promise<ConversationRow> {
  const res = await db.query<ConversationRow>(
    `insert into conversations (
      public_token, tenant_id, awb, ndr_id, language, state, mode, context, attempts, last_inbound_at
    ) values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10::timestamptz)
    returning *`,
    [
      input.publicToken,
      input.tenantId,
      input.awb,
      input.ndrId,
      input.language ?? null,
      input.state,
      input.mode ?? "bot",
      JSON.stringify(input.context ?? {}),
      input.attempts ?? 0,
      input.lastInboundAt ? input.lastInboundAt.toISOString() : null,
    ],
  );
  const row = res.rows[0];
  if (!row) throw new Error("createConversation failed");
  return row;
}

export async function acquireConversationLease(
  db: DbQueryer,
  input: { conversationId: string; now: Date; leaseMs?: number },
): Promise<ConversationRow | null> {
  const leaseMs = Math.max(1000, Math.trunc(input.leaseMs ?? 90_000));
  const nowIso = input.now.toISOString();
  const untilIso = new Date(input.now.getTime() + leaseMs).toISOString();
  const res = await db.query<ConversationRow>(
    `update conversations
     set locked_until = $2::timestamptz
     where id = $1
       and (locked_until is null or locked_until < $3::timestamptz)
     returning *`,
    [input.conversationId, untilIso, nowIso],
  );
  return res.rows[0] ?? null;
}

export async function releaseConversationLease(
  db: DbQueryer,
  input: { conversationId: string; lockedUntil?: string | null },
): Promise<boolean> {
  if (input.lockedUntil) {
    // Fencing: only the request that still owns this exact lease may release it.
    const res = await db.query(
      `update conversations set locked_until = null where id = $1 and locked_until = $2::timestamptz`,
      [input.conversationId, input.lockedUntil],
    );
    return (res.rowCount ?? 0) > 0;
  }
  const res = await db.query(`update conversations set locked_until = null where id = $1`, [input.conversationId]);
  return (res.rowCount ?? 0) > 0;
}

export async function insertMessage(
  db: DbQueryer,
  input: {
    conversationId: string;
    sender: "customer" | "bot" | "agent";
    body: string;
    meta?: Record<string, unknown> | null;
    clientId?: string | null;
  },
): Promise<{ row: MessageRow; inserted: boolean }> {
  const res = await db.query<MessageRow>(
    `insert into messages (conversation_id, sender, body, meta, client_id)
     values ($1,$2,$3,$4::jsonb,$5)
     on conflict (conversation_id, client_id) do nothing
     returning *`,
    [
      input.conversationId,
      input.sender,
      input.body,
      input.meta == null ? null : JSON.stringify(input.meta),
      input.clientId ?? null,
    ],
  );

  if (res.rows[0]) return { row: res.rows[0], inserted: true };

  // Conflict on (conversation_id, client_id) can only happen when clientId is non-null.
  if (input.clientId) {
    const existing = await db.query<MessageRow>(
      `select * from messages where conversation_id = $1 and client_id = $2 limit 1`,
      [input.conversationId, input.clientId],
    );
    if (existing.rows[0]) return { row: existing.rows[0], inserted: false };
  }

  throw new Error("insertMessage failed");
}

export async function getBotRepliesForClientId(
  db: DbQueryer,
  input: { conversationId: string; clientId: string },
): Promise<string[]> {
  // Find the inbound customer message for this client_id, then return bot replies after it
  // until the next customer message. Used for idempotent duplicate-turn responses.
  const inbound = await db.query<{ id: number }>(
    `select id from messages
     where conversation_id = $1 and client_id = $2 and sender = 'customer'
     order by id asc
     limit 1`,
    [input.conversationId, input.clientId],
  );
  const inboundId = inbound.rows[0]?.id;
  if (!inboundId) return [];

  const replies = await db.query<{ body: string }>(
    `select body from messages m
     where m.conversation_id = $1
       and m.sender = 'bot'
       and m.id > $2
       and not exists (
         select 1 from messages next_customer
         where next_customer.conversation_id = $1
           and next_customer.sender = 'customer'
           and next_customer.id > $2
           and next_customer.id < m.id
       )
     order by m.id asc`,
    [input.conversationId, inboundId],
  );
  return replies.rows.map((r) => r.body);
}

export async function appendEvent(
  db: DbQueryer,
  input: {
    tenantId?: string | null;
    awb?: string | null;
    conversationId?: string | null;
    type: string;
    detail?: Record<string, unknown> | null;
  },
): Promise<void> {
  await db.query(
    `insert into events (tenant_id, awb, conversation_id, type, detail)
     values ($1,$2,$3,$4,$5::jsonb)`,
    [
      input.tenantId ?? null,
      input.awb ?? null,
      input.conversationId ?? null,
      input.type,
      input.detail == null ? null : JSON.stringify(input.detail),
    ],
  );
}

export async function updateConversationState(
  db: DbQueryer,
  input: {
    conversationId: string;
    state: ConversationStateName;
    mode?: ConversationMode;
    language?: string | null;
    context?: Record<string, unknown>;
    attempts?: number;
    handoffReason?: string | null;
    lastInboundAt?: Date | null;
    resolvedAt?: Date | null;
  },
): Promise<ConversationRow | null> {
  const handoffReasonSet = input.handoffReason !== undefined;
  const res = await db.query<ConversationRow>(
    `update conversations
     set state = $2,
         mode = coalesce($3, mode),
         language = coalesce($4, language),
         context = coalesce($5::jsonb, context),
         attempts = coalesce($6, attempts),
         handoff_reason = case when $7::boolean then $8 else handoff_reason end,
         last_inbound_at = coalesce($9::timestamptz, last_inbound_at),
         resolved_at = coalesce($10::timestamptz, resolved_at)
     where id = $1
     returning *`,
    [
      input.conversationId,
      input.state,
      input.mode ?? null,
      input.language ?? null,
      input.context == null ? null : JSON.stringify(input.context),
      input.attempts ?? null,
      handoffReasonSet,
      input.handoffReason ?? null,
      input.lastInboundAt ? input.lastInboundAt.toISOString() : null,
      input.resolvedAt ? input.resolvedAt.toISOString() : null,
    ],
  );
  return res.rows[0] ?? null;
}

export async function listMessages(
  db: DbQueryer,
  input: { conversationId: string; limit?: number; afterId?: number },
): Promise<MessageRow[]> {
  const limit = Math.max(1, Math.min(500, Math.trunc(input.limit ?? 200)));
  const afterId =
    typeof input.afterId === "number" && Number.isFinite(input.afterId) && input.afterId >= 0
      ? Math.trunc(input.afterId)
      : null;

  if (afterId !== null) {
    const res = await db.query<MessageRow>(
      `select * from messages
       where conversation_id = $1 and id > $2
       order by id asc
       limit $3`,
      [input.conversationId, afterId, limit],
    );
    return res.rows;
  }

  // Initial load returns the latest messages (ascending) so long chats keep recent context.
  const res = await db.query<MessageRow>(
    `select * from (
       select * from messages
       where conversation_id = $1
       order by id desc
       limit $2
     ) recent
     order by id asc`,
    [input.conversationId, limit],
  );
  return res.rows;
}

export type ChatOrderSummary = {
  brand: string | null;
  awb: string | null;
  payment_mode: string | null;
  cod_amount: number | null;
  attempts: number;
  reason_code: string | null;
};

/**
 * Safe customer-facing order summary for the chat page. Only non-PII shipment fields
 * (no address/phone/name).
 */
export async function getChatOrderSummary(
  db: DbQueryer,
  conv: Pick<ConversationRow, "tenant_id" | "awb" | "attempts">,
): Promise<ChatOrderSummary | null> {
  if (!conv.tenant_id || !conv.awb) return null;
  const res = await db.query<{
    brand: string | null;
    awb: string | null;
    payment_mode: string | null;
    cod_amount: number | string | null;
    reason_code: string | null;
  }>(
    `select brand, awb, payment_mode, cod_amount, reason_code
     from shipments
     where tenant_id = $1 and awb = $2
     limit 1`,
    [conv.tenant_id, conv.awb],
  );
  const row = res.rows[0];
  if (!row) return null;
  const cod = row.cod_amount === null || row.cod_amount === undefined ? null : Number(row.cod_amount);
  return {
    brand: row.brand ?? null,
    awb: row.awb ?? conv.awb,
    payment_mode: row.payment_mode ?? null,
    cod_amount: cod !== null && Number.isFinite(cod) ? cod : null,
    attempts: Number.isFinite(Number(conv.attempts)) ? Math.max(0, Math.trunc(Number(conv.attempts))) : 0,
    reason_code: row.reason_code ?? null,
  };
}

export async function upsertOptOut(
  db: DbQueryer,
  input: { tenantId: string; phoneHash: string },
): Promise<void> {
  await db.query(
    `insert into opt_outs (tenant_id, phone_hash)
     values ($1, $2)
     on conflict (tenant_id, phone_hash) do nothing`,
    [input.tenantId, input.phoneHash],
  );
}

export async function isOptedOut(
  db: DbQueryer,
  input: { tenantId: string; phoneHash: string },
): Promise<boolean> {
  const res = await db.query(
    `select 1 from opt_outs where tenant_id = $1 and phone_hash = $2 limit 1`,
    [input.tenantId, input.phoneHash],
  );
  return (res.rowCount ?? 0) > 0;
}
