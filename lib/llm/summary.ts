import { z } from "zod";
import { callLlmJsonPrompt, type LlmConfig, type LlmUsage } from "./client";
import { maskForLlm } from "./mask";

export const OpsSummarySchema = z
  .object({
    summary: z.string().min(10).max(800),
    key_points: z.array(z.string().min(1).max(200)).max(5).default([]),
    next_step: z.string().min(1).max(240),
  })
  .strict();

export type OpsSummary = {
  summary: string;
  key_points: string[];
  next_step: string;
};

export type OpsSummaryResult =
  | { ok: true; value: OpsSummary; usage?: LlmUsage; model: string }
  | { ok: false; error: string; usage?: LlmUsage; model?: string };

export type SummaryMessage = { sender: string; body: string };

const UNSAFE_WORD_RE =
  /\b(refund|refunded|refunds|discount|discounts|free delivery|cashback|guarantee|guaranteed|exact time)\b/i;
const UNSAFE_TIME_RE =
  /\b(?:deliver(?:ed)?|arrive)\s+(?:by|at)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/i;

/** Summaries must never promise refunds, discounts, free delivery or exact times. */
export function isUnsafeSummary(text: string): boolean {
  return UNSAFE_WORD_RE.test(text) || UNSAFE_TIME_RE.test(text);
}

export function parseOpsSummary(input: unknown): { ok: true; value: OpsSummary } | { ok: false; error: string } {
  const parsed = OpsSummarySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_llm_output" };
  const value: OpsSummary = {
    summary: parsed.data.summary.trim(),
    key_points: parsed.data.key_points.map((p) => p.trim()).filter((p) => p.length > 0),
    next_step: parsed.data.next_step.trim(),
  };
  if (!value.summary || !value.next_step) return { ok: false, error: "invalid_llm_output" };
  return { ok: true, value };
}

/**
 * Builds the summary prompt from masked message bodies only.
 * Throws when masking fails or nothing usable remains (fail closed: do not call the model).
 */
export function buildOpsSummaryPrompt(input: {
  messages: SummaryMessage[];
  language?: string | null;
  reasonCode?: string | null;
}): string {
  const recent = input.messages.slice(-40);
  const lines: string[] = [];
  for (const m of recent) {
    const raw = typeof m.body === "string" ? m.body : "";
    if (!raw.trim()) continue;
    const masked = maskForLlm(raw.slice(0, 1000));
    const text = masked.masked.trim();
    if (!text) continue;
    const role =
      m.sender === "customer" || m.sender === "user"
        ? "customer"
        : m.sender === "bot"
          ? "bot"
          : "desk";
    lines.push(`[${role}] ${text.slice(0, 500)}`);
  }
  if (lines.length === 0) throw new Error("mask_empty");
  const language = typeof input.language === "string" && input.language ? input.language : "unknown";
  const reason = typeof input.reasonCode === "string" && input.reasonCode ? input.reasonCode : "UNKNOWN";
  return [
    "You summarize a delivery NDR support conversation for an ops agent.",
    "Return ONLY JSON. No markdown. No explanation.",
    'Schema: {"summary":"...","key_points":["..."],"next_step":"..."}',
    "Rules: use only the messages below. Never promise refunds, discounts, free delivery or exact delivery times. Never include names, phone numbers, addresses or pincodes. Keep it factual and short.",
    `language=${language}`,
    `reason_code=${reason}`,
    "messages:",
    ...lines,
  ].join("\n");
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function summarizeConversationWithLlm(input: {
  messages: SummaryMessage[];
  language?: string | null;
  reasonCode?: string | null;
  config: LlmConfig;
  fetchFn?: typeof fetch;
}): Promise<OpsSummaryResult> {
  let prompt: string;
  try {
    prompt = buildOpsSummaryPrompt({
      messages: input.messages,
      language: input.language,
      reasonCode: input.reasonCode,
    });
  } catch {
    return { ok: false, error: "mask_failed", model: input.config.model };
  }

  const called = await callLlmJsonPrompt({
    prompt,
    config: input.config,
    temperature: 0.2,
    fetchFn: input.fetchFn,
  });
  if (!called.ok) return called;

  const parsed = parseOpsSummary(extractJsonObject(called.text));
  if (!parsed.ok) {
    return { ok: false, error: parsed.error, usage: called.usage, model: called.model };
  }
  const combined = [parsed.value.summary, ...parsed.value.key_points, parsed.value.next_step].join(" ");
  if (isUnsafeSummary(combined)) {
    return { ok: false, error: "summary_unsafe", usage: called.usage, model: called.model };
  }
  return { ok: true, value: parsed.value, usage: called.usage, model: called.model };
}
