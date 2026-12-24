# Cross-Layer Compatibility Check (Layers 1–5) — Historical Snapshot

Date: 2025-12-23
Source: reviewer subagent (`ses_d5be848fcffekWI1c3j4K9wvs6`) + local build/mapping checks.

> **Status: historical.** This snapshot recorded gaps found between the pure agent core (Layer 4) and the runtime (Layers 1–5) before Layer 6. Every finding below was addressed in Layers 5–10. It is kept as an audit trail; see [docs/handover.md](./handover.md) for the current state.

## Baseline (OK at the time)

- `npm run build` passes.
- Agent action names map cleanly to outbox/TMS/DB: `reattempt`, `address_update -> address`, `payment_mode(prepaid) -> prepaid`, `rto`, `opt_out`; handoff has no outbox.
- Idempotency key is stable/canonical (`tenant|ndr_id|action|canonical_json(payload)`), reused on retries.
- TMS client supports timeout/idempotency header; executor classifies timeout/network as `retryable_unknown`.

## Findings and current resolution

### High

1. **STOP/opt-out not locally effective on TMS timeout/terminal error.** Engine emitted `opt_out`, but orchestrator saved the action as pending/HANDOFF (`tms_pending`) on unknown and HANDOFF on terminal. No local `opt_outs` table write/check.
   - Files: `lib/agent/engine.ts`, `lib/service/orchestrator.ts`, `lib/service/tms-executor.ts`, `lib/db/migrations/001_init.sql`
   - Fix: on STOP/opt_out, upsert local opt-out (tenant + phone hash) atomically with intent; persist terminal `OPTED_OUT` locally; keep TMS opt-out write retryable in outbox but do not message after local opt-out.
   - **Resolved:** `opt_outs` table (`001_init.sql`), local-first STOP in orchestrator; reminders and chats guard on opt-out.

2. **Pincode-check control not wired through orchestrator.** Engine returns `control.check_pincode` and expects caller to re-call with matching `pincodeCheck`; orchestrator never passed/handled it.
   - Files: `lib/agent/engine.ts`, `lib/service/orchestrator.ts`
   - Fix: extend orchestrator input to accept bound `pincodeCheck` (or perform server-side check) and re-enter engine in same turn. No TMS address write without serviceability.
   - **Resolved:** orchestrator binds `pincodeCheck` and re-enters the engine; no address write without serviceability.

3. **Stuck processing outbox rows are never reclaimed.** `claimOutboxBatch` only claims pending; a crash after claim leaves the row stuck forever.
   - Files: `lib/service/outbox.ts`, `lib/service/tick.ts`
   - Fix: reclaim stale processing rows by `claimed_at` timeout or add a reaper; add test.
   - **Resolved:** `claimOutboxBatch` reclaims stale `processing` rows (120s default) and retries with the same key.

4. **Duplicate `client_id` retry can return empty replies after a crash window.** Inbound dedupe returns saved bot replies after inbound; if crash before replies saved, returns `[]`.
   - Files: `lib/service/orchestrator.ts`, `lib/service/conversation-repo.ts`
   - Fix: if deduped and no replies, return safe "team will confirm / still processing" (or reconstruct from outbox/conversation state), never empty.
   - **Resolved:** dedupe path returns saved replies or a safe non-empty fallback (opt-out notice included).

### Medium

5. **Single-tenant env wiring blocks eval contract.** Eval needs `{awb, tms_api_key}`; sync/tick/orchestrator assumed env TMS key.
   - Files: `lib/service/sync-runtime.ts`, `lib/service/tick.ts`, `lib/service/orchestrator.ts`
   - Fix: add tenant-scoped TMS client factory from supplied key (sha256 tenant id + ensureTenant + DB limiter).
   - **Resolved:** `lib/service/tms-executor.ts` resolves each row's stored encrypted tenant key and creates a tenant-scoped client; eval stores the encrypted key.

6. **Outbox batch finalization can duplicate/confuse replies/state.** Batch may append safe replies after inline path already replied / may override human mode.
   - Files: `lib/service/orchestrator.ts`
   - Fix: make finalization idempotent and conditional (expected pending state, no duplicate message, skip human mode).
   - **Resolved:** batch completion is conditional/idempotent and skips conversations in human mode.

7. **Hindi/Tamil templates contain mojibake (garbled strings).** Breaks multilingual UX.
   - Files: `lib/agent/templates.ts`
   - Fix: restore valid UTF-8 HI/TA copy and add a "no mojibake" test.
   - **Resolved:** templates restored to valid UTF-8; tests cover multilingual copy.

8. **Migration 004 rollout dependency.** Code assumes `events.conversation_id` and outbox claim columns.
   - Files: migrations + services
   - Fix: ensure 001–004 applied in all envs; health/migration check.
   - **Resolved:** migration runner uses advisory lock + `schema_migrations` ledger (`scripts/migrate.mjs`), applied through `006`.

### Low

9. **Webhook auth weaker than plan.** Accepted query secret fallback.
   - File: `app/api/webhooks/tms/route.ts`
   - Fix: prefer header/dedicated secret; keep body-untrusted bounded resync.
   - **Resolved (pilot):** header/bearer secret is preferred; query-string fallback remains only for legacy webhook compatibility. Tick rejects query secrets entirely.

## Layer 6 readiness (historical)

**No-Go until High #1–#4 fixed.** All High and Medium items above were fixed in subsequent layers; Layer 6 eval routes were built on top of the orchestrator with per-request TMS key support.
