# Discovery (Pilot) — Dellivery NDR Rescue

## Users

| User | What they need | Current pain |
|---|---|---|
| Customer | Simple way to get a parcel delivered after a failed attempt | Missed calls, bad timing, language mismatch |
| NDR desk agent (Fatima/team) | Clear queue of what needs action and ability to take over | Spreadsheet/manual calling, low reach (~35%) |
| Ops head (Ritu) | Lower RTO and visibility into rescue performance/cost | No live metrics, delayed interventions |
| Brand | Safe, policy-compliant communication | Risk of unauthorized promises/discounts |

## Today (as-is flow)

1. COD shipment fails its first delivery attempt (NDR created).
2. NDR lands in a spreadsheet/work queue.
3. Desk agent manually calls the customer.
4. Contact often happens late, after the courier marks the RTO path.
5. Outcome is inconsistently captured and not quickly visible to ops.

**Observed constraints from kickoff/brief:** TMS is flaky (500s), webhooks can drop events, limit is 30 req/min/key, retries can double-book without idempotency, replies are multilingual (English/Hinglish/Hindi script/Tamil), and legal/safety constraints forbid false promises or messages after opt-out.

## After (pilot flow)

Failed attempt → NDR event/webhook or polled sync → chat link opened in the customer's language within 30 minutes → customer picks a slot, fixes an address, switches to prepaid, requests RTO, or opts out → confirmed outcome written to TMS with an idempotency key → ops desk sees the timeline/metrics; anything unclear goes to a human queue.

Build status and diagrams: [README.md](../README.md) · [ARCHITECTURE.md](../ARCHITECTURE.md).

## Metrics (targets and definitions)

### Client targets (4 weeks)

- **RTO rate (pilot brands):** 31% → below 24%
- **Re-attempt success:** > 70%
- **Median time to resolve:** < 2 hours
- **Contact within 30 minutes** of the failed attempt

### Product metrics (system)

- **Contacted:** conversation with opening sent
- **Resolved:** reached outcome confirmed by TMS
- **Rescued %:** (reattempt + address + prepaid) / contacted
- **Time to resolve:** median(`resolved_at - contacted_at`)
- **Cost per rescue:** (LLM tokens cost + channel cost) / rescued (with assumptions shown)

**Note:** “Rescued” means a booked/confirmed outcome in TMS, not delivered yet. Cost above ₹10 per rescue needs justification.

## Scope (pilot)

**In scope**

- 5 NDR reason codes (`CUSTOMER_NOT_REACHABLE`, `FUTURE_DELIVERY_REQUESTED`, `ADDRESS_ISSUE`, `COD_NOT_READY`, `CUSTOMER_REFUSED`)
- 4 languages (English, Hinglish, Hindi script, Tamil)
- Chat-based rescue flow + confirmation before write
- TMS write-back (reattempt/address/prepaid/rto/opt-out) with idempotency/outbox
- Ops console with takeover, exceptions-first queue, timeline, metrics
- One reminder max, opt-out/STOP handling, pincode serviceability check
- Eval hooks for automated testing (flag-gated)

**Out of scope**

- Real WhatsApp/SMS integration (pilot uses tokenized chat links)
- Payment collection (TMS sends the link)
- Refunds/discounts/false promises
- Courier routing optimization
- Multi-company accounts/admin UI

## Non-scope / explicit exclusions

- No autonomous promises (refund/discount/free delivery/exact time).
- No messaging after STOP/opt-out.
- No PII sent to the LLM or written to logs.
- No auto-messaging all 2,000 seeded NDRs (start from new/selected events).

## Assumptions

- TMS sandbox reflects key production constraints (rate limit, flaky 5xx, dropped webhooks).
- A chat link/token is acceptable for the pilot instead of real WhatsApp.
- Customer identity/PII exists in shipment records but must be protected.
- Rules-first agent resolves most common cases; LLM fallback is only for ambiguity.
- Supabase Postgres + Vercel is sufficient for pilot throughput.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Double reattempt booking on retries | Courier penalty / bad CX | Idempotency key + outbox + retry same key |
| Webhook missed events | NDR not contacted | Bounded polling sync + webhook trigger reconciliation |
| PII leakage to LLM/logs | Legal/compliance issue | Masking, no-address-to-LLM rule, fail-closed crypto, redacted logs, tests |
| Wrong interpretation of message | Wrong booking / RTO | Confirm before write, rules-first, handoff on uncertainty |
| TMS downtime/5xx | Failed writes/delays | Retry/backoff, pending outbox, safe “team will confirm” fallback |
| Low trust in bot | Low completion | Clear language, one question/turn, quick replies, human takeover |

## Questions for the client

1. What exact business hours/timezone rules should apply for “today” and slot availability beyond IST defaults?
2. Which outcomes are allowed per brand/reason code (brand policy matrix)?
3. Should address correction require full address re-entry or only missing fields?
4. What is the approved escalation SLA for handoff items on the ops desk?
5. Preferred reminder timing and maximum reminder count (pilot uses one)?
6. What channel cost assumptions should be used for “cost per rescue”?
7. Can we store encrypted PII for the pilot, and what is the retention period?

## Week 1 plan (status)

- **Day 1:** Skeleton deploy, DB schema, health checks — done.
- **Day 2:** TMS client + fake TMS tests + sync/webhook/pagination — done.
- **Day 3:** Agent core + orchestrator + eval hooks end-to-end — done (live eval flag manual).
- **Day 4:** LLM fallback/masking + reminders/opt-out + ops console takeover — done.
- **Day 5:** Customer chat/demo polish, eval harness, docs/CI, demo rehearsal — done; enable `ENABLE_EVAL_HOOKS=true` in Vercel for live eval demo.
