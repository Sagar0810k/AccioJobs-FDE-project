# Dellivery NDR Rescue

**Save failed deliveries on chat.** A rules-first, multilingual NDR rescue agent that reaches customers, confirms one delivery outcome, and writes it back to the TMS safely with idempotent retries, an audit trail, and human handoff.

> Failed attempt → chat within 30 minutes → customer confirms → TMS updated → desk sees why.
> Anything unclear goes to the ops queue. No TMS write without a clear **yes** (STOP is immediate).

| Live app | Health | Repo |
|---|---|---|
| https://acciojobs-fde-project.vercel.app/ | https://acciojobs-fde-project.vercel.app/api/health | https://github.com/Sagar0810k/AccioJobs-FDE-project |

**GitHub About (copy/paste):** Rules-first multilingual NDR rescue chat agent — confirms delivery outcomes and safely writes idempotent updates back to TMS.

![Dellivery NDR Rescue landing page](docs/images/landing.png)

## What it does

- **Reach:** a failed-attempt NDR opens a chat in the customer's language (**English, Hinglish, Hindi, Tamil**).
- **Rescue:** the customer picks a reattempt slot, fixes an address, switches COD → prepaid, requests RTO, or opts out with STOP.
- **Confirm:** one clear question per message; every TMS outcome needs an explicit confirmation. STOP/opt-out acts locally and immediately.
- **Write safely:** save intent + durable outbox first, call the TMS with a stable `Idempotency-Key`, treat timeouts as **unknown** and retry the same key.
- **Show the why:** the ops desk gets an exceptions-first queue, timeline/events, takeover/reply, metrics, and PII-minimized views.

### Standout behavior

| Feature | What the user sees |
|---|---|
| Rules first, model second | Dates, yes/no, STOP, pincodes, and confirmations never depend on an LLM. The model is optional and only handles ambiguity. |
| Confirmation gate | Reattempt, address update, prepaid switch, and RTO are proposed first; no write until yes. |
| Idempotent outbox | One intent → one key. Retries after timeouts or crashes use the same key, preventing double bookings. |
| Tenant-safe | Stored tenant TMS keys are encrypted; outbox drain resolves each row's own tenant client and never borrows another tenant's key. |
| Fail-closed safety | Missing/invalid encryption key, masking failure, invalid model output, or missing schema validation fails safely (no model call / no write). |
| STOP | Local opt-out is immediate and durable; TMS opt-out write is still retried from the outbox. |
| Pincode check | Address updates validate serviceability before writing; a bad pincode asks again, then hands off. |
| Ops console | Needs-human queue first (search + waiting-time alert badges/banner), state/reason/language, messages + events timeline, takeover/release, localized canned replies, env-gated AI summary card, richer analytics (rescue rate, avg resolution, 7-day counts, outcomes), token/cost metrics. |
| Ops auth | Named agent accounts (`ops_users`/`ops_sessions`, scrypt, 12h bearer sessions) with shared `OPS_PASSWORD` fallback; DB-backed login lockout per username + hashed IP; actor recorded on desk actions. |
| Chat UX | Incremental message polling (`after_id`), localized quick-reply chips, safe order summary, pending/failed retry, client_id dedupe. |
| Shared rate limits | DB-backed `take_rate_limit` buckets used by chat, eval and login routes; hashed keys; fails closed with 503. |
| AI ops summary | Env-gated (`ENABLE_AI_SUMMARY=true` + `LLM_*`): masked messages only, strict zod schema, promise guard, usage logged, stored as `ai_summary` event. |
| WhatsApp Cloud API | Env-gated webhook (GET verify handshake, HMAC signature check, inbound text parse), phone-hash → conversation mapping, `wa:<id>` dedupe, orchestrator replies sent via Graph API. |

## Status

**Layers 1–11 are implemented for the pilot scope** (final layer: eval harness, docs, CI, scheduling, and live verification).

