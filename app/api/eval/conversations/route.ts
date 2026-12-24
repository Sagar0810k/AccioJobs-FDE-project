import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { checkRateLimit } from "@/lib/security-rate-limit";
import { startOrGetConversationForNdr } from "@/lib/service/eval";

export const dynamic = "force-dynamic";

function evalEnabled(): boolean {
  return getEnv().ENABLE_EVAL_HOOKS === "true";
}

function clientIp(request: Request): string {
  const h = request.headers;
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

export async function POST(request: Request) {
  if (!evalEnabled()) {
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  }

  const rl = checkRateLimit({ key: `eval:start:${clientIp(request)}`, limit: 30, windowMs: 60_000 });
  if (!rl.ok) {
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const awb = typeof rec?.awb === "string" ? rec.awb.trim() : "";
  const tmsApiKey = typeof rec?.tms_api_key === "string" ? rec.tms_api_key.trim() : "";
  if (!awb || !tmsApiKey) {
    return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
  }
  if (awb.length > 64 || tmsApiKey.length > 256) {
    return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
  }

  try {
    const result = await startOrGetConversationForNdr({ awb, tmsApiKey });
    return NextResponse.json({
      conversation_id: result.conversationId,
      chat_url: result.chatUrl,
      messages: result.messages,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "ndr_not_found") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    if (msg === "awb_required") {
      return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
    }
    // Do not leak internals/secrets.
    return NextResponse.json({ ok: false, error: "eval_start_failed" }, { status: 500 });
  }
}
