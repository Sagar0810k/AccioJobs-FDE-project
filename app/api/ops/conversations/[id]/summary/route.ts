import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { checkRateLimitSharedSafe, hashRateLimitKey } from "@/lib/security-rate-limit";
import { summarizeConversation } from "@/lib/service/ai-summary";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: { id: string } | Promise<{ id: string }> },
) {
  try {
    const db = getPool();
    const auth = await authorizeOpsRequest(db, request, new Date());
    if (!auth.ok) return opsUnauthorizedResponse();

    const params = await Promise.resolve(context.params);
    const id = typeof params?.id === "string" ? params.id.trim() : "";
    if (!id) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });

    // Rate limit: 3 summary requests per 15 minutes per ops session
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rl = await checkRateLimitSharedSafe(db, {
      key: hashRateLimitKey(["ops:summary", auth.actor.username, ip]),
      limit: 3,
      windowMs: 15 * 60_000,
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

    const result = await summarizeConversation(db, { conversationId: id, now: new Date() });
    if (!result.ok) {
      if (result.error === "not_found") {
        return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
      }
      if (result.error === "llm_unavailable") {
        return NextResponse.json({ ok: false, error: "llm_unavailable" }, { status: 503 });
      }
      return NextResponse.json({ ok: false, error: result.error }, { status: 422 });
    }
    return NextResponse.json({ ok: true, summary: result.summary, model: result.model });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
