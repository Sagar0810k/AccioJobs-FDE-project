# Handoff log

Append layer handoffs here using the format from `AGENTS.md` / `PLAN.md §10`.

## [layer 1] main -> user
Changed:
- Scaffolded Next.js 14 (App Router) + TypeScript strict + Tailwind + ESLint.
- Added env validation (lib/env.ts) and .env.example (names only).
- Added Postgres pool + DB healthcheck (lib/db/index.ts) and initial migration from PLAN §4 (lib/db/migrations/001_init.sql) plus scripts/migrate.mjs.
- Added /api/health route (returns env summary + DB health; 503 when DB not configured/unhealthy).
- Added basic landing page and placeholder routes (/ops, /demo, /c/[token] folders created).
- Placed pack data in data/ (
dr_events.jsonl, sample_conversations.jsonl); created AGENTS.md, .opencode/agents/*, docs/handoff.md.

Check with:
- 
pm run typecheck
- 
pm test
- 
pm run build
- With DB configured: 
pm run db:migrate then 
pm run dev and open /api/health (should show ok:true and db.ok:true).

Not done:
- No live Vercel deployment / no live /api/health URL verified (needs Vercel + DATABASE_URL).
- No Supabase project/credentials wired in this environment.
- No TMS/LLM secrets configured (only .env.example).
- docs/_pack_*.md temporary refs exist locally in data/? (kept as data/_pack_*.md and gitignored).

Questions:
- Provide/confirm DATABASE_URL (Supabase) and Vercel project/remote so layer 1 gate ("Live /api/health reads DB") can be completed.
- Confirm package manager/deploy preferences (currently npm). 
- Should I commit this as chore: skeleton?

## [layer 4] backend -> reviewer/main
Changed: Added agent-core slices in lib/agent/ (date/slot/yes-no/opt-out/address/language parsers), multilingual templates (en/hinglish/hi/ta), and pure handleMessage engine with confirm-before-write, STOP opt-out action, Sunday/out-of-range checks, unknown->handoff (2 attempts), and address-update confirm flow. Added tests for each slice.
Check with: 
pm run lint && npm run typecheck && npm test (all passing locally). Review lib/agent/engine.ts for state transitions.
Not done: Full reason-specific opening selection in orchestrator, prepaid-switch/RTO/refusal/abuse flows, pincode serviceability action wiring, outbox/TMS write execution, eval routes, reminders, UI.
Questions: For ADDRESS_ISSUE, should orchestrator require live pincode serviceability check before passing pincodeServiceable=true to engine? (planned yes.)

## [layer 4->5] architect -> backend
Changed:
- Proposed minimal Layer 4 contract additions in lib/agent (types + pure control flow) to cover: opening by reason code, partial address completion (ask-missing-only + bad-pincode retry), pincode-check dependency, COD prepaid switch confirm, customer-refused->RTO confirm, abuse-vs-useful handling, promise refusal, LLM fallback boundary, and post-DONE change guard.
- Proposed Layer 5 orchestrator contract: validate/lock/dedupe -> persist inbound -> pure core decision -> resolve pincode/LLM controls -> persist intent+outbox in tx -> execute TMS outbox with same idempotency key -> reply after write outcome; tick retries pending/unknown.

Check with:
- Confirm type additions align with existing lib/agent/engine.ts exports and PLAN §6 states/actions.
- Unit-test the new pure cases first (date/yes-no/opt-out/address/reason openings/prepaid/rto/abuse/promise/DONE guard).
- Integration-test with fake TMS + real DB tx: double-send, timeout-then-retry-same-key, outbox-before-call, 4xx terminal handoff.

Not done:
- No feature code changes applied; no DB migration for outbox claim fields beyond existing schema (may need claimed_at/next_retry_at if wanted, but can defer).
- No LLM prompt/schema implementation, no orchestrator/routes/UI, no real TMS pincode city-mismatch mapping.

Questions:
- For pincode check result, do we trust shipment.city or TMS pincode city as canonical on mismatch? (proposed: mismatch => handoff, no write.)
- For "slot already over today": do we auto-offer next valid slot/day in core, or handoff/ask? (proposed: core returns ask/alternative using injected 
ow, no clock reads.)

## [layer 4] backend -> reviewer/main
Changed:
- Extended pure agent core in lib/agent: added getOpening(reasonCode, language) mapping 5 reason codes with safe generic + debug marker for unknown reasons.
- Extended types minimally (engine.ts): AgentAction now supports payment_mode prepaid and rto; HandleMessageInput supports pincodeCheck/mode/capabilities/llm; HandleMessageResult supports optional control/debug.
- Engine rules: STOP still wins; human mode no-op; post-DONE non-STOP => handoff(post_done_change); abusive-only => CLOSED polite template (no action); abusive+actionable continues; promise/refund/discount/free-delivery/exact-time => refusal template (no action, no promise).
- COD_NOT_READY: prepaid intent => confirm then emit payment_mode prepaid on yes; reschedule/date-slot => normal reattempt flow.
- CUSTOMER_REFUSED: keep/reschedule/yes/date-slot => reattempt flow; return/cancel/no (when asking keep/return) => confirm RTO then emit rto(customer_refused_confirmed) on yes only.
- Address flow: keeps partial parts, asks missing only; complete address with no pincode check => control {type:"check_pincode"} (no confirm/write); serviceable false asks different pincode and tracks badPincodeCount, repeated bad => handoff(pincode_not_serviceable); serviceable true confirms then emits address_update.
- Added parse helpers (rule-first, no model): detectAbuse/hasActionableContent/detectPromiseRequest/detectPrepaidIntent/detectRescheduleIntent/detectReturnIntent/detectKeepIntent.
- Added template keys in all 4 languages (opening_generic, refuse_promise, abusive_close, ask_pincode, confirm_prepaid, confirm_rto, handoff_post_done).

Check with:
- npm run typecheck
- npm run lint
- npm test (or npx vitest run lib/agent)

Not done:
- No orchestrator/DB/outbox/TMS wiring; no LLM prompt/schema/call; no pincode city-mismatch check logic (engine only consumes pincodeCheck.serviceable boolean / control signal).
- No routes/UI/evals/reminders.
- capabilities/llm inputs are accepted by type but not deeply used (minimal hook only); orchestrator should own LLM fallback and capability gating.
- Address confirm replies still echo address details for confirmation (functional/legacy behavior); debug/control contain no PII.

Questions:
- Confirm RTO action shape is acceptable to orchestrator/TMS layer (kind:"rto", reason:"customer_refused_confirmed").
- For pincode city mismatch, should pincodeCheck gain cityMatch or should orchestrator handoff before calling core?

## [layer 4 review] reviewer/architect/breaker -> main
Changed: Consolidated scalability/safety/bug review into docs/review-layers-1-4.md.
Check with: 
pm run lint && npm run typecheck && npm test (passing). Read docs/review-layers-1-4.md before Layer 5.
Not done: Layer 5 orchestrator/outbox/lock/tick; remaining Layer 4 high-risk fixes (ADDRESS_ISSUE trap, negation, today-slot-over, confirm-conflict, stale-pincode binding, capability gating).
Questions: Confirm outbox action naming (ddress_update vs ddress, payment_mode vs prepaid) and pincode-check control contract before Layer 5.

## [layer 1-3 safety/blocker-1] backend -> main
Changed:
- Made PII/security fail-closed (lib/security.ts + tests): missing/invalid ENCRYPTION_KEY throws; no null-returning encrypt/hash.
- Guarded sync DB PII persistence (lib/service/sync-db.ts + tests): throws when PII present but hash/encryption unavailable; never stores null PII on PII-bearing rows; no raw PII written.
- Required ENCRYPTION_KEY in env schema (lib/env.ts + tests, reset helper for tests).
- Prevented raw TMS API key use as default rate-limit tenant key (lib/tms/client.ts/types.ts + tests): default is sha256(apiKey), explicit tenantId/tenantKey supported.

Check with:
- 
pm run typecheck && npm run lint && npm test

Not done:
- No data migration for old raw-key 	ms_calls tenant ids.
- No other Layer 4/5 fixes from review (ADDRESS_ISSUE trap, negation, today-slot-over, etc.).

Questions:
- Confirm preferred explicit tenant id source for production TMS calls (env/config) vs relying on sha256(apiKey) default.

## [layer 4/blocker-2] backend -> main
Changed:
- Fixed Layer 4 core blockers in lib/agent/*: ADDRESS_ISSUE trap guard, negated date/slot detection, today-slot-over IST guard, confirm-conflict handling (no wrong old-slot write), pincodeCheck.pincode binding/stale-result protection, capability gating for prepaid/rto/address_update, template-driven touched replies. Added blocker tests.
- Fixed unrelated typecheck break in lib/tms/client.test.ts mock typing.

Check with:
- 
pm run typecheck && npm run lint && npm test

Not done:
- Orchestrator/outbox/lock/tick (Layer 5) still missing.
- Some non-touched replies still hardcoded English; reattempt capability not gated; slot-over cutoffs are fixed defaults (12/17/20 IST).
- Real TMS contract verification and eval routes.

Questions:
- Confirm slot-over cutoffs (12/17/20 IST) and whether reattempt should be capability-gated.

## [layer 4 complete-slice] backend -> main
Changed:
- Completed Layer 4 core gaps in lib/agent/*: missing-address prompt is template-driven (all 4 langs), reattempt capability gating added, Unicode-safe address-field acceptance fixed, check_pincode control contract clarified, ctionToOutbox() mapping exported for Layer 5.
- Added lib/agent/engine.layer4fixes.test.ts.

Check with:
- 
px vitest run lib/agent && npm run typecheck && npm run lint && npm test

Not done:
- Orchestrator/Layer 5 wiring; tick/webhook sync runtime (Layer 3).
- Some legacy hi/ta template strings in 	emplates.ts appear garbled in source baseline and should be restored to proper UTF-8 copy.

Questions:
- Should reattempt be gated at flow start (not only confirm/emit)?
- Confirm slot cutoffs (12/17/20 IST).

## [layer 3] backend -> main/reviewer
Changed:
- lib/service/sync.ts: added defensive caps (perPage 1..100, maxPages 1..10). On no-next-page, cursor resets to 1 for safe idempotent rescan (bounded by maxPages). Added/updated tests in lib/service/sync.test.ts.
- lib/service/sync-db.ts: added ensureTenant(tenantId) (fail-closed via encryptJson; stores non-secret marker {source:"env",kind:"tms_api_key_hash_ref"}; never stores raw TMS key; idempotent insert). Added tests in lib/service/sync-db.test.ts.
- lib/service/sync-runtime.ts (server-only wiring): computes tenant id as sha256(TMS_API_KEY), ensures tenant, creates TMS client with DB rate limiter, runs bounded sync via syncNdrs (defaults perPage 50, maxPages 2). Returns counts only (no PII/secrets). Test: lib/service/sync-runtime.test.ts.
- pp/api/tick/route.ts: POST-only, auth via Authorization: Bearer <CRON_SECRET> or x-cron-secret only (query secret rejected). Calls runtime bounded (50,2), returns counts only; generic error on failure. Test: pp/api/tick/route.test.ts.
- pp/api/webhooks/tms/route.ts: prefers header auth (x-cron-secret / bearer), accepts legacy ?secret= only as fallback; no URL/body logging; ignores body and triggers bounded sync (50,1) after auth; unauth => 401 no mutation. Test: pp/api/webhooks/tms/route.test.ts.
- Migration: lib/db/migrations/003_sync_runtime.sql + copy supabase/migrations/20251223000300_sync_runtime.sql (additive indexes for outbox/messages/events).

Check with:
- 
pm run typecheck && npm run lint && npm test
- Manual: POST /api/tick with Authorization: Bearer  (or x-cron-secret) => JSON counts; query secret rejected. POST /api/webhooks/tms with header secret triggers sync (maxPages 1); forged request 401.

Not done:
- No tick scheduling/cron wiring (Vercel cron/external scheduler still needed); no webhook registration.
- No orchestrator/outbox worker/LLM/UI; no tenant config beyond env TMS_API_KEY hash.
- sync_state/supabase migration parity for existing 002 not added (only 003 copied as requested); no migration applied in this environment.
- Runtime uses env single-tenant key only (explicit tenant/env selection for multi-tenant later).

Questions:
- Confirm cursor-reset-to-1 on no-next-page is preferred over "stay on last page" for this TMS pagination behavior (chose reset for safe idempotent rescan).

## [layer 5 slices 1-4] backend -> main
Changed: Added additive migration 004 (+ supabase copy) for outbox retry/claim/status-check/indexes and event conversation_id; added withTransaction(); added lib/service/outbox.ts (canonical JSON, idempotency key, action->TMS intent mapping, outbox insert/claim/mark retry/done/failed, retry backoff); added minimal lib/service/conversation-repo.ts (lookups/create/lease/message dedupe+reply replay/event/state/list). Added pure outbox unit tests + DB-gated outbox/repo integration tests (skip w/o DATABASE_URL). Applied migrations 001-004 locally.
Check with: 
pm run typecheck && npm run lint && npm test
Not done: No orchestrator turn handler, no outbox worker execution against TMS, no tick wiring for outbox drain, no LLM, no UI/eval routes.
Questions: Confirm address payload blocked when city missing vs sent as-is; confirm terminal-failure policy.

## [layer 5 slices 5-8] backend -> main
Changed:
- Added lib/service/tms-executor.ts (outbox->TMS call, same idempotency key; timeout/abort/network=retryable_unknown, 429/5xx=retryable_error, 4xx=terminal).
- Added lib/service/orchestrator.ts (lease, client_id dedupe/replay, pure engine decision, tx save inbound/decision/state+outbox intent before TMS call, execute after commit, success/done, unknown/error pending+safe reply+HANDOFF tms_pending, terminal failed+HANDOFF, same-ndr-kind conflict => no call/HANDOFF conflicting_outcome). Exported processOutboxBatch().
- Added lib/service/tick.ts (sync + outbox drain counts). Wired /api/tick to unTick().
- Added/updated tests (executor unit, tick route, orchestrator DB-gated).
- Bugfix: savepoint around outbox insert to prevent PG transaction-abort on unique conflict.

Check with:
- 
pm run typecheck && npm run lint && npm test
- DB-gated: 
px vitest run lib/service/orchestrator.db.test.ts lib/service/outbox.db.test.ts lib/service/conversation-repo.db.test.ts --testTimeout=30000 (pass with env/migrations)

Not done:
- No inbound message HTTP route wiring, no eval routes (Layer 6), no LLM (Layer 7), no reminder worker logic (Layer 8), no UI (9/10), no cron scheduler config.

Questions:
- Confirm batch success reply should be generic safe confirm (current) vs reconstructed from action.

## [layer 6] backend -> main
Changed:
- Added eval routes POST /api/eval/conversations and POST /api/eval/conversations/{id}/messages (exact shapes) behind ENABLE_EVAL_HOOKS.
- Added lib/service/eval.ts to load NDR by AWB from TMS using supplied key, start/get same conversation for same NDR, and dispatch messages via orchestrator.
- Added encrypted tenant key store/read helpers (decryptJson, sync-db tenant key helpers) for follow-up eval messages.
- Added route/service tests.

Check with:
- 
pm run typecheck && npm run lint && npm test && npm run build
- Live: set ENABLE_EVAL_HOOKS=true, call start twice (same conversation), send message and confirm TMS write before reply.

Not done:
- Live sandbox E2E in this env.
- Eval rate limit.
Questions:
- None blocking.

## [layer 7] backend -> main
Changed:
- Added lib/llm/* (masking fail-closed, zod schema, Gemini/generic client, usage logging).
- Wired orchestrator fallback: only on rules-not-understood, never for address-expected/opt-out/human mode; invalid/low-confidence/down => rules-only/handoff.
- Added tests for mask/schema/client/engine hint path.

Check with:
- 
pm run typecheck && npm run lint && npm test
Not done:
- llm_usage cost/model columns (tokens only stored currently).
Questions:
- None.
## [layer 8 + fixes] backend/main -> reviewer
Changed:
- Added reminder worker (lib/service/reminders.ts) wired into tick; reminders claimed atomically (eminded_at + lease), opt-out/state/human/lock/inbound guards, fail-closed when phone_hash missing.
- Added keepalive table + tick ping ( 05_keepalive_ping.sql, lib/service/keepalive.ts) to keep Supabase active; insert+delete keeps table near-empty. Migration 005 applied.
- Fixed outbox batch tenant scoping: resolves TMS client per outbox row (stored tenant key) and only falls back to env client for matching env tenant/legacy rows.
- Hardened eval routes: rate limit + size checks; awb_required mapped to 400; eval start stores tenant key only after successful TMS lookup; AWB fast-path for idempotent start when TMS unavailable.
- Fixed LLM mask mojibake address markers (Hindi/Tamil/romanized).
Check with:
- 
pm run typecheck && npm run lint && npm test && npm run build
Not done:
- Reviewer/breaker review of this delta in progress.
- Batch-success customer message is still generic "team will confirm" (auditor finding; needs safe template-key persistence).
- Eval dedupe by client_id not supported (contract has no client_id).
Questions:
- None blocking.
