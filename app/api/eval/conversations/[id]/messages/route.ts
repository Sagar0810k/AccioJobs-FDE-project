import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { checkRateLimitSharedSafe, hashRateLimitKey } from "@/lib/security-rate-limit";
import { handleEvalConversationMessage } from "@/lib/service/eval";

export const dynamic = "force-dynamic";

function evalEnabled(): boolean {
  return getEnv().ENABLE_EVAL_HOOKS === "true";
}

function clientIp(request: Request): string {
  const h = request.headers;
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

export async function POST(
  request: Request,
  ctx: { params: { id: string } } | { params: Promise<{ id: string }> },
) {
  if (!evalEnabled()) {
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  }

  const params = await Promise.resolve(ctx.params);
  const id = typeof params?.id === "string" ? params.id.trim() : "";
  if (!id) {
    return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
  }

  let db;
  try {
    db = getPool();
  } catch {
    return NextResponse.json({ ok: false, error: "rate_limit_unavailable" }, { status: 503 });
  }
  const rl = await checkRateLimitSharedSafe(db, {
    key: hashRateLimitKey(["eval:msg", clientIp(request), id]),
    limit: 60,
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
  const bodyClientId = typeof rec?.client_id === "string" && rec.client_id.trim() ? rec.client_id.trim() : null;
  const headerClientId = request.headers.get("idempotency-key")?.trim() || request.headers.get("x-client-id")?.trim() || null;
  const clientId = bodyClientId ?? headerClientId;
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
    const result = await handleEvalConversationMessage({ conversationId: id, text, clientId });
    if (!result.ok) {
      if (result.error === "conversation_not_found") {
        return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
      }
      if (result.busy) {
        return NextResponse.json({ ok: false, error: "busy", messages: [] }, { status: 409 });
      }
      return NextResponse.json({ ok: false, error: "eval_message_failed" }, { status: 500 });
    }
    return NextResponse.json({ messages: result.messages });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "conversation_not_found") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    return NextResponse.json({ ok: false, error: "eval_message_failed" }, { status: 500 });
  }
}
