# Handover

## What this is

**Dellivery NDR Rescue** (AccioJobs FDE Round 2) — a rules-first, multilingual NDR rescue chat agent that reaches customers after a failed delivery, confirms one outcome, and writes it back to the TMS safely with idempotent retries, an audit timeline, and an ops desk takeover flow.

- **Live app:** https://acciojobs-fde-project.vercel.app/
- **Health:** https://acciojobs-fde-project.vercel.app/api/health
- **Repo:** https://github.com/Sagar0810k/AccioJobs-FDE-project
- **Plan:** [PLAN.md](../PLAN.md)
- **Architecture:** [ARCHITECTURE.md](../ARCHITECTURE.md)
- **Demo script:** [docs/demo.md](./demo.md)
- **Scheduler runbook:** [docs/scheduler.md](./scheduler.md)
- **AI usage log:** [docs/ai-usage-log.md](./ai-usage-log.md)

## Status (26 Dec 2026)

**Layers 1–11 and all 15 checklist follow-ups are implemented for the pilot scope.** Verified locally with lint, tests, and production build; live app and `/api/health` verified (`ENABLE_EVAL_HOOKS: true`, `db.ok: true`); `/api/tick` runs every minute via Supabase `pg_cron` (HTTP 200); migrations `001`–`008` applied on the live database; live screenshots re-captured in light/dark.

| Area | State |
|---|---|
| Next.js app, Tailwind, Postgres schema/migrations, health | Done (migrations `001`–`008`) |
| TMS client (retries, 429 `Retry-After`, timeout, idempotency, DB limiter) | Done |
| NDR sync + webhook trigger + bounded tick | Done |
| Pure multilingual agent core (`en`, `hinglish`, `hi`, `ta`) + payment/date handling | Done |
| Orchestrator, conversation lock, `client_id` dedupe, outbox, timeline | Done |
| Eval hooks (`/api/eval/*`) | Done; live `ENABLE_EVAL_HOOKS=true` (verified 26 Dec 2026) |
| Masked LLM fallback + schema + usage logging | Done; optional, works with model off |
| Reminders, opt-out, keepalive | Done |
| Ops console (queue, metrics, detail, takeover/reply/release, canned replies, waiting alerts, AI summary) | Done |
| Ops auth (named agents, scrypt, 12h sessions, lockout) + shared DB rate limits | Done (migration `007`) |
| Customer chat (incremental polling, quick replies, order summary, dark mode) + demo launcher + landing | Done |
| WhatsApp Cloud API, Telegram bot, Twilio voice, mock simulator, pincode API, brand config/cost | Done (env-gated; mock until credentials; migration `008`) |
| Layer 11: 25-case eval harness, CI, docs + screenshots/diagrams, scheduler setup | Done |

### Post-checklist additions (25–26 Dec 2026)

- All 15 follow-up items completed: payment question answers, allowed-date explanations, Hindi/Tamil date formatting, post-DONE reschedule with `reattempt_change`, migration `007` (`rate_limit_buckets`/`take_rate_limit`, `ops_users`, `ops_sessions`, `ops_login_attempts`), named-agent login + lockout, shared DB rate limits, incremental chat polling (`after_id`) + quick replies + order summary, canned replies, waiting-time alerts, env-gated masked AI summary, richer metrics/analytics, WhatsApp Cloud API adapter, Next 16.5.3/React 19/zod 4.6.7/ESLint 9 flat config, dark-mode fixes.
- Telegram bot (`lib/telegram`), Twilio voice (`lib/twilio`, REST `<Say>`, mock until creds), mock inbound simulator `POST /api/ops/simulate`, ops-auth pincode API (`GET /api/pincode`), brand config/cost cleanup; migration `008` (`telegram_links`) applied live.
- Live screenshots re-captured (light/dark) and docs/diagrams refreshed (`README.md`, `ARCHITECTURE.md`, `docs/demo.md`, `docs/diagrams.md`, `docs/codebase-knowledge.md`, `docs/timeline-report.md`, `docs/handoff.md`, `docs/ai-usage-log.md`).

### Layer 11 additions in this pass

- Added `evals/eval-harness.test.ts` (25 pure-rule adversarial cases, LLM disabled) and removed the stale broken test file.
- Fixed `clean()` trimming in `lib/agent/address.ts` so parsed address fields match expected cleaned values (caught by case 12).
- Added `.github/workflows/ci.yml` (npm ci → lint → typecheck → test → build).
- Added `scripts/setup-tick-cron.mjs` and configured **Supabase `pg_cron` + `pg_net` + Vault** for `/api/tick` every minute; verified runs and HTTP 200.
- Replaced stale landing copy with current pilot scope/safety copy; added `app/icon.svg`; corrected `/demo` copy about the eval start response.
- Repaired corrupted markdown docs and added diagrams/screenshots under `docs/images/`; added `docs/scheduler.md`.

