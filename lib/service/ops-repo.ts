import { istDateISO } from "@/lib/agent/date";
import type { Pool } from "pg";

type DbQueryer = Pick<Pool, "query">;

export type OpsConversationSummary = {
  id: string;
  awb: string | null;
  brand: string | null;
  language: string | null;
  state: string;
  mode: string;
  last_message_at: string | null;
  contacted_at: string | null;
  resolved_at: string | null;
  handoff_reason: string | null;
  reason_code: string | null;
};

export type OpsMessage = {
  id: number;
  sender: string;
  body: string;
  created_at: string;
  meta: Record<string, unknown> | null;
};

export type OpsEvent = {
  id: number;
  type: string | null;
  detail: Record<string, unknown> | null;
  created_at: string;
};

export type OpsConversationDetail = {
  conversation: {
    id: string;
    public_token: string;
    tenant_id: string | null;
    awb: string | null;
    ndr_id: string | null;
    language: string | null;
    state: string;
    mode: string;
    context: Record<string, unknown>;
    attempts: number;
    handoff_reason: string | null;
    reminded_at: string | null;
    last_inbound_at: string | null;
    contacted_at: string | null;
    resolved_at: string | null;
    locked_until: string | null;
  };
  shipment: {
    awb: string;
    ndr_id: string;
    brand: string | null;
    reason_code: string | null;
    attempt_no: number | null;
    payment_mode: string | null;
    cod_amount: number | null;
    city: string | null;
    pincode: string | null;
    attempted_at: string | null;
  } | null;
  messages: OpsMessage[];
  events: OpsEvent[];
};

