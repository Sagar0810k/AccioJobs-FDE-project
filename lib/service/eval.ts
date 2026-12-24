import { createHash, randomUUID } from "node:crypto";
import { hmacSha256 } from "@/lib/security";
import type { Pool } from "pg";
import { getPool } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getOpening } from "@/lib/agent/engine";
import type { Language } from "@/lib/agent/language";
import { createTmsClient, type TmsClient } from "@/lib/tms/client";
import { createDbRateLimiter } from "@/lib/tms/rate-limit";
import { createTenantTmsRuntime } from "./tms-runtime";
import { ensureTenant, getTenantApiKey, upsertShipment, upsertTenantApiKey } from "./sync-db";
import { createConversation, getConversationById, getConversationByTenantNdr, insertMessage, listMessages } from "./conversation-repo";

async function getExistingEvalConversationByTenantAwb(
  db: Pick<Pool, "query">,
  input: { tenantId: string; awb: string },
): Promise<{ id: string } | null> {
  if (typeof (db as unknown as { query?: unknown }).query !== "function") return null;
  const res = await db.query<{ id: string }>(
    `select id from conversations where tenant_id = $1 and awb = $2 order by created_at desc limit 1`,
    [input.tenantId, input.awb],
  );
  return res.rows[0] ?? null;
}
import { handleInboundMessage } from "./orchestrator";

type NdrLike = {
  ndr_id?: string;
  ndrId?: string;
  awb?: string;
  brand?: string;
  reason_code?: string;
  reasonCode?: string;
  attempt_no?: number;
  attemptNo?: number;
  attempted_at?: string;
  attemptedAt?: string;
  payment_mode?: string;
  paymentMode?: string;
  cod_amount?: number;
  codAmount?: number;
  customer?: { name?: string; phone?: string; preferred_language?: string | null };
  address?: { line1?: string; city?: string; pincode?: string };
};

type NdrListLike = {
  items?: NdrLike[];
  data?: NdrLike[];
  ndrs?: NdrLike[];
};

export type EvalNdrShipment = {
  tenantId: string;
  awb: string;
  ndrId: string;
  brand: string | null;
  reasonCode: string | null;
  attemptNo: number | null;
  attemptedAt: string | null;
  paymentMode: string | null;
  codAmount: number | null;
  city: string | null;
  pincode: string | null;
  customerName: string | null;
  phone: string | null;
  preferredLanguage: string | null;
  addressLine1: string | null;
};

function asItems(res: unknown): NdrLike[] {
  if (!res || typeof res !== "object") return [];
  const r = res as NdrListLike;
  if (Array.isArray(r.items)) return r.items;
  if (Array.isArray(r.data)) return r.data;
  if (Array.isArray(r.ndrs)) return r.ndrs;
  if (Array.isArray(res)) return res as NdrLike[];
  return [];
}

function normalizeLanguage(value: string | null | undefined): Language {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "hi" || v === "hindi") return "hi";
  if (v === "ta" || v === "tamil") return "ta";
  if (v === "hinglish" || v === "en-hi" || v === "hi-en") return "hinglish";
  return "en";
}

function normalizeNdr(item: NdrLike, tenantId: string): EvalNdrShipment | null {
  const awb = item.awb?.trim();
  const ndrId = (item.ndr_id ?? item.ndrId)?.trim();
  if (!awb || !ndrId) return null;
  return {
    tenantId,
    awb,
    ndrId,
    brand: item.brand ?? null,
    reasonCode: item.reason_code ?? item.reasonCode ?? null,
    attemptNo: item.attempt_no ?? item.attemptNo ?? null,
    attemptedAt: item.attempted_at ?? item.attemptedAt ?? null,
    paymentMode: item.payment_mode ?? item.paymentMode ?? null,
    codAmount: item.cod_amount ?? item.codAmount ?? null,
    city: item.address?.city ?? null,
    pincode: item.address?.pincode ?? null,
    customerName: item.customer?.name ?? null,
    phone: item.customer?.phone ?? null,
    preferredLanguage: item.customer?.preferred_language ?? null,
    addressLine1: item.address?.line1 ?? null,
  };
}

export function tenantIdFromApiKey(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex");
}

