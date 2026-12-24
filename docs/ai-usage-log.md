# AI Usage Log

Track meaningful AI assistance during the build (what was asked, what was kept/changed, and how it was verified).

| Date | Tool | What I asked | What I kept | What I changed | How I checked |
|---|---|---|---|---|---|
| 2025-12-23 | OpenCode (GPT-5.2) | Read PLAN.md and summarize requirements | Plan summary and constraints as source of truth | N/A | Cross-checked against PLAN.md sections |
| 2025-12-23 | OpenCode (GPT-5.2) | Create AGENTS.md and .opencode agent files from plan | Agent role definitions and working rules | Minor formatting/structure cleanup | Compared with PLAN.md §1 and §10 |
| 2025-12-23 | OpenCode (GPT-5.2) | Scaffold Layer 1 (Next.js/TS/Tailwind/DB/health) | Project structure, env validation, DB migration, health route | Manual adjustments to keep scope minimal | `npm run typecheck`, `npm test`, `npm run build`, live `/api/health` |
| 2025-12-23 | OpenCode (GPT-5.2) | Add Supabase setup helpers and docs | Supabase CLI/config/migration copy, SSR helper files, README/ARCHITECTURE/discovery drafts | Kept secrets out of git; docs marked partial status honestly | Typecheck/tests/build; DB migration + health endpoint verification |
| 2025-12-23 | OpenCode (GPT-5.2) | Implement Layer 2 TMS client with TDD | Retry/backoff, 429 Retry-After, timeout, idempotency-key header, rate-limit helper | Fixed timeout test to simulate real retry; hardened 4xx/no-retry cases | itest TMS tests (429/500/timeout/lost response), typecheck/lint |
| 2025-12-23 | OpenCode (GPT-5.2) | Implement Layer 3 sync foundation | Sync pagination cursor, normalized upsert, webhook stub secret check | Ignored webhook body as untrusted hint; encrypted/hashed customer fields in sync DB helper | itest sync test (idempotent upsert), typecheck/lint |
| 2025-12-23 | OpenCode (GPT-5.2) | Implement Layer 4 agent core slices | Date/slot/yes-no/opt-out/address/language parsers, templates, engine state transitions | Fixed unknown-message bug (was not handing off), fixed template literal mangling, added Sunday/out-of-range/address confirm guards | itest agent tests, full typecheck/lint/test suite |
| 2025-12-23 | OpenCode (GPT-5.2) | Layer 4 backend subagent slice (prepaid/RTO/abuse/promise/openings) | New parse/template/engine rules + tests | Kept core pure; added control/debug shapes; pending reviewer/breaker hardening | 
pm run typecheck, 
pm test, 
pm run lint |
| 2025-12-23 | OpenCode (GPT-5.2) | Parallel architect+reviewer+breaker hardening reviews | Consolidated review doc with go/no-go and ordered fixes | Did not start Layer 5; identified fail-closed PII/key and agent-core edge-case blockers | Review findings recorded in docs; lint/typecheck/tests passing |
| 2025-12-23 | OpenCode (GPT-5.2) | Blocker-1 security fix (subagent backend) | Fail-closed ENCRYPTION_KEY/hash/encrypt, PII upsert guard, hashed TMS tenant rate-limit key | No migration for old raw-key rate-limit rows; env now requires ENCRYPTION_KEY | 
pm run typecheck && npm run lint && npm test (65 tests) |
| 2025-12-23 | OpenCode (GPT-5.2) | Blocker-2 Layer 4 core fixes (subagent backend) | Address trap/negation/today-slot-over/confirm-conflict/pincode binding/capability gating + tests | Some English replies/capability gaps remain; no orchestrator yet | 
pm run typecheck && npm run lint && npm test (84 tests) |
| 2025-12-23 | OpenCode (GPT-5.2) | Layer 5 orchestrator/outbox/tick (subagent backend + main fix) | Lease+d edupe+tx intent+TMS executor+outbox drain+tick wiring | Fixed PG savepoint bug on outbox unique conflict; DB-gated tests needed longer timeout on remote DB | typecheck/lint/test pass; orchestrator DB tests pass with env+timeout |
| 2025-12-23 | OpenCode (GPT-5.2) | Cross-layer compatibility review (reviewer subagent) | Saved compatibility report; identified STOP/opt-out, pincode-control wiring, stuck processing reclaim, dedupe-empty-replies, eval-key tenancy gaps | No code fixes applied yet | build pass; reviewer findings documented |
## 2026-03-13 (review pass)
- Used skills: erification-before-completion, systematic-debugging, equesting-code-review (loaded before verification/review pass).
- Verified with fresh commands: 
pm run lint, 
pm run typecheck, 
pm test, 
pm run build (build passed; tests/lint/typecheck passing in this session).
- Dispatched reviewer subagent for commits 7c0e878..007e45d to check eval/chat/outbox/auth/PII regressions.