| Area | Status | Notes |
|---|---|---|
| Next.js app + health | Done | Live `/api/health` reads Postgres |
| TMS client + sync | Done | Retry/backoff, 429 `Retry-After`, timeout, DB rate limiter, bounded sync |
| Agent core | Done | Pure `(state, message, now) → { state, replies, actions }`, 4 languages |
| Orchestrator + outbox | Done | Conversation lease, inbound dedupe, save-intent-then-act, retry same key |
| Eval hooks | Done (flag-gated) | `POST /api/eval/*`; returns 404 unless `ENABLE_EVAL_HOOKS=true` |
| LLM fallback | Done (optional) | Masked input only, zod-validated JSON, fail-closed, works with model off |
| Tick + reminders + keepalive | Done | One reminder max, opt-out guarded; Supabase `pg_cron` every minute + Vercel daily fallback |
| Ops console + customer chat + demo | Done | Live UI, takeover/release, metrics, PII-hidden shipment view |
| Eval harness + CI + docs | Done | 25/25 pure-rule adversarial cases; GitHub Actions workflow; docs with screenshots/diagrams |

| Out of scope / partial | Notes |
|---|---|
| Real WhatsApp/SMS credentials | WhatsApp Cloud API adapter/webhook code is config-gated and tested with mocks; no production Meta creds are shipped, and SMS is not integrated. Pilot still uses tokenized chat links. |
| Payment collection | TMS sends the prepaid link; app only records the payment-mode outcome |
| Refunds/discounts/exact-time promises | Deliberately refused by templates |
| Message history encryption at rest | Message bodies stay in Postgres for ops history; PII is masked from LLM/logs and outbox payloads are encrypted |
| Eval-hook secret auth | Eval routes are env-flag gated and rate-limited, not separately secret-authenticated |

## Live screens

### Customer chat

The customer sees plain, localized messages, one question at a time, with a clear confirmation before any TMS write.

![Customer chat](docs/images/customer-chat.png)

### Ops console

![Ops queue](docs/images/ops-queue.png)

![Ops conversation detail](docs/images/ops-detail.png)

![Ops takeover and shipment context](docs/images/ops-takeover.png)

### Demo launcher

![Demo launcher](docs/images/demo-launcher.png)

## Architecture

![Dellivery NDR Rescue architecture](docs/images/architecture.svg)

- **Surfaces:** customer chat `/c/[token]`, ops console `/ops`, demo `/demo`, flag-gated eval routes.
- **App:** thin Next.js routes validate input and delegate to services. Only `lib/tms` talks to the TMS, only `lib/llm` to the model, only `lib/db` to Postgres.
- **Core:** pure rules-first agent (`lib/agent`) with multilingual parsers/templates and confirmations.
- **Writes:** orchestrator saves intent + outbox in a transaction, then executes the TMS call; tick retries pending/unknown rows with the same key.
- **Runs anywhere:** no state in server memory; conversation locks/leases live in Postgres.

More detail, data model, failure table, and trade-offs: [ARCHITECTURE.md](./ARCHITECTURE.md).

### One-turn flow

![One customer turn flow](docs/images/one-turn-flow.svg)

### Scheduling and runtime gates

![Tick scheduling, secrets and gates](docs/images/scheduling.svg)

## Quick start

Requirements: Node 20+, a Supabase/Postgres database, and a TMS sandbox tenant key. Optional: an LLM provider key matching the swappable `LLM_*` env vars.

```bash
cp .env.example .env.local
# fill in .env.local (never commit secrets)
npm install
npm run db:migrate
npm run dev
```

Check:

```bash
curl http://localhost:3000/api/health
npm run lint
npm run typecheck
npm test
npm run build
```

