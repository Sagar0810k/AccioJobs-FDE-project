import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { isOpsAuthorized, opsUnauthorizedResponse } from "@/lib/ops-auth";
import { sendDeskMessage } from "@/lib/service/ops-actions";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: { id: string } },
) {
  if (!isOpsAuthorized(request)) return opsUnauthorizedResponse();

  const id = context.params?.id?.trim();
  if (!id) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });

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
    const result = await sendDeskMessage(getPool(), { conversationId: id, text, now: new Date() });
    if (!result.ok && result.error === "not_found") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    if (!result.ok && result.error === "invalid_request") {
      return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
    }
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, conversation_id: id, message: result.message });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}