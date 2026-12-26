import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { takeoverConversation } from "@/lib/service/ops-actions";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: { id: string } | Promise<{ id: string }> },
) {
  try {
    const db = getPool();
    const auth = await authorizeOpsRequest(db, request, new Date());
    if (!auth.ok) return opsUnauthorizedResponse();

    const params = await Promise.resolve(context.params);
    const id = typeof params?.id === "string" ? params.id.trim() : "";
    if (!id) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });

    const result = await takeoverConversation(db, {
      conversationId: id,
      now: new Date(),
      actor: { username: auth.actor.username, displayName: auth.actor.displayName },
    });
    if (!result.ok && result.error === "not_found") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    if (!result.ok && result.error === "already_taken") {
      return NextResponse.json({ ok: false, error: "already_taken" }, { status: 409 });
    }
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, conversation_id: id, state: result.state, mode: result.mode });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
