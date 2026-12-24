import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { isOpsAuthorized, opsUnauthorizedResponse } from "@/lib/ops-auth";
import { takeoverConversation } from "@/lib/service/ops-actions";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: { id: string } },
) {
  if (!isOpsAuthorized(request)) return opsUnauthorizedResponse();

  const id = context.params?.id?.trim();
  if (!id) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });

  try {
    const result = await takeoverConversation(getPool(), { conversationId: id, now: new Date() });
    if (!result.ok && result.error === "not_found") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, conversation_id: id, state: result.state, mode: result.mode });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}