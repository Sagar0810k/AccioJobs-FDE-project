import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";

export const dynamic = "force-dynamic";

// Twilio client initialised lazily below to avoid "Module not found" build error
// when the twilio SDK is not installed or env vars are absent.
let twilioClient: any = null;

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

    // Lazy-initialise Twilio SDK only when env vars are present.
    if (!twilioClient && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
      try {
        twilioClient = require("twilio")(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
      } catch {
        twilioClient = null;
      }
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

    // Lazy-initialise Twilio SDK only when env vars are present.
    if (!twilioClient && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
      try {
        twilioClient = require("twilio")(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
      } catch {
        twilioClient = null;
      }
    }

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