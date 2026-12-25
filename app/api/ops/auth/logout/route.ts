import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { logoutOpsSession } from "@/lib/ops-auth-db";
import { extractBearerToken } from "@/lib/ops-auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const token = extractBearerToken(request);
  if (token) {
    try {
      await logoutOpsSession(getPool(), token);
    } catch {
      // Sign-out is best-effort; the client drops its local token regardless.
    }
  }
  return NextResponse.json({ ok: true });
}
