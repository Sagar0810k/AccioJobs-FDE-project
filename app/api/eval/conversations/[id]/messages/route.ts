import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { handleEvalConversationMessage } from "@/lib/service/eval";

export const dynamic = "force-dynamic";

function evalEnabled(): boolean {
  return getEnv().ENABLE_EVAL_HOOKS === "true";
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const text = typeof rec?.text === "string" ? rec.text : "";
  if (!text.trim()) {
    return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
  }

  try {
    const result = await handleEvalConversationMessage({ conversationId: id, text });
    return NextResponse.json({ messages: result.messages });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "conversation_not_found") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    return NextResponse.json({ ok: false, error: "eval_message_failed" }, { status: 500 });
  }
}
