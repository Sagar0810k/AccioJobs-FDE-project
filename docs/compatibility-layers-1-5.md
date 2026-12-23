# Cross-Layer Compatibility Check (Layers 1-5)

Date: 2025-12-23
Source: eviewer subagent (ses_d5be848fcffekWI1c3j4K9wvs6) + local build/mapping checks.

## Baseline (OK)
- 
pm run build passes.
- Agent action names map cleanly to outbox/TMS/DB: eattempt, ddress_update->address, payment_mode(prepaid)->prepaid, to, opt_out; handoff has no outbox.
- Idempotency key is stable/canonical (	enant|ndr_id|action|canonical_json(payload)), reused on retries.
- TMS client supports timeout/idempotency header; executor classifies timeout/network as etryable_unknown.

## Findings (fix before Layer 6)

### High
1. **STOP/opt-out not locally effective on TMS timeout/terminal error.** Engine emits opt_out, but orchestrator saves action as pending/HANDOFF (	ms_pending) on unknown and HANDOFF on terminal. No local opt_outs table write/check.
   - Files: lib/agent/engine.ts, lib/service/orchestrator.ts, lib/service/tms-executor.ts, lib/db/migrations/001_init.sql
   - Fix: on STOP/opt_out, upsert local opt-out (tenant+phone hash) atomically with intent; persist terminal OPTED_OUT locally; keep TMS opt-out write retryable in outbox but do not message after local opt-out.

2. **Pincode-check control not wired through orchestrator.** Engine returns control.check_pincode and expects caller to re-call with matching pincodeCheck; orchestrator never passes/handles it.
   - Files: lib/agent/engine.ts, lib/service/orchestrator.ts
   - Fix: extend orchestrator input to accept bound pincodeCheck (or perform server-side check) and re-enter engine in same turn. No TMS address write without serviceability.

3. **Stuck processing outbox rows are never reclaimed.** claimOutboxBatch only claims pending; crash after claim leaves row stuck forever.
   - Files: lib/service/outbox.ts, lib/service/tick.ts
   - Fix: reclaim stale processing rows by claimed_at timeout or add reaper; add test.

4. **Duplicate client_id retry can return empty replies after crash window.** Inbound dedupe returns bot replies after inbound; if crash before replies saved, returns [].
   - Files: lib/service/orchestrator.ts, lib/service/conversation-repo.ts
   - Fix: if deduped and no replies, return safe "team will confirm/still processing" or reconstruct from outbox/conversation state.

### Medium
5. **Single-tenant env wiring blocks eval contract.** Eval needs {awb, tms_api_key}; sync/tick/orchestrator currently assume env TMS key.
   - Files: lib/service/sync-runtime.ts, lib/service/tick.ts, lib/service/orchestrator.ts
   - Fix: add tenant-scoped TMS client factory from supplied key (sha256 tenant id + ensureTenant + DB limiter).

6. **Outbox batch finalization can duplicate/confuse replies/state.** Batch may append safe replies after inline path already replied / may override human mode.
   - Files: lib/service/orchestrator.ts
   - Fix: make finalize idempotent and conditional (expected pending state, no duplicate message, skip human mode).

7. **Hindi/Tamil templates contain mojibake (? garbled strings).** Breaks multilingual UX.
   - Files: lib/agent/templates.ts
   - Fix: restore valid UTF-8 HI/TA copy and add "no mojibake" test.

8. **Migration 004 rollout dependency.** Code assumes events.conversation_id and outbox claim columns.
   - Files: migrations + services
   - Fix: ensure 001-004 applied in all envs; health/migration check.

### Low
9. **Webhook auth weaker than plan.** Accepts query secret fallback.
   - File: pp/api/webhooks/tms/route.ts
   - Fix: prefer header/dedicated secret; keep body-untrusted bounded resync.

## Layer 6 readiness
**No-Go until High #1-#4 fixed.** Then implement eval routes on top of orchestrator with per-request TMS key support (#5).
