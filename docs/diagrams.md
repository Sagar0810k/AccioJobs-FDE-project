# Dellivery NDR Rescue — Visual Assets & Diagrams

Live screenshots (PNG), hand-authored SVG diagrams, and mermaid flowchart sources for the project documentation. All assets reflect the current code (post-checklist through 26 Dec 2026).

## Live screenshots (PNG captures from Vercel)

Captured from `https://acciojobs-fde-project.vercel.app/` on 26 Dec 2026 in light and dark mode.

| File | Shows |
|---|---|
| `landing.png`, `landing-dark.png` | Landing page, light + dark |
| `customer-chat.png` | Customer chat confirmation gate (`/c/<token>`) |
| `customer-chat-order.png`, `customer-chat-dark.png` | Handoff chat with quick replies (light + dark) |
| `ops-login.png` | Ops sign-in card (named agent or shared password) |
| `ops-queue.png`, `ops-analytics.png` | Queue metric cards, date-range chart (7/30/90/All days), outcome breakdown |
| `ops-queue-list.png`, `ops-console-dark.png` | Waiting-time banner, filter tabs, case rows (light + dark) |
| `ops-detail.png`, `ops-takeover.png` | Case detail, masked shipment context, takeover + canned replies + AI summary card |
| `demo-launcher.png`, `demo-launcher-form.png` | Demo launcher hero and sandbox AWB form |

## SVG diagrams

| File | Description |
|---|---|
| `architecture.svg` | System architecture: surfaces, thin Next.js routes, orchestrator, pure core, LLM fallback, TMS/DB layers, Postgres tables, channels |
| `one-turn-flow.svg` | Single customer turn: validate → lock → safety → rules/LLM → save intent → TMS write → record → release |
| `scheduling.svg` | Tick scheduling: Supabase `pg_cron`/`pg_net` + Vault secret, Vercel daily fallback, tick work and env gates |

## Mermaid Flowcharts & Graphs

### 1. Rescue loop (rules first, confirm before write)

```mermaid
flowchart TD
    A[Failed-delivery NDR in TMS] --> B[Bounded sync into shipments]
    B --> C[Open tokenized chat /c/token in customer language]
    B --> D[WhatsApp / Telegram inbound webhook or mock simulator]
    C --> E[Orchestrator: lease, dedupe client_id, load shipment context]
    D --> E
    E --> F[Pure agent core: rules decide dates, slots, pincodes, STOP, yes/no]
    F -->|ambiguous only| G[Masked LLM JSON fallback, zod-validated, fail closed]
    G --> F
    F -->|clear yes| H[Save intent + outbox row + timeline event in one transaction]
    H --> I[Idempotent TMS write: Idempotency-Key sha256 tenant/ndr/action/payload]
    I -->|2xx| J[Record result, send confirmed reply, state DONE]
    I -->|timeout / 5xx| K[tick retries same key after backoff; customer gets neutral holding reply]
    I -->|terminal 4xx| L[Mark failed + handoff]
    K -->|async reconcile| J
    F -->|STOP| M[Local opt-out now + outbox opt-out write]
    F -->|unclear twice / conflict / needs human| N[Needs-human queue /ops]
    N --> O[Ops desk takes over, replies with safe canned replies, AI summary]
    O --> P[Release back to bot]
    J --> Q[Ops timeline + metrics: why it resolved]
```

### 2. Ops authentication and login lockout

```mermaid
flowchart TD
    A[Incoming /api/ops/* or /api/pincode or /api/voice request] --> B{authorizeOpsRequest db, request, now}
    B -->|Authorization Bearer| C[sha256 token lookup in ops_sessions joined ops_users, active and unexpired 12h]
    C -->|session found| OK[Authorized: actor = named agent]
    C -->|no session| D[Shared OPS_PASSWORD timing-safe compare]
    B -->|x-ops-password header| D
    B -->|Basic user:password| D
    D -->|match| OK2[Authorized: actor = shared]
    B -->|no credentials| E[401 + WWW-Authenticate]
    B -->|bad credentials| E
    OK --> R[Run route handler with actor recorded on desk actions]
    OK2 --> R

    subgraph Login["POST /api/ops/auth/login"]
      L1[username + password] --> L2[Shared DB rate limit checkRateLimitSharedSafe]
      L2 -->|bucket unavailable| L3[503 fail closed]
      L2 --> L4{username provided?}
      L4 -->|yes| L5[Bootstrap OPS_AGENT_USERS into ops_users; lockout check 5 fails per username or 20 per hashed IP per 15 min]
      L5 -->|locked| L6[429 too_many_attempts + retry_after_s]
      L5 -->|scrypt verify ok| L7[Create ops_sessions row, sha256 bearer token, 12h TTL; clear username failures]
      L5 -->|wrong password| L8[401 invalid_credentials, record failed attempt]
      L4 -->|no| L9[Compare shared OPS_PASSWORD; session username __shared__]
      L7 --> L10[200 ok:true + token + mode agent/shared]
      L9 --> L10
    end
```

### 3. Eval hook gating and rate limits

```mermaid
flowchart TD
    A[POST /api/eval/conversations or /messages] --> B{ENABLE_EVAL_HOOKS === 'true'?}
    B -->|no| C[404 not_found]
    B -->|yes| D[Parse + zod validate body: awb + tms_api_key or text <= 2000 chars]
    D -->|invalid| E[400 invalid_request]
    D --> F[Shared DB rate-limit bucket via take_rate_limit, hashed key]
    F -->|DB / limiter unavailable| G[503 unavailable, fail closed]
    F -->|over limit| H[429 rate_limited + Retry-After]
    F -->|allowed| I[Eval service: locate NDR in TMS with supplied key, create/load conversation, run orchestrator]
    I -->|TMS key never echoed; response only ids + this turn messages| J[200 JSON]
    I -->|busy| K[409 busy]
    J --> L[Health /api/health reports ENABLE_EVAL_HOOKS boolean only]
```

