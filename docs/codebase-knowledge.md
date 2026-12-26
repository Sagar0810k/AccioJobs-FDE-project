# Codebase knowledge map (read this before exploring)

Last updated: 2026-12-26. Compact map of files, contracts and conventions so future
sessions can avoid re-reading the whole repo. `graphify-out/` (generated, gitignored)
holds a code graph; use `graphify query "<question>"` / `graphify def NAME`.

## Commands & environment
- Windows PowerShell: `&&` is a parse error. One command per shell call; pass `workdir`.
- Node 24 / npm 11. Scripts: `npm test` (vitest run), `npm run typecheck`, `npm run lint` (eslint 9 flat config `eslint.config.mjs`), `npm run build`, `npm run db:migrate`.
- Stack: Next.js 16.5.3 (Turbopack build), React 19, zod 4.6.7, Tailwind 3, eslint 9 + eslint-config-next 16.5.3, vitest 2.
- Env (`lib/env.ts`, zod): `DATABASE_URL`, `TMS_BASE_URL`, `TMS_API_KEY`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `ENCRYPTION_KEY` (32-byte), `ENABLE_EVAL_HOOKS` (`"true"|"false"`, default `"false"`), `CRON_SECRET`, `OPS_PASSWORD`, `OPS_AGENT_USERS` (`username:password[:Display Name]`, comma/newline separated), `ENABLE_AI_SUMMARY` (default `"false"`), `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`. Cached via `getEnv()`, tests call `resetEnvCacheForTests()`.
- Channel env read directly from `process.env` (optional, documented in `.env.example`): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`; `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`.
- Live deployment (26 Dec 2026): `/api/health` returns `ok:true`, `env: {ENABLE_EVAL_HOOKS:true}`, `db:{ok:true}`; migrations `001`–`008` applied on Supabase (008 = `telegram_links`, 0 rows at apply time).
- Tailwind dark mode is `class`; theme tokens (`bg-paper`, `bg-surface`, `text-ink`, `text-muted`, `border-line`, `bg-accent`, `bg-accent-soft`, `text-ink-soft`) auto-adapt. Hardcoded palette utilities use `dark:` variants and/or `.dark .*` overrides in `app/globals.css` (covers `bg-red/amber/emerald/sky-50*`, `text-*-700/800/900/950`, `border-*`, and `/60`–`/95` opacity classes).
- ESLint config turns off `react-hooks/set-state-in-effect` (mount/auth data fetch + sessionStorage hydration after mount avoids SSR mismatch) and allows `_`-prefixed unused args.

## Layering (AGENTS.md rule 18)
Only `lib/tms` calls TMS; only `lib/llm` calls the model; only `lib/db` / repo modules use Postgres; channel adapters `lib/whatsapp`, `lib/telegram`, `lib/twilio` are the only places calling Meta/Telegram/Twilio. Agent core `lib/agent/engine.ts` is pure `(state, message, now) -> {state, replies, actions}` with `now` passed in.

## Files

### Agent (`lib/agent/`)
- `engine.ts`: `handleMessage(input)`; `AgentState { state, language, attempts, context{date,slot,line1,landmark,pincode,actionType,badPincodeCount,rescheduleOfDone?}, handoffReason }`; states `AWAIT_INTENT|AWAIT_DETAILS|AWAIT_CONFIRM|DONE|HANDOFF|CLOSED|OPTED_OUT`; actions `opt_out|reattempt|address_update|payment_mode|rto|handoff`. Order: STOP -> terminal check -> human-mode noop -> `DONE` (reschedule restarts reattempt flow with re-confirm; other changes handoff `post_done_change`) -> abuse -> promise-refusal -> AWAIT_CONFIRM yes/no -> address flow -> COD_NOT_READY prepaid/reschedule -> CUSTOMER_REFUSED keep/return -> payment question (COD amount > 0 => `pay_cod_amount`, prepaid/COD 0 => `pay_prepaid`, missing => handoff `payment_info_missing`) -> local date/slot parse (explains allowed dates for out-of-range/Sunday/"next Monday") -> LLM hint fallback -> not-understood (2 attempts => handoff). `formatDateForConfirm` localizes dates (`hi-IN`, `ta-IN`, `en-IN`). Uses `DEFAULT_BRAND_CONFIG` / passed `brandConfig` for INR formatting and promise checks.
- `date.ts`: IST helpers `istDateISO`, `isSundayIst`, `addDaysIso`, `resolveDeliveryDate({text,now})` (day after tomorrow/parso, tomorrow/kal, today/aaj, weekday names like "next Monday", specific dates; next week=7 => out_of_range; Sunday rejected), allowed-date list helper, `isSlotPastForDate`, `nextValidSlotForDate`.
- `templates.ts`: `t(lang,key,vars)`; langs `en|hinglish|hi|ta`; all keys present in every lang (tests in `templates.test.ts` assert coverage). New keys must be added to all 4 dicts + test list.
- `parse.ts`: `detectSlot`, `detectYesNo`, `detectOptOut`, `detectAbuse`, `detectPromiseRequest`, `detectPrepaidIntent`, `detectRescheduleIntent`, `detectReturnIntent`, `detectKeepIntent`, payment-question helpers, `hasDateMention`, `hasSlotMention`, `detectDateNegation`, `detectSlotNegation`, `hasActionableContent`; Hindi/Tamil keywords extended.
- `quick-replies.ts`: localized state/reason-aware quick reply chips that the parser understands.
- `address.ts`, `language.ts`: address parsing/serviceability helpers; `detectLanguage` (script detect, current language for <=3 chars; `Language = "en"|"hi"|"ta"|"hinglish"`).
- Deleted: `lib/agent/pincode-service.ts` (pincode check now lives in `lib/tms` client `checkPincode` + ops route).

### Brand (`lib/brand/`)
- `config.ts`: `BrandConfig` type (`name`, `defaultLanguage`, `fallbackLanguage`, `allowedActions`, `tone`, `templateOverrides`, `restrictedWords` incl. `refund`/`discount`/`free delivery`/`exact time`/`guarantee`, `costPerRescue` 150, `dateFormat`, `numberFormat`), `DEFAULT_BRAND_CONFIG`, `getBrandConfig()`, `getBrandConfigWithOverrides(overrides)`, `BrandConfigForm`, `brandConfigToForm(cfg)`. Pure/config only; `lib/brand/index.ts` barrel deleted.

### Services (`lib/service/`)
- `orchestrator.ts`: `handleInboundMessage(input)` accepts `conversationId?|publicToken?`, `clientId?`, `message`, `now`, `db?`, `tmsClient?`, `pincodeCheck?`, `llmConfig?` -> resolve conv -> lease -> opt-out checks -> dedupe insert customer msg (client_id) -> load `ShipmentContext {city,payment_mode,cod_amount,reason_code,phone_hash}` -> `handleMessage` -> pincode control (TMS `checkPincode`) -> LLM fallback only when `debug.reason==="not_understood"` and not address -> persist inbound/decision/state/outbox in tx -> execute TMS outbox inline -> DONE/`HANDOFF` states. `processOutboxBatch`, `finalizeOutboxConversation` reconcile async retries. Post-DONE reschedule uses outbox kind `reattempt_change` (one outcome per NDR guard preserved).
- `outbox.ts`: `OutboxKind = "outcome" | "opt_out" | "reattempt_change"`; idempotency key sha256; payload encrypted via `encryptJson`; `agentActionToTmsIntent(..., { postDoneReschedule })`; claims/status/retry helpers.
- `conversation-repo.ts`: conversations/messages/events/opt_outs CRUD. `listMessages(db,{conversationId,limit,afterId?})` (initial load latest 500 ascending; `afterId` returns only newer messages), `getChatOrderSummary` (brand, AWB, payment mode, COD amount, attempts, reason; no PII), `insertMessage` dedupes `(conversation_id, client_id)`, `appendEvent`.
- `ops-repo.ts`: `listConversationSummaries` (cursor paging, joins shipments brand/reason, subquery `last_message_at`), `getConversationDetail` (messages/events limit 1000, shipment payment_mode/cod_amount), `getOpsMetrics(db, now?)` -> contacted/resolved/rescued/pending_handoff + token/cost sums + `total_conversations`, `rescue_rate`, `handoff_rate`, `avg_resolution_minutes`, `outcomes{done,handoff,closed,opted_out,other}`, `daily` (UTC days contacted/resolved/rescued from `min(contacted_at)` or at least 90 days back; UI slices last 7/30/90 or all).
- `ops-actions.ts`: `takeoverConversation`, `releaseConversation`, `sendDeskMessage`; record `actor`/`actor_name` in event detail + message meta. `sendDeskMessageToWhatsApp` deleted (legacy WhatsApp stub).
- `ai-summary.ts`: `summarizeConversation(db,{conversationId,now,config?,fetchFn?})` env-gated on `ENABLE_AI_SUMMARY==="true"` (otherwise `not_found`), masks messages, calls `summarizeConversationWithLlm`, logs usage via `logLlmUsage`, appends `ai_summary` event (summary/key_points/next_step/model only, no raw messages).
- `whatsapp.ts`: `phoneHashCandidates(from)` (raw/digits/`+digits`/last-10/`+91`+10-digit hashed with `hmacSha256`), `findConversationForPhone`, `processWhatsAppInbound(db,{payload,now,config,fetchFn?,handleInbound?})` (dedupe `wa:<id>` client_id, orchestrator, send replies).
- `tms-executor.ts`: address update requires `line1 && landmark && city && pincode && isAddressComplete(...)` before calling `client.updateAddress`.
- `tick.ts`: `runTick` = sync + outbox drain + reminders + keepalive. `reminders.ts`, `sync*.ts`, `tms-runtime.ts`, `keepalive.ts`.
- `eval.ts`: eval start/message helpers; `lib/service/eval.test.ts`.

### Channels (`lib/whatsapp/`, `lib/telegram/`, `lib/twilio/`)
- `lib/whatsapp/webhook.ts`: `verifyWhatsAppChallenge` (timing-safe), `verifyWhatsAppSignature` (HMAC-SHA256 `x-hub-signature-256`), `parseWhatsAppInbound` (text messages only). `lib/whatsapp/client.ts`: `loadWhatsAppConfigFromEnv`, `sendWhatsAppText` (Graph API v20.0, errors coarse). All four `WHATSAPP_*` env vars required or webhook returns 404.
- `lib/telegram/index.ts`: `sendTelegramText(chatId, text, fetchFn?)` (no-op mock returning `true` without `TELEGRAM_BOT_TOKEN` unless `fetchFn` supplied; Bot API `sendMessage`, 4096-char cap); `processTelegramUpdate(db,{update,now,fetchFn?,handleInbound?})`: private chats only; `/start <public_token>` looks up conversation, upserts `telegram_links(chat_id → conversation_id)`, replies with last non-customer message (or connect prompt); normal text resolves link, dedupes `tg:<update_id>` via `messages.client_id`, runs orchestrator, sends replies.
- `lib/twilio/index.ts`: `CallResult`, `startCall(to, message, fetchFn?)`, `getCall(callSid, fetchFn?)` via Twilio REST (`Calls.json`, `Calls/{sid}.json`, Basic auth, `<Response><Say>…</Say></Response>` TwiML, no SDK). Mock until all three `TWILIO_*` vars set: `MOCK<timestamp>` `queued` / `completed` results.

### Ops helpers (`lib/ops/`)
- `canned-replies.ts`: `getCannedReplies(lang)` / `getCannedReplyById` safe en/hi/ta desk replies (no refund/discount/free-delivery/exact-time promises).
- `waiting-alerts.ts`: pure `getWaitingAlert(item, now)` (needs-human only; warn >=30m, urgent >=2h; timestamp fallback handoff_at -> last_message_at -> updated_at -> contacted_at -> created_at), `formatWaitingDuration`.

### Security & auth
- `lib/ops-auth.ts`: scrypt `hashPassword`/`verifyPassword`, `hashSessionToken` (sha256), `extractBearerToken`, `opsUnauthorizedResponse()`, legacy shared `isOpsAuthorized`.
- `lib/ops-auth-db.ts`: `authorizeOpsRequest(db, request, now)` (shared `OPS_PASSWORD` via header/bearer/basic without DB; named agent bearer token hashed and checked against active `ops_sessions` joined `ops_users`), `getSessionActor`, `loginOpsAgent`, `loginOpsSharedPassword` (shared username `__shared__`, constant-time compare, fail closed if env missing), `logoutOpsSession`, `ensureBootstrapOpsUsers`, `parseBootstrapUsers`, `hashClientIp`, lockout 5 fails/username or 20 fails/hashed IP per 15 min (429 `too_many_attempts` + `retry_after_s`), sessions 12h TTL.
- `lib/security.ts`: AES-256-GCM `encryptJson/decryptJson`, `hmacSha256` keyed by `ENCRYPTION_KEY` (fail closed).
- `lib/security-rate-limit.ts`: in-memory `checkRateLimit` (kept for unit tests/legacy) + `hashRateLimitKey` (sha256, no raw IP/token), `checkRateLimitShared(db,{key,limit,windowMs,now})` calls `take_rate_limit`, `checkRateLimitSharedSafe` fails closed (`unavailable: true` -> 503).
- `lib/tms/rate-limit.ts`: `createDbRateLimiter()` uses Postgres function `take_tms_token(tenant)` (28 tokens/60s).
- `lib/llm/*`: `client.ts` (`callLlmJsonPrompt` shared OpenAI/Gemini JSON call, `classifyIntentWithLlm`, `loadLlmConfigFromEnv`, `LlmIntentSchema` strict), `mask.ts` (`maskForLlm`), `summary.ts` (`OpsSummarySchema` strict, `buildOpsSummaryPrompt` fail-closed masking, `isUnsafeSummary`, `summarizeConversationWithLlm`), `usage.ts` (`logLlmUsage`), `schema.ts`.

### TMS (`lib/tms/`)
- `client.ts` `createTmsClient({baseUrl,apiKey,tenantId,limiter})` with reattempt/address/prepaid/rto/optOut/checkPincode + 8s timeout, nested `{data:...}` unwrap; `types.ts`.

### DB (`lib/db/`)
- `index.ts`: lazy `getPool()`, `dbHealthcheck()`, `withTransaction`.
- Migrations `001_init` (tenants, shipments, conversations, messages, outbox, events, opt_outs, llm_usage, tms_calls + `take_tms_token`), `002_sync_state`, `003_sync_runtime`, `004_layer5_outbox_lock`, `005_keepalive_ping`, `006_llm_usage_observability`, `007_ops_auth_rate_limits` (`rate_limit_buckets`, `take_rate_limit(p_key,p_limit,p_window_ms,p_now)`, `ops_users`, `ops_sessions`, `ops_login_attempts`), `008_telegram_links` (`telegram_links(chat_id pk, conversation_id → conversations)`). `scripts/migrate.mjs` applies sorted `*.sql`. Supabase mirrors live in `supabase/migrations/` (`20261225000700_ops_auth_rate_limits.sql`, `20261225000800_telegram_links.sql`).

### App routes
- Pages: `/` landing, `/demo` launcher, `/c/[token]` customer chat (incremental GET polling with `after_id`, merge by id/`client_id`, quick reply chips, order summary card, local pending/failed retry), `/ops` queue (named-agent or shared login, tabs, search, waiting-time banner + row badges, metric cards incl. rescue rate/avg resolution, date-range bar chart (7/30/90/All days), outcome breakdown, 30s refresh), `/ops/[id]` case detail (takeover/release/desk reply with actor, localized canned reply chips filling draft, AI summary card, timeline, shipment, 20s refresh).
- API: `GET/POST /api/chat/[token]` (GET `after_id`, `quick_replies`, `order_summary`, `client_id`; POST shared hashed rate limit 30/min/IP+token -> orchestrator, 429 retry-after, 503 fail closed), `/api/ops/auth/login|logout|me`, `/api/ops/conversations`, `/api/ops/conversations/[id]`, `.../takeover|release|messages`, `.../summary` (POST, ops auth, 404 when disabled/not found, 503 llm_unavailable, 422 unsafe/invalid), `/api/ops/metrics`, `/api/health`, `/api/tick` (CRON_SECRET), `/api/webhooks/tms` (CRON_SECRET -> bounded sync), `/api/webhooks/whatsapp` (GET verify handshake / POST HMAC signature -> inbound), `/api/eval/conversations` + `/api/eval/conversations/[id]/messages` (404 unless `ENABLE_EVAL_HOOKS==="true"`, then shared rate limit).
- New routes: `POST /api/webhooks/telegram` (404 unless `TELEGRAM_BOT_TOKEN` + `TELEGRAM_WEBHOOK_SECRET`; timing-safe `x-telegram-bot-api-secret-token` else 403; delegates to `processTelegramUpdate`), `POST /api/ops/simulate` (ops auth; body `{channel:"whatsapp"|"telegram", from, text}`; runs real inbound handlers with a capturing `fetch`, sends nothing externally, returns `{ok:true,mock:true,replies}`), `GET /api/pincode?pincode=` (ops auth; 6-digit zod check; hardcoded pilot list `110001`–`110010`, `400001`–`400010`, `560001`–`560010`; `{ok, serviceable, pincode}`; 400/500), `POST/GET /api/voice` (ops auth; POST `{to: E.164, message?}` validates `to` and `CA[0-9a-f]{32}|MOCK\d+`-style callSid, calls `startCall`; GET `?callSid=` calls `getCall`; 400/502).

### UI components
- `components/ops-header.tsx` (Brand, Home, Demo, Refresh, Sign out, Ops console link, DarkModeToggle; all `min-h-10 items-center`), `ops-login.tsx` (username + password, busy state, 429/503/401 messages), `site-header.tsx`, `brand.tsx`, `dark-mode-toggle.tsx`, `live-status.tsx`, `toast.tsx`, `site-footer.tsx`.
- `components/error-boundary.tsx` was deleted (unused).
- `lib/ui/ops-auth-client.ts`: `getStoredOpsAuth`/`storeOpsToken`/`storeOpsPassword`/`clearStoredOpsAuth`, `opsAuthHeaders`, `loginOps` (sessionStorage `ops_token`/`ops_user` or legacy `ops_password`), `logoutOps`.
- `lib/ui/chat-merge.ts`: `mergeServerMessages` merges pending/failed local messages with server rows and drops local echoes matching `client_id`.
- `lib/ui/format.ts`: `humanizeCode`, `formatLanguage`, `queueStatusLabel/Tone/Dot`, `eventLabel/Accent` (includes `ai_summary`), `formatAge/Time/Date/FullDate`, sender helpers.

### Docs & assets
- `README.md`, `ARCHITECTURE.md`, `docs/{discovery,demo,scheduler,diagrams,handover,codebase-knowledge,timeline-report,handoff,ai-usage-log}.md`; historical snapshots `docs/review-layers-1-4.md`, `docs/compatibility-layers-1-5.md`, `docs/feature-improvements-brainstorm.md`.
- `docs/images/`: 14 live PNG screenshots (`landing`, `landing-dark`, `customer-chat`, `customer-chat-order`, `customer-chat-dark`, `ops-login`, `ops-queue`, `ops-analytics`, `ops-queue-list`, `ops-console-dark`, `ops-detail`, `ops-takeover`, `demo-launcher`, `demo-launcher-form`), 3 SVG diagrams (`architecture.svg`, `one-turn-flow.svg`, `scheduling.svg`), and 10 `*-live.txt` live-state snapshots (updated 2026-12-26).

## Tests
Vitest, node env, include `**/*.test.ts`. **62 test files: 58 pass + 4 DB-gated suites skip without `DATABASE_URL` (396 passed, 23 skipped; verified 2026-12-26).** DB-gated suites: `lib/service/conversation-repo.db.test.ts`, `lib/service/orchestrator.db.test.ts`, `lib/service/outbox.db.test.ts`. Coverage includes agent engine suites (base/flows/llm/hardening/blockers/confirm-date/address/payment-dates), date/templates/parse/language/quick-replies, security/auth/rate-limit/ops-auth-db, ops-repo/ai-summary/whatsapp/outbox/sync/tick/reminders, chat/eval/ops/auth-summary/whatsapp route tests, chat-merge, canned-replies, waiting-alerts, `lib/twilio/index.test.ts` (mock call/status). `evals/eval-harness.test.ts` test 22 expects post-DONE reschedule to reattempt (update if behaviour changes).

## User checklist (source of truth — saved 2026-12-25)

These are the exact remaining items the user asked to finish (baseline commit `9d93565`).
All 15 items are now DONE (with the manual env notes called out).

1. **Limit password attempts** — DONE. DB-backed `ops_login_attempts` lockout: 5 fails/username or 20 fails/hashed IP per 15 min -> 429 `too_many_attempts` + `retry_after_s`; successful login clears username failures; locked attempts not recorded; login UI shows minutes. Tests: `lib/ops-auth-db.test.ts`, `app/api/ops/auth/login/route.test.ts`.
2. **Upgrade Next.js** — DONE. Next 16.5.3, React 19.3.1, zod 4.6.7; `npm audit --omit=dev` = 0 vulns; eslint 9 + eslint-config-next 16.5.3 + flat `eslint.config.mjs`; typecheck/lint/test/build pass. Dev-only audit findings remain in dev tooling.
3. **Dark mode on chat/ops** — DONE. `dark:` variants, `.dark` overrides incl. `/60`–`/95` opacity classes, metric cards, header alignment, duplicate filter chips removed, `ErrorBoundary` deleted.
4. **Answer "how much do I pay?"** — DONE. Shipment payment_mode/cod_amount passed to engine; COD amount vs prepaid vs missing (handoff `payment_info_missing`); localized safe templates; tests in `engine.payment-dates.test.ts`.
5. **Explain allowed dates for "next Monday"** — DONE. Weekday/specific-date parsing + allowed-window explanation in `date.ts`/`engine.ts`/`templates.ts`; tests in `engine.payment-dates.test.ts`, `date.test.ts`.
6. **Hindi and Tamil dates** — DONE. `formatDateForConfirm` + allowed-date lists use `hi-IN`/`ta-IN`/`en-IN`; tests in `engine.payment-dates.test.ts`, `date.test.ts`.
7. **Reschedule after confirming** — DONE. Post-DONE reschedule restarts reattempt flow with `context.rescheduleOfDone` and re-confirmation; outbox kind `reattempt_change` (`agentActionToTmsIntent(..., {postDoneReschedule})`); non-reschedule post-DONE changes still handoff `post_done_change`; `engine.flows.test.ts` + eval harness updated.
8. **Turn off eval hooks** — DONE/ENV. `ENABLE_EVAL_HOOKS` is `"true"|"false"` default `"false"`; routes return 404 unless `"true"`. Live currently `true` (verified 26 Dec 2026 via `/api/health`); set `false`/remove in Vercel Production and redeploy to disable.
9. **Agent logins** — DONE. Migration 007 (`ops_users`/`ops_sessions`/`ops_login_attempts`), scrypt hashes, login/logout/me routes, 12h bearer sessions, actor recorded on takeover/release/desk messages, `OPS_AGENT_USERS` bootstrap, shared `OPS_PASSWORD` fallback, both ops pages + login card wired via `lib/ui/ops-auth-client.ts`. Tests: `ops-auth-db.test.ts`, `ops-auth.test.ts`, login/logout route tests.
10. **Shared rate limits** — DONE. `take_rate_limit` SQL function + `checkRateLimitShared`/`Safe` + `hashRateLimitKey`; chat POST, eval routes, ops login use shared buckets; fail closed 503. Tests: `security-rate-limit.test.ts`, chat route tests, eval route tests, login route tests.
11. **Delete `ErrorBoundary`** — DONE (deleted unused `components/error-boundary.tsx`).
12. **Fetch only new messages** — DONE. `GET /api/chat/[token]?after_id=` + repo `listMessages(afterId)`; chat UI incremental polling + `mergeServerMessages` by id/`client_id`, local pending/failed retry; route tests.
13. **Quick replies + order summary in chat** — DONE. `lib/agent/quick-replies.ts` localized chips; GET returns `quick_replies`, `order_summary`, `client_id`; UI chips + summary card. Tests: `quick-replies.test.ts`, chat route tests, `chat-merge.test.ts`.
14. **Queue search exists; canned replies + waiting-time alerts** — DONE. Search kept. `lib/ops/canned-replies.ts` (en/hi/ta, safe) wired as click-to-fill chips in `/ops/[id]` (disabled when reply blocked/busy; desk messages record actor). `lib/ops/waiting-alerts.ts` pure helper takes `now`; `/ops` shows banner + row badges (warn 30m, urgent 2h, needs-human only). Tests: `canned-replies.test.ts`, `waiting-alerts.test.ts`.
15. **AI summaries, analytics, WhatsApp** — DONE (config-gated where creds are needed). AI summary: `lib/llm/summary.ts` + `lib/service/ai-summary.ts` + POST `/api/ops/conversations/[id]/summary` + UI card; masked messages, strict zod schema, promise guard, usage logged, `ai_summary` event; disabled -> 404. Analytics: `getOpsMetrics(db, now)` rescue rate, handoff rate, avg resolution, outcomes, daily counts (since first contact, at least 90 days); `/ops` metric cards + date-range bars (7/30/90/All days, default 7) + outcome breakdown. WhatsApp: `lib/whatsapp/webhook.ts`, `lib/whatsapp/client.ts`, `lib/service/whatsapp.ts`, `GET/POST /api/webhooks/whatsapp`; GET verify handshake, POST HMAC signature, parse inbound, phone-hash -> conversation, `wa:<id>` dedupe, send replies; all env-gated (`WHATSAPP_*`), tests with mocks. No real creds shipped.

Also requested earlier and done:
- Save codebase knowledge to this MD file (`docs/codebase-knowledge.md`) — done.
- Use `@graphify` to learn codebase — done (`graphify-out/` generated, gitignored).
- Fix duplicate status filter buttons and "Ops console" header link alignment — done.

## Post-checklist additions (26 Dec 2026)
- **Telegram bot** (`lib/telegram/index.ts`, `POST /api/webhooks/telegram`, migration `008_telegram_links.sql`): `/start <public_token>` links private chat → conversation in `telegram_links`, replays last non-customer message, `tg:<update_id>` dedupe, Bot API replies; 404 until `TELEGRAM_BOT_TOKEN` + `TELEGRAM_WEBHOOK_SECRET` set, timing-safe secret header check; mock send helper without token.
- **Twilio voice** (`lib/twilio/index.ts`, `POST/GET /api/voice` ops auth): REST `<Say>` call + status lookup, no SDK; mock `MOCK…` results until all three `TWILIO_*` vars set; `lib/twilio/index.test.ts`.
- **Mock channel simulator** (`POST /api/ops/simulate`, ops auth): runs WhatsApp/Telegram inbound through the real handlers with a capturing `fetch` (nothing leaves the server), returns `{ok:true, mock:true, replies}`.
- **Pincode API (ops auth)** `GET /api/pincode?pincode=` checks 6-digit pincode against pilot list; `lib/agent/pincode-service.ts` deleted (dead code).
- **Brand config** (`lib/brand/config.ts`) centralizes name/tone/allowed actions/restricted words/₹150 `costPerRescue`/date+number formatting; `lib/service/ops-actions.ts` dropped unused `sendDeskMessageToWhatsApp`; removed stray `build.log`/`test.log`.
- Migration `008` applied on live Supabase; live `/api/health` confirms `ENABLE_EVAL_HOOKS: true`.
- Docs refresh: 14 live screenshots (light/dark), updated SVG diagrams, `docs/diagrams.md` mermaid flows, `docs/timeline-report.md` filled from git history, `docs/codebase-knowledge.md`, `README.md`, `ARCHITECTURE.md`, `docs/demo.md`, `docs/scheduler.md`, `docs/handover.md`, `docs/handoff.md`, `docs/ai-usage-log.md`.

## Gotchas
- Orchestrator sets persisted state to `AWAIT_CONFIRM` for action turns until TMS succeeds; `DONE` only after TMS ok. Outbox allows one `outcome` per NDR; post-DONE reschedule uses `reattempt_change` so the guard still protects first writes.
- `messages` rows returned by `/api/chat/[token]` intentionally exclude meta; keep response shape backward compatible when adding fields.
- Eval routes must return 404 when hooks disabled. Health endpoint exposes only `{ok, service, time, env:{ENABLE_EVAL_HOOKS}, envError, db}`.
- No PII in logs/LLM payloads; `maskForLlm`; intent LLM receives only masked message + reasonCode; ops summary receives only masked message bodies + language/reasonCode.
- Agent rule: every bug fix needs a test; validate at boundaries with zod; pass `now` in.
- Next 16 route handlers: `params` is a Promise; existing routes accept `{ params: { id: string } | Promise<{ id: string }> }`.
- `getOpsMetrics` daily query uses UTC dates via `now.toISOString().slice(0,10)`.
- `lib/ops-auth-db.ts` computes a dummy scrypt hash at module load (~100ms) to equalize unknown-user login timing.
- Telegram webhook returns 404 unless both `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` are set; provider webhooks must never be erroring noisily before credentials exist.
- `lib/twilio` and `lib/telegram` read env directly at call time (not via cached `getEnv()`), so tests can toggle `process.env` per case; `lib/env.ts` validation does not cover them.
- `lib/ops/simulate` is intentionally mock-only: it injects fake metadata (`phone_number_id: "mock"`) and passes a capture `fetch`, so WhatsApp config env is not required for simulation.
- `/api/ops/simulate` and other ops routes use `new Date()` at the route boundary (core stays pure; `now` passed into helpers).
