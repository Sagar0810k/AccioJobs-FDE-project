import { describe, expect, it, vi } from "vitest";
import { loadWhatsAppConfigFromEnv, sendWhatsAppText } from "./client";

describe("loadWhatsAppConfigFromEnv", () => {
  it("returns config only when both access token and phone number id are set", () => {
    expect(
      loadWhatsAppConfigFromEnv({
        WHATSAPP_ACCESS_TOKEN: "token",
        WHATSAPP_PHONE_NUMBER_ID: "123",
      } as unknown as NodeJS.ProcessEnv),
    ).toEqual({ accessToken: "token", phoneNumberId: "123" });
    expect(
      loadWhatsAppConfigFromEnv({ WHATSAPP_ACCESS_TOKEN: "token" } as unknown as NodeJS.ProcessEnv),
    ).toBeNull();
    expect(loadWhatsAppConfigFromEnv({} as unknown as NodeJS.ProcessEnv)).toBeNull();
  });
});

describe("sendWhatsAppText", () => {
  const config = { accessToken: "secret-token", phoneNumberId: "123" };

  it("posts a text message to the Cloud API", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.out" }] }), { status: 200 }));
    const res = await sendWhatsAppText({
      to: "919876543210",
      text: "Hello",
      config,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(res).toEqual({ ok: true });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v20.0/123/messages");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer secret-token");
    const body = JSON.parse(String(init.body)) as {
      messaging_product: string;
      to: string;
      type: string;
      text: { body: string };
    };
    expect(body.messaging_product).toBe("whatsapp");
    expect(body.to).toBe("919876543210");
    expect(body.type).toBe("text");
    expect(body.text.body).toBe("Hello");
  });

  it("returns an error for non-2xx responses and network failures", async () => {
    const bad = vi.fn(async () => new Response("nope", { status: 401 }));
    expect(
      await sendWhatsAppText({ to: "1", text: "x", config, fetchFn: bad as unknown as typeof fetch }),
    ).toEqual({ ok: false, error: "whatsapp_http_401" });

    const boom = vi.fn(async () => {
      throw new Error("network");
    });
    expect(
      await sendWhatsAppText({ to: "1", text: "x", config, fetchFn: boom as unknown as typeof fetch }),
    ).toEqual({ ok: false, error: "whatsapp_unavailable" });
  });
});
