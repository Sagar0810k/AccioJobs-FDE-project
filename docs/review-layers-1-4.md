# Review: Layers 1-4 (Scalability, Safety, Readiness)

Date: 2025-12-23
Source: main-agent checks + `architect` review (`ses_d5c5f97fcffeD8PwJfzUiZSY7I`) + `reviewer` review (`ses_d5c5f97fbffeBszTNUGNV57jdL`) + `breaker` findings.

> **Status: historical snapshot.** This review was written before Layers 5–11. The functional, safety, and test gaps listed below were addressed in later layers; see [docs/handover.md](./handover.md) and [docs/compatibility-layers-1-5.md](./compatibility-layers-1-5.md) for closure notes.

## Baseline checks
- `npm run typecheck` PASS
- `npm run lint` PASS
- `npm test` PASS (14 files, 52 tests)

## Go / No-Go
- **Layer 5: GO (with guardrails).** Blocker 1 (fail-closed PII/secrets, hashed tenant key) and Blocker 2 (core edge-case hardening) fixed; Layer 3/4 pilot-scope completed. Orchestrator must still implement DB lock/idempotent outbox/timeline/confirm-before-write as per PLAN.
- **Layer 4: Pilot-scope complete.** Pure engine + tests + hardening + outbox mapping done; remaining gaps are minor (some legacy template copy quality, slot cutoff config, orchestrator contract enforcement).

## Top risks (consolidated)

### Safety / data
1. **High** - Fail-open PII handling: `ENCRYPTION_KEY` missing/invalid returns null in `lib/security.ts`; `upsertShipment()` can persist `customer_encrypted`/`phone_hash` as null (`lib/service/sync-db.ts`). Violates fail-closed rule.
2. **High** - Rate limiter stores raw API key as tenant identity by default (`lib/tms/client.ts` -> `lib/tms/rate-limit.ts` -> `take_tms_token`/`tms_calls`). Must use tenant hash/id, never raw key.
3. **Medium** - Webhook auth uses query secret (`app/api/webhooks/tms/route.ts`); weak transport/logging posture. Body is ignored (good) but real webhook wiring needs signature/secret header + idempotent event record.
4. **Medium** - Address confirmation replies can echo user-provided address details (UX confirmation) but Layer 5 must never log/send PII to LLM and must treat message bodies as sensitive.

### Correctness / product
5. **High** - ADDRESS_ISSUE path can misparse arbitrary text as address and trap user (no not-understood handoff) (`lib/agent/engine.ts` + `parseAddressParts`).
6. **High** - Negated date/slot not handled (`not tomorrow`, `kal nahi`, `not morning`) can be parsed as positive.
7. **High/Medium** - "Today slot already over" not guarded (can confirm impossible slot).
8. **Medium** - Confirm message with changed details (`yes morning`) can confirm old slot; confirm parsing needs conflict rule.
9. **Medium** - Stale `pincodeServiceable=false` can be applied to a newly entered pincode (false handoff) without check-result binding to pincode.
10. **Medium** - Some replies still hardcoded English in engine; 4-language template discipline incomplete.
11. **Medium** - `control.check_pincode` contract is ambiguous (returns reply + control) and can cause duplicate messages unless orchestrator protocol is explicit.

### Scalability / maintainability / ops
12. **High** - No Layer 5 orchestrator/outbox worker/lock/tick routes; schema exists but runtime path missing.
13. **High** - Sync foundation not wired to runtime; cursor semantics can reprocess/stall and no tenant iteration/config.
14. **Medium** - TMS client lacks total request budget/call audit; retries can exceed turn budget when orchestrated.
15. **Medium** - DB guardrails/indexes missing for outbox claiming, ops queue, and event/message access patterns; `events.detail`/state fields unconstrained.
16. **Medium** - `lib/agent/engine.ts` is becoming a hotspot; split into rule modules + shared types/schemas before more growth.

## Fixed in this pass
- Terminal states (`HANDOFF/CLOSED/OPTED_OUT`) no longer resurrect on non-STOP messages.
- STOP punctuation/wrapper detection improved (`STOP!`, `Please STOP`, `stop please`).
- Tamil/Hindi date token parsing fixed (Unicode boundary issue).
- Tamil yes `ஆமாம்` accepted.
- `don't want it` precedence fixed toward return intent.
- Phone numbers scrubbed from address parsing to reduce PII capture/corruption.

## Must-do before starting Layer 5 (ordered)
1. **Fail closed for secrets/PII**: require valid `ENCRYPTION_KEY` for PII paths; make `upsertShipment` error when encryption/hash unavailable; separate tenant hash from raw TMS key.
2. **Finish Layer 4 safety/correctness**: fix ADDRESS_ISSUE misparse loop, negation handling, today-slot-over guard, confirm+changed-details rule, stale pincode-check binding, capability gating, template-only replies.
3. **Define contracts**: shared agent types/schemas; action names aligned to outbox (`reattempt/address/prepaid/rto/opt_out` mapping explicit); `check_pincode` orchestrator protocol.
4. **Build Layer 5 minimal orchestrator**: DB tx + conversation lock + inbound `client_id` dedupe + save intent before TMS + outbox execution with same idempotency key + timeline/events.
5. **Add real integration tests**: double-send, concurrent lock, timeout-then-retry-same-key, crash-after-outbox-before-send, non-retryable 4xx terminal handoff.
6. **Wire Layer 3 runtime safely**: tick/webhook-triggered sync with tenant config, bounded pages, cursor tests on real DB semantics.

## Pilot-safe now
- Pure deterministic agent-core slices with tests.
- TMS client retry/idempotency-header foundation with fake-TMS tests.
- Health endpoint + DB migration baseline + Vercel deploy.

## Not safe to claim yet
- End-to-end rescue/write-back, eval routes, reminders, ops takeover, multilingual production-quality replies, PII-safe persistence under missing-key conditions.

