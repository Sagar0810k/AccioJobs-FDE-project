import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import {
  ensureBootstrapOpsUsers,
  hashClientIp,
  loginOpsAgent,
  loginOpsSharedPassword,
} from "@/lib/ops-auth-db";
import { checkRateLimitSharedSafe, hashRateLimitKey } from "@/lib/security-rate-limit";

export const dynamic = "force-dynamic";

function clientIp(request: Request): string {
  const h = request.headers;
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }
  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const username = typeof rec?.username === "string" ? rec.username.trim() : "";
  const password = typeof rec?.password === "string" ? rec.password : "";
  if (!password || username.length > 80 || password.length > 200) {
    return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
  }

  const ip = clientIp(request);
  try {
    const db = getPool();
    const rl = await checkRateLimitSharedSafe(db, {
      key: hashRateLimitKey(["ops:login", hashClientIp(ip)]),
      limit: 30,
      windowMs: 60_000,
      now: new Date(),
    });
    if (!rl.ok) {
      if (rl.unavailable) {
        return NextResponse.json({ ok: false, error: "rate_limit_unavailable" }, { status: 503 });
      }
      const retryAfterS = Math.max(1, Math.ceil(rl.retryAfterMs / 1000));
      return NextResponse.json(
        { ok: false, error: "too_many_attempts", retry_after_s: retryAfterS },
        { status: 429, headers: { "retry-after": String(retryAfterS) } },
      );
    }

    if (!username) {
      const shared = await loginOpsSharedPassword(db, { password, ip, now: new Date() });
      if (!shared.ok) {
        if (shared.error === "too_many_attempts") {
          return NextResponse.json(
            { ok: false, error: "too_many_attempts", retry_after_s: shared.retryAfterSeconds },
            { status: 429, headers: { "retry-after": String(shared.retryAfterSeconds) } },
          );
        }
        return NextResponse.json({ ok: false, error: "invalid_credentials" }, { status: 401 });
      }
      return NextResponse.json({ ok: true, mode: "shared" });
    }

    await ensureBootstrapOpsUsers(db);
    const result = await loginOpsAgent(db, { username, password, ip, now: new Date() });
    if (!result.ok) {
      if (result.error === "too_many_attempts") {
        return NextResponse.json(
          { ok: false, error: "too_many_attempts", retry_after_s: result.retryAfterSeconds },
          { status: 429, headers: { "retry-after": String(result.retryAfterSeconds) } },
        );
      }
      return NextResponse.json({ ok: false, error: "invalid_credentials" }, { status: 401 });
    }
    return NextResponse.json({
      ok: true,
      mode: "agent",
      token: result.token,
      expires_at: result.expiresAt,
      user: {
        username: result.user.username,
        display_name: result.user.displayName,
        role: result.user.role,
      },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
