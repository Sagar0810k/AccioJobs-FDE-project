import type { Pool } from "pg";
import { appendEvent, getConversationById, insertMessage } from "./conversation-repo";

type Db = Pool;

export async function takeoverConversation(
  db: Db,
  input: { conversationId: string; now: Date; leaseMs?: number },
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
    detail: { mode: "human" },
  });
  const updated = await getConversationById(db, input.conversationId);
  return { ok: true, state: updated?.state ?? conv.state, mode: updated?.mode ?? "human" };
}

export async function releaseConversation(
  db: Db,
  input: { conversationId: string; now: Date },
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
    detail: { mode: "bot" },
  });
  const updated = await getConversationById(db, input.conversationId);
  return { ok: true, state: updated?.state ?? conv.state, mode: updated?.mode ?? "bot" };
}

export async function sendDeskMessage(
  db: Db,
  input: { conversationId: string; text: string; now: Date },
): Promise<{ ok: boolean; error?: string; message?: { id: number; sender: string; body: string; created_at: string } }> {
  const conv = await getConversationById(db, input.conversationId);
  if (!conv) return { ok: false, error: "not_found" };
  const text = input.text.trim();
  if (!text) return { ok: false, error: "invalid_request" };
  if (text.length > 2000) return { ok: false, error: "invalid_request" };

  const inserted = await insertMessage(db, {
    conversationId: conv.id,
    sender: "agent",
    body: text,
    meta: { source: "ops_desk" },
  });

  await appendEvent(db, {
    tenantId: conv.tenant_id,
    awb: conv.awb,
    conversationId: conv.id,
    type: "desk_message",
    detail: { message_id: inserted.row.id },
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
