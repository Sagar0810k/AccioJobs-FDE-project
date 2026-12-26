# Discovery Note — Dellivery NDR Rescue Pilot

## Users
- **Ops Team**: 3-5 executives who handle failed-delivery cases, manage escalations, and maintain customer relationships
- **Customer Service Team**: Handles inbound calls and chats from customers
- **Brands/Merchants**: 2,000 D2C brands using the service to reduce RTO losses
- **Customers**: Recipients of failed deliveries (English, Hindi, Hinglish, Tamil speakers)

## Today's Process (Manual + Fragmented)
1. **NDR Trigger**: TMS marks delivery as failed; webhook/polling triggers case creation
2. **Manual Calls**: Ops team dials customers from a script; language matching done manually
3. **Back‑and‑forth**: 3–5 call attempts typical; each attempt logged in spreadsheets
4. **RTO Decision**: If customer cannot be reached, case closed as RTO; cost ₹150–₂00 per RTO
5. **Ops Console**: Separate tool to view case status, but no multilingual chat, no automated write‑back
6. **Result**: ~18% of COD orders fail first attempt; ~70% of failures become RTO; human effort high; no data-driven tracking

## Success Metrics (Pilot Targets)
- **RTO rate**: from 31% to below 24%
- **Re-attempt success rate**: above 70%
- **Avg time to resolve**: under 2 hours from NDR trigger to confirmed outcome
- **PII violations**: 0 (masking enforced in all LLM prompts)
- **STOP opt‑out rate**: <2% (must be immediate and durable)
- **Avg handles per ops agent**: ≥8 cases/shift (vs current ~4)

## Scope
- **In Scope**: NDR event processing, multilingual chat (EN/HI/TA/HI‑script), TMS write‑back, ops console with takeover/release, STOP opt‑out, 300‑sample eval harness
- **Out of Scope**: Outbound voice calls (bonus, env-gated), pincode serviceability (hardcoded pilot list, production would query DB), full WhatsApp API integration (env-gated, requires all four `WHATSAPP_*` vars), multi-tenant branding config (`BrandConfig` with defaults/overrides). **Update 2026-12-26**: all four now exist as env-gated/mock-capable pilot bonus layers.
  - **Update 2026-12-26:** all four now exist as env-gated/mock-capable pilot bonus layers: Twilio voice (`/api/voice`, mock until `TWILIO_*`), ops-auth pincode check (`/api/pincode`, hardcoded pilot list), WhatsApp Cloud API adapter + Telegram bot, and `lib/brand/config.ts` (`BrandConfig` with defaults/overrides).

## Risks & Mitigations
| Risk | Mitigation |
|------|-----------|
| LLM produces PII in prompts | Mask all names/phones/addresses before any model call; fail‑closed if masking fails |
| Abusive/off‑topic customer replies | Rule‑only fallback; no model reply for abuse; immediate STOP opt‑out |
| TMS write‑non‑idempotent | Idempotency‑key per conversation; retries use same key; timeline records every attempt |
| Language mismatch | explicit language tag per conversation; route to fluent parser/template, not model guess |
| Ops team overwhelmed | Filters/auto‑prioritisation; first‑reply auto‑generated; reminder sent after 24h idle |

## Pilot Success Criteria
- M1–M5 all passing in automated test harness on 300 sample conversations
- 0 PII incidents in logs
- Ops console usable within 5‑minute onboarding
- RTO rate measurable and trending down week‑over‑week