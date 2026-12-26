import type { Pool } from "pg";
import { handleInboundMessage } from "@/lib/service/orchestrator";

/** Sends a Telegram message. Without TELEGRAM_BOT_TOKEN nothing leaves the server (mock). */
export async function sendTelegramText(
  chatId: string,
  text: string,
  fetchFn?: typeof fetch,
): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token && !fetchFn) return true;
  try {
    const res = await (fetchFn ?? fetch)(`https://api.telegram.org/bot${token ?? "mock"}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4096) }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

type Update = {
  update_id?: number;
  message?: { text?: string; chat?: { id?: number | string; type?: string } };
};

/**
 * A customer links a chat with `/start <public_token>` (deep link
 * https://t.me/<bot>?start=<token>). Later messages go through the normal agent.
 */
export async function processTelegramUpdate(
  db: Pool,
  input: { update: unknown; now: Date; fetchFn?: typeof fetch; handleInbound?: typeof handleInboundMessage },
): Promise<{ replies: string[] }> {
  const update = (input.update ?? {}) as Update;
  const text = update.message?.text?.trim();
  const chat = update.message?.chat;
  if (!text || chat?.id === undefined || (chat.type && chat.type !== "private")) return { replies: [] };
  const chatId = String(chat.id);

  const send = async (replies: string[]) => {
    for (const r of replies) await sendTelegramText(chatId, r, input.fetchFn);
    return { replies };
  };

  const start = /^\/start(?:\s+([\w-]{1,64}))?$/.exec(text);
  if (start) {
    const conv = start[1]
      ? (await db.query<{ id: string }>("select id from conversations where public_token = $1", [start[1]])).rows[0]
      : undefined;
    if (!conv) return send(["Please open the Telegram link sent for your delivery."]);
    await db.query(
      `insert into telegram_links (chat_id, conversation_id) values ($1, $2)
       on conflict (chat_id) do update set conversation_id = excluded.conversation_id`,
      [chatId, conv.id],
    );
    const last = await db.query<{ body: string }>(
      "select body from messages where conversation_id = $1 and sender <> 'customer' order by id desc limit 1",
      [conv.id],
    );
    return send([last.rows[0]?.body ?? "You're connected. Reply here about your delivery."]);
  }

  const link = (
    await db.query<{ public_token: string; id: string }>(
      `select c.id, c.public_token from telegram_links l
       join conversations c on c.id = l.conversation_id where l.chat_id = $1`,
      [chatId],
    )
  ).rows[0];
  if (!link) return send(["Please open the Telegram link sent for your delivery."]);

  // Telegram retries webhooks; update_id identifies a redelivery.
  const clientId = `tg:${update.update_id}`;
  const seen = await db.query(
    "select 1 from messages where conversation_id = $1 and client_id = $2 limit 1",
    [link.id, clientId],
  );
  if (seen.rows.length > 0) return { replies: [] };

  const result = await (input.handleInbound ?? handleInboundMessage)({
    db,
    publicToken: link.public_token,
    message: text.slice(0, 1000),
    clientId,
    now: input.now,
  });
  // Throwing makes the webhook answer 500, so Telegram redelivers.
  if (result.busy && !result.ok) throw new Error("busy");
  return result.ok ? send(result.replies) : { replies: [] };
}
