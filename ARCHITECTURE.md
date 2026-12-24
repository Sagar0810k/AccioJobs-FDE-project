# Architecture

Dellivery NDR Rescue is a rules-first, multilingual NDR (non-delivery report) rescue chat system. It reaches a customer after a failed delivery attempt, captures one confirmed outcome, and writes it back to the TMS safely.

**Implementation status (24 Dec 2026):** Layers 1–11 are implemented for the pilot scope. Eval hooks are present behind `ENABLE_EVAL_HOOKS` (currently `false` on the live deployment). Tick scheduling is live via Supabase `pg_cron` every minute, with a daily Vercel cron fallback.

## System Diagram

![Dellivery NDR Rescue system architecture](docs/images/architecture.svg)

The same flow as Mermaid, for inline rendering where SVGs are not available:

```mermaid
flowchart LR
  TMS[TMS Sandbox API] -->|webhook/poll tick| APP[Next.js app on Vercel]
  APP --> CORE[Pure agent core · lib/agent]
  APP -->|ambiguous only, masked input| LLM[LLM JSON fallback · lib/llm]
  APP --> DB[(Supabase Postgres)]
  APP -->|idempotent write-back| TMS
  CUST[Customer chat /c/token] --> APP
  OPS[Ops console /ops] --> APP
  APP --> OUTBOX[Outbox + timeline events]
```

## Layer Boundaries

| Folder | Responsibility | Rule |
|---|---|---|
| `app/` | Pages + API routes | Thin: validate with zod, call service, respond; no business rules |
| `lib/agent/` | State machine, parsers, templates, brand config | Pure core: `(state, message, now) → { state, replies, actions }`; no clock reads, no I/O |
| `lib/service/` | Orchestrator, sync, outbox, reminders, eval, keepalive | Owns transactions, leases, idempotency, TMS execution, timeline events |
| `lib/tms/` | TMS client, retry/backoff, 429 handling, rate limiter | Only folder that talks to the TMS |
| `lib/llm/` | Masking, schema, provider call, usage | Only folder that calls the model; receives masked text only |
| `lib/db/` | Pool, migrations, query helpers | Only folder that talks to Postgres |
| `lib/security*.ts`, `lib/env.ts`, `lib/ops-auth.ts` | Encryption/hash fail-closed, env validation, rate limits, ops auth | Shared safety primitives |

## One Customer Turn

![One customer turn flow](docs/images/one-turn-flow.svg)

```mermaid
sequenceDiagram
  autonumber
  participant U as Customer
  participant API as /api/chat/[token]
  participant SVC as Orchestrator (lib/service)
  participant DB as Postgres
  participant CORE as Pure Core (lib/agent)
  participant LLM as LLM (lib/llm)
  participant TMS as TMS (lib/tms)

  U->>API: Send message + optional client_id
  API->>SVC: Validate + rate limit
  SVC->>DB: Lease conversation / prevent double processing
  SVC->>DB: Save inbound message (dedupe on client_id)
  SVC->>SVC: Safety short-circuits (STOP, human mode, opt-out)
  alt Rules cannot decide and flow is safe for LLM
    SVC->>LLM: Masked structured classification request
    LLM-->>SVC: JSON intent validated by zod (fail closed)
  end
  SVC->>CORE: (state, message, now)
  CORE-->>SVC: { state, replies, actions, control? }
  SVC->>DB: Transaction: state + outbox intent + timeline event
  SVC->>TMS: Execute action with stable Idempotency-Key
  TMS-->>SVC: Result / timeout / error
  SVC->>DB: Record result + save bot replies
  SVC->>DB: Release lease
  SVC-->>API: Replies for this turn only
  API-->>U: Bot message(s)
```

Key properties of the turn:

