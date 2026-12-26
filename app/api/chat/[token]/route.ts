import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { getQuickReplies } from "@/lib/agent/quick-replies";
import { checkRateLimitSharedSafe, hashRateLimitKey } from "@/lib/security-rate-limit";
import {
  getChatOrderSummary,
  getConversationByPublicToken,
  listMessages,
} from "@/lib/service/conversation-repo";
import { handleInboundMessage } from "@/lib/service/orchestrator";
import { getTenantApiKey } from "@/lib/service/sync-db";
import { createTmsClient } from "@/lib/tms/client";
import { createDbRateLimiter } from "@/lib/tms/rate-limit";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

function parseAfterId(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) return null;
  return n;
}

export async function GET(
  request: Request,
  context: { params: { token: string } | Promise<{ token: string }> },
) {
  const params = await Promise.resolve(context.params);
  const token = typeof params?.token === "string" ? params.token.trim() : "";
  if (!token) {
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  }

  try {
    const db = getPool();
    const conv = await getConversationByPublicToken(db, token);
    if (!conv) {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }

    const url = new URL(request.url);
    const afterId = parseAfterId(url.searchParams.get("after_id"));
    const messages = await listMessages(db, {
      conversationId: conv.id,
      limit: 500,
      ...(afterId !== null ? { afterId } : {}),
    });
    const summary = await getChatOrderSummary(db, conv);
    const quickReplies = getQuickReplies({
      state: conv.state,
      language: conv.language,
      reasonCode: summary?.reason_code ?? null,
      context: conv.context ?? {},
    });

    return NextResponse.json({
      conversation_id: conv.id,
      state: conv.state,
      language: conv.language ?? "en",
      messages: messages.map((m) => ({
        id: m.id,
        sender: m.sender,
        body: m.body,
        created_at: m.created_at,
        client_id: m.client_id ?? null,
      })),
      quick_replies: quickReplies,
      order_summary: summary,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: { token: string } | Promise<{ token: string }> },
) {
  const params = await Promise.resolve(context.params);
  const token = typeof params?.token === "string" ? params.token.trim() : "";
  if (!token) {
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";

  let db;
  try {
    db = getPool();
  } catch {
    return NextResponse.json({ ok: false, error: "rate_limit_unavailable" }, { status: 503 });
  }
  const rl = await checkRateLimitSharedSafe(db, {
    key: hashRateLimitKey(["chat:msg", ip, token]),
    limit: 30,
    windowMs: 60_000,
    now: new Date(),
  });
  if (!rl.ok) {
    if (rl.unavailable) {
      return NextResponse.json({ ok: false, error: "rate_limit_unavailable" }, { status: 503 });
    }
    return NextResponse.json(
      { ok: false, error: "rate_limited" },
      {
        status: 429,
        headers: { "retry-after": String(Math.max(1, Math.ceil(rl.retryAfterMs / 1000))) },
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const text = typeof rec?.text === "string" ? rec.text : "";
  const clientId = typeof rec?.client_id === "string" && rec.client_id.trim() ? rec.client_id.trim() : null;

  if (!text.trim()) {
    return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
  }
  if (text.length > 2000) {
    return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
  }
  if (clientId && clientId.length > 128) {
    return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
  }

  try {
    const conv = await getConversationByPublicToken(db, token);
    let tmsClient = null as ReturnType<typeof createTmsClient> | null;
    if (conv?.tenant_id) {
      const apiKey = await getTenantApiKey(conv.tenant_id);
      if (apiKey) {
        const env = getEnv();
        tmsClient = createTmsClient({ baseUrl: env.TMS_BASE_URL, apiKey, tenantId: conv.tenant_id, limiter: createDbRateLimiter(), timeoutMs: 4000, maxRetries: 1 });
      } else if (getEnv().TMS_API_KEY) {
        // Env-single-tenant fallback (pilot).
        const env = getEnv();
        const { tenantIdFromApiKey } = await import("@/lib/service/tms-runtime");
        const envTenantId = tenantIdFromApiKey(env.TMS_API_KEY!);
        if (envTenantId === conv.tenant_id) {
          tmsClient = createTmsClient({ baseUrl: env.TMS_BASE_URL, apiKey: env.TMS_API_KEY!, tenantId: envTenantId, limiter: createDbRateLimiter(), timeoutMs: 4000, maxRetries: 1 });
        }
      }
    }

    const result = await handleInboundMessage({
      publicToken: token,
      message: text,
      clientId,
      now: new Date(),
      db,
      tmsClient,
    });

    if (!result.ok && result.error === "conversation_not_found") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    if (!result.ok && result.busy) {
      return NextResponse.json(
        { ok: false, error: "busy", conversation_id: result.conversationId, state: result.state, replies: [] },
        { status: 409 },
      );
    }
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
    }

    return NextResponse.json({
      conversation_id: result.conversationId,
      state: result.state,
      replies: result.replies.map((t) => ({ text: t })),
    });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
