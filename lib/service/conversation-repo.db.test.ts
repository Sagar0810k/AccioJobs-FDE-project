import { afterAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import {
  acquireConversationLease,
  appendEvent,
  createConversation,
  getBotRepliesForClientId,
  insertMessage,
  listMessages,
  releaseConversationLease,
  updateConversationState,
} from "./conversation-repo";

const databaseUrl = process.env.DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

describeDb("conversation-repo DB integration (requires DATABASE_URL + migrations)", () => {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });

  afterAll(async () => {
    await pool.end();
  });

  it("creates conversation, enforces lease, dedupes messages by client_id, appends events", async () => {
    const suffix = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const tenantId = `t_${suffix}`;
    const awb = `awb_${suffix}`;
    const ndrId = `ndr_${suffix}`;
    await pool.query("insert into tenants (id, key_encrypted) values ($1,$2) on conflict (id) do nothing", [tenantId, "enc_test_marker"]);

    const conv = await createConversation(pool, {
      publicToken: `tok_${suffix}`,
      tenantId,
      awb,
      ndrId,
      state: "AWAIT_INTENT",
    });

    const lease1 = await acquireConversationLease(pool, { conversationId: conv.id, now: new Date("2025-12-23T10:00:00Z"), leaseMs: 90_000 });
    expect(lease1?.id).toBe(conv.id);
    const lease2 = await acquireConversationLease(pool, { conversationId: conv.id, now: new Date("2025-12-23T10:00:10Z"), leaseMs: 90_000 });
    expect(lease2).toBeNull();
    await releaseConversationLease(pool, { conversationId: conv.id });
    const lease3 = await acquireConversationLease(pool, { conversationId: conv.id, now: new Date("2025-12-23T10:00:10Z"), leaseMs: 90_000 });
    expect(lease3?.id).toBe(conv.id);

    const m1 = await insertMessage(pool, { conversationId: conv.id, sender: "customer", body: "hello", clientId: "c1" });
    expect(m1.inserted).toBe(true);
    const m2 = await insertMessage(pool, { conversationId: conv.id, sender: "customer", body: "hello", clientId: "c1" });
    expect(m2.inserted).toBe(false);
    expect(m2.row.id).toBe(m1.row.id);

    await insertMessage(pool, { conversationId: conv.id, sender: "bot", body: "reply 1" });
    await insertMessage(pool, { conversationId: conv.id, sender: "bot", body: "reply 2" });

    const replies = await getBotRepliesForClientId(pool, { conversationId: conv.id, clientId: "c1" });
    expect(replies).toEqual(["reply 1", "reply 2"]);

    await appendEvent(pool, { tenantId, awb, conversationId: conv.id, type: "test_event", detail: { ok: true } });
    const updated = await updateConversationState(pool, { conversationId: conv.id, state: "AWAIT_CONFIRM", attempts: 1 });
    expect(updated?.state).toBe("AWAIT_CONFIRM");
    expect(updated?.attempts).toBe(1);

    const msgs = await listMessages(pool, { conversationId: conv.id });
    expect(msgs.length).toBeGreaterThanOrEqual(3);
  });
});
