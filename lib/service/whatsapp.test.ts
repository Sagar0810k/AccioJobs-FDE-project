import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";

vi.mock("@/lib/security", () => ({
  hmacSha256: (v: string) => `hash:${v}`,
}));

const handleInboundMessage = vi.fn();
vi.mock("./orchestrator", () => ({
  handleInboundMessage: (...args: unknown[]) => handleInboundMessage(...args),
}));

import { phoneHashCandidates, processWhatsAppInbound } from "./whatsapp";

const CONFIG = { accessToken: "token", phoneNumberId: "123" };
const NOW = new Date("2026-12-25T10:00:00.000Z");

function payload(text = "Tomorrow morning", id = "wamid.1", phoneNumberId = "123") {
  return {
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: phoneNumberId },
              messages: [
                {
                  from: "919876543210",
                  id,
                  timestamp: "1700000000",
                  type: "text",
                  text: { body: text },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

function makeDb(options: { conv?: { id: string; public_token: string } | null; existing?: boolean } = {}) {
  const conv = options.conv === undefined ? { id: "conv-1", public_token: "tok-1" } : options.conv;
  const query = vi.fn(async (sql: string, _params?: unknown[]) => {
    if (sql.includes("join shipments s")) {
      return { rows: conv ? [conv] : [], rowCount: conv ? 1 : 0 };
    }
    if (sql.includes("from messages")) {
      return { rows: options.existing ? [{ "?column?": 1 }] : [], rowCount: options.existing ? 1 : 0 };
    }
    return { rows: [], rowCount: 0 };
  });
  return { db: { query } as unknown as Pool, query };
}

describe("phoneHashCandidates", () => {
  it("hashes raw, digits, last-10 and +91 variants without storing the raw number", () => {
    const hashes = phoneHashCandidates("919876543210");
    expect(hashes).toContain("hash:919876543210");
    expect(hashes).toContain("hash:9876543210");
    expect(hashes.every((h) => h.startsWith("hash:"))).toBe(true);
    expect(phoneHashCandidates("9876543210")).toContain("hash:+919876543210");
    expect(phoneHashCandidates("")).toEqual([]);
  });
});

describe("processWhatsAppInbound", () => {
  beforeEach(() => {
    handleInboundMessage.mockReset();
    handleInboundMessage.mockResolvedValue({ ok: true, conversationId: "conv-1", state: "AWAIT_INTENT", replies: ["Thanks, which date works?"] });
  });

  it("maps phone hash -> conversation, dedupes via client_id, runs orchestrator and sends replies", async () => {
    const { db, query } = makeDb();
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.out" }] }), { status: 200 }));
    const result = await processWhatsAppInbound(db, {
      payload: payload(),
      now: NOW,
      config: CONFIG,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(result).toEqual({ processed: 1, skipped: 0, replied: 1 });

    const findCall = query.mock.calls.find((c) => String(c[0]).includes("join shipments s"));
    const hashes = (findCall?.[1] as unknown[] | undefined)?.[0] as string[];
    expect(hashes).toContain("hash:9876543210");
    expect(hashes).not.toContain("919876543210");
    expect(hashes).not.toContain("9876543210");

    expect(handleInboundMessage).toHaveBeenCalledTimes(1);
    const arg = handleInboundMessage.mock.calls[0]![0] as {
      db: unknown;
      publicToken: string;
      message: string;
      clientId: string;
      now: Date;
    };
    expect(arg.db).toBe(db);
    expect(arg.publicToken).toBe("tok-1");
    expect(arg.message).toBe("Tomorrow morning");
    expect(arg.clientId).toBe("wa:wamid.1");
    expect(arg.now).toBe(NOW);

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v20.0/123/messages");
    const sent = JSON.parse(String(init.body)) as { to: string; text: { body: string } };
    expect(sent.to).toBe("919876543210");
    expect(sent.text.body).toBe("Thanks, which date works?");
  });

  it("skips duplicate provider message ids without calling the orchestrator", async () => {
    const { db } = makeDb({ existing: true });
    const fetchFn = vi.fn();
    const result = await processWhatsAppInbound(db, {
      payload: payload(),
      now: NOW,
      config: CONFIG,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(result).toEqual({ processed: 0, skipped: 1, replied: 0 });
    expect(handleInboundMessage).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("skips messages for another phone number id or unknown phone", async () => {
    const fetchFn = vi.fn();
    const { db, query } = makeDb();
    const wrongNumber = await processWhatsAppInbound(db, {
      payload: payload("Hi", "wamid.1", "999"),
      now: NOW,
      config: CONFIG,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(wrongNumber).toEqual({ processed: 0, skipped: 1, replied: 0 });
    expect(query).not.toHaveBeenCalled();

    const { db: db2 } = makeDb({ conv: null });
    const unknown = await processWhatsAppInbound(db2, {
      payload: payload(),
      now: NOW,
      config: CONFIG,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(unknown).toEqual({ processed: 0, skipped: 1, replied: 0 });
    expect(handleInboundMessage).not.toHaveBeenCalled();
  });

  it("skips when the orchestrator reports busy/not found and does not send replies", async () => {
    handleInboundMessage.mockResolvedValue({ ok: false, replies: [], busy: true });
    const { db } = makeDb();
    const fetchFn = vi.fn();
    const result = await processWhatsAppInbound(db, {
      payload: payload(),
      now: NOW,
      config: CONFIG,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(result).toEqual({ processed: 0, skipped: 1, replied: 0, busy: 1 });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("ignores payloads without text messages", async () => {
    const { db, query } = makeDb();
    const result = await processWhatsAppInbound(db, { payload: {}, now: NOW, config: CONFIG });
    expect(result).toEqual({ processed: 0, skipped: 0, replied: 0 });
    expect(query).not.toHaveBeenCalled();
  });
});
