import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { getOpsMetrics } from "@/lib/service/ops-repo";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const db = getPool();
    const auth = await authorizeOpsRequest(db, request, new Date());
    if (!auth.ok) return opsUnauthorizedResponse();

    const metrics = await getOpsMetrics(db, new Date());
    return NextResponse.json({ ok: true, metrics });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
