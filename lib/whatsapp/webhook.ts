import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/** Verifies Meta's GET webhook handshake (hub.mode / hub.verify_token / hub.challenge). */
export function verifyWhatsAppChallenge(input: {
  mode: string | null;
  token: string | null;
  challenge: string | null;
  verifyToken: string | null;
}): { ok: true; challenge: string } | { ok: false } {
  if (!input.verifyToken) return { ok: false };
  if (input.mode !== "subscribe") return { ok: false };
  if (!input.token || !input.challenge) return { ok: false };
  const a = Buffer.from(input.token);
  const b = Buffer.from(input.verifyToken);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false };
  return { ok: true, challenge: input.challenge };
}

/** Verifies the X-Hub-Signature-256 header against the raw request body. */
export function verifyWhatsAppSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  appSecret: string,
): boolean {
  if (!appSecret || !signatureHeader) return false;
  const expected = `sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`;
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const inboundSchema = z.object({
  entry: z
    .array(
      z.object({
        changes: z.array(
          z.object({
            value: z.object({
              metadata: z.object({ phone_number_id: z.string().optional() }).optional(),
              messages: z
                .array(
                  z.object({
                    from: z.string(),
                    id: z.string(),
                    timestamp: z.string().optional(),
                    type: z.string(),
                    text: z.object({ body: z.string() }).optional(),
                  }),
                )
                .optional(),
            }),
          }),
        ),
      }),
    )
    .optional(),
});

export type WhatsAppInboundMessage = {
  from: string;
  id: string;
  text: string;
  phoneNumberId: string | null;
  timestamp: string | null;
};

/** Extracts text messages from a WhatsApp Cloud API webhook payload; ignores statuses/other types. */
export function parseWhatsAppInbound(payload: unknown): WhatsAppInboundMessage[] {
  const parsed = inboundSchema.safeParse(payload);
  if (!parsed.success) return [];
  const out: WhatsAppInboundMessage[] = [];
  for (const entry of parsed.data.entry ?? []) {
    for (const change of entry.changes) {
      const value = change.value;
      const phoneNumberId = value.metadata?.phone_number_id ?? null;
      for (const msg of value.messages ?? []) {
        if (msg.type !== "text") continue;
        const text = msg.text?.body?.trim() ?? "";
        if (!text || !msg.from.trim() || !msg.id.trim()) continue;
        out.push({
          from: msg.from.trim(),
          id: msg.id.trim(),
          text,
          phoneNumberId,
          timestamp: msg.timestamp ?? null,
        });
      }
    }
  }
  return out;
}
