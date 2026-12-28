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

---

## [layer 12] main -> user (checklist completion)

Changed:
- Agent: payment question answer from shipment COD/prepaid context (`pay_cod_amount`, `pay_prepaid`, `payment_info_missing` handoff); weekday/specific-date parsing + allowed-date explanation for "next Monday"/Sunday/out-of-range; localized date formatting for `hi`/`ta`/`en`; post-DONE reschedule restarts reattempt flow with re-confirmation and outbox kind `reattempt_change`; localized state/reason quick replies (`lib/agent/quick-replies.ts`); Hindi/Tamil parser keywords.
- Ops auth + rate limits: migration `007_ops_auth_rate_limits.sql` (+ Supabase mirror) with `rate_limit_buckets`, `take_rate_limit`, `ops_users`, `ops_sessions`, `ops_login_attempts`; scrypt agent passwords, 12h bearer sessions, login lockout (5/username, 20/hashed IP per 15 min), `OPS_AGENT_USERS` bootstrap, shared `OPS_PASSWORD` fallback; `/api/ops/auth/login|logout|me`; all ops routes use `authorizeOpsRequest`; desk actions record actor; shared hashed rate limiter on chat/eval/login routes with fail-closed 503; login card + both ops pages wired (`lib/ui/ops-auth-client.ts`).
- Chat: `GET /api/chat/[token]` supports `after_id` and returns `quick_replies`, `order_summary`, `client_id`; chat UI incremental polling + merge (`lib/ui/chat-merge.ts`), chips, order summary card, pending/failed retry, 409/429/503/404 handling.
- Ops console: localized safe canned replies (click-to-fill chips in case detail); waiting-time alerts banner + row badges (pure helper, `now` passed in; warn 30m/urgent 2h; needs-human only); richer metrics (rescue rate, handoff rate, avg resolution, outcomes, 7-day daily counts) with metric cards, 7-day bars and outcome breakdown; env-gated AI summary card + POST `/api/ops/conversations/[id]/summary` (masked messages, strict zod schema, promise guard, usage logged, `ai_summary` event, 404 when disabled, 503 when LLM unavailable).
- WhatsApp Cloud API (env-gated): `lib/whatsapp/webhook.ts` (verify handshake, HMAC-SHA256 signature, inbound text parse), `lib/whatsapp/client.ts` (Graph API send), `lib/service/whatsapp.ts` (phone-hash candidates -> conversation, `wa:<id>` dedupe, orchestrator, replies), `GET/POST /api/webhooks/whatsapp`.
- Platform: Next 16.5.3 + React 19 + zod 4.6.7; eslint 9 + eslint-config-next 16.5.3 flat config (`eslint.config.mjs`, `.eslintrc.json` removed, `lint` = `eslint .`); dark mode token/opacity overrides and queue layout fixes; `components/error-boundary.tsx` deleted; `.env.example`, README, `docs/codebase-knowledge.md`, AI usage log updated.

Check with:
- `npm run lint`
- `npm run typecheck`
- `npm test` (57 test files passed, 364 tests; 3 DB-gated suites skip without `DATABASE_URL`)
- `npm run build` (Next 16.5.3)
- Apply migration `007` on Supabase before relying on login sessions/shared rate limits; set `OPS_AGENT_USERS` (optional), `ENABLE_AI_SUMMARY=true` + `LLM_*` (optional), `WHATSAPP_*` (optional) in Vercel.

Not done / manual actions remaining:
- Vercel production env: keep `ENABLE_EVAL_HOOKS=false`; set `OPS_AGENT_USERS`/`ENABLE_AI_SUMMARY`/`WHATSAPP_*` only when needed and redeploy.
- Live deployment verification of the new UI/routes not run in this session (no deploy performed here).
- DB-gated integration suites still require `DATABASE_URL`; real WhatsApp/AI-summary calls need real credentials.

Questions:
- None blocking.

---

## [layer 13] main -> user (Telegram, Twilio voice, mock channels, DB tests)

Changed:
- Telegram bot: `lib/telegram/index.ts` (`sendTelegramText` mock/no-op without `TELEGRAM_BOT_TOKEN`; `processTelegramUpdate` handles `/start <public_token>` → upsert `telegram_links`, replays last non-customer message, private chats only, `tg:<update_id>` dedupe, orchestrator, Bot API replies) + `POST /api/webhooks/telegram` (404 unless both `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET`; timing-safe `x-telegram-bot-api-secret-token`, 403 on mismatch).
- Twilio voice: `lib/twilio/index.ts` (`startCall`/`getCall` over REST `Calls.json`/`Calls/{sid}.json`, Basic auth, `<Response><Say>…</Say></Response>` TwiML, no SDK; mock `MOCK…` results until `TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN`/`TWILIO_FROM_NUMBER` set) + `POST/GET /api/voice` behind ops auth (E.164 `to` + callSid validation, 400/401/502).
- Mock simulator: `POST /api/ops/simulate` (ops auth; `{channel:"whatsapp"|"telegram", from, text}` runs the real inbound handlers with a capturing `fetch`, sends nothing externally, returns `{ok:true, mock:true, replies}`).
- Ops-auth pincode route `GET /api/pincode?pincode=` (6-digit check against pilot list `110001`–`110010`, `400001`–`400010`, `560001`–`560010`; 400/401).
- Migration `008_telegram_links.sql` (+ Supabase mirror `20261225000800_telegram_links.sql`) adding `telegram_links(chat_id, conversation_id)`; applied to live Supabase via `npm run db:migrate` (verified `schema_migrations` lists `001`–`008`).
- Cleanup: deleted `lib/agent/pincode-service.ts`, `lib/brand/index.ts`, unused `sendDeskMessageToWhatsApp` in `lib/service/ops-actions.ts`, and stray `build.log`/`test.log`; trimmed `lib/telegram`/`app/api/voice`/`app/api/pincode` dead code; fixed `lib/twilio/index.test.ts`; fixed outdated DB test expectations in `lib/service/orchestrator.db.test.ts`; WhatsApp inbound lookup adds `+<digits>` hash candidate; address update requires complete `line1 && landmark && city && pincode`.
- `.env.example` documents `TELEGRAM_*` and `TWILIO_*`.