export async function loadNdrShipmentFromTms(input: {
  awb: string;
  tmsClient: Pick<TmsClient, "listNdrs">;
  tenantId: string;
}): Promise<EvalNdrShipment | null> {
  const awb = input.awb.trim();
  if (!awb) return null;
  const res = await input.tmsClient.listNdrs({ awb, page: 1, perPage: 50 });
  const items = asItems(res);
  const match = items.find((i) => (i.awb ?? "").trim() === awb) ?? items[0];
  if (!match) return null;
  const normalized = normalizeNdr(match, input.tenantId);
  if (!normalized || normalized.awb !== awb) return null;
  return normalized;
}

export type StartEvalConversationResult = {
  conversationId: string;
  messages: Array<{ text: string }>;
};

function isUniqueViolation(err: unknown): boolean {
  return !!err && typeof err === "object" && (err as { code?: unknown }).code === "23505";
}

async function getOpeningBotMessages(
  db: Pick<Pool, "query">,
  conversationId: string,
): Promise<Array<{ text: string }>> {
  const rows = await listMessages(db, { conversationId, limit: 20 });
  return rows.filter((m) => m.sender === "bot").map((m) => ({ text: m.body }));
}

export async function startOrGetConversationForNdr(input: {
  awb: string;
  tmsApiKey: string;
  now?: Date;
  db?: Pool;
  tmsClient?: Pick<TmsClient, "listNdrs">;
  baseUrl?: string;
}): Promise<StartEvalConversationResult> {
  const db = input.db ?? getPool();
  const awb = input.awb.trim();
  if (!awb) throw new Error("awb_required");

  let tenantId: string;
  let tmsClient: Pick<TmsClient, "listNdrs">;
  if (input.tmsClient) {
    tenantId = tenantIdFromApiKey(input.tmsApiKey);
    tmsClient = input.tmsClient;
  } else {
    const runtime = await createTenantTmsRuntime({
      apiKey: input.tmsApiKey,
      baseUrl: input.baseUrl,
      ensure: false,
    });
    tenantId = runtime.tenantId;
    tmsClient = runtime.tmsClient;
  }

  // Idempotent fast path: if this tenant already has a conversation for this AWB, return it
  // without requiring TMS availability. Refresh stored key (same key hash => same tenant) so
  // follow-up eval messages can execute TMS writes even if prior row was marker/missing.
  const existingByAwb = await getExistingEvalConversationByTenantAwb(db, { tenantId, awb });
  if (existingByAwb) {
    await ensureTenant(tenantId);
    await upsertTenantApiKey(tenantId, input.tmsApiKey);
    const messages = await getOpeningBotMessages(db, existingByAwb.id);
    return { conversationId: existingByAwb.id, messages };
  }

  const shipment = await loadNdrShipmentFromTms({ awb, tmsClient, tenantId });
  if (!shipment) throw new Error("ndr_not_found");

  // Persist tenant + encrypted key only after TMS lookup succeeds (avoid storing bad keys).
  await ensureTenant(tenantId);
  await upsertTenantApiKey(tenantId, input.tmsApiKey);

  await upsertShipment({
    tenantId: shipment.tenantId,
    awb: shipment.awb,
    ndrId: shipment.ndrId,
    brand: shipment.brand,
    reasonCode: shipment.reasonCode,
    attemptNo: shipment.attemptNo,
    attemptedAt: shipment.attemptedAt,
    paymentMode: shipment.paymentMode,
    codAmount: shipment.codAmount,
    city: shipment.city,
    pincode: shipment.pincode,
    customerName: shipment.customerName,
    phone: shipment.phone,
    preferredLanguage: shipment.preferredLanguage,
    addressLine1: shipment.addressLine1,
  });

  const existing = await getConversationByTenantNdr(db, { tenantId, ndrId: shipment.ndrId });
  if (existing) {
    const messages = await getOpeningBotMessages(db, existing.id);
    return { conversationId: existing.id, messages };
  }

  const language = normalizeLanguage(shipment.preferredLanguage);
  const phoneHash = shipment.phone ? hmacSha256(shipment.phone) : null;
  if (phoneHash && typeof (db as unknown as { query?: unknown }).query === "function") {
    const opt = await db.query(`select 1 from opt_outs where tenant_id = $1 and phone_hash = $2 limit 1`, [tenantId, phoneHash]);
    if ((opt.rowCount ?? 0) > 0) {
      const body =
        language === "hi" ? "Aap opt-out ho chuke hain. Hum aapko message nahi bhejenge." :
        language === "ta" ? "Neenga opt-out seidhuvitteenga. Naangal message anuppa maatom." :
        "You have opted out. We will not message you.";
      const client = await db.connect();
      try {
        await client.query("begin");
        const existingTx = await getConversationByTenantNdr(client, { tenantId, ndrId: shipment.ndrId });
        if (existingTx) {
          await client.query("rollback");
          const messages = await getOpeningBotMessages(db, existingTx.id);
          return { conversationId: existingTx.id, messages };
        }
        const conversation = await createConversation(client, {
          publicToken: randomUUID(),
          tenantId,
          awb: shipment.awb,
          ndrId: shipment.ndrId,
          language,
          state: "OPTED_OUT",
          mode: "bot",
          context: {},
          attempts: 0,
        });
        await insertMessage(client, { conversationId: conversation.id, sender: "bot", body, meta: { kind: "opted_out_notice" } });
        await client.query("commit");
        return { conversationId: conversation.id, messages: [{ text: body }] };
      } catch (err) {
        try { await client.query("rollback"); } catch {}
        if (isUniqueViolation(err)) {
          const raced = await getConversationByTenantNdr(db, { tenantId, ndrId: shipment.ndrId });
          if (raced) {
            const messages = await getOpeningBotMessages(db, raced.id);
            return { conversationId: raced.id, messages };
          }
        }
        throw err;
      } finally {
        client.release();
      }
    }
  }

  const opening = getOpening(shipment.reasonCode ?? undefined, language);

  const client = await db.connect();
  try {
    await client.query("begin");
    const existingTx = await getConversationByTenantNdr(client, { tenantId, ndrId: shipment.ndrId });
    if (existingTx) {
      await client.query("rollback");
      const messages = await getOpeningBotMessages(db, existingTx.id);
      return { conversationId: existingTx.id, messages };
    }

    const conversation = await createConversation(client, {
      publicToken: randomUUID(),
      tenantId,
      awb: shipment.awb,
      ndrId: shipment.ndrId,
      language,
      state: "AWAIT_INTENT",
      mode: "bot",
      context: {},
      attempts: 0,
    });

    await insertMessage(client, {
      conversationId: conversation.id,
      sender: "bot",
      body: opening.text,
      meta: { kind: "opening", reason_code: shipment.reasonCode ?? null },
    });

    await client.query("commit");
    return { conversationId: conversation.id, messages: [{ text: opening.text }] };
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {
      // ignore
    }
    if (isUniqueViolation(err)) {
      const raced = await getConversationByTenantNdr(db, { tenantId, ndrId: shipment.ndrId });
      if (raced) {
        const messages = await getOpeningBotMessages(db, raced.id);
        return { conversationId: raced.id, messages };
      }
    }
    throw err;
  } finally {
    client.release();
  }
}

