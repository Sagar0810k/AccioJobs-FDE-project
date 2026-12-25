import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { getConversationDetail } from "@/lib/service/ops-repo";

export const dynamic = "force-dynamic";

export async function GET(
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

    const detail = await getConversationDetail(db, id);
    if (!detail) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, ...detail });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
