import { randomInt, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { opsUnauthorizedResponse } from "@/lib/ops-auth";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { processWhatsAppInbound } from "@/lib/service/whatsapp";
import { processTelegramUpdate } from "@/lib/telegram";

export const dynamic = "force-dynamic";

/**
 * Mock inbound for WhatsApp / Telegram (ops login required). Runs the real agent,
 * captures outgoing messages and sends nothing to Meta or Telegram.
 * Body: { channel: "whatsapp" | "telegram", from: "<phone or chat id>", text: "..." }
 */
export async function POST(request: Request) {
  try {
    const db = getPool();
    const auth = await authorizeOpsRequest(db, request, new Date());
    if (!auth.ok) return opsUnauthorizedResponse();

    const { channel, from, text } = (await request.json().catch(() => ({}))) ?? {};
    if ((channel !== "whatsapp" && channel !== "telegram") || typeof from !== "string" || !from || typeof text !== "string" || !text) {
      return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
    }

    const replies: string[] = [];
    const capture = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      replies.push(typeof body.text === "string" ? body.text : body.text.body);
      return new Response("{}");
    }) as typeof fetch;

    if (channel === "telegram") {
      await processTelegramUpdate(db, {
        update: { update_id: randomInt(2 ** 47), message: { text, chat: { id: from, type: "private" } } },
        now: new Date(),
        fetchFn: capture,
      });
      return NextResponse.json({ ok: true, mock: true, replies });
    }

    const result = await processWhatsAppInbound(db, {
      payload: {
        entry: [{ changes: [{ value: { metadata: { phone_number_id: "mock" }, messages: [{ id: randomUUID(), from, type: "text", text: { body: text } }] } }] }],
      },
      now: new Date(),
      config: { accessToken: "mock", phoneNumberId: "mock" },
      fetchFn: capture,
    });
    return NextResponse.json({ ok: true, mock: true, ...result, replies });
  } catch {
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
