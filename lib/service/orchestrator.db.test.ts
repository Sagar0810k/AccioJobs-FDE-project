import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { handleInboundMessage, processOutboxBatch } from "./orchestrator";
import { buildOutboxIdempotencyKey } from "./outbox";
import { resetEnvCacheForTests } from "@/lib/env";
import { tenantIdFromApiKey } from "./tms-runtime";

const databaseUrl = process.env.DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

describeDb("orchestrator (requires DATABASE_URL + migrations)", () => {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });

  afterAll(async () => {
    await pool.end();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetEnvCacheForTests();
  });

  // The batch worker only uses the fallback TMS client for the env key's own tenant.
  function envTenant(suffix: string) {
    vi.stubEnv("TMS_API_KEY", `key_${suffix}`);
    resetEnvCacheForTests();
    return tenantIdFromApiKey(`key_${suffix}`);
  }

  async function seedConv(suffix: string, tenantId = `t_${suffix}`) {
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
        sawPendingIntent = r.rows.length === 1 && typeof r.rows[0].idempotency_key === "string" && r.rows[0].status === "processing"; // claimed before the TMS call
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
    const seeded = await seedConv(suffix, envTenant(suffix));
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

  it("STOP/opt-out is locally effective even when TMS times out (no tms_pending handoff)", async () => {
    const suffix = `optout_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const tenantId = `t_${suffix}`;
    const awb = `awb_${suffix}`;
    const ndrId = `ndr_${suffix}`;
    await pool.query("insert into tenants (id, key_encrypted) values ($1,$2) on conflict (id) do nothing", [tenantId, "enc_test_marker"]);
    await pool.query(
      `insert into shipments (tenant_id, awb, ndr_id, reason_code, city, payment_mode, phone_hash)
       values ($1,$2,$3,$4,$5,$6,$7)
       on conflict (tenant_id, awb) do nothing`,
      [tenantId, awb, ndrId, "CUSTOMER_NOT_REACHABLE", "Delhi", "COD", `ph_${suffix}`],
    );
    const conv = (await pool.query<{ id: string }>(
      `insert into conversations (public_token, tenant_id, awb, ndr_id, state, mode, context, attempts, language)
       values ($1,$2,$3,$4,'AWAIT_INTENT','bot','{}'::jsonb,0,'en')
       returning id`,
      [`tok_${suffix}`, tenantId, awb, ndrId],
    )).rows[0]!;

    const tms = { optOut: vi.fn().mockRejectedValue(Object.assign(new Error("timed out after 8000ms"), { retryable: true })) } as unknown as import('@/lib/tms/client').TmsClient;

    const res = await handleInboundMessage({
      conversationId: conv.id,
      clientId: "c_stop",
      message: "STOP",
      now: new Date("2025-12-23T10:00:00Z"),
      db: pool,
      tmsClient: tms,
    });

    expect(res.state).toBe("OPTED_OUT");
    expect(res.handoffReason).toBeUndefined();
    expect(res.replies.join(" ").toLowerCase()).toMatch(/stop|opted/);
    expect(tms.optOut).toHaveBeenCalledTimes(1);

    const convRow = await pool.query<{ state: string; handoff_reason: string | null }>("select state, handoff_reason from conversations where id=$1", [conv.id]);
    expect(convRow.rows[0]?.state).toBe("OPTED_OUT");
    expect(convRow.rows[0]?.handoff_reason).toBeNull();

    const opt = await pool.query("select 1 from opt_outs where tenant_id=$1 and phone_hash=$2", [tenantId, `ph_${suffix}`]);
    expect(opt.rowCount).toBe(1);

    const outbox = await pool.query<{ status: string; action: string }>("select status, action from outbox where conversation_id=$1 limit 1", [conv.id]);
    expect(outbox.rows[0]?.action).toBe("opt_out");
    expect(outbox.rows[0]?.status).toBe("pending"); // queued for retry

    // No further bot sends after opt-out.
    const second = await handleInboundMessage({
      conversationId: conv.id,
      clientId: "c_after",
      message: "hello",
      now: new Date("2025-12-23T10:01:00Z"),
      db: pool,
      tmsClient: { reattempt: vi.fn() } as unknown as import('@/lib/tms/client').TmsClient,
    });
    expect(second.state).toBe("OPTED_OUT");
    expect(second.replies).toEqual([]);
  });

  it("duplicate client_id replay returns safe fallback when bot replies were never saved (crash window)", async () => {
    const suffix = `crash_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const seeded = await seedConv(suffix);
    // Simulate crash: inbound saved, but no bot reply/outcome saved.
    await pool.query(
      `insert into messages (conversation_id, sender, body, client_id) values ($1,'customer',$2,$3)`,
      [seeded.conversationId, "yes", "c_crash"],
    );

    const tms = { reattempt: vi.fn().mockResolvedValue({ ok: true }) } as unknown as import('@/lib/tms/client').TmsClient;
    const res = await handleInboundMessage({
      conversationId: seeded.conversationId,
      clientId: "c_crash",
      message: "yes",
      now: new Date("2025-12-23T10:00:00Z"),
      db: pool,
      tmsClient: tms,
    });

    expect(res.ok).toBe(true);
    expect(res.deduped).toBe(true);
    expect(res.replies.length).toBeGreaterThan(0);
    expect(res.replies.join(" ").toLowerCase()).toMatch(/confirm|processing|team/);
    expect(tms.reattempt).not.toHaveBeenCalled();
  });

  it("processOutboxBatch does not duplicate replies or contradict pending-noted flow", async () => {
    const suffix = `nodupe_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const seeded = await seedConv(suffix, envTenant(suffix));
    // simulate inline timeout path already told user "team will confirm"
    await pool.query(`update conversations set state='HANDOFF', handoff_reason='tms_pending' where id=$1`, [seeded.conversationId]);
    const outbox = (await pool.query<{ id: number }>(
      `insert into outbox (tenant_id, ndr_id, awb, conversation_id, kind, action, payload, idempotency_key, status, tries, next_retry_at)
       values ($1,$2,$3,$4,'outcome','reattempt','{"date":"2025-12-25","slot":"morning"}'::jsonb,$5,'pending',1,$6::timestamptz)
       returning id`,
      [seeded.tenantId, seeded.ndrId, seeded.awb, seeded.conversationId, `idem_${suffix}`, "2025-12-23T09:59:00Z"],
    )).rows[0]!;
    await pool.query(
      `insert into messages (conversation_id, sender, body, meta) values ($1,'bot',$2,$3::jsonb)`,
      [seeded.conversationId, "Thanks. Your request is noted. Our team will confirm.", JSON.stringify({ kind: "tms_pending", outbox_id: outbox.id })],
    );

    const tms = { reattempt: vi.fn().mockResolvedValue({ ok: true }) } as unknown as import('@/lib/tms/client').TmsClient;
    const batch = await processOutboxBatch({ limit: 10, now: new Date("2025-12-23T10:00:00Z"), db: pool, tmsClient: tms });
    expect(batch.done).toBe(1);

    const msgs = await pool.query<{ body: string; meta: { outbox_id?: unknown } | null }>(
      "select body, meta from messages where conversation_id=$1 and sender='bot' order by id asc",
      [seeded.conversationId],
    );
    const outboxReplies = msgs.rows.filter((m) => String(m.meta?.outbox_id) === String(outbox.id));
    expect(outboxReplies.length).toBe(1);

    const conv = await pool.query<{ state: string; mode: string }>("select state, mode from conversations where id=$1", [seeded.conversationId]);
    expect(conv.rows[0]?.mode).toBe("bot");
    expect(["DONE", "HANDOFF"]).toContain(conv.rows[0]?.state);
  });

  it("processOutboxBatch does not override human mode", async () => {
    const suffix = `human_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const seeded = await seedConv(suffix, envTenant(suffix));
    await pool.query(`update conversations set state='HANDOFF', mode='human', handoff_reason='tms_pending' where id=$1`, [seeded.conversationId]);
    await pool.query(
      `insert into outbox (tenant_id, ndr_id, awb, conversation_id, kind, action, payload, idempotency_key, status, tries, next_retry_at)
       values ($1,$2,$3,$4,'outcome','reattempt','{"date":"2025-12-25","slot":"morning"}'::jsonb,$5,'pending',1,$6::timestamptz)`,
      [seeded.tenantId, seeded.ndrId, seeded.awb, seeded.conversationId, `idem_${suffix}`, "2025-12-23T09:59:00Z"],
    );

    const tms = { reattempt: vi.fn().mockResolvedValue({ ok: true }) } as unknown as import('@/lib/tms/client').TmsClient;
    const batch = await processOutboxBatch({ limit: 10, now: new Date("2025-12-23T10:00:00Z"), db: pool, tmsClient: tms });
    expect(batch.done).toBe(1); // outbox itself marked done

    const conv = await pool.query<{ state: string; mode: string; handoff_reason: string | null }>("select state, mode, handoff_reason from conversations where id=$1", [seeded.conversationId]);
    expect(conv.rows[0]?.mode).toBe("human");
    expect(conv.rows[0]?.state).toBe("HANDOFF");
    expect(conv.rows[0]?.handoff_reason).toBe("tms_pending");

    const msgs = await pool.query<{ id: number }>("select id from messages where conversation_id=$1 and sender='bot'", [seeded.conversationId]);
    expect(msgs.rows.length).toBe(0);
  });

  it("resolves pincode-check control server-side and re-enters engine (no address write without check)", async () => {
    const suffix = `pin_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const tenantId = `t_${suffix}`;
    const awb = `awb_${suffix}`;
    const ndrId = `ndr_${suffix}`;
    await pool.query("insert into tenants (id, key_encrypted) values ($1,$2) on conflict (id) do nothing", [tenantId, "enc_test_marker"]);
    await pool.query(
      `insert into shipments (tenant_id, awb, ndr_id, reason_code, city, payment_mode)
       values ($1,$2,$3,$4,$5,$6)
       on conflict (tenant_id, awb) do nothing`,
      [tenantId, awb, ndrId, "ADDRESS_ISSUE", "Delhi", "COD"],
    );
    const conv = (await pool.query(
      `insert into conversations (public_token, tenant_id, awb, ndr_id, state, mode, context, attempts, language)
       values ($1,$2,$3,$4,'AWAIT_INTENT','bot','{}'::jsonb,0,'en')
       returning id`,
      [`tok_${suffix}`, tenantId, awb, ndrId],
    )).rows[0];

    const tms = {
      checkPincode: vi.fn().mockResolvedValue({ pincode: "560001", serviceable: true }),
      updateAddress: vi.fn().mockResolvedValue({ ok: true }),
    } as unknown as import('@/lib/tms/client').TmsClient;

    const res = await handleInboundMessage({
      conversationId: conv.id,
      clientId: "c_pin",
      message: "House 12, MG Road near City Mall 560001",
      now: new Date("2025-12-23T10:00:00Z"),
      db: pool,
      tmsClient: tms,
    });

    expect(res.ok).toBe(true);
    expect(res.state).toBe("AWAIT_CONFIRM");
    expect(res.replies.join(" ").toLowerCase()).toMatch(/confirm/);
    expect((tms as unknown as { checkPincode: ReturnType<typeof vi.fn> }).checkPincode).toHaveBeenCalledWith("560001");
    expect((tms as unknown as { updateAddress: ReturnType<typeof vi.fn> }).updateAddress).not.toHaveBeenCalled();

    const convRow = await pool.query("select state, context from conversations where id=$1", [conv.id]);
    expect(convRow.rows[0]?.state).toBe("AWAIT_CONFIRM");
    expect(convRow.rows[0]?.context?.pincode).toBe("560001");
    expect(convRow.rows[0]?.context?.actionType).toBe("address_update");
  });

  it("returns structured pincodeCheckRequired when no tmsClient is available (no TMS write)", async () => {
    const suffix = `pinreq_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const tenantId = `t_${suffix}`;
    const awb = `awb_${suffix}`;
    const ndrId = `ndr_${suffix}`;
    await pool.query("insert into tenants (id, key_encrypted) values ($1,$2) on conflict (id) do nothing", [tenantId, "enc_test_marker"]);
    await pool.query(
      `insert into shipments (tenant_id, awb, ndr_id, reason_code, city, payment_mode)
       values ($1,$2,$3,$4,$5,$6)
       on conflict (tenant_id, awb) do nothing`,
      [tenantId, awb, ndrId, "ADDRESS_ISSUE", "Delhi", "COD"],
    );
    const conv = (await pool.query(
      `insert into conversations (public_token, tenant_id, awb, ndr_id, state, mode, context, attempts, language)
       values ($1,$2,$3,$4,'AWAIT_INTENT','bot','{}'::jsonb,0,'en')
       returning id`,
      [`tok_${suffix}`, tenantId, awb, ndrId],
    )).rows[0];

    const res = await handleInboundMessage({
      conversationId: conv.id,
      clientId: "c_pinreq",
      message: "House 12, MG Road near City Mall 560001",
      now: new Date("2025-12-23T10:00:00Z"),
      db: pool,
      tmsClient: null,
    });

    expect(res.ok).toBe(true);
    expect(res.pincodeCheckRequired).toBe(true);
    expect(res.pincodeLast3).toBe("001");
    expect((res as { pincode?: string }).pincode).toBeUndefined();
    expect(res.state).toBe("AWAIT_DETAILS");
    expect(res.replies.length).toBeGreaterThan(0);

    const convRow = await pool.query("select state, context from conversations where id=$1", [conv.id]);
    expect(convRow.rows[0]?.state).toBe("AWAIT_DETAILS");
    expect(convRow.rows[0]?.context?.pincode).toBe("560001");
    expect(convRow.rows[0]?.context?.line1).toBeTruthy();
  });
});

