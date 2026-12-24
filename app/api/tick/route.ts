import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { runTick } from "@/lib/service/tick";

export const dynamic = "force-dynamic";

function isAuthorized(request: Request, cronSecret: string): boolean {
  const headerSecret = request.headers.get("x-cron-secret");
  if (headerSecret && headerSecret === cronSecret) return true;
  const auth = request.headers.get("authorization");
  if (auth === "Bearer " + cronSecret) return true;
  return false;
}

async function handle(request: Request) {
  const env = getEnv();
  if (!env.CRON_SECRET || !isAuthorized(request, env.CRON_SECRET)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  try {
    const result = await runTick({ perPage: 50, maxPages: 2, outboxLimit: 25, reminderLimit: 25 });
    return NextResponse.json({ ok: true, ...result });
  } catch {
    // Do not leak internals/secrets.
    return NextResponse.json({ ok: false, error: "tick_failed" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return handle(request);
}

export async function GET(request: Request) {
  return handle(request);
}
