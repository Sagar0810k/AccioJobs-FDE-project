import { afterAll, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { handleInboundMessage, processOutboxBatch } from "./orchestrator";
import { buildOutboxIdempotencyKey } from "./outbox";

const databaseUrl = process.env.DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

describeDb("orchestrator (requires DATABASE_URL + migrations)", () => {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });

  afterAll(async () => {
    await pool.end();
  });

  async function seedConv(suffix: string) {
    const tenantId = `t_${suffix}`;
    const awb = `awb_${suffix}`;
    const ndrId = `ndr_${suffix}`;
    await pool.query("insert into tenants (id, key_encrypted) values ($1,$2) on conflict (id) do nothing", [tenantId, "enc_test_marker"]);
    await pool.query(
      `insert into shipments (tenant_id, awb, ndr_id, reason_code, city, payment_mode)
       values ($1,$2,$3,$4,$5,$6)
       on conflict (tenant_id, awb) do nothing`,
      [tenantId, awb, ndrId, "CUSTOMER_NOT_REACHABLE", "Delhi", "COD"],
    );
    const conv = (await pool.query<{ id: string }>(
      `insert into conversations (public_token, tenant_id, awb, ndr_id, state, mode, context, attempts, language)
       values ($1,$2,$3,$4,'AWAIT_CONFIRM','bot',$5::jsonb,0,'en')
       returning id`,
      [
        `tok_${suffix}`,
        tenantId,
        awb,
        ndrId,
        JSON.stringify({ actionType: "reattempt", date: "2025-12-25", slot: "morning" }),
      ],
    )).rows[0];
    if (!conv) throw new Error("seed conv failed");
    return { tenantId, awb, ndrId, conversationId: conv.id };
  }

  it("dedupes same client_id and returns prior replies without second TMS call", async () => {
    const suffix = `dedupe_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const seeded = await seedConv(suffix);
    const tms = { reattempt: vi.fn().mockResolvedValue({ ok: true }) } as unknown as import('@/lib/tms/client').TmsClient;

    const first = await handleInboundMessage({
      conversationId: seeded.conversationId,
      clientId: "c1",
      message: "yes",
      now: new Date("2025-12-23T10:00:00Z"),
      db: pool,
      tmsClient: tms,
    });
    expect(first.ok).toBe(true);
    expect(first.deduped).not.toBe(true);
    expect(first.replies.length).toBeGreaterThan(0);
    expect(tms.reattempt).toHaveBeenCalledTimes(1);

    const second = await handleInboundMessage({
      conversationId: seeded.conversationId,
      clientId: "c1",
      message: "yes",
      now: new Date("2025-12-23T10:00:10Z"),
      db: pool,
      tmsClient: tms,
    });
    expect(second.ok).toBe(true);
    expect(second.deduped).toBe(true);
    expect(second.replies).toEqual(first.replies);
    expect(tms.reattempt).toHaveBeenCalledTimes(1);
  });

  it("saves outbox intent before TMS call (idempotency key stored)", async () => {
    const suffix = `before_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const seeded = await seedConv(suffix);
    let sawPendingIntent = false;
    const tms = {
      reattempt: vi.fn().mockImplementation(async () => {
        const r = await pool.query("select status, idempotency_key from outbox where conversation_id = $1 limit 1", [seeded.conversationId]);
        sawPendingIntent = r.rows.length === 1 && typeof r.rows[0].idempotency_key === "string" && r.rows[0].status === "pending";
        return { ok: true };
      }),
    } as unknown as import('@/lib/tms/client').TmsClient;

    const res = await handleInboundMessage({
      conversationId: seeded.conversationId,
      clientId: "c2",
      message: "yes",
      now: new Date("2025-12-23T10:00:00Z"),
      db: pool,
      tmsClient: tms,
    });
    expect(res.state).toBe("DONE");
    expect(tms.reattempt).toHaveBeenCalledTimes(1);
    expect(sawPendingIntent).toBe(true);

    const outbox = await pool.query("select status, idempotency_key from outbox where conversation_id = $1 limit 1", [seeded.conversationId]);
    expect(outbox.rows[0]?.status).toBe("done");
  });

  it("timeout/unknown => outbox pending, conversation HANDOFF tms_pending, safe reply", async () => {
    const suffix = `timeout_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const seeded = await seedConv(suffix);
    const tms = {
      reattempt: vi.fn().mockRejectedValue(Object.assign(new Error("timed out after 8000ms"), { retryable: true })),
    } as unknown as import('@/lib/tms/client').TmsClient;

    const res = await handleInboundMessage({
      conversationId: seeded.conversationId,
      clientId: "c3",
      message: "yes",
      now: new Date("2025-12-23T10:00:00Z"),
      db: pool,
      tmsClient: tms,
    });
    expect(res.state).toBe("HANDOFF");
    expect(res.handoffReason).toBe("tms_pending");
    expect(res.replies[0]).toMatch(/confirm/i);

    const outbox = await pool.query("select status, next_retry_at from outbox where conversation_id = $1 limit 1", [seeded.conversationId]);
    expect(outbox.rows[0]?.status).toBe("pending");
    expect(outbox.rows[0]?.next_retry_at).toBeTruthy();
  });

  it("same-ndr-kind conflict => no TMS call and HANDOFF conflicting_outcome", async () => {
    const suffix = `conflict_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const seeded = await seedConv(suffix);

    // Pre-insert a different outcome for same tenant+ndr+kind.
    const otherKey = buildOutboxIdempotencyKey({ tenantId: seeded.tenantId, ndrId: seeded.ndrId, action: "rto", payload: { reason: "customer_refused_confirmed" } });
    await pool.query(
      `insert into outbox (tenant_id, ndr_id, awb, conversation_id, kind, action, payload, idempotency_key, status)
       values ($1,$2,$3,$4,'outcome','rto','{"reason":"customer_refused_confirmed"}'::jsonb,$5,'pending')`,
      [seeded.tenantId, seeded.ndrId, seeded.awb, seeded.conversationId, otherKey],
    );

    const tms = { reattempt: vi.fn().mockResolvedValue({ ok: true }) } as unknown as import('@/lib/tms/client').TmsClient;
    const res = await handleInboundMessage({
      conversationId: seeded.conversationId,
      clientId: "c4",
      message: "yes",
      now: new Date("2025-12-23T10:00:00Z"),
      db: pool,
      tmsClient: tms,
    });

    expect(res.state).toBe("HANDOFF");
    expect(res.handoffReason).toBe("conflicting_outcome");
    expect(tms.reattempt).not.toHaveBeenCalled();
  });

  it("processOutboxBatch retries pending rows and marks done on success", async () => {
    const suffix = `batch_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const seeded = await seedConv(suffix);
    // pending outbox row (as if previous timeout)
    await pool.query(
      `insert into outbox (tenant_id, ndr_id, awb, conversation_id, kind, action, payload, idempotency_key, status, tries, next_retry_at)
       values ($1,$2,$3,$4,'outcome','reattempt','{"date":"2025-12-25","slot":"morning"}'::jsonb,$5,'pending',1,$6::timestamptz)`,
      [seeded.tenantId, seeded.ndrId, seeded.awb, seeded.conversationId, `idem_${suffix}`, "2025-12-23T09:59:00Z"],
    );

    const tms = { reattempt: vi.fn().mockResolvedValue({ ok: true }) } as unknown as import('@/lib/tms/client').TmsClient;
    const batch = await processOutboxBatch({
      limit: 10,
      now: new Date("2025-12-23T10:00:00Z"),
      db: pool,
      tmsClient: tms,
    });

    expect(batch.claimed).toBeGreaterThanOrEqual(1);
    expect(batch.done).toBeGreaterThanOrEqual(1);
    expect(tms.reattempt).toHaveBeenCalledWith({
      awb: seeded.awb,
      date: "2025-12-25",
      slot: "morning",
      idempotencyKey: `idem_${suffix}`,
    });

    const outbox = await pool.query("select status from outbox where idempotency_key = $1", [`idem_${suffix}`]);
    expect(outbox.rows[0]?.status).toBe("done");
  });
});