function clampInt(value: unknown, def: number, min: number, max: number): number {
  const n = typeof value === "string" ? Number(value) : typeof value === "number" ? value : NaN;
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export function parseListLimit(value: unknown): number {
  return clampInt(value, 50, 1, 100);
}

type CursorPayload = { contacted_at: string; id: string };

export function encodeOpsCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeOpsCursor(cursor: string | null | undefined): CursorPayload | null {
  if (!cursor) return null;
  try {
    const raw = Buffer.from(cursor, "base64url").toString("utf8");
    const obj = JSON.parse(raw) as unknown;
    if (!obj || typeof obj !== "object") return null;
    const rec = obj as Record<string, unknown>;
    if (typeof rec.contacted_at !== "string" || typeof rec.id !== "string") return null;
    if (!rec.contacted_at || !rec.id) return null;
    // basic ISO date sanity
    const t = Date.parse(rec.contacted_at);
    if (!Number.isFinite(t)) return null;
    return { contacted_at: rec.contacted_at, id: rec.id };
  } catch {
    return null;
  }
}

export async function listConversationSummaries(
  db: DbQueryer,
  input: {
    state?: string | null;
    mode?: string | null;
    limit?: number;
    cursor?: string | null;
  },
): Promise<{ items: OpsConversationSummary[]; next_cursor: string | null }> {
  const limit = Math.max(1, Math.min(100, Math.trunc(input.limit ?? 50)));
  const state = input.state?.trim() || null;
  const mode = input.mode?.trim() || null;
  const cursor = decodeOpsCursor(input.cursor);

  const params: unknown[] = [];
  const where: string[] = [];
  if (state) {
    params.push(state);
    where.push(`c.state = $${params.length}`);
  }
  if (mode) {
    params.push(mode);
    where.push(`c.mode = $${params.length}`);
  }
  if (cursor) {
    params.push(cursor.contacted_at);
    params.push(cursor.id);
    const tIdx = params.length - 1;
    const idIdx = params.length;
    where.push(`(c.contacted_at < $${tIdx}::timestamptz OR (c.contacted_at = $${tIdx}::timestamptz AND c.id < $${idIdx}::uuid))`);
  }
  params.push(limit + 1);
  const limitIdx = params.length;

  const sql = `
    select
      c.id,
      c.awb,
      c.language,
      c.state,
      c.mode,
      c.contacted_at,
      c.resolved_at,
      c.handoff_reason,
      s.brand,
      s.reason_code,
      (
        select max(m.created_at)
        from messages m
        where m.conversation_id = c.id
      ) as last_message_at
    from conversations c
    left join shipments s
      on s.tenant_id = c.tenant_id and s.awb = c.awb
    ${where.length ? `where ${where.join(" and ")}` : ""}
    order by c.contacted_at desc nulls last, c.id desc
    limit $${limitIdx}
  `;

  const res = await db.query<{
    id: string;
    awb: string | null;
    brand: string | null;
    language: string | null;
    state: string;
    mode: string;
    contacted_at: string | null;
    resolved_at: string | null;
    handoff_reason: string | null;
    reason_code: string | null;
    last_message_at: string | null;
  }>(sql, params);

  const rows = res.rows;
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const items: OpsConversationSummary[] = page.map((r) => ({
    id: r.id,
    awb: r.awb,
    brand: r.brand,
    language: r.language,
    state: r.state,
    mode: r.mode,
    last_message_at: r.last_message_at,
    contacted_at: r.contacted_at,
    resolved_at: r.resolved_at,
    handoff_reason: r.handoff_reason,
    reason_code: r.reason_code,
  }));

  let next_cursor: string | null = null;
  if (hasMore) {
    const last = page[page.length - 1];
    if (last?.contacted_at && last?.id) {
      next_cursor = encodeOpsCursor({ contacted_at: last.contacted_at, id: last.id });
    }
  }

  return { items, next_cursor };
}

export async function getConversationDetail(
  db: DbQueryer,
  conversationId: string,
): Promise<OpsConversationDetail | null> {
  let convRes: { rows: Array<{
    id: string;
    public_token: string;
    tenant_id: string | null;
    awb: string | null;
    ndr_id: string | null;
    language: string | null;
    state: string;
    mode: string;
    context: Record<string, unknown> | null;
    attempts: number;
    handoff_reason: string | null;
    reminded_at: string | null;
    last_inbound_at: string | null;
    contacted_at: string | null;
    resolved_at: string | null;
    locked_until: string | null;
  }> };
  try {
    convRes = await db.query<{
      id: string;
      public_token: string;
      tenant_id: string | null;
      awb: string | null;
      ndr_id: string | null;
      language: string | null;
      state: string;
      mode: string;
      context: Record<string, unknown> | null;
      attempts: number;
      handoff_reason: string | null;
      reminded_at: string | null;
      last_inbound_at: string | null;
      contacted_at: string | null;
      resolved_at: string | null;
      locked_until: string | null;
    }>(`select id, public_token, tenant_id, awb, ndr_id, language, state, mode, context, attempts, handoff_reason, reminded_at, last_inbound_at, contacted_at, resolved_at, locked_until from conversations where id = $1 limit 1`, [conversationId]);
  } catch (err) {
    // Malformed uuid (22P02) is a lookup miss, not a server error.
    if (err && typeof err === "object" && (err as { code?: unknown }).code === "22P02") {
      return null;
    }
    throw err;
  }
  const conv = convRes.rows[0];
  if (!conv) return null;

  const shipmentRes = conv.tenant_id && conv.awb
    ? await db.query<{
        awb: string;
        ndr_id: string;
        brand: string | null;
        reason_code: string | null;
        attempt_no: number | null;
        payment_mode: string | null;
        cod_amount: number | null;
        city: string | null;
        pincode: string | null;
        attempted_at: string | null;
      }>(
        `select awb, ndr_id, brand, reason_code, attempt_no, payment_mode, cod_amount, city, pincode, attempted_at
         from shipments where tenant_id = $1 and awb = $2 limit 1`,
        [conv.tenant_id, conv.awb],
      )
    : { rows: [] as never[] };
  const shipment = shipmentRes.rows[0] ?? null;

  const messagesRes = await db.query<OpsMessage>(
    `select id, sender, body, created_at, meta
     from messages where conversation_id = $1
     order by id asc
     limit 1000`,
    [conversationId],
  );

  const eventsRes = await db.query<OpsEvent>(
    `select id, type, detail, created_at
     from events where conversation_id = $1
     order by id asc
     limit 1000`,
    [conversationId],
  );

  return {
    conversation: {
      ...conv,
      context: (conv.context && typeof conv.context === "object") ? conv.context : {},
    },
    shipment,
    messages: messagesRes.rows,
    events: eventsRes.rows,
  };
}

export type OpsDailyCount = {
  date: string;
  contacted: number;
  resolved: number;
  rescued: number;
};

export type OpsOutcomeCounts = {
  done: number;
  handoff: number;
  closed: number;
  opted_out: number;
  other: number;
};

export type OpsMetrics = {
  contacted: number;
  resolved: number;
  rescued: number;
  pending_handoff: number;
  token_input_sum: number;
  token_output_sum: number;
  token_total_sum: number;
  llm_cost_usd_sum: number;
  total_conversations: number;
  rescue_rate: number;
  handoff_rate: number;
  avg_resolution_minutes: number | null;
  outcomes: OpsOutcomeCounts;
  daily: OpsDailyCount[];
};

function roundTo(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export async function getOpsMetrics(db: DbQueryer, now: Date = new Date()): Promise<OpsMetrics> {
  const counts = await db.query<{
    total_conversations: string | number | null;
    contacted: string | number | null;
    resolved: string | number | null;
    rescued: string | number | null;
    pending_handoff: string | number | null;
    done: string | number | null;
    handoff: string | number | null;
    closed: string | number | null;
    opted_out: string | number | null;
    avg_resolution_seconds: string | number | null;
  }>(`
    select
      count(*) as total_conversations,
      count(*) filter (where contacted_at is not null) as contacted,
      count(*) filter (where resolved_at is not null) as resolved,
      count(*) filter (where state = 'DONE') as done,
      count(*) filter (where state = 'HANDOFF') as handoff,
      count(*) filter (where state = 'CLOSED') as closed,
      count(*) filter (where state = 'OPTED_OUT') as opted_out,
      count(*) filter (
        where state = 'DONE'
          and exists (
            select 1 from events e
            where e.conversation_id = conversations.id
              and e.type in ('tms_write_ok','tms_write_ok_batch','outcome_applied')
          )
      ) as rescued,
      count(*) filter (where state = 'HANDOFF' or (mode = 'human' and state not in ('DONE','CLOSED','OPTED_OUT'))) as pending_handoff,
      avg(extract(epoch from (resolved_at - contacted_at))) filter (where resolved_at is not null and contacted_at is not null) as avg_resolution_seconds
    from conversations
  `);
  const c = counts.rows[0];
  const tokens = await db.query<{ input_sum: string | number | null; output_sum: string | number | null; cost_sum: string | number | null }>(
    `select
       coalesce(sum(input_tokens), 0) as input_sum,
       coalesce(sum(output_tokens), 0) as output_sum,
       coalesce(sum(cost_usd), 0) as cost_sum
     from llm_usage`,
  );
  const t = tokens.rows[0];
  const toNum = (v: unknown) => {
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : 0;
    return Number.isFinite(n) ? n : 0;
  };
  const inputSum = toNum(t?.input_sum);
  const outputSum = toNum(t?.output_sum);

  const dailyRes = await db.query<{
    date: string;
    contacted: string | number | null;
    resolved: string | number | null;
    rescued: string | number | null;
  }>(
    `with days as (
       -- every day since the first contact, and at least 90, so the UI can slice any range
       select generate_series(
         least($1::date - 89, (select min(contacted_at at time zone 'Asia/Kolkata')::date from conversations)),
         $1::date,
         interval '1 day'
       )::date as day
     )
     select
       to_char(d.day, 'YYYY-MM-DD') as date,
       count(c.id) filter (where (c.contacted_at at time zone 'Asia/Kolkata')::date = d.day) as contacted,
       count(c.id) filter (where (c.resolved_at at time zone 'Asia/Kolkata')::date = d.day) as resolved,
       count(c.id) filter (where (c.resolved_at at time zone 'Asia/Kolkata')::date = d.day and c.state = 'DONE') as rescued
     from days d
     left join conversations c
       on (c.contacted_at at time zone 'Asia/Kolkata')::date = d.day or (c.resolved_at at time zone 'Asia/Kolkata')::date = d.day
     group by d.day
     order by d.day asc`,
    [istDateISO(now)],
  );

  const total = toNum(c?.total_conversations);
  const contacted = toNum(c?.contacted);
  const resolved = toNum(c?.resolved);
  const rescued = toNum(c?.rescued);
  const pendingHandoff = toNum(c?.pending_handoff);
  const done = toNum(c?.done);
  const handoff = toNum(c?.handoff);
  const closed = toNum(c?.closed);
  const optedOut = toNum(c?.opted_out);
  const other = Math.max(0, total - done - handoff - closed - optedOut);
  const avgSecondsRaw = c?.avg_resolution_seconds;
  const avgSeconds =
    avgSecondsRaw === null || avgSecondsRaw === undefined ? null : Number(avgSecondsRaw);
  const avgResolutionMinutes =
    avgSeconds !== null && Number.isFinite(avgSeconds) ? roundTo(Math.max(0, avgSeconds) / 60, 1) : null;

  const daily: OpsDailyCount[] = dailyRes.rows.map((r) => ({
    date: String(r.date ?? ""),
    contacted: toNum(r.contacted),
    resolved: toNum(r.resolved),
    rescued: toNum(r.rescued),
  }));

  return {
    contacted,
    resolved,
    rescued,
    pending_handoff: pendingHandoff,
    token_input_sum: inputSum,
    token_output_sum: outputSum,
    token_total_sum: inputSum + outputSum,
    llm_cost_usd_sum: toNum(t?.cost_sum),
    total_conversations: total,
    rescue_rate: contacted > 0 ? roundTo(rescued / contacted, 4) : 0,
    handoff_rate: total > 0 ? roundTo(pendingHandoff / total, 4) : 0,
    avg_resolution_minutes: avgResolutionMinutes,
    outcomes: { done, handoff, closed, opted_out: optedOut, other },
    daily,
  };
}
