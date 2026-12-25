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

  // Mask sensitive config from env output
  const safeEnv = env
    ? {
        ...env,
        // Hide TMS-related secrets
        TMS_BASE_URL: undefined,
        TMS_API_KEY: undefined,
        // Hide any keys ending with secret/key/password
        ...Object.fromEntries(
          Object.entries(env).filter(([k]) => !/secret|key|password$/i.test(k))
        ),
      }
    : null;

  const dbSafe = db?.ok
    ? { ok: true }
    : { ok: false, error: db.error ?? "DB healthcheck failed" };
  const ok = envOk && db.ok;
  return NextResponse.json(
    {
      ok,
      service: "dellivery-ndr-rescue",
      time: new Date().toISOString(),
      env: safeEnv ?? null,
      envError: envError ?? null,
      db: dbSafe,
    },
    { status: ok ? 200 : 503 },
  );
}
