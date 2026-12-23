import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { runSyncRuntime } from "@/lib/service/sync-runtime";

export const dynamic = "force-dynamic";

function isAuthorized(request: Request, cronSecret: string): boolean {
  const headerSecret = request.headers.get("x-cron-secret");
  if (headerSecret && headerSecret === cronSecret) return true;
  const auth = request.headers.get("authorization");
  if (auth === "Bearer " + cronSecret) return true;
  // Legacy fallback only.
  const querySecret = new URL(request.url).searchParams.get("secret");
  if (querySecret && querySecret === cronSecret) return true;
  return false;
}

export async function POST(request: Request) {
  const env = getEnv();
  if (!env.CRON_SECRET || !isAuthorized(request, env.CRON_SECRET)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  // Webhook payload is treated as untrusted hint. Do not log URL/body.
  // Trigger bounded sync; ignore body.
  try {
    const result = await runSyncRuntime({ perPage: 50, maxPages: 1 });
    return NextResponse.json({ ok: true, accepted: true, ...result });
  } catch {
    return NextResponse.json({ ok: false, error: "sync_failed" }, { status: 500 });
  }
}
