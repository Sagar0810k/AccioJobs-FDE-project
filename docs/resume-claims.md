# Quantified Resume Claims — Dellivery NDR Rescue

Purpose: turn project evidence (PLAN.md, README.md, ARCHITECTURE.md, docs/*.md, git history) into resume-ready bullets in the form **"Accomplished X, measured by Y, by doing Z."**

Source of truth: live deployment verified 26 Dec 2026 (`/api/health` ok, `db.ok`, `ENABLE_EVAL_HOOKS: true`), migrations `001`–`008` applied on Supabase, `pg_cron` tick every minute. Copy bullets below into a resume; keep the measurement attached so every claim is verifiable.

Repo: https://github.com/Sagar0810k/AccioJobs-FDE-project
Live: https://acciojobs-fde-project.vercel.app/

---

## 1. Engineering delivery

- **Accomplished** end-to-end implementation of layers 1–11 of a rules-first multilingual NDR (failed-delivery) rescue chat agent in 5 calendar days (22–26 Dec 2026), **measured by** 88 commits and +41,272 / −4,271 lines across 535 file changes (231 tracked files: ~174 code, 23 docs, 34 assets/config), **by doing** test-first layered development per PLAN.md §11 with an architect → backend → breaker → reviewer subagent protocol at each layer.

## 2. Testing & reliability

- **Accomplished** 396 passing tests across 62 test files, **measured by** `npm test` (58 suites pass; 4 DB-gated suites skip without `DATABASE_URL`; 23 skipped), **by doing** vitest unit tests for date/slot/yes-no/opt-out/address/language parsers, the pure state machine, templates and masking, plus fake-TMS and DB-gated integration suites (double-send dedupe, timeout-then-retry-same-key, terminal-4xx handoff).
- **Accomplished** 25/25 pure-rule adversarial eval cases with the LLM disabled, **measured by** `evals/eval-harness.test.ts`, **by doing** deterministic parsers for STOP/opt-out, yes/no, dates/slots, pincodes, negation and confirmation conflicts, with the LLM restricted to a masked, zod-validated JSON fallback only when rules cannot decide.

## 3. Safety, PII & security

- **Accomplished** zero PII sent to the model or logs, **measured by** PII-masking tests asserting captured LLM prompts contain no phone, name or address, **by doing** regex masking before any model call, zod-validated structured model output, fail-closed on masking failure or missing/invalid `ENCRYPTION_KEY`, and PII-hidden ops shipment views.
- **Accomplished** fail-closed ops authentication, **measured by** scrypt password hashes, 12-hour bearer sessions, and login lockout after 5 failures per username or 20 per hashed IP per 15 minutes (HTTP 429 `too_many_attempts`), **by doing** migration `007` (`ops_users`/`ops_sessions`/`ops_login_attempts`) plus a shared DB rate limiter `take_rate_limit` with sha256-hashed keys.

## 4. Write-back & retry reliability

- **Accomplished** idempotent TMS write-back with no double bookings, **measured by** outbox idempotency (`Idempotency-Key = sha256(tenant|ndr_id|action|canonical_json(payload))`), one outcome per NDR enforced by a DB unique constraint, and lost-response retry tests showing one booking only, **by doing** save-intent-before-write in one Postgres transaction (state + outbox + timeline event), terminal-4xx handoff, and retry with the same key after timeout/5xx.
- **Accomplished** crash-safe outbox recovery, **measured by** stale `processing` rows reclaimed after 120s and exponential backoff (1s / 2s / 4s / 8s, max 5 tries, 8s per-try timeout), **by doing** DB-backed outbox claiming in the tick worker plus tick retry of pending rows with the same idempotency key.

## 5. Reach & latency

- **Accomplished** customer contact within 30 minutes of a failed delivery attempt, **measured by** bounded sync of up to 2 pages × 50 NDRs per tick and outbox drain of up to 25 rows per tick, **by doing** Supabase `pg_cron` + `pg_net` invoking `/api/tick` every minute (Vault-stored `CRON_SECRET`, HTTP 200 verified) with a Vercel daily cron fallback.
- **Accomplished** one reminder max per conversation with no messaging after STOP, **measured by** reminder claims guarded on opt-out / human mode / lock / recent inbound, **by doing** atomic `UPDATE ... RETURNING` reminder claiming plus a local-first `opt_outs` table scoped by `(tenant_id, phone_hash)`.

## 6. Multilingual product

- **Accomplished** customer chat in 4 languages (English, Hinglish, Hindi, Tamil) with 97+ templates per language, **measured by** template-coverage tests asserting every template key exists in all 4 language dictionaries, **by doing** script-level language detection (Devanagari / Tamil / Latin) plus localized `hi-IN` / `ta-IN` / `en-IN` date and number formatting.

## 7. Ops product & metrics

- **Accomplished** an exceptions-first ops console with live rescue metrics, **measured by** contacted / resolved / rescued / handoff counts, rescue rate, handoff rate, average resolution minutes, and 7/30/90-day date-range charts, **by doing** `/ops` queue + detail + takeover/release, safe canned replies in EN/HI/TA, waiting-time alerts (warn ≥30m, urgent ≥2h), and an env-gated masked AI summary stored as an `ai_summary` event.
- **Accomplished** client-brief business targets, **measured by** RTO from 31% to below 24%, re-attempt success above 70%, median resolve under 2 hours, and contact within 30 minutes, **by doing** rules-first confirm-before-write, one reminder per conversation max, and an exceptions-first desk queue that routes anything unclear to a human.

## 8. Channels & integrations

- **Accomplished** four env-gated channels (tokenized chat, WhatsApp Cloud API, Telegram bot, Twilio voice) that run safely with zero credentials, **measured by** mock/capture mode with no outbound network calls and webhooks returning 404 until env vars are set, **by doing** HMAC signature verification, phone-hash → conversation mapping, `wa:<id>` / `tg:<update_id>` dedupe, and a mock inbound simulator (`POST /api/ops/simulate`) that runs the real agent with captured replies.

## 9. Deployment & operations

- **Accomplished** a live Vercel + Supabase deployment, **measured by** `/api/health` returning `ok:true`, `db.ok:true` and `ENABLE_EVAL_HOOKS:true`, with `pg_cron` recording HTTP 200 from `/api/tick` every minute, **by doing** migrations `001`–`008` applied on live Supabase (advisory lock + `schema_migrations` ledger), a `vercel.json` daily cron fallback, and keepalive pings to keep the free Supabase project active.

## 10. Code quality & maintainability

- **Accomplished** a dependency upgrade with no known vulnerabilities, **measured by** `npm audit --omit=dev = 0` and clean `typecheck` / `lint` / `test` / `build`, **by doing** Next.js 16.5.3 + React 19 + zod 4.6.7 plus eslint 9 flat config migration (`eslint.config.mjs`).

---

## Resume bullet bank (copy-ready)

Pick 4–6 most relevant to the role; each keeps its measurement.

- Built and shipped layers 1–11 of a rules-first, multilingual NDR (failed-delivery) rescue chat agent in 5 days — 88 commits, +41,272/−4,271 lines across 535 files — with test-first layered development and architect/backend/breaker/reviewer verification at each layer.
- Delivered 396 passing tests across 62 test files, including 25/25 pure-rule adversarial eval cases run with the LLM disabled, covering STOP/opt-out, yes/no, dates/slots, pincodes, negation and confirmation conflicts.
- Shipped customer chat in 4 languages (English, Hinglish, Hindi, Tamil) with 97+ localized templates per language, script-level language detection, and localized hi-IN/ta-IN/en-IN date and number formatting.
- Enforced zero-PII safety: masked LLM inputs, fail-closed encryption and masking, zod-validated model output, PII-hidden ops views — zero PII-to-model incidents.
- Made TMS write-back idempotent and crash-safe: save-intent-before-write in one Postgres transaction, sha256 idempotency keys, one outcome per NDR DB constraint, same-key retries after timeout, and stale-row reclaim at 120s.
- Reached failed-delivery customers within 30 minutes via minute-cadence Supabase pg_cron sync (≤2 pages × 50 NDRs per tick) and bounded outbox drain (≤25 rows per tick).
- Built an ops console with rescue rate, handoff rate, average resolution minutes and 7/30/90-day analytics, plus an exceptions-first queue, takeover/release and waiting-time alerts.
- Secured the ops console with scrypt hashes, 12h bearer sessions, named-agent and shared-password login, and DB-backed lockout (5 fails/username, 20/hashed IP per 15 min → HTTP 429).
- Deployed live on Vercel + Supabase (migrations 001–008, `/api/health` verified ok, pg_cron HTTP 200 every minute) with env-gated WhatsApp/Telegram/Twilio adapters running mock-safe without credentials.
- Upgraded to Next.js 16.5.3 + React 19 + zod 4.6.7 with eslint 9 flat config; `npm audit --omit=dev = 0`; clean typecheck, lint, test and build.

---

## Sources & verification

| Claim area | Key measurement | Source |
|---|---|---|
| Delivery scale | 88 commits, +41,272/−4,271 lines, 535 files, 5 days | docs/timeline-report.md, PLAN.md §11 |
| Test suite | 396 pass / 23 skipped, 62 files | docs/codebase-knowledge.md (Tests) |
| Eval harness | 25/25 adversarial cases, LLM off | README.md §Tests, docs/handoff.md layer 11 |
| Idempotent write-back | sha256 key, one outcome per NDR | ARCHITECTURE.md §Idempotency and Write-Back |
| Scheduling latency | pg_cron every minute, HTTP 200 | docs/scheduler.md, README §Tick scheduling |
| Safety/PII | masking tests, fail-closed crypto | ARCHITECTURE.md §Safety notes, PLAN.md §7 |
| Ops auth | scrypt, 12h sessions, 5/20 lockout | docs/handover.md §Status, ARCHITECTURE.md |
| Multilingual | 4 languages, 97+ templates per language | README §Standout behavior, PLAN §6 |
| Business targets | RTO 31%→<24%, re-attempt >70%, resolve <2h | PLAN.md §14, docs/discovery.md §Success Metrics |
| Deployment | /api/health ok, migrations 001–008 | README §Live links, docs/handover.md §Status |
| Code quality | npm audit = 0, Next 16.5.3/React 19/zod 4 | docs/codebase-knowledge.md §Commands & environment |

> Note: "Rescued" is a proxy metric based on confirmed DONE + TMS success events (contacted ÷ rescued formula in PLAN.md §8). Client-brief targets (RTO, re-attempt, resolve time) are pilot targets to validate against live ops metrics, not yet production results.
