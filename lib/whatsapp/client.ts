export type WhatsAppConfig = {
  accessToken: string;
  phoneNumberId: string;
};

export function loadWhatsAppConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): WhatsAppConfig | null {
  const accessToken = env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!accessToken || !phoneNumberId) return null;
  return { accessToken, phoneNumberId };
}

/** Business-initiated messages must use a template approved by Meta. */
export async function sendWhatsAppTemplate(input: { to: string; name: string; config: WhatsAppConfig }): Promise<boolean> {
  try {
    const res = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(input.config.phoneNumberId)}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${input.config.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: input.to, type: "template", template: { name: input.name, language: { code: "en" } } }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Sends a plain text WhatsApp Cloud API message. Never logs tokens or message bodies. */
export async function sendWhatsAppText(input: {
  to: string;
  text: string;
  config: WhatsAppConfig;
  fetchFn?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const fetchFn = input.fetchFn ?? fetch;
  const url = `https://graph.facebook.com/v20.0/${encodeURIComponent(input.config.phoneNumberId)}/messages`;
  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${input.config.accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: input.to,
        type: "text",
        text: { preview_url: false, body: input.text.slice(0, 4096) },
      }),
    });
    if (!res.ok) return { ok: false, error: `whatsapp_http_${res.status}` };
    return { ok: true };
  } catch {
    return { ok: false, error: "whatsapp_unavailable" };
  }
}
