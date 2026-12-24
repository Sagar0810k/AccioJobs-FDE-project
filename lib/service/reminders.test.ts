import { describe, expect, it, vi } from "vitest";
import { processReminders } from "./reminders";

function makeDb(opts: { candidates: unknown[]; claimRows?: unknown[] }) {
  const claimRows = opts.claimRows ?? opts.candidates;
  return {
    query: vi.fn(async (sql: string) => {
      const s = String(sql).toLowerCase();
      // discovery select
      if (s.startsWith("select c.id") && s.includes("from conversations c")) {
        return { rows: opts.candidates, rowCount: opts.candidates.length };
      }
      // atomic claim update
      if (s.includes("update conversations") && s.includes("reminded_at") && s.includes("returning")) {
        return { rows: claimRows, rowCount: claimRows.length };
      }
      if (s.includes("insert into messages")) return { rows: [{ id: 1 }], rowCount: 1 };
      if (s.includes("insert into events")) return { rows: [], rowCount: 1 };
      if (s.includes("locked_until = null")) return { rows: [], rowCount: 1 };
      if (s.includes("from opt_outs")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    }),
  };
}

function callsContain(db: { query: ReturnType<typeof vi.fn> }, needle: string) {
  return db.query.mock.calls.some((c: unknown[]) => {
    const sql = String(c[0]).toLowerCase();
    const params = JSON.stringify(c[1] ?? []).toLowerCase();
    return sql.includes(needle.toLowerCase()) || params.includes(needle.toLowerCase());
  });
}

describe("processReminders", () => {
  it("claims due conversations, inserts reminder message+event, releases lease, returns count", async () => {
    const cand = { id: "c1", tenant_id: "t1", awb: "a1", language: "en", state: "AWAIT_INTENT", phone_hash: null };
    const db = makeDb({ candidates: [cand], claimRows: [cand] });
    const now = new Date("2025-12-24T10:00:00Z");
    const res = await processReminders({ db: db as never, now, limit: 10, leaseMs: 90_000, hours: 4 });

    expect(res).toEqual({ claimed: 1, sent: 1, skipped: 0 });
    expect(callsContain(db, "reminded_at")).toBe(true);
    expect(callsContain(db, "insert into messages")).toBe(true);
    expect(callsContain(db, "reminder_sent")).toBe(true);
    // lock released
    expect(callsContain(db, "locked_until = null")).toBe(true);

    // discovery query params include cutoff and now
    const discovery = db.query.mock.calls.find((c: unknown[]) => String(c[0]).toLowerCase().startsWith("select c.id")) as unknown[] | undefined;
    expect(discovery).toBeTruthy();
    const params = (discovery?.[1] ?? []) as unknown[];
    expect(params).toContain(now.toISOString());
    expect(params).toContain(new Date(now.getTime() - 4 * 60 * 60 * 1000).toISOString());
  });

  it("does nothing when no rows are due (idempotent / retry-safe)", async () => {
    const db = makeDb({ candidates: [] });
    const res = await processReminders({ db: db as never, now: new Date("2025-12-24T10:00:00Z") });
    expect(res).toEqual({ claimed: 0, sent: 0, skipped: 0 });
    expect(callsContain(db, "insert into messages")).toBe(false);
  });

  it("skips opted_out by opt_outs table (defensive) and records event", async () => {
    const cand = { id: "c2", tenant_id: "t1", awb: "a2", language: "en", state: "AWAIT_INTENT", phone_hash: "h1" };
    const db = {
      query: vi.fn(async (sql: string) => {
        const s = String(sql).toLowerCase();
        if (s.startsWith("select c.id") && s.includes("from conversations c")) return { rows: [cand], rowCount: 1 };
        if (s.includes("update conversations") && s.includes("reminded_at") && s.includes("returning")) return { rows: [cand], rowCount: 1 };
        if (s.includes("from opt_outs")) return { rows: [{ "?column?": 1 }], rowCount: 1 }; // opted out
        if (s.includes("insert into events")) return { rows: [], rowCount: 1 };
        if (s.includes("locked_until = null")) return { rows: [], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }),
    };
    const res = await processReminders({ db: db as never, now: new Date("2025-12-24T10:00:00Z") });
    expect(res).toEqual({ claimed: 1, sent: 0, skipped: 1 });
    expect(callsContain(db, "insert into messages")).toBe(false);
    expect(callsContain(db, "reminder_skipped_opted_out")).toBe(true);
  });

  it("does not count when claim loses race (already reminded/locked)", async () => {
    const cand = { id: "c3", tenant_id: "t1", awb: "a3", language: "en", state: "AWAIT_INTENT", phone_hash: null };
    const db = makeDb({ candidates: [cand], claimRows: [] }); // claim returns nothing
    const res = await processReminders({ db: db as never, now: new Date("2025-12-24T10:00:00Z") });
    expect(res).toEqual({ claimed: 0, sent: 0, skipped: 0 });
    expect(callsContain(db, "insert into messages")).toBe(false);
  });
});
