# Dellivery NDR Rescue

Chat-based NDR (non-delivery report) rescue system: reach customers quickly, confirm the next delivery outcome, and write it back to TMS safely. Built for the AccioJobs FDE Round 2 build.

## About

Dellivery NDR Rescue is a rules-first, multilingual chat agent for failed-delivery (NDR) recovery. It contacts customers, captures one confirmed outcome (reattempt, address update, prepaid conversion, RTO, or opt-out), and writes it back to TMS safely with idempotent actions, audit timeline, and human handoff.

**GitHub About (copy/paste):** Rules-first multilingual NDR rescue chat agent — confirms delivery outcomes and safely writes idempotent updates back to TMS.

## What / Why

- **Problem:** Failed COD deliveries create NDRs; manual desk calls reach ~35% customers late, causing avoidable RTO and cost.
- **Solution:** A rules-first, multilingual chat flow that confirms a safe outcome (reattempt/address/prepaid/RTO/opt-out) and writes it to TMS with idempotency and human takeover.
- **Current status:** Layer 1 skeleton is live (Next.js app + DB schema/migration + `/api/health`) and Layer 2 TMS client is implemented with retry/rate-limit tests. Core NDR conversation/write-back/ops flows are next.

## Live Links

- App: https://acciojobs-fde-project.vercel.app/
- Health: https://acciojobs-fde-project.vercel.app/api/health
- Repo: https://github.com/Sagar0810k/AccioJobs-FDE-project

## Architecture / Docs

