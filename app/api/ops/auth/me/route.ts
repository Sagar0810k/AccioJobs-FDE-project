import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = await authorizeOpsRequest(getPool(), request, new Date());
    if (!auth.ok) return opsUnauthorizedResponse();
    return NextResponse.json({
      ok: true,
      user: {
        username: auth.actor.username,
        display_name: auth.actor.displayName,
        role: auth.actor.role,
        kind: auth.actor.kind,
      },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
