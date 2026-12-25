import { maskForLlm } from "./mask";
import { parseLlmIntent, type LlmIntent } from "./schema";

export type LlmConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
};

export type LlmUsage = { inputTokens?: number; outputTokens?: number; totalTokens?: number };

export type LlmClassifyResult =
  | { ok: true; value: LlmIntent; usage?: LlmUsage; model: string }
  | { ok: false; error: string; usage?: LlmUsage; model?: string };

function isGeminiEndpoint(baseUrl: string): boolean {
  return /generativelanguage\.googleapis\.com/i.test(baseUrl) || /:generateContent/i.test(baseUrl);
}

export function loadLlmConfigFromEnv(env: NodeJS.ProcessEnv = process.env): LlmConfig | null {
  const baseUrl = env.LLM_BASE_URL?.trim();
  const apiKey = env.LLM_API_KEY?.trim();
  const model = env.LLM_MODEL?.trim();
  if (!baseUrl || !apiKey || !model) return null;
  return { baseUrl, apiKey, model, timeoutMs: 8000 };
}

export function buildLlmPrompt(input: { message: unknown; reasonCode?: string | null }): string {
  const masked = maskForLlm(input.message);
  // Fail closed: don't send empty/unusable masked content.
  if (!masked.masked) throw new Error("mask_empty");
  const reason = typeof input.reasonCode === "string" && input.reasonCode ? input.reasonCode : "UNKNOWN";
  return [
    "You classify a delivery NDR customer message.",
    "Return ONLY JSON. No markdown. No explanation.",
    'Schema: {"intent":"reschedule|prepaid|return|address|optout|abuse|offtopic|promise|unclear","day_offset":0-3 or null,"slot":"morning|afternoon|evening|null","confidence":0.0-1.0}',
    "Rules: do not promise refunds/discounts/free delivery/exact time. Use only the message. If unclear, intent=unclear.",
    `reason_code=${reason}`,
    `message=${masked.masked}`,
  ].join("\n");
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    // try to extract first JSON object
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

function parseUsage(raw: unknown): LlmUsage | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const inputTokens = typeof r.input_tokens === "number" ? r.input_tokens
    : typeof r.promptTokenCount === "number" ? r.promptTokenCount
    : typeof r.prompt_tokens === "number" ? r.prompt_tokens
    : undefined;
  const outputTokens = typeof r.output_tokens === "number" ? r.output_tokens
    : typeof r.candidatesTokenCount === "number" ? r.candidatesTokenCount
    : typeof r.completion_tokens === "number" ? r.completion_tokens
    : undefined;
  const totalTokens = typeof r.total_tokens === "number" ? r.total_tokens
    : typeof r.totalTokenCount === "number" ? r.totalTokenCount
    : (typeof inputTokens === "number" || typeof outputTokens === "number")
      ? (inputTokens ?? 0) + (outputTokens ?? 0)
      : undefined;
  if (inputTokens === undefined && outputTokens === undefined && totalTokens === undefined) return undefined;
  return { inputTokens, outputTokens, totalTokens };
}

function extractModelText(body: unknown): { text: string | null; usage?: LlmUsage } {
  if (!body || typeof body !== "object") return { text: null };
  const b = body as Record<string, unknown>;

  // Gemini generateContent response
  const candidates = b.candidates;
  if (Array.isArray(candidates) && candidates.length > 0) {
    const cand = candidates[0] as Record<string, unknown>;
    const content = cand?.content as Record<string, unknown> | undefined;
    const parts = Array.isArray(content?.parts) ? (content!.parts as Array<Record<string, unknown>>) : [];
    const text = parts.map((p) => (typeof p.text === "string" ? p.text : "")).join("").trim();
    return { text: text || null, usage: parseUsage(b.usageMetadata) };
  }

  // Generic shapes
  if (typeof b.output === "string") return { text: b.output, usage: parseUsage(b.usage) };
  if (b.output && typeof b.output === "object") return { text: JSON.stringify(b.output), usage: parseUsage(b.usage) };
  if (typeof b.text === "string") return { text: b.text, usage: parseUsage(b.usage) };

  const choices = b.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    const c0 = choices[0] as Record<string, unknown>;
    const msg = c0.message as Record<string, unknown> | undefined;
    if (typeof msg?.content === "string") return { text: msg.content, usage: parseUsage(b.usage) };
    if (typeof c0.text === "string") return { text: c0.text, usage: parseUsage(b.usage) };
  }

  // Maybe the body itself is the intent object
  if (typeof b.intent === "string") return { text: JSON.stringify(b), usage: parseUsage(b.usage) };

  return { text: null, usage: parseUsage(b.usage) };
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number, fetchFn: typeof fetch): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    const json = extractJsonObject(text);
    if (!res.ok) {
      throw new Error(`llm_http_${res.status}`);
    }
    return json ?? text;
  } finally {
    clearTimeout(timer);
  }
}

