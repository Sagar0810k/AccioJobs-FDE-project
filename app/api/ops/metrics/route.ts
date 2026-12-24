import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { isOpsAuthorized, opsUnauthorizedResponse } from "@/lib/ops-auth";
import { getOpsMetrics } from "@/lib/service/ops-repo";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isOpsAuthorized(request)) return opsUnauthorizedResponse();

  try {
    const metrics = await getOpsMetrics(getPool());
    return NextResponse.json({ ok: true, metrics });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}