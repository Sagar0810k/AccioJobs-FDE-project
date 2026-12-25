import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { listConversationSummaries, parseListLimit } from "@/lib/service/ops-repo";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const db = getPool();
    const auth = await authorizeOpsRequest(db, request, new Date());
    if (!auth.ok) return opsUnauthorizedResponse();

    const url = new URL(request.url);
    const state = url.searchParams.get("state");
    const mode = url.searchParams.get("mode");
    const cursor = url.searchParams.get("cursor");
    const limit = parseListLimit(url.searchParams.get("limit"));

    const result = await listConversationSummaries(db, { state, mode, limit, cursor });
    return NextResponse.json({
      ok: true,
      items: result.items,
      next_cursor: result.next_cursor,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
