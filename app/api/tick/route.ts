import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { runSyncRuntime } from "@/lib/service/sync-runtime";

export const dynamic = "force-dynamic";

function isAuthorized(request: Request, cronSecret: string): boolean {
  const headerSecret = request.headers.get("x-cron-secret");
  if (headerSecret && headerSecret === cronSecret) return true;
  const auth = request.headers.get("authorization");
  if (auth === "Bearer " + cronSecret) return true;
  return false;
}

export async function POST(request: Request) {
  const env = getEnv();
  if (!env.CRON_SECRET || !isAuthorized(request, env.CRON_SECRET)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  try {
    const result = await runSyncRuntime({ perPage: 50, maxPages: 2 });
    return NextResponse.json({ ok: true, ...result });
  } catch {
    // Do not leak internals/secrets.
    return NextResponse.json({ ok: false, error: "sync_failed" }, { status: 500 });
  }
}
