import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { summarizeConversation } from "@/lib/service/ai-summary";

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

    const result = await summarizeConversation(db, { conversationId: id, now: new Date() });
    if (!result.ok) {
      if (result.error === "not_found") {
        return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
      }
      if (result.error === "llm_unavailable") {
        return NextResponse.json({ ok: false, error: "llm_unavailable" }, { status: 503 });
      }
      return NextResponse.json({ ok: false, error: result.error }, { status: 422 });
    }
    return NextResponse.json({ ok: true, summary: result.summary, model: result.model });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
