import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { processWhatsAppInbound } from "@/lib/service/whatsapp";
import { verifyWhatsAppChallenge, verifyWhatsAppSignature } from "@/lib/whatsapp/webhook";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const env = getEnv();
    if (!env.WHATSAPP_VERIFY_TOKEN) {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    const url = new URL(request.url);
    const result = verifyWhatsAppChallenge({
      mode: url.searchParams.get("hub.mode"),
      token: url.searchParams.get("hub.verify_token"),
      challenge: url.searchParams.get("hub.challenge"),
      verifyToken: env.WHATSAPP_VERIFY_TOKEN,
    });
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    }
    return new Response(result.challenge, {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const env = getEnv();
    if (
      !env.WHATSAPP_APP_SECRET ||
      !env.WHATSAPP_ACCESS_TOKEN ||
      !env.WHATSAPP_PHONE_NUMBER_ID
    ) {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }

    const raw = await request.text();
    const signature = request.headers.get("x-hub-signature-256");
    if (!verifyWhatsAppSignature(raw, signature, env.WHATSAPP_APP_SECRET)) {
      return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
    }

    const result = await processWhatsAppInbound(getPool(), {
      payload,
      now: new Date(),
      config: {
        accessToken: env.WHATSAPP_ACCESS_TOKEN,
        phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
      },
    });
    // A non-2xx makes Meta redeliver; messages already processed are deduped.
    return NextResponse.json({ ok: !result.busy, ...result }, { status: result.busy ? 503 : 200 });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
