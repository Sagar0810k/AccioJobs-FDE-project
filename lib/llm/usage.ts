import type { Pool } from "pg";
import type { LlmUsage } from "./client";

export async function logLlmUsage(
  db: Pick<Pool, "query">,
  input: { conversationId?: string | null; usage?: LlmUsage; model?: string | null; ok: boolean; error?: string | null; costUsd?: number | null },
): Promise<void> {
  try {
    await db.query(
      `insert into llm_usage (conversation_id, input_tokens, output_tokens, model, ok, error, cost_usd)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [
        input.conversationId ?? null,
        input.usage?.inputTokens ?? null,
        input.usage?.outputTokens ?? null,
        input.model ?? null,
        input.ok,
        input.error ?? null,
        input.costUsd ?? null,
      ],
    );
  } catch {
    // Usage logging must not break the turn.
  }
}
