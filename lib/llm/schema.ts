import { z } from "zod";

export const LlmIntentSchema = z.object({
  intent: z.enum(["reschedule", "prepaid", "return", "address", "optout", "abuse", "offtopic", "promise", "unclear"]),
  day_offset: z.number().int().min(0).max(3).nullable().optional(),
  slot: z.enum(["morning", "afternoon", "evening"]).nullable().optional(),
  confidence: z.number().min(0).max(1),
}).strict();

export type LlmIntent = z.infer<typeof LlmIntentSchema>;

export type ParseLlmIntentResult =
  | { ok: true; value: LlmIntent }
  | { ok: false; error: string };

export function parseLlmIntent(input: unknown): ParseLlmIntentResult {
  const parsed = LlmIntentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "invalid_llm_output" };
  }
  return { ok: true, value: parsed.data };
}
