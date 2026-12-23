import { afterAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import {
  buildOutboxIdempotencyKey,
  claimOutboxBatch,
  insertOutboxIntent,
  markOutboxDone,
  markOutboxRetry,
  nextOutboxRetryAt,
} from "./outbox";

const databaseUrl = process.env.DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

describeDb("outbox DB integration (requires DATABASE_URL + migrations)", () => {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });

  afterAll(async () => {
    await pool.end();
  });

  it("inserts, dedupes by idempotency key, and claims pending rows", async () => {
    const suffix = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const tenantId = `t_${suffix}`;
    const ndrId = `ndr_${suffix}`;
    const awb = `awb_${suffix}`;
    const convRow = (await pool.query<{ id: string }>("select gen_random_uuid()::text as id")).rows[0];
    if (!convRow) throw new Error("expected uuid row");
    const convId = convRow.id;

    await pool.query("insert into tenants (id, key_encrypted) values ($1,$2) on conflict (id) do nothing", [
      tenantId,
      "enc_test_marker",
    ]);
    await pool.query(
      `insert into conversations (id, public_token, tenant_id, awb, ndr_id, state, mode, context, attempts)
       values ($1,$2,$3,$4,$5,'AWAIT_CONFIRM','bot','{}'::jsonb,0)`,
      [convId, `tok_${suffix}`, tenantId, awb, ndrId],
    );

    const intent = {
      kind: "outcome" as const,
      action: "reattempt" as const,
      payload: { date: "2025-12-24", slot: "morning" as const },
    };
    const idempotencyKey = buildOutboxIdempotencyKey({
      tenantId,
      ndrId,
      action: intent.action,
      payload: intent.payload,
    });

    const first = await insertOutboxIntent(pool, {
      tenantId,
      ndrId,
      awb,
      conversationId: convId,
      intent,
      idempotencyKey,
    });
    expect(first.inserted).toBe(true);
    expect(first.row.status).toBe("pending");

    const dup = await insertOutboxIntent(pool, {
      tenantId,
      ndrId,
      awb,
      conversationId: convId,
      intent,
      idempotencyKey,
    });
    expect(dup.inserted).toBe(false);
    expect(dup.row.id).toBe(first.row.id);

    const claimed = await claimOutboxBatch(pool, { limit: 10, now: new Date("2025-12-23T10:00:00Z"), claimToken: `claim_${suffix}` });
    const mine = claimed.find((r) => r.id === first.row.id);
    expect(mine).toBeTruthy();
    if (!mine) throw new Error("expected claimed outbox row");

    expect(mine.status).toBe("processing");
    expect(mine.tries).toBe(1);

    // Retry path (unknown/timeout later): back to pending with next_retry_at.
    const nextRetryAt = nextOutboxRetryAt(mine.tries, new Date("2025-12-23T10:00:00Z"));
    await markOutboxRetry(pool, { id: first.row.id, claimToken: `claim_${suffix}`, error: "timeout", nextRetryAt });

    const afterRetry = await pool.query<{ status: string; next_retry_at: string | null; last_error: string | null }>(
      "select status, next_retry_at::text, last_error from outbox where id = $1",
      [first.row.id],
    );
    const retryRow = afterRetry.rows[0];
    if (!retryRow) throw new Error("expected outbox row after retry");
    expect(retryRow.status).toBe("pending");
    expect(retryRow.last_error).toBe("timeout");
    expect(retryRow.next_retry_at).toBeTruthy();

    // Claim again (after retry time)
    const claimed2 = await claimOutboxBatch(pool, { limit: 10, now: new Date("2025-12-23T10:10:00Z"), claimToken: `claim2_${suffix}` });
    const mine2 = claimed2.find((r) => r.id === first.row.id);
    expect(mine2?.tries).toBe(2);

    await markOutboxDone(pool, { id: first.row.id, claimToken: `claim2_${suffix}` });
    const done = await pool.query<{ status: string }>("select status from outbox where id = $1", [first.row.id]);
    const doneRow = done.rows[0];
    if (!doneRow) throw new Error("expected done outbox row");
    expect(doneRow.status).toBe("done");
  });
});