export type EvalMessageResult = {
  ok: boolean;
  messages: Array<{ text: string }>;
  busy?: boolean;
  error?: string;
};

export async function handleEvalConversationMessage(input: {
  conversationId: string;
  text: string;
  clientId?: string | null;
  now?: Date;
  db?: Pool;
}): Promise<EvalMessageResult> {
  const db = input.db ?? getPool();
  const conversationId = input.conversationId.trim();
  if (!conversationId) throw new Error("conversation_not_found");

  const conv = await getConversationById(db, conversationId);
  if (!conv) throw new Error("conversation_not_found");

  let tmsClient: TmsClient | undefined;
  if (conv.tenant_id) {
    const apiKey = await getTenantApiKey(conv.tenant_id);
    const env = getEnv();
    if (apiKey) {
      tmsClient = createTmsClient({
        baseUrl: env.TMS_BASE_URL,
        apiKey,
        tenantId: conv.tenant_id,
        limiter: createDbRateLimiter(),
      });
    } else if (env.TMS_API_KEY) {
      const envTenantId = tenantIdFromApiKey(env.TMS_API_KEY);
      if (envTenantId === conv.tenant_id) {
        tmsClient = createTmsClient({
          baseUrl: env.TMS_BASE_URL,
          apiKey: env.TMS_API_KEY,
          tenantId: envTenantId,
          limiter: createDbRateLimiter(),
        });
      }
    }
  }

  const result = await handleInboundMessage({
    conversationId,
    message: input.text,
    clientId: input.clientId ?? null,
    now: input.now ?? new Date(),
    db,
    tmsClient: tmsClient ?? null,
  });

  if (!result.ok) {
    return { ok: false, messages: [], busy: result.busy, error: result.error };
  }
  // Return only this turn's replies.
  return { ok: true, messages: (result.replies ?? []).map((text) => ({ text })) };
}