## What was built (pilot scope)

- **Reach / language:** opening messages and templates for 5 NDR reasons across English, Hinglish, Hindi, and Tamil.
- **Rules-first agent:** deterministic STOP/opt-out, yes/no, dates/slots (IST, today..+3 days, no Sundays, slot-over guard), negation, address/pincode extraction, serviceability gating, confirmation gates, conflict re-confirm, abuse vs actionable requests, no-promise refusal, post-DONE handoff. Core is pure: `(state, message, now) -> { state, replies, actions }`.
- **Safe write-back:** save state + intent + outbox before TMS; deterministic idempotency key; timeout = unknown and retried with same key; terminal 4xx = failed + handoff; stale `processing` rows reclaimed; conflicting outcomes for same NDR/kind handed off; tenant-scoped TMS client resolution (never borrow another tenant's key).
- **Safety:** encrypted tenant keys/PII/outbox payloads; fail-closed on missing/invalid `ENCRYPTION_KEY`, masking failure, or invalid model output; no PII/secrets in logs/health; hidden phone/address in ops; STOP local-first + opt-out table scoped by tenant + phone hash; rate limits.
- **Ops:** exceptions-first queue with filters/search; metrics (contacted/resolved/rescued/handoff/tokens/cost); conversation detail with messages, event timeline, masked shipment view, takeover/reply/release.
- **Scheduling:** Supabase `pg_cron` every minute using a Vault secret and `pg_net` → `/api/tick`; Vercel daily cron fallback; keepalive insert+delete.

## How to run / check

```bash
cp .env.example .env.local   # fill env values; never commit
npm install
npm run db:migrate
npm run dev
```

With `DATABASE_URL` configured, migrations `001`–`008` apply through `scripts/migrate.mjs` (advisory lock + `schema_migrations` ledger). `008_telegram_links.sql` adds the Telegram chat → conversation link table (applied on live 26 Dec 2026).

Verification commands:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

- `evals/eval-harness.test.ts`: 25/25 pass (LLM disabled).
- DB-gated tests (orchestrator/repo/outbox integration) print as skipped when `DATABASE_URL` is absent; run them with DB env for full integration coverage.

## Environment

See README for the full table. Key values:

- **Required:** `DATABASE_URL`, `ENCRYPTION_KEY`, `OPS_PASSWORD`, `CRON_SECRET` (for tick/webhook), `TMS_BASE_URL`, `TMS_API_KEY` (pilot default tenant sync/tick).
- **Eval demo:** `ENABLE_EVAL_HOOKS=true` (live currently `true`).
- **Optional LLM fallback + AI summary:** `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`; `ENABLE_AI_SUMMARY=true` for the ops case-detail summary.
- **Optional channels (mock/capture until all required vars are set):** `WHATSAPP_VERIFY_TOKEN` / `WHATSAPP_APP_SECRET` / `WHATSAPP_ACCESS_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID`; `TELEGRAM_BOT_TOKEN` / `TELEGRAM_WEBHOOK_SECRET`; `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM_NUMBER`.
- **Optional named agents:** `OPS_AGENT_USERS` (`username:password[:Display Name]`, comma/newline separated).
- **Optional Supabase SSR vars:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (reserved; current API uses `DATABASE_URL`).

`OPS_PASSWORD` is shared privately with reviewers and is not stored in the repo. Use `/ops` and either sign in with a named agent (`OPS_AGENT_USERS`) or leave the username blank and enter the shared password; auth is kept in `sessionStorage` for the tab (12h bearer session for named agents).

## Scheduler / secrets current state

- **Supabase:** extensions `pg_cron` + `pg_net` enabled; Vault secret `dellivery_tick_cron_secret`; function `private.run_tick()` (security definer, `search_path = ''`); cron job `dellivery-tick`, schedule `* * * * *`, command `select private.run_tick();`.
- **Verified:** `cron.job` active, `cron.job_run_details` succeeded, `net._http_response` status `200` from `/api/tick`.
- **Vercel:** `vercel.json` keeps daily cron `0 6 * * *` as a Hobby-compatible fallback.
- **Script:** `node scripts/setup-tick-cron.mjs` is idempotent; reads `.env.local` then process env; defaults to the live URL.
- **Rotation/change:** update `.env.local` + Vercel Production env, redeploy, rerun the script. Full SQL verification: [docs/scheduler.md](./scheduler.md).

## Manual actions remaining

1. **Eval hooks:** done — live `/api/health` reports `ENABLE_EVAL_HOOKS: true` and `/api/eval/conversations` rejects `{}` with 400. Disable after a demo window if desired (Vercel Production env → `ENABLE_EVAL_HOOKS=false` → Redeploy); see [docs/scheduler.md](./scheduler.md).
2. **Database migrations:** `001`–`008` are applied on the live Supabase database via `npm run db:migrate` (verified 26 Dec 2026, including `telegram_links`).
3. **Channel credentials (optional):** set `TELEGRAM_*`, `TWILIO_*`, `WHATSAPP_*` in Vercel only if real provider delivery is wanted; without them the webhooks return 404 and Twilio returns mock results. Use `POST /api/ops/simulate` to exercise inbound flows without credentials.
4. **Confirm GitHub Actions CI run** on the latest push (`.github/workflows/ci.yml`); lint, tests and build were verified locally (62 test files: 58 pass + 4 DB-gated suites skip without `DATABASE_URL`; 396 tests pass, 23 skipped).
5. **Optional:** confirm the README renders images on GitHub, keep `OPS_PASSWORD`/`CRON_SECRET` in a private password manager for reviewers, and rotate if shared publicly.

## Operational notes

- **Never commit `.env.local` or print secrets.** `ENCRYPTION_KEY` rotation is not automated; changing it breaks decryption of existing tenant keys/PII/outbox payloads.
- **Health:** `/api/health` returns DB ok + env booleans/counts and safe operational numbers, no PII/secrets.
- **Webhook:** `POST /api/webhooks/tms` requires header/bearer secret and ignores the untrusted body (bounded sync trigger); legacy query `?secret=` is a fallback only.
- **Tick auth:** query secrets are rejected; use `Authorization: Bearer` or `x-cron-secret`.
- **Outbox failures:** missing tenant credential marks that row failed with `missing_tenant_tms_client`; it never falls back to a different tenant's key.
- **Channels:** Telegram webhook needs both `TELEGRAM_BOT_TOKEN` + `TELEGRAM_WEBHOOK_SECRET` (timing-safe `x-telegram-bot-api-secret-token`; 404 when unset); `/start <public_token>` stores the link in `telegram_links`; duplicate updates dedupe on `tg:<update_id>`. WhatsApp needs all four `WHATSAPP_*` vars and dedupes on `wa:<id>`. Twilio voice mocks calls until all three `TWILIO_*` vars are set. `/api/pincode` and `/api/voice` require ops auth; `/api/ops/simulate` runs the real agent with captured replies.
- **Free Supabase:** keepalive ping row is inserted/deleted each tick to reduce pause risk until 31 Jan.
- **DB connectivity from local scripts:** if Supabase direct host resolves IPv6 first and hangs, set `PG_FAMILY=4` for `setup-tick-cron.mjs`; app runtime uses the pooled `DATABASE_URL`.

## Known limits / tradeoffs

- No real provider credentials shipped; WhatsApp/Telegram/Twilio adapters are env-gated and run in mock/capture mode until credentials are configured. Chat is tokenized `/c/<token>` links and reminders are in-system/chat only.
- Message bodies are plaintext in Postgres for ops history; PII is masked from LLM/logs and outbox payloads are encrypted. Message-body encryption/retention policy is a production follow-up.
- Eval hooks are flag-gated + rate-limited, not separately secret-authenticated; live currently has them enabled for evaluation — disable after demo windows.
- Batch outbox completion after async reconciliation uses safe generic confirmation templates (no per-turn context on outbox rows).
- “Rescued” metric is proxy-based on DONE + TMS success events.
- No payment collection — TMS sends the prepaid link.
- Single-tenant env default for sync/tick; eval conversations carry per-request tenant keys.
- No chaos switch endpoint; resilience is proven by fake-TMS/DB tests and outbox retry tests.
- Slot cutoffs use pilot defaults (morning/afternoon/evening end in IST) and date range is today..+3 days; brand/timezone policy matrix is pending client input.

## What I would do next

1. Add a separate secret/allowlist for eval hooks and disable by default in production; add audit logging for eval calls.
2. Encrypt or redact message bodies at rest and define retention policy for PII.
3. Real channel integration (WhatsApp/SMS) with provider opt-out propagation and delivery statuses.
4. Observability/alerts: stuck outbox, tick failures, 429 spikes, DB latency; structured request IDs.
5. Expand LLM evals with the 300-sample multilingual set and track accuracy by language/outcome.
6. Automated `ENCRYPTION_KEY` rotation/key-version migration.
7. Scale path when volume grows: dedicated worker/queue, materialized metrics, event partitioning.