1. **Inbound is saved once** using `client_id` dedupe; a duplicate retry replays stored replies or returns a safe non-empty fallback (never an empty crash-window reply).
2. **The core proposes, code decides.** Rules handle STOP, yes/no, dates/slots (IST, today..+3 days, no Sundays, slot-over guard), pincodes, address parsing, and confirmations.
3. **LLM only on ambiguity.** It is skipped for opt-out, address-expected turns, and human mode. Masking/validation failure fails closed. The model returns structured data only; templates speak to the customer.
4. **Intent is saved before the write.** State change + outbox row + event commit in one transaction before calling TMS.
5. **One key per intent.** `Idempotency-Key = sha256(tenant | ndr | action | canonical_json(payload))`. Duplicate threads for the same NDR/kind with different payloads are flagged as conflicts and handed off instead of overwriting.
6. **Timeout means unknown.** Network/timeout errors remain retryable (`retryable_unknown`) and are retried via tick with the same key. 429/5xx retry with backoff; terminal 4xx marks failed and hands off.
7. **STOP is local-first.** It upserts `opt_outs`, moves the conversation to `OPTED_OUT` in the same transaction, and still queues/retries the TMS opt-out write. No bot messages after opt-out.
8. **No server-memory state.** Conversation leases, outbox claims, opt-outs, dedupe, reminders, and rate-limit counters live in Postgres.

## Scheduling and Runtime Gates

![Tick scheduling, secrets and gates](docs/images/scheduling.svg)

`POST /api/tick` (and `GET`) is protected by `CRON_SECRET` via `Authorization: Bearer` or `x-cron-secret`; missing/wrong secret returns `401`.

| Trigger | Cadence | Notes |
|---|---|---|
| Supabase `pg_cron` + `pg_net` | every minute (`* * * * *`) | Calls `private.run_tick()`, which reads the bearer secret from Supabase Vault and POSTs `/api/tick`; configured by `scripts/setup-tick-cron.mjs` |
| Vercel cron (`vercel.json`) | daily (`0 6 * * *`) | Hobby plan limit; acts as fallback |

One tick is bounded and safe to repeat:

- Sync up to 2 pages × 50 NDRs into `shipments`.
- Claim/drain up to 25 outbox rows; resolve each row's tenant TMS client; retry with the same idempotency key.
- Send due reminders (max one per conversation, opt-out/human/lock/recent-inbound guarded).
- Insert + delete one `keepalive_pings` row so the free Supabase project stays active.
- Return counts only (no secrets/PII).

`ENABLE_EVAL_HOOKS=true` exposes `POST /api/eval/conversations` and `POST /api/eval/conversations/[id]/messages`. When off, both return `404`. Eval requests are rate-limited and never echo `tms_api_key`. Full scheduler runbook: [docs/scheduler.md](./docs/scheduler.md).

## Data Model

Defined in `lib/db/migrations/001_init.sql` through `006_*` (runner: `scripts/migrate.mjs`, advisory lock + `schema_migrations` ledger).

```mermaid
erDiagram
  TENANTS ||--o{ SHIPMENTS : owns
  TENANTS ||--o{ CONVERSATIONS : owns
  CONVERSATIONS ||--o{ MESSAGES : has
  CONVERSATIONS ||--o{ OUTBOX : triggers
  CONVERSATIONS ||--o{ EVENTS : records
  CONVERSATIONS ||--o{ LLM_USAGE : logs
  TENANTS ||--o{ TMS_CALLS : rate_limits
  TENANTS ||--o{ OPT_OUTS : scopes

  TENANTS {
    text id PK
    text key_encrypted
    timestamptz created_at
  }

  SHIPMENTS {
    text tenant_id PK_FK
    text awb PK
    text ndr_id
    text reason_code
    text pincode
    text phone_hash
    text customer_encrypted
  }

  CONVERSATIONS {
    uuid id PK
    text public_token UK
    text tenant_id
    text awb
    text ndr_id
    text state
    text mode
    jsonb context
    int attempts
    timestamptz locked_until
  }

  MESSAGES {
    bigserial id PK
    uuid conversation_id FK
    text sender
    text body
    jsonb meta
    text client_id
  }

  OUTBOX {
    bigserial id PK
    text tenant_id
    text ndr_id
    text action
    text payload
    text idempotency_key UK
    text status
    int tries
  }

  EVENTS {
    bigserial id PK
    text tenant_id
    text awb
    uuid conversation_id
    text type
    jsonb detail
  }
```

Additional tables: `opt_outs` (tenant + phone hash scoped), `llm_usage` (tokens/cost), `tms_calls` (tenant-scoped rate limiter), `sync_state` (pagination cursor), `keepalive_pings` (kept near-empty), `schema_migrations` (runner ledger).

Protection at rest:

- Tenant TMS API keys are encrypted (`key_encrypted`); rate-limit tenant ids are hashes, never raw keys.
- Shipment PII (`customer_encrypted`) is encrypted; lookup uses `phone_hash` HMAC.
- Outbox payloads are encrypted; decrypt failure surfaces as a terminal failure for the owning tenant instead of borrowing another tenant's client.
- Ops UI shows shipment details without phone/address PII.
- `ENCRYPTION_KEY` must be valid 32 bytes; missing/invalid fails closed for crypto/PII paths.

## Idempotency and Write-Back

1. **Confirm gate:** the pure core returns no write action until a clear yes. Address updates also require a bound serviceable pincode check.
2. **Save intent:** inside a transaction, insert the outbox row (`pending`) with a deterministic key and update conversation state/timeline. A savepoint protects the outer transaction on unique-conflict.
3. **Execute:** try the TMS call. Success → mark outbox `done`, event, confirmed reply (only after TMS confirms). Timeout/network → keep retryable (`pending`, `next_retry_at`) and send a safe "team will confirm" reply + handoff to the desk. Terminal 4xx → `failed`, handoff.
4. **Retry:** tick reclaims stale `processing` rows after 120s, and retries due `pending` rows with the same key. A second different outcome for the same NDR/kind is rejected by DB uniqueness and handed off as `conflicting_outcome`.
5. **Audit:** `events` / `messages` expose the action, key prefix, attempts, and TMS outcome to the ops timeline.

## Failure and Recovery Expectations

| Failure | Expected behavior |
|---|---|
| TMS write succeeds but response is lost | Retry with the same idempotency key → one booking |
| Process dies mid-write | Stale `processing` row is reclaimed by tick and retried with the same key |
| Duplicate user sends | Conversation lease + `client_id` dedupe prevent double processing; duplicate retry replays replies |
| Crash between inbound save and reply save | Dedupe path returns a safe non-empty reply (or opt-out notice) |
| Reminder and customer reply race | Reminder claimed atomically with `update ... returning`; skips locked/recent-inbound conversations |
| Customer replies during takeover | Saved, bot silent; STOP still honored locally |
| Model down/quota/error/invalid JSON | Rules-only path, then handoff on uncertainty |
| Masking or crypto key failure | Fail closed: do not call model / do not write PII |
| TMS down long / 5xx | Outbox queues and retries; customer gets neutral "team will confirm"; desk sees handoff |
| Unserviceable pincode | Ask for another pincode; second failure hands off without writing |
| Confirmation arrives a day later | Engine rechecks date still in valid IST window / slot not past |
| Same phone in two tenants | Opt-out scoped by `(tenant_id, phone_hash)` |
| Eval hooks off | `/api/eval/*` returns 404 |

## Trade-offs

| Choice | Gain | Cost |
|---|---|---|
| Templates | Safe, cheap, consistent multilingual copy | Stiffer wording |
| Rules first | Predictable and testable for critical inputs | Upkeep as phrasing grows |
| Polling + webhook trigger | Simple, recovers missed webhooks | Small sync delay |
| Postgres as queue/rate limiter | One service, transactional with product data | Limited throughput vs dedicated queue |
| Handoff on doubt | Fewer wrong writes | More desk work |
| Tokenized chat link instead of WhatsApp | No channel dependency for pilot | No real WhatsApp/SMS delivery yet |

## Scaling Path

- **Pilot (current):** single Next.js app + Supabase Postgres + outbox + pg_cron.
- **10×:** dedicated outbox/sync worker, separate queue, materialized metrics, DB-side alerting on stuck outbox/tick failures/429 spikes.
- **100×:** higher/batched TMS throughput (30 req/min/key ceiling), partitioned events, push updates instead of polling, per-tenant key management/rotation.

## Known Design Notes

- Message bodies stay plaintext in DB for ops history; PII is masked from LLM/logs and crypto is fail-closed for keys/PII/outbox. Message-body encryption/retention policy is a production follow-up.
- Batch outbox completion after async reconciliation uses safe generic confirmation templates because full per-turn context is not stored on outbox rows.
- Eval hooks have env gating + rate limit, not a separate shared secret; keep them enabled only for controlled evals/demos.
- `ENCRYPTION_KEY` rotation is not automated.
