import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { startOrGetConversationForNdr } from "@/lib/service/eval";

export const dynamic = "force-dynamic";

function evalEnabled(): boolean {
  return getEnv().ENABLE_EVAL_HOOKS === "true";
}

export async function POST(request: Request) {
  if (!evalEnabled()) {
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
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

  try {
    const result = await startOrGetConversationForNdr({ awb, tmsApiKey });
    return NextResponse.json({
      conversation_id: result.conversationId,
      messages: result.messages,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "ndr_not_found" || msg === "awb_required") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    // Do not leak internals/secrets.
    return NextResponse.json({ ok: false, error: "eval_start_failed" }, { status: 500 });
  }
}
