# Project Timeline Report

Generated: 2026-12-26 from git history (`git log --reverse --numstat`). The repository spans **22–26 Dec 2026** (5 calendar days), so the 7-day, 30-day and 90-day windows all cover the same full history.

## 7-day (20–26 Dec 2026)

| Date | Commits | Line changes | File changes | Focus |
|---|---|---|---|---|
| 2026-12-22 | 2 | +719 / −0 | 3 | Initial commit; PLAN and dataset added |
| 2026-12-23 | 41 | +18,967 / −310 | 174 | Scaffold + layers 1–5: Next.js/DB/health, TMS client, sync runtime, pure 4-language agent core, orchestrator/outbox/tick wiring, reviews |
| 2026-12-24 | 29 | +11,112 / −1,718 | 192 | Layers 6–11: eval hooks, masked LLM fallback, reminders/keepalive, ops + chat UI/APIs, dark mode, docs/diagrams, 25-case eval harness, CI, Supabase `pg_cron` every minute |
| 2026-12-25 | 14 | +10,182 / −1,594 | 145 | Checklist completion: migration 007 (`take_rate_limit`, `ops_users`/`ops_sessions`/`ops_login_attempts`), named agent logins + lockout, shared DB rate limits, payment/date localization + post-DONE reschedule, incremental chat polling, quick replies, canned replies, waiting alerts, analytics, AI summary, WhatsApp adapter, Next 16.5.3 + React 19 + zod 4 |
| 2026-12-26 | 2 | +292 / −649 | 21 | Telegram bot, Twilio voice, mock channel simulator + migration 008 (`telegram_links`); removed dead code, fixed lint and DB-gated tests |
| **Total (through `f1c43c0`)** | **88** | **+41,272 / −4,271** | **535** | Plus this docs refresh commit (live screenshots, diagram/SVG updates, README/codebase knowledge) |

### Milestones

- **Dec 22 — Planning:** repo initialised with PLAN.md and the NDR dataset.
- **Dec 23 — Core build (layers 1–5):** strict TypeScript app skeleton and schema, TMS client with retry/429/timeout/idempotency, bounded NDR sync + webhook trigger, rules-first pure agent (`lib/agent`) with four languages, conversation leases, save-intent → outbox → TMS write with stable idempotency keys. Two security/contract review passes fixed fail-closed crypto, address/pincode binding, and stale outbox reclaim.
- **Dec 24 — Pilot completeness (layers 6–11):** flag-gated eval routes, masked LLM fallback, reminders + keepalive + tick, ops auth/queue/detail/takeover, customer chat + demo launcher, UI overhaul, migration ledger (`schema_migrations`), encryption of outbox payloads, eval harness (25 adversarial cases, LLM off), GitHub Actions CI, Supabase `pg_cron` + Vault secret calling `/api/tick` every minute with verified HTTP 200.
- **Dec 25 — Checklist completion:** all 15 follow-up items closed — payment question answers, allowed-date explanations, Hindi/Tamil date formatting, post-DONE reschedule with re-confirmation (`reattempt_change`), agent login sessions with scrypt + lockout + shared password fallback, DB-backed shared rate limits, incremental chat polling (`after_id`) with merge + quick replies + order summary, safe canned replies, waiting-time alerts, env-gated masked AI summary, richer metrics/analytics, env-gated WhatsApp Cloud API, dependency/ESLint upgrades, dark-mode fixes.
- **Dec 26 — Channels + docs refresh:** Telegram bot (`lib/telegram`, migration 008 `telegram_links`), Twilio voice (`lib/twilio`, mock until creds), ops-auth mock simulator (`POST /api/ops/simulate`), pincode API; migration `008` applied on live Supabase; live screenshots re-captured in light/dark for README/docs; diagrams, README, `docs/diagrams.md`, `docs/codebase-knowledge.md` and handover docs refreshed.

## 30-day (27 Nov – 26 Dec 2026)

Identical to the 7-day total: the project began 22 Dec 2026, so 100% of commits fall in the last 7 days.

- 88 commits (plus docs refresh), +41,272 / −4,271 lines, 535 file changes.
- Peak day: **23 Dec 2026** (41 commits, +18,967 lines) — scaffold through layer 5.
- Final code size: 231 tracked files — 174 code files (~20.7k lines `.ts/.tsx/.css/.sql/.mjs`), 23 markdown docs (~2.8k lines), 34 assets/config files.

## 90-day (28 Sep – 26 Dec 2026)

Identical to the 7-day/30-day totals — the repository has no commits before 22 Dec 2026.

## Total

| Metric | Value |
|---|---|
| Project duration | 2026-12-22 → 2026-12-26 (5 days) |
| Commits | 88 through `f1c43c0`, 89 including this docs refresh |
| Line churn | +41,272 / −4,271 across 535 file changes (before docs refresh) |
| Tracked files | 231 (174 code, 23 docs, 34 assets/config) |
| Layers complete | Layers 1–11 implemented for pilot scope |
| User checklist | 15/15 done (baseline `9d93565`) |
| Database migrations | `001`–`008` applied on live Supabase (008 = `telegram_links`) |
| Tests | 61 test files: 58 pass + 3 DB-gated suites skip without `DATABASE_URL`; 366 tests pass, 14 skipped |
| Live deployment | `https://acciojobs-fde-project.vercel.app` — `/api/health` ok (`ENABLE_EVAL_HOOKS: true`, DB ok); `pg_cron` tick every minute |
| Channels | Chat links (live), WhatsApp Cloud API (env-gated), Telegram bot (env-gated), Twilio voice (env-gated, mock until creds), mock inbound simulator |

---
