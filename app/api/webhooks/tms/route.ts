import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";

export async function POST(request: Request) {
  const env = getEnv();
  const secret = new URL(request.url).searchParams.get("secret");
  if (!env.CRON_SECRET || !secret || secret !== env.CRON_SECRET) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  // Webhook payload is treated as untrusted hint. Real sync happens via polling/tick.
  // We intentionally do not mutate state based on body alone.
  return NextResponse.json({ ok: true, accepted: true });
}
