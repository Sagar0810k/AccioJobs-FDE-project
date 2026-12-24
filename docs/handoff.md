# Handoff log

Layer-by-layer build notes for Dellivery NDR Rescue, using the handoff format from `AGENTS.md` / `PLAN.md §10`. Entries describe what changed at each step; see [docs/handover.md](./handover.md) for the final current state.

Format:

```
## [layer N] <from> -> <to>
Changed: ...
Check with: ...
Not done: ...
Questions: ...
```

---

## [layer 1] main -> user

Changed:
- Scaffolded Next.js 14 App Router + TypeScript strict + Tailwind + ESLint, env validation (`lib/env.ts`), Postgres pool/health (`lib/db`), initial migration `001_init.sql`, and migration runner.
- Added `/api/health`, basic landing page, placeholder `/ops`, `/demo`, `/c/[token]` routes; created `AGENTS.md`, `.opencode/agents/*`, `docs/handoff.md`, `docs/discovery.md`.

Check with:
- `npm run typecheck`
- `npm test`
- `npm run build`
- With DB configured: `npm run db:migrate`, open `/api/health` → `ok:true`, `db.ok:true`.

Not done (at this layer):
- Live Vercel deployment, Supabase credentials, and TMS/LLM secrets not yet wired.

Questions:
- Confirm package manager/deploy preferences (kept npm + Vercel + Supabase).

---

## [layer 2] backend -> reviewer

Changed:
- Built `lib/tms` client: retry/backoff, 429 `Retry-After`, timeout/abort handling, idempotency header support, 4xx terminal behavior, and tests with fake TMS responses.
- Added rate-limiter primitives and typed TMS request/response helpers.

Check with:
- `npm run typecheck && npm run lint && npm test` (TMS tests cover 429, 500, timeout, lost response).

Not done:
- Sync/orchestrator wiring, DB-backed rate limiter, tenant key storage.

---

## [layer 3] backend -> main/reviewer

Changed:
- Added bounded sync runtime (`lib/service/sync.ts`, `sync-db.ts`, `sync-runtime.ts`) with pagination cursor, normalized idempotent shipment upsert, and cursor reset-to-1 rescan on no-next-page.
- Added `/api/webhooks/tms` as an authenticated trigger (header auth preferred; body untrusted/ignored) and `/api/tick` (bearer/`x-cron-secret`, POST/GET) for bounded sync.
- Added migration `003_sync_runtime.sql` and tests for idempotent sync, webhook auth, tick route.

Check with:
- `npm run typecheck && npm run lint && npm test`
- Manual: POST `/api/tick` with header secret → counts; forged request → `401`.

Not done:
- Orchestrator/outbox worker, LLM, UI, reminders, tick scheduling.

Questions:
- Confirm cursor reset-to-1 for safe idempotent rescan (chosen).

---

## [layer 4] backend -> reviewer/main

Changed:
- Added pure agent core in `lib/agent/`: date/slot/yes-no/opt-out/address/language parsers, 4-language templates, and `handleMessage` state machine with confirmations.
- Added reason-specific openings, prepaid switch/RTO flows, abuse vs actionable handling, promise refusals, post-DONE handoff, pincode controls, LLM hint boundary.
- Review/hardening fixes: fail-closed crypto/hash, hashed tenant rate-limit identity, ADDRESS_ISSUE trap, negation, today-slot-past guard, confirmation conflict re-ask, stale pincode check binding, capability gating, template-driven replies, Unicode-safe templates.

Check with:
- `npm run lint && npm run typecheck && npm test`
- Review `docs/review-layers-1-4.md` (historical).

Not done:
- Orchestrator/outbox/lock/tick wiring, eval routes, LLM fallback, UI.

---

## [layer 5] backend -> main

Changed:
- Added migration `004_layer5_outbox_lock.sql` (outbox claim/retry fields, status constraint, indexes, events conversation id).
- Added `lib/service/orchestrator.ts` (conversation lease, `client_id` dedupe/replay, pure engine decision, save intent + outbox + event in a transaction before TMS call, success/unknown/terminal finalization, conflicting outcome handoff).
- Added outbox claim/retry logic, TMS executor (`retryable_unknown` vs terminal), and tick wiring; fixed Postgres savepoint issue on outbox unique conflict.

Check with:
- `npm run typecheck && npm run lint && npm test`
- DB-gated orchestrator/outbox/repo tests with `DATABASE_URL` (double send, timeout retry same key, terminal handoff).

Not done:
- Eval routes, LLM, reminders, active tick scheduler, UI.

Questions:
- Batch success reply generic safe confirmation (later changed to safe confirmed template).

---

## [layer 6] backend -> main

Changed:
- Added flag-gated `POST /api/eval/conversations` and `POST /api/eval/conversations/[id]/messages`.
- Added `lib/service/eval.ts`: locate NDR by AWB in TMS using supplied key, create/load same conversation for same NDR, store encrypted tenant key, dispatch messages through orchestrator; exact response shapes (`{ conversation_id, messages }`, `{ messages }`), never echo `tms_api_key`.
- Added route/service tests; later hardened with rate limits, body size checks, client_id dedupe, `awb_required` → 400.

