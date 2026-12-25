import { z } from "zod";

function isValidEncryptionKey(raw: string): boolean {
  if (!raw) return false;
  try {
    if (Buffer.from(raw, "base64").length === 32) return true;
  } catch {
    // ignore invalid base64
  }
  try {
    if (Buffer.from(raw, "hex").length === 32) return true;
  } catch {
    // ignore invalid hex
  }
  return Buffer.from(raw, "utf8").length === 32;
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1).optional(),
  TMS_BASE_URL: z.string().url().default("https://d2fx6o52qv8n2b.cloudfront.net"),
  TMS_API_KEY: z.string().min(1).optional(),
  LLM_BASE_URL: z.string().url().optional(),
  LLM_API_KEY: z.string().min(1).optional(),
  LLM_MODEL: z.string().min(1).optional(),
  ENCRYPTION_KEY: z
    .string()
    .min(1)
    .refine(isValidEncryptionKey, {
      message: "must be a 32-byte key (base64, hex, or raw utf8)",
    }),
  ENABLE_EVAL_HOOKS: z.enum(["true", "false"]).default("false"),
  CRON_SECRET: z.string().min(1).optional(),
  OPS_PASSWORD: z.string().min(1).optional(),
  OPS_AGENT_USERS: z.string().min(1).optional(),
  ENABLE_AI_SUMMARY: z.enum(["true", "false"]).default("false"),
  WHATSAPP_VERIFY_TOKEN: z.string().min(1).optional(),
  WHATSAPP_APP_SECRET: z.string().min(1).optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().min(1).optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function resetEnvCacheForTests() {
  cached = null;
}

export function getEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment: ${message}`);
  }
  cached = parsed.data;
  return cached;
}

export function envSummary() {
  const env = getEnv();
  return {
    DATABASE_URL: Boolean(env.DATABASE_URL),
    TMS_BASE_URL: env.TMS_BASE_URL,
    TMS_API_KEY: Boolean(env.TMS_API_KEY),
    LLM_BASE_URL: Boolean(env.LLM_BASE_URL),
    LLM_API_KEY: Boolean(env.LLM_API_KEY),
    LLM_MODEL: Boolean(env.LLM_MODEL),
    ENCRYPTION_KEY: Boolean(env.ENCRYPTION_KEY),
    ENABLE_EVAL_HOOKS: env.ENABLE_EVAL_HOOKS === "true",
    CRON_SECRET: Boolean(env.CRON_SECRET),
    OPS_PASSWORD: Boolean(env.OPS_PASSWORD),
    OPS_AGENT_USERS: Boolean(env.OPS_AGENT_USERS),
    ENABLE_AI_SUMMARY: env.ENABLE_AI_SUMMARY === "true",
    WHATSAPP_VERIFY_TOKEN: Boolean(env.WHATSAPP_VERIFY_TOKEN),
    WHATSAPP_APP_SECRET: Boolean(env.WHATSAPP_APP_SECRET),
    WHATSAPP_ACCESS_TOKEN: Boolean(env.WHATSAPP_ACCESS_TOKEN),
    WHATSAPP_PHONE_NUMBER_ID: Boolean(env.WHATSAPP_PHONE_NUMBER_ID),
  };
}
