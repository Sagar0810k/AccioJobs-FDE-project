import type { Pool } from "pg";
import { appendEvent, getConversationById, insertMessage } from "./conversation-repo";
import { decryptJson } from "@/lib/security";
import { sendTelegramText } from "@/lib/telegram";
import { loadWhatsAppConfigFromEnv, sendWhatsAppText } from "@/lib/whatsapp/client";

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
      ok: false,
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
  const newState = ["DONE", "CLOSED", "OPTED_OUT"].includes(conv.state) ? conv.state : "AWAIT_INTENT";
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

  const optedOut = await db.query(
    `select 1 from shipments s join opt_outs o on o.tenant_id = s.tenant_id and o.phone_hash = s.phone_hash
     where s.tenant_id = $1 and s.awb = $2`,
    [conv.tenant_id, conv.awb],
  );
  if (conv.state === "OPTED_OUT" || optedOut.rows.length > 0) return { ok: false, error: "opted_out" };

  // Agents may refuse a discount or refund, but not offer one.
  const offers = /(\d+\s*%\s*(off|discount)|\b(discount|cashback|refund|compensation|free (delivery|shipping)|guaranteed?)\b)/i;
  if (offers.test(text) && !/\b(no|not|cannot|can't|unable|won't)\b/i.test(text)) return { ok: false, error: "promise_not_allowed" };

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

  // Best-effort push to the customer's channels; the DB record is the source of truth.
  try {
    const cfg = loadWhatsAppConfigFromEnv(process.env);
    if (cfg) {
      const res = await db.query<{ customer_encrypted: string | null }>(
        "select customer_encrypted from shipments where tenant_id = $1 and awb = $2",
        [conv.tenant_id, conv.awb],
      );
      const encrypted = res.rows[0]?.customer_encrypted;
      const digits = encrypted ? (decryptJson<{ phone?: string }>(encrypted).phone ?? "").replace(/\D/g, "") : "";
      // ponytail: assumes Indian numbers when there is no country code.
      if (digits) await sendWhatsAppText({ to: digits.length === 10 ? `91${digits}` : digits, text, config: cfg });
    }
    const links = await db.query<{ chat_id: string }>(
      "select chat_id from telegram_links where conversation_id = $1",
      [conv.id],
    );
    for (const link of links.rows) await sendTelegramText(link.chat_id, text);
  } catch {
    // failure does not invalidate the desk reply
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