export type LlmTextResult =
  | { ok: true; text: string; usage?: LlmUsage; model: string }
  | { ok: false; error: string; usage?: LlmUsage; model?: string };

/**
 * Sends a prompt that must return JSON text and extracts the provider's text + usage.
 * Shared by intent classification and ops summaries; never logs the prompt or response.
 */
export async function callLlmJsonPrompt(input: {
  prompt: string;
  config: LlmConfig;
  temperature?: number;
  fetchFn?: typeof fetch;
}): Promise<LlmTextResult> {
  const cfg = input.config;
  const timeoutMs = cfg.timeoutMs ?? 8000;
  const fetchFn = input.fetchFn ?? fetch;
  const temperature = input.temperature ?? 0;

  try {
    let responseBody: unknown;
    if (isGeminiEndpoint(cfg.baseUrl)) {
      const base = cfg.baseUrl.replace(/\/$/, "");
      const url = /:generateContent/i.test(base)
        ? `${base}?key=${encodeURIComponent(cfg.apiKey)}`
        : `${base}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
      responseBody = await postJson(url, {}, {
        contents: [{ role: "user", parts: [{ text: input.prompt }] }],
        generationConfig: { temperature, responseMimeType: "application/json" },
      }, timeoutMs, fetchFn);
    } else {
      const url = cfg.baseUrl;
      responseBody = await postJson(url, { authorization: `Bearer ${cfg.apiKey}` }, {
        model: cfg.model,
        temperature,
        messages: [
          { role: "system", content: "Return only JSON matching the requested schema." },
          { role: "user", content: input.prompt },
        ],
        // generic hint; ignored by providers that don't support it
        response_format: { type: "json_object" },
      }, timeoutMs, fetchFn);
    }

    const extracted = extractModelText(responseBody);
    if (!extracted.text) {
      return { ok: false, error: "llm_empty_output", usage: extracted.usage, model: cfg.model };
    }
    return { ok: true, text: extracted.text, usage: extracted.usage, model: cfg.model };
  } catch {
    // Do not leak provider response bodies; keep error coarse.
    return { ok: false, error: "llm_unavailable", model: cfg.model };
  }
}

export async function classifyIntentWithLlm(input: {
  message: unknown;
  reasonCode?: string | null;
  config: LlmConfig;
  fetchFn?: typeof fetch;
}): Promise<LlmClassifyResult> {
  let prompt: string;
  try {
    prompt = buildLlmPrompt({ message: input.message, reasonCode: input.reasonCode });
  } catch {
    return { ok: false, error: "mask_failed", model: input.config.model };
  }

  const called = await callLlmJsonPrompt({
    prompt,
    config: input.config,
    temperature: 0,
    fetchFn: input.fetchFn,
  });
  if (!called.ok) return called;

  const obj = extractJsonObject(called.text);
  const parsed = parseLlmIntent(obj);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error, usage: called.usage, model: called.model };
  }
  // Confidence gate: low confidence behaves as not understood.
  if (parsed.value.confidence < 0.55) {
    return { ok: false, error: "llm_low_confidence", usage: called.usage, model: called.model };
  }
  return { ok: true, value: parsed.value, usage: called.usage, model: called.model };
}
