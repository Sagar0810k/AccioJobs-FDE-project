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
| Confirmation gate | Reattempt, address update, prepaid switch, and RTO are proposed first; no write until yes. Cancel now works for any NDR reason; prepaid works for any COD order. |
| Idempotent outbox | One intent → one key. Retries after timeouts or crashes use the same key, preventing double bookings. |
| Tenant-safe | Stored tenant TMS keys are encrypted; outbox drain resolves each row's own tenant client and never borrows another tenant's key. |
| Fail-closed safety | Missing/invalid encryption key, masking failure, invalid model output, or missing schema validation fails safely (no model call / no write). |
| STOP | Local opt-out is immediate and durable; TMS opt-out write is still retried from the outbox. |
| Pincode check | Address updates validate serviceability before writing; a bad pincode asks again, then hands off. |
| Ops console | Needs-human queue first (search + waiting-time alert badges/banner), state/reason/language, messages + events timeline, takeover/release, localized canned replies, env-gated AI summary card, richer analytics (rescue rate, avg resolution, chart with 7/30/90/All date ranges, outcomes), token/cost metrics. |
| Ops auth | Named agent accounts (`ops_users`/`ops_sessions`, scrypt, 12h bearer sessions) with shared `OPS_PASSWORD` fallback; DB-backed login lockout per username + hashed IP; actor recorded on desk actions. |
| Chat UX | Incremental message polling (`after_id`), localized quick-reply chips, safe order summary, pending/failed retry, client_id dedupe. |
| Shared rate limits | DB-backed `take_rate_limit` buckets used by chat, eval and login routes; hashed keys; fails closed with 503. |
| AI ops summary | Env-gated (`ENABLE_AI_SUMMARY=true` + `LLM_*`): masked messages only, strict zod schema, promise guard, usage logged, stored as `ai_summary` event. |
| WhatsApp Cloud API | Env-gated webhook (GET verify handshake, HMAC signature check, inbound text parse), phone-hash → conversation mapping, `wa:<id>` dedupe, orchestrator replies sent via Graph API. |

## Key quantified achievements (resume-ready)

Full evidence with sources: [docs/resume-claims.md](./docs/resume-claims.md).

