import type { Pool } from "pg";
import { hmacSha256 } from "@/lib/security";
import { sendWhatsAppText, type WhatsAppConfig } from "@/lib/whatsapp/client";
import { parseWhatsAppInbound } from "@/lib/whatsapp/webhook";
import { handleInboundMessage } from "./orchestrator";

type DbQueryer = Pick<Pool, "query">;

/**
 * Hashes plausible phone number variants so a WhatsApp `from` value (usually digits
 * with country code) can match the stored shipment phone_hash.
 */
export function phoneHashCandidates(from: string): string[] {
  const raw = from.trim();
  if (!raw) return [];
  const digits = raw.replace(/\D/g, "");
  const variants = new Set<string>();
  variants.add(raw);
  if (digits) {
    variants.add(digits);
    variants.add(`+${digits}`); // WhatsApp omits the "+" that stored E.164 numbers have
    if (digits.length > 10) variants.add(digits.slice(-10));
    if (digits.length === 10) variants.add(`+91${digits}`);
  }
  const hashes = new Set<string>();
  for (const v of variants) {
    if (!v) continue;
    try {
      hashes.add(hmacSha256(v));
    } catch {
      // Missing encryption key -> no hash; the message is skipped (fail closed).
    }
  }
  return Array.from(hashes);
}

export async function findConversationForPhone(
  db: DbQueryer,
  hashes: string[],
): Promise<{ id: string; public_token: string } | null> {
  if (hashes.length === 0) return null;
  const res = await db.query<{ id: string; public_token: string }>(
    `select c.id, c.public_token
     from conversations c
     join shipments s on s.tenant_id = c.tenant_id and s.awb = c.awb
     where s.phone_hash = any($1::text[])
       and c.state not in ('CLOSED', 'OPTED_OUT')
     order by (c.state = 'DONE'), greatest(c.contacted_at, c.last_inbound_at) desc, c.id desc
     limit 1`,
    [hashes],
  );
  return res.rows[0] ?? null;
}

export type WhatsAppInboundResult = {
  processed: number;
  skipped: number;
  replied: number;
  busy?: number;
};

/**
 * Maps inbound WhatsApp text messages to conversations via phone hash, dedupes by
 * provider message id (stored as `wa:<id>` client_id), runs the normal orchestrator,
 * and sends each reply back through the Cloud API.
 */
export async function processWhatsAppInbound(
  db: Pool,
  input: {
    payload: unknown;
    now: Date;
    config: WhatsAppConfig;
    fetchFn?: typeof fetch;
    handleInbound?: typeof handleInboundMessage;
  },
): Promise<WhatsAppInboundResult> {
  const messages = parseWhatsAppInbound(input.payload);
  const handle = input.handleInbound ?? handleInboundMessage;
  let processed = 0;
  let skipped = 0;
  let replied = 0;
  let busy = 0;

  for (const m of messages) {
    if (m.phoneNumberId && m.phoneNumberId !== input.config.phoneNumberId) {
      skipped += 1;
      continue;
    }
    const conv = await findConversationForPhone(db, phoneHashCandidates(m.from));
    if (!conv) {
      skipped += 1;
      continue;
    }
    const clientId = `wa:${m.id}`;
    const existing = await db.query(
      `select 1 from messages
       where conversation_id = $1 and client_id = $2 and sender = 'customer'
       limit 1`,
      [conv.id, clientId],
    );
    if (existing.rows.length > 0) {
      skipped += 1;
      continue;
    }

    const result = await handle({
      db,
      publicToken: conv.public_token,
      message: m.text,
      clientId,
      now: input.now,
    });
    if (!result.ok) {
      if (result.busy) busy += 1;
      skipped += 1;
      continue;
    }
    processed += 1;
    for (const reply of result.replies) {
      const sent = await sendWhatsAppText({
        to: m.from,
        text: reply,
        config: input.config,
        fetchFn: input.fetchFn,
      });
      if (sent.ok) replied += 1;
    }
  }

  return { processed, skipped, replied, ...(busy ? { busy } : {}) };
}
