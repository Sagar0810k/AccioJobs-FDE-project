import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { sendDeskMessage } from "@/lib/service/ops-actions";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: { id: string } | Promise<{ id: string }> },
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const text = typeof rec?.text === "string" ? rec.text : "";
  const clientId =
    typeof rec?.client_id === "string" && rec.client_id.trim() && rec.client_id.trim().length <= 128
      ? rec.client_id.trim()
      : null;
  if (!text.trim()) {
    return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
  }
  if (text.length > 2000) {
    return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
  }

  try {
    const db = getPool();
    const auth = await authorizeOpsRequest(db, request, new Date());
    if (!auth.ok) return opsUnauthorizedResponse();

    const params = await Promise.resolve(context.params);
    const id = typeof params?.id === "string" ? params.id.trim() : "";
    if (!id) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });

    const result = await sendDeskMessage(db, {
      conversationId: id,
      text,
      now: new Date(),
      clientId,
      actor: { username: auth.actor.username, displayName: auth.actor.displayName },
    });
    if (!result.ok && result.error === "not_found") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    if (!result.ok && result.error === "invalid_request") {
      return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
    }
    if (!result.ok && result.error === "promise_not_allowed") {
      return NextResponse.json({ ok: false, error: "promise_not_allowed" }, { status: 422 });
    }
    if (!result.ok && result.error === "opted_out") {
      return NextResponse.json({ ok: false, error: "opted_out" }, { status: 409 });
    }
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, conversation_id: id, message: result.message });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
