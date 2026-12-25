import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getEnv = vi.fn();
vi.mock("@/lib/env", () => ({ getEnv: () => getEnv() }));

const getPool = vi.fn();
vi.mock("@/lib/db", () => ({ getPool: () => getPool() }));

const processWhatsAppInbound = vi.fn();
vi.mock("@/lib/service/whatsapp", () => ({
  processWhatsAppInbound: (...args: unknown[]) => processWhatsAppInbound(...args),
}));

import { GET, POST } from "./route";

const ENV = {
  WHATSAPP_VERIFY_TOKEN: "verify-me",
  WHATSAPP_APP_SECRET: "app-secret",
  WHATSAPP_ACCESS_TOKEN: "access-token",
  WHATSAPP_PHONE_NUMBER_ID: "123",
};

function sign(raw: string, secret = "app-secret") {
  return `sha256=${createHmac("sha256", secret).update(raw, "utf8").digest("hex")}`;
}

describe("GET /api/webhooks/whatsapp", () => {
  beforeEach(() => {
    getEnv.mockReset();
    getPool.mockReset();
    processWhatsAppInbound.mockReset();
  });

  it("returns 404 when the verify token is not configured", async () => {
    getEnv.mockReturnValue({});
    const res = await GET(
      new Request("http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=x&hub.challenge=abc"),
    );
    expect(res.status).toBe(404);
  });

  it("returns the challenge for a valid subscribe handshake", async () => {
    getEnv.mockReturnValue(ENV);
    const res = await GET(
      new Request(
        "http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=abc123",
      ),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("abc123");
  });

  it("rejects a wrong verify token", async () => {
    getEnv.mockReturnValue(ENV);
    const res = await GET(
      new Request("http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc"),
    );
    expect(res.status).toBe(403);
  });
});

describe("POST /api/webhooks/whatsapp", () => {
  const payload = {
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: "123" },
              messages: [{ from: "919876543210", id: "wamid.1", type: "text", text: { body: "Hi" } }],
            },
          },
        ],
      },
    ],
  };

  beforeEach(() => {
    getEnv.mockReset();
    getPool.mockReset();
    processWhatsAppInbound.mockReset();
    getEnv.mockReturnValue(ENV);
    getPool.mockReturnValue({ query: vi.fn() } as unknown);
    processWhatsAppInbound.mockResolvedValue({ processed: 1, skipped: 0, replied: 1 });
  });

  it("returns 404 when WhatsApp env is incomplete", async () => {
    getEnv.mockReturnValue({ WHATSAPP_VERIFY_TOKEN: "verify-me" });
    const raw = JSON.stringify(payload);
    const res = await POST(
      new Request("http://localhost/api/webhooks/whatsapp", {
        method: "POST",
        headers: { "x-hub-signature-256": sign(raw) },
        body: raw,
      }),
    );
    expect(res.status).toBe(404);
    expect(processWhatsAppInbound).not.toHaveBeenCalled();
  });

  it("rejects missing or invalid signatures", async () => {
    const raw = JSON.stringify(payload);
    const missing = await POST(
      new Request("http://localhost/api/webhooks/whatsapp", { method: "POST", body: raw }),
    );
    expect(missing.status).toBe(403);

    const bad = await POST(
      new Request("http://localhost/api/webhooks/whatsapp", {
        method: "POST",
        headers: { "x-hub-signature-256": sign(raw, "wrong-secret") },
        body: raw,
      }),
    );
    expect(bad.status).toBe(403);
    expect(processWhatsAppInbound).not.toHaveBeenCalled();
  });

  it("verifies the signature and processes inbound messages", async () => {
    const raw = JSON.stringify(payload);
    const res = await POST(
      new Request("http://localhost/api/webhooks/whatsapp", {
        method: "POST",
        headers: { "x-hub-signature-256": sign(raw), "content-type": "application/json" },
        body: raw,
      }),
    );
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, processed: 1, skipped: 0, replied: 1 });
    expect(processWhatsAppInbound).toHaveBeenCalledTimes(1);
    const arg = processWhatsAppInbound.mock.calls[0]![1] as {
      payload: unknown;
      now: Date;
      config: { accessToken: string; phoneNumberId: string };
    };
    expect(arg.payload).toEqual(payload);
    expect(arg.now).toBeInstanceOf(Date);
    expect(arg.config).toEqual({ accessToken: "access-token", phoneNumberId: "123" });
  });

  it("returns 400 for validly signed but invalid JSON", async () => {
    const raw = "not-json";
    const res = await POST(
      new Request("http://localhost/api/webhooks/whatsapp", {
        method: "POST",
        headers: { "x-hub-signature-256": sign(raw) },
        body: raw,
      }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 500 when processing fails", async () => {
    processWhatsAppInbound.mockRejectedValue(new Error("boom"));
    const raw = JSON.stringify(payload);
    const res = await POST(
      new Request("http://localhost/api/webhooks/whatsapp", {
        method: "POST",
        headers: { "x-hub-signature-256": sign(raw) },
        body: raw,
      }),
    );
    expect(res.status).toBe(500);
  });
});