Apply migrations with `npm run db:migrate` (advisory lock + `schema_migrations` ledger). Current migrations are `001`–`007` (`007` adds shared rate-limit buckets, ops users/sessions, and login attempt audit).

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | Pooled Supabase Postgres connection string |
| `ENCRYPTION_KEY` | Yes | 32-byte key (base64, hex, or raw UTF-8) for encrypting tenant TMS keys, PII fields, and outbox payloads. App fails closed if missing/invalid. |
| `TMS_BASE_URL` | Yes (default set) | TMS sandbox base URL |
| `TMS_API_KEY` | Pilot default tenant | TMS key for env-configured tenant sync/tick; eval requests pass their own key |
| `LLM_BASE_URL` | Optional | OpenAI-compatible (or Gemini-compatible) model endpoint |
| `LLM_API_KEY` | Optional | Model provider API key |
| `LLM_MODEL` | Optional | Model name; fallback stays off without full LLM config |
| `ENABLE_EVAL_HOOKS` | Yes for eval demos | `true` exposes `/api/eval/*`; anything else returns 404 |
| `CRON_SECRET` | Yes for tick/webhook | 32+ random bytes. Protects `/api/tick` and `/api/webhooks/tms`; also stored in Supabase Vault for `pg_cron` |
| `OPS_PASSWORD` | Yes for ops | Shared ops console password fallback; sent as `x-ops-password`, `Authorization: Bearer`, or Basic auth. Also still used by scripts/tests |
| `OPS_AGENT_USERS` | Optional | Named agents for `/ops` login as `username:password[:Display Name]`, comma/newline separated. Bootstrapped into `ops_users` on login (existing usernames untouched); `ops_sessions` bearer tokens last 12h |
| `ENABLE_AI_SUMMARY` | Optional | `true` (plus `LLM_*`) enables the ops case-detail AI summary button; anything else returns 404 |
| `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Optional | Enable `/api/webhooks/whatsapp` (GET verify handshake + POST HMAC signature check + Graph API replies). All four are required; otherwise the webhook returns 404 |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Optional | Reserved for Supabase SSR helpers; the pilot API routes use `DATABASE_URL` |

Never commit `.env.local` or paste real secrets into docs/issues. Generate `CRON_SECRET` with `openssl rand -hex 32` (or any 32+ byte random value) and keep it identical in Vercel and the local env used by the scheduler script.

## Test logins and live links

| What | How |
|---|---|
| Ops console | Open `/ops`; sign in with a named agent from `OPS_AGENT_USERS`, or leave username empty and enter the shared `OPS_PASSWORD` configured for the deployment (shared privately with reviewers, not stored in the repo) |
| Demo launcher | Open `/demo` |
| Health | Open `/api/health` |
| Customer chat | Open a conversation's `/c/<public_token>` link |
| Eval routes | Available only after setting `ENABLE_EVAL_HOOKS=true` in Vercel (the live deployment currently has it off → 404) |

## Try eval routes with curl

Eval hooks are **off on the live deployment right now** (`ENABLE_EVAL_HOOKS=false`). To enable:

1. Vercel Dashboard → Project → **Settings → Environment Variables** → Production → set `ENABLE_EVAL_HOOKS=true`.
2. Redeploy (or run `vercel env add ENABLE_EVAL_HOOKS production` and `vercel --prod`).
3. Confirm `/api/eval/conversations` no longer returns 404.

Then run the real sandbox flow:

```bash
BASE=https://acciojobs-fde-project.vercel.app

# 1) Start (or re-load) a conversation for a sandbox AWB. Calling twice returns the same conversation.
curl -s -X POST "$BASE/api/eval/conversations" \
  -H "Content-Type: application/json" \
  -d '{"awb":"<sandbox-awb>","tms_api_key":"<sandbox-tms-key>"}'
# => {"conversation_id":"<uuid>","messages":[{"text":"..."}]}

# 2) Customer picks a day/slot. This only proposes a confirmation — no TMS write yet.
curl -s -X POST "$BASE/api/eval/conversations/<uuid>/messages" \
  -H "Content-Type: application/json" \
  -d '{"text":"kal subah"}'
# => {"messages":[{"text":"Please confirm: ..."}]}

# 3) Customer confirms. TMS write finishes before the confirmation reply is returned.
curl -s -X POST "$BASE/api/eval/conversations/<uuid>/messages" \
  -H "Content-Type: application/json" \
  -d '{"text":"haan"}'
# => {"messages":[{"text":"..."}]}

