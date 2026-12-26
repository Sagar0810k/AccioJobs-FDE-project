# Architecture

Dellivery NDR Rescue is a rules-first, multilingual NDR (non-delivery report) rescue chat system. It reaches a customer after a failed delivery attempt, captures one confirmed outcome, and writes it back to the TMS safely.

**Implementation status (26 Dec 2026):** Layers 1–11 and all 15 checklist follow-ups are implemented for the pilot scope. Eval hooks are enabled on the live deployment (`ENABLE_EVAL_HOOKS=true`, verified via `/api/health`). Tick scheduling is live via Supabase `pg_cron` every minute, with a daily Vercel cron fallback. Channel adapters (WhatsApp Cloud API, Telegram bot, Twilio voice) are env-gated and run in mock/capture mode until credentials are configured.

## System Diagram

![Dellivery NDR Rescue system architecture](docs/images/architecture.svg)

The same flow as Mermaid, for inline rendering where SVGs are not available:

```mermaid
flowchart LR
  TMS[TMS Sandbox API] -->|webhook/poll tick| APP[Next.js app on Vercel]
  APP --> CORE[Pure agent core · lib/agent]
  APP -->|ambiguous only, masked input| LLM[LLM JSON fallback · lib/llm]
  APP --> CHAN[Channel adapters · WhatsApp / Telegram / Twilio]
  CHAN -.->|env-gated, mock until creds| PROV[Provider APIs]
  APP --> DB[(Supabase Postgres)]
  APP -->|idempotent write-back| TMS
  CUST[Customer chat /c/token] --> APP
  CH[WhatsApp / Telegram webhooks] --> CHAN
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
| `lib/telegram/`, `lib/whatsapp/`, `lib/twilio/` | Channel adapters: webhook parsing/verification, inbound mapping, outbound sends | Only folders that call provider APIs; env-gated, mock/capture mode without credentials |
| `lib/ops/`, `lib/brand/` | Canned replies, waiting-time alerts (`now` passed in); brand config, cost per rescue, restricted words | Pure helpers/config; no I/O or clock reads |
| `lib/db/` | Pool, migrations, query helpers | Only folder that talks to Postgres |
| `lib/security*.ts`, `lib/env.ts`, `lib/ops-auth.ts`, `lib/ops-auth-db.ts` | Encryption/hash fail-closed, env validation, shared rate limits, ops auth sessions/lockout | Shared safety primitives |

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
9. **Channel-agnostic inbound.** Chat links, WhatsApp webhooks, Telegram webhooks and the mock simulator all enter the same orchestrator; channel adapters only verify/dedupe, map to a conversation, and deliver replies.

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

`ENABLE_EVAL_HOOKS=true` exposes `POST /api/eval/conversations` and `POST /api/eval/conversations/[id]/messages` (live: enabled). When off, both return `404`. Eval requests are rate-limited and never echo `tms_api_key`. Full scheduler runbook: [docs/scheduler.md](./docs/scheduler.md).

## Channels and Mock Mode

Every customer channel feeds the same orchestrator, agent core, and outbox. Provider adapters are env-gated and stay quiet/mock until credentials are set, so the pilot works with chat links alone.

| Channel | Inbound | Outbound | Gate / dedupe |
|---|---|---|---|
| Tokenized chat `/c/[token]` | `GET`/`POST /api/chat/[token]` | JSON replies polled by the UI (`after_id`) | Public token, shared hashed rate limit, `client_id` |
| WhatsApp Cloud API | `GET` verify handshake / `POST` HMAC `x-hub-signature-256` on `/api/webhooks/whatsapp` | Graph API text messages | All four `WHATSAPP_*` vars; phone-hash candidates → conversation; `wa:<id>` dedupe |
| Telegram bot | `POST /api/webhooks/telegram` with timing-safe `x-telegram-bot-api-secret-token` | Bot API `sendMessage` | `TELEGRAM_BOT_TOKEN` + `TELEGRAM_WEBHOOK_SECRET`; `/start <public_token>` links chat in `telegram_links` (migration `008`); `tg:<update_id>` dedupe |
| Mock simulator | `POST /api/ops/simulate` (ops auth) | Replies captured and returned, nothing sent | Exercises WhatsApp/Telegram inbound through the real agent |
| Twilio voice | n/a (ops-initiated outbound) | `POST /api/voice` starts a `<Say>` TwiML call over Twilio REST; `GET /api/voice?callSid=` reads status | Ops auth; all three `TWILIO_*` vars required for real calls, otherwise mock `MOCK…` results |

Ops auth: named agents (`OPS_AGENT_USERS` bootstrapped into `ops_users`, scrypt hashes, 12h `ops_sessions` bearer tokens) or shared `OPS_PASSWORD` fallback via header/Bearer/Basic. Login is rate-limited through the shared DB bucket and locked out after 5 failures per username or 20 per hashed IP in 15 minutes (`429 too_many_attempts`). `GET /api/pincode` checks a 6-digit pincode against the pilot list (ops auth).

## Data Model

Defined in `lib/db/migrations/001_init.sql` through `008_telegram_links.sql` (runner: `scripts/migrate.mjs`, advisory lock + `schema_migrations` ledger).

```mermaid
erDiagram
  TENANTS ||--o{ SHIPMENTS : owns
  TENANTS ||--o{ CONVERSATIONS : owns
  CONVERSATIONS ||--o{ MESSAGES : has
  CONVERSATIONS ||--o{ OUTBOX : triggers
  CONVERSATIONS ||--o{ EVENTS : records
  CONVERSATIONS ||--o{ LLM_USAGE : logs
  CONVERSATIONS ||--o{ TELEGRAM_LINKS : links
  TENANTS ||--o{ TMS_CALLS : rate_limits
  TENANTS ||--o{ OPT_OUTS : scopes

  TENANTS {
    text id PK
    text key_encrypted
    timestamptz created_at
  }

  SHIPMENTS {
    text tenant_id PK_FK references tenants(id)
    text awb
    text ndr_id
    text reason_code
    text brand
    int attempt_no
    text payment_mode
    int cod_amount
    text city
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
    text language
    state text not null
    mode text not null default 'bot'   -- bot | human
    jsonb context                       -- slots collected so far
    int attempts default 0              -- failed understandings
    handoff_reason text
    reminded_at timestamptz
    last_inbound_at timestamptz
    contacted_at timestamptz default now()
    resolved_at timestamptz
    locked_until timestamptz
    unique (tenant_id, ndr_id)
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
    text awb
    uuid conversation_id
    kind text not null                  -- outcome | opt_out
    action text not null                -- reattempt | address | prepaid | rto | opt_out
    jsonb payload not null
    text idempotency_key UK
    status text not null default 'pending'   -- pending | processing | done | failed
    int tries default 0
    last_error text
    created_at timestamptz default now()
    processing_at timestamptz            -- when row entered processing state
    claimed_at timestamptz               -- when claimed by tick
    unique (tenant_id, ndr_id, kind)     -- one outcome per NDR
  }

  EVENTS {
    bigserial id PK
    text tenant_id
    text awb
    text type
    jsonb detail
    timestamptz created_at default now()
  }

  TELEGRAM_LINKS {
    text chat_id PK
    uuid conversation_id FK
  }
```

Additional tables: `opt_outs` (tenant + phone hash scoped), `llm_usage` (tokens/cost), `tms_calls` (tenant-scoped rate limiter), `sync_state` (pagination cursor), `keepalive_pings` (kept near-empty), `schema_migrations` (runner ledger), `rate_limit_buckets` + `take_rate_limit()` (shared hashed rate limits), `ops_users` / `ops_sessions` / `ops_login_attempts` (agent logins, sessions, lockout audit), `telegram_links` (Telegram chat → conversation).

Protection at rest:

- Tenant TMS API keys are encrypted (`key_encrypted`); rate-limit tenant ids are hashes, never raw keys.
- Shipment PII (`customer_encrypted`) is encrypted; lookup uses `phone_hash` HMAC.
- Outbox payloads are encrypted; decrypt failure surfaces as a terminal failure for the owning tenant instead of borrowing another tenant's client.
- Ops UI shows shipment details without phone/address PII.
- `ENCRYPTION_KEY` must be valid 32 bytes; missing/invalid fails closed for crypto/PII paths.

## Idempotency and Write-Back

1. **First contact:** record initial contact timestamp (`contacted_at`) and trigger first tick.
2. **Confirm gate:** the pure core returns no write action until a clear yes. Address updates also require a bound serviceable pincode check.
3. **Save intent:** inside a transaction, insert the outbox row (`pending`) with a deterministic key and update conversation state/timeline. A savepoint protects the outer transaction on unique-conflict.
4. **Execute:** try the TMS call. Success → mark outbox `done`, event, confirmed reply (only after TMS confirms). Timeout/network → keep retryable (`pending`, `next_retry_at`) and send a safe "team will confirm" reply + handoff to the desk. Terminal 4xx → `failed`, handoff.
5. **Retry:** tick reclaims stale `processing` rows after 120s, and retries due `pending` rows with the same key. A second different outcome for the same NDR/kind is rejected by DB uniqueness and handed off as `conflicting_outcome`.
5. **Audit:** `events` / `messages` expose the action, key prefix, attempts, and TMS outcome to the ops timeline.

## Failure and Recovery Expectations

| Failure | Expected behavior |
|---|---|
| TMS write succeeds but response is lost | Retry with the same idempotency key → one booking; chat: max 3 attempts total, eval: max 2 attempts then 404 |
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
| Channel env vars unset | WhatsApp/Telegram webhooks return 404; Telegram send is a no-op; Twilio returns mock `MOCK…` results; `/api/ops/simulate` still exercises inbound logic |
| Provider retries a webhook | WhatsApp `wa:<id>` / Telegram `tg:<update_id>` stored as `client_id`; duplicate is ignored |
| Ops login brute force | Shared bucket + lockout after 5 fails/username or 20/hashed IP per 15 min → 429 `too_many_attempts`; login fails closed 503 if rate-limit DB is unavailable |

## Trade-offs

| Choice | Gain | Cost |
|---|---|---|
| Templates | Safe, cheap, consistent multilingual copy | Stiffer wording |
| Rules first | Predictable and testable for critical inputs | Upkeep as phrasing grows |
| Polling + webhook trigger | Simple, recovers missed webhooks | Small sync delay |
| Postgres as queue/rate limiter | One service, transactional with product data | Limited throughput vs dedicated queue |
| Handoff on doubt | Fewer wrong writes | More desk work |
| Tokenized chat link as default channel | No provider dependency for pilot | WhatsApp/Telegram/Twilio adapters need real credentials to go live |
| Postgres rate limits (`take_rate_limit`) | One store, transactional, hashed keys | Slower than in-memory under heavy load |

## Scaling Path

- **Pilot (current):** single Next.js app + Supabase Postgres + outbox + pg_cron.
- **10×:** dedicated outbox/sync worker, separate queue, materialized metrics, DB-side alerting on stuck outbox/tick failures/429 spikes.
- **100×:** higher/batched TMS throughput (30 req/min/key ceiling), partitioned events, push updates instead of polling, per-tenant key management/rotation.

## Known Design Notes

- Message bodies stay plaintext in DB for ops history; PII is masked from LLM/logs and crypto is fail-closed for keys/PII/outbox. Message-body encryption/retention policy is a production follow-up.
- Batch outbox completion after async reconciliation uses safe generic confirmation templates because full per-turn context is not stored on outbox rows.
- Eval hooks have env gating + rate limit, not a separate shared secret; live currently has them enabled for evaluation — disable for long-lived production.
- Channel adapters are env-gated and tested with mocks; no production provider credentials are stored in the repo.
- `ENCRYPTION_KEY` rotation is not automated.
