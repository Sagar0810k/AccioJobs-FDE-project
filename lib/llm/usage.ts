import type { Pool } from "pg";
import type { LlmUsage } from "./client";

export async function logLlmUsage(
  db: Pick<Pool, "query">,
  input: { conversationId?: string | null; usage?: LlmUsage; model?: string | null; ok: boolean; error?: string | null },
): Promise<void> {
  try {
    await db.query(
      `insert into llm_usage (conversation_id, input_tokens, output_tokens)
       values ($1,$2,$3)`,
      [
        input.conversationId ?? null,
        input.usage?.inputTokens ?? null,
        input.usage?.outputTokens ?? null,
      ],
    );
  } catch {
    // Usage logging must not break the turn.
  }
}
