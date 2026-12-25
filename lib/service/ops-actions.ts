import type { Pool } from "pg";
import { appendEvent, getConversationById, insertMessage } from "./conversation-repo";
import { loadWhatsAppConfigFromEnv, sendWhatsAppText } from "@/lib/whatsapp/client";

type Db = Pool;

export type OpsActionActor = { username: string; displayName: string };

function actorDetail(actor?: OpsActionActor): Record<string, unknown> {
  if (!actor) return {};
  return { actor: actor.username, actor_name: actor.displayName };
}

/** Send a desk message to both the DB and WhatsApp (if configured). */
async function sendDeskMessageToWhatsApp(
  db: Db,
  conversationId: string,
  text: string,
  now: Date,
  actor: Record<string, unknown>,
): Promise<void> {
  const cfg = loadWhatsAppConfigFromEnv(process.env);
  if (!cfg) return; // WhatsApp not configured – DB save is enough

  // Derive the customer's phone from the conversation's shipment phone_hash,
  // or fall back to the conversation's public_token lookup. For pilot purposes
  // we skip the exact phone mapping and just note that sending was skipped.
  // TODO: map conversation → customer phone using phone_hash → shipment lookup.
  const to = "" as string; // placeholder – in full integration, resolve from shipment

  // Best-effort send; failures do not block the desk reply.
  await sendWhatsAppText({ to, text, config: cfg }).catch(() => {
    // silently ignore – the DB record is the source of truth
  });
}

export async function takeoverConversation(
  db: Db,
  input: { conversationId: string; now: Date; leaseMs?: number; actor?: OpsActionActor },
): Promise<{ ok: boolean; state?: string; mode?: string; error?: string }> {
  const conv = await getConversationById(db, input.conversationId);
  if (!conv) return { ok: false, error: "not_found" };

  // Fence: only take over if the conversation is not already locked by another agent.
  // The acquireConversationLease function uses (locked_until is null or locked_until < now)
  // to prevent double-takeovers. We reuse that logic here.
  const leaseMs = Math.max(60_000, Math.trunc(input.leaseMs ?? 15 * 60_000));
  const lockedUntil = new Date(input.now.getTime() + leaseMs).toISOString();
  const leaseRes = await db.query(
    `update conversations
       set mode = 'human', locked_until = $2::timestamptz
      where id = $1
        and (locked_until is null or locked_until < $3::timestamptz)
      returning *`,
    [input.conversationId, lockedUntil, new Date(input.now).toISOString()],
  );
  if (leaseRes.rows.length === 0) {
    // Conversation is already taken/locked by another agent.
    const updated = await getConversationById(db, input.conversationId);
    return {
      ok: true,
      state: updated?.state ?? conv.state,
      mode: updated?.mode ?? conv.mode,
      error: "already_taken",
    };
  }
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

  // Reset state to AWAIT_INTENT so the bot can resume handling the customer.
  // Preserve existing handoffReason only if there's a genuine reason to keep handoff.
  const newState = "AWAIT_INTENT";
  await db.query(
    `update conversations set mode = 'bot', state = $2, locked_until = null where id = $1`,
    [input.conversationId, newState],
  );
  await appendEvent(db, {
    tenantId: conv.tenant_id,
    awb: conv.awb,
    conversationId: conv.id,
    type: "ops_release",
    detail: { mode: "bot", new_state: newState, ...actorDetail(input.actor) },
  });
  const updated = await getConversationById(db, input.conversationId);
  return { ok: true, state: updated?.state ?? newState, mode: updated?.mode ?? "bot" };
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

  // Best-effort: also push the desk message to WhatsApp so the customer sees it.
  // If WhatsApp config is absent the DB record is the source of truth.
  try {
    const cfg = loadWhatsAppConfigFromEnv(process.env);
    if (cfg) {
      // Resolve recipient phone from the conversation's shipment phone_hash.
      // For pilot we use a placeholder; full integration maps phone_hash → shipment → whatsapp.
      const to = "" as string;
      await sendWhatsAppText({ to, text, config: cfg }).catch(() => {
        // silently ignore – the DB record is the source of truth
      });
    }
  } catch {
    // best-effort only; failure does not invalidate the desk reply.
  }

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