### 4. Channel fan-in and mock mode

```mermaid
flowchart LR
    WEB[Customer chat /c/token] --> CHAT[GET/POST /api/chat/token]
    WA[WhatsApp Cloud API] --> WAH[GET verify / POST HMAC /api/webhooks/whatsapp]
    TG[Telegram Bot API] --> TGH[POST secret header /api/webhooks/telegram]
    OPS[Ops auth session or shared password] --> VOICE[GET/POST /api/voice]
    OPS --> PIN[GET /api/pincode]
    OPS --> SIM[POST /api/ops/simulate]

    SIM -->|mock fetch capture, no network| WAH
    SIM -->|mock fetch capture, no network| TGH

    CHAT --> ORCH[Orchestrator lib/service]
    WAH -->|phone hash candidates -> conversation, wa:id dedupe| ORCH
    TGH -->|/start token -> telegram_links, tg:update_id dedupe| ORCH
    ORCH --> CORE[Pure agent core lib/agent]
    ORCH --> OUTBOX[(outbox + events + state)]
    ORCH --> TMS[TMS sandbox idempotent write]
    WAH -->|Graph API reply| WAOUT[WhatsApp Cloud API send]
    TGH -->|sendMessage reply| TGTOUT[Telegram Bot API]
    VOICE -->|Twilio REST Calls.json Say TwiML| TWI[Twilio voice]
    TGH --> DB[(telegram_links migration 008)]

    classDef mock fill:#FFFBEB,stroke:#FDE68A,color:#78350F;
    class SIM mock
```

Adapter behavior: WhatsApp requires all four `WHATSAPP_*` env vars; Telegram requires `TELEGRAM_BOT_TOKEN` + `TELEGRAM_WEBHOOK_SECRET`; Twilio requires all three `TWILIO_*` vars and otherwise returns mock `MOCK…` call results. Without credentials the webhooks return 404 and the Telegram send helper is a no-op; no production credentials are shipped.

### 5. Conversation timeline events

```mermaid
graph TB
    direction TB
    NDR[NDR Trigger / Sync] -->|Webhook or tick sync| TMS[TMS System]
    TMS -->|Token + AWB| Chat[Tokenized Chat /c/token]
    TMS -->|Webhook| WA[WhatsApp / Telegram adapter]
    WA --> ORCH[Orchestrator rules engine]
    Chat --> ORCH
    ORCH -->|Events: inbound, decision, outbox, TMS result| Timeline[(events + messages)]
    Timeline -->|ops_takeover / ops_release actor| Ops[Ops Console /ops]
    Ops -->|Desk reply, actor recorded| Chat
    Ops -->|POST summary: masked messages, ai_summary event| LLM[Optional LLM]
    ORCH -->|AI summary env-gated| LLM
    Timeline -->|metrics: contacted, resolved, rescued, handoff, tokens, cost| Metrics[Ops metrics + date-range chart]
```

### 6. System architecture (SVG source)

```mermaid
flowchart LR
    subgraph Surfaces
        C[Customer chat /c/token]
        CH[WhatsApp / Telegram webhooks]
        O[Ops console /ops]
        D[Demo launcher /demo]
        E[Eval hooks /api/eval/*]
        S[pg_cron / Vercel cron -> /api/tick]
    end

    subgraph App["Next.js app on Vercel"]
        R[Thin API routes: zod validation, shared DB rate limits, ops auth sessions]
        ORCH[Orchestrator lib/service: lease, outbox, reminders, tenant TMS client]
        CORE[Pure agent core lib/agent]
        LLM[LLM fallback lib/llm masked + zod]
        BRAND[Brand config lib/brand]
        CHAN[Adapters: lib/whatsapp, lib/telegram, lib/twilio]
    end

    subgraph Data
        DB[(Supabase Postgres: tenants, shipments, conversations, messages, outbox, events, opt_outs, llm_usage, tms_calls, rate_limit_buckets, ops_users, ops_sessions, telegram_links)]
    end

    subgraph External
        TMS[TMS Sandbox API]
        PROV[WhatsApp / Telegram / Twilio providers optional, mock until creds]
        LLMP[LLM provider optional]
    end

    C --> R
    CH --> CHAN --> R
    O --> R
    D --> R
    E --> R
    S --> R
    R --> ORCH --> CORE
    ORCH --> LLM --> LLMP
    CORE --> BRAND
    CHAN --> PROV
    ORCH --> DB
    ORCH --> TMS

    style App fill:#E7F2EE,stroke:#0B6B57,stroke-width:2px
    style Data fill:#DCE3DA,stroke:#5F6F67,stroke-width:2px
    style Surfaces fill:#F4F5EF,stroke:#0B6B57,stroke-width:2px
    style External fill:#FFFBEB,stroke:#FDE68A,stroke-width:2px
```

## How to Add New Diagrams

1. **Write mermaid syntax** in `docs/diagrams.md` (or `ARCHITECTURE.md`).
2. **Convert to SVG** with a mermaid CLI or online renderer if a static asset is needed, and save under `docs/images/`.
3. **Reference in markdown** with a path relative to the markdown file, e.g. `![Architecture](images/architecture.svg)` from `docs/diagrams.md`, or `![Architecture](docs/images/architecture.svg)` from the repo-root `README.md`.
4. **For screenshots:** open the live deployment in a browser (light + dark where useful), capture PNGs, and save them into `docs/images/` with descriptive names.
