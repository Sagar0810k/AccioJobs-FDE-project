# Architecture

This document describes the intended system design for Dellivery NDR Rescue (per `PLAN.md`) and the current implementation status.

## Status (current)

- **Implemented now:** Layer 1 scaffold + Supabase/Postgres migration + /api/health deployed. Layer 2 TMS client (lib/tms) with retries/backoff/429 handling/idempotency headers + tests. Layer 3 sync foundation (lib/service/sync*, sync_state migration, webhook stub). Layer 4 agent-core slices (lib/agent/*: parsers, templates, pure engine) with tests.
- **Implemented (Layer 3/4 completion pass):** Bounded sync runtime (lib/service/sync-runtime.ts), header-auth /api/tick and webhook-triggered bounded sync, additive sync index migration, agent-core contract gaps closed (templates, reattempt gating, pincode-check contract, action->outbox mapping).
- **Implemented (Layer 5 pilot scope):** Orchestrator turn handling (lib/service/orchestrator.ts), outbox intent/claim/retry (lib/service/outbox.ts), TMS executor with timeout-unknown classification (lib/service/tms-executor.ts), outbox drain in tick (lib/service/tick.ts), additive migration 004.
- **Not implemented yet:** Eval routes, LLM fallback integration, ops UI, customer chat/demo polish, reminder scheduling/persistence flow, cron scheduler registration.

## High-Level System Diagram

```mermaid
flowchart LR
  subgraph TMS[TMS Sandbox]
    NDR[NDR Events / Shipments]
    API[TMS API]
  end

  subgraph App[Next.js App (Vercel)]
    WH[/POST /api/webhooks/tms/]
    TICK[/POST /api/tick/]
    EVAL[/POST /api/eval/*/]
    CHAT[/GET|POST /api/chat/[token]/]
    OPS[/Ops API /api/ops/*/]
    ORCH[Orchestrator\nlib/service]
    CORE[Pure Agent Core\n(state,message,now)->{state,replies,actions}]
    TMSC[lib/tms\nclient + retry + limiter]
    LLMC[lib/llm\nmask + schema + fallback]
    DBC[lib/db]
  end

  subgraph DB[(Supabase Postgres)]
    SHIP[shipments]
    CONV[conversations]
    MSG[messages]
    OUTBOX[outbox]
    EVENTS[events]
    OPT[opt_outs]
    USAGE[llm_usage]
    RATE[tms_calls]
  end

  subgraph UI[UI]
    CUST[Customer Chat /c/[token]]
    DESK[Ops Console /ops]
    DEMO[Demo /demo]
  end

  NDR -->|webhook| WH
  TICK -->|poll/sync| TMSC
  WH --> ORCH
  TICK --> ORCH
  EVAL --> ORCH
  CHAT --> ORCH
  OPS --> ORCH

  ORCH --> CORE
  ORCH --> LLMC
  ORCH --> TMSC
  ORCH --> DBC

  TMSC <--> API
  DBC <--> SHIP
  DBC <--> CONV
  DBC <--> MSG
  DBC <--> OUTBOX
  DBC <--> EVENTS
  DBC <--> OPT
  DBC <--> USAGE
  DBC <--> RATE

  CUST --> CHAT
  DESK --> OPS
  DEMO --> OPS
```

## One Customer Turn (planned)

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

  U->>API: Send message + client_id
  API->>SVC: Validate input
  SVC->>DB: Lock conversation / prevent double processing
  SVC->>DB: Save inbound message
  SVC->>SVC: Check opt-out / human mode / abuse / rules
  alt Rules cannot decide (and no address expected)
    SVC->>LLM: Masked structured classification request
    LLM-->>SVC: JSON intent (validated by zod)
  end
  SVC->>CORE: (state, message, now)
  CORE-->>SVC: {newState, replies, actions}
  SVC->>DB: Txn: save state + outbox rows + events
  SVC->>TMS: Execute action (idempotency key)
  TMS-->>SVC: Result / timeout / error
  SVC->>DB: Record result + save bot replies (only after success for success message)
  SVC->>DB: Release lock
  SVC-->>API: Replies for this turn
  API-->>U: Bot message(s)
```

## Data Model (initial)

Defined in `lib/db/migrations/001_init.sql` (from `PLAN.md Â§4`).

```mermaid
erDiagram
  TENANTS ||--o{ SHIPMENTS : owns
  TENANTS ||--o{ CONVERSATIONS : owns
  CONVERSATIONS ||--o{ MESSAGES : has
  CONVERSATIONS ||--o{ OUTBOX : triggers
  CONVERSATIONS ||--o{ LLM_USAGE : logs
  TENANTS ||--o{ EVENTS : records
  TENANTS ||--o{ OPT_OUTS : scopes
  TENANTS ||--o{ TMS_CALLS : rate_limits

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
    jsonb payload
    text idempotency_key UK
    text status
    int tries
  }

  EVENTS {
    bigserial id PK
    text tenant_id
    text awb
    text type
    jsonb detail
  }
```

## Key Design Decisions

- **Rules first, LLM fallback second:** deterministic handling for STOP/yes-no/dates/pincodes; model only for ambiguous cases.
- **Pure core:** `(state, message, now) -> {state, replies, actions}` keeps logic testable and predictable.
- **Outbox + idempotency:** save intent before external write; retry safely with same key.
- **Timeout = unknown:** do not assume failure; retry with same key.
- **No PII to model/logs:** mask/minimize inputs; log IDs and safe metadata.
- **Postgres as queue/rate-limit store:** simple single-service design for pilot.

## Trade-offs (from plan)

| Choice | Gain | Cost |
|---|---|---|
| Templates | Safe, cheap | Stiffer wording |
| Rules first | Predictable | Upkeep as phrasing grows |
| Polling | Simple | Small delay |
| Postgres as queue | One service | Limited throughput |
| Handoff on doubt | Fewer wrong writes | More desk work |

## Failure / Recovery Expectations

| Failure | Expected behavior |
|---|---|
| TMS write succeeds but response lost | Retry same idempotency key -> one booking |
| Process dies mid-write | Tick retries pending outbox row |
| Duplicate user sends | Lock/client_id dedupe prevents double processing |
| Reminder/reply race | Claim reminder atomically |
| Model down | Rules-only path, then handoff if needed |
| TMS down | Queue/retry and tell customer team will confirm |

## Scaling Path

- **Pilot:** current design (Next.js + Supabase + outbox).
- **10x:** proper queue, separate sync worker, DB-side metrics.
- **100x:** higher/batched TMS throughput, partitioned events, push updates instead of polling.



