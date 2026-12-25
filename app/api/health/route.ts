import { NextResponse } from "next/server";
import { dbHealthcheck } from "@/lib/db";
import { envSummary, getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  let envOk = true;
  let envError: string | undefined;
  let env: ReturnType<typeof envSummary> | undefined;

  try {
    getEnv();
    env = envSummary();
  } catch (err) {
    envOk = false;
    envError = err instanceof Error ? err.message : "invalid environment";
  }

  const db = process.env.DATABASE_URL
    ? await dbHealthcheck()
    : { ok: false, error: "DATABASE_URL is not set" };

  // Public endpoint: expose only what the status badges need.
  const safeEnv = env ? { ENABLE_EVAL_HOOKS: env.ENABLE_EVAL_HOOKS } : null;

  const dbSafe = db?.ok
    ? { ok: true }
    : { ok: false, error: "DB healthcheck failed" };
  const ok = envOk && db.ok;
  return NextResponse.json(
    {
      ok,
      service: "dellivery-ndr-rescue",
      time: new Date().toISOString(),
      env: safeEnv ?? null,
      envError: envError ? "invalid environment" : null,
      db: dbSafe,
    },
    { status: ok ? 200 : 503 },
  );
}