Check with:
- `npm run lint && npm run typecheck && npm test && npm run build`
- With `ENABLE_EVAL_HOOKS=true`: repeat start → same `conversation_id`; message flow reaches TMS sandbox.

Not done (at this layer):
- Live sandbox E2E / live env flag; added later.

---

## [layer 7] backend -> main

Changed:
- Added `lib/llm/*`: strict masking (`lib/llm/mask`), zod output schema, provider client (Gemini/OpenAI-compatible env config), usage logging.
- Wired orchestrator fallback only when rules cannot decide; skipped for opt-out/address-expected/human mode; invalid/low-confidence/down → rules-only/handoff; fail closed if masking fails.

Check with:
- `npm run lint && npm run typecheck && npm test`
- Tests: masking fail-closed, schema validation, prompt contains no PII, model-off path works.

Not done:
- Cost/model columns beyond token logs (known limit).

---

## [layer 8] backend/main -> reviewer

Changed:
- Added atomic reminder worker (`lib/service/reminders.ts`) wired into tick: max one reminder per conversation, opt-out/human/lock/recent-inbound guards, fail-closed when phone hash missing.
- Added `005_keepalive_ping.sql` + keepalive insert/delete ping in tick.
- Fixed tenant-scoped outbox batch drain: resolves stored tenant TMS key per row, only env fallback for matching env tenant; missing credential is terminal failure.
- Hardened eval rate limits and LLM address-marker masking.

Check with:
- `npm run lint && npm run typecheck && npm test && npm run build`

Not done:
- Live tick scheduler; later configured with Supabase pg_cron.

---

## [layer 9] ui/backend -> main

Changed:
- Added ops auth (`lib/ops-auth.ts`: timing-safe password via `x-ops-password`, bearer, or Basic).
- Added `/api/ops/conversations` list/filter, detail, takeover/release, desk message, metrics routes; `/ops` queue UI with metrics/filters/search and `/ops/[id]` detail with messages, masked shipment context, takeover/reply and timeline.

Check with:
- `npm run lint && npm run typecheck && npm test && npm run build`
- Browser: login on `/ops`, filter queue, open detail, take over/reply/release.

Not done:
- Real channel integration (out of scope).

---

## [layer 10] ui/backend -> main

Changed:
- Added customer chat `/c/[token]` + `GET/POST /api/chat/[token]`: conversation history, rate-limited send, `client_id` dedupe, per-tenant TMS client resolution, worker fallback for env tenant, busy handling, STOP.
- Rebuilt `/demo` launcher and landing page copy; added `vercel.json` daily cron (`0 6 * * *`) for Hobby compatibility.
- Hardened webhook auth headers/no query logging, rate-limit isolation, outbox payload encryption/fail-closed, opt-out safeguards, migration ledger/advisory lock (`006`), evaluator/harness fixes, pincode minimization.

Check with:
- `npm run lint && npm run typecheck && npm test && npm run build`
- Live `/`, `/api/health`, `/c/<token>`, `/ops` verified in browser.

Not done (at this layer):
- Minute-level scheduler; eval harness + CI; final docs/images.

---

## [layer 11] main -> user (final)

Changed:
- Added `.github/workflows/ci.yml` (npm ci → lint → typecheck → test → build on push/PR to main).
- Added `evals/eval-harness.test.ts`: 25 adversarial rules-first cases with LLM disabled; removed stale broken `lib/agent/eval-harness.test.ts`.
- Fixed `clean()` in `lib/agent/address.ts` so trimmed address fields match parser contract.
- Added `scripts/setup-tick-cron.mjs`; configured live Supabase `pg_cron` + `pg_net` job `dellivery-tick` every minute, secret in Vault, `private.run_tick()` posting `/api/tick` with bearer auth. Verified job runs succeeded and HTTP 200.
- Fixed stale landing copy, added `app/icon.svg`; corrected `/demo` copy about eval start response (does not return chat token).
- Rewrote/cleaned ALL docs: `README.md`, `ARCHITECTURE.md`, `docs/discovery.md`, `docs/demo.md`, `docs/handover.md`, `docs/scheduler.md` (new), `docs/handoff.md`, `docs/ai-usage-log.md`, historical review docs; removed corrupted control chars/NUL bytes.
- Added docs visuals under `docs/images/`: `architecture.svg`, `one-turn-flow.svg`, `scheduling.svg`, `landing.png`, `customer-chat.png`, `ops-queue.png`, `ops-detail.png`, `ops-takeover.png`, `demo-launcher.png`.

Check with:
- `npm run lint`
- `npm run typecheck`
- `npm test` (all pass; DB-gated tests skip without `DATABASE_URL`)
- `npm run build`
- Live: `/api/health` ok, `/api/tick` 200, Supabase cron run details succeeded, browser screenshots captured.

Not done / manual actions remaining:
- Enable `ENABLE_EVAL_HOOKS=true` in Vercel Production and redeploy (live currently returns `404` for eval).
- Confirm GitHub Actions CI run on pushed commit (no GitHub token/gh CLI in shell to query checks).

Questions:
- None blocking. Optional follow-ups listed in `docs/handover.md`.
