import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  parseWhatsAppInbound,
  verifyWhatsAppChallenge,
  verifyWhatsAppSignature,
} from "./webhook";

const PAYLOAD = {
  object: "whatsapp_business_account",
  entry: [
    {
      changes: [
        {
          value: {
            metadata: { phone_number_id: "123" },
            messages: [
              {
                from: "919876543210",
                id: "wamid.1",
                timestamp: "1700000000",
                type: "text",
                text: { body: " Tomorrow morning " },
              },
              {
                from: "919876543210",
                id: "wamid.2",
                timestamp: "1700000001",
                type: "image",
                image: { id: "img" },
              },
            ],
            statuses: [{ id: "s1" }],
          },
        },
      ],
    },
  ],
};

describe("verifyWhatsAppChallenge", () => {
  it("accepts a matching subscribe handshake", () => {
    expect(
      verifyWhatsAppChallenge({
        mode: "subscribe",
        token: "verify-me",
        challenge: "abc123",
        verifyToken: "verify-me",
      }),
    ).toEqual({ ok: true, challenge: "abc123" });
  });

  it("rejects wrong tokens, modes, missing values or disabled config", () => {
    expect(
      verifyWhatsAppChallenge({ mode: "subscribe", token: "wrong", challenge: "abc", verifyToken: "verify-me" }).ok,
    ).toBe(false);
    expect(
      verifyWhatsAppChallenge({ mode: "other", token: "verify-me", challenge: "abc", verifyToken: "verify-me" }).ok,
    ).toBe(false);
    expect(
      verifyWhatsAppChallenge({ mode: "subscribe", token: "verify-me", challenge: null, verifyToken: "verify-me" }).ok,
    ).toBe(false);
    expect(
      verifyWhatsAppChallenge({ mode: "subscribe", token: "verify-me", challenge: "abc", verifyToken: null }).ok,
    ).toBe(false);
  });
});

describe("verifyWhatsAppSignature", () => {
  const raw = JSON.stringify({ hello: "world" });
  const secret = "app-secret";
  const signature = `sha256=${createHmac("sha256", secret).update(raw, "utf8").digest("hex")}`;

  it("accepts the correct HMAC signature", () => {
    expect(verifyWhatsAppSignature(raw, signature, secret)).toBe(true);
  });

  it("rejects tampered bodies, wrong secrets and missing headers", () => {
    expect(verifyWhatsAppSignature(`${raw} `, signature, secret)).toBe(false);
    expect(verifyWhatsAppSignature(raw, signature, "other-secret")).toBe(false);
    expect(verifyWhatsAppSignature(raw, null, secret)).toBe(false);
    expect(verifyWhatsAppSignature(raw, "sha256=short", secret)).toBe(false);
    expect(verifyWhatsAppSignature(raw, signature, "")).toBe(false);
  });
});

describe("parseWhatsAppInbound", () => {
  it("extracts text messages and ignores other types/statuses", () => {
    expect(parseWhatsAppInbound(PAYLOAD)).toEqual([
      {
        from: "919876543210",
        id: "wamid.1",
        text: "Tomorrow morning",
        phoneNumberId: "123",
        timestamp: "1700000000",
      },
    ]);
  });

  it("returns an empty array for invalid payloads or empty text", () => {
    expect(parseWhatsAppInbound(null)).toEqual([]);
    expect(parseWhatsAppInbound({})).toEqual([]);
    expect(
      parseWhatsAppInbound({
        entry: [
          {
            changes: [
              {
                value: {
                  messages: [{ from: "1", id: "m", type: "text", text: { body: "  " } }],
                },
              },
            ],
          },
        ],
      }),
    ).toEqual([]);
  });
});
