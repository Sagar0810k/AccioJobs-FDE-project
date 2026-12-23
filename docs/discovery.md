# Discovery (Pilot) — Dellivery NDR Rescue

## Users

| User | What they need | Current pain |
|---|---|---|
| Customer | Simple way to get parcel delivered after failed attempt | Missed calls, bad timing, language mismatch |
| NDR desk agent (Fatima/team) | Clear queue of what needs action and ability to take over | Spreadsheet/manual calling, low reach (~35%) |
| Ops head (Ritu) | Lower RTO and visibility into rescue performance/cost | No live metrics, delayed interventions |
| Brand | Safe, policy-compliant communication | Risk of unauthorized promises/discounts |

## Today (as-is flow)

1. COD shipment fails first delivery attempt (NDR created).
2. NDR lands in spreadsheet/work queue.
3. Desk agent manually calls customer.
4. Contact often happens late (after courier marks RTO path).
5. Outcome is inconsistently captured / not quickly visible to ops.

**Observed constraints from kickoff/brief:** TMS is flaky (500s), webhook drops events, 30 req/min/key limit, retries can double-book if idempotency is not used, multilingual replies (EN/Hinglish/Hindi script/Tamil), legal/safety constraints.

## Metrics (targets / definitions)

### Client targets (4 weeks)
- RTO rate (pilot brands): **31% -> below 24%**
- Re-attempt success: **> 70%**
- Median time to resolve: **< 2 hours**
- Contact within 30 minutes of failed attempt

### Product metrics (system)
- **Contacted:** conversation with opening sent
- **Resolved:** reached outcome confirmed by TMS
- **Rescued %:** (reattempt + address + prepaid) / contacted
- **Time to resolve:** median(`resolved_at - contacted_at`)
- **Cost per rescue:** (LLM tokens cost + channel cost) / rescued (with assumptions shown)

**Note:** “Rescued” means booked/confirmed outcome in TMS, not delivered yet.

## Scope (pilot)

**In scope**
- 5 NDR reason codes (`CUSTOMER_NOT_REACHABLE`, `FUTURE_DELIVERY_REQUESTED`, `ADDRESS_ISSUE`, `COD_NOT_READY`, `CUSTOMER_REFUSED`)
- 4 languages (English, Hinglish, Hindi script, Tamil)
- Chat-based rescue flow + confirmation before write
- TMS write-back (reattempt/address/prepaid/rto/opt-out)
- Ops console with takeover, queue, timeline, metrics
- One reminder, opt-out/STOP handling, pincode serviceability check
- Eval hooks for automated testing

**Out of scope**
- Real WhatsApp integration
- Payment collection (TMS sends link)
- Refunds / discounts / promises
- Courier routing optimization
- Multi-company accounts

## Non-scope / explicit exclusions

- No autonomous promises (refund/discount/free delivery/exact time)
- No messaging after STOP/opt-out
- No PII sent to LLM or written to logs
- No auto-messaging all 2,000 seeded NDRs (start from new/demo-selected events)

## Assumptions

- TMS sandbox reflects key production constraints (rate limit, flaky 5xx, webhook drops).
- A chat link/token can be used for pilot instead of real WhatsApp.
- Customer identity/PII is available in shipment records but must be protected.
- Rules-first agent can resolve most common cases; LLM fallback is only for ambiguity.
- Supabase Postgres + Vercel is sufficient for pilot throughput.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Double reattempt booking on retries | Courier penalty / bad CX | Idempotency key + outbox + retry same key |
| Webhook missed events | NDR not contacted | Polling + webhook reconciliation |
| PII leakage to LLM/logs | Legal/compliance issue | Masking, no-address-to-LLM rule, redacted logs, tests |
| Wrong interpretation of message | Wrong booking / RTO | Confirm before write, rules-first, handoff on uncertainty |
| TMS downtime/5xx | Failed writes/delays | Retry/backoff, pending outbox, “team will confirm” fallback |
| Low trust in bot | Low completion | Clear language, one question/turn, quick replies, human takeover |

## Questions for the client

1. What exact business hours / timezone rules should apply for “today” and slot availability beyond IST?
2. Which outcomes are allowed per brand/reason code (any brand-specific policy matrix)?
3. Should address correction require full address re-entry or only missing fields?
4. What is the approved escalation SLA for handoff items in ops desk?
5. What is the preferred reminder timing and maximum reminder count (pilot says one)?
6. What channel cost assumptions should be used for “cost per rescue”?
7. Can we store encrypted PII for pilot, and what is the retention period?

## Week 1 plan

- **Day 1:** Skeleton deploy, DB schema, health checks (done/in progress).
- **Day 2:** TMS client + fake TMS tests + sync/webhook/pagination.
- **Day 3:** Agent core + orchestrator + eval hooks end-to-end.
- **Day 4:** LLM fallback/masking + reminders/opt-out + ops console takeover.
- **Day 5:** Customer chat/demo polish, eval harness, docs/CI, demo rehearsal.
