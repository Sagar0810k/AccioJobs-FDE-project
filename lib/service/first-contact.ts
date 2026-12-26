import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { getOpening } from "@/lib/agent/engine";
import type { Language } from "@/lib/agent/language";
import { decryptJson } from "@/lib/security";
import { loadWhatsAppConfigFromEnv, sendWhatsAppTemplate } from "@/lib/whatsapp/client";

const LANGUAGES: Record<string, Language> = { hi: "hi", hindi: "hi", ta: "ta", tamil: "ta", hinglish: "hinglish" };

type Row = { awb: string; ndr_id: string; reason_code: string | null; customer_encrypted: string | null };

/** Opens a conversation for each synced delivery failure that has none yet. */
export async function contactNewShipments(db: Pool, input: { tenantId: string; limit: number }): Promise<number> {
  const { rows } = await db.query<Row>(
    `select s.awb, s.ndr_id, s.reason_code, s.customer_encrypted from shipments s
     where s.tenant_id = $1
       and not exists (select 1 from conversations c where c.tenant_id = s.tenant_id and c.ndr_id = s.ndr_id)
       and not exists (select 1 from opt_outs o where o.tenant_id = s.tenant_id and o.phone_hash = s.phone_hash)
     order by s.attempted_at desc nulls last limit $2`,
    [input.tenantId, input.limit],
  );
  const whatsapp = loadWhatsAppConfigFromEnv(process.env);
  const template = process.env.WHATSAPP_TEMPLATE_NAME?.trim();
  let contacted = 0;
  for (const row of rows) {
    let customer: { phone?: string; preferredLanguage?: string | null } = {};
    try {
      if (row.customer_encrypted) customer = decryptJson(row.customer_encrypted);
    } catch {
      // unreadable details: open the web chat in English
    }
    const language = LANGUAGES[(customer.preferredLanguage ?? "").toLowerCase()] ?? "en";
    // One statement, so a concurrent run can neither duplicate nor leave a chat without its opening.
    const made = await db.query(
      `with c as (
         insert into conversations (public_token, tenant_id, awb, ndr_id, language, state)
         values ($1,$2,$3,$4,$5,'AWAIT_INTENT') on conflict (tenant_id, ndr_id) do nothing returning id
       )
       insert into messages (conversation_id, sender, body, meta)
       select id, 'bot', $6, '{"kind":"opening"}'::jsonb from c`,
      [randomUUID(), input.tenantId, row.awb, row.ndr_id, language, getOpening(row.reason_code ?? undefined, language).text],
    );
    if (!made.rowCount) continue;
    contacted += 1;
    const digits = (customer.phone ?? "").replace(/\D/g, "");
    if (whatsapp && template && digits) {
      await sendWhatsAppTemplate({ to: digits.length === 10 ? `91${digits}` : digits, name: template, config: whatsapp });
    }
  }
  return contacted;
}
