import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleMessage } from "@/lib/agent/engine";
import { getPool } from "@/lib/db";
import { resetEnvCacheForTests } from "@/lib/env";
import { authorizeOpsRequest } from "@/lib/ops-auth-db";
import { hmacSha256, encryptJson } from "@/lib/security";
import { contactNewShipments } from "./first-contact";
import { handleInboundMessage, processOutboxBatch } from "./orchestrator";
import { tenantIdFromApiKey } from "./tms-runtime";
import type { TmsClient } from "@/lib/tms/client";
import { releaseConversation, sendDeskMessage, takeoverConversation } from "./ops-actions";
import { findConversationForPhone } from "./whatsapp";

const now = new Date("2026-12-26T05:00:00Z");

describe("confirm step", () => {
  it.each(["not sure", "not ok", "don't confirm", "don’t confirm", "is this ok?"])("%s is not a yes", (message) => {
    const r = handleMessage({
      state: { state: "AWAIT_CONFIRM", language: "en", attempts: 0, context: { actionType: "rto" } },
      message,
      now,
    });
    expect(r.actions.filter((a) => a.kind === "rto")).toEqual([]);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("bug fixes (database)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetEnvCacheForTests();
  });

  async function seed(state = "AWAIT_INTENT", opts: { phone?: string; lastInboundAt?: string; tenantId?: string } = {}) {
    const db = getPool();
    const id = randomUUID();
    const tenantId = opts.tenantId ?? `t_${id}`;
    const phone = opts.phone ?? `+91${Math.floor(6e9 + Math.random() * 3e9)}`;
    await db.query("insert into tenants (id, key_encrypted) values ($1,'x') on conflict do nothing", [tenantId]);
    await db.query(
      "insert into shipments (tenant_id, awb, ndr_id, phone_hash, customer_encrypted) values ($1,$2,$2,$3,$4)",
      [tenantId, id, hmacSha256(phone), encryptJson({ phone })],
    );
    const conv = await db.query<{ id: string }>(
      "insert into conversations (public_token, tenant_id, awb, ndr_id, state, last_inbound_at) values ($1,$2,$1,$1,$3,$4) returning id",
      [id, tenantId, state, opts.lastInboundAt ?? null],
    );
    return { db, id: conv.rows[0]!.id, token: id, tenantId, phone };
  }

  it("records STOP while an agent holds the conversation", async () => {
    const c = await seed();
    await takeoverConversation(c.db, { conversationId: c.id, now });
    const res = await handleInboundMessage({ db: c.db, conversationId: c.id, message: "STOP", clientId: "s", now });
    expect(res).toMatchObject({ ok: true, state: "OPTED_OUT" });
    const opted = await c.db.query("select 1 from opt_outs where tenant_id = $1", [c.tenantId]);
    expect(opted.rowCount).toBe(1);
    expect(await sendDeskMessage(c.db, { conversationId: c.id, text: "hello again", now })).toMatchObject({ error: "opted_out" });
  });

  it("does not save a message it cannot process yet, so a retry works", async () => {
    const c = await seed();
    await c.db.query("update conversations set locked_until = $2 where id = $1", [c.id, new Date(now.getTime() + 60_000)]);
    const res = await handleInboundMessage({ db: c.db, conversationId: c.id, message: "tomorrow", clientId: "m", now });
    expect(res).toMatchObject({ ok: false, busy: true });
    const saved = await c.db.query("select 1 from messages where conversation_id = $1", [c.id]);
    expect(saved.rowCount).toBe(0);
  }, 20_000);

  it("routes WhatsApp to the open conversation, not a finished one", async () => {
    const old = await seed("DONE", { lastInboundAt: "2026-12-01" });
    await seed("AWAIT_INTENT", { phone: old.phone, tenantId: `t2_${randomUUID()}` });
    const hit = await findConversationForPhone(old.db, [hmacSha256(old.phone)]);
    expect(hit?.public_token).not.toBe(old.token);
  });

  it.each(["DONE", "OPTED_OUT"])("release keeps a %s conversation finished", async (state) => {
    const c = await seed(state);
    const res = await releaseConversation(c.db, { conversationId: c.id, now });
    expect(res.state).toBe(state);
  });

  it("locks out password guessing on the ops APIs", async () => {
    vi.stubEnv("OPS_PASSWORD", "right-password");
    resetEnvCacheForTests();
    const ip = randomUUID();
    const attempt = (password: string) =>
      authorizeOpsRequest(
        getPool(),
        new Request("http://x", { headers: { "x-ops-password": password, "x-forwarded-for": ip } }),
        new Date(),
      );
    expect((await attempt("right-password")).ok).toBe(true);
    for (let i = 0; i < 30; i++) await attempt(`wrong${i}`);
    expect((await attempt("right-password")).ok).toBe(false);
  });

  it("hands a TMS write to a human after 8 failed tries", async () => {
    const key = randomUUID();
    vi.stubEnv("TMS_API_KEY", key);
    resetEnvCacheForTests();
    const c = await seed("AWAIT_CONFIRM", { tenantId: tenantIdFromApiKey(key) });
    await c.db.query(
      `insert into outbox (tenant_id, ndr_id, awb, conversation_id, kind, action, payload, idempotency_key, tries)
       values ($1,$2,$2,$3,'outcome','reattempt','{"date":"2026-12-28","slot":"morning"}'::jsonb,$2,7)`,
      [c.tenantId, c.token, c.id],
    );
    const tms = { reattempt: vi.fn().mockRejectedValue(Object.assign(new Error("timeout"), { retryable: true })) };
    await processOutboxBatch({ db: c.db, now: new Date(), limit: 100, tmsClient: tms as unknown as TmsClient });
    const row = await c.db.query("select status from outbox where idempotency_key = $1", [c.token]);
    expect(row.rows[0]?.status).toBe("failed");
  });

  it("sends an agent reply to the customer's WhatsApp number", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "a");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "p");
    const fetchFn = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));
    vi.stubGlobal("fetch", fetchFn);
    const c = await seed();
    await sendDeskMessage(c.db, { conversationId: c.id, text: "hello", now });
    expect(JSON.parse(String(fetchFn.mock.calls[0]?.[1].body)).to).toBe(c.phone.slice(1));
  });
});

describe.skipIf(!process.env.DATABASE_URL)("first contact", () => {
  it("opens one conversation per new delivery failure", async () => {
    const db = getPool();
    const tenantId = `t_${randomUUID()}`;
    await db.query("insert into tenants (id, key_encrypted) values ($1,'x')", [tenantId]);
    await db.query("insert into shipments (tenant_id, awb, ndr_id, reason_code) values ($1,'a','n','ADDRESS_ISSUE')", [tenantId]);
    expect(await contactNewShipments(db, { tenantId, limit: 10 })).toBe(1);
    expect(await contactNewShipments(db, { tenantId, limit: 10 })).toBe(0);
    const sent = await db.query("select 1 from messages m join conversations c on c.id = m.conversation_id where c.tenant_id = $1", [tenantId]);
    expect(sent.rowCount).toBe(1);
  });
});