Check with:
- `npm run lint`
- `npm run typecheck`
- `npm test` (61 test files: 58 passed + 3 DB-gated suites skip without `DATABASE_URL`; 366 passed, 14 skipped)
- `npm run build`
- `npm run db:migrate` (live DB now has `001`–`008`)
- Live smoke: `/api/health` ok (`db.ok:true`); `/api/pincode` and `/api/voice` return `401` unauthenticated; `/api/ops/simulate` returns `405` on GET; `POST /api/webhooks/telegram` returns `404` while `TELEGRAM_*` unset.

Not done / manual actions remaining:
- Provider credentials (`TELEGRAM_*`, `TWILIO_*`) not set in Vercel; adapters stay mock/capture until configured.

Questions:
- None blocking.

---

## [layer 14.5] main -> user (resume-ready quantified claims docs)

Changed:
- Added `docs/resume-claims.md`: quantified resume claims in "Accomplished X, measured by Y, by doing Z" format across 11 areas (engineering delivery, testing/reliability, eval/accuracy, safety/PII/security, write-back/retry, reach/latency, multilingual product, ops product/metrics, channels/integrations, deployment/operations, code quality), plus a copy-ready resume bullet bank and a sources/verification table mapping each claim to its doc/file. All figures sourced from PLAN.md, README.md, ARCHITECTURE.md, docs/timeline-report.md, docs/codebase-knowledge.md and git history (verified 26 Dec 2026).
- Added "Key quantified achievements (resume-ready)" section to `README.md` with 9 copy-ready bullets linking to `docs/resume-claims.md`.

Check with:
- Figures match docs/timeline-report.md (88 commits, +41,272/−4,271, 535 files, 5 days), docs/codebase-knowledge.md (396 tests, 62 files, 23 skipped), README (25/25 eval cases, 4 languages, 97+ templates/lang).

Not done:
- None for this task.

Questions:
- None blocking.
- Captured live screenshots from `https://acciojobs-fde-project.vercel.app/` in light + dark mode (landing, customer chat confirm/order/dark, ops login/queue/analytics/queue-list/dark/detail/takeover, demo launcher + form) and copied into `docs/images/` (14 PNGs total).
- Updated `README.md`: screenshot gallery, env table (`TELEGRAM_*`, `TWILIO_*`, eval flag live `true`), routes (`/api/webhooks/telegram`, `/api/pincode`, `/api/voice`, `/api/ops/simulate`), migrations `001`–`008`, test counts (61 files: 58 pass + 3 skip; 366/14), feature status rows, live smoke note, docs list incl. `docs/timeline-report.md`, removed duplicate AI-usage paragraph.
- Updated `ARCHITECTURE.md`: status 26 Dec, eval hooks enabled live, layer boundaries (`lib/whatsapp`, `lib/telegram`, `lib/twilio`, `lib/ops`, `lib/brand`), channels & mock mode section, migrations `001`–`008`, `telegram_links`/`rate_limit_buckets`/`ops_*` tables, trade-offs/known limits.
- Updated `docs/demo.md` (new screenshot grid, eval hooks already ON, named-agent login, mock-channel/voice/pincode demo block, checklist), `docs/scheduler.md` (eval hooks live `true` + enable/disable runbook, env table), `docs/handover.md` (status, manual actions, migrations, channels, post-checklist additions), `docs/diagrams.md` (fresh mermaid flows: rescue loop, ops auth + lockout, eval gating, channel fan-in, timeline, architecture; asset tables), `docs/timeline-report.md` (filled from git history: 88 commits, +41,272/−4,271, 535 file changes across 22–26 Dec 2026), `docs/codebase-knowledge.md` (26 Dec refresh incl. new channels/routes/migrations/tests), `docs/images/architecture-live.txt`/`scheduling-live.txt` live-state refresh, `docs/discovery.md` out-of-scope note.
- Updated SVG diagrams: `docs/images/architecture.svg` (routes `/api/pincode` `/api/voice` `/api/ops/simulate` `/api/webhooks/*`, new tables incl. `telegram_links`, ops auth, channel footer), `docs/images/scheduling.svg` (env-gated mock channel note); validated all 3 SVGs as well-formed XML.

Check with:
- XML parse check on `docs/images/{architecture,scheduling,one-turn-flow}.svg`
- Stale-string scan across `*.md` + `docs/images/*-live.txt` (no `currently false`, `001`–`006`/`007` ranges, `57 test files`, `364`, `future` channels)
- Image reference check: every `docs/images/*.png` linked from README/docs exists
- Live `/api/health` recorded (`ok:true`, `ENABLE_EVAL_HOOKS:true`, `db.ok:true`)

Not done / manual actions remaining:
- GitHub Actions CI status still unchecked from this shell.
- Real provider credentials remain optional/manual in Vercel.

Questions:
- None blocking.
