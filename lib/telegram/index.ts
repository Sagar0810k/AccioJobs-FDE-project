/**
 * Telegram Bot Framework for Dellivery NDR Rescue
 * 
 * Provides multi-channel support with Telegram as an alternative to WhatsApp.
 * The primary channel is WhatsApp webhook; Telegram is prepared as an alternative.
 * 
 * To enable: set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env.local
 */

export type TelegramBotConfig = {
  /** Telegram Bot Token from @BotFather */
  botToken: string;
  /** Chat ID to send messages to */
  chatId: string;
  /** Optional: custom command handlers */
  commands?: Record<string, (update: TelegramUpdate) => Promise<void>>;
  /** Optional: webhook URL for receiving updates */
  webhookUrl?: string;
};

/** Telegram Update received from webhook */
export type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
  channel_post?: TelegramMessage;
  edited_channel_post?: TelegramMessage;
  inline_message_id?: string;
}

/** Telegram Message */
export type TelegramMessage = {
  message_id: number;
  from?: TelegramFrom;
  date: number;
  chat?: TelegramChat;
  text?: string;
  caption?: string;
  voice?: TelegramVoice;
  video?: TelegramVideo;
  photo?: TelegramPhoto[];
  caption_entities?: any[];
  new_chat_member?: TelegramChat;
  left_chat_member?: TelegramChat;
  new_chat_title?: string;
  new_chat_photo?: TelegramNewChatPhoto;
  delete_chat_photo?: null;
  group_chat_created?: null;
  supergroup_chat_created?: null;
  migrate_to_group_id?: number;
  migrate_from_group_id?: number;
  payment?: any;
  invoice?: any;
  successful_payment?: any;
  connected_website?: any;
  proximity_negotiation?: any;
  video_note?: TelegramVideoNote;
  location?: TelegramLocation;
  venue?: TelegramVenue;
  new_chat_members?: TelegramChat[];
  left_chat_members?: TelegramChat[];
  new_chat_photo?: any;
  delete_chat_photo?: null;
  group_chat_photo?: any;
  supergroup_chat_photo?: any;
}

/** Telegram From */
export type TelegramFrom = {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
}

/** Telegram Chat */
export type TelegramChat = {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  type: "private" | "group" | "supergroup" | "channel";
}

/** Telegram Voice */
export type TelegramVoice = {
  file_id: string;
  duration: number;
  mime_type: string;
  file_size?: number;
}

/** Telegram Video */
export type TelegramVideo = {
  file_id: string;
  width: number;
  height: number;
  duration: number;
  mime_type: string;
  file_size?: number;
}

/** Telegram Photo */
export type TelegramPhoto = {
  file_id: string;
  width?: number;
  height?: number;
  file_size?: number;
}

/** Telegram Video Note */
export type TelegramVideoNote = {
  file_id: string;
  duration: number;
  thumb?: TelegramPhoto;
  file_size?: number;
}

/** Send a text message via Telegram */
export async function sendTelegramMessage(
  config: TelegramBotConfig,
  text: string,
  parseMode?: "HTML" | "Markdown"
): Promise<{ ok: boolean; message_id?: number; error?: string }> {
  if (!config.botToken || !config.chatId) {
    return { ok: false, error: "bot_token_or_chat_id_missing" };
  }

  const url = `https://api.telegram.org/bot${config.botToken}/sendMessage`;
  const payload: any = {
    chat_id: config.chatId,
    text,
  };
  if (parseMode) {
    payload.parse_mode = parseMode;
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (!data.ok) {
      return { ok: false, error: data.description || "telegram_api_error" };
    }

    return {
      ok: true,
      message_id: data.result.message_id,
    };
  } catch (error: any) {
    return { ok: false, error: error.message };
  }
}

/** Send a voice message via Telegram */
export async function sendTelegramVoice(
  config: TelegramBotConfig,
  fileId: string,
  caption?: string
): Promise<{ ok: boolean; message_id?: number; error?: string }> {
  if (!config.botToken || !config.chatId) {
    return { ok: false, error: "bot_token_or_chat_id_missing" };
  }

  const url = `https://api.telegram.org/bot${config.botToken}/sendVoice`;
  const payload: any = {
    chat_id: config.chatId,
    voice: fileId,
  };
  if (caption) {
    payload.caption = caption;
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (!data.ok) {
      return { ok: false, error: data.description || "telegram_api_error" };
    }

    return {
      ok: true,
      message_id: data.result.message_id,
    };
  } catch (error: any) {
    return { ok: false, error: error.message };
  }
}

/** Get updates from Telegram webhook */
export async function getUpdates(
  config: TelegramBotConfig,
  offset?: number,
  limit?: number,
  timeout?: number
): Promise<{ ok: boolean; updates: TelegramUpdate[]; error?: string }> {
  if (!config.botToken) {
    return { ok: false, updates: [], error: "bot_token_missing" };
  }

  const url = `https://api.telegram.org/bot${config.botToken}/getUpdates`;
  const payload: any = {
    offset,
    limit: limit ?? 100,
    timeout: timeout ?? 30,
  };

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (!data.ok) {
      return { ok: false, updates: [], error: data.description || "telegram_api_error" };
    }

    return { ok: true, updates: data.result ?? [] };
  } catch (error: any) {
    return { ok: false, updates: [], error: error.message };
  }
}

/** Set webhook for Telegram bot */
export async function setWebhook(
  config: TelegramBotConfig,
  url: string
): Promise<{ ok: boolean; error?: string }> {
  if (!config.botToken) {
    return { ok: false, error: "bot_token_missing" };
  }

  const webhookUrl = `${config.botToken}${url}`;
  const apiUrl = `https://api.telegram.org/bot${config.botToken}/setWebhook?url=${encodeURIComponent(webhookUrl)}`;

  try {
    const response = await fetch(apiUrl, {
      method: "GET",
    });

    const data = await response.json();

    if (!data.ok) {
      return { ok: false, error: data.description || "telegram_api_error" };
    }

    return { ok: true };
  } catch (error: any) {
    return { ok: false, error: error.message };
  }
}