- Plan: [`PLAN.md`](./PLAN.md)
- Architecture: [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- Discovery: [`docs/discovery.md`](./docs/discovery.md)
- AI usage log: [`docs/ai-usage-log.md`](./docs/ai-usage-log.md)
- Handoff log: [docs/handoff.md](./docs/handoff.md)
- Layer 1-4 review: [docs/review-layers-1-4.md](./docs/review-layers-1-4.md)

## System Diagram (Mermaid)

```mermaid
flowchart LR
  TMS[TMS Sandbox\nNDR + Shipments API] -->|webhook / poll| APP[Next.js App]
  APP -->|rules first| CORE[Pure Agent Core]
  APP -->|ambiguous only| LLM[LLM\nstructured JSON]
  APP --> DB[(Supabase Postgres)]
  APP -->|idempotent write-back| TMS
  CUST[Customer Chat /c/token] --> APP
  OPS[Ops Console /ops] --> APP
  APP --> OUTBOX[Outbox + Timeline]
  OUTBOX --> DB
```

```mermaid
sequenceDiagram
  participant C as Customer
  participant A as App API
  participant S as Orchestrator
  participant R as Rules/LLM
  participant D as DB
  participant T as TMS
  C->>A: Message
  A->>S: Validate + lock
  S->>D: Save inbound
  S->>R: Decide next step
  R-->>S: Intent/state/actions
  S->>D: Save state + outbox (txn)
  S->>T: Write outcome (same idempotency key on retry)
  T-->>S: Result
  S->>D: Save result + reply
  S-->>A: Reply
  A-->>C: Bot response
```

## Stack

- Next.js 14 (App Router) + TypeScript (strict) + Tailwind
- Postgres (Supabase) via `pg`
- Supabase SSR helpers (`@supabase/ssr`) for future auth/session use
- Zod for boundary validation
- Vitest for tests

## Setup (local)

### 1) Install

```bash
npm install
```

### 2) Configure env

Copy `.env.example` to `.env.local` and fill values (never commit secrets).

```bash
# Windows PowerShell
Copy-Item .env.example .env.local
```

### 3) Run DB migration

```bash
node --env-file=.env.local scripts/migrate.mjs
```

### 4) Run app

```bash
npm run dev
```

Open http://localhost:3000 and http://localhost:3000/api/health.

## Environment Variables

| Name | Purpose | Required now |
|---|---|---|
| `DATABASE_URL` | Postgres connection string (prefer pooled on Vercel/serverless) | Yes |
| `TMS_BASE_URL` | TMS sandbox base URL | Yes (default provided) |
| `TMS_API_KEY` | TMS sandbox tenant key | For TMS layers |
| `LLM_BASE_URL` | LLM provider base URL | For LLM layer |
| `LLM_API_KEY` | LLM provider API key | For LLM layer |
| `LLM_MODEL` | LLM model id/name | For LLM layer |
| `ENCRYPTION_KEY` | 32-byte key for encrypting stored TMS keys/PII | Before storing secrets/PII |
| `ENABLE_EVAL_HOOKS` | Enables eval endpoints (`true` on live eval deployment) | For Layer 6 |
| `CRON_SECRET` | Protects `/api/tick` | For tick/cron |
| `OPS_PASSWORD` | Ops desk login password | For ops console |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (public) | For Supabase client features |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key (public) | For Supabase client features |

## Scripts

```bash
npm run dev        # start dev server
npm run build      # production build
npm run start      # run production server
npm run lint       # lint
npm run typecheck  # TS typecheck
npm test           # vitest
npm run db:migrate # SQL migrations from lib/db/migrations
```

## Eval Hook Contract (planned, Layer 6)

Per plan, these endpoints must keep exact shapes:

- `POST /api/eval/conversations` body `{ "awb": "...", "tms_api_key": "..." }` -> `{ "conversation_id": "...", "messages": [{ "text": "..." }] }`
- `POST /api/eval/conversations/{id}/messages` body `{ "text": "..." }` -> `{ "messages": [{ "text": "..." }] }`

### Curl examples (once implemented)

```bash
# Start conversation
curl -X POST "$BASE_URL/api/eval/conversations" \
  -H "Content-Type: application/json" \
  -d '{"awb":"<AWB>","tms_api_key":"<TMS_KEY>"}'

# Send message
curl -X POST "$BASE_URL/api/eval/conversations/<CONVERSATION_ID>/messages" \
  -H "Content-Type: application/json" \
  -d '{"text":"kal shaam"}'
```

## Feature Status (honest)

| Area | Status | Notes |
|---|---|---|
| Repo + plan + agent instructions | Done | `PLAN.md`, `AGENTS.md`, `.opencode/agents/*` |
| Layer 1 skeleton | Done | Next.js app, env check, DB migration, `/api/health`, Vercel deploy |
| TMS client/retry/limiter | Done (foundation) | `lib/tms` client + DB rate limiter + tests for 429/500/timeout/lost response |
| NDR sync/webhook | Done (pilot scope) | Bounded sync runtime + tenant ensure + cursor reset-on-end rule + header-auth `/api/tick` + webhook triggers bounded sync (body ignored) + tests |
| Agent core (rules/state/templates) | Not started | Layer 4 |
| Orchestrator/outbox/write-back | Not started | Layer 5 |
| Eval routes | Not started | Layer 6 |
| LLM fallback + masking | Not started | Layer 7 |
| Tick/reminders/opt-out | Not started | Layer 8 |
| Ops console | Not started | Layer 9 |
| Customer chat/demo/landing polish | Not started | Layer 10 |
| Eval harness/docs/CI final | In progress (docs started) | Layer 11 |

## Known Limits (current)

- No live NDR conversation flow yet (skeleton only).
- `/api/health` validates DB connectivity but full app behavior is not implemented.
- TMS/LLM/eval/cron secrets must be configured for next layers.
- Vercel free cron is daily; minute `/api/tick` needs external cron or Supabase `pg_cron`.

## AI Usage Log

See [`docs/ai-usage-log.md`](./docs/ai-usage-log.md).

## Safety / Non-Negotiables

- No PII (name/phone/address) to LLM or logs.
- Confirm before TMS outcome writes (STOP/opt-out is immediate).
- Idempotent writes only (same intent => same idempotency key).
- Rules first; model output is untrusted structured data.
- No false promises (refunds/discounts/free delivery/exact time).