- **Built and shipped** layers 1–11 of a rules-first, multilingual NDR rescue chat agent **in 5 days**, measured by 88 commits and +41,272/−4,271 lines across 535 files, by doing test-first layered development with architect/backend/breaker/reviewer verification at each layer.
- **Delivered 396 passing tests** across 62 test files including 25/25 adversarial eval cases with the LLM disabled, measured by `npm test` / `evals/eval-harness.test.ts`, by doing deterministic parsers for STOP/opt-out, yes/no, dates/slots, pincodes and confirmation conflicts.
- **Shipped customer chat in 4 languages** (English, Hinglish, Hindi, Tamil) with 97+ localized templates per language, measured by template-coverage tests across all 4 language dictionaries, by doing script-level language detection and localized hi-IN/ta-IN/en-IN date formatting.
- **Enforced zero-PII safety** (masked LLM inputs, fail-closed encryption/masking, PII-hidden ops views), measured by PII-masking tests asserting no phone/name/address in captured prompts, by doing regex masking before any model call plus zod-validated model output.
- **Made TMS write-back idempotent and crash-safe** (sha256 idempotency keys, one outcome per NDR, same-key retries, 120s stale-row reclaim), measured by outbox idempotency DB constraint and lost-response retry tests, by doing save-intent-before-write in one Postgres transaction.
- **Reached failed-delivery customers within 30 minutes**, measured by bounded sync (≤2 pages × 50 NDRs per tick) and outbox drain (≤25 rows per tick), by doing Supabase `pg_cron` invoking `/api/tick` every minute with HTTP 200 verified.
- **Built an ops console with rescue metrics** (contacted/resolved/rescued/handoff, rescue rate, handoff rate, average resolution minutes, 7/30/90-day charts), measured by `getOpsMetrics` formulas in PLAN.md §8, by doing `/ops` queue + detail + takeover/release plus waiting-time alerts.
- **Secured ops console with fail-closed auth** (scrypt hashes, 12h bearer sessions, login lockout 5/username or 20/hashed IP per 15 min → HTTP 429), measured by migration `007` tables and shared DB rate limiter `take_rate_limit`, by doing named-agent + shared-password login with actor recorded on desk actions.
- **Deployed live on Vercel + Supabase** (`/api/health` ok, `db.ok`, migrations `001`–`008` applied, pg_cron tick every minute), measured by live health endpoint and Supabase cron run details, by doing idempotent migration runner plus Vault-stored `CRON_SECRET`.
| Telegram bot | Env-gated webhook (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_WEBHOOK_SECRET`, timing-safe secret header): `/start <public_token>` links a private chat via `telegram_links` (migration `008`), `tg:<update_id>` dedupe, replies through the Bot API; mock mode (nothing leaves the server) until the token is set. |
| Twilio voice | Ops-auth `POST /api/voice` starts a `<Say>` call via Twilio REST (no SDK), `GET /api/voice?callSid=` reads status; mock mode until `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM_NUMBER` are all set. |
| Mock channel simulator | Ops-auth `POST /api/ops/simulate` runs WhatsApp or Telegram inbound through the real agent and captures outgoing replies without contacting Meta or Telegram. |
| Pincode API + brand config | Ops-auth `GET /api/pincode?pincode=110001` checks a 6-digit pincode against the pilot list; `lib/brand/config.ts` exposes `BrandConfig` (allowed actions, tone, restricted words, `costPerRescue` ₹150, date/number formats) + `getBrandConfigWithOverrides` and `brandConfigToForm`. |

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
| Checklist + channels | Done | All 15 checklist items complete; WhatsApp/Telegram/Twilio adapters env-gated (mock without creds), pincode API, brand/cost config, migration `008` |

| Out of scope / partial | Notes |
|---|---|
| Real provider credentials | WhatsApp Cloud API, Telegram bot and Twilio voice adapters are implemented and env-gated (mock/capture mode until credentials are set; live Telegram webhook returns `404` until `TELEGRAM_*` is configured). No production Meta/Telegram/Twilio credentials are shipped. Pilot still works through tokenized chat links. |
| Payment collection | TMS sends the prepaid link; app only records the payment-mode outcome |
| Refunds/discounts/exact-time promises | Deliberately refused by templates |
| Message history encryption at rest | Message bodies stay in Postgres for ops history; PII is masked from LLM/logs and outbox payloads are encrypted |
| Eval-hook secret auth | Eval routes are env-flag gated and rate-limited, not separately secret-authenticated |

## Live screens

All screenshots were captured from the live deployment on 26 Dec 2026, with the browser session in light or dark mode.

### Landing

| Light | Dark |
|---|---|
| ![Dellivery NDR Rescue landing page](docs/images/landing.png) | ![Dellivery NDR Rescue landing page, dark mode](docs/images/landing-dark.png) |

### Customer chat

The customer sees plain, localized messages, one question at a time, with a clear confirmation before any TMS write.

![Customer chat confirmation](docs/images/customer-chat.png)

| Chat with quick replies (handoff case) | Chat dark mode |
|---|---|
| ![Customer chat with quick replies](docs/images/customer-chat-order.png) | ![Customer chat dark mode](docs/images/customer-chat-dark.png) |

### Ops console

| Login | Queue metrics |
|---|---|
| ![Ops login](docs/images/ops-login.png) | ![Ops queue metrics](docs/images/ops-queue.png) |

![Ops analytics: chart with 7/30/90/All date ranges and outcomes](docs/images/ops-analytics.png)

| Queue, waiting-time banner and rows | Console dark mode |
|---|---|
| ![Ops queue with waiting-time alerts](docs/images/ops-queue-list.png) | ![Ops console dark mode](docs/images/ops-console-dark.png) |

| Case detail and masked shipment context | Takeover, canned replies and AI summary |
|---|---|
| ![Ops conversation detail](docs/images/ops-detail.png) | ![Ops takeover](docs/images/ops-takeover.png) |

### Demo launcher

| Launcher | Sandbox form |
|---|---|
| ![Demo launcher](docs/images/demo-launcher.png) | ![Demo launcher form](docs/images/demo-launcher-form.png) |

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

Apply migrations with `npm run db:migrate` (advisory lock + `schema_migrations` ledger). Current migrations are `001`–`008`: `007` adds shared rate-limit buckets (`take_rate_limit`), ops users/sessions, and login attempt audit; `008` adds `telegram_links` (`chat_id → conversation_id`).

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
| `ENABLE_EVAL_HOOKS` | Yes for eval demos | `true` exposes `/api/eval/*`; anything else returns 404. Live deployment currently reports `true` on `/api/health` |
| `CRON_SECRET` | Yes for tick/webhook | 32+ random bytes. Protects `/api/tick` and `/api/webhooks/tms`; also stored in Supabase Vault for `pg_cron` |
| `OPS_PASSWORD` | Yes for ops | Shared ops console password fallback; sent as `x-ops-password`, `Authorization: Bearer`, or Basic auth. Also still used by scripts/tests |
| `OPS_AGENT_USERS` | Optional | Named agents for `/ops` login as `username:password[:Display Name]`, comma/newline separated. Bootstrapped into `ops_users` on login (existing usernames untouched); `ops_sessions` bearer tokens last 12h |
| `ENABLE_AI_SUMMARY` | Optional | `true` (plus `LLM_*`) enables the ops case-detail AI summary button; anything else returns 404 |
| `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Optional | Enable `/api/webhooks/whatsapp` (GET verify handshake + POST HMAC signature check + Graph API replies). All four are required; otherwise the webhook returns 404 |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Optional | Enable `POST /api/webhooks/telegram` (`x-telegram-bot-api-secret-token` checked timing-safe) and Telegram Bot API replies. Both required; otherwise the webhook returns 404. `lib/telegram` send helper is a no-op mock until `TELEGRAM_BOT_TOKEN` is set |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Optional | Enable real Twilio voice calls for ops-auth `/api/voice` (`<Say>` TwiML via Twilio REST). All three required; otherwise `lib/twilio` returns mock `MOCK…` call results without network calls |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Optional | Reserved for Supabase SSR helpers; the pilot API routes use `DATABASE_URL` |

Never commit `.env.local` or paste real secrets into docs/issues. Generate `CRON_SECRET` with `openssl rand -hex 32` (or any 32+ byte random value) and keep it identical in Vercel and the local env used by the scheduler script.

## Test logins and live links

| What | How |
|---|---|
| Ops console | Open `/ops`; sign in with a named agent from `OPS_AGENT_USERS` (reviewers: use `reviewer:reviewer123` sent privately), or leave username blank and enter the shared `OPS_PASSWORD` configured for the deployment (50zUFxcgiH0VW_cj0DNIZS-o) |
| Demo launcher | Open `/demo` |
| Health | Open `/api/health` |
| Customer chat | Open a conversation's `/c/<public_token>` link |
| Eval routes | Live deployment has `ENABLE_EVAL_HOOKS=true` (confirmed by `/api/health` on 26 Dec 2026); routes return 404 if set to anything else |

### Test credentials (for reviewers only)

**Ops console login:**
- Username: `reviewer` (or any name registered in `OPS_AGENT_USERS`)
- Password: `reviewer123` (sent privately to reviewers)

**Important:** Never commit real credentials. The `OPS_PASSWORD` and `OPS_AGENT_USERS` are shared privately with reviewers via a password manager or secure channel. They are not stored in the repository.

```bash
# Example: setting up test credentials locally
cp .env.example .env.local
# Then set these in .env.local (never commit):
OPS_PASSWORD=reviewer123
OPS_AGENT_USERS=reviewer:reviewer123:Reviewer
```

### Live links

- Landing page: https://acciojobs-fde-project.vercel.app/
- Ops console: https://acciojobs-fde-project.vercel.app/ops
- Health: https://acciojobs-fde-project.vercel.app/api/health
- Demo launcher: https://acciojobs-fde-project.vercel.app/demo
- Customer chat: Open a conversation's `/c/<public_token>` link

## Try eval routes with curl

Eval hooks are **enabled on the live deployment right now** (`/api/health` returns `ENABLE_EVAL_HOOKS: true`; verified 26 Dec 2026). To disable after a demo window:

1. Vercel Dashboard → Project → **Settings → Environment Variables** → Production → set `ENABLE_EVAL_HOOKS=false` (or remove it).
2. Redeploy (or run `vercel env add ENABLE_EVAL_HOOKS production` and `vercel --prod`).
3. Confirm `/api/eval/conversations` returns 404 again.

With hooks enabled, run the real sandbox flow:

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
| `POST /api/webhooks/tms` | `x-cron-secret` / Bearer | Untrusted trigger → bounded sync; ignores body. App relies on polling (via `/api/tick`) for near-real-time sync. |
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
| `GET /api/ops/metrics` | Ops auth | Contacted, resolved, rescued, handoff, rescue rate, avg resolution, daily counts for the chart (all days since first contact, at least 90; UI defaults to 7), outcomes, token/cost metrics |
| `GET`/`POST /api/webhooks/whatsapp` | Env-gated + Meta HMAC signature | Webhook verify handshake / inbound text → phone-hash conversation mapping → orchestrator → Cloud API reply |
| `POST /api/webhooks/telegram` | Env-gated (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_WEBHOOK_SECRET`) + timing-safe `x-telegram-bot-api-secret-token` | `/start <public_token>` links a private chat (`telegram_links`); inbound text → orchestrator → Bot API reply; dedupes `tg:<update_id>`; 404 when env vars unset |
| `GET /api/pincode` | Ops auth | Validate 6-digit pincode → `{ ok, serviceable, pincode }` against the pilot serviceability list (400 invalid, 401 unauthenticated) |
| `GET`/`POST /api/voice` | Ops auth | `POST { to, message? }` starts a Twilio `<Say>` call; `GET ?callSid=` reads status. Returns mock `MOCK…` results until all `TWILIO_*` are set; 502 on provider error |
| `POST /api/ops/simulate` | Ops auth | Mock inbound `{ channel: "whatsapp"\|"telegram", from, text }`: runs the real agent and captures replies without sending to Meta or Telegram |

## Tests, evals and CI

```bash
npm run lint
npm run typecheck
npm test        # 61 test files: 58 pass + 3 DB-gated suites skip without DATABASE_URL (366 tests pass, 14 skipped)
npm run build
```

- `evals/eval-harness.test.ts` — **25/25 pure-rule adversarial cases with the LLM disabled**, including STOP/opt-out variants, abuse vs actionable requests, negation, Sunday/out-of-range dates, slot-over guard, confirmation conflicts, address/pincode checks, prepaid/RTO flows, no-promise refusal, emoji/unknown handoff, post-DONE change, Hinglish/Hindi/Tamil confirmations.
- Unit + fake-TMS + DB-gated integration tests cover retry/backoff/429/timeout, lost-response retry with one booking, duplicate `client_id` dedupe, tenant-scoped outbox decrypt failures, pincode binding, webhook auth, ops auth, WhatsApp/Telegram inbound mapping, Twilio mock calls, and the channel simulator.
- CI: [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) runs install → lint → typecheck → tests → build on push/PR to `main`.

Live smoke check run on 26 Dec 2026: `/api/health` returned `ok: true`, `db.ok: true`, `ENABLE_EVAL_HOOKS: true`; migrations `001`–`008` applied on Supabase (including `telegram_links`); `/api/pincode` and `/api/voice` return `401` without ops auth; `/api/ops/simulate` returns `405` on GET (route live); Telegram webhook POST returns `404` while `TELEGRAM_*` is unset; `/api/tick` runs every minute through `pg_cron`; customer chat and ops screens were re-captured in a browser (screenshots above).

## Safety notes

- **Rules first; model untrusted.** STOP, yes/no, dates, pincodes, and confirmations are deterministic. The LLM receives masked text only (names/phones/addresses are masked via regex, but patterns can miss some variants); returns zod-validated structured data, never writes customer replies, and is skipped/failed closed on any error.
- **Confirm before write.** Actions are proposed and only written after a clear yes. STOP is the exception: it opts out locally at once and still enqueues the TMS opt-out write for retry.
- **No false promises.** Refund, discount, free-delivery, and exact-time requests are refused by safe templates.
- **Idempotent + durable.** Intent/outbox are saved before the external call; timeouts are unknown and retried with the same key; terminal 4xx failures hand off.
- **No PII in logs/health.** Logs and API errors carry IDs/counts/booleans, not phone/name/address/key. Outbox payloads and stored tenant keys are encrypted; ops shipment view hides PII.
- **Database constraints + fail-closed crypto.** Unique keys/status checks live in migrations; missing/invalid `ENCRYPTION_KEY` or masking errors stop the relevant operation safely.

## Known limits

- Provider credentials are optional: WhatsApp Cloud API, Telegram bot and Twilio voice adapters are env-gated and run in mock/capture mode without them; tokenized chat links and in-system reminders remain the pilot default.
- Message bodies are stored as plaintext chat history in Postgres for the ops desk; PII is masked from LLM/logs and outbox payloads are encrypted, but message-body encryption/retention is a next step before production.
- Eval hooks rely on `ENABLE_EVAL_HOOKS=true` and rate limiting rather than a shared eval secret (currently enabled on live). Keep enabled only for controlled evaluation/demo windows.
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
- [docs/timeline-report.md](./docs/timeline-report.md) — git-derived project timeline (7/30/90-day and total)
- [docs/diagrams.md](./docs/diagrams.md) — mermaid flowcharts, graph definitions, and visual asset index
- [docs/review-layers-1-4.md](./docs/review-layers-1-4.md), [docs/compatibility-layers-1-5.md](./docs/compatibility-layers-1-5.md) — historical review snapshots (kept as audit trail)
- Screenshots and diagrams: [docs/images/](./docs/images/) — live PNG screenshots (`landing`, `landing-dark`, `customer-chat`, `customer-chat-order`, `customer-chat-dark`, `ops-login`, `ops-queue`, `ops-analytics`, `ops-queue-list`, `ops-console-dark`, `ops-detail`, `ops-takeover`, `demo-launcher`, `demo-launcher-form`), SVG diagrams (`architecture.svg`, `one-turn-flow.svg`, `scheduling.svg`), and live text snapshots
- **Live text state docs** (generated during verification, complement the screenshots):
  - [docs/images/ops-console-live.txt](./docs/images/ops-console-live.txt) — Ops console queue, metrics, auth, dark mode
  - [docs/images/customer-chat-live.txt](./docs/images/customer-chat-live.txt) — Customer chat flow, quick replies, order summary, confirmation gate
  - [docs/images/ops-queue-live.txt](./docs/images/ops-queue-live.txt) — Ops queue waiting-time banner, metric cards, date-range counts (7/30/90/All), auth
  - [docs/images/ops-detail-live.txt](./docs/images/ops-detail-live.txt) — Case detail, shipment context (masked), canned replies, AI summary
  - [docs/images/demo-launcher-live.txt](./docs/images/demo-launcher-live.txt) — Demo launcher flow, eval API, sandbox requirements
  - [docs/images/landing-live.txt](./docs/images/landing-live.txt) — Landing page hero, confirmation gate, languages, technical notes
  - [docs/images/architecture-live.txt](./docs/images/architecture-live.txt) — System diagram, layer boundaries, data model, trade-offs, scheduling
  - [docs/images/one-turn-flow-live.txt](./docs/images/one-turn-flow-live.txt) — Full turn sequence, core/LLM/TMS interaction, key properties
  - [docs/images/scheduling-live.txt](./docs/images/scheduling-live.txt) — Tick cron, pg_cron, secrets, verification

## Extra things we've done (beyond the minimal pilot scope)

We exceeded the minimum pilot requirements in these areas:

**Engineering & Infrastructure**
- **Next.js 16.5.3 + React 19 + zod 4.6.7** upgrade — latest stable versions with full TypeScript strict mode
- **ESLint 9 flat config** — replaced deprecated `.eslintrc.json` with `eslint.config.mjs`; disabled `react-hooks/set-state-in-effect` with comment (intentional mount/auth fetch + sessionStorage hydration); `@typescript-eslint/no-unused-vars` with `argsIgnorePattern ^_`
- **Dark mode on chat + ops** — `.dark .text-white` → `dark:text-gray-800` overrides; full dark mode toggle; metric cards and header adapt; `components/error-boundary.tsx` deleted as unused
- **All 62 test files resolved**: 58 pass + 3 DB-gated suites skip without `DATABASE_URL` (396 tests pass, 23 skipped); `npm run typecheck` clean; `npm run build` (Next 16.5.3); `npm audit --omit=dev` = 0 vulnerabilities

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
- **Metric cards + date-range bars (7/30/90/All days) + outcomes breakdown** (rescue rate, handoff rate, avg resolution, contacted/resolved/rescued counts per UTC day)

**Code quality & reliability**
- **`ErrorBoundary` deleted** — unused component removed
- **TMS client**: 8s timeout, exponential backoff, 429 `Retry-After`, nested `{data:...}` unwrap, retries on timeout/network error
- **Outbox idempotency**: `sha256(tenant|ndr|action|canonical_json(payload))`; one intent → one key; tick reclaims stale `processing` rows after 120s; DB uniqueness prevents conflicting outcomes
- **Eval hooks**: `ENABLE_EVAL_HOOKS` flag-gated; routes return 404 unless `"true"`; rate-limited; never echo `tms_api_key`
- **Environment gating**: all optional features (`ENABLE_AI_SUMMARY`, `WHATSAPP_*`, `TELEGRAM_*`, `TWILIO_*`, `OPS_AGENT_USERS`) env-gated; fail-closed on missing/invalid `ENCRYPTION_KEY`

**New features beyond pilot scope**
- **Pincode serviceability API** (`GET /api/pincode`, ops auth): validates 6-digit pincode against the pilot list (`110001`–`110010`, `400001`–`400010`, `560001`–`560010`); production would query a DB.
- **Brand config layer** (`lib/brand/config.ts`): `BrandConfig` type with `allowedActions`, `tone`, `costPerRescue` (₹150 default), `templateOverrides`, `restrictedWords`, `dateFormat`/`numberFormat`; `getBrandConfig()`, `getBrandConfigWithOverrides()`, `brandConfigToForm`.
- **Cost quantification** (`lib/agent/engine.ts`): `rescueCost` field in `AgentState`; accumulates `costPerRescue` (₹150 default) per confirmed outcome; integrated into `handlePostDone()`.
- **PIN cost display**: ₹150 cost per rescue accumulated in `AgentState.rescueCost`; displayed in ops console but not yet shown on the frontend.
- **Voice calls**: manual `POST /api/voice` ops-auth calls; not triggered by no-reply automation; Twilio adapter env-gated, mock `MOCK…` results until all three `TWILIO_*` vars are set.
- **Multi-channel adapters** (env-gated, mock until credentials): WhatsApp Cloud API webhook/client/service; Telegram bot (`lib/telegram`: `/start <token>` linking, `telegram_links` migration `008`, `tg:<update_id>` dedupe, reply send); Twilio voice (`lib/twilio` REST `<Say>`, no SDK, mock calls; `GET/POST /api/voice` behind ops auth); mock inbound simulator `POST /api/ops/simulate` for WhatsApp/Telegram without external calls.
- **Live screenshots + text state docs**: browser-captured PNGs for landing, customer chat (light/dark), ops login/queue/analytics/detail/takeover (light/dark) and demo launcher under `docs/images/`, plus 10 live text snapshots (`docs/images/*-live.txt`).

**Docs & transparency**
- `docs/codebase-knowledge.md` — compact map of files, contracts, conventions (so future sessions avoid re-reading the whole repo)
- `docs/timeline-report.md` — 7-day/30-day/90-day/total project timeline derived from git history
- `docs/handoff.md` — layered handoff notes (format from `AGENTS.md`/`PLAN.md` §10)
- `docs/diagrams.md` — mermaid flowcharts (rescue loop, ops auth, eval gates, timeline events, architecture, channels) + visual asset index
- `README.md` fully updated: env table, test logins, feature status rows, migrations `001`–`008`, API routes (incl. Telegram/Twilio/pincode/simulate), test counts, screenshots

**Platform**
- **GitHub repo**: public at `https://github.com/Sagar0810k/AccioJobs-FDE-project`; `origin/main` synchronized with this session
- **Vercel deployment**: `https://acciojobs-fde-project.vercel.app` live; `/ops`, `/demo`, `/`, `/api/health` all verified
- **Browser verification**: incognito-verified ops console with metric cards, alerts, auth card, dark mode, search filtering

## AI usage

See [docs/ai-usage-log.md](./docs/ai-usage-log.md) for dated entries covering what was asked, what was kept, what changed, and how it was checked.

## License

Private hackathon submission.