/** Delete webhook for Telegram bot */
export async function deleteWebhook(
  config: TelegramBotConfig
): Promise<{ ok: boolean; error?: string }> {
  if (!config.botToken) {
    return { ok: false, error: "bot_token_missing" };
  }

  const apiUrl = `https://api.telegram.org/bot${config.botToken}/deleteWebhook`;

  try {
    const response = await fetch(apiUrl, {
      method: "GET",
    });

    const data = await response.json();

    if (!data.ok) {
      return { ok: false, error: data.description || "telegram_api_error" };
    }

    return { ok: true };
  } catch (error: any) {
    return { ok: false, error: error.message };
  }
}

/** Get webhook info for Telegram bot */
export async function getWebhookInfo(
  config: TelegramBotConfig
): Promise<{
  ok: boolean;
  url?: string;
  has_custom_certificate?: boolean;
  pending_update_count?: number;
  last_error_date?: number;
  last_error_message?: string;
  max_connections?: number;
}> {
  if (!config.botToken) {
    return { ok: false, error: "bot_token_missing" };
  }

  const apiUrl = `https://api.telegram.org/bot${config.botToken}/getWebhookInfo`;

  try {
    const response = await fetch(apiUrl, {
      method: "GET",
    });

    const data = await response.json();

    if (!data.ok) {
      return { ok: false, error: data.description || "telegram_api_error" };
    }

    return {
      ok: data.ok,
      url: data.result?.url,
      has_custom_certificate: data.result?.has_custom_certificate ?? false,
      pending_update_count: data.result?.pending_update_count ?? 0,
      last_error_date: data.result?.last_error_date,
      last_error_message: data.result?.last_error_message,
      max_connections: data.result?.max_connections,
    };
  } catch (error: any) {
    return { ok: false, error: error.message };
  }
}

/** Webhook handler for incoming Telegram updates */
export async function handleTelegramUpdate(
  config: TelegramBotConfig,
  update: TelegramUpdate
): Promise<{ ok: boolean; handled: boolean; error?: string }> {
  if (!config.botToken) {
    return { ok: false, handled: false, error: "bot_token_missing" };
  }

  // Process the update based on type
  if (update.message && update.message.text) {
    const text = update.message.text.trim();

    // Handle /start command
    if (text === "/start") {
      await sendTelegramMessage(config, "Welcome to Dellivery NDR Rescue Bot!\n\nUse /help to see available commands.");
      return { ok: true, handled: true };
    }

    // Handle /help command
    if (text === "/help") {
      await sendTelegramMessage(config, [
        "🤖 Dellivery NDR Rescue Bot Commands:",
        "/start - Start the bot",
        "/help - Show this help message",
        "/status - Check system status",
        "/rescue - Initiate rescue flow",
      ].join("\n"));
      return { ok: true, handled: true };
    }

    // Handle /status command
    if (text === "/status") {
      await sendTelegramMessage(config, "🟢 Dellivery NDR Rescue is running.\n\n• Multilingual support (en/hi/ta/hinglish)\n• Rules-first agent\n• Ops console available\n• WhatsApp integration active");
      return { ok: true, handled: true };
    }

    // Default: echo back with notification
    await sendTelegramMessage(
      config,
      `📥 Received: "${text}"\n\nThe bot is active and ready. Use /help for commands.`
    );
    return { ok: true, handled: true };
  }

  // Unknown update type
  return { ok: true, handled: true };
}

/** Webhook processor for Telegram (to be called by your server) */
export async function processTelegramWebhook(
  config: TelegramBotConfig,
  body: any
): Promise<{ ok: boolean; update?: TelegramUpdate; error?: string }> {
  try {
    const update: TelegramUpdate = {
      update_id: body.update_id ?? 0,
    };

    // Copy message fields if present
    if (body.message) {
      update.message = {
        message_id: body.message.message_id,
        from: body.message.from,
        date: body.message.date,
        chat: body.message.chat,
        text: body.message.text,
        caption: body.message.caption,
        voice: body.message.voice,
        video: body.message.video,
        photo: body.message.photo,
        caption_entities: body.message.caption_entities,
      };
    }

    // Handle the update
    const result = await handleTelegramUpdate(config, update);

    return { ok: result.ok, handled: result.handled, error: result.error };
  } catch (error: any) {
    return { ok: false, error: error.message };
  }
}

/** Configuration form for Telegram bot */
export interface TelegramBotForm {
  botToken: string;
  chatId: string;
  commands?: string[];
  webhookUrl?: string;
}

/** Convert TelegramBotConfig to TelegramBotForm */
export function telegramBotConfigToForm(cfg: TelegramBotConfig): TelegramBotForm {
  return {
    botToken: cfg.botToken,
    chatId: cfg.chatId,
    commands: Object.keys(cfg.commands ?? {}),
    webhookUrl: cfg.webhookUrl,
  };
}

/** Convert TelegramBotForm to TelegramBotConfig */
export function telegramFormToConfig(form: TelegramBotForm): TelegramBotConfig {
  const commands: Record<string, (update: TelegramUpdate) => Promise<void>> = {};
  if (form.commands) {
    form.commands.forEach((cmd) => {
      commands[cmd] = async () => {}; // Placeholder
    });
  }

  return {
    botToken: form.botToken,
    chatId: form.chatId,
    commands,
    webhookUrl: form.webhookUrl,
  };
}