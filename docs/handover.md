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

## Status (24 Dec 2026)

**Layers 1–11 are implemented for the pilot scope.** Verified locally with lint, typecheck, tests, and production build; live app and `/api/health` verified; `/api/tick` verified live; Supabase `pg_cron` job verified calling `/api/tick` with HTTP 200.

| Area | State |
|---|---|
| Next.js app, Tailwind, Postgres schema/migrations, health | Done |
| TMS client (retries, 429 `Retry-After`, timeout, idempotency, DB limiter) | Done |
| NDR sync + webhook trigger + bounded tick | Done |
| Pure multilingual agent core (`en`, `hinglish`, `hi`, `ta`) | Done |
| Orchestrator, conversation lock, `client_id` dedupe, outbox, timeline | Done |
| Eval hooks (`/api/eval/*`) | Done in code; **live env currently `false`** (returns 404) |
| Masked LLM fallback + schema + usage logging | Done; optional, works with model off |
| Reminders, opt-out, keepalive | Done |
| Ops console (queue, metrics, detail, takeover/reply/release) | Done |
| Customer chat, demo launcher, landing | Done |
| Layer 11: 25-case eval harness, CI, docs + images, scheduler setup | Done |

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

With `DATABASE_URL` configured, migrations `001`–`006` apply through `scripts/migrate.mjs` (advisory lock + `schema_migrations` ledger).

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
- **Eval demo:** `ENABLE_EVAL_HOOKS=true`.
- **Optional LLM fallback:** `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`.
- **Optional Supabase SSR vars:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (reserved; current API uses `DATABASE_URL`).

`OPS_PASSWORD` is shared privately with reviewers and is not stored in the repo. Use `/ops` and enter it at the ops access prompt; it is sent as `x-ops-password` and kept in `sessionStorage` for the tab.

## Scheduler / secrets current state

- **Supabase:** extensions `pg_cron` + `pg_net` enabled; Vault secret `dellivery_tick_cron_secret`; function `private.run_tick()` (security definer, `search_path = ''`); cron job `dellivery-tick`, schedule `* * * * *`, command `select private.run_tick();`.
- **Verified:** `cron.job` active, `cron.job_run_details` succeeded, `net._http_response` status `200` from `/api/tick`.
- **Vercel:** `vercel.json` keeps daily cron `0 6 * * *` as a Hobby-compatible fallback.
- **Script:** `node scripts/setup-tick-cron.mjs` is idempotent; reads `.env.local` then process env; defaults to the live URL.
- **Rotation/change:** update `.env.local` + Vercel Production env, redeploy, rerun the script. Full SQL verification: [docs/scheduler.md](./scheduler.md).

## Manual actions remaining

These could not be completed from the build shell (no Vercel/GitHub credentials or CLI token in this environment):

1. **Enable eval hooks on Vercel (required for live eval curl/demo):**
   - Vercel → Project → Settings → Environment Variables → Production → `ENABLE_EVAL_HOOKS=true` → Save → **Redeploy** latest.
   - Verify `POST /api/eval/conversations` with `{}` returns `400 invalid_request` (enabled) instead of `404 not_found`.
   - Currently live returns `404` because the flag is `false`.
2. **Confirm GitHub Actions CI run** after pushing this commit (`.github/workflows/ci.yml`). The workflow was added/verified locally; GitHub Actions status was not checked from the shell.
3. **Optional:** update GitHub repo About/description with the line from README and confirm the README renders images in GitHub.
4. **Optional:** keep `OPS_PASSWORD`/`CRON_SECRET` in a private password manager for reviewers; rotate if shared publicly.

## Operational notes

- **Never commit `.env.local` or print secrets.** `ENCRYPTION_KEY` rotation is not automated; changing it breaks decryption of existing tenant keys/PII/outbox payloads.
- **Health:** `/api/health` returns DB ok + env booleans/counts and safe operational numbers, no PII/secrets.
- **Webhook:** `POST /api/webhooks/tms` requires header/bearer secret and ignores the untrusted body (bounded sync trigger); legacy query `?secret=` is a fallback only.
- **Tick auth:** query secrets are rejected; use `Authorization: Bearer` or `x-cron-secret`.
- **Outbox failures:** missing tenant credential marks that row failed with `missing_tenant_tms_client`; it never falls back to a different tenant's key.
- **Free Supabase:** keepalive ping row is inserted/deleted each tick to reduce pause risk until 31 Jan.
- **DB connectivity from local scripts:** if Supabase direct host resolves IPv6 first and hangs, set `PG_FAMILY=4` for `setup-tick-cron.mjs`; app runtime uses the pooled `DATABASE_URL`.

## Known limits / tradeoffs

- No real WhatsApp/SMS provider; chat is tokenized `/c/<token>` links and reminders are in-system/chat only.
- Message bodies are plaintext in Postgres for ops history; PII is masked from LLM/logs and outbox payloads are encrypted. Message-body encryption/retention policy is a production follow-up.
- Eval hooks are flag-gated + rate-limited, not separately secret-authenticated; enable only for controlled demos.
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