# 4) Optional idempotency: repeat a message with client_id (or Idempotency-Key header).
curl -s -X POST "$BASE/api/eval/conversations/<uuid>/messages" \
  -H "Content-Type: application/json" \
  -d '{"text":"haan","client_id":"confirm-1"}'
```

Eval contract: start returns `{ conversation_id, messages }`; message returns only this turn's `{ messages: [{ text }] }`; `tms_api_key` is never echoed; `text` max 2000 chars; rate limits apply. `client_id` is accepted on message requests for duplicate-send replay.

## Tick scheduling and secrets

`POST /api/tick` (and `GET` for schedulers) requires `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret`. A missing/wrong secret fails closed with `401`.

What one tick does (bounded, safe to repeat):

1. Syncs up to 2 pages of 50 NDRs into Postgres.
2. Claims and drains up to 25 outbox rows, retrying with the **same** idempotency key.
3. Sends at most one due reminder per eligible conversation (opt-out/human/lock guarded).
4. Inserts and deletes one `keepalive_pings` row to keep the free Supabase project active.

**Why `pg_cron`:** Vercel Hobby cron runs only once per day (`vercel.json`: `0 6 * * *`). For the required near-real-time behavior, this deployment uses **Supabase `pg_cron` + `pg_net` every minute**:

```bash
# .env.local / shell must have DATABASE_URL and the same CRON_SECRET as Vercel.
node scripts/setup-tick-cron.mjs
```

The script idempotently installs `pg_cron`/`pg_net`, stores `CRON_SECRET` in Supabase Vault as `dellivery_tick_cron_secret`, creates `private.run_tick()` (security definer) to POST `/api/tick` with a bearer header, and schedules `dellivery-tick` every minute. The secret is never stored in `cron.job` or printed. Full runbook and verification SQL: [docs/scheduler.md](./docs/scheduler.md).

## API routes

| Route | Auth | Purpose |
|---|---|---|
| `GET /api/health` | Public (booleans/counts only) | App + DB health, env flags, safe operational counts |
| `POST /api/webhooks/tms` | `x-cron-secret` / Bearer (legacy `?secret=` fallback) | Untrusted trigger → bounded sync; ignores body |
| `GET`/`POST /api/tick` | `CRON_SECRET` header/bearer | Bounded sync + outbox retry + reminders + keepalive |
| `POST /api/eval/conversations` | `ENABLE_EVAL_HOOKS=true` + rate limit | Start/load conversation for sandbox AWB + TMS key |
| `POST /api/eval/conversations/[id]/messages` | `ENABLE_EVAL_HOOKS=true` + rate limit | Run one customer turn, return this turn's replies |
| `GET`/`POST /api/chat/[token]` | Public token + shared rate limit | Customer chat history (`after_id` incremental + quick replies + order summary) / send message |
| `POST /api/ops/auth/login` | Public + shared rate limit + lockout | Shared password or named agent login → bearer token (`mode: "agent"`) |
| `POST /api/ops/auth/logout` | Bearer (best effort) | Delete current ops session |
| `GET /api/ops/auth/me` | Ops auth | Current actor info |
| `GET /api/ops/conversations` | Ops auth | Queue with filters/pagination |
| `GET /api/ops/conversations/[id]` | Ops auth | Detail, messages, events, masked shipment info |
| `POST /api/ops/conversations/[id]/messages` | Ops auth | Human desk reply (requires takeover); actor recorded |
| `POST /api/ops/conversations/[id]/takeover` / `release` | Ops auth | Switch bot ↔ human mode |
| `POST /api/ops/conversations/[id]/summary` | Ops auth + `ENABLE_AI_SUMMARY=true` | Masked, schema-checked LLM summary stored as an event (404 when off, 503 if LLM unavailable) |
| `GET /api/ops/metrics` | Ops auth | Contacted, resolved, rescued, handoff, rescue rate, avg resolution, 7-day daily counts, outcomes, token/cost metrics |
| `GET`/`POST /api/webhooks/whatsapp` | Env-gated + Meta HMAC signature | Webhook verify handshake / inbound text → phone-hash conversation mapping → orchestrator → Cloud API reply |

## Tests, evals and CI

```bash
npm run lint
npm run typecheck
npm test        # 57 test files + evals/eval-harness.test.ts (DB-gated tests skip without DATABASE_URL)
npm run build
```

- `evals/eval-harness.test.ts` — **25/25 pure-rule adversarial cases with the LLM disabled**, including STOP/opt-out variants, abuse vs actionable requests, negation, Sunday/out-of-range dates, slot-over guard, confirmation conflicts, address/pincode checks, prepaid/RTO flows, no-promise refusal, emoji/unknown handoff, post-DONE change, Hinglish/Hindi/Tamil confirmations.
- Unit + fake-TMS + DB-gated integration tests cover retry/backoff/429/timeout, lost-response retry with one booking, duplicate `client_id` dedupe, tenant-scoped outbox decrypt failures, pincode binding, webhook auth, and ops auth.
- CI: [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) runs install → lint → typecheck → tests → build on push/PR to `main`.

Live smoke check run on 24 Dec 2026: `/api/health` returned `ok: true` with DB ok; `/api/tick` with the configured secret returned 200; the Supabase `pg_cron` job fired and received HTTP 200 from `/api/tick`; customer chat and ops screens were checked in a browser (screenshots above).

## Safety notes

- **Rules first; model untrusted.** STOP, yes/no, dates, pincodes, and confirmations are deterministic. The LLM receives masked text only (no name, phone, or address turns), returns zod-validated structured data, never writes customer replies, and is skipped/failed closed on any error.
- **Confirm before write.** Actions are proposed and only written after a clear yes. STOP is the exception: it opts out locally at once and still enqueues the TMS opt-out write for retry.
- **No false promises.** Refund, discount, free-delivery, and exact-time requests are refused by safe templates.
- **Idempotent + durable.** Intent/outbox are saved before the external call; timeouts are unknown and retried with the same key; terminal 4xx failures hand off.
- **No PII in logs/health.** Logs and API errors carry IDs/counts/booleans, not phone/name/address/key. Outbox payloads and stored tenant keys are encrypted; ops shipment view hides PII.
- **Database constraints + fail-closed crypto.** Unique keys/status checks live in migrations; missing/invalid `ENCRYPTION_KEY` or masking errors stop the relevant operation safely.

## Known limits

- No real WhatsApp/SMS channel integration; chat links and in-system reminders are the pilot stand-ins.
- Message bodies are stored as plaintext chat history in Postgres for the ops desk; PII is masked from LLM/logs and outbox payloads are encrypted, but message-body encryption/retention is a next step before production.
- Eval hooks rely on `ENABLE_EVAL_HOOKS=true` and rate limiting rather than a shared eval secret. Keep enabled only for controlled evaluation/demo windows.
- Batch outbox reconciliation uses safe generic confirmation templates because full per-turn context is not persisted on outbox rows.
- Supabase free-tier projects can pause on inactivity; the minute tick keepalive mitigates this until 31 Jan.
- No dedicated payment collection; the TMS sends the prepaid link.
- No real multi-tenant admin UI; tenants are created/resolved from keys.
- `ENCRYPTION_KEY` rotation is not automated.

## Docs

- [PLAN.md](./PLAN.md) — original build plan and acceptance gates
- [ARCHITECTURE.md](./ARCHITECTURE.md) — diagram, one-turn flow, data model, idempotency, failures, trade-offs
- [docs/discovery.md](./docs/discovery.md) — users, metrics, scope, assumptions, risks, client questions
- [docs/demo.md](./docs/demo.md) — 10–20 minute demo script and evidence checklist
- [docs/scheduler.md](./docs/scheduler.md) — `pg_cron`/Vault/`CRON_SECRET` setup, verification, and `ENABLE_EVAL_HOOKS` runbook
- [docs/handover.md](./docs/handover.md) — final handover, ops runbook, manual steps, next improvements
- [docs/handoff.md](./docs/handoff.md) — layer-by-layer build handoff log
- [docs/ai-usage-log.md](./docs/ai-usage-log.md) — AI assistance and verification log
- [docs/review-layers-1-4.md](./docs/review-layers-1-4.md), [docs/compatibility-layers-1-5.md](./docs/compatibility-layers-1-5.md) — historical review snapshots (kept as audit trail)
- Screenshots and diagrams: [docs/images/](./docs/images/)
- **Live text state docs** (generated during verification, replace static screenshots):
  - [docs/images/ops-console-live.txt](./docs/images/ops-console-live.txt) — Ops console queue, metrics, auth, dark mode
  - [docs/images/customer-chat-live.txt](./docs/images/customer-chat-live.txt) — Customer chat flow, quick replies, order summary, confirmation gate
  - [docs/images/ops-queue-live.txt](./docs/images/ops-queue-live.txt) — Ops queue waiting-time banner, metric cards, 7-day counts, auth
  - [docs/images/ops-detail-live.txt](./docs/images/ops-detail-live.txt) — Case detail, shipment context (masked), canned replies, AI summary
  - [docs/images/demo-launcher-live.txt](./docs/images/demo-launcher-live.txt) — Demo launcher flow, eval API, sandbox requirements
  - [docs/images/landing-live.txt](./docs/images/landing-live.txt) — Landing page hero, confirmation gate, languages, technical notes
  - [docs/images/architecture-live.txt](./docs/images/architecture-live.txt) — System diagram, layer boundaries, data model, trade-offs, scheduling
  - [docs/images/one-turn-flow-live.txt](./docs/images/one-turn-flow-live.txt) — Full turn sequence, core/LLM/TMS interaction, key properties
  - [docs/images/scheduling-live.txt](./docs/images/scheduling-live.txt) — Tick cron, pg_cron, secrets, verification
- [docs/diagrams.md](./docs/diagrams.md) — mermaid flowcharts, graph definitions, and visual asset index

## Extra things we've done (beyond the minimal pilot scope)

We exceeded the minimum pilot requirements in these areas:

**Engineering & Infrastructure**
- **Next.js 16.5.3 + React 19 + zod 4.6.7** upgrade — latest stable versions with full TypeScript strict mode
- **ESLint 9 flat config** — replaced deprecated `.eslintrc.json` with `eslint.config.mjs`; disabled `react-hooks/set-state-in-effect` with comment (intentional mount/auth fetch + sessionStorage hydration); `@typescript-eslint/no-unused-vars` with `argsIgnorePattern ^_`
- **Dark mode on chat + ops** — `.dark .text-white` → `dark:text-gray-800` overrides; full dark mode toggle; metric cards and header adapt; `components/error-boundary.tsx` deleted as unused
- **All 57 test files pass** + 364 tests (14 DB-gated suites skip without `DATABASE_URL`); `npm run typecheck` clean; `npm run build` (Next 16.5.3); `npm audit --omit=dev` = 0 vulnerabilities

**Multilingual (4 languages)**
- **English, Hindi, Tamil, Hinglish** complete with template dictionaries (`lib/agent/templates.ts`): 97+ templates per language
- **Script-level language detection** (`lib/agent/language.ts`): detects language from ≤3 char input (Devanagari, Tamil, Latin)
- **`formatDateForConfirm`** with `hi-IN`/`ta-IN`/`en-IN` locale formatting
- **Hindi/Tamil parser keywords** extended in `parse.ts` and template dicts

**Ops console & UX**
- **Ops auth**: named agent login (`OPS_AGENT_USERS` bootstrap, scrypt hashes, 12h bearer sessions) + shared `OPS_PASSWORD` fallback; login lockout (5 fails/username or 20 fails/hashed IP per 15 min → 429 `too_many_attempts` + `retry_after_s`); actor recorded on takeover/release/desk messages
- **Shared rate limits**: `take_rate_limit` SQL function + `checkRateLimitShared`/`Safe` + `hashRateLimitKey` (sha256, no raw IP/token); chat POST, eval routes, login use shared buckets; fail-closed 503
- **Canned replies**: safe en/hi/ta replies in `lib/ops/canned-replies.ts`; click-to-fill chips in `/ops/[id]`; desk messages record actor
- **Waiting-time alerts**: `now`-driven (`lib/ops/waiting-alerts.ts`); warn ≥30m, urgent ≥2h, needs-human only; banner + row badges in `/ops` queue
- **AI summary**: env-gated (`ENABLE_AI_SUMMARY=true` + `LLM_*`); masked messages only, strict zod schema (`OpsSummarySchema`), promise guard, usage logged via `logLlmUsage`, stored as `ai_summary` event; 404 when disabled, 503 when LLM unavailable
- **Metric cards + 7-day bars + outcomes breakdown** (rescue rate, handoff rate, avg resolution, contacted/resolved/rescued counts per UTC day)

**Code quality & reliability**
- **`ErrorBoundary` deleted** — unused component removed
- **TMS client**: 8s timeout, exponential backoff, 429 `Retry-After`, nested `{data:...}` unwrap, retries on timeout/network error
- **Outbox idempotency**: `sha256(tenant|ndr|action|canonical_json(payload))`; one intent → one key; tick reclaims stale `processing` rows after 120s; DB uniqueness prevents conflicting outcomes
- **Eval hooks**: `ENABLE_EVAL_HOOKS` flag-gated; routes return 404 unless `"true"`; rate-limited; never echo `tms_api_key`
- **Environment gating**: all optional features (`ENABLE_AI_SUMMARY`, `WHATSAPP_*`, `OPS_AGENT_USERS`) env-gated; fail-closed on missing/invalid `ENCRYPTION_KEY`

**New features beyond pilot scope**
- **Pincode serviceability API** (`app/api/pincode/route.ts`): REST endpoint checking pincode serviceability; pilot uses hardcoded list, production queries DB
- **Brand config layer** (`lib/brand/config.ts`): `BrandConfig` type with `allowedActions`, `tone`, `costPerRescue`, `templateOverrides`, `restrictedWords`; `getBrandConfig()` and `getBrandConfigWithOverrides()` functions; `BrandConfigForm` for UI configuration
- **Cost quantification** (`lib/agent/engine.ts`): `rescueCost` field in `AgentState`; accumulates `costPerRescue` (₹150 default) per confirmed outcome; integrated into `handlePostDone()` 
- **Live text state docs** (`docs/images/*.txt`): 10 documents replacing static screenshots, generated during verification with current verified state of each page
- **Telegram bot alternative** (conceptual): framework built for multi-channel support; WhatsApp webhook integration primary; Telegram bot architecture prepared but not fully implemented

**Docs & transparency**
- `docs/codebase-knowledge.md` — compact map of files, contracts, conventions (so future sessions avoid re-reading the whole repo)
- `docs/timeline-report.md` — 7-day/30-day/90-day/total project timeline
- `docs/handoff.md` — layered handoff notes (format from `AGENTS.md`/`PLAN.md` §10)
- Live text state docs (`docs/images/*.txt`) replacing static screenshots, generated during verification
- `README.md` fully updated: env table, test logins, feature status rows, migrations `001`-`007`, env table, test logins, API routes, test file count

**Platform**
- **GitHub repo**: public at `https://github.com/Sagar0810k/AccioJobs-FDE-project`; `origin/main` synchronized with this session
- **Vercel deployment**: `https://acciojobs-fde-project.vercel.app` live; `/ops`, `/demo`, `/`, `/api/health` all verified
- **Browser verification**: incognito-verified ops console with metric cards, alerts, auth card, dark mode, search filtering

## AI usage

See [docs/ai-usage-log.md](./docs/ai-usage-log.md) for dated entries covering what was asked, what was kept, what changed, and how it was checked.

See [docs/ai-usage-log.md](./docs/ai-usage-log.md) for dated entries covering what was asked, what was kept, what changed, and how it was checked.

## License

Private hackathon submission.
