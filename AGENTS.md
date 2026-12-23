# AGENTS.md — Dellivery NDR Rescue

Read `PLAN.md` fully before building. This file holds the working principles (from PLAN.md §1).

## Product
1. **Rescue, don't chat.** Every message must move towards an outcome or a human.
2. **One question per message.** Two questions get one answer.
3. **Confirm before writing.** No TMS outcome write without a clear yes. STOP is the exception: act at once.
4. **When unsure, ask once more, then hand over.** A wrong reschedule costs more than a handoff.
5. **The desk can always see why.** No hidden decisions.

## Agent
6. **The model reads, code decides, templates speak.** The model returns structured data only.
7. **Rules first.** STOP, yes/no, dates, pincodes never depend on the model.
8. **The model's output is untrusted input.** Validate it against a schema. Invalid means "not understood".
9. **Never promise** refunds, discounts, free delivery or an exact time.

## Reliability
10. **Save the intent, then act, then record the result.**
11. **Every write is safe to repeat.** Same intent, same Idempotency-Key.
12. **A timeout means "unknown", not "failed".** Retry with the same key.
13. **Constraints in the database**, not only in code.
14. **No state in server memory.** Any instance can serve any request.

## Safety
15. **Send the model the minimum.** No name, phone or address.
16. **Log ids, not people.**
17. **Fail closed:** if masking or validation fails, don't call the model.

## Code
18. **One job per folder.** Only `lib/tms` talks to the TMS, only `lib/llm` to the model, only `lib/db` to Postgres.
19. **The core is pure:** `(state, message, now) -> {state, replies, actions}`.
20. **Pass `now` in.** Never read the clock inside logic.
21. **TypeScript strict**, validate at every boundary (zod).
22. **Smallest thing that works.** No queue, framework or abstraction until a test or number asks for it.
23. **Every bug becomes a test** before it is fixed.

## Working with AI
24. One layer per session.
25. Read every diff.
26. If you can't explain it, don't commit it.
27. Keep an AI usage log as you go.
28. Every layer/step: test and check for real bugs that can break code; hard-check edge cases/failure modes; prioritize scalability and maintainability; maximize safe utilization of each layer before moving on.

## Definition of done for any task
Tests pass, build passes, checked on the deployed URL, no PII in logs, handoff note written, committed.

## Working protocol (PLAN.md §10)
- Subagents start fresh and report to the main agent; shared memory is `AGENTS.md` and `docs/handoff.md`.
- One layer per session. Only one agent edits a file at a time.
- Handoff format:
  ```
  ## [layer N] <from> -> <to>
  Changed: ...
  Check with: ...
  Not done: ...
  Questions: ...
  ```
- The main agent reads the note and passes it on. Disagreements go to you, with both options. Two fix rounds at most, then you decide.
