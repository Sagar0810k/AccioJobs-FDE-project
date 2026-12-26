import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { getCall, startCall, type CallResult } from "@/lib/twilio";

export const dynamic = "force-dynamic";

const respond = (r: CallResult) => NextResponse.json(r, { status: r.ok ? 200 : 502 });
const bad = () => NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });

/** POST /api/voice  Body: { to: "+91XXXXXXXXXX", message?: "..." } */
export async function POST(request: Request) {
  const auth = await authorizeOpsRequest(getPool(), request, new Date());
  if (!auth.ok) return opsUnauthorizedResponse();

  const { to, message } = (await request.json().catch(() => ({}))) ?? {};
  if (typeof to !== "string" || !/^\+[1-9]\d{7,14}$/.test(to)) return bad();
  const text = typeof message === "string" && message.trim()
    ? message.slice(0, 500)
    : "We could not deliver your parcel. Please check your messages to reschedule.";
  return respond(await startCall(to, text));
}

/** GET /api/voice?callSid=... */
export async function GET(request: Request) {
  const auth = await authorizeOpsRequest(getPool(), request, new Date());
  if (!auth.ok) return opsUnauthorizedResponse();

  const callSid = new URL(request.url).searchParams.get("callSid") ?? "";
  if (!/^(CA[0-9a-f]{32}|MOCK\d+)$/.test(callSid)) return bad();
  return respond(await getCall(callSid));
}
