import type { Pool } from "pg";
import { getEnv } from "@/lib/env";
import { loadLlmConfigFromEnv, type LlmConfig } from "@/lib/llm/client";
import { summarizeConversationWithLlm, type OpsSummary } from "@/lib/llm/summary";
import { logLlmUsage } from "@/lib/llm/usage";
import { appendEvent } from "./conversation-repo";
import { getConversationDetail } from "./ops-repo";

type DbQueryer = Pick<Pool, "query">;

export type AiSummaryServiceResult =
  | { ok: true; summary: OpsSummary; model: string }
  | { ok: false; error: string };

/**
 * Env-gated ops summary: masked messages go to the LLM, the result is schema-checked,
 * usage is logged, and the accepted summary is stored as an event (no raw messages/PII).
 */
export async function summarizeConversation(
  db: DbQueryer,
  input: {
    conversationId: string;
    now: Date;
    config?: LlmConfig | null;
    fetchFn?: typeof fetch;
  },
): Promise<AiSummaryServiceResult> {
  if (getEnv().ENABLE_AI_SUMMARY !== "true") {
    return { ok: false, error: "not_found" };
  }

  const detail = await getConversationDetail(db, input.conversationId);
  if (!detail) return { ok: false, error: "not_found" };

  const config = input.config !== undefined ? input.config : loadLlmConfigFromEnv();
  if (!config) return { ok: false, error: "llm_unavailable" };

  const result = await summarizeConversationWithLlm({
    messages: detail.messages.map((m) => ({ sender: m.sender, body: m.body })),
    language: detail.conversation.language,
    reasonCode: detail.shipment?.reason_code ?? null,
    config,
    fetchFn: input.fetchFn,
  });

  await logLlmUsage(db, {
    conversationId: detail.conversation.id,
    usage: result.usage,
    model: result.model,
    ok: result.ok,
    error: result.ok ? null : result.error,
  });

  if (!result.ok) return { ok: false, error: result.error };

  await appendEvent(db, {
    tenantId: detail.conversation.tenant_id,
    awb: detail.conversation.awb,
    conversationId: detail.conversation.id,
    type: "ai_summary",
    detail: {
      summary: result.value.summary,
      key_points: result.value.key_points,
      next_step: result.value.next_step,
      model: result.model,
    },
  });

  return { ok: true, summary: result.value, model: result.model };
}
