import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import twilio from "twilio";

export const dynamic = "force-dynamic";

// Initialize Twilio client - will be null if credentials not configured
let twilioClient = null;
try {
  const twilioAccountSid = process.env.TWILIO_ACCOUNT_SID;
  const twilioAuthToken = process.env.TWILIO_AUTH_TOKEN;
  if (twilioAccountSid && twilioAuthToken) {
    twilioClient = twilio(twilioAccountSid, twilioAuthToken);
  }
} catch {}

/**
 * POST /api/voice/call
 * Initiate an outbound voice call via Twilio
 * Body: { to: "+91xxxxxxxxx", from: "+1xxxxxxxxx", url: "https://..." }
 */
export async function POST(
  request: Request,
  context: { params: {} },
) {
  try {
    const auth = await authorizeOpsRequest(getPool(), request, new Date());
    if (!auth.ok) return opsUnauthorizedResponse();

    const body = await request.json();
    const { to, from, url } = body || {};

    if (!to || !from) {
      return NextResponse.json(
        { ok: false, error: "missing_parameters" },
        { status: 400 }
      );
    }

    // If Twilio not configured, return conceptual result
    if (!twilioClient) {
      return NextResponse.json({
        ok: false,
        error: "twilio_not_configured",
        conceptual: true,
        message: "Twilio SDK not initialized - set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN env vars",
      });
    }

    // Initiate outbound call
    const call = await twilioClient.calls.create({
      to,
      from,
      url: url || "https://handler.twilio.com/wv/xxxxx",
    });

    return NextResponse.json({
      ok: true,
      callSid: call.sid,
      status: call.status,
      duration: call.duration,
    });
  } catch (error: any) {
    console.error("Voice call error:", error);
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }
}

/**
 * GET /api/voice/status/:callSid
 * Check status of a voice call
 */
export async function GET(
  request: Request,
  context: { params: { callSid: string } },
) {
  try {
    const auth = await authorizeOpsRequest(getPool(), request, new Date());
    if (!auth.ok) return opsUnauthorizedResponse();

    if (!twilioClient) {
      return NextResponse.json({
        ok: false,
        error: "twilio_not_configured",
        conceptual: true,
      });
    }

    const call = await twilioClient.calls(context.params.callSid).fetch();

    return NextResponse.json({
      ok: true,
      callSid: call.sid,
      status: call.status,
      duration: call.duration,
      price: call.price,
      dateCreated: call.dateCreated,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 }
    );
  }
}