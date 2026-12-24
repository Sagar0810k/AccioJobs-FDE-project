import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { isOpsAuthorized, opsUnauthorizedResponse } from "@/lib/ops-auth";
import { getConversationDetail } from "@/lib/service/ops-repo";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: { id: string } },
) {
  if (!isOpsAuthorized(request)) return opsUnauthorizedResponse();

  const id = context.params?.id?.trim();
  if (!id) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });

  try {
    const db = getPool();
    const detail = await getConversationDetail(db, id);
    if (!detail) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, ...detail });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}