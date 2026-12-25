import type { Pool } from "pg";
import { appendEvent, getConversationById, insertMessage } from "./conversation-repo";

type Db = Pool;

export type OpsActionActor = { username: string; displayName: string };

function actorDetail(actor?: OpsActionActor): Record<string, unknown> {
  if (!actor) return {};
  return { actor: actor.username, actor_name: actor.displayName };
}

export async function takeoverConversation(
  db: Db,
  input: { conversationId: string; now: Date; leaseMs?: number; actor?: OpsActionActor },
): Promise<{ ok: boolean; state?: string; mode?: string; error?: string }> {
  const conv = await getConversationById(db, input.conversationId);
  if (!conv) return { ok: false, error: "not_found" };

  const leaseMs = Math.max(60_000, Math.trunc(input.leaseMs ?? 15 * 60_000));
  const lockedUntil = new Date(input.now.getTime() + leaseMs).toISOString();
  await db.query(
    `update conversations set mode = 'human', locked_until = $2::timestamptz where id = $1`,
    [input.conversationId, lockedUntil],
  );
  await appendEvent(db, {
    tenantId: conv.tenant_id,
    awb: conv.awb,
    conversationId: conv.id,
    type: "ops_takeover",
    detail: { mode: "human", ...actorDetail(input.actor) },
  });
  const updated = await getConversationById(db, input.conversationId);
  return { ok: true, state: updated?.state ?? conv.state, mode: updated?.mode ?? "human" };
}

export async function releaseConversation(
  db: Db,
  input: { conversationId: string; now: Date; actor?: OpsActionActor },
): Promise<{ ok: boolean; state?: string; mode?: string; error?: string }> {
  const conv = await getConversationById(db, input.conversationId);
  if (!conv) return { ok: false, error: "not_found" };

  await db.query(
    `update conversations set mode = 'bot', locked_until = null where id = $1`,
    [input.conversationId],
  );
  await appendEvent(db, {
    tenantId: conv.tenant_id,
    awb: conv.awb,
    conversationId: conv.id,
    type: "ops_release",
    detail: { mode: "bot", ...actorDetail(input.actor) },
  });
  const updated = await getConversationById(db, input.conversationId);
  return { ok: true, state: updated?.state ?? conv.state, mode: updated?.mode ?? "bot" };
}

export async function sendDeskMessage(
  db: Db,
  input: {
    conversationId: string;
    text: string;
    now: Date;
    actor?: OpsActionActor;
    clientId?: string | null;
  },
): Promise<{
  ok: boolean;
  error?: string;
  message?: { id: number; sender: string; body: string; created_at: string };
}> {
  const conv = await getConversationById(db, input.conversationId);
  if (!conv) return { ok: false, error: "not_found" };
  const text = input.text.trim();
  if (!text) return { ok: false, error: "invalid_request" };
  if (text.length > 2000) return { ok: false, error: "invalid_request" };

  const meta: Record<string, unknown> = { source: "ops_desk", ...actorDetail(input.actor) };
  const inserted = await insertMessage(db, {
    conversationId: conv.id,
    sender: "agent",
    body: text,
    meta,
    clientId: input.clientId ?? null,
  });

  await appendEvent(db, {
    tenantId: conv.tenant_id,
    awb: conv.awb,
    conversationId: conv.id,
    type: "desk_message",
    detail: { message_id: inserted.row.id, ...actorDetail(input.actor) },
  });

  return {
    ok: true,
    message: {
      id: inserted.row.id,
      sender: inserted.row.sender,
      body: inserted.row.body,
      created_at: inserted.row.created_at,
    },
  };
}
